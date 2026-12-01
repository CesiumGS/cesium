import "./viewer.css";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  LinearProgress,
  List,
  ListItemButton,
  ListItemText,
  ListSubheader,
  Slider,
  Switch,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import { svgMap } from "@stratakit/icons/map";
import { svgReCenter } from "@stratakit/icons/re-center";
import { svgFolderOpen } from "@stratakit/icons/folder-open";
import { svgGlobe } from "@stratakit/icons/globe";
import { svgPanelCollapseLeft } from "@stratakit/icons/panel-collapse-left";
import { svgPanelExpandLeft } from "@stratakit/icons/panel-expand-left";
import { svgRefresh } from "@stratakit/icons/refresh";
import { svgWindowSplitVertical } from "@stratakit/icons/window-split-vertical";
import { svgWindowCollapse } from "@stratakit/icons/window-collapse";
import { svgWindowExpand } from "@stratakit/icons/window-expand";
import { IconButton } from "@stratakit/bricks";
import { Icon } from "@stratakit/mui";
import { unstable_Toolbar as Toolbar } from "@stratakit/structures";
import { getRouteApi } from "@tanstack/react-router";
import {
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import publicCatalog from "../catalog/public.json";
import { ensureCesium } from "../cesium1x.ts";
import { compareEngines, engineLabel, isRelease } from "../engines.mjs";
import {
  AEROSOLS,
  type AerosolType,
} from "../../../packages/core/src/index.ts";
import { ionDefaults } from "../../../packages/ion/src/index.ts";
import { attachInspector } from "../../../packages/cesium/src/ui.ts";
import { ev100Text } from "../../../packages/ui/src/observerPanel.ts";
import { Choice, Page, toast, useRuns, useStored } from "./common.tsx";
import {
  stageAnnouncement,
  stageDetail,
  stageTitle,
  stepKind,
  stepsFor,
  type LoadStage,
} from "./loadStages.ts";
import { useAvailableReleases } from "../releases.ts";
import { limitsTier, reloadWithLimits } from "../limitsTier.ts";
import {
  needsToken,
  openTokenSettings,
  type TokenSource,
} from "../ionToken.ts";
import { TokenPrompt } from "../IonTokenSettings.tsx";
import { ShareKeyField } from "./ShareKeyField.tsx";
import { useIonToken } from "../useIonToken.ts";
import {
  ITWIN_SHARE_KEY_STORAGE,
  itwinShareKeySource,
  onShareKeyChange,
  saveShareKey,
} from "../shareKeys.ts";
import {
  IMODELS,
  ION_ASSETS,
  LegacyViewerHost,
  MODELS,
  NextViewerHost,
  TILESETS,
  sampleLabel,
  sourceName,
  type Capability,
  type Lighting,
  type Source,
  type ViewSettings,
  type ViewerHost,
} from "./viewerHost.ts";

/**
 * Dyno's viewer (DESIGN.md: Viewer): one engine at a time, for debugging
 * content and trying settings. The viewport is the page: content opens
 * from a dialog (samples, Cesium ion, iTwin), frequent actions sit on the
 * viewport (frame, split view, overview inset, globe), and settings live in
 * a panel beside it that folds away. Switching engines loads the same
 * content in the other, one engine at a time (each has the whole machine).
 * 2.0 runs through `Viewer` (widgets/), 1.x through `Cesium.Viewer`.
 *
 * The engine and content live in the route's search, so a view can be
 * linked: ?engine=1.146.0&asset=96188&at=-75.16,39.95,1500.
 */

const catalog = publicCatalog as unknown as {
  engines: { default: string[]; baseline: string; candidate: string };
};

const route = getRouteApi("/_runs/viewer");

const VIEW_DEFAULTS: ViewSettings = {
  policy: "budgeted",
  sse: 16,
  terrain: false,
  globe: true,
  unlit: false,
  continuous: false,
  split: false,
  overview: false,
};

// Each engine's own terms: 1.x's unitless sun (2) and exposure (1); 2.0's
// physical ones, a high sun (100 klx), seen as the eye sees it (or a
// daylight camera, EV100 15).
const LIGHTING_DEFAULTS: Lighting = {
  sunFromTime: true,
  azimuth: 150,
  elevation: 40,
  intensity: 2,
  diffuseIbl: 1,
  specularIbl: 1,
  exposure: 1,
  sunFromAtmosphere: true,
  aerialPerspective: true,
  shadows: true,
  ambientOcclusion: true,
  cityLights: true,
  visibility: 60,
  aerosol: "continental",
  sunIlluminance: 100_000,
  rendering: "eye",
  compensation: 0,
  adaptationSpeed: 400,
  ev100: 15,
  autoExposure: false,
  encoding: "srgb",
  toneMapping: "pbrNeutral",
  translucency: "moments",
  fxaa: false,
};

/**
 * What the viewer is waiting for, over the sky and the globe it already
 * draws (CS-1702): the stage in words, its steps, and a progress bar. It is
 * for the eye: a screen reader hears one plain sentence per stage from the
 * page's status line (`StageAnnouncer`), not this card's fragments.
 */
function LoadingCard({
  stage,
  kind,
  name,
  leaving,
}: {
  stage: LoadStage;
  kind: ReturnType<typeof stepKind>;
  name: string;
  /** Content is in and the veil is fading: fade with it. */
  leaving: boolean;
}) {
  const steps = stepsFor(kind, stage);
  return (
    <div
      className="viewer-loading"
      data-leaving={leaving ? "" : undefined}
      aria-hidden="true"
    >
      <p className="viewer-loading-title">{stageTitle(stage, name)}</p>
      <p className="viewer-loading-detail">{stageDetail(stage)}</p>
      <ol className="viewer-loading-steps">
        {steps.map((step) => (
          <li
            key={step.stage}
            data-state={step.state}
            aria-current={step.state === "current" ? "step" : undefined}
          >
            {step.label}
          </li>
        ))}
      </ol>
      <LinearProgress
        className="viewer-loading-bar"
        aria-label={`Loading ${name}`}
      />
    </div>
  );
}

type Phase =
  | { phase: "starting" | "loading" | "ready" }
  | { phase: "failed"; error: string };

export function Viewer() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const { index, summaries } = useRuns();
  const available = useAvailableReleases();
  const engine = search.engine ?? "2.0";
  const source: Source = search.model
    ? { kind: "model", path: search.model }
    : search.tileset
      ? { kind: "tileset", path: search.tileset }
      : search.asset
        ? { kind: "ion", asset: Number(search.asset) }
        : search.imodel
          ? { kind: "imodel", id: search.imodel }
          : search.scene === "city"
            ? { kind: "city" }
            : { kind: "model", path: MODELS[0]! };
  const sourceKey = JSON.stringify(source);
  // A place: longitude, latitude (degrees) and an optional range (meters).
  const place = search.at?.split(",").map(Number);
  const at =
    place &&
    place.length >= 2 &&
    place.length <= 3 &&
    place.every(Number.isFinite)
      ? place
      : undefined;

  const [view, setView] = useStored<ViewSettings>(
    "dyno.viewer.view",
    VIEW_DEFAULTS,
  );
  const [storedLighting, setLighting] = useStored<Lighting>(
    "dyno.viewer.lighting",
    LIGHTING_DEFAULTS,
  );
  // Settings stored before a field existed get its default.
  const lighting = useMemo(
    () => ({ ...LIGHTING_DEFAULTS, ...storedLighting }),
    [storedLighting],
  );
  const [panelOpen, setPanelOpen] = useStored("dyno.viewer.panel", true);
  // Dyno's ion token (the rail's ion token settings), for both engines.
  const { token, source: tokenSource } = useIonToken();
  const [host, setHost] = useState<ViewerHost>();
  const [state, setState] = useState<Phase>({ phase: "starting" });
  // What the host is waiting for while content loads (CS-1702); a host
  // that doesn't say (1.x) leaves the page's own "loading".
  const [hostStage, setHostStage] = useState<LoadStage>("ready");
  const [noteDismissed, setNoteDismissed] = useState(false);
  const [warnings, setWarnings] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [opening, setOpening] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  // Fullscreen: the canvas card with its tools, inspector and credits.
  const card = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  // Where the element can't go full screen (an iPhone's Safari allows only
  // video), or the browser refuses, the card fills the window instead.
  const [filling, setFilling] = useState(false);
  useEffect(() => {
    const changed = () =>
      setFullscreen(document.fullscreenElement === card.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  useEffect(() => {
    if (!filling) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFilling(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [filling]);
  const toggleFullscreen = () => {
    if (fullscreen) {
      void document.exitFullscreen();
      return;
    }
    if (filling) {
      setFilling(false);
      return;
    }
    const element = card.current;
    if (!element) {
      return;
    }
    if (typeof element.requestFullscreen !== "function") {
      setFilling(true);
      return;
    }
    element.requestFullscreen().catch(() => setFilling(true));
  };
  const viewRef = useRef(view);
  viewRef.current = view;
  const lightingRef = useRef(lighting);
  lightingRef.current = lighting;

  const tokenRef = useRef(token);
  tokenRef.current = token;

  // The engine: one host at a time, rebuilt when the engine changes.
  useEffect(() => {
    let canceled = false;
    let made: ViewerHost | undefined;
    setHost(undefined);
    setState({ phase: "starting" });
    void (async () => {
      try {
        if (engine === "2.0") {
          made = await NextViewerHost.create(stage.current!, viewRef.current);
        } else {
          if (!(await ensureCesium(engine))) {
            // Another 1.x build is loaded: a page holds one.
            location.reload();
            return;
          }
          // Before the viewer resolves its default imagery from ion.
          Cesium.Ion.defaultAccessToken = tokenRef.current;
          made = await LegacyViewerHost.create(stage.current!);
        }
        if (canceled) {
          made.destroy();
          return;
        }
        // A handle for the browser console and scripts (bench/trace.mjs).
        if (import.meta.env.DEV) {
          Object.assign(globalThis, { dynoViewer: made });
        }
        setHost(made);
      } catch (error) {
        console.error(error);
        if (!canceled) {
          setState({
            phase: "failed",
            error: `Couldn't start ${engineName(engine, index.branch)}: ${message(error)}`,
          });
        }
      }
    })();
    return () => {
      canceled = true;
      setHost(undefined);
      made?.destroy();
    };
  }, [engine, index.branch]);

  // The settings in the panel render once the view has first drawn
  // (CS-706). Their controls are a few hundred milliseconds of React and
  // StrataKit work in development, and on a cold start every millisecond
  // of the main thread before the first frame is on its path. They act on
  // the engine, which they would wait for anyway; once shown they stay.
  const [settingsShown, setSettingsShown] = useState(false);
  const settled = state.phase === "ready" || state.phase === "failed";
  useEffect(() => {
    if (!settled || settingsShown) {
      return;
    }
    // Two animation frames: the one the engine draws in, then the next.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() =>
        startTransition(() => setSettingsShown(true)),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [settled, settingsShown]);

  // The ion token, for both engines.
  useEffect(() => {
    ionDefaults.accessToken = token;
    if (typeof Cesium !== "undefined" && token) {
      Cesium.Ion.defaultAccessToken = token;
    }
  }, [token, host]);

  // The content: loaded into the host, again when either changes.
  useEffect(() => {
    if (!host) {
      return;
    }
    let canceled = false;
    setState({ phase: "loading" });
    host
      .load(source, viewRef.current, at)
      .then((result) => {
        if (canceled) {
          return;
        }
        if (at) {
          host.frame(at);
        }
        host.setLighting(lightingRef.current);
        // The host's count now: a warning may have landed since the load's
        // list was taken.
        setWarnings(host.warningCount?.() ?? result.warnings.length);
        setState({ phase: "ready" });
      })
      .catch((error) => {
        if (!canceled && message(error) !== "superseded") {
          setState({
            phase: "failed",
            error: `Couldn't load ${sourceName(source)}: ${message(error)}`,
          });
        }
      });
    return () => {
      canceled = true;
    };
    // `source` is keyed by its JSON; `at` only frames a new load.
  }, [host, sourceKey, token, attempt]);

  useEffect(() => {
    setHostStage("ready");
    return host?.onStage?.(setHostStage);
  }, [host]);

  // The card stays through the veil's fade (the host clears it a moment
  // after the stage is ready), and goes at once with reduced motion.
  const loadingStage: LoadStage =
    state.phase === "starting" ? "starting" : hostStage;
  const cardWanted =
    state.phase !== "failed" &&
    (state.phase === "starting" || hostStage !== "ready") &&
    loadingStage !== "closer";
  const [cardShown, setCardShown] = useState(cardWanted);
  useEffect(() => {
    if (cardWanted) {
      setCardShown(true);
      return;
    }
    const reduced = globalThis.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reduced) {
      setCardShown(false);
      return;
    }
    const timer = setTimeout(() => setCardShown(false), 260);
    return () => clearTimeout(timer);
  }, [cardWanted]);
  useEffect(() => {
    if (loadingStage !== "closer") {
      setNoteDismissed(false);
    }
  }, [loadingStage, sourceKey]);
  // One plain sentence per stage change, and one when loading ends.
  const [announcement, setAnnouncement] = useState("");
  const wasLoading = useRef(false);
  useEffect(() => {
    if (state.phase === "failed") {
      wasLoading.current = false;
      setAnnouncement("");
      return;
    }
    const loading =
      state.phase === "starting" ||
      (hostStage !== "ready" && hostStage !== "closer");
    if (loading) {
      wasLoading.current = true;
      setAnnouncement(
        stageAnnouncement(stepKind(source), loadingStage, sourceName(source)),
      );
    } else if (wasLoading.current) {
      wasLoading.current = false;
      setAnnouncement(
        stageAnnouncement(
          stepKind(source),
          hostStage === "closer" ? "closer" : "ready",
          sourceName(source),
        ),
      );
    }
    // The source's name follows `sourceKey`; stages drive the sentence.
  }, [state.phase, hostStage, loadingStage, sourceKey]);

  // A warning after the load (the frames data's) counts too, as the host
  // counts it (each distinct warning once).
  useEffect(() => host?.onWarning?.((count) => setWarnings(count)), [host]);
  useEffect(() => host?.setView(view), [host, view]);
  useEffect(() => host?.setLighting(lighting), [host, lighting]);
  // The inspector over the viewport, and picking on a click (not a drag).
  useEffect(() => {
    if (!host) {
      return;
    }
    const element = stage.current!;
    const handle = attachInspector(
      element,
      host.inspectable(engineName(engine, index.branch)),
      // Top right: the canvas's tools are top left (StrataKit's layout).
      { storageKey: "dyno.viewer.inspector", placement: "top-right" },
    );
    let downAt: [number, number] | undefined;
    const down = (e: PointerEvent) => (downAt = [e.clientX, e.clientY]);
    const up = (e: PointerEvent) => {
      if (
        !downAt ||
        Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 3
      ) {
        return;
      }
      const rect = element.getBoundingClientRect();
      void host
        .pick(e.clientX - rect.left, e.clientY - rect.top)
        .then((pick) => handle.showPick(pick));
    };
    element.addEventListener("pointerdown", down);
    element.addEventListener("pointerup", up);
    return () => {
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointerup", up);
      handle.dispose();
    };
  }, [host, engine, index.branch]);

  const open = (next: Source) => {
    setOpening(false);
    void navigate({
      search: (s) => ({
        engine: s.engine,
        ...(next.kind === "model" ? { model: next.path } : {}),
        ...(next.kind === "tileset" ? { tileset: next.path } : {}),
        ...(next.kind === "ion" ? { asset: String(next.asset) } : {}),
        ...(next.kind === "imodel" ? { imodel: next.id } : {}),
        ...(next.kind === "city" ? { scene: "city" } : {}),
      }),
    });
  };

  // Releases: the catalog's, any a run measured, the store's and npm's
  // latest few, newest first. One not in the store yet is fetched from npm
  // when picked (the dev server's `serveReleases`), once.
  const releases = [
    ...new Set([
      ...catalog.engines.default.filter(isRelease),
      ...summaries.flatMap((s) => s.configs.filter(isRelease)),
      ...available.installed,
      ...available.recent,
    ]),
  ].sort((a, b) => compareEngines(b, a));
  const engineOptions = [
    ["2.0", engineName("2.0", index.branch)] as const,
    ...releases.map(
      (r) =>
        [
          r,
          available.installed.includes(r) || !available.recent.length
            ? r
            : `${r} (downloads on first use)`,
        ] as const,
    ),
  ];
  const unsupported = (host?.unsupported ?? {}) as Partial<
    Record<Capability, string>
  >;
  const set = <K extends keyof ViewSettings>(key: K, v: ViewSettings[K]) =>
    setView({ ...view, [key]: v });
  const light = <K extends keyof Lighting>(key: K, v: Lighting[K]) =>
    setLighting({ ...lighting, [key]: v });

  const help = (
    <>
      <p>
        Open a sample, a Cesium ion asset or an iModel, and switch engines to
        see the same content in the other. One engine runs at a time, with the
        whole machine, so the inspector's timings are its own; they are still
        live readings, not measurements. For numbers you can compare, see the
        scenes' measured results.
      </p>
      <p>
        Drag to orbit, right- or Shift-drag to pan, wheel to zoom; click a
        feature to see its properties in the inspector. Split view adds a second
        camera on the right half; the overview inset follows the main camera.
      </p>
    </>
  );

  return (
    <Page
      className="viewer-page"
      title="Viewer"
      description="One engine at a time, to debug content and try settings."
      help={help}
    >
      {/* StrataKit's app layout: a docked panel, then the canvas. */}
      <div className={panelOpen ? "viewer-layout" : "viewer-layout closed"}>
        {panelOpen ? (
          <aside className="viewer-panel" aria-label="Content and settings">
            {/* What's loaded, as StrataKit's sandbox heads its panel with
                the model: here, with where to open other content. */}
            <div className="viewer-panel-header">
              <div className="viewer-panel-title">
                <Typography variant="subtitle-sm" render={<h2 />}>
                  {sourceName(source)}
                </Typography>
                <Typography variant="body-sm" color="textSecondary">
                  {sourceDetail(source)}
                </Typography>
              </div>
              <GhostButton
                label="Hide panel"
                icon={svgPanelCollapseLeft}
                onClick={() => setPanelOpen(false)}
              />
            </div>
            <div className="viewer-panel-content">
              <Button
                variant="outlined"
                startIcon={<Icon href={svgFolderOpen} />}
                onClick={() => setOpening(true)}
              >
                Open content
              </Button>
              <Choice
                label="Engine"
                value={engine}
                minWidth={0}
                options={engineOptions}
                onChange={(v) =>
                  void navigate({ search: (s) => ({ ...s, engine: v }) })
                }
              />
            </div>
            {/* The settings render once the view has drawn (CS-706). */}
            {settingsShown && (
              <>
                <div className="viewer-subheader">
                  <Typography variant="body-sm" render={<h2 />}>
                    Settings
                  </Typography>
                  <GhostButton
                    label="Reset all settings to their defaults"
                    icon={svgRefresh}
                    onClick={() => {
                      setView(VIEW_DEFAULTS);
                      setLighting(LIGHTING_DEFAULTS);
                      toast("All settings reset");
                    }}
                  />
                </div>
                <Group title="Tile selection" defaultOpen>
                  <Choice
                    label="Policy"
                    value={view.policy}
                    minWidth={0}
                    disabled={!!unsupported.policy}
                    options={[
                      ["budgeted", "Budgeted (default)"],
                      ["stepwise", "Stepwise (as CesiumJS 1.x)"],
                    ]}
                    onChange={(v) => set("policy", v as ViewSettings["policy"])}
                  />
                  <Range
                    label="Maximum screen-space error"
                    value={Math.log2(view.sse)}
                    min={0}
                    max={7}
                    step={0.25}
                    text={`${view.sse} px`}
                    onChange={(v) => set("sse", Math.round(2 ** v * 10) / 10)}
                  />
                  <NotHere reasons={[unsupported.policy]} />
                </Group>
                <Group title="Globe and rendering" defaultOpen>
                  <Setting
                    label="Cesium World Terrain"
                    checked={view.terrain}
                    onChange={(v) => set("terrain", v)}
                  />
                  <Setting
                    label="Unlit"
                    checked={view.unlit}
                    onChange={(v) => set("unlit", v)}
                  />
                  <Setting
                    label="Render continuously"
                    checked={view.continuous}
                    onChange={(v) => set("continuous", v)}
                  />
                  <Choice
                    label="Output encoding"
                    value={lighting.encoding}
                    minWidth={0}
                    disabled={!!unsupported.encoding}
                    options={[
                      ["srgb", "sRGB (exact)"],
                      ["gamma2.2", "Gamma 2.2 (as 1.x)"],
                    ]}
                    onChange={(v) =>
                      light("encoding", v as Lighting["encoding"])
                    }
                  />
                  <Choice
                    label="Tone mapping"
                    value={lighting.toneMapping}
                    minWidth={0}
                    options={[
                      ["pbrNeutral", "PBR Neutral"],
                      ["agx", "AgX"],
                      ["aces", "ACES (as 1.x)"],
                    ]}
                    onChange={(v) =>
                      light("toneMapping", v as Lighting["toneMapping"])
                    }
                  />
                  <Choice
                    label="Translucency"
                    value={lighting.translucency}
                    minWidth={0}
                    disabled={!!unsupported.translucency}
                    options={[
                      ["moments", "Moments (MBOIT)"],
                      ["exact", "Exact (per-pixel lists)"],
                    ]}
                    onChange={(v) =>
                      light("translucency", v as Lighting["translucency"])
                    }
                  />
                  <Setting
                    label="FXAA"
                    checked={lighting.fxaa}
                    onChange={(v) => light("fxaa", v)}
                  />
                  {engine === "2.0" && (
                    <Choice
                      label="Device limits"
                      value={limitsTier()}
                      minWidth={0}
                      options={[
                        ["base", "Base: spec binding counts (default)"],
                        ["minimum", "Minimum: smallest device's"],
                        ["adapter", "Adapter: all raised (experiments)"],
                      ]}
                      // A device's limits are fixed at creation: the page
                      // reloads with the engine on the chosen tier (docs/design/gpu-limits-and-capacities.md).
                      onChange={(v) => reloadWithLimits(v)}
                    />
                  )}
                  <NotHere
                    reasons={[
                      unsupported.encoding,
                      unsupported.translucency,
                      unsupported.split,
                      unsupported.overview,
                    ]}
                  />
                </Group>
                <Group title="Lighting">
                  {engine === "2.0" && (
                    <Setting
                      label="Sun from date and time"
                      checked={lighting.sunFromTime}
                      onChange={(v) => light("sunFromTime", v)}
                    />
                  )}
                  {(engine !== "2.0" || !lighting.sunFromTime) && (
                    <>
                      <Range
                        label="Sun azimuth"
                        value={lighting.azimuth}
                        min={0}
                        max={360}
                        text={`${lighting.azimuth}°`}
                        onChange={(v) => light("azimuth", v)}
                      />
                      <Range
                        label="Sun elevation"
                        value={lighting.elevation}
                        min={-10}
                        max={90}
                        text={`${lighting.elevation}°`}
                        onChange={(v) => light("elevation", v)}
                      />
                    </>
                  )}
                  {engine === "2.0" ? (
                    <>
                      <Setting
                        label="Sunlight from the atmosphere"
                        checked={lighting.sunFromAtmosphere}
                        onChange={(v) => light("sunFromAtmosphere", v)}
                      />
                      <Setting
                        label="Aerial perspective"
                        checked={lighting.aerialPerspective}
                        onChange={(v) => light("aerialPerspective", v)}
                      />
                      <Setting
                        label="Sun shadows"
                        checked={lighting.shadows}
                        onChange={(v) => light("shadows", v)}
                      />
                      <Setting
                        label="Ambient occlusion"
                        checked={lighting.ambientOcclusion}
                        onChange={(v) => light("ambientOcclusion", v)}
                      />
                      <Setting
                        label="City lights"
                        checked={lighting.cityLights}
                        onChange={(v) => light("cityLights", v)}
                      />
                      <Choice
                        label="Aerosols"
                        value={lighting.aerosol}
                        minWidth={0}
                        options={Object.entries(AEROSOLS).map(([key, a]) => [
                          key,
                          a.name,
                        ])}
                        onChange={(v) => light("aerosol", v as AerosolType)}
                      />
                      <Range
                        label="Visibility"
                        value={lighting.visibility}
                        min={5}
                        max={200}
                        step={5}
                        text={`${lighting.visibility} km`}
                        onChange={(v) => light("visibility", v)}
                      />
                      {!lighting.sunFromAtmosphere && (
                        <Range
                          label="Sun illuminance"
                          value={lighting.sunIlluminance}
                          min={0}
                          max={150_000}
                          step={1000}
                          text={`${Math.round(lighting.sunIlluminance / 1000)} klx`}
                          onChange={(v) => light("sunIlluminance", v)}
                        />
                      )}
                    </>
                  ) : (
                    <Range
                      label="Sun intensity"
                      value={lighting.intensity}
                      min={0}
                      max={5}
                      step={0.1}
                      onChange={(v) => light("intensity", v)}
                    />
                  )}
                  {engine === "2.0" ? (
                    <>
                      <Choice
                        label="Rendering"
                        value={lighting.rendering}
                        minWidth={0}
                        options={[
                          ["eye", "Eye"],
                          ["camera", "Camera"],
                        ]}
                        onChange={(v) =>
                          light("rendering", v as Lighting["rendering"])
                        }
                      />
                      {lighting.rendering === "eye" ? (
                        <>
                          <Typography
                            variant="caption-md"
                            color="textSecondary"
                          >
                            As a person there would see it: adapting to the
                            light, losing color at night, the stars.
                          </Typography>
                          <Range
                            label="Brightness (stops)"
                            value={lighting.compensation}
                            min={-3}
                            max={3}
                            step={0.1}
                            text={lighting.compensation.toFixed(1)}
                            onChange={(v) => light("compensation", v)}
                          />
                          <Range
                            label="Adaptation speed"
                            value={Math.log2(lighting.adaptationSpeed)}
                            min={0}
                            max={10}
                            step={0.1}
                            text={`×${Math.round(lighting.adaptationSpeed)}`}
                            onChange={(v) => light("adaptationSpeed", 2 ** v)}
                          />
                        </>
                      ) : (
                        <>
                          <Setting
                            label="Automatic exposure"
                            checked={lighting.autoExposure}
                            onChange={(v) => light("autoExposure", v)}
                          />
                          {lighting.autoExposure ? (
                            <Typography
                              variant="caption-md"
                              color="textSecondary"
                            >
                              Exposure metered from the image.
                            </Typography>
                          ) : (
                            <>
                              <Range
                                label="Exposure (EV100)"
                                value={lighting.ev100}
                                min={-12}
                                max={18}
                                step={0.1}
                                flip
                                text={ev100Text(lighting.ev100)}
                                onChange={(v) => light("ev100", v)}
                              />
                              <Typography
                                variant="caption-md"
                                color="textSecondary"
                              >
                                Right is brighter. A higher EV100 expects a
                                brighter scene, so it lets in less light.
                              </Typography>
                            </>
                          )}
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <Range
                        label="Diffuse IBL"
                        value={lighting.diffuseIbl}
                        min={0}
                        max={2}
                        step={0.05}
                        onChange={(v) => light("diffuseIbl", v)}
                      />
                      <Range
                        label="Specular IBL"
                        value={lighting.specularIbl}
                        min={0}
                        max={2}
                        step={0.05}
                        onChange={(v) => light("specularIbl", v)}
                      />
                      <Range
                        label="Exposure"
                        value={lighting.exposure}
                        min={0.1}
                        max={4}
                        step={0.05}
                        onChange={(v) => light("exposure", v)}
                      />
                    </>
                  )}
                </Group>
              </>
            )}
          </aside>
        ) : (
          // Folded: a rail at the same edge brings it back.
          <div className="viewer-rail">
            <GhostButton
              label="Show panel"
              icon={svgPanelExpandLeft}
              onClick={() => setPanelOpen(true)}
            />
          </div>
        )}
        <div
          className={
            filling ? "viewer-stage viewer-stage-fill" : "viewer-stage"
          }
          ref={card}
        >
          {/* The engine's own DOM (canvas or 1.x widget), not React's. */}
          <div className="viewer-engine" key={engine} ref={stage} />
          <StageAnnouncer text={announcement} />
          {state.phase !== "failed" &&
            (cardShown ? (
              <LoadingCard
                stage={cardWanted ? loadingStage : "ready"}
                kind={stepKind(source)}
                name={sourceName(source)}
                leaving={!cardWanted}
              />
            ) : loadingStage === "closer" && state.phase !== "starting" ? (
              !noteDismissed && (
                <CloserNote
                  name={sourceName(source)}
                  onDismiss={() => setNoteDismissed(true)}
                />
              )
            ) : (
              state.phase === "loading" &&
              hostStage === "ready" && (
                <LinearProgress
                  className="viewer-progress"
                  aria-label={`Loading ${sourceName(source)}`}
                />
              )
            ))}
          {state.phase === "failed" && needsToken(state.error, tokenSource) && (
            <TokenPrompt className="viewer-alert">
              {tokenSource === "pasted"
                ? `${sourceName(source)} didn't load with the token pasted in Dyno.`
                : `${sourceName(source)} needs your own Cesium ion token: ${
                    tokenSource === "none"
                      ? "this build has none"
                      : "the evaluation token can't load it"
                  }.`}
            </TokenPrompt>
          )}
          {state.phase === "failed" &&
            !needsToken(state.error, tokenSource) && (
              <Alert
                severity="error"
                className="viewer-alert"
                action={
                  <Button size="small" onClick={() => setAttempt(attempt + 1)}>
                    Try again
                  </Button>
                }
              >
                {state.error}
              </Alert>
            )}
          {state.phase === "ready" && warnings > 0 && (
            <Alert severity="warning" className="viewer-alert">
              Loaded with {warnings} {warnings === 1 ? "warning" : "warnings"}:
              see Problems in the inspector.
            </Alert>
          )}
          <Toolbar.Group
            variant="solid"
            className="viewer-tools"
            aria-label="View"
          >
            <Toolbar.Item
              render={
                <GhostButton
                  label="Frame content"
                  icon={svgReCenter}
                  onClick={() => host?.frame(at)}
                />
              }
            />
            <ViewToggle
              label="Split view"
              icon={svgWindowSplitVertical}
              active={view.split}
              reason={unsupported.split}
              onChange={(v) => set("split", v)}
            />
            <ViewToggle
              label="Overview inset"
              icon={svgMap}
              active={view.overview}
              reason={unsupported.overview}
              onChange={(v) => set("overview", v)}
            />
            <ViewToggle
              label="Globe"
              icon={svgGlobe}
              active={view.globe}
              onChange={(v) => set("globe", v)}
            />
          </Toolbar.Group>
          {/* Apart from the view tools, where maps and players put it. */}
          <Toolbar.Group
            variant="solid"
            className="viewer-screen"
            aria-label="Screen"
          >
            <Toolbar.Item
              render={
                <GhostButton
                  label={
                    fullscreen || filling ? "Exit full screen" : "Full screen"
                  }
                  icon={
                    fullscreen || filling ? svgWindowCollapse : svgWindowExpand
                  }
                  onClick={toggleFullscreen}
                />
              }
            />
          </Toolbar.Group>
        </div>
      </div>

      <OpenContent
        open={opening}
        source={source}
        tokenSource={tokenSource}
        unsupported={unsupported}
        onClose={() => setOpening(false)}
        onOpen={open}
      />
    </Page>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped global
declare const Cesium: any;

function engineName(engine: string, branch: string | undefined): string {
  return engine === "2.0"
    ? branch
      ? `2.0 · ${branch}`
      : "2.0"
    : engineLabel(engine);
}

/**
 * One status line, always mounted and hidden from the eye, that says each
 * stage change once in a plain sentence and says when loading ends. A
 * region that is already there announces its changes; one inserted filled
 * can be missed.
 */
function StageAnnouncer({ text }: { text: string }) {
  return (
    <p className="viewer-sr" role="status" aria-live="polite">
      {text}
    </p>
  );
}

/**
 * The quiet note in the loading card's place when the content is loaded but
 * the view, as framed, asks for none of it (a tileset seen from far, whose
 * tiles are below the screen-space error). It doesn't take focus and the
 * screen reader hears it from `StageAnnouncer`, once.
 */
function CloserNote({
  name,
  onDismiss,
}: {
  name: string;
  onDismiss: () => void;
}) {
  return (
    <div className="viewer-loading viewer-note">
      <p className="viewer-loading-title">{stageTitle("closer", name)}</p>
      <p className="viewer-loading-detail">{stageDetail("closer")}</p>
      <Button size="small" variant="text" onClick={onDismiss}>
        Dismiss
      </Button>
    </div>
  );
}

/** What kind of content, and where it comes from. */
function sourceDetail(source: Source): string {
  switch (source.kind) {
    case "model":
      return "glTF sample";
    case "tileset":
      return "3D Tiles sample";
    case "ion":
      return `Cesium ion asset ${source.asset}`;
    case "imodel":
      return "iModel mesh export";
    case "city":
      return "generated";
  }
}

/**
 * An error in words. One with no message (some browsers throw those) says its
 * type and where it was thrown, from the first lines of its stack, so a
 * failure on a phone, with no console to hand, still says what failed.
 */
const message = (error: unknown) => {
  if (!(error instanceof Error)) {
    return String(error);
  }
  if (error.message) {
    return error.message;
  }
  const where = (error.stack ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && line !== error.name)
    .slice(0, 3)
    .join(" ← ");
  return `${error.name || "Error"} with no message${where ? ` at ${where}` : ""}`;
};

// ---------------------------------------------------------------- pieces

/** A ghost icon button with its name in a tooltip (StrataKit bricks). */
function GhostButton({
  label,
  icon,
  onClick,
  ...rest
}: {
  label: string;
  icon: string;
  onClick: () => void;
} & Record<string, unknown>) {
  return (
    <IconButton
      {...rest}
      label={label}
      icon={icon}
      variant="ghost"
      onClick={onClick}
    />
  );
}

/** A view toggle on the canvas; disabled, with why, where the engine can't. */
function ViewToggle({
  label,
  icon,
  active,
  reason,
  onChange,
}: {
  label: string;
  icon: string;
  active: boolean;
  reason?: string | undefined;
  onChange: (on: boolean) => void;
}) {
  return (
    <Toolbar.Item
      render={
        <IconButton
          label={reason ? `${label} (not in this engine: ${reason})` : label}
          icon={icon}
          variant="ghost"
          active={active && !reason}
          disabled={!!reason}
          onClick={() => onChange(!active)}
        />
      }
    />
  );
}

/** A settings group in the panel, open or folded (remembered). */
function Group({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useStored(`dyno.viewer.group.${title}`, defaultOpen);
  return (
    <Accordion
      expanded={open}
      onChange={(_, v) => setOpen(v)}
      slotProps={{ heading: { render: <h2 /> } }}
      disableGutters
    >
      <AccordionSummary>{title}</AccordionSummary>
      <AccordionDetails className="viewer-group">{children}</AccordionDetails>
    </Accordion>
  );
}

function Setting({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <FormControlLabel
      control={
        <Switch
          size="small"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
      }
      label={label}
    />
  );
}

/** What this engine can't do of a group's settings, said once. */
function NotHere({ reasons }: { reasons: Array<string | undefined> }) {
  const shown = [...new Set(reasons.filter((r): r is string => !!r))];
  return shown.length > 0 ? (
    <Typography variant="caption-md" color="textSecondary">
      Not in this engine: {shown.join("; ")}.
    </Typography>
  ) : null;
}

function Range({
  label,
  value,
  min,
  max,
  step = 1,
  text = String(value),
  flip = false,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  text?: string;
  /**
   * The slider runs the other way: its right end is `min`. For a value
   * where a higher number is darker (EV100), so right stays brighter.
   */
  flip?: boolean;
  onChange: (value: number) => void;
}) {
  const sign = flip ? -1 : 1;
  return (
    <div className="viewer-range">
      <div className="viewer-range-head">
        <Typography variant="body-sm">{label}</Typography>
        <Typography variant="body-sm" color="textSecondary">
          {text}
        </Typography>
      </div>
      <Slider
        size="small"
        value={sign * value}
        min={flip ? -max : min}
        max={flip ? -min : max}
        step={step}
        aria-label={label}
        aria-valuetext={text}
        onChange={(_, v) => onChange(sign * (v as number))}
      />
    </div>
  );
}

// ---------------------------------------------------------------- open

/** The content dialog: samples, Cesium ion assets (and the token), iModels. */
function OpenContent({
  open,
  source,
  tokenSource,
  unsupported,
  onClose,
  onOpen,
}: {
  open: boolean;
  source: Source;
  tokenSource: TokenSource;
  unsupported: Partial<Record<Capability, string>>;
  onClose: () => void;
  onOpen: (source: Source) => void;
}) {
  const kindTab =
    source.kind === "ion"
      ? "ion"
      : source.kind === "imodel"
        ? "itwin"
        : "samples";
  const [tab, setTab] = useState<"samples" | "ion" | "itwin">(kindTab);
  // Opens on the tab of what's shown.
  useEffect(() => {
    if (open) {
      setTab(kindTab);
    }
  }, [open, kindTab]);
  const [ionId, setIonId] = useState("");
  const [imodelId, setIModelId] = useState("");
  const asset = Number(ionId.trim());
  const validAsset = Number.isInteger(asset) && asset > 0;
  // Whether a share key is in use, never the key: it stays in the session's
  // storage and goes only to the iTwin request (shareKeys.ts).
  const shareKeySource = useSyncExternalStore(
    onShareKeyChange,
    itwinShareKeySource,
  );
  const current = (s: Source) => JSON.stringify(s) === JSON.stringify(source);
  const item = (
    s: Source,
    primary: string,
    secondary?: string,
    why?: string,
  ) => (
    <ListItemButton
      key={JSON.stringify(s)}
      selected={current(s)}
      disabled={!!why}
      onClick={() => onOpen(s)}
    >
      <ListItemText
        primary={primary}
        secondary={why ? `Not in this engine: ${why}` : secondary}
      />
    </ListItemButton>
  );
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Open content</DialogTitle>
      <Tabs
        value={tab}
        onChange={(_, v) => setTab(v)}
        className="viewer-tabs"
        aria-label="Content source"
      >
        <Tab value="samples" label="Samples" />
        <Tab value="ion" label="Cesium ion" />
        <Tab value="itwin" label="iTwin" />
      </Tabs>
      <DialogContent dividers className="viewer-open">
        {tab === "samples" && (
          <List dense>
            <ListSubheader>glTF models</ListSubheader>
            {MODELS.map((p) =>
              item({ kind: "model", path: p }, sampleLabel(p)),
            )}
            <ListSubheader>3D Tiles (streamed)</ListSubheader>
            {TILESETS.map((p) =>
              item({ kind: "tileset", path: p }, sampleLabel(p)),
            )}
            <ListSubheader>Generated</ListSubheader>
            {item(
              { kind: "city" },
              "Synthetic city",
              "144 buildings standing on the globe",
              unsupported.city,
            )}
          </List>
        )}
        {tab === "ion" && (
          <>
            <div className="viewer-open-row">
              <TextField
                size="small"
                label="Asset id"
                value={ionId}
                inputMode="numeric"
                onChange={(e) => setIonId(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && validAsset) {
                    onOpen({ kind: "ion", asset });
                  }
                }}
              />
              <Button
                variant="outlined"
                disabled={!validAsset}
                onClick={() => onOpen({ kind: "ion", asset })}
              >
                Open asset
              </Button>
            </div>
            <List dense>
              <ListSubheader>Public assets (Sandcastle)</ListSubheader>
              {ION_ASSETS.map(([id, name]) =>
                item({ kind: "ion", asset: Number(id) }, name, `Asset ${id}`),
              )}
            </List>
            <TokenNote
              source={tokenSource}
              onChange={() => {
                onClose();
                openTokenSettings();
              }}
            />
          </>
        )}
        {tab === "itwin" &&
          (shareKeySource !== "none" ? (
            <>
              <div className="viewer-open-row">
                <TextField
                  size="small"
                  label="iModel id"
                  value={imodelId}
                  onChange={(e) => setIModelId(e.target.value)}
                />
                <Button
                  variant="outlined"
                  disabled={!imodelId.trim()}
                  onClick={() =>
                    onOpen({ kind: "imodel", id: imodelId.trim() })
                  }
                >
                  Open iModel
                </Button>
              </div>
              <List dense>
                <ListSubheader>Demo iModels (mesh export)</ListSubheader>
                {IMODELS.map(([id, name]) =>
                  item({ kind: "imodel", id }, name),
                )}
              </List>
              <div className="viewer-token">
                <Typography variant="body-sm" color="textSecondary">
                  iTwin share key in use:{" "}
                  {shareKeySource === "pasted"
                    ? "the one you pasted, kept for this session"
                    : "VITE_ITWIN_SHARE_KEY from .env.local (dev server only)"}
                  .
                </Typography>
                {shareKeySource === "pasted" && (
                  <Button
                    variant="text"
                    size="small"
                    onClick={() => saveShareKey(ITWIN_SHARE_KEY_STORAGE, "")}
                  >
                    Clear key
                  </Button>
                )}
              </div>
            </>
          ) : (
            <>
              <Alert severity="info">
                iModels load with an iTwin share key. Paste one here; it is kept
                for this session only, and no build ever holds it.
              </Alert>
              <ShareKeyField
                label="iTwin share key"
                onUse={(key) => saveShareKey(ITWIN_SHARE_KEY_STORAGE, key)}
              />
            </>
          ))}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Which ion token the assets load with; it's set in Dyno's rail. */
function TokenNote({
  source,
  onChange,
}: {
  source: TokenSource;
  onChange: () => void;
}) {
  const inUse = {
    pasted: "your token",
    env: "VITE_ION_TOKEN from .env.local (dev server only)",
    evaluation: "CesiumJS's evaluation token, for public assets",
    none: "none: ion assets won't load",
  }[source];
  return (
    <div className="viewer-token">
      <Typography variant="body-sm" color="textSecondary">
        Access token in use: {inUse}. Every Dyno view shares it.
      </Typography>
      <Button variant="text" size="small" onClick={onChange}>
        {source === "pasted" ? "Change token" : "Paste a token"}
      </Button>
    </div>
  );
}

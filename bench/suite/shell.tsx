import {
  Alert,
  Badge,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  ListItemIcon,
  ListSubheader,
  ListItemText,
  Menu,
  MenuItem,
  Snackbar,
  Table,
  TableBody,
  TableCell,
  TableRow,
  TextField,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { svgChartBarLarge } from "@stratakit/icons/chart-bar";
import { svgChartLineLarge } from "@stratakit/icons/chart-line";
import { svgClipboardLarge } from "@stratakit/icons/clipboard";
import { svgDashboardLarge } from "@stratakit/icons/dashboard";
import { svgDocumentationLarge } from "@stratakit/icons/documentation";
import { svgDismiss } from "@stratakit/icons/dismiss";
import { svgGlobeLarge } from "@stratakit/icons/globe";
import { svgHelpLarge } from "@stratakit/icons/help";
import { svgImageLarge } from "@stratakit/icons/image";
import { svgKeyboard } from "@stratakit/icons/keyboard";
import { svgLayersLarge } from "@stratakit/icons/layers";
import { svgListLarge } from "@stratakit/icons/list";
import { svgModelCubeLarge } from "@stratakit/icons/model-cube";
import { svgNotificationsLarge } from "@stratakit/icons/notifications";
import { svgPlayCircleLarge } from "@stratakit/icons/play-circle";
import { svgSearchLarge } from "@stratakit/icons/search";
import { svgSettingsLarge } from "@stratakit/icons/settings";
import { Icon } from "@stratakit/mui";
import { unstable_NavigationRail as NavigationRail } from "@stratakit/structures";
import { Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { EXAMPLES } from "../../examples/index.ts";
import { HARNESSES } from "../../lab/pages.ts";
import { loadImageRuns, loadTriage, onTriageChange } from "./attentionFiles.ts";
import { ALERT_METRICS, detectAlerts } from "./changepoints.mjs";
import {
  catalog,
  cellKey,
  cellTitle,
  loadRuns,
  runLabel,
  type Summary,
} from "./data.ts";
import logomark from "./assets/cesium-logomark.svg";
import wordmarkDark from "./assets/Cesium_Logo_Color_Overlay_Light.png";
import wordmarkLight from "./assets/Cesium_Logo_Color_Overlay.png";
import { IonTokenRailItem } from "./IonTokenSettings.tsx";
import {
  DESTINATIONS,
  GROUPS,
  destinationForKey,
  destinationOf,
} from "./rail.ts";
import { useTheme } from "./theme.tsx";
import { useWorkCount } from "./useWork.ts";
import type { WorkCount } from "../../scripts/workBoard.mjs";
import { useRuns } from "./views/common.tsx";
import { FirstRun } from "./views/FirstRun.tsx";
import { worksWithoutRuns } from "./withoutRuns.ts";

/**
 * Dyno's shell (DESIGN.md): StrataKit's navigation rail grouped by what
 * people come to do (rail.ts: needs a look, results, look, experiment;
 * dividers between groups), with counts on the queues; the footer's
 * Getting started, ion token (IonTokenSettings.tsx) and Settings (theme,
 * keyboard shortcuts); a command palette (Ctrl/⌘ K) over views, scenes,
 * runs, examples and Lab pages; keyboard shortcuts (g then a letter; / to
 * search; ? for the list); and messages after actions. Views render their
 * own page header (views/common.tsx `Page`) into the outlet.
 */

/** Each rail item's icon (a destination without one shows a list). */
const iconOf = (to: string) => ICONS[to] ?? svgListLarge;
const ICONS: Record<string, string> = {
  "/work": svgClipboardLarge,
  "/overview": svgDashboardLarge,
  "/alerts": svgNotificationsLarge,
  "/images": svgImageLarge,
  "/trends": svgChartLineLarge,
  "/runs": svgListLarge,
  "/scenes": svgLayersLarge,
  "/viewer": svgGlobeLarge,
  "/examples": svgPlayCircleLarge,
  "/analysis": svgChartBarLarge,
  "/lab": svgModelCubeLarge,
  "/docs": svgDocumentationLarge,
};

export function ShellPending() {
  return (
    <div className="shell-pending" role="status">
      <CircularProgress size={20} />
      <Typography variant="body-md">Loading runs…</Typography>
    </div>
  );
}

export function ShellError({ error }: { error: unknown }) {
  return (
    <Alert severity="error" className="shell-error">
      Dyno could not read the results ({String(error)}). It reads them through
      the dev server: run <code>npm run dev</code> at the repository root.
    </Alert>
  );
}

/** The views that read the runs; a machine with none gets the first run. */
export function RunsLayout() {
  const { summaries } = useRuns();
  const path = useRouterState({ select: (s) => s.location.pathname });
  return summaries.length || worksWithoutRuns(path) ? <Outlet /> : <FirstRun />;
}

/**
 * The page's runs for the rail's counts and the palette, empty until they
 * arrive. The shell never waits for them (`loadRuns` is cached, so views
 * that read them cost no extra fetches).
 */
function useSummaries(): Summary[] {
  const [summaries, setSummaries] = useState<Summary[]>([]);
  useEffect(() => {
    let canceled = false;
    loadRuns().then(
      (runs) => {
        if (!canceled) {
          setSummaries(runs.summaries);
        }
      },
      () => {
        // The runs' own views show the error.
      },
    );
    return () => {
      canceled = true;
    };
  }, []);
  return summaries;
}

/** Things to look at: untriaged regressions, images to review. */
function useAttention(summaries: Summary[]): {
  alerts: number;
  images: number;
} {
  const [counts, setCounts] = useState({ alerts: 0, images: 0 });
  // Alerts updates the triage cache after a save: count again.
  const [triageTick, setTriageTick] = useState(0);
  useEffect(() => onTriageChange(() => setTriageTick((n) => n + 1)), []);
  useEffect(() => {
    let canceled = false;
    void (async () => {
      const triage = await loadTriage();
      const alerts = detectAlerts(summaries, ALERT_METRICS).filter(
        (a) =>
          a.kind === "regression" && (triage[a.id]?.status ?? "new") === "new",
      );
      let images = 0;
      try {
        const [latest] = await loadImageRuns();
        if (latest) {
          const run = await (
            await fetch(`/bench-results/images/${latest}`)
          ).json();
          images = run.checks.filter(
            (c: { status: string; approved?: boolean; review?: unknown }) =>
              (c.status === "changed" || c.status === "new") &&
              !c.approved &&
              !c.review,
          ).length;
        }
      } catch {
        // No image checks yet.
      }
      // One per change across scenes, as the Alerts view groups them.
      const groups = new Set(
        alerts.map(
          (a) =>
            `${a.metric}|${a.config}|${a.range.from.commit}|${a.range.to.commit}`,
        ),
      );
      if (!canceled) {
        setCounts({ alerts: groups.size, images });
      }
    })();
    return () => {
      canceled = true;
    };
  }, [summaries, triageTick]);
  return counts;
}

export function Shell() {
  const summaries = useSummaries();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const { choice, scheme, setChoice } = useTheme();
  // The rail as people left it; on a phone it starts folded, opens over
  // the page, and folds again after a pick.
  const narrow = useMediaQuery("(max-width: 600px)");
  const [stored, setStored] = useState(
    () => localStorage.getItem("dyno.rail") === "expanded",
  );
  const [open, setOpen] = useState(false);
  // The folded rail's width, held in its place while it opens over the page.
  const [folded, setFolded] = useState(0);
  const expanded = narrow ? open : stored;
  const setExpanded = (v: boolean) => {
    if (narrow) {
      if (v) {
        setFolded(
          document.querySelector(".rail")?.getBoundingClientRect().width ?? 0,
        );
      }
      setOpen(v);
    } else {
      setStored(v);
      localStorage.setItem("dyno.rail", v ? "expanded" : "collapsed");
    }
  };
  useEffect(() => setOpen(false), [path, narrow]);
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [settings, setSettings] = useState<HTMLElement | null>(null);
  const [message, setMessage] = useState<{
    id: number;
    text: string;
    tone: string;
  }>();
  const main = useRef<HTMLElement>(null);
  const attention = useAttention(summaries);
  // The light read (/work-api/count.json): every page shows the rail, and
  // none but Work waits on or starts the board's whole read.
  const work = useWorkCount().count;
  // Decisions the owner can answer now (none before them still open).
  const ownerDecisions = work?.owner_decisions ?? 0;
  const active = destinationOf(path);

  useEffect(() => {
    const harness = path.startsWith("/lab/")
      ? HARNESSES.find((h) => `/lab/${h.id}` === path)
      : undefined;
    const example = path.startsWith("/examples/")
      ? EXAMPLES.find((x) => `/examples/${x.id}` === path)
      : undefined;
    const name = harness?.title ?? example?.title ?? active?.label;
    document.title = name ? `${name} · Dyno` : "Dyno";
  }, [path, active]);

  // Messages from any view (toast.ts).
  useEffect(() => {
    let next = 0;
    const on = (e: Event) => {
      const { message: text, tone } = (e as CustomEvent).detail;
      setMessage({ id: ++next, text, tone });
    };
    addEventListener("dyno:toast", on);
    return () => removeEventListener("dyno:toast", on);
  }, []);

  // Keyboard: Ctrl/⌘ K, g + letter, /, ?.
  useEffect(() => {
    let pendingG = 0;
    const typing = (t: EventTarget | null) =>
      t instanceof HTMLElement &&
      (t.isContentEditable ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) ||
        t.closest('[role="listbox"], [role="menu"], [role="dialog"]') !== null);
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((v) => !v);
        return;
      }
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (e.key === "?") {
        setShortcuts(true);
      } else if (e.key === "/") {
        const search = main.current?.querySelector<HTMLInputElement>(
          'input[type="search"]',
        );
        if (search) {
          e.preventDefault();
          search.focus();
        }
      } else if (e.key === "g") {
        pendingG = Date.now();
      } else if (Date.now() - pendingG < 1200) {
        const d = destinationForKey(e.key);
        if (d) {
          void navigate({ to: d.to });
        }
        pendingG = 0;
      }
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [navigate]);

  const count = (to: string) =>
    to === "/work"
      ? ownerDecisions
      : to === "/alerts"
        ? attention.alerts
        : to === "/images"
          ? attention.images
          : 0;
  /** What each count says, for screen readers. */
  const countLabel = (to: string, n: number) =>
    to === "/work"
      ? `${n} ${n === 1 ? "decision" : "decisions"} waiting on the owner`
      : `${n} to look at`;

  return (
    <div className="shell">
      <NavigationRail.Root
        expanded={expanded}
        setExpanded={setExpanded}
        className={narrow && open ? "rail rail-over" : "rail"}
      >
        <NavigationRail.Header>
          <a
            href="#/overview"
            className="brand"
            aria-label="Cesium Dyno, overview"
          >
            {expanded ? (
              <>
                <img
                  src={scheme === "dark" ? wordmarkDark : wordmarkLight}
                  alt=""
                  className="brand-wordmark"
                />
                <span className="brand-name">Dyno</span>
              </>
            ) : (
              <img src={logomark} alt="" className="brand-mark" />
            )}
          </a>
          <NavigationRail.ToggleButton />
        </NavigationRail.Header>
        <NavigationRail.Content>
          <NavigationRail.List>
            <NavigationRail.ListItem>
              <NavigationRail.Button
                icon={svgSearchLarge}
                label="Go to… (Ctrl K)"
                onClick={() => setPalette(true)}
              />
            </NavigationRail.ListItem>
          </NavigationRail.List>
          {GROUPS.map((group, i) => (
            <div key={i} className="rail-group">
              <Divider role="presentation" />
              <NavigationRail.List>
                {group.map((d) => {
                  const n = count(d.to);
                  return (
                    <NavigationRail.ListItem key={d.to}>
                      <NavigationRail.Anchor
                        href={`#${d.to}`}
                        icon={
                          n && !expanded ? (
                            <Badge
                              variant="dot"
                              color={d.to === "/alerts" ? "error" : "warning"}
                            >
                              <Icon href={iconOf(d.to)} size="large" />
                            </Badge>
                          ) : (
                            iconOf(d.to)
                          )
                        }
                        label={d.label}
                        active={active === d}
                        suffix={
                          n ? (
                            <Badge
                              badgeContent={n}
                              variant="inline"
                              color={d.to === "/alerts" ? "error" : "warning"}
                              size="small"
                              aria-label={countLabel(d.to, n)}
                            />
                          ) : undefined
                        }
                      />
                    </NavigationRail.ListItem>
                  );
                })}
              </NavigationRail.List>
            </div>
          ))}
          <NavigationRail.Footer>
            <NavigationRail.List>
              <NavigationRail.ListItem>
                <NavigationRail.Anchor
                  href="#/start"
                  icon={svgHelpLarge}
                  label="Getting started"
                  active={path === "/start"}
                />
              </NavigationRail.ListItem>
              <IonTokenRailItem expanded={expanded} />
              <NavigationRail.ListItem>
                <NavigationRail.Button
                  icon={svgSettingsLarge}
                  label="Settings"
                  aria-haspopup="menu"
                  aria-expanded={!!settings}
                  onClick={(e) => setSettings(e.currentTarget)}
                />
                <Menu
                  open={!!settings}
                  anchorEl={settings}
                  onClose={() => setSettings(null)}
                  anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                  transformOrigin={{ vertical: "bottom", horizontal: "left" }}
                >
                  <ListSubheader>Theme</ListSubheader>
                  {(["system", "light", "dark"] as const).map((c) => (
                    <MenuItem
                      key={c}
                      role="menuitemradio"
                      aria-checked={choice === c}
                      onClick={() => {
                        setChoice(c);
                        setSettings(null);
                      }}
                    >
                      <ListItemText primary={THEME_NAMES[c]} />
                    </MenuItem>
                  ))}
                  <Divider />
                  <MenuItem
                    onClick={() => {
                      setSettings(null);
                      setShortcuts(true);
                    }}
                  >
                    <ListItemIcon>
                      <Icon href={svgKeyboard} />
                    </ListItemIcon>
                    <ListItemText primary="Keyboard shortcuts" />
                    <kbd className="menu-kbd">?</kbd>
                  </MenuItem>
                </Menu>
              </NavigationRail.ListItem>
            </NavigationRail.List>
          </NavigationRail.Footer>
        </NavigationRail.Content>
      </NavigationRail.Root>

      {narrow && open && (
        <>
          <div className="rail-spacer" style={{ width: folded }} />
          <div
            className="rail-scrim"
            aria-hidden="true"
            onClick={() => setOpen(false)}
          />
        </>
      )}
      <main
        ref={main}
        className={`content viz ${scheme}`}
        aria-label={active?.label ?? "Dyno"}
      >
        <Outlet />
      </main>

      <CommandPalette
        open={palette}
        onClose={() => setPalette(false)}
        summaries={summaries}
        workItems={work?.items}
      />
      <Dialog open={shortcuts} onClose={() => setShortcuts(false)}>
        <DialogTitle>Keyboard shortcuts</DialogTitle>
        <DialogContent>
          <Table size="small" className="shortcuts">
            <TableBody>
              <TableRow>
                <TableCell>
                  <kbd>Ctrl</kbd> <kbd>K</kbd>
                </TableCell>
                <TableCell>
                  Go to a view, scene, run, example, Lab page or work item
                </TableCell>
              </TableRow>
              {DESTINATIONS.map((d) => (
                <TableRow key={d.to}>
                  <TableCell>
                    <kbd>g</kbd> <kbd>{d.key}</kbd>
                  </TableCell>
                  <TableCell>{d.label}</TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell>
                  <kbd>/</kbd>
                </TableCell>
                <TableCell>Search this page</TableCell>
              </TableRow>
              <TableRow>
                <TableCell>
                  <kbd>?</kbd>
                </TableCell>
                <TableCell>This list</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </DialogContent>
      </Dialog>
      <Snackbar
        key={message?.id}
        open={!!message}
        autoHideDuration={4000}
        onClose={() => setMessage(undefined)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
      >
        <Alert
          severity={message?.tone === "bad" ? "error" : "success"}
          action={
            <IconButton label="Dismiss" onClick={() => setMessage(undefined)}>
              <Icon href={svgDismiss} />
            </IconButton>
          }
        >
          {message?.text}
        </Alert>
      </Snackbar>
    </div>
  );
}

const THEME_NAMES = {
  system: "Same as the system",
  light: "Light",
  dark: "Dark",
} as const;

interface Item {
  label: string;
  kind: string;
  to: string;
  params?: Record<string, string>;
  search?: Record<string, string>;
  /** More words to match ("machines" finds the Overview). */
  words?: string;
}

function CommandPalette({
  open,
  onClose,
  summaries,
  workItems,
}: {
  open: boolean;
  onClose: () => void;
  summaries: Summary[];
  workItems?: WorkCount["items"];
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const items = useMemo<Item[]>(() => {
    const out: Item[] = DESTINATIONS.map((d) => ({
      label: d.label,
      kind: "view",
      to: d.to,
      words: d.hint,
    }));
    // Every catalog scene (its page opens with it live), then any a run
    // measured under another scenario.
    const scenes = new Map<string, string>(
      catalog.scenes.map((s) => [s.id, s.title]),
    );
    for (const s of summaries) {
      for (const c of s.scenes) {
        scenes.set(cellKey(c), cellTitle(c));
      }
    }
    for (const [scene, title] of scenes) {
      out.push({
        label: title,
        kind: "scene",
        to: "/scenes/$scene",
        params: { scene },
        words: "live side by side compare engines",
      });
    }
    for (const x of EXAMPLES) {
      out.push({
        label: x.title,
        kind: "example",
        to: "/examples/$id",
        params: { id: x.id },
      });
    }
    for (const h of HARNESSES) {
      out.push({
        label: h.title,
        kind: "Lab",
        to: "/lab/$id",
        params: { id: h.id },
      });
    }
    for (const s of [...summaries].reverse()) {
      out.push({
        label: runLabel(s),
        kind: "run",
        to: "/runs/$run",
        params: { run: s.name },
      });
    }
    // Work items last: there are hundreds, so they show when searched for.
    for (const it of workItems ?? []) {
      out.push({
        label: `${it.id} ${it.title}`,
        kind: it.kind === "work" ? "item" : it.kind,
        to: "/work",
        search: { item: it.id },
      });
    }
    return out;
  }, [summaries, workItems]);
  const q = query.trim().toLowerCase();
  const matches = (
    q
      ? items.filter((i) =>
          `${i.label} ${i.kind} ${i.words ?? ""}`.toLowerCase().includes(q),
        )
      : items
  ).slice(0, 40);
  useEffect(() => setActive(0), [query, open]);
  const choose = (item?: Item) => {
    if (item) {
      onClose();
      setQuery("");
      void navigate({
        to: item.to,
        params: item.params,
        search: item.search,
      } as never);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Go to</DialogTitle>
      <DialogContent>
        <TextField
          autoFocus
          fullWidth
          type="search"
          placeholder="A view, a scene, a run, a Lab page or a CS item"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(matches.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter") {
              choose(matches[active]);
            }
          }}
          slotProps={{ htmlInput: { "aria-label": "Go to" } }}
        />
        <div role="listbox" aria-label="Results" className="palette-list">
          {matches.map((item, i) => (
            <button
              key={`${item.kind}:${item.label}`}
              role="option"
              aria-selected={i === active}
              className="palette-item"
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(item)}
            >
              <span>{item.label}</span>
              <Typography variant="caption-md" color="textSecondary">
                {item.kind}
              </Typography>
            </button>
          ))}
          {!matches.length && (
            <Typography variant="body-md" color="textSecondary">
              Nothing matches.
            </Typography>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

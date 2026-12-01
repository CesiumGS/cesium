import { Button, Typography } from "@mui/material";
import { svgPlay } from "@stratakit/icons/play";
import { Icon } from "@stratakit/mui";
import { useEffect, useRef, useState } from "react";
import {
  MODELS,
  NextViewerHost,
  type ViewSettings,
  type ViewerHost,
} from "./viewerHost.ts";

/**
 * The live viewer on the Docs page, where the handbook's recorded reel used to
 * be (CS-1145): Dyno's own viewer host (viewerHost.ts, the page the Viewer
 * uses) on one sample model, started only when the reader asks, and torn down
 * when the page goes. It makes no GPU device until then. A lost device stops
 * it with the reason; it doesn't retry.
 */

const SETTINGS: ViewSettings = {
  policy: "budgeted",
  sse: 16,
  terrain: false,
  globe: true,
  unlit: false,
  continuous: false,
  split: false,
  overview: false,
};

type Phase =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "running" }
  | { kind: "failed"; why: string };

const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export function DocsViewer() {
  const stage = useRef<HTMLDivElement>(null);
  const host = useRef<ViewerHost>(undefined);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  // Set when the reader leaves while the engine is still starting.
  const gone = useRef(false);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      host.current?.destroy();
      host.current = undefined;
    };
  }, []);

  const start = async () => {
    const gpu = (navigator as Navigator & { gpu?: GPU }).gpu;
    if (!gpu || !(await gpu.requestAdapter().catch(() => null))) {
      setPhase({
        kind: "failed",
        why: "This browser offers no WebGPU adapter here.",
      });
      return;
    }
    setPhase({ kind: "starting" });
    try {
      const made = await NextViewerHost.create(stage.current!, SETTINGS, {
        ion: false,
      });
      if (gone.current) {
        made.destroy();
        return;
      }
      host.current = made;
      await made.load({ kind: "model", path: MODELS[0]! }, SETTINGS);
      if (!gone.current) {
        setPhase({ kind: "running" });
      }
    } catch (error) {
      host.current?.destroy();
      host.current = undefined;
      if (!gone.current) {
        setPhase({ kind: "failed", why: message(error) });
      }
    }
  };

  return (
    <div className="docs-viewer">
      <Typography variant="body-md" render={<p />}>
        This is the engine, live, in this page: Dyno&apos;s viewer on a sample
        model. Drag to turn the camera. It starts when you ask and uses your GPU
        until you leave the page. The Viewer in the rail loads any content in
        either engine.
      </Typography>
      <div className="docs-viewer-stage">
        <div className="docs-viewer-engine" ref={stage} />
        {phase.kind === "running" ? null : (
          <div className="docs-viewer-cover">
            {phase.kind === "failed" ? (
              <p role="alert">
                The viewer couldn&apos;t start: {phase.why} It doesn&apos;t
                retry; reload the page to try again.
              </p>
            ) : (
              <Button
                variant="contained"
                disabled={phase.kind === "starting"}
                onClick={() => void start()}
                startIcon={<Icon href={svgPlay} />}
              >
                {phase.kind === "starting" ? "Starting…" : "Run the viewer"}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

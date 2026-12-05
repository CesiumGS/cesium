// The ion slots that hold a model (CS-1746; DESIGN.md "Long models"): one
// row each, the row a button that loads the model and flies there, and under
// it the slot's state. A loaded model says what its own tileset.json says
// about its frame, each fact with the place it was read, and "Can't tell"
// where it says nothing. A model that didn't load says why, with Try again.
// An empty slot has no row.
import {
  Alert,
  Badge,
  Button,
  CircularProgress,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { svgAirplane } from "@stratakit/icons/airplane";
import { svgRetry } from "@stratakit/icons/retry";
import { Icon } from "@stratakit/mui";
import { useId } from "react";
import type { SlotFact, SlotView } from "../ionSlot.ts";
import type { PanelActions } from "./model.ts";

/** What the model's own file says about its frame, one fact and its source each. */
function SlotFacts({ facts }: { facts: readonly SlotFact[] }) {
  return (
    <dl className="dg-facts dg-slot-facts">
      {facts.map((f) => (
        <div key={f.label} className="dg-slot-fact">
          <dt>{f.label}</dt>
          <dd>
            <span className={f.unknown ? "dg-slot-unknown" : "dg-num"}>
              {f.value}
            </span>
            <span className="dg-slot-source dg-muted">Source: {f.source}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function LongModels({
  slots,
  actions,
}: {
  slots: readonly SlotView[];
  actions: PanelActions;
}) {
  const id = useId();
  // Under reduced motion a loading slot shows still text, not a spinner.
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  if (slots.length === 0) {
    return null;
  }
  return (
    <section className="dg-section" aria-labelledby={`${id}-h`}>
      <Typography variant="subtitle-md" render={<h2 id={`${id}-h`} />}>
        Long models
      </Typography>
      <ul className="dg-sites">
        {slots.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              className={`dg-site${s.selected ? " selected" : ""}`}
              aria-current={s.selected ? "true" : undefined}
              aria-label={`Fly to ${s.label}: ${s.row}`}
              onClick={() => actions.openSlot(s.id)}
            >
              <span className="dg-site-text">
                <span className="dg-site-name">{s.label}</span>
                <span className="dg-site-meta dg-num">{s.row}</span>
              </span>
              {s.state.kind === "failed" && (
                <Badge
                  variant="inline"
                  size="small"
                  color="warning"
                  className="dg-badge"
                  badgeContent="Not loaded"
                />
              )}
              <span className="dg-site-go" aria-hidden>
                {s.state.kind === "loading" ? (
                  still ? (
                    <span className="dg-loading-still">Loading</span>
                  ) : (
                    <CircularProgress size={12} />
                  )
                ) : (
                  <Icon href={svgAirplane} />
                )}
              </span>
            </button>
            {s.state.kind === "failed" && (
              <Alert
                severity="warning"
                className="dg-slot-note"
                role="alert"
                action={
                  <Button
                    size="small"
                    onClick={() => actions.openSlot(s.id)}
                    startIcon={<Icon href={svgRetry} aria-hidden />}
                  >
                    Try again
                  </Button>
                }
              >
                {s.state.message}
              </Alert>
            )}
            {s.state.kind === "loaded" && (
              <>
                <SlotFacts facts={s.state.facts} />
                <p className="dg-slot-aside dg-muted">
                  The placement switch and the legend describe the selected site
                  above, not this model: it has one placement.
                </p>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

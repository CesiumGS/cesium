import { Alert, AlertTitle, Button } from "@mui/material";
import "./docs.css";
import type { FiguresNotice } from "./docsFigures.ts";

/**
 * The notice above the Docs page's content when its figures aren't current
 * (CS-1774; DESIGN.md, "The figures"): from which build they are, why they
 * weren't rebuilt, and what happens next. It sits in the page's content
 * column, and reads as a status: the page keeps working under it. It imports
 * no figures, so the gate can render it before the tabs load.
 */
export function DocsNotice({
  notice,
  rebuild,
}: {
  notice: FiguresNotice;
  /** "Rebuild now": only offered while a build is allowed. */
  rebuild: () => void;
}) {
  return (
    <div className="docs-notice">
      <Alert
        severity="info"
        role="status"
        action={
          notice.canRebuild ? (
            <Button variant="outlined" size="small" onClick={rebuild}>
              Rebuild now
            </Button>
          ) : undefined
        }
      >
        <AlertTitle>{notice.title}</AlertTitle>
        {notice.detail}
      </Alert>
    </div>
  );
}

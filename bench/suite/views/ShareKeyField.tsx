import { Button, TextField } from "@mui/material";
import { useState } from "react";

/**
 * Whether this browser masks a text input's characters with
 * `-webkit-text-security` (Chromium and Safari do). Without it the field
 * hides its text another way (below).
 */
const textSecurity = (): boolean =>
  typeof CSS !== "undefined" &&
  typeof CSS.supports === "function" &&
  CSS.supports("-webkit-text-security", "disc");

/**
 * A field to paste a share key into (CS-359). It is a text input masked
 * with CSS, not a password field: the browser's password manager looks only
 * at password fields, so it never offers to save the key, however the
 * field is submitted or goes away. No `<form>` either, and Enter is handled
 * on the input. Where `-webkit-text-security` is missing, the text is
 * transparent and the field says how many characters it holds instead.
 * `onUse` gets the trimmed key; the field clears after.
 */
export function ShareKeyField({
  label,
  onUse,
}: {
  label: string;
  onUse: (key: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [masked] = useState(textSecurity);
  const use = () => {
    const key = draft.trim();
    if (key) {
      onUse(key);
      setDraft("");
    }
  };
  return (
    <div className="viewer-open-row viewer-open-key">
      <TextField
        size="small"
        type="text"
        label={label}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            use();
          }
        }}
        helperText={
          !masked && draft
            ? `${draft.length} characters pasted, hidden`
            : undefined
        }
        slotProps={{
          htmlInput: {
            autoComplete: "off",
            spellCheck: false,
            autoCapitalize: "off",
            // viewer.css masks it: -webkit-text-security, or transparent text.
            "data-masked": masked ? "text-security" : "transparent",
          },
        }}
      />
      <Button variant="outlined" disabled={!draft.trim()} onClick={use}>
        Use key
      </Button>
    </div>
  );
}

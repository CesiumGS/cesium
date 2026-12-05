/**
 * Whether this browser masks a text input's characters with
 * `-webkit-text-security` (Chromium and Safari do). Without it a masked
 * field hides its text another way: transparent, with a count of the
 * characters instead. Secret fields (the share keys, the ion token) are text
 * inputs masked this way, never `type="password"`, so the browser's password
 * manager never offers to save what they hold.
 */
export const textSecurity = (): boolean =>
  typeof CSS !== "undefined" &&
  typeof CSS.supports === "function" &&
  CSS.supports("-webkit-text-security", "disc");

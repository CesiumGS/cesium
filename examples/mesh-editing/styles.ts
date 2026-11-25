/** The mesh editing sample's styles: its side panel, from the gallery's StrataKit tokens, and the status line over the view. */
export const CSS = `
.me-panel {
  --me-fg: var(--stratakit-color-text-neutral-primary, CanvasText);
  --me-muted: var(--stratakit-color-text-neutral-secondary, color-mix(in oklab, CanvasText 65%, transparent));
  --me-line: var(--stratakit-color-border-neutral-base, color-mix(in oklab, CanvasText 18%, transparent));
  --me-field: var(--stratakit-color-bg-page-depth, color-mix(in oklab, CanvasText 6%, transparent));
  --me-hover: color-mix(in oklab, var(--me-fg) 9%, transparent);
  --me-accent: var(--stratakit-color-bg-accent-base, var(--cesium-ui-accent, AccentColor));
  --me-on-accent: var(--stratakit-color-text-accent-on-base, #fff);
  --me-radius: var(--stratakit-radius-md, 6px);
  --me-hover-swatch: #3d8bff;
  --me-select-swatch: #ff6a14;
  display: grid; gap: 18px; color: var(--me-fg);
  font: 400 13px/18px var(--cesium-ui-font, system-ui, sans-serif);
}
.me-panel :where(button, select) { font: inherit; color: inherit; }
.me-panel section { display: grid; gap: 8px; }
.me-panel h3 {
  margin: 0; font-size: 11px; line-height: 16px; font-weight: 600; letter-spacing: .04em;
  text-transform: uppercase; color: var(--me-muted);
}
.me-panel p { margin: 0; }
.me-hint { color: var(--me-muted); font-size: 12px; line-height: 17px; }
.me-hint kbd, .me-panel kbd {
  font: 500 11px/16px var(--cesium-ui-mono, ui-monospace, monospace); padding: 0 4px;
  border: 1px solid var(--me-line); border-radius: 3px; background: var(--me-field);
}
.me-segmented {
  display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 2px; padding: 2px;
  border: 1px solid var(--me-line); border-radius: var(--me-radius); background: var(--me-field);
}
.me-segmented button {
  display: inline-flex; align-items: center; justify-content: center; text-align: center;
  border: 0; border-radius: 4px; background: transparent; padding: 6px 8px; cursor: pointer;
  font-weight: 500; white-space: nowrap;
}
.me-segmented button:hover { background: var(--me-hover); }
.me-segmented button[aria-pressed="true"] { background: var(--me-accent); color: var(--me-on-accent); }
.me-segmented button .me-key { opacity: .7; font-weight: 400; margin-left: 4px; }
.me-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.me-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 30px;
  padding: 0 10px; border: 1px solid var(--me-line); border-radius: var(--me-radius);
  background: transparent; cursor: pointer; font-weight: 500;
}
.me-btn:hover:not([aria-disabled="true"]) { background: var(--me-hover); }
.me-btn[aria-disabled="true"] { opacity: .45; cursor: default; }
.me-panel :focus-visible { outline: 2px solid var(--cesium-ui-focus, Highlight); outline-offset: 1px; }
.me-select {
  min-height: 30px; padding: 0 8px; border: 1px solid var(--me-line); border-radius: var(--me-radius);
  background: var(--me-field);
}
.me-field { display: grid; grid-template-columns: auto 1fr; gap: 8px; align-items: center; }
.me-card {
  display: grid; gap: 6px; padding: 10px 12px; border: 1px solid var(--me-line);
  border-radius: var(--me-radius); background: var(--me-field);
}
.me-card-title { font-weight: 600; display: flex; align-items: center; gap: 8px; }
.me-swatch { width: 10px; height: 10px; border-radius: 2px; flex: none; }
.me-swatch[data-kind="select"] { background: var(--me-select-swatch); }
.me-swatch[data-kind="hover"] { background: var(--me-hover-swatch); }
.me-table { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 3px 12px; margin: 0; }
.me-table dt { white-space: nowrap; }
.me-table dd { overflow-wrap: anywhere; }
.me-table dt { color: var(--me-muted); }
.me-table dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
.me-cost { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.me-cost th, .me-cost td { padding: 3px 0; vertical-align: top; }
.me-cost thead th { font-size: 11px; font-weight: 600; color: var(--me-muted); text-align: right; }
.me-cost tbody th { font-weight: 400; color: var(--me-muted); text-align: left; padding-right: 10px; }
.me-cost td { text-align: right; padding-left: 10px; }
.me-cost td + td { color: var(--me-muted); }
.me-visually-hidden {
  position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap;
}
.me-nudge { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; }
.me-nudge .me-btn { padding: 0 6px; }
.me-legend { display: flex; flex-wrap: wrap; gap: 4px 14px; color: var(--me-muted); font-size: 12px; }
.me-legend span { display: inline-flex; align-items: center; gap: 6px; }
.me-findings { margin: 0; padding-left: 18px; display: grid; gap: 6px; }
.me-findings li { color: var(--me-fg); }

/* The status line over the view's bottom. */
.me-view:focus-visible { outline: 2px solid var(--cesium-ui-focus, Highlight); outline-offset: -2px; }
.me-view[data-cursor="pointer"] canvas { cursor: pointer; }
.me-view[data-cursor="grabbing"] canvas { cursor: grabbing; }
.me-status {
  position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%); z-index: 2;
  max-width: calc(100% - 24px); box-sizing: border-box; padding: 5px 12px; border-radius: 999px;
  background: color-mix(in oklab, #10131a 82%, transparent); color: #f2f4f8;
  font: 500 12px/16px var(--cesium-ui-font, system-ui, sans-serif); pointer-events: none;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.me-status:empty { display: none; }
`;

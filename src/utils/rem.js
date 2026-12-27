// UI-scale units (Phase 2 WP6, design §9.3). 1rem = 16px × --ui-scale, so
// anything sized with rem() grows with the Interface size setting; 1px
// hairlines stay 1px.
export const REM_PX = 16;
export const rem = (px) =>
  typeof px === "number" ? `${+(px / REM_PX).toFixed(4)}rem` : px;

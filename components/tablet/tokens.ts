/**
 * Layout numbers used only by the tablet screens. Colours, type and radii
 * always come from the shared theme (useTheme / spacing / radius) so tablet
 * and phone stay on the same brand.
 */
export const tablet = {
  /** Width of the landscape sidebar. */
  sidebarWidth: 232,
  /** Horizontal page padding inside tablet screens. */
  pagePadding: 32,
  /** Gap between poster cards in grids. */
  gridGap: 14,
  /** Posters per row: landscape / portrait. */
  homeColumns: { landscape: 7, portrait: 5 },
  browseColumns: { landscape: 6, portrait: 4 },
  /** Width of the list pane in split views (My List, Settings). */
  listPaneWidth: 380,
} as const;

/** Width of one grid cell for `columns` cards across `available` px. */
export function gridItemWidth(available: number, columns: number, gap: number = tablet.gridGap) {
  return Math.floor((available - gap * (columns - 1)) / columns);
}

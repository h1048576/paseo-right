export const OVERVIEW_TITLE = "概览";

/** The tab, the Command Center item and the header button all carry this glyph. */
export const OVERVIEW_ICON = "SquareMenu";

/** The panel's id as `layout.open` takes it: a bare id is the calling plugin's own panel. */
export const OVERVIEW_PANEL = "overview";

/** The same panel as the layout names it, `<plugin id>/overview`. The panel corrects it once mounted. */
let overviewPanelId = "paseo-right/overview";

export function rememberOverviewPanel(panelId: string): void {
  overviewPanelId = panelId;
}

export function layoutPanelId(): string {
  return overviewPanelId;
}

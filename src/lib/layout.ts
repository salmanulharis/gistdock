/**
 * Design B (1.2) layout rules. Pure functions, unit-tested in layout.test.ts.
 * See docs/NEXT_STEPS.md §1.3 for the approved rule.
 */

/** Minimum reader width that keeps the gist sidebar docked beside it. */
export const SIDEBAR_READER_MIN = 580;
/** Reader width that must remain for Comments / History / Info to sit beside it. */
export const READER_MIN_WITH_DETAILS = 640;
/** Extra space needed before switching from "in place" back to "side by side". */
export const DETAILS_HYSTERESIS = 24;

export type DetailsMode = "side" | "replace";

/** The sidebar stays docked while the reader keeps at least 580 px (about 900 px windows). */
export function sidebarFits(windowWidth: number, sidebarWidth: number): boolean {
  return windowWidth - sidebarWidth >= SIDEBAR_READER_MIN;
}

/**
 * Where the details go, from the space actually available beside the sidebar
 * (the reader area's own width), never from the window width alone.
 * Side by side when space ≥ panel + 640; back from "in place" only with 24 px to spare.
 */
export function detailsMode(space: number, panelWidth: number, previous: DetailsMode | null): DetailsMode {
  const need = panelWidth + READER_MIN_WITH_DETAILS;
  if (previous === "replace") return space >= need + DETAILS_HYSTERESIS ? "side" : "replace";
  return space >= need ? "side" : "replace";
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Largest sidebar width that still leaves the reader its minimum. */
export function maxSidebarWidth(windowWidth: number, hardMax: number, hardMin: number): number {
  return Math.max(hardMin, Math.min(hardMax, windowWidth - SIDEBAR_READER_MIN));
}

/** Largest docked panel width that keeps the reader at 640 px (dragging never flips the mode). */
export function maxPanelWidth(space: number, hardMax: number, hardMin: number): number {
  return Math.max(hardMin, Math.min(hardMax, space - READER_MIN_WITH_DETAILS));
}

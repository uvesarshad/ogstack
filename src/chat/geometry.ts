// Floating bar geometry (audit A79): keep the bar fully reachable after a
// window resize, on show and on restore. Pure helpers; BarChat applies them.

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const VIEWPORT_MARGIN = 8;
export const MIN_CARD_WIDTH = 280;
export const MIN_CARD_HEIGHT = 160;

/** Size that fits the viewport (never below the minimums unless the viewport itself is smaller). */
export function clampSize(width: number, height: number, vw: number, vh: number): { width: number; height: number } {
  const maxW = Math.max(0, vw - 2 * VIEWPORT_MARGIN);
  const maxH = Math.max(0, vh - 2 * VIEWPORT_MARGIN);
  return {
    width: Math.min(Math.max(width, Math.min(MIN_CARD_WIDTH, maxW)), maxW),
    height: Math.min(Math.max(height, Math.min(MIN_CARD_HEIGHT, maxH)), maxH),
  };
}

/** Position + size fully inside the viewport. */
export function clampBox(box: Box, vw: number, vh: number): Box {
  const { width, height } = clampSize(box.width, box.height, vw, vh);
  const maxLeft = Math.max(VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN);
  const maxTop = Math.max(VIEWPORT_MARGIN, vh - height - VIEWPORT_MARGIN);
  return {
    left: Math.min(Math.max(box.left, VIEWPORT_MARGIN), maxLeft),
    top: Math.min(Math.max(box.top, VIEWPORT_MARGIN), maxTop),
    width,
    height,
  };
}

export function sameBox(a: Box, b: Box): boolean {
  return Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;
}

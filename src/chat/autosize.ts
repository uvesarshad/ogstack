// Grow a textarea with its content, up to a cap. The height is reset to "auto"
// through a stylesheet class (so scrollHeight reflects the content), measured,
// then pinned to the computed pixel height.
const MEASURE_CLASS = "gstack-autosize-measure";

export function autosizeTextarea(el: HTMLElement, maxPx = 120): void {
  el.classList.add(MEASURE_CLASS);
  const height = Math.min(el.scrollHeight, maxPx);
  el.classList.remove(MEASURE_CLASS);
  el.style.height = `${height}px`;
}

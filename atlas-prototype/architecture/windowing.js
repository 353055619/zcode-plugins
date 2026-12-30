// A vertically sorted index keeps scrolling independent of the total row count.
export function indexRows(items) {
  const sorted = items.slice().sort((a, b) => a.y - b.y);
  function lower(y) {
    let a = 0,
      b = sorted.length;
    while (a < b) {
      const mid = (a + b) >>> 1;
      if (sorted[mid].y < y) a = mid + 1;
      else b = mid;
    }
    return a;
  }
  return (start, end) => sorted.slice(lower(start), lower(end));
}
export function visibleRange(top, height, scale, total) {
  const step = 384;
  const start = Math.max(0, Math.floor(-top / scale / step) * step - step);
  return [
    Math.min(start, total),
    Math.max(
      0,
      Math.min(
        total + 20,
        Math.ceil((height - top) / scale / step) * step + step,
      ),
    ),
  ];
}

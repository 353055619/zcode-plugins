const pad = (n: number) => String(n).padStart(2, "0");

/** 本地日期，offset 为相对今天的天数。 */
export function localDay(offset = 0, now = new Date()): string {
  const date = new Date(now);
  date.setDate(date.getDate() + offset);
  return (
    date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate())
  );
}

export function today(): string {
  return localDay();
}

/** 校验 YYYY-MM-DD 且是真实存在的日期。 */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return (
    date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d
  );
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function formatCount(value: number | null): string {
  return value === null ? "—" : value.toLocaleString("en-US");
}

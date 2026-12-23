/**
 * "Viewed today" / "Viewed yesterday" / "Viewed on 01 Dec 2026" in the browser's local time.
 * Returns '' for missing or unparseable dates, so no invalid dates ever reach the UI.
 */
export function activityLabel(verb: string, value: any): string {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(d)) / 86400000);
  if (diff === 0) return `${verb} today`;
  if (diff === 1) return `${verb} yesterday`;
  const text = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  return `${verb} on ${text}`;
}

/** Sort helper: newest first; rows without a valid date go last. */
export function byNewest<T>(get: (row: T) => any) {
  return (a: T, b: T) => {
    const ta = new Date(get(a)).getTime() || 0;
    const tb = new Date(get(b)).getTime() || 0;
    return tb - ta;
  };
}

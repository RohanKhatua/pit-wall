/** 85.407 → "1:25.407" */
export function lapTime(seconds: number | null | undefined): string {
  if (seconds == null) return '–';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return m > 0 ? `${m}:${s.toFixed(3).padStart(6, '0')}` : s.toFixed(3);
}

/** 2.345 → "2.3 s" */
export const secs = (x: number | null | undefined, digits = 1) => (x == null ? '–' : `${x.toFixed(digits)} s`);

/** Signed gap: 1.2 → "+1.2 s", -0.4 → "−0.4 s" */
export const signed = (x: number, digits = 1) => `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(digits)} s`;

export const raceDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

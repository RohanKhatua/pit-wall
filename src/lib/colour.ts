import type { Compound, DriverRace } from '../../shared/race';

const channel = (c: number) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

const contrastOnWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);

/**
 * The team's colour, darkened just enough to read as a 2px line on white paper.
 * Team colours like Mercedes teal or Haas grey vanish on white otherwise.
 */
export function inkColour(hex: string, minContrast = 2.6): string {
  let n = parseInt(hex.slice(1), 16);
  let [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  let out = hex;
  for (let i = 0; i < 20 && contrastOnWhite(out) < minContrast; i++) {
    [r, g, b] = [r * 0.9, g * 0.9, b * 0.9];
    n = (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
    out = `#${n.toString(16).padStart(6, '0')}`;
  }
  return out;
}

export interface DriverStyle {
  colour: string;
  /** Teammates share a colour, so the second car of each team gets a dashed line. */
  dashed: boolean;
}

export function driverStyles(drivers: DriverRace[]): Map<number, DriverStyle> {
  const seenTeams = new Set<string>();
  const out = new Map<number, DriverStyle>();
  for (const d of drivers) {
    out.set(d.number, { colour: inkColour(d.colour), dashed: seenTeams.has(d.team) });
    seenTeams.add(d.team);
  }
  return out;
}

export const COMPOUND: Record<Compound, { fill: string; text: string; label: string; letter: string }> = {
  SOFT: { fill: '#e10600', text: '#ffffff', label: 'Soft', letter: 'S' },
  MEDIUM: { fill: '#ffd12e', text: '#000000', label: 'Medium', letter: 'M' },
  HARD: { fill: '#ffffff', text: '#000000', label: 'Hard', letter: 'H' },
  INTERMEDIATE: { fill: '#2f9e44', text: '#ffffff', label: 'Intermediate', letter: 'I' },
  WET: { fill: '#1864ab', text: '#ffffff', label: 'Wet', letter: 'W' },
  UNKNOWN: { fill: '#bdbdbd', text: '#000000', label: 'Unknown', letter: '?' },
};

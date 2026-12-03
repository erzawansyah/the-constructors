/**
 * Test helper: oklch to sRGB luminance and WCAG 2.x contrast.
 * Method: oklch -> oklab -> linear sRGB (Ottosson matrices), each channel
 * clipped to [0, 1] (gamut clip), relative luminance per WCAG 2.x.
 */

export type Lab = { L: number; a: number; b: number };

const OKLCH = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/;

/** Parses `oklch(L C H)`. Throws on any other form (alpha, percent, other space). */
export function parseOklch(value: string): Lab {
  const m = OKLCH.exec(value.trim());
  if (m === null) {
    throw new Error(`Cannot read colour value "${value}" as oklch(L C H).`);
  }
  const L = Number(m[1]);
  const C = Number(m[2]);
  const h = (Number(m[3]) * Math.PI) / 180;
  return { L, a: C * Math.cos(h), b: C * Math.sin(h) };
}

export function linearSrgb({ L, a, b }: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb: [number, number, number] = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return rgb.map((c) => Math.min(1, Math.max(0, c))) as [number, number, number];
}

export function luminance(lab: Lab): number {
  const [r, g, b] = linearSrgb(lab);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: Lab, b: Lab): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** `color-mix(in oklab, colour share, surface)`: colour weighted by `share`. */
export function mixOklab(colour: Lab, surface: Lab, share: number): Lab {
  return {
    L: surface.L + (colour.L - surface.L) * share,
    a: surface.a + (colour.a - surface.a) * share,
    b: surface.b + (colour.b - surface.b) * share,
  };
}

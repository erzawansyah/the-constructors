/**
 * Committee member portraits ("Committee in Color"). Flat, faceted, original
 * characters drawn as half-body figures. The drawing is data (a tag name plus
 * attributes per part), so React builds the SVG and no markup string is parsed.
 * Member colours are fills only: small text never sits on them.
 */
import type { StageName } from "@/pipeline/registry";

/** viewBox of every portrait. */
export const PORTRAIT_VIEWBOX = "0 0 120 140";

/** Circle the half-body is clipped to; filled with the member colour. */
export const PORTRAIT_CIRCLE = { cx: 60, cy: 70, r: 60 } as const;

/**
 * Extra clip area above the circle's centre line so hair tips (bun from y=4,
 * spiky from y=8) are not cut off at the circle's top edge (y=10).
 */
export const PORTRAIT_CLIP_TOP = { x: 0, y: 0, width: 120, height: 70 } as const;

/** Where a part takes its fill from: a fixed colour or a per-stage value. */
export type PortraitPaint =
  | "shirt"
  | "skin"
  | "hair"
  | "white"
  | "black"
  | "ink"
  | "none";

export type PortraitPart = {
  tag: "path";
  paint: PortraitPaint;
  attrs: {
    d: string;
    fillOpacity?: number;
    stroke?: string;
    strokeWidth?: number;
  };
};

export const PORTRAIT_INK = "#1d1a24";

/** Parts drawn for every member, back to front (before the hair and glasses). */
export const PORTRAIT_SHARED_PARTS: Record<
  | "body"
  | "bodyShade"
  | "neck"
  | "collar"
  | "head"
  | "headShade"
  | "nose"
  | "eyes"
  | "mouth"
  | "glasses",
  PortraitPart[]
> = {
  body: [{ tag: "path", paint: "shirt", attrs: { d: "M14 140L22 104L46 92L74 92L98 104L106 140Z" } }],
  bodyShade: [
    {
      tag: "path",
      paint: "black",
      attrs: { d: "M60 92L74 92L98 104L106 140L60 140Z", fillOpacity: 0.18 },
    },
  ],
  neck: [{ tag: "path", paint: "skin", attrs: { d: "M52 76L68 76L67 96L53 96Z" } }],
  collar: [{ tag: "path", paint: "white", attrs: { d: "M46 92L60 110L74 92L67 96L60 103L53 96Z" } }],
  head: [
    {
      tag: "path",
      paint: "skin",
      attrs: { d: "M40 40L48 24L66 20L80 32L82 56L74 74L60 82L46 74L38 58Z" },
    },
  ],
  headShade: [
    {
      tag: "path",
      paint: "black",
      attrs: { d: "M66 20L80 32L82 56L74 74L60 82L63 54Z", fillOpacity: 0.13 },
    },
  ],
  nose: [
    { tag: "path", paint: "black", attrs: { d: "M60 52L64 63L57 63Z", fillOpacity: 0.18 } },
  ],
  eyes: [
    { tag: "path", paint: "ink", attrs: { d: "M49 49L56 48L56 51.5L49 52Z" } },
    { tag: "path", paint: "ink", attrs: { d: "M64 48L71 49L71 52L64 51.5Z" } },
  ],
  mouth: [
    { tag: "path", paint: "black", attrs: { d: "M54 69L66 69L60 72Z", fillOpacity: 0.25 } },
  ],
  glasses: [
    { tag: "path", paint: "none", attrs: { d: "M46 48h11v8h-11Z", stroke: PORTRAIT_INK, strokeWidth: 1.8 } },
    { tag: "path", paint: "none", attrs: { d: "M63 48h11v8h-11Z", stroke: PORTRAIT_INK, strokeWidth: 1.8 } },
    { tag: "path", paint: "none", attrs: { d: "M57 51h6", stroke: PORTRAIT_INK, strokeWidth: 1.8 } },
  ],
};

/** Drawing order of the shared parts. Hair is drawn after the face, glasses last. */
export const PORTRAIT_DRAW_ORDER = [
  "body",
  "bodyShade",
  "neck",
  "collar",
  "head",
  "headShade",
  "nose",
  "eyes",
  "mouth",
] as const;

export const HAIR_STYLES = ["bob", "bun", "spiky", "short", "sides", "long"] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

const hair = (...ds: string[]): PortraitPart[] =>
  ds.map((d) => ({ tag: "path", paint: "hair", attrs: { d } }));

export const HAIR_GEOMETRY: Record<HairStyle, PortraitPart[]> = {
  bob: hair("M36 64L36 32L48 16L72 14L86 30L84 64L78 56L78 34L60 26L44 34L44 56Z"),
  bun: hair(
    "M38 46L40 28L52 18L70 16L82 28L82 44L76 32L60 28L46 34Z",
    "M54 18L56 6L66 4L70 14Z",
  ),
  spiky: hair("M38 46L36 26L46 22L48 10L58 18L66 8L72 18L84 16L84 42L78 30L60 26L44 32Z"),
  short: hair("M38 48L40 30L50 18L68 14L82 24L84 46L78 34L64 28L48 32L42 40Z"),
  sides: hair(
    "M38 60L36 40L42 34L46 48L44 60Z",
    "M82 60L84 40L78 34L74 48L76 60Z",
    "M44 30L52 22L68 20L76 28L66 24L52 26Z",
  ),
  long: hair("M36 74L34 36L46 16L70 12L86 26L88 76L80 66L80 36L64 26L46 30L42 46L42 68Z"),
};

/** Lucide icon names of the prop each member carries (resolved in MemberPortrait). */
export const PROP_ICON_NAMES = [
  "MessageSquare",
  "Search",
  "PenLine",
  "Type",
  "Gavel",
  "Share2",
  "FlaskConical",
  "FileText",
] as const;
export type PropIconName = (typeof PROP_ICON_NAMES)[number];

export type AgentLook = {
  /** Member colour: fills only (portrait circle, bars, rules). */
  color: string;
  /** Light tint: text sits on this, never on `color`. */
  tint: string;
  shirt: string;
  skin: string;
  hairStyle: HairStyle;
  hairColor: string;
  glasses: boolean;
  prop: PropIconName;
};

export const AGENT_COLORS: Record<StageName, AgentLook> = {
  interviewer: { color: "#8B6CFF", tint: "#E9E3FF", shirt: "#5B3FE0", skin: "#E8B48A", hairStyle: "bob", hairColor: "#3A2A20", glasses: false, prop: "MessageSquare" },
  literature: { color: "#FF7A59", tint: "#FFE3DA", shirt: "#C94A2C", skin: "#8D5A3B", hairStyle: "bun", hairColor: "#1C1C1C", glasses: true, prop: "Search" },
  item_writer: { color: "#D98C4A", tint: "#F8E6D6", shirt: "#A35A1C", skin: "#F2C9A5", hairStyle: "spiky", hairColor: "#C9A35B", glasses: false, prop: "PenLine" },
  language_reviewer: { color: "#18B9A8", tint: "#CFF3EE", shirt: "#0C7A6E", skin: "#C68E62", hairStyle: "short", hairColor: "#2B2118", glasses: true, prop: "Type" },
  content_panel: { color: "#FF6FAE", tint: "#FFE0EE", shirt: "#C93E80", skin: "#5E3B28", hairStyle: "sides", hairColor: "#8A8A8A", glasses: false, prop: "Gavel" },
  structural_screening: { color: "#4AA8FF", tint: "#DCEEFF", shirt: "#1F6FC4", skin: "#F5D3B8", hairStyle: "long", hairColor: "#9B4A2A", glasses: true, prop: "Share2" },
  simulation: { color: "#9AD94A", tint: "#E7F6D3", shirt: "#5E9A1E", skin: "#B07850", hairStyle: "short", hairColor: "#111111", glasses: false, prop: "FlaskConical" },
  reporter: { color: "#3D4BD8", tint: "#DFE2FF", shirt: "#1B1F3B", skin: "#D9A07A", hairStyle: "bun", hairColor: "#6B3E1F", glasses: false, prop: "FileText" },
};

const PAINTS: Record<Exclude<PortraitPaint, "shirt" | "skin" | "hair">, string> = {
  white: "#ffffff",
  black: "#000000",
  ink: PORTRAIT_INK,
  none: "none",
};

/** Fill colour of a part for a stage. */
export function paintFor(stage: StageName, paint: PortraitPaint): string {
  const look = AGENT_COLORS[stage];
  if (paint === "shirt") return look.shirt;
  if (paint === "skin") return look.skin;
  if (paint === "hair") return look.hairColor;
  return PAINTS[paint];
}

/** The full part list of a stage's portrait, back to front. */
export function portraitParts(stage: StageName): PortraitPart[] {
  const look = AGENT_COLORS[stage];
  return [
    ...PORTRAIT_DRAW_ORDER.flatMap((key) => PORTRAIT_SHARED_PARTS[key]),
    ...HAIR_GEOMETRY[look.hairStyle],
    ...(look.glasses ? PORTRAIT_SHARED_PARTS.glasses : []),
  ];
}

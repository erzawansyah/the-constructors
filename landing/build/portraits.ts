/**
 * Committee member portraits drawn at build time as static inline SVG strings.
 * Mirrors src/components/atoms/MemberPortrait.tsx (circle in the member colour,
 * half-body clipped to the circle plus the extra area above its centre line).
 * `figureSvg` draws the same figure without the circle, for the hero pillars.
 */
import {
  AGENT_COLORS,
  PORTRAIT_CIRCLE,
  PORTRAIT_CLIP_TOP,
  PORTRAIT_VIEWBOX,
  paintFor,
  portraitParts,
  type PortraitPart,
  type PropIconName,
} from "../../src/lib/visual/portrait-geometry";
import type { StageName } from "../../src/pipeline/registry";

export { AGENT_COLORS };

/** The members in committee order. */
export const MEMBER_STAGES = Object.keys(AGENT_COLORS) as StageName[];

/** Lucide icon paths (24 x 24 grid) of each member's prop, for the static site. */
export const PROP_ICON_PATHS: Record<PropIconName, string> = {
  MessageSquare: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  Search: "M19 11a8 8 0 1 1-16 0a8 8 0 1 1 16 0Z M21 21l-4.3-4.3",
  PenLine: "M12 20h9 M16.4 3.6a2 2 0 0 1 3 3L7 19l-4 1 1-4Z",
  Type: "M4 7V4h16v3 M9 20h6 M12 4v16",
  Gavel:
    "m14 13-8.4 8.4a2 2 0 0 1-2.8-2.8L11.2 10.2 M16 16l6-6 M8 8l6-6 M9 7l8 8 M21 11l-8-8",
  Share2:
    "M18 2a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z M6 9a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z M18 16a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z M8.6 13.5l6.8 4 M15.4 6.5l-6.8 4",
  FlaskConical:
    "M10 2v7.5L4.2 19A2 2 0 0 0 6 22h12a2 2 0 0 0 1.8-3L14 9.5V2 M8.5 2h7 M7 16h10",
  FileText:
    "M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z M14 2v4a2 2 0 0 0 2 2h4 M10 9H8 M16 13H8 M16 17H8",
};

function partMarkup(stage: StageName, part: PortraitPart): string {
  const { d, fillOpacity, stroke, strokeWidth } = part.attrs;
  let attrs = `d="${d}" fill="${paintFor(stage, part.paint)}"`;
  if (fillOpacity !== undefined) attrs += ` fill-opacity="${fillOpacity}"`;
  if (stroke !== undefined) attrs += ` stroke="${stroke}"`;
  if (strokeWidth !== undefined) attrs += ` stroke-width="${strokeWidth}"`;
  return `<path ${attrs}/>`;
}

/** Inline SVG of one portrait. `idPrefix` keeps the clipPath id unique per instance. */
export function portraitSvg(stage: StageName, idPrefix: string): string {
  const clipId = `${idPrefix}-clip-${stage}`;
  const { cx, cy, r } = PORTRAIT_CIRCLE;
  const { x, y, width, height } = PORTRAIT_CLIP_TOP;
  const parts = portraitParts(stage).map((part) => partMarkup(stage, part));
  return [
    `<svg class="portrait" viewBox="${PORTRAIT_VIEWBOX}" aria-hidden="true" focusable="false">`,
    `<defs><clipPath id="${clipId}"><circle cx="${cx}" cy="${cy}" r="${r}"/><rect x="${x}" y="${y}" width="${width}" height="${height}"/></clipPath></defs>`,
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${AGENT_COLORS[stage].color}"/>`,
    `<g clip-path="url(#${clipId})">${parts.join("")}</g>`,
    "</svg>",
  ].join("");
}

/** The half-body figure without its circle, with the member's prop in a badge. */
export function figureSvg(stage: StageName): string {
  const parts = portraitParts(stage).map((part) => partMarkup(stage, part));
  const icon = PROP_ICON_PATHS[AGENT_COLORS[stage].prop];
  return [
    `<svg class="figure-svg" viewBox="${PORTRAIT_VIEWBOX}" aria-hidden="true" focusable="false">`,
    parts.join(""),
    '<circle cx="96" cy="117" r="16" fill="#ffffff"/>',
    `<g transform="translate(86 107) scale(0.84)"><path d="${icon}" fill="none" stroke="#1B1F3B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>`,
    "</svg>",
  ].join("");
}

/** Navy or white, whichever reads better on a member colour (decorative numbers only). */
export function inkOn(hex: string): string {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
  return luminance > 0.18 ? "#1B1F3B" : "#FFFFFF";
}

/**
 * Committee member portraits drawn at build time as static inline SVG strings.
 * Mirrors src/components/atoms/MemberPortrait.tsx (circle in the member colour,
 * half-body clipped to the circle plus the extra area above its centre line).
 */
import {
  AGENT_COLORS,
  PORTRAIT_CIRCLE,
  PORTRAIT_CLIP_TOP,
  PORTRAIT_VIEWBOX,
  paintFor,
  portraitParts,
  type PortraitPart,
} from "../../src/lib/visual/portrait-geometry";
import type { StageName } from "../../src/pipeline/registry";

/** The members in committee order. */
export const MEMBER_STAGES = Object.keys(AGENT_COLORS) as StageName[];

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

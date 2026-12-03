/**
 * Seat shapes and monograms (FR-VIS-13). Code constants, proposals until the
 * owner approves them (OD-VIS-3). Geometry is data, so React builds the element
 * and no markup string is parsed.
 */
import type { StageName } from "@/pipeline/registry";

export type SeatShape =
  | "circle"
  | "leaf"
  | "rounded_square"
  | "diamond"
  | "hexagon"
  | "pentagon"
  | "octagon"
  | "document";

export const SEAT_SHAPES: Record<StageName, SeatShape> = {
  interviewer: "circle",
  literature: "leaf",
  item_writer: "rounded_square",
  language_reviewer: "diamond",
  content_panel: "hexagon",
  structural_screening: "pentagon",
  simulation: "octagon",
  reporter: "document",
};

export const MONOGRAMS: Record<StageName, string> = {
  interviewer: "IV",
  literature: "LB",
  item_writer: "WR",
  language_reviewer: "ED",
  content_panel: "PN",
  structural_screening: "AN",
  simulation: "RH",
  reporter: "RP",
};

export type SeatShapeGeometry =
  | { tag: "circle"; attrs: { cx: number; cy: number; r: number } }
  | { tag: "rect"; attrs: { x: number; y: number; width: number; height: number; rx: number } }
  | { tag: "polygon"; attrs: { points: string } }
  | { tag: "path"; attrs: { d: string } };

/** viewBox 0 0 64 64. */
export const SEAT_SHAPE_GEOMETRY: Record<SeatShape, SeatShapeGeometry> = {
  circle: { tag: "circle", attrs: { cx: 32, cy: 32, r: 28 } },
  leaf: {
    tag: "path",
    attrs: { d: "M32 4C54 8 60 30 52 48C46 58 30 62 12 56C4 36 10 10 32 4Z" },
  },
  rounded_square: {
    tag: "rect",
    attrs: { x: 6, y: 6, width: 52, height: 52, rx: 14 },
  },
  diamond: { tag: "polygon", attrs: { points: "32,3 61,32 32,61 3,32" } },
  hexagon: {
    tag: "polygon",
    attrs: { points: "32,3 57,17.5 57,46.5 32,61 7,46.5 7,17.5" },
  },
  pentagon: { tag: "polygon", attrs: { points: "32,3 61,24 50,58 14,58 3,24" } },
  octagon: {
    tag: "polygon",
    attrs: { points: "21,4 43,4 60,21 60,43 43,60 21,60 4,43 4,21" },
  },
  document: { tag: "path", attrs: { d: "M14 4H40L52 16V60H14Z" } },
};

/**
 * Persona description built by code (FR-SIM-14). The description holds no number
 * added by code; the band texts come from the copy file through the loader.
 * Pure: no config read, no IO.
 */
export type Band = "low" | "mid" | "high";

/** z = (value - mean) / sd; "low" when z < cutLow, "high" when z > cutHigh, else "mid". */
export function bandOf(value: number, mean: number, sd: number, cutLow: number, cutHigh: number): Band {
  const z = (value - mean) / sd;
  if (z < cutLow) return "low";
  if (z > cutHigh) return "high";
  return "mid";
}

/** One line per dimension, in the order of `dimensions`: `<definition>. <band text>`. */
export function describePersona(args: {
  latent: Record<string, number>;
  dimensions: { id: string; definition: string }[];
  mean: number;
  sd: number;
  cutLow: number;
  cutHigh: number;
  bandText: Record<Band, string>;
}): string[] {
  return args.dimensions.map((d) => {
    const value = args.latent[d.id];
    if (value === undefined) {
      throw new Error(`Latent value missing for dimension "${d.id}"`);
    }
    const band = bandOf(value, args.mean, args.sd, args.cutLow, args.cutHigh);
    return `${d.definition.trim()}. ${args.bandText[band]}`;
  });
}

import { deriveSeed, mulberry32, normalPair } from "./prng";

// Salt separating the latent-trait stream from other streams derived from the same seed.
const LATENT_SALT = 0x4c415445;

/**
 * An equicorrelation matrix (1 on the diagonal, r elsewhere) of size k is positive definite
 * exactly when -1/(k-1) < r < 1. For fewer than two dimensions there is nothing to correlate.
 */
export function assertCorrelationAdmissible(k: number, r: number): void {
  if (k < 2) return;
  if (!Number.isFinite(r) || !(r > -1 / (k - 1) && r < 1)) {
    throw new RangeError(
      `simulation correlation ${r} is not admissible for ${k} dimensions: need ${-1 / (k - 1)} < r < 1`,
    );
  }
}

function choleskyEquicorrelation(k: number, r: number): number[][] {
  const l: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  for (let i = 0; i < k; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = i === j ? 1 : r;
      for (let m = 0; m < j; m++) sum -= (l[i] as number[])[m]! * (l[j] as number[])[m]!;
      if (i === j) {
        (l[i] as number[])[j] = Math.sqrt(sum);
      } else {
        (l[i] as number[])[j] = sum / (l[j] as number[])[j]!;
      }
    }
  }
  return l;
}

/**
 * Draw `count` latent trait vectors. L = cholesky((1 - r) I + r J); z ~ N(0, I) from normalPair;
 * value = mean + sd * (L z). Each persona has its own stream derived from (seed, index), so
 * the first n personas do not change when `count` grows.
 */
export function sampleLatent(args: {
  seed: number;
  count: number;
  dimensionIds: readonly string[];
  mean: number;
  sd: number;
  correlation: number;
}): { index: number; latent: Record<string, number> }[] {
  const { seed, count, dimensionIds, mean, sd, correlation } = args;
  const k = dimensionIds.length;
  assertCorrelationAdmissible(k, correlation);
  const chol = k > 0 ? choleskyEquicorrelation(k, correlation) : [];
  const out: { index: number; latent: Record<string, number> }[] = [];
  for (let index = 0; index < count; index++) {
    const next = mulberry32(deriveSeed(seed, index, LATENT_SALT));
    const z: number[] = [];
    while (z.length < k) {
      const [a, b] = normalPair(next);
      z.push(a);
      if (z.length < k) z.push(b);
    }
    const latent: Record<string, number> = {};
    for (let i = 0; i < k; i++) {
      let s = 0;
      for (let j = 0; j <= i; j++) s += (chol[i] as number[])[j]! * z[j]!;
      latent[dimensionIds[i] as string] = mean + sd * s;
    }
    out.push({ index, latent });
  }
  return out;
}

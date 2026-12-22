// Zero-dependency binary pass-rate statistics for evaluation results:
// - 95% Wilson score confidence intervals (well-calibrated for small n and 0%/100%)
// - Two-sided Fisher's exact test for comparing two pass rates (with large-sample z-test fallback)

const DEFAULT_Z = 1.959963984540054; // 95% two-sided normal quantile
const DEFAULT_ALPHA = 0.05;
const FISHER_MAX_TOTAL = 10_000;

function isValidCounts(pass, total) {
  return (
    Number.isInteger(pass) &&
    Number.isInteger(total) &&
    total > 0 &&
    pass >= 0 &&
    pass <= total
  );
}

/**
 * Wilson score confidence interval for a binomial proportion (pass / total).
 * Returns null when total <= 0 or counts are invalid.
 */
export function wilsonInterval(pass, total, options = {}) {
  if (!isValidCounts(pass, total)) return null;
  const z = typeof options.z === "number" && options.z > 0 ? options.z : DEFAULT_Z;
  const p = pass / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom;
  const lower = pass === 0 ? 0 : Math.max(0, center - half);
  const upper = pass === total ? 1 : Math.min(1, center + half);
  return {
    rate: p,
    lower,
    upper,
    halfWidth: (upper - lower) / 2,
  };
}

/**
 * Formats a Wilson 95% confidence interval as a percentage range, e.g. "55%–92%".
 * Returns null when counts are invalid.
 */
export function formatWilsonInterval(pass, total, options = {}) {
  const ci = wilsonInterval(pass, total, options);
  if (!ci) return null;
  const lo = Math.round(ci.lower * 100);
  const hi = Math.round(ci.upper * 100);
  return `${lo}%–${hi}%`;
}

// Memoized log-factorial table for exact hypergeometric probabilities.
const logFactCache = [0, 0];
function logFactorial(n) {
  for (let i = logFactCache.length; i <= n; i++) {
    logFactCache[i] = logFactCache[i - 1] + Math.log(i);
  }
  return logFactCache[n];
}

function logChoose(n, k) {
  if (k < 0 || k > n) return -Infinity;
  return logFactorial(n) - logFactorial(k) - logFactorial(n - k);
}

// Complementary error function approximation (Abramowitz & Stegun 7.1.26)
function erfcApprox(x) {
  const absX = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * absX);
  const poly =
    t *
    (0.254829592 +
      t *
        (-0.284496736 +
          t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const res = poly * Math.exp(-absX * absX);
  return x >= 0 ? res : 2 - res;
}

function twoSidedFisherExact(passA, totalA, passB, totalB) {
  const n1 = totalA;
  const n2 = totalB;
  const n = n1 + n2;
  const k = passA + passB;

  const minA = Math.max(0, k - n2);
  const maxA = Math.min(n1, k);
  const logDenom = logChoose(n, k);

  const prob = (a) => Math.exp(logChoose(n1, a) + logChoose(n2, k - a) - logDenom);
  const pObs = prob(passA);
  // Small relative tolerance for floating-point ties (e.g., symmetric tables).
  const cutoff = pObs * (1 + 1e-12);

  let pValue = 0;
  for (let a = minA; a <= maxA; a++) {
    const p = prob(a);
    if (p <= cutoff) pValue += p;
  }
  return pValue >= 1 - 1e-12 ? 1 : Math.max(0, pValue);
}

function twoSidedZTest(passA, totalA, passB, totalB) {
  const pA = passA / totalA;
  const pB = passB / totalB;
  const pPool = (passA + passB) / (totalA + totalB);
  const se = Math.sqrt(pPool * (1 - pPool) * (1 / totalA + 1 / totalB));
  if (se === 0) return 1;
  const z = Math.abs(pA - pB) / se;
  return Math.min(1, Math.max(0, erfcApprox(z / Math.SQRT2)));
}

/**
 * Two-sided significance test comparing passA/totalA against passB/totalB.
 * Uses Fisher's exact test for totalA + totalB <= 10,000 and a pooled z-test above that.
 * Returns null when either side has invalid or zero total.
 */
export function twoProportionSignificance(passA, totalA, passB, totalB, options = {}) {
  if (!isValidCounts(passA, totalA) || !isValidCounts(passB, totalB)) return null;
  const alpha = typeof options.alpha === "number" && options.alpha > 0 && options.alpha < 1
    ? options.alpha
    : DEFAULT_ALPHA;

  const method = totalA + totalB <= FISHER_MAX_TOTAL ? "fisher" : "z-test";
  const pValue = method === "fisher"
    ? twoSidedFisherExact(passA, totalA, passB, totalB)
    : twoSidedZTest(passA, totalA, passB, totalB);

  return {
    pValue,
    significant: pValue < alpha,
    alpha,
    delta: passA / totalA - passB / totalB,
    method,
  };
}

/**
 * Formats a p-value compactly for UI display, e.g. "p < 0.001" or "p = 0.042".
 */
export function formatPValue(pValue) {
  if (typeof pValue !== "number" || !Number.isFinite(pValue)) return null;
  if (pValue < 0.001) return "p < 0.001";
  if (pValue < 0.01) return `p = ${pValue.toFixed(3)}`;
  return `p = ${pValue.toFixed(2)}`;
}

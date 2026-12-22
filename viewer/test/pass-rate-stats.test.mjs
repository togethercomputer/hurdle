import test from "node:test";
import assert from "node:assert/strict";

import {
  formatPValue,
  formatWilsonInterval,
  twoProportionSignificance,
  wilsonInterval,
} from "../lib/pass-rate-stats.mjs";

test("wilsonInterval returns null for invalid or empty counts", () => {
  assert.equal(wilsonInterval(0, 0), null);
  assert.equal(wilsonInterval(-1, 5), null);
  assert.equal(wilsonInterval(6, 5), null);
  assert.equal(wilsonInterval(1.5, 5), null);
  assert.equal(formatWilsonInterval(0, 0), null);
});

test("wilsonInterval stays within [0, 1] and is well-calibrated for 0% and 100%", () => {
  const zero = wilsonInterval(0, 10);
  assert.ok(zero);
  assert.equal(zero.rate, 0);
  assert.equal(zero.lower, 0);
  assert.ok(zero.upper > 0.25 && zero.upper < 0.30, `unexpected upper ${zero.upper}`);

  const full = wilsonInterval(10, 10);
  assert.ok(full);
  assert.equal(full.rate, 1);
  assert.equal(full.upper, 1);
  assert.ok(full.lower > 0.70 && full.lower < 0.75, `unexpected lower ${full.lower}`);

  const half = wilsonInterval(5, 10);
  assert.ok(half);
  assert.equal(half.rate, 0.5);
  assert.ok(Math.abs(half.lower - 0.2366) < 0.002);
  assert.ok(Math.abs(half.upper - 0.7634) < 0.002);
  assert.equal(formatWilsonInterval(5, 10), "24%–76%");
});

test("twoProportionSignificance returns null for invalid counts", () => {
  assert.equal(twoProportionSignificance(0, 0, 1, 2), null);
  assert.equal(twoProportionSignificance(1, 2, 0, 0), null);
  assert.equal(twoProportionSignificance(3, 2, 1, 2), null);
});

test("twoProportionSignificance computes exact Fisher p-values for small samples", () => {
  // Identical proportions -> p = 1, not significant
  const same = twoProportionSignificance(3, 5, 3, 5);
  assert.ok(same);
  assert.equal(same.method, "fisher");
  assert.equal(same.significant, false);
  assert.equal(same.pValue, 1);

  // Small-n difference (3/3 vs 2/3) is not statistically significant
  const noisy = twoProportionSignificance(3, 3, 2, 3);
  assert.ok(noisy);
  assert.equal(noisy.significant, false);
  assert.equal(noisy.pValue, 1);

  // Clear separation (9/10 vs 1/10): exact two-sided Fisher p = 0.00109...
  const clear = twoProportionSignificance(9, 10, 1, 10);
  assert.ok(clear);
  assert.equal(clear.significant, true);
  assert.ok(Math.abs(clear.pValue - 0.00109) < 0.0001, `unexpected p=${clear.pValue}`);

  // Symmetric when arguments are swapped
  const swapped = twoProportionSignificance(1, 10, 9, 10);
  assert.ok(swapped);
  assert.ok(Math.abs(swapped.pValue - clear.pValue) < 1e-12);
});

test("twoProportionSignificance uses z-test fallback for very large sample sizes", () => {
  const large = twoProportionSignificance(6000, 10000, 5000, 10000);
  assert.ok(large);
  assert.equal(large.method, "z-test");
  assert.equal(large.significant, true);
  assert.ok(large.pValue < 0.001);
});

test("formatPValue formats ranges compactly", () => {
  assert.equal(formatPValue(0.0002), "p < 0.001");
  assert.equal(formatPValue(0.0042), "p = 0.004");
  assert.equal(formatPValue(0.042), "p = 0.04");
  assert.equal(formatPValue(1), "p = 1.00");
  assert.equal(formatPValue(Number.NaN), null);
});

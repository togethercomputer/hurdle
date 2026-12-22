export interface WilsonInterval {
  rate: number;
  lower: number;
  upper: number;
  halfWidth: number;
}

export interface TwoProportionSignificance {
  pValue: number;
  significant: boolean;
  alpha: number;
  delta: number;
  method: "fisher" | "z-test";
}

export function wilsonInterval(
  pass: number,
  total: number,
  options?: { z?: number },
): WilsonInterval | null;

export function formatWilsonInterval(
  pass: number,
  total: number,
  options?: { z?: number },
): string | null;

export function twoProportionSignificance(
  passA: number,
  totalA: number,
  passB: number,
  totalB: number,
  options?: { alpha?: number },
): TwoProportionSignificance | null;

export function formatPValue(pValue: number): string | null;

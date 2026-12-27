import type { Filter } from "./types";

// Truncate the displayed digits only. Scaling a value like 1.001 can lose a digit.
export function filterInputText(value: number): string {
  if (Math.abs(value) < 0.001) return "0";
  const text = String(value);
  return Number.isInteger(value) ? text : text.slice(0, text.indexOf(".") + 4);
}

export function roundFilterValue(value: number, decimalPlaces = 1): number {
  if (!Number.isFinite(value)) return value;
  const scale = 10 ** decimalPlaces;
  const scaled = Math.abs(value) * scale;
  const rounded = Math.round(scaled + scaled * Number.EPSILON) / scale;
  return rounded === 0 ? 0 : Math.sign(value) * rounded;
}

export function roundEQFilters(filters: Filter[]): Filter[] {
  return filters.map((filter) => ({
    ...filter, gain: roundFilterValue(filter.gain), q: roundFilterValue(filter.q),
  }));
}

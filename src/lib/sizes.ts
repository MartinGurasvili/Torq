export const SIZE_ORDER = ["S", "M", "L", "XL"] as const;

export function compareSizes(a: string, b: string): number {
  const left = SIZE_ORDER.indexOf(a as (typeof SIZE_ORDER)[number]);
  const right = SIZE_ORDER.indexOf(b as (typeof SIZE_ORDER)[number]);
  return (left === -1 ? SIZE_ORDER.length : left) - (right === -1 ? SIZE_ORDER.length : right);
}

export function sortBySize<T extends { size: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => compareSizes(a.size, b.size) || a.size.localeCompare(b.size));
}

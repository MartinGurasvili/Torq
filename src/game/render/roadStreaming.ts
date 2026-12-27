// Keep both ends beyond the haze during a look-back or a wide switchback.
// The larger aligned windows also make geometry disposal infrequent.
export function roadWindow(stationMm: number, phone: boolean) {
  const center = Math.floor(stationMm / 48_000) * 48_000;
  return {
    center,
    behind: phone ? 280_000 : 360_000,
    ahead: phone ? 350_000 : 438_000,
  };
}

export function roadHaze(snow: number, phone: boolean) {
  const visibility = (phone ? 207 : 242) - snow * 44;
  // Match Three's exponential-squared fog: 98% extinction at visibility.
  return { visibility, density: Math.sqrt(-Math.log(0.02)) / visibility };
}

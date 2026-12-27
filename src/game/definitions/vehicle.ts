export const EXPEDITION_4X4 = {
  id: "expedition-4x4",
  lengthMm: 4_600,
  widthMm: 1_900,
  halfLengthMm: 2_300,
  halfWidthMm: 950,
  startSpeedMmPerTick: 180,
  passStartSpeedMmPerTick: 463, // 100 km/h
  maxHeadingMilliDeg: 12_000,
  headingRampMilliDeg: 220,
  headingCentre: 10,
  latFromHeading: 36_000,
} as const;

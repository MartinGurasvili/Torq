export type HazardDrawKind = "tree" | "rockfall" | "avalanche" | "oncoming" | "truck";

export type HazardDrawSize = {
  lengthM: number;
  widthM: number;
  heightM: number;
};

const FIT = 0.96;

export function hazardDrawSize(kind: HazardDrawKind, lengthMm: number, widthMm: number): HazardDrawSize {
  const lengthM = (lengthMm / 1000) * FIT;
  const widthM = (widthMm / 1000) * FIT;
  if (kind === "tree") {
    return { lengthM, widthM, heightM: lengthM * 0.92 };
  }
  if (kind === "rockfall") {
    return { lengthM, widthM, heightM: Math.min(lengthM, widthM, 1.6) };
  }
  if (kind === "avalanche") {
    return { lengthM, widthM, heightM: 3.4 };
  }
  return { lengthM, widthM, heightM: kind === "truck" ? 2.6 : 1.7 };
}

export function trafficFitScale(
  model: { x: number; y: number; z: number },
  lengthMm: number,
  widthMm: number,
): { x: number; y: number; z: number } {
  const draw = hazardDrawSize("oncoming", lengthMm, widthMm);
  const sx = draw.widthM / Math.max(model.x, 0.01);
  const sz = draw.lengthM / Math.max(model.z, 0.01);
  const sy = Math.min(sx, sz);
  return { x: sx, y: sy, z: sz };
}

export function meshFitsEnvelope(
  drawn: { lengthM: number; widthM: number },
  lengthMm: number,
  widthMm: number,
): boolean {
  return drawn.lengthM <= lengthMm / 1000 + 1e-6 && drawn.widthM <= widthMm / 1000 + 1e-6;
}

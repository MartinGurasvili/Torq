// Survey points: chainage (m), bearing (degrees), elevation (m).
// Each span eases into the next with zero curvature and grade at its ends.
const course = [
  // Harbour, gallery and the twin coves
  [0, 0, 0], [20, 0, 0], [200, -40.8, 3], [280, -40.8, 4],
  [455, 18, 9], [590, 34, 8], [810, -29, 2], [970, -42, 4],
  [1170, 15, 11], [1370, 49, 15], [1620, -34, 18], [1840, 24, 22], [2000, 0, 25],
  // Pine ridge
  [2230, -55, 34], [2490, 38, 43], [2750, 53, 46], [3020, -48, 52],
  [3340, 35, 44], [3590, -31, 41], [3850, 57, 51], [4200, -53, 63],
  [4440, 30, 69], [4720, -40, 74], [5000, 0, 81],
  // Quarry switchbacks
  [5200, 62, 87], [5500, -60, 98], [5800, 58, 109], [6100, -55, 118],
  [6260, -27, 121], [6500, 45, 115], [6750, -44, 110], [7060, 64, 121],
  [7400, -61, 133], [7720, 52, 145], [8000, 0, 153],
  // Summit, saddle and return to sea level
  [8230, -54, 161], [8540, 56, 170], [8900, -58, 160], [9200, 40, 146],
  [9630, -36, 126], [9930, 55, 108], [10200, -42, 91], [10500, 46, 75],
  [10820, -53, 61], [11170, 47, 39], [11500, -50, 21], [11850, 24, 4], [12000, 0, 0],
] as const;

// Difference of rounded positions rather than rounded derivatives: no drift
// over repeated passes and no dependence on the order chunks were requested.
function sample(m: number, axis: 1 | 2) {
  const station = Math.max(0, m) % 12000;
  let lo = 0, hi = course.length - 1;
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;
    if (course[mid]![0] <= station) lo = mid;
    else hi = mid;
  }
  const a = course[lo]!, b = course[hi]!;
  const t = (station - a[0]) / (b[0] - a[0]);
  return Math.round(1000 * (a[axis] + (b[axis] - a[axis]) * t * t * (3 - 2 * t)));
}

export function capeStep(sMm: number, axis: 1 | 2) {
  const m = sMm / 1000;
  return sample(m, axis) - sample(m - 1, axis);
}

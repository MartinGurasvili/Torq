// Survey points: chainage (m), bearing (degrees), elevation (m).
// Irregularly spaced survey points keep the climb predictable for replay,
// without making each bend and crest feel like the same rhythm.
const course = [
  // Harbour, gallery and the twin coves
  [0, 0, 0], [20, 0, 0], [200, -40.8, 3], [280, -40.8, 4],
  [414, 5, 12], [501, 34, 14], [590, 29, 9], [703, 4, 24], [810, -36, 27], [970, -48, 14],
  [1058, -24, 16], [1170, 15, 30], [1325, 53, 34], [1473, 31, 51], [1620, -39, 48],
  [1718, -53, 39], [1840, 19, 51], [1915, 31, 61], [2000, 0, 62],
  // Pine ridge
  [2140, -37, 76], [2230, -56, 90], [2410, 35, 110], [2490, 49, 107],
  [2630, 57, 101], [2800, 9, 119], [3020, -49, 139], [3130, -24, 140],
  [3340, 38, 126], [3420, 50, 128], [3590, -32, 148], [3715, -50, 162],
  [3850, 37, 173], [3970, 59, 171], [4200, -53, 190],
  [4440, 37, 211], [4580, 17, 205], [4720, -46, 194], [5000, 0, 225],
  // Quarry switchbacks
  [5200, 58, 243], [5345, 26, 263], [5500, -60, 264], [5650, -44, 253],
  [5800, 50, 270], [5890, 65, 283], [6100, -56, 305],
  [6260, -27, 309], [6370, 19, 299], [6500, 49, 284], [6750, -43, 293],
  [6840, -56, 304], [7060, 63, 330], [7200, 29, 344],
  [7400, -61, 363], [7570, 10, 362], [7720, 59, 381], [8000, 0, 400],
  // Summit, saddle and return to sea level
  [8230, -54, 430], [8330, -38, 444], [8540, 60, 452],
  [8710, 33, 431], [8900, -58, 407], [9005, -42, 395], [9200, 44, 373],
  [9365, 62, 344], [9630, -40, 310], [9710, -52, 298], [9930, 53, 271],
  [10140, 5, 235], [10270, -47, 212], [10415, -20, 201], [10580, 52, 172],
  [10720, 31, 155], [10890, -54, 135], [11170, 47, 100],
  [11275, 34, 79], [11500, -50, 49], [11630, -23, 26], [11850, 25, 6], [12000, 0, 0],
] as const;

function grade(index: number) {
  if (index < 4 || index >= course.length - 1) return 0;
  const a = course[index - 1]!, b = course[index]!, c = course[index + 1]!;
  const before = (b[2] - a[2]) / (b[0] - a[0]);
  const after = (c[2] - b[2]) / (c[0] - b[0]);
  // Harmonic mean keeps crests and troughs within their surveyed heights.
  return before * after > 0 ? 2 * before * after / (before + after) : 0;
}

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
  const ease = t * t * (3 - 2 * t);
  const slope = axis === 2 ? (b[0] - a[0]) * t * (1 - t) * (grade(lo) * (1 - t) - grade(hi) * t) : 0;
  return Math.round(1000 * (a[axis] + (b[axis] - a[axis]) * ease + slope));
}

export function capeStep(sMm: number, axis: 1 | 2) {
  const m = sMm / 1000;
  return sample(m, axis) - sample(m - 1, axis);
}

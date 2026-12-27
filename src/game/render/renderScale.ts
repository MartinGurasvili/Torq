// Keep the DOM and output canvas sharp. Only the scene render target is scaled.
export function renderScale(tier: "compact" | "full") {
  const floor = tier === "compact" ? 0.6 : 0.75;
  const ceiling = tier === "compact" ? 0.9 : 1;
  let scale = tier === "compact" ? 0.75 : 1;
  let average = 17;
  let elapsed = 0;
  let underBudget = 0;
  return {
    get value() { return scale; },
    sample(ms: number, active: boolean) {
      if (!active || ms > 1000 || ms <= 0) return scale;
      ms = Math.min(ms, 150);
      average += (ms - average) * 0.065;
      elapsed += ms;
      underBudget = average < 17.5 ? underBudget + ms : 0;
      if (elapsed < 1400) return scale;
      if (average > 25) {
        scale = Math.max(floor, scale - 0.075);
        elapsed = underBudget = 0;
      } else if (underBudget > 3400) {
        scale = Math.min(ceiling, scale + 0.05);
        elapsed = underBudget = 0;
      }
      return scale;
    },
  };
}

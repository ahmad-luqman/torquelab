// A uniform time series and its exact integral under piecewise-linear
// interpolation. Analytic playback makes a scrub identical to a forward
// run, even across a stall or a change of sign.
export function history(values: number[], duration: number) {
  const n = values.length - 1,
    dt = duration / n,
    area = [0];
  for (let i = 1; i <= n; i++)
    area.push(area[i - 1] + 0.5 * dt * (values[i - 1] + values[i]));
  return (phase: number) => {
    const pos = Math.min(n, Math.max(0, phase * n));
    const i = Math.min(n - 1, Math.floor(pos)),
      t = pos - i;
    const value = values[i] + (values[i + 1] - values[i]) * t;
    return { value, integral: area[i] + 0.5 * dt * t * (values[i] + value) };
  };
}

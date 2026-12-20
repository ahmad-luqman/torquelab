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

// Gear changes and braking events can split a step in two. Preserve the
// actual sample times when integrating shaft and road speeds.
export function integrateRate<T extends { t: number }>(
  rows: T[],
  rate: (v: T) => number,
) {
  const values = rows.map(rate),
    acc = [0];
  for (let i = 1; i < rows.length; i++)
    acc.push(
      acc[i - 1] +
        0.5 * (rows[i].t - rows[i - 1].t) * (values[i - 1] + values[i]),
    );
  return (t: number) => {
    let i = 0,
      hi = rows.length - 1;
    if (t >= rows[hi].t) return acc[hi];
    if (t <= rows[0].t) return 0;
    while (hi - i > 1) {
      const mid = (i + hi) >> 1;
      if (rows[mid].t <= t) i = mid;
      else hi = mid;
    }
    const dt = t - rows[i].t,
      frac = dt / (rows[hi].t - rows[i].t);
    return acc[i] + dt * (values[i] + 0.5 * frac * (values[hi] - values[i]));
  };
}

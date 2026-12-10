/**
 * Markers on one row (same attraction) that would sit closer than `gap` px
 * move apart, keeping their order: each crowded run is spaced `gap` apart
 * around its own centre, then kept inside [0, width]. Returns the shift in px
 * per id.
 */
export function spread(items: { id: number; x: number; row: number }[], gap: number, width: number): Map<number, number> {
  const out = new Map<number, number>();
  const rows = new Map<number, { id: number; x: number }[]>();
  for (const it of items) rows.set(it.row, [...(rows.get(it.row) ?? []), it]);
  for (const row of rows.values()) {
    row.sort((a, b) => a.x - b.x || a.id - b.id);
    // Runs: neighbours closer than the gap. Spacing a run can make it touch the next one: merge and redo until stable.
    let runs = row.map((it) => [it]);
    for (let changed = true; changed; ) {
      changed = false;
      const placed = runs.map((run) => {
        const c = run.reduce((a, it) => a + it.x, 0) / run.length;
        const first = Math.min(Math.max(c - ((run.length - 1) * gap) / 2, gap / 2), width - gap / 2 - (run.length - 1) * gap);
        return run.map((_, k) => first + k * gap);
      });
      for (let i = 1; i < runs.length; i++) {
        if (placed[i][0] - placed[i - 1][placed[i - 1].length - 1] < gap) {
          runs = [...runs.slice(0, i - 1), [...runs[i - 1], ...runs[i]], ...runs.slice(i + 1)];
          changed = true;
          break;
        }
      }
      if (!changed)
        runs.forEach((run, i) => run.forEach((it, k) => out.set(it.id, run.length > 1 || placed[i][k] !== it.x ? placed[i][k] - it.x : 0)));
    }
  }
  return out;
}

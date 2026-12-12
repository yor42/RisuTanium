// DV-f4b after the CDP reload: samples measure_stage_status every 50 ms and reports when waiters reads 0 (the new page's boot sweep has cleared the stage).
// Times are relative to the start of this body; startedWall is the host-comparable wall time of the first sample. CFG: { maxMs }
const startedWall = Date.now(); const t0 = performance.now(); const samples = []; let firstZeroMs = null;
while (performance.now() - t0 < CFG.maxMs) {
  const s = await fStatus(); const at = Math.round(performance.now() - t0);
  samples.push([at, s.waiters === undefined ? null : s.waiters, s.entries === undefined ? null : s.entries]);
  if (s.waiters === 0 && firstZeroMs === null) { firstZeroMs = at; if (samples.length > 40) break; }
  if (firstZeroMs !== null && at - firstZeroMs > 600) break;
  await sleep(50);
}
return { startedWall, firstZeroMs, samples, last: samples[samples.length - 1] || null, state: STATE() };

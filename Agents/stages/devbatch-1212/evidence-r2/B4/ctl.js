(async () => {
  const B = globalThis.__risuStageBench;
  const t0 = Date.now();
  const log = [];
  const s0 = JSON.stringify(B.store2PutStats());
  const btn = document.querySelector('[data-testid="home-mode-utility"]');
  btn.click();
  const tc = Date.now() - t0;
  let last = s0;
  for (let i = 0; i < 160; i++) {
    await new Promise((r) => setTimeout(r, 25));
    const s = JSON.stringify(B.store2PutStats());
    if (s !== last) { log.push({ at: Date.now() - t0, stats: s }); last = s; }
  }
  return JSON.stringify({ s0, clickedAtMs: tc, checkedAfter: document.querySelector('[data-testid="home-mode-utility"]').getAttribute('aria-checked'), log, end: last });
})()

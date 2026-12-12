(async () => {
  const B = globalThis.__risuStageBench;
  const t0 = Date.now();
  const ta = [...document.querySelectorAll('textarea')].find((x) => x.value.includes('fjord'));
  ta.value = ta.value + ' ctl2';
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  const vis = [...document.querySelectorAll('button')].filter((b) => b.getAttribute('aria-label') === 'Edit' && b.getClientRects().length && b.getBoundingClientRect().top > 0 && b.getBoundingClientRect().top < innerHeight);
  const s0 = JSON.stringify(B.store2PutStats());
  vis[vis.length - 1].click();
  const tc = Date.now() - t0;
  const log = [];
  let last = s0;
  for (let i = 0; i < 800; i++) {
    await new Promise((r) => setTimeout(r, 25));
    const s = JSON.stringify(B.store2PutStats());
    if (s !== last) { log.push({ at: Date.now() - t0, stats: s }); last = s; }
  }
  return JSON.stringify({ s0, tc, log, end: last, text: document.body.innerText.includes('ctl2'), tas: [...document.querySelectorAll('textarea')].filter((x) => x.getClientRects().length).length });
})()


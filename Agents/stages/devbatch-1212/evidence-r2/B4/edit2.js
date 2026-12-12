(async () => {
  localStorage.setItem('risu-measure-import', 'on');
  const B = globalThis.__risuStageBench;
  if (window.__risuImportPhases) window.__risuImportPhases.reset();
  const w = window.__s5h2 = { events: [], poll: [], timers: [] };
  document.addEventListener('visibilitychange', () => w.events.push({ ev: 'vis:' + document.visibilityState, t: Date.now() }));
  window.addEventListener('pagehide', () => w.events.push({ ev: 'pagehide', t: Date.now() }));
  let last = JSON.stringify(B.store2PutStats());
  w.s0 = last;
  setInterval(() => { const s = JSON.stringify(B.store2PutStats()); if (s !== last) { w.poll.push({ t: Date.now(), vis: document.visibilityState, s }); last = s; } }, 10);
  const find = () => [...document.querySelectorAll('button')].filter((b) => b.getAttribute('aria-label') === 'Edit' && b.getClientRects().length && b.getBoundingClientRect().top > 0 && b.getBoundingClientRect().top < innerHeight);
  let v = find(); v[v.length - 1].click();
  await new Promise((r) => setTimeout(r, 600));
  const ta = [...document.querySelectorAll('textarea')].find((x) => x.value.includes('fjord'));
  ta.value = ta.value + ' H2';
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  v = find();
  w.commitT = Date.now();
  v[v.length - 1].click();
  // Hold the main thread so the debounce timer cannot run until the host's HOME has arrived.
  const end = Date.now() + 5000;
  while (Date.now() < end) { /* spin */ }
  w.spunUntil = Date.now();
  await new Promise((r) => setTimeout(r, 3000));
  return JSON.stringify({ w, ring: window.__risuImportPhases ? window.__risuImportPhases.snapshot() : null, stats: B.store2PutStats(), vis: document.visibilityState });
})()

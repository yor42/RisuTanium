(async () => {
  const B = globalThis.__risuStageBench;
  const w = window.__s5h = { events: [], poll: [] };
  document.addEventListener('visibilitychange', () => w.events.push({ ev: 'vis:' + document.visibilityState, t: Date.now() }));
  window.addEventListener('pagehide', () => w.events.push({ ev: 'pagehide', t: Date.now() }));
  let last = JSON.stringify(B.store2PutStats());
  w.s0 = last;
  setInterval(() => { const s = JSON.stringify(B.store2PutStats()); if (s !== last) { w.poll.push({ t: Date.now(), vis: document.visibilityState, s }); last = s; } }, 10);
  const vis = [...document.querySelectorAll('button')].filter((b) => b.getAttribute('aria-label') === 'Edit' && b.getClientRects().length && b.getBoundingClientRect().top > 0 && b.getBoundingClientRect().top < innerHeight);
  vis[vis.length - 1].click();
  await new Promise((r) => setTimeout(r, 600));
  const ta = [...document.querySelectorAll('textarea')].find((x) => x.value.includes('fjord'));
  ta.value = ta.value + ' TAG';
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  const vis2 = [...document.querySelectorAll('button')].filter((b) => b.getAttribute('aria-label') === 'Edit' && b.getClientRects().length && b.getBoundingClientRect().top > 0 && b.getBoundingClientRect().top < innerHeight);
  w.commitT = Date.now();
  vis2[vis2.length - 1].click();
  return JSON.stringify({ commitT: w.commitT, tag: document.body.innerText.includes('TAG') });
})()

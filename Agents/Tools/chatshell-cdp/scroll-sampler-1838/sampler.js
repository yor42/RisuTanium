// #1838 in-page sampler: injected through CDP Runtime.evaluate; read-only apart from logging scroll writers. Synthetic data only.
(() => {
  if (window.__s1838) { window.__s1838.stop(); }
  const list = document.querySelector('[data-part="chat-message-list"]');
  if (!list) return JSON.stringify({ error: 'no list' });
  let sc = list.parentElement;
  while (sc && !(/(auto|scroll)/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > 0)) sc = sc.parentElement;
  if (!sc) return JSON.stringify({ error: 'no scroller' });
  const frames = [], writes = [], cvs = [];
  let on = false, t0 = performance.now(), raf = 0;
  const stackOf = () => (new Error().stack || '').split('\n').slice(2, 7).map(s => s.replace(/^\s*at /, '').replace(/https?:\/\/[^/]+\//, '')).join(' < ');
  const proto = Element.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, 'scrollTop');
  const orig = { st: desc, to: proto.scrollTo, by: proto.scrollBy, sv: proto.scrollIntoView };
  Object.defineProperty(proto, 'scrollTop', { configurable: true, enumerable: desc.enumerable, get() { return desc.get.call(this); },
    set(v) { if (on && this === sc) writes.push({ t: +(performance.now() - t0).toFixed(1), kind: 'scrollTop=', v, before: desc.get.call(this), stack: stackOf() }); desc.set.call(this, v); } });
  proto.scrollTo = function (...a) { if (on && this === sc) writes.push({ t: +(performance.now() - t0).toFixed(1), kind: 'scrollTo', a: JSON.stringify(a), before: desc.get.call(this), stack: stackOf() }); return orig.to.apply(this, a); };
  proto.scrollBy = function (...a) { if (on && this === sc) writes.push({ t: +(performance.now() - t0).toFixed(1), kind: 'scrollBy', a: JSON.stringify(a), before: desc.get.call(this), stack: stackOf() }); return orig.by.apply(this, a); };
  proto.scrollIntoView = function (...a) { if (on) writes.push({ t: +(performance.now() - t0).toFixed(1), kind: 'scrollIntoView', before: desc.get.call(sc), stack: stackOf() }); return orig.sv.apply(this, a); };
  const onCv = (e) => { if (!on) return; const c = e.target; cvs.push({ t: +(performance.now() - t0).toFixed(1), idx: c.querySelector('article[data-part="chat-message"]')?.dataset.chatIndex ?? null, skipped: e.skipped }); };
  list.addEventListener('contentvisibilityautostatechange', onCv);
  const frame = () => {
    if (!on) return;
    const top = sc.getBoundingClientRect().top;
    const cs = list.querySelectorAll(':scope > [data-part="chat-message-container"]');
    let anchorIdx = null, anchorTop = null, sum = 0, skipped = 0;
    for (const c of cs) {
      const r = c.getBoundingClientRect(); sum += r.height;
      if (c.checkVisibility && !c.checkVisibility({ contentVisibilityAuto: true })) skipped++;
      if (anchorIdx === null && r.bottom > top + 1) { anchorIdx = c.querySelector('article[data-part="chat-message"]')?.dataset.chatIndex ?? 'x'; anchorTop = +(r.top - top).toFixed(1); }
    }
    // Rows are reverse-ordered: the first DOM child is the newest; the topmost visible row is the LAST child with bottom > top, so redo scan from the end.
    let aIdx = null, aTop = null;
    for (let i = cs.length - 1; i >= 0; i--) { const r = cs[i].getBoundingClientRect(); if (r.bottom > top + 1) { aIdx = cs[i].querySelector('article[data-part="chat-message"]')?.dataset.chatIndex ?? 'x'; aTop = +(r.top - top).toFixed(1); break; } }
    frames.push([+(performance.now() - t0).toFixed(1), sc.scrollTop, sc.scrollHeight, sc.clientHeight, cs.length, skipped, +sum.toFixed(1), aIdx, aTop]);
    raf = requestAnimationFrame(frame);
  };
  window.__s1838 = {
    sc, list,
    start() { frames.length = 0; writes.length = 0; cvs.length = 0; t0 = performance.now(); on = true; raf = requestAnimationFrame(frame); },
    stop() { on = false; cancelAnimationFrame(raf); },
    restore() { on = false; cancelAnimationFrame(raf); Object.defineProperty(proto, 'scrollTop', desc); proto.scrollTo = orig.to; proto.scrollBy = orig.by; proto.scrollIntoView = orig.sv; list.removeEventListener('contentvisibilityautostatechange', onCv); delete window.__s1838; },
    cols: ['t', 'scrollTop', 'scrollHeight', 'clientHeight', 'containers', 'cvSkipped', 'sumHeights', 'anchorIdx', 'anchorTop'],
    dump(from, n) { return JSON.stringify({ n: frames.length, frames: frames.slice(from, from + n) }); },
    dumpEvents() { return JSON.stringify({ writes, cvs }); },
    info() { return JSON.stringify({ frames: frames.length, writes: writes.length, cvs: cvs.length, scTag: sc.tagName, scClass: sc.className, scrollTop: sc.scrollTop, scrollHeight: sc.scrollHeight, clientHeight: sc.clientHeight, overflowAnchor: getComputedStyle(sc).overflowAnchor, ua: navigator.userAgent }); }
  };
  return window.__s1838.info();
})()

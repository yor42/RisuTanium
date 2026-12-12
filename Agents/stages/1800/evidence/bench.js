(async () => {
  const out = { ua: navigator.userAgent, dpr: devicePixelRatio, rows: [] }
  const mk = (w, h) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const x = c.getContext('2d')
    const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#c33'); g.addColorStop(0.5, '#3c9'); g.addColorStop(1, '#39c')
    x.fillStyle = g; x.fillRect(0, 0, w, h)
    for (let i = 0; i < 400; i++) { x.fillStyle = `hsla(${(i * 37) % 360},70%,50%,0.6)`; x.beginPath(); x.arc((i * 131) % w, (i * 197) % h, 10 + (i % 60), 0, 7); x.fill() }
    return c
  }
  // lag monitor: max gap between 5 ms timer ticks while an encode runs
  const lagRun = async (fn) => {
    let last = performance.now(), maxGap = 0
    const id = setInterval(() => { const n = performance.now(); maxGap = Math.max(maxGap, n - last); last = n }, 5)
    const t0 = performance.now()
    let res
    try { res = await fn() } finally { clearInterval(id) }
    const wall = performance.now() - t0
    return { wall: Math.round(wall), maxGap: Math.round(maxGap), res }
  }
  const sizes = [[512, 768], [1024, 1536], [1440, 2160]]
  for (const [w, h] of sizes) {
    const c = mk(w, h)
    for (const [kind, type, q] of [['toBlob', 'image/webp', 0.9], ['toDataURL', 'image/webp', 0.9], ['toBlob', 'image/jpeg', 0.9], ['toDataURL', 'image/jpeg', 0.9]]) {
      const reps = []
      for (let i = 0; i < 4; i++) {
        let r
        if (kind === 'toBlob') r = await lagRun(() => new Promise((res) => c.toBlob((b) => res(b ? { size: b.size, type: b.type } : null), type, q)))
        else r = await lagRun(async () => { const u = c.toDataURL(type, q); return { size: u.length, type: u.slice(5, u.indexOf(';')) } })
        reps.push({ wall: r.wall, maxGap: r.maxGap, size: r.res && r.res.size, type: r.res && r.res.type })
        await new Promise((r2) => setTimeout(r2, 50))
      }
      out.rows.push({ w, h, kind, type, q, reps })
    }
  }
  return out
})()

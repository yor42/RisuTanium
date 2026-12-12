(async () => {
const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }
const rng = (seed) => () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296 }
// smooth: gradient + 400 translucent circles (same as the #1800 bench). noisy: smooth plus +-12 per-channel noise (photo-like, hard for png/webp).
const fillSmooth = (c) => {
  const w = c.width, h = c.height, x = c.getContext('2d')
  const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#c33'); g.addColorStop(0.5, '#3c9'); g.addColorStop(1, '#39c')
  x.fillStyle = g; x.fillRect(0, 0, w, h)
  for (let i = 0; i < 400; i++) { x.fillStyle = `hsla(${(i * 37) % 360},70%,50%,0.6)`; x.beginPath(); x.arc((i * 131) % w, (i * 197) % h, 10 + (i % 60), 0, 7); x.fill() }
}
const addNoise = (c) => {
  const x = c.getContext('2d'), r = rng(12345)
  const band = 256
  for (let y0 = 0; y0 < c.height; y0 += band) {
    const hh = Math.min(band, c.height - y0)
    const id = x.getImageData(0, y0, c.width, hh), d = id.data
    for (let i = 0; i < d.length; i += 4) { const n = ((r() * 25) | 0) - 12; d[i] += n; d[i + 1] += n; d[i + 2] += n }
    x.putImageData(id, 0, y0)
  }
}
// chat-like: dark bg, bubbles, text lines (what html2canvas row canvases look like)
const fillChat = (c) => {
  const w = c.width, h = c.height, x = c.getContext('2d')
  x.fillStyle = '#1a1b26'; x.fillRect(0, 0, w, h)
  x.font = '28px sans-serif'; x.textBaseline = 'top'
  for (let y = 20, i = 0; y < h - 200; y += 260, i++) {
    x.fillStyle = i % 2 ? '#2b3a55' : '#3b2b55'; x.fillRect(30, y, w - 60, 230)
    x.fillStyle = '#ddd'
    for (let l = 0; l < 6; l++) x.fillText('The quick brown fox ' + (i * 7 + l) + ' jumps over the lazy dog and more words', 50, y + 14 + l * 34)
  }
}
const fillPage = (c) => {
  const w = c.width, h = c.height, x = c.getContext('2d')
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, h)
  x.fillStyle = '#111'; x.font = Math.round(h / 90) + 'px serif'; x.textBaseline = 'top'
  const lh = Math.round(h / 60)
  for (let y = lh * 2, i = 0; y < h - lh * 2; y += lh, i++) x.fillText('Lorem ipsum dolor sit amet consectetur ' + i + ' adipiscing elit sed do eiusmod tempor incididunt ut labore', w * 0.08, y)
}
// time one toDataURL (synchronous), then the downstream decode the callers do (split + base64 decode)
const timeCall = (c, type, q) => {
  const t0 = performance.now()
  let u, err = null
  try { u = q === undefined ? c.toDataURL(type) : c.toDataURL(type, q) } catch (e) { err = String(e) }
  const wall = performance.now() - t0
  if (err) return { wall: Math.round(wall), err }
  const t1 = performance.now()
  const b64 = u.split(',').at(-1) ?? ''
  let bytes = -1
  try { bytes = atob(b64).length } catch (e) { bytes = -2 }
  const post = performance.now() - t1
  return { wall: Math.round(wall), post: Math.round(post), mime: u.slice(5, u.indexOf(';')), chars: u.length, bytes }
}
const rep = (c, type, q, n = 4) => { const out = []; for (let i = 0; i < n; i++) out.push(timeCall(c, type, q)); return out }
const alive = () => { const t = performance.now(); return new Promise((r) => setTimeout(() => r(Math.round(performance.now() - t)), 0)) }
const out = { ua: navigator.userAgent, rows: [] }
const cases = [
  ['lossy compress webp q75 (real call)', 3000, 2250, 'image/webp', 75],
  ['lossy compress webp q75 (real call)', 3000, 3000, 'image/webp', 75],
  ['lossy compress webp q0.8 (valid-range control)', 3000, 3000, 'image/webp', 0.8],
  ['playground/reencode png 12MP', 4000, 3000, 'image/png', undefined],
  ['playground/reencode png 50MP', 8160, 6120, 'image/png', undefined],
]
for (const [label, w, h, type, q] of cases) for (const kind of ['smooth', 'noisy']) {
  let c
  try { c = mkCanvas(w, h); fillSmooth(c); if (kind === 'noisy') addNoise(c) } catch (e) { out.rows.push({ case: label, w, h, kind, setupErr: String(e) }); continue }
  out.rows.push({ case: label, w, h, kind, type, q, reps: rep(c, type, q, 3), tick: await alive() })
  c.width = 0; c.height = 0
}
return out
})()

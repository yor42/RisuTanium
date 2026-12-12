// Synthetic byte pattern shared by the page prelude (embedded by mk.mjs) and the host expect.mjs. No DOM, no Node API.
// The stream is a series of 64 KiB units: unit u is the seeded xorshift32 block of `seed` whose first four bytes hold u (LE).
// Any chunking that starts on a unit boundary reproduces the same stream, so the host can hash it with node:crypto.
const UNIT = 65536;
const patCache = new Map();
function patBase(seed) {
  let b = patCache.get(seed);
  if (b) return b;
  b = new Uint8Array(UNIT);
  let x = (seed >>> 0) || 0x9e3779b9;
  for (let i = 0; i < UNIT; i += 4) {
    x = (x ^ (x << 13)) >>> 0; x = (x ^ (x >>> 17)) >>> 0; x = (x ^ (x << 5)) >>> 0;
    b[i] = x & 255; b[i + 1] = (x >>> 8) & 255; b[i + 2] = (x >>> 16) & 255; b[i + 3] = (x >>> 24) & 255;
  }
  patCache.set(seed, b);
  return b;
}
// Fills buf with the stream bytes of units startUnit.. (the last unit may be partial).
function patFill(buf, seed, startUnit) {
  const base = patBase(seed);
  for (let o = 0, u = startUnit; o < buf.length; o += UNIT, u++) {
    const n = Math.min(UNIT, buf.length - o);
    buf.set(n === UNIT ? base : base.subarray(0, n), o);
    if (n >= 4) { buf[o] = u & 255; buf[o + 1] = (u >>> 8) & 255; buf[o + 2] = (u >>> 16) & 255; buf[o + 3] = (u >>> 24) & 255; }
  }
}

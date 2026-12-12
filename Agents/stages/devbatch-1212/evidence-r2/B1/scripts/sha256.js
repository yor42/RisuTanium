// Incremental SHA-256 (the page has no streaming digest). Verified against node:crypto by selftest.mjs.
function Sha256() {
  const K = new Uint32Array(64), H = new Uint32Array(8), W = new Uint32Array(64);
  const frac = (v) => Math.floor((v - Math.floor(v)) * 4294967296) >>> 0;
  const primes = []; for (let n = 2; primes.length < 64; n++) { if (primes.every((p) => n % p)) primes.push(n); }
  for (let i = 0; i < 64; i++) K[i] = frac(Math.cbrt(primes[i]));
  for (let i = 0; i < 8; i++) H[i] = frac(Math.sqrt(primes[i]));
  const tail = new Uint8Array(64); let tl = 0, total = 0;
  function block(p, o) {
    for (let i = 0; i < 16; i++) { const j = o + i * 4; W[i] = ((p[j] << 24) | (p[j + 1] << 16) | (p[j + 2] << 8) | p[j + 3]) >>> 0; }
    for (let i = 16; i < 64; i++) {
      const a = W[i - 15], b = W[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  function update(data) {
    total += data.length; let i = 0;
    if (tl > 0) {
      const n = Math.min(64 - tl, data.length); tail.set(data.subarray(0, n), tl); tl += n; i = n;
      if (tl < 64) return;
      block(tail, 0); tl = 0;
    }
    for (; i + 64 <= data.length; i += 64) block(data, i);
    if (i < data.length) { tail.set(data.subarray(i), 0); tl = data.length - i; }
  }
  function hex() {
    const bits = total * 8; const pad = new Uint8Array(((tl < 56 ? 56 : 120) - tl) + 8); pad[0] = 0x80;
    const hi = Math.floor(bits / 4294967296), lo = bits >>> 0; const n = pad.length;
    pad[n - 8] = hi >>> 24; pad[n - 7] = (hi >>> 16) & 255; pad[n - 6] = (hi >>> 8) & 255; pad[n - 5] = hi & 255;
    pad[n - 4] = lo >>> 24; pad[n - 3] = (lo >>> 16) & 255; pad[n - 2] = (lo >>> 8) & 255; pad[n - 1] = lo & 255;
    const keep = total; update(pad); total = keep;
    return [...H].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }
  return { update, hex };
}

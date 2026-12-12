// Stage frame builder for the N1 page (no bench exists in a non-measure build). Same layout as stageFrame.ts:
// RSTG, version 1, three zero bytes, 8 id bytes, u64 LE offset, u32 LE body length, u32 LE seq, body.
function encFrame(seq, idHex, offset, body) {
  const buffer = new ArrayBuffer(32 + body.length); const bytes = new Uint8Array(buffer); const view = new DataView(buffer);
  bytes.set([0x52, 0x53, 0x54, 0x47, 1, 0, 0, 0], 0);
  for (let i = 0; i < 8; i++) bytes[8 + i] = parseInt(idHex.slice(i * 2, i * 2 + 2), 16);
  view.setBigUint64(16, BigInt(offset), true); view.setUint32(24, body.length, true); view.setUint32(28, seq, true);
  bytes.set(body, 32);
  return buffer;
}

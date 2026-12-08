// node named.mjs <distAssetsDir> <file.heapprofile>... : total allocation MB under frames whose source-mapped name/file matches each pattern
import fs from 'node:fs'
import { createRequire } from 'node:module'
const req = createRequire('C:/Projects/RisuAI/node_modules/.pnpm/@jridgewell+trace-mapping@0.3.31/node_modules/@jridgewell/trace-mapping/package.json')
const { TraceMap, originalPositionFor } = req('@jridgewell/trace-mapping')
const [DIST, ...files] = process.argv.slice(2)
const maps = new Map()
const mapFor = (url) => { const f = url.split('/').pop().split('?')[0]; if (!maps.has(f)) { const mp = DIST + '/' + f + '.map'; maps.set(f, fs.existsSync(mp) ? new TraceMap(fs.readFileSync(mp, 'utf8')) : null) } return maps.get(f) }
const key = (cf) => {
  if (!cf.url) return (cf.functionName || '(anon)') + ' @ (native)'
  const m = /\.js$/.test(cf.url.split('?')[0]) ? mapFor(cf.url) : null
  if (m) { try { const o = originalPositionFor(m, { line: cf.lineNumber + 1, column: cf.columnNumber }); if (o && o.source) return `${o.name || cf.functionName || '(anon)'} @ ${o.source}` } catch {} }
  return `${cf.functionName || '(anon)'} @ ${cf.url.split('/').pop()}`
}
const pats = { resetAssetsCache: /resetAssetsCache|rebuildSelectedAssetsCache/, getAssetSrc: /getAssetSrc/, getModuleAssets: /getModuleAssets/, encodeScopedParts: /encodeScopedParts/, changeChatTo: /changeChatTo/, dompurifyClone: /(^|\W)clone @ .*purify/, getLabelledModuleTriggers: /getLabelledModuleTriggers/, runScriptPass: /runScriptPass/, loadLoreBook: /loadLoreBookV3Prompt/, structuredClonePoly: /core-js/ }
for (const f of files) {
  const p = JSON.parse(fs.readFileSync(f, 'utf8')); let all = 0; const tot = {}; for (const k in pats) tot[k] = 0
  const walk = (n, hit) => {
    const k = key(n.callFrame); const h = { ...hit }; const s = n.selfSize || 0; all += s
    for (const [name, re] of Object.entries(pats)) if (re.test(k)) h[name] = true
    if (s) for (const name in h) tot[name] += s
    for (const c of n.children || []) walk(c, h)
  }
  walk(p.head, {})
  const MB = x => +(x / 1048576).toFixed(1)
  console.log(f.split(/[\/]/).pop().padEnd(36), 'total', MB(all), Object.entries(tot).map(([k, v]) => `${k}=${MB(v)}`).join(' '))
}

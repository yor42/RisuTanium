// node mk-f.mjs <body.js> <out.js> [@cfg.json | cfgJson]
// Like mk-s5.mjs, with preludef.js (the #1726 stage F helpers) after preludes5.js. Existing generators are untouched.
import { readFileSync, writeFileSync } from 'node:fs'
const [body, out, cfg] = process.argv.slice(2)
if (!body || !out) { console.error('usage: node mk-f.mjs <body.js> <out.js> [@cfg.json | cfgJson]'); process.exit(2) }
const here = (name) => new URL('./' + name, import.meta.url)
const text = (name) => readFileSync(here(name), 'utf8')
let cfgText = ''
if (cfg) {
  const raw = cfg.startsWith('@') ? readFileSync(cfg.slice(1), 'utf8').replace(new RegExp('^' + String.fromCharCode(0xFEFF)), '') : cfg
  JSON.parse(raw)
  cfgText = 'const CFG = ' + raw + ';\n'
}
writeFileSync(out, '(async () => {\n' + text('pattern.js') + '\n' + text('sha256.js') + '\n' + text('frame.js') + '\n' + text('prelude.js') + '\n' + text('preludeb.js') + '\n' + text('preludes3.js') + '\n' + text('preludes5.js') + '\n' + text('preludef.js') + '\n' + cfgText + readFileSync(body, 'utf8') + '\n})()\n')

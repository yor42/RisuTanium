// node pc-build.mjs [--out <dir>]
// A production Vite build of pc/index.html with the repository's vite.config.ts, written to a directory outside the
// checkout (default %TEMP%/lua-worker/pc-dist). The page imports the real script host, so the build emits the real Worker
// chunk and the bundled glue asset. Exit codes: 0 built, 2 bad argument or an output inside the checkout.
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..', '..')
const argv = process.argv.slice(2)
const flag = argv.indexOf('--out')
const out = path.resolve(flag >= 0 ? argv[flag + 1] : path.join(os.tmpdir(), 'lua-worker', 'pc-dist'))
const inside = path.relative(repo, out)
if (!inside.startsWith('..') && !path.isAbsolute(inside)) {
  console.error('pc-build: the output directory must be outside the checkout: ' + out)
  process.exit(2)
}

await build({
  configFile: path.join(repo, 'vite.config.ts'),
  root: path.join(here, 'pc'),
  base: './',
  logLevel: 'warn',
  build: { outDir: out, emptyOutDir: true },
})
console.log('pc-build: built ' + out)

import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
// APPLY_COST_WORKTREE: repo root; defaults to three levels above this file (in place in the repo).
// APPLY_COST_SCRATCH: empty directory outside every repository; defaults to this file's directory.
// Both must be set when this file is copied into the scratch directory. Nothing is thrown at load
// time, so tools that merely discover the file (svelte-check) are not broken by it.
const here = fileURLToPath(new URL('.', import.meta.url))
const WORKTREE = resolve(process.env.APPLY_COST_WORKTREE ?? resolve(here, '../../..'))
const SCRATCH = resolve(process.env.APPLY_COST_SCRATCH ?? here)
const req = createRequire(resolve(WORKTREE, 'package.json'))
const { svelte } = await import(pathToFileURL(req.resolve('@sveltejs/vite-plugin-svelte')).href)
const wasm = (await import(pathToFileURL(req.resolve('vite-plugin-wasm')).href)).default
const { svelteProxyPatch } = await import(pathToFileURL(resolve(WORKTREE, 'patches/svelte-5.57.3/plugin.mjs')).href)
// NOLIGHT=1 builds a control with wantsLightBase forced false (the light proof jobs are never queued) into dist-nolight.
// The descriptor's modes are not read by the apply path (the archive manifest is), so stripping them in entry.ts is no control.
const nolight = { name: 'nolight', transform(code, id) {
  if (process.env.NOLIGHT && /themePack[\/]lightBase.ts$/.test(id)) {
    const out = code.replace(/return modes.length === 1.*/, 'return false')
    if (out === code) throw new Error('nolight patch missed')
    return out } return null } }
export default {
  root: SCRATCH,
  plugins: [nolight, svelteProxyPatch(), svelte({ compilerOptions: { experimental: { async: true } } }), wasm()],
  resolve: { alias: { src: resolve(WORKTREE, 'src') } },
  build: { outDir: process.env.NOLIGHT ? 'dist-nolight' : 'dist', emptyOutDir: true, minify: 'oxc', target: 'baseline-widely-available' },
  worker: { format: 'es' }, server: { fs: { strict: false } }
}

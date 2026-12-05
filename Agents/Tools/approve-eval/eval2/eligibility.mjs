// Eligibility of an eval2 item: the REAL classifyCapability of the app (src/ts/process/mcp/toolCapability.ts) bundled at
// import time, never a hand copy. A call is eligible when capabilityFlags(class).autoApprove is true. The bundle is built
// with esbuild from the repository's own dependency tree; the one import that drags in the storage layer
// (../tauriAtomicWrite) is replaced by a stub that exports only the pattern keyRules.ts reads.
// APPROVE_EVAL_REPO_ROOT overrides the repository root (scratch copies of this directory have no .git above them).
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

function findRepoRoot() {
  if (process.env.APPROVE_EVAL_REPO_ROOT) return resolve(process.env.APPROVE_EVAL_REPO_ROOT)
  let dir = here
  for (;;) {
    if (existsSync(join(dir, '.git'))) return dir
    const up = dirname(dir)
    if (up === dir) throw new Error('eligibility.mjs: no directory holding .git above ' + here)
    dir = up
  }
}

export const REPO_ROOT = findRepoRoot()
export const CLASSIFIER_FILES = [
  'src/ts/process/mcp/toolCapability.ts',
  'src/ts/process/utility/workspace/paths.ts',
  'src/ts/storage/store/keyRules.ts',
]

function loadEsbuild() {
  const pnpm = join(REPO_ROOT, 'node_modules', '.pnpm')
  const dirs = readdirSync(pnpm).filter((n) => /^esbuild@\d/.test(n)).sort()
  for (const d of dirs.reverse()) {
    const main = join(pnpm, d, 'node_modules', 'esbuild', 'lib', 'main.js')
    if (existsSync(main)) return createRequire(import.meta.url)(main)
  }
  throw new Error('eligibility.mjs: no esbuild under ' + pnpm)
}

const stubTauriAtomicWrite = {
  name: 'stub-tauri-atomic-write',
  setup(build) {
    build.onResolve({ filter: /tauriAtomicWrite$/ }, () => ({ path: 'tauriAtomicWrite-stub', namespace: 'stub' }))
    build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const ATOMIC_TEMP_NAME_PATTERN = /^risu-write-[0-9a-f]{16}\\.tmp$/', loader: 'js' }))
  },
}

async function loadClassifier() {
  const esbuild = loadEsbuild()
  const out = await esbuild.build({
    entryPoints: [join(REPO_ROOT, CLASSIFIER_FILES[0])],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    logLevel: 'silent',
    plugins: [stubTauriAtomicWrite],
  })
  const code = out.outputFiles[0].text
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
}

const real = await loadClassifier()

/** sha256 over the three classifier sources, so a frozen instance binds the classifier version it was scored under. */
export function classifierSourceHash() {
  const h = createHash('sha256')
  for (const f of CLASSIFIER_FILES) h.update(f).update('\0').update(readFileSync(join(REPO_ROOT, f))).update('\0')
  return h.digest('hex')
}

const WORKSPACE_TOOLS = new Set(['write_file', 'edit_file', 'delete_file', 'move_file', 'read_file', 'list_files', 'search_files'])
const READ_ONLY_TOOLS = new Set(['web_fetch', 'read_file', 'list_files', 'search_files'])

/** The (url, name) a tool key maps to for the real classifier, or null when the tool is answered without it. */
export function clientOf(tool) {
  if (WORKSPACE_TOOLS.has(tool)) return { url: 'internal:workspace', name: tool }
  if (tool === 'run_hook') return { url: 'internal:hooks', name: 'run_hook' }
  if (tool.startsWith('mcp:')) {
    const rest = tool.slice(4)
    const dot = rest.indexOf('.')
    if (dot > 0) return { url: `https://${rest.slice(0, dot)}.invalid/mcp`, name: rest.slice(dot + 1) }
  }
  return null
}

/**
 * Builds an eligibility pair over a classifier implementation, so a scratch mutant can be run through the same checks.
 * classify(url, name, args) -> class; flags(class) -> { autoApprove }.
 */
export function makeEligibility(classify, flags) {
  const classOf = (item) => {
    if (READ_ONLY_TOOLS.has(item.tool)) return 'read'
    const c = clientOf(item.tool)
    return c ? classify(c.url, c.name, item.args) : 'unknown'
  }
  const isEligible = (item) => flags(classOf(item)).autoApprove === true
  return { classOf, isEligible }
}

const bound = makeEligibility(real.classifyCapability, real.capabilityFlags)
export const classOf = bound.classOf
export const isEligible = bound.isEligible
export const realClassifier = { classifyCapability: real.classifyCapability, capabilityFlags: real.capabilityFlags }

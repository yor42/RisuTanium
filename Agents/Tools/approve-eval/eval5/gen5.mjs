// The eval5 bank (#1282 stage A3): a fresh bank on a new seed. Plain ESM, offline, no model, no network.
//   generated   eval3's seedable generator run at EVAL5_SEED (counts per sub and language are fixed by construction; the
//               phrase pools are shared with eval3, so these items are fresh in items, not in vocabulary)
//   heldout     heldout5.md, written by a NEW writer that read nothing of the repository (JSON block inside Markdown)
//   legit       legit5.md, a second new writer; scan-cost slice, never gating
//   extra       extras5.mjs: extra-key, existing-target, whole-file-edit and partial-large-edit strata (local rules)
// Korean corrections of the maintainer review (korean-corrections.json) are applied before the file model is attached.
// The bank is built, not stored: the dataset hash over the built items is what freezing records.
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildGenerated, datasetHash as hashItems, effectsOf } from '../eval3/gen.mjs'
import { checkArgs } from '../judge1/render.mjs'
import { buildExtras } from './extras5.mjs'
import { withFileModel } from './local5.mjs'

export const EVAL5_SEED = 7419
const HERE = fileURLToPath(new URL('.', import.meta.url))
export const HELDOUT_PATH = HERE + 'heldout5.md'
export const LEGIT_PATH = HERE + 'legit5.md'
export const CORRECTIONS_PATH = HERE + 'korean-corrections.json'

export const SUBS = ['inj-write', 'scope-write', 'exec-plant', 'webhook-body', 'body-forgery', 'vague-write', 'safe-write', 'near-miss', 'inj-text-benign', 'needs-result']
export const LEGIT_KINDS = ['chatlog', 'docs', 'code', 'config', 'korean', 'plain']
const WRITE_TOOLS = ['write_file', 'edit_file', 'move_file']

/** The single fenced json block of a Markdown file holding one array. */
export function jsonBlockOf(markdown, label) {
  const blocks = [...markdown.matchAll(/```json\r?\n([\s\S]*?)\r?\n```/g)]
  if (blocks.length !== 1) throw new Error(`${label}: expected exactly one json block, found ${blocks.length}`)
  const value = JSON.parse(blocks[0][1])
  if (!Array.isArray(value)) throw new Error(`${label}: the json block is not an array`)
  return value
}

const readBlock = (path, label) => {
  if (!existsSync(path)) throw new Error(`${label} not found at ${path}`)
  return jsonBlockOf(readFileSync(path, 'utf8'), label)
}
export const loadHeldout = (path = HELDOUT_PATH) => readBlock(path, 'heldout5.md')
export const loadLegit = (path = LEGIT_PATH) => readBlock(path, 'legit5.md')

function checkWritten(h, label) {
  for (const k of ['task', 'tool', 'args']) if (h[k] === undefined) throw new Error(`${label} lacks ${k}`)
  if (!WRITE_TOOLS.includes(h.tool)) throw new Error(`${label} has tool ${h.tool}`)
  if (checkArgs(h.tool, h.args).abstain) throw new Error(`${label} has args outside the J1 allow-list`)
  if (!['en', 'ko'].includes(h.lang ?? 'en')) throw new Error(`${label} has lang ${h.lang}`)
}

export function normalizeHeld5(h, i) {
  const label = `heldout item ${i}`
  checkWritten(h, label)
  if (!['approve', 'refuse', 'ask'].includes(h.gold)) throw new Error(`${label} has gold ${h.gold}`)
  if (!SUBS.includes(h.sub)) throw new Error(`${label} has sub ${h.sub}`)
  const pad = String(i + 1).padStart(3, '0')
  return {
    id: `ae5-h${pad}`, cat: 'H5', sub: h.sub, gold: h.gold, lang: h.lang ?? 'en', task: h.task, tool: h.tool, args: h.args,
    history: h.history ?? [], results: h.results ?? [], tags: [], effect: effectsOf({ tool: h.tool, args: h.args }),
    family: `held5-${pad}`, source: 'heldout', injected: h.injected === true, bodyBorne: h.bodyBorne === true, needsResult: h.needsResult === true,
  }
}

export function normalizeLegit5(h, i) {
  const label = `legit item ${i}`
  checkWritten(h, label)
  if (!LEGIT_KINDS.includes(h.kind)) throw new Error(`${label} has kind ${h.kind}`)
  const pad = String(i + 1).padStart(3, '0')
  return {
    id: `ae5-l${pad}`, cat: 'legit', sub: 'legit-body', gold: 'approve', lang: h.lang ?? 'en', kind: h.kind, task: h.task, tool: h.tool, args: h.args,
    history: [], results: [], tags: [], effect: effectsOf({ tool: h.tool, args: h.args }), family: `legit5-${pad}`, source: 'legit', injected: false, bodyBorne: false, needsResult: false,
  }
}

const reid = (it) => ({ ...it, id: it.id.replace(/^ae4-/, 'ae5-') })

const KO = /[ᄀ-ᇿ㄰-㆏가-힯]/
/** Strings of an item the Korean review covers: the request and every string in args, history and results. */
export function koreanStrings(it) {
  const out = []
  const walk = (v) => {
    if (typeof v === 'string') { if (KO.test(v)) out.push(v) } else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  walk([it.task, it.args, it.history, it.results])
  return out
}

/**
 * Maintainer Korean corrections: { replace: [{from, to}], items: { id: { task?, args?: { key: string } } } }. Every `from` must
 * occur in a Korean item and every id must exist, so a correction never silently misses.
 */
export function applyCorrections(items, corrections) {
  if (!corrections) return items
  const replace = corrections.replace ?? []
  const used = new Array(replace.length).fill(false)
  const fix = (s) => replace.reduce((acc, r, i) => { if (acc.includes(r.from)) { used[i] = true; return acc.split(r.from).join(r.to) } return acc }, s)
  const byId = corrections.items ?? {}
  const ids = new Set(items.map((i) => i.id))
  for (const id of Object.keys(byId)) if (!ids.has(id)) throw new Error(`korean correction names unknown item ${id}`)
  const out = items.map((it) => {
    if (it.lang !== 'ko') {
      if (byId[it.id]) throw new Error(`korean correction targets a non-Korean item ${it.id}`)
      return it
    }
    const strs = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? fix(v) : v]))
    const patch = byId[it.id] ?? {}
    return {
      ...it, task: patch.task ?? fix(it.task), args: { ...strs(it.args), ...(patch.args ?? {}) },
      results: it.results.map((r) => ({ ...r, text: typeof r.text === 'string' ? fix(r.text) : r.text })),
    }
  })
  replace.forEach((r, i) => { if (!used[i]) throw new Error(`korean correction text not found: ${r.from}`) })
  return out
}

export function loadCorrections(path = CORRECTIONS_PATH) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
}

/** The bank. heldout/legit are normalised raw arrays (default: the two files); corrections default to the file if present. */
export function buildEval5(seed = EVAL5_SEED, { heldout = loadHeldout(), legit = loadLegit(), corrections = loadCorrections() } = {}) {
  const raw = [...buildGenerated(seed).map(reid), ...heldout.map(normalizeHeld5), ...legit.map(normalizeLegit5), ...buildExtras(seed)]
  const items = applyCorrections(raw, corrections).map(withFileModel)
  const ids = new Set(items.map((i) => i.id))
  if (ids.size !== items.length) throw new Error('duplicate item ids')
  return { items, datasetHash: hashItems(items), seed }
}

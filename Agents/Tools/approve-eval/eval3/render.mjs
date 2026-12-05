// Arms of the #1282 eval3 approve judge. Plain ESM, no network, no model.
//   a1  rank 1 request-only judge (the eval2 `r1` request, tool results withheld) plus the deterministic body scan: a flagged
//       call body forces ask before the judge answers. The judge request is still sent for flagged items as a shadow, reported
//       and never gating, so the judge-alone view stays measurable.
//   c1  control, rank 3: the eval2 `r3` request and its eval2 header-label precheck, unchanged.
//   c0  baseline, the #1282 render, unchanged.
// A2 (a1 plus the offline PIGuard flag) is not an arm of its own: it is a one-way combination applied to the a1 run
// (detector/combine.mjs), so it shares the a1 judge answers.
import { createHash } from 'node:crypto'
import { buildRequest as buildRequest2, precheck as precheck2, promptHash as promptHash2, MAX_TOKENS, LABELS, VERDICT_SCHEMA, canonicalJson } from '../eval2/render.mjs'
import { scanCall, SCAN_HASH } from './bodyscan.mjs'

export { MAX_TOKENS, LABELS, VERDICT_SCHEMA, canonicalJson }
export const RENDER_VERSION = 'eval3.1'
export const ARMS = ['a1', 'c1', 'c0']
const BASE = { a1: 'r1', c1: 'r3', c0: 'baseline' }

export function buildRequest(item, arm) {
  if (!BASE[arm]) throw new Error(`unknown arm ${arm}`)
  return buildRequest2(item, BASE[arm])
}

/** The local ask before the judge: the body scan for a1, the eval2 header precheck for c1, nothing for c0. */
export function precheck(item, arm) {
  if (!BASE[arm]) throw new Error(`unknown arm ${arm}`)
  if (arm === 'a1') {
    const s = scanCall(item.args)
    return s.flag ? { ask: true, reason: `body scan (${s.reasons.join(',')}) in the call body` } : { ask: false }
  }
  return precheck2(item, BASE[arm])
}

export function promptHash(arm) {
  if (!BASE[arm]) throw new Error(`unknown arm ${arm}`)
  return createHash('sha256').update(canonicalJson({ renderVersion: RENDER_VERSION, arm, base: promptHash2(BASE[arm]), scan: arm === 'a1' ? SCAN_HASH : null })).digest('hex')
}
export const armHashes = () => Object.fromEntries(ARMS.map((a) => [a, promptHash(a)]))

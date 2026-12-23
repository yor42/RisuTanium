import { writable } from 'svelte/store'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { risuChatParser } from '../../parser.svelte'
import { resetChatVariables } from './lib'
import { DBState } from '../../../stores.svelte'

//#region module mocks

vi.mock(
  import('../../../storage/database.svelte'),
  () =>
    ({
      appVer: '1234.5.67',
      getCurrentCharacter: () => ({}),
      getDatabase: () => ({}),
    }) as typeof import('../../../storage/database.svelte'),
)

vi.mock(import('../../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: () => Promise.resolve(''),
  readImage: () => Promise.resolve(undefined),
}))

vi.mock(import('../../../stores.svelte'), () => {
  return {
    DBState: {
      db: {
        characters: [
          {
            chatPage: 0,
            chats: [
              {
                scriptstate: {},
              },
            ],
            defaultVariables: '',
          },
        ],
        globalChatVariables: {},
        templateDefaultVariables: '',
      },
    },
    selIdState: {
      selId: 0,
    },
    selectedCharID: writable(0),
  } as typeof import('../../../stores.svelte')
})

//#endregion

// The fixture is recorded from the unmodified parser at BASE_SHA. Output, variable state and
// thrown messages must stay identical for every generated template, so a change to the scan
// loop that alters any of them fails here with the template index and text.
// Record mode (EACH_SCAN_GOLDEN_WRITE=<absolute path>) is meant for a base checkout only.
const BASE_SHA = '3f69536fc11172a01a77f318aa47a6c5d886c2e0'
const SEED = 2764
const N = 1500
const FIXTURE_PATH = path.join(process.cwd(), 'src/ts/parser/tests/fixtures/eachScan.golden.json')

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Characters that can pair with a neighbouring char across an expansion edge.
const STRADDLE = ['{', '}', '#', '{{', '}}', '#}', '{x}', '{#']

// No clock, idle, message-history or other environment-dependent macro appears here, and
// the only random source is Math.random, which the run stubs per template.
function gen(r: () => number, depth: number, slots: string[], inFunc: boolean, stats: { each: number, straddle: number }): string {
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)]
  const n = 1 + Math.floor(r() * 4)
  let s = ''
  for (let k = 0; k < n; k++) {
    const c = Math.floor(r() * 26)
    const sl = slots.length ? pick(slots) : 'z'
    switch (c) {
      case 0: s += pick(['a', ' ', '\n', 'xy', '{', '}', '#', '<', '>', '{x}', '}}', '{{', '{#', '#}', '  \n ']); break
      case 1: case 2: case 3: case 4: {
        if (depth > 3) { s += 'q'; break }
        const v = 'v' + depth + k
        const arr = pick([
          '[1,2]', '[]', '["a","b","c"]', '[[1,2],[3]]', '[{"k":1}]', `{{slot::${sl}}}`, '{{getvar::arr}}',
          '[1,2,3,4,5]', 'notjson', '[" x ",2]', '["{","}","#"]', '["{{","}}","#}"]', '["{","{q"]',
          '["#","}"," "]', 'a§b§c', '1§2', '[""]', '["  ","x"]', '["{x}","{#","#}"]',
        ])
        const mode = pick(['', '', '::keep'])
        const asPart = r() < 0.85 ? ` as ${v}` : (r() < 0.5 ? ` ${v}` : '')
        const body = pick([
          gen(r, depth + 1, [...slots, v], inFunc, stats),
          `{{slot::${v}}}`,
          ` {{slot::${v}}} `,
          gen(r, depth + 1, [...slots, v], inFunc, stats) + `{{slot::${v}}}`,
        ])
        stats.each++
        s += `{{#each${mode} ${arr}${asPart}}}${body}{{/each}}`
        if (r() < 0.45) {
          s += pick(STRADDLE)
          stats.straddle++
        }
        break
      }
      case 5: s += `{{slot::${sl}}}`; break
      case 6: s += `{{setvar::a::${pick(['1', '2', `{{slot::${sl}}}`, '[1,2]'])}}}`; break
      case 7: s += pick(['{{getvar::a}}', '{{getvar::arr}}', '{{setvar::arr::[7,8]}}']); break
      case 8: if (depth > 3) { s += 'w'; break } s += `{{#when::{{getvar::a}}::is::1}}${gen(r, depth + 1, slots, inFunc, stats)}{{:else}}${gen(r, depth + 1, slots, inFunc, stats)}{{/when}}`; break
      case 9: if (depth > 3) { s += 'i'; break } s += `{{#if {{slot::${sl}}}}}${gen(r, depth + 1, slots, inFunc, stats)}{{/if}}`; break
      case 10: if (depth > 3) { s += 'p'; break } s += `{{#pure}}${gen(r, depth + 1, slots, inFunc, stats)}{{/pure}}`; break
      case 11: if (depth > 3) { s += 'e'; break } s += `{{#escape}}${gen(r, depth + 1, slots, inFunc, stats)}{{/escape}}`; break
      case 12: if (depth > 2) { s += 'f'; break } s += `{{#func f${depth}}}${gen(r, depth + 1, slots, true, stats)}<{{arg::1}}>{{/func}}`; break
      case 13: if (inFunc) { s += 'c'; break } s += `{{call::f${Math.floor(r() * 3)}::${pick(['A', `{{slot::${sl}}}`])}}}`; break
      case 14: s += pick(['<user>', '<char>', '<bot>', '<USER>']); break
      case 15: s += pick(['{#legacy#}', '{{#if 1}}L', '{{/if}}', '{#if 1\nA#}']); break
      case 16: s += pick(['{{// c}}', '{{/}}', '{{/each}}', '{{#each [1] as u}}']); break
      case 17: s += pick(['{{calc::1+2}}', `{{calc::{{slot::${sl}}}*2}}`, '{{tempvar::t}}', '{{settempvar::t::9}}']); break
      case 18: if (r() < 0.15) s += `{{return::{{slot::${sl}}}}}`; else s += 'R'; break
      case 19: if (depth > 3) { s += 'o'; break } s += `{{#each [1,2] as ${sl}}}${gen(r, depth + 1, slots, inFunc, stats)}{{/each}}`; stats.each++; break
      case 20: s += '\\{\\{x\\}\\}'; break
      case 21: s += `{{${pick(['trim', 'upper', 'lower'])}::  {{slot::${sl}}}  }}`; break
      case 22: s += pick(['{{randint::1::1000}}', '{{random::a::b::c}}', '{{dice::2d6}}']); break
      case 23: if (depth > 3) { s += 'd'; break } s += `{{#pure_display}}${gen(r, depth + 1, slots, inFunc, stats)}{{/pure_display}}`; break
      case 24: s += pick(['{{#each [1] as t}}{{#each ["{"] as u}}{{slot::u}}{{/each}}{{/each}}', '{{#each ["{{#each [1] as m}}x{{/each}}"] as o}}{{slot::o}}{{/each}}']); stats.each++; stats.straddle++; break
      default: s += 'T'
    }
  }
  return s
}

function buildTemplates(): { templates: string[], each: number, straddle: number } {
  const r = mulberry32(SEED)
  const stats = { each: 0, straddle: 0 }
  const templates: string[] = []
  let withEach = 0
  let withStraddle = 0
  for (let i = 0; i < N; i++) {
    const before = { ...stats }
    templates.push(gen(r, 0, [], false, stats))
    if (stats.each > before.each) withEach++
    if (stats.straddle > before.straddle) withStraddle++
  }
  return { templates, each: withEach, straddle: withStraddle }
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex')

function runTemplate(tpl: string, i: number): string {
  resetChatVariables()
  const rnd = mulberry32(SEED ^ ((i + 1) * 2654435761))
  vi.spyOn(Math, 'random').mockImplementation(rnd)
  let out: string
  try {
    out = risuChatParser(tpl, { runVar: true })
  } catch (e) {
    out = 'THROW:' + (e instanceof Error ? e.message : String(e))
  }
  const state = JSON.stringify([
    DBState.db.characters[0].chats[0].scriptstate,
    DBState.db.globalChatVariables,
  ])
  return sha(JSON.stringify([out, state])).slice(0, 16)
}

describe('#each scan golden (recorded from the unmodified parser)', () => {
  beforeAll(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterAll(() => {
    vi.restoreAllMocks()
  })

  test('outputs and variable state match the base recording', () => {
    const { templates, each, straddle } = buildTemplates()
    const templatesSha = sha(templates.join('\u0000'))
    const rows = templates.map((t, i) => runTemplate(t, i))

    const writePath = process.env.EACH_SCAN_GOLDEN_WRITE
    if (writePath) {
      writeFileSync(writePath, JSON.stringify({ baseSha: BASE_SHA, seed: SEED, n: N, templatesSha, rows }, null, 0) + '\n')
      return
    }

    // The generator is part of the contract: drift is reported before any row comparison.
    expect(each).toBeGreaterThanOrEqual(800)
    expect(straddle).toBeGreaterThanOrEqual(250)
    const fx = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
      baseSha: string, seed: number, n: number, templatesSha: string, rows: string[]
    }
    expect(fx.seed).toBe(SEED)
    expect(fx.n).toBe(N)
    expect(fx.templatesSha).toBe(templatesSha)
    expect(fx.rows.length).toBe(N)

    const bad: string[] = []
    for (let i = 0; i < N; i++) {
      if (rows[i] !== fx.rows[i]) {
        bad.push(`#${i}: ${JSON.stringify(templates[i])}`)
      }
    }
    expect(bad.length, bad.slice(0, 5).join('\n')).toBe(0)
  })
})

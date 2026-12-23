// T29 and the probe half of T17: every probe vector of the design rounds, run in display options through the real router
// with the pinned wasm, next to the fork's own render (the executed fork column). The vectors are transcribed as literal
// strings from the read-only probe snapshot named in each group; they are synthetic templates.
// REAL: the wasm, loader, engine, host, the fork parser. MOCKED: the database, the stores and the asset URL.
import { appendFileSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { bootRealEngine, displayOptions, pinClock, resetWorld, unpinClock, world, type RealEngine } from './realEngine.test-helpers'

vi.mock('@panpka/rapidcbs/rcbs.wasm?url', async () => (await import('./realEngine.test-helpers')).worldModules.wasmUrl())
vi.mock(import('../../../storage/database.svelte'), async () => (await import('./realEngine.test-helpers')).worldModules.database() as unknown as typeof import('../../../storage/database.svelte'))
vi.mock(import('../../../globalApi.svelte'), async () => (await import('./realEngine.test-helpers')).worldModules.globalApi())
vi.mock(import('../../../stores.svelte'), async () => (await import('./realEngine.test-helpers')).worldModules.stores() as unknown as typeof import('../../../stores.svelte'))

let rt: RealEngine

beforeAll(async () => {
    pinClock()
    rt = await bootRealEngine()
}, 60_000)

afterAll(() => {
    rt.loader.sync(undefined)
    unpinClock()
})

beforeEach(() => {
    resetWorld()
    rt.cache.clearCache()
    rt.breaker.resetBreaker()
})

afterEach(() => {
    expect(rt.loader.rcbsLoaderState()).toBe('ready')
})

type Vector = {
    id: string
    tpl: string
    // Text the character's description holds (read through `{{description}}`).
    desc?: string
    // Chat variables the vector reads.
    vars?: Record<string, string>
    // The user name the vector runs with.
    username?: string
}

const BS = String.fromCharCode(92)
const esc = (s: string): string => s.replaceAll('{', BS + 'u007b').replaceAll('}', BS + 'u007d')
const eachOf = (inner: string, wrap = '{{slot::x}}'): string => '{{#each ["' + esc(inner) + '"] as x}}' + wrap + '{{/each}}'

function setUp(v: Vector): void {
    world.char.desc = v.desc ?? 'D:{{user}}'
    world.char.chats[0].scriptstate = Object.fromEntries(Object.entries(v.vars ?? {}).map(([key, value]) => ['$' + key, value]))
    if (v.username !== undefined) {
        world.db.username = v.username
    }
}

type Outcome = { fork: string; routed: string; attempt: ReturnType<RealEngine['engine']['lastAttempt']> }

function run(v: Vector, extra = {}): Outcome {
    setUp(v)
    const options = displayOptions({ chara: world.char as never, ...extra })
    const fork = rt.fork(v.tpl, options)
    setUp(v)
    const { out, attempt } = rt.attemptOf(v.tpl, options)
    return { fork, routed: out, attempt }
}

const DUMP = process.env.RCBS_DUMP

// adv1.mjs (advscratch): scan-loop and block shapes the engine reproduces, and dated and comment forms.
const ADV1: Vector[] = [
    { id: 'adv1 eof-open-block', tpl: '{{#when::1}}abc' },
    { id: 'adv1 eof-open-each', tpl: '{{#each ["a","b"] as x}}{{slot::x}}' },
    { id: 'adv1 eof-open-macro', tpl: 'x{{user' },
    { id: 'adv1 eof-open-nested', tpl: '{{upper::{{user}}' },
    { id: 'adv1 mismatched-end', tpl: '{{#when::1}}A{{/zzz}}B' },
    { id: 'adv1 bare-end', tpl: '{{#when::1}}A{{/}}B' },
    { id: 'adv1 each-closed-by-when', tpl: '{{#each [1,2] as x}}{{slot::x}}{{/when}}' },
    { id: 'adv1 stray-end', tpl: 'a{{/when}}b' },
    { id: 'adv1 brace-open-hash-close', tpl: '{{user#}' },
    { id: 'adv1 brace-open-legacy-if', tpl: '{{if 1\nX#}' },
    { id: 'adv1 name-normalise', tpl: '{{ U_s-er }}' },
    { id: 'adv1 block-in-arg', tpl: '{{upper::{{#when::1}}a{{/when}}}}' },
    { id: 'adv1 role-tag-case', tpl: '<USER>|<Bot>' },
    { id: 'adv1 comment-as-arg', tpl: '{{length::{{// c}}}}' },
    { id: 'adv1 comment-upper', tpl: '{{upper::{{// c}}}}' },
    { id: 'adv1 date-noarg', tpl: '{{date}}' },
    { id: 'adv1 date-fmt-only', tpl: '{{date::YYYY-MM-DD}}' },
    { id: 'adv1 date-ts', tpl: '{{date::YYYY-MM-DD::1700000000}}' },
    { id: 'adv1 time-ts', tpl: '{{time::HH:mm::1700000000}}' },
    { id: 'adv1 dtf-ts', tpl: '{{datetimeformat::YYYY::1700000000}}' },
]

// adv3.mjs (advscratch): taps of comments and unknown names, and the JSON-escape route of a dated refusal.
const ADV3: Vector[] = [
    { id: 'adv3 comment', tpl: 'a{{// c}}b' },
    { id: 'adv3 unknown', tpl: 'a{{zzz}}b' },
    { id: 'adv3 unknown-args', tpl: 'a{{zzz::1}}b' },
    { id: 'adv3 comment-macro', tpl: 'a{{comment::x}}b' },
    { id: 'adv3 json-escape-dated', tpl: eachOf('{{date::YYYY::1700000000}}') },
    { id: 'adv3 json-escape-fmtonly', tpl: eachOf('{{date::MMMM}}') },
    { id: 'adv3 undated', tpl: '{{date}}' },
    { id: 'adv3 unixtime', tpl: '{{unixtime}}|{{isotime}}' },
    { id: 'adv3 empty-fmt', tpl: '[{{date::::1700000000}}]' },
    { id: 'adv3 plain', tpl: '{{user}} {{char}}' },
]

// probe.mjs (g1scratch): host text rendering and the write macros in a display parse.
const G1: Vector[] = [
    { id: 'g1 desc-with-comment', tpl: '{{description}}', desc: 'DESC[{{user}}|{{// hidden note}}|{{date::YYYY}}|{{setvar::d::1}}|{{getvar::d}}]' },
    { id: 'g1 noflags-setvar', tpl: '{{setvar::a::1}}x{{getvar::a}}' },
    { id: 'g1 setvar-addvar', tpl: '{{setvar::a::2}}x{{getvar::a}}{{addvar::a::1}}' },
    { id: 'g1 comment-top', tpl: 'A{{// note}}B' },
]

// probe3b.mjs, probe4b.mjs, probe5.mjs, probe6.mjs and probe7.mjs (g1r2scratch).
const R2: Vector[] = [
    { id: 'r2 refusal-getText', tpl: 'X{{description}}Y', desc: 'D[{{// c}}]' },
    { id: 'r2 after-refusal', tpl: 'X{{user}}Y' },
    { id: 'r2 splice-open', tpl: '{{description}}// x}}', desc: '{{' },
    { id: 'r2 splice-name', tpl: '{{description}}}}', desc: '{{user' },
    { id: 'r2 splice-close', tpl: '{{user{{description}}', desc: 'a}}' },
    { id: 'r2 cache-1', tpl: '{{getvar::v}}', vars: { v: 'one' } },
    { id: 'r2 legacy-if-1', tpl: 'A{#if 1\nhello#}B' },
    { id: 'r2 legacy-if-0', tpl: 'A{#if 0\nhello#}B' },
    { id: 'r2 role-tags', tpl: '<user>|<char>|<bot>|<USER>' },
    { id: 'r2 unclosed-hash-1', tpl: 'a{#b}c' },
    { id: 'r2 unclosed-hash-2', tpl: 'x{#y' },
    { id: 'r2 unclosed-hash-if', tpl: '{#if 1\nhi' },
    { id: 'r2 closed-hash', tpl: 'p{#q#}r' },
    { id: 'r2 unclosed-open', tpl: 'm{{n' },
    { id: 'r2 color-hash', tpl: 'color:{#fff}' },
    { id: 'r2 identity-div', tpl: '<div class="a">x</div>' },
    { id: 'r2 identity-style', tpl: '<style>.a{color:red}</style>' },
    { id: 'r2 identity-brace', tpl: '{a}' },
    { id: 'r2 identity-brace-space', tpl: '{ {x} }' },
    { id: 'r2 identity-close', tpl: 'a}}b' },
    { id: 'r2 identity-close-2', tpl: 'x{y}z}}' },
    { id: 'r2 identity-lt-user', tpl: '<user' },
    { id: 'r2 identity-lt-space', tpl: '< char>' },
    { id: 'r2 identity-chatml', tpl: '<|im_start|>user\nhi<|im_end|>' },
    { id: 'r2 identity-thinking', tpl: '<thinking>t</thinking>' },
    { id: 'r2 identity-json', tpl: '{"a":1,"b":{"c":2}}' },
    { id: 'r2 identity-fence', tpl: '```js\nconst o = {a: {b: 1}}\n```' },
    { id: 'r2 identity-img', tpl: '<img src="x.png">' },
    { id: 'r2 identity-comment', tpl: '<!-- c -->' },
    { id: 'r2 identity-backslash-brace', tpl: '{\\{x}}' },
    { id: 'r2 identity-open', tpl: '{' },
    { id: 'r2 identity-close-one', tpl: '}' },
    { id: 'r2 identity-hash-close', tpl: '#}' },
    { id: 'r2 identity-hash-brace', tpl: '{##}' },
    { id: 'r2 json-escape-comment', tpl: `{{#each ["${BS}u007b${BS}u007b// c${BS}u007d${BS}u007d","B"] as x}}<{{slot::x}}>{{/each}}` },
    { id: 'r2 json-escape-user', tpl: `{{#each ["${BS}u007b${BS}u007buser${BS}u007d${BS}u007d"] as x}}<{{slot::x}}>{{/each}}` },
    { id: 'r2 u-macro-comment', tpl: '{{#each ["{{u::7b}}{{u::7b}}// c{{u::7d}}{{u::7d}}","B"] as x}}<{{slot::x}}>{{/each}}' },
    { id: 'r2 setvar-then-each', tpl: `{{setvar::arr::["${BS}u007b${BS}u007b// c${BS}u007d${BS}u007d"]}}{{#each {{getvar::arr}} as x}}<{{slot::x}}>{{/each}}` },
    { id: 'r2 composed-date', tpl: '{{#each ["::YYYY-MM-DD::1700000000"] as m}}{{date{{slot::m}}}}{{/each}}' },
    { id: 'r2 composed-comment', tpl: '{{#each ["// c"] as m}}[{{{{slot::m}}}}]{{/each}}' },
]

// probe8.mjs, probe9.mjs, probe10.mjs, probe12b.mjs and probe13.mjs (g1r3scratch): the `{#` opener and glued braces.
const R3: Vector[] = [
    { id: 'r3 hash-user', tpl: 'a{#user}}b' },
    { id: 'r3 hash-comment', tpl: 'a{#// c}}b' },
    { id: 'r3 hash-comment-sp', tpl: 'a{# // c}}b' },
    { id: 'r3 hash-dated', tpl: '{#date::YYYY-MM-DD::1700000000}}' },
    { id: 'r3 plain-dated', tpl: '{{date::YYYY-MM-DD::1700000000}}' },
    { id: 'r3 hash-calc', tpl: '{#? 1+2}}' },
    { id: 'r3 hash-time-arg', tpl: '{#time::HH::0}}' },
    { id: 'r3 hash-each-open', tpl: '{#each ["x","y"] as v}}<{{slot::v}}>{{/each}}' },
    { id: 'r3 triple-open', tpl: '{{{user}}' },
    { id: 'r3 triple-both', tpl: '{{{user}}}' },
    { id: 'r3 triple-close', tpl: '{{user}}}' },
    { id: 'r3 each-numbers', tpl: '{{#each [1.0,-0,1e21,1e-7,0.1,100000000000000000000,1.5e300,true,null] as x}}<{{slot::x}}>{{/each}}' },
    { id: 'r3 each-nested', tpl: '{{#each [[1,2],["a", "b"],[]] as x}}<{{slot::x}}>{{/each}}' },
    { id: 'r3 each-nested-esc', tpl: '{{#each [["\\u00e9","\\u001f","\\"q"]] as x}}<{{slot::x}}>{{/each}}' },
    { id: 'r3 each-section', tpl: '{{#each a§b§c as x}}<{{slot::x}}>{{/each}}' },
    { id: 'r3 each-hash-body-slot', tpl: '{{#each ["a"] as x}}<{#slot::x}}>{{/each}}' },
    { id: 'r3 hash-dynamic', tpl: 'a{#{{user}}}}b', username: '// x' },
    { id: 'r3 hash-roletag', tpl: 'a{#<user>}}b' },
    { id: 'r3 desc-hash-comment', tpl: '[{{description}}]', desc: 'D {#// note}} E' },
    { id: 'r3 hash-date-noarg', tpl: '{#date}}|{{date}}' },
    { id: 'r3 hash-call-undefined', tpl: 'a{#call::f}}b' },
    { id: 'r3 hash-datetimeformat', tpl: '{#datetimeformat::YYYY::1700000000}}' },
    { id: 'r3 desc-each-var-comment', tpl: '[{{description}}]', desc: '{{#each {{getvar::arr}} as x}}{{slot::x}}{{/each}}', vars: { arr: '["{","{// c}}"]' } },
    { id: 'r3 desc-each-var-dated', tpl: '[{{description}}]', desc: '{{#each {{getvar::arr}} as x}}{{slot::x}}{{/each}}', vars: { arr: '["{","{date::YYYY-MM-DD::1700000000}}"]' } },
    { id: 'r3 desc-each-var-control', tpl: '[{{description}}]', desc: '{{#each {{getvar::arr}} as x}}{{slot::x}}{{/each}}', vars: { arr: '["{","{user}}"]' } },
    { id: 'r3 tpl-each-var-comment', tpl: '[{{#each {{getvar::arr}} as x}}{{slot::x}}{{/each}}]', vars: { arr: '["{","{// c}}"]' } },
    { id: 'r3 getvar-twice', tpl: '{{getvar::arr}}|{{getvar::arr}}', vars: { arr: '["{","{// c}}"]' } },
    { id: 'r3 length-and-desc', tpl: '{{length::{{getvar::arr}}}}|[{{description}}]', desc: '{{#each {{getvar::arr}} as x}}{{slot::x}}{{/each}}', vars: { arr: '["{","{// c}}"]' } },
    { id: 'r3 roletag-each-var', tpl: '{{#each {{getvar::arr}} as x}}[{{slot::x}}]{{/each}}', vars: { arr: '["<user>","b"]' } },
    { id: 'r3 roletag-var', tpl: '({{getvar::s}})', vars: { s: '<user>' } },
    { id: 'r3 roletag-each-literal', tpl: '{{#each ["<user>","b"] as x}}[{{slot::x}}]{{/each}}' },
]

// p2-nonfinite.mjs, p3-assembled.mjs, p5-blocks.mjs, p6-misc.mjs, p7-roletags.mjs and p8-hashcomment.mjs (g1v5scratch).
const V5: Vector[] = [
    { id: 'v5p2 lit-inf', tpl: '{{date::YYYY::Infinity}}' },
    { id: 'v5p2 lit-neginf', tpl: '{{date::YYYY::-Infinity}}' },
    { id: 'v5p2 lit-1e300', tpl: '{{date::YYYY::1e300}}' },
    { id: 'v5p2 lit-1e20', tpl: '{{date::YYYY::1e20}}' },
    { id: 'v5p2 lit-9e15', tpl: '{{date::YYYY::9e15}}' },
    { id: 'v5p2 lit-1e309', tpl: '{{date::YYYY::1e309}}' },
    { id: 'v5p2 lit-time-inf', tpl: '{{time::HH::Infinity}}' },
    { id: 'v5p2 lit-dtf-inf', tpl: '{{datetimeformat::YYYY::Infinity}}' },
    { id: 'v5p2 lit-emptyfmt-inf', tpl: '{{date::::Infinity}}' },
    { id: 'v5p2 pow-nested', tpl: '{{date::YYYY::{{pow::10::400}}}}' },
    { id: 'v5p2 pow-alone', tpl: '{{pow::10::400}}' },
    { id: 'v5p2 var-route', tpl: '{{date::YYYY::{{getvar::ts}}}}', vars: { ts: 'Infinity' } },
    { id: 'v5p2 var-route-time', tpl: '[{{time::HH:mm::{{getvar::ts}}}}]', vars: { ts: '1e400' } },
    { id: 'v5p2 host-text', tpl: '[{{description}}]', desc: '{{date::YYYY::Infinity}}' },
    { id: 'v5p2 each-route', tpl: '{{#each ["Infinity"] as t}}<{{date::YYYY::{{slot::t}}}}>{{/each}}' },
    { id: 'v5p2 consumed', tpl: '{{length::{{date::YYYY::Infinity}}}}' },
    { id: 'v5p2 setvar', tpl: '{{setvar::y::{{date::YYYY::{{getvar::ts}}}}}}{{getvar::y}}', vars: { ts: 'Infinity' } },
    { id: 'v5p2 hash-open-var', tpl: '{#date::YYYY::{{getvar::ts}}}}', vars: { ts: 'Infinity' } },
    { id: 'v5p3 json-escape-inf', tpl: eachOf('{{date::YYYY::Infinity}}') },
    { id: 'v5p3 json-escape-1e20', tpl: eachOf('{{date::YYYY-MM-DD::1e20}}', '[{{slot::x}}]') },
    { id: 'v5p3 charcode-inf', tpl: '{{#each ["{{unicodedecode::123}}{{unicodedecode::123}}date::YYYY::Infinity{{unicodedecode::125}}{{unicodedecode::125}}"] as x}}{{slot::x}}{{/each}}' },
    { id: 'v5p3 tempvar-glue-var', tpl: '{{settempvar::o::{{unicodedecode::123}}{{unicodedecode::123}}}}{{settempvar::c::{{unicodedecode::125}}{{unicodedecode::125}}}}{{#each ["{{tempvar::o}}da"] as x}}{{slot::x}}te::YYYY::{{getvar::ts}}{{tempvar::c}}{{/each}}' },
    { id: 'v5p3 tempvar-glue-var2', tpl: '{{#each ["{{unicodedecode::123}}{{unicodedecode::123}}da"] as x}}{{slot::x}}te::HH::{{getvar::ts}}{{unicodedecode::125}}{{unicodedecode::125}}{{/each}}', vars: { ts: 'Infinity' } },
    { id: 'v5p3 consumed-escape', tpl: eachOf('{{length::{{date::YYYY::Infinity}}}}') },
    { id: 'v5p3 write-escape', tpl: eachOf('{{setvar::y::{{date::YYYY::Infinity}}}}') },
    { id: 'v5p5 if', tpl: '{{#if 1}} a {{/if}}' },
    { id: 'v5p5 if-0', tpl: '{{#if 0}} a {{/if}}' },
    { id: 'v5p5 if_pure', tpl: '{{#if_pure 1}} a {{/if_pure}}' },
    { id: 'v5p5 pure', tpl: '{{#pure}}{{user}}{{/pure}}' },
    { id: 'v5p5 pure_display', tpl: '{{#pure_display}}{{user}}{{/pure_display}}' },
    { id: 'v5p5 puredisplay', tpl: '{{#puredisplay}}{{user}}{{/puredisplay}}' },
    { id: 'v5p5 when-keep', tpl: '{{#when::keep::1}} a {{/when}}' },
    { id: 'v5p5 when-else', tpl: '{{#when 1}}a{{:else}}b{{/when}}' },
    { id: 'v5p5 when-is', tpl: '{{#when::0::is::0}}y{{/when}}' },
    { id: 'v5p5 when-not', tpl: '{{#when::not::0}}y{{/when}}' },
    { id: 'v5p6 each-escaped-comment', tpl: eachOf('{{// a::b}}', '[{{slot::x}}]') },
    { id: 'v5p6 each-u-hash-comment', tpl: '{{#each ["{{unicodedecode::123}}#// c}}"] as x}}[{{slot::x}}]{{/each}}' },
    { id: 'v5p6 each-write-comment', tpl: eachOf('{{setvar::y::{{// a::b}}}}') },
    { id: 'v5p6 round-inf', tpl: '{{round::Infinity}}' },
    { id: 'v5p6 floor-1e400', tpl: '{{floor::1e400}}' },
    { id: 'v5p6 abs-neginf', tpl: '{{abs::-Infinity}}' },
    { id: 'v5p6 remaind-zero', tpl: '{{remaind::1::0}}' },
    { id: 'v5p6 pow-inf-zero', tpl: '{{pow::Infinity::0}}' },
    { id: 'v5p6 round-abc', tpl: '{{round::abc}}' },
    { id: 'v5p7 role-1', tpl: '{<user>}' },
    { id: 'v5p7 role-2', tpl: 'a{<user>b' },
    { id: 'v5p7 role-3', tpl: '<user>}}' },
    { id: 'v5p7 role-4', tpl: '{{x<user>}}' },
    { id: 'v5p7 role-5', tpl: '[<char>]' },
    { id: 'v5p7 role-6', tpl: '{{getvar::<user>}}' },
    { id: 'v5p7 role-7', tpl: '{{#if 1}}<bot>{{/if}}' },
    { id: 'v5p8 desc-hash-comment-1', tpl: '[{{description}}]', desc: '{#// x}}' },
    { id: 'v5p8 desc-hash-comment-2', tpl: '[{{description}}]', desc: '{{// x}}' },
    { id: 'v5p8 desc-hash-comment-3', tpl: '[{{description}}]', desc: 'p {#// x}} q' },
]

// q1-keepcases.mjs, q3-escape.mjs and q6-echo.mjs (g1v6scratch): the fork keep cases and the tokeniser vectors.
const V6: Vector[] = [
    { id: 'v6q1 setvar-noflags', tpl: 'a{{setvar::x::1}}b' },
    { id: 'v6q1 addvar-noflags', tpl: 'a{{addvar::x::1}}b' },
    { id: 'v6q1 pure-getvar', tpl: '{{#pure}}{{getvar::x}}{{/pure}}' },
    { id: 'v6q1 pure-user', tpl: '{{#pure}}{{user}}{{/pure}}' },
    { id: 'v6q1 escape-user', tpl: '{{#escape}}{{user}}{{/escape}}' },
    { id: 'v6q1 call-nofunc', tpl: 'a{{call::f}}b' },
    { id: 'v6q1 codex', tpl: 'a{{#codex}}b' },
    { id: 'v6q1 func-bare', tpl: 'a{{#func}}b' },
    ...['img::x', 'asset::x', 'inlay::x', 'emotion::x', 'bg::x', 'source::x', 'path::x', 'slot::x', 'arg::0', 'position::x', 'audio::x', 'video::x', 'image::x', 'inlayed::x', 'bgm::x']
        .map((n): Vector => ({ id: `v6q1 doc_only ${n}`, tpl: `a{{${n}}}b` })),
    { id: 'v6q1 unclosed-when-colon', tpl: '{{#when::1}}abc' },
    { id: 'v6q1 unclosed-when-space', tpl: 'x{{#when 1}}a{{user}}b' },
    { id: 'v6q1 unclosed-when-falsy', tpl: 'x{{#when::0}}abc' },
    { id: 'v6q1 unclosed-if', tpl: '{{#if 1}}abc' },
    { id: 'v6q1 unclosed-pure', tpl: '{{#pure}}abc' },
    { id: 'v6q1 unclosed-each', tpl: '{{#each [1,2] as x}}abc' },
    { id: 'v6q1 unclosed-escape', tpl: '{{#escape}}abc' },
    { id: 'v6q1 unclosed-when-in-stream', tpl: 'Hi {{user}}. {{#when::{{getvar::x}}::is::}}shown' },
    { id: 'v6q1 unclosed-macro', tpl: 'a{{getvar::x' },
    { id: 'v6q3 escape', tpl: '{{#escape}}{{user}}{{/escape}}' },
    { id: 'v6q3 escape-keep', tpl: '{{#escape::keep}} (a) {{/escape}}' },
    { id: 'v6q6 trim', tpl: eachOf('{{trim::{{date::YYYY::Infinity}}}}') },
    { id: 'v6q6 trim-bracket', tpl: eachOf('[{{trim::{{date::YYYY::Infinity}}}}]') },
    { id: 'v6q6 upper', tpl: eachOf('{{upper::{{date::YYYY::Infinity}}}}') },
]

const ALL: Vector[] = [...ADV1, ...ADV3, ...G1, ...R2, ...R3, ...V5, ...V6]

// The vectors that are Tier C by decision: the engine's result stands and differs from the fork's. Each entry pins both
// executed columns, so an SDK change on either side shows up.
const TIER_C: Record<string, { fork: string; engine: string }> = {
    'v5p3 consumed-escape': { fork: '3', engine: '6' },
}

// Compatibility guard (passes with the engine absent or present): whatever route a vector takes, the router's output is
// the fork's output, except the recorded Tier C vectors. Each vector's fork column is executed in the same process.
describe('T17 probe vectors: the router equals the fork', () => {
    test('vector ids are unique', () => {
        expect(new Set(ALL.map((v) => v.id)).size).toBe(ALL.length)
    })

    test.each(ALL.filter((v) => !(v.id in TIER_C)).map((v) => [v.id, v] as const))('%s', (_id, v) => {
        const { fork, routed, attempt } = run(v)
        if (DUMP) {
            appendFileSync(DUMP, JSON.stringify({ id: v.id, fork, routed, attempt }) + '\n')
        }
        expect(routed).toBe(fork)
    })

    test.each(Object.entries(TIER_C))('Tier C %s keeps the recorded engine result', (id, columns) => {
        const v = ALL.find((candidate) => candidate.id === id)
        expect(v).toBeDefined()
        const { fork, routed, attempt } = run(v as Vector)
        expect(fork).toBe(columns.fork)
        expect(routed).toBe(columns.engine)
        expect(attempt).toEqual({ ok: true, out: columns.engine })
    })
})

type Catch = { kind: string; stage: string }

// T29. Regression reproducers: each vector is caught by the rule the design names, and then equals the fork. The
// mutant that removes the rule lets the vector through to the engine (an `ok` attempt) or changes its stage.
const CAUGHT: [string, Catch, string][] = [
    // N1: escapes and composed dates. A dated tag with a timestamp from a route is refused by the tap (Tier A) or the date row.
    ['adv3 json-escape-dated', { kind: 'date-family', stage: 'evaluation' }, 'M56 tap'],
    ['adv3 json-escape-fmtonly', { kind: 'date-family', stage: 'evaluation' }, 'M56 tap'],
    ['r3 desc-each-var-dated', { kind: 'date-family', stage: 'evaluation' }, 'M56 tap'],
    ['r2 composed-date', { kind: 'host-text', stage: 'template' }, 'M65 date row'],
    ['r2 u-macro-comment', { kind: 'kept-tag', stage: 'backstop' }, 'M59 backstop'],
    ['r2 json-escape-comment', { kind: 'kept-tag', stage: 'backstop' }, 'M59 backstop'],
    // N2: a literal `{#//` and an opener chain are Tier B rows.
    ['r3 hash-comment', { kind: 'host-text', stage: 'template' }, 'M57 comment row'],
    ['r3 hash-dynamic', { kind: 'host-text', stage: 'template' }, 'M58 opener-chain row'],
    ['r3 hash-roletag', { kind: 'host-text', stage: 'template' }, 'M58 opener-chain row'],
    ['v5p5 pure', { kind: 'kept-tag', stage: 'backstop' }, 'backstop name set'],
    // N3: an assembled comment that stays visible is caught by the backstop.
    ['r3 tpl-each-var-comment', { kind: 'kept-tag', stage: 'backstop' }, 'M59 backstop'],
    ['r3 desc-each-var-comment', { kind: 'kept-tag', stage: 'backstop' }, 'M59 backstop'],
    ['r3 length-and-desc', { kind: 'kept-tag', stage: 'backstop' }, 'M59 backstop'],
    // g1v5 p2: literal and variable timestamps are refused at the template.
    ['v5p2 pow-nested', { kind: 'host-text', stage: 'template' }, 'M65 date row'],
    ['v5p2 var-route', { kind: 'host-text', stage: 'template' }, 'M65 date row'],
    ['v5p2 lit-inf', { kind: 'host-text', stage: 'template' }, 'M65 date row'],
    ['v5p2 consumed', { kind: 'host-text', stage: 'template' }, 'M65 date row'],
    // g1v5 p3: assembled non-finite dates are visible in the output and refused at the backstop.
    ['v5p3 json-escape-inf', { kind: 'kept-tag', stage: 'backstop' }, 'M59, M66'],
    ['v5p3 json-escape-1e20', { kind: 'kept-tag', stage: 'backstop' }, 'M59, M66'],
    ['v5p3 charcode-inf', { kind: 'kept-tag', stage: 'backstop' }, 'M59, M66'],
    ['v5p3 tempvar-glue-var2', { kind: 'kept-tag', stage: 'backstop' }, 'M59, M66'],
    // gate1-v6 q6: the tokeniser ends a name at the end of the string and at `]`.
    ['v6q6 trim', { kind: 'kept-tag', stage: 'backstop' }, 'M67'],
    ['v6q6 trim-bracket', { kind: 'kept-tag', stage: 'backstop' }, 'M67'],
    ['v6q6 upper', { kind: 'kept-tag', stage: 'backstop' }, 'M67'],
]

describe('T29 each vector is caught by its rule and equals the fork', () => {
    test.each(CAUGHT.map(([id, caught, rule]) => [id, caught, rule] as const))('%s (%s)', (id, caught, _rule) => {
        const v = ALL.find((candidate) => candidate.id === id)
        expect(v).toBeDefined()
        const { fork, routed, attempt } = run(v as Vector)
        expect(attempt).toEqual({ ok: false, kind: caught.kind, stage: caught.stage })
        expect(routed).toBe(fork)
    })

    // The tempvar-glue-var vector is equal on both engines and refused either way (the fork keeps the date unevaluated).
    test('the glued date through a tempvar is kept by both and refused at the backstop', () => {
        const v = ALL.find((candidate) => candidate.id === 'v5p3 tempvar-glue-var') as Vector
        const { fork, routed, attempt } = run(v)
        expect(fork).toBe('{{date::YYYY::null}}')
        expect(routed).toBe(fork)
        expect(attempt).toEqual({ ok: false, kind: 'kept-tag', stage: 'backstop' })
    })
})

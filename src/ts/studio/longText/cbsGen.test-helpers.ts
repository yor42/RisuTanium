// Generator and oracles for the checker's differential tests. A generated text is a sequence of
// atoms; each atom has a fresh id `n` and is followed by the separator `q<n>.`, so an id never
// reads as a prefix of another and neighbouring atoms never fuse.
//
// Oracles read the engine's output for the marker an atom leaves behind:
// - O1: `<B<n>.` is visible when the block opened by atom n is still open at the end of the input.
// - O2: `{{/K<n>.}}` is visible when the closer atom n closed nothing.
// - O3: `{{trim::U<n>.` is visible when the macro opened by atom n was never closed.
// - O3': `}}S<n>.` is visible when the stray atom n (`}}S<n>.` or the run `}}}S<n>.`) closed nothing.
// An early return is an output that is exactly `R<n>.`.
import fc from 'fast-check'

export type AtomKind = 'opener' | 'dynamic-opener' | 'text-opener' | 'closer' | 'open-macro' | 'legacy-open' | 'stray'
    | 'return' | 'dynamic-return' | 'dynamic' | 'dynamic-head' | 'role-tag' | 'legacy-close' | 'stray-run'

export type GenAtom = { kind: AtomKind; id: number; start: number; end: number }

// A chat variable the text reads, and the values a valuation may give it.
export type GenDynamic = { variable: string; values: readonly string[] }

export type GenText = { text: string; atoms: readonly GenAtom[]; dynamics: readonly GenDynamic[] }

export type AtomSpec = { kind: AtomKind; pick: number }

export type AtomSet = 'full' | 'visible'

// `$v` stands for the variable macro of the atom. The values keep `#if` and `#when` heads valid in
// both outcomes and make an `#each` header a literal array or plain text.
const FULL_HEADS: readonly { head: string; values?: readonly string[] }[] = [
    { head: '#if 1' }, { head: '#if 0' }, { head: '#if_pure 1' }, { head: '#if_pure 0' },
    { head: '#when 1' }, { head: '#when 0' }, { head: '#when::legacy::1' }, { head: '#when::legacy::0' },
    { head: '#when::keep::1' }, { head: '#pure' }, { head: '#puredisplay' }, { head: '#code' },
    { head: '#escape' }, { head: '#func f' },
    { head: '#each [1,2] as x' },
]

// Heads whose block (and so whose pure state) depends on a chat variable.
const DYNAMIC_HEADS: readonly { head: string; values: readonly string[] }[] = [
    { head: '#each $v as x', values: ['[1]', 'x'] },
    { head: '#if $v', values: ['1', '0'] },
    { head: '#when $v', values: ['1', '0'] },
    { head: '#when::legacy::$v', values: ['1', '0'] },
]

// Heads the engine leaves as text outside a pure body and opens a counted frame for inside one.
const TEXT_HEADS: readonly string[] = ['#foo', '#bar x', ':foo']

// Heads whose body the engine always evaluates and emits in place, so the visibility oracles
// (O2, O3, O3') hold for every valuation.
const VISIBLE_HEADS: readonly { head: string; values?: readonly string[] }[] = [
    { head: '#if 1' }, { head: '#when 1' }, { head: '#when::legacy::1' }, { head: '#when::keep::1' },
    { head: '#if_pure 1' },
]

const FULL_KINDS: readonly AtomKind[] = [
    'opener', 'opener', 'dynamic-opener', 'dynamic-opener', 'text-opener', 'text-opener', 'closer', 'closer',
    'open-macro', 'legacy-open', 'stray', 'stray', 'return', 'dynamic-return', 'dynamic', 'dynamic-head',
    'role-tag', 'legacy-close', 'stray-run',
]

const VISIBLE_KINDS: readonly AtomKind[] = [
    'opener', 'opener', 'text-opener', 'closer', 'closer', 'open-macro', 'legacy-open', 'stray', 'stray', 'dynamic',
    'dynamic-head', 'role-tag', 'legacy-close', 'stray-run',
]

export const atomSpecArb = (set: AtomSet): fc.Arbitrary<AtomSpec> => fc.record({
    kind: fc.constantFrom(...(set === 'full' ? FULL_KINDS : VISIBLE_KINDS)),
    pick: fc.nat(1000),
})

export const atomSpecsArb = (set: AtomSet, maxLength = 7): fc.Arbitrary<AtomSpec[]> =>
    fc.array(atomSpecArb(set), { minLength: 1, maxLength })

export function buildText(specs: readonly AtomSpec[], set: AtomSet): GenText {
    const heads = set === 'full' ? FULL_HEADS : VISIBLE_HEADS
    const atoms: GenAtom[] = []
    const dynamics: GenDynamic[] = []
    let text = ''
    specs.forEach((spec, id) => {
        const variable = `d${id}`
        const variableMacro = `{{getvar::${variable}}}`
        let piece: string
        switch(spec.kind){
            case 'opener':{
                piece = `{{${heads[spec.pick % heads.length].head}}}B${id}.`
                break
            }
            case 'dynamic-opener':{
                const entry = DYNAMIC_HEADS[spec.pick % DYNAMIC_HEADS.length]
                dynamics.push({ variable, values: entry.values })
                piece = `{{${entry.head.replace('$v', variableMacro)}}}B${id}.`
                break
            }
            case 'text-opener':
                piece = `{{${TEXT_HEADS[spec.pick % TEXT_HEADS.length]}}}B${id}.`
                break
            case 'closer':
                piece = `{{/K${id}.}}`
                break
            case 'open-macro':
                piece = `{{trim::U${id}.`
                break
            case 'legacy-open':
                piece = `{#trim::U${id}.`
                break
            case 'stray':
                piece = `}}S${id}.`
                break
            case 'stray-run':
                piece = `}}}S${id}.`
                break
            case 'role-tag':
                piece = '<user>'
                break
            case 'legacy-close':
                piece = '#}'
                break
            case 'return':
                piece = `{{return::R${id}.}}`
                break
            case 'dynamic-return':
                dynamics.push({ variable, values: ['urn', 'x'] })
                piece = `{{ret${variableMacro}::R${id}.}}`
                break
            case 'dynamic-head':
                dynamics.push({ variable, values: ['x', 'y'] })
                piece = `{{${variableMacro}}}`
                break
            case 'dynamic':
                dynamics.push({ variable, values: ['a', 'b'] })
                piece = variableMacro
                break
        }
        atoms.push({ kind: spec.kind, id, start: text.length, end: text.length + piece.length })
        text += `${piece}q${id}.`
    })
    return { text, atoms, dynamics }
}

export type OracleKind = 'O1' | 'O2' | 'O3' | 'O3p'

const MARKER: Record<OracleKind, (id: number) => string> = {
    O1: (id) => `<B${id}.`,
    O2: (id) => `{{/K${id}.}}`,
    O3: (id) => `{{trim::U${id}.`,
    O3p: (id) => `}}S${id}.`,
}

// The atom kinds an oracle ranges over.
const ORACLE_ATOMS: Record<OracleKind, readonly AtomKind[]> = {
    O1: ['opener', 'dynamic-opener', 'text-opener'],
    O2: ['closer'],
    O3: ['open-macro', 'legacy-open'],
    O3p: ['stray', 'stray-run'],
}

export function oracleIds(output: string, kind: OracleKind, gen: GenText): Set<number> {
    const ids = new Set<number>()
    for(const atom of gen.atoms){
        if(ORACLE_ATOMS[kind].includes(atom.kind) && output.includes(MARKER[kind](atom.id))){
            ids.add(atom.id)
        }
    }
    return ids
}

// The id of an early return, or null when the output is not exactly a return value.
export function earlyReturnId(output: string): number | null {
    const m = /^R(\d+)\.$/.exec(output)
    return m ? Number(m[1]) : null
}

// All-first, all-last and `random` extra valuations (picks index into each variable's values).
export function valuations(dynamics: readonly GenDynamic[], picks: readonly number[], random = 4): Record<string, string>[] {
    const result: Record<string, string>[] = []
    result.push(Object.fromEntries(dynamics.map((d) => [d.variable, d.values[0]])))
    result.push(Object.fromEntries(dynamics.map((d) => [d.variable, d.values[d.values.length - 1]])))
    for(let r = 0; r < random; r++){
        result.push(Object.fromEntries(dynamics.map((d, k) => [
            d.variable,
            d.values[picks[(r * dynamics.length + k) % Math.max(picks.length, 1)] % d.values.length],
        ])))
    }
    return result
}

// ---------------------------------------------------------------------------------------------------------------------
// The engine differential grammar (T34): templates over the evaluation channels that make the engine and the fork
// differ, drawn from a seeded source so a failure reproduces from its seed.
//
// A case is `tierC` when it holds a shape the design records as the engine's accepted result: an assembled comment that
// another macro consumes, or an assembled date with a non-finite timestamp that another macro consumes. Every other
// case must render identically on both parsers.

export type RcbsGenCase = { template: string; tierC: boolean }

/** A seeded source of numbers in [0, 1) (mulberry32). */
export function seededRandom(seed: number): () => number {
    let state = seed >>> 0
    return () => {
        state = (state + 0x6D2B79F5) >>> 0
        let t = state
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

/** The timestamps the whole-table differential draws from (finite, boundary, non-finite and over-range). */
export const RCBS_GEN_NUMBERS: readonly string[] = [
    '0', '-0', '1700000000', '1.5', '1e3', '0x10', 'NaN', 'Infinity', '-Infinity', '1e309', '8639999999999',
    '8640000000001', '8640000000000000000', '8640000000000001000', '1e20',
]

// The timestamps the engine does not tap `utcOffset` for: non-finite or beyond the range it accepts.
const GEN_NON_FINITE: readonly string[] = ['Infinity', '-Infinity', '1e309', '8640000000000001000', '1e20']
const GEN_FORMATS: readonly string[] = ['YYYY', 'YYYY-MM-DD', 'HH:mm', 'YYYY MMMM', 'MMMM Do', 'dddd', 'A h']
const GEN_LEAVES: readonly string[] = ['a', 'b', '1', '0', 'x y', '', '<user>', '{x}', '[1,2]', '#}', 'color:{#fff}', '}}']

const BS = String.fromCharCode(92)
const escapeBraces = (s: string): string => s.replaceAll('{', BS + 'u007b').replaceAll('}', BS + 'u007d')
const charCodeBraces = (s: string): string => s
    .replaceAll('{', '{{unicodedecode::123}}')
    .replaceAll('}', '{{unicodedecode::125}}')

/** One assembled-text route: the text built at render time through a JSON escape or char-code macros, then re-scanned. */
function assembled(next: () => number, inner: string, wrap = '{{slot::x}}'): string {
    return next() < 0.5
        ? '{{#each ["' + escapeBraces(inner) + '"] as x}}' + wrap + '{{/each}}'
        : '{{#each ["' + charCodeBraces(inner) + '"] as x}}' + wrap + '{{/each}}'
}

/**
 * One template. `depth` bounds the nesting; variables `v0`-`v3`, `arr` and `ts` are set by the caller.
 * The grammar never produces `range` with a large end, which exhausts the fork's memory by itself.
 * An assembled comment, or an assembled date with a non-finite timestamp, makes the case `tierC` only when it sits in
 * the argument of a macro that consumes its text (`consumed`); the same text left visible must match the fork.
 */
export function genRcbsCase(next: () => number): RcbsGenCase {
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]
    const int = (n: number): number => Math.floor(next() * n)
    let tierC = false

    function expr(depth: number, consumed: boolean): string {
        if (depth <= 0) {
            return pick(GEN_LEAVES)
        }
        const d = depth - 1
        switch (int(26)) {
            case 0: return '{{user}}'
            case 1: return '{{char}}'
            case 2: return `{{getvar::v${int(4)}}}`
            case 3: return `{{tempvar::t${int(3)}}}`
            case 4: return `{{upper::${expr(d, true)}}}`
            case 5: return `{{lower::${expr(d, true)}}}`
            case 6: return `{{length::${expr(d, true)}}}`
            case 7: return `{{trim:: ${expr(d, true)} }}`
            case 8: return `{{? ${int(20)}+${int(20)}}}`
            case 9: return `{{#when::${expr(d, true)}::is::${expr(d, true)}}}${expr(d, consumed)}{{:else}}${expr(d, consumed)}{{/when}}`
            case 10: return `{{#if ${pick(['1', '0', '', 'a'])}}}${expr(d, consumed)}{{/if}}`
            case 11: return `{{#each ${pick(['["a","b"]', '{{getvar::arr}}', '{{range::[3]}}', 'a§b§c'])} as x}}<{{slot::x}}>${expr(d, consumed)}{{/each}}`
            case 12: return `{{settempvar::t${int(3)}::${expr(d, true)}}}${expr(d, consumed)}`
            case 13: return pick(['{{unicodedecode::123}}', '{{unicodedecode::125}}', '{{u::7b}}', '{{u::7d}}'])
            case 14: return `{{unicodedecode::123}}{{unicodedecode::123}}${pick(['user', 'char', 'getvar::v0', 'upper::a'])}{{unicodedecode::125}}{{unicodedecode::125}}`
            case 15: return `{#${pick(['user', 'char', 'getvar::v1'])}}}`
            case 16: return pick(['<user>', '<char>', '<bot>', '<USER>', '{<user>}', '<user>}}'])
            case 17: return pick(['{{{user}}}', '{{{user}}', '{{user}}}', '{{{{lower::USER}}}}', '{{#}}'])
            case 18: return `{{date::${pick(GEN_FORMATS)}::${pick(RCBS_GEN_NUMBERS)}}}`
            case 19: return `{{time::${pick(GEN_FORMATS)}::{{getvar::ts}}}}`
            case 20: {
                const stamp = next() < 0.5 ? '' : pick(RCBS_GEN_NUMBERS)
                if (consumed && GEN_NON_FINITE.includes(stamp)) {
                    tierC = true
                }
                return assembled(next, `{{date::${pick(GEN_FORMATS)}${stamp === '' ? '' : '::' + stamp}}}`, pick(['{{slot::x}}', '[{{slot::x}}]']))
            }
            case 21: {
                const inner = pick(['{{// c}}', '{{user}}', '{{char}}', '{{getvar::v0}}', '{{#when::1}}x{{/when}}', '{#// c}}'])
                const wrap = pick(['{{slot::x}}', '[{{slot::x}}]', '{{upper::{{slot::x}}}}'])
                if ((consumed || wrap.includes('upper')) && inner.includes('// c')) {
                    tierC = true
                }
                return assembled(next, inner, wrap)
            }
            case 22: {
                // An assembled comment consumed by another macro (the engine's result stands).
                tierC = true
                const consumer = pick(['length', 'upper', 'trim', 'reverse'])
                return assembled(next, `{{${consumer}::{{// c}}}}`)
            }
            case 23: {
                // An assembled date with a non-finite timestamp consumed by another macro.
                tierC = true
                const consumer = pick(['length', 'upper', 'trim'])
                return assembled(next, `{{${consumer}::{{date::YYYY::${pick(GEN_NON_FINITE)}}}}}`)
            }
            case 24: return `{{getvar::v${int(4)}}}${pick(['', '{{getvar::arr}}', '{{getvar::ts}}'])}`
            default: return pick(GEN_LEAVES)
        }
    }

    const parts: string[] = []
    const count = 1 + int(4)
    for (let i = 0; i < count; i++) {
        parts.push(expr(1 + int(3), false))
    }
    return { template: parts.join(pick(['', ' ', '|'])), tierC }
}

/** The chat variables the grammar reads. */
export const RCBS_GEN_VARS: Readonly<Record<string, string>> = {
    v0: 'one', v1: '{{user}}', v2: '<char>', v3: '2', arr: '["p","q"]', ts: 'Infinity',
}

// @vitest-environment node
// The Presets screen's part census (#2287). MANAGER_PART_NAMES is recomputed from the markup of the component closure of
// ManagerScreen, and MANAGER_REACH from the parts that are or hold an interactive element. A rename, a new part, a Manager
// component added to the closure or a manager-* name rendered on another screen fails here until both lists are reviewed.
// A later Manager component that carries a part extends MANAGER_PART_NAMES (areaParts.ts) and MANAGER_REACH (registries/manager.ts).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { MANAGER_PART_NAMES, MANAGER_PARTS, isAreaPart, isManagerPart } from './areaParts'
import { censusOfParts } from './fixtures/criticalClosure'
import { judgeAreaSheet } from './index'
import { MANAGER_REACH, MANAGER_SAFE } from './registries/manager'

const root = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const src = path.join(root, 'src')
const TEST_COMPONENT = /\.test\.|Harness|Stub|testHost|\/tests\//
const MANAGER_PREFIXED = /^manager(-[a-z0-9-]+)?$/
// The memory screens live beside the memory engine, not in src/lib/Manager, and are mounted by the Manager; their manager-memory-* parts are part of the census.
const MEMORY_DIR = path.join(src, 'lib/Utility/memory')

/** The `.svelte` imports of a source file, static and dynamic, as absolute paths; a specifier that is not a relative or `src/` path is not followed. */
function svelteImports(file: string): string[] {
    const found: string[] = []
    for (const m of readFileSync(file, 'utf8').matchAll(/(?:from\s+|import\()\s*['"]([^'"]+\.svelte)['"]/g)) {
        const specifier = m[1]
        if (specifier.startsWith('.')) found.push(path.resolve(path.dirname(file), specifier))
        else if (specifier.startsWith('src/')) found.push(path.resolve(root, specifier))
    }
    return found
}

function closureOf(starts: readonly string[]): Set<string> {
    const seen = new Set<string>()
    const stack = [...starts]
    while (stack.length > 0) {
        const file = stack.pop() as string
        if (seen.has(file) || !existsSync(file)) continue
        seen.add(file)
        if (file.endsWith('.svelte')) stack.push(...svelteImports(file))
    }
    return seen
}

function svelteUnder(dir: string, into: string[]): string[] {
    for (const name of readdirSync(dir)) {
        const full = path.join(dir, name)
        if (statSync(full).isDirectory()) svelteUnder(full, into)
        else if (name.endsWith('.svelte')) into.push(full)
    }
    return into
}

const MANAGER_ROOT = path.join(src, 'lib/Manager/ManagerScreen.svelte')
const closure = [...closureOf([MANAGER_ROOT])].filter((file) => file.endsWith('.svelte') && !TEST_COMPONENT.test(file)).sort()
const census = censusOfParts(closure)

/** The names the Presets screen's closure renders that are not manager-* parts: each belongs to another area (the shared components it mounts). */
const FOREIGN: readonly string[] = [
    'modal-close', 'modal-footer', 'modal-frame', 'modal-header', 'modal-model-list', 'modal-row', 'modal-text', 'modal-title',
    // The memory dialog host renders the shared pattern sheet (PatternDialog, PatternWarning); a manager sheet can never name them.
    'pattern-dialog', 'pattern-dialog-announce', 'pattern-layer', 'pattern-scrim', 'pattern-warn-ack', 'pattern-warn-actions', 'pattern-warn-cancel', 'pattern-warn-caret',
    'pattern-warn-consequence', 'pattern-warn-consequences', 'pattern-warn-detail', 'pattern-warn-detail-toggle', 'pattern-warn-headline', 'pattern-warn-mark',
    'pattern-warn-primary', 'pattern-warn-root', 'pattern-warn-secondary', 'pattern-warn-undo',
]

describe('Manager census: the rendered manager parts', () => {
    it('the closure reaches the three Presets screen components', () => {
        const names = closure.map((file) => path.basename(file))
        expect(names).toEqual(expect.arrayContaining(['ManagerScreen.svelte', 'ManagerPresetList.svelte', 'ManagerPresetEditor.svelte']))
    })

    it('MANAGER_PART_NAMES equals the manager-* names the ManagerScreen closure renders (a mismatch prints the expected list)', () => {
        const expected = census.parts.filter((n) => MANAGER_PREFIXED.test(n))
        const missing = expected.filter((n) => !MANAGER_PARTS.has(n))
        const extra = [...MANAGER_PART_NAMES].filter((n) => !expected.includes(n))
        expect({ missing, extra }, `expected MANAGER_PART_NAMES (${expected.length} names) =\n${expected.map((n) => `    '${n}',`).join('\n')}`).toEqual({ missing: [], extra: [] })
        expect(MANAGER_PART_NAMES.length).toBe(MANAGER_PARTS.size)
    })

    it('MANAGER_REACH equals the manager parts that are or hold an interactive element, and every other part is safe', () => {
        const expected = census.interactive.filter((n) => MANAGER_PREFIXED.test(n))
        expect({ missing: expected.filter((n) => !MANAGER_REACH.includes(n)), extra: MANAGER_REACH.filter((n) => !expected.includes(n)) }, `expected MANAGER_REACH =\n${expected.map((n) => `'${n}'`).join(', ')}`).toEqual({ missing: [], extra: [] })
        expect([...MANAGER_SAFE, ...MANAGER_REACH].sort()).toEqual([...MANAGER_PART_NAMES].sort())
        for (const name of MANAGER_REACH) expect(MANAGER_SAFE, name).not.toContain(name)
    })

    it('the names of the closure that are not manager-* parts are exactly the reviewed foreign list', () => {
        const foreign = census.parts.filter((n) => !MANAGER_PREFIXED.test(n))
        expect(foreign, `foreign names of the closure:\n${foreign.map((n) => `'${n}'`).join(', ')}`).toEqual([...FOREIGN].sort())
        for (const name of FOREIGN) expect(isManagerPart(name), name).toBe(false)
    })

    it('no manager component renders a non-literal data-part', () => {
        const scanned = [...svelteUnder(path.join(src, 'lib/Manager'), []), ...svelteUnder(MEMORY_DIR, [])]
        for (const file of scanned.filter((candidate) => !TEST_COMPONENT.test(candidate))) {
            expect(/data-part=\{/.test(readFileSync(file, 'utf8')), path.basename(file)).toBe(false)
        }
    })

    it('no manager-* name is rendered by a component outside src/lib/Manager and the memory screens it mounts', () => {
        const outside = svelteUnder(path.join(src, 'lib'), []).filter((file) => !TEST_COMPONENT.test(file) && !file.includes(`${path.sep}Manager${path.sep}`) && !file.startsWith(`${MEMORY_DIR}${path.sep}`))
        expect(censusOfParts(outside).parts.filter((n) => MANAGER_PREFIXED.test(n))).toEqual([])
    })

    it('every manager part is a part of the manager area and of no other sheet', () => {
        for (const name of MANAGER_PARTS) {
            expect(isAreaPart('manager', name), name).toBe(true)
            for (const area of ['chat', 'studio', 'settings', 'home', 'popups'] as const) expect(isAreaPart(area, name), `${area} ${name}`).toBe(false)
        }
    })

    it('the manager prefix rule is a membership test: parts of other screens are refused for a manager sheet', () => {
        expect(isAreaPart('manager', 'manager-screen')).toBe(true)
        expect(isManagerPart('manager')).toBe(true)
        for (const name of ['home-body', 'chat-composer', 'settings-page', 'studio-header', 'modal-title', 'managers', 'manager_x']) expect(isManagerPart(name), name).toBe(false)
    })

    it('a manager sheet that styles a part of another screen is refused with the membership reason', () => {
        const result = judgeAreaSheet('manager', '[data-part="home-body"]{padding:4px}').result
        expect(result.ok).toBe(false)
        expect(result.errors.map((e) => e.why).join(' | ')).toMatch(/is not a part of the manager screen/)
    })
})

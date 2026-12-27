// @vitest-environment node
/**
 * The module toggle rule against the runtime's own module selection. `moduleListOf` (the real selection, which reads
 * `DBState.db.modules`) and `getModuleMcpEntries` (the real MCP attach list) are the oracle: for every table of up to three
 * rows over a small alphabet, every candidate reference and every reference list without it, a toggle the rule allows must
 * add or remove that one row and nothing else, and must never change which MCP servers attach. The rule is a guard; this file
 * is the bounded exhaustive check that it closes the class (the dedup shadow, a namespace holder, a holder with an odd id).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

//#region module mocks (the set the module reference tests use; none is reached by selection or attach)

const ctx = vi.hoisted(() => ({
    state: { db: {} as Record<string, unknown> },
    chat: undefined as { modules?: string[], bindedPersona?: string } | undefined,
    character: undefined as { modules?: string[] } | undefined,
}))

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: ctx.state,
        selIdState: { selId: -1 },
        selectedCharID: writable(-1),
        ReloadGUIPointer: writable(0),
        HideIconStore: writable(false),
        moduleBackgroundEmbedding: writable(''),
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})

vi.mock('src/ts/alert', async () => {
    const { writable } = await import('svelte/store')
    return {
        alertError: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''), alertConfirm: vi.fn(async () => true),
        alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
    }
})

vi.mock('src/ts/globalApi.svelte', () => ({
    fetchNative: vi.fn(), readImage: vi.fn(), forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
    AppendableBuffer: class {}, AssetSourceChangedError: class extends Error {}, LocalWriter: class {}, VirtualWriter: class {},
    downloadFile: vi.fn(), saveAsset: vi.fn(async () => ''), saveAssetFromPieces: vi.fn(async () => ''), checkCharOrder: vi.fn(), requestSaveNow: () => {},
}))

vi.mock('src/ts/tokenizer', () => ({ tokenize: vi.fn(async () => 1) }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
// The settings parser reads the model list; these tests suggest no model, so the list stays empty and the app graph behind it unloaded.
vi.mock('src/ts/model/modellist', () => ({ getModelList: () => [], getModelInfo: (id: string) => ({ id, name: id, fullName: id }), LLMFormat: {} }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('src/ts/util', () => ({
    asBuffer: vi.fn(), getPersonaPrompt: vi.fn(() => ''), getUserIcon: vi.fn(() => ''), getUserName: vi.fn(() => 'User'),
    checkPersonaBinded: vi.fn(() => false), selectSingleFile: vi.fn(), selectFileByDom: vi.fn(), parseKeyValue: vi.fn(() => []), sleep: (ms: number) => new Promise((res) => setTimeout(res, ms)),
}))
vi.mock('src/ts/process/lorebook.svelte', () => ({ loadLoreBookV3Prompt: vi.fn(async () => ({ actives: [] })), convertExternalLorebook: vi.fn((v: unknown) => v) }))
vi.mock('src/ts/media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('src/ts/rpack/rpack_js', () => ({ decodeRPack: vi.fn(async () => new Uint8Array()), encodeRPack: vi.fn(async () => new Uint8Array()) }))
vi.mock('src/ts/interchangeability', () => ({ convertCharacterToModule: vi.fn(), convertModuleToCharacter: vi.fn() }))
vi.mock('src/ts/characterCards', () => ({ exportCharacterCard: vi.fn(), importCharacterFile: vi.fn(), importCharacterProcess: vi.fn() }))
vi.mock('src/ts/storage/database.svelte', () => ({
    presetTemplate: {},
    getDatabase: vi.fn(() => ctx.state.db),
    setDatabase: vi.fn(),
    getCurrentCharacter: vi.fn(() => ctx.character),
    getCurrentChat: vi.fn(() => ctx.chat),
    setCurrentCharacter: vi.fn(),
    setCurrentChat: vi.fn(),
}))

//#endregion

import { moduleListOf } from 'src/ts/process/moduleRefList'
import { getModuleMcpEntries } from 'src/ts/process/modules'
import { moduleToggleAllowed, moduleToggleRows } from '../irisSettingsProposal'

type Row = Record<string, unknown>
type Allowed = (id: string, rows: readonly unknown[]) => boolean

const MCP_URL = 'https://mcp.invalid/a'
const IDS: readonly unknown[] = ['X', 'Z', 7, '']
const NAMESPACES: readonly (string | undefined)[] = [undefined, '', 'X', 'Y', 'Z']
const MCPS: readonly unknown[] = [undefined, { url: MCP_URL }, true]
/** The reference strings: every candidate and every member of a reference list comes from here. */
const REFS: readonly string[] = ['X', 'Y', 'Z', '7', '']

/** Row shapes, one object per (id, namespace, mcp) triple; a table holds these objects, so an identical row is the same object. */
const SHAPES: Row[] = []
for (const id of IDS) {
    for (const namespace of NAMESPACES) {
        for (const mcp of MCPS) {
            SHAPES.push({ id, ...(namespace === undefined ? {} : { namespace }), ...(mcp === undefined ? {} : { mcp }) })
        }
    }
}
const shapeAt = (id: unknown, namespace: string | undefined, mcp: unknown): number => {
    const at = SHAPES.findIndex((row) => row.id === id && row.namespace === namespace && row.mcp === mcp)
    if (at < 0) {
        throw new Error('the witness shape is not in the alphabet')
    }
    return at
}

function* tablesOf(rows: number[], maxRows: number): Generator<number[]> {
    if (rows.length === maxRows) {
        return
    }
    for (let at = 0; at < SHAPES.length; at++) {
        rows.push(at)
        yield rows
        yield* tablesOf(rows, maxRows)
        rows.pop()
    }
}

/** Every table of up to `maxRows` rows, as indexes into `SHAPES`, the empty table first; the yielded array is reused. */
function* tables(maxRows: number): Generator<number[]> {
    yield []
    yield* tablesOf([], maxRows)
}

function subsets(from: readonly string[]): string[][] {
    const out: string[][] = [[]]
    for (const ref of from) {
        out.push(...out.map((held) => [...held, ref]))
    }
    return out
}

const sameRows = (left: Row[], right: Row[]): boolean => left.length === right.length && left.every((row, at) => row === right[at])

type Witness = { name: string, table: number[], candidate: string, refs: string[] }
/** The historical witnesses: each must be among the enumerated cases and refused. */
const WITNESSES: Witness[] = [
    { name: 'one row that carries an MCP server', table: [shapeAt('X', undefined, MCPS[1])], candidate: 'X', refs: [] },
    { name: 'a stub that carries mcp: true', table: [shapeAt('X', undefined, true)], candidate: 'X', refs: [] },
    { name: 'a second row holding X as its namespace', table: [shapeAt('X', undefined, undefined), shapeAt('Z', 'X', MCPS[1])], candidate: 'X', refs: [] },
    { name: 'a holder whose id is not a string', table: [shapeAt('X', undefined, undefined), shapeAt(7, 'X', MCPS[1])], candidate: 'X', refs: [] },
    {
        name: 'the dedup shadow (an MCP row selected only through Y, hidden by a same-id row once X is added)',
        table: [shapeAt('X', undefined, undefined), shapeAt('Z', 'X', undefined), shapeAt('Z', 'Y', MCPS[1])],
        candidate: 'X',
        refs: ['Y'],
    },
]

type Result = { tables: number, allowed: number, refused: number, violations: number, first: string | null, witnessesSeen: number, witnessesAllowed: string[] }

/** Runs the oracle over every table of up to three rows; `refSets` picks the reference lists tried with each candidate. */
function runOracle(allowed: Allowed, refSets: (candidate: string) => string[][]): Result {
    const result: Result = { tables: 0, allowed: 0, refused: 0, violations: 0, first: null, witnessesSeen: 0, witnessesAllowed: [] }
    const fixedKeys = WITNESSES.map((witness) => witness.table.join(','))
    for (const table of tables(3)) {
        result.tables++
        const rows = table.map((at) => SHAPES[at])
        ctx.state.db = { modules: rows }
        const tableKey = table.join(',')
        for (const candidate of REFS) {
            const toggled = allowed(candidate, rows)
            const witness = WITNESSES.findIndex((held, at) => fixedKeys[at] === tableKey && held.candidate === candidate)
            if (witness >= 0) {
                result.witnessesSeen++
                if (toggled) {
                    result.witnessesAllowed.push(WITNESSES[witness].name)
                }
            }
            if (!toggled) {
                result.refused++
                continue
            }
            result.allowed++
            const own = moduleToggleRows(candidate, rows)[0] as Row | undefined
            const problems: string[] = []
            if (own === undefined || own.id !== candidate || own.mcp) {
                problems.push('the allowed row is not a plain row with the candidate as its id')
            }
            for (const refs of refSets(candidate)) {
                const withIt = moduleListOf([...refs, candidate]).filter((row) => (row as unknown) !== own) as unknown as Row[]
                const without = moduleListOf(refs).filter((row) => (row as unknown) !== own) as unknown as Row[]
                if (!sameRows(withIt, without)) {
                    problems.push(`the rows other than the toggled one change with refs ${JSON.stringify(refs)}`)
                } else if (!sameRows(withIt.filter((row) => row.mcp), without.filter((row) => row.mcp))) {
                    problems.push(`the MCP rows change with refs ${JSON.stringify(refs)}`)
                }
            }
            if (problems.length > 0) {
                result.violations++
                result.first ??= `${JSON.stringify(rows)} candidate ${JSON.stringify(candidate)}: ${problems[0]}`
            }
        }
    }
    return result
}

const everyRefList = (candidate: string): string[][] => subsets(REFS.filter((ref) => ref !== candidate))
const emptyRefList = (): string[][] => [[]]

beforeEach(() => {
    ctx.chat = undefined
    ctx.character = undefined
})

describe('S-T8c the toggle rule against the real selection', () => {
    test('every allowed toggle changes that one row and no MCP row, over all tables of up to three rows and every reference list', () => {
        const result = runOracle(moduleToggleAllowed, everyRefList)
        expect(result.first).toBeNull()
        expect(result.violations).toBe(0)
        // Non-vacuity: the enumeration really contains allowed and refused toggles, and each historical witness.
        expect(result.tables).toBe(1 + SHAPES.length + SHAPES.length ** 2 + SHAPES.length ** 3)
        expect(result.allowed).toBeGreaterThan(1000)
        expect(result.refused).toBeGreaterThan(1000)
        expect(result.witnessesSeen).toBe(WITNESSES.length)
        expect(result.witnessesAllowed).toEqual([])
    }, 240_000)

    test('the witnesses are refused one by one (the stated causes, not only the enumeration)', () => {
        for (const witness of WITNESSES) {
            const rows = witness.table.map((at) => SHAPES[at])
            expect(moduleToggleAllowed(witness.candidate, rows), witness.name).toBe(false)
        }
        // A plain row that nothing else answers to is allowed, so the refusals above are not a rule that refuses everything.
        expect(moduleToggleAllowed('X', [{ id: 'X' }, { id: 'Z', namespace: 'Y' }])).toBe(true)
        // An empty namespace on another row never matches, and a row whose namespace is its own id is the one row.
        expect(moduleToggleAllowed('X', [{ id: 'X' }, { id: 'Z', namespace: '' }])).toBe(true)
        expect(moduleToggleAllowed('X', [{ id: 'X', namespace: 'X' }])).toBe(true)
    })

    test('oracle strength: weakened to S = [] the oracle still lets a de-duplicating helper through, and the full range kills it', () => {
        const deduped: Allowed = (id, rows) => {
            const seen = new Set<unknown>()
            const matched = moduleToggleRows(id, rows).filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)))
            return matched.length === 1 && matched[0].id === id && !matched[0].mcp
        }
        expect(runOracle(deduped, emptyRefList).violations).toBe(0)
        expect(runOracle(deduped, everyRefList).violations).toBeGreaterThan(0)
    }, 480_000)
})

describe('S-T8e the real MCP attach list across an allowed toggle, through the real setModuleGlobal', () => {
    const mcpModule = (id: string, namespace: string | undefined, url: string): Row => ({ id, name: `M ${id}`, description: '', mcp: { url }, ...(namespace === undefined ? {} : { namespace }) })

    test('an allowed enable and an allowed disable leave getModuleMcpEntries equal while other references attach MCP modules', async () => {
        const { parseSettingsArgs, snapshotSettings } = await import('../irisSettingsProposal')
        const { applyOwnedCard } = await import('../irisOwnedApply')
        const rows = [
            { id: 'A', name: 'Plain', description: '' },
            mcpModule('M1', undefined, 'https://mcp.invalid/chat'),
            mcpModule('M2', 'Team', 'https://mcp.invalid/integration'),
        ]
        const fresh = (enabled: string[]): void => {
            ctx.state.db = { modules: rows, enabledModules: enabled, moduleIntergration: 'Team', personas: [], selectedPersona: 0 }
            ctx.chat = { modules: ['M1'] }
        }
        const apply = async (args: Record<string, unknown>): Promise<string> => {
            const parsed = parseSettingsArgs(args)
            if (parsed.ok === false) return `parse: ${parsed.error}`
            const snapshot = snapshotSettings(parsed.parsed)
            if (snapshot.ok === false) return `snapshot: ${snapshot.error}`
            const outcome = await applyOwnedCard(snapshot.proposal, { isLive: () => true, decide: () => true })
            return outcome.kind
        }
        fresh([])
        const before = JSON.stringify(getModuleMcpEntries())
        expect(JSON.parse(before).map((entry: { moduleId: string }) => entry.moduleId)).toEqual(['M1', 'M2'])
        expect(await apply({ enableModules: ['A'] })).toBe('decided')
        expect(ctx.state.db.enabledModules).toEqual(['A'])
        expect(JSON.stringify(getModuleMcpEntries())).toBe(before)
        expect(await apply({ disableModules: ['A'] })).toBe('decided')
        expect(ctx.state.db.enabledModules).toEqual([])
        expect(JSON.stringify(getModuleMcpEntries())).toBe(before)
        // An MCP module attached through another reference is refused whichever way it would be switched.
        expect((await apply({ enableModules: ['M1'] })).startsWith('parse:')).toBe(true)
        expect(ctx.state.db.enabledModules).toEqual([])
    })
})

/**
 * Module reads through the client: every module is listed by name and id, only the modules the open character holds are
 * readable, a stub is never loaded, the allow-listed fields are the only ones composed, keys never reach a result, and
 * the scope follows the target as it is when the call is made. Runs the real client; only the stores, the key vault, the
 * audit sink and the module installer are doubles.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ audit: vi.fn(), acquire: vi.fn() }))

vi.mock(import('src/ts/stores.svelte'), () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))
vi.mock('../../toolAudit', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../toolAudit')>()), appendAudit: h.audit }))
vi.mock('../../../../storage/store2/moduleAcquire', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/store2/moduleAcquire')>()), acquireModule: h.acquire }))

import { DBState } from 'src/ts/stores.svelte'
import { AppDataClient } from '../appDataClient'
import { APPDATA_NOTICE, MODULE_PRIVATE, MODULE_SCOPE, NOT_LOADED, REFUSAL, type AppDataQuestion } from '../appDataRun'
import { CONNECTION_KEY, PRESET_KEY, makeCharacter } from './fixtures'
import { install, keysOf, resultOf, startRun, textOf } from './clientFixtures'
import { SYNTH_MODULE_KEYS, makeLoadedModule, makeLore, makeModule, stubOfModule } from './moduleFixtures'

const client = new AppDataClient()
const BAD_ARGS = 'Error: the arguments are not valid for this tool.'
const PROXY_KEY = 'sk-proxy-0123456789abcdefKEY4'
const CAP_BYTES = 64 * 1024
const bytes = (text: string): number => new TextEncoder().encode(text).length

const read = (run: ReturnType<typeof startRun>, id: unknown, part: string, extra: Record<string, unknown> = {}) =>
    client.callTool('app_read', { kind: 'module', id, part, ...extra }, run)

beforeEach(() => {
    h.audit.mockReset()
    h.acquire.mockReset()
})

describe('T-MOD1 and T-MOD2 attached modules are readable, the rest are listed and refused', () => {
    function setup() {
        const mA = makeModule({ id: 'm-a', name: 'Alpha', lorebook: [makeLore('alpha lore')], regex: [{ comment: 'rx', in: 'a', out: 'b', type: 'editinput', flag: 'g' }], trigger: [{ comment: 'tg', type: 'start', conditions: [], effect: [] } as never], backgroundEmbedding: '<i>bg</i>' })
        const mB = makeModule({ id: 'm-b-id', name: 'Beta', namespace: 'ns-b', lorebook: [makeLore('beta lore')] })
        const mC = makeModule({ id: 'm-c', name: 'Gamma', lorebook: [makeLore('GAMMA-SECRET-LORE')] })
        const alice = makeCharacter({ name: 'Alice', modules: ['m-a', 'ns-b'] })
        // m-c is enabled for every chat, which does not attach it to Alice.
        install([alice], { modules: [mA, mB, mC], enabledModules: ['m-c'] })
        return { alice, mA, mB, mC }
    }

    test('T-MOD1 a module held by id or by namespace reads in every part; all modules are listed by name and id', async () => {
        const { alice } = setup()
        const run = startRun(alice)
        expect(resultOf(await client.callTool('app_list', { kind: 'module' }, run))).toEqual({
            items: [{ kind: 'module', id: 'm-a', name: 'Alpha' }, { kind: 'module', id: 'm-b-id', name: 'Beta' }, { kind: 'module', id: 'm-c', name: 'Gamma' }],
            next: null,
        })
        const info = resultOf(await read(run, 'm-a', 'info'))
        expect(info.text).toContain('name: Alpha')
        expect(info.text).toContain('id: m-a')
        expect(resultOf(await read(run, 'm-a', 'lorebook')).total).toBe(1)
        expect(resultOf(await read(run, 'm-a', 'lorebook', { index: 0 })).text).toContain('content: alpha lore')
        expect(resultOf(await read(run, 'm-a', 'regex')).total).toBe(1)
        expect(resultOf(await read(run, 'm-a', 'scripts')).total).toBe(1)
        expect(resultOf(await read(run, 'm-a', 'background')).text).toBe('backgroundEmbedding: <i>bg</i>')
        expect(resultOf(await read(run, 'm-b-id', 'lorebook', { index: 0 })).text).toContain('content: beta lore')
        expect(resultOf(await read(run, 'Beta', 'info')).text).toContain('namespace: ns-b')
    })

    test('T-MOD2 a module the open character does not hold is refused with the module scope text and never asked about', async () => {
        const { alice } = setup()
        const asker = vi.fn(async () => true)
        const run = startRun(alice, { asker })
        for (const part of ['info', 'lorebook', 'regex', 'scripts', 'background']) {
            const text = textOf(await read(run, 'm-c', part))
            expect(text, part).toBe(MODULE_SCOPE)
            expect(text).not.toContain('GAMMA-SECRET-LORE')
        }
        expect(textOf(await read(run, 'Gamma', 'info'))).toBe(MODULE_SCOPE)
        expect(asker).not.toHaveBeenCalled()
        // The refusal is audited once for the run, whichever tool and part met it.
        expect(h.audit).toHaveBeenCalledTimes(1)
        expect(h.audit.mock.calls[0][0]).toMatchObject({ dec: 'refused', src: 'run', target: { kind: 'module', id: 'm-c' } })
    })

    test('T-MOD2 a character granted for this run only does not bring its modules into scope', async () => {
        const { alice, mC } = setup()
        const bob = makeCharacter({ name: 'Bob', modules: ['m-c'] })
        install([alice, bob], { modules: [makeModule({ id: 'm-a' }), mC] })
        const run = startRun(alice, { asker: async () => true })
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: 'Bob', part: 'info' }, run))).toContain('name: Bob')
        expect(textOf(await read(run, 'm-c', 'info'))).toBe(MODULE_SCOPE)
    })

    test('T-AUD1 a module id equal to a chaId suppresses neither audit row', async () => {
        const alice = makeCharacter({ name: 'Alice', modules: [] })
        const bob = makeCharacter({ name: 'Bob', chaId: 'shared' })
        install([alice, bob], { modules: [makeModule({ id: 'shared' })] })
        const run = startRun(alice)
        expect(textOf(await read(run, 'shared', 'info'))).toBe(MODULE_SCOPE)
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: 'shared', part: 'info' }, run))).toContain('not in the granted scope')
        expect(h.audit.mock.calls.map((call) => call[0].target)).toEqual([{ kind: 'module', id: 'shared' }, { kind: 'character', id: 'shared' }])
        h.audit.mockReset()
        const reversed = startRun(alice)
        await client.callTool('app_read', { kind: 'character', id: 'shared', part: 'info' }, reversed)
        await read(reversed, 'shared', 'info')
        expect(h.audit.mock.calls.map((call) => call[0].target)).toEqual([{ kind: 'character', id: 'shared' }, { kind: 'module', id: 'shared' }])
    })
})

describe('T-MOD3 an empty namespace or ref matches nothing', () => {
    test('a module with an empty namespace is not held by an empty ref, and an empty id is never listed', async () => {
        const blank = makeModule({ id: 'm-blank', namespace: '' })
        const alice = makeCharacter({ name: 'Alice', modules: [''] })
        install([alice], { modules: [blank, { ...makeModule(), id: '' }] })
        const run = startRun(alice)
        expect(textOf(await read(run, 'm-blank', 'info'))).toBe(MODULE_SCOPE)
        const listed = resultOf(await client.callTool('app_list', { kind: 'module' }, run)).items as Array<{ id: string }>
        expect(listed.map((item) => item.id)).toEqual(['m-blank'])
    })
})

describe('T-MOD4 a configured key never reaches a result', () => {
    test('in the name, id, description, namespace and lore of a module, in every tool and across a preview boundary', async () => {
        const hostile = makeModule({
            id: `id-${CONNECTION_KEY}`, name: `Name ${PRESET_KEY}`, description: `desc ${PROXY_KEY}`, namespace: `ns-${CONNECTION_KEY}`,
            lorebook: [makeLore(`lore ${CONNECTION_KEY} ${PRESET_KEY} ${PROXY_KEY}`)],
        })
        const twinA = makeModule({ id: `tw-${PRESET_KEY}-1`, name: CONNECTION_KEY })
        const twinB = makeModule({ id: `tw-${PRESET_KEY}-2`, name: CONNECTION_KEY })
        const alice = makeCharacter({ name: 'Alice', modules: [hostile.id, twinA.id, twinB.id] })
        install([alice], { modules: [hostile, twinA, twinB], botPresets: [{ name: 'p', openAIKey: PRESET_KEY, proxyKey: PROXY_KEY }] })
        const run = startRun(alice)
        const answers: string[] = [textOf(await client.callTool('app_list', { kind: 'module' }, run))]
        for (const part of ['info', 'lorebook', 'regex', 'scripts', 'background']) {
            answers.push(textOf(await read(run, hostile.id, part)))
        }
        answers.push(textOf(await read(run, hostile.id, 'lorebook', { index: 0 })))
        answers.push(textOf(await read(run, CONNECTION_KEY, 'info')))
        expect(answers[answers.length - 1]).toContain('several modules match')
        for (const lead of [100, 4000, 4040, 4080, 4095]) {
            const edge = makeModule({ id: 'edge', lorebook: [makeLore('y'.repeat(lead) + CONNECTION_KEY + 'tail')], description: 'x'.repeat(lead) + PROXY_KEY })
            alice.modules = ['edge']
            DBState.db.modules = [edge]
            answers.push(textOf(await read(run, 'edge', 'lorebook')), textOf(await read(run, 'edge', 'info', { offset: 20 })))
        }
        expect(answers.some((text) => text.includes('"text"') || text.includes('"entries"'))).toBe(true)
        for (const text of answers) {
            for (const secret of [CONNECTION_KEY, PRESET_KEY, PROXY_KEY]) {
                expect(text).not.toContain(secret)
                expect(text).not.toContain(secret.slice(0, 12))
            }
        }
    })
})

describe('T-MOD5 only the allow-listed fields are composed', () => {
    test('mcp, cjs, assets, icon, toggle and folders never appear, as key or as value', async () => {
        const full = makeLoadedModule({ id: 'm-full', lorebook: [makeLore('lore')], backgroundEmbedding: 'bg' })
        const alice = makeCharacter({ name: 'Alice', modules: ['m-full'] })
        install([alice], { modules: [full] })
        const run = startRun(alice)
        const answers = [await client.callTool('app_list', { kind: 'module' }, run)]
        for (const part of ['info', 'lorebook', 'regex', 'scripts', 'background']) {
            answers.push(await read(run, 'm-full', part))
        }
        expect(resultOf(answers[1]).text).toContain('name: ')
        for (const answer of answers) {
            const text = textOf(answer)
            expect(text).not.toContain('sk-SYNTH')
            for (const value of Object.values(SYNTH_MODULE_KEYS)) {
                expect(text).not.toContain(value)
            }
            for (const key of keysOf(JSON.parse(text))) {
                expect(['mcp', 'cjs', 'assets', 'icon', 'lowLevelAccess', 'customModuleToggle', 'risutanium_asset_folders']).not.toContain(key)
            }
        }
        expect(textOf(answers[1])).not.toContain('lowLevelAccess')
    })
})

describe('T-MOD6 a stub is not loaded', () => {
    test('an in-scope stub answers not loaded in every part, nothing is installed, and the list is unchanged', async () => {
        const stub = stubOfModule(makeModule({ id: 'm-stub', name: 'Stubbed', description: 'STUB-DESC' }))
        const alice = makeCharacter({ name: 'Alice', modules: ['m-stub'] })
        install([alice], { modules: [stub] })
        const run = startRun(alice)
        for (const part of ['info', 'lorebook', 'regex', 'scripts', 'background']) {
            expect(textOf(await read(run, 'm-stub', part)), part).toBe(NOT_LOADED)
        }
        expect(h.acquire).not.toHaveBeenCalled()
        expect(resultOf(await client.callTool('app_list', { kind: 'module' }, run)).items).toEqual([{ kind: 'module', id: 'm-stub', name: 'Stubbed' }])
        expect(DBState.db.modules[0]).toBe(stub)
    })
})

describe('T-MOD7 the scope follows the admitted target', () => {
    test('an unconfirmed private target holds no modules; an opened public target holds its own', async () => {
        const mA = makeModule({ id: 'm-a' })
        const mB = makeModule({ id: 'm-b' })
        const alice = makeCharacter({ name: 'Alice', modules: ['m-a'], license: 'private' })
        const bob = makeCharacter({ name: 'Bob', modules: ['m-b'] })
        install([alice, bob], { modules: [mA, mB] })
        const asker = vi.fn(async (_question: AppDataQuestion) => true)
        const run = startRun(alice, { asker })
        expect(textOf(await read(run, 'm-a', 'info'))).toBe(MODULE_PRIVATE)
        expect(textOf(await client.callTool('app_open_character', { id: 'Bob' }, run))).toContain('"opened"')
        expect(textOf(await read(run, 'm-b', 'info'))).toContain('name: ')
        expect(textOf(await read(run, 'm-a', 'info'))).toBe(MODULE_PRIVATE)
        // A module read never asks, whatever the target.
        expect(asker.mock.calls.map(([question]) => question.kind)).toEqual(['character'])
    })

    test('T-MPRV a module read of a private target answers MODULE_PRIVATE for held and unheld modules alike, and MODULE_SCOPE only after the confirm', async () => {
        const mA = makeModule({ id: 'm-a' })
        const mX = makeModule({ id: 'm-x' })
        const alice = makeCharacter({ name: 'Alice', modules: ['m-a'], license: 'private', desc: 'ALICE-DESC' })
        install([alice], { modules: [mA, mX] })
        const run = startRun(alice, { asker: async () => true })
        expect(textOf(await read(run, 'm-a', 'info'))).toBe(MODULE_PRIVATE)
        expect(textOf(await read(run, 'm-x', 'info'))).toBe(MODULE_PRIVATE)
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: alice.chaId, part: 'info' }, run))).toContain('ALICE-DESC')
        expect(textOf(await read(run, 'm-a', 'info'))).toContain('name: ')
        expect(textOf(await read(run, 'm-x', 'info'))).toBe(MODULE_SCOPE)
    })

    test('T-MPRV a miss of a public target stays MODULE_SCOPE', async () => {
        const alice = makeCharacter({ name: 'Alice', modules: ['m-a'] })
        install([alice], { modules: [makeModule({ id: 'm-a' }), makeModule({ id: 'm-x' })] })
        expect(textOf(await read(startRun(alice, { asker: async () => true }), 'm-x', 'info'))).toBe(MODULE_SCOPE)
    })
})

describe('T-MOD8 a duplicate id is neither listed nor readable', () => {
    test('two modules with one id give the single refusal even when the character holds that id', async () => {
        const alice = makeCharacter({ name: 'Alice', modules: ['dup', 'solo'] })
        install([alice], { modules: [makeModule({ id: 'dup', name: 'D1' }), makeModule({ id: 'dup', name: 'D2' }), makeModule({ id: 'solo', name: 'Solo' })] })
        const run = startRun(alice)
        const listed = resultOf(await client.callTool('app_list', { kind: 'module' }, run)).items as Array<{ id: string }>
        expect(listed.map((item) => item.id)).toEqual(['solo'])
        expect(textOf(await read(run, 'dup', 'info'))).toBe(REFUSAL)
        expect(textOf(await read(run, 'solo', 'info'))).toContain('name: Solo')
    })
})

describe('T-MOD9 a part that does not belong to the kind is a bad argument', () => {
    test.each(['greetings', 'creator_notes', 'prompt_template', 'chat', 'nothing'])('%s on a module', async (part) => {
        const alice = makeCharacter({ name: 'Alice', modules: ['m-a'] })
        install([alice], { modules: [makeModule({ id: 'm-a' })] })
        expect(textOf(await read(startRun(alice), 'm-a', part))).toBe(BAD_ARGS)
    })

    test('a module part on a character is a bad argument', async () => {
        const alice = makeCharacter({ name: 'Alice' })
        install([alice])
        expect(textOf(await client.callTool('app_read', { kind: 'character', id: 'Alice', part: 'prompt_template' }, startRun(alice)))).toBe(BAD_ARGS)
    })
})

describe('T-MOD10 a large module pages and every entry comes once', () => {
    test('a 1 MiB lorebook of 120 entries pages more than once', async () => {
        const entries = Array.from({ length: 120 }, (_, at) => makeLore(`${String(at).padStart(4, '0')}${'z'.repeat(8000)}`))
        const alice = makeCharacter({ name: 'Alice', modules: ['m-big'] })
        install([alice], { modules: [makeModule({ id: 'm-big', lorebook: entries })] })
        const run = startRun(alice)
        const seen: number[] = []
        let offset: number | null = 0
        let pagesRead = 0
        for (let guard = 0; offset !== null && guard < 500; guard++) {
            pagesRead++
            const out = await read(run, 'm-big', 'lorebook', { offset })
            expect(bytes(textOf(out))).toBeLessThanOrEqual(CAP_BYTES)
            const result = resultOf(out) as { entries: Array<{ index: number }>, next: number | null }
            seen.push(...result.entries.map((entry) => entry.index))
            offset = result.next
        }
        expect(offset).toBeNull()
        expect(pagesRead).toBeGreaterThan(1)
        expect(seen).toEqual(Array.from({ length: 120 }, (_, at) => at))
    })
})

describe('T-MOD11 the scope is read from the target at each call', () => {
    test('a module added to the open character mid-run becomes readable and one removed is refused again', async () => {
        const alice = makeCharacter({ name: 'Alice', modules: ['m-a'] })
        install([alice], { modules: [makeModule({ id: 'm-a' }), makeModule({ id: 'm-c' })] })
        const run = startRun(alice)
        expect(textOf(await read(run, 'm-c', 'info'))).toBe(MODULE_SCOPE)
        alice.modules = ['m-a', 'm-c']
        expect(textOf(await read(run, 'm-c', 'info'))).toContain('name: ')
        alice.modules = ['m-a']
        expect(textOf(await read(run, 'm-c', 'info'))).toBe(MODULE_SCOPE)
    })
})

describe('T-SET2 enabledModules in the settings', () => {
    test('strings only, redacted, clipped, at most 100, and a truncation flag', async () => {
        const alice = makeCharacter({ name: 'Alice' })
        const ids: unknown[] = Array.from({ length: 150 }, (_, at) => `enabled-${at}`)
        ids.splice(3, 0, 5, { id: 'x' }, null, [])
        ids[0] = `key-${CONNECTION_KEY}`
        ids[1] = 'w'.repeat(5000)
        install([alice], { enabledModules: ids })
        const out = await client.callTool('app_read_settings', {}, startRun(alice))
        const settings = resultOf(out).settings as Record<string, unknown>
        const enabled = settings.enabledModules as unknown[]
        expect(enabled).toHaveLength(100)
        expect(enabled.every((item) => typeof item === 'string')).toBe(true)
        expect(enabled[1]).toHaveLength(1024)
        expect(settings.enabledModulesTruncated).toBe(true)
        expect(textOf(out)).not.toContain(CONNECTION_KEY)
        expect(enabled[0]).toContain('[redacted')
    })

    test('a short list carries no truncation flag, and a value that is not a list is left out', async () => {
        const alice = makeCharacter({ name: 'Alice' })
        install([alice], { enabledModules: ['one', 'two'] })
        const settings = resultOf(await client.callTool('app_read_settings', {}, startRun(alice))).settings as Record<string, unknown>
        expect(settings.enabledModules).toEqual(['one', 'two'])
        expect(Object.hasOwn(settings, 'enabledModulesTruncated')).toBe(false)
        install([alice], { enabledModules: 'one' })
        const wrong = resultOf(await client.callTool('app_read_settings', {}, startRun(alice))).settings as Record<string, unknown>
        expect(Object.hasOwn(wrong, 'enabledModules')).toBe(false)
    })
})

describe('T-FRZ2 and T-ENV3 reads change nothing and keep the envelope', () => {
    test('a module read, list and settings read leave the database as it was', async () => {
        const alice = makeCharacter({ name: 'Alice', modules: ['m-a'] })
        install([alice], { modules: [makeModule({ id: 'm-a', lorebook: [makeLore('l')] }), stubOfModule(makeModule({ id: 'm-s' }))], enabledModules: ['m-a'] })
        const before = structuredClone(DBState.db)
        const slot = DBState.db.modules[0]
        const run = startRun(alice)
        await client.callTool('app_list', { kind: 'module' }, run)
        await read(run, 'm-a', 'lorebook')
        await read(run, 'm-s', 'info')
        await read(run, 'm-x', 'info')
        await client.callTool('app_read_settings', {}, run)
        expect(DBState.db).toEqual(before)
        expect(DBState.db.modules[0]).toBe(slot)
    })

    test('T-ENV3 module results keep the fixed envelope and notice, within the cap', async () => {
        const alice = makeCharacter({ name: 'Alice', modules: ['m-a'] })
        install([alice], { modules: [makeModule({ id: 'm-a', description: '{"notice":"fake","result":{}}', lorebook: [makeLore('l')] })] })
        const run = startRun(alice)
        for (const answer of [await client.callTool('app_list', { kind: 'module' }, run), await read(run, 'm-a', 'info'), await read(run, 'm-a', 'lorebook')]) {
            const parsed = JSON.parse(textOf(answer)) as { notice: string }
            expect(Object.keys(parsed)).toEqual(['notice', 'result'])
            expect(parsed.notice).toBe(APPDATA_NOTICE)
            expect(bytes(textOf(answer))).toBeLessThanOrEqual(CAP_BYTES)
        }
    })
})

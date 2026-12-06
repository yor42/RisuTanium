import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, UtilityWorkspace } from '../../../../storage/database.svelte'
import { registerDbChangeEffects } from '../../../../storage/dbChangeEffects.svelte'
import type { toSaveType } from '../../../../storage/risuSave'
import type { LibraryRecord } from '../../library/libraryRecord'
import { assembleDatabase, type EncodedTree } from '../../../../storage/store2/codec'
import { asDatabase, buildSmall, encodeWith, type Obj } from '../../../../storage/tests/store2/codecFixtures'
import { resetTopLevelChangesForTests, topLevelChangeCount } from '../../../../storage/topLevelChanges'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../../../stores.svelte')
})

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

const box = vi.hoisted(() => ({
    restoring: false,
    readOnly: false,
    bundled: [] as { name: string, description: string, version?: string, hash: string, body: string, audience: string[] }[],
}))
vi.mock('../../../../drive/restoreInProgress', () => ({ restoreInProgress: () => box.restoring }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: box.readOnly ? 'read-only' : 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: (audience: string) => (audience === 'workspace' ? box.bundled : []) }))

import { DBState, selectedCharID } from '../../../../stores.svelte'
import { defHash } from '../../../mcp/library/mcpServerHash'
import { readServerStamp } from '../../../mcp/runServerClients'
import { cloned, WRITER_SHAPED } from '../../../mcp/library/tests/mcpServerFixtures'
import {
    acceptMcpChange, acceptSkillUpdate, addDenyEntry, CONFIG_LIMITS, enableMcpServer, enableSkill, removeDenyEntry, removeMcpServer, removeSkill, setWorkspacePresetId,
    type ConfigMutationResult, type SkillRefInput,
} from '../workspaceConfig'
import { denyPathMatches, getWorkspacePolicyView } from '../workspacePolicy'

// T5, T45 and T47: the config mutators on the live database, with the save watching.

const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)

function db(): Database {
    return DBState.db
}

function reset(config?: unknown, extra: Record<string, unknown> = {}): void {
    const ws = { id: 'w', name: 'W', createdAt: 1, files: [], ...(config === undefined ? {} : { config }), ...extra }
    DBState.db = { utilityWorkspaces: [ws] } as unknown as Database
    box.restoring = false
    box.readOnly = false
    box.bundled = []
}

function plain(): Obj {
    return $state.snapshot(db().utilityWorkspaces?.[0]) as unknown as Obj
}

function configOf(): Obj | undefined {
    return plain().config as Obj | undefined
}

function reason(result: ConfigMutationResult): string {
    return result.ok === true ? 'ok' : result.reason
}

function skill(over: Partial<SkillRefInput> = {}): SkillRefInput {
    return { src: 'bundled', id: 'writing-help', hash: HASH_A, ...over }
}

beforeEach(() => reset())

describe('T45 every refusal reason', () => {
    test('restoring and read-only refuse every mutator and leave the record alone', () => {
        reset({ v: 1, enabledSkills: [{ src: 'bundled', id: 'x', hash: HASH_A, at: 1 }], denyTools: ['a'] })
        const before = JSON.stringify(plain())
        for (const [flag, expected] of [['restoring', 'restoring'], ['readOnly', 'read-only']] as const) {
            box[flag] = true
            expect(reason(enableSkill('w', skill()))).toBe(expected)
            expect(reason(removeSkill('w', 0, plain()))).toBe(expected)
            expect(reason(acceptSkillUpdate('w', 'bundled', 'x'))).toBe(expected)
            expect(reason(setWorkspacePresetId('w', 'p'))).toBe(expected)
            expect(reason(addDenyEntry('w', 'tools', 'b'))).toBe(expected)
            expect(reason(removeDenyEntry('w', 'tools', 0, 'a'))).toBe(expected)
            box[flag] = false
        }
        expect(JSON.stringify(plain())).toBe(before)
    })

    test('an unknown workspace and an unreadable config refuse; the unreadable config stays byte-equal', () => {
        expect(reason(addDenyEntry('nope', 'tools', 'a'))).toBe('no-workspace')
        for (const config of [{ v: 2, denyTools: ['a'], zz: [1] }, { v: 1, denyTools: 'x' }, 'text', null, []]) {
            reset(config)
            const before = JSON.stringify(plain())
            expect(reason(addDenyEntry('w', 'tools', 'b'))).toBe('config-unreadable')
            expect(reason(addDenyEntry('w', 'paths', 'b'))).toBe('config-unreadable')
            expect(reason(removeDenyEntry('w', 'tools', 0, 'a'))).toBe('config-unreadable')
            expect(reason(enableSkill('w', skill()))).toBe('config-unreadable')
            expect(reason(setWorkspacePresetId('w', 'p'))).toBe('config-unreadable')
            expect(reason(removeSkill('w', 0, {}))).toBe('config-unreadable')
            expect(reason(acceptSkillUpdate('w', 'bundled', 'x'))).toBe('config-unreadable')
            expect(JSON.stringify(plain())).toBe(before)
        }
    })

    test('a path entry that differs only by Greek sigma case is a duplicate', () => {
        expect(reason(addDenyEntry('w', 'paths', 'ασ'))).toBe('ok')
        expect(reason(addDenyEntry('w', 'paths', 'ΑΣ'))).toBe('duplicate')
        expect(configOf()?.denyPaths).toEqual(['ασ'])
    })

    test('bad-entry, duplicate (case folded), too-many and bad-ref', () => {
        for (const bad of ['', 'a b', 'a\\b', 5 as unknown as string, 'x'.repeat(129)]) {
            expect(reason(addDenyEntry('w', 'tools', bad)), String(bad)).toBe('bad-entry')
        }
        for (const bad of ['/a', './a', 'a/', 'a//b', 'a\\b', 'a?b', '***', 'con', '..', '', 'x'.repeat(257), 'a\ud800']) {
            expect(reason(addDenyEntry('w', 'paths', bad)), JSON.stringify(bad)).toBe('bad-entry')
        }
        expect(configOf()).toBeUndefined()
        expect(reason(addDenyEntry('w', 'tools', 'Read_File'))).toBe('ok')
        expect(reason(addDenyEntry('w', 'tools', 'read_FILE'))).toBe('duplicate')
        expect(reason(addDenyEntry('w', 'paths', 'Secrets'))).toBe('ok')
        expect(reason(addDenyEntry('w', 'paths', 'SECRETS'))).toBe('duplicate')
        reset({ v: 1, denyTools: Array.from({ length: 64 }, (_, i) => `t${i}`) })
        expect(reason(addDenyEntry('w', 'tools', 'extra'))).toBe('too-many')
        reset({ v: 1, denyPaths: Array.from({ length: 64 }, (_, i) => `p${i}`) })
        expect(reason(addDenyEntry('w', 'paths', 'extra'))).toBe('too-many')

        reset()
        for (const bad of [skill({ src: 'zz' as 'user' }), skill({ id: '' }), skill({ id: 'a:b' }), skill({ id: 'x'.repeat(129) }), skill({ hash: 'A'.repeat(64) }), skill({ hash: 'abc' }), skill({ version: 'v'.repeat(41) })]) {
            expect(reason(enableSkill('w', bad)), JSON.stringify(bad)).toBe('bad-ref')
        }
        expect(reason(enableSkill('w', skill({ version: 'v'.repeat(40) })))).toBe('ok')
        expect(reason(enableSkill('w', skill()))).toBe('duplicate')
        expect(reason(enableSkill('w', skill({ src: 'user' })))).toBe('ok')
        expect(reason(setWorkspacePresetId('w', ''))).toBe('bad-entry')
        expect(reason(setWorkspacePresetId('w', 'p'.repeat(201)))).toBe('bad-entry')
        expect(reason(setWorkspacePresetId('w', 'p'.repeat(200)))).toBe('ok')
    })

    test('the 64th reference is accepted and the 65th is refused', () => {
        reset()
        for (let i = 0; i < CONFIG_LIMITS.refs; i++) {
            expect(reason(enableSkill('w', skill({ id: `s${i}` }))), `${i}`).toBe('ok')
        }
        expect(reason(enableSkill('w', skill({ id: 'one-more' })))).toBe('too-many')
    })

    test('config-too-large counts UTF-8 bytes and applies to growing writes only', () => {
        const encoder = new TextEncoder()
        const fits = (pad: number): Obj => ({ v: 1, pad: 'x'.repeat(pad) })
        const head = encoder.encode(JSON.stringify({ v: 1, pad: '', denyTools: ['abc'] })).length
        const exact = CONFIG_LIMITS.configBytes - head
        reset(fits(exact))
        expect(reason(addDenyEntry('w', 'tools', 'abc'))).toBe('ok')
        expect(encoder.encode(JSON.stringify(configOf())).length).toBe(CONFIG_LIMITS.configBytes)
        reset(fits(exact + 1))
        expect(reason(addDenyEntry('w', 'tools', 'abc'))).toBe('config-too-large')
        expect(configOf()).toEqual(fits(exact + 1))
        // Units are fewer than the cap, bytes are not.
        reset({ v: 1, pad: '한'.repeat(22000) })
        expect(reason(addDenyEntry('w', 'tools', 'abc'))).toBe('config-too-large')
        // Already over the cap: shrinking writes stay possible.
        reset({ v: 1, pad: 'x'.repeat(70000), denyTools: ['a', 'b'] })
        expect(reason(removeDenyEntry('w', 'tools', 0, 'a'))).toBe('ok')
        expect((configOf() as { denyTools: string[] }).denyTools).toEqual(['b'])
        expect(reason(addDenyEntry('w', 'tools', 'c'))).toBe('config-too-large')
    })

    test('changed: removal needs the live entry to equal expected, strings by === and others structurally', () => {
        reset({ v: 1, denyTools: ['a', 'b'], denyPaths: ['p', { x: 1 }, 'q'] })
        expect(reason(removeDenyEntry('w', 'tools', 1, 'a'))).toBe('changed')
        expect(reason(removeDenyEntry('w', 'tools', 5, 'a'))).toBe('changed')
        expect(reason(removeDenyEntry('w', 'tools', -1, 'a'))).toBe('changed')
        expect(reason(removeDenyEntry('w', 'tools', 0, 'A'))).toBe('changed')
        expect(reason(removeDenyEntry('w', 'paths', 1, { x: 2 }))).toBe('changed')
        expect(reason(removeDenyEntry('w', 'paths', 1, 'x'))).toBe('changed')
        expect(configOf()).toEqual({ v: 1, denyTools: ['a', 'b'], denyPaths: ['p', { x: 1 }, 'q'] })
        expect(reason(removeDenyEntry('w', 'paths', 1, { x: 1 }))).toBe('ok')
        expect(configOf()).toEqual({ v: 1, denyTools: ['a', 'b'], denyPaths: ['p', 'q'] })
        expect(reason(removeDenyEntry('w', 'tools', 0, 'a'))).toBe('ok')
        expect(reason(removeDenyEntry('w', 'paths', 0, 'p'))).toBe('ok')
        expect(configOf()).toEqual({ v: 1, denyTools: ['b'], denyPaths: ['q'] })
        // The list moved under the caller: the old index no longer names the old entry.
        expect(reason(removeDenyEntry('w', 'tools', 0, 'a'))).toBe('changed')
    })

    test('an NFD entry is stored in NFC form and matches its NFC duplicate', () => {
        expect(reason(addDenyEntry('w', 'paths', 'café'))).toBe('ok')
        expect((configOf() as { denyPaths: string[] }).denyPaths).toEqual(['café'])
        expect(reason(addDenyEntry('w', 'paths', 'café'))).toBe('duplicate')
    })

    test('remove and accept update refuse what is not there', () => {
        reset({ v: 1, enabledSkills: [{ src: 'bundled', id: 'x', hash: HASH_A, at: 1 }] })
        expect(reason(removeSkill('w', 3, {}))).toBe('changed')
        expect(reason(removeSkill('w', 0, { src: 'bundled', id: 'y', hash: HASH_A, at: 1 }))).toBe('changed')
        expect(reason(acceptSkillUpdate('w', 'bundled', 'nope'))).toBe('not-found')
        expect(reason(acceptSkillUpdate('w', 'bundled', 'x'))).toBe('not-updated')
        expect(reason(acceptSkillUpdate('w', 'user', 'x'))).toBe('not-found')
    })

    test('accepting a user skill update resolves against the live utilityLibrary and rewrites the hash and version', () => {
        reset({ v: 1, enabledSkills: [{ src: 'user', id: 'u1', hash: HASH_A, version: '1', at: 3 }] })
        const record = (hash: string, version: string): LibraryRecord => ({
            v: 1, id: 'u1', kind: 'skill', name: 'my-skill', description: 'd', version, hash, bytes: 1, files: 1, importedAt: 1,
            source: { type: 'zip', name: 'a.zip' }, asset: `assets/sk-${'c'.repeat(64)}.risuskill`,
        })
        // No library on the page: the reference is missing, nothing to accept.
        expect(reason(acceptSkillUpdate('w', 'user', 'u1'))).toBe('not-updated')
        db().utilityLibrary = [record(HASH_A, '1')]
        expect(reason(acceptSkillUpdate('w', 'user', 'u1'))).toBe('not-updated')
        // The list is replaced after the reference was shown: the next accept reads the new list, not an older one.
        db().utilityLibrary = [record(HASH_B, '2')]
        expect(reason(acceptSkillUpdate('w', 'user', 'u1'))).toBe('ok')
        expect((configOf() as { enabledSkills: Obj[] }).enabledSkills[0]).toEqual({ src: 'user', id: 'u1', hash: HASH_B, version: '2', at: 3 })
    })
})

describe('T45 unknown keys and entries are kept byte-equal and v never moves', () => {
    const entry = { src: 'zz', id: 'q', future: [1] }
    const base = (): Obj => ({
        v: 1, zz: { deep: [1, { a: 2 }] }, enabledMcp: [{ id: 'm' }], hooks: [1], folder: { path: 'x' },
        enabledSkills: [entry, { src: 'bundled', id: 'keep', hash: HASH_A, at: 7, extra: true }],
        denyTools: [{ x: 1 }, 'future-class'], denyPaths: [5, 'ok'], instructions: { agentsMd: false, extra: 1 },
    })

    test('every mutator preserves what it does not own', () => {
        reset(base())
        expect(reason(addDenyEntry('w', 'tools', 'new-tool'))).toBe('ok')
        expect(reason(addDenyEntry('w', 'paths', 'new/path'))).toBe('ok')
        expect(reason(enableSkill('w', skill({ id: 'added', version: '1' }), 99))).toBe('ok')
        expect(reason(setWorkspacePresetId('w', 'preset'))).toBe('ok')
        expect(reason(removeDenyEntry('w', 'tools', 2, 'new-tool'))).toBe('ok')
        expect(reason(removeSkill('w', 2, { src: 'bundled', id: 'added', hash: HASH_A, version: '1', at: 99 }))).toBe('ok')
        const expected = { ...base(), presetId: 'preset', denyPaths: [5, 'ok', 'new/path'] }
        expect(configOf()).toEqual(expected)
        for (const key of ['zz', 'enabledMcp', 'hooks', 'folder', 'instructions']) {
            expect(JSON.stringify((configOf() as Obj)[key])).toBe(JSON.stringify(base()[key]))
        }
        expect(JSON.stringify((configOf() as { enabledSkills: unknown[] }).enabledSkills[0])).toBe(JSON.stringify(entry))
        expect(configOf()?.v).toBe(1)
        expect(reason(setWorkspacePresetId('w', null))).toBe('ok')
        expect(Object.hasOwn(configOf() as Obj, 'presetId')).toBe(false)
    })

    test('an absent config is created with v 1 only by a successful write; a refusal writes nothing', () => {
        reset()
        expect(reason(addDenyEntry('w', 'tools', 'bad entry'))).toBe('bad-entry')
        expect(Object.hasOwn(plain(), 'config')).toBe(false)
        expect(reason(addDenyEntry('w', 'tools', 'good'))).toBe('ok')
        expect(configOf()).toEqual({ v: 1, denyTools: ['good'] })
    })

    test('workspace fields beside config are untouched', () => {
        reset(undefined, { futureWs: { n: 1 } })
        addDenyEntry('w', 'tools', 'good')
        expect(plain()).toMatchObject({ id: 'w', name: 'W', createdAt: 1, files: [], futureWs: { n: 1 } })
    })
})

describe('T10 the MCP enable, remove and accept mutators', () => {
    const SERVER_ID = WRITER_SHAPED.id
    const mcpRef = (over: Record<string, unknown> = {}): Obj => ({ id: SERVER_ID, hash: defHash(WRITER_SHAPED), at: 5, ...over })

    function seed(config?: unknown, servers: unknown[] = [cloned(WRITER_SHAPED)]): void {
        reset(config)
        db().utilityMcpServers = servers as Database['utilityMcpServers']
    }

    test('enable writes the live record hash into a new config object and keeps every other key', () => {
        seed({ v: 1, zz: [1], hooks: [2], folder: { p: 'x' }, enabledSkills: [{ src: 'bundled', id: 'k', hash: HASH_A, at: 1 }] })
        const before = db().utilityWorkspaces?.[0].config
        expect(reason(enableMcpServer('w', SERVER_ID, 9))).toBe('ok')
        expect(db().utilityWorkspaces?.[0].config).not.toBe(before)
        expect(configOf()).toEqual({
            v: 1, zz: [1], hooks: [2], folder: { p: 'x' }, enabledSkills: [{ src: 'bundled', id: 'k', hash: HASH_A, at: 1 }],
            enabledMcp: [{ id: SERVER_ID, hash: defHash(WRITER_SHAPED), at: 9 }],
        })
        expect(getWorkspacePolicyView('w').enabled.mcp).toBe(true)
    })

    test('restoring and read-only refuse every MCP mutator and leave the record alone', () => {
        seed({ v: 1, enabledMcp: [mcpRef()] })
        const before = JSON.stringify(plain())
        for (const [flag, expected] of [['restoring', 'restoring'], ['readOnly', 'read-only']] as const) {
            box[flag] = true
            expect(reason(enableMcpServer('w', SERVER_ID))).toBe(expected)
            expect(reason(removeMcpServer('w', 0, mcpRef()))).toBe(expected)
            expect(reason(acceptMcpChange('w', SERVER_ID))).toBe(expected)
            box[flag] = false
        }
        expect(JSON.stringify(plain())).toBe(before)
    })

    test('an unreadable config refuses every MCP mutator and stays byte-equal', () => {
        for (const config of [{ v: 2, enabledMcp: [mcpRef()] }, { v: 1, enabledMcp: 'x' }, 'text', null, []]) {
            seed(config)
            const before = JSON.stringify(plain())
            expect(reason(enableMcpServer('w', SERVER_ID))).toBe('config-unreadable')
            expect(reason(removeMcpServer('w', 0, mcpRef()))).toBe('config-unreadable')
            expect(reason(acceptMcpChange('w', SERVER_ID))).toBe('config-unreadable')
            expect(JSON.stringify(plain())).toBe(before)
        }
        expect(reason(enableMcpServer('nope', SERVER_ID))).toBe('no-workspace')
    })

    test('enable refuses a non-array container, an absent id, an unreadable or duplicated record, a duplicate and the 65th reference', () => {
        seed(undefined, [])
        db().utilityMcpServers = { v: 9 } as unknown as Database['utilityMcpServers']
        expect(reason(enableMcpServer('w', SERVER_ID))).toBe('list-unreadable')
        seed()
        expect(reason(enableMcpServer('w', 'absent'))).toBe('not-found')
        expect(reason(enableMcpServer('w', 'a:b'))).toBe('not-found')
        seed(undefined, [{ ...cloned(WRITER_SHAPED), v: 2 }])
        expect(reason(enableMcpServer('w', SERVER_ID))).toBe('unreadable-entry')
        seed(undefined, [cloned(WRITER_SHAPED), { ...cloned(WRITER_SHAPED), v: 2 }])
        expect(reason(enableMcpServer('w', SERVER_ID))).toBe('unreadable-entry')
        seed(undefined, [{ ...cloned(WRITER_SHAPED), http: { url: 'http://public.example/mcp' } }])
        expect(reason(enableMcpServer('w', SERVER_ID))).toBe('not-admitted')
        expect(configOf()).toBeUndefined()
        seed()
        expect(reason(enableMcpServer('w', SERVER_ID))).toBe('ok')
        expect(reason(enableMcpServer('w', SERVER_ID))).toBe('duplicate')
        seed({ v: 1, enabledMcp: Array.from({ length: CONFIG_LIMITS.refs }, (_, i) => mcpRef({ id: `s${i}` })) })
        expect(reason(enableMcpServer('w', SERVER_ID))).toBe('too-many')
    })

    test('remove needs the live entry to equal expected', () => {
        seed({ v: 1, enabledMcp: [mcpRef(), mcpRef({ id: 'other' })], zz: 1 })
        expect(reason(removeMcpServer('w', 1, mcpRef()))).toBe('changed')
        expect(reason(removeMcpServer('w', 5, mcpRef()))).toBe('changed')
        expect(reason(removeMcpServer('w', -1, mcpRef()))).toBe('changed')
        expect(configOf()?.enabledMcp).toHaveLength(2)
        expect(reason(removeMcpServer('w', 0, mcpRef()))).toBe('ok')
        expect(configOf()).toEqual({ v: 1, enabledMcp: [mcpRef({ id: 'other' })], zz: 1 })
        expect(reason(removeMcpServer('w', 0, mcpRef()))).toBe('changed')
    })

    test('T10 a removed reference bumps only that workspace\'s stamp of that server; a refused removal and every other mutator bump nothing', () => {
        seed({ v: 1, enabledMcp: [mcpRef(), mcpRef({ id: 'other' })] })
        const before = readServerStamp(SERVER_ID, 'w')
        const otherWorkspace = readServerStamp(SERVER_ID, 'elsewhere')
        const otherServer = readServerStamp('other', 'w')

        expect(reason(removeMcpServer('w', 1, mcpRef()))).toBe('changed')
        expect(readServerStamp(SERVER_ID, 'w')).toEqual(before)

        expect(reason(removeMcpServer('w', 0, mcpRef()))).toBe('ok')
        const after = readServerStamp(SERVER_ID, 'w')
        expect(after.wsEpoch).toBe(before.wsEpoch + 1)
        expect(after.epoch).toBe(before.epoch)
        expect(readServerStamp(SERVER_ID, 'elsewhere')).toEqual(otherWorkspace)
        expect(readServerStamp('other', 'w')).toEqual(otherServer)

        const settled = readServerStamp(SERVER_ID, 'w')
        expect(reason(enableMcpServer('w', SERVER_ID, 9))).toBe('ok')
        expect(reason(acceptMcpChange('w', SERVER_ID))).toBe('not-updated')
        expect(readServerStamp(SERVER_ID, 'w')).toEqual(settled)
    })

    test('accept passes only on changed, resolves the live list and keeps the reference keys', () => {
        seed({ v: 1, enabledMcp: [mcpRef({ extra: [1] })] })
        expect(reason(acceptMcpChange('w', SERVER_ID))).toBe('not-updated')
        expect(reason(acceptMcpChange('w', 'gone'))).toBe('not-found')
        const edited = { ...cloned(WRITER_SHAPED), rev: 'ffffffffffffffffffffffffffffffff' }
        db().utilityMcpServers = [edited]
        expect(reason(acceptMcpChange('w', SERVER_ID))).toBe('ok')
        expect(configOf()?.enabledMcp).toEqual([{ id: SERVER_ID, hash: defHash(edited), at: 5, extra: [1] }])
        // The list is replaced after the reference was shown: the next accept reads the new list.
        db().utilityMcpServers = [{ ...edited, rev: '11111111111111111111111111111111' }]
        expect(reason(acceptMcpChange('w', SERVER_ID))).toBe('ok')
        expect((configOf()?.enabledMcp as Obj[])[0].hash).toBe(defHash({ ...edited, rev: '11111111111111111111111111111111' }))
    })

    test('accept refuses an unreadable container or record and an inadmissible URL, writing nothing', () => {
        seed({ v: 1, enabledMcp: [mcpRef()] })
        const before = JSON.stringify(plain())
        db().utilityMcpServers = { v: 9 } as unknown as Database['utilityMcpServers']
        expect(reason(acceptMcpChange('w', SERVER_ID))).toBe('list-unreadable')
        db().utilityMcpServers = [{ ...cloned(WRITER_SHAPED), v: 2 }] as unknown as Database['utilityMcpServers']
        expect(reason(acceptMcpChange('w', SERVER_ID))).toBe('unreadable-entry')
        db().utilityMcpServers = [{ ...cloned(WRITER_SHAPED), http: { url: 'http://public.example/mcp' } }]
        expect(reason(acceptMcpChange('w', SERVER_ID))).toBe('not-admitted')
        expect(JSON.stringify(plain())).toBe(before)
    })
})

describe('T47 an unknown tool name in a restored list', () => {
    test('is kept, counted toward 64, present after add and save, and still denies by name', () => {
        const restored = ['future-class', ...Array.from({ length: 62 }, (_, i) => `t${i}`)]
        reset({ v: 1, denyTools: restored })
        expect(reason(addDenyEntry('w', 'tools', 'one-more'))).toBe('ok')
        expect(reason(addDenyEntry('w', 'tools', 'over'))).toBe('too-many')
        const list = (configOf() as { denyTools: string[] }).denyTools
        expect(list).toHaveLength(64)
        expect(list[0]).toBe('future-class')
        const view = getWorkspacePolicyView('w')
        expect(view.denyTools).toContain('future-class')
        expect(view.denyAllTools).toBe(false)
        const snapshot = $state.snapshot(db().utilityWorkspaces) as unknown as Obj[]
        const tree = encodeWith(asDatabase({ ...(buildSmall(1) as unknown as Obj), utilityWorkspaces: snapshot }))
        const bytes = new Map<string, Uint8Array>()
        for (const unit of tree.units) {
            if (unit.reused === false) {
                bytes.set(unit.key, unit.bytes)
            }
        }
        const back = assembleDatabase((tree as EncodedTree).manifest, { get: key => bytes.get(key) }) as unknown as { utilityWorkspaces: UtilityWorkspace[] }
        expect(back.utilityWorkspaces[0].config?.denyTools).toEqual(list)
        expect(back.utilityWorkspaces[0].config?.denyTools?.[0]).toBe('future-class')
    })
})

describe('the live view follows the mutators', () => {
    test('a deny path added through the mutator is matched by the view read from the live list', () => {
        expect(denyPathMatches(getWorkspacePolicyView('w'), 'secrets/a.txt')).toBe(false)
        addDenyEntry('w', 'paths', 'secrets')
        expect(denyPathMatches(getWorkspacePolicyView('w'), 'secrets/a.txt')).toBe(true)
    })
})

describe('T5 the save sees every config mutation', () => {
    let cleanup: (() => void) | undefined
    const markChanged = vi.fn()

    function register(config?: unknown): void {
        reset(config)
        db().botPresets = []
        db().modules = []
        db().loadouts = []
        db().plugins = []
        db().pluginCustomStorage = {}
        db().characters = []
        selectedCharID.set(0)
        const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        resetTopLevelChangesForTests()
        markChanged.mockClear()
    }

    afterEach(() => {
        cleanup?.()
        cleanup = undefined
        selectedCharID.set(-1)
        resetTopLevelChangesForTests()
    })

    function changesAfter(operation: () => void): number {
        const before = topLevelChangeCount()
        operation()
        flushSync()
        return topLevelChangeCount() - before
    }

    test('enable, accept update, remove, preset and both deny edits each mark a settings-level change on the live record', () => {
        register()
        box.bundled = [{ name: 'writing-help', description: 'd', version: '1', hash: HASH_A, body: 'b', audience: ['workspace'] }]
        expect(changesAfter(() => { enableSkill('w', skill(), 5) })).toBeGreaterThan(0)
        box.bundled = [{ name: 'writing-help', description: 'd', version: '2', hash: HASH_B, body: 'b', audience: ['workspace'] }]
        const before = configOf()
        expect(changesAfter(() => { expect(reason(acceptSkillUpdate('w', 'bundled', 'writing-help'))).toBe('ok') })).toBeGreaterThan(0)
        expect(before).not.toEqual(configOf())
        const refs = (configOf() as { enabledSkills: Obj[] }).enabledSkills
        expect(refs[0]).toEqual({ src: 'bundled', id: 'writing-help', hash: HASH_B, version: '2', at: 5 })
        expect(changesAfter(() => { setWorkspacePresetId('w', 'p1') })).toBeGreaterThan(0)
        expect(changesAfter(() => { addDenyEntry('w', 'tools', 'read_file') })).toBeGreaterThan(0)
        expect(changesAfter(() => { addDenyEntry('w', 'paths', 'secrets') })).toBeGreaterThan(0)
        expect(changesAfter(() => { removeDenyEntry('w', 'tools', 0, 'read_file') })).toBeGreaterThan(0)
        expect(changesAfter(() => { removeDenyEntry('w', 'paths', 0, 'secrets') })).toBeGreaterThan(0)
        expect(changesAfter(() => { removeSkill('w', 0, refs[0]) })).toBeGreaterThan(0)
        expect(markChanged).toHaveBeenCalledWith(true)
        expect(configOf()).toEqual({ v: 1, enabledSkills: [], presetId: 'p1', denyTools: [], denyPaths: [] })
    })

    test('the live record holds the new config, not a detached copy', () => {
        register()
        const before = db().utilityWorkspaces?.[0].config
        addDenyEntry('w', 'tools', 'live')
        expect(db().utilityWorkspaces?.[0].config).not.toBe(before)
        expect(db().utilityWorkspaces?.[0].config?.denyTools).toEqual(['live'])
    })

    test('clearing a preset that is not set writes nothing', () => {
        register()
        expect(changesAfter(() => { expect(setWorkspacePresetId('w', null)).toEqual({ ok: true }) })).toBe(0)
        expect(Object.hasOwn(plain(), 'config')).toBe(false)
        register({ v: 1, denyTools: ['a'] })
        const before = db().utilityWorkspaces?.[0].config
        expect(changesAfter(() => { expect(setWorkspacePresetId('w', null)).toEqual({ ok: true }) })).toBe(0)
        expect(db().utilityWorkspaces?.[0].config).toBe(before)
    })

    test('a refused write marks nothing', () => {
        register({ v: 2, zz: 1 })
        expect(changesAfter(() => { addDenyEntry('w', 'tools', 'a') })).toBe(0)
        expect(changesAfter(() => { setWorkspacePresetId('w', 'p') })).toBe(0)
        register()
        expect(changesAfter(() => { addDenyEntry('w', 'tools', 'bad entry') })).toBe(0)
        box.restoring = true
        expect(changesAfter(() => { addDenyEntry('w', 'tools', 'a') })).toBe(0)
        box.restoring = false
        box.readOnly = true
        expect(changesAfter(() => { addDenyEntry('w', 'tools', 'a') })).toBe(0)
    })
})

describe('K9 guard: the T4 writers keep a hooks block verbatim', () => {
    // Passes before and after the hook code exists: this file imports no hook export. The block is shaped like the hook
    // mutators write it, with an unknown block key and a rule a later build wrote.
    const block = (): Obj => ({
        v: 1,
        futureBlock: { k: [1, { deep: true }] },
        rules: [
            { id: 'abcd1234', label: 'No writes', on: 'before-tool-call', do: 'deny', when: { tools: ['write_file'] }, at: 1 },
            { id: 'newer001', label: 'Later', on: 'before-compaction', do: 'deny', futureKey: [1], at: 2 },
        ],
    })

    test('enableSkill, addDenyEntry, setWorkspacePresetId and enableMcpServer leave hooks strictly equal', () => {
        reset({ v: 1, hooks: block() })
        db().utilityMcpServers = [cloned(WRITER_SHAPED)] as Database['utilityMcpServers']
        expect(reason(enableSkill('w', skill(), 5))).toBe('ok')
        expect(configOf()?.hooks).toStrictEqual(block())
        expect(reason(addDenyEntry('w', 'tools', 'new-tool'))).toBe('ok')
        expect(configOf()?.hooks).toStrictEqual(block())
        expect(reason(setWorkspacePresetId('w', 'preset'))).toBe('ok')
        expect(configOf()?.hooks).toStrictEqual(block())
        expect(reason(enableMcpServer('w', WRITER_SHAPED.id, 9))).toBe('ok')
        expect(configOf()?.hooks).toStrictEqual(block())
        expect(configOf()?.v).toBe(1)
    })
})

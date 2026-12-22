// @vitest-environment jsdom
/**
 * A store2 save pass reads `utilityConversations` before its yields and the config root (where `irisHistoryImports` lives)
 * after them, so two writes made together can be split by one committed tree. These rows drive the real `encodeScoped` with
 * the import's and the removal's writes landing inside a pass yield, and assemble the committed tree the way a reload would:
 * the import writes one unit (the conversation), and a removal writes the conversation list and the map in one stretch, so
 * no tree holds a map entry for a key whose conversation it lacks unless the person removed it, and none loses both.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ notice: vi.fn() }))
const forage = vi.hoisted(() => ({
    values: new Map<string, unknown>(),
    calls: [] as string[],
    held: null as Promise<void> | null,
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: async (key: string) => {
                forage.calls.push(`getItem:${key}`)
                await forage.held
                return forage.values.has(key) ? structuredClone(forage.values.get(key)) : null
            },
            setItem: async (key: string, value: unknown) => { forage.values.set(key, structuredClone(value)) },
            keys: async () => [...forage.values.keys()],
        }),
    },
}))
vi.mock('../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../alertPrompts', () => ({ queueNotice: h.notice }))
vi.mock('../../process/utility/utilityAvailable', () => ({ utilityAvailable: () => true }))
vi.mock('../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../storage/store2/saveLoop', () => ({ isSaveLoopStopped: () => false, isSaveLoopParked: () => false }))

import { BUILTIN_IRIS_ID } from '../../process/utility/assistants/builtinIris'
import { importedKeyOf, readImportedFrom, type Conversation } from '../../process/utility/conversations/conversationModel'
import { createConversation, deleteConversation, newConversationRecord, readableConversations, resetConversationWriter } from '../../process/utility/conversations/conversationStore'
import type { Database } from '../../storage/database.svelte'
import { assembleDatabase, encodeScoped, previousFrom, type EncodedTree, type EncodeOptions } from '../../storage/store2/codec'
import { buildSmall, encodeWith, fakeLists, seededEnv, storeOf } from '../../storage/tests/store2/codecFixtures'
import { DBState } from '../../stores.svelte'
import { IRIS_GENERAL_KEY, saveIrisLines } from '../irisDialogue'
import { irisImportAtBoot, setIrisImportSwitchForTests, type IrisImportResult } from '../irisImport'

const NOW = 1_700_000_000_000

type Live = Record<string, unknown>
const live = () => DBState.db as unknown as Live

interface Assembled {
    utilityConversations?: Array<{ id?: string, record?: Record<string, unknown> }>
    irisHistoryImports?: Record<string, unknown>
}

function assembledOf(first: EncodedTree, tree: EncodedTree): Assembled {
    return assembleDatabase(tree.manifest, storeOf(first, tree)) as unknown as Assembled
}

function namedKeys(assembled: Assembled): string[] {
    return (assembled.utilityConversations ?? [])
        .map((conversation) => importedKeyOf(readImportedFrom(conversation.record as Conversation['record'])))
        .filter((key): key is string => key !== null)
}

function startFrom(db: Database): { first: EncodedTree, options: () => EncodeOptions } {
    const first = encodeWith(db)
    return { first, options: () => ({ env: seededEnv(2), lists: fakeLists, seq: 2, createdAt: NOW, previous: previousFrom(first) }) }
}

beforeEach(() => {
    h.notice.mockReset()
    forage.values.clear()
    forage.calls.length = 0
    forage.held = null
    resetConversationWriter()
    const db = buildSmall(3) as unknown as Live
    db.utilityAssistants = [{ v: 1, id: BUILTIN_IRIS_ID, presetId: 'preset-1' }]
    DBState.db = db as never
    setIrisImportSwitchForTests(true)
})

describe('T24: an import that lands inside a pass yield never commits a marker without its conversation', () => {
    test('the first tree holds no map entry for a missing conversation, the live db holds the conversation, and the next tree holds it', async () => {
        await saveIrisLines(IRIS_GENERAL_KEY, [{ speaker: 'You', text: 'hello' }, { speaker: 'Iris', text: 'hi' }])
        let release: () => void = () => undefined
        forage.held = new Promise<void>((resolve) => { release = resolve })
        const pass = irisImportAtBoot()
        await vi.waitFor(() => expect(forage.calls).toContain(`getItem:${IRIS_GENERAL_KEY}`))
        const { first, options } = startFrom(DBState.db as unknown as Database)

        let outcome: IrisImportResult | null = null
        let yields = 0
        const tree = await encodeScoped(DBState.db as unknown as Database, options(), {
            modules: false,
            characters: 'all',
            yield: async () => {
                yields++
                if (outcome === null) {
                    release()
                    outcome = await pass
                }
            },
        })

        expect(yields).toBeGreaterThan(0)
        expect(outcome).toMatchObject({ kind: 'done', imported: 1 })
        const torn = assembledOf(first, tree)
        for (const key of Object.keys(torn.irisHistoryImports ?? {})) {
            expect(namedKeys(torn)).toContain(key)
        }
        expect(torn.utilityConversations ?? []).toHaveLength(0)
        expect(readableConversations()).toHaveLength(1)
        expect(Object.hasOwn(live(), 'irisHistoryImports')).toBe(false)

        const second = await encodeScoped(DBState.db as unknown as Database, { ...options(), previous: previousFrom(tree) }, { modules: false, characters: 'all', yield: async () => undefined })
        const later = assembleDatabase(second.manifest, storeOf(first, tree, second)) as unknown as Assembled
        expect(namedKeys(later)).toEqual([IRIS_GENERAL_KEY])
        expect(Object.keys(later.irisHistoryImports ?? {})).toEqual([])
    })
})

describe('T25g: a removal that lands inside a pass yield commits the conversation with its marker, never the marker alone', () => {
    test('the first tree holds the conversation and the marker; the next holds the marker without the conversation', async () => {
        const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: 'Iris history', at: NOW, assistantId: BUILTIN_IRIS_ID, importedFrom: IRIS_GENERAL_KEY })
        expect(createConversation({ id: 'imp', record, turns: [{ id: 't1', role: 'user', content: 'hello', at: NOW }] }).ok).toBe(true)
        const { first, options } = startFrom(DBState.db as unknown as Database)

        let removed = false
        const tree = await encodeScoped(DBState.db as unknown as Database, options(), {
            modules: false,
            characters: 'all',
            yield: async () => {
                if (!removed) {
                    removed = true
                    expect(deleteConversation('imp')).toBe(true)
                }
            },
        })

        expect(removed).toBe(true)
        const between = assembledOf(first, tree)
        expect(namedKeys(between)).toEqual([IRIS_GENERAL_KEY])
        expect(Object.keys(between.irisHistoryImports ?? {})).toEqual([IRIS_GENERAL_KEY])
        expect(readableConversations()).toHaveLength(0)

        const second = await encodeScoped(DBState.db as unknown as Database, { ...options(), previous: previousFrom(tree) }, { modules: false, characters: 'all', yield: async () => undefined })
        const later = assembleDatabase(second.manifest, storeOf(first, tree, second)) as unknown as Assembled
        expect(namedKeys(later)).toEqual([])
        expect(Object.keys(later.irisHistoryImports ?? {})).toEqual([IRIS_GENERAL_KEY])
    })
})

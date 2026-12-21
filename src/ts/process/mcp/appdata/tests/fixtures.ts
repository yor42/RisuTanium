/**
 * Synthetic fixtures of the app-data pure layer: characters shaped like the application's, cold stubs built by the
 * stub producer's fixture (type kept, no licence, as real stubs), and an admitted source made the only way it can be.
 */
import type { Chat, character } from '../../../../storage/database.svelte'
import { buildColdStub } from '../../../tests/coldStubFixture'
import type { ColdCopyOutcome } from '../../../coldCharacterRestore'
import { admitItem, loadAdmitted, type AdmittedCharacterSource, type AppDataPart, type Slot } from '../appDataAdmit'

export const CONNECTION_KEY = 'sk-conn-0123456789abcdefKEY1'
export const PRESET_KEY = 'sk-preset-0123456789abcdefKEY2'
export const TTS_KEY = 'sk-tts-0123456789abcdefKEY3'
export const PEM_BODY = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7'
export const PEM_BEGIN = '-----BEGIN PRIVATE KEY-----'

let counter = 0

export function makeChat(texts: readonly string[] = ['hello']): Chat {
    return {
        message: texts.map((data, at) => ({ role: at % 2 === 0 ? 'char' as const : 'user' as const, data })),
        note: '',
        name: 'chat',
        localLore: [],
        id: `chat-${counter++}`,
    }
}

export function makeCharacter(over: Partial<character> = {}): character {
    const id = `cha-${counter++}`
    const base: character = {
        type: 'character',
        name: `Name ${id}`,
        firstMessage: 'first',
        desc: 'a description',
        notes: '',
        chats: [makeChat()],
        chatFolders: [],
        chatPage: 0,
        viewScreen: 'none',
        bias: [],
        emotionImages: [],
        globalLore: [],
        chaId: id,
        sdData: [],
        customscript: [],
        triggerscript: [],
        utilityBot: false,
        exampleMessage: 'example',
        creatorNotes: 'notes',
        systemPrompt: 'system',
        postHistoryInstructions: 'post',
        alternateGreetings: [],
        tags: ['tag1', 'tag2'],
        creator: 'someone',
        characterVersion: '1',
        personality: 'kind',
        scenario: 'a place',
        firstMsgIndex: -1,
        replaceGlobalNote: '',
        additionalText: '',
    }
    return { ...base, ...over }
}

export function makeDb(over: object = {}): object {
    return {
        connections: [{ key: CONNECTION_KEY }],
        botPresets: [{ name: 'preset', openAIKey: PRESET_KEY }],
        ...over,
    }
}

/** A stub standing for `source`, as the archive writer builds it: no licence, no content. */
export function stubOf(source: character, unitKey = `unit-${source.chaId}`): character {
    return buildColdStub(source, unitKey, [])
}

/** A cold reader that returns a copy of the full character for each stub's unit, and records its reads. */
export function coldReader(full: readonly character[]): { read: (stub: Slot) => Promise<ColdCopyOutcome>, reads: string[] } {
    const reads: string[] = []
    return {
        reads,
        read: async (stub) => {
            reads.push(stub.chaId)
            const found = full.find((candidate) => candidate.chaId === stub.chaId)
            return found ? { status: 'ok', character: structuredClone(found) } : { status: 'missing' }
        },
    }
}

/** The admitted source of `owner` for `part`, through both admission phases. */
export async function admittedSourceOf(
    owner: character,
    part: AppDataPart = 'info',
    db: object = makeDb(),
    readCold?: (stub: Slot) => Promise<ColdCopyOutcome>,
): Promise<AdmittedCharacterSource> {
    const item = admitItem(owner, [owner], new Set([owner.chaId]))
    if (!item) {
        throw new Error('fixture character is not admissible')
    }
    const loaded = await loadAdmitted(item, part, { db, readCold })
    if (loaded.status !== 'ok') {
        throw new Error(`fixture load gave ${loaded.status}`)
    }
    return loaded.source
}

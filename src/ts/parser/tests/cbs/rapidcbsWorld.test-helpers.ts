// Shared fixture for the tests that run the RapidCBS path through the real JS parser.
//
// A test file keeps its own `vi.mock` calls (they are hoisted per file) and points each factory at `worldModules`, so
// the database and the stores every module reads are the one `world` below. `wasmBytes` is the pinned engine for the
// tests that run the real wasm.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { writable } from 'svelte/store'

export type WorldChat = {
    id: string
    bindedPersona?: string
    fmIndex: number
    note: string
    message: { role: string; data: string; time?: number; saying?: string }[]
    scriptstate: Record<string, string>
}

export type WorldChar = {
    type: 'character'
    chaId: string
    name: string
    desc: string
    personality: string
    scenario: string
    exampleMessage: string
    firstMessage: string
    alternateGreetings: string[]
    chatPage: number
    chats: WorldChat[]
    defaultVariables: string
    customscript: never[]
}

function makeChat(id = 'chat1'): WorldChat {
    return {
        id,
        fmIndex: -1,
        note: '',
        message: [
            { role: 'user', data: 'hello there' },
            { role: 'char', data: 'general kenobi' },
        ],
        scriptstate: {},
    }
}

function makeChar(chaId = 'c1', name = 'Chara'): WorldChar {
    return {
        type: 'character',
        chaId,
        name,
        desc: 'D:{{user}}',
        personality: 'P',
        scenario: 'S',
        exampleMessage: 'E',
        firstMessage: 'Hello',
        alternateGreetings: [],
        chatPage: 0,
        chats: [makeChat(chaId === 'c1' ? 'chat1' : `chat-${chaId}`)],
        defaultVariables: '',
        customscript: [],
    }
}

export type WorldGroup = {
    type: 'group'
    chaId: string
    name: string
    chatPage: number
    chats: WorldChat[]
    characters: string[]
    defaultVariables: string
}

function makeGroup(): WorldGroup {
    return { type: 'group', chaId: 'g1', name: 'Grp', chatPage: 0, chats: [makeChat('chat-g1')], characters: ['c1', 'c2'], defaultVariables: '' }
}

const char = makeChar()
const other = makeChar('c2', 'Other')
const group = makeGroup()

// One shared, mutable world; `resetWorld` restores the defaults between cases.
export const world = {
    db: {
        username: 'Alice',
        characters: [char, other, group] as (WorldChar | WorldGroup)[],
        personas: [{ id: 'p1', name: 'Pers1', personaPrompt: 'PP1', icon: '', note: '' }] as { id: string; name: string; personaPrompt: string; icon: string; note: string }[],
        selectedPersona: -1,
        globalChatVariables: {} as Record<string, string>,
        templateDefaultVariables: '',
        mainPrompt: 'MAIN',
        jailbreak: 'JB',
        globalNote: 'GN',
        jailbreakToggle: false,
        promptTemplate: undefined as undefined,
    },
    char,
    other,
    group,
}

export function resetWorld(): void {
    Object.assign(world.char, makeChar())
    Object.assign(world.other, makeChar('c2', 'Other'))
    Object.assign(world.group, makeGroup())
    world.db.characters = [world.char, world.other, world.group]
    world.db.username = 'Alice'
    world.db.globalChatVariables = {}
    world.db.templateDefaultVariables = ''
}

// The module factories every test file passes to `vi.mock`.
export const worldModules = {
    database: () => ({
        appVer: '1234.5.67',
        getCurrentCharacter: () => world.db.characters[0],
        getCurrentChat: () => world.db.characters[0].chats[0],
        getDatabase: () => world.db,
        defaultSdDataFunc: () => ({}),
    }),
    globalApi: () => ({
        aiWatermarkingLawApplies: () => false,
        getFileSrc: () => Promise.resolve(''),
        readImage: () => Promise.resolve(undefined),
    }),
    stores: () => ({
        DBState: { db: world.db },
        selIdState: { selId: 0 },
        selectedCharID: writable(0),
    }),
    wasmUrl: () => ({ default: wasmBytes() }),
}

// The pinned engine bytes from the installed dependency.
export function wasmBytes(): Buffer {
    return readFileSync(resolve(process.cwd(), 'node_modules/@panpka/rapidcbs/dist/rcbs.wasm'))
}

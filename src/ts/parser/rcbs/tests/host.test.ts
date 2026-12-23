// The engine host: every key the host does not implement refuses at evaluation time, no write is ever allowed in this
// stage, strings it returns are screened at ingress, and a no-chat read refuses in its own uncached kind.
// REAL: createHost, the fork's context helpers and chat variables. MOCKED: the database and the stores; `getUserName` and
// `getPersonaPrompt` are spies that record the chat they were asked about.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { HostRefusal, type RefusalKind, type RefusalStage } from '../refusal'
import { createHost, type HostArgs } from '../host'

const h = vi.hoisted(() => {
    const chat = {
        id: 'chat1',
        fmIndex: -1,
        note: '',
        message: [
            { role: 'user', data: 'hi', time: 100 },
            { role: 'char', data: 'yo' },
        ],
        scriptstate: {} as Record<string, string>,
    }
    const char = {
        type: 'character',
        chaId: 'c1',
        name: 'Chara',
        nickname: '',
        desc: 'D',
        personality: 'P',
        scenario: 'S',
        exampleMessage: 'E',
        firstMessage: 'Hello',
        alternateGreetings: [] as string[],
        chatPage: 0,
        chats: [chat],
        defaultVariables: '',
    }
    const db = {
        username: 'Alice',
        personaPrompt: 'PP',
        mainPrompt: 'MP',
        jailbreak: 'JB',
        globalNote: 'GN',
        jailbreakToggle: false,
        characters: [char],
        globalChatVariables: {} as Record<string, string>,
        templateDefaultVariables: '',
    }
    return { db, chat, char, userName: vi.fn((_chat?: unknown) => 'Alice'), persona: vi.fn((_chat?: unknown) => 'PP') }
})

vi.mock(import('../../../storage/database.svelte'), () => ({
    appVer: '1234.5.67',
    getCurrentCharacter: () => h.db.characters[0],
    getCurrentChat: () => h.db.characters[0].chats[0],
    getDatabase: () => h.db,
}) as unknown as typeof import('../../../storage/database.svelte'))

vi.mock(import('../../../globalApi.svelte'), () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: () => Promise.resolve(''),
    readImage: () => Promise.resolve(undefined),
}))

vi.mock(import('../../../stores.svelte'), () => ({
    DBState: { db: h.db },
    selIdState: { selId: 0 },
    selectedCharID: writable(0),
}) as unknown as typeof import('../../../stores.svelte'))

vi.mock(import('../../../util'), async (importOriginal) => ({
    ...(await importOriginal()),
    getUserName: h.userName,
    getPersonaPrompt: h.persona,
}) as unknown as typeof import('../../../util'))

const SDK_TYPES = readFileSync(join(__dirname, '../../../../../node_modules/@panpka/rapidcbs/dist/index.d.ts'), 'utf8')

function keysOf(name: string): string[] {
    const match = new RegExp(`declare const ${name}: readonly \\[([^\\]]*)\\]`).exec(SDK_TYPES)
    if (!match) throw new Error(`no ${name} in the SDK types`)
    return [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])
}

const TEXT_KEYS = keysOf('TEXT_KEYS')
const BOOL_KEYS = keysOf('BOOL_KEYS')
const LIST_KEYS = keysOf('LIST_KEYS')

const TEXT_IMPLEMENTED = ['userName', 'persona', 'charName', 'charId', 'chatId', 'personality', 'description', 'scenario', 'exampleMsg', 'authorNote', 'currentRole', 'defaultRole', 'greeting', 'greetingIndex', 'mainPrompt', 'jailbreak', 'globalNote']
const BOOL_IMPLEMENTED = ['isGroup', 'isCharGroup', 'isGreeting', 'jailbreakOn']
const LIST_IMPLEMENTED = ['messages', 'messageTexts', 'messageRoles']

type Host = ReturnType<typeof createHost>
type TextKey = Parameters<Host['getText']>[0]
type BoolKey = Parameters<Host['getBool']>[0]
type ListKey = Parameters<Host['getListLen']>[0]

const host = createHost()
const display = (extra: Partial<HostArgs> = {}): HostArgs => ({ chara: 'Chara', rmVar: true, visualize: true, engineGroup: 'display', ...extra })

function refusalOf(run: () => unknown): HostRefusal {
    try {
        run()
    } catch (error) {
        if (error instanceof HostRefusal) return error
        throw error
    }
    throw new Error('no refusal thrown')
}

function expectRefusal(run: () => unknown, kind: RefusalKind, stage: RefusalStage): void {
    const refusal = refusalOf(run)
    expect([refusal.kind, refusal.stage]).toEqual([kind, stage])
}

// A subject whose owner resolves, but whose chat is gone.
const noChatSubject = (owner: object = h.char) => ({ resolve: () => ({ owner, chat: undefined }) }) as unknown as HostArgs['subject']

beforeEach(() => {
    h.userName.mockClear()
    h.persona.mockClear()
    h.chat.scriptstate = {}
    h.chat.note = ''
    h.db.globalChatVariables = {}
})

describe('T12 keys the host does not implement refuse as unsupported', () => {
    // Regression reproducer: a host that answers an unknown key with undefined or false lets the engine render a value the
    // fork would compute differently.
    test.each(TEXT_KEYS.filter((key) => !TEXT_IMPLEMENTED.includes(key)))('text key %s', (key) => {
        expectRefusal(() => host.getText(key as TextKey, display()), 'unsupported', 'evaluation')
    })

    test.each(BOOL_KEYS.filter((key) => !BOOL_IMPLEMENTED.includes(key)))('bool key %s', (key) => {
        expectRefusal(() => host.getBool(key as BoolKey, display()), 'unsupported', 'evaluation')
    })

    test.each(LIST_KEYS.filter((key) => !LIST_IMPLEMENTED.includes(key)))('list key %s, with and without a chat', (key) => {
        expectRefusal(() => host.getListLen(key as ListKey, display()), 'unsupported', 'evaluation')
        expectRefusal(() => host.getListItem(key as ListKey, 0, display()), 'unsupported', 'evaluation')
        expectRefusal(() => host.getListLen(key as ListKey, display({ subject: noChatSubject() })), 'unsupported', 'evaluation')
    })

    test('the module callbacks refuse', () => {
        expectRefusal(() => host.isModuleEnabled(undefined, display()), 'unsupported', 'evaluation')
        expectRefusal(() => host.getModuleAsset('m', 0, display()), 'unsupported', 'evaluation')
        expectRefusal(() => host.getModuleAssetLen('m', display()), 'unsupported', 'evaluation')
    })

    test('guard: the implemented sets name only keys the installed SDK still has, and the host defines every callback', () => {
        for (const key of TEXT_IMPLEMENTED) expect(TEXT_KEYS, key).toContain(key)
        for (const key of BOOL_IMPLEMENTED) expect(BOOL_KEYS, key).toContain(key)
        for (const key of LIST_IMPLEMENTED) expect(LIST_KEYS, key).toContain(key)

        const body = /export interface RCBSHost<A> \{([\s\S]*?)\n\}/.exec(SDK_TYPES)![1]
        const required = [...body.matchAll(/^ {4}(\w+)\(/gm)].map((m) => m[1])
        const optional = [...body.matchAll(/^ {4}(\w+)\?\(/gm)].map((m) => m[1])
        expect(required.length).toBeGreaterThan(10)
        for (const name of required) expect(typeof (host as unknown as Record<string, unknown>)[name], name).toBe('function')
        for (const name of optional) {
            expect(typeof (host as unknown as Record<string, unknown>)[name], name).toBe(name === 'utcOffset' ? 'function' : 'undefined')
        }
    })

    test('every implemented key answers without refusing in a normal display parse', () => {
        for (const key of TEXT_IMPLEMENTED) expect(() => host.getText(key as TextKey, display()), key).not.toThrow()
        for (const key of BOOL_IMPLEMENTED) expect(() => host.getBool(key as BoolKey, display()), key).not.toThrow()
        for (const key of LIST_IMPLEMENTED) expect(() => host.getListLen(key as ListKey, display()), key).not.toThrow()
    })
})

describe('T13 no write is allowed in this stage', () => {
    // Regression reproducer: a refusal keyed on `rmVar` alone lets a display-script parse (neither flag) write.
    test.each([
        ['display', { rmVar: true }],
        ['display-script', {}],
        ['prompt without runVar', { engineGroup: undefined }],
        ['prompt with runVar', { engineGroup: undefined, runVar: true }],
    ])('setChatVar refuses in %s options and stores nothing', (_name, extra) => {
        expectRefusal(() => host.setChatVar('k', 'v', display(extra as Partial<HostArgs>)), 'write-not-allowed', 'evaluation')
        expectRefusal(() => host.setChatVar('k', undefined, display(extra as Partial<HostArgs>)), 'write-not-allowed', 'evaluation')
        expect(h.chat.scriptstate).toEqual({})
    })

    test('utcOffset refuses as a date-family evaluation', () => {
        expectRefusal(() => host.utcOffset!(0, display()), 'date-family', 'evaluation')
    })
})

describe('host reads', () => {
    test('card fields, names and ids come from the target context', () => {
        expect(host.getText('charName', display())).toBe('Chara')
        expect(host.getText('charId', display())).toBe('c1')
        expect(host.getText('chatId', display())).toBe('chat1')
        expect(host.getText('description', display())).toBe('D')
        expect(host.getText('personality', display())).toBe('P')
        expect(host.getText('scenario', display())).toBe('S')
        expect(host.getText('exampleMsg', display())).toBe('E')
        expect(host.getText('greeting', display())).toBe('Hello')
        expect(host.getText('greetingIndex', display())).toBe('-1')
        expect(host.getText('mainPrompt', display())).toBe('MP')
        expect(host.getText('userName', display({ consistantChar: true }))).toBe('username')
        expect(host.getText('charName', display({ consistantChar: true }))).toBe('botname')
    })

    test('the message lists and indexes', () => {
        expect(host.getListLen('messages', display())).toBe(2)
        expect(host.getListItem('messageTexts', 1, display())).toBe('yo')
        expect(host.getListItem('messageRoles', 0, display())).toBe('user')
        expect(host.getListItem('messageTexts', 9, display())).toBeUndefined()
        expect(host.getLastMsg('char', 5, display())).toBe(1)
        expect(host.getLastMsg('user', 1, display())).toBe(0)
        expect(host.getLastMsg('system', 5, display())).toBeUndefined()
        expect(host.getMsgTime(0, display())).toBe(100)
        expect(host.getMsgTime(1, display())).toBeNull()
        expect(host.getMsgTime(7, display())).toBeUndefined()
        expect(host.getCurrIndex(display({ chatID: 4 }))).toBe(4)
        expect(host.getCurrIndex(display({ chatID: -1 }))).toBeUndefined()
        expect(host.getCurrIndex(display())).toBeUndefined()
    })

    // Regression reproducer for the persona-through-subject rule: reading the selection's persona for a non-selected
    // chat would show another persona's name.
    test('the persona and the user name go through the subject chat, never the selection', () => {
        const otherChat = { id: 'other', message: [], scriptstate: {} }
        const subject = { resolve: () => ({ owner: h.char, chat: otherChat }) } as unknown as HostArgs['subject']
        host.getText('userName', display({ subject }))
        host.getText('persona', display({ subject }))
        expect(h.userName).toHaveBeenLastCalledWith(otherChat)
        expect(h.persona).toHaveBeenLastCalledWith(otherChat)

        const gone = { resolve: () => null } as unknown as HostArgs['subject']
        host.getText('userName', display({ subject: gone }))
        expect(h.userName).toHaveBeenLastCalledWith(null)

        host.getText('userName', display())
        expect(h.userName).toHaveBeenLastCalledWith(undefined)
    })

    test('a group owner reports isGroup and isCharGroup and reads empty card fields', () => {
        const group = { type: 'group', chaId: 'g1', name: 'Group', chats: [h.chat], chatPage: 0 }
        const subject = { resolve: () => ({ owner: group, chat: h.chat }) } as unknown as HostArgs['subject']
        expect(host.getBool('isGroup', display({ subject }))).toBe(true)
        expect(host.getBool('isCharGroup', display({ subject }))).toBe(true)
        expect(host.getText('description', display({ subject }))).toBe('')
        expect(host.getBool('isGroup', display())).toBe(false)
        expect(host.getBool('isCharGroup', display())).toBe(false)
    })
})

describe('no-chat reads refuse uncached', () => {
    // Regression reproducer: an `unsupported` refusal here would be remembered, so the template would stay on the fork
    // even after a chat exists.
    test('the message lists refuse as no-chat when the subject has no chat, in its own kind', () => {
        for (const key of LIST_IMPLEMENTED) {
            expectRefusal(() => host.getListLen(key as ListKey, display({ subject: noChatSubject() })), 'no-chat', 'evaluation')
        }
    })

    test('greeting reads refuse as no-chat', () => {
        expectRefusal(() => host.getText('greeting', display({ subject: noChatSubject() })), 'no-chat', 'evaluation')
        expectRefusal(() => host.getText('greetingIndex', display({ subject: noChatSubject() })), 'no-chat', 'evaluation')
    })
})

describe('T14 ingress: every string the host returns is screened by the Tier B rows', () => {
    test('getText on a card field holding a written comment', () => {
        const previous = h.char.desc
        h.char.desc = 'x {{// c}} y'
        try {
            expectRefusal(() => host.getText('description', display()), 'host-text', 'ingress')
        } finally {
            h.char.desc = previous
        }
    })

    test('getListItem on a message holding a date macro, for the keys that return its text', () => {
        h.chat.message.push({ role: 'user', data: '{{date::YYYY}}' })
        try {
            const at = h.chat.message.length - 1
            for (const key of ['messages', 'messageTexts']) {
                expectRefusal(() => host.getListItem(key as ListKey, at, display()), 'host-text', 'ingress')
            }
        } finally {
            h.chat.message.pop()
        }
    })

    test('getChatVar on a stored value holding a call, and getGlobalVar on a global holding a function opener', () => {
        h.chat.scriptstate['$k'] = '{{call::f}}'
        expectRefusal(() => host.getChatVar('k', display()), 'host-text', 'ingress')
        h.db.globalChatVariables['g'] = '{{#func f}}'
        expectRefusal(() => host.getGlobalVar('g', display()), 'host-text', 'ingress')
    })

    test('plain values pass through unchanged', () => {
        h.chat.scriptstate['$k'] = 'plain'
        h.db.globalChatVariables['g'] = '1'
        expect(host.getChatVar('k', display())).toBe('plain')
        expect(host.getGlobalVar('g', display())).toBe('1')
        expect(host.getChatVar('missing', display())).toBe('null')
    })
})

/**
 * T2, T3: `planStartupResume` over the seam. Every clause of the plan, one test each, and the choice of the candidate.
 * Guard class (new code, no pre-fix symbol); the mutants K1 to K9 turn these red. Conversation records come from the real
 * `newConversationRecord` producer; the one field under test is then changed (the read-only `req`, the update time).
 */
import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { HomeIdleDeps } from 'src/ts/lastCharacterRestore'
import type { Conversation, Turn } from 'src/ts/process/utility/conversations/conversationModel'
import { newConversationRecord } from 'src/ts/process/utility/conversations/conversationStore'
import { planStartupResume, type StartupResumeDeps } from '../startupResume'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn() }))

const ASSISTANT = 'asst-1'

interface World {
    pref: boolean
    readOnlyPage: boolean
    hybridVisible: boolean
    didFirstSetup: boolean
    surfaceOpen: boolean
    engineIdle: boolean
    assistant: { id: string, presetId: string } | undefined
    accepts: boolean
    canStart: boolean
    presetExists: boolean
    conversations: Conversation[]
    savedMissing: Set<string>
}

let world: World

function homeDeps(): HomeIdleDeps {
    return {
        didFirstSetup: () => world.didFirstSetup,
        botSettingAtStart: () => false,
        botMakerMode: writable(false),
        selectedCharID: writable(world.surfaceOpen ? 3 : -1),
        settingsOpen: writable(false),
        studioOpen: writable(false),
        customGuiMenu: writable(false),
        playground: writable(0),
        utilityOpen: writable(false),
        realmStore: writable(false),
        charGrid: writable(false),
        library: { isOpen: () => false, watch: () => writable(false) },
        restoreInProgress: () => false,
        busyKinds: () => [],
        alertType: () => 'none',
        taskShown: () => false,
        bootNoticeShowing: () => false,
        realmLinkInUrl: () => false,
    }
}

function deps(): StartupResumeDeps {
    return {
        preference: () => world.pref,
        home: homeDeps(),
        readOnlyPage: () => world.readOnlyPage,
        hybridVisible: () => world.hybridVisible,
        defaultAssistant: () => world.assistant,
        acceptsWork: () => world.accepts,
        canStartHybrid: () => world.canStart,
        presetExists: () => world.presetExists,
        conversations: () => world.conversations,
        savedConversation: (id) => world.savedMissing.has(id) ? undefined : world.conversations.find((conversation) => conversation.id === id),
        engineIdle: () => world.engineIdle,
        openSaved: vi.fn(),
        startFresh: vi.fn(),
    }
}

const turns: Turn[] = [
    { id: 't1', role: 'user', content: 'q', at: 1 },
    { id: 't2', role: 'assistant', content: 'a', at: 2, state: 'done' },
]

function chat(id: string, fields: { updatedAt?: unknown, mode?: string, assistantId?: unknown, workspaceId?: string | null, req?: unknown, noBinding?: boolean } = {}): Conversation {
    const record: Record<string, unknown> = {
        ...newConversationRecord({
            mode: fields.mode ?? 'hybrid',
            workspaceId: fields.workspaceId ?? null,
            preset: null,
            firstText: id,
            at: 1,
            assistantId: fields.noBinding ? null : (fields.assistantId as string | undefined) ?? ASSISTANT,
        }),
    }
    if ('updatedAt' in fields) {
        record.updatedAt = fields.updatedAt
    }
    if ('req' in fields) {
        record.req = fields.req
    }
    if (fields.assistantId !== undefined && typeof fields.assistantId !== 'string') {
        record.assistantId = fields.assistantId
    }
    return { id, record: record as unknown as Conversation['record'], turns: [...turns] }
}

beforeEach(() => {
    world = {
        pref: true,
        readOnlyPage: false,
        hybridVisible: true,
        didFirstSetup: true,
        surfaceOpen: false,
        engineIdle: true,
        assistant: { id: ASSISTANT, presetId: 'p1' },
        accepts: true,
        canStart: true,
        presetExists: true,
        conversations: [],
        savedMissing: new Set(),
    }
})

describe('T2: every guard clause gives no plan', () => {
    test('with all clauses true a fresh plan is made', () => {
        expect(planStartupResume(deps())).toEqual({ kind: 'fresh', assistantId: ASSISTANT })
    })

    test.each([
        ['K1 preference off', () => { world.pref = false }],
        ['K2 first setup not done', () => { world.didFirstSetup = false }],
        ['K3 read-only page', () => { world.readOnlyPage = true }],
        ['K3 Hybrid hidden', () => { world.hybridVisible = false }],
        ['K4 a character is open (the user has moved)', () => { world.surfaceOpen = true }],
        ['engine not idle', () => { world.engineIdle = false }],
        ['no default assistant', () => { world.assistant = undefined }],
        ['K9 assistant refuses work (deleting)', () => { world.accepts = false }],
        ['K9 preset gone', () => { world.presetExists = false }],
        ['MGR-R11 default cannot start Hybrid (no persona)', () => { world.canStart = false }],
    ])('%s', (_name, change) => {
        world.conversations = [chat('a')]
        change()
        expect(planStartupResume(deps())).toBeNull()
    })

    test('a throwing dependency is no plan and does not throw', () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => { })
        const broken = deps()
        broken.engineIdle = () => { throw new Error('boom') }
        expect(planStartupResume(broken)).toBeNull()
        spy.mockRestore()
    })
})

describe('T3: the candidate', () => {
    test('K7: the newest eligible chat wins, not the oldest and not the stored order', () => {
        world.conversations = [chat('old', { updatedAt: 10 }), chat('new', { updatedAt: 30 }), chat('mid', { updatedAt: 20 })]
        expect(planStartupResume(deps())).toEqual({ kind: 'open', id: 'new' })
    })

    test('K5: a workspace-bound chat is skipped', () => {
        world.conversations = [chat('ws', { updatedAt: 99, workspaceId: 'w1' }), chat('free', { updatedAt: 5 })]
        expect(planStartupResume(deps())).toEqual({ kind: 'open', id: 'free' })
    })

    test('K6: an unbound chat, another assistant\'s chat and a malformed binding are skipped', () => {
        world.conversations = [
            chat('unbound', { updatedAt: 99, noBinding: true }),
            chat('other', { updatedAt: 98, assistantId: 'asst-2' }),
            chat('bad', { updatedAt: 97, assistantId: 5 }),
            chat('mine', { updatedAt: 1 }),
        ]
        expect(planStartupResume(deps())).toEqual({ kind: 'open', id: 'mine' })
    })

    test('a Utility-mode chat is skipped', () => {
        world.conversations = [chat('util', { updatedAt: 99, mode: 'utility' }), chat('mine', { updatedAt: 1 })]
        expect(planStartupResume(deps())).toEqual({ kind: 'open', id: 'mine' })
    })

    test('K8: a read-only chat is skipped (the record carries a request token this build cannot run)', () => {
        world.conversations = [chat('ro', { updatedAt: 99, req: ['unknown-future-token'] }), chat('mine', { updatedAt: 1 })]
        expect(planStartupResume(deps())).toEqual({ kind: 'open', id: 'mine' })
    })

    test('a tombstoned or vanished chat (not saved) is skipped', () => {
        world.conversations = [chat('gone', { updatedAt: 99 }), chat('mine', { updatedAt: 1 })]
        world.savedMissing.add('gone')
        expect(planStartupResume(deps())).toEqual({ kind: 'open', id: 'mine' })
    })

    test('none eligible gives a fresh plan for the default assistant', () => {
        world.conversations = [chat('ws', { workspaceId: 'w1' }), chat('other', { assistantId: 'asst-2' })]
        expect(planStartupResume(deps())).toEqual({ kind: 'fresh', assistantId: ASSISTANT })
    })

    test('a non-number, undefined or NaN update time sorts as oldest; ties keep the earlier stored chat', () => {
        world.conversations = [chat('nan', { updatedAt: Number.NaN }), chat('str', { updatedAt: '9999' }), chat('undef', { updatedAt: undefined }), chat('real', { updatedAt: 1 })]
        expect(planStartupResume(deps())).toEqual({ kind: 'open', id: 'real' })

        world.conversations = [chat('first', { updatedAt: 5 }), chat('second', { updatedAt: 5 })]
        expect(planStartupResume(deps())).toEqual({ kind: 'open', id: 'first' })

        world.conversations = [chat('nan', { updatedAt: Number.NaN }), chat('str', { updatedAt: '9999' }), chat('undef', { updatedAt: undefined })]
        expect(planStartupResume(deps())).toEqual({ kind: 'open', id: 'nan' })
    })
})

describe('E2b-T34: the launch never lands on a side chat (MC-15371)', () => {
    function sideChat(id: string, updatedAt: number, key: unknown): Conversation {
        const base = chat(id, { updatedAt })
        return { ...base, record: { ...base.record, sideChatOf: key } }
    }

    test('(a) a newer side chat with a readable key is skipped for the older ordinary chat', () => {
        world.conversations = [chat('O', { updatedAt: 5 }), sideChat('S', 9, { k: 'general' })]
        expect(planStartupResume(deps())).toEqual({ kind: 'open', id: 'O' })
    })

    test('(b) a newer side chat with a key this build cannot read is skipped as well (presence decides)', () => {
        world.conversations = [chat('O', { updatedAt: 5 }), sideChat('S', 9, { k: 'module', id: 'm' })]
        expect(planStartupResume(deps())).toEqual({ kind: 'open', id: 'O' })
    })

    test('(c) with only a side chat the plan is a fresh chat for the default assistant', () => {
        world.conversations = [sideChat('S', 9, { k: 'general' })]
        expect(planStartupResume(deps())).toEqual({ kind: 'fresh', assistantId: ASSISTANT })
    })
})

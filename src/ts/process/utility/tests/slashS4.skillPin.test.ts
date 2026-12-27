/**
 * S4 (#1400): the `/skill` pin in the Utility engine. (R) = regression reproducer, (Gn) = guard on new code backed by a mutant.
 *
 * REAL: the conversation engine, the workspace client's read gate (`readSkillTool`), the run-skill candidates, the workspace
 * config and its resolver, the prompt assembly. MOCKED: the model request, the bundled skill registry (the app ships no
 * workspace-audience skill), the library zip reader (a user skill's text), the tokenizer and the model window (to see what
 * the size estimate was given), `DBState` (a plain object the tests mutate to switch a skill off).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    tokenized: [] as string[],
    bundled: [] as Array<{ name: string, description: string, body: string, audience: string[], hash: string }>,
    readLibraryFile: vi.fn(),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../skills/registry', () => ({ bundledFor: (audience: string) => h.bundled.filter((skill) => skill.audience.includes(audience)) }))
vi.mock('../library/libraryRead', () => ({ readLibraryFile: h.readLibraryFile, clearLibraryReadMemo: vi.fn() }))
vi.mock('../../../tokenizer', () => ({
    tokenizeNum: async (text: string) => {
        h.tokenized.push(text)
        return new Array<number>(text.length).fill(0)
    },
}))
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))

import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import {
    getUtilityConversationId, getUtilityPinnedSkill, newUtilityConversation, openUtilityConversation, pinUtilitySkill, sendUtility,
    setUtilityWorkspace, utilityConversation,
} from '../utilityConversation.svelte'

const HASH = 'a'.repeat(64)
const BUNDLED_BODY = 'BUNDLED SKILL TEXT: always answer in haiku.'
const USER_BODY = 'USER SKILL TEXT: cite sources.'

type Sent = { formated: Array<{ role: string, content: string }> }

function userRecord(id: string, name: string): Record<string, unknown> {
    return {
        v: 1, id, kind: 'skill', name, description: `about ${name}`, hash: HASH, bytes: 10, files: 1, importedAt: 1,
        source: { type: 'zip', name: 'a.zip' }, asset: `assets/sk-${'c'.repeat(64)}.risuskill`,
    }
}

/** The workspace `w1` with the bundled skill "my skill" and the user skill "notes" enabled. */
function seed(): void {
    h.bundled.length = 0
    h.bundled.push({ name: 'my skill', description: 'Haiku.', body: BUNDLED_BODY, audience: ['workspace'], hash: HASH })
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityLibrary: [userRecord('u1', 'notes')],
        utilityWorkspaces: [{
            id: 'w1',
            name: 'W',
            createdAt: 1,
            files: [],
            config: { v: 1, enabledSkills: [{ src: 'bundled', id: 'my skill', hash: HASH, at: 1 }, { src: 'user', id: 'u1', hash: HASH, at: 1 }] },
        }],
    }
}

/** Switches every skill of `w1` off, as the workspace manager's Remove does. */
function disableSkills(): void {
    const workspaces = (DBState as unknown as { db: { utilityWorkspaces: Array<{ config: { enabledSkills: unknown[] } }> } }).db.utilityWorkspaces
    workspaces[0].config.enabledSkills = []
}

function sent(call = 0): Sent {
    return h.request.mock.calls[call][0] as Sent
}

function system(call = 0): string {
    return sent(call).formated[0].content
}

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'done' })
    h.limit.mockReset()
    h.limit.mockReturnValue(undefined)
    h.tokenized.length = 0
    h.readLibraryFile.mockReset()
    h.readLibraryFile.mockResolvedValue({ ok: true, text: USER_BODY, truncated: false })
    seed()
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
})

describe('the pin joins one run (T4.2)', () => {
    test('(R) a bundled skill: its text and the skill-read notice join this run\'s instructions; the user message is the typed text', async () => {
        setUtilityWorkspace('w1')
        expect(pinUtilitySkill('my skill')).toBe(true)
        expect(getUtilityPinnedSkill()).toBe('my skill')

        await sendUtility('p1', 'write about rain')

        const notice = fillLang(language.utility.slash.skillReadNotice, { name: 'my skill' })
        expect(system()).toContain(notice)
        expect(system()).toContain(BUNDLED_BODY)
        expect(sent().formated.at(-1)).toEqual({ role: 'user', content: 'write about rain' })
        expect(utilityConversation.turns[0].content).toBe('write about rain')
    })

    test('(R) a user skill reads through the library reader', async () => {
        setUtilityWorkspace('w1')
        pinUtilitySkill('notes')

        await sendUtility('p1', 'go')

        expect(system()).toContain(USER_BODY)
        expect(h.readLibraryFile).toHaveBeenCalledTimes(1)
    })

    test('(Gn) nothing is stored: the saved conversation and the shown turns carry neither the text nor the notice', async () => {
        setUtilityWorkspace('w1')
        pinUtilitySkill('my skill')

        await sendUtility('p1', 'go')

        const stored = JSON.stringify((DBState as unknown as { db: { utilityConversations?: unknown } }).db.utilityConversations ?? null)
        const shown = JSON.stringify(utilityConversation.turns)
        for (const text of [BUNDLED_BODY, 'SKILL.md is below']) {
            expect(stored).not.toContain(text)
            expect(shown).not.toContain(text)
        }
    })

    test('(R) R-f first turn: the size estimate is given the skill text, so compaction sees the prompt the model gets', async () => {
        h.limit.mockReturnValue(1_000_000)
        setUtilityWorkspace('w1')
        pinUtilitySkill('my skill')

        await sendUtility('p1', 'go')

        expect(h.tokenized.some((text) => text.includes(BUNDLED_BODY))).toBe(true)
    })

    test('(R) R-f later turn: with a last prompt size on record the estimate still counts the skill text', async () => {
        h.limit.mockReturnValue(1_000_000)
        setUtilityWorkspace('w1')
        await sendUtility('p1', 'one')
        utilityConversation.lastPrompt = { tokens: 100, source: 'reported' }
        pinUtilitySkill('my skill')
        h.tokenized.length = 0

        await sendUtility('p1', 'two')

        expect(system(1)).toContain(BUNDLED_BODY)
        expect(h.tokenized.some((text) => text.includes(BUNDLED_BODY))).toBe(true)
    })

    test('(R) R-f later turn: a skill that overflows the window marks the prompt too long', async () => {
        h.bundled[0].body = 'x'.repeat(5000)
        h.limit.mockReturnValue(2000)
        setUtilityWorkspace('w1')
        await sendUtility('p1', 'one')
        expect(utilityConversation.promptTooLong).toBe(false)
        utilityConversation.lastPrompt = { tokens: 100, source: 'reported' }
        pinUtilitySkill('my skill')

        await sendUtility('p1', 'two')

        expect(utilityConversation.promptTooLong).toBe(true)
    })

    test('(Gn) R-f: a pinned run records no last prompt size, so the next send estimates the whole prompt', async () => {
        h.limit.mockReturnValue(1_000_000)
        setUtilityWorkspace('w1')
        await sendUtility('p1', 'one')
        pinUtilitySkill('my skill')
        h.request.mockImplementationOnce(async (options: { usageSink: (entry: unknown) => void }) => {
            options.usageSink({ modelKey: 'm', reported: { input: 900, output: 5, cacheRead: 0, cacheWrite: 0 }, estimated: null })
            return { type: 'success', result: 'done' }
        })
        await sendUtility('p1', 'two')
        expect(utilityConversation.lastPrompt).toBeNull()
        h.tokenized.length = 0

        await sendUtility('p1', 'three')

        expect(h.tokenized.some((text) => text.includes('Fix it.'))).toBe(true)
    })

    test('(Gn) without a workspace a skill that is not in the user\'s own list is not read, whatever the workspaces have on', async () => {
        pinUtilitySkill('my skill')

        await sendUtility('p1', 'go')

        for (const call of h.request.mock.calls) {
            expect(JSON.stringify((call[0] as Sent).formated)).not.toContain(BUNDLED_BODY)
        }
        expect(getUtilityPinnedSkill()).toBeNull()
    })

    test('(G) a run without a pin is the request it always was', async () => {
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(system()).not.toContain(BUNDLED_BODY)
        expect(system()).not.toContain('SKILL.md is below')
    })
})

describe('the pin is cleared (T4.4)', () => {
    test('(Gn) after a run that finished', async () => {
        setUtilityWorkspace('w1')
        pinUtilitySkill('my skill')

        await sendUtility('p1', 'one')
        await sendUtility('p1', 'two')

        expect(getUtilityPinnedSkill()).toBeNull()
        expect(h.request).toHaveBeenCalledTimes(2)
        expect(system(1)).not.toContain(BUNDLED_BODY)
    })

    test('(Gn) after a run whose request failed', async () => {
        h.request.mockResolvedValue({ type: 'fail', result: 'boom' })
        setUtilityWorkspace('w1')
        pinUtilitySkill('my skill')

        await sendUtility('p1', 'one')

        expect(getUtilityPinnedSkill()).toBeNull()
    })

    test('(Gn) on New', async () => {
        setUtilityWorkspace('w1')
        pinUtilitySkill('my skill')

        await newUtilityConversation(async () => true)

        expect(getUtilityPinnedSkill()).toBeNull()
    })

    test('(Gn) when another conversation is opened', async () => {
        setUtilityWorkspace('w1')
        await sendUtility('p1', 'first')
        const first = getUtilityConversationId()
        await newUtilityConversation(async () => true)
        setUtilityWorkspace('w1')
        pinUtilitySkill('my skill')

        const opened = await openUtilityConversation(first, async () => true)

        expect(opened).toBe('opened')
        expect(getUtilityPinnedSkill()).toBeNull()
    })

    test('(Gn) when the workspace choice changes', () => {
        setUtilityWorkspace('w1')
        pinUtilitySkill('my skill')

        setUtilityWorkspace(null)

        expect(getUtilityPinnedSkill()).toBeNull()
    })
})

describe('the read gate is live (T4.5)', () => {
    test('(Gn) a skill switched off after it was pinned is refused: nothing is sent, the turn names the skill, the pin is gone', async () => {
        setUtilityWorkspace('w1')
        pinUtilitySkill('my skill')
        disableSkills()

        const result = await sendUtility('p1', 'go')

        expect(h.request).not.toHaveBeenCalled()
        expect(result.status).toBe('sent')
        const reply = utilityConversation.turns.at(-1)
        expect(reply?.state).toBe('failed')
        expect(reply?.error).toBe(fillLang(language.utility.slash.skillReadFailed, { name: 'my skill' }))
        expect(getUtilityPinnedSkill()).toBeNull()
    })

    test('(Gn) a user skill switched off after it was pinned never reaches the library reader', async () => {
        setUtilityWorkspace('w1')
        pinUtilitySkill('notes')
        disableSkills()

        await sendUtility('p1', 'go')

        expect(h.readLibraryFile).not.toHaveBeenCalled()
        expect(h.request).not.toHaveBeenCalled()
    })

    test('(G) the same send with the skill still on reads it (the refusal above is the gate, not the harness)', async () => {
        setUtilityWorkspace('w1')
        pinUtilitySkill('my skill')

        await sendUtility('p1', 'go')

        expect(h.request).toHaveBeenCalledTimes(1)
    })
})

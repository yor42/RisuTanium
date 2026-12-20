/**
 * The stdio consent prompt on the REAL alert store: `alert.ts`, `alertPrompts.ts`, `alertBack.ts` and the real language
 * table. Only the raw store, the byte store and the approval log are stand-ins.
 *
 * Invariants pinned here: the consent is a select with four own buttons and Decline as the cancel answer, so Escape and
 * Back answer Decline and the dialog adds no second Cancel; Once starts the program and stores nothing.
 */
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import type { StdioSpec } from '../stdioSpec'

const h = vi.hoisted(() => ({ store: null as MemoryByteStore | null }))

vi.mock(import('src/ts/stores.svelte'), () => ({
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({})),
}) as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../toolAudit', () => ({ auditSpawnDecision: vi.fn() }))

import { language } from 'src/lang'
import { cancelHasOwnButton, closeDialogForBack, offeredCancel } from 'src/ts/alertBack'
import { answerShownPrompt, resetAlertPromptsForTests } from 'src/ts/alertPrompts'
import { alertStore } from 'src/ts/stores.svelte'
import { admitStdio, isStdioApproved, resetStdioApprovalsForTests } from '../stdioApproval'
import { stdioSpecHash } from '../stdioSpec'

const SPEC: StdioSpec = { command: 'npx', args: ['-y', '@x/server'], env: {} }
const OWNER = [{ moduleId: 'm1', moduleName: 'One' }]
const URL = 'stdio:{"command":"npx","args":["-y","@x/server"]}'

beforeEach(() => {
    h.store = createMemoryByteStore()
    resetStdioApprovalsForTests()
    resetAlertPromptsForTests()
    alertStore.set({ type: 'none', msg: '' })
})

afterEach(() => {
    resetStdioApprovalsForTests()
    resetAlertPromptsForTests()
    alertStore.set({ type: 'none', msg: '' })
})

async function shownPrompt() {
    await vi.waitFor(() => { expect(get(alertStore).type).not.toBe('none') })
    return get(alertStore)
}

describe('the locale strings of the consent prompt', () => {
    const KEYS = [
        'mcpStdioConsentRemember', 'mcpStdioConsentSession', 'mcpStdioConsentOnce', 'mcpStdioConsentDecline',
        'mcpStdioConsentQuestion', 'mcpWorkspaceStdioConsentQuestion',
    ] as const
    const tables = async () => ({
        en: (await import('src/lang/en')).languageEnglish,
        cn: (await import('src/lang/cn')).languageChinese,
        de: (await import('src/lang/de')).languageGerman,
        es: (await import('src/lang/es')).languageSpanish,
        ja: (await import('src/lang/ja')).languageJapanese,
        ko: (await import('src/lang/ko')).languageKorean,
        vi: (await import('src/lang/vi')).languageVietnamese,
        'zh-Hant': (await import('src/lang/zh-Hant')).languageChineseTraditional,
    })

    test('reproducer (T12): English holds all four button labels and both questions, and the questions name the rights of the program', async () => {
        const { en } = await tables()
        for (const key of KEYS) {
            expect(typeof en.alerts[key]).toBe('string')
            expect(en.alerts[key].length).toBeGreaterThan(0)
        }
        expect(en.alerts.mcpStdioConsentQuestion).toContain('It runs with your own user rights')
        expect(en.alerts.mcpWorkspaceStdioConsentQuestion).toContain('It runs with your own user rights')
    })

    test('guard (T12): no locale string of the prompt holds a bar, so no label or text can add a select separator', async () => {
        for (const [code, table] of Object.entries(await tables())) {
            for (const key of KEYS) {
                const value = (table.alerts as Record<string, unknown>)[key]
                if (typeof value === 'string') {
                    expect(value, `${code} ${key}`).not.toContain('|')
                }
            }
        }
    })
})

describe('the consent prompt on the real alert store', () => {
    test('reproducer (T9): the consent is a select with four own buttons and Decline as its cancel answer', async () => {
        const admission = admitStdio(SPEC, OWNER, URL)
        const shown = await shownPrompt()
        expect(shown.type).toBe('select')
        const parts = shown.msg.substring(11).split('||')
        expect(shown.msg.startsWith('__DISPLAY__')).toBe(true)
        expect(parts.slice(1)).toEqual([
            language.alerts.mcpStdioConsentRemember, language.alerts.mcpStdioConsentSession,
            language.alerts.mcpStdioConsentOnce, language.alerts.mcpStdioConsentDecline,
        ])
        expect(offeredCancel(shown)).toBe('3')
        expect(cancelHasOwnButton(shown)).toBe(true)
        answerShownPrompt('3')
        expect(await admission).toBe(false)
    })

    test('reproducer (T9): the cancel answer (Escape) declines, starts nothing and stores nothing', async () => {
        const admission = admitStdio(SPEC, OWNER, URL)
        const shown = await shownPrompt()
        expect(shown.type).toBe('select')
        expect(answerShownPrompt(offeredCancel(shown) ?? '')).toBe(true)
        expect(await admission).toBe(false)
        expect(await isStdioApproved('m1', await stdioSpecHash(SPEC))).toBe(false)
        expect(h.store!.files.size).toBe(0)
        // The page remembers the decline: no second prompt.
        expect(await admitStdio(SPEC, OWNER, URL)).toBe(false)
        expect(get(alertStore).type).toBe('none')
    })

    test('reproducer (T9): Back through the real closeDialogForBack declines the same way', async () => {
        const admission = admitStdio(SPEC, OWNER, URL)
        const shown = await shownPrompt()
        expect(shown.type).toBe('select')
        closeDialogForBack()
        expect(await admission).toBe(false)
        expect(h.store!.files.size).toBe(0)
    })

    test('reproducer: the Once button admits and leaves no row; the next admission asks again', async () => {
        const first = admitStdio(SPEC, OWNER, URL)
        await shownPrompt()
        expect(answerShownPrompt('2')).toBe(true)
        expect(await first).toBe(true)
        expect(h.store!.files.size).toBe(0)

        const second = admitStdio(SPEC, OWNER, URL)
        const shown = await shownPrompt()
        expect(shown.type).toBe('select')
        answerShownPrompt('3')
        expect(await second).toBe(false)
    })
})

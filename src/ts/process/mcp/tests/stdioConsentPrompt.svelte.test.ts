/**
 * The stdio consent prompt on the REAL alert store: `alert.ts`, `alertPrompts.ts`, `alertBack.ts` and the real language
 * table. Only the raw store, the byte store and the approval log are stand-ins.
 *
 * Invariants pinned here: the consent is its own `stdioConsent` prompt with Decline as the cancel answer, so Escape and
 * Back answer Decline; the details and the question arrive as separate parts with no text rewritten; Once starts the
 * program and stores nothing.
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
import { closeDialogForBack, offeredCancel } from 'src/ts/alertBack'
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
        'mcpStdioConsentQuestion', 'mcpWorkspaceStdioConsentQuestion', 'mcpStdioConsentTitle', 'mcpStdioConsentDetails',
        'mcpStdioConsentSessionHelp', 'mcpStdioConsentOnceHelp',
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

    test('reproducer (T12): English holds the labels, help lines and both questions, and the questions name the rights of the program', async () => {
        const { en } = await tables()
        for (const key of KEYS) {
            expect(typeof en.alerts[key]).toBe('string')
            expect(en.alerts[key].length).toBeGreaterThan(0)
        }
        expect(en.alerts.mcpStdioConsentQuestion).toContain('It runs with your own user rights')
        expect(en.alerts.mcpWorkspaceStdioConsentQuestion).toContain('It runs with your own user rights')
    })

    test('guard: no locale question holds a blank line, so the dialog splits the details from the question in the right place', async () => {
        for (const [code, table] of Object.entries(await tables())) {
            for (const key of ['mcpStdioConsentQuestion', 'mcpWorkspaceStdioConsentQuestion'] as const) {
                expect(table.alerts[key], `${code} ${key}`).not.toContain('\n\n')
            }
        }
    })

    test('guard (T12): every locale has every string of the prompt', async () => {
        for (const [code, table] of Object.entries(await tables())) {
            for (const key of KEYS) {
                const value = (table.alerts as Record<string, unknown>)[key]
                expect(typeof value, `${code} ${key}`).toBe('string')
                expect((value as string).length, `${code} ${key}`).toBeGreaterThan(0)
            }
        }
    })
})

describe('the consent prompt on the real alert store', () => {
    test('acceptance: the consent is a stdioConsent prompt with the details and question apart, and Decline as its cancel answer', async () => {
        const spec: StdioSpec = { command: 'npx', args: ['a||b', 'tail|'], env: {} }
        const admission = admitStdio(spec, OWNER, URL)
        const shown = await shownPrompt()
        expect(shown.type).toBe('stdioConsent')
        expect(shown.stdioConsent?.details).toContain(language.alerts.mcpStdioConsentArgument(1, '"a||b"'))
        expect(shown.stdioConsent?.details).toContain(language.alerts.mcpStdioConsentArgument(2, '"tail|"'))
        expect(shown.stdioConsent?.question).toBe(language.alerts.mcpStdioConsentQuestion)
        expect(offeredCancel(shown)).toBe('decline')
        answerShownPrompt('decline')
        expect(await admission).toBe(false)
    })

    test('acceptance: Remember on the real prompt stores the row; the next admission asks nothing', async () => {
        const admission = admitStdio(SPEC, OWNER, URL)
        await shownPrompt()
        expect(answerShownPrompt('remember')).toBe(true)
        expect(await admission).toBe(true)
        await vi.waitFor(async () => { expect(await isStdioApproved('m1', await stdioSpecHash(SPEC))).toBe(true) })
        expect(await admitStdio(SPEC, OWNER, URL)).toBe(true)
        expect(get(alertStore).type).toBe('none')
    })

    test('reproducer (T9): the cancel answer (Escape) declines, starts nothing and stores nothing', async () => {
        const admission = admitStdio(SPEC, OWNER, URL)
        const shown = await shownPrompt()
        expect(shown.type).toBe('stdioConsent')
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
        expect(shown.type).toBe('stdioConsent')
        closeDialogForBack()
        expect(await admission).toBe(false)
        expect(h.store!.files.size).toBe(0)
    })

    test('reproducer: the Once button admits and leaves no row; the next admission asks again', async () => {
        const first = admitStdio(SPEC, OWNER, URL)
        await shownPrompt()
        expect(answerShownPrompt('once')).toBe(true)
        expect(await first).toBe(true)
        expect(h.store!.files.size).toBe(0)

        const second = admitStdio(SPEC, OWNER, URL)
        const shown = await shownPrompt()
        expect(shown.type).toBe('stdioConsent')
        answerShownPrompt('decline')
        expect(await second).toBe(false)
    })
})

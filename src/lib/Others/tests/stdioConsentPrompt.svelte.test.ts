// @vitest-environment jsdom

/**
 * The consent question of a program on the host: its two questions hold no blank line in any locale, its names keep
 * their quoting, and "This session" explains the server's lifetime on a Node page only.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import type { StdioConsentView } from 'src/ts/alert'
import { formatStdioConsent, formatWorkspaceStdioConsent } from 'src/ts/process/mcp/stdioSpec'
import StdioConsentPrompt from '../StdioConsentPrompt.svelte'

const VIEW: StdioConsentView = { details: 'Command: "npx"', question: 'Start this program?' }
const mounted: Array<{ instance: object, target: HTMLElement }> = []

function sessionHelp(): string {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(StdioConsentPrompt, { target, props: { view: VIEW, messageId: 'stdio', onanswer: () => {} } }), target })
    flushSync()
    return target.querySelector('[data-stdio-consent-session-help]')!.textContent ?? ''
}

afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        void unmount(instance)
        target.remove()
    }
    Reflect.deleteProperty(globalThis, '__NODE__')
})

describe('"This session"', () => {
    test('on a Node page it says the answer ends with a reload or a server restart', () => {
        Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
        expect(sessionHelp()).toBe(language.alerts.mcpHostStdioConsentSessionHelp)
        expect(language.alerts.mcpHostStdioConsentSessionHelp).not.toBe(language.alerts.mcpStdioConsentSessionHelp)
    })

    test('elsewhere it keeps the app restart text', () => {
        expect(sessionHelp()).toBe(language.alerts.mcpStdioConsentSessionHelp)
    })
})

describe('the host questions', () => {
    test('no locale question holds a blank line, so the dialog splits the details from the question in the right place', async () => {
        const tables = {
            en: (await import('src/lang/en')).languageEnglish,
            cn: (await import('src/lang/cn')).languageChinese,
            de: (await import('src/lang/de')).languageGerman,
            es: (await import('src/lang/es')).languageSpanish,
            ja: (await import('src/lang/ja')).languageJapanese,
            ko: (await import('src/lang/ko')).languageKorean,
            vi: (await import('src/lang/vi')).languageVietnamese,
            'zh-Hant': (await import('src/lang/zh-Hant')).languageChineseTraditional,
        }
        for (const [code, table] of Object.entries(tables)) {
            for (const key of ['mcpHostStdioConsentQuestion', 'mcpHostStdioModuleConsentQuestion'] as const) {
                const question = (table.alerts as Record<string, unknown>)[key]
                expect(typeof question, `${code} ${key}`).toBe('string')
                expect(question, `${code} ${key}`).not.toContain('\n\n')
            }
        }
    })

    test('the module and workspace names are quoted as escaped literals', () => {
        const spec = { command: 'npx', args: [], env: {} }
        expect(formatStdioConsent('a"b\u202e', spec, true).split('\n')[0])
            .toBe(language.alerts.mcpHostStdioModuleConsent('"a\\"b\\u202e"'))
        const view = { command: 'npx', args: [], plainEnv: [], secretNames: [] }
        expect(formatWorkspaceStdioConsent('w"s', 's"v', view, true).split('\n')[0])
            .toBe(language.alerts.mcpHostStdioConsent('"s\\"v"', '"w\\"s"'))
    })
})

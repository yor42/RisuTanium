// @vitest-environment happy-dom
/**
 * A reply stream that fails after some text ends the subtitle run with an alert: no subtitles are built from the half reply
 * and Run is offered again. MOCKED: the model request, the file pickers and the transcription endpoint.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    state: { db: { modules: [] as Array<Record<string, string | number>>, enabledModules: [] as string[], characters: [], personas: [], moduleIntergration: '', language: 'en', aiModel: 'test', useStreaming: true, openAIKey: 'key' } },
    alerts: [] as string[],
    request: vi.fn(),
    pickLLM: vi.fn(async () => ({ name: 'sound.mp3', data: new Uint8Array([1]) })),
    pickWhisper: vi.fn(async () => [new File(['audio'], 'sound.mp3', { type: 'audio/mp3' })]),
}))
vi.mock('src/ts/stores.svelte', () => ({
    DBState: h.state,
    selectedCharID: writable(-1),
    ReloadGUIPointer: writable(0),
}))
vi.mock('src/ts/storage/database.svelte', () => ({
    getDatabase: () => h.state.db,
    getCurrentCharacter: () => null,
    getCurrentChat: () => null,
}))
vi.mock('src/ts/util', () => ({
    checkPersonaBinded: () => false,
    selectSingleFile: h.pickLLM,
    selectFileByDom: h.pickWhisper,
    sleep: async () => {},
    asBuffer: (value: ArrayBuffer) => value,
}))
vi.mock('src/ts/alert', () => ({
    alertError: (value: string) => { h.alerts.push(value) },
    alertSelect: vi.fn(),
}))
vi.mock('src/ts/process/subtitleRequest', () => ({
    requestSubtitleModel: h.request,
}))
vi.mock('src/ts/parser/parser.svelte', () => ({
    risuChatParser: (value: string) => value,
}))
vi.mock('src/ts/model/modellist', () => ({
    getModelInfo: () => ({ flags: [] }),
    LLMFlags: { hasAudioInput: 'audio', hasVideoInput: 'video', hasStreaming: 'stream' },
}))
vi.mock('src/ts/secretRef', () => ({
    resolveSecret: async (value: string) => value,
    SecretRefError: class SecretRefError extends Error {},
}))
vi.mock('src/ts/globalApi.svelte', () => ({
    getLanguageCodes: () => [],
    AppendableBuffer: class AppendableBuffer {},
    downloadFile: vi.fn(),
}))
vi.mock('../UI/GUI/TextAreaInput.svelte', () => ({ default: () => {} }))

import { language } from 'src/lang'
import PlaygroundSubtitle from './PlaygroundSubtitle.svelte'

let app: ReturnType<typeof mount>
let target: HTMLElement
const originalFetch = globalThis.fetch
const originalPlay = HTMLMediaElement.prototype.play

/** A reply that gives one chunk of text and then fails, as a server error after text does. */
function brokenReply() {
    let sent = false
    return {
        type: 'streaming' as const,
        result: new ReadableStream<Record<string, string>>({
            pull(controller) {
                if (!sent) {
                    sent = true
                    controller.enqueue({ '0': '```\nWEBVTT\n\n00:00.000 --> 00:01.000\nhalf\n```' })
                    return
                }
                controller.error(new Error('HTTP Error: overloaded'))
            },
        }),
    }
}
async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 20))
    flushSync()
}
function runButton(): HTMLButtonElement | undefined {
    return Array.from(target.querySelectorAll('button')).find((item) => item.textContent?.trim() === language.run)
}
async function chooseWhisper(): Promise<void> {
    const select = Array.from(target.querySelectorAll('select')).find((item) => Array.from(item.options).some((option) => option.value === 'whisperLocal'))
    if(!select) throw new Error('mode select missing')
    select.selectedIndex = Array.from(select.options).findIndex((option) => option.value === 'whisper')
    const query = select.querySelector.bind(select)
    select.querySelector = ((selector: string) => selector === ':checked' ? select.options[select.selectedIndex] : query(selector)) as typeof select.querySelector
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
}
beforeEach(() => {
    h.alerts.length = 0
    h.request.mockReset()
    h.request.mockImplementation(async () => brokenReply())
    HTMLMediaElement.prototype.play = async () => {}
    globalThis.fetch = (async () => ({ text: async () => 'WEBVTT\n\n' } as Response)) as typeof fetch
    target = document.createElement('div')
    document.body.appendChild(target)
    app = mount(PlaygroundSubtitle, { target, props: {} })
    flushSync()
})
afterEach(async () => {
    await unmount(app)
    target.remove()
    globalThis.fetch = originalFetch
    HTMLMediaElement.prototype.play = originalPlay
})
describe('a subtitle reply that breaks off', () => {
    test.each(['llm', 'whisper'])('T24: %s mode alerts the message, builds no subtitles and offers Run again', async (name) => {
        if (name === 'whisper') {
            await chooseWhisper()
        }
        runButton()?.click()
        await settle()
        expect(h.request).toHaveBeenCalledTimes(1)
        expect(h.alerts).toEqual(['HTTP Error: overloaded'])
        expect(target.querySelector('video')).toBeNull()
        expect(runButton()).toBeDefined()
    })
})

// @vitest-environment jsdom
/**
 * T3-12: the runner page has no one to open a link for, so `openURL` returns before it reaches the tab opener. The page's own
 * link is the control: off the runner marker the same call opens the tab. The mutant "remove the marker return in openURL" turns
 * the first test red.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const page = vi.hoisted(() => ({ runner: true }))
vi.mock('./process/utility/schedules/runnerPage', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./process/utility/schedules/runnerPage')>()),
    isRunnerPage: () => page.runner,
}))

vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) },
}))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }) as never)
vi.mock('src/ts/storage/database.svelte', () => ({
    getDatabase: vi.fn(() => ({})), setDatabase: vi.fn(), presetTemplate: { name: 'test-preset' }, defaultSdDataFunc: vi.fn(() => ({})),
    appVer: 'test', appSubVer: 'test', getCurrentCharacter: vi.fn(),
}) as never)
vi.mock('src/ts/stores.svelte', () => ({
    DBState: { db: {} }, selectedCharID: writable(-1), selIdState: { selId: -1 }, alertStore: writable({ type: 'none', msg: '' }),
    MobileGUI: writable(false), botMakerMode: writable(false), loadedStore: writable(false), LoadingStatusState: { text: '' },
    ReloadGUIPointer: writable(0), bodyIntercepterStore: [], savingStoppedReason: writable(null), frozenSaveKeysStore: writable([]),
}) as never)
vi.mock('src/ts/alert', () => ({
    alertClear: vi.fn(), alertConfirm: vi.fn(async () => true), alertError: vi.fn(), alertWait: vi.fn(), alertMd: vi.fn(), alertNormal: vi.fn(),
    alertSelect: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(), alertNormalWait: vi.fn(), alertAddCharacter: vi.fn(),
    alertStore: writable({ type: 'none', msg: '' }), waitAlert: vi.fn(async () => {}),
}) as never)
vi.mock('src/ts/util', () => ({
    changeFullscreen: vi.fn(), checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    sleep: vi.fn(async () => {}), sleepForever: vi.fn(() => new Promise<void>(() => {})),
}) as never)
vi.mock('@tauri-apps/api/core', () => ({ convertFileSrc: vi.fn((p: string) => p), invoke: vi.fn(async () => undefined) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
import { openURL } from './globalApi.svelte'

afterEach(() => {
    vi.restoreAllMocks()
})

describe('openURL on the runner page', () => {
    test('the runner page opens nothing', () => {
        page.runner = true
        const open = vi.spyOn(window, 'open').mockImplementation(() => null)
        openURL('https://example.test/page')
        expect(open).not.toHaveBeenCalled()
    })

    test('any other page still opens an http link in a new opener-less tab', () => {
        page.runner = false
        const open = vi.spyOn(window, 'open').mockImplementation(() => null)
        openURL('https://example.test/page')
        expect(open).toHaveBeenCalledWith('https://example.test/page', '_blank', 'noopener')
    })
})

// @vitest-environment jsdom

/**
 * The icon controls of the REAL `ModuleMenu.svelte`: a picked picture is saved as an asset and named by the module, a
 * cancelled, refused or failed pick changes nothing, a pick that ends after the editor closed is dropped, and Remove
 * clears the icon. MOCKED: the picker, the asset save and its size limit (8 bytes), the alerts, the thumbnail component.
 * The other mocks are those of `ModuleMenu.fieldNames.svelte.test.ts`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { describe, test, expect, vi, afterEach, beforeEach } from 'vitest'
import { language } from 'src/lang'

//#region module mocks

const h = vi.hoisted(() => ({
    pick: vi.fn(),
    save: vi.fn(),
    alertError: vi.fn(),
    refused: vi.fn(),
}))

vi.mock(import('src/ts/storage/pickedAssetLimit'), async (importOriginal) => ({
    ...(await importOriginal()),
    reportRefusedAssets: h.refused,
}))
vi.mock('src/lib/Setting/Pages/Module/ModuleIcon.svelte', () => ({ default: () => {} }))

vi.mock(import('src/ts/storage/tauriByteTransport'), async (importOriginal) => ({
    ...(await importOriginal()),
    isAndroidTransport: () => false,
    statStoredSize: async () => 0,
}))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isMobile: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/util'), () => ({
    sleep: vi.fn(async () => {}),
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    decryptBuffer: vi.fn(async (d: unknown) => d),
    encryptBuffer: vi.fn(async (d: unknown) => d),
    selectSingleFile: vi.fn(async () => null),
    selectMultipleFile: vi.fn(async () => null),
    selectMultipleFileObjects: vi.fn(async () => null),
    selectSingleFileObject: h.pick,
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/globalApi.svelte'), () => {
    const stub: Record<string, unknown> = {
        downloadFile: vi.fn(async () => {}),
        getFileSrc: vi.fn(async (path: string) => 'src:' + path),
        saveAssetFromBlob: h.save,
        pickedAssetLimitBytes: vi.fn(async () => 8),
        forageStorage: {
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
        },
    }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/globalApi.svelte')
})

vi.mock(import('src/ts/alert'), () => ({
    alertNormal: vi.fn(),
    alertError: h.alertError,
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/gui/colorscheme'), () => ({
    defaultColorScheme: { bgcolor: '#000000' },
}) as unknown as typeof import('src/ts/gui/colorscheme'))

vi.mock(import('src/ts/process/memory/hypav3'), () => ({
    createHypaV3Preset: vi.fn((name: string, settings: unknown) => ({ name, settings })),
}) as unknown as typeof import('src/ts/process/memory/hypav3'))

vi.mock(import('src/ts/translator/presets'), () => ({
    normalizeTranslatorPresetState: vi.fn(),
}) as unknown as typeof import('src/ts/translator/presets'))

vi.mock(import('src/ts/polyfill'), () => ({
    safeStructuredClone: vi.fn((v: unknown) => JSON.parse(JSON.stringify(v))),
}) as unknown as typeof import('src/ts/polyfill'))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(async () => {}),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(async () => {}),
    readFile: vi.fn(async () => new Uint8Array()),
    BaseDirectory: { AppData: 0 },
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        disableHighlight: writable(false),
        popUpEditorStore: { open: false, value: '', mode: 'default', language: 'markdown' },
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('src/ts/gui/guisize', () => ({
    textAreaSize: writable(0),
    textAreaTextSize: writable(1),
}))
vi.mock('src/ts/gui/highlight', () => ({
    highlighter: vi.fn(),
    getNewHighlightId: vi.fn(() => 1),
    removeHighlight: vi.fn(),
    AllCBS: [],
}))
vi.mock('src/ts/hotkey', () => ({
    hotkeyMatches: vi.fn(() => false),
}))

vi.mock(import('src/ts/model/modellist'), async () => {
    const types = await import('src/ts/model/types')
    return {
        LLMFlags: types.LLMFlags,
        LLMFormat: types.LLMFormat,
        LLMTokenizer: types.LLMTokenizer,
    }
})

vi.mock('src/ts/rpack/rpack_js.js', () => ({
    encodeRPack: vi.fn(async (data: Uint8Array) => data),
    decodeRPack: vi.fn(async (data: Uint8Array) => data),
}))

vi.mock(import('src/ts/process/memory/busyActions'), () => ({
    beginBusy: vi.fn(() => ({ end: vi.fn() })),
}) as unknown as typeof import('src/ts/process/memory/busyActions'))

vi.mock(import('src/ts/process/lorebook.svelte'), () => ({
    convertExternalLorebook: vi.fn(() => []),
}) as unknown as typeof import('src/ts/process/lorebook.svelte'))

vi.mock(import('src/ts/process/scripts'), () => ({
    exportRegex: vi.fn(),
    importRegex: vi.fn(),
}) as unknown as typeof import('src/ts/process/scripts'))

vi.mock('src/lib/SideBars/LoreBook/LoreBookList.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/SideBars/Scripts/RegexList.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/SideBars/Scripts/TriggerList.svelte', () => ({ default: () => {} }))

//#endregion

import { DBState } from 'src/ts/stores.svelte'
import { setDatabase, type Database } from 'src/ts/storage/database.svelte'
import type { RisuModule } from 'src/ts/process/modules'
import { STAND_IN_ICON_KEY } from 'src/ts/process/moduleIcon'
import ModuleMenu from './ModuleMenu.svelte'

//#region helpers

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function settle(): Promise<void> {
    await sleep(20)
    flushSync()
}

let mounted: { target: HTMLElement, app: Record<string, unknown> }[] = []

function mountEditor(icon?: string): HTMLElement {
    const module: RisuModule = {
        name: 'Module', description: '', id: 'id-module', lorebook: [], regex: [], trigger: [],
        assets: [['clip', 'assets/c1.wav', 'wav']],
    }
    if (icon !== undefined) module.icon = icon
    setDatabase({
        modules: [module],
        plugins: [],
        useAdditionalAssetsPreview: false,
        pluginCustomStorage: {},
    } as unknown as Database)
    flushSync()
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(ModuleMenu, { target, props: { currentModule: DBState.db.modules[0] } }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return target
}

const part = (target: HTMLElement, name: string) => target.querySelector<HTMLButtonElement>(`[data-testid="${name}"]`)
const moduleNow = () => DBState.db.modules[0] as RisuModule
const picture = (bytes = 4) => new File([new Uint8Array(bytes)], 'icon.png')
const text = language.utility.manager.images

beforeEach(() => {
    h.pick.mockReset().mockResolvedValue(picture())
    h.save.mockReset().mockResolvedValue('assets/new.png')
    h.alertError.mockReset()
    h.refused.mockReset()
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

//#endregion

describe('the module icon controls', () => {
    test('a module without an icon offers Choose and no Remove; a pick sets the icon', async () => {
        const target = mountEditor()
        expect(part(target, 'module-icon-pick')!.textContent).toBe(text.chooseIcon)
        expect(part(target, 'module-icon-remove')).toBeNull()
        part(target, 'module-icon-pick')!.click()
        await settle()
        expect(moduleNow().icon).toBe('assets/new.png')
        expect(part(target, 'module-icon-pick')!.textContent).toBe(text.changeIcon)
        expect(part(target, 'module-icon-remove')!.textContent).toBe(text.removeIcon)
    })

    test('Remove clears the icon', async () => {
        const target = mountEditor('assets/old.png')
        part(target, 'module-icon-remove')!.click()
        await settle()
        expect(moduleNow().icon).toBe('')
        expect(part(target, 'module-icon-remove')).toBeNull()
    })

    test('the stand-in picture of an imported module counts as no icon', () => {
        const target = mountEditor(STAND_IN_ICON_KEY)
        expect(part(target, 'module-icon-pick')!.textContent).toBe(text.chooseIcon)
        expect(part(target, 'module-icon-remove')).toBeNull()
    })

    test('a cancelled pick and a picture over the limit change nothing', async () => {
        const target = mountEditor('assets/old.png')
        h.pick.mockResolvedValue(null)
        part(target, 'module-icon-pick')!.click()
        await settle()
        h.pick.mockResolvedValue(picture(9))
        part(target, 'module-icon-pick')!.click()
        await settle()
        expect(h.refused).toHaveBeenCalledTimes(1)
        expect(h.save).not.toHaveBeenCalled()
        expect(moduleNow().icon).toBe('assets/old.png')
    })

    test('the buttons stay enabled while the chooser is open and are disabled while the picture is saved', async () => {
        const target = mountEditor('assets/old.png')
        const answers: ((file: File | null) => void)[] = []
        h.pick.mockImplementation(() => new Promise<File | null>((resolve) => { answers.push(resolve) }))
        let finish!: (key: string) => void
        h.save.mockReturnValue(new Promise<string>((resolve) => { finish = resolve }))
        part(target, 'module-icon-pick')!.click()
        part(target, 'module-icon-pick')!.click()
        await settle()
        expect(answers).toHaveLength(2)
        expect(part(target, 'module-icon-pick')!.disabled).toBe(false)
        expect(part(target, 'module-icon-remove')!.disabled).toBe(false)
        answers[0](picture())
        await settle()
        expect(part(target, 'module-icon-pick')!.disabled).toBe(true)
        expect(part(target, 'module-icon-remove')!.disabled).toBe(true)
        // A second chooser that was already open starts no second save.
        answers[1](picture())
        await settle()
        expect(h.save).toHaveBeenCalledTimes(1)
        finish('assets/new.png')
        await settle()
        expect(moduleNow().icon).toBe('assets/new.png')
        expect(part(target, 'module-icon-pick')!.disabled).toBe(false)
    })

    test('a failed save shows its error, keeps the icon and lets the person try again', async () => {
        const target = mountEditor('assets/old.png')
        h.save.mockRejectedValue(new Error('disk full'))
        part(target, 'module-icon-pick')!.click()
        await settle()
        expect(h.alertError).toHaveBeenCalledTimes(1)
        expect(moduleNow().icon).toBe('assets/old.png')
        expect(part(target, 'module-icon-pick')!.disabled).toBe(false)
    })

    test('a save that ends after the editor closed does not write the module', async () => {
        const target = mountEditor('assets/old.png')
        let finish!: (key: string) => void
        h.save.mockReturnValue(new Promise<string>((resolve) => { finish = resolve }))
        part(target, 'module-icon-pick')!.click()
        await settle()
        expect(h.save).toHaveBeenCalledTimes(1)
        const { app } = mounted.pop()!
        await unmount(app as never)
        target.remove()
        finish('assets/new.png')
        await settle()
        expect(moduleNow().icon).toBe('assets/old.png')
    })
})

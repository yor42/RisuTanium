// @vitest-environment jsdom

/**
 * Mounts the real `ChatBody.svelte` with the real `trimMarkdown` (DOMPurify under jsdom), the real size cache and the
 * real deferred-image loader. Only `ParseMarkdown` is a held double, the stored size comes from a mocked stat, and the
 * image markup has the shape `parseAdditionalAssets` produces. A large asset image of an Android chat body keeps its
 * real `src` back until the app-wide queue grants it, and shows the same box as a pending image meanwhile.
 *
 * Labels: G = guard (passes before and after the change); the other rows fail on the base or under their mutant.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { clearChatBodyRenderCache } from './chatBodyRenderCache'
import ChatBodyBoundRootHarness from './ChatBodyBoundRootHarness.svelte'

//#region module mocks

interface Held {
    resolve: (value: string) => void
}

const h = vi.hoisted(() => ({
    parses: [] as Held[],
    transport: { android: true, sizes: {} as Record<string, number> },
}))

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} as Record<string, unknown> })
    return {
        DBState: state,
        selIdState: { selId: 0 },
        selectedCharID: writable(0),
        ReloadGUIPointer: writable(0),
        ReloadChatPointer: writable({} as Record<number, number>),
    }
})

vi.mock('src/ts/parser/parser.svelte', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/parser/parser.svelte')>()
    return {
        ...actual,
        ParseMarkdown: vi.fn(() => new Promise<string>((resolve) => { h.parses.push({ resolve }) })),
    }
})

vi.mock('src/ts/translator/translator', () => ({
    getLLMCache: async () => null,
    waitForTranslatorModules: async () => {},
    translateHTML: vi.fn(() => new Promise<string>(() => {})),
}))

vi.mock('src/ts/alert', () => ({
    alertError: vi.fn(),
    alertWait: vi.fn(),
}))

vi.mock('src/ts/storage/database.svelte', async () => {
    const stores = await import('src/ts/stores.svelte')
    type CharShape = { chats?: unknown[], chatPage?: number }
    const db = () => (stores.DBState as unknown as { db: Record<string, unknown> }).db
    const getCurrentCharacter = () => (db().characters as CharShape[] | undefined)?.[0]
    const getCurrentChat = () => {
        const char = getCurrentCharacter()
        return char?.chats?.[char.chatPage ?? 0]
    }
    return { appVer: '1234.5.67', getDatabase: db, getCurrentCharacter, getCurrentChat }
})

vi.mock('src/ts/process/modules', () => ({
    getModuleAssets: () => [],
    getModuleRegexScripts: () => [],
    moduleUpdate: () => {},
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: async (path: string) => 'http://asset.localhost/' + path,
    readImage: vi.fn(),
}))

vi.mock(import('src/ts/storage/tauriByteTransport'), async (importOriginal) => ({
    ...(await importOriginal()),
    isAndroidTransport: () => h.transport.android,
    statStoredSize: async (key: string) => h.transport.sizes[key] ?? 0,
}))

vi.mock('src/ts/process/files/inlays', () => ({ getInlayRender: vi.fn(async () => null) }))

//#endregion

import { DBState } from 'src/ts/stores.svelte'
import { addMetadataToElement, trimMarkdown } from 'src/ts/parser/parser.svelte'
import {
    DEFERRED_IMAGE_PLACEHOLDER_SRC, DEFERRED_IMAGE_SRC_ATTRIBUTE, androidAssetSizeVerdict, rememberWholeReadUrl, resetAssetUrlGateForTest,
} from 'src/ts/storage/assetUrlGate'
import { createDeferredImageLoader, holdWarmAsks, resetDeferredImagesForTest } from './deferredAssetImages'
import ChatBody from './ChatBody.svelte'

const MIB = 1024 * 1024
const URL_OF = (key: string) => 'http://asset.localhost/' + key

/** Reports every observed element as inside the margin, one microtask after `observe`. */
class AutoObserver {
    constructor(private callback: IntersectionObserverCallback) {}
    observe(element: Element) {
        queueMicrotask(() => this.callback([{ target: element, isIntersecting: true }] as never, this as never))
    }
    unobserve() {}
    disconnect() {}
}
Object.defineProperty(AutoObserver.prototype, 'scrollMargin', { get: () => '' })

const mounted: Array<{ target: HTMLElement, instance: Record<string, unknown> }> = []

function setDb(over: Record<string, unknown> = {}) {
    DBState.db = {
        translatorType: 'google',
        translator: 'ko',
        translatorInputLanguage: 'en',
        aiModel: 'gpt',
        autoTranslate: false,
        autoTranslateCachedOnly: false,
        translateBeforeHTMLFormatting: false,
        legacyTranslation: false,
        showTranslationLoading: false,
        newImageHandlingBeta: false,
        hideAllImages: false,
        characters: [{
            chaId: 'a', type: 'character', chatPage: 0, modules: [], customscript: [],
            chats: [{ id: 'cA', modules: [], message: [] }],
        }],
        modules: [],
        enabledModules: [],
        moduleIntergration: '',
        personas: [],
        ...over,
    } as never
}

/** Seeds like production: the size through the real probe, the URL through the registry `getFileSrc` fills. */
async function seed(key: string, mib: number) {
    h.transport.sizes[key] = mib * MIB
    await androidAssetSizeVerdict(key)
    rememberWholeReadUrl(URL_OF(key), key)
}

/** The markup `parseAdditionalAssets` returns for an asset image. */
const assetImage = (key: string) => `<img src="${URL_OF(key)}" alt="${key}" style="max-width:100%; "/>`

function baseProps(target: HTMLElement | null | undefined) {
    const props: Record<string, unknown> = {
        character: 'char',
        idx: 0,
        msgDisplay: 'FIRST',
        role: 'char',
        translated: false,
        translating: false,
        retranslate: false,
        renderRevision: 0,
        modelShortName: '',
    }
    if (target !== undefined) {
        props.bodyRoot = target
    }
    return props
}

function mountBody(withRoot = true) {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(ChatBody, { target, props: baseProps(withRoot ? target : undefined) as never }) as Record<string, unknown>
    flushSync()
    mounted.push({ target, instance })
    return { target, unmountBody: () => unmount(instance) }
}

async function flushAll() {
    for (let i = 0; i < 4; i++) {
        flushSync()
        await tick()
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
    flushSync()
}

async function answerParse(index: number, text: string) {
    h.parses[index].resolve(text)
    await flushAll()
}

const imgs = (target: HTMLElement) => Array.from(target.querySelectorAll('img'))
const realOf = (target: HTMLElement) => imgs(target).filter((img) => img.getAttribute('src')?.startsWith('http:'))
const loadAll = async (target: HTMLElement) => {
    const loading = realOf(target)
    for (const img of loading) {
        img.dispatchEvent(new Event('load'))
    }
    await flushAll()
}

beforeEach(() => {
    h.parses.length = 0
    h.transport.android = true
    h.transport.sizes = {}
    clearChatBodyRenderCache()
    resetAssetUrlGateForTest()
    resetDeferredImagesForTest()
    vi.stubGlobal('IntersectionObserver', AutoObserver)
    vi.spyOn(console, 'log').mockImplementation(() => {})
    setDb()
})

afterEach(async () => {
    for (const row of mounted.splice(0)) {
        await unmount(row.instance).catch(() => {})
        row.target.remove()
    }
    document.body.replaceChildren()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

const KEYS = ['one', 'two', 'three', 'four']

describe('four 60 MiB images in one message', () => {
    test('T4: one image has its real source, the rest wait, and each load admits the next', async () => {
        for (const key of KEYS) {
            await seed(key, 60)
        }
        const body = mountBody()
        await answerParse(0, KEYS.map(assetImage).join(''))

        expect(imgs(body.target)).toHaveLength(4)
        expect(realOf(body.target)).toHaveLength(1)
        for (const img of imgs(body.target).filter((i) => !realOf(body.target).includes(i))) {
            expect(img.getAttribute('src')).toBe(DEFERRED_IMAGE_PLACEHOLDER_SRC)
            expect(img.hasAttribute(DEFERRED_IMAGE_SRC_ATTRIBUTE)).toBe(true)
            expect(img.getAttribute('alt')).not.toBeNull()
        }

        for (let step = 1; step <= 3; step++) {
            await loadAll(body.target)
            expect(realOf(body.target)).toHaveLength(step + 1)
        }
        expect(body.target.querySelector(`[${DEFERRED_IMAGE_SRC_ATTRIBUTE}]`)).toBeNull()
    })

    test('T5: no image is marked noimage and all four show', async () => {
        for (const key of KEYS) {
            await seed(key, 60)
        }
        const body = mountBody()
        await answerParse(0, KEYS.map(assetImage).join(''))

        expect(realOf(body.target)).toHaveLength(1)
        expect(body.target.querySelector('[noimage]')).toBeNull()
        for (let step = 1; step <= 3; step++) {
            await loadAll(body.target)
            expect(body.target.querySelector('[noimage]')).toBeNull()
        }
        expect(realOf(body.target)).toHaveLength(4)
    })

    test('T6 G: off Android the body is the plain sanitized markup', async () => {
        h.transport.android = false
        for (const key of KEYS) {
            await seed(key, 60)
            rememberWholeReadUrl(URL_OF(key), key)
        }
        const markup = KEYS.map(assetImage).join('')
        const body = mountBody()
        await answerParse(0, markup)

        expect(body.target.innerHTML.replaceAll('<!---->', '')).toBe(addMetadataToElement(trimMarkdown(markup), ''))
        expect(realOf(body.target)).toHaveLength(4)
    })

    test('T7 G: images of 6 MiB all get their real source at once', async () => {
        for (const key of KEYS) {
            await seed(key, 6)
        }
        const body = mountBody()
        await answerParse(0, KEYS.map(assetImage).join(''))

        expect(realOf(body.target)).toHaveLength(4)
        expect(body.target.querySelector(`[${DEFERRED_IMAGE_SRC_ATTRIBUTE}]`)).toBeNull()
    })
})

describe('an unresolved image source, whatever the stored newImageHandlingBeta', () => {
    const withAsset = (flag: Record<string, unknown>) => setDb({
        ...flag,
        characters: [{
            chaId: 'a', type: 'character', chatPage: 0, modules: [], customscript: [],
            additionalAssets: [['hero.png', 'assets/hero-key', 'png']],
            chats: [{ id: 'cA', modules: [], message: [] }],
        }],
    })
    const cases: Array<[string, Record<string, unknown>]> = [
        ['false', { newImageHandlingBeta: false }],
        ['true', { newImageHandlingBeta: true }],
        ['absent', { newImageHandlingBeta: undefined }],
    ]

    test.each(cases)('R1: a bare <img src="name"> resolves to the asset with the stored flag %s', async (_label, flag) => {
        withAsset(flag)
        const body = mountBody()
        await answerParse(0, '<img src="hero.png">')

        const img = body.target.querySelector('img')
        expect(img?.hasAttribute('noimage')).toBe(false)
        expect(img?.getAttribute('src')).toBe(URL_OF('assets/hero-key'))
    })
})

describe('a chat body shown again after its images were read', () => {
    /** Mounts a body for the message slot `idx`, as `Chats` does for each row. */
    function mountRow(idx: number) {
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = { ...baseProps(target), idx }
        const instance = mount(ChatBody, { target, props: props as never }) as Record<string, unknown>
        flushSync()
        mounted.push({ target, instance })
        return { target, unmountBody: () => unmount(instance) }
    }

    test('TW4: a remounted body whose image was read lately waits for a slot while another message holds the queue', async () => {
        await seed('one', 60)
        await seed('two', 60)

        // Row 0 reads its image once, so the URL is warm, and then goes away; the render cache keeps its markup.
        const first = mountRow(0)
        await answerParse(0, assetImage('one'))
        expect(realOf(first.target)).toHaveLength(1)
        await loadAll(first.target)
        await first.unmountBody()

        // Row 1 holds the whole queue with a different image.
        const holder = mountRow(1)
        await answerParse(1, assetImage('two'))
        expect(realOf(holder.target)).toHaveLength(1)

        // Row 0 comes back from the render cache; its parse is still pending.
        const again = mountRow(0)
        await flushAll()
        expect(imgs(again.target)).toHaveLength(1)
        expect(realOf(again.target)).toHaveLength(0)
        expect(realOf(holder.target).length + realOf(again.target).length).toBe(1)

        await loadAll(holder.target)
        expect(realOf(again.target)).toHaveLength(1)
        expect(again.target.querySelector(`[${DEFERRED_IMAGE_SRC_ATTRIBUTE}]`)).toBeNull()
    })
})

describe('the sanitizer', () => {
    test('T8 G: another caller of trimMarkdown keeps every source', async () => {
        for (const key of KEYS) {
            await seed(key, 60)
        }
        const out = trimMarkdown(KEYS.map(assetImage).join(''))

        for (const key of KEYS) {
            expect(out).toContain(`src="${URL_OF(key)}"`)
        }
        expect(out).not.toContain(DEFERRED_IMAGE_SRC_ATTRIBUTE)
        expect(trimMarkdown(assetImage('one'), { deferLargeAssetImages: true })).toContain(DEFERRED_IMAGE_SRC_ATTRIBUTE)
    })

    test('T9: an author\'s own deferred attribute is dropped and never promoted', async () => {
        const authored = '<img data-risu-deferred-src="http://asset.localhost/x" alt=x>'
        expect(trimMarkdown(authored, { deferLargeAssetImages: true })).not.toContain(DEFERRED_IMAGE_SRC_ATTRIBUTE)

        const body = mountBody()
        await answerParse(0, authored)

        const img = body.target.querySelector('img')
        expect(img?.hasAttribute(DEFERRED_IMAGE_SRC_ATTRIBUTE)).toBe(false)
        expect(img?.hasAttribute('src')).toBe(false)
    })
})

describe('the wrapper binds after the markup is shown', () => {
    const SOURCE_PROPS = baseProps(undefined)

    /** A first body without a wrapper records the render cache; the next mount of the same row then shows the cached markup. */
    async function recordCache() {
        await seed('one', 60)
        const first = mountBody(false)
        await answerParse(0, assetImage('one'))
        expect(realOf(first.target)).toHaveLength(1)
        await first.unmountBody()
    }

    test('T16: a body mounted with a null wrapper promotes its cached image once the wrapper is set', async () => {
        await recordCache()
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = $state({ ...SOURCE_PROPS, bodyRoot: null as HTMLElement | null })
        const instance = mount(ChatBody, { target, props: props as never }) as Record<string, unknown>
        mounted.push({ target, instance })
        flushSync()

        const img = target.querySelector('img')
        expect(img?.getAttribute('src')).toBe(DEFERRED_IMAGE_PLACEHOLDER_SRC)

        props.bodyRoot = target
        await flushAll()
        expect(target.querySelector('img')?.getAttribute('src')).toBe(URL_OF('one'))
        expect(target.querySelector('img')?.hasAttribute(DEFERRED_IMAGE_SRC_ATTRIBUTE)).toBe(false)
    })

    test('T16a: the same through a real bind:this wrapper', async () => {
        await recordCache()
        const target = document.createElement('div')
        document.body.appendChild(target)
        const instance = mount(ChatBodyBoundRootHarness, { target, props: { bodyProps: SOURCE_PROPS as never } }) as Record<string, unknown>
        mounted.push({ target, instance })
        flushSync()
        await flushAll()

        expect(target.querySelector('img')?.getAttribute('src')).toBe(URL_OF('one'))
        expect(target.querySelector('img')?.hasAttribute(DEFERRED_IMAGE_SRC_ATTRIBUTE)).toBe(false)
    })

    test('T17 G: a body mounted without a wrapper prop never defers', async () => {
        await seed('one', 60)
        const body = mountBody(false)
        await answerParse(0, assetImage('one'))

        expect(body.target.querySelector('img')?.getAttribute('src')).toBe(URL_OF('one'))
        expect(body.target.querySelector(`[${DEFERRED_IMAGE_SRC_ATTRIBUTE}]`)).toBeNull()
    })
})

describe('a warm hold while the body is parsed', () => {
    /** Reports an element only when a test says so, so an observed image stays unrequested. */
    class HeldObserver {
        static instances: HeldObserver[] = []
        observed = new Set<Element>()
        constructor(private callback: IntersectionObserverCallback) {
            HeldObserver.instances.push(this)
        }
        observe(element: Element) { this.observed.add(element) }
        unobserve(element: Element) { this.observed.delete(element) }
        disconnect() { this.observed.clear() }
        fire(element: Element) {
            this.callback([{ target: element, isIntersecting: true }] as never, this as never)
        }
    }
    Object.defineProperty(HeldObserver.prototype, 'scrollMargin', { get: () => '' })

    const SOURCE_PROPS = baseProps(undefined)

    /** Reads `one` once so that its URL is warm: a cold body reaches the queue through the auto-reporting observer. */
    async function warmOne() {
        await seed('one', 9)
        const first = mountBody()
        await answerParse(0, assetImage('one'))
        await loadAll(first.target)
        await first.unmountBody()
    }

    /** A loader made before any hold with a warm URL of its own: it asks at once while no hold is active, and observes while one is. */
    async function makeGateProbe() {
        await seed('gate', 9)
        const probe = createDeferredImageLoader()
        const root = document.createElement('div')
        document.body.appendChild(root)
        const probeNode = () => {
            const img = document.createElement('img')
            img.setAttribute(DEFERRED_IMAGE_SRC_ATTRIBUTE, URL_OF('gate'))
            img.setAttribute('src', DEFERRED_IMAGE_PLACEHOLDER_SRC)
            img.setAttribute('loading', 'lazy')
            return img
        }
        const first = probeNode()
        root.replaceChildren(first)
        probe.scan(root)
        HeldObserver.instances[HeldObserver.instances.length - 1].fire(first)
        await flushAll()
        first.dispatchEvent(new Event('load'))
        await flushAll()
        return async () => {
            const node = probeNode()
            root.replaceChildren(node)
            probe.scan(root)
            await flushAll()
            const asked = node.getAttribute('src') === URL_OF('gate')
            if (asked) {
                node.dispatchEvent(new Event('load'))
                await flushAll()
            }
            root.replaceChildren()
            return !asked
        }
    }

    function mountHarness() {
        const target = document.createElement('div')
        document.body.appendChild(target)
        const instance = mount(ChatBodyBoundRootHarness, { target, props: { bodyProps: SOURCE_PROPS as never } }) as Record<string, unknown>
        mounted.push({ target, instance })
        flushSync()
        return target
    }

    test('CB1: a blank scan while the parse is pending does not end the hold; the image decided after the parse is observed, not asked', async () => {
        await warmOne()
        clearChatBodyRenderCache()
        vi.stubGlobal('IntersectionObserver', HeldObserver)
        const gateIsOn = await makeGateProbe()
        const release = holdWarmAsks()
        const target = mountHarness()
        await flushAll()
        release()
        expect(await gateIsOn()).toBe(true)

        await answerParse(h.parses.length - 1, assetImage('one'))
        const img = target.querySelector('img')
        expect(img?.getAttribute('src')).toBe(DEFERRED_IMAGE_PLACEHOLDER_SRC)
        expect(img?.hasAttribute(DEFERRED_IMAGE_SRC_ATTRIBUTE)).toBe(true)
        expect(HeldObserver.instances.some((observer) => img !== null && observer.observed.has(img))).toBe(true)
        expect(await gateIsOn()).toBe(false)
    })

    test('CB2: a body shown from the render cache scans rendered markup at mount, so the hold ends at its release without a parse', async () => {
        await warmOne()
        vi.stubGlobal('IntersectionObserver', HeldObserver)
        const gateIsOn = await makeGateProbe()
        const release = holdWarmAsks()
        const target = mountHarness()
        await flushAll()
        expect(target.querySelectorAll('img')).toHaveLength(1)
        expect(await gateIsOn()).toBe(true)

        release()
        expect(await gateIsOn()).toBe(false)
    })
})

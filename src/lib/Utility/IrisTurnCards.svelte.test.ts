// @vitest-environment jsdom
/**
 * The suggestion cards under an assistant turn, mounted over the real live reader and the real conversation store. Model text
 * reaches the page only as escaped text, and the Open chip changes the open character only when it is tapped.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

const h = vi.hoisted(() => ({ opened: [] as Array<[string, number]> }))

// The settings parser reads the model list; these tests suggest no model, so the list stays empty and the app graph behind it unloaded.
vi.mock('src/ts/model/modellist', () => ({ getModelList: () => [], getModelInfo: (id: string) => ({ id, name: id, fullName: id }), LLMFormat: {} }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => 0, requestSaveNow: () => {} }))
vi.mock('src/ts/characterPick', () => ({
    changeCharOrAlert: async (source: string, index: number) => { h.opened.push([source, index]); return true },
}))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [], modules: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})

import { DBState, selIdState } from 'src/ts/stores.svelte'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { assembled, conversation as codecConversation, dbWith, turn as codecTurn } from 'src/ts/storage/tests/store2/conversationFixtures'
import { roundTrip } from 'src/ts/storage/tests/store2/codecFixtures'
import { getSavedConversation, noteIrisCardLeft, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { registerWork } from 'src/ts/process/chatOrigin'
import { stubFromEntry } from 'src/ts/storage/store2/codec/stub'
import type { ShardEntry } from 'src/ts/storage/store2/format'
import { irisCardsMember, type IrisCardDraft } from 'src/ts/process/utility/conversations/irisCards'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import type { character } from 'src/ts/storage/database.svelte'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { moduleEntryFields } from 'src/ts/storage/store2/codec/modules'
import { moduleStubOf } from 'src/ts/storage/store2/moduleStubMatch'
import { createIrisCardSink } from 'src/ts/iris/irisCardSink'
import { evictIrisCards, storedItemJson } from 'src/ts/iris/irisCardLive'
import { irisFieldLabel, parseProposalArgs, snapshotProposal } from 'src/ts/iris/irisProposal'
import { callOwnedTool } from 'src/ts/iris/irisOwnedTools'
import IrisTurnCards from './IrisTurnCards.svelte'

const characters = (): Record<string, unknown>[] => DBState.db.characters as unknown as Record<string, unknown>[]

function fresh(chaId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        type: 'character', chaId, name: `Name ${chaId}`, desc: 'd0', firstMessage: 'f0', systemPrompt: 's0', creatorNotes: '', backgroundHTML: '', alternateGreetings: [], chats: [], chatPage: 0,
        customscript: [], globalLore: [], triggerscript: [], ...extra,
    }
}

function field(args: Record<string, unknown>, index = 0): IrisCardDraft {
    const owner = characters()[index] as unknown as character
    const parsed = parseProposalArgs(args, { chaId: owner.chaId, name: owner.name })
    if ('error' in parsed) throw new Error(parsed.error)
    const snapshot = snapshotProposal(owner, parsed.parsed)
    if ('error' in snapshot) throw new Error(snapshot.error)
    const sink = createIrisCardSink({ limit: 9, storedPending: 0, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
    expect(sink.sink(snapshot.proposal, { tool: 'iris-propose-character-edit', args })).toBe(true)
    return sink.items()[0]
}

function seed(...drafts: IrisCardDraft[]): void {
    const turns = [codecTurn('u1', 'user', 'suggest'), codecTurn('a1', 'assistant', 'proposed', { irisCards: irisCardsMember(drafts) })]
    const read = assembled(roundTrip(dbWith([codecConversation('c1', turns)])).first)
    ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = read as unknown as Conversation[]
}

const mounted: object[] = []

async function spinUntil(root: HTMLElement, ready: () => boolean, what: string): Promise<void> {
    const deadline = Date.now() + 5000
    while (!ready()) {
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}; rendered: ${JSON.stringify(root.textContent)}`)
        await new Promise((resolve) => setTimeout(resolve, 0))
        flushSync()
    }
}

async function show(ready?: (root: HTMLElement) => boolean, what = 'the card'): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(IrisTurnCards, { target, props: { conversationId: 'c1', turnId: 'a1' } }))
    flushSync()
    for (let spin = 0; spin < 20; spin++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        flushSync()
    }
    if (ready) await spinUntil(target, () => ready(target), what)
    return target
}

const lifecycleShown = (root: HTMLElement) => root.querySelector('[data-part="utility-iris-card-lifecycle"]') !== null
const textShown = (text: string) => (root: HTMLElement) => (root.textContent ?? '').includes(text)

const part = (root: HTMLElement, name: string) => root.querySelectorAll(`[data-part="${name}"]`)

beforeEach(() => {
    h.opened.length = 0
    resetConversationWriter()
    DBState.db.characters = [fresh('A', { name: 'Alice' })] as unknown as typeof DBState.db.characters
    ;(DBState.db as unknown as { modules: unknown[] }).modules = []
    selIdState.selId = 0
    evictIrisCards('c1')
})

afterEach(async () => {
    for (const instance of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.innerHTML = ''
    evictIrisCards('c1')
})

describe('T26 the suggestion cards of a turn', () => {
    test('a live card for the open character shows the plain-voice title and no Open chip', async () => {
        seed(field({ description: 'new desc' }))
        const root = await show()
        expect(root.textContent).toContain(fillLang(language.iris.assistantProposalTitle, { name: 'Alice' }))
        expect(root.textContent).not.toContain('Iris')
        expect(part(root, 'utility-iris-card-open')).toHaveLength(0)
    })

    test('a card for a character that is not open shows the open line and a chip that changes nothing until tapped', async () => {
        characters().push(fresh('B', { name: 'Bob' }))
        selIdState.selId = 1
        seed(field({ description: 'new desc' }))
        const root = await show()
        expect(root.textContent).toContain(language.iris.hybridCardOpenToApply)
        const chip = part(root, 'utility-iris-card-open')
        expect(chip).toHaveLength(1)
        expect(h.opened).toEqual([])
        ;(chip[0] as HTMLButtonElement).click()
        expect(h.opened).toEqual([['utility.irisCard', 0]])
    })

    test('a card whose character changed shows the changed line with Discard and no Apply', async () => {
        seed(field({ description: 'new desc' }))
        characters()[0].desc = 'edited'
        const root = await show()
        expect(root.textContent).toContain(language.iris.hybridCardChanged)
        expect(part(root, 'utility-iris-card-discard')).toHaveLength(1)
    })

    test('a store2 stub shows the not-resident line with the Open chip', async () => {
        seed(field({ description: 'new desc' }))
        characters()[0].coldstorage = 'unit-1'
        const root = await show()
        expect(root.textContent).toContain(language.iris.hybridCardNotResident)
        const chip = part(root, 'utility-iris-card-open')
        expect(chip).toHaveLength(1)
        expect(h.opened).toEqual([])
        ;(chip[0] as HTMLButtonElement).click()
        expect(h.opened).toEqual([['utility.irisCard', 0]])
    })

    test('an item of an unknown tool shows the newer-version line and no buttons', async () => {
        const turns = [codecTurn('u1', 'user', 's'), codecTurn('a1', 'assistant', 'p', { irisCards: { v: 1, items: [{ n: 1, state: 'pending', tool: 'iris-propose-future', target: { k: 'world', id: 'x' }, args: {}, fp: 'f' }] } })]
        const read = assembled(roundTrip(dbWith([codecConversation('c1', turns)])).first)
        ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = read as unknown as Conversation[]
        const root = await show()
        expect(root.textContent).toContain(language.iris.hybridCardNewer)
        expect(root.querySelectorAll('button')).toHaveLength(0)
    })

    // Compatibility guards for the layer that now shows these cards too: they pass before and after the side-chat layer, and
    // fail when the proposal reaches the page as markup (M18) or Show more skips the review mark (M18b).
    test('T23: a long background proposal stays literal text after Show more and creates no iframe, script or style', async () => {
        const hostile = '<iframe src="x"></iframe><script>window.__pwn=1</script><style>body{display:none}</style>' + 'x'.repeat(2500)
        seed(field({ backgroundEmbedding: hostile }))
        const root = await show()
        const more = root.querySelector<HTMLButtonElement>('[data-part="iris-proposal-toggle"][data-side="after"]')!
        expect(more).not.toBeNull()
        more.click()
        flushSync()
        expect(root.querySelector('iframe')).toBeNull()
        expect(root.querySelector('script')).toBeNull()
        expect(root.querySelector('style')).toBeNull()
        expect(root.textContent).toContain('<iframe src="x">')
        expect((window as unknown as { __pwn?: number }).__pwn).toBeUndefined()
    })

    test('T24: the tick waits for Show more on a long background and Apply waits for the tick; a short one needs no Show more', async () => {
        seed(field({ backgroundEmbedding: 'y'.repeat(2500) }))
        const root = await show()
        const box = root.querySelector<HTMLInputElement>('[data-part="iris-background-confirm"] input')!
        const apply = root.querySelector<HTMLButtonElement>('[data-part="iris-proposal-apply"]')!
        expect(box.disabled).toBe(true)
        expect(apply.disabled).toBe(true)
        root.querySelector<HTMLButtonElement>('[data-part="iris-proposal-toggle"][data-side="after"]')!.click()
        flushSync()
        expect(box.disabled).toBe(false)
        expect(apply.disabled).toBe(true)
        box.click()
        flushSync()
        expect(apply.disabled).toBe(false)
    })

    test('T24: a short background proposal enables the tick at once', async () => {
        seed(field({ backgroundEmbedding: '<p>short</p>' }))
        const root = await show()
        const box = root.querySelector<HTMLInputElement>('[data-part="iris-background-confirm"] input')!
        expect(box.disabled).toBe(false)
        expect(root.querySelector<HTMLButtonElement>('[data-part="iris-proposal-apply"]')!.disabled).toBe(true)
    })

    test('proposed markup is shown as escaped text and creates no element', async () => {
        seed(field({ description: '<img src=x onerror="window.__pwn=1"><b>bold</b>' }))
        const root = await show()
        expect(root.querySelector('img')).toBeNull()
        expect(root.querySelector('b')).toBeNull()
        expect(root.textContent).toContain('bold')
        expect((window as unknown as { __pwn?: number }).__pwn).toBeUndefined()
    })
})

describe('E5 the delete and create cards of a turn', () => {
    const lifecycle = (tool: string, target: IrisCardDraft['target'], args: Record<string, unknown>): IrisCardDraft => {
        const sink = createIrisCardSink({ limit: 9, storedPending: 0, toolLimits: { delete: 5, create: 5 }, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
        expect(sink.sink.storeLifecycle!({ tool, target, args })).toBe('stored')
        return sink.items()[0]
    }
    const deleteCard = (chaId: string) => lifecycle('iris-propose-character-delete', { k: 'character', id: chaId }, {})
    const createCard = (args: Record<string, unknown>) => lifecycle('iris-propose-character-create', { k: 'new-character' }, args)

    test('T17 a create card shows its fields as escaped text only, and Apply and Discard are offered', async () => {
        seed(createCard({ name: '<img src=x onerror="window.__pwn=1">Mira', description: '<b>bold</b> <script>window.__pwn=2</script>', greeting: '<i>hi</i>', lorebook: [{ comment: 'c' }] }))
        const root = await show(lifecycleShown, 'the create card')
        expect(root.querySelector('img')).toBeNull()
        expect(root.querySelector('b')).toBeNull()
        expect(root.querySelector('i')).toBeNull()
        expect(root.querySelector('script')).toBeNull()
        expect(root.textContent).toContain('<img src=x onerror="window.__pwn=1">Mira')
        expect(root.textContent).toContain('<b>bold</b>')
        expect(root.textContent).toContain(fillLang(language.iris.hybridPartsLore, { count: 1 }))
        expect((window as unknown as { __pwn?: number }).__pwn).toBeUndefined()
        expect(part(root, 'utility-iris-card-apply')).toHaveLength(1)
        expect(part(root, 'utility-iris-card-discard')).toHaveLength(1)
        expect(part(root, 'utility-iris-card-lifecycle')).toHaveLength(1)
    })

    test('T17 Discard of a create card decides it and shows the discard note', async () => {
        seed(createCard({ name: 'Mira' }))
        const root = await show(lifecycleShown, 'the create card')
        ;(part(root, 'utility-iris-card-discard')[0] as HTMLButtonElement).click()
        await spinUntil(root, () => (root.textContent ?? '').includes(language.iris.noteCreateDiscarded), 'the discard note')
        expect(root.textContent).toContain(language.iris.noteCreateDiscarded)
        expect(part(root, 'utility-iris-card-apply')).toHaveLength(0)
        expect(characters()).toHaveLength(1)
    })

    test('a delete card for the open character shows the title, the counts and the restore days; for another character it also shows the Open chip', async () => {
        ;(characters()[0] as { chats: unknown[], additionalAssets?: unknown }).chats = [{}, {}]
        seed(deleteCard('A'))
        const open = await show(lifecycleShown, 'the delete card')
        expect(open.textContent).toContain(fillLang(language.iris.hybridCardDeleteTitle, { name: 'Alice' }))
        expect(open.textContent).toContain(fillLang(language.iris.hybridCardDeleteCounts, { chats: 2, assets: 0 }))
        expect(open.textContent).toContain(fillLang(language.iris.hybridCardDeleteRestore, { days: 30 }))
        expect(part(open, 'utility-iris-card-open')).toHaveLength(0)
        expect(part(open, 'utility-iris-card-apply')).toHaveLength(1)

        for (const instance of mounted.splice(0)) await unmount(instance as never).catch(() => {})
        document.body.innerHTML = ''
        characters().push(fresh('B', { name: 'Bob' }))
        selIdState.selId = 1
        evictIrisCards('c1')
        const away = await show(textShown(language.iris.hybridCardOpenToApply), 'the open line')
        expect(away.textContent).toContain(language.iris.hybridCardOpenToApply)
        const chip = part(away, 'utility-iris-card-open')
        expect(chip).toHaveLength(1)
        ;(chip[0] as HTMLButtonElement).click()
        expect(h.opened).toEqual([['utility.irisCard', 0]])
    })

    test('T15 the delete facts are read again when the refresh key changes: a rename and a new chat show', async () => {
        seed(deleteCard('A'))
        const props = $state({ conversationId: 'c1', turnId: 'a1', refreshKey: '0' })
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push(mount(IrisTurnCards, { target, props }))
        await spinUntil(target, () => (target.textContent ?? '').includes(fillLang(language.iris.hybridCardDeleteCounts, { chats: 0, assets: 0 })), 'the delete facts')
        expect(target.textContent).toContain(fillLang(language.iris.hybridCardDeleteTitle, { name: 'Alice' }))
        expect(target.textContent).toContain(fillLang(language.iris.hybridCardDeleteCounts, { chats: 0, assets: 0 }))

        characters()[0].name = 'Renamed'
        ;(characters()[0] as { chats: unknown[] }).chats = [{}, {}, {}]
        props.refreshKey = '1'
        await spinUntil(target, () => (target.textContent ?? '').includes(fillLang(language.iris.hybridCardDeleteCounts, { chats: 3, assets: 0 })), 'the refreshed delete facts')
        expect(target.textContent).toContain(fillLang(language.iris.hybridCardDeleteTitle, { name: 'Renamed' }))
        expect(target.textContent).toContain(fillLang(language.iris.hybridCardDeleteCounts, { chats: 3, assets: 0 }))
    })

    test('a delete card for a store2 stub shows the not-resident line, never the facts', async () => {
        characters()[0].coldstorage = 'unit-1'
        seed(deleteCard('A'))
        const root = await show(textShown(language.iris.hybridCardNotResident), 'the not-resident line')
        expect(root.textContent).toContain(language.iris.hybridCardNotResident)
        expect(part(root, 'utility-iris-card-lifecycle')).toHaveLength(0)
    })
})
describe('E6 the settings and persona cards of a turn', () => {
    const ownedDraft = async (tool: string, args: Record<string, unknown>): Promise<IrisCardDraft> => {
        const held = createIrisCardSink({ limit: 9, storedPending: 0, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
        const out = await callOwnedTool(tool, args, { sink: held.sink })
        expect(held.items(), JSON.stringify(out)).toHaveLength(1)
        return held.items()[0]
    }
    const ownedShown = (root: HTMLElement) => root.querySelector('[data-part="utility-iris-card-owned"]') !== null
    const db = () => DBState.db as unknown as Record<string, unknown>

    beforeEach(() => {
        Object.assign(db(), {
            temperature: 80, maxResponse: 300, theme: '', lineHeight: 1.25, enabledModules: [],
            modules: [{ id: 'M1', name: 'Plain module' }, { id: 'M2', name: '<b>Wide</b> module', lowLevelAccess: true }],
            personas: [{ id: 'p1', name: 'Ann', personaPrompt: 'tall', note: 'n' }], selectedPersona: 0, username: 'Ann', personaPrompt: 'tall', userNote: 'n', userIcon: '',
        })
    })

    test('a settings card shows the title and each value before and after as text, with Apply and Discard and no Open chip', async () => {
        seed(await ownedDraft('iris-propose-settings-edit', { temperature: 90, enableModules: ['M1'] }))
        const root = await show(ownedShown, 'the settings card')
        expect(root.textContent).toContain(language.iris.settingsCardTitle)
        expect(root.textContent).toContain('90')
        expect(root.textContent).toContain(fillLang(language.iris.settingsModuleOn, { name: 'Plain module' }))
        expect(part(root, 'utility-iris-card-apply')).toHaveLength(1)
        expect(part(root, 'utility-iris-card-discard')).toHaveLength(1)
        expect(part(root, 'utility-iris-card-owned-lowlevel')).toHaveLength(0)
    })

    test('G-T4 a module name and a persona text with markup are shown as text and create no element', async () => {
        seed(await ownedDraft('iris-propose-settings-edit', { enableModules: ['M2'] }), await ownedDraft('iris-propose-persona-edit', { persona: 'p1', description: '<script>window.__pwn=3</script><b>x</b>' }))
        const root = await show((node) => node.querySelectorAll('[data-part="utility-iris-card-owned"]').length === 2, 'both cards')
        expect(root.querySelector('script')).toBeNull()
        expect(root.querySelector('b')).toBeNull()
        expect(root.textContent).toContain('<b>Wide</b> module')
        expect(root.textContent).toContain('<script>window.__pwn=3</script>')
        expect((window as unknown as { __pwn?: number }).__pwn).toBeUndefined()
    })

    test('S-T9 an enable of a module with Low Level Access shows the line next to the toggle; a plain one does not', async () => {
        seed(await ownedDraft('iris-propose-settings-edit', { enableModules: ['M2'] }))
        const root = await show(ownedShown, 'the settings card')
        expect(part(root, 'utility-iris-card-owned-lowlevel')).toHaveLength(1)
        expect(root.textContent).toContain(fillLang(language.iris.settingsModuleLowLevelOn, { name: '<b>Wide</b> module' }))
    })

    test('Discard of a persona card decides it, shows the discard note and leaves the persona as it was', async () => {
        seed(await ownedDraft('iris-propose-persona-edit', { persona: 'p1', note: 'new note' }))
        const root = await show(ownedShown, 'the persona card')
        expect(root.textContent).toContain(fillLang(language.iris.personaCardTitle, { name: 'Ann' }))
        ;(part(root, 'utility-iris-card-discard')[0] as HTMLButtonElement).click()
        await spinUntil(root, () => part(root, 'utility-iris-card-owned').length === 0, 'the decided card')
        expect(part(root, 'utility-iris-card-apply')).toHaveLength(0)
        expect((db().personas as Array<Record<string, unknown>>)[0].note).toBe('n')
    })
})

describe('UI2 the lifecycle cards: escaped text, labelled fields, destructive Apply and the stub title', () => {
    const lifecycle = (tool: string, target: IrisCardDraft['target'], args: Record<string, unknown>): IrisCardDraft => {
        const sink = createIrisCardSink({ limit: 9, storedPending: 0, toolLimits: { delete: 5, create: 5 }, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
        expect(sink.sink.storeLifecycle!({ tool, target, args })).toBe('stored')
        return sink.items()[0]
    }
    const deleteCard = (chaId: string) => lifecycle('iris-propose-character-delete', { k: 'character', id: chaId }, {})
    const createCard = (args: Record<string, unknown>) => lifecycle('iris-propose-character-create', { k: 'new-character' }, args)
    const RLO = String.fromCodePoint(0x202E)
    const ZWSP = String.fromCodePoint(0x200B)
    const card = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-part="utility-iris-card-lifecycle"]')!

    test('T7 bidi and invisible code points in a create card show as their code, never raw', async () => {
        seed(createCard({ name: `Mi${RLO}ra`, description: `de${RLO}sc`, greeting: `hi${ZWSP}there` }))
        const root = await show(lifecycleShown, 'the create card')
        const text = root.textContent ?? ''
        expect(text).toContain('Mi\\u202era')
        expect(text).toContain('de\\u202esc')
        expect(text).toContain('hi\\u200bthere')
        expect(text).not.toContain(RLO)
        expect(text).not.toContain(ZWSP)
    })

    test('T7 a delete title shows an invisible code point in the character name as its code', async () => {
        characters()[0].name = `Al${ZWSP}ice`
        seed(deleteCard('A'))
        const root = await show(lifecycleShown, 'the delete card')
        expect(root.textContent).toContain(fillLang(language.iris.hybridCardDeleteTitle, { name: 'Al\\u200bice' }))
        expect(root.textContent).not.toContain(ZWSP)
    })

    test('T7 a delete card keeps markup in a name as text and makes no element', async () => {
        characters()[0].name = '<img src=x onerror="window.__pwn=3">'
        seed(deleteCard('A'))
        const root = await show(lifecycleShown, 'the delete card')
        expect(root.querySelector('img')).toBeNull()
        expect(root.textContent).toContain('<img src=x onerror="window.__pwn=3">')
        expect((window as unknown as { __pwn?: number }).__pwn).toBeUndefined()
    })

    test('T8 the delete card is a named group whose Apply says "move to trash" and is described by the restore line', async () => {
        seed(deleteCard('A'))
        const root = await show(lifecycleShown, 'the delete card')
        const group = card(root)
        expect(group.getAttribute('role')).toBe('group')
        const title = root.querySelector(`[id="${group.getAttribute('aria-labelledby')}"]`)
        expect(title?.textContent).toBe(fillLang(language.iris.hybridCardDeleteTitle, { name: 'Alice' }))
        const apply = part(root, 'utility-iris-card-apply')[0] as HTMLButtonElement
        expect(apply.textContent).toBe(language.iris.hybridCardDeleteApply)
        const restore = root.querySelector(`[id="${apply.getAttribute('aria-describedby')}"]`)
        expect(restore?.textContent).toBe(fillLang(language.iris.hybridCardDeleteRestore, { days: 30 }))
    })

    test('T8 the create card is a named group whose Apply says "create character" and whose fields carry the field labels', async () => {
        seed(createCard({ name: 'Mira', description: 'About her', greeting: 'Hello' }))
        const root = await show(lifecycleShown, 'the create card')
        const group = card(root)
        expect(group.getAttribute('role')).toBe('group')
        const title = root.querySelector(`[id="${group.getAttribute('aria-labelledby')}"]`)
        expect(title?.textContent).toBe(fillLang(language.iris.hybridCardCreateTitle, { name: 'Mira' }))
        expect((part(root, 'utility-iris-card-apply')[0] as HTMLButtonElement).textContent).toBe(language.iris.hybridCardCreateApply)
        expect(root.textContent).toContain(irisFieldLabel('desc', undefined))
        expect(root.textContent).toContain(irisFieldLabel('firstMessageFix', undefined))
    })

    test('T8 a long description is cut with Show more, which reveals the whole escaped text and flips aria-expanded', async () => {
        const long = 'x'.repeat(450)
        seed(createCard({ name: 'Mira', description: long }))
        const root = await show(lifecycleShown, 'the create card')
        const toggle = card(root).querySelector<HTMLButtonElement>('button[aria-expanded]')!
        expect(toggle.getAttribute('aria-expanded')).toBe('false')
        expect(toggle.textContent).toBe(language.othersUi.showMore)
        const body = root.querySelector(`[id="${toggle.getAttribute('aria-controls')}"]`)!
        expect(body.textContent).toBe(`${'x'.repeat(400)}…`)
        toggle.click()
        flushSync()
        expect(toggle.getAttribute('aria-expanded')).toBe('true')
        expect(toggle.textContent).toBe(language.othersUi.showLess)
        expect(body.textContent).toBe(long)
    })

    test('T9 a stub delete row shows the trash suggestion title above the not-resident line, with Open and Discard and no counts', async () => {
        characters()[0].coldstorage = 'unit-1'
        characters()[0].name = `Al${ZWSP}ice`
        seed(deleteCard('A'))
        const root = await show(textShown(language.iris.hybridCardNotResident), 'the not-resident line')
        expect(root.textContent).toContain(fillLang(language.iris.hybridCardDeleteTitle, { name: 'Al\\u200bice' }))
        expect(root.textContent).toContain(language.iris.hybridCardNotResident)
        expect(part(root, 'utility-iris-card-open')).toHaveLength(1)
        expect(part(root, 'utility-iris-card-discard')).toHaveLength(1)
        expect(root.textContent).not.toContain(fillLang(language.iris.hybridCardDeleteCounts, { chats: 0, assets: 0 }))
    })

    test('T12 a delete card shows the writing line while a reply is registered for its character and drops it when the reply ends', async () => {
        seed(deleteCard('A'))
        const root = await show(lifecycleShown, 'the delete card')
        const line = (): Element | null => root.querySelector('[data-testid="iris-card-delete-writing"]')
        expect(line()).toBeNull()
        const handle = registerWork({ chaId: 'A', chatId: 'chat-1' }, undefined, 'reply')
        flushSync()
        expect(line()?.textContent).toBe(language.iris.hybridCardDeleteWriting)
        const apply = part(root, 'utility-iris-card-apply')[0] as HTMLButtonElement
        expect(apply.disabled).toBe(false)
        expect(apply.getAttribute('aria-describedby')).toContain(line()!.id)
        handle.end()
        flushSync()
        expect(line()).toBeNull()
    })

    test('T13 a reply for another character and a work registration show no writing line, and a create card never does', async () => {
        seed(deleteCard('A'))
        const root = await show(lifecycleShown, 'the delete card')
        const other = registerWork({ chaId: 'B', chatId: 'chat-1' }, undefined, 'reply')
        const work = registerWork({ chaId: 'A', chatId: 'chat-2' })
        flushSync()
        expect(root.querySelector('[data-testid="iris-card-delete-writing"]')).toBeNull()
        other.end()
        work.end()

        for (const instance of mounted.splice(0)) await unmount(instance as never).catch(() => {})
        document.body.innerHTML = ''
        evictIrisCards('c1')
        seed(createCard({ name: 'Mira' }))
        const created = await show(lifecycleShown, 'the create card')
        const handle = registerWork({ chaId: 'A', chatId: 'chat-1' }, undefined, 'reply')
        flushSync()
        expect(created.querySelector('[data-testid="iris-card-delete-writing"]')).toBeNull()
        handle.end()
    })

    test('T14 a store2 stub delete row shows the chat count the stub keeps, not the placeholder chat', async () => {
        const entry = { u: 'unit-A', type: 'character', name: 'Alice', image: '', chaId: 'A', creatorNotes: '', chatPage: 0, firstMsgIndex: 0, tags: [], creator: '', chats: [{}, {}, {}] } as unknown as ShardEntry
        characters()[0] = stubFromEntry(entry) as unknown as Record<string, unknown>
        seed(deleteCard('A'))
        const root = await show(textShown(language.iris.hybridCardNotResident), 'the not-resident line')
        expect(root.querySelector('[data-testid="iris-card-stub-chats"]')?.textContent).toBe(fillLang(language.iris.hybridCardDeleteChats, { chats: 3 }))
    })

    test('T18 in a read-only conversation Apply and Discard are disabled and one line says why', async () => {
        seed(field({ description: 'new desc' }), deleteCard('A'))
        ;(getSavedConversation('c1')!.record as unknown as Record<string, unknown>).mode = 'future'
        const root = await show(lifecycleShown, 'the delete card')
        await spinUntil(root, () => part(root, 'iris-proposal-apply').length === 1, 'the field card')
        const buttons = [...part(root, 'utility-iris-card-apply'), ...part(root, 'utility-iris-card-discard'), ...part(root, 'iris-proposal-apply'), ...part(root, 'iris-proposal-discard')] as HTMLButtonElement[]
        expect(buttons.length).toBeGreaterThanOrEqual(3)
        expect(buttons.every((button) => button.disabled)).toBe(true)
        expect(root.querySelectorAll('[data-testid="iris-cards-read-only"]')).toHaveLength(1)
        expect(root.querySelector('[data-testid="iris-cards-read-only"]')?.textContent).toBe(language.iris.hybridCardsReadOnly)
    })

    test('C a runnable conversation shows no read-only line and its buttons are enabled', async () => {
        seed(deleteCard('A'))
        const root = await show(lifecycleShown, 'the delete card')
        expect(root.querySelector('[data-testid="iris-cards-read-only"]')).toBeNull()
        expect((part(root, 'utility-iris-card-apply')[0] as HTMLButtonElement).disabled).toBe(false)
    })
    test('a stub module card shows the Load module chip and Discard, no not-resident line and no Open chip', async () => {
        const resident = { id: 'M1', name: 'Mod', description: 'd', lorebook: [], regex: [] }
        const stub = moduleStubOf({ ...moduleEntryFields(resident as unknown as JsonObject), unit: ['u1', 10, 0], al: ['a1', 0, 0, 1], il: null })
        ;(DBState.db as unknown as { modules: unknown[] }).modules = [stub]
        characters()[0].modules = ['M1']
        seed({ tool: 'iris-propose-module-edit', target: { k: 'module', id: 'M1', cha: 'A' }, args: { name: 'Renamed' }, fp: 'fp' })
        const root = await show((el) => el.querySelector('[data-part="utility-iris-card-load"]') !== null, 'the Load module chip')
        expect(part(root, 'utility-iris-card-load')).toHaveLength(1)
        expect(root.textContent).toContain(language.iris.moduleLoadToApply)
        expect(root.textContent).not.toContain(language.iris.hybridCardNotResident)
        expect(part(root, 'utility-iris-card-open')).toHaveLength(0)
        expect(part(root, 'utility-iris-card-discard')).toHaveLength(1)
    })

    test('T9 a stub field-card row shows no delete title', async () => {
        seed(field({ description: 'new desc' }))
        characters()[0].coldstorage = 'unit-1'
        const root = await show(textShown(language.iris.hybridCardNotResident), 'the not-resident line')
        expect(root.textContent).not.toContain(fillLang(language.iris.hybridCardDeleteTitle, { name: 'Alice' }))
    })
})
describe('what a schedule left on a card', () => {
    const leftLine = (root: HTMLElement) => [...part(root, 'utility-iris-card-left')].map((node) => node.textContent)
    const fullLine = (root: HTMLElement) => part(root, 'utility-iris-cards-full')

    test('a card without a reason and a reply without a limit show neither line', async () => {
        seed(field({ description: 'new desc' }))
        const root = await show()
        expect(leftLine(root)).toEqual([])
        expect(fullLine(root)).toHaveLength(0)
    })

    test.each([
        ['changed', 'cardLeftChanged'], ['editor', 'cardLeftEditor'], ['busy', 'cardLeftBusy'], ['private', 'cardLeftPrivate'],
        ['permission', 'cardLeftPermission'], ['undo', 'cardLeftUndo'], ['failed', 'cardLeftFailed'],
        ['overtaken', 'cardLeftOvertaken'],
    ] as const)('the reason %s shows its own line under the card', async (reason, key) => {
        seed(field({ description: 'new desc' }))
        expect(noteIrisCardLeft('c1', 'a1', 1, reason, storedItemJson('c1', 'a1', 1)!).ok).toBe(true)
        const root = await show((node) => part(node, 'utility-iris-card-left').length > 0)
        expect(leftLine(root)).toEqual([language.iris[key]])
    })

    test('a reply that hit the limit says so once', async () => {
        const turns = [codecTurn('u1', 'user', 'suggest'), codecTurn('a1', 'assistant', 'proposed', { irisCards: irisCardsMember([field({ description: 'new desc' })], true) })]
        const read = assembled(roundTrip(dbWith([codecConversation('c1', turns)])).first)
        ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = read as unknown as Conversation[]
        const root = await show((node) => fullLine(node).length > 0)
        expect(fullLine(root)).toHaveLength(1)
        expect(fullLine(root)[0].textContent).toBe(language.iris.cardsFull)
    })
})

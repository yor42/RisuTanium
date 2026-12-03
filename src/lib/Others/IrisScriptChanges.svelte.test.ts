// @vitest-environment jsdom
/**
 * The script card, mounted for real inside IrisProposalCard: Apply stays disabled until the confirmation box is
 * ticked, the box stays locked until every long change was opened in full, and code is shown escaped. The proposals
 * are made by the real snapshot over plain characters; only the stores are doubles.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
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

import IrisProposalCard from './IrisProposalCard.svelte'
import type { IrisCard } from 'src/ts/iris/irisSession.svelte'
import type { character } from 'src/ts/storage/database.svelte'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { LUA_ROW, V1, type Row } from 'src/ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { parseScriptArgs, snapshotScriptProposal } from 'src/ts/iris/irisScriptProposal'
import type { IrisScriptProposal } from 'src/ts/iris/irisScriptKind'
import { scriptReviewReady } from 'src/ts/iris/irisScriptReview.svelte'

function luaOwner(code: string, extra: Record<string, unknown> = {}): character {
    const list: Row[] = [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code }] }, V1('R1')]
    return { type: 'character', chaId: 'cha-a', name: 'Alice', desc: 'd', chats: [], chatPage: 0, triggerscript: list, ...extra } as unknown as character
}

function made(owner: character, args: unknown): IrisScriptProposal {
    const parsed = parseScriptArgs(args, { chaId: 'cha-a', name: 'Alice' })
    if (parsed.ok === false) {
        throw new Error(parsed.error)
    }
    const snapshot = snapshotScriptProposal(owner, parsed.parsed)
    if (snapshot.ok === false) {
        throw new Error(snapshot.error)
    }
    return snapshot.proposal
}

const lines = (count: number, tag: string): string => Array.from({ length: count }, (_, i) => `${tag} ${i}`).join('\n')

const mounted: object[] = []

function show(proposal: IrisScriptProposal, state: IrisCard['state'] = 'pending'): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const card = Object.freeze({ proposal, state, message: '' }) as IrisCard
    mounted.push(mount(IrisProposalCard, { target, props: { card, running: false, applyingAny: false, onapply: () => {}, ondiscard: () => {} } }))
    flushSync()
    return target
}

afterEach(async () => {
    for (const instance of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.innerHTML = ''
})

const part = (root: HTMLElement, name: string): HTMLElement | null => root.querySelector(`[data-part="${name}"]`)
const apply = (root: HTMLElement): HTMLButtonElement => part(root, 'iris-proposal-apply') as HTMLButtonElement
const box = (root: HTMLElement): HTMLInputElement => root.querySelector('[data-part="iris-code-confirm"] input') as HTMLInputElement

describe('the script card', () => {
    test('T3 a short change: Apply is disabled until the box is ticked, and the box is unlocked from the start', () => {
        const proposal = made(luaOwner('print(1)'), { lua: 'print(2)' })
        expect(proposal.changes[0].view.long).toBe(false)
        const root = show(proposal)
        expect(apply(root).disabled).toBe(true)
        expect(box(root).disabled).toBe(false)
        box(root).click()
        flushSync()
        expect(box(root).checked).toBe(true)
        expect(apply(root).disabled).toBe(false)
        expect(scriptReviewReady(proposal)).toBe(true)
    })

    test('T3 a long change: the box is locked with its hint until Show full code is opened; then ticking enables Apply', () => {
        const proposal = made(luaOwner(lines(3000, 'old')), { lua: lines(3000, 'new') })
        expect(proposal.changes[0].view.long).toBe(true)
        const root = show(proposal)
        expect(box(root).disabled).toBe(true)
        expect(box(root).getAttribute('aria-describedby')).toBe(part(root, 'iris-code-hint')?.id)
        expect(part(root, 'iris-code-hint')?.textContent).toBe(language.iris.codeConfirmLocked)
        box(root).click()
        flushSync()
        expect(box(root).checked).toBe(false)
        expect(apply(root).disabled).toBe(true)

        ;(part(root, 'iris-code-full-toggle') as HTMLButtonElement).click()
        flushSync()
        const full = part(root, 'iris-code-full') as HTMLElement
        expect(full.textContent).toContain('new 2999')
        expect(full.className).toContain('max-h-[50vh]')
        expect(full.className).toContain('overflow-y-auto')
        expect(box(root).disabled).toBe(false)
        expect(part(root, 'iris-code-hint')).toBeNull()
        box(root).click()
        flushSync()
        expect(apply(root).disabled).toBe(false)
    })

    test('T3 the box is absent when the card is not pending, and the Low Level Access line shows on or off', () => {
        const done = show(made(luaOwner('print(1)'), { lua: 'print(2)' }), 'applied')
        expect(done.querySelector('[data-part="iris-code-confirm"]')).toBeNull()
        const on = show(made(luaOwner('print(1)', { lowLevelAccess: true }), { lua: 'print(2)' }))
        expect(part(on, 'iris-code-lowlevel')?.textContent?.trim()).toBe(language.iris.codeLowLevelOn)
        const off = show(made(luaOwner('print(1)'), { lua: 'print(2)' }))
        expect(part(off, 'iris-code-lowlevel')?.textContent?.trim()).toBe(language.iris.codeLowLevelOff)
    })

    test('T3 the default view lists the changed lines with gutter markers and its size line', () => {
        const root = show(made(luaOwner('a\nb\nc'), { lua: 'a\nB\nc' }))
        const rows = Array.from(root.querySelectorAll('[data-part="iris-code-line"]')).map((row) => row.textContent?.replace(/\s+/g, ' ').trim())
        expect(rows).toEqual(['a', `- ${language.iris.codeRemoved} b`, `+ ${language.iris.codeAdded} B`, 'c'])
        expect(part(root, 'iris-code-size')?.textContent).toContain('5')
    })

    test('the labels come from the language keys and the frozen position and name, never from the English label', () => {
        const owner = luaOwner('print(1)')
        const v1Owner = { ...owner, triggerscript: [V1('R0'), V1('R1')] } as unknown as character
        const base = made(v1Owner, { edit: [{ index: 1, trigger: { ...V1('R1'), comment: 'renamed' } }], add: [{ ...V1('x'), comment: 'New one' }] })
        const relabelled = Object.freeze({
            ...base,
            changes: Object.freeze(base.changes.map((change) => Object.freeze({ ...change, label: 'ENGLISH LITERAL', name: change.op === 'add' ? '' : 'Na\u202Eme', position: 7 }))),
        }) as IrisScriptProposal
        const labels = Array.from(show(relabelled).querySelectorAll('[data-part="iris-code-label"]')).map((node) => node.textContent)
        expect(labels).toEqual([
            fillLang(language.iris.scriptEdit, { position: 7, name: 'Na\\u202eme' }),
            fillLang(language.iris.scriptAdd, { name: language.iris.scriptUnnamed }),
        ])
        const lua = Array.from(show(made(owner, { lua: 'print(2)' })).querySelectorAll('[data-part="iris-code-label"]')).map((node) => node.textContent)
        expect(lua).toEqual([language.iris.scriptLua])
        const del = Array.from(show(made(owner, { delete: [1] })).querySelectorAll('[data-part="iris-code-label"]')).map((node) => node.textContent)
        expect(del).toEqual([fillLang(language.iris.scriptDelete, { position: 1, name: 'R1' })])
    })

    test('T16 a reordering, an invisible character and a carriage return render as their codes', () => {
        const root = show(made(luaOwner('x'), { lua: 'a\u202Eb\u200Bc\rd' }))
        const text = root.textContent ?? ''
        expect(text).toContain('a\\u202eb\\u200bc\\u000dd')
        expect(text).not.toContain('\u202E')
        expect(text).not.toContain('\u200B')
        expect(text).not.toContain('\r')
    })

    test('F3 the full code box renders a reordering, an invisible character and a carriage return as their codes', () => {
        const root = show(made(luaOwner('x'), { lua: 'a‮b​c\rd' }))
        ;(part(root, 'iris-code-full-toggle') as HTMLButtonElement).click()
        flushSync()
        const full = part(root, 'iris-code-full')?.textContent ?? ''
        expect(full).toContain('a\\u202eb\\u200bc\\u000dd')
        expect(full).not.toContain('‮')
        expect(full).not.toContain('​')
        expect(full).not.toContain('\r')
    })
})

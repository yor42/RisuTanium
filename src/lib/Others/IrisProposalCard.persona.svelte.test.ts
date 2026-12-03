// @vitest-environment jsdom
/**
 * The suggestion card title follows the voice (#1244). The real component is mounted with a hand-built proposal. U4 fails on the base:
 * the card there ignores the `persona` prop and always names Iris.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))

import IrisProposalCard from './IrisProposalCard.svelte'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import type { IrisCard } from 'src/ts/iris/irisSession.svelte'
import type { IrisChange, IrisProposal } from 'src/ts/iris/irisProposal'
import type { IrisPersona } from 'src/ts/iris/irisPersona'

function cardOf(): IrisCard {
    const change = Object.freeze({
        kind: 'field' as const, arg: 'description' as const, path: 'desc' as const, label: 'Field',
        before: Object.freeze({ had: true as const, value: 'old' }), after: 'new',
        beforeSize: Object.freeze({ chars: 3, lines: 1 }), afterSize: Object.freeze({ chars: 3, lines: 1 }),
    }) as IrisChange
    const proposal: IrisProposal = Object.freeze({
        id: 'p', key: 'dialogue:A', chaId: 'A', characterName: 'Alice', changes: Object.freeze([change]),
        addedHosts: Object.freeze([] as string[]), addedMore: 0,
    }) as IrisProposal
    return Object.freeze({ proposal, state: 'pending' as const, message: '' }) as IrisCard
}

const mounted: object[] = []

function show(persona?: IrisPersona): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const props = { card: cardOf(), running: false, applyingAny: false, onapply: () => {}, ondiscard: () => {}, ...(persona ? { persona } : {}) }
    mounted.push(mount(IrisProposalCard, { target, props }))
    flushSync()
    return target
}

afterEach(async () => {
    for (const instance of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.innerHTML = ''
})

describe('U4 the suggestion card title', () => {
    test('the plain voice titles the card with the assistant wording and never names Iris', () => {
        const root = show('plain')
        expect(root.textContent).toContain(fillLang(language.iris.assistantProposalTitle, { name: 'Alice' }))
        expect(root.textContent).toContain('Assistant suggests changes to Alice')
        expect(root.textContent).not.toContain('Iris')
    })

    test('guard: the default and the Iris voice keep the Iris title', () => {
        for (const persona of [undefined, 'iris' as const]) {
            const root = show(persona)
            expect(root.textContent).toContain(fillLang(language.iris.proposalTitle, { name: 'Alice' }))
            expect(root.textContent).not.toContain('Assistant suggests')
        }
    })
})

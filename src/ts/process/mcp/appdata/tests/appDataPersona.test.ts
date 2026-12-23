/**
 * The persona kind of app_list and app_read: only name, id, description and note; the selected persona from the mirror; an
 * id held twice not listed; every text through the redactor; the same resolver the Iris persona tool uses; and no run, no
 * persona.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))

import { newToolLoop } from 'src/ts/process/request/toolLoop'
import { AppDataClient } from '../appDataClient'
import { UNAVAILABLE } from '../appDataRun'
import { listablePersonas, personaFactsAt } from '../appDataAdmit'
import { resolvePersona } from '../appDataResolve'
import { CONNECTION_KEY, makeCharacter } from './fixtures'
import { install, resultOf, startRun, subjectOf, textOf } from './clientFixtures'

const client = new AppDataClient()

const PERSONAS = () => [
    { id: 'p1', name: 'Ann', personaPrompt: 'entry description', note: 'entry note', icon: 'i1', largePortrait: true, embeddedModule: { id: 'm' }, risutaniumPersonaModules: ['x'] },
    { id: 'p2', name: 'Bob', personaPrompt: 'bob description', note: 'bob note', icon: 'i2' },
]
const MIRROR = { selectedPersona: 0, username: 'Ann (mirror)', personaPrompt: 'mirror description', userNote: 'mirror note', userIcon: 'icon' }

function setup(extra: object = {}) {
    const a = makeCharacter({ name: 'Alice' })
    install([a], { personas: PERSONAS(), ...MIRROR, ...extra })
    return { a, run: startRun(a) }
}

describe('PR-T2 what a persona read returns', () => {
    test('info holds name, id, description and note, the selected persona from the mirror, and nothing else', async () => {
        const { run } = setup()
        const out = await client.callTool('app_read', { kind: 'persona', id: 'p1', part: 'info' }, run)
        const text = textOf(out)
        expect(text).toContain('Ann (mirror)')
        expect(text).toContain('mirror description')
        expect(text).toContain('mirror note')
        expect(text).toContain('p1')
        for (const absent of ['entry description', 'entry note', 'i1', 'embeddedModule', 'risutaniumPersonaModules', 'largePortrait', 'icon']) {
            expect(text, absent).not.toContain(absent)
        }
        expect(Object.keys(resultOf(out))).toContain('text')
    })

    test('a persona that is not selected is read from its entry', async () => {
        const { run } = setup()
        const text = textOf(await client.callTool('app_read', { kind: 'persona', id: 'Bob', part: 'info' }, run))
        expect(text).toContain('bob description')
        expect(text).toContain('bob note')
        expect(text).not.toContain('i2')
    })

    test('an unknown part is refused', async () => {
        const { run } = setup()
        expect(textOf(await client.callTool('app_read', { kind: 'persona', id: 'p1', part: 'icon' }, run))).toMatch(/^Error/)
    })

    test('PR-T4 the text goes through the redactor: a configured key in a description never reaches the model', async () => {
        const { run } = setup({ personas: [{ id: 'p1', name: 'Ann', personaPrompt: `the key is ${CONNECTION_KEY}`, note: '' }], selectedPersona: 1 })
        const text = textOf(await client.callTool('app_read', { kind: 'persona', id: 'p1', part: 'info' }, run))
        expect(text).not.toContain(CONNECTION_KEY)
    })
})

describe('PR-T1 what a persona list returns', () => {
    test('the personas are listed by id and shown name; an id held twice and an entry without an id are not', async () => {
        const { run } = setup({ personas: [...PERSONAS(), { id: 'p3', name: 'X', personaPrompt: '', note: '' }, { id: 'p3', name: 'Y', personaPrompt: '', note: '' }, { name: 'No id', personaPrompt: '', note: '' }] })
        const result = resultOf(await client.callTool('app_list', { kind: 'persona' }, run))
        const names = JSON.stringify(result)
        expect(names).toContain('p1')
        expect(names).toContain('p2')
        expect(names).not.toContain('p3')
        expect(names).not.toContain('No id')
        expect(names).toContain('Ann (mirror)')
        expect(names).not.toContain('entry description')
    })

    test('listing exposes no icon and no module reference', async () => {
        const { run } = setup()
        const text = textOf(await client.callTool('app_list', { kind: 'persona' }, run))
        for (const absent of ['i1', 'i2', 'embeddedModule', 'risutaniumPersonaModules']) {
            expect(text, absent).not.toContain(absent)
        }
    })
})

describe('PR-T3 no run, no persona', () => {
    test('an unregistered or missing run gets the unavailable answer for both tools', async () => {
        const { a } = setup()
        for (const [tool, args] of [['app_list', { kind: 'persona' }], ['app_read', { kind: 'persona', id: 'p1', part: 'info' }]] as const) {
            const unregistered = newToolLoop(new AbortController().signal)
            expect(textOf(await client.callTool(tool, args, { subject: subjectOf(a), toolLoop: unregistered }))).toBe(UNAVAILABLE)
            expect(textOf(await client.callTool(tool, args))).toBe(UNAVAILABLE)
        }
    })
})

describe('PR-T5 the one resolver', () => {
    test('an id wins over a shown name, a name matching two personas is ambiguous and none is none', () => {
        const db = { personas: [{ id: 'Bob', name: 'Ann', personaPrompt: '', note: '' }, { id: 'p2', name: 'Bob', personaPrompt: '', note: '' }, { id: 'p3', name: 'Twin', personaPrompt: '', note: '' }, { id: 'p4', name: 'Twin', personaPrompt: '', note: '' }], selectedPersona: 0, username: 'Ann', personaPrompt: '', userNote: '' }
        const byId = resolvePersona('Bob', db)
        expect(byId.status === 'one' && byId.item.id).toBe('Bob')
        const twin = resolvePersona('Twin', db)
        expect(twin.status).toBe('ambiguous')
        expect(resolvePersona('nobody', db).status).toBe('none')
    })

    test('the facts of the list and of the resolver are the same', () => {
        const db = { personas: PERSONAS(), ...MIRROR }
        const listed = listablePersonas(db)
        expect(listed.map((item) => item.persona)).toEqual([personaFactsAt(db, 0), personaFactsAt(db, 1)])
    })
})

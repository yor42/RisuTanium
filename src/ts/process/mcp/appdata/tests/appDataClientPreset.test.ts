/**
 * Preset reads through the client: every preset is listed and readable through an allow-list of prompt fields with no
 * question asked, no secret-capable field is composed, the active preset shows what a save would store now, and a read
 * changes nothing. Runs the real client; only the stores and the key vault are doubles.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))

import { DBState } from 'src/ts/stores.svelte'
import type { botPreset } from 'src/ts/storage/database.svelte'
import { AppDataClient } from '../appDataClient'
import { REFUSAL } from '../appDataRun'
import { CONNECTION_KEY, PRESET_KEY, makeCharacter } from './fixtures'
import { install, resultOf, startRun, textOf } from './clientFixtures'
import { PRESET_SECRETS, makePreset, workingRecord } from './moduleFixtures'

const client = new AppDataClient()
const BAD_ARGS = 'Error: the arguments are not valid for this tool.'
const PARTS = ['info', 'prompt_template', 'regex'] as const
const EXTRA_SECRET = 'sk-SYNTHooba0123456789abcdef'

const read = (run: ReturnType<typeof startRun>, id: unknown, part: string, extra: Record<string, unknown> = {}) =>
    client.callTool('app_read', { kind: 'preset', id, part, ...extra }, run)

/** Two presets: the active slot 0 and slot 1, with a working record whose prompt differs from the active slot. */
function setup(over: Record<string, unknown> = {}) {
    const alpha = makePreset('Alpha', { mainPrompt: 'STORED alpha main', reverseProxyOobaArgs: { mode: 'instruct', apiKey: EXTRA_SECRET } as never })
    const beta = makePreset('Beta', { mainPrompt: 'STORED beta main' })
    const alice = makeCharacter({ name: 'Alice' })
    install([alice], { ...workingRecord({ mainPrompt: 'WORKING main', ...over }), botPresets: [alpha, beta], botPresetsId: 0 })
    return { alpha, beta, alice }
}

describe('T-PRE1 every preset is listed and readable with nothing asked', () => {
    test('the list names every preset and each reads in its three parts', async () => {
        const { alpha, beta, alice } = setup()
        const asker = vi.fn(async () => true)
        const run = startRun(alice, { asker })
        expect(resultOf(await client.callTool('app_list', { kind: 'preset' }, run))).toEqual({
            items: [{ kind: 'preset', id: alpha.id, name: 'Alpha' }, { kind: 'preset', id: beta.id, name: 'Beta' }],
            next: null,
        })
        const info = resultOf(await read(run, beta.id, 'info'))
        expect(info.text).toContain('mainPrompt: STORED beta main')
        expect(info.text).toContain('jailbreak: jailbreak text')
        expect(resultOf(await read(run, 'Beta', 'prompt_template')).total).toBe(2)
        expect(resultOf(await read(run, beta.id, 'prompt_template', { index: 0 })).text).toContain('text: template main')
        expect(resultOf(await read(run, alpha.id, 'regex')).total).toBe(1)
        expect(asker).not.toHaveBeenCalled()
    })

    test('a part that does not belong to a preset is a bad argument; two presets of one name are ambiguous, an id picks one', async () => {
        const { beta, alice } = setup()
        const run = startRun(alice)
        for (const part of ['lorebook', 'greetings', 'scripts', 'background']) {
            expect(textOf(await read(run, beta.id, part)), part).toBe(BAD_ARGS)
        }
        const twin = makePreset('Beta')
        install([alice], { botPresets: [beta, twin], botPresetsId: -1 })
        expect(textOf(await read(run, 'Beta', 'info'))).toContain('several presets match')
        expect(textOf(await read(run, twin.id, 'info'))).toContain('name: Beta')
        expect(textOf(await read(run, 'nobody', 'info'))).toBe(REFUSAL)
    })
})

describe('T-PRE2 no secret-capable field is composed', () => {
    test('keys, endpoints, plugin provider and ooba arguments never appear in any preset, active or not', async () => {
        const { alpha, beta, alice } = setup()
        const run = startRun(alice)
        const answers: string[] = [textOf(await client.callTool('app_list', { kind: 'preset' }, run))]
        for (const id of [alpha.id, beta.id]) {
            for (const part of PARTS) {
                answers.push(textOf(await read(run, id, part)))
            }
        }
        expect(answers.some((text) => text.includes('mainPrompt'))).toBe(true)
        for (const text of answers) {
            expect(text).not.toContain('sk-SYNTH')
            for (const value of [...Object.values(PRESET_SECRETS), EXTRA_SECRET]) {
                expect(text).not.toContain(value)
            }
            for (const label of ['openAIKey', 'proxyKey', 'forceReplaceUrl', 'textgenWebUI', 'koboldURL', 'proxyConnectionId', 'currentPluginProvider', 'reverseProxyOobaArgs']) {
                expect(text).not.toContain(label)
            }
        }
    })
})

describe('T-PRE2b a configured key typed into preset free text never reaches a result', () => {
    test('stored name, prompts and template text, and the active slot working prompt and note, are redacted', async () => {
        const stored = makePreset(`Stored ${CONNECTION_KEY}`, {
            mainPrompt: `use ${CONNECTION_KEY}`, jailbreak: `jb ${PRESET_KEY}`,
            promptTemplate: [{ type: 'plain', type2: 'main', text: `tpl ${CONNECTION_KEY} ${PRESET_KEY}`, role: 'system', name: 'first' }],
        })
        const active = makePreset('Active', { mainPrompt: 'old' })
        const alice = makeCharacter({ name: 'Alice' })
        install([alice], {
            ...workingRecord({ mainPrompt: `working ${CONNECTION_KEY}`, globalNote: `gn ${PRESET_KEY}` }),
            botPresets: [active, stored, { ...makePreset('keyed'), openAIKey: PRESET_KEY, proxyKey: CONNECTION_KEY }], botPresetsId: 0,
        })
        const run = startRun(alice)
        const answers = [
            textOf(await client.callTool('app_list', { kind: 'preset' }, run)),
            textOf(await read(run, stored.id, 'info')),
            textOf(await read(run, active.id, 'info')),
            textOf(await read(run, stored.id, 'prompt_template')),
            textOf(await read(run, stored.id, 'prompt_template', { index: 0 })),
        ]
        expect(answers[1]).toContain('mainPrompt: use ')
        expect(answers[2]).toContain('mainPrompt: working ')
        expect(answers[3]).toContain('tpl ')
        expect(answers[4]).toContain('tpl ')
        for (const text of answers) {
            expect(text).not.toContain(CONNECTION_KEY)
            expect(text).not.toContain(PRESET_KEY)
        }
    })
})

describe('T-PRE3 the active preset is what a save would store now', () => {
    test('its prompt is the working one; another preset keeps its stored prompt', async () => {
        const { alpha, beta, alice } = setup()
        const run = startRun(alice)
        expect(textOf(await read(run, alpha.id, 'info'))).toContain('mainPrompt: WORKING main')
        expect(textOf(await read(run, alpha.id, 'info'))).not.toContain('STORED alpha main')
        expect(textOf(await read(run, beta.id, 'info'))).toContain('mainPrompt: STORED beta main')
    })

    test('with no active slot every preset reads from its stored value', async () => {
        const { alpha, alice } = setup()
        DBState.db.botPresetsId = -1
        expect(textOf(await read(startRun(alice), alpha.id, 'info'))).toContain('mainPrompt: STORED alpha main')
    })

    test('a locked group keeps the slot value, as a save would', async () => {
        const { alpha, alice } = setup({ presetFieldLocks: ['sampling'], temperature: 11 })
        const stored = (DBState.db.botPresets[0] as botPreset).temperature
        const text = textOf(await read(startRun(alice), alpha.id, 'info'))
        expect(text).toContain(`temperature: ${stored}`)
        expect(text).not.toContain('temperature: 11')
        expect(text).toContain('mainPrompt: WORKING main')
    })
})

describe('T-PRE4 every preset is readable', () => {
    test('a preset other than the active one needs no grant and never gets the scope refusal', async () => {
        const { beta, alice } = setup()
        const text = textOf(await read(startRun(alice), beta.id, 'prompt_template'))
        expect(text).toContain('"entries"')
        expect(text).not.toContain('granted scope')
    })
})

describe('T-FRZ2 a preset read changes nothing', () => {
    test('the database is deep-equal afterwards and the active slot keeps its identity', async () => {
        const { alpha, beta, alice } = setup()
        const before = structuredClone(DBState.db)
        const run = startRun(alice)
        await client.callTool('app_list', { kind: 'preset' }, run)
        for (const part of PARTS) {
            await read(run, alpha.id, part)
            await read(run, beta.id, part)
        }
        expect(DBState.db).toEqual(before)
        expect(DBState.db.botPresets[0]).toBe(alpha)
        expect(DBState.db.botPresets[1]).toBe(beta)
    })
})

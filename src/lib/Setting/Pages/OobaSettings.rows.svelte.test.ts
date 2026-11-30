// @vitest-environment happy-dom

/**
 * The rows of the classic `OobaSettings.svelte` block: the accordion name, the chat format block, the mode select with its
 * options, the label span and the optional input of every row (id suffix, label, number or bool mode), the stop words
 * check, over instruction mode and the stored mode. Compatibility guard: it passes before and after the rows are rendered
 * from `oobaBlocks.ts`, because the golden was recorded on the block as it was before the move; it fails if the move
 * changes a row, an id, a label, an option, a mode flag or the order.
 *
 * MOCKED: the page store, the accordion (records its name, renders its children open), the chat format block, the check
 * and the optional input (record their props). The select and its options are the real components.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    controls: [] as string[],
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/lib/UI/Accordion.svelte', () => ({
    default: (anchor: unknown, props: { name?: string, children?: (anchor: unknown) => void }) => {
        h.controls.push(`accordion ${JSON.stringify(props.name)}`)
        props.children?.(anchor)
    },
}))
vi.mock('./ChatFormatSettings.svelte', () => ({ default: () => { h.controls.push('chatFormat') } }))
vi.mock('src/lib/UI/GUI/CheckInput.svelte', () => ({
    default: (_anchor: unknown, props: { name?: string }) => { h.controls.push(`check name=${JSON.stringify(props.name)}`) },
}))
vi.mock('src/lib/UI/GUI/TextInput.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/GUI/OptionalInput.svelte', () => ({
    default: (_anchor: unknown, props: { labelId?: string, label?: string, marginBottom?: boolean, numberMode?: boolean, boolMode?: boolean }) => {
        const suffix = /-([A-Za-z0-9_]+)$/.exec(props.labelId ?? '')?.[1]
        h.controls.push(`optional ${suffix} label=${JSON.stringify(props.label)} marginBottom=${props.marginBottom} numberMode=${props.numberMode === true} boolMode=${props.boolMode === true}`)
    },
}))

import { DBState } from 'src/ts/stores.svelte'
import OobaSettings from './OobaSettings.svelte'

interface Observation { controls: string[], labels: string[], select: string[] }
interface Row { name: string, instructionMode: boolean, mode: string, stops: string[] | null }

const MATRIX: readonly Row[] = [
    { name: 'chat-block-instruct', instructionMode: false, mode: 'instruct', stops: [] },
    { name: 'chat-block-chat', instructionMode: false, mode: 'chat', stops: [] },
    { name: 'chat-block-chat-instruct', instructionMode: false, mode: 'chat-instruct', stops: [] },
    { name: 'instruction-mode', instructionMode: true, mode: 'instruct', stops: [] },
    { name: 'instruction-mode-stored-chat', instructionMode: true, mode: 'chat', stops: [] },
    { name: 'instruction-mode-no-stops', instructionMode: true, mode: 'instruct', stops: null },
]

const NUMBER_KEYS = ['min_p', 'top_k', 'repetition_penalty', 'repetition_penalty_range', 'typical_p', 'tfs', 'top_a', 'epsilon_cutoff', 'eta_cutoff', 'guidance_scale', 'penalty_alpha', 'mirostat_mode', 'mirostat_tau', 'mirostat_eta', 'encoder_repetition_penalty', 'no_repeat_ngram_size', 'min_length', 'num_beams', 'length_penalty', 'truncation_length', 'max_tokens_second']
const TEXT_KEYS = ['negative_prompt', 'custom_token_bans', 'grammar_string']
const BOOL_KEYS = ['temperature_last', 'do_sample', 'early_stopping', 'auto_max_new_tokens', 'ban_eos_token', 'add_bos_token', 'skip_special_tokens']

function optional(key: string, label: string, mode: 'text' | 'number' | 'bool'): string {
    return `optional ${key} label=${JSON.stringify(label)} marginBottom=true numberMode=${mode === 'number'} boolMode=${mode === 'bool'}`
}

// The rows every mode shows, recorded from the base: the tokenizer, the numbers, the free text, then the booleans.
const COMMON_CONTROLS: readonly string[] = [
    optional('tokenizer', 'tokenizer', 'text'),
    ...NUMBER_KEYS.map((key) => optional(key, key, 'number')),
    ...TEXT_KEYS.map((key) => optional(key, key, 'text')),
    ...BOOL_KEYS.map((key) => optional(key, key, 'bool')),
]
const COMMON_LABELS: readonly string[] = ['tokenizer', ...NUMBER_KEYS, ...TEXT_KEYS, ...BOOL_KEYS].map((key) => `${key}=${key}`)

const MODE_SELECT = ['mode', 'instruct=Instruct', 'chat=Chat', 'chat-instruct=Chat-Instruct']
const ACCORDION = 'accordion "Ooba Settings"'
const STOP_WORDS = 'check name="Custom stop words"'

const CHAT_ROWS = (mode: 'chat' | 'chat-instruct'): { controls: string[], labels: string[] } => {
    const rows = [['name1', 'user prefix'], ['name2', 'bot prefix'], ['context', 'system prefix'], ['greeting', 'start message']]
    if (mode === 'chat-instruct') rows.push(['chat_instruct_command', 'chat_instruct_command'])
    return {
        controls: rows.map(([key, label]) => optional(key, label, 'text')),
        labels: ['mode=Ooba Mode', ...rows.map(([key, label]) => `${key}=${label}`)],
    }
}

const INSTRUCT_ROWS = [['name1_instruct', 'user prefix'], ['name2_instruct', 'bot prefix'], ['context_instruct', 'system prefix'], ['system_message', 'system message']]

const GOLDEN: Readonly<Record<string, Observation>> = {
    'chat-block-instruct': {
        controls: [ACCORDION, ...INSTRUCT_ROWS.map(([key, label]) => optional(key, label, 'text')), ...COMMON_CONTROLS],
        labels: ['mode=Ooba Mode', ...INSTRUCT_ROWS.map(([key, label]) => `${key}=${label}`), ...COMMON_LABELS],
        select: MODE_SELECT,
    },
    'chat-block-chat': {
        controls: [ACCORDION, ...CHAT_ROWS('chat').controls, ...COMMON_CONTROLS],
        labels: [...CHAT_ROWS('chat').labels, ...COMMON_LABELS],
        select: MODE_SELECT,
    },
    'chat-block-chat-instruct': {
        controls: [ACCORDION, ...CHAT_ROWS('chat-instruct').controls, ...COMMON_CONTROLS],
        labels: [...CHAT_ROWS('chat-instruct').labels, ...COMMON_LABELS],
        select: MODE_SELECT,
    },
    'instruction-mode': { controls: [ACCORDION, 'chatFormat', ...COMMON_CONTROLS, STOP_WORDS], labels: COMMON_LABELS.slice(), select: [] },
    'instruction-mode-stored-chat': { controls: [ACCORDION, 'chatFormat', ...COMMON_CONTROLS, STOP_WORDS], labels: COMMON_LABELS.slice(), select: [] },
    'instruction-mode-no-stops': { controls: [ACCORDION, 'chatFormat', ...COMMON_CONTROLS, STOP_WORDS], labels: COMMON_LABELS.slice(), select: [] },
}
let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

async function unmountAll(): Promise<void> {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
}

async function observe(matrixRow: Row): Promise<Observation> {
    h.controls = []
    DBState.db = {
        reverseProxyOobaArgs: { mode: matrixRow.mode },
        localStopStrings: matrixRow.stops,
    } as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(OobaSettings, { target, props: { instructionMode: matrixRow.instructionMode } }) as unknown as Record<string, unknown>
    mounted.push({ app, target })
    flushSync()
    const labels = Array.from(target.querySelectorAll<HTMLElement>('span.text-textcolor[id]'))
        .map((span) => `${/-([A-Za-z0-9_]+)$/.exec(span.id)?.[1]}=${span.textContent}`)
    const select = Array.from(target.querySelectorAll<HTMLSelectElement>('select')).flatMap((el) => [
        /-([A-Za-z0-9_]+)$/.exec(el.getAttribute('aria-labelledby') ?? '')?.[1] ?? '',
        ...Array.from(el.options).map((option) => `${option.value}=${option.textContent?.trim()}`),
    ])
    const result: Observation = { controls: [...h.controls], labels, select }
    await unmountAll()
    return result
}

afterEach(unmountAll)

describe('the classic Ooba block renders its rows as it did before they moved into oobaBlocks', () => {
    test('golden over instruction mode and the stored mode', async () => {
        const recorded: Record<string, Observation> = {}
        for (const matrixRow of MATRIX) {
            recorded[matrixRow.name] = await observe(matrixRow)
        }
        if (Object.keys(GOLDEN).length === 0) {
            console.log('OOBA_ROWS_GOLDEN_RECORDING ' + JSON.stringify(recorded))
        }
        expect(Object.keys(GOLDEN).length).toBeGreaterThan(0)
        expect(recorded).toEqual(GOLDEN)
    })
})

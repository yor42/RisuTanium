import { describe, expect, test } from 'vitest'
import { readHooks } from '../hookRules'
import { hooksUiState } from '../hookUiState'

// Compatibility guard on `hooksUiState`: every branch of what the Hooks section offers, driven by the real reader over
// configs shaped like the mutators write them.

type Obj = Record<string, unknown>

function rule(over: Obj = {}): Obj {
    return { id: 'abcd1234', label: 'No writes', on: 'before-tool-call', do: 'deny', when: { tools: ['write_file'] }, at: 1, ...over }
}

function note(over: Obj = {}): Obj {
    return { id: 'ctx00001', label: 'Note', on: 'run-start', do: 'context', text: 'Be careful.', at: 1, ...over }
}

function config(rules: unknown[]): Obj {
    return { v: 1, hooks: { v: 1, rules } }
}

describe('hooksUiState', () => {
    test('the config container is unreadable: read-only, with the settings note unless the block is newer', () => {
        expect(hooksUiState(readHooks(config([rule()])), false)).toEqual({ mode: 'readonly', note: 'settings', canRepairRules: false })
        expect(hooksUiState(readHooks({ v: 2, hooks: { v: 1, rules: [] } }), false)).toEqual({ mode: 'readonly', note: 'newer', canRepairRules: false })
        expect(hooksUiState(readHooks(undefined), false)).toEqual({ mode: 'readonly', note: 'settings', canRepairRules: false })
    })

    test('a corrupt rule never opens repair controls while the config is unreadable', () => {
        const state = hooksUiState(readHooks(config([rule({ id: 'BAD' })])), false)
        expect(state.canRepairRules).toBe(false)
        expect(state.mode).toBe('readonly')
    })

    test('a newer block is read-only with the newer note and no repair', () => {
        expect(hooksUiState(readHooks({ v: 1, hooks: { v: 2, rules: [] } }), true)).toEqual({ mode: 'readonly', note: 'newer', canRepairRules: false })
        expect(hooksUiState(readHooks({ v: 2, hooks: { v: 1 } }), true)).toEqual({ mode: 'readonly', note: 'newer', canRepairRules: false })
    })

    test('a block that is not a record offers only the block repair', () => {
        expect(hooksUiState(readHooks({ v: 1, hooks: [1] }), true)).toEqual({ mode: 'repair-block', note: 'corrupt', canRepairRules: false })
        expect(hooksUiState(readHooks({ v: 1, hooks: { v: 1, rules: 'x' } }), true)).toEqual({ mode: 'repair-block', note: 'corrupt', canRepairRules: false })
        expect(hooksUiState(readHooks({ v: 1, hooks: { rules: [] } }), true)).toEqual({ mode: 'repair-block', note: 'corrupt', canRepairRules: false })
    })

    test('a hidden config with a readable container is read-only with the config note', () => {
        expect(hooksUiState(readHooks({ v: 'x', hooks: { v: 1 } }), true)).toEqual({ mode: 'readonly', note: 'config', canRepairRules: false })
    })

    test('a newer rule locks the block by rule: full controls, newer note, nothing to repair', () => {
        const view = readHooks(config([rule(), rule({ id: 'zzzz9999', on: 'future-event' })]))
        expect(view.lock).toBe('newer')
        expect(hooksUiState(view, true)).toEqual({ mode: 'edit', note: 'newer', canRepairRules: false })
    })

    test('a corrupt blocking rule locks by rule: full controls, corrupt note, repair offered', () => {
        const view = readHooks(config([rule(), rule({ id: 'BAD' })]))
        expect(view.lock).toBe('corrupt')
        expect(hooksUiState(view, true)).toEqual({ mode: 'edit', note: 'corrupt', canRepairRules: true })
    })

    test('a newer rule next to a corrupt one still offers the repair of the corrupt one', () => {
        const view = readHooks(config([rule({ on: 'future-event' }), rule({ id: 'bad00001', label: '' })]))
        expect(view.lock).toBe('newer')
        expect(hooksUiState(view, true)).toEqual({ mode: 'edit', note: 'newer', canRepairRules: true })
    })

    test('a skipped corrupt context rule offers the repair without a lock note', () => {
        const view = readHooks(config([note({ text: 5 })]))
        expect(view.state).toBe('ok')
        expect(view.skipped).toHaveLength(1)
        expect(hooksUiState(view, true)).toEqual({ mode: 'edit', note: 'none', canRepairRules: true })
    })

    test('a skipped newer context rule offers nothing to repair', () => {
        const view = readHooks(config([note({ on: 'future-event' })]))
        expect(view.skipped).toHaveLength(1)
        expect(hooksUiState(view, true)).toEqual({ mode: 'edit', note: 'none', canRepairRules: false })
    })

    test('readable rules and an absent block are fully editable', () => {
        expect(hooksUiState(readHooks(config([rule(), note()])), true)).toEqual({ mode: 'edit', note: 'none', canRepairRules: false })
        expect(hooksUiState(readHooks(undefined), true)).toEqual({ mode: 'edit', note: 'none', canRepairRules: false })
        expect(hooksUiState(readHooks({ v: 1 }), true)).toEqual({ mode: 'edit', note: 'none', canRepairRules: false })
    })
})

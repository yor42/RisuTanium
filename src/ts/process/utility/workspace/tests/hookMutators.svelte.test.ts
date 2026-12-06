import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'
import type { Obj } from '../../../../storage/tests/store2/codecFixtures'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../../../stores.svelte')
})

const box = vi.hoisted(() => ({ restoring: false, readOnly: false }))
vi.mock('../../../../drive/restoreInProgress', () => ({ restoreInProgress: () => box.restoring }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: box.readOnly ? 'read-only' : 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))

import { DBState } from '../../../../stores.svelte'
import {
    addDenyEntry, addHookRule, applyHookPreset, CONFIG_LIMITS, removeDenyEntry, removeHookRule, removeUnreadableHookRules, setHookRuleOff, updateHookRule,
    type ConfigMutationResult, type HookRuleInput,
} from '../workspaceConfig'
import { HOOKS_BYTES_MAX } from '../hookRules'
import { getWorkspacePolicyView } from '../workspacePolicy'

// H1 hook mutators on the live database: every mutator keeps unknown, newer and blocking data verbatim, and a refusal
// assigns nothing (MC-8520, MC-8526, MC-350).

function db(): Database {
    return DBState.db
}

function reset(config?: unknown): void {
    const ws = { id: 'w', name: 'W', createdAt: 1, files: [], ...(config === undefined ? {} : { config }) }
    DBState.db = { utilityWorkspaces: [ws] } as unknown as Database
    box.restoring = false
    box.readOnly = false
}

function plain(): Obj {
    return $state.snapshot(db().utilityWorkspaces?.[0]) as unknown as Obj
}

function configOf(): Obj {
    return plain().config as Obj
}

function hooksOf(): Obj {
    return configOf().hooks as Obj
}

function rulesOf(): Obj[] {
    return hooksOf().rules as Obj[]
}

function liveConfig(): unknown {
    return db().utilityWorkspaces?.[0].config
}

function reason(result: ConfigMutationResult): string {
    return result.ok === true ? 'ok' : result.reason
}

function bytes(value: unknown): number {
    return new TextEncoder().encode(JSON.stringify(value)).length
}

/** A refusal wrote nothing: the live config is the same object as before and equal to the copy taken before. */
function snapshotBefore(): { ref: unknown, copy: unknown } {
    return { ref: liveConfig(), copy: configOf() }
}

function expectUntouched(before: { ref: unknown, copy: unknown }): void {
    expect(liveConfig()).toBe(before.ref)
    expect(configOf()).toStrictEqual(before.copy)
}

function stored(over: Obj = {}): Obj {
    return { id: 'abcd1234', label: 'No writes', on: 'before-tool-call', do: 'deny', when: { tools: ['write_file'] }, at: 1, ...over }
}

function note(over: Obj = {}): Obj {
    return { id: 'ctx00001', label: 'Note', on: 'run-start', do: 'context', text: 'Be careful.', at: 1, ...over }
}

function ids(count: number): string[] {
    return Array.from({ length: count }, (_, i) => `r${String(i).padStart(7, '0')}`)
}

const DENY: HookRuleInput = { label: 'No writes', on: 'before-tool-call', do: 'deny', when: { tools: ['write_file'] } }
const CONTEXT: HookRuleInput = { label: 'Note', on: 'run-start', do: 'context', text: 'Be careful.' }

beforeEach(() => reset())

afterEach(() => {
    vi.restoreAllMocks()
})

describe('K7 add writes the shape the reader and K1 expect', () => {
    test('a deny rule is stored as id, label, on, do, when, at in that key order, under a new v 1 config', () => {
        expect(reason(addHookRule('w', DENY, 5))).toBe('ok')
        const config = configOf()
        expect(config.v).toBe(1)
        expect(Object.keys(hooksOf())).toEqual(['v', 'rules'])
        expect(hooksOf().v).toBe(1)
        const added = rulesOf()[0]
        expect(Object.keys(added)).toEqual(['id', 'label', 'on', 'do', 'when', 'at'])
        expect(added).toEqual({ id: expect.stringMatching(/^[a-z0-9]{8}$/), label: 'No writes', on: 'before-tool-call', do: 'deny', when: { tools: ['write_file'] }, at: 5 })
        const view = getWorkspacePolicyView('w')
        expect(view.hooks.state).toBe('ok')
        expect(view.hooks.rules).toHaveLength(1)
        expect(view.enabled.hooks).toBe(true)
    })

    test('a context rule carries text after do and no when; an empty when and empty text are left out', () => {
        expect(reason(addHookRule('w', { ...CONTEXT, when: {} }, 7))).toBe('ok')
        expect(Object.keys(rulesOf()[0])).toEqual(['id', 'label', 'on', 'do', 'text', 'at'])
        expect(reason(addHookRule('w', { ...DENY, text: '  ' }, 8))).toBe('ok')
        expect(Object.keys(rulesOf()[1])).toEqual(['id', 'label', 'on', 'do', 'when', 'at'])
    })

    test('label and text are cleaned at write', () => {
        expect(reason(addHookRule('w', { ...CONTEXT, label: `${String.fromCharCode(0x202E)}No\nwrites`, text: 'a\u2028b\u0001c' }))).toBe('ok')
        expect(rulesOf()[0].label).toBe('No writes')
        expect(rulesOf()[0].text).toBe('a b c')
    })

    test('input outside the write grammar is refused bad-entry and writes nothing', () => {
        const bad: unknown[] = [
            { ...DENY, label: '' },
            { ...DENY, label: 'x'.repeat(81) },
            { ...DENY, on: 'before-compaction' },
            { ...DENY, do: 'allow' },
            { ...DENY, on: 'after-tool-call' },
            { ...CONTEXT, text: undefined },
            { ...CONTEXT, text: 'x'.repeat(1001) },
            { ...DENY, when: { modes: ['utility'] } },
            { ...DENY, when: { tools: [] } },
            { ...DENY, when: { tools: Array.from({ length: 17 }, (_, i) => `t${i}`) } },
            { ...DENY, when: { tools: ['has space'] } },
            { ...DENY, when: { classes: ['teleport'] } },
            { label: 'Send', on: 'before-send', do: 'deny', when: { textContains: ['x'.repeat(201)] } },
            { label: 'Send', on: 'before-send', do: 'deny', when: { detectors: ['credit-card'] } },
            { ...DENY, when: { unknownKey: ['x'] } },
            null,
        ]
        reset({ v: 1, hooks: { v: 1, rules: [stored()] } })
        const before = snapshotBefore()
        for (const input of bad) {
            expect(reason(addHookRule('w', input as HookRuleInput)), JSON.stringify(input)).toBe('bad-entry')
            expectUntouched(before)
        }
    })

    test('the 33rd rule is refused too-many', () => {
        reset({ v: 1, hooks: { v: 1, rules: ids(32).map(id => note({ id })) } })
        const before = snapshotBefore()
        expect(reason(addHookRule('w', CONTEXT))).toBe('too-many')
        expectUntouched(before)
    })

    test('an unknown workspace, an unreadable config, restoring and read-only refuse every mutator', () => {
        const all = (): string[] => [
            reason(addHookRule('w', DENY)), reason(applyHookPreset('w', { id: 'p', version: '1', rules: [CONTEXT] })),
            reason(updateHookRule('w', 0, stored(), DENY)), reason(setHookRuleOff('w', 0, stored(), true)),
            reason(removeHookRule('w', 0, stored())), reason(removeUnreadableHookRules('w', { kind: 'block' })),
        ]
        reset({ v: 1, hooks: { v: 1, rules: [stored()] } })
        const before = snapshotBefore()
        box.restoring = true
        expect(all()).toEqual(Array(6).fill('restoring'))
        box.restoring = false
        box.readOnly = true
        expect(all()).toEqual(Array(6).fill('read-only'))
        box.readOnly = false
        expectUntouched(before)
        expect(reason(addHookRule('nope', DENY))).toBe('no-workspace')
        reset({ v: 2, hooks: { v: 1, rules: [stored()] } })
        const unreadable = snapshotBefore()
        expect(all()).toEqual(Array(6).fill('config-unreadable'))
        expectUntouched(unreadable)
    })
})

describe('K7 mutators keep what they do not own', () => {
    function seed(): void {
        reset({
            v: 1, zz: { deep: [1] }, denyTools: ['read_file'], enabledMcp: [{ id: 'm' }], folder: { path: 'x' },
            hooks: {
                v: 1, futureBlock: { k: [1, 2] },
                rules: [
                    stored({ futureKey: { n: 1 } }),
                    note({ id: 'newer001', on: 'before-compaction' }),
                    note({ id: 'BAD', label: 'Corrupt note' }),
                    stored({ id: 'newer002', when: { minBytes: 4096 } }),
                ],
            },
        })
    }

    function expectKept(rulesFrom: number): void {
        const config = configOf()
        expect(config.v).toBe(1)
        expect(config.zz).toEqual({ deep: [1] })
        expect(config.denyTools).toEqual(['read_file'])
        expect(config.enabledMcp).toEqual([{ id: 'm' }])
        expect(config.folder).toEqual({ path: 'x' })
        expect(hooksOf().v).toBe(1)
        expect(hooksOf().futureBlock).toEqual({ k: [1, 2] })
        const original = [
            note({ id: 'newer001', on: 'before-compaction' }),
            note({ id: 'BAD', label: 'Corrupt note' }),
            stored({ id: 'newer002', when: { minBytes: 4096 } }),
        ]
        expect(rulesOf().slice(rulesFrom, rulesFrom + 3)).toStrictEqual(original)
    }

    test('add keeps every other rule verbatim, newer and corrupt ones included, and the block and config keys', () => {
        seed()
        expect(reason(addHookRule('w', CONTEXT))).toBe('ok')
        expect(rulesOf()).toHaveLength(5)
        expect(rulesOf()[0]).toStrictEqual(stored({ futureKey: { n: 1 } }))
        expectKept(1)
    })

    test('update keeps the id, unknown keys, off and from, and the other rules and keys', () => {
        reset({
            v: 1, hooks: { v: 1, futureBlock: 1, rules: [stored({ off: true, from: { preset: 'p', version: '1' }, futureKey: 5 }), note()] },
        })
        const old = rulesOf()[0]
        expect(reason(updateHookRule('w', 0, old, { label: 'Renamed', on: 'before-tool-call', do: 'deny', when: { tools: ['edit_file'] } }, 9))).toBe('ok')
        expect(rulesOf()[0]).toStrictEqual({
            id: 'abcd1234', label: 'Renamed', on: 'before-tool-call', do: 'deny', when: { tools: ['edit_file'] }, at: 9,
            off: true, from: { preset: 'p', version: '1' }, futureKey: 5,
        })
        expect(rulesOf()[1]).toStrictEqual(note())
        expect(hooksOf().futureBlock).toBe(1)
    })

    test('E4 update with an input that has no when and no text deletes both keys; stored key order is kept and only new keys are appended', () => {
        reset({ v: 1, hooks: { v: 1, rules: [{ id: 'abcd1234', label: 'Old', on: 'before-tool-call', do: 'deny', when: { tools: ['x'] }, text: 'why', at: 1, extra: 1 }] } })
        const old = rulesOf()[0]
        expect(reason(updateHookRule('w', 0, old, { label: 'New', on: 'before-tool-call', do: 'deny' }, 2))).toBe('ok')
        expect(Object.keys(rulesOf()[0])).toEqual(['id', 'label', 'on', 'do', 'at', 'extra'])
        expect(Object.hasOwn(rulesOf()[0], 'when')).toBe(false)
        expect(Object.hasOwn(rulesOf()[0], 'text')).toBe(false)
        const second = rulesOf()[0]
        expect(reason(updateHookRule('w', 0, second, { label: 'New', on: 'before-tool-call', do: 'deny', when: { classes: ['read'] }, text: 'because' }, 3))).toBe('ok')
        expect(Object.keys(rulesOf()[0])).toEqual(['id', 'label', 'on', 'do', 'at', 'extra', 'when', 'text'])
    })

    test('off sets and clears the flag on a copy and keeps the key order; the other rules stay', () => {
        reset({ v: 1, hooks: { v: 1, rules: [{ id: 'abcd1234', label: 'A', on: 'before-tool-call', do: 'deny', at: 1, extra: 1 }, note()] } })
        expect(reason(setHookRuleOff('w', 0, rulesOf()[0], true))).toBe('ok')
        expect(Object.keys(rulesOf()[0])).toEqual(['id', 'label', 'on', 'do', 'at', 'extra', 'off'])
        expect(rulesOf()[0].off).toBe(true)
        expect(reason(setHookRuleOff('w', 0, rulesOf()[0], false))).toBe('ok')
        expect(Object.keys(rulesOf()[0])).toEqual(['id', 'label', 'on', 'do', 'at', 'extra'])
        expect(rulesOf()[1]).toStrictEqual(note())
    })

    test('remove of a readable rule keeps the newer, corrupt and unknown data around it', () => {
        seed()
        expect(reason(removeHookRule('w', 0, rulesOf()[0]))).toBe('ok')
        expect(rulesOf()).toHaveLength(3)
        expectKept(0)
    })

    test('a stale expected value or an out-of-range index is refused changed and writes nothing', () => {
        seed()
        const before = snapshotBefore()
        expect(reason(removeHookRule('w', 0, stored()))).toBe('changed')
        expect(reason(removeHookRule('w', 9, stored()))).toBe('changed')
        expect(reason(removeHookRule('w', -1, stored()))).toBe('changed')
        expect(reason(removeHookRule('w', 1.5, stored()))).toBe('changed')
        expect(reason(updateHookRule('w', 0, stored(), DENY))).toBe('changed')
        expect(reason(setHookRuleOff('w', 0, stored(), true))).toBe('changed')
        expectUntouched(before)
    })

    test('add to a block that holds a newer rule succeeds and keeps the newer rule verbatim', () => {
        const newer = stored({ id: 'newer002', when: { minBytes: 4096 } })
        reset({ v: 1, hooks: { v: 1, rules: [newer] } })
        expect(reason(addHookRule('w', DENY))).toBe('ok')
        expect(rulesOf()).toHaveLength(2)
        expect(rulesOf()[0]).toStrictEqual(newer)
        expect(getWorkspacePolicyView('w').hooks.lock).toBe('newer')
    })
})

describe('K7 newer data is never overwritten or removed', () => {
    test('update, off and remove of a newer rule give hooks-newer and write nothing', () => {
        const newer = stored({ id: 'newer002', when: { minBytes: 4096 } })
        reset({ v: 1, hooks: { v: 1, rules: [newer, stored()] } })
        const before = snapshotBefore()
        expect(reason(updateHookRule('w', 0, rulesOf()[0], DENY))).toBe('hooks-newer')
        expect(reason(setHookRuleOff('w', 0, rulesOf()[0], true))).toBe('hooks-newer')
        expect(reason(setHookRuleOff('w', 0, rulesOf()[0], false))).toBe('hooks-newer')
        expect(reason(removeHookRule('w', 0, rulesOf()[0]))).toBe('hooks-newer')
        expectUntouched(before)
    })

    test('E3-1 an unreadable-rule repair removes only the corrupt rule; both E3-1 rules stay in order and cannot be removed', () => {
        const denyNewer = stored({ id: 'newer001', when: { minBytes: 4096 } })
        const noteNewer = note({ id: 'newer002', when: { sizes: [1, 2] } })
        const corrupt = stored({ id: 'BAD' })
        reset({ v: 1, hooks: { v: 1, rules: [denyNewer, noteNewer, corrupt] } })
        const before = snapshotBefore()
        expect(reason(removeHookRule('w', 0, rulesOf()[0]))).toBe('hooks-newer')
        expect(reason(removeHookRule('w', 1, rulesOf()[1]))).toBe('hooks-newer')
        expectUntouched(before)
        expect(reason(removeUnreadableHookRules('w', { kind: 'rules', rules: [{ index: 2, entry: rulesOf()[2] }] }))).toBe('ok')
        expect(rulesOf()).toStrictEqual([denyNewer, noteNewer])
    })

    test('S-R1 a hooks.v 2 block with object rules refuses the block repair hooks-newer and keeps the block', () => {
        reset({ v: 1, other: 1, hooks: { v: 2, rules: {} } })
        const before = snapshotBefore()
        expect(reason(removeUnreadableHookRules('w', { kind: 'block' }))).toBe('hooks-newer')
        expect(reason(removeUnreadableHookRules('w', { kind: 'rules', rules: [] }))).toBe('hooks-newer')
        expectUntouched(before)
    })

    const BLOCKS: [string, () => unknown, boolean][] = [
        ['R8 object rules', () => ({ v: 1, hooks: { v: 2, rules: { a: { id: 'abcd1234' } } } }), false],
        ['R8 array rules', () => ({ v: 1, hooks: { v: 2, rules: [stored()] } }), true],
        ['R10 257 rules', () => ({ v: 1, hooks: { v: 1, rules: ids(257).map(id => stored({ id })) } }), true],
    ]
    const CALLS: [string, (expected: unknown) => ConfigMutationResult][] = [
        ['add', () => addHookRule('w', DENY)],
        ['preset', () => applyHookPreset('w', { id: 'p', version: '1', rules: [CONTEXT] })],
        ['update', expected => updateHookRule('w', 0, expected, DENY)],
        ['off', expected => setHookRuleOff('w', 0, expected, true)],
        ['remove', expected => removeHookRule('w', 0, expected)],
    ]
    for (const [blockName, make, fromStore] of BLOCKS) {
        for (const [callName, call] of CALLS) {
            test(`K7-newer ${callName} on a newer block (${blockName}) gives hooks-newer and writes nothing`, () => {
                reset(make())
                const before = snapshotBefore()
                const expected = fromStore ? rulesOf()[0] : { id: 'abcd1234' }
                expect(call(expected)).toEqual({ ok: false, reason: 'hooks-newer' })
                expectUntouched(before)
            })
        }
    }
})

describe('K7 corrupt blocks and rules', () => {
    const CORRUPT_BLOCKS: unknown[] = [[1], { v: '1', rules: [] }, { v: 1, rules: {} }]

    test('X7 add, update, off, remove and preset on a corrupt block give list-unreadable and write nothing', () => {
        for (const hooks of CORRUPT_BLOCKS) {
            reset({ v: 1, other: 1, hooks })
            const before = snapshotBefore()
            expect(reason(addHookRule('w', DENY)), JSON.stringify(hooks)).toBe('list-unreadable')
            expect(reason(updateHookRule('w', 0, stored(), DENY))).toBe('list-unreadable')
            expect(reason(setHookRuleOff('w', 0, stored(), true))).toBe('list-unreadable')
            expect(reason(removeHookRule('w', 0, stored()))).toBe('list-unreadable')
            expect(reason(applyHookPreset('w', { id: 'p', version: '1', rules: [CONTEXT] }))).toBe('list-unreadable')
            expectUntouched(before)
        }
    })

    test('a corrupt block is deleted by the repair that was shown it, and only then; the rest of the config stays', () => {
        for (const hooks of CORRUPT_BLOCKS) {
            reset({ v: 1, other: { a: [1] }, denyTools: ['x'], hooks })
            const before = snapshotBefore()
            expect(reason(removeUnreadableHookRules('w', { kind: 'rules', rules: [] })), JSON.stringify(hooks)).toBe('changed')
            expectUntouched(before)
            expect(reason(removeUnreadableHookRules('w', { kind: 'block' }))).toBe('ok')
            expect(configOf()).toStrictEqual({ v: 1, other: { a: [1] }, denyTools: ['x'] })
        }
    })

    test('the repair refuses a stale set, an empty set and the wrong kind with changed', () => {
        const corrupt = stored({ id: 'BAD' })
        reset({ v: 1, hooks: { v: 1, rules: [stored(), corrupt] } })
        const before = snapshotBefore()
        expect(reason(removeUnreadableHookRules('w', { kind: 'block' }))).toBe('changed')
        expect(reason(removeUnreadableHookRules('w', { kind: 'rules', rules: [] }))).toBe('changed')
        expect(reason(removeUnreadableHookRules('w', { kind: 'rules', rules: [{ index: 1, entry: stored({ id: 'BAD', label: 'other' }) }] }))).toBe('changed')
        expect(reason(removeUnreadableHookRules('w', { kind: 'rules', rules: [{ index: 0, entry: stored() }] }))).toBe('changed')
        expectUntouched(before)
        reset({ v: 1, hooks: { v: 1, rules: [stored()] } })
        const clean = snapshotBefore()
        expect(reason(removeUnreadableHookRules('w', { kind: 'rules', rules: [] }))).toBe('changed')
        expectUntouched(clean)
    })

    test('the repair also removes a corrupt context rule that was skipped', () => {
        const skipped = note({ id: 'BAD' })
        reset({ v: 1, hooks: { v: 1, rules: [skipped, stored()] } })
        expect(reason(removeUnreadableHookRules('w', { kind: 'rules', rules: [{ index: 0, entry: rulesOf()[0] }] }))).toBe('ok')
        expect(rulesOf()).toStrictEqual([stored()])
    })

    test('a corrupt rule can be removed one at a time', () => {
        reset({ v: 1, hooks: { v: 1, rules: [stored({ id: 'BAD' }), stored()] } })
        expect(reason(removeHookRule('w', 0, rulesOf()[0]))).toBe('ok')
        expect(rulesOf()).toStrictEqual([stored()])
    })
})

describe('K7 new ids', () => {
    test('E3 a new id differs from the id of a newer rule, even when the random draw hits it first', () => {
        reset({ v: 1, hooks: { v: 1, rules: [stored({ id: 'abcd1234', on: 'before-compaction' })] } })
        // Index into the id alphabet: a=0 b=1 c=2 d=3, '1'=27 '2'=28 '3'=29 '4'=30; the second draw is all 'f'.
        const draws = [Uint8Array.of(0, 1, 2, 3, 27, 28, 29, 30), new Uint8Array(8).fill(5)]
        let call = 0
        const spy = vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(((array: Uint8Array) => {
            array.set(draws[Math.min(call++, draws.length - 1)])
            return array
        }) as typeof crypto.getRandomValues)
        expect(reason(addHookRule('w', DENY))).toBe('ok')
        expect(spy).toHaveBeenCalledTimes(2)
        expect(rulesOf().map(rule => rule.id)).toEqual(['abcd1234', 'ffffffff'])
    })

    test('a preset gives each of its rules its own new id and sets from', () => {
        expect(reason(applyHookPreset('w', { id: 'p', version: '2', rules: [CONTEXT, { ...CONTEXT, label: 'Second' }] }, 4))).toBe('ok')
        const [first, second] = rulesOf()
        expect(first.id).not.toBe(second.id)
        expect(first.id).toMatch(/^[a-z0-9]{8}$/)
        expect(first).toEqual({ id: first.id, label: 'Note', on: 'run-start', do: 'context', text: 'Be careful.', from: { preset: 'p', version: '2' }, at: 4 })
        expect(Object.keys(first)).toEqual(['id', 'label', 'on', 'do', 'text', 'from', 'at'])
    })
})

describe('K7 size budgets', () => {
    const BIG = '\uAC00'.repeat(1000)
    const big = (id: string): Obj => note({ id, text: BIG })
    const bigInput: HookRuleInput = { ...CONTEXT, text: BIG }

    test('E1 (i) growth past the 24 KiB sub-budget gives hooks-too-large and writes nothing', () => {
        const rules = ids(7).map(big)
        const hooks = { v: 1, rules }
        expect(bytes(hooks)).toBeLessThan(HOOKS_BYTES_MAX)
        expect(bytes(hooks) + bytes(big('zzzzzzzz'))).toBeGreaterThan(HOOKS_BYTES_MAX)
        reset({ v: 1, hooks })
        const before = snapshotBefore()
        expect(reason(addHookRule('w', bigInput))).toBe('hooks-too-large')
        expectUntouched(before)
        expect(reason(applyHookPreset('w', { id: 'p', version: '1', rules: [bigInput] }))).toBe('hooks-too-large')
        expectUntouched(before)
    })

    test('E1 (ii) a block already over the sub-budget can shrink: remove one rule, repair a corrupt rule', () => {
        const rules = ids(10).map(big)
        const hooks = { v: 1, rules }
        expect(bytes(hooks) - bytes(big('zzzzzzzz'))).toBeGreaterThan(HOOKS_BYTES_MAX)
        reset({ v: 1, hooks })
        expect(reason(removeHookRule('w', 0, rulesOf()[0]))).toBe('ok')
        expect(rulesOf()).toHaveLength(9)
        const withBad = { v: 1, rules: [...ids(10).map(big), { ...big('BAD'), id: 'BAD' }] }
        expect(bytes(withBad) - bytes(big('zzzzzzzz'))).toBeGreaterThan(HOOKS_BYTES_MAX)
        reset({ v: 1, hooks: withBad })
        expect(reason(removeUnreadableHookRules('w', { kind: 'rules', rules: [{ index: 10, entry: rulesOf()[10] }] }))).toBe('ok')
        expect(rulesOf()).toHaveLength(10)
        reset({ v: 1, hooks })
        expect(reason(addHookRule('w', bigInput))).toBe('hooks-too-large')
    })

    test('growth past the 64 KiB config cap gives config-too-large and writes nothing', () => {
        const slack = 20
        const without = bytes({ v: 1, pad: '' })
        reset({ v: 1, pad: 'x'.repeat(CONFIG_LIMITS.configBytes - without - slack) })
        expect(bytes(configOf())).toBeLessThanOrEqual(CONFIG_LIMITS.configBytes)
        const before = snapshotBefore()
        expect(reason(addHookRule('w', DENY))).toBe('config-too-large')
        expectUntouched(before)
    })
})

describe('K8 a preset applies its rules and deny entries together', () => {
    const PRESET = { id: 'p', version: '1', rules: [CONTEXT], denyPaths: ['secrets', '.env'], denyTools: ['write_file'] }

    test('rules get new ids and from; deny entries are appended; a fold duplicate is skipped silently', () => {
        reset({ v: 1, zz: 1, denyPaths: ['Secrets'] })
        expect(reason(applyHookPreset('w', PRESET, 3))).toBe('ok')
        const config = configOf()
        expect(config.denyPaths).toEqual(['Secrets', '.env'])
        expect(config.denyTools).toEqual(['write_file'])
        expect(config.zz).toBe(1)
        expect(rulesOf()).toHaveLength(1)
        expect(rulesOf()[0].from).toEqual({ preset: 'p', version: '1' })
        expect(rulesOf()[0].id).toMatch(/^[a-z0-9]{8}$/)
        expect(rulesOf()[0].at).toBe(3)
    })

    test('a preset with no deny lists leaves the config deny keys alone', () => {
        reset({ v: 1, denyPaths: ['a'] })
        expect(reason(applyHookPreset('w', { id: 'p', version: '1', rules: [CONTEXT] }))).toBe('ok')
        expect(Object.hasOwn(configOf(), 'denyTools')).toBe(false)
        expect(configOf().denyPaths).toEqual(['a'])
    })

    test('a deny list at 64 refuses the whole preset: no rule and no entry is written', () => {
        reset({ v: 1, denyPaths: Array.from({ length: 64 }, (_, i) => `dir${i}`) })
        const before = snapshotBefore()
        expect(reason(applyHookPreset('w', PRESET))).toBe('too-many')
        expectUntouched(before)
        expect(Object.hasOwn(configOf(), 'hooks')).toBe(false)
    })

    test('more than 32 rules refuses the whole preset', () => {
        reset({ v: 1, hooks: { v: 1, rules: ids(31).map(id => note({ id })) } })
        const before = snapshotBefore()
        expect(reason(applyHookPreset('w', { ...PRESET, rules: [CONTEXT, CONTEXT] }))).toBe('too-many')
        expectUntouched(before)
    })

    test('a bad rule or a bad deny entry refuses the whole preset bad-entry', () => {
        reset({ v: 1 })
        const before = snapshotBefore()
        expect(reason(applyHookPreset('w', { ...PRESET, rules: [CONTEXT, { ...CONTEXT, label: '' }] }))).toBe('bad-entry')
        expect(reason(applyHookPreset('w', { ...PRESET, denyPaths: ['/abs'] }))).toBe('bad-entry')
        expect(reason(applyHookPreset('w', { ...PRESET, denyTools: ['has space'] }))).toBe('bad-entry')
        expectUntouched(before)
    })

    test('removing a preset deny entry leaves the rule in place', () => {
        reset({ v: 1 })
        expect(reason(applyHookPreset('w', PRESET))).toBe('ok')
        expect(reason(removeDenyEntry('w', 'tools', 0, 'write_file'))).toBe('ok')
        expect(configOf().denyTools).toEqual([])
        expect(rulesOf()).toHaveLength(1)
        expect(reason(addDenyEntry('w', 'tools', 'x'))).toBe('ok')
        expect(rulesOf()).toHaveLength(1)
    })
})

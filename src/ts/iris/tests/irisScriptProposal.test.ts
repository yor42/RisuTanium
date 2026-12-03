// @vitest-environment node
/**
 * The proposal of an Iris script suggestion: the arguments are parsed, then read against the stored trigger list of
 * plain characters into one frozen object. Nothing is written. The real registry readers run; only the stores are doubles.
 */
import { describe, expect, test, vi } from 'vitest'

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

import type { character } from 'src/ts/storage/database.svelte'
import { modeTemplate, v1EffectTypeTemplate } from 'src/ts/studio/edit/triggerTemplates'
import { v2DefaultEffect } from 'src/ts/studio/edit/triggerV2Defaults'
import { EVENT, HEADER, LUA_ROW, V1, type Row } from 'src/ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { language } from 'src/lang'
import { escapeForApproval } from 'src/ts/process/mcp/risuaccess/writeApproval'
import { IRIS_MAX_CHARS } from '../irisDialogue'
import { afterTextTooLong } from '../irisScriptCaps'
import { parseScriptArgs, snapshotScriptProposal } from '../irisScriptProposal'
import type { IrisScriptProposal } from '../irisScriptKind'
import { lowLevelOn } from '../irisScriptValidate'
import { createLiveReader } from 'src/ts/studio/edit/studioSetters'

const NAMED = { chaId: 'cha-a', name: 'Alice' }

function owner(triggerscript: unknown, extra: Record<string, unknown> = {}): character {
    return { type: 'character', chaId: 'cha-a', name: 'Alice', desc: 'd', chats: [], chatPage: 0, triggerscript, ...extra } as unknown as character
}

const SET = (): Row => v2DefaultEffect('v2SetVar') as unknown as Row
const luaList = (code = 'print(1)'): Row[] => [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code }, { type: 'setvar', var: 'a', value: 'b', operator: '=' }] }, V1('R1'), V1('R2'), V1('R3')]
const v2List = (): Row[] => [HEADER(), EVENT('E1'), EVENT('E2'), EVENT('E3'), EVENT('E4')]
const v1List = (): Row[] => [V1('R0'), V1('R1'), V1('R2')]

function propose(args: unknown, list: unknown, extra: Record<string, unknown> = {}): { proposal: IrisScriptProposal } | { error: string } {
    const parsed = parseScriptArgs(args, NAMED)
    if (parsed.ok === false) {
        return { error: parsed.error }
    }
    const snapshot = snapshotScriptProposal(owner(list, extra), parsed.parsed)
    return snapshot.ok === true ? { proposal: snapshot.proposal } : { error: snapshot.error }
}

function made(args: unknown, list: unknown, extra: Record<string, unknown> = {}): IrisScriptProposal {
    const result = propose(args, list, extra)
    if ('error' in result) {
        throw new Error(result.error)
    }
    return result.proposal
}

const refused = (args: unknown, list: unknown, extra: Record<string, unknown> = {}): string => {
    const result = propose(args, list, extra)
    if ('proposal' in result) {
        throw new Error('expected a refusal')
    }
    return result.error
}

describe('parseScriptArgs', () => {
    test('T5 confirmed, lowLevelAccess, mode and unknown keys are refused whole, at the top level and in a row', () => {
        for (const bad of [{ confirmed: true }, { lowLevelAccess: true }, { mode: 'lua' }, { reset: true }]) {
            const result = parseScriptArgs({ lua: 'x', ...bad }, NAMED)
            expect(result.ok).toBe(false)
        }
        const row = { comment: 'a', type: 'manual', conditions: [], effect: [] }
        expect(parseScriptArgs({ add: [{ ...row, lowLevelAccess: true }] }, NAMED).ok).toBe(false)
        expect(parseScriptArgs({ edit: [{ index: 1, trigger: { ...row, lowLevelAccess: false } }] }, NAMED).ok).toBe(false)
        expect(parseScriptArgs({ edit: [{ index: 1, trigger: row, confirmed: true }] }, NAMED).ok).toBe(false)
        expect(parseScriptArgs({ lua: 'x', edit: [{ index: 1, trigger: row }] }, NAMED).ok).toBe(true)
    })

    test('T11 the caps: code, a row, six operations, 1,001 effects, a repeated index and an empty request', () => {
        const row = { comment: 'a', type: 'manual', conditions: [], effect: [] }
        expect(parseScriptArgs({ lua: 'x'.repeat(IRIS_MAX_CHARS + 1) }, NAMED).ok).toBe(false)
        expect(parseScriptArgs({ lua: 'x'.repeat(IRIS_MAX_CHARS) }, NAMED).ok).toBe(true)
        expect(parseScriptArgs({ add: [{ ...row, comment: 'x'.repeat(IRIS_MAX_CHARS) }] }, NAMED).ok).toBe(false)
        expect(parseScriptArgs({ delete: [1, 2, 3, 4, 5, 6] }, NAMED).ok).toBe(false)
        expect(parseScriptArgs({ delete: [1, 2, 3, 4, 5] }, NAMED).ok).toBe(true)
        expect(parseScriptArgs({ add: [{ ...row, effect: Array.from({ length: 1001 }, () => SET()) }] }, NAMED).ok).toBe(false)
        expect(parseScriptArgs({ add: [{ ...row, effect: Array.from({ length: 1000 }, () => SET()) }] }, NAMED).ok).toBe(true)
        expect(parseScriptArgs({ delete: [2, 2] }, NAMED).ok).toBe(false)
        expect(parseScriptArgs({ edit: [{ index: 2, trigger: row }], delete: [2] }, NAMED).ok).toBe(false)
        expect(parseScriptArgs({}, NAMED).ok).toBe(false)
        expect(parseScriptArgs({ id: 'someone-else', lua: 'x' }, NAMED).ok).toBe(false)
        expect(parseScriptArgs({ id: 'Alice', lua: 'x' }, NAMED).ok).toBe(true)
    })
})

describe('snapshotScriptProposal', () => {
    test('a Lua card is frozen, bound to the mode and the switch, and its change holds the old and new code', () => {
        const proposal = made({ lua: 'print(2)' }, luaList(), { lowLevelAccess: true })
        expect(proposal.id).toMatch(/^iris-script-\d+$/)
        expect(proposal.script).toEqual({ mode: 'lua', lowLevel: true })
        expect(Object.isFrozen(proposal)).toBe(true)
        expect(Object.isFrozen(proposal.changes[0])).toBe(true)
        expect(Object.isFrozen(proposal.changes[0].view)).toBe(true)
        expect(proposal.changes[0]).toMatchObject({ op: 'lua', beforeText: 'print(1)', afterText: 'print(2)', code: 'print(2)', index: 0 })
        expect(proposal.addedHosts).toEqual([])
    })

    test('each change freezes the row position and its stored name for the card to word', () => {
        const unnamed = { ...V1('x'), comment: '' }
        const v1 = made({ edit: [{ index: 1, trigger: { ...V1('R1'), comment: 'renamed' } }], delete: [2], add: [{ ...V1('new'), comment: 'N' }] }, [V1('R0'), V1('R1'), unnamed])
        expect(v1.changes.map((change) => [change.op, change.position, change.name])).toEqual([['edit', 2, 'R1'], ['delete', 3, ''], ['add', 3, 'N']])
        const v2 = made({ edit: [{ index: 2, trigger: { ...EVENT('E2'), comment: 'E2b' } }] }, v2List())
        expect(v2.changes[0]).toMatchObject({ op: 'edit', position: 2, name: 'E2' })
        const lua = made({ lua: 'print(2)' }, luaList())
        expect(lua.changes[0]).toMatchObject({ op: 'lua', position: 0, name: '' })
    })

    test('T9L the Low Level Access reading is the engine truthiness, as Studio reads it', () => {
        for (const [stored, expected] of [[true, true], [false, false], ['1', true], [0, false], [undefined, false]] as const) {
            const target = owner(luaList(), { lowLevelAccess: stored })
            expect(lowLevelOn(createLiveReader({ character: target, chat: null }))).toBe(expected)
            expect(made({ lua: 'z' }, luaList(), { lowLevelAccess: stored }).script.lowLevel).toBe(expected)
        }
    })

    test('ids differ between proposals', () => {
        expect(made({ lua: 'a' }, luaList()).id).not.toBe(made({ lua: 'b' }, luaList()).id)
    })

    test('T11 refused: an empty list, an add in a Lua list, index 0 in Lua and V2, lua in V1, a non-string Lua code', () => {
        const row = { comment: 'a', type: 'manual', conditions: [], effect: [] }
        expect(refused({ add: [row] }, [])).toContain('Pick V2 or Lua')
        expect(refused({ add: [row] }, undefined)).toContain('Pick V2 or Lua')
        expect(refused({ add: [{ ...row, type: 'start' }] }, luaList())).toContain('Lua list')
        expect(refused({ delete: [0] }, luaList())).toContain('not a row Iris can change')
        expect(refused({ edit: [{ index: 0, trigger: row }] }, v2List())).toContain('not a row Iris can change')
        expect(refused({ lua: 'x' }, v1List())).toContain('not Lua')
        expect(refused({ lua: 'x' }, [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code: 5 }] }])).toContain('not text')
        expect(refused({ lua: 'x' }, [{ ...LUA_ROW(), effect: [{ type: 'triggercode', code: '' }] }])).toContain('cannot change')
        expect(refused({ delete: [9] }, v2List())).toContain('no trigger 9')
        expect(refused({ lua: 'print(1)' }, luaList())).toContain('already')
    })

    test('a restricted or unreadable list is refused', () => {
        expect(refused({ lua: 'x' }, 'not a list')).toContain('cannot change')
    })

    test('a no-op edit is refused and a real one carries the row text, ref and size', () => {
        const list = v2List()
        const same = { comment: 'E1', type: 'manual', conditions: [], effect: [] }
        expect(refused({ edit: [{ index: 1, trigger: same }] }, list)).toContain('already holds')
        const proposal = made({ edit: [{ index: 1, trigger: { ...same, effect: [SET()] } }] }, list)
        const change = proposal.changes[0]
        expect(change).toMatchObject({ op: 'edit', index: 1, label: 'Trigger 1: E1' })
        expect(change.ref).toMatchObject({ index: 1 })
        expect(change.beforeRow).toContain('"E1"')
        expect(change.afterText).toContain('v2SetVar')
        expect(change.afterSize.lines).toBeGreaterThan(change.beforeSize.lines)
        expect(JSON.parse(change.beforeText)).toEqual(list[1])
    })

    test('F1 a change whose pretty-printed new text is over the cap is refused at the snapshot, the check Apply makes', () => {
        const list = v2List()
        const same = { comment: 'E1', type: 'manual', conditions: [], effect: [] as Row[] }
        // 900 effects stay under the canonical-JSON cap of a proposed row and go over it once pretty-printed.
        const trigger = { ...same, effect: Array.from({ length: 900 }, () => SET()) }
        const message = refused({ edit: [{ index: 1, trigger }] }, list)
        expect(message).toContain('characters once written out')
        expect(message).toContain(String(IRIS_MAX_CHARS))
        expect(refused({ add: [trigger] }, list)).toContain('characters once written out')
        expect(afterTextTooLong('x'.repeat(IRIS_MAX_CHARS))).toBe(false)
        expect(afterTextTooLong('x'.repeat(IRIS_MAX_CHARS + 1))).toBe(true)
    })

    test('F2 the label follows the UI language and shows the stored name escaped', () => {
        const list = v2List()
        list[1] = { ...EVENT('E1'), comment: 'Na‮me' }
        const edit = { index: 1, trigger: { comment: 'E1', type: 'manual', conditions: [], effect: [SET()] } }
        const label = made({ edit: [edit] }, list).changes[0].label
        expect(label).not.toContain('‮')
        expect(label).toContain(escapeForApproval('Na‮me', { singleLine: true }))
        const saved = language.iris.scriptEdit
        language.iris.scriptEdit = 'LOCALIZED {position}/{name}'
        try {
            expect(made({ edit: [edit] }, list).changes[0].label).toBe(`LOCALIZED 1/${escapeForApproval('Na‮me', { singleLine: true })}`)
        } finally {
            language.iris.scriptEdit = saved
        }
    })

    test('the position of a V1 row is its index plus one, and a V1 row 0 may be changed', () => {
        const proposal = made({ edit: [{ index: 0, trigger: { comment: 'new', type: 'start', conditions: [], effect: [] } }] }, v1List())
        expect(proposal.changes[0].label).toBe('Trigger 1: R0')
    })

    test('T10 a V1 card deleting row 0 while row 1 starts with Lua is refused for the mode, and so is a V2 delete of every event', () => {
        const list = [V1('R0'), V1('R1', [{ type: 'triggerlua', code: '' }])]
        expect(refused({ delete: [0] }, list)).toContain('mode')
        expect(refused({ delete: [1, 2, 3, 4] }, v2List())).toContain('at least one event')
        expect(made({ delete: [1, 2, 3] }, v2List()).changes).toHaveLength(3)
    })

    test('T10 a carried header moved into row 0 of a V1 list changes the mode and is refused', () => {
        const header = { type: 'v2Header', code: '', indent: 0 }
        const list = [V1('R0'), V1('R1', [{ ...v1EffectTypeTemplate('setvar') }, header])]
        expect(refused({ edit: [{ index: 1, trigger: { comment: 'x', type: 'start', conditions: [], effect: [header] } }] }, list)).toContain('first effect')
    })

    test('T17 a rename with an unedited caller is refused at snapshot; with the caller deleted on the card it is made', () => {
        const caller = EVENT('E2', [{ type: 'v2RunTrigger', indent: 0, target: 'E1' }])
        const list = [HEADER(), EVENT('E1'), caller, EVENT('E3')]
        const rename = { index: 1, trigger: { comment: 'Renamed', type: 'manual', conditions: [], effect: [] } }
        expect(refused({ edit: [rename] }, list)).toContain('still runs "E1"')
        const proposal = made({ edit: [rename], delete: [2] }, list)
        expect(proposal.changes.map((change) => change.op)).toEqual(['edit', 'delete'])
    })

    test('the changes are stored in apply order: code, edits up, deletes down, adds', () => {
        const row = (comment: string): Record<string, unknown> => ({ comment, type: 'manual', conditions: [], effect: [] })
        const proposal = made({ add: [row('N1')], delete: [1, 3], edit: [{ index: 4, trigger: { ...row('E4x') } }, { index: 2, trigger: { ...row('E2x') } }] }, v2List())
        expect(proposal.changes.map((change) => `${change.op}${change.op === 'add' ? '' : change.index}`)).toEqual(['edit2', 'edit4', 'delete3', 'delete1', 'add'])
        expect(proposal.changes.at(-1)?.index).toBe(3)
        expect(new Set(proposal.changes.map((change) => change.id)).size).toBe(proposal.changes.length)
    })

    test('T2 a long diff opens collapsed; a short one does not', () => {
        const big = Array.from({ length: 3000 }, (_, i) => `line ${i}`).join('\n')
        const long = made({ lua: big.replace('line 1500', 'changed 1500').replace('line 10\n', 'changed 10\n') }, luaList(big))
        expect(long.changes[0].view.long).toBe(false)
        const wide = made({ lua: Array.from({ length: 3000 }, (_, i) => `new ${i}`).join('\n') }, luaList(big))
        expect(wide.changes[0].view.long).toBe(true)
        expect(made({ lua: 'print(2)' }, luaList()).changes[0].view.long).toBe(false)
    })

    test('T10L Lua rows: rows accepted by flavour, an add in a Lua list refused, the mode kept', () => {
        const row = { comment: 'x', type: 'manual', conditions: [], effect: [SET()] }
        const proposal = made({ lua: 'z', edit: [{ index: 2, trigger: row }], delete: [3] }, luaList())
        expect(proposal.changes.map((change) => change.op)).toEqual(['lua', 'edit', 'delete'])
        expect(modeTemplate('lua')).toHaveLength(1)
    })
})

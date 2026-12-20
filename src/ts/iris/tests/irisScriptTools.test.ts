// @vitest-environment node
/**
 * The two Iris script tools: the read returns the bound character's stored rows and nothing of another, and the
 * propose handler only delivers a frozen proposal to the run's sink. The real registry readers run; only the stores
 * are doubles.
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

import type { RunSubject } from 'src/ts/process/chatOrigin'
import { newToolLoop, type ToolLoopState } from 'src/ts/process/request/toolLoop'
import type { character } from 'src/ts/storage/database.svelte'
import { v2DefaultEffect } from 'src/ts/studio/edit/triggerV2Defaults'
import { EVENT, HEADER, LUA_ROW, V1, type Row } from 'src/ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { IRIS_MAX_CHARS } from '../irisDialogue'
import { registerIrisProposalSink } from '../irisProposalSink'
import { irisTargetFromSubject, registerIrisTarget } from '../irisTarget'
import { isScriptProposal } from '../irisScriptKind'
import { proposeScript, readTriggers } from '../irisScriptTools'

function owner(triggerscript: unknown, extra: Record<string, unknown> = {}): character {
    return { type: 'character', chaId: 'cha-a', name: 'Alice', desc: 'd', chats: [], chatPage: 0, triggerscript, ...extra } as unknown as character
}

function subjectOf(who: unknown): RunSubject {
    return { origin: { chaId: 'cha-a', chatId: 'c' }, resolve: () => ({ owner: who }), status: () => 'ok', memberStatus: () => null, mark: () => {} } as unknown as RunSubject
}

/** A call context whose loop carries subject as the run target, as a real run registers it. */
function registeredLoop(subject: RunSubject, toolLoop: ToolLoopState = newToolLoop(new AbortController().signal)) {
    registerIrisTarget(toolLoop, irisTargetFromSubject(subject))
    return { subject, toolLoop }
}

const luaList = (code = 'print(1)'): Row[] => [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code }] }, V1('R1'), V1('R2')]
const v2List = (): Row[] => [HEADER(), EVENT('E1'), EVENT('E2')]
const textOf = (result: { type: string, text?: string }[]): string => result.map((part) => part.text ?? '').join('\n')

describe('iris-read-triggers', () => {
    test('a Lua list returns the code and the summaries of rows 1 and up', async () => {
        const result = JSON.parse(textOf(await readTriggers({}, registeredLoop(subjectOf(owner(luaList()))))))
        expect(result).toMatchObject({ character: 'Alice', mode: 'lua', count: 3, code: 'print(1)' })
        expect(result.rows.map((row: { index: number }) => row.index)).toEqual([1, 2])
        expect(result.rows[0]).toMatchObject({ comment: 'R1', type: expect.any(String), effects: ['setvar'] })
    })

    test('a V1 list is summarized from row 0 and a V2 list from row 1', async () => {
        const v1 = JSON.parse(textOf(await readTriggers({}, registeredLoop(subjectOf(owner([V1('A'), V1('B')]))))))
        expect(v1).toMatchObject({ mode: 'v1', count: 2 })
        expect(v1.rows.map((row: { index: number }) => row.index)).toEqual([0, 1])
        const v2 = JSON.parse(textOf(await readTriggers({}, registeredLoop(subjectOf(owner(v2List()))))))
        expect(v2.rows.map((row: { index: number }) => row.index)).toEqual([1, 2])
        expect(v2.code).toBeUndefined()
    })

    test('an index returns the exact stored row; index 0 of a V2 or Lua list and out-of-range are refused', async () => {
        const list = v2List()
        const row = JSON.parse(textOf(await readTriggers({ index: 1 }, registeredLoop(subjectOf(owner(list))))))
        expect(row.row).toEqual(JSON.parse(JSON.stringify(list[1])))
        for (const [index, who] of [[0, owner(v2List())], [0, owner(luaList())], [9, owner(v2List())], [1.5, owner(v2List())]] as const) {
            expect(textOf(await readTriggers({ index }, registeredLoop(subjectOf(who))))).toMatch(/^Error: /)
        }
        expect(JSON.parse(textOf(await readTriggers({ index: 0 }, registeredLoop(subjectOf(owner([V1('A')])))))).index).toBe(0)
    })

    test('a row over the text cap and a non-string or oversize Lua code are refused with a note', async () => {
        const big: Row[] = [HEADER(), { ...EVENT('big'), comment: 'x'.repeat(IRIS_MAX_CHARS + 1) }]
        expect(textOf(await readTriggers({ index: 1 }, registeredLoop(subjectOf(owner(big)))))).toMatch(/^Error: .*too long/)
        const bad = JSON.parse(textOf(await readTriggers({}, registeredLoop(subjectOf(owner([{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code: 5 }] }]))))))
        expect(bad.code).toBeUndefined()
        expect(bad.codeNote).toMatch(/not text/)
        const long = JSON.parse(textOf(await readTriggers({}, registeredLoop(subjectOf(owner(luaList('x'.repeat(IRIS_MAX_CHARS + 1))))))))
        expect(long.code).toBeUndefined()
        expect(long.codeNote).toMatch(/too long/)
    })

    test('another id, no subject, a group and an empty list read nothing of another character', async () => {
        expect(textOf(await readTriggers({ id: 'cha-b' }, registeredLoop(subjectOf(owner(luaList())))))).toMatch(/^Error: .*Alice/)
        expect(textOf(await readTriggers({ id: 'Alice' }, registeredLoop(subjectOf(owner(luaList())))))).not.toMatch(/^Error/)
        expect(textOf(await readTriggers({}, {}))).toMatch(/^Error: /)
        expect(textOf(await readTriggers({}, registeredLoop(subjectOf({ type: 'group', chaId: 'g', name: 'G' }))))).toMatch(/^Error: /)
        expect(JSON.parse(textOf(await readTriggers({}, registeredLoop(subjectOf(owner([])))))).mode).toBe('empty')
    })
})

describe('iris-propose-script-edit', () => {
    function loopWithSink(accept = true) {
        const toolLoop = newToolLoop(new AbortController().signal)
        const delivered: unknown[] = []
        registerIrisProposalSink(toolLoop, (proposal) => { delivered.push(proposal); return accept })
        return { toolLoop, delivered }
    }

    test('delivers one frozen script proposal, writes nothing and says the user must confirm', async () => {
        const who = owner(luaList())
        const before = JSON.stringify(who)
        const { toolLoop, delivered } = loopWithSink()
        const text = textOf(await proposeScript({ lua: 'print(2)' }, registeredLoop(subjectOf(who), toolLoop)))
        expect(text).toContain('Shown to the user as a suggestion card for "Alice"')
        expect(text).toContain('confirm')
        expect(text).not.toContain('print(2)')
        expect(delivered).toHaveLength(1)
        expect(isScriptProposal(delivered[0] as object)).toBe(true)
        expect(JSON.stringify(who)).toBe(before)
    })

    test('refusals: no subject, no sink, a refused argument, a sink that declines and a group', async () => {
        const who = owner(luaList())
        expect(textOf(await proposeScript({ lua: 'x' }, {}))).toMatch(/^Error: /)
        expect(textOf(await proposeScript({ lua: 'x' }, registeredLoop(subjectOf(who))))).toBe('Error: suggestions are not available in this run')
        const { toolLoop, delivered } = loopWithSink()
        expect(textOf(await proposeScript({ lua: 'x', confirmed: true }, registeredLoop(subjectOf(who), toolLoop)))).toMatch(/^Error: /)
        expect(textOf(await proposeScript({ add: [{ comment: 'n', type: 'manual', conditions: [], effect: [v2DefaultEffect('v2SetVar')] }] }, registeredLoop(subjectOf(who), toolLoop)))).toMatch(/^Error: /)
        expect(delivered).toEqual([])
        const declining = loopWithSink(false)
        expect(textOf(await proposeScript({ lua: 'print(2)' }, registeredLoop(subjectOf(who), declining.toolLoop)))).toMatch(/^Error: .*not shown/)
        expect(textOf(await proposeScript({ lua: 'x' }, registeredLoop(subjectOf({ type: 'group', chaId: 'g', name: 'G' }), toolLoop)))).toMatch(/^Error: /)
    })
})

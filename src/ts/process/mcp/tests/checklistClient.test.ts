/**
 * The checklist client and its per-loop sink. Guards of new modules (no base to run on); evidence is the mutants they
 * kill. The client never throws: every failure is an `Error: ...` text, because a provider loop that does not catch a
 * thrown tool call would end the turn.
 */
import { describe, test, expect } from 'vitest'
import { ChecklistClient, CHECKLIST_TOOL, CHECKLIST_URL } from '../checklistclient'
import { registerChecklistSink, checklistSinkOf, type ChecklistSink } from '../checklistSink'
import type { ToolLoopState } from '../../request/toolLoop'
import type { ChecklistItem } from '../../utility/conversations/checklist'

const loopWith = (sink?: ChecklistSink): { loop: ToolLoopState, received: ChecklistItem[][] } => {
    const loop = {} as unknown as ToolLoopState
    const received: ChecklistItem[][] = []
    if (sink !== undefined) {
        registerChecklistSink(loop, (items) => { received.push(items); return sink(items) })
    }
    return { loop, received }
}

const call = async (args: unknown, loop?: ToolLoopState) => {
    const out = await new ChecklistClient().callTool('update_checklist', args, loop === undefined ? undefined : { toolLoop: loop })
    expect(out).toHaveLength(1)
    expect(out[0].type).toBe('text')
    return (out[0] as { text: string }).text
}

const ONE = { items: [{ text: 'a', status: 'todo' }] }

describe('ChecklistClient', () => {
    test('names: url, one tool, schema requires items', async () => {
        expect(CHECKLIST_URL).toBe('internal:checklist')
        expect(await new ChecklistClient().getToolList()).toEqual([CHECKLIST_TOOL])
        expect(CHECKLIST_TOOL.name).toBe('update_checklist')
        expect(CHECKLIST_TOOL.inputSchema.required).toEqual(['items'])
    })

    test('no sink registered: E10', async () => {
        expect(await call(ONE, loopWith().loop)).toBe('Error: no checklist is available here.')
        expect(await call(ONE)).toBe('Error: no checklist is available here.')
    })

    test('sink answers gone: E9, unreadable: E8', async () => {
        expect(await call(ONE, loopWith(() => 'gone').loop)).toBe('Error: this conversation is no longer available, so the checklist was not kept.')
        expect(await call(ONE, loopWith(() => 'unreadable').loop)).toBe("Error: this conversation's checklist was saved by a newer version of the app and can't be changed here. Continue without it.")
    })

    test('validation failures come back before the sink is reached', async () => {
        const { loop, received } = loopWith(() => 'ok')
        expect(await call({ items: 'x' }, loop)).toBe('Error: update_checklist needs {"items": [...]}, the whole list each time.')
        expect(received).toEqual([])
    })

    test('success echoes the list the sink received, with the lines of the block; clearing says so', async () => {
        const { loop, received } = loopWith(() => 'ok')
        const text = await call({ items: [{ text: 'a', status: 'done' }, { text: 'b', status: 'in_progress', activeForm: 'x' }] }, loop)
        expect(text).toBe('Checklist updated (2 items):\n1. [done] a\n2. [in_progress] b')
        expect(received).toEqual([[{ text: 'a', status: 'done' }, { text: 'b', status: 'in_progress' }]])
        expect(await call({ items: [] }, loop)).toBe('Checklist cleared.')
    })

    test('a throwing sink is caught and the call never rejects', async () => {
        const { loop } = loopWith(() => { throw new Error('boom') })
        expect(await call(ONE, loop)).toBe('Error: update_checklist failed: boom')
    })

    test('another tool name is unknown', async () => {
        const out = await new ChecklistClient().callTool('other', ONE, { toolLoop: loopWith(() => 'ok').loop })
        expect((out[0] as { text: string }).text).toBe('Unknown tool: other')
    })
})

describe('checklist sink registry', () => {
    test('a sink belongs to the loop it was registered for', () => {
        const a = {} as unknown as ToolLoopState
        const b = {} as unknown as ToolLoopState
        const sink: ChecklistSink = () => 'ok'
        registerChecklistSink(a, sink)
        expect(checklistSinkOf(a)).toBe(sink)
        expect(checklistSinkOf(b)).toBeUndefined()
        expect(checklistSinkOf(undefined)).toBeUndefined()
    })
})

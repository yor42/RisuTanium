// @vitest-environment jsdom

/**
 * T66 (R): the text a bind asks to confirm. REAL: the confirm text builder, the assistant store, the memory container
 * reader, the schedule list reader and the en.ts copy. MOCKED: `DBState` only. Killed here: M63 (the "on" memory line used
 * when memory is off or the older-chats answer is `exclude`).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { language } from 'src/lang'
import { DBState } from '../../../stores.svelte'
import { createAssistant, setAssistantMemory } from '../assistants/assistantStore'
import { bindConfirmText } from '../bindConfirm'
import { runRaw } from '../schedules/tests/runCommandsFixture'

type Db = { utilityMemory?: unknown, utilitySchedules?: unknown, taskPresets?: unknown[] }
const db = () => DBState.db as unknown as Db

const NAME = 'Ann'
let A = ''

function lines(): string[] {
    return bindConfirmText('chat-1', A).split('\n')
}

const lead = () => language.utility.bind.bindConfirmLead(NAME)
const memoryOn = () => language.utility.bind.bindMemoryOn(NAME)
const memoryOff = () => language.utility.bind.bindMemoryOff(NAME)
const memoryExcluded = () => language.utility.bind.bindMemoryExcluded
const preset = () => language.utility.bind.bindPreset(NAME)
const readOnly = () => language.utility.bind.bindDeleteReadOnly(NAME)
const schedules = () => language.utility.bind.bindSchedules

const runItem = runRaw

beforeEach(() => {
    ;(DBState as unknown as { db: Db }).db = { taskPresets: [{ id: 'p-1', name: 'One' }] }
    A = (createAssistant({ presetId: 'p-1', name: NAME }) as { id: string }).id
})

describe('T66: bindConfirmText', () => {
    test('memory on: the lead, the on line, the preset line and the read-only line, in that order, and no schedules line', () => {
        expect(setAssistantMemory(A, true).ok).toBe(true)
        db().utilityMemory = { v: 1, legacyChats: { v: 1, choice: 'include', at: 1 } }

        expect(lines()).toEqual([lead(), memoryOn(), preset(), readOnly()])
    })

    test('memory off: the off line names the assistant and replaces the on line', () => {
        expect(lines()).toEqual([lead(), memoryOff(), preset(), readOnly()])
        expect(lines()).not.toContain(memoryOn())
    })

    test('the older-chats answer exclude: the excluded line wins over both, even with memory on', () => {
        expect(setAssistantMemory(A, true).ok).toBe(true)
        db().utilityMemory = { v: 1, legacyChats: { v: 1, choice: 'exclude', at: 1 } }

        expect(lines()).toEqual([lead(), memoryExcluded(), preset(), readOnly()])
    })

    test('the preset and read-only lines are always there', () => {
        for (const text of [lines(), (setAssistantMemory(A, true), lines())]) {
            expect(text).toContain(preset())
            expect(text).toContain(readOnly())
        }
    })

    test('the schedules line is last and only when a run targets this conversation', () => {
        expect(lines()).not.toContain(schedules())
        db().utilitySchedules = [runItem('r-other', 'chat-2')]
        expect(lines()).not.toContain(schedules())

        db().utilitySchedules = [runItem('r-other', 'chat-2'), runItem('r-1', 'chat-1')]

        expect(lines()).toEqual([lead(), memoryOff(), preset(), readOnly(), schedules()])
    })
})

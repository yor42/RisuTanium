/**
 * T-1c: the refusal key table. Reader states are built with the real writers and raw newer-build JSON. The mutants M11
 * (`deleting` maps to the `absent` key), M50 (`(enable, unreadable)` always `newerLegacyChoice`), F1 (`dismissed` maps to
 * `refusal.failed`), F2 (`(enable, limit)` maps to anything but `refusal.fullSize`), A6 (`(set-flag, container)` maps to
 * `newerContainer`) and the bounds as literals turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import type { Database } from 'src/ts/storage/database.svelte'
import { DBState } from '../../../ts/stores.svelte'
import { clearAssistantDeleting, markAssistantDeleting } from '../../../ts/process/utility/assistants/assistantModel'
import { createAssistant } from '../../../ts/process/utility/assistants/assistantStore'
import {
    DEFAULT_RECALL_COUNT, MAX_CONTAINER_BYTES, MAX_NOTE_CODE_POINTS, MAX_NOTES, MAX_RECALL_COUNT, MAX_SUPPRESSIONS, MIN_RECALL_COUNT,
} from '../../../ts/process/utility/assistants/memoryModel'
import { refusalKey, type RefusalOperation, type RefusalReason } from '../memory/memoryRefusalKey'

let A = ''

beforeEach(() => {
    DBState.db = { taskPresets: [{ id: 'p-1', name: 'One' }] } as unknown as Database
    A = (createAssistant({ presetId: 'p-1', name: 'A' }) as { id: string }).id
})
afterEach(() => {
    clearAssistantDeleting(A)
    DBState.db = {} as unknown as Database
})

const OPERATIONS: RefusalOperation[] = [
    'set-flag', 'enable', 'change-answer', 'add-note', 'edit-note', 'delete-note', 'toggle-note', 'clear-notes', 'use-again', 'set-recall', 'enable-casual', 'set-casual', 'forget',
]
const REASONS: RefusalReason[] = [
    'container', 'absent', 'limit', 'deleting', 'unreadable', 'preset-gone', 'dismissed', 'no-host', 'failed',
]

describe('every pair', () => {
    test('has a key, except a dismissed question', () => {
        for (const operation of OPERATIONS) {
            for (const reason of REASONS) {
                const result = refusalKey(operation, reason, { assistantId: A })
                if (reason === 'dismissed') {
                    expect(result).toBeNull()
                }
                else {
                    expect(result, `${operation} / ${reason}`).not.toBeNull()
                }
            }
        }
    })

    test('no-host, failed and preset-gone give refusal.failed', () => {
        for (const reason of ['no-host', 'failed', 'preset-gone'] as const) {
            for (const operation of OPERATIONS) {
                expect(refusalKey(operation, reason, { assistantId: A })).toEqual({ key: 'refusal.failed' })
            }
        }
    })

    test('a dismissed question needs no notice for any operation (F1)', () => {
        for (const operation of OPERATIONS) {
            expect(refusalKey(operation, 'dismissed', { assistantId: A })).toBeNull()
        }
    })
})

describe('deleting', () => {
    test('is refusal.deleting while the assistant is being deleted and refusal.assistantGone otherwise', () => {
        expect(refusalKey('add-note', 'deleting', { assistantId: A })).toEqual({ key: 'refusal.assistantGone' })
        markAssistantDeleting(A)
        for (const operation of OPERATIONS) {
            expect(refusalKey(operation, 'deleting', { assistantId: A })).toEqual({ key: 'refusal.deleting' })
        }
        expect(refusalKey('add-note', 'absent', { assistantId: A })).not.toEqual({ key: 'refusal.deleting' })
    })

    test('an id that is neither deleting nor found gives refusal.assistantGone', () => {
        expect(refusalKey('enable', 'deleting', { assistantId: 'nobody' })).toEqual({ key: 'refusal.assistantGone' })
        expect(refusalKey('enable', 'deleting')).toEqual({ key: 'refusal.assistantGone' })
    })

    test('differs from absent', () => {
        markAssistantDeleting(A)
        expect(refusalKey('set-flag', 'deleting', { assistantId: A })).not.toEqual(refusalKey('set-flag', 'absent', { assistantId: A }))
    })
})

describe('the casual rules', () => {
    test('an unreadable casual value is casualNewer for both operations', () => {
        DBState.db.utilityMemory = { v: 1, casualChats: { v: 2, on: true, at: 1 } } as never
        expect(refusalKey('set-casual', 'unreadable')).toEqual({ key: 'casualNewer' })
        expect(refusalKey('enable-casual', 'unreadable')).toEqual({ key: 'casualNewer' })
    })

    test('enabling over an unreadable older-chats answer is newerLegacyChoice', () => {
        DBState.db.utilityMemory = { v: 1, legacyChats: { v: 2, choice: 'include' } } as never
        expect(refusalKey('enable-casual', 'unreadable')).toEqual({ key: 'newerLegacyChoice' })
    })

    test('container is newerContainer and the first write at the byte cap is refusal.fullSize; no assistant is named', () => {
        expect(refusalKey('enable-casual', 'container')).toEqual({ key: 'newerContainer' })
        expect(refusalKey('set-casual', 'container')).toEqual({ key: 'newerContainer' })
        expect(refusalKey('enable-casual', 'limit')).toEqual({ key: 'refusal.fullSize', params: { kb: MAX_CONTAINER_BYTES / 1024 } })
        expect(refusalKey('enable-casual', 'absent')).toEqual({ key: 'refusal.failed' })
    })

    test('a restore (use-again) of a chat entry refused on a newer container names the container', () => {
        expect(refusalKey('use-again', 'container')).toEqual({ key: 'newerContainer' })
    })
})

describe('the enable rules', () => {
    test('unreadable is newerLegacyChoice when the stored answer is unreadable', () => {
        DBState.db.utilityMemory = { v: 1, legacyChats: { v: 2, choice: 'include' } } as never
        expect(refusalKey('enable', 'unreadable', { assistantId: A })).toEqual({ key: 'newerLegacyChoice' })
    })

    test('unreadable is refusal.assistantNewer when the answer is readable or absent', () => {
        DBState.db.utilityMemory = { v: 1, legacyChats: { v: 1, choice: 'include', at: 1 } } as never
        expect(refusalKey('enable', 'unreadable', { assistantId: A })).toEqual({ key: 'refusal.assistantNewer' })
        DBState.db.utilityMemory = undefined
        expect(refusalKey('enable', 'unreadable', { assistantId: A })).toEqual({ key: 'refusal.assistantNewer' })
    })

    test('absent is refusal.assistantGone and container is newerContainer', () => {
        expect(refusalKey('enable', 'absent', { assistantId: A })).toEqual({ key: 'refusal.assistantGone' })
        expect(refusalKey('enable', 'container', { assistantId: A })).toEqual({ key: 'newerContainer' })
    })

    test('limit is refusal.fullSize with the byte cap in KB (the first answer checks the byte cap)', () => {
        expect(refusalKey('enable', 'limit', { assistantId: A })).toEqual({ key: 'refusal.fullSize', params: { kb: MAX_CONTAINER_BYTES / 1024 } })
    })
})

describe('the other rows', () => {
    test('(set-flag, container) is refusal.assistantNewer, and absent / unreadable are gone / newer (A6)', () => {
        expect(refusalKey('set-flag', 'container')).toEqual({ key: 'refusal.assistantNewer' })
        expect(refusalKey('set-flag', 'absent')).toEqual({ key: 'refusal.assistantGone' })
        expect(refusalKey('set-flag', 'unreadable')).toEqual({ key: 'refusal.assistantNewer' })
    })

    test('any container write gives newerContainer', () => {
        for (const operation of OPERATIONS.filter((operation) => operation !== 'set-flag')) {
            expect(refusalKey(operation, 'container', { assistantId: A })).toEqual({ key: 'newerContainer' })
        }
    })

    test('note operations: absent is noteGone while the assistant exists, assistantGone when it does not; unreadable is noteNewer', () => {
        for (const operation of ['edit-note', 'delete-note', 'toggle-note', 'use-again'] as const) {
            expect(refusalKey(operation, 'absent', { assistantId: A })).toEqual({ key: 'refusal.noteGone' })
            expect(refusalKey(operation, 'absent', { assistantId: 'nobody' })).toEqual({ key: 'refusal.assistantGone' })
            expect(refusalKey(operation, 'unreadable', { assistantId: A })).toEqual({ key: 'refusal.noteNewer' })
        }
    })

    test('change-answer: unreadable is newerLegacyChoice and absent is legacyNotAsked', () => {
        expect(refusalKey('change-answer', 'unreadable')).toEqual({ key: 'newerLegacyChoice' })
        expect(refusalKey('change-answer', 'absent')).toEqual({ key: 'legacyNotAsked' })
    })

    test('set-recall: unreadable is recallNewer with the default, limit is fullSize', () => {
        expect(refusalKey('set-recall', 'unreadable')).toEqual({ key: 'recallNewer', params: { def: DEFAULT_RECALL_COUNT } })
        expect(refusalKey('set-recall', 'limit')).toEqual({ key: 'refusal.fullSize', params: { kb: MAX_CONTAINER_BYTES / 1024 } })
    })

    test('a refused add or edit names the limit it hit with the exported number', () => {
        expect(refusalKey('add-note', 'limit', { assistantId: A, cap: 'notes' })).toEqual({ key: 'refusal.fullNotes', params: { max: MAX_NOTES } })
        expect(refusalKey('add-note', 'limit', { assistantId: A, cap: 'size' })).toEqual({ key: 'refusal.fullSize', params: { kb: MAX_CONTAINER_BYTES / 1024 } })
        expect(refusalKey('edit-note', 'limit', { assistantId: A, cap: 'length' })).toEqual({ key: 'noteTooLong', params: { max: MAX_NOTE_CODE_POINTS } })
        expect(refusalKey('edit-note', 'limit', { assistantId: A })).toEqual({ key: 'refusal.fullSize', params: { kb: MAX_CONTAINER_BYTES / 1024 } })
    })

    test('a reason the table does not know falls back to refusal.failed, never undefined', () => {
        for (const operation of ['delete-note', 'enable', 'set-recall'] as RefusalOperation[]) {
            expect(refusalKey(operation, 'future-reason' as RefusalReason)).toEqual({ key: 'refusal.failed' })
        }
    })

    test('forget: a full list is refusal.fullLeftOut with the exported cap, and a newer container names the container', () => {
        expect(refusalKey('forget', 'limit', { assistantId: A, item: 'turn', cap: 'entries' })).toEqual({ key: 'refusal.fullLeftOut', params: { max: MAX_SUPPRESSIONS } })
        expect(refusalKey('forget', 'limit', { assistantId: A, item: 'turn', cap: 'size' })).toEqual({ key: 'refusal.fullSize', params: { kb: MAX_CONTAINER_BYTES / 1024 } })
        expect(refusalKey('forget', 'limit', { assistantId: A, item: 'note' })).toEqual({ key: 'refusal.fullSize', params: { kb: MAX_CONTAINER_BYTES / 1024 } })
        expect(refusalKey('forget', 'container', { assistantId: A, item: 'turn' })).toEqual({ key: 'newerContainer' })
    })

    test('forget: absent is noteGone for a note of a live assistant and assistantGone otherwise; unreadable is noteNewer for a note and assistantNewer for a turn', () => {
        expect(refusalKey('forget', 'absent', { assistantId: A, item: 'note' })).toEqual({ key: 'refusal.noteGone' })
        expect(refusalKey('forget', 'absent', { assistantId: 'nobody', item: 'note' })).toEqual({ key: 'refusal.assistantGone' })
        expect(refusalKey('forget', 'absent', { assistantId: A, item: 'turn' })).toEqual({ key: 'refusal.assistantGone' })
        expect(refusalKey('forget', 'unreadable', { assistantId: A, item: 'note' })).toEqual({ key: 'refusal.noteNewer' })
        expect(refusalKey('forget', 'unreadable', { assistantId: A, item: 'turn' })).toEqual({ key: 'refusal.assistantNewer' })
    })

    test('forget: deleting is refusal.deleting while the assistant is being deleted', () => {
        markAssistantDeleting(A)
        expect(refusalKey('forget', 'deleting', { assistantId: A, item: 'turn' })).toEqual({ key: 'refusal.deleting' })
    })

    test('the recall range bounds are the exported ones', async () => {
        const { RECALL_INVALID_PARAMS } = await import('../memory/memoryRefusalKey')
        expect(RECALL_INVALID_PARAMS).toEqual({ min: MIN_RECALL_COUNT, max: MAX_RECALL_COUNT })
    })
})

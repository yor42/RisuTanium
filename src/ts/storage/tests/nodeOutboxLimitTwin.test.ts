// @vitest-environment node
/**
 * TW: the outbox's body cap is a twin of the page's `HARD_TURN_BYTES`, because
 * the server module cannot import page code. A twin guard, not a reproducer:
 * it passes before and after the constant exists and fails when either side
 * changes without the other.
 */
import { describe, expect, test } from 'vitest'
import { HARD_TURN_BYTES } from 'src/ts/process/utility/conversations/conversationModel'
import { outboxModule } from './scheduleTestHarness'

describe('TW outbox limits twin', () => {
    test('the body cap equals HARD_TURN_BYTES', () => {
        expect(outboxModule.OUTBOX_LIMITS.bodyBytes).toBe(HARD_TURN_BYTES)
    })

    test('a record is at most the head allowance plus the body cap', () => {
        expect(outboxModule.MAX_RECORD_BYTES).toBe(outboxModule.OUTBOX_LIMITS.headMax + HARD_TURN_BYTES)
    })

    test('the fixed caps are 256 records and 64 MiB', () => {
        expect(outboxModule.OUTBOX_LIMITS.count).toBe(256)
        expect(outboxModule.OUTBOX_LIMITS.bytes).toBe(64 * 1024 * 1024)
    })
})

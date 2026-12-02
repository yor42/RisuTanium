// @vitest-environment node
/**
 * The end rule of an aged live run's writer-free round (a guard on the predicate; the flake itself is not reproduced): the earlier rule ended the round on the clock
 * alone, so a collector whose passes a loaded runner stretched could run out of time before its third sighting, and the run
 * then reported that no aged retire was applied. The rule now also needs a floor of completed passes, with a hard ceiling.
 */
import { describe, expect, test } from 'vitest'
import { agedQuietExhausted } from './nodeLiveServerFixture'

const UNTIL = 1000
const HARD = 4000

describe('agedQuietExhausted', () => {
    test('a round whose time is spent but whose collector completed few passes (a slowed run) is not over', () => {
        expect(agedQuietExhausted(UNTIL + 1, UNTIL, 2, HARD)).toBe(false)
    })
    test('time spent and enough passes ends the round', () => {
        expect(agedQuietExhausted(UNTIL, UNTIL, 8, HARD)).toBe(true)
    })
    test('enough passes before the time is spent does not end the round', () => {
        expect(agedQuietExhausted(UNTIL - 1, UNTIL, 50, HARD)).toBe(false)
    })
    test('the hard ceiling ends a round whose collector completes no pass', () => {
        expect(agedQuietExhausted(HARD, UNTIL, 0, HARD)).toBe(true)
    })
})

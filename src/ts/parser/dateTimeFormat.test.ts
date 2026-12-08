/**
 * Labels: R = regression reproducer, G = guard (passes before and after).
 * A token's replacement text must never be read again as another token: month and weekday names are
 * output, not format.
 */
import { describe, test, expect } from 'vitest'
import { dateTimeFormat } from './dateTimeFormat'

const at = (iso: string) => new Date(iso).getTime()

describe('dateTimeFormat month and AM/PM tokens', () => {
    test('R: MMMM in April keeps its own capital A', () => {
        expect(dateTimeFormat('MMMM', at('2024-04-15T09:00:00'))).toBe('April')
    })
    test('R: MMMM in August keeps its own capital A', () => {
        expect(dateTimeFormat('MMMM', at('2024-08-15T15:00:00'))).toBe('August')
    })
    test('R: MMMM A in August still formats the real A token', () => {
        expect(dateTimeFormat('MMMM A', at('2024-08-15T15:00:00'))).toBe('August PM')
    })
    test('G: A alone is AM or PM', () => {
        expect(dateTimeFormat('A', at('2024-03-15T09:00:00'))).toBe('AM')
        expect(dateTimeFormat('A', at('2024-03-15T15:00:00'))).toBe('PM')
    })
    test('G: ordinary tokens unchanged', () => {
        expect(dateTimeFormat('YYYY-MM-DD HH:mm:ss', at('2024-03-05T07:08:09'))).toBe('2024-03-05 07:08:09')
        expect(dateTimeFormat('MMMM MMM dddd ddd', at('2024-03-15T09:00:00'))).toBe('March Mar Friday Fri')
    })
})

/**
 * T1.5 (unit, diagnostic): the manager shows one pane below 720 px and both panes from 720 px. A new module, so there is no
 * pre-fix claim; the boundary mutant (`>` for `>=`) is killed by the 720 row.
 */
import { describe, expect, test } from 'vitest'
import { MANAGER_SPLIT_MIN_WIDTH, managerLayoutOf } from './managerLayout'

describe('managerLayoutOf', () => {
    test('T1.5: 719 stacks and 720 splits', () => {
        expect(managerLayoutOf(719)).toBe('stack')
        expect(managerLayoutOf(720)).toBe('split')
        expect(MANAGER_SPLIT_MIN_WIDTH).toBe(720)
    })

    test('a phone width and an unmeasured width stack; a tablet width splits', () => {
        expect(managerLayoutOf(412)).toBe('stack')
        expect(managerLayoutOf(0)).toBe('stack')
        expect(managerLayoutOf(1280)).toBe('split')
    })
})

// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'
import { NODE_BODY_LIMIT_BYTES } from '../../nodeBodyLimit'
import { UNIT_TYPE } from '../../store2/format'
import { encodeUnit } from '../../store2/format/schema'
import type { Obj } from './codecFixtures'
import { asDatabase, buildSmall, roundTrip } from './codecFixtures'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} } }))

import { WORKSPACE_LIMIT_MAX } from '../../../process/utility/workspace/workspaceLimits'

/** Guards: they pass before and after the workspace limits became settings. */

const MIB = 1024 * 1024

describe('the highest limit and the storage format', () => {
    test('G: the largest allowed file fits one Node write, even with every character escaped', () => {
        const oneMib = encodeUnit(UNIT_TYPE.workspaceFile, { v: 1, text: '\u0001'.repeat(MIB) }).length
        expect(oneMib).toBeGreaterThan(5 * MIB)
        expect(oneMib * WORKSPACE_LIMIT_MAX.fileMiB).toBeLessThan(NODE_BODY_LIMIT_BYTES)
    })

    test('G: data above the starting limits survives encode and assemble unchanged', { timeout: 120_000 }, () => {
        const file = (id: string, path: string, text: string): Obj => ({ id, path, text, size: text.length, mtime: 5 })
        const workspaces: Obj[] = [
            { id: 'large', name: 'Large', createdAt: 1, files: [file('big', 'big.md', 'a'.repeat(17 * MIB))] },
            { id: 'many', name: 'Many', createdAt: 1, files: Array.from({ length: 10_001 }, (_, index) => file(`f${index}`, `f${index}.md`, 'x')) },
        ]
        const db = asDatabase({ ...(JSON.parse(JSON.stringify(buildSmall(1))) as Obj), utilityWorkspaces: workspaces })
        const { assembled } = roundTrip(db)
        const after = (assembled as unknown as { utilityWorkspaces: Obj[] }).utilityWorkspaces
        expect(after).toEqual(workspaces)
    })
})

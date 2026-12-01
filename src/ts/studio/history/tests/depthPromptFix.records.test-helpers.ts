// The records the depth prompt fix row writes, as literals. The producer test (P1) holds the real service to these shapes;
// the older-registry, pre-fix and round-trip tests build their records from them. The edit path is the restore slot of the
// frozen base row `depth_prompt.prompt`, so the literals name `restoreSlotOf` of it and never spell the slot name twice.
import type { OwnerRecord, SetPath, Step } from '../historyModel'
import { restoreSlotOf } from '../fieldAccess'
import { characterOwnerKey } from '../ownerPhase'
import { ABSENT, asPath, fieldStep, foreignOf, restorePointOf, textOf } from './textFix.records.test-helpers'

export { ABSENT, asPath, fieldStep, foreignOf, restorePointOf, textOf }

export const DEPTH_BASE: SetPath = asPath('depth_prompt.prompt')
export const DEPTH_SLOT: SetPath = restoreSlotOf(DEPTH_BASE)
export const DEPTH_OWNER = characterOwnerKey('c1')
// The slot's own name, for tests that run against a registry mock and so cannot derive it from the registry.
export const DEPTH_FIX_NAME: SetPath = asPath('depthPromptFix')

// The literal records of the older-registry guard, which name the fix path itself.
export const depthFixAbsentStep = (id = 'p:1'): Step => fieldStep(id, DEPTH_FIX_NAME, ABSENT, textOf('x'))
export const depthFixForeignStep = (id = 'p:1'): Step => fieldStep(id, DEPTH_FIX_NAME, foreignOf(5), textOf('x'))

// A form edit of the depth prompt over a `prompt` key that is missing, and over a stored 5.
export const depthAbsentEditStep = (id = 'p:1'): Step => fieldStep(id, DEPTH_SLOT, ABSENT, textOf('x'))
export const depthForeignEditStep = (id = 'p:1'): Step => fieldStep(id, DEPTH_SLOT, foreignOf(5), textOf('x'))

export function depthRecordOf(done: Step[], undone: Step[] = [], restore: OwnerRecord['restore'] = null): OwnerRecord {
    return { ownerKey: DEPTH_OWNER, touchedAt: 1, done, undone, deleted: [], restore }
}

// A record written by the build before the fix row: the restore point step the old restore writes under the base path,
// whose `before` is the absent reading the base row gives a missing or non-string `prompt`.
export const preFixDepthRestorePointStep = (id = 'p:1'): Step => ({
    id,
    at: 1,
    label: { kind: 'restorePoint' },
    ops: [{ op: 'set', path: DEPTH_BASE, before: ABSENT, after: textOf('s1') }],
})

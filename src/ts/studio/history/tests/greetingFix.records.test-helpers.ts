// The records the first message and example message fix rows write, as literals. The producer test (P1) holds the real
// service to these shapes; the older-registry, pre-fix and round-trip tests build their records from them. The edit path is
// the restore slot of the frozen base row, so the literals name `restoreSlotOf` of it and never spell the slot name twice.
import type { OwnerRecord, SetPath, Step } from '../historyModel'
import { restoreSlotOf } from '../fieldAccess'
import { characterOwnerKey } from '../ownerPhase'
import { ABSENT, asPath, fieldStep, foreignOf, restorePointOf, textOf } from './textFix.records.test-helpers'

export { ABSENT, asPath, fieldStep, foreignOf, restorePointOf, textOf }

export const GREETING_BASES = ['firstMessage', 'exampleMessage'] as const
export type GreetingBase = (typeof GREETING_BASES)[number]

export const FM_BASE: SetPath = asPath('firstMessage')
export const EX_BASE: SetPath = asPath('exampleMessage')
export const FM_SLOT: SetPath = restoreSlotOf(FM_BASE)
export const EX_SLOT: SetPath = restoreSlotOf(EX_BASE)
export const slotOfBase = (base: GreetingBase): SetPath => (base === 'firstMessage' ? FM_SLOT : EX_SLOT)
export const baseOf = (base: GreetingBase): SetPath => (base === 'firstMessage' ? FM_BASE : EX_BASE)
export const GREETING_OWNER = characterOwnerKey('c1')
// The slots' own names, for tests that run against a registry mock and so cannot derive them from the registry.
export const FM_FIX_NAME: SetPath = asPath('firstMessageFix')
export const EX_FIX_NAME: SetPath = asPath('exampleMessageFix')

// A form edit of each field over a missing key, and over a stored 5.
export const greetingAbsentEditStep = (base: GreetingBase, id = 'p:1'): Step => fieldStep(id, slotOfBase(base), ABSENT, textOf('x'))
export const greetingForeignEditStep = (base: GreetingBase, id = 'p:1'): Step => fieldStep(id, slotOfBase(base), foreignOf(5), textOf('x'))

// The literal records of the older-registry guard, which name the fix path itself.
export const fixNameOf = (base: GreetingBase): SetPath => (base === 'firstMessage' ? FM_FIX_NAME : EX_FIX_NAME)
export const fixAbsentStep = (base: GreetingBase, id = 'p:1'): Step => fieldStep(id, fixNameOf(base), ABSENT, textOf('x'))
export const fixForeignStep = (base: GreetingBase, id = 'p:1'): Step => fieldStep(id, fixNameOf(base), foreignOf(5), textOf('x'))

export function greetingRecordOf(done: Step[], undone: Step[] = [], restore: OwnerRecord['restore'] = null): OwnerRecord {
    return { ownerKey: GREETING_OWNER, touchedAt: 1, done, undone, deleted: [], restore }
}

// A record written by the build before the fix rows: the restore point step the old restore writes under the base path,
// whose `before` is the absent reading the base row gives a missing or non-string value.
export const preFixRestorePointStep = (base: GreetingBase, id = 'p:1'): Step => ({
    id,
    at: 1,
    label: { kind: 'restorePoint' },
    ops: [{ op: 'set', path: baseOf(base), before: ABSENT, after: textOf('s1') }],
})

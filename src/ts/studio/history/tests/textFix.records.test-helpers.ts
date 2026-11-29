// The records the prompt text fix rows write, as literals. The producer test (T733-PROD) holds the real service to
// these shapes; the older-registry, pre-S1 and round-trip tests build their records from them. Each literal names a Fix
// path (the restore slot of its base row) and the reading the keep-foreign reader gives: an absent key is `{had:false}`,
// a stored non-string is `{had:'foreign', value}`.
import type { FieldValue, OwnerRecord, RestorePoint, SetPath, Step } from '../historyModel'
import { characterOwnerKey } from '../ownerPhase'

export const TEXT_FIX_BASES = ['systemPrompt', 'replaceGlobalNote', 'additionalText', 'personality', 'scenario'] as const
export type TextFixBase = (typeof TEXT_FIX_BASES)[number]

export const fixOf = (base: TextFixBase): SetPath => `${base}Fix` as string as SetPath
export const asPath = (path: string): SetPath => path as string as SetPath

export const TEXT_FIX_OWNER = characterOwnerKey('c1')

export const ABSENT: FieldValue = { had: false }
export const foreignOf = (value: unknown): FieldValue => ({ had: 'foreign', value } as FieldValue)
export const textOf = (value: string): FieldValue => ({ had: true, value })

export function fieldStep(id: string, path: SetPath, before: FieldValue, after: FieldValue, at = 1): Step {
    return { id, at, label: { kind: 'field', field: path }, ops: [{ op: 'set', path, before, after }] }
}

// A form edit of `systemPromptFix` over an absent key.
export const absentEditStep = (id = 'p:1'): Step => fieldStep(id, fixOf('systemPrompt'), ABSENT, textOf('x'))
// The same edit over a stored 5.
export const foreignEditStep = (id = 'p:1'): Step => fieldStep(id, fixOf('systemPrompt'), foreignOf(5), textOf('x'))

// What a restore point holds after the first of those edits.
export function restorePointOf(path: SetPath, before: FieldValue, last: FieldValue): RestorePoint {
    return { visitId: 'v1', at: 1, fields: { [path]: { before, last } } }
}

export function recordOf(done: Step[], undone: Step[] = [], restore: RestorePoint | null = null): OwnerRecord {
    return { ownerKey: TEXT_FIX_OWNER, touchedAt: 1, done, undone, deleted: [], restore }
}

// A record written by the build before the Fix rows: the restore point step the old restore writes under the base path,
// whose `before` is the absent reading the base row gives an absent or non-string value.
export const preS1RestorePointStep = (id = 'p:1'): Step => ({
    id,
    at: 1,
    label: { kind: 'restorePoint' },
    ops: [{ op: 'set', path: asPath('systemPrompt'), before: ABSENT, after: textOf('s1') }],
})

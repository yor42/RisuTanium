// The OpenRouter grid pick of a preset: the picked model and its display name written as one step through the history
// service's multi-op entry, so one undo or redo moves the pair together. Classic's grid select writes the name on every
// pick (blank included), so a pick whose model is already stored still rewrites a differing name; a pick that changes
// neither records nothing. The step is labelled as the model field and is never coalesced.

import { fieldValueEquals, type FieldValue, type LiveReader, type Op, type WriteOp } from '../history/historyModel'
import type { SetPath } from '../history/fieldRegistry'
import type { EditBuildResult } from './studioSetters'

const MODEL_PATH = 'presetOpenrouterRequestModel' as const satisfies SetPath
const NAME_PATH = 'presetOpenrouterRequestModelName' as const satisfies SetPath

export function openrouterPickBuild(model: string, displayName: string): (live: LiveReader) => EditBuildResult {
    return (live) => {
        const ops: Op[] = []
        const writes: WriteOp[] = []
        const pairs: readonly (readonly [typeof MODEL_PATH | typeof NAME_PATH, string])[] = [[MODEL_PATH, model], [NAME_PATH, displayName]]
        for (const [path, value] of pairs) {
            const before: FieldValue = live.field(path)
            const after: FieldValue = { had: true, value }
            if (!fieldValueEquals(before, after)) {
                ops.push({ op: 'set', path, before, after })
                writes.push({ op: 'set', path, value: after })
            }
        }
        if (ops.length === 0) {
            return { ok: false, reason: 'unchanged' }
        }
        return { ok: true, label: { kind: 'field', field: MODEL_PATH }, ops, writes, coalesceKey: null, pageFm: null }
    }
}

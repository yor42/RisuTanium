/**
 * The facts a stored suggestion was made against, and their fingerprint. `beforeFactsOf` reads a frozen proposal's "before"
 * values (a field's `before` and language; a list target's canonical `json` and a greeting list's `snapshot`; a script's
 * mode, Low Level Access and the rows it targets). `fpOf` is their SHA-256 hex. A later build that changes either makes its
 * pending cards read as changed, which is the safe direction. A leaf: only types and the sync SHA-256 class are imported.
 */
import { Sha256 } from '../sha256Core'
import { canonicalJson } from '../storage/store2/format/canonicalJson'
import type { JsonValue } from '../storage/blockFrame'
import type { IrisAnyProposal } from './irisProposal'
import { isListProposal } from './irisListKind'
import { isScriptProposal } from './irisScriptKind'
import type { IrisOwnedProposal } from './irisOwnedKind'

type Json = JsonValue

function jsonOf(target: unknown): Json {
    return typeof target === 'object' && target !== null && typeof (target as { json?: unknown }).json === 'string' ? (target as { json: string }).json : null
}

/** The facts of `p` as plain JSON: everything Apply compares against the live character. */
export function beforeFactsOf(p: IrisAnyProposal): Json {
    if (isScriptProposal(p)) {
        return {
            k: 'script',
            mode: p.script.mode,
            lowLevel: p.script.lowLevel,
            rows: p.changes.map((change): Json => ({ op: change.op, beforeRow: change.beforeRow })),
        }
    }
    if (isListProposal(p)) {
        if (p.list === 'alternateGreetings') {
            return { k: 'greetings', snapshot: [...p.snapshot] }
        }
        const rows: Json[] = []
        for (const change of p.changes) {
            const held: Record<string, unknown> = { ...change }
            const into = held.into
            rows.push({
                op: change.op,
                target: jsonOf(held.target),
                anchor: jsonOf(held.anchor),
                into: typeof into === 'object' && into !== null && (into as { kind?: unknown }).kind === 'folder' ? jsonOf((into as { target?: unknown }).target) : null,
            })
        }
        return { k: p.list, rows }
    }
    return {
        k: 'field',
        fields: p.changes.map((change): Json => ({
            path: change.path,
            language: change.language ?? null,
            before: change.before.had ? change.before.value : null,
            had: change.before.had,
        })),
    }
}

/**
 * The facts of an owned suggestion (the settings, a persona, a module or a preset) as plain JSON: whom it is about and, per
 * change, what the stored value was (a scalar's `had` and value, a module's on state, a persona field's text, a list's target rows).
 */
export function ownedBeforeFacts(p: IrisOwnedProposal): Json {
    const owner: Json = p.owner.k === 'settings' ? { k: 'settings' } : { k: p.owner.k, id: p.owner.id }
    return {
        k: 'owned',
        owner,
        fields: p.changes.map((change): Json => {
            switch (change.kind) {
                case 'scalar': return { path: change.path, had: change.before.had, before: change.before.had ? change.before.value : null }
                case 'module': return { path: change.path, id: change.id, on: change.before }
                case 'persona': return { path: change.path, had: true, before: change.before }
                case 'field': return { path: change.path, had: change.before.had, before: change.before.had ? change.before.value : null }
                case 'list': return beforeFactsOf(change.proposal)
                case 'template': return { path: 'presetPromptTemplate', before: [...change.before] }
            }
        }),
    }
}

/** The SHA-256 hex of the canonical JSON of the proposal's before facts. */
export function fpOf(p: IrisAnyProposal): string {
    return jsonFingerprint(beforeFactsOf(p))
}

/** The SHA-256 hex of the canonical JSON of an owned suggestion's before facts. */
export function ownedFpOf(p: IrisOwnedProposal): string {
    return jsonFingerprint(ownedBeforeFacts(p))
}

/** The SHA-256 hex of the canonical JSON of `facts`. */
export function jsonFingerprint(facts: Json): string {
    const hasher = new Sha256()
    hasher.update(new TextEncoder().encode(canonicalJson(facts)))
    return hasher.digestHex()
}

/** The fingerprint of a lifecycle card (a delete or a new character): it is made against no frozen before facts, so every one carries this value. */
export const LIFECYCLE_FP: string = jsonFingerprint({})

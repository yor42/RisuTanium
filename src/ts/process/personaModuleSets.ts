// The persona module sets of `risutaniumPersonaModules`: `{ v: 1, sets: [{ persona, modules }] }`, keyed by persona id.
// A fork-only field of the config root. It never enters a settings-only `.rtb`, and rides in the `.bin` and the full `.rtb`
// as an unknown root key (the field has no unit type, format bump or load default). A module ref is what
// `matchesModuleRef` reads: a module id or a non-empty namespace. A set adds modules to the other sources of a run; it
// never removes one.
//
// Standing rules (the rules of `modulePresets.ts`, applied to this field):
// - v1 is frozen once merged. Later builds read every earlier `v`, upgrading in memory with no eager rewrite.
// - An unreadable value (a shape this build does not accept) is kept and never overwritten. Writers return 'unreadable'
//   without editing, and every reader treats it as no sets.
// - Strict readability is the reversible direction: there is no extension slot, an unknown key anywhere makes the whole
//   value unreadable. Entry and ref order are NOT readability rules: any order reads.
// - No asset paths live in this field.
// - Only `commitPersonaModuleSets` assigns the field, and it refuses any candidate the reader itself calls unreadable.
//   Every write builds a new root from freshly built entries and never mutates the stored value, and stores entries sorted
//   by persona and refs sorted inside each entry (plain code-unit order), so equal data reached in a different order is
//   one value for the peer merge.
// - The root is replaced, never edited: the reader memo is keyed by the root object, and the arrays it hands out are frozen
//   plain copies (never state proxies, never stored back into the root).
// - No delete or boot path writes the field. The one remover is the Undo of the module-manager import
//   (`removeImportedPersonaSets`): it removes only entries it wrote that are still unchanged. An entry whose persona id no
//   persona holds selects nothing; it applies again when a persona with that id exists.
//
// This file imports only `./moduleRefs`, so storage, studio and persona-list code can import it without a cycle.

import { matchesModuleRef, type ModuleRefShape } from './moduleRefs'

export const PERSONA_SET_REFS_MAX = 2000
export const PERSONA_REF_MAX_UNITS = 1024
const PERSONA_ID_MAX_UNITS = 1024

export interface PersonaModuleSet { persona: string, modules: string[] }
export interface PersonaModuleSetsV1 { v: 1, sets: PersonaModuleSet[] }
export interface PersonaModuleSetsHost {
    risutaniumPersonaModules?: unknown
    personas: ReadonlyArray<{ id?: string }>
}
export type PersonaModuleSetsRead = { kind: 'absent' } | { kind: 'readable', value: PersonaModuleSetsV1 } | { kind: 'unreadable' }
export type PersonaModuleSetWrite = 'written' | 'unchanged' | 'unreadable' | 'invalid' | 'gone' | 'tooMany'
export type PersonaModuleSetCopy = 'copied' | 'absent' | 'present' | 'unreadable' | 'gone'

const ROOT_KEYS: ReadonlySet<string> = new Set(['v', 'sets'])
const ENTRY_KEYS: ReadonlySet<string> = new Set(['persona', 'modules'])
const NO_REFS: readonly string[] = Object.freeze([])

/** A plain object or a null-prototype object. A Svelte state proxy reports its target's prototype, so it passes. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false
    }
    const proto = Object.getPrototypeOf(value)
    return proto === Object.prototype || proto === null
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
    for (const key of Object.keys(value)) {
        if (!allowed.has(key)) {
            return false
        }
    }
    return true
}

function isRef(text: unknown): text is string {
    return typeof text === 'string' && text.length >= 1 && text.length <= PERSONA_REF_MAX_UNITS
}

function isPersonaId(text: unknown): text is string {
    return typeof text === 'string' && text.length >= 1 && text.length <= PERSONA_ID_MAX_UNITS
}

type Readable = {
    kind: 'readable'
    value: PersonaModuleSetsV1
    /** Frozen plain copies, in stored order. */
    entries: ReadonlyArray<Readonly<{ persona: string, modules: readonly string[] }>>
    byPersona: ReadonlyMap<string, readonly string[]>
}
type Inspected = { kind: 'absent' } | { kind: 'unreadable' } | Readable

// Keyed by the root object. A write replaces the root, so a stale entry is never read; a state proxy keeps one identity
// per root.
const memo = new WeakMap<object, Inspected>()

function validate(value: Record<string, unknown>): Inspected {
    if (!hasOnlyKeys(value, ROOT_KEYS) || value.v !== 1 || !Object.hasOwn(value, 'sets')) {
        return { kind: 'unreadable' }
    }
    const sets = value.sets
    if (!Array.isArray(sets)) {
        return { kind: 'unreadable' }
    }
    const entries: { persona: string, modules: readonly string[] }[] = []
    const byPersona = new Map<string, readonly string[]>()
    for (const entry of sets) {
        if (!isPlainObject(entry) || !hasOnlyKeys(entry, ENTRY_KEYS) || !Object.hasOwn(entry, 'persona') || !Object.hasOwn(entry, 'modules')) {
            return { kind: 'unreadable' }
        }
        const persona = entry.persona
        const modules = entry.modules
        if (!isPersonaId(persona) || byPersona.has(persona) || !Array.isArray(modules) || modules.length > PERSONA_SET_REFS_MAX) {
            return { kind: 'unreadable' }
        }
        const refs = new Set<string>()
        for (const ref of modules) {
            if (!isRef(ref) || refs.has(ref)) {
                return { kind: 'unreadable' }
            }
            refs.add(ref)
        }
        const copy = Object.freeze([...refs])
        byPersona.set(persona, copy)
        entries.push(Object.freeze({ persona, modules: copy }))
    }
    return { kind: 'readable', value: value as unknown as PersonaModuleSetsV1, entries: Object.freeze(entries), byPersona }
}

/** One validation pass. `null` and `undefined` are absent; any other non-plain-object is unreadable and never memoised. */
function inspect(value: unknown): Inspected {
    if (value === null || value === undefined) {
        return { kind: 'absent' }
    }
    if (!isPlainObject(value)) {
        return { kind: 'unreadable' }
    }
    const known = memo.get(value)
    if (known) {
        return known
    }
    const made = validate(value)
    memo.set(value, made)
    return made
}

/** Reads the stored value. `null` and `undefined` are absent. A readable result is the stored object: treat it as read-only. */
export function readPersonaModuleSets(value: unknown): PersonaModuleSetsRead {
    const read = inspect(value)
    return read.kind === 'readable' ? { kind: 'readable', value: read.value } : read
}

/**
 * The frozen refs stored for `personaId`, or a shared frozen empty list when the value is absent, unreadable or holds no
 * entry for it. Safe to call from a derived: a memo hit reads only the root.
 */
export function personaSetRefsFor(value: unknown, personaId: string | undefined): readonly string[] {
    if (!personaId) {
        return NO_REFS
    }
    const read = inspect(value)
    return read.kind === 'readable' ? read.byPersona.get(personaId) ?? NO_REFS : NO_REFS
}

/**
 * The persona whose set a run reads: the chat's bound persona when some persona holds that id, else (no chat, unbound, or
 * a binding to a persona that is gone) the selected persona. A bound persona that exists but has no entry gives no set; it
 * does not fall back. A subject that resolves to no chat reads the selected persona's set like the global lists do. Never
 * reads `embeddedModule`.
 */
export function modulePersonaIdOf(
    chat: { bindedPersona?: string } | null | undefined,
    personas: ReadonlyArray<{ id?: string }> | undefined,
    selectedPersona: number | undefined,
): string | undefined {
    const bound = chat?.bindedPersona
    if (typeof bound === 'string' && bound !== '' && Array.isArray(personas) && personas.some((persona) => persona?.id === bound)) {
        return bound
    }
    const selected = typeof selectedPersona === 'number' && Array.isArray(personas) ? personas[selectedPersona]?.id : undefined
    return typeof selected === 'string' && selected !== '' ? selected : undefined
}

/**
 * The persona set refs a run of `chat` reads from a database-shaped host: the stored sets of the persona that
 * `modulePersonaIdOf` selects. The one rule every module-ref reader shares.
 */
export function personaSetRefsForChat(
    host: { risutaniumPersonaModules?: unknown, personas?: ReadonlyArray<{ id?: string }>, selectedPersona?: number } | null | undefined,
    chat: { bindedPersona?: string } | null | undefined,
): readonly string[] {
    return personaSetRefsFor(host?.risutaniumPersonaModules, modulePersonaIdOf(chat, host?.personas, host?.selectedPersona))
}

/**
 * Validates `candidate` with the reader's own rules and assigns it to the host only when it is readable. A refused
 * candidate assigns nothing. This is the only place the field is assigned, so no writer can store an unreadable value.
 */
export function commitPersonaModuleSets(host: { risutaniumPersonaModules?: unknown }, candidate: unknown): 'written' | 'invalid' {
    if (inspect(candidate).kind !== 'readable') {
        return 'invalid'
    }
    host.risutaniumPersonaModules = candidate
    return 'written'
}

function compareUnits(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0
}

type Draft = { persona: string, modules: string[] }

/** Freshly built, unfrozen drafts of the stored entries, so a writer never holds the memo's frozen arrays. */
function draftOf(read: Inspected): Draft[] {
    return read.kind === 'readable' ? read.entries.map((entry) => ({ persona: entry.persona, modules: [...entry.modules] })) : []
}

function canonical(drafts: Draft[]): PersonaModuleSetsV1 {
    const sets = drafts
        .map((entry) => ({ persona: entry.persona, modules: [...entry.modules].sort(compareUnits) }))
        .sort((a, b) => compareUnits(a.persona, b.persona))
    return { v: 1, sets }
}

function sameRoot(left: PersonaModuleSetsV1, right: PersonaModuleSetsV1): boolean {
    return left.sets.length === right.sets.length && left.sets.every((entry, at) => {
        const other = right.sets[at]
        return entry.persona === other.persona
            && entry.modules.length === other.modules.length
            && entry.modules.every((ref, index) => ref === other.modules[index])
    })
}

/** Commits `next` only when it differs from the stored value once both are in canonical order. */
function commitIfChanged(host: { risutaniumPersonaModules?: unknown }, read: Inspected, next: PersonaModuleSetsV1): 'written' | 'unchanged' | 'invalid' {
    if (sameRoot(canonical(draftOf(read)), next)) {
        return 'unchanged'
    }
    return commitPersonaModuleSets(host, next)
}

function holds(host: PersonaModuleSetsHost, personaId: string): boolean {
    return Array.isArray(host.personas) && host.personas.some((persona) => persona?.id === personaId)
}

/**
 * Turns `module` on or off in the set of persona `personaId`. On adds `module.id` unless a stored ref already matches the
 * module (by id or namespace), 'tooMany' at `PERSONA_SET_REFS_MAX` refs and 'invalid' for an id outside the ref limits. Off
 * removes the refs equal to the module's id or its non-empty namespace and drops the entry when it empties. 'gone' when no
 * persona holds the id.
 */
export function setPersonaModule(host: PersonaModuleSetsHost, personaId: string, module: ModuleRefShape, on: boolean): PersonaModuleSetWrite {
    const read = inspect(host.risutaniumPersonaModules)
    if (read.kind === 'unreadable') {
        return 'unreadable'
    }
    if (!isPersonaId(personaId) || !holds(host, personaId)) {
        return 'gone'
    }
    const drafts = draftOf(read)
    const at = drafts.findIndex((entry) => entry.persona === personaId)
    if (on) {
        if (!isRef(module.id)) {
            return 'invalid'
        }
        const refs = at >= 0 ? drafts[at].modules : []
        if (matchesModuleRef(module, new Set(refs))) {
            return 'unchanged'
        }
        if (refs.length >= PERSONA_SET_REFS_MAX) {
            return 'tooMany'
        }
        if (at >= 0) {
            drafts[at].modules.push(module.id)
        } else {
            drafts.push({ persona: personaId, modules: [module.id] })
        }
    } else {
        if (at < 0) {
            return 'unchanged'
        }
        const kept = drafts[at].modules.filter((ref) => ref !== module.id && ref !== module.namespace)
        if (kept.length === 0) {
            drafts.splice(at, 1)
        } else {
            drafts[at].modules = kept
        }
    }
    return commitIfChanged(host, read, canonical(drafts))
}

/**
 * Copies the entry of `fromId` to `toId`, never replacing an existing `toId` entry. 'absent' when `fromId` has no entry,
 * 'present' when `toId` already has one, 'gone' when no persona holds `toId`.
 */
export function copyPersonaModuleSet(host: PersonaModuleSetsHost, fromId: string, toId: string): PersonaModuleSetCopy {
    const read = inspect(host.risutaniumPersonaModules)
    if (read.kind === 'unreadable') {
        return 'unreadable'
    }
    if (!isPersonaId(toId) || !holds(host, toId)) {
        return 'gone'
    }
    const source = read.kind === 'readable' ? read.byPersona.get(fromId) : undefined
    if (!source) {
        return 'absent'
    }
    if (read.kind === 'readable' && read.byPersona.has(toId)) {
        return 'present'
    }
    const drafts = draftOf(read)
    drafts.push({ persona: toId, modules: [...source] })
    return commitPersonaModuleSets(host, canonical(drafts)) === 'written' ? 'copied' : 'absent'
}

/** How many refs match no row. A stub row keeps its `id` and `namespace`, so it counts as installed. */
export function notInstalledCount(rows: ReadonlyArray<ModuleRefShape>, refs: readonly string[]): number {
    let missing = 0
    for (const ref of refs) {
        const one: ReadonlySet<string> = new Set([ref])
        if (!rows.some((row) => matchesModuleRef(row, one))) {
            missing += 1
        }
    }
    return missing
}

export interface PersonaSetImportPlan {
    /** The stored root is unreadable: nothing is planned and nothing may be written. */
    unreadable: boolean
    write: PersonaModuleSet[]
    /** Candidates whose persona already has a set. */
    kept: number
    /** Candidates whose persona id no persona holds. */
    gone: number
    /** Candidates over `PERSONA_SET_REFS_MAX` refs. */
    tooMany: number
}
export interface PersonaSetImportResult {
    status: 'written' | 'unchanged' | 'unreadable' | 'invalid'
    /** The sets as imported, for Undo to compare against. Empty unless the status is 'written'. */
    written: PersonaModuleSet[]
    kept: number
    gone: number
    tooMany: number
}

function planFrom(host: PersonaModuleSetsHost, read: Inspected, candidates: ReadonlyArray<{ persona: string, modules: readonly string[] }>): PersonaSetImportPlan {
    const plan: PersonaSetImportPlan = { unreadable: false, write: [], kept: 0, gone: 0, tooMany: 0 }
    if (read.kind === 'unreadable') {
        plan.unreadable = true
        return plan
    }
    const taken = new Set<string>(read.kind === 'readable' ? read.byPersona.keys() : [])
    for (const candidate of candidates) {
        if (taken.has(candidate.persona)) {
            plan.kept++
        } else if (!isPersonaId(candidate.persona) || !holds(host, candidate.persona)) {
            plan.gone++
        } else {
            const refs = [...new Set(candidate.modules.filter(isRef))]
            if (refs.length === 0) {
                continue
            }
            if (refs.length > PERSONA_SET_REFS_MAX) {
                plan.tooMany++
            } else {
                taken.add(candidate.persona)
                plan.write.push({ persona: candidate.persona, modules: refs })
            }
        }
    }
    return plan
}

/** What `importPersonaModuleSets` would do now. Writes nothing. */
export function planPersonaSetImport(host: PersonaModuleSetsHost, candidates: ReadonlyArray<{ persona: string, modules: readonly string[] }>): PersonaSetImportPlan {
    return planFrom(host, inspect(host.risutaniumPersonaModules), candidates)
}

/**
 * Adds the sets of personas that have none, in one canonical commit. A persona's existing set always wins and an id no persona
 * holds is not imported. An unreadable root is left alone.
 */
export function importPersonaModuleSets(host: PersonaModuleSetsHost, candidates: ReadonlyArray<{ persona: string, modules: readonly string[] }>): PersonaSetImportResult {
    const read = inspect(host.risutaniumPersonaModules)
    const plan = planFrom(host, read, candidates)
    const result: PersonaSetImportResult = { status: 'unchanged', written: [], kept: plan.kept, gone: plan.gone, tooMany: plan.tooMany }
    if (plan.unreadable) {
        result.status = 'unreadable'
        return result
    }
    if (plan.write.length === 0) {
        return result
    }
    const drafts = draftOf(read)
    for (const entry of plan.write) {
        drafts.push({ persona: entry.persona, modules: [...entry.modules] })
    }
    result.status = commitIfChanged(host, read, canonical(drafts))
    if (result.status === 'written') {
        result.written = plan.write.map((entry) => ({ persona: entry.persona, modules: [...entry.modules] }))
    }
    return result
}

/**
 * Undo of `importPersonaModuleSets`: removes an entry only while its refs are set-equal to the written ones. `kept` names the
 * personas whose entry was edited since. An unreadable root is left alone.
 */
export function removeImportedPersonaSets(host: { risutaniumPersonaModules?: unknown }, written: ReadonlyArray<{ persona: string, modules: readonly string[] }>): { status: 'written' | 'unchanged' | 'unreadable' | 'invalid', kept: string[], removed: string[] } {
    const read = inspect(host.risutaniumPersonaModules)
    if (read.kind === 'unreadable') {
        return { status: 'unreadable', kept: written.map((entry) => entry.persona), removed: [] }
    }
    const drafts = draftOf(read)
    const kept: string[] = []
    const removed: string[] = []
    for (const entry of written) {
        const at = drafts.findIndex((draft) => draft.persona === entry.persona)
        if (at < 0) {
            continue
        }
        const now = new Set(drafts[at].modules)
        const was = new Set(entry.modules)
        if (now.size === was.size && [...now].every((ref) => was.has(ref))) {
            drafts.splice(at, 1)
            removed.push(entry.persona)
        } else {
            kept.push(entry.persona)
        }
    }
    return { status: removed.length === 0 ? 'unchanged' : commitIfChanged(host, read, canonical(drafts)), kept, removed }
}

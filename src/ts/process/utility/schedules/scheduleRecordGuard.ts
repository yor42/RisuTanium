/**
 * The record-shape guard (MC-13207): a schedule record never carries a grant, a folder handle, an alias or an approval. Grants,
 * claims and handles live in the device-local consent files, never in the database, a `.bin` or a `.rtb`, and a scheduled run
 * never holds one. The guard is the mechanical form of that rule, so a later run kind that bears tools cannot add such a member
 * to a list entry, the state file, a ledger entry or a run entry unnoticed.
 *
 * It judges member names, never values or the ids that key a map: a schedule id of `grant-1` is an ordinary key of `arms` and
 * `ledger`. It applies to what this build writes. A member a newer build wrote stays as stored and keeps reading (MC-350):
 * `introducedForbidden` names only paths the write adds, so a kept member at its stored path never blocks a write and is never
 * stripped; one a write copies or moves to another path (into a `prior` copy, or by an array index shift) counts as added. The
 * module imports nothing: the restore step's module graph reaches it.
 */

/** A member name is forbidden when its letters and digits, lowercased, contain one of these. */
const FORBIDDEN_FRAGMENTS: readonly string[] = ['grant', 'handle', 'alias', 'approv']
const MAX_DEPTH = 32

export function isForbiddenMemberName(name: string): boolean {
    const flat = name.toLowerCase().replace(/[^a-z0-9]/g, '')
    return FORBIDDEN_FRAGMENTS.some((fragment) => flat.includes(fragment))
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function walk(value: unknown, path: string, idMaps: ReadonlySet<string>, out: string[], depth: number): void {
    if (depth > MAX_DEPTH) {
        out.push(`${path}/<too-deep>`)
        return
    }
    if (Array.isArray(value)) {
        value.forEach((item, index) => walk(item, `${path}/${index}`, idMaps, out, depth + 1))
        return
    }
    if (!isObject(value)) {
        return
    }
    for (const key of Object.keys(value)) {
        const here = `${path}/${key}`
        const keyedById = depth === 0 && idMaps.has(key)
        if (!keyedById && isForbiddenMemberName(key)) {
            out.push(here)
        }
        const child = value[key]
        if (keyedById && isObject(child)) {
            for (const id of Object.keys(child)) {
                walk(child[id], `${here}/${id}`, idMaps, out, depth + 2)
            }
        } else {
            walk(child, here, idMaps, out, depth + 1)
        }
    }
}

/**
 * The paths of every forbidden member name in `value`, at any depth and through arrays. `idMaps` names top-level members whose
 * keys are schedule ids (`arms`, `ledger` of the state file): their keys are not judged, their values are. A nesting deeper
 * than the cap counts as forbidden, so the cap cannot hide a member.
 */
export function forbiddenMemberPaths(value: unknown, idMaps: readonly string[] = []): string[] {
    const out: string[] = []
    walk(value, '', new Set(idMaps), out, 0)
    return out
}

/** The forbidden paths `after` has that `before` did not: what a write adds. `before` is the stored value, `null` when none. */
export function introducedForbidden(before: unknown, after: unknown, idMaps: readonly string[] = []): string[] {
    const stored = new Set(before === null || before === undefined ? [] : forbiddenMemberPaths(before, idMaps))
    return forbiddenMemberPaths(after, idMaps).filter((path) => !stored.has(path))
}

/** Thrown by a write step that would add a forbidden member; the step's own catch turns it into its `failed` answer. */
export class ScheduleRecordGuardError extends Error {
    constructor(readonly paths: readonly string[]) {
        super(`A schedule record may not carry a grant, handle, alias or approval: ${paths.slice(0, 5).join(', ')}`)
        this.name = 'ScheduleRecordGuardError'
    }
}

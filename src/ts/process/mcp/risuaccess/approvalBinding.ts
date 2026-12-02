/**
 * The fail-closed write authority of the 13 mutating `internal:risuai` tools. A write runs only with an approval
 * record the gate made for this very arguments object (and only while the live target, entry, lowLevelAccess and
 * arguments still match it), or with a user-call mark the Playground sets. A call with neither, a clone of the
 * approved arguments, a second call with the same object, or a handler called with no authority, is refused and
 * writes nothing. Both side tables are keyed by object identity, so a model cannot forge either.
 */
import type { MCPToolCallContext } from '../mcplib'

/** The tools that write; the gate's `mutating` class for `internal:risuai` is exactly this set. */
export const RISUACCESS_WRITE_TOOLS: ReadonlySet<string> = new Set([
    'risu-set-character-info',
    'risu-set-character-lorebook',
    'risu-delete-character-lorebook',
    'risu-set-character-regex-scripts',
    'risu-delete-character-regex-scripts',
    'risu-delete-character-additional-assets',
    'risu-set-character-lua-script',
    'risu-set-module-info',
    'risu-set-module-lorebook',
    'risu-delete-module-lorebook',
    'risu-set-module-regex-script',
    'risu-delete-module-regex-script',
    'risu-set-module-lua-script',
])

export const NOT_APPROVED = 'Error: this change was not approved in the approval prompt; nothing was written. Call the tool again.'
export const TARGET_CHANGED = 'Error: the target changed while the approval was open; nothing was written. Call the tool again.'

/** The addressed entry as bound: its place and content, or that it must not exist yet; null when the tool addresses none. */
export type EntryBinding = { index: number, fingerprint: string } | 'absent' | null

export type WriteBinding = {
    tool: string
    /** The chaId or module id; a character with an empty chaId is bound by object reference. */
    target: string | object
    entry: EntryBinding
    /** The lowLevelAccess value the approval showed (or enabling relies on); null when nothing is bound. */
    lowLevelAccess: boolean | null
    argsJson: string
}

export type WriteAuthority =
    | { kind: 'approved', binding: WriteBinding, args: unknown }
    | { kind: 'user' }

/** What the live state looks like to the handler right before it applies. */
export type LiveWriteState = {
    target: string | object
    entry: EntryBinding
    lowLevelAccess: boolean | null
}

export type RisuWriteContext = MCPToolCallContext & { writeAuthority?: WriteAuthority }

const approvals = new WeakMap<object, WriteBinding>()
const userCalls = new WeakSet<object>()

/** Called by the gate only, when the user said yes to this call. Ignores arguments that are not an object. */
export function recordApproval(args: unknown, binding: WriteBinding): void {
    if (typeof args === 'object' && args !== null) {
        approvals.set(args, binding)
    }
}

/** Called by the Playground's call path only. Ignores arguments that are not an object. */
export function markUserCall(args: unknown): void {
    if (typeof args === 'object' && args !== null) {
        userCalls.add(args)
    }
}

/**
 * Takes the authority of this arguments object: both entries are read and deleted, so it serves one call. An
 * approval record wins over a user mark; with neither, null.
 */
export function takeWriteAuthority(args: unknown): WriteAuthority | null {
    if (typeof args !== 'object' || args === null) {
        return null
    }
    const binding = approvals.get(args)
    const user = userCalls.has(args)
    approvals.delete(args)
    userCalls.delete(args)
    if (binding) {
        return { kind: 'approved', binding, args }
    }
    return user ? { kind: 'user' } : null
}

/**
 * The one comparison every write handler runs right before it applies. A missing authority is refused, so a
 * handler or method called directly fails closed; a user call is re-planned on live state only; an approved call
 * must still see the target, entry, lowLevelAccess and arguments it was approved for.
 */
export function bindingProblem(authority: WriteAuthority | undefined, live: LiveWriteState): string | null {
    if (!authority) {
        return NOT_APPROVED
    }
    if (authority.kind === 'user') {
        return null
    }
    const { binding } = authority
    if (live.target !== binding.target) {
        return TARGET_CHANGED
    }
    if (binding.entry === 'absent') {
        if (live.entry !== 'absent') {
            return TARGET_CHANGED
        }
    } else if (binding.entry !== null) {
        if (live.entry === null || live.entry === 'absent' || live.entry.index !== binding.entry.index || live.entry.fingerprint !== binding.entry.fingerprint) {
            return TARGET_CHANGED
        }
    }
    if (binding.lowLevelAccess !== null && live.lowLevelAccess !== binding.lowLevelAccess) {
        return TARGET_CHANGED
    }
    if (JSON.stringify(authority.args) !== binding.argsJson) {
        return TARGET_CHANGED
    }
    return null
}

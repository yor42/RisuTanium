/**
 * The Apply of an owned suggestion card (the settings or one persona). The conversation outcome is decided first, and the
 * app data is written only when that decision was stored: a refused outcome write (a read-only record, a peer's change) writes
 * nothing, and a decided card cannot be applied again. Everything after the loads runs in one synchronous block, so nothing
 * interleaves between the checks, the decision and the writes. Loaded only by dynamic import.
 */
import type { JsonValue } from '../storage/blockFrame'
import type { Database } from '../storage/database.svelte'
import { DBState } from '../stores.svelte'
import type { IrisDecision } from '../process/utility/conversations/irisCards'
import type { HybridApplyResult } from './irisCardApply'
import type { IrisOwnedProposal } from './irisOwnedKind'
import { personaRefused, personaStale } from './irisPersonaProposal'
import { settingsRefused, settingsStale } from './irisSettingsProposal'

/** The write operations an owned Apply needs, loaded on use so the module list operations and the persona list stay out of this module's own load. */
export interface OwnedOps {
    setModuleGlobal: (id: string, on: boolean) => void
    editPersona: (db: Database, id: string, field: 'name' | 'personaPrompt' | 'note', value: string) => boolean
}

export async function loadOwnedOps(): Promise<OwnedOps> {
    const [list, persona] = await Promise.all([import('../process/moduleListOps'), import('../personaList')])
    return {
        setModuleGlobal: list.setModuleGlobal,
        editPersona: persona.editPersona as OwnedOps['editPersona'],
    }
}

export interface OwnedApplyContext {
    /** Whether the tap is still the live one: the key is held, no run of the conversation is live and the stored item is unchanged. */
    isLive: () => boolean
    /** Stores the decision of the card; false when the store refused it. */
    decide: (decision: IrisDecision) => boolean
    /** Loads the write operations; defaults to the real ones. */
    load?: () => Promise<OwnedOps>
}

function refusedNow(proposal: IrisOwnedProposal): boolean {
    return proposal.owner.k === 'settings' ? settingsRefused(proposal) : personaRefused(proposal)
}

function staleNow(proposal: IrisOwnedProposal): boolean {
    return proposal.owner.k === 'settings' ? settingsStale(proposal) : personaStale(proposal)
}

function write(proposal: IrisOwnedProposal, ops: OwnedOps): void {
    const db = DBState.db as unknown as Record<string, JsonValue>
    for (const change of proposal.changes) {
        if (change.kind === 'scalar') {
            db[change.path] = change.after
        } else if (change.kind === 'module') {
            ops.setModuleGlobal(change.id, change.after)
        } else if (proposal.owner.k === 'persona') {
            if (!ops.editPersona(DBState.db, proposal.owner.id, change.path, change.after)) {
                console.error('Iris: A suggestion was applied but no persona held its id, so a value was not written.')
            }
        }
    }
}

/** Whether every change reads back as written; a mismatch is logged and never decided again. */
function readBack(proposal: IrisOwnedProposal): boolean {
    const db = DBState.db as unknown as Record<string, unknown>
    for (const change of proposal.changes) {
        if (change.kind === 'scalar' && db[change.path] !== change.after) {
            return false
        }
        if (change.kind === 'module') {
            const list: unknown = db.enabledModules
            if (!Array.isArray(list) || list.includes(change.id) !== change.after) {
                return false
            }
        }
    }
    return true
}

/**
 * Applies a frozen owned proposal after the person's tap. Block (a) re-checks every change against its kind's allow-list and
 * the live refusals; a refusal leaves the card pending and decides nothing. Block (b) compares each `before` with the live
 * value; a difference settles the card `stale`. Then the outcome is decided, and only when it was stored are the values written.
 */
export async function applyOwnedCard(proposal: IrisOwnedProposal, context: OwnedApplyContext): Promise<HybridApplyResult> {
    const ops = await (context.load ?? loadOwnedOps)()
    if (!context.isLive()) {
        return { kind: 'ignored' }
    }
    if (refusedNow(proposal)) {
        return { kind: 'ignored' }
    }
    if (staleNow(proposal)) {
        return context.decide('stale') ? { kind: 'decided', decision: 'stale', outcome: null } : { kind: 'ignored' }
    }
    if (!context.decide('applied')) {
        return { kind: 'ignored' }
    }
    try {
        write(proposal, ops)
    } catch (error) {
        console.error('Iris: A suggestion was decided but its values could not all be written:', error)
    }
    if (!readBack(proposal)) {
        console.error('Iris: A suggestion was applied but a value did not read back as written.')
    }
    return { kind: 'decided', decision: 'applied', outcome: null }
}

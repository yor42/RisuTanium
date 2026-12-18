import { DBState } from '../../../stores.svelte'
import { rawHash } from '../../memory/chroMemory/records'
import { readMemory } from '../assistants/memoryModel'
import { readAssistantBinding, readMarkerEra, type Conversation } from '../conversations/conversationModel'
import { retrievalSources, type SourceTurn } from '../conversations/memoryEligibility'
import { isConversationTombstoned, readableConversations } from '../conversations/conversationStore'

/**
 * The saved conversations that may feed an assistant's memory. Every call reads the live list and classifies it again; nothing
 * is kept between calls. Only the turns `retrievalSources` admits are ever returned, so file text is never a source.
 */

/** What a recall is for: the assistant whose memory it reads and the conversation that is asking (never its own source). */
export interface MemoryScope {
    assistantId: string
    conversationId: string
}

interface SourcePolicy {
    /** The profile-wide answer for chats without the marker era is a readable `include`. */
    legacyIncluded: boolean
    /** `assistantId`, `conversationId` and `rawHash` of every readable suppression. */
    suppressed: ReadonlySet<string>
}

const KEY_SEP = '\u0000'

function suppressionKey(assistantId: string, conversationId: string, hash: string): string {
    return [assistantId, conversationId, hash].join(KEY_SEP)
}

/** The source policy of the live container, or null when the container is inert (it gives nothing). */
function readPolicy(): SourcePolicy | null {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return null
    }
    if (state.kind === 'absent') {
        return { legacyIncluded: false, suppressed: new Set() }
    }
    const suppressed = new Set<string>()
    for (const view of state.suppressions) {
        if (view.record !== null) {
            suppressed.add(suppressionKey(view.record.assistantId, view.record.conversationId, view.record.rawHash))
        }
    }
    return { legacyIncluded: state.choice.state === 'readable' && state.choice.choice === 'include', suppressed }
}

/** Whether a saved conversation may be a source of this assistant's memory for the asking conversation. */
function conversationIsSource(item: Conversation, scope: MemoryScope, policy: SourcePolicy): boolean {
    if (item.id === scope.conversationId || isConversationTombstoned(item.id)) {
        return false
    }
    const binding = readAssistantBinding(item.record)
    if (binding.kind !== 'bound' || binding.id !== scope.assistantId) {
        return false
    }
    return readMarkerEra(item.record) === 'known' || policy.legacyIncluded
}

function isSuppressed(policy: SourcePolicy, assistantId: string, source: SourceTurn): boolean {
    return policy.suppressed.has(suppressionKey(assistantId, source.conversationId, rawHash(source.text)))
}

/** The turns that may be recalled for this scope, in conversation then turn order. An inert container gives nothing. */
export function memorySourceTurns(scope: MemoryScope): SourceTurn[] {
    const policy = readPolicy()
    if (policy === null) {
        return []
    }
    const out: SourceTurn[] = []
    for (const item of readableConversations()) {
        if (!conversationIsSource(item, scope, policy)) {
            continue
        }
        for (const source of retrievalSources(item)) {
            if (!isSuppressed(policy, scope.assistantId, source)) {
                out.push(source)
            }
        }
    }
    return out
}

/** Whether the turn is still a source right now: its conversation qualifies, the turn is eligible, unchanged and not suppressed. */
export function turnIsStillSource(scope: MemoryScope, conversationId: string, turnId: string, hash: string): boolean {
    const policy = readPolicy()
    if (policy === null) {
        return false
    }
    const item = readableConversations().find((candidate) => candidate.id === conversationId)
    if (item === undefined || !conversationIsSource(item, scope, policy)) {
        return false
    }
    const source = retrievalSources(item).find((candidate) => candidate.turnId === turnId)
    return source !== undefined && rawHash(source.text) === hash && !isSuppressed(policy, scope.assistantId, source)
}

import { DBState } from '../../../stores.svelte'
import { rawHash } from '../../memory/chroMemory/records'
import { assistantAcceptsWork, findAssistant } from '../assistants/assistantModel'
import { readMemory, type MemoryNoteView } from '../assistants/memoryModel'
import { readAssistantBinding, readMarkerEra, type Conversation } from '../conversations/conversationModel'
import { placeOf, retrievalSources, type SourceTurn } from '../conversations/memoryEligibility'
import { getSavedConversation, isConversationTombstoned, readableConversations } from '../conversations/conversationStore'
import { liveWorkspaceMemory, type WorkspaceMemoryRead } from '../workspace/workspaceMemory'

/**
 * The saved conversations and notes that may feed a reader's memory. Every call reads the live list, the live switches and
 * the live bindings and classifies again; nothing is kept between calls (a switch read is cached only for the one call that
 * made it). Only the turns `retrievalSources` admits are ever returned: an assistant turn at or after a stored file-context
 * mark, and any turn with an unknown mark, are never sources, while unmarked workspace replies are (MC-14498 item 7).
 *
 * Recall and `revalidate` share these rules, so a source that recall may offer is exactly one that the last check accepts.
 */

/** Whose memory is read. Only an assistant's own memory exists; any other kind reads nothing. */
export type MemoryOwner = { kind: 'assistant', assistantId: string }

/** Where the asking conversation lives: outside every workspace, or in one workspace. */
export type Place = { kind: 'none' } | { kind: 'workspace', id: string }

/** The asking side of a recall: whose memory it reads and the place the asking conversation is in. */
export interface MemoryReader {
    owner: MemoryOwner
    place: Place
}

interface SourcePolicy {
    /** The profile-wide answer for chats without the marker era is a readable `include`. */
    legacyIncluded: boolean
    /** `assistantId`, `conversationId` and `rawHash` of every readable suppression. */
    suppressed: ReadonlySet<string>
}

/** The workspace switch reads of one call, so a workspace is read once however many of its chats are candidates. */
type SwitchCache = Map<string, WorkspaceMemoryRead | { kind: 'gone' }>

const KEY_SEP = '\u0000'

function suppressionKey(assistantId: string, conversationId: string, hash: string): string {
    return [assistantId, conversationId, hash].join(KEY_SEP)
}

function switchesOf(cache: SwitchCache, workspaceId: string): WorkspaceMemoryRead | { kind: 'gone' } {
    let read = cache.get(workspaceId)
    if (read === undefined) {
        read = liveWorkspaceMemory(workspaceId)
        cache.set(workspaceId, read)
    }
    return read
}

function switchOn(cache: SwitchCache, workspaceId: string, which: 'personalIn' | 'chatsOut'): boolean {
    const read = switchesOf(cache, workspaceId)
    return read.kind === 'switches' && read[which]
}

/** Whether the owner's memory is on right now. An unknown owner kind reads nothing. */
export function ownerReadsMemory(owner: MemoryOwner): boolean {
    if (owner.kind !== 'assistant') {
        return false
    }
    return assistantAcceptsWork(owner.assistantId) && findAssistant(owner.assistantId)?.memory === true
}

/** Whether recall and `revalidate` may give anything: the owner reads memory and the reader's workspace, if any, still exists. */
export function readerUsable(reader: MemoryReader): boolean {
    if (!ownerReadsMemory(reader.owner)) {
        return false
    }
    return reader.place.kind === 'none' || switchesOf(new Map(), reader.place.id).kind !== 'gone'
}

/**
 * Whether a source in `sourcePlace` may be read from `reader`'s place. Outside workspaces: sources outside workspaces, and
 * the chats of a live workspace whose chats-out switch is on. In workspace W: W's own sources, and sources outside
 * workspaces when W's personal-in switch is on. Another workspace is never reached.
 */
function placeAllows(reader: MemoryReader, sourcePlace: Place, cache: SwitchCache): boolean {
    if (reader.place.kind === 'none') {
        return sourcePlace.kind === 'none' || switchOn(cache, sourcePlace.id, 'chatsOut')
    }
    if (sourcePlace.kind === 'workspace') {
        return sourcePlace.id === reader.place.id
    }
    return switchOn(cache, reader.place.id, 'personalIn')
}

/** The source place of a record, or null when this build cannot read it. */
function sourcePlaceOf(item: Conversation): Place | null {
    const place = placeOf(item.record)
    return place.kind === 'unreadable' ? null : place
}

/** Whether the owner of the reader owns this conversation: the same bound assistant. An unreadable binding is not a binding. */
function ownerMatches(owner: MemoryOwner, item: Conversation): boolean {
    if (owner.kind !== 'assistant') {
        return false
    }
    const binding = readAssistantBinding(item.record)
    return binding.kind === 'bound' && binding.id === owner.assistantId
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

/** Whether a saved conversation may be a source of this reader's memory for the asking conversation. */
function conversationIsSource(item: Conversation, reader: MemoryReader, askingId: string, policy: SourcePolicy, cache: SwitchCache): boolean {
    if (item.id === askingId || isConversationTombstoned(item.id)) {
        return false
    }
    if (!ownerMatches(reader.owner, item)) {
        return false
    }
    const place = sourcePlaceOf(item)
    if (place === null || !placeAllows(reader, place, cache)) {
        return false
    }
    return readMarkerEra(item.record) === 'known' || policy.legacyIncluded
}

/** Whether a note may be a source: a readable, enabled, own, non-empty note, read from outside workspaces or from a workspace with personal-in on. */
export function noteIsSource(view: MemoryNoteView, reader: MemoryReader, cache: SwitchCache = new Map()): boolean {
    const record = view.record
    if (reader.owner.kind !== 'assistant' || !view.readable || record === null || view.disabled
        || record.assistantId !== reader.owner.assistantId || record.text.trim() === '') {
        return false
    }
    return reader.place.kind === 'none' || switchOn(cache, reader.place.id, 'personalIn')
}

function isSuppressed(policy: SourcePolicy, owner: MemoryOwner, source: SourceTurn): boolean {
    return owner.kind === 'assistant' && policy.suppressed.has(suppressionKey(owner.assistantId, source.conversationId, rawHash(source.text)))
}

/** The live notes that may be recalled by this reader. An inert or absent container gives none. */
export function memorySourceNotes(reader: MemoryReader): MemoryNoteView[] {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind !== 'usable') {
        return []
    }
    const cache: SwitchCache = new Map()
    return state.notes.filter((view) => noteIsSource(view, reader, cache))
}

/** The turns that may be recalled by this reader, in conversation then turn order. An inert container gives nothing. */
export function memorySourceTurns(reader: MemoryReader, askingId: string): SourceTurn[] {
    const policy = readPolicy()
    if (policy === null) {
        return []
    }
    const cache: SwitchCache = new Map()
    const out: SourceTurn[] = []
    for (const item of readableConversations()) {
        if (!conversationIsSource(item, reader, askingId, policy, cache)) {
            continue
        }
        for (const source of retrievalSources(item)) {
            if (!isSuppressed(policy, reader.owner, source)) {
                out.push(source)
            }
        }
    }
    return out
}

/** Whether the turn is still a source right now: its conversation qualifies, the turn is eligible, unchanged and not suppressed. */
export function turnIsStillSource(reader: MemoryReader, askingId: string, conversationId: string, turnId: string, hash: string): boolean {
    const policy = readPolicy()
    if (policy === null) {
        return false
    }
    const item = readableConversations().find((candidate) => candidate.id === conversationId)
    if (item === undefined || !conversationIsSource(item, reader, askingId, policy, new Map())) {
        return false
    }
    const source = retrievalSources(item).find((candidate) => candidate.turnId === turnId)
    return source !== undefined && rawHash(source.text) === hash && !isSuppressed(policy, reader.owner, source)
}

/**
 * Whether a recalled item comes from another place than the reader's: a note read inside a workspace, or a conversation
 * whose place differs from the reader's. An item whose conversation is gone is not counted.
 */
export function itemCrossesPlace(reader: MemoryReader, item: { kind: 'note' } | { kind: 'turn', conversationId: string }): boolean {
    if (item.kind === 'note') {
        return reader.place.kind === 'workspace'
    }
    const source = getSavedConversation(item.conversationId)
    const place = source === undefined ? null : sourcePlaceOf(source)
    if (place === null) {
        return false
    }
    return place.kind !== reader.place.kind || (place.kind === 'workspace' && reader.place.kind === 'workspace' && place.id !== reader.place.id)
}

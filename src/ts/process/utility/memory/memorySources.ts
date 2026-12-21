import { DBState } from '../../../stores.svelte'
import { rawHash } from '../../memory/chroMemory/records'
import { assistantAcceptsWork, findAssistant } from '../assistants/assistantModel'
import { readMemory, type MemoryNoteRecord, type MemoryNoteView } from '../assistants/memoryModel'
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

/**
 * Whose memory is read: one assistant's own, or the memory shared by chats without an assistant (the casual owner, which
 * reads no notes and no bound chat). Any other kind reads nothing.
 */
export type MemoryOwner = { kind: 'assistant', assistantId: string } | { kind: 'casual' }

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
    /** `conversationId` and `rawHash` of every readable left-out entry; it applies to the chat under whichever owner reads it. */
    leftOut: ReadonlySet<string>
}

/** The workspace switch reads of one call, so a workspace is read once however many of its chats are candidates. */
type SwitchCache = Map<string, WorkspaceMemoryRead | { kind: 'gone' }>

const KEY_SEP = '\u0000'

function suppressionKey(assistantId: string, conversationId: string, hash: string): string {
    return [assistantId, conversationId, hash].join(KEY_SEP)
}

function leftOutKey(conversationId: string, hash: string): string {
    return [conversationId, hash].join(KEY_SEP)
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

/** Whether the casual switch is on in the live container; an absent or unreadable switch reads off. */
function casualMemoryOn(): boolean {
    const state = readMemory(DBState.db.utilityMemory)
    return state.kind === 'usable' && state.casual.state === 'readable' && state.casual.on
}

/** Whether the owner's memory is on right now. An unknown owner kind reads nothing. */
export function ownerReadsMemory(owner: MemoryOwner): boolean {
    if (owner.kind === 'casual') {
        return casualMemoryOn()
    }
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

/**
 * Whether the owner of the reader owns this conversation: the same bound assistant, or, for the casual owner, no binding at all
 * (in either mode). An unreadable binding is not a binding and belongs to nobody.
 */
function ownerMatches(owner: MemoryOwner, item: Conversation): boolean {
    const binding = readAssistantBinding(item.record)
    if (owner.kind === 'casual') {
        return binding.kind === 'none'
    }
    if (owner.kind !== 'assistant') {
        return false
    }
    return binding.kind === 'bound' && binding.id === owner.assistantId
}

/** The source policy of the live container, or null when the container is inert (it gives nothing). */
function readPolicy(): SourcePolicy | null {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return null
    }
    if (state.kind === 'absent') {
        return { legacyIncluded: false, suppressed: new Set(), leftOut: new Set() }
    }
    const suppressed = new Set<string>()
    for (const view of state.suppressions) {
        if (view.record !== null) {
            suppressed.add(suppressionKey(view.record.assistantId, view.record.conversationId, view.record.rawHash))
        }
    }
    const leftOut = new Set<string>()
    for (const view of state.leftOut) {
        if (view.record !== null) {
            leftOut.add(leftOutKey(view.record.conversationId, view.record.rawHash))
        }
    }
    return { legacyIncluded: state.choice.state === 'readable' && state.choice.choice === 'include', suppressed, leftOut }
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

/**
 * Whether the user told this owner's memory to forget the turn. A left-out entry applies to its chat whichever owner reads it
 * (the chat already matched the owner); a suppression applies only to the assistant it names.
 */
function isSuppressed(policy: SourcePolicy, owner: MemoryOwner, source: SourceTurn): boolean {
    const hash = rawHash(source.text)
    if (policy.leftOut.has(leftOutKey(source.conversationId, hash))) {
        return true
    }
    return owner.kind === 'assistant' && policy.suppressed.has(suppressionKey(owner.assistantId, source.conversationId, hash))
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
 * Where a recalled turn stands now, for display only. `in` and `left-out` carry the live source turn and its conversation;
 * `gone` carries nothing. Nothing here changes what is recalled.
 */
export type TurnStanding = { kind: 'in' | 'left-out', source: SourceTurn, conversation: Conversation } | { kind: 'gone' }

/**
 * The standing of one recalled turn under the same source rules as `turnIsStillSource`, except that the owner's own on/off and
 * the asking conversation are not part of it. A turn is `left-out` only after every other rule passed; a conversation that
 * no longer qualifies, a turn that changed, an inert container and a source workspace that no longer exists are `gone`.
 */
export function turnStandingNow(reader: MemoryReader, conversationId: string, turnId: string, hash: string): TurnStanding {
    const gone: TurnStanding = { kind: 'gone' }
    const policy = readPolicy()
    if (policy === null) {
        return gone
    }
    const conversation = readableConversations().find((candidate) => candidate.id === conversationId)
    const cache: SwitchCache = new Map()
    if (conversation === undefined || !conversationIsSource(conversation, reader, '', policy, cache)) {
        return gone
    }
    const place = sourcePlaceOf(conversation)
    if (place !== null && place.kind === 'workspace' && switchesOf(cache, place.id).kind === 'gone') {
        return gone
    }
    const source = retrievalSources(conversation).find((candidate) => candidate.turnId === turnId)
    if (source === undefined || rawHash(source.text) !== hash) {
        return gone
    }
    return { kind: isSuppressed(policy, reader.owner, source) ? 'left-out' : 'in', source, conversation }
}

/** Where a recalled note stands now, for display only: `off` is a disabled note that is otherwise a source. */
export type NoteStanding = { kind: 'in' | 'off', record: MemoryNoteRecord } | { kind: 'gone' }

/**
 * The standing of one recalled note: `gone` when it is missing or unreadable, belongs to another assistant, changed, is empty,
 * or the reader's place does not reach it; `off` when it is disabled; otherwise `in`. The casual owner reads no notes.
 */
export function noteStandingNow(reader: MemoryReader, noteId: string, hash: string): NoteStanding {
    const gone: NoteStanding = { kind: 'gone' }
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind !== 'usable' || reader.owner.kind !== 'assistant') {
        return gone
    }
    const view = state.notes.find((note) => note.readable && note.id === noteId)
    const record = view?.record ?? null
    if (view === undefined || record === null || record.assistantId !== reader.owner.assistantId
        || rawHash(record.text) !== hash || record.text.trim() === '') {
        return gone
    }
    if (!noteIsSource({ ...view, disabled: false }, reader)) {
        return gone
    }
    return { kind: view.disabled ? 'off' : 'in', record }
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

/** Whose list a left-out row is shown in: one assistant's, or the profile's "chats without an assistant". */
export type LeftOutScope = { kind: 'assistant', assistantId: string } | { kind: 'casual' }

/** A left-out entry as a list shows it; `array` names the stored array that holds it, so an undo hits the right writer. */
export interface LeftOutRow {
    array: 'suppressed' | 'chatLeftOut'
    conversationId: string
    rawHash: string
    at: number
}

/**
 * The readable left-out entries a list shows, in stored order. An assistant's list holds its own `suppressed` entries and the
 * `chatLeftOut` entries of the chats bound to it. The profile list holds every `chatLeftOut` entry whose chat is not bound to
 * an assistant that exists: unbound chats, chats of a deleted assistant, chats with an unreadable binding and deleted chats.
 * Nothing that counts toward the cap is left out of both lists.
 */
export function leftOutRows(scope: LeftOutScope): LeftOutRow[] {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind !== 'usable') {
        return []
    }
    const rows: LeftOutRow[] = []
    if (scope.kind === 'assistant') {
        for (const view of state.suppressions) {
            if (view.record !== null && view.record.assistantId === scope.assistantId) {
                rows.push({ array: 'suppressed', conversationId: view.record.conversationId, rawHash: view.record.rawHash, at: view.record.at })
            }
        }
    }
    const conversations = new Map(readableConversations().map((item) => [item.id, item]))
    for (const view of state.leftOut) {
        const record = view.record
        if (record === null) {
            continue
        }
        const item = conversations.get(record.conversationId)
        const binding = item === undefined ? null : readAssistantBinding(item.record)
        const boundTo = binding !== null && binding.kind === 'bound' && findAssistant(binding.id) !== undefined ? binding.id : null
        const shownHere = scope.kind === 'assistant' ? boundTo === scope.assistantId : boundTo === null
        if (shownHere) {
            rows.push({ array: 'chatLeftOut', conversationId: record.conversationId, rawHash: record.rawHash, at: record.at })
        }
    }
    return rows
}

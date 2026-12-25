import { untrack } from 'svelte'
import { get } from 'svelte/store'
import { chatSurface, onSurfaceHiding } from '../lib/ChatScreens/chatSurface.svelte'
import { installChatParseNote } from './chatOpeningState.svelte'
import { chatOpened } from './gui/chatOpened'
import { registerLeaveFlush } from './process/leaveFlush'
import { getDatabase } from './storage/database.svelte'
import { selectedCharID } from './stores.svelte'

/**
 * Which chats began to open and did not finish. The entry is written when the selected chat is first parsed and
 * removed when it has opened or the page ends the open in any normal way, so an entry that survives is left by a
 * page that died or froze while the chat opened. The value lives in `localStorage`, outside the database, the
 * save and the dirty tracker, as a JSON list of `{ chaId, chatId }`. Nothing here throws: storage that is
 * blocked, full or holding something unexpected reads as "nothing unfinished", a failed write is ignored, a
 * read never writes, and each write re-reads first.
 */

export const CHAT_OPENING_KEY = 'risutanium.chat.opening'

/** How often an opening asks whether its chat has opened. */
const OPEN_CHECK_MS = 500

export interface ChatRef {
    chaId: string
    chatId: string
}

interface Opening {
    pair: ChatRef
    /** The entry existed before this opening, so only a chat that really opens removes it. */
    had: boolean
    stops: Array<() => void>
}

function samePair(a: ChatRef | null, b: ChatRef | null): boolean {
    return a !== null && b !== null && a.chaId === b.chaId && a.chatId === b.chatId
}

function asRef(value: unknown): ChatRef | null {
    if (typeof value !== 'object' || value === null) {
        return null
    }
    const { chaId, chatId } = value as { chaId?: unknown, chatId?: unknown }
    return typeof chaId === 'string' && chaId !== '' && typeof chatId === 'string' && chatId !== '' ? { chaId, chatId } : null
}

function readEntries(): ChatRef[] {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(CHAT_OPENING_KEY) ?? '[]')
        return Array.isArray(parsed) ? parsed.map(asRef).filter((entry): entry is ChatRef => entry !== null) : []
    } catch {
        return []
    }
}

function writeEntries(entries: ChatRef[]): void {
    try {
        if (entries.length === 0) {
            localStorage.removeItem(CHAT_OPENING_KEY)
        } else {
            localStorage.setItem(CHAT_OPENING_KEY, JSON.stringify(entries))
        }
    } catch {
        // Nothing is marked, or the entry stays.
    }
}

function hasEntry(pair: ChatRef): boolean {
    return readEntries().some((entry) => samePair(entry, pair))
}

function addEntry(pair: ChatRef): void {
    const entries = readEntries()
    if (!entries.some((entry) => samePair(entry, pair))) {
        writeEntries([...entries, pair])
    }
}

function removeEntry(pair: ChatRef): void {
    const entries = readEntries()
    const kept = entries.filter((entry) => !samePair(entry, pair))
    if (kept.length !== entries.length) {
        writeEntries(kept)
    }
}

/** The selected character's current chat, or null when nothing is selected or an id is missing. */
function selectedPair(): ChatRef | null {
    const character = getDatabase().characters?.[get(selectedCharID)]
    const chatId = character?.chats?.[character.chatPage]?.id
    return character?.chaId && chatId ? { chaId: character.chaId, chatId } : null
}

/** The pair an opening can be about: none while Settings, Studio or the manager covers the chat. */
function openablePair(): ChatRef | null {
    return chatSurface.hidden ? null : selectedPair()
}

/** The chat last parsed while selected. It stays after its opening finished, so later parses mark nothing. */
let followed: ChatRef | null = null
let opening: Opening | null = null
let disarm: (() => void) | null = null

function stopOpening(): void {
    const current = opening
    opening = null
    for (const stop of current?.stops ?? []) {
        stop()
    }
}

/** True when `chatId` has an entry left and is not the chat selected now: a chat already on screen never asks. */
export function openingUnfinished(chaId: string, chatId: string): boolean {
    const pair = { chaId, chatId }
    try {
        return hasEntry(pair) && !samePair(untrack(selectedPair), pair)
    } catch (error) {
        console.error(error)
        return false
    }
}

/** Ends the opening, if one is running, and forgets which chat is followed. */
export function endChatOpening(): void {
    const current = opening
    followed = null
    if (current === null) {
        return
    }
    try {
        stopOpening()
        if (!current.had) {
            removeEntry(current.pair)
        }
    } catch (error) {
        console.error(error)
    }
}

/** Ends the opening when the chat on screen is no longer the followed one. */
export function endIfMoved(): void {
    if (followed === null) {
        return
    }
    try {
        if (!samePair(untrack(openablePair), followed)) {
            endChatOpening()
        }
    } catch (error) {
        console.error(error)
    }
}

function checkOpening(): void {
    try {
        endIfMoved()
        if (opening !== null && chatOpened()) {
            const opened = opening.pair
            stopOpening()
            removeEntry(opened)
        }
    } catch (error) {
        console.error(error)
        stopOpening()
    }
}

/**
 * Begins an opening of the selected chat unless it is the followed one already. Every read is untracked: it runs
 * inside deriveds and effects that parse, which must not come to depend on the selection.
 */
function beginChatOpening(): void {
    const pair = untrack(openablePair)
    if (pair === null || samePair(pair, followed)) {
        return
    }
    endChatOpening()
    followed = pair
    const current: Opening = { pair, had: hasEntry(pair), stops: [] }
    opening = current
    if (!current.had && document.visibilityState === 'visible') {
        addEntry(pair)
    }
    const timer = setInterval(checkOpening, OPEN_CHECK_MS)
    current.stops.push(() => clearInterval(timer))
    // Only a return to the screen adds the entry again: after a leave flush the page can still be visible.
    const onVisibility = (): void => {
        if (document.visibilityState === 'visible') {
            addEntry(pair)
        }
    }
    document.addEventListener('visibilitychange', onVisibility)
    current.stops.push(() => document.removeEventListener('visibilitychange', onVisibility))
    current.stops.push(registerLeaveFlush(() => {
        if (!current.had) {
            removeEntry(pair)
        }
    }))
}

/** What the parser calls. A failure here must never reach the parse. */
function noteOpening(): void {
    try {
        beginChatOpening()
    } catch (error) {
        console.error(error)
    }
}

/** Starts marking. Calling it again has no effect. */
export function armChatOpening(): void {
    if (disarm !== null) {
        return
    }
    const stopSelection = selectedCharID.subscribe(() => endIfMoved())
    // The callbacks run while the surface still counts as visible, so only an unconditional end works here.
    const stopHiding = onSurfaceHiding(endChatOpening)
    installChatParseNote(noteOpening)
    disarm = () => {
        stopSelection()
        stopHiding()
        installChatParseNote(null)
    }
}

/** Test-only: stops marking and forgets the followed chat, without touching the stored value. */
export function resetChatOpeningForTests(): void {
    disarm?.()
    disarm = null
    stopOpening()
    followed = null
}

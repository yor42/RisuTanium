import { DBState } from '../../../stores.svelte'
import { setAssistantMemory } from './assistantStore'
import { readMemory } from './memoryModel'
import { assistantRefusal, setCasualMemory, setLegacyChoice, type MemoryRefusal } from './memoryStore'

/**
 * Turning an assistant's memory on. The profile-wide question about chats without the marker-era key is asked here, once,
 * while no answer is stored; the dialog itself is injected as `ask`. Disabling is `setAssistantMemory(id, false)`: it never
 * asks and keeps the stored choice.
 *
 * `ask` is awaited, so the world can change during it: after it the assistant, the container and the choice are read again
 * and refused exactly as before the question. Then one synchronous step stores the answer (unless another enable stored a
 * readable one meanwhile, which is never overwritten: the first stored answer wins) and sets the flag. A dismissed question
 * stores nothing and leaves the flag as it was.
 *
 * `enableCasualMemory` is the same flow for the memory shared by chats without an assistant: no assistant is involved, and a
 * stored `casualChats` this build cannot read is refused (`unreadable`) before and after the question. Turning it off is
 * `setCasualMemory(false)`, which never asks.
 */

export type MemoryAnswer = 'include' | 'exclude' | 'dismiss'
export type EnableRefusal = MemoryRefusal | 'dismissed'
export type EnableResult = { ok: true } | { ok: false, reason: EnableRefusal }

/** Why enabling cannot go on, or whether a readable choice is stored or none is. */
function check(id: string): { refusal: EnableRefusal } | { choice: 'absent' | 'readable' } {
    const refusal = assistantRefusal(id)
    if (refusal !== null) {
        return { refusal }
    }
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { refusal: 'container' }
    }
    if (state.kind === 'absent' || state.choice.state === 'absent') {
        return { choice: 'absent' }
    }
    return state.choice.state === 'unreadable' ? { refusal: 'unreadable' } : { choice: 'readable' }
}

function flag(id: string): EnableResult {
    const written = setAssistantMemory(id, true)
    if (written.ok === true) {
        return { ok: true }
    }
    // `preset-gone` and `limit` are never answered by a flag write; any other refusal keeps its own code.
    return { ok: false, reason: written.reason === 'preset-gone' || written.reason === 'limit' ? 'absent' : written.reason }
}

export async function enableAssistantMemory(id: string, ask: () => Promise<MemoryAnswer>): Promise<EnableResult> {
    const before = check(id)
    if ('refusal' in before) {
        return { ok: false, reason: before.refusal }
    }
    if (before.choice === 'readable') {
        return flag(id)
    }
    const answer = await ask()
    const after = check(id)
    if ('refusal' in after) {
        return { ok: false, reason: after.refusal }
    }
    if (answer === 'dismiss') {
        return { ok: false, reason: 'dismissed' }
    }
    if (after.choice === 'absent') {
        const stored = setLegacyChoice(answer)
        if (stored.ok === false) {
            return { ok: false, reason: stored.reason }
        }
    }
    return flag(id)
}

/** Why enabling the casual memory cannot go on, or whether a readable choice is stored or none is. */
function checkCasual(): { refusal: EnableRefusal } | { choice: 'absent' | 'readable' } {
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind === 'inert') {
        return { refusal: 'container' }
    }
    if (state.kind === 'usable' && state.casual.state === 'unreadable') {
        return { refusal: 'unreadable' }
    }
    if (state.kind === 'absent' || state.choice.state === 'absent') {
        return { choice: 'absent' }
    }
    return state.choice.state === 'unreadable' ? { refusal: 'unreadable' } : { choice: 'readable' }
}

function casualFlag(): EnableResult {
    const written = setCasualMemory(true)
    return written.ok === true ? { ok: true } : { ok: false, reason: written.reason }
}

export async function enableCasualMemory(ask: () => Promise<MemoryAnswer>): Promise<EnableResult> {
    const before = checkCasual()
    if ('refusal' in before) {
        return { ok: false, reason: before.refusal }
    }
    if (before.choice === 'readable') {
        return casualFlag()
    }
    const answer = await ask()
    const after = checkCasual()
    if ('refusal' in after) {
        return { ok: false, reason: after.refusal }
    }
    if (answer === 'dismiss') {
        return { ok: false, reason: 'dismissed' }
    }
    if (after.choice === 'absent') {
        const stored = setLegacyChoice(answer)
        if (stored.ok === false) {
            return { ok: false, reason: stored.reason }
        }
    }
    return casualFlag()
}

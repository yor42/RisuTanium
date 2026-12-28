import type { ByteStore } from 'src/ts/storage/store/contract'
import type { RunnerAnswer } from './nodeRunnerTransport'
import { PAUSE_CARDS_BYTES, RUN_ASKED_MAX, type PauseAnswerBody, type PauseAuth, type PauseCreateBody, type PauseEntry } from './pausedCall'
import { scheduleStateSealed } from './scheduleState'
import {
    decodeToolPauses, emptyToolPauses, inToolPauseChain, openToolPausesStore, readToolPauseItem, TOOL_PAUSES_KEY, writeToolPauses,
    type ToolPauseCall, type ToolPauseEntry, type ToolPauseItem, type ToolPausesDoc,
} from './toolPausesFile'

/**
 * The waiting calls of paused runs on the desktop app. It answers the calls the Node server's `schedulePauses.cjs` answers,
 * with the same rules, limits, status codes and bodies, so the runner and the window that asks are one implementation on both
 * hosts. A change is answered 200 only after its write has resolved.
 *
 * It differs in this: `restoreGen` is 0 in every answer; a restore is the schedule seal, which answers 409
 * `schedule-outbox-stale` (the finish steps answer 423, so a kept landing record is not forgotten); an unreadable file
 * answers 409 `pause-unreadable`, which a create reads as a clear refusal; the permissions an approval holds under come
 * from the caller's `binding`; permissions that cannot be read answer 503 `pause-folders-unreadable`, a code the server does
 * not have, and one approved entry that needs them makes the whole `list` answer it; an `exists` answer carries no `flushed`;
 * and a stored `pause` keeps the members it does not know, which the server drops.
 */

const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const CLAIM_PATTERN = /^[0-9a-zA-Z-]{1,64}$/
const PRE_PATTERN = /^(?:absent|[0-9a-f]{64})$/
const HASH_PATTERN = /^[0-9a-f]{64}$/
const HOUR_MS = 60 * 60 * 1000
const LIMITS = {
    count: 8,
    argsBytes: 128 * 1024,
    viewBytes: 64 * 1024,
    groupBytes: 28 * 1024,
    runBytes: 16 * 1024,
    /** The desktop app's own: the server has no such member. */
    cardsBytes: PAUSE_CARDS_BYTES,
    headerBytes: 32 * 1024,
    minMs: HOUR_MS,
    maxMs: 7 * 24 * HOUR_MS,
}

export type ToolPausesDeps = {
    /**
     * The permissions that hold now for one waiting call: `epoch` is null while the folder it asks about is off, and
     * `grants` changes whenever a permission does. A rejection means they could not be read.
     */
    binding: (pause: ToolPauseCall) => Promise<PauseAuth>
    now?: () => number
}

/** The entry of a finish that is to be landed, and its parsed header line. */
export type ToolPauseLanding = { entry: ToolPauseEntry, header: Record<string, unknown> }
export type ToolPauseFinishCheck = ({ kind: 'land' } & ToolPauseLanding) | { kind: 'answer', answer: RunnerAnswer }

type OpenFile = { store: ByteStore, doc: ToolPausesDoc }

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function jsonBytes(value: unknown): number {
    return new TextEncoder().encode(JSON.stringify(value)).length
}

function failure(status: number, code: string, error: string): RunnerAnswer {
    return { status, body: { error, code } }
}

const badRequest = (error: string) => failure(400, 'schedule-pause-bad-request', error)
const notFound = () => failure(404, 'schedule-pause-not-found', 'No such waiting call.')
const stateRefusal = () => failure(409, 'pause-state', 'The waiting call is in another state.')
const conflict = () => failure(409, 'schedule-pause-conflict', 'A different waiting call is stored under this key.')
const staleRefusal = () => failure(409, 'schedule-outbox-stale', 'The call belongs to an earlier restore generation.')
const sealedFinish = () => failure(423, 'schedule-lock', 'A restore is under way.')
const unreadableFile = () => failure(409, 'pause-unreadable', 'The waiting calls file cannot be read and is kept.')
const ioRefusal = () => failure(500, 'schedule-io', 'The waiting calls could not be read.')
const writeRefusal = () => failure(500, 'schedule-pause-write-failed', 'The waiting call could not be written.')
const bindingRefusal = () => failure(503, 'pause-folders-unreadable', 'The folder permissions could not be read.')
const sizeRefusal = () => failure(413, 'schedule-pause-too-large', 'The call is too large to wait.')
const stored = (flushed: boolean): RunnerAnswer => ({ status: 200, body: { stored: true, flushed } })
const existing = (): RunnerAnswer => ({ status: 200, body: { exists: true } })

/** One row of `run` as the server accepts it. */
function validRow(row: unknown): boolean {
    if (!isRecord(row) || typeof row.tool !== 'string' || row.tool === '') {
        return false
    }
    const { outcome, server, count, path, to, args, made, byAnswer } = row
    if (outcome === 'called') {
        return typeof server === 'string' && (count === undefined || (isCount(count) && count >= 1))
    }
    return (outcome === 'ran' || outcome === 'denied') && typeof path === 'string'
        && (to === undefined || typeof to === 'string')
        && (args === undefined || (outcome === 'ran' && typeof args === 'string' && HASH_PATTERN.test(args)))
        && (made === undefined || made === true) && (byAnswer === undefined || byAnswer === true)
}

/** The question number `run` names, or null when it cannot be used; a write limits it, a read takes any. */
function askedOf(value: unknown, askedMax: number = Number.MAX_SAFE_INTEGER): number | null {
    if (!isRecord(value)) {
        return null
    }
    const { asked, rounds, covers, rows } = value
    if (!isCount(asked) || asked < 1 || asked > askedMax || !isCount(rounds) || !isCount(covers) || !Array.isArray(rows)) {
        return null
    }
    return (rows as unknown[]).every(validRow) ? asked : null
}

/** Whether a `pause` member of a create or again request has every member the server asks for. */
function validPause(value: unknown): value is ToolPauseCall {
    if (!isRecord(value)) {
        return false
    }
    const { blob, arm, itemAt, assistant, ask, tools, external, run } = value
    if (!isRecord(blob) || !isRecord(tools) || !isCount(itemAt)
        || (external !== undefined && !isRecord(external))
        || typeof assistant !== 'string' || !KEY_PATTERN.test(assistant)
        || !isRecord(arm) || typeof arm.hash !== 'string' || arm.hash === '' || !isCount(arm.at)
        || !isRecord(ask)) {
        return false
    }
    const { tool, url, args, pre, summary, kind, view } = ask
    if (typeof tool !== 'string' || tool === '' || url !== 'internal:folder' || typeof args !== 'string'
        || typeof pre !== 'string' || !PRE_PATTERN.test(pre) || typeof summary !== 'string' || typeof kind !== 'string'
        || !isRecord(view)) {
        return false
    }
    try {
        JSON.parse(args)
    } catch {
        return false
    }
    return run === undefined || askedOf(run, RUN_ASKED_MAX) !== null
}

function tooLarge(pause: ToolPauseCall): boolean {
    const { blob, tools, external, run, ask, cards } = pause
    const group = jsonBytes(blob) + jsonBytes(tools) + (external === undefined ? 0 : jsonBytes(external))
    return new TextEncoder().encode(String(ask.args)).length > LIMITS.argsBytes || jsonBytes(ask.view) > LIMITS.viewBytes
        || group > LIMITS.groupBytes || (run !== undefined && jsonBytes(run) > LIMITS.runBytes)
        || (cards !== undefined && jsonBytes(cards) > LIMITS.cardsBytes)
}

/** A request's `pause` as the plain JSON that is stored, or the refusal of it. */
function readRequestPause(value: unknown): { pause: ToolPauseCall } | { refusal: RunnerAnswer } {
    let copy: unknown
    try {
        copy = JSON.parse(JSON.stringify(value))
    } catch {
        return { refusal: badRequest('pause is not a waiting call.') }
    }
    if (!validPause(copy)) {
        return { refusal: badRequest('pause is not a waiting call.') }
    }
    return tooLarge(copy) ? { refusal: sizeRefusal() } : { pause: copy }
}

function itemOf(doc: ToolPausesDoc, key: string): ToolPauseItem | null {
    return Object.hasOwn(doc.items, key) ? readToolPauseItem(doc.items[key]) : null
}

function keysOf(doc: ToolPausesDoc): string[] {
    return Object.keys(doc.items).filter((key) => KEY_PATTERN.test(key)).sort()
}

/** The checks shared by the changes of one live entry. */
function liveEntry(doc: ToolPausesDoc, key: string): { entry: ToolPauseEntry } | { refusal: RunnerAnswer } {
    const read = itemOf(doc, key)
    if (read === null) {
        return { refusal: notFound() }
    }
    return read.kind === 'entry' ? { entry: read.entry } : { refusal: stateRefusal() }
}

function voided(entry: ToolPauseEntry, bound: PauseAuth): boolean {
    return entry.answer?.d === 'once' && (entry.answer.auth.grants !== bound.grants || entry.answer.auth.epoch !== bound.epoch)
}

/** The entry as every call reads it: a voided approval is no answer, and the next question is asked. */
function settled(entry: ToolPauseEntry, bound: PauseAuth): ToolPauseEntry {
    if (entry.state === 'answered' && voided(entry, bound)) {
        const { answer: spent, ...rest } = entry
        return { ...rest, state: 'waiting', question: entry.question + 1 }
    }
    return entry
}

/** Whether how an entry reads depends on the permissions of now. */
function needsBinding(entry: ToolPauseEntry): boolean {
    return (entry.state === 'answered' || entry.state === 'resuming') && entry.answer?.d === 'once'
}

/** Runs one step on a fresh read of the file, on the chain; a sealed page answers `sealed` before anything is read. */
async function onFile(sealed: () => RunnerAnswer, run: (file: OpenFile) => Promise<RunnerAnswer>): Promise<RunnerAnswer> {
    return await inToolPauseChain(async (): Promise<RunnerAnswer> => {
        if (scheduleStateSealed()) {
            return sealed()
        }
        try {
            const store = await openToolPausesStore()
            const decoded = decodeToolPauses((await store.read(TOOL_PAUSES_KEY)).bytes)
            if (decoded.kind === 'unreadable') {
                return unreadableFile()
            }
            return await run({ store, doc: decoded.kind === 'loaded' ? decoded.doc : emptyToolPauses() })
        } catch (error) {
            console.error('Schedules: Failed to use the waiting calls:', error)
            return ioRefusal()
        }
    })
}

/** Writes `doc` with the entry of `key` set, or removed when `entry` is null, and answers `done`. */
async function save(
    file: OpenFile, key: string, entry: ToolPauseEntry | null, done: (flushed: boolean) => RunnerAnswer,
    sealed: () => RunnerAnswer = staleRefusal,
): Promise<RunnerAnswer> {
    if (scheduleStateSealed()) {
        return sealed()
    }
    const items = { ...file.doc.items }
    if (entry === null) {
        delete items[key]
    } else {
        items[key] = entry
    }
    try {
        return done(await writeToolPauses(file.store, { ...file.doc, items }))
    } catch (error) {
        console.error('Schedules: A waiting call was not written:', error)
        return writeRefusal()
    }
}

/** The header of a finish, or the refusal of it. */
function readLanding(key: string, claim: string | null, header: string): { header: Record<string, unknown> } | { refusal: RunnerAnswer } {
    if ((claim !== null && typeof claim !== 'string') || typeof header !== 'string'
        || new TextEncoder().encode(header).length > LIMITS.headerBytes) {
        return { refusal: badRequest('A finish names a claim or null and a header line.') }
    }
    let parsed: unknown
    try {
        parsed = JSON.parse(header)
    } catch {
        return { refusal: badRequest('header must be JSON.') }
    }
    if (!isRecord(parsed) || parsed.key !== key || parsed.kind !== 'reply' || !Array.isArray(parsed.needs)
        || !parsed.needs.includes('paused-call') || (parsed.bodyBytes !== 0 && !parsed.needs.includes('paused-run'))) {
        return { refusal: badRequest('header must be a reply of this key that needs paused-call, and paused-run for a body.') }
    }
    return { header: parsed }
}

/**
 * The local waiting calls. Every method resolves; none rejects. A finish is two steps, so the landing can be covered by a
 * save between them: `finishCheck` changes nothing, and `finishRemove` removes the entry once the landing is safe.
 */
export function createToolPauses(deps: ToolPausesDeps) {
    const now = deps.now ?? Date.now
    const deadline = (at: number, hours: number) => at + Math.min(LIMITS.maxMs, Math.max(LIMITS.minMs, Math.floor(hours * HOUR_MS)))
    const expired = (entry: ToolPauseEntry) => now() >= entry.expires

    /** The permissions of now, or null when they could not be read. */
    async function boundFor(entry: ToolPauseEntry): Promise<PauseAuth | null> {
        try {
            return await deps.binding(entry.pause)
        } catch (error) {
            console.error('Schedules: The folder permissions of a waiting call could not be read:', error)
            return null
        }
    }

    return {
        async create(body: PauseCreateBody): Promise<RunnerAnswer> {
            if (!isRecord(body)) {
                return badRequest('The request body must be a JSON object.')
            }
            const { key, restoreGen, hours } = body
            if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
                return badRequest('The key is malformed.')
            }
            if (!isCount(restoreGen) || typeof hours !== 'number' || !Number.isFinite(hours)) {
                return badRequest('restoreGen and hours must be numbers.')
            }
            const request = readRequestPause(body.pause)
            if ('refusal' in request) {
                return request.refusal
            }
            const { pause } = request
            return await onFile(staleRefusal, async (file) => {
                if (restoreGen !== 0) {
                    return staleRefusal()
                }
                const read = itemOf(file.doc, key)
                if (read !== null) {
                    return read.kind === 'entry' && JSON.stringify(read.entry.pause) === JSON.stringify(pause) ? existing() : conflict()
                }
                if (keysOf(file.doc).filter((held) => itemOf(file.doc, held)?.kind !== 'dropped').length >= LIMITS.count) {
                    return failure(409, 'schedule-pause-full', 'Too many calls are waiting.')
                }
                const at = now()
                return await save(file, key, { v: 1, storedAt: at, expires: deadline(at, hours), state: 'waiting', question: 1, pause }, stored)
            })
        },

        /** Without the arguments, the card view, `run` and `cards`; an unreadable entry gives its key and class only. */
        async list(): Promise<RunnerAnswer> {
            return await onFile(staleRefusal, async (file) => {
                const items: Record<string, unknown>[] = []
                for (const key of keysOf(file.doc)) {
                    const read = itemOf(file.doc, key)
                    if (read === null || read.kind === 'unreadable') {
                        items.push({ key, class: 'unreadable' })
                        continue
                    }
                    if (read.kind === 'dropped') {
                        items.push({ key, class: 'dropped', restoreGen: 0, pause: { blob: { id: read.marker.id } } })
                        continue
                    }
                    let entry = read.entry
                    let isVoid = false
                    if (needsBinding(entry)) {
                        const bound = await boundFor(entry)
                        if (bound === null) {
                            return bindingRefusal()
                        }
                        isVoid = voided(entry, bound)
                        entry = settled(entry, bound)
                    }
                    const { run, cards, ...pause } = entry.pause
                    const { args, view, ...ask } = pause.ask
                    items.push({
                        ...entry, pause: { ...pause, ask }, key, class: 'live', expired: expired(entry), restoreGen: 0,
                        ...(entry.state === 'resuming' ? { voided: isVoid } : {}),
                    })
                }
                return { status: 200, body: { restoreGen: 0, items } }
            })
        },

        /** One entry in full, with the values an approval must send back. */
        async read(key: string): Promise<RunnerAnswer> {
            if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
                return badRequest('The key is malformed.')
            }
            return await onFile(staleRefusal, async (file) => {
                const read = itemOf(file.doc, key)
                if (read === null) {
                    return notFound()
                }
                if (read.kind !== 'entry') {
                    return { status: 200, body: { key, class: read.kind, ...(read.kind === 'dropped' ? { restoreGen: 0 } : {}) } }
                }
                const bound = await boundFor(read.entry)
                if (bound === null) {
                    return bindingRefusal()
                }
                const entry = settled(read.entry, bound)
                return {
                    status: 200,
                    body: {
                        ...entry, key, class: 'live', expired: expired(entry), restoreGen: 0, auth: bound,
                        ...(entry.state === 'resuming' ? { voided: voided(entry, bound) } : {}),
                    },
                }
            })
        },

        async answer(key: string, body: PauseAnswerBody): Promise<RunnerAnswer> {
            const request: Record<string, unknown> = isRecord(body) ? body : {}
            const { question, d, auth } = request
            if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
                return badRequest('The key is malformed.')
            }
            const decision = d === 'once' ? 'once' : d === 'deny' ? 'deny' : null
            if (!isCount(question) || question < 1 || decision === null || (decision === 'once' && !isRecord(auth))) {
                return badRequest('An answer names its question, once or deny, and for once the auth shown.')
            }
            return await onFile(staleRefusal, async (file) => {
                const found = liveEntry(file.doc, key)
                if ('refusal' in found) {
                    return found.refusal
                }
                let entry = found.entry
                let bound: PauseAuth | null = null
                if (needsBinding(entry) || decision === 'once') {
                    bound = await boundFor(entry)
                    if (bound === null) {
                        return bindingRefusal()
                    }
                    entry = settled(entry, bound)
                }
                if (entry.state !== 'waiting' && entry.question === question && entry.answer?.d === decision) {
                    return existing()
                }
                if (entry.state !== 'waiting' || entry.question !== question || expired(entry)) {
                    return stateRefusal()
                }
                if (decision === 'deny') {
                    return await save(file, key, { ...entry, state: 'answered', answer: { d: decision, at: now() } }, stored)
                }
                if (bound === null || bound.epoch === null) {
                    return failure(409, 'pause-folder-off', 'The assistant\'s folder is off.')
                }
                const { epoch, grants } = bound
                if (!isRecord(auth) || auth.epoch !== epoch || auth.grants !== grants) {
                    return stateRefusal()
                }
                return await save(file, key, { ...entry, state: 'answered', answer: { d: 'once', at: now(), auth: { epoch, grants } } }, stored)
            })
        },

        async claim(key: string, claim: string): Promise<RunnerAnswer> {
            if (typeof key !== 'string' || !KEY_PATTERN.test(key) || typeof claim !== 'string' || !CLAIM_PATTERN.test(claim)) {
                return badRequest('A claim names its key and claim id.')
            }
            return await onFile(staleRefusal, async (file) => {
                const found = liveEntry(file.doc, key)
                if ('refusal' in found) {
                    return found.refusal
                }
                let { entry } = found
                if (entry.state === 'resuming') {
                    return entry.claim?.id === claim && !expired(entry) ? existing() : stateRefusal()
                }
                if (needsBinding(entry)) {
                    const bound = await boundFor(entry)
                    if (bound === null) {
                        return bindingRefusal()
                    }
                    entry = settled(entry, bound)
                }
                // A Deny goes on without a resume, and only when `run` says what the run did.
                const goesOn = entry.state === 'answered' && entry.answer?.d === 'deny' && askedOf(entry.pause.run) !== null
                if (entry.state !== 'answered' || (entry.answer?.d !== 'once' && !goesOn) || expired(entry)) {
                    return stateRefusal()
                }
                return await save(file, key, { ...entry, state: goesOn ? 'continuing' : 'resuming', claim: { id: claim, at: now() } }, stored)
            })
        },

        /** The approved change is done and the run goes on. No deadline applies: the change has already been made. */
        async proceed(key: string, claim: string): Promise<RunnerAnswer> {
            if (typeof key !== 'string' || !KEY_PATTERN.test(key) || typeof claim !== 'string' || !CLAIM_PATTERN.test(claim)) {
                return badRequest('A continue names its key and claim id.')
            }
            return await onFile(staleRefusal, async (file) => {
                const found = liveEntry(file.doc, key)
                if ('refusal' in found) {
                    return found.refusal
                }
                const { entry } = found
                if ((entry.state !== 'resuming' && entry.state !== 'continuing') || entry.claim?.id !== claim) {
                    return stateRefusal()
                }
                return entry.state === 'continuing' ? existing() : await save(file, key, { ...entry, state: 'continuing' }, stored)
            })
        },

        /** The next question of a run that went on, under the same key. */
        async again(key: string, claim: string, hours: number, next: PauseEntry): Promise<RunnerAnswer> {
            if (typeof key !== 'string' || !KEY_PATTERN.test(key) || typeof claim !== 'string' || !CLAIM_PATTERN.test(claim)
                || typeof hours !== 'number' || !Number.isFinite(hours)) {
                return badRequest('An again names its key, claim id and hours.')
            }
            const request = readRequestPause(next)
            if ('refusal' in request) {
                return request.refusal
            }
            const { pause } = request
            const asked = askedOf(pause.run)
            if (asked === null) {
                return badRequest('pause is not a further waiting call.')
            }
            return await onFile(staleRefusal, async (file) => {
                const found = liveEntry(file.doc, key)
                if ('refusal' in found) {
                    return found.refusal
                }
                const { entry } = found
                // A repeat of a stored question, whatever happened to it since.
                if (JSON.stringify(entry.pause) === JSON.stringify(pause)) {
                    return existing()
                }
                if (entry.state !== 'continuing' || entry.claim?.id !== claim) {
                    return stateRefusal()
                }
                const before = askedOf(entry.pause.run)
                if (before === null || asked !== before + 1) {
                    return stateRefusal()
                }
                const { answer: spent, claim: used, ...rest } = entry
                const question = entry.question + 1
                return await save(file, key, { ...rest, state: 'waiting', question, firstQuestion: question, expires: deadline(now(), hours), pause }, stored)
            })
        },

        /** The match of a landing against the entry. It writes nothing. */
        async finishCheck(key: string, claim: string | null, header: string): Promise<ToolPauseFinishCheck> {
            if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
                return { kind: 'answer', answer: badRequest('The key is malformed.') }
            }
            const landing = readLanding(key, claim, header)
            if ('refusal' in landing) {
                return { kind: 'answer', answer: landing.refusal }
            }
            const found: { landing?: ToolPauseLanding } = {}
            const answer = await onFile(sealedFinish, async (file) => {
                const read = itemOf(file.doc, key)
                if (read === null) {
                    return { status: 200, body: { absent: true } }
                }
                if (read.kind === 'dropped') {
                    return staleRefusal()
                }
                if (read.kind === 'unreadable') {
                    return stateRefusal()
                }
                const { entry } = read
                const held = entry.state === 'resuming' || entry.state === 'continuing' ? entry.claim?.id : null
                const blob = landing.header.blob
                const call = isRecord(blob) ? blob.call : undefined
                const deniedByUser = isRecord(call) && call.outcome === 'denied' && call.reason === 'user'
                const hasBody = landing.header.bodyBytes !== 0
                if (claim !== held || (deniedByUser && entry.answer?.d !== 'deny') || (hasBody && entry.state !== 'continuing')) {
                    return stateRefusal()
                }
                found.landing = { entry, header: landing.header }
                return { status: 200, body: {} }
            })
            return found.landing === undefined ? { kind: 'answer', answer } : { kind: 'land', ...found.landing }
        },

        /** Removes a landed entry. A restore's marker stays: its notice has not been shown. */
        async finishRemove(key: string): Promise<RunnerAnswer> {
            if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
                return badRequest('The key is malformed.')
            }
            return await onFile(sealedFinish, async (file) => {
                const read = itemOf(file.doc, key)
                if (read === null) {
                    return { status: 200, body: { absent: true } }
                }
                if (read.kind === 'dropped') {
                    return staleRefusal()
                }
                if (read.kind === 'unreadable') {
                    return stateRefusal()
                }
                return await save(file, key, null, stored, sealedFinish)
            })
        },

        /** A viewer removes a dropped marker after it showed its notice. */
        async remove(key: string): Promise<RunnerAnswer> {
            if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
                return badRequest('The key is malformed.')
            }
            return await onFile(staleRefusal, async (file) => {
                const read = itemOf(file.doc, key)
                if (read === null) {
                    return { status: 200, body: { result: 'absent' } }
                }
                if (read.kind !== 'dropped') {
                    return stateRefusal()
                }
                return await save(file, key, null, (flushed) => ({ status: 200, body: { result: 'removed', flushed } }))
            })
        },
    }
}

export type ToolPauses = ReturnType<typeof createToolPauses>

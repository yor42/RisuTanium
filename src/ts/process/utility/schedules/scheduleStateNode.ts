import { retryOnRateLimit } from 'src/ts/storage/store/nodeHttpStore'
import { copyRecord, isRecord, ledgerOf, ownMember, readRunEntry, setMember, type ScheduleOutcomeReport } from './scheduleLedger'
import { nodeRunnerGateOpen } from './nodeRunnerGate'
import { addClockNotice, mergeReportNotices } from './scheduleNotices'
import type { ScheduleRunEvent } from './scheduleRunEvents'

/**
 * The Node server backend of the schedule state: the same decide-and-write steps as the Tauri byte store, over the server-owned
 * file behind `/api/schedule/state`. Loaded on demand by `scheduleState.ts` and never value-imported by it, so the recovery
 * screen's module graph stays free of the transport (the state module hands in what it owns as a `NodeStateKit`).
 *
 * Every write is compare-and-set on the server's `rev`. A step is one attempt loop: read the file fresh, run the caller's
 * `decide` on a copy, merge the notices of reports it displaced, check the record guard and the read-back shape, then PUT with
 * `ifRev` and a fresh `writeId`. A stale `rev` runs the whole step again on a fresh read, at most `MAX_ATTEMPTS` times, so
 * everything a `decide` collects outside its return value must be emptied when it starts. An answer that does not say whether
 * the write landed (a 5xx, a dropped or timed-out connection, an unreadable 200) is settled by reading the `writeId` back, and
 * is never taken for success without proof. A slot a lost answer already granted is not granted twice: the ledger rules answer
 * `resolved` for it on the next step.
 */

const MAX_ATTEMPTS = 5
const READ_BACK_DELAYS_MS: readonly number[] = [0, 250, 1000]
const REQUEST_TIMEOUT_MS = 15000
const STATE_PATH = '/api/schedule/state'
const CAPS_PATH = '/api/caps'

type StateObject = Record<string, unknown>
export type NodeDocClass = { kind: 'absent' } | { kind: 'loaded', raw: StateObject } | { kind: 'unreadable', raw: StateObject | null }
export type NodeRefusal = 'sealed' | 'unsupported' | 'unreadable' | 'failed'
export type NodeOutcome<T> = { kind: 'done', result: T, sealed: boolean } | { kind: 'refused', reason: NodeRefusal, detail: string }
export type NodeDecision<T> = { next: StateObject | null, result: T }
export type NodeWriteKind = 'change' | 'notice'
export type NodeClearOutcome = { ok: true } | { ok: false, detail: string }
export type NodeStopMark = { kind: 'marked' | 'not-running' } | { kind: 'refused', reason: NodeRefusal }

/** What the state module owns and this backend needs: the doc rules, the record guard, the seal and the one chain. */
export interface NodeStateKit {
    /** Judges a parsed doc as the state module reads a file. */
    decodeValue(data: unknown): NodeDocClass
    /** Throws when `next` adds a grant, handle, alias or approval member anywhere. */
    guardWrite(stored: StateObject | null, next: StateObject): void
    isSealed(): boolean
    inChain<T>(run: () => Promise<T>, onThrow: T): Promise<T>
}

export interface NodeScheduleTransport {
    fetch: (url: string, init: RequestInit) => Promise<Response>
    authHeader: () => Promise<string>
    sleep: (ms: number) => Promise<void>
    now: () => number
    timeoutMs: number
}

let transportOverride: Partial<NodeScheduleTransport> | null = null
let commandsOpenOverride: boolean | null = null
let capsState: 'open' | 'unsupported' | null = null
/** The highest `restoreGen` this page has read from a readable doc. */
let lastSeenGen: number | null = null

/** Test seam: replaces parts of the transport (fetch, auth, sleep, clock, timeout). `null` restores the real one. */
export function setNodeScheduleTransportForTests(transport: Partial<NodeScheduleTransport> | null): void {
    transportOverride = transport
}

/** Test seam: opens or closes the command gate. `null` restores the production rule. */
export function setNodeCommandsOpenForTests(open: boolean | null): void {
    commandsOpenOverride = open
}

/** Forgets the capability answer and the generation this page has seen. */
export function resetNodeScheduleForTests(): void {
    capsState = null
    lastSeenGen = null
    transportOverride = null
    commandsOpenOverride = null
}

/**
 * Whether the commands (arm, switch, caps, Stop) may write on a Node page. They stay closed until a runner exists to honour
 * them: an arm written here that nothing fires would only mislead the person. They open when the server this page loaded from
 * had a paired schedule runner (the settled Node runner gate).
 */
export function nodeCommandsOpen(): boolean {
    return commandsOpenOverride ?? nodeRunnerGateOpen()
}

async function transport(): Promise<NodeScheduleTransport> {
    const override = transportOverride ?? {}
    return {
        fetch: override.fetch ?? ((url, init) => globalThis.fetch(url, init)),
        authHeader: override.authHeader ?? (async () => {
            const module = await import('src/ts/storage/store/appStore')
            return await (await module.nodeRequestAuth())()
        }),
        sleep: override.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms))),
        now: override.now ?? (() => Date.now()),
        timeoutMs: override.timeoutMs ?? REQUEST_TIMEOUT_MS,
    }
}

type Answer = { status: number, body: unknown }

/** One request with its own timeout; rejects on a transport failure or an abort. A body that is not JSON answers `null`. */
async function call(method: 'GET' | 'PUT', path: string, body?: StateObject): Promise<Answer> {
    const t = await transport()
    const clears: (() => void)[] = []
    try {
        const response = await retryOnRateLimit(async () => {
            const controller = new AbortController()
            const timer = setTimeout(() => controller.abort(), t.timeoutMs)
            clears.push(() => clearTimeout(timer))
            const auth = await t.authHeader()
            const headers: Record<string, string> = { 'risu-auth': auth }
            const init: RequestInit = { method, cache: 'no-store', headers, signal: controller.signal }
            if (body !== undefined) {
                headers['content-type'] = 'application/json'
                init.body = JSON.stringify(body)
            }
            return await t.fetch(path, init)
        }, t.sleep, t.now)
        const text = await response.text()
        let parsed: unknown = null
        try {
            parsed = JSON.parse(text)
        } catch {
            parsed = null
        }
        return { status: response.status, body: parsed }
    } finally {
        for (const clear of clears) {
            clear()
        }
    }
}

type StateRead = { ok: true, mode: 'absent' | 'unreadable' | 'ok', rev: number, doc: StateObject | null } | { ok: false }

async function getState(query = ''): Promise<StateRead> {
    let answer: Answer
    try {
        answer = await call('GET', `${STATE_PATH}${query}`)
    } catch {
        return { ok: false }
    }
    const body = answer.body
    if (answer.status !== 200 || !isRecord(body)) {
        return { ok: false }
    }
    const mode = body.mode
    if ((mode !== 'absent' && mode !== 'unreadable' && mode !== 'ok') || typeof body.rev !== 'number' || !Number.isSafeInteger(body.rev) || body.rev < 0) {
        return { ok: false }
    }
    if (mode === 'ok' && !isRecord(body.doc)) {
        return { ok: false }
    }
    const doc = mode === 'ok' && isRecord(body.doc) ? body.doc : null
    if (doc !== null && typeof doc.restoreGen === 'number' && Number.isSafeInteger(doc.restoreGen) && doc.restoreGen >= 0) {
        lastSeenGen = Math.max(lastSeenGen ?? 0, doc.restoreGen)
    }
    return { ok: true, mode, rev: body.rev, doc }
}

export type NodePoll = { kind: 'same' } | { kind: 'changed', rev: number } | { kind: 'failed' }

/**
 * Asks the server whether the doc moved past `since` (null: no revision known yet, a plain read) over the backend's own
 * transport: the same auth, timeout and rate-limit handling as a write step. Never rejects; any answer that is neither `same`
 * nor a readable revision is `failed`.
 */
export async function pollNodeState(since: number | null): Promise<NodePoll> {
    let answer: Answer
    try {
        answer = await call('GET', `${STATE_PATH}${since === null ? '' : `?since=${since}`}`)
    } catch {
        return { kind: 'failed' }
    }
    const body = answer.body
    if (answer.status !== 200 || !isRecord(body)) {
        return { kind: 'failed' }
    }
    if (body.same === true) {
        return { kind: 'same' }
    }
    return typeof body.rev === 'number' && Number.isSafeInteger(body.rev) && body.rev >= 0 ? { kind: 'changed', rev: body.rev } : { kind: 'failed' }
}

export type NodeDocRead = { kind: 'doc', doc: StateObject, rev: number } | { kind: 'absent' | 'unreadable' | 'failed' }

/**
 * One plain read of the server's doc over the backend's own transport, for the runner's cancel and restore poll. Never rejects;
 * an unreadable or unanswered read is not a doc.
 */
export async function readNodeStateDoc(): Promise<NodeDocRead> {
    const read = await getState()
    if (!read.ok) {
        return { kind: 'failed' }
    }
    if (read.mode === 'ok' && read.doc !== null) {
        return { kind: 'doc', doc: read.doc, rev: read.rev }
    }
    return { kind: read.mode === 'absent' ? 'absent' : 'unreadable' }
}

function newWriteId(): string {
    const bytes = new Uint8Array(16)
    globalThis.crypto.getRandomValues(bytes)
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

type PutAnswer =
    | { kind: 'applied' }
    | { kind: 'stale' }
    | { kind: 'unreadable' }
    | { kind: 'locked' }
    | { kind: 'failed', detail: string }
    | { kind: 'indeterminate' }

async function putState(kind: NodeWriteKind | 'restore-clear', ifRev: number, writeId: string, doc: StateObject, replaceUnreadable: boolean): Promise<PutAnswer> {
    const request: StateObject = { kind, ifRev, writeId, doc }
    if (replaceUnreadable) {
        request.replaceUnreadable = true
    }
    let answer: Answer
    try {
        answer = await call('PUT', STATE_PATH, request)
    } catch {
        return { kind: 'indeterminate' }
    }
    const body = isRecord(answer.body) ? answer.body : null
    const code = body !== null && typeof body.code === 'string' ? body.code : ''
    if (answer.status === 200) {
        if (body === null || typeof body.rev !== 'number') {
            return { kind: 'indeterminate' }
        }
        if (body.flushed === false) {
            console.warn('Schedules: The schedule state was written without a confirmed flush')
        }
        return { kind: 'applied' }
    }
    if (answer.status === 409) {
        if (code === 'schedule-rev') {
            return { kind: 'stale' }
        }
        return code === 'schedule-unreadable' ? { kind: 'unreadable' } : { kind: 'failed', detail: code || 'schedule-conflict' }
    }
    if (answer.status === 423) {
        return { kind: 'locked' }
    }
    if (answer.status === 500 && code === 'schedule-flush-failed' && body !== null && body.applied === true) {
        return { kind: 'applied' }
    }
    if (answer.status >= 500) {
        return { kind: 'indeterminate' }
    }
    return { kind: 'failed', detail: code || `http-${answer.status}` }
}

/**
 * Settles a write whose answer is unknown. The server remembers the last 64 write ids of its holder; a holder that restarted
 * remembers none, so the doc itself is the proof then: the next revision holding exactly what was sent.
 */
async function readBack(writeId: string, ifRev: number, sent: string): Promise<'applied' | 'redecide' | 'unknown'> {
    const t = await transport()
    for (const delay of READ_BACK_DELAYS_MS) {
        if (delay > 0) {
            await t.sleep(delay)
        }
        let answer: Answer
        try {
            answer = await call('GET', `${STATE_PATH}?writeId=${writeId}`)
        } catch {
            continue
        }
        const body = answer.body
        if (answer.status !== 200 || !isRecord(body) || typeof body.applied !== 'boolean' || typeof body.rev !== 'number') {
            continue
        }
        if (body.applied) {
            return 'applied'
        }
        if (body.rev !== ifRev + 1) {
            return 'redecide'
        }
        const full = await getState()
        if (!full.ok) {
            continue
        }
        return full.mode === 'ok' && JSON.stringify(full.doc) === sent ? 'applied' : 'redecide'
    }
    return 'unknown'
}

/** Whether the written doc would read back as a loaded file. */
function readsBack(kit: NodeStateKit, next: StateObject): boolean {
    return kit.decodeValue(JSON.parse(JSON.stringify(next))).kind === 'loaded'
}

function refused(reason: NodeRefusal, detail: string): { kind: 'refused', reason: NodeRefusal, detail: string } {
    return { kind: 'refused', reason, detail }
}

/**
 * Whether this page may use the backend for `purpose`: `run` and `clear` need the server's `scheduleState` capability; a
 * `command` also needs the command gate. A server without the capability is `unsupported`; a capability that cannot be read
 * is `failed` and is asked again next time. A readable answer stands for the life of the page.
 */
export async function openNodeBackend(purpose: 'run' | 'clear' | 'command'): Promise<'open' | 'unsupported' | 'failed'> {
    if (purpose === 'command') {
        if (!nodeCommandsOpen()) {
            return 'unsupported'
        }
    }
    if (capsState === null) {
        let answer: Answer
        try {
            answer = await call('GET', CAPS_PATH)
        } catch {
            return 'failed'
        }
        if (answer.status < 200 || answer.status >= 300 || !isRecord(answer.body)) {
            return 'failed'
        }
        capsState = answer.body.scheduleState === 1 ? 'open' : 'unsupported'
    }
    return capsState === 'open' ? 'open' : 'unsupported'
}

/**
 * One step: the attempt loop. `decide` runs on a fresh copy of the doc each attempt (`view`) and answers the doc to write or
 * `null`. `displacedOf` names the reports of a result that the written ledger no longer holds, which join `notices` in the same
 * write. The outcome is `done` with the last decide's result once the write is confirmed or nothing needed writing, and
 * `refused` otherwise; nothing is thrown for a refusal, but a throwing `decide` or a record-guard refusal rejects.
 */
export async function commitNodeStep<T>(kit: NodeStateKit, options: {
    kind: NodeWriteKind
    decide: (view: StateObject, sealedNow: boolean) => NodeDecision<T>
    displacedOf?: (result: T) => readonly ScheduleOutcomeReport[]
}): Promise<NodeOutcome<T>> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const read = await getState()
        if (!read.ok) {
            return refused('failed', 'schedule-read')
        }
        const decoded: NodeDocClass = read.mode === 'absent' ? { kind: 'absent' } : read.mode === 'unreadable' ? { kind: 'unreadable', raw: null } : kit.decodeValue(read.doc)
        if (decoded.kind === 'unreadable') {
            return refused('unreadable', 'schedule-unreadable')
        }
        const view = decoded.kind === 'loaded' ? copyRecord(decoded.raw) : copyRecord({ v: 1 })
        const stored = decoded.kind === 'loaded' ? structuredClone(decoded.raw) : null
        const step = options.decide(view, kit.isSealed())
        if (step.next === null || kit.isSealed()) {
            return { kind: 'done', result: step.result, sealed: kit.isSealed() }
        }
        const displaced = options.displacedOf?.(step.result) ?? []
        if (displaced.length > 0) {
            mergeReportNotices(step.next, displaced)
        }
        kit.guardWrite(stored, step.next)
        if (!readsBack(kit, step.next)) {
            return refused('failed', 'schedule-shape')
        }
        const writeId = newWriteId()
        const answer = await putState(options.kind, read.rev, writeId, step.next, false)
        if (answer.kind === 'indeterminate') {
            const settled = await readBack(writeId, read.rev, JSON.stringify(step.next))
            if (settled === 'applied') {
                return { kind: 'done', result: step.result, sealed: kit.isSealed() }
            }
            if (settled === 'unknown') {
                return refused('failed', 'schedule-outcome-unknown')
            }
            continue
        }
        switch (answer.kind) {
            case 'applied':
                return { kind: 'done', result: step.result, sealed: kit.isSealed() }
            case 'stale':
                continue
            case 'unreadable':
                return refused('unreadable', 'schedule-unreadable')
            case 'locked':
                return refused('failed', 'schedule-lock')
            case 'failed':
                return refused('failed', answer.detail)
        }
    }
    return refused('failed', 'schedule-conflict')
}

/** The generation the next restore clear writes: above every generation this page has seen, 1 when it has seen none. */
function nextGeneration(current: unknown): number {
    const seen = [current, lastSeenGen].filter((value): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
    return seen.length === 0 ? 1 : Math.max(...seen) + 1
}

/**
 * The restore clear on the server doc: `arms` emptied and `restoreGen` raised, every other member kept. An absent file is left
 * alone before any lock is involved; a server without the capability has nothing to clear; a capability that cannot be read, a
 * server that cannot be read, a lock another process holds and an outcome that stays unknown all refuse the restore. An
 * unreadable file is replaced only here, and only by an empty v1 doc.
 */
export async function nodeClear(kit: NodeStateKit): Promise<NodeClearOutcome> {
    const open = await openNodeBackend('clear')
    if (open === 'unsupported') {
        return { ok: true }
    }
    if (open === 'failed') {
        return { ok: false, detail: 'schedule-caps' }
    }
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const read = await getState()
        if (!read.ok) {
            return { ok: false, detail: 'schedule-read' }
        }
        if (read.mode === 'absent') {
            return { ok: true }
        }
        const wrapperUnreadable = read.mode === 'unreadable'
        const decoded: NodeDocClass = wrapperUnreadable ? { kind: 'unreadable', raw: null } : kit.decodeValue(read.doc)
        const next = decoded.kind === 'loaded' ? copyRecord(decoded.raw) : copyRecord({ v: 1 })
        setMember(next, 'arms', copyRecord(undefined))
        setMember(next, 'restoreGen', nextGeneration(decoded.kind === 'loaded' ? decoded.raw.restoreGen : undefined))
        kit.guardWrite(decoded.kind === 'absent' ? null : decoded.raw, next)
        if (!readsBack(kit, next)) {
            return { ok: false, detail: 'schedule-shape' }
        }
        const writeId = newWriteId()
        const answer = await putState('restore-clear', read.rev, writeId, next, wrapperUnreadable)
        if (answer.kind === 'indeterminate') {
            const settled = await readBack(writeId, read.rev, JSON.stringify(next))
            if (settled === 'applied') {
                return { ok: true }
            }
            if (settled === 'unknown') {
                return { ok: false, detail: 'schedule-outcome-unknown' }
            }
            continue
        }
        switch (answer.kind) {
            case 'applied':
                return { ok: true }
            case 'stale':
            case 'unreadable':
                continue
            case 'locked':
                return { ok: false, detail: 'schedule-lock' }
            case 'failed':
                return { ok: false, detail: answer.detail }
        }
    }
    return { ok: false, detail: 'schedule-conflict' }
}

/**
 * Marks `id` for Stop: `cancels[id] = { slot, slotAt }`, only while the ledger holds `id` as `claimed`, so a mark never outlives
 * the claim it names. With `named` it marks that slot without asking the ledger: a run that goes on after an answer holds no
 * claim, and the caller has read that it is still going on. Nothing else is removed here; the settle, the conversions and the
 * last day charge of a run that went on remove a matching mark.
 */
export async function nodeMarkStop(kit: NodeStateKit, id: string, named?: { slot: string, slotAt: number }): Promise<NodeStopMark> {
    const outcome = await commitNodeStep<'marked' | 'not-running' | 'sealed'>(kit, {
        kind: 'change',
        decide: (view, sealedNow) => {
            if (sealedNow) {
                return { next: null, result: 'sealed' }
            }
            let mark = named
            if (mark === undefined) {
                const ledger = ledgerOf(view)
                const raw = ledger === undefined || ledger === null ? undefined : ownMember(ledger, id)
                const read = readRunEntry(raw)
                if (read.kind !== 'run' || read.entry.state !== 'claimed') {
                    return { next: null, result: 'not-running' }
                }
                mark = read.entry
            }
            const cancels = copyRecord(isRecord(view.cancels) ? view.cancels : undefined)
            setMember(cancels, id, { slot: mark.slot, slotAt: mark.slotAt })
            setMember(view, 'cancels', cancels)
            return { next: view, result: 'marked' }
        },
    })
    if (outcome.kind === 'refused') {
        return { kind: 'refused', reason: outcome.reason }
    }
    return outcome.result === 'sealed' ? { kind: 'refused', reason: 'sealed' } : { kind: outcome.result }
}

/**
 * The runner's `notify` seam for `clock-changed`: true only once the notice is confirmed written. An unconfirmed notice answers
 * false and writes in the background, so the caller asks again and gets true after the write; a failed write is retried by the
 * next call. Any other event is not this seam's and answers false.
 */
export function createNoticeNotifier(kit: NodeStateKit): (event: ScheduleRunEvent) => boolean {
    const confirmed = new Set<string>()
    const pending = new Set<string>()
    const write = async (id: string, slotAt: number): Promise<boolean> => {
        return await kit.inChain(async () => {
            if (kit.isSealed() || await openNodeBackend('run') !== 'open') {
                return false
            }
            const outcome = await commitNodeStep<boolean>(kit, {
                kind: 'notice',
                decide: (view, sealedNow) => {
                    if (sealedNow) {
                        return { next: null, result: false }
                    }
                    addClockNotice(view, id, slotAt)
                    return { next: view, result: true }
                },
            })
            return outcome.kind === 'done' && outcome.result
        }, false)
    }
    return (event) => {
        if (event.kind !== 'clock-changed') {
            return false
        }
        const key = JSON.stringify([event.id, event.slotAt])
        if (confirmed.has(key)) {
            return true
        }
        if (pending.has(key)) {
            return false
        }
        pending.add(key)
        void write(event.id, event.slotAt).then((ok) => {
            if (ok) {
                confirmed.add(key)
            }
        }, () => undefined).finally(() => {
            pending.delete(key)
        })
        return false
    }
}

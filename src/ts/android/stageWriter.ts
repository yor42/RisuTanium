/**
 * The page side of the production binary write path (#1709): the page-global state of the binary stage channel, its
 * probe, its slot budget and its ack routing. `tauriByteTransport.ts` (streamed writes), `tauriAssetBatch.ts` (asset
 * batches), `tauriStore2Batch.ts` (store2 unit batches, through `storage/stagedBatch.ts`) and `stageBench.ts` (the measurement bench) are the callers; nothing here touches storage.
 *
 * A frame is posted on the host channel and the host answers each one with an ack. An ack means the bytes are in memory,
 * never on disk: success of a write is only the answer of its commit command. Rust (`chunk_stage.rs`) enforces the caps
 * this module mirrors from `stageContract.json`, so a refusal there is a fault and a page that undercounts costs one
 * failed write and a latch, never a loss.
 *
 * Page-global, in one replaceable object: the probe state, the latch, the slot budget, the ack map, the seq counter and
 * the visibility clock. Acks arrive through `addEventListener('message')` only; assigning `onmessage` would replace the
 * handler of `hostBridge.ts` on the same channel.
 */
import { MEASURE } from '../process/memory/measureFlag'
import contract from './stageContract.json'
import { encodeStageProbeFrame, parseStageAck, STAGE_FRAME_BYTES, type StageAck } from './stageFrame'

/** A write whose first piece is smaller than this never uses the binary channel. */
export const BINARY_MIN_BYTES = 1024 * 1024
export const STAGE_ACK_TIMEOUT_MS = 10_000
export const STAGE_PROBE_TIMEOUT_MS = 5_000
/** How long Rust's commit waits for a streamed frame that has not arrived; the page sends it with every streamed commit. */
export const STAGE_COMMIT_WAIT_MS = contract.caps.maxWaitMs
/** How long a slot stays held for a frame that was never committed: Rust's age limit plus the ack timeout. */
export const SLOT_ORPHAN_HOLD_MS = contract.caps.maxAgeMs + STAGE_ACK_TIMEOUT_MS
/** The status of a stage error for a frame whose ack never came. */
export const STAGE_TIMEOUT_STATUS = -30
/** The status of a stage error for a frame the host channel refused to take. */
export const STAGE_POST_STATUS = -31
/** The status of an ack for a frame with a header the host could parse but refused as a probe. */
const PROBE_ANSWER_STATUS = -3

export interface StageCaps {
    frameMaxBytes: number
    maxPerId: number
    maxEntries: number
    maxTotalBytes: number
    maxAgeMs: number
    maxWaitMs: number
}

export type TimerHandle = ReturnType<typeof setTimeout>

export type ProbeState = 'unknown' | 'probing' | 'on' | 'off'

interface BinaryHostMessageEvent {
    data: unknown
}

type BinaryHostListener = (event: BinaryHostMessageEvent) => void

/** The host channel as the stage uses it: frames out as `ArrayBuffer`, acks in as strings. */
export interface BinaryHostChannel {
    postMessage(message: string | ArrayBuffer): void
    addEventListener?(type: 'message', listener: BinaryHostListener): void
    removeEventListener?(type: 'message', listener: BinaryHostListener): void
}

/** What a MEASURE observer is told about one frame. */
export interface StageEventInfo {
    id: string
    offset: number
    length: number
}

/**
 * Measurement hooks. Every site that calls one of the awaited hooks is guarded by `MEASURE` at the call, so a normal
 * build never awaits an observer. `onFirstHold` is called synchronously at the first hold of a streamed writer and can
 * not move any ordering.
 */
export interface StageObserver {
    afterFramePost?(info: StageEventInfo): void | Promise<void>
    onFrameAcked?(info: StageEventInfo): void | Promise<void>
    beforeCommit?(info: StageEventInfo): void | Promise<void>
    onCommitAnswered?(info: StageEventInfo): void | Promise<void>
    onRouteSwitch?(info: { id: string }): void | Promise<void>
    onFirstHold?(pieceLength: number, form: 'framed' | 'plain'): void
}

/** One held entry of the page-side budget. */
export interface StageSlot {
    readonly bytes: number
    /** Set when the frame is posted; the expiry of an uncommitted frame is measured from it. */
    postedAt: number | null
    /** Set once the frame is known to be uncommitted; the slot is freed when the clock passes it. */
    expiresAt: number | null
    released: boolean
}

export type SlotAnswer = StageSlot | 'switch'

interface SlotRequest {
    bytes: number
    resolve(answer: SlotAnswer): void
    detach: (() => void) | null
}

export interface StageSlotsOptions {
    caps: StageCaps
    now: () => number
    setTimer: (callback: () => void, ms: number) => TimerHandle
    clearTimer: (handle: TimerHandle) => void
    /** Whether a frame may be posted now: the probe is `on`, no latch, the page is visible. */
    usable: () => boolean
    orphanHoldMs: number
}

/**
 * The page-side slot budget, mirroring Rust's caps for entries and bytes.
 *
 * - A request is granted at once only when no request is queued and it fits, else it joins a strict FIFO queue.
 * - `acquire` never queues while the channel is unusable or the signal is aborted (BC-1); a hide or a latch settles
 *   every queued request `'switch'` (BC-2).
 * - A slot is freed by `release`, or, once marked with `toOrphan`, when the clock passes `postedAt + orphanHoldMs`.
 *   Every release, expiry check and `acquire` runs `expire(); serveHead()`, and one timer serves a queue head that only
 *   orphans block (BC-4).
 */
export class StageSlots {
    private readonly options: StageSlotsOptions
    private readonly held = new Set<StageSlot>()
    private queue: SlotRequest[] = []
    private usedBytes = 0
    private timer: TimerHandle | null = null

    constructor(options: StageSlotsOptions) {
        if (options.caps.maxTotalBytes < options.caps.frameMaxBytes) {
            throw new RangeError('the byte cap must hold at least one whole frame')
        }
        this.options = options
    }

    get entries(): number {
        return this.held.size
    }

    get bytes(): number {
        return this.usedBytes
    }

    get queued(): number {
        return this.queue.length
    }

    get timerArmed(): boolean {
        return this.timer !== null
    }

    acquire(bytes: number, signal?: AbortSignal): Promise<SlotAnswer> {
        this.settle()
        if (!this.options.usable() || signal?.aborted === true) {
            return Promise.resolve('switch')
        }
        if (this.queue.length === 0 && this.fits(bytes)) {
            return Promise.resolve(this.grant(bytes))
        }
        return new Promise<SlotAnswer>((resolve) => {
            const request: SlotRequest = { bytes, resolve, detach: null }
            if (signal !== undefined) {
                const onAbort = (): void => {
                    const index = this.queue.indexOf(request)
                    if (index >= 0) {
                        this.queue.splice(index, 1)
                    }
                    resolve('switch')
                    this.rearm()
                }
                signal.addEventListener('abort', onAbort, { once: true })
                request.detach = () => signal.removeEventListener('abort', onAbort)
            }
            this.queue.push(request)
            this.rearm()
        })
    }

    /** Stamps the moment the frame is handed to the channel; the orphan expiry counts from it. */
    markPosted(slot: StageSlot): void {
        slot.postedAt = this.options.now()
    }

    /** Frees the slot; a second call for the same slot does nothing. */
    release(slot: StageSlot): void {
        if (this.free(slot)) {
            this.settle()
        }
    }

    /** The frame will never be committed by its writer: the slot is freed when the clock passes its expiry. */
    toOrphan(slot: StageSlot): void {
        if (slot.released) {
            return
        }
        slot.expiresAt = (slot.postedAt ?? this.options.now()) + this.options.orphanHoldMs
        this.settle()
    }

    /** Settles every queued request `'switch'`, empties the queue and clears the timer. */
    switchAll(): void {
        const waiting = this.queue
        this.queue = []
        for (const request of waiting) {
            request.detach?.()
            request.resolve('switch')
        }
        this.clearTimer()
    }

    /** Frees every slot whose expiry has passed. */
    expire(): void {
        const now = this.options.now()
        for (const slot of [...this.held]) {
            if (slot.expiresAt !== null && slot.expiresAt <= now) {
                this.free(slot)
            }
        }
    }

    /** Grants queued requests in FIFO order while the head fits, then re-arms or clears the one timer. */
    serveHead(): void {
        while (this.queue.length > 0 && this.fits(this.queue[0].bytes)) {
            const request = this.queue.shift() as SlotRequest
            request.detach?.()
            request.resolve(this.grant(request.bytes))
        }
        this.rearm()
    }

    private settle(): void {
        this.expire()
        this.serveHead()
    }

    private fits(bytes: number): boolean {
        const { caps } = this.options
        return this.held.size + 1 <= caps.maxEntries && this.usedBytes + bytes <= caps.maxTotalBytes
    }

    private grant(bytes: number): StageSlot {
        const slot: StageSlot = { bytes, postedAt: null, expiresAt: null, released: false }
        this.held.add(slot)
        this.usedBytes += bytes
        return slot
    }

    private free(slot: StageSlot): boolean {
        if (slot.released) {
            return false
        }
        slot.released = true
        this.held.delete(slot)
        this.usedBytes -= slot.bytes
        return true
    }

    private clearTimer(): void {
        if (this.timer !== null) {
            this.options.clearTimer(this.timer)
            this.timer = null
        }
    }

    /** One timer, armed for the earliest expiry, only while the head is blocked and some slot is held under an expiry. */
    private rearm(): void {
        this.clearTimer()
        if (this.queue.length === 0) {
            return
        }
        let earliest: number | null = null
        for (const slot of this.held) {
            if (slot.expiresAt !== null && (earliest === null || slot.expiresAt < earliest)) {
                earliest = slot.expiresAt
            }
        }
        if (earliest === null) {
            return
        }
        const wait = Math.max(0, earliest - this.options.now())
        this.timer = this.options.setTimer(() => {
            this.timer = null
            this.settle()
        }, wait)
    }
}

export type AckResult = { kind: 'ack', status: number, holdUs: number } | { kind: 'timeout' }

/** One frame's wait for its own-seq ack. `done` always resolves and never rejects. */
export interface AckWait {
    done: Promise<AckResult>
    cancel(): void
}

interface Waiter {
    resolve(ack: { status: number, holdUs: number }): void
    cancel(): void
}

interface StageState {
    caps: StageCaps
    now: () => number
    setTimer: (callback: () => void, ms: number) => TimerHandle
    clearTimer: (handle: TimerHandle) => void
    frameBytes: number
    binaryMinBytes: number
    probe: ProbeState
    latched: boolean
    slots: StageSlots
    seq: number
    waiters: Map<number, Waiter>
    /** Measurement builds only: while set, own-seq acks queue in heldAcks instead of reaching their waiters. */
    holdAcks: boolean
    heldAcks: StageAck[]
    /** Visible-time accounting: the hidden time so far, and when the current hidden stretch began. */
    hiddenMs: number
    hiddenSince: number | null
    listeningOn: BinaryHostChannel | null
    observer: StageObserver | null
    onAck: BinaryHostListener
    onVisibility: () => void
}

export interface StageWriterTestOptions {
    caps?: Partial<StageCaps>
    now?: () => number
    setTimer?: (callback: () => void, ms: number) => TimerHandle
    clearTimer?: (handle: TimerHandle) => void
    /** Scales the frame size; production uses `STAGE_FRAME_BYTES`. */
    frameBytes?: number
    /** Scales the first-piece threshold; production uses `BINARY_MIN_BYTES`. */
    binaryMinBytes?: number
    /** Starts the probe in this state, as if it had answered. */
    probe?: ProbeState
}

let current: StageState | null = null

function pageVisible(): boolean {
    return typeof document === 'undefined' || document.visibilityState !== 'hidden'
}

function hostChannel(): BinaryHostChannel | null {
    if (typeof window === 'undefined') {
        return null
    }
    const channel = (window as unknown as { __risuTaniumHost?: BinaryHostChannel }).__risuTaniumHost
    if (channel === undefined || channel === null || typeof channel.postMessage !== 'function' || typeof channel.addEventListener !== 'function') {
        return null
    }
    return channel
}

function hiddenTotal(state: StageState): number {
    return state.hiddenMs + (state.hiddenSince === null ? 0 : state.now() - state.hiddenSince)
}

function createState(options: StageWriterTestOptions = {}): StageState {
    const caps: StageCaps = { ...contract.caps, ...options.caps }
    const now = options.now ?? (() => performance.now())
    const setTimer = options.setTimer ?? ((callback: () => void, ms: number) => setTimeout(callback, ms))
    const clearTimer = options.clearTimer ?? ((handle: TimerHandle) => clearTimeout(handle))
    const state: StageState = {
        caps,
        now,
        setTimer,
        clearTimer,
        frameBytes: options.frameBytes ?? STAGE_FRAME_BYTES,
        binaryMinBytes: options.binaryMinBytes ?? BINARY_MIN_BYTES,
        probe: options.probe ?? 'unknown',
        latched: false,
        slots: new StageSlots({
            caps,
            now,
            setTimer,
            clearTimer,
            usable: () => state.probe === 'on' && !state.latched && pageVisible(),
            orphanHoldMs: caps.maxAgeMs + STAGE_ACK_TIMEOUT_MS,
        }),
        seq: 1,
        waiters: new Map(),
        holdAcks: false,
        heldAcks: [],
        hiddenMs: 0,
        hiddenSince: pageVisible() ? null : now(),
        listeningOn: null,
        observer: null,
        onAck: (event) => routeAck(state, event.data),
        onVisibility: () => {
            if (pageVisible()) {
                if (state.hiddenSince !== null) {
                    state.hiddenMs += state.now() - state.hiddenSince
                    state.hiddenSince = null
                }
                return
            }
            state.hiddenSince ??= state.now()
            state.slots.switchAll()
        },
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', state.onVisibility)
    }
    return state
}

function ensureState(): StageState {
    current ??= createState()
    return current
}

function routeAck(state: StageState, data: unknown): void {
    const ack = parseStageAck(data)
    if (ack === null) {
        return
    }
    if (ack.seq === 0) {
        // One unidentified frame staged nothing. It latches and fails no writer: every other frame still gets its own
        // ack, and the frame that never does times out alone.
        if (ack.status !== 0) {
            latch(state)
        }
        return
    }
    if (MEASURE && state.holdAcks) {
        state.heldAcks.push(ack)
        return
    }
    deliverAck(state, ack)
}

function deliverAck(state: StageState, ack: StageAck): void {
    const waiter = state.waiters.get(ack.seq)
    if (waiter !== undefined) {
        state.waiters.delete(ack.seq)
        waiter.resolve(ack)
    }
}

function latch(state: StageState): void {
    state.latched = true
    state.probe = 'off'
    state.slots.switchAll()
}

function listen(state: StageState, channel: BinaryHostChannel): void {
    if (state.listeningOn === channel) {
        return
    }
    state.listeningOn?.removeEventListener?.('message', state.onAck)
    channel.addEventListener?.('message', state.onAck)
    state.listeningOn = channel
}

/**
 * Waits for the ack with `seq`, or for `timeoutMs` of visible time. The timer re-arms for the rest when part of the
 * wait was spent hidden.
 */
function awaitAck(state: StageState, seq: number, timeoutMs: number): AckWait {
    const startedAt = state.now()
    const hiddenAtStart = hiddenTotal(state)
    let timer: TimerHandle | null = null
    let settle: (result: AckResult) => void = () => undefined
    const done = new Promise<AckResult>((resolve) => {
        settle = resolve
    })
    const stop = (): void => {
        if (timer !== null) {
            state.clearTimer(timer)
            timer = null
        }
        state.waiters.delete(seq)
    }
    const arm = (ms: number): void => {
        timer = state.setTimer(() => {
            timer = null
            const visibleElapsed = state.now() - startedAt - (hiddenTotal(state) - hiddenAtStart)
            if (visibleElapsed >= timeoutMs) {
                stop()
                settle({ kind: 'timeout' })
                return
            }
            arm(timeoutMs - visibleElapsed)
        }, ms)
    }
    state.waiters.set(seq, {
        resolve: (ack) => {
            stop()
            settle({ kind: 'ack', status: ack.status, holdUs: ack.holdUs })
        },
        cancel: stop,
    })
    arm(timeoutMs)
    return { done, cancel: stop }
}

/**
 * Measurement builds only: holds back every own-seq ack (a seq-0 ack still latches) so a page-side delay of the acks
 * can be measured; `releaseAcksForMeasure` delivers them in arrival order. A release build ignores the hold.
 */
export function holdAcksForMeasure(on: boolean): void {
    ensureState().holdAcks = on
}

/** Ends the hold and delivers the queued acks in arrival order; it returns the seqs it delivered. */
export function releaseAcksForMeasure(): number[] {
    const state = ensureState()
    state.holdAcks = false
    const queued = state.heldAcks
    state.heldAcks = []
    for (const ack of queued) {
        deliverAck(state, ack)
    }
    return queued.map((ack) => ack.seq)
}

/** The seqs of the acks the hold is keeping back, in arrival order. */
export function heldAckSeqsForMeasure(): number[] {
    return ensureState().heldAcks.map((ack) => ack.seq)
}

/** The page's allocator of frame sequence numbers; the bench and the production writers share it. */
export function nextStageSeq(): number {
    const state = ensureState()
    return state.seq++
}

/** Whether a frame of the write's first piece may go binary: probe `on`, not latched, page visible, large enough. */
export function binaryCandidate(bytes: number): boolean {
    const state = ensureState()
    return state.probe === 'on' && !state.latched && pageVisible() && bytes >= state.binaryMinBytes
}

/** Whether a frame may be posted at this moment. */
export function binaryUsable(): boolean {
    const state = ensureState()
    return state.probe === 'on' && !state.latched && pageVisible()
}

export function binaryStageState(): { probe: ProbeState, latched: boolean } {
    const state = ensureState()
    return { probe: state.probe, latched: state.latched }
}

/** The body size one frame carries; a test can scale it. */
export function stageFrameBytes(): number {
    return ensureState().frameBytes
}

/** Turns binary off for the page session and settles every queued request `'switch'`. */
export function latchBinary(): void {
    latch(ensureState())
}

/** A latch for the measurement controls: it is the same latch a fault sets. */
export function forceBase64ForMeasure(): void {
    latchBinary()
}

/** Whether a command's rejection text is one of the stage faults of `stageContract.json`. */
export function isStageFault(text: string): boolean {
    return contract.faults.includes(text)
}

/** The error of a stage phase failure: a refused or missing ack (status N), or a post the channel refused. */
export function stageError(status: number): Error {
    return new Error(`the write could not be handed to the app (status ${status})`)
}

export function acquireSlot(bytes: number, signal?: AbortSignal): Promise<SlotAnswer> {
    return ensureState().slots.acquire(bytes, signal)
}

export function releaseSlot(slot: StageSlot): void {
    ensureState().slots.release(slot)
}

export function orphanSlot(slot: StageSlot): void {
    ensureState().slots.toOrphan(slot)
}

export function stageSlotStats(): { entries: number, bytes: number, queued: number, timerArmed: boolean } {
    const { slots } = ensureState()
    return { entries: slots.entries, bytes: slots.bytes, queued: slots.queued, timerArmed: slots.timerArmed }
}

/**
 * Posts one frame and waits for its ack. The post time is stamped before the post and the ack is registered before it,
 * so a post that throws leaves a slot with a defined expiry and no waiter; the throw reaches the caller.
 */
export function postStageFrame(slot: StageSlot, frame: ArrayBuffer, seq: number, timeoutMs: number = STAGE_ACK_TIMEOUT_MS): AckWait {
    const state = ensureState()
    const channel = hostChannel()
    if (channel === null) {
        throw new Error('the host channel is absent')
    }
    listen(state, channel)
    state.slots.markPosted(slot)
    const wait = awaitAck(state, seq, timeoutMs)
    try {
        channel.postMessage(frame)
    } catch (error) {
        wait.cancel()
        throw error
    }
    return wait
}

/** Starts listening for acks on the channel the bench or a writer will post to. */
export function listenForAcks(channel: BinaryHostChannel): void {
    listen(ensureState(), channel)
}

/**
 * Probes the channel once per page load: one frame with a version the host refuses at the header, whose answer
 * (that seq, -3) proves a frame of the full size crosses the channel. It takes no slot. `on` only on that answer; any
 * other status, a throw, a seq-0 ack or no answer within visible time gives `off`. A hidden page stays `unknown`.
 */
export function startBinaryStageProbe(): void {
    const state = ensureState()
    if (state.probe !== 'unknown' || state.latched || !pageVisible()) {
        return
    }
    const channel = hostChannel()
    if (channel === null || typeof ArrayBuffer === 'undefined') {
        state.probe = 'off'
        return
    }
    state.probe = 'probing'
    const seq = state.seq++
    let wait: AckWait | null = null
    try {
        const frame = encodeStageProbeFrame(seq)
        listen(state, channel)
        wait = awaitAck(state, seq, STAGE_PROBE_TIMEOUT_MS)
        channel.postMessage(frame)
    } catch {
        wait?.cancel()
        state.probe = 'off'
        return
    }
    void wait.done.then((result) => {
        if (state.probe !== 'probing') {
            return
        }
        state.probe = result.kind === 'ack' && result.status === PROBE_ANSWER_STATUS && !state.latched ? 'on' : 'off'
    })
}

/** A visible first hold while the probe is `unknown` kicks the probe; that write still goes base64. */
export function kickProbeIfUnknown(): void {
    if (ensureState().probe === 'unknown') {
        startBinaryStageProbe()
    }
}

export function setStageObserver(observer: StageObserver | null): void {
    ensureState().observer = observer
}

export function stageObserver(): StageObserver | null {
    return ensureState().observer
}

/**
 * Replaces the page-global state and re-binds its listeners. Tests only: no production code calls it. A caps override
 * must keep `maxTotalBytes >= frameMaxBytes` so that every frame fits an empty budget.
 */
export function resetStageWriterForTests(options?: StageWriterTestOptions): void {
    if (current !== null) {
        if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
            document.removeEventListener('visibilitychange', current.onVisibility)
        }
        current.listeningOn?.removeEventListener?.('message', current.onAck)
        current.slots.switchAll()
        for (const waiter of [...current.waiters.values()]) {
            waiter.cancel()
        }
    }
    current = createState(options)
}

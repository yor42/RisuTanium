/**
 * Soft targets, not guarantees: a plugin may legitimately keep its page busy for a while, so crossing them only
 * produces a warning and never stops or disables the plugin.
 */
/** Time between two pings while the previous one has been answered. */
export const HEARTBEAT_INTERVAL_MS = 5000;
/** A ping answered later than this, or still unanswered after this, marks the plugin as slow. */
export const HEARTBEAT_SLOW_MS = 3000;
/**
 * Gap between two ticks of the heartbeat timer above which the page is taken to have been suspended (an Android WebView
 * paused as a whole runs no timers and may report no hidden state). Well above a busy plugin's stall on a shared
 * thread, which the guest's own timer measures, so a genuine stall of that size is the only thing this can hide.
 */
export const HEARTBEAT_SUSPEND_GAP_MS = 20000;
/** Minimum time between two warnings about the same plugin, so a plugin that flaps does not fill the screen. */
export const WARNING_COOLDOWN_MS = 60000;

/**
 * Largest RPC payload a plugin may send in one non-chunked call, in the units of `estimatePayloadBytes` (string length
 * plus a fixed size per scalar; buffers that are transferred, not cloned, are not counted).
 * It is 64 times the 1 MiB piece the chunked database write uses, so a chunked write is never near it, and above any
 * single value an existing plugin is known to send (base64 images and audio run to tens of MB at most). It stops a
 * runaway payload (a loop that keeps appending to one string or array) from being cloned into the host.
 */
export const RPC_PAYLOAD_LIMIT = 64 * 1024 * 1024;

export type HeartbeatEvent =
    | { state: 'slow', rttMs: number | null }
    | { state: 'ok', rttMs: number };

export interface HeartbeatOptions {
    sendPing: (seq: number) => void;
    onEvent: (event: HeartbeatEvent) => void;
    /** True while the page is hidden: timers are throttled then, so nothing is measured. */
    isHidden?: () => boolean;
    /**
     * Called when the page came back from the background, and on the first tick after `isOn` turns true again, so the
     * guest can drop its own stall measure of the pause or of the time it was off.
     */
    onResume?: () => void;
    /**
     * Read on every tick and pong; while false no ping is sent and nothing is reported (a return from the background
     * still calls `onResume`). Absent means always on.
     */
    isOn?: () => boolean;
    now?: () => number;
    intervalMs?: number;
    slowMs?: number;
}

export interface Heartbeat {
    /** Starts pinging; safe to call more than once. */
    start(): void;
    /**
     * A pong for `seq` arrived. Unknown or repeated sequence numbers are ignored. `stallMs` is how late the guest's
     * own timer ran since the last pong; it counts as a delay of that length.
     */
    pong(seq: unknown, stallMs?: unknown): void;
    /**
     * The page came back from the background (visibility, pageshow or resume). The ping outstanding and the guest's own
     * stall measure the paused time, so both are dropped; the next ping measures normally.
     */
    resume(): void;
    stop(): void;
}

/**
 * Host-measured heartbeat of one plugin iframe: a ping is posted to the guest and the host times the round trip.
 * A busy guest answers late; a guest that never answers is reported once `slowMs` has passed. Only one ping is
 * outstanding at a time, and a slow episode is reported once, then `ok` when the plugin answers promptly again.
 * Where the iframe shares the host's thread, a long busy loop also delays this timer, so the report can come after
 * the stall.
 */
export function createHeartbeat(options: HeartbeatOptions): Heartbeat {
    const now = options.now ?? (() => performance.now());
    const intervalMs = options.intervalMs ?? HEARTBEAT_INTERVAL_MS;
    const slowMs = options.slowMs ?? HEARTBEAT_SLOW_MS;
    let seq = 0;
    let outstanding: { seq: number, sentAt: number, hidden: boolean } | null = null;
    let slow = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let running = false;
    let nextPingAt = 0;
    let sawHidden = false;
    let lastTickAt = now();
    let wasOff = false;

    const isOff = () => options.isOn?.() === false;

    // The outstanding ping must not survive an off period: its pong is dropped, so it could never be answered and
    // would block every later ping.
    const dropWhileOff = () => {
        outstanding = null;
        slow = false;
        wasOff = true;
    };

    const discardPaused = () => {
        sawHidden = true;
        if (outstanding) outstanding.hidden = true;
    };

    const tick = () => {
        const t = now();
        const gap = t - lastTickAt;
        lastTickAt = t;
        if (gap >= HEARTBEAT_SUSPEND_GAP_MS) discardPaused();
        const hidden = options.isHidden?.() ?? false;
        if (hidden) sawHidden = true;
        if (isOff()) {
            dropWhileOff();
            return;
        }
        if (wasOff) {
            wasOff = false;
            // The guest's stall measure spans the off period; it is cleared before the next ping is posted.
            options.onResume?.();
        }
        if (outstanding) {
            if (hidden) outstanding.hidden = true;
            if (!outstanding.hidden && !slow && now() - outstanding.sentAt >= slowMs) {
                slow = true;
                options.onEvent({ state: 'slow', rttMs: null });
            }
            return;
        }
        if (hidden || now() < nextPingAt) return;
        outstanding = { seq: ++seq, sentAt: now(), hidden: false };
        options.sendPing(outstanding.seq);
    };

    return {
        start() {
            if (running) return;
            running = true;
            lastTickAt = now();
            // Checks at a fraction of the slow limit, so an unanswered ping is reported close to `slowMs`.
            timer = setInterval(tick, Math.max(1, Math.min(intervalMs, Math.floor(slowMs / 2))));
        },
        resume() {
            if (!running) return;
            discardPaused();
            options.onResume?.();
        },
        pong(value, stallMs) {
            if (!outstanding || value !== outstanding.seq) return;
            if (isOff()) {
                dropWhileOff();
                return;
            }
            const hidden = outstanding.hidden || (options.isHidden?.() ?? false);
            // A guest timer that ran late while the page was hidden says nothing about the plugin.
            const lateMs = typeof stallMs === 'number' && Number.isFinite(stallMs) && !sawHidden ? stallMs : 0;
            const rttMs = Math.max(now() - outstanding.sentAt, lateMs);
            sawHidden = hidden;
            outstanding = null;
            nextPingAt = now() + intervalMs;
            if (hidden) return;
            if (rttMs >= slowMs) {
                if (!slow) options.onEvent({ state: 'slow', rttMs });
                slow = true;
            } else if (slow) {
                slow = false;
                options.onEvent({ state: 'ok', rttMs });
            }
        },
        stop() {
            running = false;
            outstanding = null;
            if (timer !== null) clearInterval(timer);
            timer = null;
        },
    };
}

/**
 * Size of an RPC payload in the units of `RPC_PAYLOAD_LIMIT`; the walk ends as soon as `limit` is passed, so its cost
 * is bounded by the limit. Cycles and shared objects are counted once, as structured clone keeps them.
 */
export function estimatePayloadBytes(value: unknown, limit: number): number {
    const seen = new WeakSet<object>();
    const stack: unknown[] = [value];
    let size = 0;
    while (stack.length > 0 && size <= limit) {
        const val = stack.pop();
        switch (typeof val) {
            case 'string': size += val.length; continue;
            case 'number': case 'bigint': size += 8; continue;
            case 'boolean': case 'undefined': size += 4; continue;
            case 'object': break;
            default: continue;
        }
        if (val === null) { size += 4; continue; }
        if (seen.has(val)) continue;
        seen.add(val);
        // Transferred, not cloned: no copy is made on the host.
        if (val instanceof ArrayBuffer || ArrayBuffer.isView(val)) continue;
        size += 16;
        if (Array.isArray(val)) {
            for (let i = 0; i < val.length; i++) stack.push(val[i]);
        } else if (val instanceof Map) {
            for (const [k, v] of val) { stack.push(k); stack.push(v); }
        } else if (val instanceof Set) {
            for (const v of val) stack.push(v);
        } else {
            for (const key of Object.keys(val)) {
                size += key.length;
                stack.push((val as Record<string, unknown>)[key]);
            }
        }
    }
    return size;
}

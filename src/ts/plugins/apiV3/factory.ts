import { beginChokePoint } from "src/ts/process/memory/busyActions";
import { MEASURE } from "src/ts/process/memory/measureFlag";
import { startPluginRecord, type PluginRecordBuilder } from "../pluginCostMeter";
import { isPlainResult, isPrivateCopy } from "./pluginCopy.svelte";
import { pluginWriteYield, type CallGate } from "../pluginWriteTurns";
import { v4 } from "uuid";
import { createHeartbeat, estimatePayloadBytes, RPC_PAYLOAD_LIMIT, type Heartbeat, type HeartbeatEvent } from "./pluginWatchdog";
import { stoppedAnswer } from "./callbackStopAnswers";

type MsgType =
    | 'CALL_ROOT'
    | 'CALL_INSTANCE'
    | 'INVOKE_CALLBACK'
    | 'CALLBACK_RETURN'
    | 'RESPONSE'
    | 'RELEASE_INSTANCE'
    | 'ABORT_SIGNAL'
    | 'CHUNK_BEGIN'
    | 'CHUNK_PIECE'
    | 'CHUNK_END'
    | 'CHUNK_ABORT'
    | 'RESULT_BEGIN'
    | 'RESULT_PIECE'
    | 'RESULT_END'
    | 'HEARTBEAT_READY'
    | 'HEARTBEAT_RESUME'
    | 'HEARTBEAT_PING'
    | 'HEARTBEAT_PONG';

interface RpcMessage {
    type: MsgType;
    reqId?: string;
    id?: string;
    ids?: string[];
    method?: string;
    args?: any[];
    result?: any;
    error?: string;
    abortId?: string;
    // Chunked write: read only after narrowing, since the iframe is untrusted.
    pieces?: unknown;
    layout?: unknown;
    seq?: unknown;
    slot?: unknown;
    items?: unknown;
    stallMs?: unknown;
    // Result pieces (host to iframe only; the host never reads them).
    root?: unknown;
    slots?: unknown;
}

/** The plugin database writes the sandbox may send in pieces: the methods the write turn orders. */
const CHUNK_METHODS: ReadonlySet<string> = new Set(['setDatabase', 'setDatabaseLite']);
const CHUNK_MAX_PIECES = 4096;
const CHUNK_MAX_LAYOUT = 4096;
/** A transfer is dropped after two consecutive quiet intervals of this length. */
const CHUNK_IDLE_MS = 30000;

/** One top-level key of the argument: a value carried in the layout, or an array whose items arrive in pieces. */
interface ChunkLayoutEntry {
    key: string;
    /** Declared item count of a split array; null for a value carried in the layout. */
    split: number | null;
    value: unknown;
}

/** The single open transfer of one plugin iframe. */
interface ChunkTransfer {
    reqId: string;
    method: string;
    layout: ChunkLayoutEntry[];
    /** Items received so far, per layout index; null where the entry is not split. */
    slots: (unknown[] | null)[];
    pieces: number;
    nextSeq: number;
    timer: ReturnType<typeof setInterval>;
    /** Messages from the iframe since the last idle tick. */
    activity: number;
    quietFires: number;
    endChokePoint: () => void;
}

interface RemoteRef {
    __type: 'REMOTE_REF';
    id: string;
}

interface CallbackRef {
    __type: 'CALLBACK_REF';
    id: string;
}

interface AbortSignalRef {
    __type: 'ABORT_SIGNAL_REF';
    abortId: string;
    aborted: boolean;
}


const GUEST_BRIDGE_SCRIPT = `
await (async function() {
    const pendingRequests = new Map();
    const callbackRegistry = new Map();
    const callbackIdByFunction = new WeakMap();
    const proxyRefRegistry = new WeakMap();
    const releaseBuffer = [];
    const flushReleases = () => {
        if (releaseBuffer.length === 0) return;
        const ids = releaseBuffer.splice(0);
        try {
            send({ type: 'RELEASE_INSTANCE', ids: ids });
        } catch (_) {
            // Frame is tearing down; host clears its registry anyway
        }
    };
    const releaseRegistry = new FinalizationRegistry((id) => {
        // Schedule one flush per burst: first push arms the microtask.
        if (releaseBuffer.length === 0) queueMicrotask(flushReleases);
        releaseBuffer.push(id);
    });
    const abortControllers = new Map();

    // Bound before any plugin code runs, so a plugin that replaces these globals cannot redirect the bridge.
    const clone = structuredClone;
    const MC = MessageChannel;
    const doc = document;
    const setIv = setInterval;
    const perfNow = performance.now.bind(performance);
    const defineProp = Object.defineProperty;
    const ownDesc = Object.getOwnPropertyDescriptor;
    const isArr = Array.isArray;

    // Longest gap between two runs of the page's own 1 s timer since the last heartbeat answer. A busy plugin delays this timer,
    // and the host timer too where both share one thread, so the stall is still seen after the host ping missed it.
    // Timing starts at the first ping, so a plugin nobody watches pays nothing.
    let stallMs = 0;
    let stallWatch = false;
    let stallLast = 0;
    // The host saw the page come back from the background: the time it was paused is not a stall. A suspended WebView
    // runs no timer, so the timer below would otherwise report the whole pause as one gap with a later answer.
    function forgetStall() {
        stallMs = 0;
        stallLast = perfNow();
    }
    function watchStall() {
        if (stallWatch) return;
        stallWatch = true;
        stallLast = perfNow();
        setIv(() => {
            const t = perfNow();
            if (doc.visibilityState === 'hidden') { stallLast = t; return; }
            const gap = t - stallLast;
            // The whole gap, not the lateness past the 1 s period: a block that starts mid-period delays this timer by
            // only (block - up to 1 s), so a 3 s block would read as 2 s and never reach the 3 s slow limit. The gap is
            // at least the block, so the report errs high by under one period and never misses a stall of the limit.
            if (gap > 1000 && gap > stallMs) stallMs = gap;
            stallLast = t;
        }, 1000);
    }

    const CHUNK_MIN_ESTIMATE = 2 * 1024 * 1024;
    const CHUNK_PIECE = 1024 * 1024;
    const CHUNK_MAX_PIECES = ${CHUNK_MAX_PIECES};
    const CHUNK_MAX_LAYOUT = ${CHUNK_MAX_LAYOUT};
    const RPC_PAYLOAD_LIMIT = ${RPC_PAYLOAD_LIMIT};

    // Every window message goes through send(). While a chunked write is pumping, later messages are snapshotted into
    // the outbox and posted after it, so the host sees them in program order. The head entry stays in the outbox while
    // it is processed, which keeps calls made from a late-failure handler at the tail.
    const outbox = [];
    let draining = false;
    let preparing = false;
    let turnChannel = null;
    const turnWaiters = [];

    function serializeArg(arg) {
        if (typeof arg === 'function') {
            const existingId = callbackIdByFunction.get(arg);
            if (existingId) {
                return { __type: 'CALLBACK_REF', id: existingId };
            }
            const id = 'cb_' + Math.random().toString(36).substring(2);
            callbackRegistry.set(id, arg);
            callbackIdByFunction.set(arg, id);
            return { __type: 'CALLBACK_REF', id: id };
        }
        if (arg && typeof arg === 'object') {
            const refId = proxyRefRegistry.get(arg);
            if (refId) {
                return { __type: 'REMOTE_REF', id: refId };
            }
            if (arg.constructor === Object) {
                let out = null;
                for (const [key, val] of Object.entries(arg)) {
                    if (val instanceof AbortSignal) {
                        if (!out) out = { ...arg };
                        const abortId = 'abort_' + Math.random().toString(36).substring(2);

                        if (!val.aborted) {
                            val.addEventListener('abort', () => {
                                send({ type: 'ABORT_SIGNAL', abortId });
                            }, { once: true });
                        }

                        out[key] = { __type: 'ABORT_SIGNAL_REF', abortId, aborted: val.aborted };
                    }
                }
                if (out) return out;
            }
        }
        return arg;
    }

    function deserializeResult(val) {
        if (val && typeof val === 'object' && val.__type === 'REMOTE_REF') {
            const proxy = new Proxy({}, {
                get: (target, prop) => {
                    if (prop === 'then') return undefined;
                    if (prop === 'release') {
                        return () => send({ type: 'RELEASE_INSTANCE', id: val.id });
                    }
                    return (...args) => {
                        // Extracted methods must pin their owning proxy:
                        // without this reference the proxy could be
                        // collected (and auto-released) while this
                        // function is still callable.
                        void proxy;
                        return sendRequest('CALL_INSTANCE', {
                            id: val.id,
                            method: prop,
                            args: args
                        });
                    };
                }
            });
            // Store the mapping so we can serialize it back
            proxyRefRegistry.set(proxy, val.id);
            // Held value must be the id string, never the proxy itself:
            // the registry holds it strongly until cleanup fires.
            releaseRegistry.register(proxy, val.id);
            return proxy;
        }
        if (val && typeof val === 'object' && val.__type === 'CALLBACK_STREAMS') {
            //specialType, one of
            // - Response
            // - none
            const specialType = val.__specialType;
            if (specialType === 'Response') {
                return new Response(val.value, val.init);
            }
            return val.value;
        }
        return val;
    }

    function collectTransferables(obj, transferables = []) {
        if (!obj || typeof obj !== 'object') return transferables;

        if (obj instanceof ArrayBuffer ||
            obj instanceof MessagePort ||
            obj instanceof ImageBitmap ||
            (typeof OffscreenCanvas !== 'undefined' && obj instanceof OffscreenCanvas)) {
            transferables.push(obj);
        }
        else if (ArrayBuffer.isView(obj) && obj.buffer instanceof ArrayBuffer) {
            transferables.push(obj.buffer);
        }
        else if (Array.isArray(obj)) {
            obj.forEach(item => collectTransferables(item, transferables));
        }
        else if (obj.constructor === Object) {
            Object.values(obj).forEach(value => collectTransferables(value, transferables));
        }

        return transferables;
    }

    // onAllStreamsFinished runs once, when the last stream of this result has ended, been cancelled or rolled back.
    function replaceStreamsWithPorts(obj, onAllStreamsFinished) {
        const ports = [];
        const cleanups = [];
        let activeStreams = 0;
        if (!obj || typeof obj !== 'object') return { result: obj, ports, cleanups };

        function replace(val) {
            if (!(val instanceof ReadableStream)) return val;

            const ch = new MessageChannel();
            ports.push(ch.port2);
            activeStreams++;

            const reader = val.getReader();
            let credits = 0;
            let reading = false;
            let finished = false;

            function finish() {
                if (finished) return;
                finished = true;
                ch.port1.onmessage = null;
                ch.port1.close();
                activeStreams--;
                if (activeStreams === 0 && onAllStreamsFinished) onAllStreamsFinished();
            }

            cleanups.push(() => {
                reader.cancel().catch(() => {});
                finish();
            });

            async function pump() {
                if (reading || finished) return;
                reading = true;
                try {
                    while (credits > 0 && !finished) {
                        credits--;
                        const { done, value } = await reader.read();
                        if (finished) return;
                        if (done) { ch.port1.postMessage({ done: true }); finish(); return; }
                        ch.port1.postMessage({ done: false, value });
                    }
                } catch (e) {
                    try { ch.port1.postMessage({ done: true, error: e.message }); } catch(_) {}
                    finish();
                } finally {
                    reading = false;
                }
            }

            ch.port1.onmessage = (e) => {
                if (e.data?.cancel) {
                    reader.cancel();
                    finish();
                } else if (e.data?.pull) {
                    credits++;
                    pump();
                }
            };

            return { __type: 'STREAM_PORT', portIndex: ports.length - 1 };
        }

        if (obj instanceof ReadableStream) return { result: replace(obj), ports, cleanups };
        if (obj.constructor === Object) {
            const out = {};
            for (const k of Object.keys(obj)) out[k] = replace(obj[k]);
            return { result: out, ports, cleanups };
        }

        return { result: obj, ports, cleanups };
    }

    function reconstructStreamsFromPorts(obj, ports) {
        if (!obj || typeof obj !== 'object') return obj;

        function reconstruct(val) {
            if (!val || val.__type !== 'STREAM_PORT' || typeof val.portIndex !== 'number') return val;

            const port = ports[val.portIndex];
            if (!port) throw new Error('Stream port at index ' + val.portIndex + ' not received');

            return new ReadableStream({
                start(controller) {
                    port.onmessage = (e) => {
                        if (e.data.done) {
                            if (e.data.error) controller.error(new Error(e.data.error));
                            else controller.close();
                            port.onmessage = null;
                            port.close();
                        } else {
                            controller.enqueue(e.data.value);
                        }
                    };
                },
                pull() {
                    port.postMessage({ pull: true });
                },
                cancel() {
                    port.postMessage({ cancel: true });
                    port.onmessage = null;
                    port.close();
                }
            });
        }

        if (obj.__type === 'STREAM_PORT') return reconstruct(obj);
        if (obj.constructor === Object) {
            const out = {};
            for (const k of Object.keys(obj)) out[k] = reconstruct(obj[k]);
            return out;
        }

        return obj;
    }

    function send(payload, transferables = [], onLateFail) {
        if (outbox.length === 0 && !draining) {
            window.parent.postMessage(payload, '*', transferables);
            return;
        }
        // Cloning here throws the same errors a direct post would, at the same moment; the wrapper keeps the body and
        // the transfer list sharing identity, so transferred ports and buffers still travel in the transfer list.
        const e = clone({ b: payload, t: transferables }, { transfer: transferables });
        outbox.push({ e: e, onLateFail: onLateFail });
    }

    async function drain() {
        draining = true;
        try {
            while (outbox.length > 0) {
                const entry = outbox[0];
                try {
                    if (entry.x) {
                        await pumpTransfer(entry.x);
                    } else {
                        try {
                            window.parent.postMessage(entry.e.b, '*', entry.e.t);
                        } catch (err) {
                            if (entry.onLateFail) entry.onLateFail(err);
                        }
                    }
                } catch (_) {
                    // A failing entry never stops the pump.
                }
                outbox.shift();
            }
        } finally {
            draining = false;
        }
    }

    function turn() {
        return new Promise((resolve) => {
            if (!turnChannel) {
                turnChannel = new MC();
                turnChannel.port1.onmessage = () => {
                    const next = turnWaiters.shift();
                    if (next) next();
                };
            }
            turnWaiters.push(resolve);
            turnChannel.port2.postMessage(0);
        });
    }

    function abandonTransfer(x, err, begun) {
        x.held = null;
        if (begun) {
            try {
                window.parent.postMessage({ type: 'CHUNK_ABORT', reqId: x.reqId }, '*');
            } catch (_) {}
        }
        const req = pendingRequests.get(x.reqId);
        if (req) {
            pendingRequests.delete(x.reqId);
            req.reject(err);
        }
    }

    async function pumpTransfer(x) {
        const reqId = x.reqId;
        const held = x.held;
        try {
            window.parent.postMessage(x.begin, '*');
        } catch (err) {
            abandonTransfer(x, err, false);
            return;
        }
        for (let i = 0; i < held.length; i++) {
            // One piece per task turn keeps the page responsive; a hidden page gets no such turns reliably.
            if (doc.visibilityState !== 'hidden') await turn();
            // The host already refused the transfer (error RESPONSE): stop posting.
            if (!pendingRequests.has(reqId)) {
                x.held = null;
                return;
            }
            try {
                window.parent.postMessage({ type: 'CHUNK_PIECE', reqId: reqId, seq: i, slot: x.slots[i], items: held[i] }, '*');
            } catch (err) {
                abandonTransfer(x, err, true);
                return;
            }
            held[i] = null;
        }
        if (!pendingRequests.has(reqId)) {
            x.held = null;
            return;
        }
        try {
            window.parent.postMessage({ type: 'CHUNK_END', reqId: reqId }, '*');
        } catch (err) {
            abandonTransfer(x, err, true);
        }
        x.held = null;
    }

    // Size estimate of a value, in the units of a length sum; -1 when the value cannot be carried in pieces
    // (functions, symbols, anything that is not a plain object, plain array, Date or RegExp) or is shared with
    // another owner. Each object may belong to one owner only, so identity inside one unit is kept and identity across
    // units never has to be.
    // An object revisited while it is still on the current recursion path is a cycle: the write is left to the
    // single-message path, which treats it as it did before.
    function estimateValue(val, owner, registered) {
        if (!val || typeof val !== 'object') return estimateWalk(val, owner, registered);
        if (walkPath.has(val)) return -1;
        walkPath.add(val);
        const size = estimateWalk(val, owner, registered);
        walkPath.delete(val);
        return size;
    }

    function estimateWalk(val, owner, registered) {
        switch (typeof val) {
            case 'string': return val.length;
            case 'number': return 8;
            case 'bigint': return 8;
            case 'boolean': return 4;
            case 'undefined': return 4;
            case 'object': break;
            default: return -1;
        }
        if (val === null) return 4;
        if (!registered) {
            if (owners.has(val)) return owners.get(val) === owner ? 0 : -1;
            owners.set(val, owner);
        }
        if (val instanceof Date) return 8;
        if (val instanceof RegExp) return 16 + val.source.length;
        let size = 16;
        if (Array.isArray(val)) {
            if (Object.getPrototypeOf(val) !== Array.prototype) return -1;
            for (let i = 0; i < val.length; i++) {
                const s = estimateValue(val[i], owner, false);
                if (s < 0) return -1;
                size += s;
            }
            return size;
        }
        const proto = Object.getPrototypeOf(val);
        if (proto !== Object.prototype && proto !== null) return -1;
        const keys = Object.keys(val);
        for (let i = 0; i < keys.length; i++) {
            const s = estimateValue(val[keys[i]], owner, false);
            if (s < 0) return -1;
            size += keys[i].length + s;
        }
        return size;
    }

    // Ownership of every object reached by the current planWrite walk.
    let owners = new WeakMap();
    let walkPath = new WeakSet();

    // Decides whether a database write travels in pieces. Returns null for everything that must take the
    // single-message path unchanged.
    function planWrite(arg) {
        if (!arg || typeof arg !== 'object') return null;
        const rootProto = Object.getPrototypeOf(arg);
        if (rootProto !== Object.prototype && rootProto !== null) return null;
        const keys = Object.keys(arg);
        if (keys.length > CHUNK_MAX_LAYOUT) return null;
        owners = new WeakMap();
        walkPath = new WeakSet();
        owners.set(arg, 0);
        let nextOwner = 1;
        const entries = [];
        let hasSplit = false;
        for (let k = 0; k < keys.length; k++) {
            const key = keys[k];
            const val = arg[key];
            if (Array.isArray(val)) {
                if (Object.getPrototypeOf(val) !== Array.prototype) return null;
                if (owners.has(val)) return null;
                owners.set(val, nextOwner++);
                const n = val.length;
                if (Object.keys(val).length !== n) return null;
                const elems = [];
                for (let i = 0; i < n; i++) {
                    if (!(i in val)) return null;
                    elems.push(val[i]);
                }
                entries.push({ key: key, elems: elems, value: undefined, owner: -1, ids: [], sizes: [] });
                hasSplit = true;
            } else {
                let owner = -1;
                if (val && typeof val === 'object') {
                    if (owners.has(val)) return null;
                    owner = nextOwner++;
                    owners.set(val, owner);
                }
                entries.push({ key: key, elems: null, value: val, owner: owner, ids: null, sizes: null });
            }
        }
        if (!hasSplit) return null;

        let total = 0;
        for (let k = 0; k < entries.length; k++) {
            const en = entries[k];
            if (en.elems) continue;
            const s = estimateValue(en.value, en.owner, true);
            if (s < 0) return null;
            total += en.key.length + s;
            if (total > CHUNK_PIECE) return null;
        }
        for (let k = 0; k < entries.length; k++) {
            const en = entries[k];
            if (!en.elems) continue;
            for (let i = 0; i < en.elems.length; i++) {
                const el = en.elems[i];
                if (el && typeof el === 'object') {
                    if (owners.has(el)) return null;
                    const id = nextOwner++;
                    owners.set(el, id);
                    en.ids.push(id);
                } else {
                    en.ids.push(-1);
                }
            }
        }
        for (let k = 0; k < entries.length; k++) {
            const en = entries[k];
            if (!en.elems) continue;
            total += en.key.length;
            for (let i = 0; i < en.elems.length; i++) {
                const s = estimateValue(en.elems[i], en.ids[i], true);
                if (s < 0) return null;
                en.sizes.push(s);
                total += s;
            }
        }
        if (total < CHUNK_MIN_ESTIMATE) return null;

        const groups = [];
        for (let k = 0; k < entries.length; k++) {
            const en = entries[k];
            if (!en.elems || en.elems.length === 0) continue;
            let from = 0;
            let acc = 0;
            for (let i = 0; i < en.elems.length; i++) {
                const s = en.sizes[i];
                if (i > from && acc + s > CHUNK_PIECE) {
                    groups.push({ slot: k, from: from, to: i });
                    from = i;
                    acc = 0;
                }
                acc += s;
            }
            groups.push({ slot: k, from: from, to: en.elems.length });
        }
        if (groups.length === 0 || groups.length > CHUNK_MAX_PIECES) return null;
        return { entries: entries, groups: groups };
    }

    // Takes the call-time snapshot of an eligible write: every piece is cloned now, so later edits by the plugin never
    // reach the host. Returns the outbox entry, or null when the write takes the single-message path.
    function prepareWrite(reqId, method, arg) {
        let plan;
        try {
            plan = planWrite(arg);
        } catch (e) {
            if (e instanceof RangeError) return null;
            throw e;
        }
        if (!plan) return null;
        const layout = [];
        for (let k = 0; k < plan.entries.length; k++) {
            const en = plan.entries[k];
            layout.push(en.elems ? { key: en.key, split: en.elems.length } : { key: en.key, value: clone(en.value) });
        }
        const held = [];
        const slots = [];
        for (let g = 0; g < plan.groups.length; g++) {
            const group = plan.groups[g];
            held.push(clone(plan.entries[group.slot].elems.slice(group.from, group.to)));
            slots.push(group.slot);
        }
        return {
            x: {
                reqId: reqId,
                begin: { type: 'CHUNK_BEGIN', reqId: reqId, method: method, pieces: held.length, layout: layout },
                held: held,
                slots: slots
            }
        };
    }

    // Same units and rules as the host's estimatePayloadBytes; the walk stops once the limit is passed.
    function payloadSize(value, limit) {
        const seen = new WeakSet();
        const stack = [value];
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
            if (val instanceof ArrayBuffer || ArrayBuffer.isView(val)) continue;
            size += 16;
            if (Array.isArray(val)) {
                for (let i = 0; i < val.length; i++) stack.push(val[i]);
            } else if (val instanceof Map) {
                for (const [k, v] of val) { stack.push(k); stack.push(v); }
            } else if (val instanceof Set) {
                for (const v of val) stack.push(v);
            } else {
                const keys = Object.keys(val);
                for (let i = 0; i < keys.length; i++) {
                    size += keys[i].length;
                    stack.push(val[keys[i]]);
                }
            }
        }
        return size;
    }

    function sendRequest(type, payload) {
        return new Promise((resolve, reject) => {
            if (payload.args && payload.method !== 'setDatabase' && payload.method !== 'setDatabaseLite'
                && payloadSize(payload.args, RPC_PAYLOAD_LIMIT) > RPC_PAYLOAD_LIMIT) {
                reject(new Error('The data passed to ' + payload.method + ' is larger than a plugin may send in one call (' + Math.floor(RPC_PAYLOAD_LIMIT / 1048576) + ' MiB).'));
                return;
            }
            const reqId = Math.random().toString(36).substring(7);
            pendingRequests.set(reqId, { resolve, reject });


            const rawArgs = payload.args;
            if (payload.args) {
                payload.args = payload.args.map(serializeArg);
            }

            // Only a write whose single argument went through serializeArg unchanged can travel in pieces, and never
            // while another write is being prepared: calls made by getters during the walk follow send().
            if (!preparing && type === 'CALL_ROOT' && (payload.method === 'setDatabase' || payload.method === 'setDatabaseLite')
                && rawArgs && rawArgs.length === 1 && payload.args[0] === rawArgs[0]) {
                let entry;
                preparing = true;
                try {
                    entry = prepareWrite(reqId, payload.method, payload.args[0]);
                } catch (e) {
                    pendingRequests.delete(reqId);
                    throw e;
                } finally {
                    preparing = false;
                }
                if (entry) {
                    outbox.push(entry);
                    if (!draining) void drain();
                    return;
                }
            }

            const message = { type: type, reqId: reqId, ...payload };
            const transferables = collectTransferables(message);
            send(message, transferables, (err) => {
                pendingRequests.delete(reqId);
                reject(err);
            });
        });
    }

    // A large host result arrives as RESULT_BEGIN (the root with its big arrays emptied, and the path and item count of
    // each), RESULT_PIECEs (the items of one array, in order) and RESULT_END. Nothing resolves before every check holds.
    const resultTransfers = new Map();

    function isCount(n, min) {
        return typeof n === 'number' && n % 1 === 0 && n >= min && n <= 4294967295;
    }

    function validSlots(slots, pieces) {
        if (!isArr(slots) || slots.length > pieces) return false;
        for (let i = 0; i < slots.length; i++) {
            const slot = slots[i];
            if (!slot || typeof slot !== 'object' || !isCount(slot.count, 1)) return false;
            const path = slot.path;
            if (!isArr(path) || path.length === 0) return false;
            for (let j = 0; j < path.length; j++) {
                if (typeof path[j] !== 'string' && !isCount(path[j], 0)) return false;
            }
        }
        return true;
    }

    // The empty array a slot path names, or null. Every step must be an own data property, and an index step needs an array.
    function resolveSlot(root, path) {
        let cur = root;
        for (let i = 0; i < path.length; i++) {
            if (!cur || typeof cur !== 'object') return null;
            const step = path[i];
            if ((typeof step === 'number') !== isArr(cur)) return null;
            const d = ownDesc(cur, step);
            if (!d || !('value' in d)) return null;
            cur = d.value;
        }
        return isArr(cur) && cur.length === 0 ? cur : null;
    }

    function failResult(reqId) {
        resultTransfers.delete(reqId);
        const req = pendingRequests.get(reqId);
        if (req) {
            pendingRequests.delete(reqId);
            req.reject(new Error('Malformed result transfer'));
        }
    }

    function onResultMessage(data) {
        const reqId = data.reqId;
        if (data.type === 'RESULT_BEGIN') {
            if (!pendingRequests.has(reqId)) return;
            const root = data.root;
            const pieces = data.pieces;
            if (resultTransfers.has(reqId) || !isCount(pieces, 1) || !root || typeof root !== 'object' || isArr(root)
                || !validSlots(data.slots, pieces)) {
                failResult(reqId);
                return;
            }
            resultTransfers.set(reqId, { root: root, slots: data.slots, arrays: [], pieces: pieces, nextSeq: 0 });
            return;
        }
        const transfer = resultTransfers.get(reqId);
        if (!transfer) return;
        // A transfer never outlives its request: the request may have been rejected or abandoned meanwhile.
        if (!pendingRequests.has(reqId)) {
            resultTransfers.delete(reqId);
            return;
        }
        if (data.type === 'RESULT_PIECE') {
            const slot = data.slot;
            const items = data.items;
            if (data.seq !== transfer.nextSeq || transfer.nextSeq >= transfer.pieces || !isCount(slot, 0)
                || slot >= transfer.slots.length || !isArr(items)) {
                failResult(reqId);
                return;
            }
            let arr = transfer.arrays[slot];
            if (!arr) {
                arr = resolveSlot(transfer.root, transfer.slots[slot].path);
                if (!arr) {
                    failResult(reqId);
                    return;
                }
                transfer.arrays[slot] = arr;
            }
            const n = items.length;
            if (arr.length + n > transfer.slots[slot].count) {
                failResult(reqId);
                return;
            }
            // The descriptor of an index of a cloned array: writable, enumerable and configurable.
            for (let i = 0; i < n; i++) {
                defineProp(arr, arr.length, { value: items[i], writable: true, enumerable: true, configurable: true });
            }
            transfer.nextSeq += 1;
            return;
        }
        if (transfer.nextSeq !== transfer.pieces) {
            failResult(reqId);
            return;
        }
        for (let i = 0; i < transfer.slots.length; i++) {
            const arr = transfer.arrays[i];
            if (!arr || arr.length !== transfer.slots[i].count) {
                failResult(reqId);
                return;
            }
        }
        const req = pendingRequests.get(reqId);
        resultTransfers.delete(reqId);
        try {
            req.resolve(deserializeResult(reconstructStreamsFromPorts(transfer.root, [])));
        } catch (e) {
            req.reject(e);
        }
        pendingRequests.delete(reqId);
    }

    window.addEventListener('message', async (event) => {
        if (event.source !== window.parent) return;

        const data = event.data;
        if (!data) return;


        if ((data.type === 'RESULT_BEGIN' || data.type === 'RESULT_PIECE' || data.type === 'RESULT_END') && data.reqId) {
            onResultMessage(data);
        }

        else if (data.type === 'RESPONSE' && data.reqId) {
            // A host error in the middle of a transfer wins and leaves nothing behind.
            resultTransfers.delete(data.reqId);
            const req = pendingRequests.get(data.reqId);
            if (req) {
                if (data.error) req.reject(new Error(data.error));
                else {
                    try {
                        req.resolve(deserializeResult(reconstructStreamsFromPorts(data.result, event.ports)));
                    } catch (e) {
                        req.reject(e);
                    }
                }
                pendingRequests.delete(data.reqId);
            }
        }

        else if (data.type === 'HEARTBEAT_PING') {
            // Answered at once and outside send(): the host times how long the page takes to reach this point.
            watchStall();
            const reported = stallMs;
            stallMs = 0;
            window.parent.postMessage({ type: 'HEARTBEAT_PONG', seq: data.seq, stallMs: reported }, '*');
        }

        else if (data.type === 'HEARTBEAT_RESUME') {
            if (stallWatch) forgetStall();
        }

        else if (data.type === 'EXECUTE_CODE' && data.reqId) {
            const response = { type: 'EXEC_RESULT', reqId: data.reqId };
            try {
                const result = await eval('(async () => {' + data.code + '})()');
                response.result = result;
            } catch (e) {
                response.error = e.message || String(e);
            }
            send(response);
        }

        else if (data.type === 'ABORT_SIGNAL' && data.abortId) {
            const controller = abortControllers.get(data.abortId);
            if (controller) {
                controller.abort();
                abortControllers.delete(data.abortId);
            }
        }

        else if (data.type === 'INVOKE_CALLBACK' && data.id) {
            const fn = callbackRegistry.get(data.id);
            const response = { type: 'CALLBACK_RETURN', reqId: data.reqId };
            const usedAbortIds = [];
            let transferables = [];
            let streamCleanups = [];

            const releaseAbortControllers = () => {
                for (const id of usedAbortIds) {
                    abortControllers.delete(id);
                }
            };

            const rollbackStreams = () => {
                for (const cleanup of streamCleanups) {
                    try { cleanup(); } catch(_) {}
                }
                streamCleanups = [];
            };

            try {
                if (!fn) throw new Error("Callback not found or released");
                const deserializedArgs = (data.args || []).map(function(a) {
                    if (a && typeof a === 'object' && a.__type === 'ABORT_SIGNAL_REF') {
                        const controller = new AbortController();
                        abortControllers.set(a.abortId, controller);
                        usedAbortIds.push(a.abortId);
                        if (a.aborted) { controller.abort(); }
                        return controller.signal;
                    }
                    return deserializeResult(a);
                });
                const result = await fn(...deserializedArgs);
                response.result = result;
                const { result: streamResult, ports: streamPorts, cleanups } = replaceStreamsWithPorts(response.result, releaseAbortControllers);
                response.result = streamResult;
                streamCleanups = cleanups;
                transferables = collectTransferables(response, streamPorts);
            } catch (e) {
                rollbackStreams();
                delete response.result;
                response.error = (e && e.message) || String(e || "Guest callback error");
            }
            // A returned stream keeps the callback's abort controllers until it finishes; without one they go now.
            if (streamCleanups.length === 0) releaseAbortControllers();
            // A post that fails after queueing reports through the same handler, at the tail of the outbox.
            const failReturn = (e) => {
                rollbackStreams();
                releaseAbortControllers();
                try {
                    send({
                        type: 'CALLBACK_RETURN',
                        reqId: data.reqId,
                        error: 'Failed to post message to parent: ' + ((e && e.message) || String(e || "Unknown error"))
                    });
                } catch(_) {}
            };
            try {
                send(response, transferables, failReturn);
            } catch (e) {
                failReturn(e);
            }
        }
    });





    const propertyCache = new Map();

    window.risuai = new Proxy({}, {
        get: (target, prop) => {
            if (propertyCache.has(prop)) {
                return propertyCache.get(prop);
            }
            return (...args) => sendRequest('CALL_ROOT', { method: prop, args: args });
        }
    });
    window.Risuai = window.risuai;

    try {
        // Initialize cached properties
        const propsToInit = await window.risuai._getPropertiesForInitialization();
        console.log('Initializing risuai properties:', JSON.stringify(propsToInit.list));
        for (let i = 0; i < propsToInit.list.length; i++) {
            const key = propsToInit.list[i];
            const value = propsToInit[key];
            propertyCache.set(key, value);
        }

        // Initialize aliases
        const aliases = await window.risuai._getAliases();
        const aliasKeys = Object.keys(aliases);
        for (let i = 0; i < aliasKeys.length; i++) {
            const aliasKey = aliasKeys[i];
            const childrens = Object.keys(aliases[aliasKey]);
            const aliasObj = {};
            for (let j = 0; j < childrens.length; j++) {
                const childKey = childrens[j];
                aliasObj[childKey] = risuai[aliases[aliasKey][childKey]];
            }
            propertyCache.set(aliasKey, aliasObj);
        }

        // Initialize helper functions defined in the guest

        propertyCache.set('unwarpSafeArray', async (safeArray) => {
            const length = await safeArray.length();
            const result = [];
            for (let i = 0; i < length; i++) {
                const item = await safeArray.at(i);
                result.push(item);
            }
            return result;
        });
    } catch (e) {
        console.error('Failed to initialize risuai properties:', e);
    }

    window.initOldApiGlobal = () => {
        const keys = risuai._getOldKeys()
        for(const key of keys){
            window[key] = risuai[key];
        }
    }

    window.parent.postMessage({ type: 'HEARTBEAT_READY' }, '*');

    Object.freeze(window.postMessage);
})();
`;

/** A private-copy result below this estimate, in `estimatePayloadBytes` units, travels as one RESPONSE. */
const RESULT_MIN_ESTIMATE = 2 * 1024 * 1024;
/** What one piece carries at most, in the same units, unless it is a single item. */
const RESULT_PIECE = 1024 * 1024;
/** How many containers below the root an oversize item is opened: character, then chat. */
const RESULT_MAX_DEPTH = 2;

type ResultRefusal = 'transfer' | 'small' | 'onePiece' | 'shape' | 'shared' | 'error';
type ResultPathStep = string | number;

/**
 * One array of a container whose items travel in pieces. `items` is a copy of the original array, and the plan keeps no
 * other reference to it or to its items, so once a posted item is dropped from `items` nothing on the host holds it.
 */
interface ResultSlotPlan {
    key: string;
    items: unknown[];
    /** `estimatePayloadBytes` size of each item. */
    sizes: number[];
    /** Per item: the plan of an item that is opened into its own shell and slots, else null. */
    inner: (ResultContainerPlan | null)[];
}

interface ResultContainerPlan {
    /** Own keys in order; a slot key has no value here, it travels as an empty array in the shell. */
    entries: { key: string, value: unknown, slot: boolean }[];
    /** Size of the shell as posted: every slot emptied. */
    shellSize: number;
    /** Size of the container with every slot filled. */
    totalSize: number;
    /** The non-empty slots, in key order. */
    slots: ResultSlotPlan[];
}

interface ResultPlanStats {
    opened: number;
    innerRefused: number;
}

interface ResultSlotDecl {
    path: ResultPathStep[];
    count: number;
}

interface ResultPieceDesc {
    slot: number;
    source: ResultSlotPlan;
    from: number;
    to: number;
}

interface ResultSplit {
    root: ResultContainerPlan;
    slots: ResultSlotDecl[];
    pieces: (ResultPieceDesc | null)[];
    stats: ResultPlanStats;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

/**
 * One walk over a container of a private-copy result: which of its arrays can travel in pieces, and whether anything
 * would be lost if they did. Every object belongs to exactly one owner for the whole walk, which is what lets each
 * owner's data travel in its own structured clone without losing identity: the container, each slot array and each slot
 * item own themselves, and everything else belongs to the item it is reached from, or to the layout. Registering an
 * object that already has an owner, or reaching one that has another owner, refuses the container, whatever the key order.
 * Sizes are in `estimatePayloadBytes` units.
 */
function planResultContainer(container: Record<string, unknown>, level: number, stats: ResultPlanStats): ResultContainerPlan | 'shape' | 'shared' | 'error' {
    const owners = new Map<object, number>();
    const LAYOUT = 1;
    let nextOwner = 2;
    const failure: { reason: 'shape' | 'shared' | null } = { reason: null };
    owners.set(container, 0);

    const refuse = (reason: 'shape' | 'shared'): number => {
        failure.reason = reason;
        return -1;
    };

    // Size of `value` with every object it reaches owned by `owner`, or -1 after a refusal. A `registered` value has its
    // owner already. Only plain objects and arrays, Dates and RegExps are accepted: anything else may hold live state.
    const walk = (value: unknown, owner: number, registered: boolean): number => {
        const stack: unknown[] = [value];
        let first = registered;
        let size = 0;
        while (stack.length > 0) {
            const val = stack.pop();
            const skipCheck = first;
            first = false;
            switch (typeof val) {
                case 'string': size += val.length; continue;
                case 'number': case 'bigint': size += 8; continue;
                case 'boolean': case 'undefined': size += 4; continue;
                case 'object': break;
                default: return refuse('shape');
            }
            if (val === null) { size += 4; continue; }
            if (!skipCheck) {
                const held = owners.get(val);
                if (held !== undefined) {
                    if (held === owner) continue;
                    return refuse('shared');
                }
                owners.set(val, owner);
            }
            size += 16;
            if (val instanceof Date || val instanceof RegExp) continue;
            if (Array.isArray(val)) {
                if (Object.getPrototypeOf(val) !== Array.prototype) return refuse('shape');
                for (let i = 0; i < val.length; i++) stack.push(val[i]);
                continue;
            }
            const proto = Object.getPrototypeOf(val);
            if (proto !== Object.prototype && proto !== null) return refuse('shape');
            for (const key of Object.keys(val)) {
                size += key.length;
                stack.push((val as Record<string, unknown>)[key]);
            }
        }
        return size;
    };

    try {
        const entries: ResultContainerPlan['entries'] = [];
        const slots: ResultSlotPlan[] = [];
        let shellSize = 16;
        let totalSize = 16;
        for (const key of Object.keys(container)) {
            const val = container[key];
            if (!Array.isArray(val)) {
                const size = walk(val, LAYOUT, false);
                if (size < 0) return failure.reason ?? 'shape';
                entries.push({ key, value: val, slot: false });
                shellSize += key.length + size;
                totalSize += key.length + size;
                continue;
            }
            // A slot array must be a dense plain array without extra keys, or the slices would not rebuild it.
            if (Object.getPrototypeOf(val) !== Array.prototype) return 'shape';
            if (Object.keys(val).length !== val.length) return 'shape';
            for (let i = 0; i < val.length; i++) {
                if (!(i in val)) return 'shape';
            }
            if (owners.has(val)) return 'shared';
            owners.set(val, nextOwner++);
            entries.push({ key, value: undefined, slot: true });
            shellSize += key.length + 16;
            totalSize += key.length + 16;
            if (val.length === 0) continue;
            const items: unknown[] = [];
            const sizes: number[] = [];
            for (let i = 0; i < val.length; i++) {
                const item: unknown = val[i];
                let size: number;
                if (typeof item === 'object' && item !== null) {
                    if (owners.has(item)) return 'shared';
                    const owner = nextOwner++;
                    owners.set(item, owner);
                    size = walk(item, owner, true);
                } else {
                    size = walk(item, LAYOUT, false);
                }
                if (size < 0) return failure.reason ?? 'shape';
                items.push(item);
                sizes.push(size);
                totalSize += size;
            }
            slots.push({ key, items, sizes, inner: items.map(() => null) });
        }

        // Opening comes after the walk above has refused nothing, so the subtree of an item belongs to that item alone and
        // its own plan can use a fresh owner map. A root too small to split is not worth the second walk.
        if (level < RESULT_MAX_DEPTH && (level > 0 || totalSize >= RESULT_MIN_ESTIMATE)) {
            for (const slot of slots) {
                for (let i = 0; i < slot.items.length; i++) {
                    const item = slot.items[i];
                    if (slot.sizes[i] <= RESULT_PIECE || !isPlainRecord(item)) continue;
                    const inner = planResultContainer(item, level + 1, stats);
                    if (typeof inner === 'string') {
                        stats.innerRefused += 1;
                    } else if (inner.slots.length > 0) {
                        slot.inner[i] = inner;
                        stats.opened += 1;
                    }
                }
            }
        }
        return { entries, shellSize, totalSize, slots };
    } catch {
        return 'error';
    }
}

/** Lays the slots out in posting order: a group of items, then the groups of the items it opened, then the next group. */
function layoutResultPieces(plan: ResultContainerPlan, prefix: ResultPathStep[], slots: ResultSlotDecl[], pieces: ResultPieceDesc[]): void {
    for (const source of plan.slots) {
        const index = slots.length;
        const path = [...prefix, source.key];
        slots.push({ path, count: source.items.length });
        let from = 0;
        let acc = 0;
        const closeGroup = (to: number) => {
            pieces.push({ slot: index, source, from, to });
            for (let i = from; i < to; i++) {
                const inner = source.inner[i];
                if (inner) layoutResultPieces(inner, [...path, i], slots, pieces);
            }
        };
        for (let i = 0; i < source.items.length; i++) {
            const weight = source.inner[i]?.shellSize ?? source.sizes[i];
            if (i > from && acc + weight > RESULT_PIECE) {
                closeGroup(i);
                from = i;
                acc = 0;
            }
            acc += weight;
        }
        closeGroup(source.items.length);
    }
}

/** A fresh object with the own keys of the container in order, and every slot emptied; defineProperty keeps an own "__proto__". */
function buildResultShell(plan: ResultContainerPlan): Record<string, unknown> {
    const shell: Record<string, unknown> = {};
    for (const entry of plan.entries) {
        Object.defineProperty(shell, entry.key, {
            value: entry.slot ? [] : entry.value,
            writable: true,
            enumerable: true,
            configurable: true,
        });
    }
    return shell;
}

/**
 * The items of one piece, with the shell of each opened item in its place. What was taken is dropped from the plan, so
 * once the piece is posted the host holds none of it, provided the caller holds no other reference to the result.
 */
function takeResultItems(piece: ResultPieceDesc): unknown[] {
    const { source, from, to } = piece;
    const items = source.items.slice(from, to);
    for (let i = from; i < to; i++) {
        const inner = source.inner[i];
        if (inner) items[i - from] = buildResultShell(inner);
        source.items[i] = undefined;
        source.inner[i] = null;
    }
    return items;
}

/** The plan of a private-copy result that may travel in pieces, or the reason it must not. */
function planResultPieces(result: Record<string, unknown>): ResultSplit | Exclude<ResultRefusal, 'transfer'> {
    const stats: ResultPlanStats = { opened: 0, innerRefused: 0 };
    const root = planResultContainer(result, 0, stats);
    if (typeof root === 'string') return root;
    if (root.totalSize < RESULT_MIN_ESTIMATE) return 'small';
    const slots: ResultSlotDecl[] = [];
    const pieces: ResultPieceDesc[] = [];
    layoutResultPieces(root, [], slots, pieces);
    if (pieces.length < 2) return 'onePiece';
    return { root, slots, pieces, stats };
}

export class SandboxHost {
    private iframe: HTMLIFrameElement;
    private apiFactory: any;
    private nonce = v4();
    private csp = `connect-src 'none'; script-src 'nonce-${this.nonce}' 'wasm-unsafe-eval'; frame-src 'none'; object-src 'none'; style-src * 'unsafe-inline'; default-src 'none'; img-src * data: blob:; font-src * data: blob:; media-src * data: blob:; base-uri 'none';`;

    private instanceRegistry = new Map<string, any>();
    private refIdCounter = 0;
    private abortControllers = new Map<string, AbortController>();
    private messageHandlerRef: ((event: MessageEvent) => void) | null = null;
    private callbackWrapperCache = new Map<string, Function>();

    private pendingCallbacks = new Map<string, { resolve: Function, reject: Function, settleStopped: () => void }>();

    /** Every callback wrapper this host made. `terminate` keeps it, so a registration can be traced to its host. */
    private ownWrappers = new WeakSet<Function>();
    private terminated = false;

    // Teardown hooks for streams bridged over MessagePort. MessagePort has no
    // 'close' event in stable browsers, so without these the other side of an
    // active stream would wait forever once the iframe is gone.
    private activeStreamCleanups = new Set<() => void>();

    private callGate: CallGate | undefined;

    private chunkTransfer: ChunkTransfer | null = null;

    /** Result transfers in flight; `terminate` marks each cancelled so its pump stops before the next post. */
    private resultTransfers = new Set<{ cancelled: boolean }>();

    private onHealth: ((event: HeartbeatEvent) => void) | undefined;
    private isHealthOn: (() => boolean) | undefined;
    private heartbeat: Heartbeat | null = null;
    private removeResumeListeners: (() => void) | null = null;

    /**
     * `onHealth` hears when the plugin page answers its heartbeat late or not at all; it never stops the plugin.
     * `isHealthOn` is read while the plugin runs; while it returns false no heartbeat is sent or reported.
     */
    constructor(apiFactory: any, callGate?: CallGate, onHealth?: (event: HeartbeatEvent) => void, isHealthOn?: () => boolean) {
        this.apiFactory = apiFactory;
        this.callGate = callGate;
        this.onHealth = onHealth;
        this.isHealthOn = isHealthOn;
    }

    /** True for a callback this host made, also after `terminate`. */
    public ownsCallback(callback: Function): boolean {
        return this.ownWrappers.has(callback);
    }

    public executeInIframe(code: string): Promise<any> {
        return new Promise((resolve, reject) => {
            const reqId = 'exec_' + Math.random().toString(36).substring(2);

            const handler = (event: MessageEvent) => {
                if (event.source !== this.iframe.contentWindow) return;
                const data = event.data;

                if (data.type === 'EXEC_RESULT' && data.reqId === reqId) {
                    window.removeEventListener('message', handler);
                    if (data.error) {
                        reject(new Error(data.error));
                    } else {
                        resolve(data.result);
                    }
                }
            };

            window.addEventListener('message', handler);

            this.iframe.contentWindow?.postMessage({
                type: 'EXECUTE_CODE',
                reqId,
                code
            }, '*');
        });
    }

    private collectTransferables(obj: any, transferables: Transferable[] = []): Transferable[] {
        if (!obj || typeof obj !== 'object') return transferables;

        if (obj instanceof ArrayBuffer ||
            obj instanceof MessagePort ||
            obj instanceof ImageBitmap ||
            obj instanceof WritableStream ||
            obj instanceof TransformStream ||
            (typeof OffscreenCanvas !== 'undefined' && obj instanceof OffscreenCanvas)) {
            transferables.push(obj);
        }
        else if (ArrayBuffer.isView(obj) && obj.buffer instanceof ArrayBuffer) {
            transferables.push(obj.buffer);
        }
        else if (Array.isArray(obj)) {
            obj.forEach(item => this.collectTransferables(item, transferables));
        }
        else if (obj.constructor === Object) {
            Object.values(obj).forEach(value => this.collectTransferables(value, transferables));
        }

        return transferables;
    }


    private serialize(val: any): any {
        if (
            val &&
            (typeof val === 'object' || typeof val === 'function') &&
            val.__classType === 'REMOTE_REQUIRED'
        ) {
            if (val === null) return null;
            if (Array.isArray(val)) return val;


            const id = 'ref_' + (++this.refIdCounter);
            this.instanceRegistry.set(id, val);
            return { __type: 'REMOTE_REF', id } as RemoteRef;
        }

        if(val instanceof Response) {
            return {
                __type: 'CALLBACK_STREAMS',
                __specialType: 'Response',
                value: val.body,
                init: {
                    status: val.status,
                    statusText: val.statusText,
                    headers: Array.from(val.headers.entries())
                }
            };
        }

        if(
            val instanceof WritableStream
            || val instanceof TransformStream
        ) {
            return {
                __type: 'CALLBACK_STREAMS',
                __specialType: 'none',
                value: val
            };
        }
        return val;
    }


    private deserializeArgs(args: any[], usedAbortIds?: string[]) {
        return args.map(arg => {
            if (arg && arg.__type === 'CALLBACK_REF') {
                const cbRef = arg as CallbackRef;

                const cached = this.callbackWrapperCache.get(cbRef.id);
                if (cached) return cached;

                const wrapper = async (...innerArgs: any[]) => {
                    return new Promise((resolve, reject) => {
                        // A stopped host never answers, so its callbacks are answered here and nothing is posted.
                        const settleStopped = () => {
                            try {
                                resolve(stoppedAnswer(wrapper, innerArgs));
                            } catch (error) {
                                reject(error);
                            }
                        };
                        if (this.terminated) {
                            settleStopped();
                            return;
                        }
                        const reqId = 'cb_req_' + Math.random().toString(36).substring(2);
                        this.pendingCallbacks.set(reqId, { resolve, reject, settleStopped });

                        // AbortSignal cannot be structured-cloned for postMessage.
                        // Convert to a serializable ref and forward abort events
                        // via a separate ABORT_SIGNAL message.
                        const sanitizedArgs = innerArgs.map(arg => {
                            if (arg instanceof AbortSignal) {
                                const abortId = 'abort_' + Math.random().toString(36).substring(2);
                                const ref: AbortSignalRef = {
                                    __type: 'ABORT_SIGNAL_REF',
                                    abortId,
                                    aborted: arg.aborted
                                };
                                if (!arg.aborted) {
                                    arg.addEventListener('abort', () => {
                                        try {
                                            this.iframe.contentWindow?.postMessage({
                                                type: 'ABORT_SIGNAL',
                                                abortId
                                            } as RpcMessage, '*');
                                        } catch (_) { /* iframe already removed */ }
                                    }, { once: true });
                                }
                                return ref;
                            }
                            return this.serialize(arg);
                        });

                        const message = {
                            type: 'INVOKE_CALLBACK',
                            id: cbRef.id,
                            reqId,
                            args: sanitizedArgs
                        };
                        const transferables = this.collectTransferables(message);
                        this.iframe.contentWindow?.postMessage(message, '*', transferables);
                    });
                };
                this.callbackWrapperCache.set(cbRef.id, wrapper);
                this.ownWrappers.add(wrapper);
                return wrapper;
            }
            if (arg && arg.__type === 'REMOTE_REF') {
                const remoteRef = arg as RemoteRef;
                const instance = this.instanceRegistry.get(remoteRef.id);
                if (instance) {
                    return instance;
                }
                throw new Error("Instance not found or released");
            }
            if (arg && typeof arg === 'object' && arg.constructor === Object) {
                let out: any = null;
                for (const [key, val] of Object.entries<any>(arg)) {
                    if (val && val.__type === 'ABORT_SIGNAL_REF') {
                        if (!out) out = { ...arg };
                        const abortRef = val as AbortSignalRef, controller = new AbortController();

                        if (abortRef.aborted) controller.abort();
                        else this.abortControllers.set(abortRef.abortId, controller);

                        usedAbortIds?.push(abortRef.abortId);
                        out[key] = controller.signal;
                    }
                }
                if (out) return out;
            }
            return arg;
        });
    }

    /** `onAllStreamsFinished` runs once, when the last stream of this result has ended, been cancelled or rolled back. */
    private replaceStreamsWithPorts(obj: any, onAllStreamsFinished?: () => void): { result: any, ports: MessagePort[], cleanups: (() => void)[] } {
        const ports: MessagePort[] = [];
        const cleanups: (() => void)[] = [];
        let activeStreams = 0;
        if (!obj || typeof obj !== 'object') return { result: obj, ports, cleanups };

        const replace = (val: any): any => {
            if (!(val instanceof ReadableStream)) return val;

            const ch = new MessageChannel();
            ports.push(ch.port2);
            activeStreams++;

            const reader = val.getReader();
            let credits = 0;
            let reading = false;
            let finished = false;

            const finish = () => {
                if (finished) return;
                finished = true;
                ch.port1.onmessage = null;
                ch.port1.close();
                this.activeStreamCleanups.delete(cleanup);
                activeStreams--;
                if (activeStreams === 0) onAllStreamsFinished?.();
            };

            const cleanup = () => {
                reader.cancel().catch(() => {});
                finish();
            };
            this.activeStreamCleanups.add(cleanup);
            cleanups.push(cleanup);

            const pump = async () => {
                if (reading || finished) return;
                reading = true;
                try {
                    while (credits > 0 && !finished) {
                        credits--;
                        const { done, value } = await reader.read();
                        if (finished) return;
                        if (done) { ch.port1.postMessage({ done: true }); finish(); return; }
                        ch.port1.postMessage({ done: false, value });
                    }
                } catch (e: any) {
                    try { ch.port1.postMessage({ done: true, error: e.message }); } catch(_) {}
                    finish();
                } finally {
                    reading = false;
                }
            };

            ch.port1.onmessage = (e: MessageEvent) => {
                if (e.data?.cancel) {
                    reader.cancel();
                    finish();
                } else if (e.data?.pull) {
                    credits++;
                    pump();
                }
            };

            return { __type: 'STREAM_PORT', portIndex: ports.length - 1 };
        };

        if (obj instanceof ReadableStream) return { result: replace(obj), ports, cleanups };
        if (obj.constructor === Object) {
            const out: any = {};
            for (const k of Object.keys(obj)) out[k] = replace(obj[k]);
            return { result: out, ports, cleanups };
        }

        return { result: obj, ports, cleanups };
    }

    private reconstructStreamsFromPorts(obj: any, ports: readonly MessagePort[]): any {
        if (!obj || typeof obj !== 'object') return obj;

        const reconstruct = (val: any): any => {
            if (val?.__type !== 'STREAM_PORT' || typeof val.portIndex !== 'number') return val;

            const port = ports[val.portIndex];
            if (!port) throw new Error(`Stream port at index ${val.portIndex} not received`);

            const cleanups = this.activeStreamCleanups;
            let cleanup: (() => void) | null = null;
            const unregister = () => {
                if (cleanup) {
                    cleanups.delete(cleanup);
                    cleanup = null;
                }
            };

            return new ReadableStream({
                start(controller) {
                    port.onmessage = (e: MessageEvent) => {
                        if (e.data.done) {
                            if (e.data.error) controller.error(new Error(e.data.error));
                            else controller.close();
                            port.onmessage = null;
                            port.close();
                            unregister();
                        } else {
                            controller.enqueue(e.data.value);
                        }
                    };
                    cleanup = () => {
                        controller.error(new Error('Sandbox terminated'));
                        port.onmessage = null;
                        port.close();
                    };
                    cleanups.add(cleanup);
                },
                pull() {
                    port.postMessage({ pull: true });
                },
                cancel() {
                    port.postMessage({ cancel: true });
                    port.onmessage = null;
                    port.close();
                    unregister();
                }
            });
        };

        if (obj.__type === 'STREAM_PORT') return reconstruct(obj);
        if (obj.constructor === Object) {
            const out: any = {};
            for (const k of Object.keys(obj)) out[k] = reconstruct(obj[k]);
            return out;
        }

        return obj;
    }

    private closeActiveStreams() {
        for (const cleanup of [...this.activeStreamCleanups]) {
            try { cleanup(); } catch(_) {}
        }
        this.activeStreamCleanups.clear();
    }

    private async handleCall(data: RpcMessage & { type: 'CALL_ROOT' | 'CALL_INSTANCE' }): Promise<void> {
        const response: RpcMessage = { type: 'RESPONSE', reqId: data.reqId };
        const usedAbortIds: string[] = [];
        let transferables: Transferable[] = [];
        let streamCleanups: (() => void)[] = [];

        const releaseAbortControllers = () => {
            for (const id of usedAbortIds) this.abortControllers.delete(id);
        };

        const rollbackStreams = () => {
            for (const cleanup of streamCleanups) {
                try { cleanup(); } catch(_) {}
            }
            streamCleanups = [];
        };

        // The chunked database writes carry their own piece limits and reach this point already assembled.
        if (data.args && !CHUNK_METHODS.has(String(data.method))
            && estimatePayloadBytes(data.args, RPC_PAYLOAD_LIMIT) > RPC_PAYLOAD_LIMIT) {
            this.postChunkError(data.reqId!, `The data passed to ${data.method} is larger than a plugin may send in one call (${RPC_PAYLOAD_LIMIT / 1048576} MiB).`);
            return;
        }

        const rec = MEASURE ? startPluginRecord('bridge') : null;
        rec?.set('method', String(data.method));
        const endInFlight = beginChokePoint('pluginBridge');
        let privateResult = false;
        try {

            // The gate, the arguments and the target are all resolved in the arrival task; only the wait follows,
            // so a RELEASE_INSTANCE or ABORT_SIGNAL that arrives meanwhile cannot overtake this call.
            const gate = this.callGate?.(data.type, String(data.method)) ?? null;
            const args = this.deserializeArgs(data.args || [], usedAbortIds);
            rec?.lap('deserializeMs');
            let result: any;


            if (data.type === 'CALL_ROOT') {
                const fn = this.apiFactory[data.method!];
                if (typeof fn !== 'function') throw new Error(`API method ${data.method} not found`);
                if (gate) await gate;
                result = await fn(...args);
            } else {
                const instance = this.instanceRegistry.get(data.id!);
                if (!instance) throw new Error("Instance not found or released");
                if (typeof instance[data.method!] !== 'function') throw new Error(`Method ${data.method} missing on instance`);
                if (gate) await gate;
                result = await instance[data.method!](...args);
            }
            rec?.lap('fnMs');


            // Tested on the raw result: replaceStreamsWithPorts returns a new object for a plain result.
            const plainResult = isPlainResult(result);
            privateResult = isPrivateCopy(result);
            response.result = this.serialize(result);
            const replaced = this.replaceStreamsWithPorts(response.result, releaseAbortControllers);
            const streamPorts = replaced.ports;
            response.result = replaced.result;
            replaced.result = undefined;
            streamCleanups = replaced.cleanups;
            // This frame lives across the pieces of a split result: it must not keep the copy alive.
            result = undefined;
            rec?.lap('serializeMs');
            if (plainResult) {
                // Structured-clone data holds nothing to transfer but the stream ports.
                transferables = streamPorts;
            } else {
                transferables = this.collectTransferables(response, streamPorts);
                rec?.lap('collectTransferablesMs');
                rec?.add('collectTransferablesCalls');
            }

        } catch (err: any) {
            rollbackStreams();
            delete response.result;
            response.error = err?.message || String(err || "Host execution error");
            rec?.set('failed', true);
        } finally {
            endInFlight();
            // A returned stream keeps the call's abort controllers until it finishes; without one they go now.
            if (streamCleanups.length === 0) releaseAbortControllers();
        }

        // A private copy that nobody else holds can travel in pieces, one task apart; everything else is one message.
        if (privateResult && !response.error) {
            const split = this.planResultSplit(response.result, transferables.length, rec);
            if (split) {
                delete response.result;
                await this.sendResultPieces(data.reqId, split, rec);
                return;
            }
        }

        rec?.restart();
        try {
            // The structured-clone serialisation of the response runs inside this synchronous call.
            this.iframe.contentWindow?.postMessage(response, '*', transferables);
            rec?.lap('postMessageMs');
            rec?.finish();
        } catch (error) {
            rec?.lap('postMessageMs');
            rec?.set('postFailed', true);
            rec?.finish();
            rollbackStreams();
            releaseAbortControllers();
            try {
                this.iframe.contentWindow?.postMessage({
                    type: 'RESPONSE',
                    reqId: data.reqId,
                    error: 'Failed to post message to iframe: ' + ((error as any)?.message || String(error || "Unknown error"))
                }, '*');
            } catch(_) {}
            console.error('Failed to post message to iframe:', error);
        }
    }

    /** The plan for sending `result` in pieces, or null when it goes as one RESPONSE; the outcome is recorded when measuring. */
    private planResultSplit(result: unknown, transferCount: number, rec: PluginRecordBuilder | null): ResultSplit | null {
        rec?.restart();
        let outcome: ResultSplit | ResultRefusal;
        if (transferCount > 0) outcome = 'transfer';
        else if (!isPlainRecord(result)) outcome = 'shape';
        else outcome = planResultPieces(result);
        rec?.lap('resultPlanMs');
        if (typeof outcome === 'string') {
            rec?.set('resultSplit', false);
            rec?.set('resultRefusal', outcome);
            return null;
        }
        rec?.set('resultSplit', true);
        rec?.set('resultSlots', outcome.slots.length);
        rec?.set('resultOpened', outcome.stats.opened);
        rec?.set('resultInnerRefused', outcome.stats.innerRefused);
        return outcome;
    }

    /**
     * Posts the split result: the root shell, one piece per task turn and the end. A cancelled transfer (`terminate`)
     * stops before its next post; a failing post answers the request with the same error text as the single post.
     */
    private async sendResultPieces(reqId: string | undefined, split: ResultSplit, rec: PluginRecordBuilder | null): Promise<void> {
        const transfer = { cancelled: false };
        this.resultTransfers.add(transfer);
        let posted = 0;
        let postMaxMs = 0;
        const post = (message: RpcMessage) => {
            const startedAt = rec ? performance.now() : 0;
            rec?.restart();
            try {
                this.iframe.contentWindow?.postMessage(message, '*');
            } finally {
                rec?.lap('postMessageMs');
                if (rec) postMaxMs = Math.max(postMaxMs, performance.now() - startedAt);
            }
        };
        try {
            post({ type: 'RESULT_BEGIN', reqId, pieces: split.pieces.length, root: buildResultShell(split.root), slots: split.slots });
            for (let seq = 0; seq < split.pieces.length; seq++) {
                await pluginWriteYield();
                if (transfer.cancelled) {
                    rec?.set('resultCancelled', true);
                    return;
                }
                const piece = split.pieces[seq]!;
                split.pieces[seq] = null;
                post({ type: 'RESULT_PIECE', reqId, seq, slot: piece.slot, items: takeResultItems(piece) });
                posted += 1;
            }
            await pluginWriteYield();
            if (transfer.cancelled) {
                rec?.set('resultCancelled', true);
                return;
            }
            post({ type: 'RESULT_END', reqId });
        } catch (error) {
            rec?.set('postFailed', true);
            try {
                this.iframe.contentWindow?.postMessage({
                    type: 'RESPONSE',
                    reqId,
                    error: 'Failed to post message to iframe: ' + ((error as { message?: string } | null)?.message || String(error || "Unknown error"))
                }, '*');
            } catch(_) {}
            console.error('Failed to post message to iframe:', error);
        } finally {
            this.resultTransfers.delete(transfer);
            rec?.set('resultPieces', posted);
            rec?.set('postMessageMaxMs', postMaxMs);
            rec?.finish();
        }
    }

    private postChunkError(reqId: string, error: string) {
        try {
            this.iframe.contentWindow?.postMessage({ type: 'RESPONSE', reqId, error } as RpcMessage, '*');
        } catch (_) { /* iframe already removed */ }
    }

    /** Ends the open transfer without a RESPONSE: its timer and its choke point are released. */
    private dropChunkTransfer() {
        const transfer = this.chunkTransfer;
        if (!transfer) return;
        this.chunkTransfer = null;
        clearInterval(transfer.timer);
        transfer.endChokePoint();
    }

    private failChunkTransfer(transfer: ChunkTransfer, error: string) {
        this.dropChunkTransfer();
        this.postChunkError(transfer.reqId, error);
    }

    /** Validates the layout of a chunked write; null when it is malformed. */
    private parseChunkLayout(raw: unknown): ChunkLayoutEntry[] | null {
        if (!Array.isArray(raw) || raw.length > CHUNK_MAX_LAYOUT) return null;
        const keys = new Set<string>();
        const layout: ChunkLayoutEntry[] = [];
        for (let i = 0; i < raw.length; i++) {
            const entry: unknown = raw[i];
            if (!entry || typeof entry !== 'object') return null;
            const key = (entry as { key?: unknown }).key;
            if (typeof key !== 'string' || keys.has(key)) return null;
            keys.add(key);
            if (Object.prototype.hasOwnProperty.call(entry, 'split')) {
                const split = (entry as { split?: unknown }).split;
                if (typeof split !== 'number' || !Number.isSafeInteger(split) || split < 0) return null;
                layout.push({ key, split, value: undefined });
            } else {
                layout.push({ key, split: null, value: (entry as { value?: unknown }).value });
            }
        }
        return layout;
    }

    private chunkBegin(data: RpcMessage) {
        const reqId = data.reqId;
        if (typeof reqId !== 'string') return;
        if (this.chunkTransfer) {
            this.postChunkError(reqId, 'Another chunked write is already open');
            return;
        }
        const pieces = data.pieces;
        const layout = this.parseChunkLayout(data.layout);
        if (typeof data.method !== 'string' || !CHUNK_METHODS.has(data.method)
            || typeof pieces !== 'number' || !Number.isInteger(pieces) || pieces < 1 || pieces > CHUNK_MAX_PIECES
            || !layout) {
            this.postChunkError(reqId, 'Malformed chunked write');
            return;
        }
        const transfer: ChunkTransfer = {
            reqId,
            method: data.method,
            layout,
            // Never sized from a declared length: items are appended as they arrive.
            slots: layout.map((entry) => (entry.split === null ? null : [])),
            pieces,
            nextSeq: 0,
            timer: setInterval(() => {
                if (transfer.activity > 0) {
                    transfer.activity = 0;
                    transfer.quietFires = 0;
                    return;
                }
                transfer.quietFires += 1;
                if (transfer.quietFires >= 2 && this.chunkTransfer === transfer) {
                    this.failChunkTransfer(transfer, 'Chunked write timed out');
                }
            }, CHUNK_IDLE_MS),
            activity: 0,
            quietFires: 0,
            endChokePoint: beginChokePoint('pluginBridge'),
        };
        this.chunkTransfer = transfer;
    }

    private chunkPiece(data: RpcMessage) {
        const transfer = this.chunkTransfer;
        if (!transfer || transfer.reqId !== data.reqId) return;
        const seq = data.seq;
        const slot = data.slot;
        const items = data.items;
        if (typeof seq !== 'number' || seq !== transfer.nextSeq || seq >= transfer.pieces) {
            this.failChunkTransfer(transfer, 'Chunked write piece out of order');
            return;
        }
        if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot >= transfer.layout.length) {
            this.failChunkTransfer(transfer, 'Chunked write piece has no such slot');
            return;
        }
        const target = transfer.slots[slot];
        const declared = transfer.layout[slot].split;
        if (!target || declared === null || !Array.isArray(items)) {
            this.failChunkTransfer(transfer, 'Chunked write piece is malformed');
            return;
        }
        if (target.length + items.length > declared) {
            this.failChunkTransfer(transfer, 'Chunked write piece overflows its array');
            return;
        }
        for (let i = 0; i < items.length; i++) target.push(items[i]);
        transfer.nextSeq += 1;
    }

    private async chunkEnd(data: RpcMessage) {
        const transfer = this.chunkTransfer;
        if (!transfer || transfer.reqId !== data.reqId) return;
        if (transfer.nextSeq !== transfer.pieces) {
            this.failChunkTransfer(transfer, 'Chunked write ended before all pieces arrived');
            return;
        }
        const out: Record<string, unknown> = {};
        for (let i = 0; i < transfer.layout.length; i++) {
            const entry = transfer.layout[i];
            const slotItems = transfer.slots[i];
            if (entry.split !== null && (!slotItems || slotItems.length !== entry.split)) {
                this.failChunkTransfer(transfer, 'Chunked write array is incomplete');
                return;
            }
            // defineProperty keeps an own "__proto__", undefined values and key order that plain assignment would alter.
            Object.defineProperty(out, entry.key, {
                value: entry.split === null ? entry.value : slotItems,
                writable: true,
                enumerable: true,
                configurable: true,
            });
        }
        const { reqId, method } = transfer;
        // handleCall starts its own choke point in this task, so the transfer's can end after it.
        const call = this.handleCall({ type: 'CALL_ROOT', reqId, method, args: [out] });
        this.dropChunkTransfer();
        await call;
    }

    public run(container: HTMLElement|HTMLIFrameElement, userCode: string) {
        if(container instanceof HTMLIFrameElement) {
            this.iframe = container;
        } else {
            this.iframe = document.createElement('iframe');
            container.appendChild(this.iframe);
        }

        this.iframe.style.width = "100%";
        this.iframe.style.height = "100%";
        this.iframe.style.border = "none";

        this.iframe.style.backgroundColor = "transparent";
        this.iframe.setAttribute('allowTransparency', 'true');

        this.iframe.sandbox.add('allow-scripts');
        this.iframe.sandbox.add('allow-modals')
        this.iframe.sandbox.add('allow-downloads')

        this.iframe.setAttribute('csp', this.csp);
        this.terminated = false;

        const messageHandler = async (event: MessageEvent) => {
            if (event.source !== this.iframe.contentWindow) return;
            const data = event.data as RpcMessage;
            if (data?.type === 'HEARTBEAT_READY') {
                this.startHeartbeat();
                return;
            }
            if (data?.type === 'HEARTBEAT_PONG') {
                this.heartbeat?.pong(data.seq, data.stallMs);
                return;
            }
            if (this.chunkTransfer) this.chunkTransfer.activity += 1;

            if (data.type === 'CHUNK_BEGIN') {
                this.chunkBegin(data);
                return;
            }
            if (data.type === 'CHUNK_PIECE') {
                this.chunkPiece(data);
                return;
            }
            if (data.type === 'CHUNK_END') {
                await this.chunkEnd(data);
                return;
            }
            if (data.type === 'CHUNK_ABORT') {
                if (this.chunkTransfer && this.chunkTransfer.reqId === data.reqId) this.dropChunkTransfer();
                return;
            }


            if (data.type === 'CALLBACK_RETURN') {
                const req = this.pendingCallbacks.get(data.reqId!);
                if (req) {
                    if (data.error) req.reject(new Error(data.error));
                    else {
                        try {
                            req.resolve(this.reconstructStreamsFromPorts(data.result, event.ports));
                        } catch (e) {
                            req.reject(e);
                        }
                    }
                    this.pendingCallbacks.delete(data.reqId!);
                }
                return;
            }

            if (data.type === 'ABORT_SIGNAL') {
                const controller = this.abortControllers.get(data.abortId!);
                if (controller) {
                    controller.abort();
                    this.abortControllers.delete(data.abortId!);
                }
                return;
            }


            if (data.type === 'RELEASE_INSTANCE') {
                if (data.id) this.instanceRegistry.delete(data.id!);
                if (Array.isArray(data.ids)) for (const id of data.ids) this.instanceRegistry.delete(id);
                return;
            }


            if (data.type === 'CALL_ROOT' || data.type === 'CALL_INSTANCE') {
                await this.handleCall(data as RpcMessage & { type: 'CALL_ROOT' | 'CALL_INSTANCE' });
            }
        };

        this.messageHandlerRef = messageHandler;
        window.addEventListener('message', this.messageHandlerRef);


        const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <meta http-equiv="Content-Security-Policy" content="${this.csp}" id="csp-meta">
      </head>
      <body>
        <style>
            body {
                background-color: transparent;
            }
        </style>
        <script nonce="${this.nonce}">
            document.querySelector('meta#csp-meta')?.remove();
            (async () => {
                ${GUEST_BRIDGE_SCRIPT}

                const __risuSettleParent = window.parent;
                (async () => {
                    ${userCode}
                })().finally(() => {
                    try { __risuSettleParent.postMessage({ type: 'PLUGIN_SETTLED' }, '*') } catch {}
                })
            })();
        </script>
      </body>
      </html>
    `;

        this.iframe.srcdoc = html;

        return () => {
            this.terminate();
        };
    }

    /** Pings start once the guest bridge is listening, so page load time is never counted as a stall. */
    private startHeartbeat() {
        if (this.heartbeat || !this.onHealth) return;
        this.heartbeat = createHeartbeat({
            sendPing: (seq) => {
                try {
                    this.iframe.contentWindow?.postMessage({ type: 'HEARTBEAT_PING', seq } as RpcMessage, '*');
                } catch (_) { /* iframe already removed */ }
            },
            onEvent: (event) => this.onHealth?.(event),
            onResume: () => {
                try {
                    this.iframe.contentWindow?.postMessage({ type: 'HEARTBEAT_RESUME' } as RpcMessage, '*');
                } catch (_) { /* iframe already removed */ }
            },
            isHidden: () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
            isOn: this.isHealthOn,
        });
        this.heartbeat.start();
        if (typeof document !== 'undefined' && typeof window !== 'undefined') {
            const heartbeat = this.heartbeat;
            const onBack = () => {
                if (document.visibilityState !== 'hidden') heartbeat.resume();
            };
            document.addEventListener('visibilitychange', onBack);
            document.addEventListener('resume', onBack);
            window.addEventListener('pageshow', onBack);
            this.removeResumeListeners = () => {
                document.removeEventListener('visibilitychange', onBack);
                document.removeEventListener('resume', onBack);
                window.removeEventListener('pageshow', onBack);
            };
        }
    }

    public terminate() {
        this.terminated = true;
        this.removeResumeListeners?.();
        this.removeResumeListeners = null;
        this.heartbeat?.stop();
        this.heartbeat = null;
        this.dropChunkTransfer();
        for (const transfer of this.resultTransfers) transfer.cancelled = true;
        this.resultTransfers.clear();
        if (this.messageHandlerRef) {
            window.removeEventListener('message', this.messageHandlerRef);
            this.messageHandlerRef = null;
        }
        if (this.iframe) {
            this.iframe.remove();
        }
        this.closeActiveStreams();
        this.instanceRegistry.clear();
        const pending = [...this.pendingCallbacks.values()];
        this.pendingCallbacks.clear();
        this.abortControllers.clear();
        this.callbackWrapperCache.clear();
        // The page is gone, so no answer will arrive: every waiting caller is answered here.
        for (const callback of pending) callback.settleStopped();
    }
}

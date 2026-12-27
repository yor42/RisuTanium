import { v4 } from 'uuid'
import type { LLMFormat } from '../../model/types'
import { parseGoogleUsage } from '../../usage/usageParse'
import type { TokenUsage } from '../../usage/usageTypes'
import type { RunSubject } from '../chatOrigin'
import type { InlaySignature } from '../files/inlays'
import { extractJSON } from '../templates/jsonSchema'
import { FINISH_REASON_KEY, finishReasonOf } from './finishReason'
import type { StreamResponseChunk } from './request'
import { LINE_END, lastLineEnd } from './streamLines'

/**
 * What a Gemini stream is read with besides its bytes: the JSON extraction and the thought display the request was built
 * with, and the rule for signature tokens. The read touches nothing else of the request.
 */
export interface GeminiReadRule {
    /** The JSON path the reply text is extracted with; null when none is set. */
    extractJson: string | null
    /** The database's JSON schema switch or the request's own schema: extraction applies only when it is set. */
    jsonSchema: boolean
    /** Whether the thoughts stream into the text as they arrive. */
    streamThoughts: boolean
    /** Whether a thought signature becomes an inlay token in the text. */
    saveSignatures: boolean
    /** The model the signatures are saved for. */
    signatureSource: string
    /** The wire format the signatures are saved for. */
    signatureFormat: LLMFormat
}

/** The parse context of a recorded Gemini stream: the same rule under its own kind. */
export type GeminiStreamParseContext = GeminiReadRule & { kind: 'gemini-stream' }

/** The part of the rule the line reader and the transform use. */
export type GeminiSignatureRule = Pick<GeminiReadRule, 'saveSignatures' | 'signatureSource' | 'signatureFormat'>

/** A thought signature collected while reading, to be saved under `id` for the token already placed in the text. */
export interface GeminiSignatureRecord {
    id: string
    signature: InlaySignature
}

/** The rule a request reads its Gemini reply with, taken from the request argument and the database. */
export function geminiReadRuleOf(
    arg: {
        extractJson?: string
        schema?: string
        saveSignatures?: boolean
        modelInfo?: { internalID?: string, id: string, format: LLMFormat }
    },
    db: { jsonSchemaEnabled?: boolean, streamGeminiThoughts?: boolean },
): GeminiReadRule {
    const model = arg.modelInfo
    if (!model) {
        // Every Gemini request resolves its model before it reads a reply; a rule without one could not name its signatures.
        throw new Error('A Gemini read rule needs the request model')
    }
    return {
        extractJson: arg.extractJson ? arg.extractJson : null,
        jsonSchema: Boolean(db.jsonSchemaEnabled || arg.schema),
        streamThoughts: db.streamGeminiThoughts === true,
        saveSignatures: arg.saveSignatures ?? false,
        signatureSource: model.internalID || model.id,
        signatureFormat: model.format,
    }
}

export function initGeminiStreamState(state?: {[key:string]:string}): {[key:string]:string} {
    if(!state) {
        return {
            "__sign_text": "",
            "__sign_function": "",
            "__last_thought": "",
            "__thoughts": "",
            "__tool_calls": "[]",
            "0": ""
        };
    }
    state["__sign_text"] = state["__sign_text"] || "";
    state["__sign_function"] = state["__sign_function"] || "";
    state["__last_thought"] = state["__last_thought"] || "";
    state["__thoughts"] = state["__thoughts"] || "";
    state["__tool_calls"] = state["__tool_calls"] || "[]";
    state["0"] = state["0"] || "";
    return state;
}

/** What one stream line is: not a data line, a `[DONE]` line, or a data line with its trimmed payload. */
export type GeminiLineKind = { kind: 'other' } | { kind: 'done' } | { kind: 'data', payload: string }

/**
 * Classifies one SSE line. One optional space follows `data:`; a trailing CR is removed by the trim. A bare `data:` is not
 * yet a data line: it is what a read cut right after the colon leaves in the tail, and it must not suppress that read's
 * emission.
 */
export function classifyGeminiLine(line:string):GeminiLineKind {
    const bare = line === 'data:' || line === 'data:\r';
    if (line.startsWith('data:') && !bare) {
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') return { kind: 'done' };
        return { kind: 'data', payload };
    }
    return { kind: 'other' };
}

/** The parts of a parsed Gemini data line that the reader uses. */
export interface GeminiStreamData {
    candidates?: { content?: { parts?: GeminiStreamPart[] }, finishReason?: unknown, finishMessage?: unknown }[]
    promptFeedback?: unknown
    usageMetadata?: object
    modelStatus?: object
}

/** One part of a Gemini reply. A part is handed on as it was parsed, so it can hold members that are not listed here. */
export interface GeminiStreamPart {
    text?: string
    thought?: boolean
    thoughtSignature?: string
    functionCall?: { name: string, args?: unknown, id?: string }
}

/** Why a reply ended, as far as the server said: the last value received of each member. */
export interface GeminiStreamEnding {
    promptFeedback?: object
    finishReason?: string
    finishMessage?: string
}

/** What a read gives its caller beside the emissions. The caller makes a new one for every response it reads. */
export interface GeminiReceived {
    /** The parts of the committed lines, in order; only the first `count` belong to the last emission. */
    parts: GeminiStreamPart[]
    count: number
    /** The parts of the unterminated last line that the last emission also shows. */
    tail: GeminiStreamPart[]
    ending: GeminiStreamEnding
}

export function newGeminiReceived(): GeminiReceived {
    return { parts: [], count: 0, tail: [], ending: {} }
}

/** The parts behind the last emission, in order. */
export function partsOf(received: GeminiReceived): GeminiStreamPart[] {
    return received.parts.slice(0, received.count).concat(received.tail)
}

/**
 * The message of the server error a parsed payload carries, or null. A one-element array is unwrapped first. An `error`
 * counts when it is a non-blank string, or an object with a non-blank `message`, a `status` other than `OK` or a `code`
 * other than 0; an empty or all-clear `error` does not.
 */
export function geminiErrorMessage(payload: unknown): string | null {
    const value: unknown = Array.isArray(payload) && payload.length === 1 ? payload[0] : payload
    if (typeof value !== 'object' || value === null) return null
    const { error } = value as { error?: unknown }
    if (typeof error === 'string') return error.trim() === '' ? null : error
    if (typeof error !== 'object' || error === null || Array.isArray(error)) return null
    const { message, status, code } = error as { message?: unknown, status?: unknown, code?: unknown }
    if (typeof message === 'string' && message.trim() !== '') return message
    if ((typeof status === 'string' && status.trim() !== '' && status !== 'OK') || (typeof code === 'number' && code !== 0)) {
        return JSON.stringify(error)
    }
    return null
}

function noteGeminiEnding(data: GeminiStreamData, ending: GeminiStreamEnding): void {
    const feedback = data.promptFeedback
    if (typeof feedback === 'object' && feedback !== null && !Array.isArray(feedback)) {
        ending.promptFeedback = feedback
    }
    const candidate = data.candidates?.[0]
    const finishReason = finishReasonOf(candidate?.finishReason)
    if (finishReason !== undefined) {
        ending.finishReason = finishReason
    }
    const finishMessage = finishReasonOf(candidate?.finishMessage)
    if (finishMessage !== undefined) {
        ending.finishMessage = finishMessage
    }
}

/**
 * Applies one parsed data line to `readed`. A signature that becomes a token is handed to `onSignature` right before its
 * token is appended; the reader itself writes nothing. Malformed content throws.
 */
export function applyGeminiData(
    jsonData:GeminiStreamData,
    readed:{[key:string]:string},
    sig:GeminiSignatureRule,
    onSignature?:(record:GeminiSignatureRecord) => void
):void {
    if (jsonData.candidates?.[0]?.content?.parts) {
        const parts = jsonData.candidates[0].content.parts;
        for (const part of parts) {
            if (part.text) {
                readed["__thoughts"] += readed["__last_thought"];
                readed["__last_thought"] = "";
                if (part.thought){
                    readed["__last_thought"] = part.text;
                }
                else {
                    readed["0"] += part.text;
                }
                if (part.thoughtSignature) {
                    readed["__sign_text"] = part.thoughtSignature;
                    if(sig.saveSignatures){
                        const sigId = v4()
                        onSignature?.({
                            id: sigId,
                            signature: {
                                source: sig.signatureSource,
                                sourceFormat: sig.signatureFormat,
                                signatures: [{
                                    type: 'text',
                                    content: part.text,
                                }]
                            }
                        })
                        readed["0"] += `{{inlayeddata::${sigId}}}`;
                    }
                }
            }
            if (part.functionCall) {
                const toolCallsData = JSON.parse(readed["__tool_calls"]);
                toolCallsData.push(part.functionCall);
                readed["__tool_calls"] = JSON.stringify(toolCallsData);
                if(part.thoughtSignature){
                    readed["__sign_function"] = part.thoughtSignature;
                    const sigId = v4()

                    if(sig.saveSignatures){
                        onSignature?.({
                            id: sigId,
                            signature: {
                                source: sig.signatureSource,
                                sourceFormat: sig.signatureFormat,
                                signatures: [{
                                    type: 'function',
                                    content: `${part.functionCall.name}(${JSON.stringify(part.functionCall.args)})`,
                                }]
                            }
                        })
                        readed["0"] += `{{inlayeddata::${sigId}}}`;
                    }
                }
            }
        }
    }

    if(jsonData.usageMetadata){
        readed['__usageMetadata'] = JSON.stringify(jsonData.usageMetadata)
    }
    if(jsonData.modelStatus){
        readed['__modelStatus'] = JSON.stringify(jsonData.modelStatus)
    }
    const finishReason = finishReasonOf(jsonData.candidates?.[0]?.finishReason)
    if(finishReason !== undefined){
        readed[FINISH_REASON_KEY] = finishReason
    }
}

/** What the Gemini stream transform reports to its caller besides the emissions. */
export interface GeminiStreamIo {
    /** Called once at flush with the usage of the committed lines, when it parses. */
    onUsage?: (usage: TokenUsage) => void
    onSignature?: (record: GeminiSignatureRecord) => void
    /**
     * Called once when a payload or a bare JSON body carries a server error. The stream then delivers the text it holds,
     * reports usage and ends, and later bytes are ignored. Without this member an error is read like any other content.
     */
    onServerError?: (message: string) => void
    /** Filled with the parts behind each emission and with why the reply ended. */
    received?: GeminiReceived
}

/**
 * The unparsed text a stream holds: at most one `data:` payload, joined by newline with the next data line, and the bare
 * JSON (lines without `data:`, opened by a `{` in column 0) that has not parsed yet.
 */
type HeldLine = { payload: string | null, bare: string | null }

/** Where one line's side results go. Every member is optional: without it that result is not collected. */
interface LineSinks {
    onSignature?: (record: GeminiSignatureRecord) => void
    /** Whether server errors are looked for. */
    findError: boolean
    parts?: GeminiStreamPart[]
    ending?: GeminiStreamEnding
}

type LineResult = 'end' | 'line' | { serverError: string }

/**
 * Holds a line that is not a `data:` line as bare JSON and returns the server error of the held text once it parses. The
 * held text is parsed only when its newest line ends with `}`, and is dropped as soon as it parses.
 */
function readBareLine(line: string, held: HeldLine): string | null {
    if (held.bare === null) {
        if (!line.startsWith('{')) return null
        held.bare = line
    } else {
        held.bare += '\n' + line
    }
    if (!line.trim().endsWith('}')) return null
    let payload: unknown
    try {
        payload = JSON.parse(held.bare)
    } catch (error) {
        return null
    }
    held.bare = null
    return geminiErrorMessage(payload)
}

/**
 * Folds one line into `readed`. Returns 'end' when the stream ends there: a `[DONE]` line, a held line that still fails to
 * parse when the next data line is joined to it, a blank line while a line is held, or a throw while applying a parsed line.
 * A data line that does not parse alone is held, and the caller decides what a held line means. A server error, found after
 * the parts and usage of its own payload are applied, is returned as such.
 */
function readGeminiLine(
    line:string,
    readed:{[key:string]:string},
    sig:GeminiSignatureRule,
    held:HeldLine,
    sinks:LineSinks,
):LineResult {
    const classified = classifyGeminiLine(line);
    if (classified.kind === 'done') return 'end';
    if (classified.kind === 'other') {
        if (held.payload !== null && (line === '' || line === '\r')) return 'end';
        if (line.startsWith('data:')) {
            held.bare = null;
        } else if (sinks.findError) {
            const message = readBareLine(line, held);
            if (message !== null) return { serverError: message };
        }
        return 'line';
    }
    held.bare = null;
    let jsonData:GeminiStreamData;
    if (held.payload !== null) {
        try {
            jsonData = JSON.parse(held.payload + '\n' + classified.payload);
        } catch (error) {
            return 'end';
        }
        held.payload = null;
    }
    else {
        try {
            jsonData = JSON.parse(classified.payload);
        } catch (error) {
            held.payload = classified.payload;
            return 'line';
        }
    }
    try {
        if (sinks.ending) {
            noteGeminiEnding(jsonData, sinks.ending);
        }
        applyGeminiData(jsonData, readed, sig, sinks.onSignature);
        if (sinks.parts) {
            for (const part of jsonData.candidates?.[0]?.content?.parts ?? []) {
                sinks.parts.push(part);
            }
        }
    } catch (error) {
        return 'end';
    }
    if (sinks.findError) {
        const message = geminiErrorMessage(jsonData);
        if (message !== null) return { serverError: message };
    }
    return 'line';
}

export function geminiStreamTransform(
    rule: GeminiSignatureRule,
    io: GeminiStreamIo,
):TransformStream<Uint8Array, StreamResponseChunk> {
    // Only the incomplete last line is kept between reads: each complete line is folded into `committed`
    // once, and the tail is applied to a copy so it never changes what later reads see.
    let carry = '';
    // A committed `[DONE]`, a failed join, a blank line while a line is held, a throw while applying or a server error ends
    // all emission for good.
    let halted = false;
    const held:HeldLine = { payload: null, bare: null };
    const committed = initGeminiStreamState();
    // One decoder per stream, so a character split across chunks is joined instead of replaced.
    const decoder = new TextDecoder();
    const findError = io.onServerError !== undefined;
    const sinks = (parts: GeminiStreamPart[] | undefined):LineSinks => (
        { onSignature: io.onSignature, findError, parts, ending: io.received?.ending }
    );

    // The cumulative usage of `state`, parsed once per report.
    const reportUsage = (state:{[key:string]:string}) => {
        const rawUsage = state['__usageMetadata']
        if(rawUsage){
            try {
                const usage = parseGoogleUsage(JSON.parse(rawUsage))
                if(usage){
                    io.onUsage?.(usage)
                }
            } catch (error) {}
        }
    };

    // Records which parts stand behind the emission about to leave, then sends it.
    const emit = (state:{[key:string]:string}, tail:GeminiStreamPart[], control:TransformStreamDefaultController<StreamResponseChunk>) => {
        if (io.received) {
            io.received.count = io.received.parts.length;
            io.received.tail = tail;
        }
        control.enqueue(state);
    };

    // Delivers the text of `state`, reports its usage (no flush follows) and the error, and ends the stream.
    const endOnServerError = (
        state:{[key:string]:string},
        tail:GeminiStreamPart[],
        message:string,
        control:TransformStreamDefaultController<StreamResponseChunk>,
    ) => {
        try {
            emit(state, tail, control);
        } catch (error) {}
        reportUsage(state);
        io.onServerError?.(message);
        halted = true;
        control.terminate();
    };
    return new TransformStream<Uint8Array, StreamResponseChunk>({
        transform(chunk, control) {
            if (halted) return;
            carry += decoder.decode(chunk, {stream: true});
            const lineEnd = lastLineEnd(carry);
            if (lineEnd) {
                const complete = carry.slice(0, lineEnd.termStart).split(LINE_END);
                carry = carry.slice(lineEnd.end);
                for (const line of complete) {
                    const result = readGeminiLine(line, committed, rule, held, sinks(io.received?.parts));
                    if (result === 'end') {
                        halted = true;
                        return;
                    }
                    if (result !== 'line') {
                        endOnServerError({...committed}, [], result.serverError, control);
                        return;
                    }
                }
            }

            // The enqueued object is fresh: `wrapToolStream` mutates what it receives. A read that leaves a line held
            // enqueues nothing.
            const readed = {...committed};
            const tailHeld:HeldLine = { payload: held.payload, bare: held.bare };
            const tailParts:GeminiStreamPart[] = [];
            try {
                if (carry !== '') {
                    const result = readGeminiLine(carry, readed, rule, tailHeld, sinks(io.received ? tailParts : undefined));
                    if (result === 'end') return;
                    if (result !== 'line') {
                        endOnServerError(readed, tailParts, result.serverError, control);
                        return;
                    }
                }
                if (tailHeld.payload !== null) return;
                emit(readed, tailParts, control)
            } catch (error) {

            }
        },
        flush() {
            carry += decoder.decode();
            // A carry that is a line plus the held-back CR is a complete line now that no byte can follow. It is committed
            // without `onSignature`: the last read's tail copy already saved the signature of its token. Nothing is collected
            // or looked for here, for the same reason.
            const lineEnd = halted ? null : lastLineEnd(carry, true);
            if (lineEnd) {
                readGeminiLine(carry.slice(0, lineEnd.termStart), committed, rule, held, { findError: false });
            }
            // The usage of the committed lines only.
            reportUsage(committed);
        }
    });
}

/** The reply content after the JSON extraction the request was built with. */
export function extractGeminiContent(content: string, rule: Pick<GeminiReadRule, 'extractJson' | 'jsonSchema'>, subject?: RunSubject): string {
    if(rule.extractJson && rule.jsonSchema){
        return extractJSON(content, rule.extractJson, {subject})
    }
    return content
}

/** The text a Gemini stream shows for a snapshot whose content is already extracted: thoughts, then content, after `prefix`. */
export function composeGeminiDisplay(
    snapshot: { content: string, thoughts: string, lastThought: string },
    streamThoughts: boolean,
    prefix: string,
): string {
    const { content, thoughts, lastThought } = snapshot
    if(streamThoughts) {
        return (prefix ? prefix + '\n\n' : '')
            + (thoughts ? `<Thoughts>\n\n${thoughts}\n\n</Thoughts>\n\n` : '')
            + (lastThought ? lastThought + '\n\n' : '')
            + content
    }
    return (prefix ? prefix + '\n\n' : '')
        + (thoughts + lastThought ? `<Thoughts>\n\n${thoughts + lastThought}\n\n</Thoughts>\n\n` : '')
        + content
}

/** The text a stream emission shows, from the raw snapshot the transform enqueued; it never changes the snapshot. */
export function geminiDisplayText(
    snapshot: {[key:string]:string},
    rule: GeminiReadRule,
    subject: RunSubject | undefined,
    prefix: string,
): string {
    const state = initGeminiStreamState({...snapshot})
    return composeGeminiDisplay({
        content: extractGeminiContent(state["0"], rule, subject),
        thoughts: state["__thoughts"],
        lastThought: state["__last_thought"],
    }, rule.streamThoughts, prefix)
}

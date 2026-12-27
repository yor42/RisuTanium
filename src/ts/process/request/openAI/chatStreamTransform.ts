import type { RunSubject } from '../../chatOrigin'
import { extractJSON } from '../../templates/jsonSchema'
import { parseOpenAIChatUsage } from '../../../usage/usageParse'
import type { TokenUsage } from '../../../usage/usageTypes'
import type { StreamResponseChunk } from '../request'
import type { OpenAIChatReadRule } from './chatBodyParse'
import { FINISH_REASON_KEY } from '../finishReason'
import { LINE_END, lastLineEnd } from '../streamLines'

/**
 * What the OpenAI-compatible chat stream transform reports to its caller besides the emissions. It is the whole input of
 * the transform besides the rule and the bytes, so the live request and a recovered record read a stream the same way.
 */
export interface OpenAIChatStreamIo {
    /** The run `extractJSON` reports its warnings to. */
    subject?: RunSubject
    /** Called once at flush with the last non-null usage object of the stream, when it parses. */
    onUsage?: (usage: TokenUsage) => void
    /**
     * Called once when a payload carries a server error. The stream then delivers the text it holds, reports usage and
     * ends, and later bytes are ignored. Without this member an error payload is read like any other.
     */
    onServerError?: (message: string) => void
    /**
     * Filled with what the server sent, for a follow-up request to send back. It is current whenever an emission is
     * made, also one that throws. Without it nothing is collected; the emissions are the same either way.
     */
    received?: OpenAIChatReceived
}

/** One tool call as the server sent it. `id` and `name` are null until it sends them. */
export interface ReceivedToolCall {
    id: string | null
    name: string | null
    args: string
    /** The members of the call beside `index`, `id`, `type` and `function`. */
    extras: Record<string, unknown>
    /** The members of its `function` beside `name` and `arguments`. */
    functionExtras: Record<string, unknown>
}

/** What one response sent. A thought member is present only when the server sent it, also when it is empty. */
export interface OpenAIChatRound {
    /** The raw text of the first generation. */
    content: string
    reasoning_content?: string
    reasoning?: string
    reasoning_details?: unknown[]
    /** Keyed by the call's `index`, or by the next free number for a call sent without one. */
    calls: Record<string, ReceivedToolCall>
    /** The key of the call the latest piece went to. */
    lastCall: string | null
}

export interface OpenAIChatReceived {
    round?: OpenAIChatRound
}

type ToolCallPiece = {
    index?: number | null
    id?: string | null
    function?: ({ name?: string | null, arguments?: string | null } & Record<string, unknown>) | null
} & Record<string, unknown>

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// Joins a streamed fragment to the text so far; a fragment that repeats all of it replaces it.
function appendStreamingFragment(current:string, incoming?:string):string {
    if(!incoming){
        return current
    }
    if(incoming.length > current.length && incoming.startsWith(current)){
        return incoming
    }
    return current + incoming
}

function isWholeObject(text: string): boolean {
    if(!text.trimEnd().endsWith('}')){
        return false
    }
    try {
        return isRecord(JSON.parse(text))
    } catch (error) {
        return false
    }
}

// The call a piece without `index` belongs to: the call with its id, else for a piece without a name the call of the
// latest piece, else that call while the name matches and its arguments are unfinished (and the piece has no id or they
// have begun), else a new one.
function callKeyWithoutIndex(round: OpenAIChatRound, piece: ToolCallPiece): string {
    const id = typeof piece.id === 'string' && piece.id !== '' ? piece.id : null
    const name = piece.function?.name || null
    if(id !== null){
        const known = Object.entries(round.calls).find(([, call]) => call.id === id)
        if(known){
            return known[0]
        }
    }
    const last = round.lastCall
    if(last !== null){
        const call = round.calls[last]
        if(name === null || (call.name === name && !isWholeObject(call.args) && (id === null || call.args !== ''))){
            return last
        }
    }
    const used = Object.keys(round.calls).map(Number).filter(Number.isFinite)
    return String(used.length > 0 ? Math.max(...used) + 1 : 0)
}

// Keeps every member the server sent beside `known`; the last non-null value wins.
function keepExtras(into: Record<string, unknown>, from: Record<string, unknown>, known: string[]) {
    for(const [member, value] of Object.entries(from)){
        if(!known.includes(member) && value !== null && value !== undefined){
            into[member] = value
        }
    }
}

function noteToolCall(round: OpenAIChatRound, piece: ToolCallPiece) {
    const indexed = piece.index !== undefined && piece.index !== null
    const key = indexed ? String(piece.index) : callKeyWithoutIndex(round, piece)
    const call = round.calls[key] ??= { id: null, name: null, args: '', extras: {}, functionExtras: {} }
    if(piece.id){
        call.id = piece.id
    }
    if(piece.function?.name){
        call.name = piece.function.name
    }
    // A call without `index` that is already whole takes no more text, so a repeated piece does no harm.
    if(piece.function?.arguments && (indexed || !isWholeObject(call.args))){
        call.args = appendStreamingFragment(call.args, piece.function.arguments)
    }
    keepExtras(call.extras, piece, ['index', 'id', 'type', 'function'])
    if(piece.function){
        keepExtras(call.functionExtras, piece.function, ['name', 'arguments'])
    }
    round.lastCall = key
}

// Joins a `reasoning_details` piece to the list. Text continues a text entry that has no signature, a summary continues a
// summary, and every other piece is its own entry. The pieces are joined with plain `+`, so a signature stays valid;
// `index` says nothing, since every piece may carry 0.
function noteReasoningDetail(list: unknown[], piece: unknown) {
    const last = list[list.length - 1]
    const joined = !isRecord(piece) ? null
        : piece.type === 'reasoning.text' ? 'text'
        : piece.type === 'reasoning.summary' ? 'summary'
        : null
    if(!isRecord(piece) || joined === null || !isRecord(last) || last.type !== piece.type || (joined === 'text' && last.signature)){
        list.push(isRecord(piece) ? { ...piece } : piece)
        return
    }
    for(const [member, value] of Object.entries(piece)){
        const held = last[member]
        if(member === joined && typeof value === 'string'){
            last[member] = (typeof held === 'string' ? held : '') + value
        }
        else if(value !== null && value !== undefined && (held === undefined || held === null || (member === 'signature' && held === ''))){
            last[member] = value
        }
    }
}

// Collects what one parsed payload sent. Only the thoughts and text of the first generation are read; a choice that
// cannot be read is skipped.
function noteReceived(round: OpenAIChatRound, choices: unknown, multiGen: boolean) {
    if(!Array.isArray(choices)){
        return
    }
    for(const choice of choices){
        try {
            const delta = choice.delta
            if(!delta){
                // A piece of a `prompt` request has its text beside the choice.
                if(typeof choice.text === 'string' && (!multiGen || choice.index.toString() === '0')){
                    round.content = appendStreamingFragment(round.content, choice.text)
                }
                continue
            }
            if(!multiGen || choice.index.toString() === '0'){
                const text = delta.content ?? choice.text
                if(text){
                    round.content = appendStreamingFragment(round.content, text)
                }
                if(typeof delta.reasoning_content === 'string'){
                    round.reasoning_content = appendStreamingFragment(round.reasoning_content ?? '', delta.reasoning_content)
                }
                if(typeof delta.reasoning === 'string'){
                    round.reasoning = appendStreamingFragment(round.reasoning ?? '', delta.reasoning)
                }
                if(Array.isArray(delta.reasoning_details)){
                    const details = round.reasoning_details ??= []
                    for(const piece of delta.reasoning_details){
                        noteReasoningDetail(details, piece)
                    }
                }
            }
            for(const piece of delta.tool_calls ?? []){
                noteToolCall(round, piece)
            }
        } catch (error) {}
    }
}

// A copy that a later piece cannot change: the entries it writes to are copied, the strings are not.
function copyRound(round: OpenAIChatRound): OpenAIChatRound {
    return {
        ...round,
        reasoning_details: round.reasoning_details?.map((entry) => isRecord(entry) ? { ...entry } : entry),
        calls: Object.fromEntries(Object.entries(round.calls).map(([key, call]) => [key, { ...call, extras: { ...call.extras }, functionExtras: { ...call.functionExtras } }])),
    }
}

/**
 * The server error a parsed payload carries, or null. A non-empty string or a non-empty `message` counts, also beside
 * `choices`; any other non-empty object counts only where there is no `choices` array.
 */
export function serverErrorMessage(payload: unknown): string | null {
    if(typeof payload !== 'object' || payload === null){
        return null
    }
    const { error, choices } = payload as { error?: unknown, choices?: unknown }
    if(typeof error === 'string'){
        return error === '' ? null : error
    }
    if(typeof error !== 'object' || error === null || Array.isArray(error)){
        return null
    }
    const message = (error as { message?: unknown }).message
    if(typeof message === 'string' && message !== ''){
        return message
    }
    return Object.keys(error).length > 0 && !Array.isArray(choices) ? JSON.stringify(error) : null
}

/**
 * The most held unparsed `data:` text, in characters of the joined payloads. A line that would take the held text past it
 * drops the whole held text, as a blank line does, and the stream goes on. A line that parses alone is never held, so a
 * large single-event payload is not subject to it.
 */
export const MAX_HELD_DATA_CHARS = 1024 * 1024

type HeldData = {lines:string[], size:number}

type OpenAIStreamState = {
    readed:{[key:string]:string}
    reasoning:string
    // The last non-null usage object seen on a complete line; a later `usage: null` never erases it.
    usage?:object
    // What the server sent; present only when the caller asked for it.
    round?:OpenAIChatRound
}

/**
 * The transform of an OpenAI-compatible chat stream into the reply text so far. It reads the rule, the io object and the
 * bytes, and no request argument or database, so any byte partition of one body in which no `[DONE]` emission throws ends
 * with the same last emission and usage report.
 */
export function openAIChatStreamTransform(
    rule:OpenAIChatReadRule,
    io:OpenAIChatStreamIo,
):TransformStream<Uint8Array, StreamResponseChunk> {
    // Only the incomplete last line crosses a read boundary. Each complete line is folded into
    // `committed` once; the incomplete tail is folded into a throwaway copy.
    let carry:Uint8Array = new Uint8Array([])
    const committed:OpenAIStreamState = {readed: {}, reasoning: "", round: io.received ? {content: '', calls: {}, lastCall: null} : undefined}
    let doneSnap:OpenAIStreamState|null = null
    let pendingSnap:OpenAIStreamState|null = null
    let reasoningFromStructured = false
    // Set by the line that carries a server error, when the caller asked to hear of one.
    let serverError:string|null = null

    // The payloads of the unparsed `data:` lines since the last blank line or the last successful parse. A later line is
    // applied as soon as the lines held so far, joined by newline, parse with it, or it parses alone.
    const held:HeldData = {lines: [], size: 0}

    const copyState = (state:OpenAIStreamState):OpenAIStreamState => ({readed: {...state.readed}, reasoning: state.reasoning, round: state.round && copyRound(state.round)})

    // Emits fresh copies of `state`. It throws exactly where the `[DONE]` and final emissions always
    // threw, before any enqueue.
    const emit = (state:OpenAIStreamState, control:TransformStreamDefaultController<StreamResponseChunk>) => {
        // Before anything can throw: a round that only calls a tool emits nothing with the DeepSeek flag.
        if(io.received){
            io.received.round = state.round
        }
        const readed = {...state.readed}
        let reasoningContent = state.reasoning
        const JSONreaded:{[key:string]:string} = {}
        if(rule.deepSeekThinkingOutput && !reasoningFromStructured){
            readed["0"] = readed["0"].replace(/(.*)\<\/think\>/gms, (m, p1) => {
                reasoningContent = p1
                return ""
            })

            if(reasoningContent){
                reasoningContent = reasoningContent.replace(/\<think\>/gm, '')
            }
        }
        if(rule.extractJson !== null && rule.jsonSchema){
            for(const key in readed){
                const extracted = extractJSON(readed[key], rule.extractJson, {subject: io.subject})
                JSONreaded[key] = extracted
            }
            console.log(JSONreaded)
            control.enqueue(JSONreaded)
        }
        else if(reasoningContent){
            const chunk:Record<string,string> = {
                "0": `<Thoughts>\n${reasoningContent}\n</Thoughts>\n${readed["0"] ?? ''}`,
            }
            if(readed["__tool_calls"]){
                chunk["__tool_calls"] = readed["__tool_calls"]
            }
            if(readed[FINISH_REASON_KEY]){
                chunk[FINISH_REASON_KEY] = readed[FINISH_REASON_KEY]
            }
            control.enqueue(chunk)
        }
        else{
            control.enqueue(readed)
        }
    }

    // Emits the `[DONE]` snapshot: 'done' when that completed, 'threw' when the emission threw (the throw is swallowed and
    // the state is unchanged).
    const emitDone = (state:OpenAIStreamState, control:TransformStreamDefaultController<StreamResponseChunk>):'done'|'threw' => {
        try {
            emit(state, control)
        } catch (error) {
            return 'threw'
        }
        return 'done'
    }

    // Delivers the text of `state`, reports its usage (no flush follows) and the error, and ends the stream.
    const endOnServerError = (state:OpenAIStreamState, control:TransformStreamDefaultController<StreamResponseChunk>) => {
        try {
            emit(state, control)
        } catch (error) {}
        try {
            // A tail copy carries only its own usage; the lines before it are committed.
            const usage = parseOpenAIChatUsage(state.usage ?? committed.usage)
            if(usage){
                io.onUsage?.(usage)
            }
        } catch (error) {}
        io.onServerError?.(serverError as string)
        control.terminate()
    }

    // Folds one line into `state` and `pending` (the held payloads) without emitting. Returns 'error' for a line that
    // carries a server error, after its own choices and usage are applied. Returns 'done' for a `[DONE]` line,
    // which drops the held lines; the caller emits. A line takes one optional space after `data:` and loses one trailing CR
    // (the held CR of a tail); a blank line drops the held lines.
    const applyLine = (rawLine:string, state:OpenAIStreamState, pending:HeldData):'done'|'error'|'line' => {
        const data = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine
        if(data === ''){
            pending.lines.length = 0
            pending.size = 0
            return 'line'
        }
        if(data.startsWith("data:")){
            const rawChunk = data.slice(data.charAt(5) === " " ? 6 : 5)
            if(rawChunk === "[DONE]"){
                pending.lines.length = 0
                pending.size = 0
                return 'done'
            }
            let parsedChunk
            let parsed = false
            if(pending.lines.length > 0){
                try {
                    parsedChunk = JSON.parse(pending.lines.join('\n') + '\n' + rawChunk)
                    parsed = true
                } catch (error) {}
            }
            if(!parsed){
                try {
                    parsedChunk = JSON.parse(rawChunk)
                    parsed = true
                } catch (error) {}
            }
            if(!parsed){
                const size = pending.size + (pending.lines.length > 0 ? 1 : 0) + rawChunk.length
                if(size > MAX_HELD_DATA_CHARS){
                    pending.lines.length = 0
                    pending.size = 0
                }
                else{
                    pending.lines.push(rawChunk)
                    pending.size = size
                }
                return 'line'
            }
            pending.lines.length = 0
            pending.size = 0
            try {
                const readed = state.readed
                const choices = parsedChunk.choices
                const chunkUsage:unknown = parsedChunk.usage
                if(typeof chunkUsage === 'object' && chunkUsage !== null){
                    state.usage = chunkUsage
                }
                for(const choice of choices){
                    // First in the loop body: a final choice without a delta or text throws at the read below and must still report its reason.
                    if(typeof choice?.finish_reason === 'string' && choice.finish_reason !== ''){
                        readed[FINISH_REASON_KEY] = choice.finish_reason
                    }
                    // A piece of a `prompt` request has `text` and may have no `delta`.
                    const chunk = !choice.delta && typeof choice.text === 'string' ? choice.text : choice.delta.content ?? choice.text
                    if(chunk){
                        if(rule.multiGen){
                            const ind = choice.index.toString()
                            if(!readed[ind]){
                                readed[ind] = ""
                            }
                            readed[ind] = appendStreamingFragment(readed[ind], chunk)
                        }
                        else{
                            if(!readed["0"]){
                                readed["0"] = ""
                            }
                            readed["0"] = appendStreamingFragment(readed["0"], chunk)
                        }
                    }
                    // Check for tool calls in the delta
                    if(choice?.delta?.tool_calls){
                        if(!readed["__tool_calls"]){
                            readed["__tool_calls"] = JSON.stringify({})
                        }
                        const toolCallsData = JSON.parse(readed["__tool_calls"])

                        for(const toolCall of choice.delta.tool_calls) {
                            const index = toolCall.index ?? 0
                            const toolCallId = toolCall.id

                            // Initialize tool call data if not exists
                            if(!toolCallsData[index]) {
                                toolCallsData[index] = {
                                    id: toolCallId || null,
                                    type: 'function',
                                    function: {
                                        name: null,
                                        arguments: ''
                                    }
                                }
                            }

                            // Update tool call data incrementally
                            if(toolCall.id) {
                                toolCallsData[index].id = toolCall.id
                            }
                            if(toolCall.function?.name) {
                                toolCallsData[index].function.name = toolCall.function.name
                            }
                            if(toolCall.function?.arguments) {
                                toolCallsData[index].function.arguments = appendStreamingFragment(toolCallsData[index].function.arguments, toolCall.function.arguments)
                            }
                        }

                        readed["__tool_calls"] = JSON.stringify(toolCallsData)
                    }
                    const reasoningChunk = choice?.delta?.reasoning_content ?? choice?.delta?.reasoning
                    if(reasoningChunk){
                        reasoningFromStructured = true
                        state.reasoning = appendStreamingFragment(state.reasoning, reasoningChunk)
                    }
                }
            } catch (error) {}
            if(state.round){
                noteReceived(state.round, parsedChunk?.choices, rule.multiGen)
            }
            if(io.onServerError){
                serverError = serverErrorMessage(parsedChunk)
                if(serverError !== null){
                    return 'error'
                }
            }
        }
        return 'line'
    }

    return new TransformStream<Uint8Array, StreamResponseChunk>({
        transform(chunk, control) {
            // A `[DONE]` whose emission threw is re-tested first, against the current sticky flag.
            if(pendingSnap){
                try {
                    emit(pendingSnap, control)
                    doneSnap = pendingSnap
                    pendingSnap = null
                    return
                } catch (error) {}
            }
            if(doneSnap){
                try {
                    emit(doneSnap, control)
                } catch (error) {}
                return
            }
            try {
                const combined = new Uint8Array(carry.length + chunk.length);
                combined.set(carry, 0);
                combined.set(chunk, carry.length);
                const lineEnd = lastLineEnd(combined)
                if(lineEnd){
                    // The last line end itself is not decoded: each byte of the complete lines is decoded once.
                    const datas = Buffer.from(combined.subarray(0, lineEnd.termStart)).toString().split(LINE_END)
                    carry = combined.slice(lineEnd.end)
                    for(const data of datas){
                        const applied = applyLine(data, committed, held)
                        if(applied === 'error'){
                            endOnServerError(committed, control)
                            return
                        }
                        if(applied === 'done'){
                            const outcome = emitDone(committed, control)
                            if(outcome === 'done'){
                                doneSnap = committed
                                return
                            }
                            if(!pendingSnap){
                                pendingSnap = copyState(committed)
                            }
                        }
                    }
                }
                else{
                    carry = combined
                }

                let current = committed
                if(carry.length > 0){
                    current = copyState(committed)
                    const applied = applyLine(Buffer.from(carry).toString(), current, {lines: [...held.lines], size: held.size})
                    if(applied === 'error'){
                        endOnServerError(current, control)
                        return
                    }
                    if(applied === 'done'){
                        if(emitDone(current, control) === 'done'){
                            return
                        }
                    }
                }
                emit(current, control)
            } catch (error) {

            }
        },
        flush(control) {
            // Only complete lines are committed, so the tail copy never contributes usage. A carry that is a line plus the
            // held-back CR is a complete line now that no byte can follow; committing it never emits. After a completed
            // `[DONE]` nothing is committed. One report per stream; a stream without parsable usage reports nothing.
            try {
                const lineEnd = doneSnap === null ? lastLineEnd(carry, true) : null
                if(lineEnd){
                    if(applyLine(Buffer.from(carry.subarray(0, lineEnd.termStart)).toString(), committed, held) === 'error'){
                        endOnServerError(committed, control)
                        return
                    }
                }
                const usage = parseOpenAIChatUsage(committed.usage)
                if(usage){
                    io.onUsage?.(usage)
                }
            } catch (error) {}
        }
    })
}

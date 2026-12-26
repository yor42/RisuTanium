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
    const committed:OpenAIStreamState = {readed: {}, reasoning: ""}
    let doneSnap:OpenAIStreamState|null = null
    let pendingSnap:OpenAIStreamState|null = null
    let reasoningFromStructured = false
    // Set by the line that carries a server error, when the caller asked to hear of one.
    let serverError:string|null = null

    const appendStreamingFragment = (current:string, incoming?:string) => {
        if(!incoming){
            return current
        }
        if(incoming.length > current.length && incoming.startsWith(current)){
            return incoming
        }
        return current + incoming
    }

    // The payloads of the unparsed `data:` lines since the last blank line or the last successful parse. A later line is
    // applied as soon as the lines held so far, joined by newline, parse with it, or it parses alone.
    const held:HeldData = {lines: [], size: 0}

    const copyState = (state:OpenAIStreamState):OpenAIStreamState => ({readed: {...state.readed}, reasoning: state.reasoning})

    // Emits fresh copies of `state`. It throws exactly where the `[DONE]` and final emissions always
    // threw, before any enqueue.
    const emit = (state:OpenAIStreamState, control:TransformStreamDefaultController<StreamResponseChunk>) => {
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
                    // First in the loop body: a final choice without a delta throws at the read below and must still report its reason.
                    if(typeof choice?.finish_reason === 'string' && choice.finish_reason !== ''){
                        readed[FINISH_REASON_KEY] = choice.finish_reason
                    }
                    const chunk = choice.delta.content ?? choice.text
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

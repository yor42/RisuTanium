import { mergeAnthropicStreamUsage } from '../../usage/usageParse'
import { bedrockFrameEventJson, createAwsEventStreamDecoder } from './awsEventStream'
import type { TokenUsage } from '../../usage/usageTypes'
import { finishReasonOf, isTruncatedFinishReason } from './finishReason'

/** A content block of a reply, as sent back to the API: every field of its `content_block_start` is kept. */
export interface ClaudeContentBlock {
    type: string
    text?: string
    thinking?: string
    signature?: string
    citations?: unknown[]
    id?: string
    name?: string
    input?: unknown
    data?: string
}

/** The content blocks of one reply in their order, with what decides whether its tool calls may run. */
export interface ClaudeTurn {
    blocks: ClaudeContentBlock[]
    /** The raw input text of each call whose input is not a JSON object, by call id; its block has `input: {}`. */
    invalidInputs: Map<string, string>
    /** `message_stop` was seen. */
    ended: boolean
    /** A `tool_use` block had no `content_block_stop`. */
    openToolUse: boolean
}

/** `none` has no call, `run` runs the calls, `skip` closes the reply without running them, `cut` fails it. */
export type ClaudeTurnVerdict = 'none' | 'run' | 'skip' | 'cut'

/** Stop reasons, besides the token limits, under which a call is withdrawn or unfinished. */
const SKIPPED_STOP_REASONS = new Set(['refusal', 'pause_turn', 'server_timeout', 'schema_enforcement_failed'])

export function claudeTurnVerdict(turn: ClaudeTurn, stopReason: string | undefined): ClaudeTurnVerdict {
    if(!turn.blocks.some((block) => block.type === 'tool_use')){
        return 'none'
    }
    if(stopReason === 'tool_use'){
        return 'run'
    }
    if(stopReason === undefined && !turn.ended){
        return 'cut'
    }
    if(isTruncatedFinishReason(stopReason) || SKIPPED_STOP_REASONS.has(stopReason ?? '') || turn.openToolUse){
        return 'skip'
    }
    return turn.ended ? 'run' : 'skip'
}

/** The parse context of a recorded Anthropic stream. The stream is read with no rule: it extracts nothing. */
export interface AnthropicStreamParseContext {
    kind: 'anthropic-stream'
}

/**
 * What the Anthropic stream reader reports to its caller. It is the whole input of the reader besides the bytes, so the
 * live request and a recovered record read a stream the same way.
 */
export interface AnthropicStreamIo {
    /** Called by `reportUsage` with the merged usage, once a `message_delta` usage was seen. */
    onUsage?: (usage: TokenUsage) => void
    /** Called when an in-band error ends the attempt as a failure. */
    onFailed?: () => void
    /** Asked when an overload error arrives; true makes `feed` answer `'overload'` so the caller can refetch. */
    retryOverload?: () => boolean
    /** The bytes are Bedrock's binary event-stream frames, each carrying one event, not server-sent-event text lines. */
    eventStreamFrames?: boolean
    /**
     * Set by the live request and a replay: an error event that is not retried adds no text, makes `feed` answer `'error'` and
     * gives its message through `error`. Unset, the message joins the text.
     */
    raiseErrors?: boolean
}

export interface AnthropicStreamReader {
    /**
     * Reads the next bytes of the stream. It stops at the first line that asks for a retry, or that raises an error, and
     * drops the rest of that read; after a retry the caller calls `reset` and continues with the retried stream.
     */
    feed(bytes: Uint8Array): 'overload' | 'error' | null
    /** The reply text so far. */
    text(): string
    /** Closes an open thinking block and returns the final text. An unterminated last line is never read. */
    finish(): string
    /** Reports the usage seen, once a `message_delta` carried it; a stopped or failed stream reports nothing. */
    reportUsage(): void
    /** The stop reason the last `message_delta` carried, if any; a retried stream starts with none. */
    stopReason(): string | undefined
    /** The content blocks read so far; call inputs are parsed now. */
    turn(): ClaudeTurn
    /** The error `feed` raised, as `type: message`. */
    error(): string | undefined
    /** Starts over for another stream: no text, blocks, open thinking block, partial line, usage, stop reason or error. */
    reset(): void
}

/** A stateful line reader of an Anthropic event stream; it reads no request argument or database. */
export function createAnthropicStreamReader(io: AnthropicStreamIo): AnthropicStreamReader {
    let text = ''
    let thinking = false
    // The decoded text after the last LF: at most one unfinished line carried to the next read.
    let tail = ''
    let decoder = new TextDecoder()
    const frames = io.eventStreamFrames ? createAwsEventStreamDecoder() : null
    // Usage of the response being read: `message_start` gives the start, the last `message_delta` the cumulative update.
    let startUsage: unknown = null
    let deltaUsage: unknown = null
    // The provider's stop reason of the response being read, from the last `message_delta` that carried one.
    let stopReason: string | undefined
    // The content blocks in order, each with the pieces of its input, kept beside the display text.
    let blocks: { block: ClaudeContentBlock, json: string, open: boolean }[] = []
    const blockAt = new Map<number, typeof blocks[number]>()
    let ended = false
    let raised: string | undefined

    const applyBlockDelta = (entry: typeof blocks[number], delta: { type?: string, text?: string, thinking?: string, signature?: string, citation?: unknown, partial_json?: string }) => {
        const block = entry.block
        switch(delta?.type){
            case 'text':
            case 'text_delta':
                block.text = (block.text ?? '') + (delta.text ?? '')
                break
            case 'thinking':
            case 'thinking_delta':
                block.thinking = (block.thinking ?? '') + (delta.thinking ?? '')
                break
            case 'signature_delta':
                block.signature = delta.signature
                break
            case 'citations_delta':
                (block.citations ??= []).push(delta.citation)
                break
            case 'input_json_delta':
                entry.json += delta.partial_json ?? ''
                break
        }
    }

    const parseEvent = (e: string): 'overload' | 'error' | undefined => {
        try {
            const parsedData = JSON.parse(e)

            if(parsedData?.type === 'message_start'){
                startUsage = parsedData?.message?.usage ?? null
            }
            if(parsedData?.type === 'message_delta' && parsedData?.usage){
                deltaUsage = parsedData.usage
            }
            if(parsedData?.type === 'message_delta'){
                stopReason = finishReasonOf(parsedData?.delta?.stop_reason) ?? stopReason
            }

            if(parsedData?.type === 'content_block_start' && parsedData.content_block && typeof parsedData.content_block === 'object'){
                const entry = { block: { ...parsedData.content_block as ClaudeContentBlock }, json: '', open: true }
                blocks.push(entry)
                blockAt.set(parsedData.index, entry)
            }
            if(parsedData?.type === 'content_block_stop'){
                const entry = blockAt.get(parsedData.index)
                if(entry){
                    entry.open = false
                }
            }
            if(parsedData?.type === 'message_stop'){
                ended = true
            }

            if(parsedData?.type === 'content_block_delta'){
                const entry = blockAt.get(parsedData.index)
                if(entry){
                    applyBlockDelta(entry, parsedData.delta)
                }
                if(parsedData?.delta?.type === 'text' || parsedData.delta?.type === 'text_delta'){
                    if(thinking){
                        text += "</Thoughts>\n\n"
                        thinking = false
                    }
                    text += parsedData.delta?.text ?? ''
                }

                if(parsedData?.delta?.type === 'thinking' || parsedData.delta?.type === 'thinking_delta'){
                    if(!thinking){
                        text += "<Thoughts>\n"
                        thinking = true
                    }
                    text += parsedData.delta?.thinking ?? ''
                }

                if(parsedData?.delta?.type === 'redacted_thinking'){
                    if(!thinking){
                        text += "<Thoughts>\n"
                        thinking = true
                    }
                    text += '\n{{redacted_thinking}}\n'
                }
            }

            if(parsedData?.type === 'error'){
                const errormsg:string = parsedData?.error?.message
                if(errormsg && errormsg.toLocaleLowerCase().includes('overload') && io.retryOverload?.() === true){
                    return 'overload'
                }
                // An in-band error ends the attempt as a failure: with no reported usage it is not counted.
                io.onFailed?.()
                if(io.raiseErrors){
                    raised = errormsg ? `${parsedData.error.type}: ${errormsg}` : JSON.stringify(parsedData?.error)
                    return 'error'
                }
                text += "Error:" + parsedData?.error?.message
            }
        }
        catch (error) {
        }
    }

    return {
        feed(bytes) {
            if(frames){
                for(const message of frames.feed(bytes)){
                    const json = bedrockFrameEventJson(message)
                    const stop = json === null ? undefined : parseEvent(json)
                    if(stop){
                        return stop
                    }
                }
                return null
            }
            const decoded = decoder.decode(bytes, {stream: true})
            let lines: string[] = []
            if(decoded.includes('\n')){
                lines = (tail + decoded).split('\n')
                tail = lines.pop() ?? ''
            }
            else{
                tail += decoded
            }
            for(const line of lines){
                const stop = line.startsWith('data: ') ? parseEvent(line.slice(6)) : undefined
                if(stop){
                    return stop
                }
            }
            return null
        },
        text() {
            return text
        },
        finish() {
            if(thinking){
                text += "</Thoughts>\n\n"
                thinking = false
            }
            return text
        },
        reportUsage() {
            try {
                if(deltaUsage === null){
                    return
                }
                const usage = mergeAnthropicStreamUsage(startUsage, deltaUsage)
                if(usage){
                    io.onUsage?.(usage)
                }
            } catch (error) {}
        },
        stopReason() {
            return stopReason
        },
        turn() {
            const invalidInputs = new Map<string, string>()
            const parsedBlocks = blocks.map(({ block, json }): ClaudeContentBlock => {
                if(json === ''){
                    return { ...block }
                }
                try {
                    const input: unknown = JSON.parse(json)
                    if(input !== null && typeof input === 'object' && !Array.isArray(input)){
                        return { ...block, input }
                    }
                } catch (error) {}
                invalidInputs.set(block.id ?? '', json)
                return { ...block, input: {} }
            })
            return {
                blocks: parsedBlocks,
                invalidInputs,
                ended,
                openToolUse: blocks.some((entry) => entry.open && entry.block.type === 'tool_use'),
            }
        },
        error() {
            return raised
        },
        reset() {
            thinking = false
            stopReason = undefined
            text = ''
            tail = ''
            startUsage = null
            deltaUsage = null
            blocks = []
            blockAt.clear()
            ended = false
            raised = undefined
            decoder = new TextDecoder()
            frames?.reset()
        },
    }
}

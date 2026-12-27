import { language } from 'src/lang'
import { getDatabase } from 'src/ts/storage/database.svelte'
import { sleep } from 'src/ts/util'
import { callTool, encodeToolCall } from '../mcp/mcp'
import type { RPCToolCallContent } from '../mcp/mcplib'
import type { Claude3Chat, Claude3ContentBlock, Claude3ExtendedChat, Claude3ToolResponseBlock } from './anthropic'
import type { ClaudeContentBlock, ClaudeTurn, ClaudeTurnVerdict } from './anthropicStreamRead'
import { FINISH_REASON_KEY, TOOL_ROUND_KEY } from './finishReason'
import type { RequestDataArgumentExtended, StreamResponseChunk } from './request'
import { imageCallContext, resultImagesOf } from './toolResultImages'
import { beginToolRound, capError, refusedToolContent, runAborted, toolBlockGate, type ToolLoopGate } from './toolLoop'

/**
 * Claude's tool loop for a reply that reaches the caller as a stream, streamed or batched, and the answering of one tool
 * turn that the unstreamed request shares with it. The two ways of sending differ only in their `ClaudeRoundSource`.
 */

/** The most a visible page waits for the end of an owned request that raised an error, before it cancels it. */
const ERROR_SOURCE_WAIT_MS = 2000

export type ClaudeRoundCause = 'follow_up' | 'overload_retry'

/** `repeatable` says that sending the same body again cannot be charged or run twice. */
export type ClaudeOpened = { type: 'opened' } | { type: 'refused', result: string, repeatable: boolean }

export type ClaudeRoundRead =
    | { type: 'done', text: string, turn: ClaudeTurn, stopReason: string | undefined, verdict: ClaudeTurnVerdict }
    /** The provider answered an overload that is to be retried; `text` is the round's text so far, closed. */
    | { type: 'overload', text: string }
    | { type: 'stopped' }
    /** A batch that ended canceled. */
    | { type: 'canceled' }
    /** `text` is the round's text so far. `unread` is a source that raised an error and may still be open. */
    | { type: 'failed', error: unknown, text: string, unread?: { reader: ReadableStreamDefaultReader<Uint8Array>, held: boolean } }

export interface ClaudeRoundIo {
    /** Shows the text of the round so far. */
    report: (text: string, reason: string | undefined) => void
    /** The reader was cancelled or the run aborted. */
    stopped: () => boolean
    /** Aborted when the reader is cancelled. */
    cancelled: AbortSignal
    retryOverload: () => boolean
}

export interface ClaudeRoundSource {
    /** Sends the current body once. */
    open(cause: ClaudeRoundCause): Promise<ClaudeOpened>
    /** Reads the opened round. */
    read(io: ClaudeRoundIo): Promise<ClaudeRoundRead>
    /** Removes the native record of the first request before a later request of the send. */
    retire(): Promise<void>
    /** Cancels whatever is open. Safe to call more than once. */
    cancel(): void
}

/** `work`, or undefined as soon as `cancelled` aborts. */
export function unlessCancelled<T>(work: Promise<T>, cancelled: AbortSignal): Promise<T | undefined> {
    return new Promise<T | undefined>((resolve, reject) => {
        const give = () => resolve(undefined)
        if(cancelled.aborted){
            give()
        }
        else{
            cancelled.addEventListener('abort', give, { once: true })
        }
        work.then(
            (value) => { cancelled.removeEventListener('abort', give); resolve(value) },
            (error: unknown) => { cancelled.removeEventListener('abort', give); reject(error) },
        )
    })
}

/**
 * Reads an errored source to its end, so that its record closes as the server ends it. The wait counts only while the page
 * is visible; when it runs out, or on a Stop, the source is cancelled.
 */
function awaitSourceEnd(reader: ReadableStreamDefaultReader<Uint8Array>, stops: (AbortSignal | null | undefined)[]): Promise<void> {
    return new Promise<void>((resolve) => {
        const page = typeof document === 'undefined' ? null : document
        let timer: ReturnType<typeof setTimeout> | undefined
        let over = false
        const finish = () => {
            if(over){
                return
            }
            over = true
            clearTimeout(timer)
            page?.removeEventListener('visibilitychange', count)
            for(const stop of stops){
                stop?.removeEventListener('abort', giveUp)
            }
            resolve()
        }
        const giveUp = () => {
            reader.cancel().catch(() => {})
            finish()
        }
        const count = () => {
            clearTimeout(timer)
            if(page?.visibilityState !== 'hidden'){
                timer = setTimeout(giveUp, ERROR_SOURCE_WAIT_MS)
            }
        }
        if(stops.some((stop) => stop?.aborted)){
            giveUp()
            return
        }
        for(const stop of stops){
            stop?.addEventListener('abort', giveUp, { once: true })
        }
        page?.addEventListener('visibilitychange', count)
        count()
        void (async () => {
            try {
                while(!over && !(await reader.read()).done){ /* ignored: nothing after the error is used */ }
            } catch (error) {}
            finish()
        })()
    })
}

function toolResultContent(used: RPCToolCallContent[]): Claude3ContentBlock[] {
    return used.map((v): Claude3ContentBlock => {
        switch(v.type){
            case 'text':{
                return {
                    type: 'text',
                    text: v.text,
                }
            }
            case 'image':{
                return {
                    type: 'image',
                    source: {
                        type: 'base64',
                        media_type: v.mimeType,
                        data: v.data
                    }
                }
            }
            default:{
                return {
                    type: 'text',
                    text: `Unsupported tool response type: ${v.type}`
                }
            }
        }
    })
}

/**
 * Appends the assistant turn of `blocks` to `messages`, answers each call and appends one result per call. It returns the
 * gate that ended it early; `messages` then has no results. A finished call is handed to `remember` unless the run stopped.
 */
export async function answerToolTurn(
    arg: RequestDataArgumentExtended,
    messages: Claude3ExtendedChat[],
    blocks: ClaudeContentBlock[],
    options: {
        /** Calls whose input could not be parsed, by id: they are answered with an error and never run. */
        invalid?: Map<string, string>
        stopped?: () => boolean
        remember: (mark: string) => void
    },
): Promise<ToolLoopGate> {
    const response: Claude3Chat = {
        role: 'user',
        content: []
    }

    for(const content of blocks){
        if(messages[messages.length-1].role !== 'assistant'){
            messages.push({
                role: 'assistant',
                content: []
            })
        }
        if(typeof messages[messages.length-1].content === 'string'){
            messages[messages.length-1].content = [{
                type: 'text',
                text: messages[messages.length-1].content as string
            }]
        }

        if(content.type === 'tool_use'){
            const blockGate = options.stopped?.() ? 'aborted' : toolBlockGate(arg)
            if(blockGate !== 'go'){
                return blockGate
            }
            const id = content.id as string
            const name = content.name as string
            const listed = arg.tools?.find((t) => t.name === name)
            const unparsed = options.invalid?.get(id)
            let used: RPCToolCallContent[] | null = null
            let result: Claude3ToolResponseBlock
            if(unparsed !== undefined){
                result = {
                    type: 'tool_result',
                    tool_use_id: id,
                    is_error: true,
                    content: [{ type: 'text', text: JSON.stringify({ INVALID_JSON: unparsed }) }]
                }
            }
            else{
                // A name the request did not advertise is answered, not routed: routing could start a client for it.
                used = listed
                    ? await callTool(name, content.input, {subject: arg.subject, mcpURL: listed.mcpURL, toolLoop: arg.toolLoop, ...imageCallContext(arg.modelInfo)})
                    : refusedToolContent(name)
                result = {
                    type: 'tool_result',
                    tool_use_id: id,
                    content: [...toolResultContent(used), ...resultImagesOf(used).map((image): Claude3ContentBlock => ({
                        type: 'image',
                        source: { type: 'base64', media_type: image.mimeType, data: image.data },
                    }))]
                }
            }
            if(options.stopped?.()){
                return 'aborted'
            }
            response.content.push(result)
            if(used !== null && listed && arg.rememberToolUsage){
                options.remember(await encodeToolCall({
                    call: {
                        id,
                        name,
                        arg: content.input
                    },
                    response: used
                }))
            }
        }

        (messages[messages.length-1] as Claude3Chat).content.push(content as Claude3ContentBlock)
    }

    const followUpGate = options.stopped?.() ? 'aborted' : toolBlockGate(arg)
    if(followUpGate !== 'go'){
        return followUpGate
    }

    messages.push(response)
    return 'go'
}

/**
 * The reply of one Claude request whose first round `source` has already opened. Invariants:
 *  - Every chunk starts with the earlier rounds' text and remembered calls; without `arg.liveRunStream` only the overload
 *    notice follows them instead.
 *  - With `arg.liveRunStream` (a Utility or Hybrid reply) each chunk extends the one before it, except after an overload
 *    that had shown text: the unfinished part leaves at once. A chunk from a tool round to the next text carries
 *    `TOOL_ROUND_KEY`, and the overload notice is never sent.
 *  - A tool runs at most once per call: a retried or repeated request sends the body again and runs nothing.
 *  - A failure keeps the text shown and is raised only once the caller has taken every chunk.
 *  - The loop starts on the first read, so an ignored stream polls nothing and runs no tool.
 *  - `cancel()` settles after the loop has ended and never rejects.
 */
export function claudeRoundStream(options: {
    arg: RequestDataArgumentExtended
    source: ClaudeRoundSource
    messages: Claude3ExtendedChat[]
    runTools: boolean
}): ReadableStream<StreamResponseChunk> {
    const { arg, source, messages, runTools } = options
    const db = getDatabase()
    const cancelled = new AbortController()
    const stopped = () => cancelled.signal.aborted || runAborted(arg)
    let failure: { error: unknown } | null = null
    let loop: Promise<void> | null = null

    const run = async (controller: ReadableStreamDefaultController<StreamResponseChunk>) => {
        // The text and marks of the finished rounds, and the text of the round being read.
        let prefix = ''
        let partial = ''
        let lastSent: string | undefined
        let round = 1
        // Overload refetches and repeats of a refused request, of one round together.
        let retries = 0
        // Set from a tool round or a dropped attempt until the next text; only with `arg.liveRunStream`.
        let marked = false

        const emit = (text: string, reason?: string) => {
            if(cancelled.signal.aborted){
                return
            }
            lastSent = text
            const chunk: StreamResponseChunk = { "0": text }
            if(reason !== undefined){
                chunk[FINISH_REASON_KEY] = reason
            }
            if(marked){
                chunk[TOOL_ROUND_KEY] = '1'
            }
            controller.enqueue(chunk)
        }
        const fail = async (error: unknown, after?: () => Promise<void>) => {
            arg.usageMeter?.markFailed()
            const kept = prefix + partial
            if(kept !== (lastSent ?? '')){
                emit(kept)
            }
            await after?.()
            failure = { error }
        }
        const pause = () => unlessCancelled(sleep(1000), cancelled.signal)
        const open = async (cause: ClaudeRoundCause): Promise<boolean> => {
            while(!stopped()){
                const opened = await source.open(cause)
                if(stopped()){
                    source.cancel()
                    return false
                }
                if(opened.type === 'opened'){
                    return true
                }
                // The refetch of an overloaded first round fails at once, as a refused first request does.
                if((cause === 'overload_retry' && round === 1) || !opened.repeatable || retries >= (db.requestRetrys ?? 0)){
                    await fail(new Error(opened.result))
                    return false
                }
                retries++
                await pause()
            }
            return false
        }

        try {
            for(;;){
                const read = await source.read({
                    report: (text, reason) => {
                        partial = text
                        // A read without text, such as a message opening or a ping, keeps the mark.
                        if(text !== ''){
                            marked = false
                        }
                        emit(prefix + text, reason)
                    },
                    stopped,
                    cancelled: cancelled.signal,
                    retryOverload: () => Boolean(db.antiServerOverloads) && retries < (db.requestRetrys ?? 0),
                })

                if(read.type === 'stopped'){
                    break
                }
                if(read.type === 'overload'){
                    // A refused refetch keeps the text that was shown; a round that showed none keeps none.
                    if(partial !== ''){
                        partial = read.text
                    }
                    if(arg.liveRunStream){
                        // The unfinished part leaves before the wait. `partial` keeps it, so a refused refetch still fails with it.
                        marked = true
                        emit(prefix)
                    }
                    else{
                        emit(prefix + 'Overload detected, retrying...')
                    }
                    retries++
                    await pause()
                    if(stopped()){
                        break
                    }
                    await source.retire()
                    if(!await open('overload_retry')){
                        break
                    }
                    // The retried reply starts from nothing, which also takes away what the dropped attempt left on screen.
                    partial = ''
                    emit(prefix)
                    continue
                }
                if(read.type === 'canceled'){
                    // A tool ran and its follow-up got no answer.
                    if(!stopped() && round > 1){
                        await fail(new Error(language.errors.incompleteResponse))
                    }
                    break
                }
                if(read.type === 'failed'){
                    partial = read.text
                    const unread = read.unread
                    await fail(read.error, unread && (async () => {
                        if(unread.held){
                            await awaitSourceEnd(unread.reader, [cancelled.signal, arg.abortSignal])
                        }
                        else{
                            unread.reader.cancel().catch(() => {})
                        }
                    }))
                    break
                }

                partial = read.text
                if(stopped() || !runTools || read.verdict === 'none' || read.verdict === 'skip'){
                    break
                }
                if(read.verdict === 'cut'){
                    await fail(new Error(language.errors.incompleteResponse))
                    break
                }
                const charged = beginToolRound(arg)
                if(charged !== 'go'){
                    if(charged === 'cap'){
                        await fail(capError(arg.toolLoop))
                    }
                    break
                }
                if(arg.liveRunStream){
                    // A marked chunk leaves before the first tool starts, without the blank line a Stop would keep.
                    marked = true
                    emit(prefix + read.text)
                }
                prefix += read.text
                if(read.text !== '' && !read.text.endsWith('\n\n')){
                    prefix += '\n\n'
                }
                partial = ''
                const answered = await answerToolTurn(arg, messages, read.turn.blocks, {
                    invalid: read.turn.invalidInputs,
                    stopped,
                    remember: (mark) => {
                        prefix += mark
                        emit(prefix)
                    },
                })
                if(answered !== 'go'){
                    if(answered === 'cap'){
                        await fail(capError(arg.toolLoop))
                    }
                    break
                }
                await source.retire()
                round++
                retries = 0
                if(!await open('follow_up')){
                    break
                }
            }
        } catch (error) {
            if(!stopped()){
                await fail(error)
            }
        }
        if(failure === null && !cancelled.signal.aborted){
            controller.close()
        }
    }

    return new ReadableStream<StreamResponseChunk>({
        async pull(controller){
            if(loop === null){
                loop = run(controller).catch((error: unknown) => {
                    failure = { error }
                })
                await loop
            }
            // Erroring a stream drops its queue, so the failure waits for the caller to take what was sent.
            if(failure !== null && controller.desiredSize === 0){
                controller.error(failure.error)
            }
        },
        cancel(){
            cancelled.abort()
            source.cancel()
            return loop ?? undefined
        }
    }, { highWaterMark: 0 })
}

import { alertInput, alertMd, alertNormal, alertSelect, alertToast } from "../alert";
import { sayTTS } from "./tts";
import { stripThoughtsForCopy } from "../chatCopy";
import { risuChatParser } from "../parser/parser.svelte";
import { loadSendModule, peekSendModule } from "./sendChunk";
import { loadLoreBookV3Prompt } from "./lorebook.svelte";
import { runTrigger } from "./triggers";
import { createRunSubject, createSendSubject, isShownChat, registerWork, type Origin, type OriginHint, type RunSubject } from "./chatOrigin";
import { composerWindowFor, notifyChatReleased } from "./generationOwnership.svelte";
import { openChatOf, selectedOwner } from "../chatShell/chatOpen";
import { createRunShared, enterLine, leaveLine, openLineCount, postedKey, setSettlePort, settleRun, type RunOutcome, type RunShared, type TriggerSource } from "./runShared";
import { askTrigger } from "./triggerAsk";
import { withdrawFollowUp } from "./commandFollowUps";
import { sendRefusalIn } from "./sendAdmission";
import { mayStartNestedRun, type NestedRunBudget } from "./triggerLimits";
import { language } from "src/lang";
import { clearSupaMemoryIfEmpty, withSupaRepoint } from "./memory/supaResume";
import { clearAltOnFullClear } from "./chatTree";
import { BUILTIN_COMMANDS, customCommandEntry, findCommand, splitCommandLine, type CommandEntry } from "./commandRegistry";
import { effectOf, failText, generatedCustomHelp, generatedHelp, noteInnerEffect, postLineFollowUps, runShortcut, type CommandLine, type ShortcutCtx } from "./commandShortcuts";
import { activeCustoms, fillSegment, fillSlots, findActiveCustom, type ActiveCustom } from "./customCommands";
import * as composerDrafts from "./composerDrafts.svelte";
import { liveMember, memberName } from "./groupMembers";
import { DBState } from "../stores.svelte";
import type { Message } from "../storage/database.svelte";

/**
 * Whether a line posts its message and then asks for replies: no send holds the chat, no native reply targets it and no window
 * is open in it, unless the line is the work that opened the composer's window.
 */
function generatesIn(line: CommandLine): boolean {
    const chatKey = { chaId: line.subject.origin.chaId, chatId: line.subject.origin.chatId }
    return sendRefusalIn(chatKey) === null && (line.ownsWindow === true || !composerWindowFor(chatKey))
}

/**
 * Where a command line came from: the user's own composer, or a trigger's
 * `command` effect. A context that does not say is a trigger's, so a caller
 * that forgets the field never gains the user's reach.
 */
export type CommandSource = 'user' | 'trigger'

export function commandSourceOf(ctx: { source?: CommandSource }): CommandSource {
    return ctx.source ?? 'trigger'
}

/** The nesting state a command line's `/trigger` reads and advances (see `CommandContext.recursion`). */
export type CommandRecursion = { count: number, depth?: number, nestedRuns?: NestedRunBudget }

/**
 * What a command line runs against. Every field is fixed when the line
 * starts; the chat itself is found again by id at each command, segment or
 * write, never through the selection and never through an object held across
 * an `await`.
 */
export interface CommandContext {
    /** The chat the line acts on. */
    origin: Origin
    /**
     * The objects `origin` was read through: with them a chat whose id has
     * more than one holder resolves to the one the line started from, and
     * without them it does not resolve and the line stops.
     */
    hint?: OriginHint
    /** When aborted, the line stops before its next command or `/multisend` segment. */
    signal?: AbortSignal
    /**
     * True when the line is the work that opened the composer's window, or is
     * nested under it, so its `/multisend` answers each segment while that
     * window is open.
     */
    ownsWindow?: boolean
    /**
     * The invoking run's `recursiveCount`: the count it was started with, plus
     * one for every run it has since started through `runtrigger`,
     * `v2RunTrigger` or `/trigger`.
     * Shared by reference, so every nested run started from the same run
     * draws from one budget. A line with none starts from a count of 0 that
     * its own `/trigger`s share.
     * `depth` and `nestedRuns` are the invoking run's nesting depth and the
     * nested-run total of its top-level run (`./triggerLimits`); a line with
     * none is at depth 0 and starts a total of its own.
     */
    recursion?: CommandRecursion
    /**
     * Whether the trigger that runs the line is held to the low-level bounds
     * instead of the normal limit. `runtrigger` and `v2RunTrigger` apply the
     * same check (`./triggerLimits`).
     */
    lowLevelAccess?: boolean
    /**
     * Called at the start of every command that can change chat state or the composer draft, before
     * anything is awaited, whether or not that command then changes anything.
     */
    noteWrite?: () => void
    /**
     * Where the line came from; see `commandSourceOf`. The composer says
     * 'user' and a trigger's command effect says 'trigger'.
     */
    source?: CommandSource
    /**
     * Receives the text of `/setinput`, which the composer puts back as the
     * draft once the line ends. Without it (a trigger's line) the command
     * writes the origin chat's composer draft itself.
     */
    setInput?: (text: string) => void
    /**
     * Receives the line object when the line starts, so the composer can read
     * which top-level segment failed and which commands had run by then.
     */
    onLine?: (line: CommandLine) => void
    /**
     * The state of the run this line belongs to. The run's creator (the composer, `runTrigger`) passes it down so every
     * nested line shares one ask memo, denial and switch; a line given none is its own run and settles it at its end.
     */
    shared?: RunShared
    /** The trigger whose effect runs the line, which a prompt names; a trigger line without one is refused. */
    triggerSource?: TriggerSource
}

// The switch and the follow-up releases `settleRun` applies are done through these; registered here so the run state
// module itself imports nothing that loads the app. Each is looked up when used.
setSettlePort({
    selectedOwner: () => selectedOwner(),
    openChatOf: (owner, chat) => openChatOf(owner, chat),
    isShown: (target) => isShownChat(target),
    skipped: (chatName) => alertToast(language.slashNoticeSwitchSkipped(chatName)),
    release: (target) => notifyChatReleased(target),
    withdraw: (target, followUp) => withdrawFollowUp(target, followUp),
})

// Every command whose registry entry does not write changes no chat state:
// `/speak`, `/echo`, `/popup`, `/pass`, `/input`, `/buttons`, `/len`,
// `/getvar`, `/?` and an unknown command. `/setinput` writes the composer's
// draft and so is a writing command.

export { splitCommandLine }

export async function processMultiCommand(command:string, ctx:CommandContext) {
    const shared = ctx.shared ?? createRunShared(ctx.origin, ctx.signal)
    const own = !ctx.shared
    let line: CommandLine | null = null
    let result: false | string = false
    // The line is open from here to its `finally`, however it exits: the page-wide count is what keeps a switch from
    // being applied under any line.
    enterLine()
    try {
        let pipe = ''
        const splited = splitCommandLine(command)
        console.log(splited.map((segment) => segment.text))
        const subject = ctx.hint ? createSendSubject(ctx.origin, ctx.hint) : createRunSubject(ctx.origin)
        const recursion: CommandRecursion = ctx.recursion ?? { count: 0 }
        // The state every command of this line reads. `subject`, `hint` and
        // `ownsWindow` start as the line's chat; `/new` and `/chat` move all three
        // (and set `switchTo`) to the chat they name. Further fields are written while it runs:
        // `failedAt` by the failure path of a command, `ran`, `ranAt`, `inside`
        // and `pending` by the dispatcher below and `followUps` by
        // `postFollowUpCommand` in `commandShortcuts.ts`.
        const started: CommandLine = {
            subject,
            hint: ctx.hint,
            ownsWindow: ctx.ownsWindow,
            failedAt: null,
            ran: [],
            ranAt: [],
            followUps: [],
            inside: { segment: -1, name: '', ran: [], setInput: false, deferred: false },
            pending: [],
            shared,
            switchTo: null,
        }
        line = started
        ctx.onLine?.(started)
        for(let i = 0; i<splited.length; i++){
            const segmentResult = await processCommand(splited[i].text.trim(), pipe, ctx, started, i, recursion)
            console.log(pipe)
            if(segmentResult === false){
                return false
            }
            else{
                pipe = segmentResult
            }
        }
        // A follow-up is posted only by a line that ended well and was not stopped.
        if(started.followUps.length > 0 && !ctx.signal?.aborted){
            for(const posted of await postLineFollowUps(started, ctx.signal)){
                shared.posted.set(postedKey(posted.target), posted)
            }
        }
        result = pipe
        return pipe
    }
    finally {
        let outcome: RunOutcome = 'ok'
        try {
            const switchTo = (line as CommandLine | null)?.switchTo ?? null
            if(ctx.signal?.aborted){
                outcome = 'aborted'
            }
            else if(result === false){
                shared.failed = true
                outcome = 'failed'
                if(switchTo){
                    alertToast(language.slashNoticeSwitchSkipped(switchTo.chat.name))
                }
            }
            else if(switchTo){
                // Only a line with no other line open records the switch; a line inside another line (through
                // `/trigger`, `runtrigger` or a send) only names the chat it made.
                if(openLineCount() === 1){
                    shared.switchTo = switchTo
                }
                else if(!(switchTo.owner === selectedOwner() && switchTo.owner.chats[switchTo.owner.chatPage] === switchTo.chat)){
                    // A chat already on screen needs no notice that the switch was skipped.
                    alertToast(language.slashNoticeSwitchSkipped(switchTo.chat.name))
                }
            }
        }
        finally {
            leaveLine()
        }
        if(own){
            settleRun(shared, outcome)
        }
    }
}

/**
 * The name a name-taking command reads from its argument text: one surrounding quote pair is stripped and what is inside
 * kept verbatim; an unquoted name has its runs of spaces collapsed, as the unquoted parse joins its tokens. An empty
 * name falls back to the pipe.
 */
function nameArgOf(rawArg:string, pipe:string):string{
    let name = rawArg.trim()
    if(name.length >= 2 && name.startsWith('"') && name.endsWith('"')){
        name = name.slice(1, -1)
    }
    else{
        name = name.replace(/ {2,}/g, ' ')
    }
    name = name.replace('{{pipe}}', pipe).replace('{{slot}}', pipe)
    return name === '' ? pipe : name
}

/** What the segment's command is called in the notice that names the commands that already ran. */
function ranNameOf(entry: CommandEntry | null, command:string):string{
    return entry ? `/${entry.names[0]}` : command.split(' ')[0]
}

async function processCommand(command:string, pipe:string, ctx:CommandContext, line:CommandLine, index:number, recursion:CommandRecursion):Promise<false | string>{
    const parsed = commandParser(command, pipe)
    // Read before the command awaits anything: a custom stays the one this segment started as.
    const custom = parsed.entry === null ? findActiveCustom(DBState.db.slashCommands, parsed.commandName, parsed.slashed) : null
    const inside = { segment: index, name: custom ? `/${custom.name}` : '', ran: [] as string[], setInput: false, deferred: false }
    line.inside = inside
    const deferredBefore = line.followUps.length
    const result = await runCommand(command, pipe, ctx, line, index, recursion)
    if(result === false){
        return result
    }
    if(!custom){
        // A deferred follow-up has not run yet, so it is not named as run.
        if(effectOf(parsed.entry, line.followUps.length > deferredBefore) !== 'deferred'){
            line.ran.push(ranNameOf(parsed.entry, command))
            line.ranAt.push(index)
        }
        return result
    }
    // A custom counts as run exactly when something inside it ran. One that only wrote the draft counts as a typed
    // `/setinput`, and one that only deferred a follow-up counts as nothing, so the put-back walks back over either.
    if(inside.ran.length > 0){
        line.ran.push(`/${custom.name}`)
        line.ranAt.push(index)
    }
    else if(inside.setInput){
        line.ran.push('/setinput')
        line.ranAt.push(index)
    }
    if(inside.setInput || inside.deferred){
        line.pending.push({ segment: index, name: `/${custom.name}` })
    }
    return result
}

async function runCommand(command:string, pipe:string, ctx:CommandContext, line:CommandLine, index:number, recursion:CommandRecursion):Promise<false | string>{
    const subject = line.subject
    // A cancelled line, or one whose chat is gone (or ambiguous with no hint
    // to tell the holders apart), runs nothing more.
    if(ctx.signal?.aborted){
        return false
    }
    const resolved = subject.resolve()
    if(!resolved){
        return false
    }
    const currentChar = resolved.owner
    let {entry, arg, namedArg, rawArg, commandName, slashed} = commandParser(command, pipe)

    if(entry?.writes || entry?.writesWhen?.(arg || pipe)){
        ctx.noteWrite?.()
    }

    // The failure path of a new command: the reason in a toast, the line stopped at this top-level segment.
    const fail: ShortcutCtx['fail'] = (key, args, options) => {
        if(!options?.silent){
            alertToast(failText(key, args))
        }
        line.failedAt ??= index
        return false
    }

    // A built-in always matches first. The argument is not CBS-parsed here: a custom reads the text as typed, and the
    // command it expands to parses its own argument once.
    if(!entry){
        const custom = findActiveCustom(DBState.db.slashCommands, commandName, slashed)
        if(custom){
            ctx.noteWrite?.()
            return runCustom(custom, rawArg, pipe, ctx, line, index, recursion, fail)
        }
    }

    // A name is the whole argument text: `=` and `|` inside it stay part of it.
    if(entry?.readsName){
        arg = nameArgOf(rawArg, pipe)
    }

    if(!arg){
        arg = pipe
    }

    arg = risuChatParser(arg, {
        chara: currentChar.type === 'character' ? currentChar : null,
        subject
    })

    const namedArgKeys = Object.keys(namedArg)
    for(const key of namedArgKeys){
        namedArg[key] = risuChatParser(namedArg[key], {
            chara: currentChar.type === 'character' ? currentChar : null,
            subject
        })
    }

    if(entry && !entry.upstream){
        const source = commandSourceOf(ctx)
        return runShortcut(entry, arg, pipe, {
            source,
            line,
            segment: index,
            signal: ctx.signal,
            fail,
            ask: (askEntry, resolvedLine) => source === 'user' ? true : askTrigger(askEntry, resolvedLine, {
                shared: line.shared,
                from: ctx.triggerSource,
                subject: line.subject,
                signal: ctx.signal,
            }),
        })
    }

    switch(entry?.id){
        //STScript compatibility commands
        case 'input':{
            pipe = await alertInput(arg)
            return pipe
        }
        case 'echo':
        case 'popup':{
            alertNormal(arg)
            return pipe
        }
        case 'pass':{
            pipe = arg
            return pipe
        }
        case 'buttons': {
            if(namedArg.labels){
                try {
                    const JSONLabels = JSON.parse(namedArg.labels)
                    if(Array.isArray(JSONLabels)){
                        pipe = await alertSelect(JSONLabels)
                    }
                } catch (error) {}
            }
            return pipe
        }
        case 'setinput': {
            // The value is the parsed argument, falling back to the pipe; the
            // pipe itself passes on unchanged.
            if(ctx.setInput){
                ctx.setInput(arg)
            }
            else{
                composerDrafts.write({ chaId: subject.origin.chaId, chatId: subject.origin.chatId }, (record) => {
                    record.messageInput = arg
                })
            }
            return pipe
        }
        case 'speak': {
            if(currentChar.type === 'character'){
                await sayTTS(currentChar, stripThoughtsForCopy(arg), { signal: ctx.signal })
                return pipe
            }
            if(currentChar.type === 'group'){
                // The voice is the member who said the last reply; an empty
                // argument speaks that reply. With no such member nothing is spoken.
                const lastReply = resolved.chat.message.findLast((message) => message.role === 'char')
                const member = lastReply?.saying ? liveMember(DBState.db.characters, lastReply.saying) : null
                if(!lastReply || !member){
                    return pipe
                }
                await sayTTS(member, stripThoughtsForCopy(arg === '' ? lastReply.data : arg), { signal: ctx.signal })
                return pipe
            }
            return pipe
        }
        case 'send': {
            resolved.chat.message.push({
                role: "user",
                data: arg
            })
            subject.mark('chat')
            return pipe
        }
        case 'sendas': {
            const message:Message = {
                role: "char",
                data: arg
            }
            const speaker = namedArg.name
            if(speaker){
                // A group member by display name (first match in the group's
                // order) speaks as that member; any other name is a label.
                const memberId = currentChar.type === 'group'
                    ? currentChar.characters.find((id) => memberName(DBState.db.characters, currentChar, id) === speaker)
                    : undefined
                if(memberId !== undefined){
                    message.saying = memberId
                }
                else{
                    message.name = speaker
                }
            }
            resolved.chat.message.push(message)
            subject.mark('chat')
            return pipe
        }
        case 'comment': {
            //works differently, but its close enough
            const addition = `<Comment>\n${arg}\n</Comment>`
            const last = resolved.chat.message.at(-1)
            if(last){
                last.data += addition
                subject.mark()
            }
            return pipe
        }
        case 'cut':{
            const chat = resolved.chat
            const spec = arg.trim()
            if(/^-?\d+$/.test(spec)){
                let index = parseInt(spec, 10)
                if(index < 0){
                    index += chat.message.length
                }
                if(index >= 0 && index < chat.message.length){
                    withSupaRepoint(chat, () => {
                        chat.message = chat.message.filter((_, i) => i !== index)
                    })
                    subject.mark()
                }
            }
            else if(/^\d+\s*-\s*\d+$/.test(spec)){
                const [start, end] = spec.split('-').map((part) => parseInt(part.trim(), 10))
                if(start < end){
                    withSupaRepoint(chat, () => {
                        chat.message = chat.message.filter((_, i) => i < start || i >= end)
                    })
                    subject.mark()
                }
            }
            else{ //For risu, doesn'ts work for STScript
                const id = spec
                const kept = chat.message.filter((e)=>e.chatId !== id)
                if(kept.length !== chat.message.length){
                    withSupaRepoint(chat, () => {
                        chat.message = kept
                    })
                    subject.mark()
                }
            }
            return pipe
        }
        case 'del': {
            const chat = resolved.chat
            const spec = arg.trim()
            if(/^\d+$/.test(spec)){
                const size = parseInt(spec, 10)
                if(size > 0){
                    withSupaRepoint(chat, () => {
                        chat.message = chat.message.slice(0, Math.max(0, chat.message.length - size))
                    })
                    subject.mark()
                }
            }
            return pipe
        }
        case 'len':{
            try {
                const parsed = JSON.parse(arg)
                if(Array.isArray(parsed)){
                    pipe = parsed.length.toString()
                }
            } catch (error) {}
            return pipe
        }
        case 'multisend':{
            const splited = arg.split('|||')
            let clearMode = false
            if(splited[0] && splited[0].trim() === 'clear'){
                clearMode = true
                splited.shift()
            }
            // Read once, before the first push. Replies are generated only
            // when no send holds this chat, no native reply targets it and no
            // window is open in it, unless this line is the work that opened
            // the composer's window. While it runs, either an enclosing send
            // holds the chat throughout, or nothing can take it: no task runs
            // between one segment's settling and the next push. Another
            // chat's work does not matter here.
            // A line that would generate loads the send module first, so the read below stays synchronous with the first push.
            // A line aborted during the load posts nothing: the loop's own abort check ends it before its first push.
            if(peekSendModule() === null && generatesIn(line)){
                await loadSendModule()
            }
            const generates = generatesIn(line)
            // A generating line has the module loaded by the check above.
            const sendModule = generates ? peekSendModule() : null
            for(const e of splited){
                if(ctx.signal?.aborted){
                    break
                }
                const target = subject.resolve()
                if(!target){
                    break
                }
                if(clearMode){
                    const hadMessages = target.chat.message.length > 0
                    target.chat.message = []
                    clearSupaMemoryIfEmpty(target.chat)
                    if(hadMessages){
                        clearAltOnFullClear(target.chat)
                    }
                }
                target.chat.message.push({
                    role: 'user',
                    data: e
                })
                subject.mark()
                if(sendModule && !(await sendModule.sendChat(-1, { origin: subject.origin, originHint: line.hint, signal: ctx.signal }))){
                    break
                }
            }
            return ''
        }
        case 'setvar':{
            const chat = resolved.chat
            chat.scriptstate = chat.scriptstate ?? {}
            chat.scriptstate['$' + namedArg['key']] = arg

            subject.mark()
            return ''
        }
        case 'addvar':{
            const chat = resolved.chat
            chat.scriptstate = chat.scriptstate ?? {}
            const current = chat.scriptstate['$' + namedArg['key']]
            const base = current === undefined || current === null ? 0 : Number(current)
            chat.scriptstate['$' + namedArg['key']] = (base + Number(arg)).toString()

            subject.mark()
            return ''
        }
        case 'getvar':{
            const value = resolved.chat.scriptstate?.['$' + namedArg['key']]
            pipe = value === undefined || value === null ? 'null' : value.toString()
            return pipe
        }
        case 'test_lorebook':{
            const p = await loadLoreBookV3Prompt(subject)
            console.log(p)
            alertNormal(p.actives.map((e)=>e.prompt).join('§'))
            return JSON.stringify(p)
        }
        case 'trigger':{
            if(currentChar.type === 'group'){
                return pipe
            }
            const depth = recursion.depth ?? 0
            recursion.nestedRuns ??= { used: 0 }
            if(!mayStartNestedRun(ctx.lowLevelAccess ?? false, recursion.count, depth, recursion.nestedRuns)){
                return pipe
            }
            recursion.count++
            recursion.nestedRuns.used++
            const workHandle = registerWork(subject.origin)
            try {
                await runTrigger(currentChar, 'manual', {
                    chat: resolved.chat,
                    manualName: arg,
                    origin: subject.origin,
                    recursiveCount: recursion.count,
                    nestingDepth: depth + 1,
                    nestedRuns: recursion.nestedRuns,
                    signal: ctx.signal,
                    ownsWindow: line.ownsWindow,
                    shared: line.shared,
                });
            } finally {
                workHandle.end()
            }
            return pipe
        }
        case '?':{
            alertMd(language.slashCommandHelp + generatedHelp(BUILTIN_COMMANDS) + generatedCustomHelp(activeCustoms(DBState.db.slashCommands, 'chat')))
            return 'help'
        }


    }
    return false
}


const MAX_EXPANSION_DEPTH = 3
const MAX_EXPANSIONS_PER_RUN = 16

/**
 * Runs a custom command on the line it was typed in: the same `line`, `ctx`, `recursion` and `shared`, through
 * `runCommand`, so a `/new` inside it switches at the end of the outer line and every inner command asks for itself.
 * Every inner command reports the outer segment `index`, so a failure puts the line back from the custom. `pipe` goes
 * in as the first inner pipe and the last one comes out.
 */
async function runCustom(custom:ActiveCustom, rawArg:string, pipe:string, ctx:CommandContext, line:CommandLine, index:number, recursion:CommandRecursion, fail:ShortcutCtx['fail']):Promise<false | string>{
    const shared = line.shared
    if(shared.depth >= MAX_EXPANSION_DEPTH || shared.expansions >= MAX_EXPANSIONS_PER_RUN){
        return fail('slashFailCustomLimit', [custom.name])
    }
    shared.expansions++
    shared.depth++
    try {
        if(custom.kind === 'text'){
            return await runTextCustom(custom, rawArg, ctx, line)
        }
        // The stored text is split first and slots are filled inside each segment's argument afterwards, so a
        // typed value never adds, removes or renames a segment.
        let innerPipe = pipe
        for(const segment of splitCommandLine(custom.expansion)){
            if(ctx.signal?.aborted){
                return false
            }
            const text = fillSegment(segment.text.trim(), rawArg)
            const parsed = commandParser(text, innerPipe)
            const innerCustom = parsed.entry === null && findActiveCustom(DBState.db.slashCommands, parsed.commandName, parsed.slashed) !== null
            if(parsed.entry === null && !innerCustom){
                return fail('slashFailCustomUnknown', [`/${custom.name}`, text.split(' ').find((token) => token !== '') ?? text])
            }
            const deferredBefore = line.followUps.length
            const result = await runCommand(text, innerPipe, ctx, line, index, recursion)
            if(result === false){
                return false
            }
            // A custom inside this one records what ran inside itself.
            if(!innerCustom){
                noteInnerEffect(line, ranNameOf(parsed.entry, text), effectOf(parsed.entry, line.followUps.length > deferredBefore))
            }
            innerPipe = result
        }
        return innerPipe
    }
    finally {
        shared.depth--
    }
}

/**
 * A text custom outside the composer's one-segment line: its text is posted to the line's chat as a message, never
 * through `/multisend` (no `clear`, no `|||` split). A trigger's line asks first.
 */
async function runTextCustom(custom:ActiveCustom, rawArg:string, ctx:CommandContext, line:CommandLine):Promise<false | string>{
    if(commandSourceOf(ctx) === 'trigger'){
        // The result is awaited before it is tested: a pending promise is truthy.
        const yes = await askTrigger(customCommandEntry(custom.name), `/${custom.name} ${rawArg.trim()}`.trimEnd(), {
            shared: line.shared,
            from: ctx.triggerSource,
            subject: line.subject,
            signal: ctx.signal,
        })
        if(!yes){
            return false
        }
    }
    const subject = line.subject
    // A line that would generate loads the send module before the chat is resolved and the rule below is read, so those
    // reads stay synchronous with the post.
    if(peekSendModule() === null && generatesIn(line)){
        await loadSendModule()
        if(ctx.signal?.aborted){
            return false
        }
    }
    const resolved = subject.resolve()
    if(!resolved){
        return false
    }
    // Replies are generated under the rule `/multisend` uses, read before the post.
    const generates = generatesIn(line)
    // A generating line has the module loaded by the check above.
    const sendModule = generates ? peekSendModule() : null
    resolved.chat.message.push({
        role: 'user',
        data: fillSlots(custom.expansion, rawArg),
    })
    subject.mark()
    if(sendModule){
        await sendModule.sendChat(-1, { origin: subject.origin, originHint: line.hint, signal: ctx.signal })
    }
    noteInnerEffect(line, `/${custom.name}`, 'ran')
    return ''
}

/**
 * The `key="value with spaces"` arguments of `rawArg` for the allowed keys and
 * what is left of it, or null when it holds no complete quoted pair that opens
 * a named argument of an allowed key.
 * Quotes elsewhere in the text stay in it, and the rest splits on single
 * spaces exactly as the unquoted parse does.
 */
function parseQuotedNamed(rawArg:string, keys:readonly string[]):{ named: {[key:string]:string}, tokens: string[] } | null {
    const named:{[key:string]:string} = {}
    const tokens:string[] = []
    let found = false
    let i = 0
    while(i < rawArg.length){
        if(rawArg[i] === ' '){
            i++
            continue
        }
        const open = /^([^\s="]+)="/.exec(rawArg.slice(i))
        if(open && keys.includes(open[1])){
            const valueStart = i + open[0].length
            const close = rawArg.indexOf('"', valueStart)
            if(close !== -1 && (close + 1 === rawArg.length || rawArg[close + 1] === ' ')){
                named[open[1]] = rawArg.slice(valueStart, close)
                found = true
                i = close + 1
                continue
            }
        }
        let end = rawArg.indexOf(' ', i)
        if(end === -1){
            end = rawArg.length
        }
        tokens.push(rawArg.slice(i, end))
        i = end
    }
    return found ? { named, tokens } : null
}

export function commandParser(command:string, pipe:string){
    const slashed = command.startsWith('/')
    if(slashed){
        command = command.slice(1)
    }
    const sliced = command.split(' ').filter((e)=>e!='')
    const commandName = sliced[0]
    const entry:CommandEntry | null = findCommand(commandName, 'chat', slashed)
    const nameEnd = commandName === undefined ? command.length : command.indexOf(commandName) + commandName.length
    const rawArg = command.slice(nameEnd)
    let argArray:string[] = []
    let namedArg:{[key:string]:string} = {}
    const quoted = entry && entry.quotedNamed.length > 0 ? parseQuotedNamed(rawArg, entry.quotedNamed) : null
    const tokens = quoted ? quoted.tokens : sliced.slice(1)
    if(quoted){
        namedArg = quoted.named
    }
    for(const token of tokens){
        if(token.includes('=')){
            const [key, value] = token.split('=')
            namedArg[key] = value
        }
        else{
            argArray.push(token)
        }
    }
    const arg = argArray.join(' ')
        .replace('{{pipe}}', pipe) //STScript compatibility
        .replace('{{slot}}', pipe) //Risu default
    return {commandName, arg, namedArg, rawArg, slashed, entry}

}
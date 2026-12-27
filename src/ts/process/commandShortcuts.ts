import { get } from 'svelte/store'
import { alertConfirm, alertToast } from '../alert'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { DBState } from '../stores.svelte'
import { createSendSubject, originOf, type OriginHint, type RunSubject } from './chatOrigin'
import type { CommandEntry } from './commandRegistry'
import type { CustomView } from './customCommands'
import type { CommandSource } from './command'
import { postFollowUp, type ChatTarget, type FollowUpAction } from './commandFollowUps'
import type { PostedFollowUp, RunShared, SwitchTarget } from './runShared'
import { isArchivedChat } from '../chatShell/chatListModel'
import { fillMissingChatSlotId } from './chatIds'
import { markCharacterForSave } from '../storage/characterSaveMarks'
import type { Chat, character, groupChat } from '../storage/database.svelte'
import { chroMemoryOn } from './memory/memoryEngine'
import { openMemoryPanel } from './memory/memoryPanel'
import { sendRefusalIn } from './sendAdmission'
import { chroMemoryDiscarded, chroMemoryTrace } from './memory/chroMemory/traceStore'

/**
 * The chat-surface commands the fork added: `/memory`, `/memory rebuild`,
 * `/reroll`, `/continue`, `/persona`, `/preset`, `/model`, `/new` and `/chat`. They match only
 * when slashed. A failure goes through `ctx.fail`, which names the reason in a
 * toast and stops the line; a refusal of a trigger's line (`ctx.ask` false) is
 * silent and stops the line without putting anything back.
 */

/** A follow-up a line posts once it has ended well: it runs after the chat's holds release. */
export interface PendingFollowUp {
    action: FollowUpAction
    source: CommandSource
    /** The top-level segment that asked for it. */
    segment: number
    /** The chat that was the line's subject at that segment; the follow-up acts on it or is dropped. */
    target: ChatTarget
}

/**
 * State of one command line, built by `processMultiCommand` and read by every
 * command of the line. `failedAt` is the top-level segment that failed, `ran`
 * the commands that completed before it (a deferred follow-up is not one of
 * them) and `ranAt` their segments. `/new` and `/chat` move `subject`, `hint`
 * and `ownsWindow` to the chat they name and record it in `switchTo`; the
 * shown chat itself moves only when the run ends (`settleRun`).
 * `inside` is what the commands inside the current top-level segment's custom
 * command did, and `pending` names each custom segment that ended well with a
 * draft value or a follow-up still to take effect; both exist for the put-back.
 */
export interface CommandLine {
    subject: RunSubject
    hint: OriginHint | undefined
    ownsWindow: boolean | undefined
    failedAt: number | null
    ran: string[]
    ranAt: number[]
    followUps: PendingFollowUp[]
    inside: InsideRecord
    pending: PendingEffect[]
    shared: RunShared
    switchTo: SwitchTarget | null
}

/** What happened inside the custom command of one top-level segment, at any depth. A segment that is no custom leaves it empty. */
export interface InsideRecord {
    segment: number
    /** `/name` of the custom the segment typed, or '' when it typed none. */
    name: string
    /** The commands that ran inside it, in order. */
    ran: string[]
    /** A `/setinput` ran inside it. */
    setInput: boolean
    /** A `/reroll` or `/continue` was deferred inside it. */
    deferred: boolean
}

/** A custom segment that ended well but left a draft value or a deferred follow-up that only takes effect if the line goes on. */
export interface PendingEffect {
    segment: number
    name: string
}

export type InnerEffect = 'ran' | 'deferred' | 'setinput'

/** How a command that returned non-false counts: deferred when it queued a follow-up, `/setinput` for the draft, else ran. */
export function effectOf(entry: CommandEntry | null, deferredSomething: boolean): InnerEffect {
    if (deferredSomething) {
        return 'deferred'
    }
    return entry?.id === 'setinput' ? 'setinput' : 'ran'
}

/** Records what a command inside a custom did on the current segment's record. */
export function noteInnerEffect(line: CommandLine, name: string, kind: InnerEffect): void {
    if (kind === 'ran') {
        line.inside.ran.push(name)
    }
    else if (kind === 'setinput') {
        line.inside.setInput = true
    }
    else {
        line.inside.deferred = true
    }
}

/** The language keys a failure may name. Every one is a string or a function of at most two strings. */
export type FailKey =
    | 'slashReasonBusy'
    | 'slashFailNoMatch'
    | 'slashFailAmbiguous'
    | 'slashFailNoName'
    | 'slashFailMemoryArg'
    | 'slashFailNoPanel'
    | 'slashFailOffScreen'
    | 'slashFailArchived'
    | 'slashFailColdChat'
    | 'slashFailCustomLimit'
    | 'slashFailCustomUnknown'

type FailText = string | ((first: string, second: string) => string)

export function failText(key: FailKey, args: readonly string[] = []): string {
    const text: FailText = language[key]
    return typeof text === 'function' ? text(args[0] ?? '', args[1] ?? '') : text
}

export interface FailOptions {
    silent?: boolean
}

export interface ShortcutCtx {
    source: CommandSource
    line: CommandLine
    /** The top-level segment this command is. */
    segment: number
    signal?: AbortSignal
    fail: (key: FailKey, args?: readonly string[], options?: FailOptions) => false
    /** Whether the line may run `entry`: always for a typed line, a trigger's after its ask. Callers await the result. */
    ask: (entry: CommandEntry, resolvedLine: string) => boolean | Promise<boolean>
}

export type NameMatch<T> =
    | { kind: 'one', value: T }
    | { kind: 'none' }
    | { kind: 'many', labels: string[] }

/**
 * The one item `query` names: an exact name beats a unique prefix, which beats
 * a unique substring, all case-insensitive. Two items at the winning tier (an
 * ambiguous prefix, or duplicate exact names) match none of them.
 */
export function matchName<T>(items: readonly { label: string, value: T }[], query: string): NameMatch<T> {
    const wanted = query.trim().toLowerCase()
    const tiers: ((label: string) => boolean)[] = [
        (label) => label === wanted,
        (label) => label.startsWith(wanted),
        (label) => label.includes(wanted),
    ]
    for (const test of tiers) {
        const found = items.filter((item) => test(item.label.toLowerCase()))
        if (found.length === 1) {
            return { kind: 'one', value: found[0].value }
        }
        if (found.length > 1) {
            return { kind: 'many', labels: found.map((item) => item.label) }
        }
    }
    return { kind: 'none' }
}

const CANDIDATES_SHOWN = 5

function listed(labels: readonly string[]): string {
    const shown = labels.slice(0, CANDIDATES_SHOWN).map((label) => `"${label}"`).join(', ')
    return labels.length > CANDIDATES_SHOWN ? `${shown}, ...` : shown
}

function chatKeyOf(subject: RunSubject): { chaId: string, chatId: string } {
    return { chaId: subject.origin.chaId, chatId: subject.origin.chatId }
}

/** Resolves a typed name to one item or fails the line with the reason. */
function pick<T>(ctx: ShortcutCtx, kind: string, name: string, items: readonly { label: string, value: T }[]): { value: T } | false {
    const found = matchName(items, name)
    if (found.kind === 'one') {
        return { value: found.value }
    }
    if (found.kind === 'many') {
        return ctx.fail('slashFailAmbiguous', [name, listed(found.labels)])
    }
    return ctx.fail('slashFailNoMatch', [kind, name])
}

async function memoryCommand(ctx: ShortcutCtx, arg: string, pipe: string): Promise<false | string> {
    const sub = arg.trim().toLowerCase()
    if (sub === 'rebuild') {
        return rebuildMemory(ctx, pipe)
    }
    if (sub !== '') {
        return ctx.fail('slashFailMemoryArg', [arg.trim()])
    }
    // The panels read the chat on screen, so the subject chat must be that one.
    const { isChatOnScreenOrInTray } = await import('./chatOnScreen.svelte')
    const resolved = ctx.line.subject.resolve()
    if (!resolved || !isChatOnScreenOrInTray(ctx.line.subject.origin)) {
        return ctx.fail('slashFailOffScreen')
    }
    if (!openMemoryPanel(resolved.owner, resolved.chat)) {
        return ctx.fail('slashFailNoPanel')
    }
    return pipe
}

async function rebuildMemory(ctx: ShortcutCtx, pipe: string): Promise<false | string> {
    const key = chatKeyOf(ctx.line.subject)
    if (sendRefusalIn(key) !== null) {
        return ctx.fail('slashReasonBusy')
    }
    const indexKey = `${key.chaId}:${key.chatId}`
    const trace = get(chroMemoryTrace)
    const hasIndex = trace !== null && trace.chatKey === indexKey && get(chroMemoryDiscarded) !== indexKey
    if (!chroMemoryOn(DBState.db) || !hasIndex) {
        alertToast(language.slashNoticeNothingToRebuild)
        return pipe
    }
    // A trigger's line was confirmed by its ask before this ran; the engine's own confirm is for the typed line.
    if (ctx.source === 'user' && !await alertConfirm(language.slashConfirmRebuild, { signal: ctx.signal })) {
        return ctx.fail('slashReasonBusy', [], { silent: true })
    }
    if (ctx.signal?.aborted) {
        return false
    }
    // The confirm is open for as long as the user takes: a reply may have started meanwhile.
    if (sendRefusalIn(key) !== null) {
        return ctx.fail('slashReasonBusy')
    }
    const { discardChroMemoryIndex } = await import('./memory/chroMemory/shadow')
    discardChroMemoryIndex(indexKey)
    return pipe
}

async function postFollowUpCommand(ctx: ShortcutCtx, action: FollowUpAction, pipe: string): Promise<false | string> {
    // Read once: the follow-up belongs to the chat that is the subject now, whatever a later `/new` or `/chat` moves the line to.
    const target = chatKeyOf(ctx.line.subject)
    // A trigger's follow-up waits for the chat's holds to release, so a busy chat does not refuse it.
    if (ctx.source !== 'trigger' && sendRefusalIn(target) !== null) {
        return ctx.fail('slashReasonBusy')
    }
    if (ctx.signal?.aborted) {
        return false
    }
    ctx.line.followUps.push({ action, source: ctx.source, segment: ctx.segment, target })
    return pipe
}

/** Moves the line to `chat` of `owner`: later commands act on it, and the run switches the screen to it when it ends well. */
function moveLineTo(line: CommandLine, owner: character | groupChat, chat: Chat): void {
    const origin = originOf(owner, chat)
    if (!origin) {
        return
    }
    line.hint = { owner, chat }
    line.subject = createSendSubject(origin, line.hint)
    line.ownsWindow = false
    line.switchTo = { owner, chat }
    line.subject.mark()
}

/** A chat with nothing in it worth keeping: no messages, or (in a group) only the members' greetings. */
function isEmptyChat(owner: character | groupChat, chat: Chat): boolean {
    if (owner.type !== 'group') {
        return chat.message.length === 0
    }
    const greetings = new Map<string, string>()
    for (const id of owner.characters) {
        const member = (DBState.db.characters ?? []).find((candidate) => candidate?.chaId === id)
        if (member && member.type !== 'group') {
            greetings.set(id, member.firstMessage)
        }
    }
    return chat.message.every((message) => message.role === 'char' && message.saying !== undefined && greetings.get(message.saying) === message.data)
}

async function newChatCommand(ctx: ShortcutCtx, pipe: string): Promise<false | string> {
    const [{ createNewChat }, { keepChatPageOf }] = await Promise.all([import('../characters'), import('../chatShell/chatOpen')])
    // Nothing below awaits: the open chat is read, the new one inserted and the page pointed back at the open one in one stretch.
    const resolved = ctx.line.subject.resolve()
    if (!resolved) {
        return false
    }
    const owner = resolved.owner
    if (owner.coldstorage) {
        return ctx.fail('slashFailArchived')
    }
    if (isEmptyChat(owner, resolved.chat)) {
        alertToast(language.slashNoticeNewReused(resolved.chat.name))
        ctx.line.switchTo = { owner, chat: resolved.chat }
        return pipe
    }
    const open = owner.chats[owner.chatPage]
    createNewChat(owner)
    if (open) {
        keepChatPageOf(owner, open)
    }
    moveLineTo(ctx.line, owner, owner.chats[0])
    return pipe
}

async function chatCommand(ctx: ShortcutCtx, arg: string, pipe: string): Promise<false | string> {
    if (arg.trim() === '') {
        return ctx.fail('slashFailNoName', [language.slashKindChat])
    }
    const resolved = ctx.line.subject.resolve()
    if (!resolved) {
        return false
    }
    const owner = resolved.owner
    const found = pick(ctx, language.slashKindChat, arg, owner.chats.map((chat) => ({ label: chat.name, value: chat })))
    if (found === false) {
        return false
    }
    const chat = found.value
    if (isArchivedChat(chat)) {
        return ctx.fail('slashFailColdChat', [chat.name])
    }
    // The chat the line already acts on: nothing moves.
    if (chat === resolved.chat) {
        return pipe
    }
    if (!chat.id) {
        fillMissingChatSlotId(chat)
        markCharacterForSave(owner.chaId)
    }
    moveLineTo(ctx.line, owner, chat)
    return pipe
}

async function personaCommand(ctx: ShortcutCtx, arg: string, pipe: string): Promise<false | string> {
    if (arg.trim() === '') {
        return ctx.fail('slashFailNoName', [language.slashKindPersona])
    }
    const items = (DBState.db.personas ?? []).map((persona, index) => ({ label: persona.name, value: index }))
    const found = pick(ctx, language.slashKindPersona, arg, items)
    if (found === false) {
        return false
    }
    const { changeUserPersona } = await import('../persona')
    changeUserPersona(found.value, 'save')
    return pipe
}

async function presetCommand(ctx: ShortcutCtx, arg: string, pipe: string): Promise<false | string> {
    if (arg.trim() === '') {
        return ctx.fail('slashFailNoName', [language.slashKindPreset])
    }
    const items = (DBState.db.botPresets ?? []).map((preset, index) => ({ label: preset.name, value: index }))
    const found = pick(ctx, language.slashKindPreset, arg, items)
    if (found === false) {
        return false
    }
    const { changeToPreset } = await import('../storage/database.svelte')
    changeToPreset(found.value, true)
    return pipe
}

async function modelCommand(ctx: ShortcutCtx, arg: string, pipe: string): Promise<false | string> {
    if (arg.trim() === '') {
        return ctx.fail('slashFailNoName', [language.slashKindModel])
    }
    const { getModelList, getModelInfo } = await import('../model/modellist')
    const models = getModelList()
    // The name the model list shows wins; an id is read only when no shown name matches.
    let found = matchName(models.map((model) => ({ label: model.name, value: model.id })), arg)
    if (found.kind === 'none') {
        found = matchName(models.map((model) => ({ label: model.id, value: model.id })), arg)
    }
    if (found.kind === 'many') {
        return ctx.fail('slashFailAmbiguous', [arg.trim(), listed(found.labels)])
    }
    if (found.kind === 'none') {
        return ctx.fail('slashFailNoMatch', [language.slashKindModel, arg.trim()])
    }
    // A model known from one source only needs the same yes the picker asks for.
    const { addedSourceOf } = await import('../model/modelData/addedModels.svelte')
    const source = addedSourceOf(found.value)
    if (source === 'dataset' || source === 'provider') {
        const caution = source === 'dataset' ? language.modelSource.cautionDataset : language.modelSource.cautionProvider
        const info = getModelInfo(found.value)
        if (!await alertConfirm(fillLang(caution, { model: info?.fullName || info?.name || found.value }), { signal: ctx.signal })) {
            return ctx.fail('slashReasonBusy', [], { silent: true })
        }
    }
    if (ctx.signal?.aborted) {
        return false
    }
    DBState.db.aiModel = found.value
    return pipe
}

/**
 * Runs one of the fork's own commands. `arg` is the parsed argument and `pipe`
 * what the line passes on; the result is the next pipe, or false when the line
 * stops here.
 */
export async function runShortcut(entry: CommandEntry, arg: string, pipe: string, ctx: ShortcutCtx): Promise<false | string> {
    if (entry.triggerAsk && (entry.askWhen?.(arg) ?? true) && ctx.source === 'trigger') {
        // The result is awaited before it is tested: a pending promise is truthy.
        const yes = await ctx.ask(entry, `/${entry.names[0]} ${arg}`.trimEnd())
        if (!yes) {
            return false
        }
    }
    switch (entry.id) {
        case 'memory': return memoryCommand(ctx, arg, pipe)
        case 'new': return newChatCommand(ctx, pipe)
        case 'chat': return chatCommand(ctx, arg, pipe)
        case 'reroll': return postFollowUpCommand(ctx, 'reroll', pipe)
        case 'continue': return postFollowUpCommand(ctx, 'continue', pipe)
        case 'persona': return personaCommand(ctx, arg, pipe)
        case 'preset': return presetCommand(ctx, arg, pipe)
        case 'model': return modelCommand(ctx, arg, pipe)
    }
    return false
}

/**
 * Posts what a line that ended well asked for. A line that stopped, failed or
 * was aborted never gets here, so it posts nothing.
 */
export async function postLineFollowUps(line: CommandLine, signal?: AbortSignal): Promise<PostedFollowUp[]> {
    const posted: PostedFollowUp[] = []
    for (const followUp of line.followUps) {
        if (await postFollowUp(followUp.target, followUp, signal)) {
            posted.push({ target: followUp.target, followUp })
        }
    }
    return posted
}

/** The help entries of the fork's chat commands the hand-written help does not describe: one per non-upstream chat built-in. Utility commands have their own /?. */
export function generatedHelp(entries: readonly CommandEntry[]): string {
    let text = ''
    for (const entry of entries) {
        if (entry.upstream || !entry.surfaces.includes('chat')) {
            continue
        }
        const args = entry.args.map((spec) => `[${spec.name}]`).join(' ')
        text += `\n            # /${entry.names[0]}${args ? ` ${args}` : ''}`
        const description = language[entry.descKey]
        text += `\n            - ${typeof description === 'string' ? description : ''}`
    }
    return text
}

/** The help tail for the user's own commands, in the line format of `generatedHelp`: a heading, then one entry per active custom. Nothing when there are none. */
export function generatedCustomHelp(views: readonly Pick<CustomView, 'name' | 'description'>[]): string {
    if (views.length === 0) {
        return ''
    }
    let text = `\n            ## ${language.slashHelpCustomHeading}`
    for (const view of views) {
        text += `\n            # /${view.name}`
        text += `\n            - ${view.description ?? ''}`
    }
    return text
}

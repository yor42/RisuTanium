import { get } from 'svelte/store'
import { alertConfirm, alertToast } from '../alert'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { DBState } from '../stores.svelte'
import type { OriginHint, RunSubject } from './chatOrigin'
import type { CommandEntry } from './commandRegistry'
import type { CommandSource } from './command'
import { postFollowUp, type FollowUpAction } from './commandFollowUps'
import { chroMemoryOn } from './memory/memoryEngine'
import { openMemoryPanel } from './memory/memoryPanel'
import { sendRefusalIn } from './sendAdmission'
import { chroMemoryDiscarded, chroMemoryTrace } from './memory/chroMemory/traceStore'

/**
 * The chat-surface commands the fork added: `/memory`, `/memory rebuild`,
 * `/reroll`, `/continue`, `/persona`, `/preset` and `/model`. They match only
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
}

/**
 * State of one command line, built by `processMultiCommand` and read by every
 * command of the line. `failedAt` is the top-level segment that failed, `ran`
 * the commands that completed before it (a deferred follow-up is not one of
 * them) and `ranAt` their segments.
 */
export interface CommandLine {
    subject: RunSubject
    hint: OriginHint | undefined
    ownsWindow: boolean | undefined
    failedAt: number | null
    ran: string[]
    ranAt: number[]
    followUps: PendingFollowUp[]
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
    ask: (entry: CommandEntry, resolvedLine: string) => boolean
}

/**
 * Whether a trigger's line may run an asking command. Until the trigger asks
 * exist, a user's line always may and a trigger's never does, without a prompt.
 */
export function interimAsk(source: CommandSource): boolean {
    return source === 'user'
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

async function memoryCommand(ctx: ShortcutCtx, entry: CommandEntry, arg: string, pipe: string): Promise<false | string> {
    const sub = arg.trim().toLowerCase()
    if (sub === 'rebuild') {
        return rebuildMemory(ctx, entry, pipe)
    }
    if (sub !== '') {
        return ctx.fail('slashFailMemoryArg', [arg.trim()])
    }
    // The panels read the chat on screen, so the subject chat must be that one.
    const { isChatOnScreen } = await import('./chatOnScreen.svelte')
    const resolved = ctx.line.subject.resolve()
    if (!resolved || !isChatOnScreen(ctx.line.subject.origin)) {
        return ctx.fail('slashFailOffScreen')
    }
    if (!openMemoryPanel(resolved.owner, resolved.chat)) {
        return ctx.fail('slashFailNoPanel')
    }
    return pipe
}

async function rebuildMemory(ctx: ShortcutCtx, entry: CommandEntry, pipe: string): Promise<false | string> {
    if (!ctx.ask(entry, '/memory rebuild')) {
        return false
    }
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
    if (!await alertConfirm(language.slashConfirmRebuild, { signal: ctx.signal })) {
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
    if (sendRefusalIn(chatKeyOf(ctx.line.subject)) !== null) {
        return ctx.fail('slashReasonBusy')
    }
    if (ctx.signal?.aborted) {
        return false
    }
    ctx.line.followUps.push({ action, source: ctx.source, segment: ctx.segment })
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
    if (entry.triggerAsk && ctx.source === 'trigger' && !ctx.ask(entry, `/${entry.names[0]} ${arg}`.trimEnd())) {
        return false
    }
    switch (entry.id) {
        case 'memory': return memoryCommand(ctx, entry, arg, pipe)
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
export async function postLineFollowUps(line: CommandLine, signal?: AbortSignal): Promise<void> {
    for (const followUp of line.followUps) {
        await postFollowUp({ chaId: line.subject.origin.chaId, chatId: line.subject.origin.chatId }, followUp, signal)
    }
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

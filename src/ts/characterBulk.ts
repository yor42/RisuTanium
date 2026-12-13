import type { character, folder, groupChat } from './storage/database.svelte'
import type { ColdCopyOutcome } from './process/coldCharacterRestore'
import type { ExportCancelToken } from './exportCancel'
import type { ExportStep, ExportTask } from './exportTask'
import type { LocalWriter } from './globalApi.svelte'
import type { BusyHandle } from './process/memory/busyActions'
import type { PreflightResult } from './drive/exportPreflight'
import type { ZipEntryChannel } from './exportZipEntry'
import type { BlockDeflaterHandle } from './drive/rtbBlockClient'
import { alertConfirm, alertNormal, alertSelect } from './alert'
import { ALERT_SELECT_CANCEL } from './alertCancel'
import { language } from '../lang'
import { applyCharacterDefaults } from './storage/characterDefaults'
import { duplicateCharacter, allChatsPayload } from './characters'
import { isHiddenSystemCharacter } from './hiddenCharacters'
import { Zip64Writer } from './drive/rtb/zip64Writer'
import { createZipEntryChannel } from './exportZipEntry'

/**
 * The Grid's bulk actions on picked characters. Nothing here changes a picked slot: a live character or a copy read
 * from cold storage is only a source.
 */

type Slot = character | groupChat
type OrderEntry = string | folder

export interface BulkSkip {
    name: string
    reason: string
}

export interface BulkDuplicateResult {
    /** The names of the new characters, in pick order. */
    cloned: string[]
    skipped: BulkSkip[]
    /** A clone's memo or thumbnail could not be copied because the stored meta is in a format this version cannot edit. */
    metaUnreadable: boolean
}

export interface BulkDuplicateDeps {
    /** Defaults to `readColdCharacterCopy`, which installs nothing and shows nothing. */
    readCold?: (stub: Slot) => Promise<ColdCopyOutcome>
    /** Defaults to `alertNormal`; called once per run, and not at all when there is nothing to say. */
    notify?: (text: string) => void
}

/**
 * `order` with `cloneId` placed right after the first occurrence of `sourceId`, at the root or inside a folder (the
 * folder entry is rebuilt with the same keys and a new `data`). When `sourceId` is not listed the order is returned
 * unchanged, and the caller's order check appends the clone.
 */
export function orderWithInsertedAfter(order: readonly OrderEntry[], sourceId: string, cloneId: string): OrderEntry[] {
    const rootAt = order.indexOf(sourceId)
    if (rootAt !== -1) {
        return [...order.slice(0, rootAt + 1), cloneId, ...order.slice(rootAt + 1)]
    }
    for (let i = 0; i < order.length; i++) {
        const entry = order[i]
        if (typeof entry === 'string') {
            continue
        }
        const inside = entry.data.indexOf(sourceId)
        if (inside !== -1) {
            const data = [...entry.data.slice(0, inside + 1), cloneId, ...entry.data.slice(inside + 1)]
            return [...order.slice(0, i), { ...entry, data }, ...order.slice(i + 1)]
        }
    }
    return [...order]
}

async function readColdCopyOnly(stub: Slot): Promise<ColdCopyOutcome> {
    const { readColdCharacterCopy } = await import('./process/coldCharacterRestore')
    return readColdCharacterCopy(stub)
}

type PickSource = { source: Slot } | { skip: string }

/**
 * The slot a bulk action reads for one pick: the live slot, or the copy read from cold storage for a stub (nothing is
 * installed and nothing is shown). A group is skipped unless `allowGroup`; a private character, live or archived, is
 * always skipped (a stub's licence is known only after it is read), and so is a stub that cannot be read.
 */
async function loadPickSource(
    pick: Slot,
    readCold: (stub: Slot) => Promise<ColdCopyOutcome>,
    allowGroup: boolean,
): Promise<PickSource> {
    if (pick.type === 'group' && !allowGroup) {
        return { skip: language.charBulkSkipGroup }
    }
    let source: Slot = pick
    if (typeof pick.coldstorage === 'string' && pick.coldstorage !== '') {
        const outcome = await readCold(pick)
        if (outcome.status !== 'ok') {
            return { skip: language.charBulkSkipUnloadable }
        }
        source = applyCharacterDefaults(outcome.character)
    }
    if (source.type === 'group') {
        return allowGroup ? { source } : { skip: language.charBulkSkipGroup }
    }
    if (source.license === 'private') {
        return { skip: language.charBulkSkipRestricted }
    }
    return { source }
}

function skipLines(skipped: readonly BulkSkip[]): string[] {
    if (skipped.length === 0) {
        return []
    }
    return [
        language.charBulkSkippedHeader(skipped.length),
        ...skipped.map((skip) => language.charBulkSkippedLine(skip.name, skip.reason)),
    ]
}

/** The text of the one notice a bulk run shows. */
export function bulkDuplicateNotice(result: BulkDuplicateResult): string {
    const lines: string[] = []
    if (result.cloned.length > 0) {
        lines.push(language.charDuplicateDone(result.cloned.length))
    }
    lines.push(...skipLines(result.skipped))
    if (result.metaUnreadable) {
        lines.push(language.charMetaBulkUnreadable)
    }
    return lines.join('\n')
}

/**
 * Duplicates the picked characters, each placed right after its source, one at a time. A folder, a group, a private
 * character (live or archived: a stub's licence is known only after it is read) and a stub that cannot be read are
 * skipped and listed. A source removed or restored while its cold copy was being read does not stop the clone: the
 * clone is made from the copy that was read, and the meta copy then finds no source and stays silent.
 */
export async function runBulkDuplicate(
    picks: { characters: readonly Slot[], folders: readonly folder[] },
    deps: BulkDuplicateDeps = {},
): Promise<BulkDuplicateResult> {
    const result: BulkDuplicateResult = { cloned: [], skipped: [], metaUnreadable: false }
    for (const pick of picks.folders) {
        result.skipped.push({ name: pick.name, reason: language.charBulkSkipFolder })
    }
    for (const pick of picks.characters) {
        const loaded = await loadPickSource(pick, deps.readCold ?? readColdCopyOnly, false)
        if ('skip' in loaded) {
            result.skipped.push({ name: pick.name, reason: loaded.skip })
            continue
        }
        const source = loaded.source
        const sourceId = source.chaId
        const made = duplicateCharacter(source as character, (order, cloneChaId) => orderWithInsertedAfter(order, sourceId, cloneChaId))
        result.cloned.push(made.clone.name)
        if (made.meta === 'unreadable') {
            result.metaUnreadable = true
        }
    }
    const text = bulkDuplicateNotice(result)
    if (text !== '') {
        (deps.notify ?? alertNormal)(text)
    }
    return result
}

export type BulkExportFormat = 'charx' | 'charxBare' | 'png' | 'json' | 'chats'

type BulkStep = 'prepare' | 'characters' | 'write'

export interface BulkExportResult {
    /** `declined`: the format, the confirm or the save dialog was dismissed and nothing was written. */
    outcome: 'done' | 'declined' | 'cancelled' | 'failed'
    /** The names of the exported characters, in export order. */
    exported: string[]
    skipped: BulkSkip[]
}

export interface BulkExportDeps {
    readCold?: (stub: Slot) => Promise<ColdCopyOutcome>
    /** The slots a folder's members are looked up in; defaults to the database's characters. */
    slots?: readonly Slot[]
    /** Defaults to a select dialog of the five formats; null when it is dismissed. */
    chooseFormat?: () => Promise<BulkExportFormat | null>
    /** Defaults to a confirm naming what a CharX without assets leaves out. */
    confirmBare?: () => Promise<boolean>
    /** Opens the ZIP's save dialog; null when it is dismissed. Defaults to the platform's save dialog. */
    openSink?: (cancel: ExportCancelToken, busy: BusyHandle) => Promise<LocalWriter | null>
    exportCard?: (copy: character, type: 'png' | 'json' | 'charx', arg: {
        writer: LocalWriter
        spec: 'v3'
        checked: Extract<PreflightResult, { kind: 'ok' }>
        progress: ExportTask<ExportStep>
    }) => Promise<boolean>
    preflight?: (copy: character, type: 'png' | 'json' | 'charx', portraitBytes: number) => Promise<PreflightResult>
    /** Builds the deflater of the all-chats payloads; terminated on every exit of the run. Defaults to the block worker's, for the chats format only. */
    blockDeflater?: (cancel: ExportCancelToken) => BlockDeflaterHandle
}

/**
 * The characters a bulk export reads, each once: the picked characters, then the members of the picked folders in
 * folder order. A member id goes to every live, visible slot that holds it.
 */
export function expandExportTargets(
    picks: { characters: readonly Slot[], folders: readonly folder[] },
    slots: readonly Slot[],
): Slot[] {
    const targets: Slot[] = []
    const seen = new Set<Slot>()
    const add = (slot: Slot) => {
        if (!seen.has(slot)) {
            seen.add(slot)
            targets.push(slot)
        }
    }
    for (const pick of picks.characters) {
        add(pick)
    }
    for (const pick of picks.folders) {
        for (const id of pick.data) {
            for (const slot of slots) {
                if (slot && slot.chaId === id && !slot.trashTime && !isHiddenSystemCharacter(slot)) {
                    add(slot)
                }
            }
        }
    }
    return targets
}

/** `name` made unique among `used` (compared case-insensitively) by ` (2)`, ` (3)` before the extension. */
export function uniqueEntryName(name: string, used: Set<string>): string {
    const dot = name.lastIndexOf('.')
    const stem = dot > 0 ? name.slice(0, dot) : name
    const ext = dot > 0 ? name.slice(dot) : ''
    let candidate = name
    for (let n = 2; used.has(candidate.toLowerCase()); n++) {
        candidate = `${stem} (${n})${ext}`
    }
    used.add(candidate.toLowerCase())
    return candidate
}

/** What the proxy task of one card saw: the failure its export reported, and whether that was a cancel. */
interface EntryRecord {
    ended: boolean
    error: unknown
    hasError: boolean
}

/**
 * The task a card export runs under inside a bulk run. It shares the run's cancel token and byte progress and swallows
 * every ending: a card's failure is a skipped entry, never the end of the run. Its `endOnError` aborts the entry's
 * channel itself, so the ZIP writer abandons the entry whatever the card export does next.
 */
function entryTask(
    run: ExportTask<BulkStep>,
    token: ExportCancelToken,
    channel: ZipEntryChannel,
    record: EntryRecord,
    isCancel: (error: unknown) => boolean,
): ExportTask<ExportStep> {
    const none = () => undefined
    return {
        get token() { return token },
        get ended() { return record.ended },
        useToken: none,
        open: none,
        step: none,
        stepAside: none,
        holdAside: (ask) => ask(),
        count: none,
        bytes: (done, total) => run.bytes(done, total),
        throwIfCancelled: () => token.throwIfCancelled(),
        lockCancel: () => !token.cancelled,
        done: none,
        cancelled: none,
        failed: none,
        failedWith: none,
        endOnError(error) {
            if (record.ended) {
                return
            }
            record.ended = true
            if (!token.cancelled && !isCancel(error)) {
                record.error = error
                record.hasError = true
            }
            channel.abort(error)
        },
        close: none,
    }
}

async function defaultChooseFormat(): Promise<BulkExportFormat | null> {
    const formats: BulkExportFormat[] = ['charx', 'charxBare', 'png', 'json', 'chats']
    const answer = await alertSelect([
        language.charBulkExportFormatCharx,
        language.charBulkExportFormatCharxBare,
        language.charBulkExportFormatPng,
        language.charBulkExportFormatJson,
        language.charBulkExportFormatChats,
    ], undefined, { cancel: ALERT_SELECT_CANCEL })
    if (answer === ALERT_SELECT_CANCEL) {
        return null
    }
    return formats[Number(answer)] ?? null
}

/** `copy` without every asset but the portrait; the portrait entry stays because `emotionImages` stays an array. */
function withoutAssets(copy: character): void {
    copy.ccAssets = (copy.ccAssets ?? []).filter((asset) => asset.uri === 'ccdefault:')
    copy.additionalAssets = []
    copy.emotionImages = []
}

/**
 * Exports the picked characters into one ZIP, one entry per character (a CharX, PNG or JSON card, or an all-chats
 * file), each read, written and released before the next. A private character, a group (for a card format), a stub that
 * cannot be read, a card too large for its format and a card whose export fails are skipped and listed; a failed card
 * leaves an abandoned region in the file and the ZIP stays valid. A cancel writes no central directory and the file is
 * not completed; a failure of the destination ends the run.
 */
export async function runBulkExport(
    picks: { characters: readonly Slot[], folders: readonly folder[] },
    deps: BulkExportDeps = {},
): Promise<BulkExportResult> {
    const result: BulkExportResult = { outcome: 'done', exported: [], skipped: [] }
    const format = await (deps.chooseFormat ?? defaultChooseFormat)()
    if (format === null) {
        return { ...result, outcome: 'declined' }
    }
    if (format === 'charxBare') {
        const confirmed = await (deps.confirmBare ?? (() => alertConfirm(language.charBulkExportBareConfirm)))()
        if (!confirmed) {
            return { ...result, outcome: 'declined' }
        }
    }
    const targets = expandExportTargets(picks, deps.slots ?? (await import('./stores.svelte')).DBState.db.characters)
    const [{ ExportCancelToken: CancelToken, ExportCancelledError: CancelledError }, { createExportTask }, { LocalWriter: LocalWriterClass }, { withBusy }, { openOutsideBusy }, cards] = await Promise.all([
        import('./exportCancel'),
        import('./exportTask'),
        import('./globalApi.svelte'),
        import('./process/memory/busyActions'),
        import('./drive/exportDialogBusy'),
        import('./characterCards'),
    ])
    const readCold = deps.readCold ?? readColdCopyOnly
    const makeDeflater = deps.blockDeflater ?? (format === 'chats' ? (await import('./drive/rtbBlockClient')).liveBlockDeflater : undefined)
    const isCancel = (error: unknown) => error instanceof CancelledError
    const cardType = format === 'png' ? 'png' : format === 'json' ? 'json' : 'charx'

    return withBusy('export', async (busy): Promise<BulkExportResult> => {
        const token = new CancelToken()
        const openSink = deps.openSink ?? (async (cancel: ExportCancelToken, handle: BusyHandle) => {
            const writer = new LocalWriterClass()
            const opened = await openOutsideBusy(handle, () => writer.init('ZIP', ['zip'], 'characters_export.zip', cancel))
            return opened ? writer : null
        })
        const outer = await openSink(token, busy)
        if (outer === null) {
            return { ...result, outcome: 'declined' }
        }
        const task = createExportTask({
            title: language.charBulkExportTitle,
            steps: [
                { id: 'prepare', label: language.charBulkExportStepPrepare },
                { id: 'characters', label: language.charBulkExportStepCharacters, noun: language.charBulkExportNoun, mark: 'transfer_out' },
                { id: 'write', label: language.charBulkExportStepWrite },
            ],
        })
        task.useToken(token)
        task.open()
        const blocks = makeDeflater?.(token)
        if (blocks !== undefined) {
            // A cancel ends the worker at once, so a pending payload deflate settles and rejects as cancelled.
            token.onCancel(() => blocks.terminate())
        }
        try {
            const zip = new Zip64Writer({ sink: { write: (chunk) => outer.write(chunk) }, createdAt: Date.now(), deflate: blocks?.deflate, streamDeflate: format === 'chats' ? blocks?.stream : undefined })
            const usedNames = new Set<string>()
            task.step('characters')
            task.count(0, targets.length)
            for (let at = 0; at < targets.length; at++) {
                token.throwIfCancelled()
                const pick = targets[at]
                const label = pick.name
                let loaded: PickSource
                try {
                    loaded = await loadPickSource(pick, readCold, format === 'chats')
                } catch (error) {
                    console.error(error)
                    result.skipped.push({ name: label, reason: language.charBulkSkipFailed(failureText(error)) })
                    continue
                }
                if ('skip' in loaded) {
                    result.skipped.push({ name: label, reason: loaded.skip })
                    continue
                }
                const source = loaded.source
                if (format === 'chats') {
                    let payload: Uint8Array
                    try {
                        payload = allChatsPayload(source)
                    } catch (error) {
                        console.error(error)
                        result.skipped.push({ name: label, reason: language.charBulkSkipFailed(failureText(error)) })
                        continue
                    }
                    const name = uniqueEntryName(`${chatsFileStem(source.name)}_all_chats.json`, usedNames)
                    await zip.addBuffered(name, 8, payload, payload.length)
                    result.exported.push(label)
                    task.count(at + 1, targets.length)
                    continue
                }
                const outcome = await exportOneCard(source as character, cardType, format === 'charxBare', deps, cards, zip, usedNames, task, token, outer, isCancel)
                if (outcome === 'ok') {
                    result.exported.push(label)
                } else {
                    result.skipped.push({ name: label, reason: outcome })
                }
                task.count(at + 1, targets.length)
            }
            token.throwIfCancelled()
            task.step('write')
            await zip.finish()
            await outer.close()
            task.done([language.charBulkExportDone(result.exported.length), ...skipLines(result.skipped)])
            return result
        } catch (error) {
            task.endOnError(error, outer)
            return { ...result, outcome: token.cancelled || isCancel(error) ? 'cancelled' : 'failed' }
        } finally {
            blocks?.terminate()
            task.close()
        }
    })
}

function chatsFileStem(name: string | undefined): string {
    const stem = (name ?? '').replace(/[<>:"/\\|?*\.\,]/g, '').replace(/[\u0000-\u001f]/g, '').trim()
    return stem === '' ? 'character' : stem
}

function failureText(error: unknown): string {
    if (typeof error === 'string') {
        return error.trim()
    }
    return error instanceof Error ? error.message.trim() : ''
}

/**
 * One card into the ZIP as a streamed entry. Returns `ok`, or the reason the card was skipped. Whatever way the card
 * export ends, the entry's channel is ended too, so the ZIP writer never waits on a card that is gone. A failure of the
 * ZIP's destination (not of the card) is thrown.
 */
async function exportOneCard(
    source: character,
    type: 'png' | 'json' | 'charx',
    bare: boolean,
    deps: BulkExportDeps,
    cards: typeof import('./characterCards'),
    zip: Zip64Writer,
    usedNames: Set<string>,
    run: ExportTask<BulkStep>,
    token: ExportCancelToken,
    outer: LocalWriter,
    isCancel: (error: unknown) => boolean,
): Promise<'ok' | string> {
    let copy: character
    let checked: Extract<PreflightResult, { kind: 'ok' }>
    try {
        copy = cards.cardExportCopy(source)
        if (bare) {
            withoutAssets(copy)
        }
        const image = await cards.readCardExportImage(copy.image)
        const result = await (deps.preflight
            ? deps.preflight(copy, type, image.length)
            : cards.preflightCardExport(copy, type, 'v3', { portraitBytes: image.length }))
        if (result.kind !== 'ok') {
            return language.charBulkSkipTooLarge
        }
        checked = result
    } catch (error) {
        console.error(error)
        return language.charBulkSkipFailed(failureText(error))
    }

    const { LocalWriter: LocalWriterClass } = await import('./globalApi.svelte')
    const name = uniqueEntryName(cards.cardExportFileName(copy.name, type), usedNames)
    const channel = createZipEntryChannel()
    const record: EntryRecord = { ended: false, error: undefined, hasError: false }
    const entryWriter = new LocalWriterClass()
    entryWriter.writer = channel.writer
    const proxy = entryTask(run, token, channel, record, isCancel)
    const exportCard = deps.exportCard ?? cards.exportCharacterCard
    // The entry is opened first: its local header is written, then each chunk the card hands over is taken as it comes.
    const entry = zip.addStreamedOrAbandon(name, type === 'json' ? 8 : 0, channel.pieces, null)
    const card = (async () => {
        try {
            return await exportCard(copy, type, { writer: entryWriter, spec: 'v3', checked, progress: proxy })
        } catch (error) {
            // A card export that throws instead of reporting is a failed card, not a failed run.
            proxy.endOnError(error, undefined)
            return false
        } finally {
            // Resolved false, resolved true without a close, or thrown: the entry must not wait for bytes that will not come.
            if (!channel.closed) {
                channel.abort(record.hasError ? record.error : new Error('The card export ended without finishing its file'))
            }
        }
    })()
    const [written, cardEnd] = await Promise.allSettled([entry, card])
    if (written.status === 'rejected') {
        throw written.reason
    }
    token.throwIfCancelled()
    const ok = cardEnd.status === 'fulfilled' && cardEnd.value && channel.closed && !written.value.abandoned && !record.hasError
    if (ok) {
        return 'ok'
    }
    const error = record.hasError ? record.error : written.value.abandoned ? written.value.error : undefined
    if (error !== undefined) {
        console.error(error)
    }
    return language.charBulkSkipFailed(failureText(error))
}

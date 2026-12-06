<script lang="ts">
    import { language } from 'src/lang'
    import { alertConfirm, alertSelect } from 'src/ts/alert'
    import {
        deleteLibraryEntry,
        importLibraryZip,
        type LibraryImportOutcome,
        type LibraryIntakeRefusal,
        type SameNameChoice,
    } from 'src/ts/process/utility/library/libraryImport'
    import {
        isLoosening,
        LIBRARY_LIMIT_KEYS,
        LIBRARY_LIMIT_RULES,
        readLibraryLimits,
        setLibraryLimit,
        type LibraryLimitKey,
    } from 'src/ts/process/utility/library/libraryLimits'
    import { readLibraryList } from 'src/ts/process/utility/library/libraryRecord'
    import { ZIP_UNPACKED_LIMIT, type ZipRefusedEntry } from 'src/ts/process/utility/workspace/workspaceZip'
    import { escapeBidiControls } from 'src/ts/process/mcp/bidiEscape'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import { formatBytes } from './workspaceFiles'

    interface Props {
        onclose: () => void
    }

    let { onclose }: Props = $props()

    const text = $derived(language.utility.library.page)
    const workspaceText = $derived(language.utility.workspaces)

    // The picker module is loaded when a pick starts, so opening the screen does not pull in the whole app utility module.
    async function pickOneFile(extensions: string[]): Promise<File | null> {
        return (await import('src/ts/util')).selectSingleFileObject(extensions)
    }

    let busy = $state(false)
    let notice = $state('')
    let refused = $state<ZipRefusedEntry[]>([])
    let limitNotice = $state('')
    let drafts = $state<Record<LibraryLimitKey, string>>({ fileBytes: '', entryFiles: '', entryBytes: '', entries: '', totalBytes: '' })

    const library = $derived(readLibraryList(DBState.db.utilityLibrary))
    const limitsRead = $derived(readLibraryLimits(DBState.db.utilityLibraryLimits))
    const storedLimits = $derived.by((): Record<string, unknown> => {
        const live: unknown = DBState.db.utilityLibraryLimits
        return typeof live === 'object' && live !== null && !Array.isArray(live) ? live as Record<string, unknown> : {}
    })

    const bytesKeys: readonly LibraryLimitKey[] = ['fileBytes', 'entryBytes', 'totalBytes']

    function shown(key: LibraryLimitKey, value: number): string {
        if (!Number.isFinite(value)) {
            return text.limitOff
        }
        return bytesKeys.includes(key) ? formatBytes(value) : String(value)
    }

    // A limit counts as loosened while its stored value is 0 or the value enforced is above its default.
    const loosened = $derived(
        !limitsRead.limitsUnreadable
        && LIBRARY_LIMIT_KEYS.some((key) => storedLimits[key] === 0 || limitsRead.limits[key] > LIBRARY_LIMIT_RULES[key].default),
    )
    const overLimit = $derived.by(() => {
        if (!library.ok) {
            return false
        }
        let total = 0
        for (const entry of library.entries) {
            if (entry.read.ok) {
                total += entry.read.record.bytes
            }
        }
        return library.entries.length > limitsRead.limits.entries || total > limitsRead.limits.totalBytes
    })

    async function askSameName(existing: { name: string }): Promise<SameNameChoice> {
        const answer = await alertSelect(
            [text.replace, text.keep, text.cancel],
            text.replacePrompt(existing.name),
            { cancel: '2' },
        )
        return answer === '0' ? 'replace' : answer === '1' ? 'keep' : 'cancel'
    }

    interface Shown {
        notice: string
        refused: ZipRefusedEntry[]
    }

    function refusalShown(refusal: LibraryIntakeRefusal): Shown {
        switch (refusal.reason) {
            case 'archive':
                return { notice: workspaceText.archive[refusal.archive], refused: [] }
            case 'files-refused':
                return { notice: text.refusal['files-refused'], refused: refusal.refused }
            case 'no-skill-md':
            case 'bad-layout':
                return { notice: text.refusal[refusal.reason], refused: [] }
            case 'multiple-skill-md':
                return { notice: text.refusal['multiple-skill-md'](refusal.paths.map(escapeBidiControls).join('\n')), refused: [] }
            case 'frontmatter':
                return { notice: text.frontmatter[refusal.refusal], refused: [] }
            case 'bundled-name':
                return { notice: text.refusal['bundled-name'](escapeBidiControls(refusal.name)), refused: [] }
            case 'too-many-files':
                return { notice: text.refusal['too-many-files'](refusal.files, refusal.limit), refused: [] }
            case 'entry-too-large':
                return { notice: text.refusal['entry-too-large'](formatBytes(refusal.bytes), formatBytes(refusal.limit)), refused: [] }
        }
    }

    /** Every import outcome as a notice; a cancelled import says nothing. */
    function outcomeShown(outcome: LibraryImportOutcome): Shown | null {
        if (outcome.ok === false) {
            switch (outcome.kind) {
                case 'cancelled':
                    return null
                case 'refused':
                    return refusalShown(outcome.refusal)
                case 'overLimit':
                    return { notice: text.outcome[outcome.limit], refused: [] }
                case 'entry-too-large-for-store':
                    return { notice: text.refusal['entry-too-large-for-store'](formatBytes(outcome.bytes), formatBytes(outcome.limit)), refused: [] }
                default:
                    return { notice: text.outcome[outcome.kind], refused: [] }
            }
        }
        return { notice: outcome.replaced ? text.importReplaced(outcome.record.name) : text.importDone(outcome.record.name), refused: [] }
    }

    async function importZip() {
        if (busy) {
            return
        }
        busy = true
        notice = ''
        refused = []
        try {
            const file = await pickOneFile(['zip'])
            if (!file) {
                return
            }
            const shownOutcome: Shown | null = file.size > ZIP_UNPACKED_LIMIT
                ? { notice: workspaceText.archive['unpacked-too-large'], refused: [] }
                : outcomeShown(await importLibraryZip({
                    bytes: new Uint8Array(await file.arrayBuffer()),
                    sourceName: file.name,
                    confirmSameName: askSameName,
                }))
            if (shownOutcome !== null) {
                notice = shownOutcome.notice
                refused = shownOutcome.refused
            }
        }
        finally {
            busy = false
        }
    }

    async function remove(entry: unknown, name: string) {
        notice = ''
        refused = []
        const outcome = await deleteLibraryEntry(entry, (info) => alertConfirm(
            text.deleteConfirm(name, info.referencing.map((workspace) => workspace.name === '' ? workspace.id : workspace.name).join('\n')),
        ))
        if (outcome.ok === false) {
            if (outcome.kind !== 'declined') {
                notice = text.deleteOutcome[outcome.kind]
            }
        } else {
            notice = text.deleted
        }
    }

    function ceilingsText(key: LibraryLimitKey): string {
        const lines = LIBRARY_LIMIT_KEYS
            .filter((other) => LIBRARY_LIMIT_RULES[other].hard !== null)
            .map((other) => `${text.limitKey[other]}: ${shown(other, LIBRARY_LIMIT_RULES[other].hard as number)}`)
        const own = LIBRARY_LIMIT_RULES[key].hard === null ? `\n${text.ceilingsNone}` : ''
        return `${text.ceilings(lines.join('\n'))}${own}`
    }

    async function setLimit(key: LibraryLimitKey) {
        limitNotice = ''
        const typed = drafts[key].trim()
        if (!/^\d{1,15}$/.test(typed)) {
            limitNotice = text.limitInvalid
            return
        }
        const value = Number(typed)
        const now = readLibraryLimits(DBState.db.utilityLibraryLimits).limits
        // Raising a limit or turning it off asks first; cancelling writes nothing.
        if (isLoosening(now, key, value, storedLimits[key])) {
            if (!await alertConfirm(text.loosenConfirm(text.limitKey[key], shown(key, now[key]), ceilingsText(key)))) {
                return
            }
        }
        const result = setLibraryLimit(key, value)
        if (result.ok === false) {
            limitNotice = text.limitRefusal[result.reason]
        } else {
            drafts[key] = ''
            limitNotice = text.limitSaved
        }
    }
</script>

<div class="flex flex-col gap-3 rounded-md border border-darkborderc bg-bgcolor p-4" data-testid="library-page">
    <h3 class="text-lg font-bold">{text.heading}</h3>
    <p class="text-sm text-textcolor2">{text.intro}</p>

    <div class="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={busy} onclick={importZip}>{text.importZip}</Button>
        <Button className="min-h-11" styled="outlined" onclick={onclose}>{language.utility.library.closeLibrary}</Button>
    </div>

    {#if notice}
        <p class="text-sm text-textcolor" role="status" data-testid="library-notice">{notice}</p>
    {/if}
    {#if refused.length > 0}
        <div class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="library-refused">
            <ul class="list-disc pl-6">
                {#each refused as entry}
                    <li class="break-all">{workspaceText.refusedLine(escapeBidiControls(entry.name), workspaceText.reason[entry.reason])}</li>
                {/each}
            </ul>
        </div>
    {/if}

    <h4 class="font-bold">{text.entries}</h4>
    {#if !library.ok}
        <p class="text-sm text-draculared" role="alert" data-testid="library-list-unreadable">{text.listUnreadable}</p>
    {:else if library.entries.length === 0}
        <p class="text-textcolor2" data-testid="library-empty">{text.none}</p>
    {:else}
        <ul class="flex flex-col gap-2" data-testid="library-entries">
            {#each library.entries as entry (entry.index)}
                <li class="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 {entry.read.ok ? 'border-darkborderc' : 'border-draculared'}" data-testid="library-entry">
                    <div class="flex min-w-0 flex-1 flex-col">
                        {#if entry.read.ok}
                            <span class="break-words font-bold">{entry.read.record.name}</span>
                            <span class="text-sm text-textcolor2">{text.entryMeta(entry.read.record.files, formatBytes(entry.read.record.bytes), escapeBidiControls(entry.read.record.source.name))}</span>
                        {:else}
                            <span class="text-sm text-draculared" data-testid="library-entry-unreadable">{text.unreadable}</span>
                        {/if}
                    </div>
                    <Button className="min-h-11" styled="danger" onclick={() => remove(entry.raw, entry.read.ok ? entry.read.record.name : text.unreadable)}>{text.delete}</Button>
                </li>
            {/each}
        </ul>
    {/if}

    <h4 class="font-bold">{text.limitsHeading}</h4>
    <p class="text-sm text-textcolor2">{text.limitsIntro}</p>
    {#if limitsRead.limitsUnreadable}
        <p class="text-sm text-draculared" role="alert" data-testid="library-limits-unreadable">{text.limitsUnreadable}</p>
    {/if}
    {#if loosened}
        <p class="text-sm text-draculared" role="status" data-testid="library-limits-loosened">{text.limitsLoosened}</p>
    {/if}
    {#if overLimit}
        <p class="text-sm text-draculared" role="status" data-testid="library-limits-over">{text.limitsOver}</p>
    {/if}
    {#if limitNotice}
        <p class="text-sm text-textcolor" role="status" data-testid="library-limit-notice">{limitNotice}</p>
    {/if}
    <ul class="flex flex-col gap-2" data-testid="library-limits">
        {#each LIBRARY_LIMIT_KEYS as key (key)}
            <li class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc px-3 py-2" data-testid="library-limit-row">
                <div class="flex min-w-0 flex-1 basis-40 flex-col">
                    <span id="library-limit-{key}" class="font-bold">{text.limitKey[key]}</span>
                    <span class="text-sm text-textcolor2" data-testid="library-limit-value">
                        {text.limitValue(storedLimits[key] === 0 && !limitsRead.limitsUnreadable ? text.limitOff : shown(key, limitsRead.limits[key]), shown(key, LIBRARY_LIMIT_RULES[key].default))}
                    </span>
                </div>
                <input
                    type="text"
                    inputmode="numeric"
                    class="min-h-11 w-32 rounded-md border border-darkborderc bg-transparent px-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                    aria-labelledby="library-limit-{key}"
                    data-testid="library-limit-input"
                    disabled={limitsRead.limitsUnreadable}
                    bind:value={drafts[key]}
                />
                <Button className="min-h-11" styled="outlined" disabled={limitsRead.limitsUnreadable} onclick={() => setLimit(key)}>{text.limitSet}</Button>
            </li>
        {/each}
    </ul>
</div>

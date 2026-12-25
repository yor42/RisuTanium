<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { afterFlush } from '../../ts/afterFlush'
    import { XIcon } from '@lucide/svelte'
    import { alertError } from '../../ts/alert'
    import { language } from '../../lang'
    import { askRiskyTurnOn, type RiskyAsk } from '../../ts/studio/edit/riskyConfirm.svelte'
    import { pinnedDesc, withRiskyConfirm } from '../../ts/studio/edit/riskyReplay'
    import { loreStepText, memberStepText, objItemPreview, objRefusalText, onboardingStepText, regexStepText, removedOnboardingPreview, triggerStepText } from '../../ts/studio/edit/objListCopy'
    import { uniqueChatById } from '../../ts/studio/edit/studioSetters'
    import { createStudioToasts, goneFileText, listReasonText, refusalTextOf, runDismissingConsumed } from '../../ts/studio/edit/studioToasts'
    import { fieldLabelText } from '../../ts/studio/history/fieldAccess'
    import type { DeletedItem, StepLabel } from '../../ts/studio/history/historyModel'
    import type { OwnerHistoryService, ReplayDesc, StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
    import { boundCharacterHides } from '../../ts/studio/history/ownerKindRules'
    import { parseOwnerKey, type OwnerKey } from '../../ts/studio/history/ownerPhase'
    import { removedOnboardingOf, type RemovedOnboarding } from '../../ts/studio/history/removedOnboarding'
    import { beginOwnerVisit, ensureStudioHistory, getStudioHistoryService, historyBannerText, studioHistoryLoadFailed } from '../../ts/studio/history/studioHistoryService.svelte'
    import { closeStudioHistory } from '../../ts/studio/studioBack.svelte'
    import { focusLost, placeFocusAfterHistory } from '../../ts/studio/historyFocus'
    import { readOwnerFields, type OwnerFields } from '../../ts/studio/ownerFields'
    import { selectedHistoryOwner, setStudioNotRestoredNotice, setStudioRestoreSheetOpen, studioScreen } from '../../ts/studio/studioScreen.svelte'
    import { DBState } from '../../ts/stores.svelte'
    import type { ToastHost } from '../../ts/toast/toastHost.svelte'

    // The History of the selected owner: its steps (newest first, with the undone ones above), the deleted first
    // messages and the restore point. Every action goes through the history service, which writes the live
    // character, marks it for saving and records the step. Nothing is rendered for a private character, a group or
    // a missing one, and that is re-checked at every render.
    interface Props {
        // The toast host whose Undo toasts an action can end; the app's own host when absent.
        host?: ToastHost
    }

    let { host }: Props = $props()

    // Set once the panel is gone: a replay that settles after that has no panel to show its outcome in, and its focus
    // placement would fall back to the whole document.
    let destroyed = false
    // The questions this panel asked: its destruction cancels them, so none outlives the panel that asked.
    const asks = new Set<RiskyAsk>()
    onDestroy(() => {
        destroyed = true
        for (const ask of [...asks]) ask.cancel()
    })

    const toasts = createStudioToasts({ service: getStudioHistoryService, host: untrack(() => host) })

    const service = $derived(getStudioHistoryService())
    const owner = $derived(selectedHistoryOwner())
    const bound = $derived(DBState.db.characters?.find((candidate) => candidate?.chaId === studioScreen.chaId))
    const parsedOwner = $derived(owner === null ? null : parseOwnerKey(owner))
    const hiddenCharacter = $derived(boundCharacterHides(parsedOwner) && (bound === undefined || bound.type === 'group' || bound.license === 'private'))
    // A chat without a unique id has no history.
    const historyOwner = $derived.by((): OwnerKey | null => {
        if (owner === null || parsedOwner === null) return null
        switch (parsedOwner.kind) {
            case 'module':
            case 'preset':
            case 'group':
                // A session owner's history is its own: no bound-character lookup applies.
                return owner
            case 'character':
            case 'chat':
                if (bound === undefined || bound.type === 'group') return null
                return parsedOwner.kind === 'chat' && uniqueChatById(bound.chats, parsedOwner.chatId) === null ? null : owner
            default: {
                const unhandled: never = parsedOwner
                void unhandled
                return owner
            }
        }
    })
    const view = $derived(service && historyOwner !== null && !hiddenCharacter ? service.view(historyOwner) : null)
    const hidden = $derived(hiddenCharacter || view?.restricted === true)

    $effect(() => {
        if (!service) {
            ensureStudioHistory()
            return
        }
        if (historyOwner !== null && !hidden) {
            const key = historyOwner
            untrack(() => beginOwnerVisit(key))
        }
    })

    const banner = $derived(view ? historyBannerText(view.banner) : null)
    // The history service could not be loaded at all: there is nothing to list until a retry builds it.
    const loadFailed = $derived(!service && studioHistoryLoadFailed())
    const rows = $derived.by(() => {
        if (!view) return []
        const newest = view.done.at(-1)?.id
        return [
            ...view.undone.map((step) => ({ step, undone: true, revertible: false })),
            ...[...view.done].reverse().map((step) => ({ step, undone: false, revertible: step.id !== newest })),
        ]
    })

    // What the last action said: a refusal, or the note that a chat's first message could not be put back.
    let message = $state<string | null>(null)
    let root = $state<HTMLElement | undefined>()
    let retryButton = $state<HTMLButtonElement | undefined>()
    // True from a Retry click until the build settles. The click moves focus to the root before the button
    // unmounts; if the build fails again while focus is still on the root, it moves to the new Retry button.
    let retrying = false

    function retry(): void {
        root?.focus()
        retrying = true
        ensureStudioHistory()
    }

    $effect(() => {
        if (loadFailed) {
            if (retrying) {
                retrying = false
                void afterFlush().then(() => {
                    if (root && document.activeElement === root) retryButton?.focus()
                })
            }
        } else if (service) {
            retrying = false
        }
    })

    $effect(() => {
        void historyOwner
        untrack(() => { message = null })
    })

    // A deleted item's restore is text-only and runs at once.
    function run(action: (svc: OwnerHistoryService, key: OwnerKey) => StudioResult): void {
        if (!service || historyOwner === null) return
        const key = historyOwner
        const before = readOwnerFields(key)
        const result = runDismissingConsumed(service, toasts, key, () => action(service, key))
        showOutcome(key, result, before)
    }

    // Undo, redo and revert run in the service's replay queue, which may ask whether asset files are still there first, so
    // the outcome arrives later. The fields are read inside the replay's own synchronous segment.
    async function replayAction(desc: ReplayDesc): Promise<void> {
        if (!service || historyOwner === null) return
        const key = historyOwner
        const svc = service
        const read: { before: OwnerFields | null } = { before: null }
        const visitId = studioScreen.visitId
        let result: StudioResult
        try {
            // An action that would turn a risky flag on asks first; a cancelled question is silent.
            const settled = await withRiskyConfirm(
                key,
                (confirmed, pin) =>
                    svc.replay(key, pinnedDesc(desc, confirmed, pin), (apply) => {
                        read.before = readOwnerFields(key)
                        return runDismissingConsumed(svc, toasts, key, apply)
                    }),
                () => !destroyed && studioScreen.visitId === visitId && historyOwner === key,
                (asker, paths) => {
                    const ask = askRiskyTurnOn(asker, paths)
                    asks.add(ask)
                    void ask.answer.then(() => asks.delete(ask))
                    return ask
                },
            )
            if (settled === null) return
            result = settled
        } catch (error) {
            // A rejected replay may already have landed its write; the error is shown, whatever became of the panel.
            alertError(error instanceof Error ? error : String(error))
            return
        }
        if (destroyed) return
        // The panel may have moved to another owner meanwhile: its message belongs to this one.
        if (historyOwner !== key) return
        showOutcome(key, result, read.before, desc.kind === 'undo')
    }

    // `undone` is true for an Undo only: the places a merge undo left as they were go to the Studio notice, whose Show lists
    // them; a redo or a revert of a merge says nothing of its own about them.
    function showOutcome(key: OwnerKey, result: StudioResult, before: OwnerFields | null, undone = false): void {
        if (result.ok === false) {
            message = objRefusalText(result) ?? refusalTextOf(result)
            return
        }
        const goneText = goneFileText(result)
        if (undone && goneText === null && result.notRestored !== undefined && result.notRestored.length > 0) {
            setStudioNotRestoredNotice(key, language.studioAssetNotRestored(result.notRestored.length), result.notRestored)
        }
        const notes: string[] = []
        if (goneText !== null) notes.push(goneText)
        if (result.already === 'undo') notes.push(language.studioHistoryAlreadyUndone)
        else if (result.already === 'redo') notes.push(language.studioHistoryAlreadyRedone)
        else if (result.dropped) notes.push(language.studioHistoryStepDropped)
        if (result.listSkipped !== undefined && result.listSkipped > 0) notes.push(language.studioHistoryRevertListSkipped)
        const reason = listReasonText(result.listReason)
        if (reason !== null) notes.push(reason)
        if (result.pairSkipped !== undefined && result.pairSkipped > 0) notes.push(language.studioHistoryRevertPairSkipped)
        if (result.modeSkipped !== undefined && result.modeSkipped > 0) notes.push(language.studioHistoryRevertModeSkipped)
        if (result.fmNotRestored) notes.push(language.studioToastRestoredFmNotice)
        message = notes.length > 0 ? notes.join(' ') : null
        void placeFocusAfterHistory(before, readOwnerFields(key), () => root?.closest('[data-part="studio"]') ?? null, () => root)
    }

    function stepText(label: StepLabel): string {
        switch (label.kind) {
            case 'field': return fieldLabelText(label.field, language)
            case 'greetingAdd': return language.studioStepGreetingAdd
            case 'greetingRemove': return language.studioStepGreetingRemove
            case 'greetingEdit': return language.studioStepGreetingEdit
            case 'greetingMove': return language.studioStepGreetingMove
            case 'greetingSwap': return language.studioStepGreetingSwap
            case 'greetingAddMany': return language.studioStepGreetingAddMany(label.count)
            case 'restorePoint': return language.studioStepRestorePoint
            case 'revert': return language.studioStepRevert
            case 'restoreDeleted': return language.studioStepRestoreDeleted
            case 'portraitAdd': return language.studioStepPortraitAdd
            case 'portraitRemove': return language.studioStepPortraitRemove
            case 'portraitMain': return language.studioStepPortraitMain
            // A delete of several rows has no name to show: it says how many.
            case 'assetDelete': return label.name === null ? language.studioStepAssetDeleteMany(label.count) : language.studioStepAssetDeleteOne(label.name)
            case 'assetRename': return language.studioStepAssetRename(label.from, label.to)
            case 'assetRemoveExtras': return language.studioStepAssetRemoveExtras(label.count, label.name)
            case 'assetMerge': return language.studioStepAssetMerge(label.from, label.to)
            // A move to no folder has no folder name to show.
            case 'assetMove': return language.studioStepAssetMove(label.count, label.folder ?? language.studioAssetNoFolder)
            case 'folderRename': return language.studioStepFolderRename(label.from, label.to)
            case 'folderDelete': return language.studioStepFolderDelete(label.name)
            case 'assetAdd': return language.studioStepAssetAdd(label.count)
            case 'folderCreate': return language.studioStepFolderCreate(label.name)
            case 'folderReorder': return language.studioStepFolderReorder
            case 'obj':
                if (label.list === 'members') return memberStepText(label)
                if (label.list === 'trigger') return triggerStepText(label)
                return label.list === 'regex' ? regexStepText(label) : loreStepText(label)
            case 'prop': return label.prop === 'onboarding' ? onboardingStepText(label) : loreStepText(label)
        }
    }

    const DELETED_PREVIEW = 80

    type DeletedRow = DeletedItem | RemovedOnboarding

    // The stored deleted items and the onboarding items the steps removed, newest first. Each removed item goes before
    // the first stored item newer than it; the stored items keep their order.
    const deletedRows = $derived.by((): DeletedRow[] => {
        if (!view) return []
        const live = (): readonly unknown[] => {
            const questions: unknown = bound !== undefined && bound.type !== 'group' ? bound.onboarding?.questions : undefined
            return Array.isArray(questions) ? questions : []
        }
        const items: DeletedRow[] = [...view.deleted]
        for (const removed of removedOnboardingOf(view.done, live)) {
            const at = items.findIndex((item) => item.at > removed.at)
            items.splice(at < 0 ? items.length : at, 0, removed)
        }
        return items.reverse()
    })

    // An obj item holds rows of a list, not one text: it shows the list's name.
    function itemPreview(item: DeletedRow): string {
        if ('question' in item) return removedOnboardingPreview(item, previewOf)
        return 'value' in item ? previewOf(item.value) : objItemPreview(item)
    }

    function previewOf(value: string): string {
        return value.length <= DELETED_PREVIEW ? value : `${value.slice(0, DELETED_PREVIEW)}…`
    }

    let restoreOpener = $state<HTMLButtonElement | undefined>()
    // The sheet unmounts on Cancel, Back and Escape; focus returns to the control that opened it unless focus
    // already sits somewhere live (a Confirm that moved it to a changed field, or Escape from outside the sheet).
    let sheetWasOpen = false
    $effect(() => {
        const open = studioScreen.restoreSheetOpen
        if (sheetWasOpen && !open) {
            void afterFlush().then(() => { if (focusLost()) restoreOpener?.focus() })
        }
        sheetWasOpen = open
    })

    const buttonClass = 'min-h-11 rounded-md border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
</script>

{#if !hidden}
    <aside bind:this={root} tabindex="-1" data-part="studio-history" aria-label={language.studioHistory} class="absolute inset-y-0 end-0 z-20 flex outline-none w-full max-w-md flex-col gap-3 overflow-y-auto border-s border-darkborderc bg-darkbg p-3 text-textcolor">
        <div class="flex items-center justify-between gap-2">
            <h2 class="min-w-0 truncate text-lg font-bold">{language.studioHistory}</h2>
            <button type="button" class="flex h-11 min-w-11 items-center justify-center rounded-md hover:bg-selected cursor-pointer" aria-label={language.studioHistoryClose} data-part="studio-history-close" onclick={closeStudioHistory}>
                <XIcon size={18} />
            </button>
        </div>
        {#if view === null}
            {#if historyOwner === null}
                <p data-part="studio-history-none" class="text-sm text-textcolor2">{language.studioHistoryNone}</p>
            {:else if loadFailed}
                <p role="status" data-part="studio-history-banner" data-banner="failed" class="rounded-md border border-darkborderc p-2 text-sm text-textcolor2">{language.studioBannerFailed}</p>
                <button bind:this={retryButton} type="button" class={buttonClass} data-part="studio-history-retry" onclick={retry}>{language.studioChipRetry}</button>
            {:else}
                <p data-part="studio-history-loading" class="text-sm text-textcolor2">{language.studioFormLoading}</p>
            {/if}
        {:else}
            {#if !view.editable}
                <p data-part="studio-history-loading" class="text-sm text-textcolor2">{language.studioFormLoading}</p>
            {/if}
            {#if banner}
                <p role="status" data-part="studio-history-banner" data-banner={view.banner} class="rounded-md border border-darkborderc p-2 text-sm text-textcolor2">{banner}</p>
            {/if}
            <p data-part="studio-history-device-note" class="text-sm text-textcolor2">{language.studioHistoryDeviceNote}</p>
            <div class="flex gap-2">
                <button type="button" class={buttonClass} data-part="studio-history-undo" disabled={!view.editable || view.done.length === 0} onclick={() => void replayAction({ kind: 'undo' })}>{language.studioHistoryUndo}</button>
                <button type="button" class={buttonClass} data-part="studio-history-redo" disabled={!view.editable || view.undone.length === 0} onclick={() => void replayAction({ kind: 'redo' })}>{language.studioHistoryRedo}</button>
            </div>
            {#if message}
                <p role="status" data-part="studio-history-message" class="text-sm text-draculared">{message}</p>
            {/if}
            <section class="flex flex-col gap-2" aria-label={language.studioHistorySteps}>
                <h3 class="font-bold">{language.studioHistorySteps}</h3>
                {#if rows.length === 0}
                    <p data-part="studio-history-empty" class="text-sm text-textcolor2">{language.studioHistoryEmpty}</p>
                {:else}
                    <ul class="flex flex-col gap-1" data-part="studio-history-steps">
                        {#each rows as row (row.step.id)}
                            <li data-part="studio-history-step" data-step-id={row.step.id} data-undone={row.undone ? 'true' : undefined} class="flex items-center justify-between gap-2 rounded-md border border-darkborderc px-2 py-1">
                                <span class="min-w-0 break-words {row.undone ? 'text-textcolor2' : ''}">
                                    {#if row.undone}<span data-part="studio-history-undone" class="me-1 rounded border border-darkborderc px-1 text-xs">{language.studioHistoryUndone}</span>{/if}{stepText(row.step.label)}
                                </span>
                                {#if row.revertible}
                                    <button type="button" class={buttonClass} data-part="studio-history-revert" disabled={!view.editable} onclick={() => void replayAction({ kind: 'revert', stepId: row.step.id })}>{language.studioHistoryRevert}</button>
                                {/if}
                            </li>
                        {/each}
                    </ul>
                {/if}
            </section>
            <section class="flex flex-col gap-2" aria-label={language.studioHistoryDeleted}>
                <h3 class="font-bold">{language.studioHistoryDeleted}</h3>
                {#if deletedRows.length === 0}
                    <p data-part="studio-history-deleted-empty" class="text-sm text-textcolor2">{language.studioHistoryDeletedEmpty}</p>
                {:else}
                    <ul class="flex flex-col gap-1" data-part="studio-history-deleted">
                        {#each deletedRows as item (item.id)}
                            <li data-part="studio-history-deleted-item" data-deleted-id={item.id} class="flex items-center justify-between gap-2 rounded-md border border-darkborderc px-2 py-1">
                                <span class="min-w-0 break-words">{itemPreview(item)}</span>
                                <button type="button" class={buttonClass} data-part="studio-history-restore-item" aria-label="{language.studioHistoryRestoreItem}: {itemPreview(item)}" disabled={!view.editable} onclick={() => run((svc, key) => svc.restoreDeleted(key, item.id))}>{language.studioHistoryRestoreItem}</button>
                            </li>
                        {/each}
                    </ul>
                {/if}
            </section>
            {#if view.restore}
                <section class="flex flex-col gap-2" aria-label={language.studioHistoryRestorePoint}>
                    <h3 class="font-bold">{language.studioHistoryRestorePoint}</h3>
                    <p class="text-sm text-textcolor2">{language.studioHistoryRestorePointNote}</p>
                    <div>
                        <button bind:this={restoreOpener} type="button" class={buttonClass} data-part="studio-history-restore-open" aria-haspopup="dialog" disabled={!view.editable} onclick={() => setStudioRestoreSheetOpen(true)}>{language.studioHistoryRestoreOpen}</button>
                    </div>
                </section>
            {/if}
        {/if}
    </aside>
{/if}

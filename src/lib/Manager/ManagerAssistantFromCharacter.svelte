<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { language } from 'src/lang'
    import { canCreate, selectedCount, selectionOf, type FromCharacterDraft } from 'src/ts/manager/assistantFromCharacterDraft'
    import { fromCharacterRefusalText, skipReasonText } from 'src/ts/manager/assistantFromCharacterText'
    import type { AssistantNav } from 'src/ts/manager/assistantNav.svelte'
    import { assistantRefusalText } from 'src/ts/manager/assistantRefusalText'
    import { MAX_ASSISTANT_STATE_IMAGES } from 'src/ts/process/utility/assistants/assistantModel'
    import { checkCharacterImage, createAssistantFromCharacter, type SnapshotSkipReason } from 'src/ts/process/utility/assistants/assistantSnapshotCreate'
    import { precheckCreateAssistant } from 'src/ts/process/utility/assistants/assistantStore'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import CheckInput from '../UI/GUI/CheckInput.svelte'
    import TextAreaInput from '../UI/GUI/TextAreaInput.svelte'
    import AssistantImage from '../Utility/AssistantImage.svelte'
    import ManagerAssistantCandidate from './ManagerAssistantCandidate.svelte'
    import ManagerAssistantPresetField from './ManagerAssistantPresetField.svelte'

    interface Props {
        nav: AssistantNav
        draft: FromCharacterDraft
        /** Adds a preset and opens its editor; the manager returns here with it selected. */
        onnewpreset: () => void
    }

    let { nav, draft, onnewpreset }: Props = $props()

    const text = language.utility.manager.fromCharacter
    const uid = $props.id()
    const TILES = 24

    const presets = $derived(DBState.db.taskPresets ?? [])
    // A preset that went away since it was chosen reads as no choice.
    const chosen = $derived(presets.some((preset) => preset.id === nav.createPresetId) ? nav.createPresetId : null)
    const count = $derived(selectedCount(draft))
    const full = $derived(count >= MAX_ASSISTANT_STATE_IMAGES)
    let showAll = $state(false)
    const tiles = $derived(showAll ? draft.candidates.length : Math.min(TILES, draft.candidates.length))

    // Image checks: only the portrait (when on) and the selected images, one at a time, never more than once each.
    // The controller is aborted when the preview goes away, so a check never outlives it.
    type Check = 'pending' | { ok: true } | { ok: false, reason: SnapshotSkipReason }
    let checks = $state<Record<string, Check>>({})
    const checkAbort = new AbortController()
    let queue: Promise<void> = Promise.resolve()

    function enqueue(id: string, key: string, slot: 'icon' | 'state'): void {
        checks[id] = 'pending'
        queue = queue.then(async () => {
            if (checkAbort.signal.aborted) {
                return
            }
            const result = await checkCharacterImage(key, slot, checkAbort.signal).catch((): { ok: false, reason: 'undecodable' } => ({ ok: false, reason: 'undecodable' }))
            if (checkAbort.signal.aborted) {
                return
            }
            if (result.ok === true) {
                checks[id] = { ok: true }
            }
            else if (result.reason !== 'aborted') {
                checks[id] = { ok: false, reason: result.reason }
            }
            else {
                delete checks[id]
            }
        })
    }

    $effect(() => {
        const jobs: Array<{ id: string, key: string, slot: 'icon' | 'state' }> = []
        if (draft.iconOn && draft.portrait !== null && draft.portrait.status.ok) {
            jobs.push({ id: 'portrait', key: draft.portrait.key, slot: 'icon' })
        }
        for (const candidate of draft.candidates) {
            if (candidate.on && candidate.status.ok) {
                jobs.push({ id: `${candidate.origin}:${candidate.index}`, key: candidate.key, slot: 'state' })
            }
        }
        untrack(() => {
            for (const job of jobs) {
                if (checks[job.id] === undefined) {
                    enqueue(job.id, job.key, job.slot)
                }
            }
        })
    })

    function chipOf(id: string, status: FromCharacterDraft['candidates'][number]['status']): string {
        if (status.ok === false) {
            return text.willSkip(status.reason === 'not-image' ? text.skip.notImage : text.skip.badKey)
        }
        const check = checks[id]
        if (check === 'pending') {
            return text.checking
        }
        if (check !== undefined && check.ok === false) {
            return text.willSkip(skipReasonText(check.reason))
        }
        return ''
    }

    const portraitChip = $derived(draft.iconOn && draft.portrait !== null ? chipOf('portrait', draft.portrait.status) : '')

    // Create: one attempt at a time, claimed before the first await; Cancel, Back and leaving abort the running one.
    let creating = $state(false)
    let notice = $state('')
    let createAbort: AbortController | null = null

    const early = $derived(chosen === null ? null : precheckCreateAssistant(chosen))
    const alertText = $derived(early !== null ? assistantRefusalText(early) : notice)
    const ready = $derived(chosen !== null && early === null && !creating && canCreate(draft))

    async function create(): Promise<void> {
        if (creating || chosen === null || early !== null || !canCreate(draft)) {
            return
        }
        creating = true
        notice = ''
        const abort = new AbortController()
        createAbort = abort
        const result = await createAssistantFromCharacter(selectionOf(draft, chosen), abort.signal)
        if (createAbort === abort) {
            createAbort = null
            creating = false
        }
        if (result.ok === true) {
            nav.finishFromCharacter(result.id, result.skipped)
            return
        }
        const refusal = abort.signal.aborted ? null : fromCharacterRefusalText(result.reason)
        if (refusal !== null) {
            notice = refusal
        }
    }

    function cancel(): void {
        createAbort?.abort()
        nav.back()
    }

    onDestroy(() => {
        checkAbort.abort()
        createAbort?.abort()
    })

    const fieldClass = 'w-full rounded-md border border-darkborderc bg-transparent px-4 py-2 min-h-11 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
</script>

<div class="flex flex-col gap-2 text-textcolor" data-testid="manager-assistant-preview" data-part="manager-assistant-preview">
    <h2 class="mb-2 text-xl font-bold [overflow-wrap:anywhere]" data-part="manager-assistant-preview-heading">{text.previewHeading(draft.sourceName)}</h2>

    <section class="flex flex-col gap-2" data-part="manager-assistant-preview-section">
        <h3 class="text-lg font-semibold" data-part="manager-assistant-preview-heading">{text.iconHeading}</h3>
        <div class="flex items-center gap-3">
            <span class="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-darkborderc bg-darkbg {draft.iconOn ? '' : 'opacity-50'}">
                {#if draft.portrait !== null}
                    <AssistantImage imageKey={draft.portrait.key} mode="still" size={62} alt="" />
                {/if}
            </span>
            {#if draft.portrait === null}
                <p class="text-sm text-textcolor2" data-testid="manager-assistant-preview-noportrait">{text.iconNoPortrait}</p>
            {:else}
                <CheckInput
                    check={draft.iconOn}
                    name={text.iconUsePortrait}
                    margin={false}
                    className="min-h-11"
                    disabled={!draft.portrait.status.ok}
                    onChange={(value) => { draft.iconOn = value }}
                />
            {/if}
        </div>
        {#if portraitChip !== ''}
            <p class="text-sm text-textcolor2" data-testid="manager-assistant-portrait-status">{portraitChip}</p>
        {/if}
    </section>

    <label class="mt-2 text-textcolor2" for="{uid}-name" data-part="manager-field-label">{language.utility.manager.assistantNameOptional}</label>
    <input id="{uid}-name" class={fieldClass} type="text" value={draft.name} oninput={(event) => { draft.name = event.currentTarget.value }} data-testid="manager-assistant-preview-name" data-part="manager-field" />

    <ManagerAssistantPresetField {nav} {onnewpreset} {chosen} />

    <section class="mt-4 flex flex-col gap-2 border-t border-darkborderc pt-4" data-part="manager-assistant-preview-section">
        <h3 class="text-lg font-semibold" data-part="manager-assistant-preview-heading">{text.personaHeading}</h3>
        <p class="text-sm text-textcolor2">{language.utility.manager.assistantPersonaHelp}</p>
        {#each draft.parts as part (part.part)}
            {@const label = text.part[part.part]}
            <div class="flex flex-col gap-2" data-testid="manager-assistant-part" data-part-name={part.part} data-part="manager-assistant-part">
                <div class="flex items-center gap-2">
                    <CheckInput
                        check={part.on}
                        name={label}
                        margin={false}
                        className="min-h-11"
                        onChange={(value) => { part.on = value }}
                    />
                    {#if part.text.trim() === ''}
                        <span class="text-sm text-textcolor2">{text.partEmpty}</span>
                    {/if}
                </div>
                {#if part.on}
                    <TextAreaInput bind:value={part.text} label={label} height="32" fullwidth />
                {/if}
            </div>
        {/each}
    </section>

    <section class="mt-4 flex flex-col gap-2 border-t border-darkborderc pt-4" data-part="manager-assistant-preview-section">
        <h3 class="text-lg font-semibold" data-part="manager-assistant-preview-heading">{language.utility.manager.images.statusHeading}</h3>
        {#if draft.candidates.length === 0}
            <p class="text-sm text-textcolor2" data-testid="manager-assistant-preview-nostates">{text.statesNone}</p>
        {:else}
            <p class="text-sm font-semibold" aria-live="polite" data-testid="manager-assistant-preview-count" data-part="manager-assistant-preview-count">{text.statesCount(count, MAX_ASSISTANT_STATE_IMAGES)}</p>
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="manager-assistant-candidates" data-part="manager-assistant-candidates">
                {#each draft.candidates.slice(0, tiles) as candidate, index (`${candidate.origin}:${candidate.index}`)}
                    <ManagerAssistantCandidate {draft} {index} {full} chip={chipOf(`${candidate.origin}:${candidate.index}`, candidate.status)} />
                {/each}
            </div>
            {#if tiles < draft.candidates.length}
                <div data-part="manager-assistant-actions">
                    <Button className="min-h-11" styled="outlined" onclick={() => { showAll = true }}>{text.statesShowAll(draft.candidates.length)}</Button>
                </div>
            {/if}
        {/if}
    </section>

    {#if alertText !== ''}
        <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-assistant-preview-notice" data-part="manager-alert">{alertText}</p>
    {/if}
    <div class="mt-2 flex flex-wrap gap-2 border-t border-darkborderc pt-4" data-part="manager-assistant-actions">
        <Button className="min-h-11" disabled={!ready} onclick={create}>{language.utility.manager.assistantCreate}</Button>
        <Button className="min-h-11" styled="outlined" onclick={cancel}>{language.cancel}</Button>
    </div>
</div>

<script lang="ts">
    import { language } from '../../../lang'
    import { DBState } from '../../../ts/stores.svelte'
    import { DEFAULT_RECALL_COUNT, MAX_RECALL_COUNT, MIN_RECALL_COUNT, readMemory, type LegacyChoiceValue } from '../../../ts/process/utility/assistants/memoryModel'
    import CasualExcluded from './CasualExcluded.svelte'
    import { changeAnswer, resetRecall, setRecall, turnCasualMemoryOff, turnCasualMemoryOn, type ActionResult } from './memoryActions'
    import { memoryNoticeText } from './memoryNotice'

    /**
     * The settings that every assistant shares: the number of recalled items and the answer about older chats, and the memory of
     * chats without an assistant (its switch and the messages left out of it). All are read
     * from the stored container (no local copy), so a refused or dismissed change leaves the controls showing what is stored.
     * `focusRequest` asks for one scroll and focus; `onfocusdone` clears the request.
     */
    interface Props {
        focusRequest?: boolean
        onfocusdone?: () => void
    }

    let { focusRequest = false, onfocusdone }: Props = $props()

    const uid = $props.id()
    const text = $derived(language.utility.memory)
    const memory = $derived(readMemory(DBState.db.utilityMemory))
    const inert = $derived(memory.kind === 'inert')
    const effective = $derived(memory.kind === 'usable' ? memory.recallCount : DEFAULT_RECALL_COUNT)
    // The reader returns the stored value itself when it is valid and the default otherwise, so a stored value that differs
    // from it is one this build cannot read; the writer keeps it, and so does this screen.
    const recallStored = $derived(memory.kind === 'usable' && memory.raw.recallCount !== undefined)
    const recallUnreadable = $derived(memory.kind === 'usable' && memory.raw.recallCount !== undefined && memory.raw.recallCount !== memory.recallCount)
    const recallLocked = $derived(inert || recallUnreadable)
    const stored = $derived<LegacyChoiceValue | null>(memory.kind === 'usable' && memory.choice.state === 'readable' ? memory.choice.choice : null)
    const answerUnreadable = $derived(memory.kind === 'usable' && memory.choice.state === 'unreadable')
    const casualNewer = $derived(memory.kind === 'usable' && memory.casual.state === 'unreadable')
    const casualOn = $derived(memory.kind === 'usable' && memory.casual.state === 'readable' && memory.casual.on)
    const casualLocked = $derived(inert || casualNewer)

    let notice = $state('')
    let section = $state<HTMLElement>()

    function show(result: ActionResult): void {
        const next = 'key' in result ? memoryNoticeText(result) : ''
        if (next !== '' && next === notice) {
            notice = ''
            requestAnimationFrame(() => { notice = next })
            return
        }
        notice = next
    }

    // The field is one-way: after a refused or invalid commit Svelte would not rewrite an unchanged value, so the field is
    // reset by hand to what is effective. A refused value is never left showing.
    function commit(event: Event & { currentTarget: HTMLInputElement }): void {
        const field = event.currentTarget
        notice = ''
        show(setRecall(field.value))
        field.value = String(effective)
    }

    function useDefault(): void {
        notice = ''
        show(resetRecall())
    }

    async function choose(event: MouseEvent & { currentTarget: HTMLButtonElement }, choice: LegacyChoiceValue): Promise<void> {
        notice = ''
        show(await changeAnswer(choice, event.currentTarget))
    }

    async function chooseCasual(event: MouseEvent & { currentTarget: HTMLButtonElement }, on: boolean): Promise<void> {
        notice = ''
        show(on ? await turnCasualMemoryOn(event.currentTarget) : turnCasualMemoryOff())
    }

    $effect(() => {
        if (!focusRequest) return
        section?.scrollIntoView?.({ block: 'start' })
        section?.focus()
        onfocusdone?.()
    })

    const choices: ReadonlyArray<readonly [LegacyChoiceValue, 'legacyIncluded' | 'legacyLeftOut']> = [['include', 'legacyIncluded'], ['exclude', 'legacyLeftOut']]
</script>

<section
    bind:this={section}
    tabindex="-1"
    aria-labelledby="{uid}-heading"
    class="mt-4 flex flex-col gap-3 border-t border-darkborderc pt-4 text-textcolor"
    data-testid="manager-memory-profile"
    data-part="manager-memory-profile"
>
    <h2 id="{uid}-heading" class="text-xl font-bold [overflow-wrap:anywhere]">{text.profileHeading}</h2>

    {#if inert}
        <p class="text-sm text-textcolor2" data-testid="manager-memory-profile-standing">{text.newerContainer}</p>
    {/if}

    <div class="flex flex-col gap-1">
        <div class="flex flex-wrap items-center gap-2">
            <label class="text-textcolor2" for="{uid}-recall">{text.recallLabel}</label>
            <input
                id="{uid}-recall"
                type="number"
                min={MIN_RECALL_COUNT}
                max={MAX_RECALL_COUNT}
                step="1"
                class="min-h-11 w-24 rounded-md border border-darkborderc bg-transparent px-3 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                value={effective}
                disabled={recallLocked}
                aria-describedby="{uid}-recall-help"
                data-testid="manager-memory-recall"
                onchange={commit}
            />
            {#if !recallStored && !recallUnreadable}
                <span class="text-sm text-textcolor2" data-testid="manager-memory-recall-default">{text.recallDefault}</span>
            {/if}
            <button
                type="button"
                class="risu-focus-ring min-h-11 rounded-md border border-darkborderc px-3 text-textcolor disabled:opacity-50"
                disabled={recallLocked || !recallStored}
                data-testid="manager-memory-recall-reset"
                onclick={useDefault}
            >{text.recallReset}</button>
        </div>
        <p id="{uid}-recall-help" class="text-sm text-textcolor2">{text.recallHelp(MIN_RECALL_COUNT, MAX_RECALL_COUNT, DEFAULT_RECALL_COUNT)}</p>
        {#if recallUnreadable}
            <p class="text-sm text-textcolor2" data-testid="manager-memory-recall-newer">{text.recallNewer(DEFAULT_RECALL_COUNT)}</p>
        {/if}
    </div>

    {#if !inert}
        {#if memory.kind === 'absent' || (memory.kind === 'usable' && memory.choice.state === 'absent')}
            <p class="text-sm text-textcolor2" data-testid="manager-memory-legacy-unasked">{text.legacyNotAsked}</p>
        {:else if answerUnreadable}
            <p class="text-sm text-textcolor2" data-testid="manager-memory-legacy-newer">{text.newerLegacyChoice}</p>
        {:else}
            <div class="flex flex-col gap-1">
                <span id="{uid}-legacy" class="text-textcolor2">{text.legacyLabel}</span>
                <div class="flex flex-wrap gap-2" role="group" aria-labelledby="{uid}-legacy">
                    {#each choices as [value, label] (value)}
                        <button
                            type="button"
                            class="risu-focus-ring min-h-11 rounded-md border px-4 text-textcolor {stored === value ? 'border-borderc bg-selected/30' : 'border-darkborderc'}"
                            aria-pressed={stored === value}
                            data-testid="manager-memory-legacy-{value}"
                            onclick={(event) => choose(event, value)}
                        >{text[label]}</button>
                    {/each}
                </div>
            </div>
        {/if}
    {/if}

    <div class="flex flex-col gap-1 border-t border-darkborderc pt-3" data-testid="manager-memory-casual">
        <h3 class="text-lg font-bold [overflow-wrap:anywhere]">{text.casualHeading}</h3>
        <span id="{uid}-casual-label" class="text-textcolor2">{text.casualLabel}</span>
        <div class="flex flex-wrap gap-2" role="group" aria-labelledby="{uid}-casual-label" aria-describedby="{uid}-casual-help">
            {#each [true, false] as value (value)}
                <button
                    type="button"
                    class="risu-focus-ring min-h-11 rounded-md border px-4 text-textcolor disabled:opacity-50 {casualOn === value ? 'border-borderc bg-selected/30' : 'border-darkborderc'}"
                    aria-pressed={casualOn === value}
                    disabled={casualLocked}
                    data-testid="manager-memory-casual-{value ? 'on' : 'off'}"
                    onclick={(event) => chooseCasual(event, value)}
                >{value ? text.summaryOn : text.summaryOff}</button>
            {/each}
        </div>
        <p id="{uid}-casual-help" class="text-sm text-textcolor2" data-testid="manager-memory-casual-help">{text.casualHelp}</p>
        {#if casualNewer}
            <p class="text-sm text-textcolor2" data-testid="manager-memory-casual-newer">{text.casualNewer}</p>
        {/if}
        {#if casualOn && stored === 'exclude'}
            <p class="text-sm text-textcolor2" data-testid="manager-memory-casual-legacy">{text.casualLegacyExcluded}</p>
        {/if}
        <CasualExcluded />
    </div>

    <p role="status" aria-live="polite" class="text-sm text-draculared" data-testid="manager-memory-profile-notice">{notice}</p>
</section>

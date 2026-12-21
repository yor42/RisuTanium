<script lang="ts">
    import { language } from 'src/lang'
    import { stateNameProblem, type FromCharacterDraft } from 'src/ts/manager/assistantFromCharacterDraft'
    import CheckInput from '../UI/GUI/CheckInput.svelte'
    import AssistantImage from '../Utility/AssistantImage.svelte'

    interface Props {
        draft: FromCharacterDraft
        index: number
        /** The words of the chip: why the image will be skipped, or that it is being checked; empty when it is fine. */
        chip: string
        /** The selection is full: an image that is off cannot be turned on. */
        full: boolean
    }

    let { draft, index, chip, full }: Props = $props()

    const text = language.utility.manager.fromCharacter
    const uid = $props.id()

    const candidate = $derived(draft.candidates[index])
    const problem = $derived(candidate.on ? stateNameProblem(draft, index) : null)
    const problemText = $derived(problem === 'empty' ? text.stateNameEmpty : problem === 'unusable' ? text.stateNameUnusable : problem === 'duplicate' ? text.stateNameDuplicate : '')
</script>

<div
    class="flex min-w-0 flex-col gap-2 rounded-md border-2 p-2 {candidate.on ? 'border-selected bg-selected/20' : 'border-darkborderc'}"
    data-testid="manager-assistant-candidate"
    data-origin={candidate.origin}
    data-picked={candidate.on ? 'true' : 'false'}
    data-part="manager-assistant-candidate"
>
    <div class="flex items-center gap-2">
        <span class="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-darkbg">
            <AssistantImage imageKey={candidate.key} mode="still" size={56} alt="" />
        </span>
        <CheckInput
            check={candidate.on}
            label={candidate.label}
            hiddenName
            margin={false}
            className="min-h-11 min-w-11"
            disabled={!candidate.status.ok || (!candidate.on && full)}
            onChange={(value) => { draft.candidates[index].on = value }}
        />
    </div>
    <input
        class="w-full rounded-md border border-darkborderc bg-transparent px-2 py-1 min-h-11 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
        type="text"
        aria-label={text.stateName}
        aria-invalid={problem === null ? undefined : 'true'}
        aria-describedby={problem === null ? undefined : `${uid}-problem`}
        value={candidate.label}
        oninput={(event) => { draft.candidates[index].label = event.currentTarget.value }}
        data-testid="manager-assistant-candidate-name"
    />
    {#if problem !== null}
        <p id="{uid}-problem" class="text-sm text-draculared" data-testid="manager-assistant-candidate-problem">{problemText}</p>
    {/if}
    {#if chip !== ''}
        <p class="text-sm text-textcolor2" data-testid="manager-assistant-candidate-status" data-part="manager-assistant-candidate-status">{chip}</p>
    {/if}
</div>

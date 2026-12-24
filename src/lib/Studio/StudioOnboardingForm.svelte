<script lang="ts">
    import { language } from '../../lang'
    import { DBState } from '../../ts/stores.svelte'
    import { canEditOnboarding } from '../../ts/onboarding'

    // The onboarding editor of the character named by `chaId`, inside the Scripts kind. It edits the live character
    // directly and marks it for saving; it takes no step in Studio's history, so the note says so. A private or group
    // character shows nothing, the same rule the classic editor and the other Studio script forms follow.
    interface Props {
        chaId: string
    }

    let { chaId }: Props = $props()

    const live = $derived(DBState.db.characters?.find((candidate) => candidate?.chaId === chaId))
    // The editor pulls in the preview layer and the HTML parser, so it loads only when the form is shown.
    const loadEditor = () => import('../SideBars/OnboardingEditor.svelte')
</script>

{#if canEditOnboarding(live)}
    <section data-part="studio-char-onboarding-form" class="mx-auto flex w-full max-w-3xl flex-col gap-2 mt-4">
        <p data-part="studio-char-onboarding-note" role="note" class="rounded-md border border-darkborderc p-2 text-sm text-textcolor2">{language.studioOnboardingNoUndo}</p>
        {#await loadEditor() then editor}
            <editor.default {chaId} />
        {:catch}{/await}
    </section>
{/if}

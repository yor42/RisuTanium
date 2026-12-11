<script lang="ts">
    import { language } from 'src/lang'
    import ActivityGrid from '../Usage/ActivityGrid.svelte'

    const uid = $props.id()
    const activityHeadingId = `${uid}-home-activity`
</script>

<!-- The compact token grid, shared by the Roleplay and Hybrid Homes; each Home decides whether to show it. -->
<section data-part="home-activity" aria-labelledby={activityHeadingId} class="mt-4">
    <h2 id={activityHeadingId} data-part="home-heading" class="mb-[var(--home-space-4)] text-[length:var(--home-text-sm)] font-bold text-[color:var(--home-ink-2)]">{language.usageStats.activityTitle}</h2>
    <ActivityGrid variant="compact" />
</section>

<script lang="ts">
    import { language } from 'src/lang'
    import { DBState } from 'src/ts/stores.svelte'
    import type { HomeMode } from 'src/ts/storage/homeModes'
    import { pageStorageModeStore } from 'src/ts/storage/pageStorageMode'
    import { utilityVisible } from '../../Utility/utilityGate'
    import { openUtilityEntry } from '../../Utility/hybridEntry'
    import { switcherEntries } from './homeSwitcher'

    // Read-only: the entries follow the stored mode fields through `shownModes` and nothing here
    // writes them. A held mode is an inert, disabled radio carrying its "coming later" tag; Hybrid and Utility are
    // buttons that open the Utility screen in that mode while Utility is available, and held otherwise.
    const entries = $derived(switcherEntries({
        visibleModes: DBState.db.visibleModes,
        hideUnusedModes: DBState.db.hideUnusedModes,
    }, undefined, utilityVisible($pageStorageModeStore) ? ['hybrid', 'utility'] : []))

    // Two switchers can be mounted together, so the description ids carry the instance id.
    const uid = $props.id()

    const modeNames: Record<HomeMode, () => string> = {
        rp: () => language.settingsShellModesNameRp,
        hybrid: () => language.settingsShellModesNameHybrid,
        utility: () => language.settingsShellModesNameUtility,
    }
</script>

{#if entries.length > 0}
    <!-- On the phone band (under 768 px) tighter gap and padding and a screen-reader-only "coming later" tag keep the three entries on one row; the held tile stays dimmed and disabled, and aria-describedby still names the tag. -->
    <fieldset class="mt-2 flex flex-wrap items-center gap-2 max-[767.98px]:gap-1.5 border-0 p-0">
        <legend class="sr-only">{language.homeModeSwitcherLabel}</legend>
        {#each entries as entry (entry.mode)}
            {#if entry.navigable}
                <button
                    type="button"
                    class="risu-focus-ring flex min-h-11 items-center gap-2 max-[767.98px]:gap-1.5 rounded-md border border-borderc/10 bg-darkbg px-4 max-[767.98px]:px-2.5 py-2 text-textcolor2 cursor-pointer hover:bg-selected/50"
                    data-testid="home-mode-{entry.mode}"
                    onclick={() => {
                        void openUtilityEntry(entry.mode === 'utility' ? 'utility' : 'hybrid')
                    }}
                >{modeNames[entry.mode]()}</button>
            {:else}
            <label
                class="flex min-h-11 items-center gap-2 max-[767.98px]:gap-1.5 rounded-md border px-4 max-[767.98px]:px-2.5 py-2 {entry.current
                    ? 'border-selected bg-selected/30 text-textcolor'
                    : 'border-borderc/10 bg-darkbg text-textcolor2'} {entry.held ? 'opacity-60' : 'cursor-pointer hover:bg-selected/50'}"
            >
                <input
                    type="radio"
                    name="home-mode"
                    value={entry.mode}
                    checked={entry.current}
                    disabled={entry.held}
                    aria-disabled={entry.held ? 'true' : undefined}
                    aria-label={modeNames[entry.mode]()}
                    aria-describedby={entry.held ? `${uid}-${entry.mode}-held` : undefined}
                    class="h-4 w-4"
                />
                <span>{modeNames[entry.mode]()}</span>
                {#if entry.held}
                    <span id="{uid}-{entry.mode}-held" class="text-xs text-textcolor2 max-[767.98px]:sr-only">{language.homeModeComingLater}</span>
                {/if}
            </label>
            {/if}
        {/each}
    </fieldset>
{/if}

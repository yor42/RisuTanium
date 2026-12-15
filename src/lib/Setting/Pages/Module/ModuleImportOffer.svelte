<script lang="ts">
    import { onDestroy, onMount } from 'svelte'
    import { language } from 'src/lang'
    import type { ModuleManagerOffer } from 'src/ts/pluginImport/offer'

    /**
     * The one-time offer to import module-manager data, shown on the Modules page. The import core loads on use: a core
     * that cannot load shows no offer and never breaks the list. The offer is a plain value filled when the page opens and
     * after each click, never a derived value over the database, so the page does not read the module list on every change.
     */

    type OfferModules = {
        offer: typeof import('src/ts/pluginImport/offer')
        run: typeof import('src/ts/pluginImport/run')
    }

    let modules = $state<OfferModules | null>(null)
    let offer = $state<ModuleManagerOffer>('hidden')
    let importing = $state(false)
    // Only the newest answer is kept: a slow earlier question must not bring the offer back after Not now.
    let asked = 0
    let destroyed = false

    async function refresh(): Promise<void> {
        const at = ++asked
        let next: ModuleManagerOffer = 'hidden'
        if (modules !== null) {
            try {
                next = await modules.offer.moduleManagerOfferState(modules.run.pluginImportRunning())
            } catch {
                next = 'hidden'
            }
        }
        if (!destroyed && at === asked) {
            offer = next
        }
    }

    onMount(() => {
        void Promise.all([import('src/ts/pluginImport/offer'), import('src/ts/pluginImport/run')])
            .then(([offerModule, runModule]) => {
                modules = { offer: offerModule, run: runModule }
                return refresh()
            })
            .catch(() => { /* No offer: the list works without it. */ })
    })

    onDestroy(() => { destroyed = true })

    async function importNow(): Promise<void> {
        if (modules === null || importing) return
        importing = true
        try {
            await modules.offer.importModuleManager()
        } finally {
            importing = false
            void refresh()
        }
    }

    function notNow(): void {
        modules?.offer.dismiss('moduleManager')
        void refresh()
    }
</script>

{#if offer !== 'hidden'}
    <div class="mt-4 flex flex-wrap items-center gap-2 rounded-md border border-borderc px-3 py-2" role="group" aria-label={language.pluginImportRow} data-part="settings-modules-offer">
        <p class="min-w-0 flex-1 text-sm text-textcolor2">{language.pluginImportOfferModuleManager(offer.presets, offer.sets, offer.modules, offer.folderOwners)}</p>
        <button type="button" class="px-3 min-h-11 rounded-md border border-borderc bg-darkbutton text-textcolor disabled:opacity-50 disabled:cursor-not-allowed" disabled={importing} data-part="settings-modules-offer-import" onclick={() => { void importNow() }}>{language.pluginImportOfferImport}</button>
        <button type="button" class="px-3 min-h-11 rounded-md border border-borderc text-textcolor2 hover:text-textcolor disabled:opacity-50 disabled:cursor-not-allowed" disabled={importing} data-part="settings-modules-offer-dismiss" onclick={notNow}>{language.pluginImportOfferNotNow}</button>
    </div>
{/if}

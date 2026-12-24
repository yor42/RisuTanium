<script lang="ts">
    import { onDestroy, onMount, untrack } from 'svelte'
    import { CodeXmlIcon, ListOrderedIcon, PlusIcon, RefreshCwIcon } from '@lucide/svelte'
    import { language } from '../../lang'
    import { fillLang } from '../../lang/fill'
    import { alertError, alertNormal, alertSelect } from '../../ts/alert'
    import { hotReloadPluginFiles } from '../../ts/plugins/apiV3/developMode'
    import { pluginAliasIndex } from '../../ts/plugins/pluginMeta'
    import { dropGap } from '../../ts/chatShell/customizeOrder'
    import { movePluginTo } from '../../ts/plugins/pluginOrder'
    import { importPlugin, type RisuPlugin } from '../../ts/plugins/plugins.svelte'
    import {
        pluginUpdateVersion,
        readUpdateRecord,
        runPluginUpdateCheck,
        shouldAutoCheck,
        summarizeUpdateRecord,
        type UpdateRecord,
        type UpdateRecordStorage,
    } from '../../ts/plugins/pluginUpdateCheck'
    import type { PluginManagerOffer } from '../../ts/pluginImport/offer'
    import { downloadPluginStarter } from '../../ts/setting/pluginStarterDownload'
    import { DBState } from '../../ts/stores.svelte'
    import { createListDrag } from '../../ts/studio/listDrag.svelte'
    import CheckInput from '../UI/GUI/CheckInput.svelte'
    import PluginRow from './plugins/PluginRow.svelte'

    /**
     * The Plugins page: one list of installed plugins. The page never filters or rewrites the list; only a row's own
     * actions write it, and Arrange mode moves rows through Move up and Move down, or by dragging a row's grip (the list
     * order is also the order plugins start in). The last update check is kept on this device only, and a check runs by itself at most once a
     * day, when the page opens, never on render. The Plugin Manager display-name offer loads on use: an import core
     * that cannot load shows no offer and never breaks the list.
     */

    // Reached lazily so a storage that refuses access reads as "no record" inside the seam's guards.
    const storage: UpdateRecordStorage = {
        getItem: (key) => localStorage.getItem(key),
        setItem: (key, value) => localStorage.setItem(key, value),
    }

    type OfferModules = {
        offer: typeof import('../../ts/pluginImport/offer')
        run: typeof import('../../ts/pluginImport/run')
    }

    let record = $state<UpdateRecord | null>(readUpdateRecord(storage))
    let checking = $state(false)
    let arranging = $state(false)
    let modules = $state<OfferModules | null>(null)
    // The run lock is not reactive: a click or a finished import bumps this so the offer is asked again.
    let offerTick = $state(0)
    let importing = $state(false)

    const plugins = $derived(DBState.db.plugins ?? [])
    const checkable = $derived(plugins.some((plugin) => !!plugin.updateURL))
    const aliases = $derived(pluginAliasIndex(DBState.db))
    const summary = $derived(summarizeUpdateRecord(record, plugins, aliases))
    const offer = $derived.by((): PluginManagerOffer => {
        void offerTick
        if (modules === null) return 'hidden'
        try {
            return modules.offer.pluginManagerOfferState(modules.run.pluginImportRunning())
        } catch {
            return 'hidden'
        }
    })

    async function checkNow(): Promise<void> {
        if (checking) return
        checking = true
        try {
            record = await runPluginUpdateCheck(DBState.db.plugins ?? [], {
                fetcher: (url, init) => fetch(url, init),
                now: () => Date.now(),
                storage,
                aliases: pluginAliasIndex(DBState.db),
            })
        } finally {
            checking = false
        }
    }

    onMount(() => {
        if (checkable && shouldAutoCheck(record, Date.now())) {
            void checkNow()
        }
        void Promise.all([import('../../ts/pluginImport/offer'), import('../../ts/pluginImport/run')])
            .then(([offerModule, runModule]) => { modules = { offer: offerModule, run: runModule } })
            .catch(() => { /* No offer: the list works without it. */ })
    })

    async function importNames(): Promise<void> {
        if (modules === null || importing) return
        importing = true
        try {
            const result = await modules.offer.importPluginManagerAliases()
            if (result.status === 'nothing') {
                alertNormal(language.pluginImportNothing)
            }
        } finally {
            importing = false
            offerTick++
        }
    }

    function notNow(): void {
        modules?.offer.dismiss('pluginManager')
        offerTick++
    }

    async function codeMenu(): Promise<void> {
        const choice = parseInt(await alertSelect([
            language.alerts.importPluginHotReload,
            language.alerts.downloadPluginTemplate,
            language.cancel,
        ], undefined, { cancel: '2' }))
        if (choice === 0) {
            await hotReloadPluginFiles()
        } else if (choice === 1) {
            await downloadPluginStarter({
                fetcher: (url) => fetch(url),
                download: async (fileName, data) => {
                    const { downloadFile } = await import('../../ts/globalApi.svelte')
                    return downloadFile(fileName, data)
                },
                fail: () => alertError(language.pluginsPage.starterFailed),
            })
        }
    }

    // ---------------------------------------------------------------- dragging a row (Arrange mode only)

    interface PluginTarget { plugin: RisuPlugin }
    interface PluginDrop { gap: number }

    let listEl: HTMLElement | undefined = $state()

    // The pointer is captured on the settings page scroller, so a row scrolled out of view does not end the drag.
    function scroller(): HTMLElement | null {
        return listEl?.closest<HTMLElement>('[data-part="settings-page-scroll"]') ?? null
    }

    // Gap g is the line before row g, from the rows' midpoints against the pointer, in viewport coordinates.
    function resolveDrop(clientY: number): PluginDrop {
        const rows = listEl?.querySelectorAll<HTMLElement>('[data-part="settings-plugins-item"]') ?? []
        const mids = Array.from(rows, (row) => {
            const box = row.getBoundingClientRect()
            return box.top + box.height / 2
        })
        return { gap: dropGap(mids, clientY) }
    }

    const drag = createListDrag<PluginTarget, PluginDrop>({
        scroller,
        resolveDrop,
        sameDrop: (a, b) => a === b || (a !== null && b !== null && a.gap === b.gap),
        commit: (source, drop) => { movePluginTo(source.plugin, drop.gap) },
    })
    onDestroy(() => drag.abort())

    // A change to the list, or leaving Arrange, ends a drag without writing: the rows the person saw are gone.
    $effect(() => {
        void plugins
        void arranging
        untrack(() => drag.abort())
    })

    // The drop line sits above row `at`, or below the last row for the end gap; the two gaps that would not move
    // the dragged row show no line.
    function dropMark(at: number): 'before' | 'after' | undefined {
        const live = drag.active
        if (live === null || live.drop === null) return undefined
        const from = plugins.indexOf(live.source.plugin)
        const gap = live.drop.gap
        if (from === -1 || gap === from || gap === from + 1) return undefined
        if (gap === at) return 'before'
        if (gap === plugins.length && at === plugins.length - 1) return 'after'
        return undefined
    }

    const buttonClass = 'flex items-center gap-2 px-3 min-h-11 rounded-md bg-(--settings-raised) text-(--settings-text) hover:text-(--settings-text)'
</script>

<div class="flex flex-col gap-3" data-part="settings-plugins-page">
    <p class="text-(--settings-danger) text-sm" data-part="settings-plugins-warning">{language.pluginsPage.warning}</p>

    {#if offer !== 'hidden'}
        <div class="flex flex-wrap items-center gap-2 rounded-md bg-(--settings-raised) px-3 py-2" role="group" aria-label={language.pluginImportRow} data-part="settings-plugins-offer">
            <p class="min-w-0 flex-1 text-sm text-(--settings-text-2)">{language.pluginImportOfferPluginManager(offer.count)}</p>
            <button type="button" class="px-3 min-h-11 rounded-md border border-(--settings-border-strong) text-(--settings-text) disabled:opacity-50 disabled:cursor-not-allowed" disabled={importing} data-part="settings-plugins-offer-import" onclick={() => { void importNames() }}>{language.pluginImportOfferImport}</button>
            <button type="button" class="px-3 min-h-11 rounded-md border border-(--settings-border-subtle) text-(--settings-text-2) hover:text-(--settings-text) disabled:opacity-50 disabled:cursor-not-allowed" disabled={importing} data-part="settings-plugins-offer-dismiss" onclick={notNow}>{language.pluginImportOfferNotNow}</button>
        </div>
    {/if}

    <div class="flex flex-wrap gap-2">
        <button type="button" class={buttonClass} data-part="settings-plugins-add" onclick={() => { void importPlugin() }}>
            <PlusIcon aria-hidden="true" />
            <span>{language.pluginsPage.add}</span>
        </button>
        <button type="button" class={buttonClass} data-part="settings-plugins-dev" onclick={codeMenu}>
            <CodeXmlIcon aria-hidden="true" />
            <span>{language.pluginsPage.devTools}</span>
        </button>
        {#if checkable}
            <button type="button" class={buttonClass} disabled={checking} data-part="settings-plugins-check" onclick={checkNow}>
                <RefreshCwIcon aria-hidden="true" />
                <span>{language.pluginsPage.checkNow}</span>
            </button>
        {/if}
        {#if plugins.length > 1 || arranging}
            <button type="button" class={buttonClass} data-part="settings-plugins-arrange" onclick={() => { arranging = !arranging }}>
                <ListOrderedIcon aria-hidden="true" />
                <span>{arranging ? language.pluginsPage.arrangeDone : language.pluginsPage.arrange}</span>
            </button>
        {/if}
    </div>

    <CheckInput
        check={DBState.db.pluginSlowNotice === true}
        onChange={(check) => { DBState.db.pluginSlowNotice = check }}
        name={language.pluginsPage.slowNotice}
        className="min-h-11"
        margin={false}
    />

    {#if arranging}
        <p class="text-sm text-(--settings-text-2)" data-part="settings-plugins-order-note">{language.pluginsPage.orderNote}</p>
    {/if}

    <div class="flex flex-col gap-1 text-sm" role="status" aria-live="polite" data-part="settings-plugins-results">
        {#if checking}
            <span class="text-(--settings-text-2)">{language.pluginsPage.checking}</span>
        {:else}
            {#if summary.failed.length > 0}
                <span class="text-(--settings-danger)" data-part="settings-plugins-result-failed">{fillLang(language.pluginsPage.resultFailed, { count: summary.failed.length, names: summary.failed.join(', ') })}</span>
            {/if}
            {#if summary.updates > 0}
                <span class="text-(--settings-text)" data-part="settings-plugins-result-updates">{fillLang(language.pluginsPage.resultUpdates, { count: summary.updates })}</span>
            {/if}
            {#if summary.allCurrent}
                <span class="text-(--settings-text-2)" data-part="settings-plugins-result-current">{language.pluginsPage.resultAllCurrent}</span>
            {/if}
        {/if}
    </div>

    {#if plugins.length === 0}
        <span class="text-(--settings-text-2)">{language.noPlugins}</span>
    {/if}
    <div class="flex flex-col gap-2" bind:this={listEl}>
        {#each plugins as plugin, at (plugin)}
            <PluginRow
                {plugin}
                updateVersion={pluginUpdateVersion(record, plugin)}
                {arranging}
                first={at === 0}
                last={at === plugins.length - 1}
                dragging={drag.active?.source.plugin === plugin}
                drop={dropMark(at)}
                ongrip={(event) => { drag.start(event, { plugin }) }}
            />
        {/each}
    </div>
</div>

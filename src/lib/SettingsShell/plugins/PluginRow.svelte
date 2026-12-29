<script lang="ts">
    import { ArrowDownIcon, ArrowUpIcon, DownloadIcon, GripVerticalIcon, LinkIcon, PencilIcon, Settings2Icon, TrashIcon } from '@lucide/svelte'
    import { language } from '../../../lang'
    import { fillLang } from '../../../lang/fill'
    import { alertConfirm, alertError, alertInput, alertNormal, alertSelect } from '../../../ts/alert'
    import { ALERT_INPUT_CANCEL } from '../../../ts/alertCancel'
    import { loadPlugins, togglePluginEnabled, updatePlugin, type RisuPlugin } from '../../../ts/plugins/plugins.svelte'
    import { pluginExportFile } from '../../../ts/plugins/pluginExport'
    import { announcePluginMetaUnreadable, pluginAliasIndex, pluginLabel, setPluginAlias } from '../../../ts/plugins/pluginMeta'
    import { isPluginStopped } from '../../../ts/plugins/pluginSessionStop'
    import { openPluginSettingsMenu, undoPluginSettings, type PluginSettingsUndo } from '../../../ts/plugins/pluginSettingsFile'
    import { pluginAccess, pluginSwitchMode, pluginVersionLine } from '../../../ts/setting/pluginAccess'
    import { pluginRemovalUndoAction, removePluginEntry } from '../../../ts/setting/pluginRemoval'
    import { DBState, hotReloading } from '../../../ts/stores.svelte'
    import { postToast, postUndoToast } from '../../../ts/toast/toastHost.svelte'
    import PluginKeepAnswer from '../../Setting/PluginKeepAnswer.svelte'
    import PluginRequestEdits from '../../Setting/PluginRequestEdits.svelte'
    import PluginArgsPanel from './PluginArgsPanel.svelte'

    /**
     * One installed plugin. A plugin that cannot run (any API other than 3.0) is data only: it names the API it
     * needs, its switch is disabled and shows Off whatever is saved, and export, update and remove still work.
     * The title is the plugin's display name (alias, else its own display name, else its name) with the real name
     * beneath; prompts that ask about the plugin's code keep the real name. While the page arranges the list the
     * row shows only a drag grip, Move up and Move down. The page unmounts a row that is far from the view, so what must
     * outlive the row (whether its settings are open) belongs to the page.
     */
    interface Props {
        plugin: RisuPlugin
        /** The newer version found by the last update check, or null. */
        updateVersion: string | null
        /** The page is arranging the list: the row shows the two move buttons instead of its actions. */
        arranging?: boolean
        first?: boolean
        last?: boolean
        /** The settings of the plugin are shown. */
        open?: boolean
        ontoggleopen?: () => void
        /** Move up (-1) or Move down (1) was pressed; the page moves the row and keeps the focus on it. */
        onmove?: (step: -1 | 1) => void
        /** This row is the one being dragged. */
        dragging?: boolean
        /** The drop line of a drag over the list: above this row, or below it for the end of the list. */
        drop?: 'before' | 'after'
        /** The pointer went down on the grip; the page owns the drag. */
        ongrip?: (event: PointerEvent) => void
    }

    let { plugin, updateVersion, arranging = false, first = false, last = false, open = false, ontoggleopen, onmove, dragging = false, drop, ongrip }: Props = $props()

    const uid = $props.id()

    const aliasIndex = $derived(pluginAliasIndex(DBState.db))
    const label = $derived(pluginLabel(plugin, aliasIndex))
    const currentAlias = $derived(aliasIndex.kind === 'readable' ? aliasIndex.aliases.get(plugin.name) ?? '' : '')
    const renamable = $derived(typeof plugin.name === 'string' && plugin.name !== '')
    const access = $derived(pluginAccess(plugin))
    const mode = $derived(pluginSwitchMode(plugin))
    const on = $derived(mode === 'direct' && plugin.enabled === true)
    const versionLine = $derived(pluginVersionLine(plugin, language.pluginsPage))
    const hasArgs = $derived(Object.keys(plugin.arguments ?? {}).some((key) => !key.startsWith('hidden_')))
    const runnable = $derived(access.kind === 'limited')

    async function toggle(): Promise<void> {
        if (mode !== 'direct') return
        await togglePluginEnabled(plugin)
        // The list entry is written back through the database proxy so the plugins block is marked changed.
        const at = DBState.db.plugins.indexOf(plugin)
        if (at !== -1) DBState.db.plugins[at] = plugin
    }

    async function remove(): Promise<void> {
        const target = plugin
        // Read before the removal: the removal takes the alias with the entry.
        const name = label
        if (!(await alertConfirm(fillLang(language.pluginsPage.removeConfirm, { name })))) return
        const removed = removePluginEntry(target)
        if (!removed) return
        void loadPlugins()
        postUndoToast({
            text: fillLang(language.pluginsPage.removed, { name }),
            actionLabel: language.uiCommon.undo,
            action: pluginRemovalUndoAction(removed, loadPlugins),
        })
    }

    async function update(): Promise<void> {
        if (!(await alertConfirm(language.pluginUpdateFoundInstallIt))) return
        // Read before the download: the row can be scrolled away while it runs.
        const name = label
        if (!(await updatePlugin(plugin))) {
            postToast({ kind: 'error', text: fillLang(language.pluginsPage.updateFailed, { name }) })
        }
    }

    async function rename(): Promise<void> {
        // Only the name is kept across the dialog: the entry is looked up again by the write.
        const name = plugin.name
        const answer = await alertInput(fillLang(language.pluginsPage.renamePrompt, { name: label }), undefined, currentAlias, { cancel: ALERT_INPUT_CANCEL })
        if (answer === ALERT_INPUT_CANCEL) return
        if (setPluginAlias(DBState.db, name, answer) === 'unreadable') {
            announcePluginMetaUnreadable()
        }
    }

    async function exportScript(): Promise<void> {
        const file = pluginExportFile(plugin)
        const { downloadFile } = await import('../../../ts/globalApi.svelte')
        await downloadFile(file.fileName, file.content)
    }

    function offerSettingsUndo(text: string, undo: PluginSettingsUndo): void {
        postUndoToast({
            text,
            actionLabel: language.uiCommon.undo,
            action: {
                id: 'plugin-settings:' + undo.name,
                failedText: language.pluginsPage.settingsUndoFailed,
                async run() {
                    const outcome = undoPluginSettings(DBState.db.plugins, undo)
                    if (outcome === 'gone') {
                        return { ok: false, text: language.pluginSettingsFile.pluginGone }
                    }
                    if (outcome === 'changed') {
                        return { ok: false, text: fillLang(language.pluginsPage.settingsUndoChanged, { plugin: undo.name }) }
                    }
                    if (DBState.db.plugins.find((entry) => entry.name === undo.name)?.enabled) {
                        await loadPlugins()
                    }
                    return { ok: true, text: fillLang(language.pluginsPage.settingsRestored, { plugin: undo.name }) }
                },
            },
        })
    }

    async function openSettingsFile(): Promise<void> {
        // Only the name is kept: the plugin is looked up again after every dialog.
        const name = plugin.name
        await openPluginSettingsMenu(name, {
            plugins: () => DBState.db.plugins,
            select: (items, options) => alertSelect(items, undefined, options),
            confirm: alertConfirm,
            notify: alertNormal,
            fail: alertError,
            pickFile: async () => (await import('../../../ts/util')).selectSingleFile(['json']),
            download: async (fileName, content) => {
                const { downloadFile } = await import('../../../ts/globalApi.svelte')
                await downloadFile(fileName, content)
            },
            reload: loadPlugins,
            offerUndo: offerSettingsUndo,
        })
    }

    const iconButton = 'inline-flex items-center justify-center min-h-11 min-w-11 rounded-md text-(--settings-text-2) hover:text-(--settings-text)'
    const moveButton = iconButton + ' disabled:opacity-50 disabled:cursor-not-allowed'
</script>

<div
    class="flex flex-col gap-2 px-3 py-3 rounded-md bg-(--settings-raised) text-(--settings-text)"
    style:outline={dragging ? '1px solid var(--settings-border-strong)' : undefined}
    style:box-shadow={drop === 'before' ? '0 -3px 0 0 var(--settings-selected)' : drop === 'after' ? '0 3px 0 0 var(--settings-selected)' : undefined}
    role="group" aria-labelledby="{uid}-name" data-part="settings-plugins-item" data-plugin={plugin.name}>
    <div class="flex items-start gap-3">
        <div class="flex flex-col grow min-w-0">
            <span class="flex flex-wrap items-center gap-2">
                <span id="{uid}-name" class="font-semibold break-words" data-part="settings-plugin-name">{label}</span>
                {#if hotReloading.includes(plugin.name)}
                    <span class="text-sm rounded bg-(--settings-selected) px-2 py-1 text-(--settings-on-selected)">{language.settingsPage.hotBadge}</span>
                {/if}
            </span>
            {#if label !== plugin.name}
                <span class="text-xs text-(--settings-text-2) break-words" data-part="settings-plugin-real-name">{plugin.name}</span>
            {/if}
            <span class="text-sm text-(--settings-text-2)" data-part="settings-plugin-version">{versionLine}</span>
            <span id="{uid}-access" class="text-sm" class:text-(--settings-text-2)={runnable} class:text-(--settings-danger)={!runnable} data-part="settings-plugin-access-level">
                {#if access.kind === 'limited'}
                    {language.pluginsPage.accessLimited}
                {:else}
                    {language.pluginVersionWarn
                        .replace('{{plugin_version}}', 'API V' + access.apiLabel)
                        .replace('{{required_version}}', 'API V3')}
                {/if}
            </span>
            {#if plugin.enabled && isPluginStopped(plugin)}
                <span class="text-sm text-(--settings-text-2)" data-part="settings-plugin-stopped">{language.pluginsPage.stoppedRow}</span>
            {/if}
            {#if access.kind === 'limited' && access.ipcCount > 0}
                <span class="text-sm text-(--settings-text-2)" data-part="settings-plugin-ipc">{fillLang(language.pluginsPage.accessIpc, { count: access.ipcCount })}</span>
            {/if}
        </div>
        {#if arranging}
            <div class="flex items-center gap-1">
                <!-- The grip is a pointer affordance only: Move up and Move down stay the accessible path. -->
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <span
                    class="inline-flex items-center justify-center min-h-11 min-w-11 cursor-grab"
                    aria-hidden="true"
                    style:color="var(--settings-text-2)"
                    style:touch-action="none"
                    data-part="settings-plugin-grip"
                    onpointerdown={ongrip}
                ><GripVerticalIcon aria-hidden="true" /></span>
                <button type="button" class={moveButton} aria-label={fillLang(language.pluginsPage.moveUp, { name: label })} title={fillLang(language.pluginsPage.moveUp, { name: label })} disabled={first} data-part="settings-plugin-move-up" onclick={() => onmove?.(-1)}>
                    <ArrowUpIcon aria-hidden="true" />
                </button>
                <button type="button" class={moveButton} aria-label={fillLang(language.pluginsPage.moveDown, { name: label })} title={fillLang(language.pluginsPage.moveDown, { name: label })} disabled={last} data-part="settings-plugin-move-down" onclick={() => onmove?.(1)}>
                    <ArrowDownIcon aria-hidden="true" />
                </button>
            </div>
        {:else}
            <button
                type="button"
                role="switch"
                class="flex items-center gap-2 min-h-11 px-2 rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
                aria-checked={on}
                aria-label={label}
                aria-describedby={mode === 'disabled' ? `${uid}-access` : undefined}
                disabled={mode === 'disabled'}
                data-part="settings-plugin-enable"
                onclick={toggle}
            >
                <span class="text-sm">{on ? language.pluginsPage.switchOn : language.pluginsPage.switchOff}</span>
                <span class="w-10 h-6 rounded-full border border-(--settings-border-strong) flex items-center px-0.5" class:bg-(--settings-selected)={on} class:justify-end={on} aria-hidden="true">
                    <span class="w-5 h-5 rounded-full bg-(--settings-swatch)"></span>
                </span>
            </button>
        {/if}
    </div>

    {#if !arranging && runnable}
        <PluginKeepAnswer name={label} script={plugin.script} />
        <PluginRequestEdits name={label} script={plugin.script} />
    {/if}

    {#if !arranging}
        <div class="flex flex-wrap items-center gap-1">
            {#each plugin.customLink ?? [] as link}
                {#if typeof link.link === 'string' && (link.link.startsWith('http://') || link.link.startsWith('https://'))}
                    <a
                        href={link.link}
                        target="_blank"
                        rel="nofollow noopener noreferrer"
                        class={iconButton}
                        title={link.hoverText}
                        aria-label={link.hoverText || link.link}
                    ><LinkIcon aria-hidden="true" /></a>
                {/if}
            {/each}
            <button type="button" class={iconButton} aria-label={language.export} title={language.export} data-part="settings-plugin-export" onclick={exportScript}>
                <DownloadIcon aria-hidden="true" />
            </button>
            {#if renamable}
                <button type="button" class={iconButton} aria-label={fillLang(language.pluginsPage.rename, { name: label })} title={fillLang(language.pluginsPage.rename, { name: label })} data-part="settings-plugin-rename" onclick={rename}>
                    <PencilIcon aria-hidden="true" />
                </button>
            {/if}
            {#if runnable && hasArgs}
                <button type="button" class={iconButton} aria-label={language.pluginSettingsFile.button} title={language.pluginSettingsFile.button} data-part="settings-plugin-settings-file" onclick={openSettingsFile}>
                    <Settings2Icon aria-hidden="true" />
                </button>
            {/if}
            {#if updateVersion}
                <span class="text-sm text-(--settings-text) px-2" data-part="settings-plugin-update-chip">{fillLang(language.pluginsPage.updateChip, { version: updateVersion })}</span>
                <button type="button" class="px-3 min-h-11 rounded-md bg-(--settings-selected) text-(--settings-on-selected)" data-part="settings-plugin-update" onclick={update}>{language.pluginsPage.updateAction}</button>
            {/if}
            <span class="grow"></span>
            {#if runnable && hasArgs}
                <button
                    type="button"
                    class="px-3 min-h-11 rounded-md text-(--settings-text-2) hover:text-(--settings-text)"
                    aria-expanded={open}
                    aria-controls="{uid}-args"
                    data-part="settings-plugin-settings-toggle"
                    onclick={() => ontoggleopen?.()}
                >{language.pluginsPage.settings}</button>
            {/if}
            <button type="button" class={iconButton} aria-label={language.remove} title={language.remove} data-part="settings-plugin-remove" onclick={remove}>
                <TrashIcon aria-hidden="true" />
            </button>
        </div>
    {/if}

    {#if !arranging && open && runnable && hasArgs}
        <div id="{uid}-args">
            <PluginArgsPanel {plugin} />
        </div>
    {/if}
</div>

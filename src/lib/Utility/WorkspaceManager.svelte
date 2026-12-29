<script module lang="ts">
    // Page-wide, so every mounted copy of the section agrees: one folder pick or removal runs at a time (it also holds
    // "Delete workspace"), and a saved-links file this page cannot read stays reported for the rest of the session.
    let folderBusy = $state(false)
    let folderUnwritable = $state(false)
    // The latest folder pick started on this page; an Android pick answer that is no longer the latest is discarded.
    let pickSeq = 0
</script>

<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { language } from 'src/lang'
    import { alertConfirm, alertSelect } from 'src/ts/alert'
    import { downloadFile } from 'src/ts/globalApi.svelte'
    import { type as osType } from '@tauri-apps/plugin-os'
    import {
        commitWorkspaceChange,
        createWorkspace,
        deleteWorkspaceSettled,
        listFiles,
        hasWorkspace,
        listWorkspaces,
        renameWorkspace,
        WORKSPACE_LIMITS,
        type WorkspaceChangeError,
        type WorkspaceLimits,
    } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
    import { readWorkspaceLimits } from 'src/ts/process/utility/workspace/workspaceLimits'
    import { utf8ByteLength } from 'src/ts/process/utility/workspace/textGuard'
    import { FILE_HEAD_BYTES, PDF_SOURCE_LIMIT, isPdfFile, tooLargeReason } from 'src/ts/process/utility/workspace/workspaceImport'
    import {
        exportWorkspaceZip,
        importZipIntoWorkspace,
        workspaceZipBounds,
        type CollisionChoice,
        type ZipArchiveRefusal,
        type ZipRefusedEntry,
    } from 'src/ts/process/utility/workspace/workspaceZip'
    import { escapeBidiControls } from 'src/ts/process/mcp/bidiEscape'
    import type { FolderUndoItem } from 'src/ts/process/mcp/folder/folderUndo'
    import { androidPickRefusal, profileShareFrom, shareInUse, workspacePickRefusal } from 'src/ts/process/mcp/folder/folderShare'
    import { isAndroidTransport } from 'src/ts/storage/tauriByteTransport'
    import { itemParts } from 'src/ts/process/mcp/folder/folderUndoUi'
    import { readLibraryList } from 'src/ts/process/utility/library/libraryRecord'
    import {
        acceptSkillUpdate,
        addDenyEntry,
        FOLDER_LABEL_MAX,
        readWorkspaceConfig,
        readWorkspaceFolderLabel,
        removeDenyEntry,
        removeSkill,
        resolveSkillRefs,
        setWorkspaceFolderLabel,
        setWorkspacePresetId,
        type ConfigMutationResult,
        type ConfigRefusal,
        type ResolvedSkillRef,
    } from 'src/ts/process/utility/workspace/workspaceConfig'
    import { DENY_READ_CEILING, parseDenyPath, parseDenyTool, readDenyList, type DenyListName } from 'src/ts/process/utility/workspace/workspacePolicy'
    import { bundledFor } from 'src/ts/skills/registry'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import SelectInput from '../UI/GUI/SelectInput.svelte'
    import TextInput from '../UI/GUI/TextInput.svelte'
    import LibrarySheet from './LibrarySheet.svelte'
    import McpServerSheet from './McpServerSheet.svelte'
    import WorkspaceHooks from './WorkspaceHooks.svelte'
    import WorkspaceLimitsSetting from './WorkspaceLimitsSetting.svelte'
    import WorkspaceMemory from './WorkspaceMemory.svelte'
    import WorkspaceScripts from './WorkspaceScripts.svelte'
    import WorkspaceServers from './WorkspaceServers.svelte'
    import FolderUndoPanel from './FolderUndoPanel.svelte'
    import { createFolderUndoController, folderUndoBlocked, folderUndoBusy, loadFolderUndoModules } from './folderUndoRun.svelte'
    import { formatBytes, importPickedFiles, preparePickedFile, type PickedFile } from './workspaceFiles'

    const text = $derived(language.utility.workspaces)
    const lib = $derived(language.utility.library)
    const COLLISIONS_SHOWN = 10
    const FILE_ROWS = 500

    // The picker module is loaded when a pick starts, so opening the screen does not pull in the whole app utility module.
    async function pickFiles(extensions: string[]): Promise<File[] | null> {
        return (await import('src/ts/util')).selectMultipleFileObjects(extensions)
    }

    async function pickOneFile(extensions: string[]): Promise<File | null> {
        return (await import('src/ts/util')).selectSingleFileObject(extensions)
    }

    let selectedId = $state<string | null>(null)
    let scriptsSection = $state<ReturnType<typeof WorkspaceScripts> | undefined>(undefined)
    let newName = $state('')
    let notice = $state('')
    let refused = $state<ZipRefusedEntry[]>([])
    let busy = $state(false)
    // What the usage lines show; an import reads the limits again when it starts.
    let limits = $state<WorkspaceLimits>(WORKSPACE_LIMITS)
    let fileRows = $state(FILE_ROWS)
    let libraryView = $state<'none' | 'sheet' | 'page' | 'server-sheet' | 'server-page'>('none')
    let configNotice = $state('')
    let denyDraft = $state<Record<DenyListName, string>>({ tools: '', paths: '' })

    const summaries = $derived(listWorkspaces())
    const selected = $derived(summaries.find((summary) => summary.id === selectedId))
    const files = $derived(selected ? listFiles(selected.id) : [])
    const totalBytes = $derived(summaries.reduce((sum, summary) => sum + summary.bytes, 0))

    // The stored config is read through workspaceConfig.ts only. While it is unreadable nothing below lists "no skills": the
    // section says the settings are read-only and every mutator stays off.
    const storedWorkspace = $derived(selected ? DBState.db.utilityWorkspaces?.find((workspace) => workspace.id === selected.id) : undefined)
    const configRead = $derived(readWorkspaceConfig(storedWorkspace?.config))
    const resolvedRefs = $derived(configRead.ok ? resolveSkillRefs(storedWorkspace?.config, DBState.db.utilityLibrary) : [])
    // A reference the resolver did not answer for (it returns nothing when a library list throws) reads as unreadable, never as absent.
    const skillRows = $derived.by((): ResolvedSkillRef[] => {
        if (!configRead.ok) {
            return []
        }
        return configRead.config.refs.map((item): ResolvedSkillRef => resolvedRefs.find((resolved) => resolved.index === item.index)
            ?? { index: item.index, raw: item.raw, ref: item.ref, state: 'unreadable', shadowed: item.duplicateOf !== undefined })
    })
    const presets = $derived(DBState.db.taskPresets ?? [])
    const rememberedPreset = $derived(configRead.ok ? configRead.config.presetId : undefined)
    const presetGone = $derived(rememberedPreset !== undefined && !presets.some((preset) => preset.id === rememberedPreset))

    interface DenyRow {
        index: number
        entry: unknown
        parsable: boolean
        label: string
    }

    function storedDeny(list: DenyListName): unknown {
        const stored: unknown = storedWorkspace?.config
        return typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>)[list === 'tools' ? 'denyTools' : 'denyPaths'] : undefined
    }

    // The runtime denies everything when the config is unreadable (a non-array list makes it so) or a list is over the read
    // ceiling; the section says so instead of listing nothing, and the stored value stays untouched.
    function denyContainerDamaged(list: DenyListName): boolean {
        const raw = storedDeny(list)
        return !configRead.ok || (raw !== undefined && (!Array.isArray(raw) || raw.length > DENY_READ_CEILING) && readDenyList(raw, list).denyAll)
    }

    function denyRows(list: DenyListName): DenyRow[] {
        const raw = storedDeny(list)
        if (!configRead.ok || !Array.isArray(raw) || denyContainerDamaged(list)) {
            return []
        }
        const parse = list === 'tools' ? parseDenyTool : parseDenyPath
        return (raw as unknown[]).map((entry, index) => {
            const shown = typeof entry === 'string' ? entry : JSON.stringify(entry) ?? ''
            return { index, entry, parsable: parse(entry) !== null, label: escapeBidiControls(shown.slice(0, 300)) }
        })
    }
    const toolRows = $derived(denyRows('tools'))
    const pathRows = $derived(denyRows('paths'))
    const denyGroups = $derived([
        { list: 'tools' as DenyListName, heading: lib.deny.toolsHeading, label: lib.deny.toolsLabel, placeholder: lib.deny.toolsPlaceholder, rows: toolRows, damaged: denyContainerDamaged('tools') },
        { list: 'paths' as DenyListName, heading: lib.deny.pathsHeading, label: lib.deny.pathsLabel, placeholder: lib.deny.pathsPlaceholder, rows: pathRows, damaged: denyContainerDamaged('paths') },
    ])

    function refusalText(reason: ConfigRefusal): string {
        return lib.skills.refusal[reason]
    }

    function showConfigResult(result: ConfigMutationResult): boolean {
        configNotice = result.ok === false ? refusalText(result.reason) : ''
        return result.ok
    }

    function removeRow(workspaceId: string, row: ResolvedSkillRef) {
        showConfigResult(removeSkill(workspaceId, row.index, row.raw))
    }

    function acceptRow(workspaceId: string, row: ResolvedSkillRef) {
        if (row.ref !== null) {
            showConfigResult(acceptSkillUpdate(workspaceId, row.ref.src, row.ref.id))
        }
    }

    function pickPreset(workspaceId: string, value: string | number) {
        showConfigResult(setWorkspacePresetId(workspaceId, value === '' ? null : String(value)))
    }

    function addDeny(workspaceId: string, list: DenyListName) {
        if (showConfigResult(addDenyEntry(workspaceId, list, denyDraft[list].trim()))) {
            denyDraft[list] = ''
        }
    }

    function removeDeny(workspaceId: string, list: DenyListName, row: DenyRow) {
        showConfigResult(removeDenyEntry(workspaceId, list, row.index, row.entry))
    }

    const skillEncoder = new TextEncoder()

    // A library reference is keyed by an internal id, never a readable name; without a resolved name the row says what happened instead.
    // A bundled id is the skill's own name, so it stays readable.
    function skillRowName(row: ResolvedSkillRef): string {
        if (row.name !== undefined) {
            return escapeBidiControls(row.name)
        }
        if (row.ref === null) {
            return lib.skills.unnamed
        }
        if (row.ref.src === 'bundled') {
            return escapeBidiControls(row.ref.id)
        }
        return row.state === 'missing' ? lib.skills.deletedName : lib.skills.unreadableName
    }

    // The text a built-in skill is copied as: its header is rebuilt from the parsed fields, quoted so any value stays one string.
    function bundledSkillText(skill: { name: string, description: string, version?: string, body: string }): string {
        const header = [`name: ${JSON.stringify(skill.name)}`, `description: ${JSON.stringify(skill.description)}`]
        if (skill.version !== undefined) {
            header.push(`version: ${JSON.stringify(skill.version)}`)
        }
        return `---\n${header.join('\n')}\n---\n${skill.body}`
    }

    // Copies one enabled skill into the workspace as real files (`skills/<name>/...`), through the same caps and the same
    // one collision question as any other import. The read memo of the library is dropped afterwards, whatever happened.
    async function copySkill(workspaceId: string, row: ResolvedSkillRef) {
        if (row.ref === null || row.name === undefined) {
            return
        }
        const name = row.name
        const ref = row.ref
        await guarded(async () => {
            let reader: typeof import('src/ts/process/utility/library/libraryRead') | null = null
            try {
                reader = await import('src/ts/process/utility/library/libraryRead')
                const files: Array<{ path: string, text: string }> = []
                if (ref.src === 'bundled') {
                    const skill = bundledFor('workspace').find((candidate) => candidate.name === ref.id)
                    if (skill === undefined) {
                        return { notice: lib.skills.copyFailed(lib.skills.missingNote), refused: [] }
                    }
                    files.push({ path: 'SKILL.md', text: bundledSkillText(skill) })
                }
                else {
                    const list = readLibraryList(DBState.db.utilityLibrary)
                    const found = list.ok ? list.entries.find((entry) => entry.read.ok && entry.read.record.id === ref.id) : undefined
                    if (found === undefined || !found.read.ok) {
                        return { notice: lib.skills.copyFailed(lib.skills.missingNote), refused: [] }
                    }
                    let read: Awaited<ReturnType<typeof reader.readLibraryEntry>>
                    try {
                        read = await reader.readLibraryEntry(found.read.record)
                    }
                    catch {
                        read = { ok: false, reason: 'readFailed' }
                    }
                    if (read.ok === false) {
                        return { notice: lib.skills.copyFailed(lib.skills.readFailure[read.reason]), refused: [] }
                    }
                    files.push(...read.files)
                }
                const picked: PickedFile[] = files.map((file) => ({ name: `skills/${name}/${file.path}`, bytes: skillEncoder.encode(file.text) }))
                const result = await importPickedFiles(workspaceId, picked, askCollision, undefined, await readWorkspaceLimits())
                if (result.ok === false) {
                    if (result.reason === 'cancelled') {
                        return null
                    }
                    if (result.reason === 'caps') {
                        return { notice: lib.skills.copyFailed(capsCause(result.error)), refused: result.refused }
                    }
                    return { notice: result.reason === 'changed' ? lib.skills.copyChanged : text.workspaceGone, refused: [] }
                }
                return {
                    notice: result.written.length > 0 ? lib.skills.copied(name, result.written.length) : lib.skills.copyKept(name),
                    refused: result.refused,
                }
            }
            finally {
                reader?.clearLibraryReadMemo()
            }
        })
    }

    $effect(() => {
        let live = true
        void readWorkspaceLimits().then((read) => { if (live) { limits = read } })
        return () => { live = false }
    })

    function usageLine(files: number, bytes: number): string {
        return text.usage(files, limits.workspaceFiles, formatBytes(bytes), formatBytes(limits.workspaceBytes))
    }

    function reasonLabel(reason: ZipRefusedEntry['reason']): string {
        return text.reason[reason]
    }

    function capsCause(error: WorkspaceChangeError): string {
        switch (error.code) {
            case 'file-too-large':
            case 'workspace-too-large':
            case 'too-many-files':
            case 'total-too-large':
                return text.caps[error.code]
            default:
                return text.caps.other
        }
    }

    // A changed script form asks before it is discarded; an unchanged one lets the change run at once, in the same tick.
    function afterScriptsLeave(apply: () => void) {
        const leave = scriptsSection?.confirmLeave() ?? true
        if (leave === true) {
            apply()
        } else {
            void leave.then((ok) => {
                if (ok) {
                    apply()
                }
            })
        }
    }

    function createNew() {
        afterScriptsLeave(() => {
            const id = createWorkspace(newName.trim() || text.defaultName)
            newName = ''
            selectedId = id
            fileRows = FILE_ROWS
            notice = ''
            refused = []
        })
    }

    function select(id: string) {
        // The workspace already shown is not left, so a changed script form is not put to the discard question.
        if (id === selectedId) {
            return
        }
        afterScriptsLeave(() => {
            selectedId = id
            fileRows = FILE_ROWS
            notice = ''
            refused = []
            libraryView = 'none'
            configNotice = ''
        })
    }

    function rename(id: string, value: string) {
        renameWorkspace(id, value.trim() || text.defaultName)
    }

    // ---- the real folder of the selected workspace (desktop and Android apps) ----

    type FolderView =
        | { kind: 'loading' }
        | { kind: 'not-bound', held: boolean }
        | { kind: 'missing', leaf: string, inSyncFolder: boolean }
        | { kind: 'bound', leaf: string, canon: string }

    let folderOn = $state(false)
    // The Android app: the folder is on this phone, read-only, and shown by its label, never by its native key.
    let onPhone = $state(false)
    let folderView = $state<FolderView>({ kind: 'loading' })
    let folderRefresh = $state(0)
    let folderMessage = $state<{ id: string, text: string } | null>(null)
    let folderToken = 0

    const folderLabel = $derived(readWorkspaceFolderLabel(storedWorkspace?.config))
    const folderNoticeText = $derived(folderMessage !== null && folderMessage.id === selectedId ? folderMessage.text : '')

    // Label, leaf and workspace name are hostile text: clipped by code points, then bidi-escaped, and only interpolated.
    function folderShown(value: string): string {
        return escapeBidiControls(Array.from(value).slice(0, FOLDER_LABEL_MAX).join(''))
    }

    // The last non-empty component of a canonical root, split the way the consent compares folders: `\` on Windows, `/` on
    // macOS and Linux, both when the system is unknown.
    function canonLeaf(canon: string): string {
        let os: string | null = null
        try {
            os = osType()
        } catch {
            os = null
        }
        const parts = os === 'windows' ? canon.split('\\') : os === null ? canon.split(/[\\/]/) : canon.split('/')
        return parts.filter((part) => part !== '').pop() ?? ''
    }

    // A `saf:` key is the native side's opaque id: it has no name to show, so the view falls back to the stored label.
    function leafOf(canon: string): string {
        return canon.startsWith('saf:') ? '' : canonLeaf(canon)
    }

    $effect(() => {
        void import('src/ts/process/mcp/folder/folderConsent').then((consent) => {
            folderOn = consent.folderAvailable()
            onPhone = folderOn && isAndroidTransport()
        }).catch(() => {
            folderOn = false
            onPhone = false
        })
    })

    async function loadFolder(workspaceId: string, token: number) {
        try {
            const consent = await import('src/ts/process/mcp/folder/folderConsent')
            const { resolveRunFolder } = await import('src/ts/process/utility/utilityConversation.svelte')
            const resolved = await resolveRunFolder(workspaceId)
            const canon = resolved.kind === 'bound' ? resolved.folder.canon : await consent.getFolderConsent(workspaceId)
            if (consent.takeFolderConsentNotice()) {
                folderUnwritable = true
            }
            if (token !== folderToken) {
                return
            }
            if (resolved.kind === 'bound') {
                folderView = { kind: 'bound', leaf: leafOf(resolved.folder.canon), canon: resolved.folder.canon }
            } else if (resolved.kind === 'missing') {
                folderView = { kind: 'missing', leaf: canon === null ? '' : leafOf(canon), inSyncFolder: resolved.inSyncFolder === true }
            } else {
                folderView = { kind: 'not-bound', held: canon !== null }
            }
        } catch (error) {
            console.error(error)
            if (token === folderToken) {
                folderView = { kind: 'not-bound', held: false }
            }
        }
    }

    $effect(() => {
        const id = selectedId
        void folderRefresh
        if (!folderOn || id === null) {
            return
        }
        const token = ++folderToken
        folderView = { kind: 'loading' }
        void loadFolder(id, token)
    })

    // ---- Recent folder changes (a bound folder only) ----

    let recent = $state.raw<{ items: FolderUndoItem[], hidden: number } | null>(null)
    let recentEpoch = $state(0)
    let recentToken = 0
    const recentUndo = createFolderUndoController(() => { recentEpoch++ })

    async function loadRecent(workspaceId: string, canon: string, token: number) {
        try {
            const loaded = await loadFolderUndoModules()
            if (loaded === null || token !== recentToken) {
                return
            }
            const listing = await loaded.undo.listFolderUndo(workspaceId, canon)
            if (token === recentToken) {
                recent = listing.status === 'ok' ? { items: listing.items, hidden: listing.hiddenOtherFolder } : null
            }
        } catch (error) {
            console.error(error)
            if (token === recentToken) {
                recent = null
            }
        }
    }

    // The listing is taken again after any undo and whenever a reply in this workspace starts or ends; the latest listing wins.
    $effect(() => {
        const id = selectedId
        const view = folderView
        void folderRefresh
        void recentEpoch
        const token = ++recentToken
        if (!folderOn || id === null || view.kind !== 'bound') {
            recent = null
            return
        }
        void folderUndoBlocked(id)
        void loadRecent(id, view.canon, token)
    })

    // The open panel and the shown result belong to the bound folder of one workspace.
    $effect(() => {
        const origins = new Set<string>()
        if (selectedId !== null && folderView.kind === 'bound') {
            origins.add(`recent:${selectedId}`)
        }
        untrack(() => recentUndo.keepOnly(origins))
    })

    onDestroy(() => recentUndo.destroy())

    function undoRecent(workspaceId: string, item: FolderUndoItem) {
        if (folderUndoBlocked(workspaceId) || folderUndoBusy()) {
            return
        }
        void recentUndo.start(workspaceId, { kind: 'step', id: item.id }, `recent:${workspaceId}`)
    }

    // The share a share refusal names: the workspace bindings' share for `other-share`, the user or app data directories'
    // share for `profile-share`; anything that cannot be read or named gives the unnamed sentence.
    async function pickRefusal(code: string, consent: typeof import('src/ts/process/mcp/folder/folderConsent')): Promise<string> {
        // The Android refusals have their own texts; the desktop table stays for every other code and for every other platform.
        const phoneText = isAndroidTransport() ? androidPickRefusal(code, text) : null
        if (phoneText !== null) {
            return phoneText
        }
        let share: string | null = null
        if (code === 'other-share') {
            share = shareInUse((await consent.listFolderBindings()).map((binding) => binding.canon))
        } else if (code === 'profile-share') {
            const path = await import('@tauri-apps/api/path').catch(() => null)
            share = path === null ? null : await profileShareFrom([path.homeDir, path.appDataDir, path.appLocalDataDir])
        }
        return workspacePickRefusal(code, share, text)
    }

    // The pick belongs to the workspace that was selected when "Choose folder" was clicked; a later selection change never
    // drops its answer, and every successful pick goes through `bindFolder`, whose refusal path forgets the picked root.
    //
    // On the phone the picker is not held busy: the native pick has no timeout, so a picker the user walked away from must not
    // lock every folder control. Each Choose takes the next `pickSeq`, and an answer is bound only while it is still the latest
    // pick and its workspace exists; the test and the `bindFolder` call run in one synchronous run, so a later pick's retain
    // step can only enter the consent chain after the earlier answer is already stale. A stale answer is discarded instead.
    async function chooseFolder(workspaceId: string) {
        if (folderBusy) {
            return
        }
        const phone = isAndroidTransport()
        const seq = ++pickSeq
        if (!phone) {
            folderBusy = true
        }
        let message = ''
        try {
            const consent = await import('src/ts/process/mcp/folder/folderConsent')
            // The workspace id, never a canon: the consent reads the workspace's own binding in the pick step.
            let picked = await consent.pickWorkspaceFolder(workspaceId)
            // A binding of a deleted workspace on a network share blocks every other share; dropping it and asking once more
            // leaves a refusal only when a live workspace holds the share.
            if (picked.ok === false && picked.code === 'other-share' && await consent.dropOrphanShareBindings(hasWorkspace) > 0) {
                picked = await consent.pickWorkspaceFolder(workspaceId)
            }
            if (picked.ok === false) {
                message = await pickRefusal(picked.code, consent)
            } else if (picked.cancelled === false) {
                if (picked.canon === '') {
                    message = text.folderRefusedUnusable
                } else if (phone && (seq !== pickSeq || !hasWorkspace(workspaceId))) {
                    await consent.discardPickedFolder(picked.canon)
                } else {
                    const bound = await consent.bindFolder(workspaceId, picked.canon, hasWorkspace)
                    if (bound.ok === false) {
                        if (bound.reason === 'in-use') {
                            const other = listWorkspaces().find((summary) => summary.id === bound.workspaceId)
                            message = text.folderInUseElsewhere(other === undefined ? text.pickerGone : folderShown(other.name))
                        } else if (bound.reason === 'bad-canon') {
                            message = text.folderRefusedUnusable
                        } else {
                            message = bound.reason === 'sealed' ? text.folderBindRestoring : text.folderNotSaved
                        }
                    } else {
                        if (!bound.persisted) {
                            folderUnwritable = true
                        }
                        // A refused label keeps the binding; the section then shows the folder's own name.
                        setWorkspaceFolderLabel(workspaceId, picked.label)
                        // Android keeps no in-memory link: a pick whose link could not be saved was refused natively.
                        if (!picked.kept && !phone) {
                            message = text.folderPickNotKept
                        }
                    }
                }
            }
        } catch (error) {
            console.error(error)
            message = text.folderRefusedUnusable
        } finally {
            if (!phone) {
                folderBusy = false
            }
        }
        if (phone && seq !== pickSeq) {
            // A later pick owns the section now; this answer says nothing more.
            return
        }
        folderMessage = message === '' ? null : { id: workspaceId, text: message }
        folderRefresh++
    }

    // "Forget all folders" (Android): the only user path out of a native store this build cannot read. Nothing is sent on cancel.
    async function forgetAllPhoneFolders(workspaceId: string) {
        if (folderBusy || !await alertConfirm(text.folderForgetAllConfirm) || folderBusy) {
            return
        }
        folderBusy = true
        let message = ''
        try {
            const consent = await import('src/ts/process/mcp/folder/folderConsent')
            const result = await consent.forgetAllFolders()
            if (result.ok === false) {
                message = result.reason === 'sealed' ? text.folderBindRestoring : text.folderForgetAllFailed
            } else {
                // The labels go whether or not the record write held: an unpersisted bind answers not-consented from now on,
                // which is the not-bound view, and the next load removes it.
                for (const id of result.dropped) {
                    setWorkspaceFolderLabel(id, null)
                }
            }
        } catch (error) {
            console.error(error)
            message = text.folderForgetAllFailed
        } finally {
            folderBusy = false
        }
        folderMessage = message === '' ? null : { id: workspaceId, text: message }
        folderRefresh++
    }

    async function removeFolder(workspaceId: string) {
        if (folderBusy || !await alertConfirm(text.folderRemoveConfirm) || folderBusy) {
            return
        }
        folderBusy = true
        let message = ''
        try {
            const consent = await import('src/ts/process/mcp/folder/folderConsent')
            const result = await consent.unbindFolder(workspaceId)
            if (result.ok === false) {
                message = result.reason === 'sealed' ? text.folderBindRestoring : text.folderNotSaved
            } else {
                setWorkspaceFolderLabel(workspaceId, null)
            }
        } catch (error) {
            console.error(error)
            message = text.folderNotSaved
        } finally {
            folderBusy = false
        }
        folderMessage = message === '' ? null : { id: workspaceId, text: message }
        folderRefresh++
    }

    async function removeWorkspace(id: string, name: string, fileCount: number) {
        if (folderBusy || !await alertConfirm(text.deleteWorkspaceConfirm(name, fileCount)) || folderBusy) {
            return
        }
        // The folder binding goes with the workspace; the busy flag stays up until that removal has finished.
        folderBusy = true
        try {
            await deleteWorkspaceSettled(id)
        } finally {
            folderBusy = false
        }
        if (selectedId === id) {
            selectedId = null
            notice = ''
            refused = []
        }
    }

    async function removeFile(id: string, path: string) {
        if (!await alertConfirm(text.deleteFileConfirm(escapeBidiControls(path)))) {
            return
        }
        const result = commitWorkspaceChange(id, [{ kind: 'delete', path }])
        // Any other failure means the file is already gone, and the list shows that without a notice.
        notice = result.ok === false && result.error.code === 'no-workspace' ? text.workspaceGone : ''
    }

    // One question for the whole import, however many paths collide.
    async function askCollision(collisions: readonly string[]): Promise<CollisionChoice> {
        const shown = collisions.slice(0, COLLISIONS_SHOWN).join('\n')
        const list = collisions.length > COLLISIONS_SHOWN ? `${shown}\n...` : shown
        const answer = await alertSelect(
            [text.collisionReplace, text.collisionKeep, text.collisionCancel],
            text.collisionPrompt(collisions.length, list),
            { cancel: '2' },
        )
        return answer === '0' ? 'replace' : answer === '1' ? 'keep' : 'cancel'
    }

    interface ImportOutcome {
        notice: string
        refused: ZipRefusedEntry[]
    }

    function archiveNotice(reason: ZipArchiveRefusal): string {
        return text.archive[reason]
    }

    async function guarded(run: () => Promise<ImportOutcome | null>) {
        if (busy) {
            return
        }
        busy = true
        notice = ''
        refused = []
        try {
            const outcome = await run()
            if (outcome) {
                notice = outcome.notice
                refused = outcome.refused
            }
        }
        finally {
            busy = false
        }
    }

    async function addFiles(id: string) {
        await guarded(async () => {
            const picked = await pickFiles(['*'])
            if (!picked) {
                return null
            }
            // The caps are checked before any file is read, over the files that will be read whole: a file past the per-file
            // cap is only listed as refused, so it never counts and an oversized pick never fills memory. Only the first bytes
            // are read to tell a PDF, whose limit counts its text and not the file.
            const caps = await readWorkspaceLimits()
            const heads: Uint8Array[] = []
            for (const file of picked) {
                heads.push(new Uint8Array(await file.slice(0, FILE_HEAD_BYTES).arrayBuffer()))
            }
            const plain = picked.filter((file, index) => !isPdfFile(heads[index]) && file.size <= caps.fileBytes)
            const plainBytes = plain.reduce((sum, file) => sum + file.size, 0)
            if (plain.length > caps.workspaceFiles) {
                return { notice: text.capsRefused(text.caps['too-many-files']), refused: [] }
            }
            if (plainBytes > caps.workspaceBytes) {
                return { notice: text.capsRefused(text.caps['workspace-too-large']), refused: [] }
            }
            // A file past its cap is never read into memory; it is listed as refused like any other entry. PDFs are read one
            // after the other, and only their text is held, which the same caps bound as it is added.
            const tooLarge: ZipRefusedEntry[] = []
            const readable: PickedFile[] = []
            let pdfFiles = 0
            let pdfBytes = 0
            for (const [index, file] of picked.entries()) {
                const isPdf = isPdfFile(heads[index])
                if (file.size > (isPdf ? PDF_SOURCE_LIMIT : caps.fileBytes)) {
                    tooLarge.push({ name: file.name, reason: isPdf ? 'pdf-too-large' : tooLargeReason(heads[index]), detail: '' })
                    continue
                }
                const prepared = await preparePickedFile({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })
                if (!('pdf' in prepared) || prepared.pdf.ok === false) {
                    readable.push(prepared)
                    continue
                }
                const size = utf8ByteLength(prepared.pdf.text)
                if (size > caps.fileBytes) {
                    tooLarge.push({ name: file.name, reason: 'too-large', detail: '' })
                    continue
                }
                readable.push(prepared)
                pdfFiles++
                pdfBytes += size
                if (plain.length + pdfFiles > caps.workspaceFiles) {
                    return { notice: text.capsRefused(text.caps['too-many-files']), refused: tooLarge }
                }
                if (plainBytes + pdfBytes > caps.workspaceBytes) {
                    return { notice: text.capsRefused(text.caps['workspace-too-large']), refused: tooLarge }
                }
            }
            const result = await importPickedFiles(id, readable, askCollision, undefined, caps, { media: true })
            if (result.ok === false) {
                if (result.reason === 'cancelled') {
                    return null
                }
                if (result.reason === 'caps') {
                    return { notice: text.capsRefused(capsCause(result.error)), refused: [...tooLarge, ...result.refused] }
                }
                return { notice: result.reason === 'changed' ? text.changedDuringImport : text.workspaceGone, refused: tooLarge }
            }
            return {
                notice: result.written.length + result.keptExisting.length > 0 ? text.importDone(result.written.length, result.keptExisting.length) : text.importNothing,
                refused: [...tooLarge, ...result.refused],
            }
        })
    }

    async function importZip(id: string) {
        await guarded(async () => {
            const file = await pickOneFile(['zip'])
            if (!file) {
                return null
            }
            const caps = await readWorkspaceLimits()
            if (file.size > workspaceZipBounds(caps).unpackedBytes) {
                return { notice: archiveNotice('unpacked-too-large'), refused: [] }
            }
            const result = await importZipIntoWorkspace(id, new Uint8Array(await file.arrayBuffer()), askCollision, undefined, caps)
            if (result.ok === false) {
                switch (result.reason) {
                    case 'cancelled':
                        return null
                    case 'archive':
                        return { notice: archiveNotice(result.archive), refused: [] }
                    case 'caps':
                        return { notice: text.capsRefused(capsCause(result.error)), refused: result.refused }
                    case 'changed':
                        return { notice: text.changedDuringImport, refused: [] }
                    default:
                        return { notice: text.workspaceGone, refused: [] }
                }
            }
            return {
                notice: result.written.length + result.keptExisting.length > 0 ? text.importDone(result.written.length, result.keptExisting.length) : text.importNothing,
                refused: result.refused,
            }
        })
    }

    async function exportZip(id: string, name: string) {
        notice = ''
        refused = []
        let result = exportWorkspaceZip(id)
        if (result.ok === false) {
            if (result.reason !== 'damaged') {
                notice = text.workspaceGone
                return
            }
            // The archive would silently lack these files, so the user hears which ones before anything is written.
            if (!await alertConfirm(text.exportOmitConfirm(result.paths.join('\n')))) {
                return
            }
            result = exportWorkspaceZip(id, { omitDamaged: true })
            if (result.ok === false) {
                notice = text.workspaceGone
                return
            }
        }
        const fileName = `${name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || text.defaultName}.zip`
        if (await downloadFile(fileName, result.bytes)) {
            notice = text.exportDone
        }
    }
</script>

<div class="flex flex-col gap-3 text-textcolor" data-testid="workspace-manager">
    <h2 class="text-xl font-bold">{text.heading}</h2>
    <p class="text-sm text-textcolor2">{text.intro}</p>

    <div class="flex flex-wrap items-center gap-2">
        <span id="workspace-new-name-label" class="sr-only">{text.nameLabel}</span>
        <TextInput labelId="workspace-new-name-label" placeholder={text.defaultName} className="min-h-11 min-w-48 flex-1" bind:value={newName} />
        <Button className="min-h-11" onclick={createNew}>{text.create}</Button>
    </div>

    {#if summaries.length === 0}
        <p class="text-textcolor2" data-testid="workspace-empty">{text.empty}</p>
    {:else}
        <div class="flex flex-col gap-2" data-testid="workspace-list">
            {#each summaries as summary (summary.id)}
                <button
                    class="flex min-h-11 flex-col items-start rounded-md border px-4 py-2 text-left risu-focus-ring {summary.id === selectedId ? 'border-borderc bg-darkbutton' : 'border-darkborderc bg-darkbg hover:bg-darkbutton'}"
                    aria-pressed={summary.id === selectedId}
                    data-testid="workspace-row"
                    onclick={() => select(summary.id)}
                >
                    <span class="min-w-0 max-w-full break-words font-bold">{summary.name}</span>
                    <span class="text-sm text-textcolor2">{usageLine(summary.fileCount, summary.bytes)}</span>
                </button>
            {/each}
        </div>
        <p class="text-sm text-textcolor2" data-testid="workspace-total">{text.totalUsage(formatBytes(totalBytes), formatBytes(limits.totalBytes))}</p>
    {/if}

    <WorkspaceLimitsSetting onchange={(next) => { limits = next }} />

    {#if selected}
        <div class="flex flex-col gap-3 rounded-md border border-darkborderc bg-darkbg p-4" data-testid="workspace-detail">
            <label id="workspace-name-label" class="text-textcolor2" for="workspace-name">{text.nameLabel}</label>
            <TextInput id="workspace-name" labelId="workspace-name-label" fullwidth className="min-h-11" value={selected.name} onchange={(event) => rename(selected.id, event.currentTarget.value)} />
            <p class="text-sm text-textcolor2">{usageLine(selected.fileCount, selected.bytes)}</p>

            <div class="flex flex-wrap gap-2">
                <Button className="min-h-11" disabled={busy} onclick={() => addFiles(selected.id)}>{text.addFiles}</Button>
                <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => importZip(selected.id)}>{text.importZip}</Button>
                <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => exportZip(selected.id, selected.name)}>{text.exportZip}</Button>
            </div>

            {#if notice}
                <p class="text-sm text-textcolor" role="status" data-testid="workspace-notice">{notice}</p>
            {/if}
            {#if refused.length > 0}
                <div class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="workspace-refused">
                    <p>{text.refusedHeading(refused.length)}</p>
                    <ul class="list-disc pl-6">
                        {#each refused as entry}
                            <li class="break-all">{text.refusedLine(entry.name, reasonLabel(entry.reason))}</li>
                        {/each}
                    </ul>
                </div>
            {/if}

            {#if folderOn}
                {#if onPhone}
                    <h3 class="font-bold">{text.folderPhoneHeading}</h3>
                    <p class="text-sm text-textcolor2" data-testid="workspace-folder-phone-note">{text.folderPhoneNote}</p>
                    <p class="text-sm text-textcolor2" data-testid="workspace-folder-hybrid-line">{text.folderHybridPhoneLine}</p>
                {:else}
                    <h3 class="font-bold">{text.folderHeading}</h3>
                {/if}
                <p class="text-sm text-textcolor2" data-testid="workspace-folder-secret">{text.folderSecretNote}</p>
                <p class="text-sm text-textcolor2" data-testid="workspace-folder-disclaimer">{text.folderDisclaimer}</p>
                {#if folderUnwritable}
                    <p class="text-sm text-draculared" role="status" data-testid="workspace-folder-unwritable">{text.folderConsentUnwritable}</p>
                {/if}
                {#if folderView.kind === 'bound'}
                    <p class="text-sm" data-testid="workspace-folder-bound"><bdi data-testid="workspace-folder-leaf">{folderShown(folderView.canon.startsWith('saf:') ? (folderLabel.kind === 'label' ? folderLabel.label : '') : folderView.leaf)}</bdi></p>
                {:else if folderView.kind === 'missing'}
                    {#if folderLabel.kind === 'label' || folderView.leaf !== ''}
                        <p class="text-sm"><bdi data-testid="workspace-folder-name">{folderShown(folderLabel.kind === 'label' ? folderLabel.label : folderView.leaf)}</bdi></p>
                    {/if}
                    <p class="text-sm text-draculared" data-testid="workspace-folder-missing">{folderView.inSyncFolder ? text.folderRefusedSyncFolder : text.folderNotFound}</p>
                {:else if folderView.kind === 'not-bound' && (folderLabel.kind !== 'none' || folderView.held)}
                    {#if folderLabel.kind === 'label'}
                        <p class="text-sm"><bdi data-testid="workspace-folder-name">{folderShown(folderLabel.label)}</bdi></p>
                    {/if}
                    <p class="text-sm text-textcolor2" data-testid="workspace-folder-not-bound">{text.folderNotBound}</p>
                {/if}
                {#if folderNoticeText !== ''}
                    <p class="text-sm text-draculared" role="status" data-testid="workspace-folder-notice">{folderNoticeText}</p>
                {/if}
                <div class="flex flex-wrap gap-2">
                    <Button className="min-h-11" styled="outlined" disabled={folderBusy} onclick={() => chooseFolder(selected.id)}>{text.folderPick}</Button>
                    {#if folderView.kind === 'bound' || folderView.kind === 'missing' || (folderView.kind === 'not-bound' && folderView.held)}
                        <Button className="min-h-11" styled="outlined" disabled={folderBusy} onclick={() => removeFolder(selected.id)}>{text.folderRemove}</Button>
                    {/if}
                    {#if onPhone}
                        <Button className="min-h-11" styled="outlined" disabled={folderBusy} onclick={() => forgetAllPhoneFolders(selected.id)}>{text.folderForgetAll}</Button>
                    {/if}
                </div>
                {#if folderView.kind === 'bound' && recent !== null && (recent.items.length > 0 || recent.hidden > 0)}
                    <h4 class="font-bold" data-testid="workspace-folder-recent-heading">{text.folderRecentChanges}</h4>
                    {#if recent.hidden > 0}
                        <p class="text-sm text-textcolor2" data-testid="workspace-folder-recent-hidden">{text.folderHiddenChanges(recent.hidden)}</p>
                    {/if}
                    {#if recent.items.length > 0}
                        <ul class="flex flex-col gap-2" data-testid="workspace-folder-recent">
                            {#each recent.items as item (item.id)}
                                <li class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc px-3 py-2" data-testid="workspace-folder-recent-item">
                                    <div class="flex min-w-0 flex-1 flex-col">
                                        <span class="break-words">{#each itemParts(item) as part}{#if part.path}<bdi class="font-mono break-all">{part.text}</bdi>{:else}{part.text}{/if}{/each}</span>
                                        {#if item.undoable === 'copy-unreadable'}
                                            <span class="text-sm text-draculared" data-testid="workspace-folder-recent-unreadable">{text.folderUndoCopyUnreadable}</span>
                                        {/if}
                                    </div>
                                    {#if item.undoable === 'yes'}
                                        <Button className="min-h-11" styled="outlined" disabled={folderUndoBlocked(selected.id) || folderUndoBusy()} onclick={() => undoRecent(selected.id, item)}>{text.folderUndo}</Button>
                                    {/if}
                                </li>
                            {/each}
                        </ul>
                    {/if}
                {/if}
                <FolderUndoPanel controller={recentUndo} />
            {/if}

            <h3 class="font-bold">{lib.skills.heading}</h3>
            <p class="text-sm text-textcolor2">{lib.skills.intro}</p>
            {#if !configRead.ok}
                <p class="rounded-md border border-draculared p-2 text-sm text-draculared" role="alert" data-testid="workspace-config-unreadable">{lib.skills.configUnreadable(selected.name)}</p>
            {/if}
            {#if configNotice}
                <p class="text-sm text-textcolor" role="status" data-testid="workspace-config-notice">{configNotice}</p>
            {/if}
            {#if configRead.ok}
                {#if skillRows.length === 0}
                    <p class="text-textcolor2" data-testid="workspace-skills-none">{lib.skills.none}</p>
                {:else}
                    <ul class="flex flex-col gap-2" data-testid="workspace-skills">
                        {#each skillRows as row (row.index)}
                            <li class="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 {row.state === 'ok' ? 'border-darkborderc' : 'border-draculared'}" data-testid="workspace-skill">
                                <div class="flex min-w-0 flex-1 flex-col">
                                    <span class="break-words font-bold" data-testid="workspace-skill-name">{skillRowName(row)}</span>
                                    <span class="text-sm text-textcolor2" data-testid="workspace-skill-source">{row.ref === null ? lib.skills.unnamed : row.ref.src === 'bundled' ? lib.skills.sourceBundled : lib.skills.sourceLibrary}</span>
                                    <span class="text-sm font-bold {row.state === 'ok' ? 'text-textcolor2' : 'text-draculared'}" data-testid="workspace-skill-state">{lib.skills.state[row.state]}</span>
                                    {#if row.state === 'updated'}
                                        <span class="text-sm text-textcolor2">{lib.skills.updatedNote}</span>
                                    {:else if row.state === 'missing'}
                                        <span class="text-sm text-draculared">{lib.skills.missingNote}</span>
                                    {:else if row.state === 'unreadable'}
                                        <span class="text-sm text-draculared">{lib.skills.unreadableNote}</span>
                                    {/if}
                                    {#if row.shadowed}
                                        <span class="text-sm text-draculared" data-testid="workspace-skill-shadowed">{lib.skills.shadowed}</span>
                                    {/if}
                                </div>
                                {#if row.state === 'updated'}
                                    <Button className="min-h-11" onclick={() => acceptRow(selected.id, row)}>{lib.skills.acceptUpdate}</Button>
                                {/if}
                                {#if row.state === 'ok' || row.state === 'updated'}
                                    <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => copySkill(selected.id, row)}>{lib.skills.copy}</Button>
                                {/if}
                                <Button className="min-h-11" styled="danger" onclick={() => removeRow(selected.id, row)}>{lib.skills.remove}</Button>
                            </li>
                        {/each}
                    </ul>
                {/if}
            {/if}
            <div class="flex flex-wrap gap-2">
                <Button className="min-h-11" styled="outlined" disabled={!configRead.ok} ariaPressed={libraryView === 'sheet'} onclick={() => { libraryView = libraryView === 'sheet' ? 'none' : 'sheet' }}>{lib.skills.addFromLibrary}</Button>
                <Button className="min-h-11" styled="outlined" ariaPressed={libraryView === 'page'} onclick={() => { libraryView = libraryView === 'page' ? 'none' : 'page' }}>{lib.openLibrary}</Button>
            </div>
            {#if libraryView === 'sheet'}
                <LibrarySheet workspaceId={selected.id} onclose={() => { libraryView = 'none' }} />
            {:else if libraryView === 'page'}
                <!-- The page pulls in the import and store modules, so it is loaded only when it is opened. -->
                {#await import('./LibraryPage.svelte') then page}
                    <page.default onclose={() => { libraryView = 'none' }} />
                {/await}
            {/if}

            <WorkspaceServers workspaceId={selected.id} workspaceName={selected.name} />
            <div class="flex flex-wrap gap-2">
                <Button className="min-h-11" styled="outlined" disabled={!configRead.ok} ariaPressed={libraryView === 'server-sheet'} onclick={() => { libraryView = libraryView === 'server-sheet' ? 'none' : 'server-sheet' }}>{language.utility.servers.workspace.addFromLibrary}</Button>
                <Button className="min-h-11" styled="outlined" ariaPressed={libraryView === 'server-page'} onclick={() => { libraryView = libraryView === 'server-page' ? 'none' : 'server-page' }}>{language.utility.servers.page.open}</Button>
            </div>
            {#if libraryView === 'server-sheet'}
                <McpServerSheet workspaceId={selected.id} onclose={() => { libraryView = 'none' }} />
            {:else if libraryView === 'server-page'}
                <!-- The page pulls in the editor and the consent and sign-in modules, so it is loaded only when it is opened. -->
                {#await import('./McpServerLibrary.svelte') then page}
                    <page.default onclose={() => { libraryView = 'none' }} />
                {/await}
            {/if}

            <h3 class="font-bold">{lib.preset.heading}</h3>
            <p class="text-sm text-textcolor2">{lib.preset.intro}</p>
            <div class="flex flex-wrap items-center gap-2">
                <span id="workspace-preset-label" class="text-textcolor2">{lib.preset.label}</span>
                {#if configRead.ok}
                    <SelectInput labelId="workspace-preset-label" bind:value={() => rememberedPreset ?? '', (value) => pickPreset(selected.id, value)} className="min-h-11 min-w-48">
                        <option value="">{lib.preset.none}</option>
                        {#each presets as preset (preset.id)}
                            <option value={preset.id}>{preset.name || language.utility.editor.untitled}</option>
                        {/each}
                        {#if presetGone && rememberedPreset !== undefined}
                            <option value={rememberedPreset}>{text.pickerGone}</option>
                        {/if}
                    </SelectInput>
                {/if}
            </div>
            {#if presetGone}
                <p class="text-sm text-draculared" role="status" data-testid="workspace-preset-missing">{lib.preset.missing}</p>
            {/if}

            <WorkspaceMemory workspaceId={selected.id} />

            <h3 class="font-bold">{lib.deny.heading}</h3>
            <p class="text-sm text-textcolor2">{lib.deny.intro}</p>
            <p class="text-sm text-textcolor2" data-testid="workspace-deny-hint">{lib.deny.hint}</p>
            <p class="text-sm text-textcolor2" data-testid="workspace-deny-advisory">{lib.deny.advisory}</p>
            {#each denyGroups as group (group.list)}
                <h4 class="font-bold">{group.heading}</h4>
                {#if group.damaged}
                    <p class="rounded-md border border-draculared p-2 text-sm text-draculared" role="alert" data-testid="workspace-deny-damaged-{group.list}">{lib.deny.denyAll}</p>
                {:else if group.rows.length === 0}
                    <p class="text-sm text-textcolor2" data-testid="workspace-deny-none-{group.list}">{lib.deny.none}</p>
                {:else}
                    <ul class="flex flex-col gap-2" data-testid="workspace-deny-{group.list}">
                        {#each group.rows as row (row.index)}
                            <li class="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 {row.parsable ? 'border-darkborderc' : 'border-draculared'}" data-testid="workspace-deny-row">
                                <div class="flex min-w-0 flex-1 flex-col">
                                    <span class="break-all font-mono" data-testid="workspace-deny-entry">{row.label}</span>
                                    {#if !row.parsable}
                                        <span class="text-sm text-draculared" data-testid="workspace-deny-unparsable">{lib.deny.unparsable}</span>
                                    {/if}
                                </div>
                                <Button className="min-h-11" styled="danger" disabled={!configRead.ok} onclick={() => removeDeny(selected.id, group.list, row)}>{lib.deny.remove}</Button>
                            </li>
                        {/each}
                    </ul>
                {/if}
                <div class="flex flex-wrap items-center gap-2">
                    <span id="workspace-deny-label-{group.list}" class="sr-only">{group.label}</span>
                    <TextInput labelId="workspace-deny-label-{group.list}" placeholder={group.placeholder} disabled={!configRead.ok || group.damaged} className="min-h-11 min-w-48 flex-1" bind:value={denyDraft[group.list]} />
                    <Button className="min-h-11" disabled={!configRead.ok || group.damaged} onclick={() => addDeny(selected.id, group.list)}>{lib.deny.add}</Button>
                </div>
            {/each}

            <!-- Keyed on the id, so a different workspace never inherits an open form or the last refusal. -->
            {#key selected.id}
                <WorkspaceHooks workspaceId={selected.id} workspaceName={selected.name} />
                <WorkspaceScripts bind:this={scriptsSection} workspaceId={selected.id} workspaceName={selected.name} />
            {/key}

            <h3 class="font-bold">{text.files}</h3>
            {#if files.length === 0}
                <p class="text-textcolor2" data-testid="workspace-no-files">{text.noFiles}</p>
            {:else}
                <ul class="flex flex-col gap-2" data-testid="workspace-files">
                    {#each files.slice(0, fileRows) as file (file.id)}
                        <li class="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 {file.placeholder ? 'border-draculared' : 'border-darkborderc'}" data-testid="workspace-file">
                            <div class="flex min-w-0 flex-1 flex-col">
                                <span class="break-all" data-testid="workspace-file-path">{escapeBidiControls(file.path)}</span>
                                {#if file.placeholder}
                                    <span class="text-sm font-bold text-draculared" data-testid="workspace-file-damaged">{text.damaged}</span>
                                    <span class="text-sm text-draculared">{text.damagedNote}</span>
                                {:else}
                                    <span class="text-sm text-textcolor2">{formatBytes(file.size)}</span>
                                {/if}
                            </div>
                            <Button className="min-h-11" styled="danger" onclick={() => removeFile(selected.id, file.path)}>{text.deleteFile}</Button>
                        </li>
                    {/each}
                </ul>
                {#if files.length > fileRows}
                    <div data-testid="workspace-files-more">
                        <Button className="min-h-11" styled="outlined" onclick={() => { fileRows += FILE_ROWS }}>{text.showMoreFiles(Math.min(FILE_ROWS, files.length - fileRows))}</Button>
                    </div>
                {/if}
            {/if}

            <div>
                <Button className="min-h-11" styled="danger" disabled={folderBusy} onclick={() => removeWorkspace(selected.id, selected.name, selected.fileCount)}>{text.deleteWorkspace}</Button>
            </div>
        </div>
    {:else if summaries.length > 0}
        <p class="text-textcolor2">{text.choose}</p>
    {/if}
</div>

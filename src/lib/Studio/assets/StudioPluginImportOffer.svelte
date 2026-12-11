<script lang="ts">
    import { untrack } from 'svelte'
    import { language } from '../../../lang'
    import type { ImportThumbDeps } from '../../../ts/pluginImport/cmv5'
    import type { OfferState } from '../../../ts/pluginImport/offer'
    import type { OwnerRef } from '../../../ts/pluginImport/ownerAccess'
    import type { RisuModule } from '../../../ts/process/modules'
    import { isModuleStub } from '../../../ts/storage/moduleStub'
    import { DBState } from '../../../ts/stores.svelte'
    import { ASSET_FOLDER_KEY } from '../../../ts/studio/assets/assetOwnerKeys'
    import { assetPoolKey, folderNameKey, folderOf, readFolderDoc } from '../../../ts/studio/assets/folderCodec'
    import { moduleSlotsWithId } from '../../../ts/studio/edit/assetSetters'
    import { getStudioHistoryService } from '../../../ts/studio/history/studioHistoryService.svelte'
    import type { OwnerKey } from '../../../ts/studio/history/ownerPhase'
    import { postUndoToast } from '../../../ts/toast/toastHost.svelte'

    // The import cores load on use: an offer that cannot load shows nothing and never breaks the list.
    // The AssetGod offer of one open owner. It follows the owner the list shows, and every folder it files is one Studio step.
    interface Props {
        owner: OwnerKey
        chaId: string
        moduleId?: string
        editable: boolean
        thumbDeps?: ImportThumbDeps
    }

    let { owner, chaId, moduleId, editable, thumbDeps }: Props = $props()

    let offer: OfferState = $state('hidden')
    let working = $state(false)
    // An answer for an owner the list no longer shows is dropped.
    let token = 0

    function refOf(): OwnerRef {
        return moduleId !== undefined ? { kind: 'module', id: moduleId } : { kind: 'character', chaId }
    }

    function hasAssetGodKey(slot: object): boolean {
        return ['extentions', 'extensions'].some((spelling) => {
            const extensions = Object.hasOwn(slot, spelling) ? (slot as Record<string, unknown>)[spelling] : undefined
            return typeof extensions === 'object' && extensions !== null && Object.hasOwn(extensions, 'assetGod')
        })
    }

    // True when AssetGod data can exist: the owner is held by exactly one loaded slot (not a group, not cold, not a module
    // stub) that carries the key under either spelling. offerState answers 'hidden' for every other owner, so the offer
    // core is not loaded for them.
    function mayHaveAssetGod(ref: OwnerRef): boolean {
        if (ref.kind === 'character') {
            const characters = DBState.db.characters
            const holders = Array.isArray(characters) ? characters.filter((character) => character?.chaId === ref.chaId) : []
            if (holders.length !== 1) {
                return false
            }
            const holder = holders[0]
            return holder.type !== 'group' && !holder.coldstorage && hasAssetGodKey(holder)
        }
        const slots = moduleSlotsWithId(DBState.db.modules, ref.id)
        if (slots.length !== 1 || isModuleStub(slots[0].module)) {
            return false
        }
        return hasAssetGodKey(slots[0].module as object)
    }

    async function answerOf(ref: OwnerRef): Promise<OfferState> {
        if (!mayHaveAssetGod(ref)) {
            return 'hidden'
        }
        let offerModule: typeof import('../../../ts/pluginImport/offer')
        try {
            offerModule = await import('../../../ts/pluginImport/offer')
        } catch {
            return 'hidden'
        }
        return offerModule.offerState('assetGod', ref)
    }
    $effect(() => {
        void owner
        const shown = editable
        const ref = untrack(refOf)
        const mine = ++token
        offer = 'hidden'
        if (!shown) {
            return
        }
        // The pre-check reads the library; untracked, so the offer is asked again only when the owner or editability changes.
        void untrack(() => answerOf(ref)).then((state) => {
            if (mine === token) {
                offer = state
            }
        })
        return () => {
            token++
        }
    })

    interface LiveOwner {
        slot: object
        stored: unknown
    }

    // The owner as it is now: the plan is always made against the live view, never the one the offer was derived from.
    function liveOwner(ref: OwnerRef, findChaIdHolders: (chaId: string) => number[]): LiveOwner | null {
        if (ref.kind === 'character') {
            const holders = findChaIdHolders(ref.chaId)
            if (holders.length !== 1) {
                return null
            }
            const holder = DBState.db.characters[holders[0]]
            return holder.type === 'group' || holder.coldstorage ? null : { slot: holder, stored: holder.extentions?.[ASSET_FOLDER_KEY] }
        }
        const slots = moduleSlotsWithId(DBState.db.modules, ref.id)
        if (slots.length !== 1 || isModuleStub(slots[0].module)) {
            return null
        }
        const module = slots[0].module as RisuModule
        return { slot: module, stored: module[ASSET_FOLDER_KEY] }
    }

    async function importNow(): Promise<void> {
        const service = getStudioHistoryService()
        if (working || service === null || !editable) {
            return
        }
        working = true
        const ref = refOf()
        // The owner the plan is made for; every folder step goes to it and nothing is written once the list shows another.
        const tapOwner = owner
        const tapToken = token
        const stale = (): boolean => token !== tapToken || owner !== tapOwner
        let folders = 0
        let thumbSaved = ''
        try {
            const { ownerAssetNames, planFolderImport, readAssetGod } = await import('../../../ts/pluginImport/assetGod')
            const { importThumb } = await import('../../../ts/pluginImport/cmv5')
            const { findChaIdHolders } = await import('../../../ts/process/coldCharacterRestore')
            const { pageThumbDeps } = await import('../../../ts/characterMetaThumb')
            const { saveAsset } = await import('../../../ts/globalApi.svelte')
            const state = await answerOf(ref)
            const first = liveOwner(ref, findChaIdHolders)
            if (state === 'hidden' || state.importable.source !== 'assetGod' || first === null || stale()) {
                return
            }
            const read = readAssetGod(first.slot)
            if (read !== 'absent' && read !== 'unreadable') {
                const assets = new Map<string, string>()
                for (const name of ownerAssetNames(first.slot)) {
                    if (!assets.has(assetPoolKey(name))) {
                        assets.set(assetPoolKey(name), name)
                    }
                }
                const names = [...assets.values()]
                // Folders this import created: a later AssetGod folder that folds like one of them is not filed again.
                const made = new Set<string>()
                for (const folder of read.folders) {
                    const now = liveOwner(ref, findChaIdHolders)
                    if (now === null || readFolderDoc(now.stored).state === 'unreadable') {
                        break
                    }
                    const key = folderNameKey(folder.name)
                    const single = planFolderImport(now.stored, names, [folder])
                    if (single.ops.length === 0 || made.has(key)) {
                        continue
                    }
                    let result: ReturnType<typeof service.assetFolder>
                    if (folder.members.length === 0) {
                        result = service.assetFolder(tapOwner, { kind: 'create', name: folder.name })
                    } else {
                        const view = readFolderDoc(now.stored).doc
                        const taken = new Set<string>()
                        const filed: string[] = []
                        for (const member of folder.members) {
                            const own = assets.get(assetPoolKey(member))
                            if (own !== undefined && !taken.has(assetPoolKey(member)) && (view === null || folderOf(view, own) === null)) {
                                taken.add(assetPoolKey(member))
                                filed.push(own)
                            }
                        }
                        result = service.assetFolder(tapOwner, { kind: 'fileUnfiled', folder: folder.name, names: filed })
                    }
                    if (result.ok) {
                        if (single.created.length > 0) {
                            made.add(key)
                        }
                        folders++
                    }
                }
            }
            const thumbnail = state.importable.thumbnail
            if (ref.kind === 'character' && thumbnail !== null) {
                const base = thumbDeps ?? { ...pageThumbDeps, save: (bytes: Uint8Array) => saveAsset(bytes, '', 'thumb.jpg') }
                const deps: ImportThumbDeps = { ...base, save: async (bytes) => { thumbSaved = await base.save(bytes); return thumbSaved } }
                if (await importThumb(() => DBState.db, ref.chaId, thumbnail, deps, new AbortController().signal) !== 'written') {
                    thumbSaved = ''
                }
            }
        } finally {
            working = false
        }
        const { alertToast } = await import('../../../ts/alert')
        if (folders === 0 && thumbSaved === '') {
            alertToast(language.pluginImportNothing)
        } else if (thumbSaved === '') {
            alertToast(language.pluginImportOfferDoneFolders(folders, 0))
        } else {
            const path = thumbSaved
            const id = ref.kind === 'character' ? ref.chaId : ''
            postUndoToast({
                text: language.pluginImportOfferDoneFolders(folders, 1),
                actionLabel: language.uiCommon.undo,
                action: {
                    id: 'plugin-import-offer-thumb',
                    failedText: language.pluginImportUndoFailed,
                    run: async () => (await import('../../../ts/pluginImport/undo')).undoAction({ memos: [], thumbs: [[id, path]], done: [], folders: [] }).run(),
                },
            })
        }
        const next = await answerOf(refOf())
        if (!stale()) {
            offer = next
        }
    }

    async function notNow(): Promise<void> {
        offer = 'hidden'
        try {
            (await import('../../../ts/pluginImport/offer')).dismiss('assetGod')
        } catch {
            // Nothing to record: the offer stays hidden for this visit.
        }
    }
</script>

{#if editable && offer !== 'hidden'}
    <div data-part="studio-plugin-import-offer" class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc p-2">
        <p class="min-w-0 flex-1 text-sm text-textcolor2">{language.pluginImportOfferAssetGod}</p>
        <button type="button" data-part="studio-plugin-import-run" class="min-h-11 rounded-md border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50" disabled={working} onclick={() => void importNow()}>{language.pluginImportOfferImport}</button>
        <button type="button" data-part="studio-plugin-import-dismiss" class="min-h-11 rounded-md border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50" disabled={working} onclick={() => void notNow()}>{language.pluginImportOfferNotNow}</button>
    </div>
{/if}

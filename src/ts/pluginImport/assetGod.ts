import {
    applyFolderOps,
    assetPoolKey,
    createFolder,
    folderNameKey,
    folderOf,
    moveManyToFolder,
    readFolderDoc,
} from '../studio/assets/folderCodec'
import type { AssetFolderDoc, FolderOp } from '../studio/assets/folderCodec'
import { isPlainObject, ownValue } from './cmv5'

/**
 * The pure cores of the AssetGod import: reading the plugin's value off an owner and planning the Studio folder document
 * it becomes. The plugin's data is only read. A folder is created only when something goes into it, or when AssetGod lists
 * it as empty; a folder whose members are all filed elsewhere is not created.
 */

/** The plugin's reserved key inside `folders`: a string array of empty folder names, never an asset name. */
export const ASSET_GOD_EMPTY_FOLDERS_KEY = '__folders__'

export interface AssetGodFolder {
    name: string
    members: string[]
}

/** A thumbnail is a data URL string, `null` when absent, or `'unusable'` for any other value. A usable one always starts with `data:`. */
export type AssetGodThumbnail = string | null | 'unusable'

export interface AssetGodRead {
    folders: AssetGodFolder[]
    thumbnail: AssetGodThumbnail
}

/** The key's value under either spelling of the extensions field; the fork's own spelling is tried first. */
function assetGodValue(slot: object): { found: false } | { found: true, value: unknown } {
    for (const spelling of ['extentions', 'extensions']) {
        const extensions = ownValue(slot, spelling)
        if (typeof extensions === 'object' && extensions !== null && Object.hasOwn(extensions, 'assetGod')) {
            return { found: true, value: ownValue(extensions, 'assetGod') }
        }
    }
    return { found: false }
}

function readThumbnail(value: unknown): AssetGodThumbnail {
    if (value === undefined || value === null || value === '') {
        return null
    }
    return typeof value === 'string' && value.startsWith('data:') ? value : 'unusable'
}

/**
 * The AssetGod data of a character or module slot. `absent`: the slot carries none. `unreadable`: a shape this importer does
 * not accept (the whole value is then left alone). Folders keep the order of first appearance in the own-key walk, which
 * lists integer-like keys first, then the names in `__folders__` that no earlier folder has.
 */
export function readAssetGod(slot: object): AssetGodRead | 'absent' | 'unreadable' {
    const found = assetGodValue(slot)
    if (!found.found || found.value === undefined || found.value === null) {
        return 'absent'
    }
    if (!isPlainObject(found.value)) {
        return 'unreadable'
    }
    const thumbnail = readThumbnail(ownValue(found.value, 'thumbnail'))
    const stored = ownValue(found.value, 'folders')
    if (stored === undefined || stored === null) {
        return { folders: [], thumbnail }
    }
    if (!isPlainObject(stored)) {
        return 'unreadable'
    }
    const byName = new Map<string, AssetGodFolder>()
    for (const asset of Object.keys(stored)) {
        if (asset === ASSET_GOD_EMPTY_FOLDERS_KEY) {
            continue
        }
        const folder = ownValue(stored, asset)
        if (typeof folder !== 'string') {
            return 'unreadable'
        }
        const known = byName.get(folder)
        if (known === undefined) {
            byName.set(folder, { name: folder, members: [asset] })
        } else {
            known.members.push(asset)
        }
    }
    const folders = [...byName.values()]
    if (Object.hasOwn(stored, ASSET_GOD_EMPTY_FOLDERS_KEY)) {
        const empties = ownValue(stored, ASSET_GOD_EMPTY_FOLDERS_KEY)
        if (!Array.isArray(empties) || !empties.every((name): name is string => typeof name === 'string')) {
            return 'unreadable'
        }
        const keys = new Set(folders.map((folder) => folderNameKey(folder.name)))
        for (const name of empties) {
            if (!keys.has(folderNameKey(name))) {
                keys.add(folderNameKey(name))
                folders.push({ name, members: [] })
            }
        }
    }
    return { folders, thumbnail }
}

export interface FolderImportPlan {
    /** The ops in order, applying to the stored value the plan was made against. */
    ops: FolderOp[]
    /** The document after the ops, or null when the plan has none or the result is empty. */
    doc: AssetFolderDoc | null
    /** Folders the plan creates, with or without members. */
    created: string[]
    /** Existing folders that receive members. */
    filled: string[]
    /** Non-empty folders not created because no member was left to file. */
    notCreated: string[]
    /** Names that stay in the folder the app already has. */
    keptNames: number
    /** Empty AssetGod folders whose name is already listed. */
    keptFolders: number
    /** Folders the codec refuses (empty or "No folder"), or that fold like an earlier AssetGod folder. */
    refusedNames: string[]
    /** Members the owner has no asset for. */
    missing: number
    /** The stored document is one this build cannot read: nothing is planned and it must not be written. */
    unreadable: boolean
}

function emptyPlan(): FolderImportPlan {
    return { ops: [], doc: null, created: [], filled: [], notCreated: [], keptNames: 0, keptFolders: 0, refusedNames: [], missing: 0, unreadable: false }
}

/** The names of an owner's asset list: a character's `additionalAssets` or a module's `assets`. */
export function ownerAssetNames(owner: { additionalAssets?: readonly (readonly string[])[], assets?: readonly (readonly string[])[] }): string[] {
    const rows = owner.additionalAssets ?? owner.assets ?? []
    return rows.map((row) => row[0])
}

/**
 * Plans the AssetGod folders against `stored` (the owner's folder document as it is now). A member goes into its folder only
 * when the owner has that asset and the asset shows in "No folder" in the view as the plan has built it so far, so an
 * existing Studio folder is never overridden. Each step is applied to a running value, as an asset insert does.
 */
export function planFolderImport(stored: unknown, assetNames: readonly string[], folders: readonly AssetGodFolder[]): FolderImportPlan {
    const plan = emptyPlan()
    if (readFolderDoc(stored).state === 'unreadable') {
        plan.unreadable = true
        return plan
    }
    const assets = new Map<string, string>()
    for (const name of assetNames) {
        const key = assetPoolKey(name)
        if (!assets.has(key)) {
            assets.set(key, name)
        }
    }
    const listedHere = new Set<string>()
    let running: unknown = stored
    const apply = (ops: FolderOp[]): boolean => {
        const applied = applyFolderOps(running, ops)
        if (applied.ok === false) {
            return false
        }
        running = applied.doc ?? undefined
        plan.ops.push(...ops)
        return true
    }
    for (const folder of folders) {
        const key = folderNameKey(folder.name)
        if (folder.members.length === 0) {
            const created = createFolder(running, folder.name)
            if (created.ok === false) {
                if (created.reason === 'nameTaken') {
                    plan.keptFolders++
                } else {
                    plan.refusedNames.push(folder.name)
                }
            } else if (apply(created.ops)) {
                plan.created.push(folder.name.trim())
                listedHere.add(key)
            }
            continue
        }
        const view = readFolderDoc(running).doc
        const names: string[] = []
        const taken = new Set<string>()
        for (const member of folder.members) {
            const memberKey = assetPoolKey(member)
            const own = assets.get(memberKey)
            if (own === undefined) {
                plan.missing++
            } else if (taken.has(memberKey)) {
                continue
            } else if (folderOf(view, own) !== null) {
                plan.keptNames++
            } else {
                taken.add(memberKey)
                names.push(own)
            }
        }
        if (names.length === 0) {
            plan.notCreated.push(folder.name)
            continue
        }
        const created = createFolder(running, folder.name)
        let target = folder.name
        if (created.ok === false) {
            // A folder an earlier AssetGod folder already made is a fold clash; one the app already had is filled.
            if (created.reason !== 'nameTaken' || listedHere.has(key)) {
                plan.refusedNames.push(folder.name)
                continue
            }
            plan.filled.push(folder.name.trim())
        } else {
            if (!apply(created.ops)) {
                continue
            }
            plan.created.push(folder.name.trim())
            listedHere.add(key)
            target = folder.name.trim()
        }
        const moved = moveManyToFolder(running, names, target)
        if (moved.ok === false || !apply(moved.ops)) {
            plan.refusedNames.push(folder.name)
        }
    }
    if (plan.ops.length > 0) {
        const final = applyFolderOps(stored, plan.ops)
        plan.doc = final.ok ? final.doc : null
    }
    return plan
}

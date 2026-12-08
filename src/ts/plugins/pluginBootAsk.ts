/**
 * The question at the start after the app died while V3 plugins were loading
 * (#1588): the plugins the record names are offered "Turn off" or "Keep on".
 * Nothing is turned off without the tap; Back and Escape press "Keep on".
 *
 * Never throws, and every failure to read the record means no question and a
 * guard that stays off for the page, so an unreadable record is never overwritten.
 */
import { language } from "../../lang"
import { fillLang } from "../../lang/fill"
import { alertSelect } from "../alert"
import { markBootWrite } from "../bootWindow"
import { getAppStore, getAppStoreKind } from "../storage/store/appStore"
import { getDatabase } from "../storage/database.svelte"
import { getPageStorageMode } from "../storage/pageStorageMode"
import { decodePluginBootRecord, disablePluginBootGuardForPage, PLUGIN_BOOT_RECORD_KEY } from "./pluginBootGuard"

/** The longest the boot waits to learn the store kind and read the record. */
export const READ_WAIT_MS = 3_000

type RecordRead =
    | { kind: 'skip' }
    | { kind: 'failed' }
    | { kind: 'read', bytes: Uint8Array | null }

async function readRecord(): Promise<RecordRead> {
    try {
        if ((await getAppStoreKind()) !== 'tauri') {
            return { kind: 'skip' }
        }
        const result = await (await getAppStore()).read(PLUGIN_BOOT_RECORD_KEY)
        return { kind: 'read', bytes: result.bytes }
    } catch (error) {
        console.error(error)
        return { kind: 'failed' }
    }
}

async function readRecordBounded(): Promise<RecordRead> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<RecordRead>((resolve) => {
        timer = setTimeout(() => resolve({ kind: 'failed' }), READ_WAIT_MS)
    })
    try {
        return await Promise.race([readRecord(), timeout])
    } finally {
        clearTimeout(timer)
    }
}

/** A `|` followed by a space cannot join with a neighbour into the `||` that separates the alert's parts. */
function inertPipes(text: string): string {
    return text.replace(/\|/g, '| ')
}

export async function askAboutPluginsFromLastStart(): Promise<void> {
    try {
        if (getPageStorageMode().kind !== 'store2') {
            return
        }
        const read = await readRecordBounded()
        if (read.kind === 'skip') {
            return
        }
        if (read.kind === 'failed') {
            disablePluginBootGuardForPage()
            return
        }
        const record = decodePluginBootRecord(read.bytes)
        if (record.kind === 'newer') {
            disablePluginBootGuardForPage()
            return
        }
        if (record.kind !== 'names') {
            return
        }
        const named = new Set(record.names)
        const matched = getDatabase().plugins.filter((plugin) => plugin.version === '3.0' && plugin.enabled && named.has(plugin.name))
        if (matched.length === 0) {
            return
        }
        const labels = matched.map((plugin) => plugin.displayName ?? plugin.name)
        const text = inertPipes(matched.length === 1
            ? fillLang(language.pluginsPage.bootLoadAskOne, { name: labels[0] })
            : fillLang(language.pluginsPage.bootLoadAskMany, { names: labels.join(', ') }))
        const turnOff = inertPipes(language.pluginsPage.bootLoadTurnOff)
        const keepOn = inertPipes(language.pluginsPage.bootLoadKeepOn)
        const answer = await alertSelect([turnOff, keepOn], text, { cancel: '1' })
        if (answer === '0') {
            for (const plugin of matched) {
                plugin.enabled = false
            }
            markBootWrite()
        }
    } catch (error) {
        console.error(error)
    }
}

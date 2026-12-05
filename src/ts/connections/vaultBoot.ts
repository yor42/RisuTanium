/**
 * The app side of the connection-key vault: installs the host into keyVaultStore, registers the
 * hide-time fallback and runs the boot steps. bootstrap.ts is the only importer.
 *
 * `vaultBoot()` installs the host as its first synchronous statement, so a later throw never leaves
 * an Android page uninstalled (which would write plain keys with no notice). `vaultReady` is replaced
 * synchronously and resolves when the boot's unwraps settle or after `VAULT_BOOT_BUDGET_MS`, so
 * `loadedStore` never waits longer than that. Nothing here throws into boot.
 */
import localforage from 'localforage'
import { language } from 'src/lang'
import { queueNotice } from '../alertPrompts'
import { hostChannelPresent } from '../android/hostBridge'
import { markBootWrite } from '../bootWindow'
import { requestSaveNow } from '../globalApi.svelte'
import { registerLeaveFlush } from '../process/saveOnHide'
import { vaultCarriers } from '../process/mcp/library/mcpServerRecord'
import { secretRefName } from '../secretRefPattern'
import { getDatabase } from '../storage/database.svelte'
import { getPageStorageMode } from '../storage/pageStorageMode'
import { isAndroidTransport } from '../storage/tauriByteTransport'
import { RESTORED_KEYS_STORE } from '../drive/rtb/sideStoreConfig'
import { applyRestoredKeys } from './restoredKeys'
import { createVaultNotifier } from './vaultNotifier'
import {
    beginVaultBoot, endVaultBoot, installVaultHost, noticeReentry, unwrapAllForBoot, vaultLeaveFlush,
    wrapPlainKeysAfterLoad, type VaultHost, type VaultPlatform,
} from './keyVaultStore.svelte'

/** The most `loadedStore` waits for the boot's unwraps. */
export const VAULT_BOOT_BUDGET_MS = 4000

function platformOfPage(): VaultPlatform {
    if (!isAndroidTransport()) {
        return 'none'
    }
    return hostChannelPresent() ? 'vault' : 'android-legacy'
}

function buildHost(): VaultHost {
    return {
        platform: platformOfPage(),
        findConnection: (id) => vaultCarriers(getDatabase()).find((carrier) => carrier.id === id),
        listConnections: () => vaultCarriers(getDatabase()),
        requestSaveNow,
        markBootWrite,
        isReadOnlyPage: () => getPageStorageMode().kind === 'read-only',
        notify: createVaultNotifier(localStorage, queueNotice, {
            keepPlain: () => language.vaultKeepPlainNotice,
            needsReentry: (names) => language.vaultNeedsReentryNotice(names),
            slotNeedsReentry: (names) => language.vaultMcpSecretNeedsReentryNotice(names),
        }),
        messages: { keyUnavailable: () => language.vaultKeyTemporarilyUnavailable },
    }
}

/** Boot step 1: the keys a .rtb restore staged. Never throws, so step 2 always runs; a read-only page never saves, so it applies nothing. */
async function applyStaging(): Promise<void> {
    try {
        if (getPageStorageMode().kind === 'read-only') {
            return
        }
        await applyRestoredKeys(localforage.createInstance(RESTORED_KEYS_STORE))
    } catch (error) {
        console.error(error)
    }
}

const isReferenceLine = (line: string): boolean => secretRefName(line) !== null

export interface VaultBootHandle {
    /** Boot step 3, run after `loadedStore`: wraps plain keys, then the re-entry notice. Never throws. */
    afterLoad(): Promise<void>
}

/**
 * Starts right after `checkNewFormat()`. Steps 1 (restore staging) and 2 (unwrap every envelope)
 * run under the budget; step 3 is `afterLoad`.
 */
export function vaultBoot(): VaultBootHandle {
    installVaultHost(buildHost())
    try {
        registerLeaveFlush(vaultLeaveFlush)
    } catch (error) {
        console.error(error)
    }
    beginVaultBoot(async () => {
        await applyStaging()
        await unwrapAllForBoot()
    }, VAULT_BOOT_BUDGET_MS)
    return {
        async afterLoad() {
            try {
                await wrapPlainKeysAfterLoad(isReferenceLine)
            } catch (error) {
                console.error(error)
            } finally {
                endVaultBoot()
                noticeReentry()
            }
        },
    }
}

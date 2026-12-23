// The only module that imports the RapidCBS SDK. It is reached only through a dynamic import in loader.ts, so the glue
// and the wasm asset live in one lazy chunk and are fetched only while the setting is effective. It holds no Memory or
// instance of its own: the SDK owns the single instance and `dropEngine` releases it.
import { dropPanpkaRcbs, initPanpkaRcbs } from '@panpka/rapidcbs'
import type { RCBSArgs, RCBSHost } from '@panpka/rapidcbs'
import rcbsWasmUrl from '@panpka/rapidcbs/rcbs.wasm?url'

export type RcbsHostSurface = RCBSHost<RCBSArgs>

function notWired(): never {
    throw new Error('RapidCBS host is not wired')
}

// Every required callback aborts a render until the real host replaces this one.
const stubHost: RcbsHostSurface = {
    getText: notWired,
    getBool: notWired,
    getListItem: notWired,
    getListLen: notWired,
    setChatVar: notWired,
    getChatVar: notWired,
    getGlobalVar: notWired,
    getCurrIndex: notWired,
    getLastMsg: notWired,
    getMsgTime: notWired,
    isModuleEnabled: notWired,
    getModuleAsset: notWired,
    getModuleAssetLen: notWired,
}

export function loadEngine(): Promise<void> {
    return initPanpkaRcbs(rcbsWasmUrl, stubHost)
}

export function dropEngine(): boolean {
    return dropPanpkaRcbs()
}

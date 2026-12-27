import { untrack } from "svelte";
import { get, writable } from "svelte/store";
import { installDbWriteHook } from "./storage/dbWriteHook";
import type { character, Database, groupChat } from "./storage/database.svelte";
import { type simpleCharacterArgument } from "./parser/parser.svelte";
import type { alertData } from "./alert";
import { moduleUpdate } from "./process/modules";
import { trackModuleUpdateDeps } from "./process/moduleUpdateDeps";
import { ensureSelectedModules } from "./process/moduleEnsure";
import { resetScriptCache } from "./process/scripts";
import { runGuiReloadHooks } from "./guiReloadHooks";
import { alwaysToggleOnApplies } from "./process/memory/memoryEngine";
import type { hubType } from "./characterCards";

function updateSize(){
    SizeStore.set({
        w: window.innerWidth,
        h: window.innerHeight
    })
    DynamicGUI.set(window.innerWidth <= 1024)
}

export const SizeStore = writable({
    w: 0,
    h: 0
})

export const loadedStore = writable(false)
export const savingStoppedReason = writable('')
/**
 * The line of a fast-forward that waits for a running reply, false for none; it is not the stopped state. True says why
 * this tab shows the old state; `'question'` says that a question waits and this tab saves nothing meanwhile.
 */
export const peerWaitingStatus = writable<boolean | 'question'>(false)
/** One entry per chaId currently held by two or more characters, whose block the save file is keeping unchanged rather than rewriting (MC-078, MC-079, MC-082). */
export interface FrozenSaveKeyInfo {
    chaId: string
    names: string[]
}
export const frozenSaveKeysStore = writable<FrozenSaveKeyInfo[]>([])
export const DynamicGUI = writable(false)
export const sideBarClosing = writable(false)
export const sideBarStore = writable(window.innerWidth > 1024)
export const selectedCharID = writable(-1)
export const CurrentTriggerIdStore = writable<string | null>(null)
export const CharEmotion = writable({} as {[key:string]: [string, string, number][]})
// CharEmotion caches the resolved path of the last-triggered emotion, not its name, so removing an emotion image does
// not invalidate it: dropping the character's entry makes the emotion box fall back to the default emotion.
export function clearCharEmotionCache(chaId: string): void {
    CharEmotion.update((charemotions) => {
        delete charemotions[chaId]
        return charemotions
    })
}
export const ViewBoxsize = writable({ width: 12 * 16, height: 12 * 16 }); // Default width and height in pixels
export const settingsOpen = writable(false)
export const botMakerMode = writable(false)
export const moduleBackgroundEmbedding = writable('')
export const openPresetList = writable(false)
export const openPersonaList = writable(false)
export const bookmarkListOpen = writable(false)
// Always false and written by nothing: the Beta Mobile GUI layout no longer exists.
// The Settings-shell and Studio switches still read it, so the export stays inert.
export const MobileGUI = writable(false)
export const SettingsMenuIndex = writable(-1)
export const ReloadGUIPointer = writable(0)
export const ReloadChatPointer = writable({} as Record<number, number>)
export const ScrollToMessageStore = $state({ value: -1 })
export const OpenRealmStore = writable(false)
export const RealmInitialOpenChar = writable<null | hubType>(null)
export const ShowRealmFrameStore = writable('')
export const PlaygroundStore = writable(0)
export const HideIconStore = writable(false)
export const CustomCSSStore = writable('')
export const SafeModeStore = writable(false)
export const CharConfigSubMenu = writable(0)
export const CustomGUISettingMenuStore = writable(false)
export const alertStore = writable({
    type: 'none',
    msg: 'n',
} as alertData)
export const hypaV3ModalOpen = writable(false)
export const hypaV3ProgressStore = writable({
    open: false,
    miniMsg: '',
    msg: '',
    subMsg: '',
})
export const selIdState = $state({
    selId: -1
})


CustomCSSStore.subscribe((css) => {
    console.log(css)
    const q = document.querySelector('body > #customcss')
    if(q){
        q.innerHTML = css
    }
    else{
        const s = document.createElement('style')
        s.id = 'customcss'
        s.innerHTML = css
        document.body.appendChild(s)
    }
})

export function createSimpleCharacter(char:character|groupChat){
    if((!char) || char.type === 'group'){
        return null
    }

    const simpleChar:simpleCharacterArgument = {
        type: "simple",
        customscript: char.customscript,
        chaId: char.chaId,
        additionalAssets: char.additionalAssets,
        virtualscript: char.virtualscript,
        emotionImages: char.emotionImages,
        triggerscript: char.triggerscript,
    }

    return simpleChar

}

updateSize()
window.addEventListener("resize", updateSize);
export const DBState = $state({
    db: {} as any as Database
});
// Registered before any read of DBState, so every record is linked as it is created. The selected character's id
// serves the hook's per-write fallback; it is read untracked and the hook module imports nothing from this one.
installDbWriteHook(DBState, {
    selectedChaId: () => untrack(() => DBState.db?.characters?.[selIdState.selId]?.chaId),
})

export const LoadingStatusState = $state({
    text: '',
})

export const QuickSettings = $state({
    open: false,
    index: 0
})

export const disableHighlight = writable(true)

export type MenuDef = {
    name: string,
    icon: string,
    iconType:'html'|'img'|'none',
    callback: any,
    id: string,
}

export type ChatPanelDef = {
    id: string,
    pluginName: string,
    html: string,
    className?: string,
}

export const additionalSettingsMenu = $state([] as MenuDef[])
export const additionalFloatingActionButtons = $state([] as MenuDef[])
export const additionalHamburgerMenu = $state([] as MenuDef[])
export const additionalChatMenu = $state([] as MenuDef[])
export const chatPanelStore = $state([] as ChatPanelDef[])
export const bodyIntercepterStore = $state([] as {
    id: string,
    /** Hash of the registering plugin's script, set by the host and never by the plugin. */
    scriptHash?: string,
    callback: (body: any, type: string) => Promise<any>
}[])
export const easyPanelStore = $state({
    open: false,
})
export const popupStore = $state({
    children: null as null | import("svelte").Snippet,
    mouseX: 0,
    mouseY: 0,
    openId: 0,
})
export const popUpEditorStore = $state({
    open: false,
    value: '',
    mode: 'default' as 'default',
    language: 'markdown' as string
})

export const loadoutModalStore = $state({
    open: false
})

export const customSideBarConfigDialogStore = $state({
    open: false
})

//Set might be more ideal, however since Svelte doesn't support reactive Sets, using array for now
export const hotReloading = $state<string[]>([])

// This subscriber is the first one on the pointer, so the registered hooks (the parser's asset cache rebuild) run
// before any later subscriber re-renders. The initial call at subscribe time is harmless: if the registry already
// holds the parser hook, the hook reads only selIdState and DBState, both initialized above this call, and returns
// at no selection. A hook must not read any binding of this module declared below this call.
ReloadGUIPointer.subscribe(() => {
    runGuiReloadHooks()
    // An empty map needs no reset, and setting it anyway notifies the chat rows from inside another effect's flush.
    if (Object.keys(get(ReloadChatPointer)).length > 0) {
        ReloadChatPointer.set({})
    }
    resetScriptCache()
})

// A reactive mirror of loadedStore: the module effect reads it, so the effect re-runs when boot ends and the load
// trigger, inert until then, starts for the references that exist by then.
const moduleBoot = $state({ done: false })

$effect.root(() => {
    loadedStore.subscribe((v) => {
        moduleBoot.done = v
    })
    selectedCharID.subscribe((v) => {
        selIdState.selId = v

        if (DBState?.db?.characters?.[selIdState.selId]) {
            if (alwaysToggleOnApplies(DBState.db)) {
                DBState.db.characters[selIdState.selId].supaMemory = true;
            }
        }
    })
    $effect(() => {
        trackModuleUpdateDeps(DBState?.db?.modules)
        DBState?.db?.enabledModules
        DBState?.db?.enabledModules?.length
        DBState?.db?.characters?.[selIdState.selId]?.chats?.[DBState?.db?.characters?.[selIdState.selId]?.chatPage]?.modules?.length
        DBState?.db?.characters?.[selIdState.selId]?.hideChatIcon
        DBState?.db?.characters?.[selIdState.selId]?.backgroundHTML
        DBState?.db?.moduleIntergration
        moduleUpdate()
        ensureSelectedModules(moduleBoot.done)
    })
})

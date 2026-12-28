import { allowedDbKeys, customProviderStore, getV2PluginAPIs, handlePluginInstallViaPlugin, pluginV2, type PluginV2ProviderArgument, type PluginV2ProviderOptions, type PluginV2ProviderResult, type RisuPlugin } from "../plugins.svelte";
import { SandboxHost } from "./factory";
import { recordPluginsStarting, watchPluginFrame } from "../pluginBootGuard";
import { copyCharactersWithoutAlt, markPlainResult, markPrivateCopy } from "./pluginCopy.svelte";
import { modulesCopyAt, readStubBodies } from "./moduleStubCopy.svelte";
import { ensureCurrentModules } from "src/ts/process/moduleEnsure";
import { hasModuleStubs, unloadedModulesOf } from "src/ts/process/moduleRefList";
import { createSendSubject, originOf, resolveOriginWithHint, type Origin, type OriginHint } from "src/ts/process/chatOrigin";
import { createPluginScriptHashGetter, getPluginPermissionKey, PLUGIN_PERMISSION_RECONFIRM_MS, PluginPermissionSessionCache, runWithPluginPermission, type PluginPermission } from "./pluginPermissionCache";
import { keepsPluginAnswer } from "./pluginKeepAnswer.svelte";
import { interceptorsChanged, mayEditGuardedRequests } from "./pluginRequestEdits.svelte";
import { allowRunnerPlugin, runnerPluginHas, type RunnerPluginWrite } from "./runnerPluginConsent.svelte";
import { isRunnerPage } from "src/ts/process/utility/schedules/runnerPage";
import { getCurrentCharacter, getCurrentChat, getDatabase, type Chat } from "src/ts/storage/database.svelte";
import { markCharacterForSave, markDbWrite } from "src/ts/storage/characterSaveMarks";
import { applyDatabasePatch, assertDatabasePatchShape, assertDbFieldFilter, dropFieldFilteredKeys, FIELD_FILTERED_KEYS_TAG, projectDbValue, type DatabasePatchOperation, type DbFieldFilter, type DbPath } from "./databaseFieldAccess";
import { PLUGIN_STORAGE_INDEX_KEY, PLUGIN_STORAGE_LEGACY_MAP_KEY } from "src/ts/process/pluginStorageIndex";
import { forkPatchRefusal, pluginStorageReadOnlyPaths } from "../patchGuards";
import {
    fillMissingCharacterInstallIds,
    fillMissingChatSlotId,
    warnIfCharacterChaIdDuplicated,
    warnIfCharacterInstallDuplicatesChatIds,
    chatSlotIdHolderElsewhere,
} from "src/ts/process/chatIds";
import { SafeLocalPluginStorage, tagWhitelist } from "../pluginSafeClass";
import { writePluginStore } from "../pluginStoreGate";
import { PLUGIN_PERMISSIONS_STORE } from "src/ts/drive/rtb/sideStoreConfig";
import { noteIdlessCopyWrite } from "../idlessCopyNotice";
import DOMPurify from 'dompurify';
import { additionalChatMenu, additionalFloatingActionButtons, additionalHamburgerMenu, additionalSettingsMenu, bodyIntercepterStore, chatPanelStore, DBState, selectedCharID, type MenuDef } from "src/ts/stores.svelte";
import { v4 } from "uuid";
import { sleep } from "src/ts/util";
import { alertConfirm, alertError, alertNormal } from "src/ts/alert";
import { language } from "src/lang";
import { checkCharOrder, fetchLogRedactor, getFetchLogs } from "src/ts/globalApi.svelte";
import { keepOrderPlaceOnSwap } from "../characterSwapOrder";
import { untrustedGlobalFetch, untrustedNativeFetch } from "src/ts/network/untrustedFetch";
import { changeColorScheme, effectiveColorScheme, paintedCustomQuote, updateColorScheme, updateTextThemeAndCSS, type ColorScheme } from "src/ts/gui/colorscheme";
import { isNodeServer, isTauri } from "src/ts/platform";
import { get } from "svelte/store";
import { registerMCPModule, registeredCustomPluginMCPs, unregisterMCPModule } from "src/ts/process/mcp/pluginmcp";
import { setColdStorageItem, readColdStorageItem } from "src/ts/process/coldstorage.svelte";
import { readArchivedCharacter, restoreArchivedForWrite } from "src/ts/process/coldCharacterAccess";
import { captureChatAlt, keepCapturedChatAlt, keepLiveAlt, overwritesPlaceholder, placeholderAgainMessage, restoreArchivedTargets, withoutAlt, withoutAltChat, withoutAltIn } from "src/ts/plugins/chatAltBridge";
import { keepLiveRetained } from "src/ts/plugins/retainedCarry";
import { pluginCallGate, withWriteTurn } from "src/ts/plugins/pluginWriteTurns";
import { MEASURE } from "src/ts/process/memory/measureFlag";
import { startPluginRecord, type PluginRecordBuilder } from "../pluginCostMeter";
import { incomingCharacterRefusal } from "../stubDowngrade";
import { replacementChatsProblem, chatShapeProblem, singleCharacterProblem } from "../characterWriteCheck";
import { isCharacterEntry } from "src/ts/storage/characterIds";
import { isLightEntry, lightCharacterEntries, LIGHT_ENTRY_SINGLE_MESSAGE, type LightWriteCounts } from "../lightCharacters";
import { isColdChat } from "src/ts/process/coldstorageData";
import { clearPluginStorageValues, readPluginStorageValue, readPluginUnitFromDb, removePluginStorageValue, writePluginStorageValue, writePluginUnitToDb } from "./pluginColdStorage";
import { getResidency } from "src/ts/storage/store2/residencyActive";
import { getInlayAssetCapped } from "src/ts/process/files/inlays";
import { getLLMCache, searchLLMCache } from "src/ts/translator/translator";
import { hasher, risuChatParser, type CbsConditions } from "src/ts/parser/parser.svelte";
import localforage from "localforage";
import { LLMFlags, LLMFormat, LLMProvider, LLMTokenizer, type LLMModel } from "src/ts/model/types";
import { loadRequestModule, loadSendModule, peekRequestModule, peekSendModule } from "src/ts/process/sendChunk";
import { chatKeyOf, starterRefusalIn } from "src/ts/process/sendAdmission";
import { beginWork } from "src/ts/process/chatOrigin";
import { processScriptFull } from "src/ts/process/scripts";
import { HypaProcesser } from "src/ts/process/memory/hypamemory";
import { createEmbeddingApi } from "./pluginEmbedding";
import { getModelInfo } from "src/ts/model/modellist";
import { isPluginModel } from "src/ts/model/pluginModel";
import type { ModelModeExtended } from "src/ts/process/request/shared";
import { getModuleLorebooks } from "src/ts/process/modules";
import { markPluginPanelHidden, markPluginPanelShown } from "src/ts/process/memory/busyActions";
import { clearSupaMemoryIfEmpty, clearSupaMemoryIfEmptyIn } from "src/ts/process/memory/supaResume";
import { createInlayFromData } from "src/ts/process/files/inlays";
import { dismissSlowPluginNotice, pluginHealthNotifier } from "./pluginHealthNotice";
import { answerWhenStopped } from "./callbackStopAnswers";
import { isPluginStopped, keepStoppedOnly, markPluginStopped } from "../pluginSessionStop";
import { notePluginReload } from "../pluginReload";
import {
    registerTTSPreprocessor,
    unregisterTTSPreprocessor,
    registerTTSPostprocessor,
    unregisterTTSPostprocessor,
    type BeforeTTSContext,
    type BeforeTTSResult,
    type AfterTTSContext,
    type AfterTTSResult,
    type TTSHookFn,
} from "src/ts/process/ttsHooks";

/*
    V3 API for RisuAI Plugins

    Before adding new APIs here, please check the limitations

    - APIs must be a functions
        - If you want nested objects, first add as a plain function, `_getPluginStorage` for example
            And add it too _getAliases function ({'pluginStorage':{'getItem': '_getPluginStorage', ... }})
            This will make pluginStorage.getItem() work in plugins
        - If you need constants, use _getPropertiesForInitialization to set them up
            For example apiVersion and apiVersionCompatibleWith are set this way,
            Accessable in plugins as risuai.apiVersion
    - APIs must return, or accept as parameters, only the following types:
        - Serializable data (string, number, boolean, null, array, object)
        - Class instances marked with __classType = 'REMOTE_REQUIRED'
        - Callback functions (only as parameters)
        - Note that Class or Callbacks inside arrays or objects are not supported
*/

// The paths no patch writes whatever the database holds; the plugin storage units the current map names come on top.
const patchStaticReadOnlyPaths: DbPath[] = [
    ['plugins'],
    ['pluginCustomStorage', PLUGIN_STORAGE_INDEX_KEY],
    ['pluginCustomStorage', PLUGIN_STORAGE_LEGACY_MAP_KEY],
    ['pluginV2'],
]

const pluginChannel = new Map<string, Function>();
type TrackedEventListener = {
    eventTarget: EventTarget
    type: string
    listener: EventListenerOrEventListenerObject
    options: AddEventListenerOptions
    /** The plugin's own callback behind `listener`, which tells which host registered it. */
    callback: Function
};
const pluginEventListeners: TrackedEventListener[] = [];

class SafeElement {
    #element: HTMLElement;
    #eventTarget: EventTarget;  // Differs from #element for SafeDocument
    __classType = 'REMOTE_REQUIRED' as const;

    constructor(element: HTMLElement, eventTarget?: EventTarget) {
        if(element.getAttribute('freezed')){
            throw new Error("This element cannot be accessed by SafeELement")
        }
        this.#element = element;
        this.#eventTarget = eventTarget ?? element;
    }

    public appendChild(child: SafeElement) {
        this.#element.appendChild(child.#element);
    }

    public removeChild(child: SafeElement) {
        this.#element.removeChild(child.#element);
    }

    public replaceChild(newChild: SafeElement, oldChild: SafeElement) {
        this.#element.replaceChild(newChild.#element, oldChild.#element);
    }

    public replaceWith(newElement: SafeElement) {
        this.#element.replaceWith(newElement.#element);
    }

    public cloneNode(deep: boolean = false): SafeElement {
        const cloned = this.#element.cloneNode(deep);
        return new SafeElement(cloned as HTMLElement);
    }

    public prepend(child: SafeElement) {
        this.#element.prepend(child.#element);
    }

    public remove() {
        this.#element.remove();
    }

    public innerText(): string {
        return this.#element.innerText;
    }

    public textContent(): string | null {
        return this.#element.textContent;
    }

    public setTextContent(value: string) {
        this.#element.textContent = value;
    }

    public setInnerText(value: string) {
        this.#element.innerText = value;
    }


    public setAttribute(name: string, value: string) {
        if(!name.startsWith('x-')){
            throw new Error("Can only set attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods.");
        }
        this.#element.setAttribute(name, value);
    }
    public getAttribute(name: string): string | null {
        if(!name.startsWith('x-')){
            throw new Error("Can only get attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods.");
        }
        return this.#element.getAttribute(name);
    }
    public setStyle(property: string, value: string) {
        (this.#element.style as any)[property] = value;
    }
    public getStyle(property: string): string {
        return (this.#element.style as any)[property];
    }
    public getStyleAttribute(): string {
        return this.#element.getAttribute('style') || '';
    }
    public setStyleAttribute(value: string) {
        this.#element.setAttribute('style', value);
    }
    public addClass(className: string) {
        // 
        this.#element.classList.add(className);
    }
    public removeClass(className: string) {
        // 
        this.#element.classList.remove(className);
    }
    public setClassName(className: string){
        this.#element.className = className
    }
    public getClassName(){
        return this.#element.className
    }
    public hasClass(className: string): boolean {
        //We don't need to check the className here since we're just checking
        return this.#element.classList.contains(className);
    }
    public focus() {
        this.#element.focus();
    }
    public getChildren(): SafeClassArray<SafeElement> {
        const children: SafeElement[] = [];
        this.#element.childNodes.forEach(node => {
            if(node instanceof HTMLElement) {
                children.push(new SafeElement(node));
            }
        });
        return new SafeClassArray<SafeElement>(children);
    }
    public getParent(): SafeElement | null {
        if(this.#element.parentElement) {
            return new SafeElement(this.#element.parentElement);
        }
        return null;
    }
    public getInnerHTML(): string {
        return this.#element.innerHTML;
    }
    public getOuterHTML(): string {
        return this.#element.outerHTML;
    }
    public clientHeight(): number {
        return this.#element.clientHeight;
    }
    public clientWidth(): number {
        return this.#element.clientWidth;
    }
    public clientTop(): number {
        return this.#element.clientTop;
    }
    public clientLeft(): number {
        return this.#element.clientLeft;
    }
    public nodeName(): string {
        return this.#element.nodeName;
    }
    public nodeType(): number {
        return this.#element.nodeType;
    }
    public querySelectorAll(selector: string): SafeClassArray<SafeElement> {
        const nodeList = this.#element.querySelectorAll(selector);
        const elements: SafeElement[] = [];
        nodeList.forEach(node => {
            if(node instanceof HTMLElement) {
                elements.push(new SafeElement(node));
            }
        });
        return new SafeClassArray<SafeElement>(elements);
    }
    public querySelector(selector: string): SafeElement | null {
        const element = this.#element.querySelector(selector);
        if(element instanceof HTMLElement) {
            return new SafeElement(element);
        }
        return null;
    }
    public getElementById(id: string): SafeElement | null {
        const element = this.querySelector('#' + id);
        return element;
    }
    public getElementsByClassName(className: string): SafeClassArray<SafeElement> {
        return this.querySelectorAll('.' + className);
    }
    public getClientRects(): DOMRectList {
        return this.#element.getClientRects();
    }
    public getBoundingClientRect(): DOMRect {
        return this.#element.getBoundingClientRect();
    }
    public setInnerHTML(value: string) {
        const san = DOMPurify.sanitize(value);
        this.#element.innerHTML = san;
    }
    public setOuterHTML(value: string) {
        const san = DOMPurify.sanitize(value);
        this.#element.outerHTML = san;
    }
    public scrollIntoView(options?: boolean | ScrollIntoViewOptions) {
        this.#element.scrollIntoView(options);
    }
    #eventIdMap = new Map<string, TrackedEventListener>()

    public async addEventListener(type:string, listener: (event: any) => void, options?: boolean | AddEventListenerOptions):Promise<string> {
        const realOptions = typeof options === 'boolean' ? { capture: options } : options || {};

        //allowed with unlimited
        const allowedDocumentEventListeners = [
            'click',
            'dblclick',
            'contextmenu',
            'mousedown',
            'mouseup',
            'mousemove',
            'mouseover',
            'mouseleave',
            'pointercancel',
            'pointerdown',
            'pointerenter',
            'pointerleave',
            'pointermove',
            'pointerout',
            'pointerover',
            'pointerup',
            'scroll',
            'scrollend'
        ]

        //allowed, but it has fingerprinting issues,
        //so it will be delayed random ms.
        const allowedDelayedEventListeners = [
            'keydown',
            'keyup',
            'keypress'
        ]

        const id = v4()

        const trimEvent = (event: MouseEvent | KeyboardEvent | Event) => {
            if(event instanceof MouseEvent){
                return {
                    type: event.type,
                    clientX: event.clientX,
                    clientY: event.clientY,
                    button: event.button,
                    buttons: event.buttons,
                    altKey: event.altKey,
                    ctrlKey: event.ctrlKey,
                    shiftKey: event.shiftKey,
                    metaKey: event.metaKey,
                }
            }
            else if(event instanceof KeyboardEvent){
                return {
                    type: event.type,
                    key: event.key,
                    code: event.code,
                    repeat: event.repeat,
                    altKey: event.altKey,
                    ctrlKey: event.ctrlKey,
                    shiftKey: event.shiftKey,
                    metaKey: event.metaKey,
                }
            }
            else{
                return {
                    type: event.type
                }
            }

        }

        if(allowedDocumentEventListeners.includes(type)){
            const modifiedListener = (event: any) => {
                listener(trimEvent(event))
            }
            const tracked: TrackedEventListener = {
                eventTarget: this.#eventTarget,
                type,
                listener: modifiedListener as EventListenerOrEventListenerObject,
                options: realOptions,
                callback: listener,
            };
            this.#eventIdMap.set(id, tracked);
            pluginEventListeners.push(tracked);
            tracked.eventTarget.addEventListener(tracked.type, tracked.listener, tracked.options);
            return id;
        }
        else if(allowedDelayedEventListeners.includes(type)){
            const modifiedListener = (event: any) => {
                let delay = 0;
                try {
                    delay = (crypto.getRandomValues(new Uint32Array(1))[0] / 100) % 100; //0-99 ms              
                } catch (error) {}
                setTimeout(() => {
                    listener(trimEvent(event));
                }, delay);
            }
            const tracked: TrackedEventListener = {
                eventTarget: this.#eventTarget,
                type,
                listener: modifiedListener as EventListenerOrEventListenerObject,
                options: realOptions,
                callback: listener,
            };
            this.#eventIdMap.set(id, tracked);
            pluginEventListeners.push(tracked);
            tracked.eventTarget.addEventListener(tracked.type, tracked.listener, tracked.options);
            return id;
        }
        else{
            throw new Error(`Event listener of type '${type}' is not allowed for security reasons.`);
        }        
    }

    public removeEventListener(type:string, id:string, options?: boolean | EventListenerOptions) {
        // type/options are unused, but are kept in the signature for API compatibility
        // DOM removal silently no-ops if type/capture don't exactly match the registration, so the stored record is replayed instead
        const tracked = this.#eventIdMap.get(id);
        if(tracked){
            tracked.eventTarget.removeEventListener(tracked.type, tracked.listener, tracked.options);
            const idx = pluginEventListeners.indexOf(tracked);
            if(idx !== -1) pluginEventListeners.splice(idx, 1);
            this.#eventIdMap.delete(id);
        }
    }

    public matches (selector: string): boolean {
        return this.#element.matches(selector);
    }
}

class SafeDocument extends SafeElement {
    __classType = 'REMOTE_REQUIRED' as const;
    constructor(document: Document) {
        // document-level events (including viewport scroll) are bound to the Document
        super(document.documentElement, document);
    }
    createElement(tagName: string): SafeElement {
        if(!tagWhitelist.includes(tagName.toLowerCase())) {
            console.warn(`Creation of <${tagName}> elements is restricted. Creating a <div> instead.`);
            tagName = 'div';
        }
        if(tagName.toLowerCase() === 'a'){
            console.warn(`<a> can be created but href attribute cannot be set directly for security reasons. Use .createAnchorElement(href: string) to create safe anchor elements.`);
        }
        const element = document.createElement(tagName);
        return new SafeElement(element);
    }
    createAnchorElement(href: string): SafeElement {
        const anchor = document.createElement('a');
        try {
            const url = new URL(href);
            if(url.protocol !== 'http:' && url.protocol !== 'https:'){
                throw new Error("Invalid protocol");
            }
            anchor.setAttribute('href', url.toString());
        } catch (error) {
            console.warn(`Invalid URL provided for anchor element: ${href}. Setting href to '#' instead.`);
            anchor.setAttribute('href', '#');
        }
        return new SafeElement(anchor);
    }
}

type SafeMutationRecordObject = {
    type: string;
    target: SafeElement;
    addedNodes: SafeElement[];
    removedNodes: SafeElement[];
}

class SafeClassArray<T> {
    #items: T[];
    __classType = 'REMOTE_REQUIRED' as const;
    constructor(items: T[] = []) {
        this.#items = items;
    }
    at(index: number): T {
        return this.#items.at(index);
    }
    length(): number {
        return this.#items.length;
    }
    push(item: T) {
        this.#items.push(item);
    }
}

class SafeMutationRecord{
    __classType = 'REMOTE_REQUIRED' as const;
    #type: string;
    #target: SafeElement;
    #addedNodes: SafeClassArray<SafeElement>;
    #removedNodes: SafeClassArray<SafeElement>;
    constructor(type: string, target: SafeElement, addedNodes: SafeElement[], removedNodes: SafeElement[]) {
        this.#type = type;
        this.#target = target;
        this.#addedNodes = new SafeClassArray<SafeElement>(addedNodes);
        this.#removedNodes = new SafeClassArray<SafeElement>(removedNodes);
    }
    getType(): string {
        return this.#type;
    }
    getTarget(): SafeElement {
        return this.#target;
    }
    getAddedNodes(): SafeClassArray<SafeElement> {
        return this.#addedNodes;
    }
    getRemovedNodes(): SafeClassArray<SafeElement> {
        return this.#removedNodes;
    }
}

type SafeMutationCallback = (mutations: SafeClassArray<SafeMutationRecord>) => void;

class SafeMutationObserver {
    #observer: MutationObserver;
    __classType = 'REMOTE_REQUIRED' as const;
    constructor(callback: SafeMutationCallback) {
        this.#observer = new MutationObserver((mutations) => {
            const safeMutations: SafeMutationRecordObject[] = mutations.flatMap(mutation => {
                const target = mutation.target.nodeType === Node.ELEMENT_NODE
                    ? mutation.target
                    : mutation.target.parentElement;
                if(!target){
                    return [];
                }

                const elementMapHelper = (nodeList: NodeList): SafeElement[] => {
                    const elements: SafeElement[] = [];
                    nodeList.forEach(node => {
                        if(node instanceof HTMLElement) {
                            elements.push(new SafeElement(node));
                        }
                    })
                    return elements;
                }

                return [{
                    type: mutation.type,
                    target: new SafeElement(target as HTMLElement),
                    addedNodes: elementMapHelper(mutation.addedNodes),
                    removedNodes: elementMapHelper(mutation.removedNodes)

                }]
            })

            const safeClassed = new SafeClassArray<SafeMutationRecord>([]);
            for(const record of safeMutations){
                safeClassed.push(new SafeMutationRecord(
                    record.type,
                    record.target,
                    record.addedNodes,
                    record.removedNodes,
                ));
            }
            callback(safeClassed);
        });
    }

    observe(element:SafeElement, options: MutationObserverInit) {
        const identifier = v4();
        element.setAttribute('x-identifier', identifier);
        const rawElement = document.querySelector(`[x-identifier="${identifier}"]`) as HTMLElement;
        if(rawElement){
            this.#observer.observe(rawElement, options);
            element.setAttribute('x-identifier', '');
        }
    }

    disconnect() {
        this.#observer.disconnect();
    }

}

// One scope per plugin instance, bound when its API object is created. The map
// holds open scopes only: unloading closes the scope and removes it first, so a
// registration made later through that API object is undone at once and a
// reloaded instance of the same name never inherits it.
type UnloadScope = {
    name: string;
    callbacks: Function[];
    closed: boolean;
}

const pluginUnloadScopes: Map<string, UnloadScope> = new Map();

const getUnloadScope = (pluginName: string): UnloadScope => {
    const existing = pluginUnloadScopes.get(pluginName);
    if(existing && !existing.closed){
        return existing;
    }
    const scope: UnloadScope = { name: pluginName, callbacks: [], closed: false };
    pluginUnloadScopes.set(pluginName, scope);
    return scope;
}

// A synchronously-throwing callback is logged and never propagates; a returned
// promise is handed back for the caller to collect.
const runUnloadCallback = (scope: UnloadScope, callback: Function): Promise<void> | undefined => {
    try {
        const result = callback();
        if(result instanceof Promise){
            return result;
        }
    } catch (error) {
        console.error(`Error in unload callback for plugin ${scope.name}:`, error);
    }
}

const addPluginUnloadCallback = (scope: UnloadScope, callback: Function) => {
    if(scope.closed){
        const result = runUnloadCallback(scope, callback);
        result?.catch((error) => {
            console.error(`Error in unload callback for plugin ${scope.name}:`, error);
        });
        return;
    }
    scope.callbacks.push(callback);
}

const makeMenuUnloadCallback = (menuId:string, menuStore: MenuDef[]) =>{
    return () => {
        const index = menuStore.findIndex(item => item.id === menuId);
        if(index !== -1){
            menuStore.splice(index, 1);
        }
    }
}

// Per panel id, the latest set or removal. A detached mainDom upgrade applies
// only while its own number is still current, so a late grant never revives a
// panel that was replaced or removed meanwhile.
const chatPanelSeq = new Map<string, number>();

const bumpChatPanelSeq = (id: string) => {
    const seq = (chatPanelSeq.get(id) ?? 0) + 1;
    chatPanelSeq.set(id, seq);
    return seq;
}

const removeChatPanel = (id: string) => {
    bumpChatPanelSeq(id);
    const index = chatPanelStore.findIndex(item => item.id === id);
    if(index !== -1){
        chatPanelStore.splice(index, 1);
    }
}

const removePluginChatPanels = (pluginName: string) => {
    for(let i = chatPanelStore.length - 1; i >= 0; i--){
        if(chatPanelStore[i].pluginName === pluginName){
            bumpChatPanelSeq(chatPanelStore[i].id);
            chatPanelStore.splice(i, 1);
        }
    }
}

const unloadV3Plugin = async (pluginName: string) => {
    const scope = pluginUnloadScopes.get(pluginName);
    const instance = v3PluginInstances.find(p => p.name === pluginName);
    if(instance){
        const index = v3PluginInstances.findIndex(p => p.name === pluginName);
        if(index !== -1){
            v3PluginInstances.splice(index, 1);
        }
    }
    try {
        if(scope){
            // Closing before the loop makes a callback that registers again during
            // the loop run at once instead of growing the array being iterated.
            pluginUnloadScopes.delete(pluginName);
            scope.closed = true;
            let promises: Promise<void>[] = [];
            for(const callback of scope.callbacks){
                // A synchronously-throwing callback must not abort this function before
                // termination below runs — that would leave the plugin's iframe/host
                // registration alive with no cleanup.
                const result = runUnloadCallback(scope, callback);
                if(result){
                    promises.push(result);
                }
            }

            await Promise.any([
                Promise.all(promises),
                sleep(1000) //timeout after 1 second
            ])
        }
    } finally {
        try {
            instance?.host?.terminate();
        } catch (error) {
            console.error(`Error terminating plugin ${pluginName}:`, error);
        }
    }
}

const permissionConsentTexts: Record<PluginPermission, () => string> = {
    fetchLogs: () => language.fetchLogConsent,
    db: () => language.getFullDatabaseConsent,
    dbWrite: () => language.dbWriteConsent,
    mainDom: () => language.mainDomAccessConsent,
    replacer: () => language.replacerPermissionConsent,
    provider: () => language.providerPermissionConsent,
    sendChat: () => language.sendChatConsent,
    embedding: () => language.embeddingConsent,
    inlay: () => language.inlayPermissionConsent,
};
const permissionReconfirm: Record<PluginPermission, boolean | 'periodically'> = {
    fetchLogs: false,
    db: 'periodically',
    dbWrite: 'periodically',
    mainDom: false,
    replacer: 'periodically',
    provider: 'periodically',
    sendChat: false,
    embedding: 'periodically',
    inlay: 'periodically',
};
const isPluginPermission = (s: string): s is PluginPermission =>
    typeof s === 'string' && Object.hasOwn(permissionReconfirm, s);
const permissionSessionCache = new PluginPermissionSessionCache();
const permissionForage = localforage.createInstance(PLUGIN_PERMISSIONS_STORE);

type PluginV3ProviderOptions = PluginV2ProviderOptions & {
    model?: LLMModel
}

export const customV3ProviderMetaStore:LLMModel[] = []

/**
 * Permission requests that have not settled, by plugin script and permission.
 * Requests made while one is in flight share its prompt and its answer.
 */
const permissionRequestsInFlight = new Map<string, Promise<boolean>>()

const getPluginPermission = (pluginName: string, scriptHash: string, permissionDesc: PluginPermission): Promise<boolean> => {
    const cachedPermission = permissionSessionCache.get(scriptHash, permissionDesc)
    if(cachedPermission !== undefined){
        return Promise.resolve(cachedPermission)
    }

    // Looked up and stored before anything awaits, so a request that arrives
    // while an earlier one is still asking finds it.
    const permissionKey = getPluginPermissionKey(scriptHash, permissionDesc)
    const inFlight = permissionRequestsInFlight.get(permissionKey)
    if(inFlight){
        return inFlight
    }
    const request = requestPluginPermission(pluginName, scriptHash, permissionDesc)
    permissionRequestsInFlight.set(permissionKey, request)
    const forget = () => {
        if(permissionRequestsInFlight.get(permissionKey) === request){
            permissionRequestsInFlight.delete(permissionKey)
        }
    }
    request.then(forget, forget)
    return request
}

/**
 * The stored grant of this browser for this exact script, or null when it does not count: never given, or a 'periodically'
 * grant older than the reconfirm time while the user does not keep their answers for the script.
 */
const readStoredGrant = async (pluginName: string, scriptHash: string, permissionDesc: PluginPermission): Promise<{ expiresAt?: number } | null> => {
    const reconfirm = permissionReconfirm[permissionDesc]

    let requiresReconfirm = false;
    // A session grant of a 'periodically' permission lapses with the stored grant.
    let storedGrantExpiresAt: number | undefined

    if(reconfirm === 'periodically'){
        const lastGrantTime:number = await permissionForage.getItem(pluginName + '_' + permissionDesc + '_lastGrantTime');
        const now = Date.now();
        if(keepsPluginAnswer(scriptHash)){
            // The stored grant of this exact script is still required below; only its age stops counting.
            storedGrantExpiresAt = now + PLUGIN_PERMISSION_RECONFIRM_MS
        }
        else if(!lastGrantTime || now - lastGrantTime > PLUGIN_PERMISSION_RECONFIRM_MS){
            requiresReconfirm = true;
        }
        else{
            storedGrantExpiresAt = lastGrantTime + PLUGIN_PERMISSION_RECONFIRM_MS
        }
    }
    else if(reconfirm === true){
        requiresReconfirm = true;
    }

    if(requiresReconfirm || !await permissionForage.getItem(getPluginPermissionKey(scriptHash, permissionDesc))){
        return null
    }
    return { expiresAt: storedGrantExpiresAt }
}

/**
 * The permissions this browser grants the script with this hash now, without asking or writing. A "no" of this session wins
 * over a stored grant.
 */
export async function heldPluginPermissions(pluginName: string, scriptHash: string): Promise<PluginPermission[]> {
    const held: PluginPermission[] = []
    for(const permission of Object.keys(permissionReconfirm).filter(isPluginPermission)){
        if(permissionSessionCache.get(scriptHash, permission) === false){
            continue
        }
        if(await readStoredGrant(pluginName, scriptHash, permission) !== null){
            held.push(permission)
        }
    }
    return held
}

const requestPluginPermission = async (pluginName: string, scriptHash: string, permissionDesc: PluginPermission): Promise<boolean> => {
    // The runner has no user to ask and its own browser storage: the file the user allowed on the server is its only answer.
    if(isRunnerPage()){
        const allowed = runnerPluginHas(scriptHash, permissionDesc)
        permissionSessionCache.set(scriptHash, permissionDesc, allowed)
        return allowed
    }
    const reconfirm = permissionReconfirm[permissionDesc]
    const permissionKey = getPluginPermissionKey(scriptHash, permissionDesc)

    const stored = await readStoredGrant(pluginName, scriptHash, permissionDesc)
    if(stored !== null){
        permissionSessionCache.set(scriptHash, permissionDesc, true, stored.expiresAt)
        return true;
    }


    const alertTitle = permissionConsentTexts[permissionDesc]().replace('{}', pluginName)
    const conf = await alertConfirm(alertTitle)
    if(conf && permissionKey){
        const grantTime = Date.now()
        permissionSessionCache.set(scriptHash, permissionDesc, true, reconfirm === 'periodically' ? grantTime + PLUGIN_PERMISSION_RECONFIRM_MS : undefined)
        await permissionForage.setItem(permissionKey, true);
        if(reconfirm === 'periodically'){
            await permissionForage.setItem(pluginName + '_' + permissionDesc + '_lastGrantTime', grantTime);
        }
        return true;
    }
    permissionSessionCache.set(scriptHash, permissionDesc, false)
    if(reconfirm === 'periodically'){
        // A "no" ends the earlier grant. Its age alone would not hold it back once the user keeps their answers for this script.
        await permissionForage.removeItem(permissionKey)
    }
    return false;
}

/** The plugin behind each registered provider name, and the function it registered. */
const providerOwners = new Map<string, { name: string, script: string, provider: ReturnType<typeof pluginV2.providers.get> }>()

/**
 * The plugin that answers `modelId`, chosen as `requestPlugin` chooses its provider; null for a model no plugin answers and
 * for a provider no running API 3.0 plugin registered.
 */
export function pluginOfModel(modelId: string): { name: string, script: string } | null {
    if(!isPluginModel(modelId)){
        return null
    }
    const provider = modelId.startsWith('pluginmodel:::') ? modelId.replace('pluginmodel:::', '') : DBState.db.currentPluginProvider
    const owner = providerOwners.get(provider)
    if(owner === undefined || pluginV2.providers.get(provider) !== owner.provider){
        return null
    }
    return { name: owner.name, script: owner.script }
}

export type AllowPluginResult = RunnerPluginWrite | 'denied' | 'cancelled'

/**
 * The user's press that allows a plugin on the server: one warning names the permissions this browser grants this exact
 * script, and only those still granted after the answer are stored. For a plugin that answers a model (`needsProvider`, or a
 * provider it registered on this page) the provider permission is asked first when it is not held, since no run could use the
 * plugin without it; a "no" stores nothing.
 */
export async function allowPluginOnServer(plugin: { name: string, displayName?: string, script: string, needsProvider?: boolean }): Promise<AllowPluginResult> {
    if(isRunnerPage()){
        return 'refused'
    }
    try {
        const scriptHash = await hasher(new TextEncoder().encode(plugin.script))
        const answersModel = plugin.needsProvider || [...providerOwners.values()].some((owner) => owner.script === plugin.script)
        if(answersModel && !(await heldPluginPermissions(plugin.name, scriptHash)).includes('provider')){
            // The press is the user's own, so an earlier "no" of this session is asked again instead of repeated silently.
            permissionSessionCache.forgetDenial(scriptHash, 'provider')
            if(!await getPluginPermission(plugin.name, scriptHash, 'provider')){
                return 'denied'
            }
        }
        const shown = await heldPluginPermissions(plugin.name, scriptHash)
        const shownEdits = mayEditGuardedRequests(scriptHash)
        const labels = language.scheduledRuns.pluginPermissions
        const named: string[] = shown.map((permission) => labels[permission])
        if(shownEdits){
            named.push(labels.edits)
        }
        if(!await alertConfirm(language.scheduledRuns.pluginConfirm(plugin.displayName || plugin.name, named.join(', ')))){
            return 'cancelled'
        }
        const held = await heldPluginPermissions(plugin.name, scriptHash)
        return await allowRunnerPlugin(scriptHash, {
            name: plugin.name,
            permissions: held.filter((permission) => shown.includes(permission)),
            edits: shownEdits && mayEditGuardedRequests(scriptHash),
        })
    } catch (error) {
        console.error(`Server plugins: Could not allow ${plugin.name}:`, error)
        return 'failed'
    }
}

const urlBlacklist = [
    'risuai.xyz',
    'risuai.net',
    'sionyw.com',
]

const assertPluginUrlAllowed = (url: string) => {
    if(typeof url !== 'string'){
        throw new Error('Invalid URL');
    }
    const hostnames: string[] = [];
    for(const base of [undefined, location.href]){
        try {
            hostnames.push(new URL(url, base).hostname.toLowerCase().replace(/\.+$/, ''));
        } catch {}
    }
    if(hostnames.length === 0){
        throw new Error('Invalid URL');
    }
    for(const blocked of urlBlacklist){
        if(hostnames.some((hostname) => hostname === blocked || hostname.endsWith('.' + blocked))){
            throw new Error(`Requests to ${blocked} are blocked for security reasons.`);
        }
    }
}

const authorizationHeaders = [
    'x-api-key',
    'authorization',
    'proxy-authorization',
]

/**
 * Warns and throws, writing nothing, when `chat` has a shape the save codec
 * refuses (`chatShapeProblem`). It runs before anything is read into or written to
 * the slot, and before an archived target is restored; the text names the index
 * path, never the content.
 */
function refuseMalformedChat(chat: unknown, chatIndex: number, pluginName: string | undefined, callCharacterIndex: number): void {
    const problem = chatShapeProblem(chat, `characters[${callCharacterIndex}].chats[${chatIndex}]`)
    if(problem === null){
        return
    }
    const prefix = pluginName ? `Plugin "${pluginName}": ` : ''
    const text = `${prefix}setChatToIndex(${callCharacterIndex}, ${chatIndex}) was refused and wrote nothing. ${problem}`
    console.warn(text)
    throw new Error(text)
}

/**
 * Extracted from the V3 plugin API object below for testability (Report 17
 * Stage 1 §3.3): a write to a non-selected character's chat is an in-place
 * write invisible to both the selected-character tracker and the identity
 * tracker (element/whole-array replacement only), so it does not persist
 * unless marked explicitly. Marks the target character for save after the
 * write. A write that would give a present chat id to a second slot of the
 * same character is refused before anything is read into or written to the
 * slot (`chatSlotIdHolderElsewhere`): it warns and throws, and the refused
 * call writes nothing. `callCharacterIndex` is the index the plugin passed,
 * which the refusal text names (`characterIndex` can differ after an
 * archived character is restored).
 */
export function setChatToIndexImpl(characterIndex: number, chatIndex: number, chat: any, pluginName?: string, callCharacterIndex: number = characterIndex): void {
    const db = DBState.db
    const charIds = Object.keys(db.characters);
    const charId = charIds[characterIndex];
    if(charId){
        const chats = db.characters[charId].chats;
        if(chats && chats[chatIndex]){
            refuseMalformedChat(chat, chatIndex, pluginName, callCharacterIndex)
            const holder = chatSlotIdHolderElsewhere(chats, chatIndex, chat?.id, chats[chatIndex]?.id)
            if(holder !== -1){
                const prefix = pluginName ? `Plugin "${pluginName}": ` : ''
                const text = `${prefix}setChatToIndex(${callCharacterIndex}, ${chatIndex}) was refused and wrote nothing. `
                    + `The chat passed has id "${chat.id}", which chat ${holder} of this character already holds, `
                    + `so writing it into chat ${chatIndex} would give two chats the same id. `
                    + `To reorder chats, write the whole character with setCharacterToIndex or setCharacter.`
                console.warn(text)
                throw new Error(text)
            }
            const replaced = chats[chatIndex]
            // Read before the assignment: the live alternatives are the only copy.
            const liveAlt = captureChatAlt(replaced)
            fillMissingChatSlotId(chat)
            keepCapturedChatAlt(liveAlt, chat)
            DBState.db.characters[charId].chats[chatIndex] = chat
            clearSupaMemoryIfEmpty(DBState.db.characters[charId].chats[chatIndex])
            markCharacterForSave(DBState.db.characters[charId]?.chaId)
        }
    }
}

/**
 * The full character in an archived character's unit, as an independent copy;
 * rejects with the message the user was also shown when the unit cannot be
 * used.
 */
async function readArchivedCopyOrThrow(stub: Parameters<typeof readArchivedCharacter>[0]) {
    const copy = await readArchivedCharacter(stub)
    if(copy.status === 'failed'){
        throw new Error(copy.message)
    }
    return copy.character
}

/**
 * `setChatToIndexImpl` on the archived character holding `chaId`, once it is restored.
 * A refused write leaves the character restored and its chats unchanged.
 */
async function setChatOfArchivedCharacter(chaId: string, chatIndex: number, chat: any, pluginName: string, callCharacterIndex: number): Promise<void> {
    const ready = await restoreArchivedForWrite(chaId)
    if(ready.status === 'failed'){
        throw new Error(ready.message)
    }
    if(ready.status === 'gone'){
        throw new Error('The character is not in the character list.')
    }
    setChatToIndexImpl(ready.index, chatIndex, chat, pluginName, callCharacterIndex)
}

/** Measurement only: how many chats of the live characters hold `alt`, and how many alternative records they hold. Read after the copy, so the copy never reads `alt`. */
function noteAltVolume(rec: PluginRecordBuilder, characters: readonly { chats?: readonly { alt?: readonly unknown[] }[] }[]): void {
    try {
        let altChats = 0
        let altRecords = 0
        for(const character of characters){
            for(const chat of character?.chats ?? []){
                if(chat !== null && typeof chat === 'object' && Array.isArray(chat.alt)){
                    altChats++
                    altRecords += chat.alt.length
                }
            }
        }
        rec.set('altChats', altChats)
        rec.set('altRecords', altRecords)
    } catch {
        // A measurement failure never reaches the caller.
    }
}

function snapshotChat(chats: Chat[] | undefined, chatIndex: number) {
    if(chats && chats[chatIndex]){
        return markPrivateCopy(withoutAltChat($state.snapshot(chats[chatIndex])));
    }
    return null;
}

/**
 * The chat a plugin call that reads the open chat has to wait for: the selected character's current chat when it
 * references a module that is still a stub. The call continues only in the chat this names, so it keeps the origin and
 * the hint the wait itself resolves by.
 */
interface WaitTarget {
    origin: Origin
    hint: OriginHint
    key: string
}

function waitTarget(): WaitTarget | null {
    if(!hasModuleStubs()){
        return null
    }
    const character = getCurrentCharacter()
    const chat = getCurrentChat()
    if(!character || !chat || character.type === 'group' || !character.chaId || !chat.id){
        return null
    }
    if(unloadedModulesOf().length === 0){
        return null
    }
    const origin = originOf(character, chat)
    if(!origin){
        return null
    }
    return { origin, hint: { owner: character, chat }, key: `${character.chaId}/${chat.id}` }
}

/** The selected character and current chat are the owner and chat the call's own origin resolves to now. */
function sameChat(target: WaitTarget): boolean {
    const context = resolveOriginWithHint(target.origin, target.hint)
    return context !== null && context.owner === getCurrentCharacter() && context.chat === getCurrentChat()
}

// Host concurrency limits of one plugin instance (MC-9952): extra calls queue
// first in, first out, with no length limit and no time-out for a waiting call.
// A call that keeps its slot longer than HOST_SLOT_HANDOFF_MS passes the slot to
// the oldest waiter without being stopped (MC-9980); its own release is then a no-op.
const READ_IMAGE_LIMIT = 6
const SAVE_ASSET_LIMIT = 4
const HOST_SLOT_HANDOFF_MS = 60_000

type HostLimiter = {
    // Resolves to the release function of the call: a no-op for a call that
    // bypassed the cap, was handed on, or already released.
    acquire: () => Promise<() => void>
    // From now on every call, queued or new, runs uncounted (MC-9957).
    lift: () => void
}

const noHostSlotRelease = () => {}

const makeHostLimiter = (limit: number): HostLimiter => {
    let running = 0
    let lifted = false
    const waiters: ((release: () => void) => void)[] = []
    const timers = new Set<ReturnType<typeof setTimeout>>()

    // Gives a counted slot to the oldest waiter, or frees it when nobody waits.
    const passSlot = () => {
        const next = waiters.shift()
        if(next){
            next(grant())
            return
        }
        running--
    }

    // `running` already includes the slot being granted.
    function grant(): () => void {
        let held = true
        const timer = setTimeout(handOn, HOST_SLOT_HANDOFF_MS)
        timers.add(timer)
        function handOn(){
            timers.delete(timer)
            if(held){
                held = false
                passSlot()
            }
        }
        return () => {
            if(held){
                held = false
                clearTimeout(timer)
                timers.delete(timer)
                passSlot()
            }
        }
    }

    return {
        acquire: () => {
            if(lifted){
                return Promise.resolve(noHostSlotRelease)
            }
            if(running < limit){
                running++
                return Promise.resolve(grant())
            }
            return new Promise<() => void>((resolve) => { waiters.push(resolve) })
        },
        lift: () => {
            lifted = true
            for(const timer of timers){
                clearTimeout(timer)
            }
            timers.clear()
            for(const resolve of waiters.splice(0)){
                resolve(noHostSlotRelease)
            }
        },
    }
}

// Exported (only) so CHORE-07 stage 7c-1's `sendChat` cold-chat guard can be
// driven directly in tests without going through the iframe/SandboxHost
// bridge -- see `src/ts/process/tests/pluginSendChatColdGuard.svelte.test.ts`.
export const makeRisuaiAPIV3 = (iframe:HTMLIFrameElement,plugin:RisuPlugin) => {

    const oldApis = getV2PluginAPIs();
    // Once this plugin instance's unload has begun, its API object adds no
    // replacer, chat listener, body interceptor or provider: a registration made after a
    // permission prompt that outlived the instance would never be removed, and
    // its host wrapper would never settle. A reloaded instance of the same name
    // gets its own API object and its own flag.
    let pluginUnloaded = false
    const unloadScope = getUnloadScope(plugin.name)
    addPluginUnloadCallback(unloadScope, () => { pluginUnloaded = true })
    // Per-instance host caps; a reloaded instance gets fresh limiters.
    const readImageLimiter = makeHostLimiter(READ_IMAGE_LIMIT)
    const saveAssetLimiter = makeHostLimiter(SAVE_ASSET_LIMIT)
    addPluginUnloadCallback(unloadScope, () => {
        readImageLimiter.lift()
        saveAssetLimiter.lift()
    })
    // The V2 call runs inside the async body so a synchronous throw also releases the slot.
    const withHostSlot = async <T>(limiter: HostLimiter, run: () => T | Promise<T>): Promise<T> => {
        const release = (pluginUnloaded || unloadScope.closed) ? noHostSlotRelease : await limiter.acquire()
        try{
            return await run()
        }
        finally{
            release()
        }
    }
    // Fork-specific: unlike the V2 `setChar`, which ignores an archived-character
    // placeholder that may not replace the selected character, the V3 call
    // rejects.
    const setSelectedCharacter = (char:any, pluginName:string) => {
        const refusal = incomingCharacterRefusal(char, pluginName)
        if(refusal){
            throw new Error(refusal)
        }
        oldApis.setChar(char, pluginName)
    }
    // Fork-specific: the deprecated `getArg`/`setArg` take `Name::key`; a V3
    // plugin may address only its own name.
    const requireOwnArgument = (arg:string, replacement:string) => {
        const separator = typeof arg === 'string' ? arg.indexOf('::') : -1
        if(separator < 0 || arg.slice(0, separator) !== plugin.name){
            throw new Error(`A plugin can read or change only its own arguments; use ${replacement}('key') for "${plugin.name}".`)
        }
    }
    const getPluginScriptHash = createPluginScriptHashGetter(plugin.script, hasher)
    const getPermission = async (permissionDesc: PluginPermission) => {
        return getPluginPermission(plugin.name, await getPluginScriptHash(), permissionDesc)
    }
    // Database getters need 'db'; setters need 'db' and then 'dbWrite'.
    // A denied getter resolves null; a denied setter rejects without writing.
    // Live state and archived targets are read or restored only after both setter checks.
    const requireDatabasePermission = async (apiName:string) => {
        if(!await getPermission('db')){
            throw new Error(`${apiName} needs the 'db' permission, which was not granted.`)
        }
    }
    const requireDatabaseWritePermission = async (apiName:string) => {
        await requireDatabasePermission(apiName)
        if(!await getPermission('dbWrite')){
            throw new Error(`${apiName} needs the 'dbWrite' permission, which was not granted.`)
        }
    }
    // A result of `getDatabase` that dropped fields names those keys in its tag. Writing such a key back would replace
    // the whole value with the partial one, so the tagged keys and the tag are left out and the rest is written.
    const withoutFieldFilteredKeys = (newDb:any, apiName:string) => {
        const { db, dropped } = dropFieldFilteredKeys(newDb)
        for(const key of dropped){
            console.warn(`Plugin "${plugin.name}" attempted to write field-filtered "${key}" using ${apiName}. The change was ignored. Use patchDatabase for partial updates.`)
        }
        return db
    }
    const getGatedChar = async () => {
        if(!await getPermission('db')){
            return null
        }
        const current = oldApis.getChar()
        return current ? markPrivateCopy(withoutAlt(current)) : current
    }
    const setGatedChar = async (char:any) => {
        await requireDatabaseWritePermission('setChar')
        // First, so a light entry never reaches the placeholder restore below.
        if(isLightEntry(char)){
            throw new Error(LIGHT_ENTRY_SINGLE_MESSAGE)
        }
        // Before the restore: a character the save codec refuses leaves an archived target as it was,
        // unless the selected slot already holds that id with the same refused shape.
        const selected = DBState.db.characters[get(selectedCharID)]
        const chatsProblem = isCharacterEntry(char) ? replacementChatsProblem(char, selected, 'character') : null
        if(chatsProblem !== null){
            throw new Error(chatsProblem)
        }
        // A full character over the selected archived-character placeholder restores it first.
        if(overwritesPlaceholder(selected, char)){
            const problem = await restoreArchivedTargets([char.chaId])
            if(problem !== null){
                throw new Error(problem)
            }
        }
        setSelectedCharacter(char, plugin.name)
    }
    return {

        //Old APIs from v2.1
        risuFetch: (url, options) => {
            console.error(`[DEPRECATION WARNING] risuFetch is deprecated and will be removed in future versions. Please use nativeFetch instead.`)
            assertPluginUrlAllowed(url);

            //scan headers
            const headers = options?.headers || {};
            for(const headerName in headers){
                if(authorizationHeaders.includes(headerName.toLowerCase())){
                    console.warn(`Request contains potentially sensitive header '${headerName}'. handling of such headers may be changed to only work with nativeFetch.`);
                }
            }
            return untrustedGlobalFetch(url, options);
        },
        nativeFetch: (url, options) => {
            assertPluginUrlAllowed(url);

            //scan headers
            const headers = options?.headers || {};
            for(const headerName in headers){
                if(authorizationHeaders.includes(headerName.toLowerCase())){
                    console.warn(`Request contains potentially sensitive header '${headerName}'. handling of such headers may be changed to use server-side approch with write-only api access in the future for better security.`);
                }
            }
            return untrustedNativeFetch(url, options);
        },
        getChar: getGatedChar,
        setChar: setGatedChar,
        addProvider: (name: string, func: (arg: PluginV2ProviderArgument, abortSignal?: AbortSignal) => Promise<PluginV2ProviderResult>, options?: PluginV3ProviderOptions) => {
            if(pluginUnloaded || unloadScope.closed){
                return;
            }
            console.warn(`[WARN] addProvider is a powerful API that can potentially be unsafe if used incorrectly. addProvider's functionality might be limited or changed in future updates to ensure security. please use other APIs if possible.`);
            let provs = get(customProviderStore)
            provs.push(name)
            const wrapper: typeof func = (arg, abortSignal) => {
                return runWithPluginPermission(
                    () => getPermission('provider'),
                    async () => {
                        //mode is overridden to v3, due to vulnerabilities using mode.
                        //Alternative to mode will be added in future
                        arg.mode = 'v3'
                        return func(arg, abortSignal);
                    },
                    {
                        success: false,
                        content: language.providerPermissionDenied,
                    },
                )
            }
            // A request waiting on a stopped provider fails here without retrying this model.
            answerWhenStopped(func, () => ({
                success: false,
                content: language.pluginsPage.stoppedReply,
                noRetry: true,
            }))
            const ownOptions = options ?? {}
            pluginV2.providers.set(name, wrapper)
            pluginV2.providerOptions.set(name, ownOptions)
            const registered = { name: plugin.name, script: plugin.script, provider: wrapper }
            providerOwners.set(name, registered)
            customProviderStore.set(provs)

            const modelData:LLMModel = {
                id: `pluginmodel:::${name}`,
                name: options?.model?.name ?? name,
                shortName: options?.model?.shortName ?? name,
                fullName: options?.model?.fullName ?? name,
                internalID: options?.model?.internalID ?? `pluginmodel:::${name}`,
                provider: LLMProvider.AsIs,
                format: LLMFormat.Plugin,
                flags: options?.model?.flags ?? [LLMFlags.hasFullSystemPrompt],
                parameters: options?.model?.parameters ?? ['temperature', 'top_p', 'frequency_penalty', 'presence_penalty', 'repetition_penalty', 'min_p', 'top_a', 'top_k', 'thinking_tokens'],
                tokenizer:options?.model?.tokenizer ??  LLMTokenizer.Unknown
            }
            customV3ProviderMetaStore.push(modelData);

            // Undo only this call's own entries: a later registration of the same
            // name by another instance stays, and each entry is checked by identity
            // independently because the map may already have been cleared.
            addPluginUnloadCallback(unloadScope,() => {
                if(providerOwners.get(name) === registered){
                    providerOwners.delete(name);
                }
                if(pluginV2.providers.get(name) === wrapper){
                    pluginV2.providers.delete(name);
                }
                if(pluginV2.providerOptions.get(name) === ownOptions){
                    pluginV2.providerOptions.delete(name);
                }
                const names = get(customProviderStore);
                const nameIndex = names.indexOf(name);
                if(nameIndex !== -1){
                    customProviderStore.set(names.filter((_, index) => index !== nameIndex));
                }
                const metaIndex = customV3ProviderMetaStore.indexOf(modelData);
                if(metaIndex !== -1){
                    customV3ProviderMetaStore.splice(metaIndex, 1);
                }
            });
        },
        addTTSPreprocessor: async (
            func: TTSHookFn<BeforeTTSContext, BeforeTTSResult>,
        ) => {
            registerTTSPreprocessor(func);
            addPluginUnloadCallback(unloadScope,() => unregisterTTSPreprocessor(func));
        },
        addTTSPostprocessor: async (
            func: TTSHookFn<AfterTTSContext, AfterTTSResult>,
        ) => {
            registerTTSPostprocessor(func);
            addPluginUnloadCallback(unloadScope,() => unregisterTTSPostprocessor(func));
        },
        addRisuScriptHandler: (...args: Parameters<typeof oldApis.addRisuScriptHandler>) => {
            // Registering first keeps an unknown mode a plain throw with no callback.
            oldApis.addRisuScriptHandler(...args);
            addPluginUnloadCallback(unloadScope,() => oldApis.removeRisuScriptHandler(...args));
        },
        removeRisuScriptHandler: oldApis.removeRisuScriptHandler,
        addRisuReplacer: async (name:string,func:Function) => {
            //permission check for replacer
            const conf = await getPermission('replacer');
            if(!conf || pluginUnloaded){
                return;
            }
            // A stopped replacer leaves the request as it received it.
            answerWhenStopped(func, (args) => args[0]);
            oldApis.addRisuReplacer(name, func as any);
            addPluginUnloadCallback(unloadScope,() => oldApis.removeRisuReplacer(name, func as any));
        },
        removeRisuReplacer: oldApis.removeRisuReplacer,
        addRisuChatListener: async (mode:'output', func:Function) => {
            //permission check, lets use same as replacer
            const conf = await getPermission('replacer');
            if(!conf || pluginUnloaded){
                return;
            }
            oldApis.addRisuChatListener(mode, func as any);
            addPluginUnloadCallback(unloadScope,() => oldApis.removeRisuChatListener(mode, func as any));
        },
        removeRisuChatListener: oldApis.removeRisuChatListener,
        // Fork-specific: both setters resolve how many light character entries were kept and left out
        // (zeros when the write held none). Upstream resolves undefined.
        setDatabaseLite: async (newDb:any): Promise<LightWriteCounts> => {
            await requireDatabaseWritePermission('setDatabaseLite')
            const counts: LightWriteCounts = { lightKept: 0, lightLeftOut: 0 }
            await oldApis.setDatabaseLite(withoutFieldFilteredKeys(newDb, 'setDatabaseLite'), plugin.name, counts)
            return counts
        },
        setDatabase: async (newDb:any): Promise<LightWriteCounts> => {
            await requireDatabaseWritePermission('setDatabase')
            const counts: LightWriteCounts = { lightKept: 0, lightLeftOut: 0 }
            await oldApis.setDatabase(withoutFieldFilteredKeys(newDb, 'setDatabase'), plugin.name, counts)
            return counts
        },
        // Fork-specific: the character list as light entries (no chats, lorebook, assets or messages), read from
        // top-level fields only. Write them back through setDatabase; each is swapped for its live character.
        getLightCharacters: async () => {
            if(!await getPermission('db')){
                return null
            }
            return lightCharacterEntries(DBState.db.characters)
        },
        loadPlugins: oldApis.loadPlugins,
        readImage: (...args: Parameters<typeof oldApis.readImage>) => withHostSlot(readImageLimiter, () => oldApis.readImage(...args)),
        readInlay: async (id: string) => {
            const conf = await getPermission('inlay');
            if(!conf){
                return null;
            }
            const read = await getInlayAssetCapped(id);
            if(read === null){
                return null;
            }
            if(read.status === 'too-large'){
                console.warn(`Plugin "${plugin.name}" read of inlay ${id} returned null: its ${read.summary.type} of ${read.summary.size} bytes is over the size limit.`);
                return null;
            }
            return read.asset;
        },
        saveAsset: (...args: Parameters<typeof oldApis.saveAsset>) => withHostSlot(saveAssetLimiter, () => oldApis.saveAsset(...args)),
        //Same functionality, but new implementation
        getDatabase: async (includeOnly:string[]|'all' = 'all', options?:DbFieldFilter) => {
            // A malformed filter throws before any prompt, so the plugin author sees it.
            assertDbFieldFilter(options, allowedDbKeys)
            const rec = MEASURE ? startPluginRecord('read') : null
            const conf = await getPermission('db');
            rec?.lap('permissionMs')
            if(!conf){
                rec?.finish()
                return null;
            }
            // A plugin only ever receives full modules: the bodies of the live stubs are read first, without installing
            // them, and the copy below is one synchronous step that is the live state at that moment.
            const wantsModules = includeOnly === 'all' || includeOnly.includes('modules')
            const bodies = wantsModules && hasModuleStubs() ? await readStubBodies() : null
            if(wantsModules){
                rec?.lap('materialiseModulesMs')
            }
            try{
                const db = DBState.db
                let liteDB = {}
                const fieldFilteredKeys: string[] = []
                for(const key of allowedDbKeys){
                    if(includeOnly !== 'all' && !includeOnly.includes(key)){
                        continue;
                    }
                    // The field filter is applied to the live value before the copy, so a dropped field is never read,
                    // the alternatives of a chat included. The stub bodies are already full modules, so those are
                    // filtered after their copy. The chats of the character list are copied without their
                    // alternatives; the live ones stay.
                    const moduleCopy = key === 'modules' && bodies !== null ? modulesCopyAt(db.modules, bodies) : null
                    const stubBodiesCopied = moduleCopy !== null
                    const projected = projectDbValue(key, stubBodiesCopied ? moduleCopy : (db as any)[key], options)
                    if(projected.filtered){
                        fieldFilteredKeys.push(key)
                    }
                    (liteDB as any)[key] = key === 'characters'
                        ? copyCharactersWithoutAlt(projected.value)
                        : stubBodiesCopied
                            ? projected.value
                            : $state.snapshot(projected.value);
                    rec?.lap('snapshotMs', key)
                }
                if(fieldFilteredKeys.length > 0){
                    (liteDB as any)[FIELD_FILTERED_KEYS_TAG] = fieldFilteredKeys
                }
                // The chats of the copy lose their alternatives; the live ones stay.
                const copiedCharacters = (liteDB as { characters?: unknown }).characters
                if(Array.isArray(copiedCharacters)){
                    if(rec !== null){
                        // The copy has no alternatives left to count, so the volume is read from the live list, after the copy.
                        noteAltVolume(rec, db.characters)
                        rec.restart()
                    }
                    withoutAltIn(copiedCharacters)
                    rec?.lap('withoutAltMs')
                }
                rec?.finish()
                // Persisted keys and module bodies, all copies: no stream, port or buffer to transfer.
                return markPlainResult(liteDB);
            }
            finally{
                bodies?.release()
            }
        },

        // Path patches (`replace` and `test`) applied together or not at all. The shape is checked before any prompt;
        // the write is one synchronous step in the plugin write queue, and every written character and settings key
        // is marked for save explicitly.
        patchDatabase: async (operations:unknown): Promise<boolean> => {
            assertDatabasePatchShape(operations, allowedDbKeys, patchStaticReadOnlyPaths)
            await requireDatabaseWritePermission('patchDatabase')
            return withWriteTurn(plugin.name, async () => {
                const db = DBState.db
                // An absent plugin storage normalises to an empty one, so creating it changes nothing that is saved.
                db.pluginCustomStorage ??= {}
                const { characterIds } = applyDatabasePatch(db, operations, {
                    allowedKeys: allowedDbKeys,
                    readOnlyPaths: [...patchStaticReadOnlyPaths, ...pluginStorageReadOnlyPaths(db)],
                    checkOperation: forkPatchRefusal,
                })
                // Whole-character marks: the patch may have written anywhere inside the character.
                for(const chaId of characterIds){
                    markCharacterForSave(chaId)
                }
                const settingKeys = new Set<string>()
                for(const operation of operations as DatabasePatchOperation[]){
                    if(operation.op === 'replace' && operation.path[0] !== 'characters'){
                        settingKeys.add(String(operation.path[0]))
                    }
                }
                for(const key of settingKeys){
                    markDbWrite({ kind: 'setting', key })
                }
                return true
            })
        },

        installPlugin: (plugins: RisuPlugin[]) => handlePluginInstallViaPlugin(plugins, plugin.name),

        // --- Color Scheme APIs ---
        changeColorScheme: (name: string) => {
            changeColorScheme(name)
        },
        setColorScheme: (scheme: ColorScheme) => {
            const requiredKeys = ['bgcolor','darkbg','borderc','selected','draculared','textcolor','textcolor2','darkBorderc','darkbutton','type'] as const
            for (const key of requiredKeys) {
                if (typeof (scheme as any)[key] !== 'string') {
                    throw new Error(`Invalid color scheme: missing or invalid '${key}'`)
                }
            }
            if (scheme.type !== 'light' && scheme.type !== 'dark') {
                throw new Error('Invalid color scheme type: must be "light" or "dark"')
            }
            const db = DBState.db
            db.colorSchemeName = 'custom'
            db.customColorScheme = scheme
            db.colorScheme = scheme
            updateColorScheme()
            updateTextThemeAndCSS()
        },
        getColorScheme: () => {
            const db = DBState.db
            return {
                name: db.colorSchemeName,
                scheme: safeStructuredClone(effectiveColorScheme(db))
            }
        },

        // --- Text Theme APIs ---
        changeTextTheme: (name: string) => {
            if (!['standard','highcontrast'].includes(name)) {
                throw new Error(`Invalid text theme: ${name}`)
            }
            const db = DBState.db
            db.textTheme = name
            updateTextThemeAndCSS()
        },
        setCustomTextTheme: (theme: {
            FontColorStandard: string,
            FontColorBold: string,
            FontColorItalic: string,
            FontColorItalicBold: string,
            FontColorQuote1: string,
            FontColorQuote2: string
        }) => {
            const requiredKeys = ['FontColorStandard','FontColorBold','FontColorItalic','FontColorItalicBold','FontColorQuote1','FontColorQuote2'] as const
            for (const key of requiredKeys) {
                if (typeof (theme as any)[key] !== 'string') {
                    throw new Error(`Invalid text theme: missing or invalid '${key}'`)
                }
            }
            const db = DBState.db
            db.textTheme = 'custom'
            db.customTextTheme = theme
            updateTextThemeAndCSS()
        },
        getTextTheme: () => {
            const db = DBState.db
            return {
                name: db.textTheme,
                customTheme: {
                    ...$state.snapshot(db.customTextTheme),
                    FontColorQuote1: paintedCustomQuote(db, 'FontColorQuote1'),
                    FontColorQuote2: paintedCustomQuote(db, 'FontColorQuote2'),
                }
            }
        },

        //Deprecated APIs from v2.1
        //Use getArgument / setArgument instead if possible
        getArg: (arg:string) => {
            requireOwnArgument(arg, 'getArgument')
            return oldApis.getArg(arg)
        },
        setArg: (arg:string, value:string|number) => {
            requireOwnArgument(arg, 'setArgument')
            oldApis.setArg(arg, value)
        },

        //New APIs for v3
        getArgument: async (key:string) => {
            const db = getDatabase()
            for (const p of db.plugins) {
                if (p.name === plugin.name) {
                    return p.realArg[key];
                }
            }
        },
        setArgument: async (key:string, value:string) => {
            const db = getDatabase();
            for (const p of db.plugins) {
                if (p.name === plugin.name) {
                    p.realArg[key] = value;
                }
            }
        },
        createInlay: async (data: Uint8Array | string, options?: { name?: string }) => {
            if(typeof data !== 'string' && !(data instanceof Uint8Array)){
                throw new Error('data must be a Uint8Array or an image data URI string')
            }
            const conf = await getPermission('inlay');
            if(!conf){
                return null;
            }
            return await createInlayFromData(data, options?.name)
        },
        getCharacterFromIndex: async (index:number) => {
            if(!await getPermission('db')){
                return null
            }
            const db = DBState.db
            const charIds = Object.keys(db.characters);
            const charId = charIds[index];
            if(charId){
                // Fork-specific: an archived character is read from its unit as
                // an independent copy, so the plugin gets its real data; the
                // placeholder stays in the list. `getDatabase` still returns
                // the placeholder.
                const stored = db.characters[charId]
                if(stored?.coldstorage){
                    return readArchivedCopyOrThrow(stored).then((copy) => withoutAlt(copy))
                }
                return markPrivateCopy(withoutAlt($state.snapshot(stored)));
            }
            return null;
        },
        setCharacterToIndex: async (index:number, char:any) => {
            await requireDatabaseWritePermission('setCharacterToIndex')
            // First, so a light entry never reaches the placeholder restore below.
            if(isLightEntry(char)){
                throw new Error(LIGHT_ENTRY_SINGLE_MESSAGE)
            }
            // Before the restore: a character the save codec refuses leaves an archived target as it was,
            // unless the slot already holds that id with the same refused shape.
            const slotBefore = DBState.db.characters[Object.keys(DBState.db.characters)[index]]
            const chatsProblem = isCharacterEntry(char) ? replacementChatsProblem(char, slotBefore, 'character') : null
            if(chatsProblem !== null){
                throw new Error(chatsProblem)
            }
            // A full character over an archived-character placeholder restores it first; the slot is read
            // again afterwards, because the list may have changed while the restore waited.
            if(overwritesPlaceholder(slotBefore, char)){
                const problem = await restoreArchivedTargets([char.chaId])
                if(problem !== null){
                    throw new Error(problem)
                }
            }
            const db = DBState.db
            const charIds = Object.keys(db.characters);
            const charId = charIds[index];
            if(charId){
                const refusal = incomingCharacterRefusal(char, plugin.name)
                if(refusal){
                    throw new Error(refusal)
                }
                const replaced = db.characters[charId]
                const problem = singleCharacterProblem(char, replaced)
                if(problem !== null){
                    throw new Error(problem)
                }
                // A target put back into storage while the restore waited refuses the write.
                if(overwritesPlaceholder(replaced, char)){
                    throw new Error(placeholderAgainMessage(char.chaId))
                }
                const wasIdless = !char?.chaId
                fillMissingCharacterInstallIds(char)
                warnIfCharacterChaIdDuplicated(db.characters, index, char?.chaId, replaced?.chaId, plugin.name)
                warnIfCharacterInstallDuplicatesChatIds(char?.chats, char?.chaId, db.characters, replaced?.chats, plugin.name)
                keepLiveAlt([replaced], [char])
                keepLiveRetained([replaced], [char], 'chaId')
                DBState.db.characters[charId] = char
                keepOrderPlaceOnSwap(DBState.db, replaced, char)
                noteIdlessCopyWrite(plugin.name, replaced, char, wasIdless)
                clearSupaMemoryIfEmptyIn([DBState.db.characters[charId]])
            }
        },
        getChatFromIndex: async (characterIndex:number, chatIndex:number) => {
            if(!await getPermission('db')){
                return null
            }
            const db = DBState.db
            const charIds = Object.keys(db.characters);
            const charId = charIds[characterIndex];
            if(charId){
                const stored = db.characters[charId]
                // Fork-specific: an archived character's chats come from its
                // unit, as for `getCharacterFromIndex`.
                if(stored?.coldstorage){
                    return readArchivedCopyOrThrow(stored).then((copy) => snapshotChat(copy.chats, chatIndex))
                }
                return snapshotChat(stored?.chats, chatIndex);
            }
            return null;
        },
        parseRisuChat: async (text:string, options?:{
            messageIndex?: number
            role?: string
            processRegex?: boolean
            runVar?: boolean
            rmVar?: boolean
            tokenizeAccurate?: boolean
            cbsConditions?: CbsConditions
        }) => {
            // The chat's modules are loaded first, and the parse runs only in the chat that was waited for.
            const target = waitTarget()
            if(target){
                await ensureCurrentModules({ alert: false })
                if(!sameChat(target)){
                    throw new Error('The chat changed while its modules were loading.')
                }
            }
            const db = DBState.db
            const char = db.characters[get(selectedCharID)];
            if(!char){
                throw new Error('No character selected');
            }
            const chat = char.chats?.[char.chatPage];
            if(!chat){
                throw new Error('No active chat found');
            }
            const chatID = options?.messageIndex ?? -1;
            if(!Number.isInteger(chatID) || chatID < -1 || chatID >= chat.message.length){
                throw new Error(`Invalid messageIndex: ${chatID}`);
            }
            const targetMessage = chatID >= 0 ? chat.message[chatID] : undefined;
            const role = options?.role;
            const cbsConditions:CbsConditions = {
                ...(role ? { chatRole: role } : {}),
                ...(options?.cbsConditions ?? {}),
            };
            const parsed = risuChatParser(text ?? '', {
                chara: char,
                chatID,
                role,
                runVar: options?.runVar,
                rmVar: options?.rmVar,
                tokenizeAccurate: options?.tokenizeAccurate,
                cbsConditions,
            });

            if(!options?.processRegex){
                return parsed;
            }

            // Bind origin, subject, and messageRef to the chat and message active when parsing started so awaited edit
            // handlers cannot redirect `@@inject`, `@@repeat_back`, module regex, or variable reads to another chat or shifted message.
            const origin = originOf(char, chat) ?? undefined;
            const subject = origin ? createSendSubject(origin, { owner: char, chat }) : undefined;
            const messageRef = targetMessage ? { index: chatID, message: targetMessage } : null;
            return (await processScriptFull(char, parsed, 'editprocess', chatID, cbsConditions, origin, subject, messageRef)).data;
        },
        setChatToIndex: async (characterIndex:number, chatIndex:number, chat:any) => {
            await requireDatabaseWritePermission('setChatToIndex')
            // Fork-specific: a write to an archived character restores it
            // first and lands on the restored character, found again by its
            // chaId because the list may change during the read. A failed
            // restore writes nothing and rejects. A write refused for a
            // duplicate chat id also rejects, and writes nothing.
            const db = DBState.db
            const target = db.characters[Object.keys(db.characters)[characterIndex]]
            if(target?.coldstorage){
                // Before the restore: a refused write leaves the archived character as it was.
                refuseMalformedChat(chat, chatIndex, plugin.name, characterIndex)
                return setChatOfArchivedCharacter(target.chaId, chatIndex, chat, plugin.name, characterIndex)
            }
            setChatToIndexImpl(characterIndex, chatIndex, chat, plugin.name)
        },
        getCurrentCharacterIndex: () => {
            return get(selectedCharID)
        },
        getCurrentChatIndex: () => {
            const db = DBState.db
            const charId = get(selectedCharID)
            return db.characters[charId].chatPage
        },
        getCurrentLorebookEntries: async () => {
            // Each chat is waited for once; a chat selected while waiting is waited for in turn, and the answer is the
            // lore of the chat selected when the waits end. A module that fails to load is left out without an alert.
            const waited = new Set<string>()
            for(let target = waitTarget(); target !== null && !waited.has(target.key); target = waitTarget()){
                waited.add(target.key)
                await ensureCurrentModules({ alert: false })
            }
            const charId = get(selectedCharID)
            const char = DBState.db.characters[charId]
            if(!char){
                return []
            }
            const page = char.chatPage
            const characterLore = char.globalLore ?? []
            const chatLore = char.chats?.[page]?.localLore ?? []
            const moduleLore = getModuleLorebooks()
            return $state.snapshot(characterLore.concat(chatLore).concat(moduleLore))
        },
        //New names for character APIs, to match API naming conventions
        getCharacter: getGatedChar,
        setCharacter: setGatedChar,

        showContainer: (
            //more types may be added in future
            type: 'fullscreen' = 'fullscreen'
        ) => {
            iframe.style.display = "block";
            markPluginPanelShown(iframe);

            switch(type) {
                case 'fullscreen': {
                    //move iframe to body if not already there
                    if(iframe.parentElement !== document.body) {
                        document.body.appendChild(iframe);
                    }

                    //Make iframe cover whole screen
                    iframe.style.position = "fixed";
                    iframe.style.top = "0";
                    iframe.style.left = "0";
                    iframe.style.width = "100%";
                    iframe.style.height = "100%";
                    iframe.style.border = "none";
                    iframe.style.zIndex = "1000";
                    break;
                }
                default: {
                    return
                }
            }
        },
        hideContainer: () => {
            iframe.style.display = "none";
            markPluginPanelHidden(iframe);
        },
        getRootDocument: async () => {
            const conf = await getPermission('mainDom');
            if(!conf){
                return null;
            }
            return new SafeDocument(document);
        },
        registerSetting: (
            name:string,
            callback: any,
            icon:string = '',
            iconType:'html'|'img'|'none' = 'none',
            id?:string
        ) => {
            if(iconType !== 'html' && iconType !== 'img' && iconType !== 'none'){
                throw new Error("iconType must be 'html', 'img' or 'none'");
            }
            if(typeof name !== 'string' || name.trim() === ''){
                throw new Error("name must be a non-empty string");
            }
            const menuId = id || v4()
            const menuDef:MenuDef = {
                id: menuId,
                name,
                icon,
                iconType,
                callback
            }
            const existingIndex = additionalSettingsMenu.findIndex(item => item.id === menuId)
            if(existingIndex !== -1){
                additionalSettingsMenu[existingIndex] = menuDef
                addPluginUnloadCallback(
                    unloadScope,
                    makeMenuUnloadCallback(menuId, additionalSettingsMenu)
                )
                return {id: menuId}
            }
            additionalSettingsMenu.push(menuDef)
            addPluginUnloadCallback(
                unloadScope,
                makeMenuUnloadCallback(menuId, additionalSettingsMenu)
            )
            return {id: menuId};
        },
        registerBodyIntercepter: async (callback: (body: any, type: string) => any) => {

            const scriptHash = await getPluginScriptHash()
            if(await getPermission('replacer') === false || pluginUnloaded){
                return null;
            }

            const id = v4();
            bodyIntercepterStore.push({
                id,
                scriptHash,
                callback
            })
            interceptorsChanged()
            addPluginUnloadCallback(unloadScope,() => {
                const index = bodyIntercepterStore.findIndex(item => item.id === id);
                if(index !== -1){
                    bodyIntercepterStore.splice(index, 1);
                    interceptorsChanged()
                }
            })
            return {id:id};
        },
        
        unregisterBodyIntercepter: (id: string) => {
            const index = bodyIntercepterStore.findIndex(item => item.id === id);
            if(index !== -1){
                bodyIntercepterStore.splice(index, 1);
                interceptorsChanged()
            }
        },
            
        registerButton: (
            arg: {
                name: string,
                icon: string,
                iconType: 'html'|'img'|'none',
                location?: 'action'|'chat'|'hamburger',
                id?: string
            },
            callback: () => void
        ) => {
            let { name, icon, iconType, location, id: providedId } = arg;
            location = location || 'action';
            if(iconType !== 'html' && iconType !== 'img' && iconType !== 'none'){
                throw new Error("iconType must be 'html', 'img' or 'none'");
            }
            if(typeof name !== 'string' || name.trim() === ''){
                throw new Error("name must be a non-empty string");
            }
            if(typeof icon !== 'string'){
                throw new Error("icon must be a string");
            }
            const id = providedId || v4()
            const menuDef:MenuDef = {
                name,
                icon,
                iconType,
                callback,
                id
            }

            const buttonStores = [additionalFloatingActionButtons, additionalHamburgerMenu, additionalChatMenu]
            for(const store of buttonStores){
                const existingIndex = store.findIndex(item => item.id === id)
                if(existingIndex !== -1){
                    store[existingIndex] = menuDef
                    addPluginUnloadCallback(
                        unloadScope,
                        makeMenuUnloadCallback(id, store)
                    )
                    return {id}
                }
            }

            switch(location){
                case 'action':{
                    additionalFloatingActionButtons.push(menuDef)
                    addPluginUnloadCallback(
                        unloadScope,
                        makeMenuUnloadCallback(menuDef.id, additionalFloatingActionButtons)
                    )
                    break
                }
                case 'hamburger':{
                    additionalHamburgerMenu.push(menuDef)
                    addPluginUnloadCallback(
                        unloadScope,
                        makeMenuUnloadCallback(menuDef.id, additionalHamburgerMenu)
                    )
                    break
                }
                case 'chat':{
                    additionalChatMenu.push(menuDef)
                    addPluginUnloadCallback(
                        unloadScope,
                        makeMenuUnloadCallback(menuDef.id, additionalChatMenu)
                    )
                    break
                }
                default:{
                    throw new Error("Invalid location for button")
                }
            }
            return {id};
        },
        setChatPanel: (
            content: string | null,
            options: {
                id?: string,
                className?: string,
            } = {}
        ) => {
            const id = options.id || `${plugin.name}:default`;

            if(content === null || content === ''){
                removeChatPanel(id);
                return {id};
            }

            if(typeof content !== 'string'){
                throw new Error("content must be a string or null");
            }

            // A <style> element in a panel restyles the whole app, so the panel
            // is stored without it at once and gets it back only if the plugin
            // holds the mainDom permission.
            const full = DOMPurify.sanitize(content);
            const stripped = DOMPurify.sanitize(content, {FORBID_TAGS: ['style']});
            const hasStyle = stripped !== full;

            const panel = {
                id,
                pluginName: plugin.name,
                html: stripped,
                className: typeof options.className === 'string'
                    ? DOMPurify.sanitize(options.className, {ALLOWED_TAGS: [], ALLOWED_ATTR: []})
                    : undefined,
            }

            const seq = bumpChatPanelSeq(id);
            const existingIndex = chatPanelStore.findIndex(item => item.id === id);
            if(existingIndex !== -1){
                chatPanelStore[existingIndex] = panel;
            }
            else{
                chatPanelStore.push(panel);
            }
            addPluginUnloadCallback(unloadScope,() => removePluginChatPanels(plugin.name));

            if(hasStyle){
                void (async () => {
                    if(await getPermission('mainDom') && chatPanelSeq.get(id) === seq){
                        const index = chatPanelStore.findIndex(item => item.id === id);
                        if(index !== -1){
                            chatPanelStore[index] = {...chatPanelStore[index], html: full};
                        }
                    }
                })().catch((error) => {
                    console.error(`Error upgrading chat panel ${id} for plugin ${plugin.name}:`, error);
                });
            }
            return {id};
        },
        registerMCP: async (
            arg: Parameters<typeof registerMCPModule>[0],
            getToolList: Parameters<typeof registerMCPModule>[1],
            callTool: Parameters<typeof registerMCPModule>[2],
        ) => {
            // The registration is synchronous inside the call, so the cleanup
            // is queued in the same step with no window for an unload between.
            // The client calls back into this plugin's iframe, so it is removed
            // when the instance unloads; a client another registration has
            // since replaced under the same identifier stays.
            answerWhenStopped(getToolList, () => []);
            answerWhenStopped(callTool, () => [{
                type: 'text',
                text: 'The plugin that provides this tool was stopped before it returned a result. The tool may or may not have run.',
            }]);
            const registration = registerMCPModule(arg, getToolList, callTool);
            const client = registeredCustomPluginMCPs.get(arg.identifier);
            addPluginUnloadCallback(unloadScope,() => {
                if (registeredCustomPluginMCPs.get(arg.identifier) === client) {
                    return unregisterMCPModule(arg.identifier);
                }
            });
            await registration;
        },
        unregisterMCP: unregisterMCPModule,
        unregisterUIPart: (id: string) => {
            const removeFromMenuStore = (menuStore: MenuDef[]) => {
                const index = menuStore.findIndex(item => item.id === id);
                if(index !== -1){
                    menuStore.splice(index, 1);
                }
            }

            removeFromMenuStore(additionalSettingsMenu);
            removeFromMenuStore(additionalFloatingActionButtons);
            removeFromMenuStore(additionalHamburgerMenu);
            removeFromMenuStore(additionalChatMenu);
            removeChatPanel(id);
        },
        log: (message:string) => {
            console.log(`[RisuTanium Plugin: ${plugin.name}] ${message}`);
        },
        createMutationObserver(callback: SafeMutationCallback): SafeMutationObserver {
            const observer = new SafeMutationObserver(callback)
            addPluginUnloadCallback(unloadScope,() => {
                observer.disconnect()
            })
            return observer
        },
        onUnload: (callback: () => void) => {
            addPluginUnloadCallback(unloadScope,callback);
        },
        getFetchLogs: async () => {
            const unsafeFetchLog = getFetchLogs()
            const conf = await getPermission('fetchLogs');
            if(!conf){
                return null;
            }
            if (unsafeFetchLog.length === 0) {
                return []
            }
            // Entries are redacted when captured; the plugin never receives one that was not.
            const redact = fetchLogRedactor()
            return unsafeFetchLog.map(log => {

                const url = new URL(redact('url', log.url));
                return {
                    url: url.origin + url.pathname,
                    body: redact('body', log.body),
                    status: log.status,
                    response: redact('response', log.response),
                }
            })
        },

        alert: (msg:string) => {
            return alertNormal(msg)
        },
        alertConfirm: (msg:string) => {
            return alertConfirm(msg)
        },
        alertError: (msg:string) => {
            return alertError(msg)
        },
        getRuntimeInfo: () => {
            return {
                apiVersion: "3.0",
                platform: 
                    isNodeServer ? 'node' :
                    isTauri ? 'tauri' :
                    'web',
                saveMethod:
                    isTauri ? 'tauri' :
                    'local',
            }
        },
        getLocalPluginStorage: () => {
            return new SafeLocalPluginStorage()
        },
        checkCharOrder: checkCharOrder,
        requestPluginPermission: (permission:string) => isPluginPermission(permission)
            ? getPermission(permission)
            : Promise.resolve(false),
        //Internal use APIs
        _getOldKeys: () => {
            return Object.keys(oldApis)
        },
        _getPropertiesForInitialization: () => {
            const v = {
                apiVersion: "3.0",
                apiVersionCompatibleWith: ["3.0"],
            } as any;

            v.list = Object.keys(v);
            
            return v;
        },
        //pluginStorage is coldstorage-backed for v3: values live in cold storage,
        //db.pluginCustomStorage._coldplugin only keeps the key -> coldstorage id map.
        //On a store2 page (a residency is registered) the values live in
        //db.pluginCustomStorage[<id>] instead and no legacy cold unit is read or written.
        //
        //CHORE-07 stage 7c-1 (plan §5.2 item 2): both getItem and setItem can
        //now reject on a storage failure -- this is specific to this fork,
        //see the doc notes on PluginStorage.getItem/setItem in risuai.d.ts.
        //The actual logic lives in the dependency-injected
        //`readPluginStorageValue`/`writePluginStorageValue` (pluginColdStorage.ts)
        //so it can be unit-tested without mocking this module's whole
        //dependency graph -- these two are thin wrappers over the real
        //`getDatabase`/`readColdStorageItem`/`setColdStorageItem`/`v4`.
        _getPluginStorage: async (key: string) => {
            return await readPluginStorageValue(getDatabase(), key, getResidency() !== null ? readPluginUnitFromDb(getDatabase) : readColdStorageItem)
        },
        _setPluginStorage: async (key: string, value: any) => {
            const store2 = getResidency() !== null
            await writePluginStorageValue(getDatabase(), getDatabase, key, value, store2 ? writePluginUnitToDb(getDatabase) : setColdStorageItem, v4, store2)
        },
        _removePluginStorage: async (key: string) => {
            removePluginStorageValue(getDatabase(), key, getResidency() !== null)
        },
        _clearPluginStorage: async () => {
            clearPluginStorageValues(getDatabase(), getResidency() !== null)
        },
        _keyPluginStorage: async (index: number) => {
            const db = getDatabase()
            const keys = Object.keys(db.pluginCustomStorage?._coldplugin ?? {})
            return keys[index] ?? null
        },
        _keysPluginStorage: async () => {
            const db = getDatabase()
            return Object.keys(db.pluginCustomStorage?._coldplugin ?? {})
        },
        _lengthPluginStorage: async () => {
            const db = getDatabase()
            return Object.keys(db.pluginCustomStorage?._coldplugin ?? {}).length
        },
        _getSafeLocalStorage: oldApis.safeLocalStorage.getItem,
        //the three writes pass the plugin store gate
        _setSafeLocalStorage: (key: string, value: string) => writePluginStore(() => oldApis.safeLocalStorage.setItem(key, value)),
        _removeSafeLocalStorage: (key: string) => writePluginStore(() => oldApis.safeLocalStorage.removeItem(key)),
        //bound calls: SafeLocalStorage.key/clear and the length getter use `this`
        _clearSafeLocalStorage: () => writePluginStore(() => oldApis.safeLocalStorage.clear()),
        _keySafeLocalStorage: (index: number) => oldApis.safeLocalStorage.key(index),
        _keysSafeLocalStorage: oldApis.safeLocalStorage.keys,
        _lengthSafeLocalStorage: () => oldApis.safeLocalStorage.length,
        searchTranslationCache: async (partialKey: string) => {
            return searchLLMCache(partialKey)
        },
        getTranslationCache: async (key: string) => {
            return getLLMCache(key)
        },
        _getAliases: () => {
            return {
                'pluginStorage':{
                    'getItem': '_getPluginStorage',
                    'setItem': '_setPluginStorage',
                    'removeItem': '_removePluginStorage',
                    'clear': '_clearPluginStorage',
                    'key': '_keyPluginStorage',
                    'keys': '_keysPluginStorage',
                    'length': '_lengthPluginStorage',
                },
                'safeLocalStorage':{
                    'getItem': '_getSafeLocalStorage',
                    'setItem': '_setSafeLocalStorage',
                    'removeItem': '_removeSafeLocalStorage',
                    'clear': '_clearSafeLocalStorage',
                    'key': '_keySafeLocalStorage',
                    'keys': '_keysSafeLocalStorage',
                    'length': '_lengthSafeLocalStorage',
                }
            }
        },
        runLLMModel: async (options: {
            mode: ModelModeExtended
            messages: OpenAIChat[]
            staticModel?: string
            allowPlugins?: boolean
            abortSignal?: AbortSignal
        }) => {
            const { requestChatDataMain } = peekRequestModule() ?? await loadRequestModule()
            return requestChatDataMain({
                formated: options.messages,
                bias: {},
                staticModel: options.staticModel,

                // Calls into plugin-provided models are blocked by default to
                // guard against accidental IPC loops between provider plugins.
                // Plugin authors who need to reach the user's plugin-supplied
                // main or auxiliary model (e.g. a TTS preprocessor that
                // rewrites text with the configured otherAx model) can opt in
                // explicitly with `allowPlugins: true`, accepting responsibility
                // for avoiding provider-to-provider call loops.
                blockPlugins: !options.allowPlugins,
                usagePurpose: 'plugin',
            }, options.mode, options.abortSignal ?? null)
        },
        ...createEmbeddingApi(() => getPermission('embedding'), () => new HypaProcesser()),
        sendChat: async (message: string) => {
            // CHORE-07 stage 7c-1: refuse before the permission prompt and
            // before `message` is ever pushed into the chat, so a plugin can
            // never be told `true` for a send that a cold chat's own guard
            // would refuse anyway -- the 7b guard (`isColdChat` check in
            // `sendChat`, `src/ts/process/index.svelte.ts`) only runs inside
            // `processSendChat` below, which this handler calls AFTER the
            // permission prompt and the push have already happened.
            const guardCharId = get(selectedCharID);
            const guardChar = DBState.db.characters[guardCharId];
            const guardChat = guardChar?.chats?.[guardChar.chatPage];
            if(isColdChat(guardChat)){
                throw new Error("This chat hasn't finished loading from cold storage yet");
            }

            const conf = await getPermission('sendChat');
            if(!conf){
                return false;
            }

            // The send module loads before any check or push below, so a failed load rejects to the plugin with nothing posted.
            const { sendChat: processSendChat } = peekSendModule() ?? await loadSendModule();

            if(typeof message !== 'string'){
                throw new Error("Message must be a string");
            }

            // The chat selected at the call is the one that is pinned: only its own work,
            // a native reply for it or a window in it refuses the call.
            if(starterRefusalIn(chatKeyOf(guardChar, guardChat)) !== null){
                throw new Error("A chat is already in progress");
            }

            if(getModelInfo(DBState.db.aiModel).id.startsWith('pluginmodel:::')){
                // Executing plugin provider is block because it can be used for loopholes for ipc right now.
                throw new Error("Sending chat with plugin-based model is currently blocked");
            }

            // The pinned objects, not a re-read of the selection: the prompt can outlast a chat
            // switch, and the message and the reply belong to the chat the plugin called from.
            if(!guardChar){
                throw new Error("No character selected");
            }
            if(!guardChat){
                throw new Error("No active chat found");
            }
            // The chat may have gone cold while the prompt was open; a plugin is never told `true`
            // for a send the cold guard would refuse.
            if(isColdChat(guardChat)){
                throw new Error("This chat hasn't finished loading from cold storage yet");
            }

            // Every check that throws is above: nothing between the registration and the `try`
            // can throw, so no path leaves the registration open.
            const handle = beginWork(guardChar, guardChat);
            if(!handle){
                // A chat without an id that was deleted while the prompt was open cannot be given
                // one: nothing is pushed and the call fails with the existing text.
                throw new Error("No active chat found");
            }
            const hint: OriginHint = { owner: guardChar, chat: guardChat };
            let run: Promise<boolean>;
            try{
                const ctx = resolveOriginWithHint(handle.origin, hint);
                if(!ctx){
                    throw new Error("No active chat found");
                }
                if(message){
                    ctx.chat.message.push({
                        role: 'user',
                        data: message,
                        time: Date.now(),
                    });
                    markCharacterForSave(ctx.owner.chaId);
                }
                run = processSendChat(-1, { origin: handle.origin, originHint: hint });
            }
            finally{
                handle.end();
            }
            await run;

            return true;
        },
        addPluginChannelListener: (channelName: string, callback: Function) => {
            pluginChannel.set(plugin.name + channelName, callback);
            addPluginUnloadCallback(unloadScope,() => {
                pluginChannel.delete(plugin.name + channelName);
            })
        },
        postPluginChannelMessage: (pluginName: string, channelName: string, message: any) => {

            const currentPluginName = plugin.name;
            const receiverPlugin = DBState.db.plugins.find(p => p.name === pluginName);

            if(!receiverPlugin){
                console.warn(`[RisuTanium Plugin: ${currentPluginName}] Attempted to send message to non-existent plugin '${pluginName}' on channel '${channelName}'.`);
                return;
            }

            if(!receiverPlugin.allowedIPC?.includes(currentPluginName)){
                console.warn(`[RisuTanium Plugin: ${currentPluginName}] Attempted to send message to plugin '${pluginName}' but receiver plugin does not allow IPC communication from this plugin. declare //@allowed-ipc ${currentPluginName} in the reciver plugin script to allow IPC communication.`);
                return;
            }

            if(!plugin.allowedIPC?.includes(receiverPlugin.name)){
                console.warn(`[RisuTanium Plugin: ${currentPluginName}] Attempted to send message to plugin '${pluginName}' but the sender plugin does not allow IPC communication to this plugin. declare //@allowed-ipc ${receiverPlugin.name} in the sender plugin script to allow IPC communication.`);
                return;
            }


            const callback = pluginChannel.get(pluginName + channelName);
            if(callback){
                callback(message, {
                    sender: currentPluginName,
                    channel: channelName
                });
            }
        },
        saveSecretHeader: async (key: string, value: string|string[]) => {
            //TODO: Implement server-side secret storage with write-only access for plugins, to enhance security when handling sensitive information like API keys.
            //This will have rate-limit, to prevent saving it publicly and writing as secret every time before using it.
            console.warn(`[RisuTanium Plugin: ${plugin.name}] saveServerSecret is not implemented yet. This API is intended for securely storing sensitive information like API keys with write-only access for plugins. Please avoid using this API until it is implemented.`);
        }
    }
}

type V3PluginInstance = {
    name: string;
    host: SandboxHost;
    script: string;
}

const v3PluginInstances: V3PluginInstance[] = [];

/** Only the newest overlapping `loadV3Plugins` executes its batch; an older one returns after its unload. */
let v3LoadGeneration = 0;

/**
 * Stops one running plugin until the app restarts. The mark is set before the first await, so a reload that starts
 * meanwhile leaves the plugin out. Nothing saved changes. A plugin that is not running is left alone.
 */
export async function stopV3PluginForSession(name: string){
    const instance = v3PluginInstances.find(p => p.name === name);
    if(!instance){
        return;
    }
    markPluginStopped(name, instance.script);
    await unloadV3Plugin(name);
    // Its DOM listeners call into the stopped page. Those of other plugins stay.
    for(let i = pluginEventListeners.length - 1; i >= 0; i--){
        const entry = pluginEventListeners[i];
        if(instance.host.ownsCallback(entry.callback)){
            entry.eventTarget.removeEventListener(entry.type, entry.listener, entry.options);
            pluginEventListeners.splice(i, 1);
        }
    }
}

export async function loadV3Plugins(plugins:RisuPlugin[]){
    const generation = ++v3LoadGeneration;
    // Before any unload, so a hook answered by the unload already sees the reload.
    if(v3PluginInstances.length > 0){
        notePluginReload();
    }
    keepStoppedOnly(plugins);
    // iterate over a copy: unloadV3Plugin removes the instance from v3PluginInstances
    await Promise.all([...v3PluginInstances].map(async (instance) => {
        // Before the unload, so its stop action cannot be pressed for an instance that is going away; after it,
        // because the heartbeat runs until termination and may warn again meanwhile.
        dismissSlowPluginNotice(instance.name);
        await unloadV3Plugin(instance.name);
        dismissSlowPluginNotice(instance.name);
    }));

    for(const entry of pluginEventListeners){
        entry.eventTarget.removeEventListener(entry.type, entry.listener, entry.options);
    }
    pluginEventListeners.length = 0;

    if(generation !== v3LoadGeneration){
        return;
    }
    // The batch is on disk before any of its iframes exists, so a crash while they load is remembered.
    const startable = plugins.filter(plugin => !isPluginStopped(plugin));
    await recordPluginsStarting(startable.map(plugin => plugin.name));
    if(generation !== v3LoadGeneration){
        return;
    }

    const loadPromises = startable.map(plugin => executePluginV3(plugin));
    await Promise.all(loadPromises);
}

export async function executePluginV3(plugin:RisuPlugin){

    const alreadyRunning = v3PluginInstances.find(p => p.name === plugin.name);
    if(alreadyRunning){
        console.log(`[RisuTanium Plugin: ${plugin.name}] Plugin is already running. Skipping load.`);
        return;
    }

    const iframe = document.createElement('iframe');
    iframe.style.display = "none";
    document.body.appendChild(iframe);
    watchPluginFrame(plugin.name, iframe);
    const host = new SandboxHost(makeRisuaiAPIV3(iframe, plugin), pluginCallGate(plugin.name), pluginHealthNotifier(plugin.name, () => stopV3PluginForSession(plugin.name)), () => DBState.db.pluginSlowNotice === true);
    v3PluginInstances.push({
        name: plugin.name,
        host,
        script: plugin.script
    });
    host.run(iframe, plugin.script);
    console.log(`[RisuTanium Plugin: ${plugin.name}] Loaded API V3 plugin.`);
}

export function getV3PluginInstance(name: string) {
    return v3PluginInstances.find(p => p.name === name);
}

globalThis.__debugV3Plugin = (code: string|Function, pluginName: string = '') => {
    if(code instanceof Function){
        code = `(${code.toString()})()`;
    }
    if(pluginName === ''){
        return v3PluginInstances[0].host.executeInIframe(code);
    }
    const instance = v3PluginInstances.find(p => p.name === pluginName);
    if(!instance){
        throw new Error(`Plugin ${pluginName} not found.`);
    }
    return instance.host.executeInIframe(code);
};

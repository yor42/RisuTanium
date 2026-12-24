import {
    dropPanpkaRcbs,
    initPanpkaRcbs,
    rcbsChatParser,
    type RCBSArgs,
    type RCBSHost,
} from "@panpka/rapidcbs";
import rcbsWasmUrl from "@panpka/rapidcbs/rcbs.wasm?url";
import { get } from "svelte/store";
import { personaChatOf, resolveTargetContext, type PromptView } from "../cbs";
// The flag enums come through modellist's re-export: the render path must not import model/types directly, which reads
// connection keys the chat row treats as inert.
import { getModelInfo, LLMFlags, LLMFormat, type LLMModel } from "../model/modellist";
import { isNodeServer, isTauri } from "../platform";
import type { RunSubject } from "../process/chatOrigin";
import { firstMessageIndexOf, firstMessageOf } from "../process/firstMessage";
import { getModuleLorebooks, getModules, type RisuModule } from "../process/modules";
import { appVer, getDatabase, type Chat, type character, type Database, type groupChat, type Message } from "../storage/database.svelte";
import { CurrentTriggerIdStore, selectedCharID } from "../stores.svelte";
import { getPersonaPrompt, getUserName } from "../util";
import { chatVarDefault, getChatVar, getGlobalChatVar, setChatVar } from "./chatVar.svelte";
import type { CbsConditions } from "./parser.svelte";
import { noteEngineError, resetBreaker } from "./rcbs/breaker";
import { cacheKey, clearCache, isCached, remember } from "./rcbs/negativeCache";

export interface RapidCBSArgs extends RCBSArgs {
    chatID: number;
    db: Database;
    chara: character | string | null;
    consistantChar: boolean;
    role?: string;
    cbsConditions: CbsConditions;
    subject?: RunSubject;
    promptView?: PromptView;
    _ctx?: { char?: character | groupChat; chat?: Chat };
    _targetChar?: character | groupChat | null;
    _modelInfo?: LLMModel | null;
    _modules?: RisuModule[] | null;
    _displays?: string[] | null;
    _moduleLorebooks?: string[] | null;
    // The writes of one render, committed only after it returns. A host write without a buffer refuses the render.
    _pending?: Map<string, string | undefined>;
}

export type RapidCBSRefusalKind = "hidden" | "re-entry" | "no-buffer";

// The host declining one render so the JS parser renders the whole text: the engine would read or write something the
// JS parser does not. It is neither cached nor counted toward the breaker.
export class RapidCBSRefusal extends Error {
    readonly kind: RapidCBSRefusalKind;

    constructor(kind: RapidCBSRefusalKind) {
        super(`rapidcbs refusal: ${kind}`);
        this.name = "RapidCBSRefusal";
        this.kind = kind;
    }
}

// The owner and chat the parse belongs to, resolved as the JS registry resolves them: a subject names its own owner
// and chat (unresolved reads as none), no subject reads the selection.
function getCtx(args: RapidCBSArgs): { char?: character | groupChat; chat?: Chat } {
    if (args._ctx !== undefined) {
        return args._ctx;
    }
    const ctx = resolveTargetContext(args, getDatabase, () => get(selectedCharID));
    args._ctx = ctx;
    return ctx;
}

function getSelChar(args: RapidCBSArgs): character | groupChat | undefined {
    return getCtx(args).char;
}

function getTargetChar(args: RapidCBSArgs): character | groupChat | undefined {
    if (args._targetChar !== undefined) {
        return args._targetChar ?? undefined;
    }
    const argChara = args.chara;
    const target = (argChara && typeof argChara !== "string") ? argChara : getSelChar(args);
    args._targetChar = target ?? null;
    return target;
}

function getChat(args: RapidCBSArgs): Chat | undefined {
    return getCtx(args).chat;
}

function getCachedModelInfo(args: RapidCBSArgs): LLMModel | undefined {
    if (args._modelInfo !== undefined) {
        return args._modelInfo ?? undefined;
    }
    const aiModel = args.db?.aiModel;
    const info = aiModel !== undefined ? getModelInfo(aiModel) : undefined;
    args._modelInfo = info ?? null;
    return info;
}

function getCachedModules(args: RapidCBSArgs): RisuModule[] {
    if (args._modules !== undefined && args._modules !== null) {
        return args._modules;
    }
    const mods = getModules(args.subject) ?? [];
    args._modules = mods;
    return mods;
}

function getCachedDisplays(args: RapidCBSArgs): string[] | undefined {
    if (args._displays !== undefined) {
        return args._displays ?? undefined;
    }
    const selchar = getSelChar(args);
    if (!selchar) {
        args._displays = null;
        return undefined;
    }
    if (selchar.type === "group" || !selchar.prebuiltAssetCommand) {
        args._displays = [];
        return args._displays;
    }
    const excludes = selchar.prebuiltAssetExclude ?? [];
    const arr = (selchar.additionalAssets ?? [])
        .filter((f) => !excludes.includes(f[1]))
        .map((f) => f[0]);
    args._displays = arr;
    return arr;
}

function getCachedModuleLorebooks(args: RapidCBSArgs): string[] {
    if (args._moduleLorebooks !== undefined && args._moduleLorebooks !== null) {
        return args._moduleLorebooks;
    }
    const lorebooks = (getModuleLorebooks(args.subject) ?? []).map((v) => JSON.stringify(v));
    args._moduleLorebooks = lorebooks;
    return lorebooks;
}

function getGreeting(args: RapidCBSArgs): string | undefined {
    const selchar = getSelChar(args);
    const chat = getChat(args);
    if (!selchar || !chat) {
        return undefined;
    }
    if (args.promptView && !args.promptView.firstSent) {
        throw new RapidCBSRefusal("hidden");
    }
    return firstMessageOf(selchar, chat);
}

// A message the prompt does not send is one the JS parser's own reads skip; the engine would return it.
function refuseHidden(message: Message | undefined, args: RapidCBSArgs): void {
    if (message !== undefined && args.promptView?.hidden(message)) {
        throw new RapidCBSRefusal("hidden");
    }
}

const rapidCBSHost: RCBSHost<RapidCBSArgs> = {
    getText(key, args) {
        switch (key) {
            case "userName":
                return args.consistantChar ? "username" : getUserName(personaChatOf(args));
            case "persona":
                return getPersonaPrompt(personaChatOf(args));
            case "charName": {
                if (args.consistantChar) {
                    return "botname";
                }
                const currentChar = getSelChar(args);
                if (currentChar && currentChar.type !== "group") {
                    return currentChar.nickname || currentChar.name;
                }
                if (args.chara) {
                    return typeof args.chara === "string" ? args.chara : args.chara.name;
                }
                // The JS `char` macro's last line: an unresolved owner renders empty, a group its nickname or name.
                return currentChar?.nickname || currentChar?.name || "";
            }
            case "charId":
                return getSelChar(args)?.chaId;
            case "personality": {
                const c = getTargetChar(args);
                return !c || c.type === "group" ? undefined : c.personality;
            }
            case "description": {
                const c = getTargetChar(args);
                return !c || c.type === "group" ? undefined : c.desc;
            }
            case "scenario": {
                const c = getTargetChar(args);
                return !c || c.type === "group" ? undefined : c.scenario;
            }
            case "exampleMsg": {
                const c = getTargetChar(args);
                return !c || c.type === "group" ? undefined : c.exampleMessage;
            }
            case "chatId":
                return getChat(args)?.id;
            case "authorNote": {
                const chat = getChat(args);
                if (chat?.note) {
                    return chat.note;
                }
                const template = args.db?.promptTemplate;
                if (template) {
                    for (const v of template) {
                        if (v.type === "authornote" && v.defaultText) {
                            return v.defaultText;
                        }
                    }
                }
                return "";
            }
            case "currentRole":
                return args.cbsConditions.chatRole || undefined;
            case "defaultRole":
                return args.role;
            case "greeting":
                return getGreeting(args);
            case "greetingIndex": {
                const chat = getChat(args);
                return chat ? String(firstMessageIndexOf(getSelChar(args), chat)) : undefined;
            }
            case "mainPrompt":
                return args.db?.mainPrompt;
            case "jailbreak":
                return args.db?.jailbreak;
            case "globalNote":
                return args.db?.globalNote;
            case "triggerId":
                return get(CurrentTriggerIdStore) ?? undefined;
            case "version":
                return appVer;
            case "platform":
                return isTauri ? "local" : isNodeServer ? "node" : "web";
            case "hostLanguage":
                return args.db?.language;
            case "browserLanguage":
                return typeof navigator !== "undefined" ? navigator.language : undefined;
            case "screenWidth":
                return typeof window !== "undefined" ? String(window.innerWidth) : undefined;
            case "screenHeight":
                return typeof window !== "undefined" ? String(window.innerHeight) : undefined;
            case "maxContext":
                return args.db?.maxContext !== undefined ? String(args.db.maxContext) : undefined;
            case "modelFullName": {
                const m = getCachedModelInfo(args);
                return m ? (m.name ?? m.id) : undefined;
            }
            case "modelShortName": {
                const m = getCachedModelInfo(args);
                return m ? (m.shortName ?? m.name ?? m.id) : undefined;
            }
            case "modelInternalId": {
                const m = getCachedModelInfo(args);
                return m ? (m.internalID ?? m.id) : undefined;
            }
            case "mainModel":
                return args.db?.aiModel;
            case "auxModel":
                return args.db?.subModel;
            case "modelFormat": {
                const m = getCachedModelInfo(args);
                return m?.format !== undefined ? String(m.format) : undefined;
            }
            case "modelProvider": {
                const m = getCachedModelInfo(args);
                return m?.provider !== undefined ? String(m.provider) : undefined;
            }
            case "modelTokenizer": {
                const m = getCachedModelInfo(args);
                return m?.tokenizer !== undefined ? String(m.tokenizer) : undefined;
            }
            default:
                return undefined;
        }
    },

    getBool(key, args) {
        switch (key) {
            case "isGroup": {
                const selchar = getSelChar(args);
                return !selchar || selchar.type === "group";
            }
            case "isGreeting":
                return !!args.cbsConditions.firstmsg;
            case "jailbreakOn": {
                // The chat-scoped rule of the JS `jbtoggled` macro.
                const chat = getChat(args);
                return chat?.useLocallySetGlobalVariables === true && typeof chat.scopedJailbreak === "boolean"
                    ? chat.scopedJailbreak
                    : !!args.db?.jailbreakToggle;
            }
            case "canPrefill": {
                const aiModel = args.db?.aiModel;
                if (!aiModel) {
                    return false;
                }
                const modelInfo = getCachedModelInfo(args);
                if (
                    modelInfo &&
                    (modelInfo.format === LLMFormat.Anthropic ||
                        modelInfo.format === LLMFormat.AnthropicLegacy)
                ) {
                    return modelInfo.flags.includes(LLMFlags.hasPrefill);
                }
                return aiModel.startsWith("claude");
            }
            case "isCharGroup":
                return getTargetChar(args)?.type === "group";
            default:
                return false;
        }
    },

    getListLen(key, args) {
        switch (key) {
            case "messages":
            case "messageTexts":
            case "messageRoles":
                return getChat(args)?.message?.length;
            case "emotions":
                return getSelChar(args)?.emotionImages?.length;
            case "displays":
                return getCachedDisplays(args)?.length;
            case "assets": {
                const selchar = getSelChar(args);
                return selchar && selchar.type !== "group"
                    ? selchar.additionalAssets?.length
                    : undefined;
            }
            case "charLorebooks": {
                const achara = getTargetChar(args);
                if (!achara) return undefined;
                return achara.type === "group" ? 0 : (achara.globalLore?.length ?? 0);
            }
            case "chatLorebooks": {
                const chat = getChat(args);
                if (!chat) return undefined;
                return chat.localLore?.length ?? 0;
            }
            case "moduleLorebooks":
                return getCachedModuleLorebooks(args).length;
            default:
                return undefined;
        }
    },

    getListItem(key, at, args) {
        switch (key) {
            case "messages": {
                const msg = getChat(args)?.message?.[at];
                refuseHidden(msg, args);
                return msg !== undefined ? JSON.stringify(msg) : undefined;
            }
            case "messageTexts": {
                const msg = getChat(args)?.message?.[at];
                refuseHidden(msg, args);
                return msg?.data;
            }
            case "messageRoles": {
                const msg = getChat(args)?.message?.[at];
                refuseHidden(msg, args);
                return msg?.role;
            }
            case "emotions":
                return getSelChar(args)?.emotionImages?.[at]?.[0];
            case "displays":
                return getCachedDisplays(args)?.[at];
            case "assets": {
                const selchar = getSelChar(args);
                return selchar && selchar.type !== "group"
                    ? selchar.additionalAssets?.[at]?.[0]
                    : undefined;
            }
            case "charLorebooks": {
                const achara = getTargetChar(args);
                if (!achara || achara.type === "group") return undefined;
                const lore = achara.globalLore?.[at];
                return lore !== undefined ? JSON.stringify(lore) : undefined;
            }
            case "chatLorebooks": {
                const lore = getChat(args)?.localLore?.[at];
                return lore !== undefined ? JSON.stringify(lore) : undefined;
            }
            case "moduleLorebooks":
                return getCachedModuleLorebooks(args)[at];
            default:
                return undefined;
        }
    },

    setChatVar(key, value, args) {
        if (!getChat(args)) {
            return;
        }
        if (!args._pending) {
            throw new RapidCBSRefusal("no-buffer");
        }
        args._pending.set(key, value);
    },

    getChatVar(key, args) {
        const pending = args._pending;
        const val = pending?.has(key)
            ? (pending.get(key) ?? chatVarDefault(key, args.subject))
            : getChatVar(key, args.subject);
        return val === undefined || val === null ? undefined : String(val);
    },

    getGlobalVar(key, args) {
        const val = getGlobalChatVar(key, args.subject);
        return val === undefined || val === null ? undefined : String(val);
    },

    getCurrIndex(args) {
        return args.chatID >= 0 ? args.chatID : undefined;
    },

    getLastMsg(role, end, args) {
        const msgs = getChat(args)?.message;
        if (!msgs) {
            return undefined;
        }
        for (let i = Math.min(end, msgs.length) - 1; i >= 0; i--) {
            if (msgs[i]?.role === role) {
                // The JS walk-back skips a hidden message and takes an earlier one; the engine would stop here.
                refuseHidden(msgs[i], args);
                return i;
            }
        }
        return undefined;
    },

    getMsgTime(at, args) {
        const msgs = getChat(args)?.message;
        if (!msgs || at < 0 || at >= msgs.length) {
            return undefined;
        }
        const t = msgs[at]?.time;
        return typeof t === "number" ? t : null;
    },

    isModuleEnabled(name, args) {
        return getCachedModules(args).some((m) => m.namespace === name);
    },

    getModuleAssetLen(name, args) {
        const mod = getCachedModules(args).find((m) => m.namespace === name);
        return mod?.assets?.length;
    },

    getModuleAsset(name, at, args) {
        const mod = getCachedModules(args).find((m) => m.namespace === name);
        return mod?.assets?.[at]?.[0];
    },
};

let rapidCBSReady = false;
let rapidCBSInitPromise: Promise<boolean> | null = null;

export function isRapidCBSReady(): boolean {
    return rapidCBSReady;
}

export function initRapidCBS(
    source: string | URL | BufferSource | WebAssembly.Module = rcbsWasmUrl,
): Promise<boolean> {
    if (rapidCBSReady) {
        return Promise.resolve(true);
    }
    rapidCBSInitPromise ??= initPanpkaRcbs(source, rapidCBSHost)
        .then(() => {
            rapidCBSReady = true;
            return true;
        })
        .catch((err) => {
            console.error(
                "Failed to initialize RapidCBS WASM, falling back to legacy JS CBS parser:",
                err,
            );
            rapidCBSInitPromise = null;
            return false;
        });
    return rapidCBSInitPromise;
}

// Guard state, module memory only: the breaker's trip, an engine render in progress, and a render a nested parse
// aborted. Nothing here writes a setting, and no branch of `tryRapidCBS` drops the engine.
let tripped = false;
let rendering = false;
let abandoned = false;

export function resetRapidCBSForTesting(): boolean {
    tripped = false;
    rendering = false;
    abandoned = false;
    resetBreaker();
    clearCache();
    if (!dropPanpkaRcbs()) {
        return false;
    }
    rapidCBSReady = false;
    rapidCBSInitPromise = null;
    return true;
}

export function renderRapidCBS(text: string, args: RapidCBSArgs): string {
    return rcbsChatParser(text, args);
}

const DEPTH_ERROR = "ERROR: Call stack limit reached";
const ALLOC_ERROR = "ERROR: Allocation limit reached";

// A parse that starts while an engine render is in progress: the outer render is discarded and the JS parser renders
// it, so a write the nested parse applies is never applied a second time. The throw leaves through the host callback.
export function refuseNestedParse(): void {
    if (rendering) {
        abandoned = true;
        throw new RapidCBSRefusal("re-entry");
    }
}

function flagsOf(args: RapidCBSArgs): string {
    return `${args.rmVar ? 1 : 0}${args.runVar ? 1 : 0}${args.visualize ? 1 : 0}${args.tokenizeAccurate ? 1 : 0}`;
}

// The outcome of a failed render. `null` renders with the JS parser; a string is the engine's own budget error.
function failedRender(key: string, e: unknown): string | null {
    if (abandoned || e instanceof RapidCBSRefusal) {
        return null;
    }
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("depth budget")) {
        console.error("RapidCBS depth budget exceeded:", e);
        remember("depth" + key, "engine");
        return DEPTH_ERROR;
    }
    if (msg.includes("alloc budget")) {
        console.error("RapidCBS allocation budget exceeded:", e);
        remember("alloc" + key, "engine");
        return ALLOC_ERROR;
    }
    console.error("RapidCBS render failed, falling back to legacy JS CBS parser:", e);
    remember(key, "engine");
    if (noteEngineError()) {
        tripped = true;
    }
    return null;
}

// One guarded engine render. `null` means render with the JS parser. Variable writes are buffered and reach the chat
// only after the render returns unabandoned, so a render that fails or is abandoned leaves nothing for the JS render
// to apply twice.
export function tryRapidCBS(text: string, args: RapidCBSArgs): string | null {
    if (tripped) {
        return null;
    }
    refuseNestedParse();
    const key = cacheKey("panpka", flagsOf(args), text, getSelChar(args)?.chaId ?? "");
    if (isCached("depth" + key)) {
        return DEPTH_ERROR;
    }
    if (isCached("alloc" + key)) {
        return ALLOC_ERROR;
    }
    if (isCached(key)) {
        return null;
    }
    const pending = new Map<string, string | undefined>();
    args._pending = pending;
    rendering = true;
    abandoned = false;
    let out: string;
    try {
        try {
            out = renderRapidCBS(text, args);
        } finally {
            rendering = false;
        }
    } catch (e) {
        return failedRender(key, e);
    }
    if (abandoned) {
        return null;
    }
    for (const [k, v] of pending) {
        try {
            setChatVar(k, v as string, args.subject);
        } catch (e) {
            console.error("[RapidCBS] variable write failed", k, e);
        }
    }
    return out;
}

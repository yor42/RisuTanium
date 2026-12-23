// The host callbacks the engine reads the app through. Every read goes through the fork's own helpers (the target
// context, the persona chat, the parse speaker) so the engine sees what the fork's macros see.
//
// Tier A: a key or callback this host does not implement throws a refusal at evaluation time, so the render falls back
// however the text was built. This stage has no write group: `setChatVar` always refuses. Strings the host returns go
// through the Tier B rows at ingress.
import { get } from 'svelte/store'
import type { RCBSArgs, RCBSHost } from '@panpka/rapidcbs'
import { personaChatOf, resolveTargetContext } from '../../cbs'
import { getDatabase } from '../../storage/database.svelte'
import { selectedCharID } from '../../stores.svelte'
import { getPersonaPrompt, getUserName } from '../../util'
import { firstMessageIndexOf, firstMessageOf } from '../../process/firstMessage'
import { getChatVar, getGlobalChatVar } from '../chatVar.svelte'
import { resolveParseChara, type RisuChatParserArg } from '../parser.svelte'
import { HostRefusal } from './refusal'
import { tierBHit } from './route'

export type HostArgs = RisuChatParserArg & RCBSArgs
type Host = RCBSHost<HostArgs>
type TextKey = Parameters<Host['getText']>[0]
type BoolKey = Parameters<Host['getBool']>[0]
type ListKey = Parameters<Host['getListLen']>[0]

// The same two bindings the parser hands the macro registry.
export function ctxOf(arg: Pick<RisuChatParserArg, 'subject'>) {
    return resolveTargetContext(arg, getDatabase, () => get(selectedCharID))
}

function unsupported(): never {
    throw new HostRefusal('unsupported', 'evaluation')
}

function isMessageList(key: ListKey): boolean {
    return key === 'messages' || key === 'messageTexts' || key === 'messageRoles'
}

// A host string that holds a literal Tier B construct would be rendered differently by the two engines.
function ingress<T extends string | undefined>(text: T): T {
    if (text !== undefined && tierBHit(text) !== null) {
        throw new HostRefusal('host-text', 'ingress')
    }
    return text
}

// The character whose fields `{{description}}` and its siblings read: the parse's own speaker when it is an object,
// else the target's owner.
function fieldOwner(arg: HostArgs) {
    const speaker = resolveParseChara(arg)
    return speaker && typeof speaker !== 'string' ? speaker : ctxOf(arg).char
}

function textOf(key: TextKey, arg: HostArgs): string | undefined {
    const { char, chat } = ctxOf(arg)
    switch (key) {
        case 'userName':
            return arg.consistantChar ? 'username' : getUserName(personaChatOf(arg))
        case 'persona':
            return getPersonaPrompt(personaChatOf(arg))
        case 'charName': {
            if (arg.consistantChar) {
                return 'botname'
            }
            if (char && char.type !== 'group') {
                return char.nickname || char.name
            }
            const speaker = resolveParseChara(arg)
            if (speaker) {
                return typeof speaker === 'string' ? speaker : speaker.name
            }
            return char?.nickname || char?.name || ''
        }
        case 'charId':
            return char?.chaId
        case 'chatId':
            return chat?.id ?? ''
        case 'personality':
        case 'description':
        case 'scenario':
        case 'exampleMsg': {
            const owner = fieldOwner(arg)
            if (!owner) {
                return unsupported()
            }
            if (owner.type === 'group') {
                return ''
            }
            return key === 'personality' ? owner.personality
                : key === 'description' ? owner.desc
                : key === 'scenario' ? owner.scenario
                : owner.exampleMessage
        }
        case 'authorNote': {
            if (chat?.note) {
                return chat.note
            }
            const template = getDatabase().promptTemplate
            if (template) {
                for (const item of template) {
                    if (item.type === 'authornote' && item.defaultText) {
                        return item.defaultText
                    }
                }
            }
            return ''
        }
        case 'currentRole':
            return arg.cbsConditions?.chatRole ?? ''
        case 'defaultRole':
            return arg.role
        case 'greeting':
            if (!char || !chat) {
                throw new HostRefusal('no-chat', 'evaluation')
            }
            return firstMessageOf(char, chat)
        case 'greetingIndex':
            if (!char || !chat) {
                throw new HostRefusal('no-chat', 'evaluation')
            }
            return firstMessageIndexOf(char, chat).toString()
        case 'mainPrompt':
            return getDatabase().mainPrompt
        case 'jailbreak':
            return getDatabase().jailbreak
        case 'globalNote':
            return getDatabase().globalNote
        default:
            return unsupported()
    }
}

function boolOf(key: BoolKey, arg: HostArgs): boolean {
    const { char, chat } = ctxOf(arg)
    switch (key) {
        case 'isGroup':
            return char?.type === 'group'
        case 'isCharGroup':
            return fieldOwner(arg)?.type === 'group'
        case 'isGreeting':
            return !!arg.cbsConditions?.firstmsg
        case 'jailbreakOn':
            return chat?.useLocallySetGlobalVariables === true && typeof chat.scopedJailbreak === 'boolean'
                ? chat.scopedJailbreak
                : getDatabase().jailbreakToggle
        default:
            return unsupported()
    }
}

export function createHost(): Host {
    return {
        getText(key, arg) {
            return ingress(textOf(key, arg))
        },
        getBool(key, arg) {
            return boolOf(key, arg)
        },
        getListLen(key, arg) {
            if (!isMessageList(key)) {
                return unsupported()
            }
            const { chat } = ctxOf(arg)
            if (!chat) {
                throw new HostRefusal('no-chat', 'evaluation')
            }
            return chat.message.length
        },
        getListItem(key, at, arg) {
            if (!isMessageList(key)) {
                return unsupported()
            }
            const message = ctxOf(arg).chat?.message[at]
            if (!message) {
                return undefined
            }
            return ingress(key === 'messages' ? JSON.stringify(message) : key === 'messageTexts' ? message.data : message.role)
        },
        setChatVar() {
            throw new HostRefusal('write-not-allowed', 'evaluation')
        },
        getChatVar(key, arg) {
            return ingress(getChatVar(key, arg.subject))
        },
        getGlobalVar(key, arg) {
            return ingress(getGlobalChatVar(key, arg.subject))
        },
        getCurrIndex(arg) {
            const id = arg.chatID ?? arg.promptView?.at ?? -1
            return id === -1 ? undefined : id
        },
        getLastMsg(role, end, arg) {
            const { chat } = ctxOf(arg)
            if (!chat) {
                return undefined
            }
            for (let i = Math.min(end, chat.message.length) - 1; i >= 0; i--) {
                if (chat.message[i].role === role) {
                    return i
                }
            }
            return undefined
        },
        getMsgTime(at, arg) {
            const message = ctxOf(arg).chat?.message[at]
            if (!message) {
                return undefined
            }
            return message.time ? message.time : null
        },
        isModuleEnabled() {
            return unsupported()
        },
        getModuleAsset() {
            return unsupported()
        },
        getModuleAssetLen() {
            return unsupported()
        },
        utcOffset() {
            throw new HostRefusal('date-family', 'evaluation')
        },
    }
}

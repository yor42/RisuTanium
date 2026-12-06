import { get } from "svelte/store"
import { language } from "src/lang"
import { fillLang } from "src/lang/fill"
import { DBState, selectedCharID } from "../stores.svelte"
import { applyChatTemplate } from "./templates/chatTemplate"
import { sendChat, type OpenAIChat, type PreviewResult } from "./index.svelte"
import { memberLabel, previewMayStart, renderPromptResult, runPreview } from "./previewRunner"
import { selectedChatKey, starterRefusalIn } from "./sendAdmission"
import { originOf, writeAt } from "./chatOrigin"
import { fillMissingChatSlotId } from "./chatIds"
import { markCharacterForSave } from "../storage/characterSaveMarks"
import { v4 as uuidv4 } from "uuid"

function isBusy(): boolean {
    return starterRefusalIn(selectedChatKey()) !== null
}

/** The markdown for a formatted preview (the messages, joined as asked, or their chat template), or undefined when the call wrote none. */
function renderFormattedPreview(
    result: PreviewResult,
    previewMode: string,
    previewJoin: string,
    instructType: string,
    instructCustom: string
): string | undefined {
    if(result.formated === undefined){
        return undefined
    }

    let md = ''
    const label = memberLabel(result.memberName)
    if(label !== undefined){
        md += '> ' + fillLang(language.devTool.previewing, { name: label }) + '\n'
    }
    const styledRole = {
        "function": "📐 Function",
        "user": "😐 User",
        "system": "⚙️ System",
        "assistant": "✨ Assistant",
    }

    let formated: OpenAIChat[] = safeStructuredClone(result.formated)

    if(previewJoin === 'yes'){
        let newFormated: OpenAIChat[] = []
        let latestRole = ''

        for(let i=0;i<formated.length;i++){
            if(formated[i].role === latestRole){
                newFormated[newFormated.length - 1].content += '\n' + formated[i].content
            }else{
                newFormated.push(formated[i])
                latestRole = formated[i].role
            }
        }

        formated = newFormated
    }

    if(previewMode === 'instruct'){
        const instructed = applyChatTemplate(formated, {
            type: instructType,
            custom: instructCustom
        })

        md += '### ' + language.devTool.instruction + '\n'
        md += '```\n' + instructed.replaceAll('```', '\\`\\`\\`') + '\n```\n'
        return md
    }

    for(let i=0;i<formated.length;i++){

        md += '### ' + (styledRole[formated[i].role] ?? '🤔 ' + language.devTool.unknownRole) + '\n'
        const modals = formated[i].multimodals

        if(modals && modals.length > 0){
            md += '> ' + fillLang(language.devTool.nonTextIncluded, { count: modals.length }) + '\n'
        }

        if(formated[i].thoughts && formated[i].thoughts.length > 0){
            md += '> ' + fillLang(language.devTool.thoughtsIncluded, { count: formated[i].thoughts.length }) + '\n'
        }

        if(formated[i].cachePoint){
            md += '> ' + language.devTool.cachePointNote + '\n'
        }

        md += '```\n' + formated[i].content.replaceAll('```', '\\`\\`\\`') + '\n```\n'
    }
    return md
}

export async function runPreviewPrompt(
    previewMode: string,
    previewJoin: string,
    instructType: string,
    instructCustom: string
){
    if(!previewMayStart()){
        return false
    }
    await runPreview({
        preview: previewJoin !== 'prompt',
        previewPrompt: previewJoin === 'prompt'
    }, (result) => {
        if(previewJoin === 'prompt'){
            return renderPromptResult(result)
        }
        return renderFormattedPreview(result, previewMode, previewJoin, instructType, instructCustom)
    })
}

export async function runAutopilot(autopilot: string[]){
    // The chat is fixed once: a chat or character switch during a send must not move the later messages
    // or their sends, which address this chat by its origin.
    const owner = DBState.db.characters[get(selectedCharID)]
    const chat = owner.chats[owner.chatPage]
    if(!DBState.db.characters.includes(owner) || !owner.chats.includes(chat)){
        return
    }
    const ownerIdBefore = owner.chaId
    const chatIdBefore = chat.id
    fillMissingChatSlotId(chat)
    if(!owner.chaId){
        owner.chaId = uuidv4()
    }
    if(owner.chaId !== ownerIdBefore || chat.id !== chatIdBefore){
        markCharacterForSave(owner.chaId)
    }
    const origin = originOf(owner, chat)
    for(let i=0;i<autopilot.length;i++){
        if(isBusy()){
            return
        }
        const pushed = writeAt(origin, (context) => {
            context.chat.message.push({
                role: 'user',
                data: autopilot[i]
            })
        })
        if(!pushed){
            return
        }
        if(!(await sendChat(i, { origin, originHint: { owner, chat } }))){
            return
        }
    }
}

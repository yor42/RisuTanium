/**
 * Mid-conversation system messages
 *
 * A flagged Anthropic-shaped model may receive a system group in the middle of the conversation as a real
 * `role: 'system'` message instead of `system: ...` text merged into a user turn. The provider rejects a system
 * message in the wrong place, so a group is placed only when every rule below holds; any other group keeps the
 * `system:` conversion of reformater. The module imports only the flag table and a type (a leaf), so the request modules
 * share one gate and one placement rule.
 */

import { LLMFlags, LLMFormat, type LLMModel } from '../../model/types'
import type { OpenAIChat } from '../index.svelte'

/** The database settings that decide whether the conversion of system messages is the default one. */
export interface MidSystemSettings {
    systemContentReplacement?: string
    systemRoleReplacement?: string
    claudeBatching?: boolean
}

const DEFAULT_CONTENT_REPLACEMENT = 'system: {{slot}}'
const TOOL_CALL = /<tool_call>(.*?)<\/tool_call>/g

/**
 * Whether this request sends placed system messages: the model carries the flag, its format is one of the Anthropic
 * shapes, the replacement settings are the defaults (custom ones must keep rewriting every system message), and
 * batching is off (a batch is not known to accept a system message). Computed once per attempt.
 */
export function claudeMidSystemOn(modelInfo: LLMModel, db: MidSystemSettings): boolean {
    if(!modelInfo.flags.includes(LLMFlags.claudeMidSystem)){
        return false
    }
    const format = modelInfo.format
    if(format !== LLMFormat.Anthropic && format !== LLMFormat.AnthropicLegacy
        && format !== LLMFormat.AWSBedrockClaude && format !== LLMFormat.NanoGPTMessages){
        return false
    }
    const content = db.systemContentReplacement
    if(content !== undefined && content !== '' && content !== DEFAULT_CONTENT_REPLACEMENT){
        return false
    }
    const role = db.systemRoleReplacement
    if(role !== undefined && role !== '' && role !== 'user'){
        return false
    }
    return !db.claudeBatching
}

function withoutToolCalls(text: string): string {
    return text.replace(TOOL_CALL, '')
}

/**
 * For each item, whether it belongs to a system group that is sent as a system message. A group is a maximal run of
 * system items (function items are ignored, as the request ignores them). A group is placed when:
 * - the last user or assistant item before it is a user,
 * - the next user or assistant item after it is an assistant, or there is none,
 * - no member carries an image or other multimodal part,
 * - no member holds a tool call marker (a marker in a system message cannot become a tool turn),
 * - the joined text is not blank, and
 * - the run of user items just before it still has text once tool call markers are removed, so the user turn the
 *   group follows exists in the request.
 */
export function midSystemPlacement(formated: OpenAIChat[]): boolean[] {
    const placed: boolean[] = formated.map(() => false)
    let i = 0
    while(i < formated.length){
        if(formated[i].role !== 'system'){
            i++
            continue
        }
        const members: number[] = []
        let end = i
        while(end < formated.length && (formated[end].role === 'system' || formated[end].role === 'function')){
            if(formated[end].role === 'system'){
                members.push(end)
            }
            end++
        }
        if(groupIsPlaceable(formated, members, i, end)){
            for(const member of members){
                placed[member] = true
            }
        }
        i = end
    }
    return placed
}

function groupIsPlaceable(formated: OpenAIChat[], members: number[], start: number, end: number): boolean {
    // The last user or assistant item before the group, skipping earlier system groups and function items.
    let before = start - 1
    while(before >= 0 && (formated[before].role === 'system' || formated[before].role === 'function')){
        before--
    }
    if(before < 0 || formated[before].role !== 'user'){
        return false
    }
    // The scan of the group ended at the next item that is neither system nor function.
    if(end < formated.length && formated[end].role !== 'assistant'){
        return false
    }
    let joined = ''
    for(const member of members){
        const item = formated[member]
        if(item.multimodals && item.multimodals.length > 0){
            return false
        }
        if(item.content.includes('<tool_call>')){
            return false
        }
        joined += (joined === '' ? '' : '\n\n') + item.content
    }
    if(joined.trim() === ''){
        return false
    }
    let userText = ''
    for(let k = before; k >= 0 && formated[k].role !== 'assistant'; k--){
        if(formated[k].role === 'user'){
            userText += formated[k].content
        }
    }
    return withoutToolCalls(userText).trim() !== ''
}

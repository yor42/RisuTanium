import type { Database } from 'src/ts/storage/database.svelte'
import type { PromptItem } from 'src/ts/process/prompt'

/** One finding of the template check, with the parameters a message needs. */
export type TemplateWarning =
    | { code: 'noMain' }
    | { code: 'multipleMain' }
    | { code: 'noGlobalNote' }
    | { code: 'multipleGlobalNote' }
    | { code: 'noDescription' }
    | { code: 'noLorebook' }
    | { code: 'noChatEnd' }
    | { code: 'unconnected', ranges: number[] }

/**
 * The checks over a template list, as codes. Entries that are not objects are skipped, so a list carrying a stored
 * `null` or a scalar is judged on its other entries. An empty list yields the five "missing" codes.
 */
export function templateWarnings(temp: readonly unknown[]): TemplateWarning[] {
    let mainPrompts = 0
    let notePrompts = 0
    const endRanges:number[] = []
    const startRanges:number[] = []
    let hasDescription = false
    let hasLorebook = false
    let reachEnd = false

    for(let i=0;i<temp.length;i++){
        const entry = temp[i]
        if(typeof entry !== 'object' || entry === null){
            continue
        }
        const c = entry as PromptItem
        if(c.type === 'jailbreak' || c.type === 'plain'){
            if(c.type2 === 'globalNote'){
                notePrompts++
            }
            if(c.type2 === 'main'){
                mainPrompts++
            }
        }
        else if(c.type === 'chat'){
            if(c.rangeStart !== -1000){
                if(c.rangeStart !== 0){
                    startRanges.push(c.rangeStart)
                }
                if(c.rangeEnd !== 'end'){
                    endRanges.push(c.rangeEnd)
                }
                else{
                    reachEnd = true
                }
            }
        }
        else if(c.type === 'description'){
            hasDescription = true
        }
        else if(c.type === 'lorebook'){
            hasLorebook = true
        }
    }

    const warnings:TemplateWarning[] = []

    const unresolvedRanges = startRanges.filter(x => !endRanges.includes(x)).concat(endRanges.filter(x => !startRanges.includes(x)))

    if(mainPrompts === 0){
        warnings.push({ code: 'noMain' })
    }
    if(mainPrompts > 1){
        warnings.push({ code: 'multipleMain' })
    }
    if(notePrompts === 0){
        warnings.push({ code: 'noGlobalNote' })
    }
    if(notePrompts > 1){
        warnings.push({ code: 'multipleGlobalNote' })
    }
    if(!hasDescription){
        warnings.push({ code: 'noDescription' })
    }
    if(!hasLorebook){
        warnings.push({ code: 'noLorebook' })
    }
    if(!reachEnd){
        warnings.push({ code: 'noChatEnd' })
    }

    if(unresolvedRanges.length > 0){
        warnings.push({ code: 'unconnected', ranges: unresolvedRanges })
    }

    return warnings
}

/** Classic's English text of one warning; the classic settings page shows these strings as they are. */
function classicWarningText(warning: TemplateWarning): string {
    switch(warning.code){
        case 'noMain': return 'No main prompt entry found'
        case 'multipleMain': return 'Multiple main prompt entries found, this can result in unexpected behavior'
        case 'noGlobalNote': return 'No global notes entry found'
        case 'multipleGlobalNote': return 'Multiple global notes entries found, this can result in unexpected behavior'
        case 'noDescription': return 'No description entry found'
        case 'noLorebook': return 'No lorebook entry found'
        case 'noChatEnd': return 'No chat entry found with range end set to "Until chat end"'
        case 'unconnected': return `Chat are not connected: [${warning.ranges.join(', ')}]`
    }
}

export function templateCheck(db:Database){

    const temp = db.promptTemplate
    if(!temp){
        return []
    }

    return templateWarnings(temp).map(classicWarningText)

}

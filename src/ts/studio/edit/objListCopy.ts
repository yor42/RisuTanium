// The words of the object-list family (the lorebook today): restore lines and notes, refusals, History step texts, the
// deleted-item preview and the decorator copy of the content field. Pure over `language`; the components call these so
// the wording lives in one place.
import { language } from '../../../lang'
import type { ObjRefusal } from '../history/historyModel'
import { OBJ_LIST_MESSAGES, OBJ_LIST_RULES, type ObjListName } from '../history/objectLists'
import type { ObjDeletedItem, ObjLabel, PropLabel } from '../history/objectListOps'
import type { RemovedOnboarding } from '../history/removedOnboarding'
import type { LoreDecoratorCopy } from '../longText/loreDecorators'
import { displayNameOf, isFolderRow } from './loreListModel'
import { classifyRegexRow, type RegexReason, type RegexRowClass } from './regexEntry'

/** The restore sheet's line: "undo n changes" for the list. */
export function objListLine(list: ObjListName, n: number): string {
    return language[OBJ_LIST_MESSAGES[list].line](n)
}

export function objListChanged(list: ObjListName): string {
    return language[OBJ_LIST_MESSAGES[list].changed]
}

/** The D8 note: the list's changes of an earlier visit are not undone by the field restore. */
export function objListEarlierVisit(list: ObjListName): string {
    return language[OBJ_LIST_MESSAGES[list].earlierVisit]
}

export function objListIdTaken(list: ObjListName): string {
    return language[OBJ_LIST_MESSAGES[list].idTaken]
}

export function objListMixed(list: ObjListName): string {
    return language[OBJ_LIST_MESSAGES[list].mixed]
}

/**
 * The refusal text of an object-list rule, or null when the generic precondition text says it (`changed`, or no list
 * rule at all), so the caller writes `objRefusalText(result) ?? refusalTextOf(result)`.
 */
export function objRefusalText(result: { obj?: ObjRefusal }): string | null {
    if (result.obj === undefined) return null
    switch (result.obj.kind) {
        case 'idTaken': return objListIdTaken(result.obj.list)
        case 'mixed': return objListMixed(result.obj.list)
        case 'unreadable': {
            const restore = OBJ_LIST_RULES[result.obj.list].restore
            return restore === null ? null : language[restore.unreadable]
        }
        case 'modeDiffers': {
            const restore = OBJ_LIST_RULES[result.obj.list].restore
            return restore === null ? null : language[restore.modeDiffers]
        }
        case 'modeWouldChange': {
            const restore = OBJ_LIST_RULES[result.obj.list].restore
            return restore === null ? null : language[restore.modeWouldChange]
        }
        case 'tooLarge': return language.studioHistoryNoRoom
        case 'changed': return null
    }
}

function fieldText(field: string | undefined): string {
    switch (field) {
        case 'comment': return language.name
        case 'key': return language.activationKeys
        case 'secondkey': return language.SecondaryKeys
        case 'content': return language.prompt
        case 'insertorder': return language.insertOrder
        case 'alwaysActive': return language.alwaysActive
        case 'selective': return language.selective
        case 'useRegex': return language.useRegexLorebook
        case 'extentions': return language.caseSensitive
        case 'activationPercent': return language.studioLoreLegacyProbabilityLabel
        case 'folder': return language.studioLoreFolder
        default: return field ?? language.loreBook
    }
}

function onboardingFieldText(field: string): string {
    switch (field) {
        case 'title': return language.charOnboardingTitle
        case 'description': return language.description
        case 'html': return 'HTML'
        case 'mode': return language.studioOnboardingFieldMode
        case 'fullCustomHTML': return language.charOnboardingFullCustomHTML
        case 'floatingButton': return language.charOnboardingFloatingButton
        case 'floatingButtonHTML': return language.charOnboardingFloatingButtonHTML
        case 'questions': return language.studioOnboardingFieldQuestions
        default: return field
    }
}

/** The History text of one onboarding step: the step without a field created the object. */
export function onboardingStepText(label: PropLabel): string {
    if (label.field === undefined) return language.studioOnboardingStepCreate
    if (label.field === 'enabled') return language.studioOnboardingStepToggle
    return language.studioOnboardingStepEdit(onboardingFieldText(label.field))
}

/** The History text of one lorebook step. A step without a name shows what it is (an unnamed entry or folder). */
export function loreStepText(label: ObjLabel | PropLabel): string {
    if (label.kind === 'prop') return language.studioLoreStepSettings
    const folderAction = label.action === 'folderCreate' || label.action === 'folderRename' || label.action === 'folderDelete' || label.action === 'folderActive'
    const name = label.name ?? (folderAction ? language.sidebarUi.unnamedFolder : language.sidebarUi.unnamedLore)
    const count = label.count ?? 0
    switch (label.action) {
        case 'add': return language.studioLoreStepAdd(name)
        case 'delete': return language.studioLoreStepDelete(name)
        case 'edit':
            // A find and replace spans several fields, so its label carries a count and no field.
            if (label.field === undefined && label.count !== undefined) return language.studioLoreStepFindReplace(label.count, label.name)
            return label.field === 'probability' ? language.studioLoreStepProbability(name) : language.studioLoreStepEdit(fieldText(label.field), name)
        case 'move': return language.studioLoreStepMove(name)
        case 'duplicate': return language.studioLoreStepDuplicate(name)
        case 'import': return language.studioLoreStepImport(count)
        case 'replace': return language.studioLoreStepEdit(fieldText(label.field), name)
        case 'folderCreate': return language.studioLoreStepFolderCreate(name)
        case 'folderRename': return language.studioLoreStepFolderRename(name)
        case 'folderDelete': return language.studioLoreStepFolderDelete(name, count)
        case 'folderActive': return language.studioLoreStepFolderActive(name)
        case 'bulkActive': return language.studioLoreStepBulkActive(count)
        case 'newId': return language.studioLoreStepNewId(name)
        case 'link': return language.studioLoreStepLink(name)
        case 'unlink': return language.studioLoreStepUnlink(name)
        case 'reset': return language.studioLoreStepEdit(fieldText(label.field), name)
    }
}

/**
 * The History text of one group-member step. The name is the member's own; a member with no character behind it has
 * none and reads as the missing-member label.
 */
export function memberStepText(label: ObjLabel): string {
    const name = label.name ?? language.studioGroupMemberMissing
    switch (label.action) {
        case 'add': return language.studioMembersStepAdd(name)
        case 'delete': return language.studioMembersStepRemove(name)
        case 'edit': return label.field === 'active' ? language.studioMembersStepActive(name) : language.studioMembersStepTalk(name)
        default: return language.studioMembersStepTalk(name)
    }
}

function regexFieldText(field: string | undefined): string {
    switch (field) {
        case 'comment': return language.name
        case 'in': return language.studioRegexFind
        case 'out': return language.studioRegexReplace
        case 'type': return language.studioRegexStage
        case 'flag': return language.sidebarUi.flagsHeading
        case 'ableFlag': return language.customFlags
        default: return field ?? language.regexScript
    }
}

function regexReasonText(reason: RegexReason): string {
    switch (reason.key) {
        case 'studioRegexWhyNotObject': return language.studioRegexWhyNotObject
        case 'studioRegexWhyField': return language.studioRegexWhyField(reason.field)
        case 'studioRegexWhyFlag': return language.studioRegexWhyFlag
        case 'studioRegexWhyAbleFlag': return language.studioRegexWhyAbleFlag
    }
}

/** Why a regex row cannot be edited, in one sentence; empty for a readable row. */
export function regexUnreadableText(row: RegexRowClass): string {
    if (row.kind === 'ok') return ''
    const reasons = row.kind === 'inert' ? [row.reason] : row.reasons
    return language.studioRegexUnreadable(reasons.map(regexReasonText).join(', '))
}

/** The History text of one regex script step. A step without a name shows what it is (an unnamed script). */
export function regexStepText(label: ObjLabel): string {
    const name = label.name ?? language.sidebarUi.unnamedScript
    if (label.action === 'edit') return language.studioRegexStepEdit(regexFieldText(label.field), name)
    switch (label.action) {
        case 'add': return language.studioRegexStepAdd(name)
        case 'delete': return language.studioRegexStepDelete(name)
        case 'move': return language.studioRegexStepMove(name)
        case 'duplicate': return language.studioRegexStepDuplicate(name)
        case 'import': return language.studioRegexStepImport(label.count ?? 0)
        default: return language.studioRegexStepOther(name)
    }
}

// The script type a `replace` step names: the raw mode as a localised label, any other text as it is.
function scriptModeLabel(mode: string): string {
    switch (mode) {
        case 'lua': return language.studioScriptLua
        case 'v2': return language.studioScriptV2
        case 'v1': return language.studioScriptV1
        default: return mode
    }
}

/** The History text of one trigger step. A step without a name shows what it is (an unnamed trigger). */
export function triggerStepText(label: ObjLabel): string {
    const name = label.name ?? language.sidebarUi.unnamedTrigger
    const count = label.count ?? 0
    const text = language.studioScriptStep
    switch (label.action) {
        case 'replace': return text.Replace(scriptModeLabel(label.name ?? ''))
        case 'add': return text.Add(name)
        case 'delete': return text.Delete(name, count)
        case 'move': return text.Move(name)
        case 'duplicate': return text.Duplicate(count)
        case 'import': return text.Import(count)
        case 'reset': return text.Reset()
        case 'edit':
            switch (label.field) {
                case 'lua': return text.Lua()
                case 'comment': return text.Rename(name)
                case 'type': return text.TriggerOn(name)
                case 'conditions': return text.Conditions(name)
                default: return text.Effects(name)
            }
        default: return text.Effects(name)
    }
}

// The localised label of a deleted `list` item: from its own first row, never from a live mode.
function triggerListLabel(row: unknown): string {
    const effect = typeof row === 'object' && row !== null && 'effect' in row && Array.isArray(row.effect) ? row.effect : []
    const head: unknown = effect[0]
    const type = typeof head === 'object' && head !== null && 'type' in head ? head.type : undefined
    switch (type) {
        case 'triggerlua': return language.studioScriptLua
        case 'triggercode': return language.studioScriptLegacy
        case 'v2Header': return language.studioScriptV2
        default: return language.studioScriptV1
    }
}

/** The notice for an import file with entries that are not regex entries: how many, the first one's place and why it failed. */
export function regexImportBadText(count: number, position: number, reasons: readonly RegexReason[]): string {
    return language.studioRegexImportBadEntry(count, position, reasons.map(regexReasonText).join(', '))
}

/** The preview of a deleted item: the deleted entry (the folder, for a folder delete) and how many more went with it. */
export function objItemPreview(item: ObjDeletedItem): string {
    if (item.list === 'trigger') {
        if (item.span === 'list') return language.studioScriptDeletedList(triggerListLabel(item.entries[0]?.entry), item.entries.length)
        const comment = item.entries[0]?.entry.comment
        return language.studioScriptDeletedRows(typeof comment === 'string' && comment !== '' ? comment : language.sidebarUi.unnamedTrigger, item.entries.length)
    }
    if (item.list === 'regex') {
        const entry = item.entries[0]?.entry
        const row = classifyRegexRow(entry)
        if (row.kind !== 'ok') {
            const unreadableName = row.kind === 'unreadable' ? row.name : null
            return unreadableName !== null && unreadableName !== '' ? `${unreadableName}: ${regexUnreadableText(row)}` : regexUnreadableText(row)
        }
        const name = (entry as Record<string, unknown>).comment
        return typeof name === 'string' && name !== '' ? name : language.sidebarUi.unnamedScript
    }
    const subject = item.entries.find((e) => isFolderRow(e.entry)) ?? item.entries[0]
    if (subject === undefined) return language.loreBook
    const folder = isFolderRow(subject.entry)
    const name = displayNameOf(subject.entry) ?? (folder ? language.sidebarUi.unnamedFolder : language.sidebarUi.unnamedLore)
    return language.studioLoreDeletedPreview(name, item.entries.length - 1)
}

/** The content field's decorator copy, from the language table. */
export function loreDecoratorCopy(): LoreDecoratorCopy {
    return {
        unknown: (name) => language.studioLoreDecoUnknown(name),
        afterText: () => language.studioLoreDecoAfterText,
        badArg: (name) => language.studioLoreDecoBadArg(name),
        argMissing: (name) => language.studioLoreDecoArgMissing(name),
        probabilityNaN: () => language.studioLoreDecoProbabilityNaN,
        priorityNaN: () => language.studioLoreDecoPriorityNaN,
        probabilityMany: () => language.studioLoreDecoProbabilityMany,
        ignored: (name) => language.studioLoreDecoIgnored(name),
        fallback: () => language.studioLoreDecoFallback,
        deprecated: () => language.studioLoreDecoDeprecated,
        help: (name) => language.studioLoreDecoHelp[name],
        matches: (n) => language.studioLoreDecoMatches(n),
        listLabel: () => language.studioLoreDecoListLabel,
    }
}

const firstText = (...values: unknown[]): string | undefined => values.find((value): value is string => typeof value === 'string' && value.trim() !== '')

/**
 * The row of a removed onboarding question or option: each is named by its number and its first non-blank name, and each
 * name is cut on its own. An option shows its question's present number and its own number at removal.
 */
export function removedOnboardingPreview(item: RemovedOnboarding, cut: (text: string) => string): string {
    const named = (place: string, name: string | undefined): string => (name === undefined ? place : `${place}: ${cut(name)}`)
    const { title, description, varName } = item.question
    const number = (item.kind === 'question' ? item.index : item.questionIndex) + 1
    const question = named(`${language.charOnboardingQuestion} ${number}`, firstText(title, description, varName))
    if (item.kind === 'question') return question
    return `${question} · ${named(language.charOnboardingOptionN(item.index + 1), firstText(item.option.label, item.option.value))}`
}

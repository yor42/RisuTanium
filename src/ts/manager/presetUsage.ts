import { language } from '../../lang'
import { fillLang } from '../../lang/fill'
import { liveAssistants } from '../process/utility/assistants/assistantModel'
import type { TaskPreset } from '../process/utility/taskPreset'

export interface PresetUser {
    id: string
    label: string
}

/** The assistants that point at `presetId`: readable ones only, in stored order. An unreadable entry names nothing it could be asked about. */
export function presetUsers(presetId: string): PresetUser[] {
    return liveAssistants().flatMap((view) => {
        if (view.id === null || view.presetId !== presetId) {
            return []
        }
        const name = view.name?.trim() ?? ''
        return [{ id: view.id, label: name !== '' ? name : language.utility.manager.assistantUnnamed(view.index + 1) }]
    })
}

const NAMED_USERS_MAX = 5

/** The delete question for `preset`: the usual one, plus the assistants that use it and what happens to them. */
export function presetDeleteConfirmText(preset: TaskPreset): string {
    const name = typeof preset.name === 'string' && preset.name !== '' ? preset.name : language.utility.editor.untitled
    const question = fillLang(language.utility.editor.deleteConfirm, { name })
    const users = typeof preset.id === 'string' ? presetUsers(preset.id) : []
    if (users.length === 0) {
        return question
    }
    const shown = users.slice(0, NAMED_USERS_MAX).map((user) => user.label)
    if (users.length > NAMED_USERS_MAX) {
        shown.push(language.utility.manager.deleteUsedByMore(users.length - NAMED_USERS_MAX))
    }
    return `${question} ${language.utility.manager.deleteUsedBy(shown.join(', '))}`
}

// Which provider rows the preset form shows for the preset's OWN settings: the model, sub model, instruct switch and chat
// template the preset holds (the working copy for the active preset, the slot for another), never the working values of
// a different preset. The placement rules are classic's: `providerPlacement.ts` for the models, and the Jinja item of the
// chat format data for the Jinja text, so the form and the classic page cannot drift apart. Pure reads: nothing writes.

import { language } from '../../../lang'
import { chatFormatSettingsItems } from '../../setting/chatFormatSettingsData'
import { isReverseProxyModel, openrouterRowsFor, showsChatFormat, type OPENROUTER_ROWS } from '../../setting/providerPlacement'
import type { SelectOption } from '../../setting/types'
import { DBState } from '../../stores.svelte'
import { PRESET_FIELDS, type PresetPath } from './presetFields'
import { presetParamContext } from './presetParams'
import { readPresetField } from './presetTarget'

export interface PresetProviderView {
    // The chat template choice shows.
    readonly chatFormat: boolean
    // The custom (Jinja) template text shows: the chat format shows and the preset's template is the custom one.
    readonly jinja: boolean
    // The proxy request model and the API format show.
    readonly reverseProxy: boolean
    // The OpenRouter rows the preset's own model pair shows, in classic's order.
    readonly openrouterRows: readonly (typeof OPENROUTER_ROWS)[number][]
}

const HIDDEN: PresetProviderView = { chatFormat: false, jinja: false, reverseProxy: false, openrouterRows: [] }

function jinjaItem() {
    return chatFormatSettingsItems.find((item) => item.id === 'chatFormat.jinjaTemplate')
}

export function presetProviderView(id: string): PresetProviderView {
    const ctx = presetParamContext(id)
    if (ctx === null) {
        return HIDDEN
    }
    const instruct = readPresetField(id, 'presetUseInstructPrompt')
    const chatFormat = showsChatFormat(ctx.db.aiModel, instruct.had && instruct.value === true)
    // A template the slot does not hold is the working one: switching to the preset keeps it.
    const template = readPresetField(id, 'presetInstructChatTemplate')
    const instructChatTemplate = template.had && typeof template.value === 'string' ? template.value : DBState.db.instructChatTemplate
    const jinja = chatFormat && (jinjaItem()?.condition?.({ ...ctx, db: { ...ctx.db, instructChatTemplate } }) ?? false)
    return { chatFormat, jinja, reverseProxy: isReverseProxyModel(ctx.db.aiModel, ctx.db.subModel), openrouterRows: openrouterRowsFor(ctx.db.aiModel, ctx.db.subModel) }
}

// The preset path an OpenRouter row edits, looked up from the adapter table: the request model is the slot's own key, a
// list is a key of the openrouterProvider container.
export function openrouterPathOf(row: (typeof OPENROUTER_ROWS)[number]): PresetPath {
    for (const [path, spec] of Object.entries(PRESET_FIELDS) as [PresetPath, (typeof PRESET_FIELDS)[PresetPath]][]) {
        if (row.container === null ? spec.slot === row.field && spec.key === undefined : spec.slot === row.container && spec.key === row.field) {
            return path
        }
    }
    throw new Error(`No preset path for the OpenRouter row ${row.id}`)
}

// The chat templates classic offers, with the labels it shows, from the one list the classic page renders.
export function chatTemplateOptions(): readonly { readonly value: string; readonly label: string }[] {
    const item = chatFormatSettingsItems.find((candidate) => candidate.id === 'chatFormat.template')
    const table: Readonly<Record<string, unknown>> = language
    return (item?.options?.selectOptions ?? []).map((option: SelectOption) => {
        const translated = option.labelKey === undefined ? undefined : table[option.labelKey]
        return { value: option.value, label: typeof translated === 'string' ? translated : (option.label ?? option.value) }
    })
}

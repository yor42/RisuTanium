import { language } from '../../lang'
import { alertConfirm } from '../alert'
import { shownPromptNames } from '../drive/backupUpstreamSizes'
import type { botPreset } from './database.svelte'
import { translateTaskParameters } from './taskParameterModes'

/**
 * One line per preset, task and parameter (or replaced block) that the upstream-shaped translation of a preset file cannot
 * carry. It is the same pure translation the file export runs and the `.bin` confirm names, so the warning and the file agree.
 */
export function presetExportTaskParameterLines(presets: readonly botPreset[]): string[] {
    const lines = new Set<string>()
    for (const preset of presets) {
        for (const entry of translateTaskParameters(preset, 'slot').leftOut) {
            lines.add(`${String(preset?.name ?? '')} / ${entry.task} / ${entry.parameter === 'replacedBlock' ? language.backupTaskParametersReplacedBlock : entry.parameter}`)
        }
    }
    return [...lines]
}

/**
 * Asks before a preset file is built or a save dialog opens. True when nothing is lost or the person confirms; declining
 * means the caller writes nothing.
 */
export async function confirmPresetExportTaskParameters(presets: readonly botPreset[]): Promise<boolean> {
    const lines = presetExportTaskParameterLines(presets)
    return lines.length === 0 || await alertConfirm(language.presetExportTaskParametersConfirm(shownPromptNames(lines), lines.length))
}

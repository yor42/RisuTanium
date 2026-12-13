/**
 * NovelAI and NovelList blocks
 *
 * The rows of the NovelAI parameter block (`Database.NAIsettings`), the NovelList parameter block (`Database.ainconfig`)
 * and the two NovelAI flag checks (`Database.NAIadventure`, `Database.NAIappendName`), and the rules that place them. The
 * classic Bot Settings page renders from these rows, so a row has one id, one label, one range and one control wherever it
 * shows. The module imports no database runtime value (the database module is a runes module): the working defaults are
 * literals that a closure test pins against `prebuiltNAIpresets` and `defaultAIN`, and the stored shapes are read as types
 * only.
 */

import type { Database } from '../storage/database.svelte';
import type { NAISettings } from '../process/models/nai';
import { LLMFormat } from '../model/types';
import { isOobaParamsModel } from './providerPlacement';

// ---- NovelAI parameters (`Database.NAIsettings`) -------------------------------------------------------------------

// A text leaf. An absent leaf reads as the empty text.
export interface NaiTextRow {
    kind: 'text';
    key: 'starter' | 'seperator';
    // The suffix of the label element id, appended to the page's own id prefix.
    id: 'f13' | 'f14';
    // The key of the localized label inside the settings page texts.
    labelKey: 'starter' | 'seperator';
    placeholder: string;
    readDefault: '';
}

interface NaiSliderBase {
    kind: 'slider';
    key: 'topP' | 'topK' | 'topA' | 'tailFreeSampling' | 'typicalp' | 'repetitionPenalty' | 'repetitionPenaltyRange' | 'repetitionPenaltySlope' | 'frequencyPenalty' | 'presencePenalty' | 'mirostat_lr' | 'mirostat_tau' | 'cfg_scale';
    id: string;
    label: string;
    min: number;
    max: number;
    step: number;
    // Decimals the slider shows; absent for whole numbers.
    fixed?: number;
}

// A slider either has a working default (what `prebuiltNAIpresets` holds for the key, the value a preset lacking the leaf
// starts from) or, for the three leaves load fills at the preset boundary, the value an absent leaf reads as.
export type NaiSliderRow = NaiSliderBase & (
    { workingDefault: number; readDefault?: undefined }
    | { readDefault: number; workingDefault?: undefined }
);

export type NaiRow = NaiTextRow | NaiSliderRow;

// In the order of the classic block: the two text rows come first and show in their own wrapper.
export const NAI_ROWS = [
    { kind: 'text', key: 'starter', id: 'f13', labelKey: 'starter', placeholder: '⁂', readDefault: '' },
    { kind: 'text', key: 'seperator', id: 'f14', labelKey: 'seperator', placeholder: '\\n', readDefault: '' },
    { kind: 'slider', key: 'topP', id: 'naiTopP', label: 'Top P', min: 0, max: 1, step: 0.01, fixed: 2, workingDefault: 0.85 },
    { kind: 'slider', key: 'topK', id: 'naiTopK', label: 'Top K', min: 0, max: 100, step: 1, fixed: undefined, workingDefault: 12 },
    { kind: 'slider', key: 'topA', id: 'naiTopA', label: 'Top A', min: 0, max: 1, step: 0.01, fixed: 2, workingDefault: 0.1 },
    { kind: 'slider', key: 'tailFreeSampling', id: 'naiTailfree', label: 'Tailfree Sampling', min: 0, max: 1, step: 0.001, fixed: 3, workingDefault: 0.915 },
    { kind: 'slider', key: 'typicalp', id: 'naiTypicalP', label: 'Typical P', min: 0, max: 1, step: 0.01, fixed: 2, workingDefault: 1 },
    { kind: 'slider', key: 'repetitionPenalty', id: 'naiRepetitionPenalty', label: 'Repetition Penalty', min: 0, max: 3, step: 0.01, fixed: 2, workingDefault: 2.8 },
    { kind: 'slider', key: 'repetitionPenaltyRange', id: 'naiRepetitionPenaltyRange', label: 'Repetition Penalty Range', min: 0, max: 8192, step: 1, fixed: 0, workingDefault: 2048 },
    { kind: 'slider', key: 'repetitionPenaltySlope', id: 'naiRepetitionPenaltySlope', label: 'Repetition Penalty Slope', min: 0, max: 10, step: 0.01, fixed: 2, workingDefault: 0.02 },
    { kind: 'slider', key: 'frequencyPenalty', id: 'naiFrequencyPenalty', label: 'Frequency Penalty', min: -2, max: 2, step: 0.01, fixed: 2, workingDefault: 0.03 },
    { kind: 'slider', key: 'presencePenalty', id: 'naiPresencePenalty', label: 'Presence Penalty', min: -2, max: 2, step: 0.01, fixed: 2, workingDefault: 0 },
    { kind: 'slider', key: 'mirostat_lr', id: 'naiMirostatLr', label: 'Mirostat LR', min: 0, max: 1, step: 0.01, fixed: 2, readDefault: 1 },
    { kind: 'slider', key: 'mirostat_tau', id: 'naiMirostatTau', label: 'Mirostat Tau', min: 0, max: 6, step: 0.01, fixed: 2, readDefault: 0 },
    { kind: 'slider', key: 'cfg_scale', id: 'naiCfgScale', label: 'Cfg Scale', min: 1, max: 3, step: 0.01, fixed: 2, readDefault: 1 },
] as const satisfies readonly NaiRow[];

// ---- NovelList parameters (`Database.ainconfig`) -------------------------------------------------------------------

export interface AinSliderRow {
    kind: 'slider';
    key: 'top_p' | 'rep_pen' | 'rep_pen_range' | 'rep_pen_slope' | 'top_k' | 'top_a' | 'typical_p';
    id: string;
    labelKey: 'studioPresetAinTopP' | 'studioPresetAinRepPen' | 'studioPresetAinRepPenRange' | 'studioPresetAinRepPenSlope' | 'studioPresetAinTopK' | 'studioPresetAinTopA' | 'studioPresetAinTypicalP';
    min: number;
    max: number;
    step: number;
    // Every NovelList slider shows two decimals, the whole-number ones included.
    fixed: number;
    // What `defaultAIN` holds for the key.
    workingDefault: number;
}

// In the order of the classic block.
export const AIN_ROWS = [
    { kind: 'slider', key: 'top_p', id: 'ainTopP', labelKey: 'studioPresetAinTopP', min: 0, max: 2, step: 0.01, fixed: 2, workingDefault: 0.7 },
    { kind: 'slider', key: 'rep_pen', id: 'ainRepPen', labelKey: 'studioPresetAinRepPen', min: 0, max: 2, step: 0.01, fixed: 2, workingDefault: 1.0625 },
    { kind: 'slider', key: 'rep_pen_range', id: 'ainRepPenRange', labelKey: 'studioPresetAinRepPenRange', min: 0, max: 2048, step: 1, fixed: 2, workingDefault: 1024 },
    { kind: 'slider', key: 'rep_pen_slope', id: 'ainRepPenSlope', labelKey: 'studioPresetAinRepPenSlope', min: 0, max: 10, step: 0.1, fixed: 2, workingDefault: 1.7 },
    { kind: 'slider', key: 'top_k', id: 'ainTopK', labelKey: 'studioPresetAinTopK', min: 1, max: 500, step: 1, fixed: 2, workingDefault: 140 },
    { kind: 'slider', key: 'top_a', id: 'ainTopA', labelKey: 'studioPresetAinTopA', min: 0, max: 1, step: 0.01, fixed: 2, workingDefault: 0.08 },
    { kind: 'slider', key: 'typical_p', id: 'ainTypicalP', labelKey: 'studioPresetAinTypicalP', min: 0, max: 1, step: 0.01, fixed: 2, workingDefault: 1 },
] as const satisfies readonly AinSliderRow[];

// ---- Flags (`Database.NAIadventure`, `Database.NAIappendName`) -----------------------------------------------------

export interface NaiFlagRow {
    key: 'NAIadventure' | 'NAIappendName';
    // The key of the localized label inside the page texts.
    labelKey: 'textAdventureNAI' | 'appendNameNAI';
}

// In the order of the classic block.
export const NAI_FLAG_ROWS = [
    { key: 'NAIadventure', labelKey: 'textAdventureNAI' },
    { key: 'NAIappendName', labelKey: 'appendNameNAI' },
] as const satisfies readonly NaiFlagRow[];

// ---- Placement ---------------------------------------------------------------------------------------------------

// The NovelAI block belongs to a main model of the NovelAI format; the Ooba parameter models take the parameter block
// first, so they never show it.
export function showsNaiParams(aiModel: string, format: LLMFormat): boolean {
    return !isOobaParamsModel(aiModel) && format === LLMFormat.NovelAI;
}

// The NovelList block belongs to a main model of the NovelList format, under the same precedence.
export function showsAinParams(aiModel: string, format: LLMFormat): boolean {
    return !isOobaParamsModel(aiModel) && format === LLMFormat.NovelList;
}

// The flags follow the main model or the sub model. The caller compares each model's provider with the NovelAI provider id,
// so this module stays out of the model list graph.
export function showsNaiFlags(mainIsNovelAI: boolean, subIsNovelAI: boolean): boolean {
    return mainIsNovelAI || subIsNovelAI;
}

// ---- Closure -----------------------------------------------------------------------------------------------------

// Every stored key has a row or an explicit reason it has none, so no key is left without an editor by accident.
// `repostitionPenaltyPresence` is never sent (the request uses `presencePenalty`); `badwords` and `stoptokens` are not
// edited as sampling parameters.
type NaiRowKey = (typeof NAI_ROWS)[number]['key'];
type NaiNoEditor = 'repostitionPenaltyPresence';
const naiCovered: [Exclude<keyof NAISettings, NaiRowKey | NaiNoEditor>] extends [never] ? true : never = true;
void naiCovered;
type AinRowKey = (typeof AIN_ROWS)[number]['key'];
type AinNoEditor = 'badwords' | 'stoptokens';
const ainCovered: [Exclude<keyof Database['ainconfig'], AinRowKey | AinNoEditor>] extends [never] ? true : never = true;
void ainCovered;
const naiFlagsCovered: [Exclude<'NAIadventure' | 'NAIappendName', (typeof NAI_FLAG_ROWS)[number]['key']>] extends [never] ? true : never = true;
void naiFlagsCovered;

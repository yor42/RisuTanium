/**
 * Ooba blocks
 *
 * The rows of the two Ooba blocks and the rules that place them: the sampling parameters stored in `Database.ooba` and the
 * optional request arguments stored in `Database.reverseProxyOobaArgs`. The classic Bot Settings page, the classic Ooba
 * block and the optional input render from these rows, so a row has one id, one label and one control wherever it shows.
 * The module imports no database runtime value (the database module is a runes module): the working defaults are literals
 * that a closure test pins against `defaultOoba`, and the stored shapes are read as types only.
 */

import type { OobaSettings } from '../storage/database.svelte';
import type { OobaChatCompletionRequestParams } from '../model/ooba';
import { isOobaModel, isOobaParamsModel } from './providerPlacement';

export type OobaArgMode = OobaChatCompletionRequestParams['mode'];

// ---- Parameters (`Database.ooba`) --------------------------------------------------------------------------------

export interface OobaSliderRow {
    kind: 'slider';
    key: 'repetition_penalty' | 'length_penalty' | 'top_k' | 'top_p' | 'typical_p' | 'top_a' | 'no_repeat_ngram_size';
    // The suffix of the label element id, appended to the page's own id prefix.
    id: string;
    label: string;
    min: number;
    max: number;
    step: number;
    // Decimals the slider shows; absent for whole numbers.
    fixed?: number;
    // What `defaultOoba` holds for the key; the value a preset lacking the leaf starts from.
    workingDefault: number;
}

export interface OobaCheckRow {
    kind: 'check';
    key: 'do_sample' | 'add_bos_token' | 'ban_eos_token' | 'skip_special_tokens';
    label: string;
    workingDefault: boolean;
}

// The one parameter nested in `ooba.formating`; its label is a localized text.
export interface OobaNestedCheckRow {
    kind: 'nestedCheck';
    key: 'useName';
    subContainer: 'formating';
    labelKey: 'useNamePrefix';
    workingDefault: boolean;
}

// A place the classic block holds markup that is not a stored leaf: the custom stop words and the chat format block.
export interface OobaMarkerRow {
    kind: 'marker';
    marker: 'localStopStrings' | 'chatFormat';
}

export type OobaParamRow = OobaSliderRow | OobaCheckRow | OobaNestedCheckRow | OobaMarkerRow;
export type OobaLeafRow = OobaSliderRow | OobaCheckRow | OobaNestedCheckRow;

// In the order of the classic block.
export const OOBA_PARAM_ROWS = [
    { kind: 'slider', key: 'repetition_penalty', id: 'oobaRepetitionPenalty', label: 'Repetition Penalty', min: 1, max: 1.5, step: 0.01, fixed: 2, workingDefault: 1.15 },
    { kind: 'slider', key: 'length_penalty', id: 'oobaLengthPenalty', label: 'Length Penalty', min: -5, max: 5, step: 0.05, fixed: 2, workingDefault: 1 },
    { kind: 'slider', key: 'top_k', id: 'oobaTopK', label: 'Top K', min: 0, max: 100, step: 1, fixed: undefined, workingDefault: 20 },
    { kind: 'slider', key: 'top_p', id: 'oobaTopP', label: 'Top P', min: 0, max: 1, step: 0.01, fixed: 2, workingDefault: 0.9 },
    { kind: 'slider', key: 'typical_p', id: 'oobaTypicalP', label: 'Typical P', min: 0, max: 1, step: 0.01, fixed: 2, workingDefault: 1 },
    { kind: 'slider', key: 'top_a', id: 'oobaTopA', label: 'Top A', min: 0, max: 1, step: 0.01, fixed: 2, workingDefault: 0 },
    { kind: 'slider', key: 'no_repeat_ngram_size', id: 'oobaNoRepeatNgram', label: 'No Repeat n-gram Size', min: 0, max: 20, step: 1, fixed: undefined, workingDefault: 0 },
    { kind: 'check', key: 'do_sample', label: 'Do Sample', workingDefault: true },
    { kind: 'check', key: 'add_bos_token', label: 'Add BOS Token', workingDefault: true },
    { kind: 'check', key: 'ban_eos_token', label: 'Ban EOS Token', workingDefault: false },
    { kind: 'check', key: 'skip_special_tokens', label: 'Skip Special Tokens', workingDefault: true },
    { kind: 'marker', marker: 'localStopStrings' },
    { kind: 'marker', marker: 'chatFormat' },
    { kind: 'nestedCheck', key: 'useName', subContainer: 'formating', labelKey: 'useNamePrefix', workingDefault: false },
] as const satisfies readonly OobaParamRow[];

// The rows that are stored leaves of `ooba`, in the same order.
export const OOBA_LEAF_ROWS: readonly OobaLeafRow[] = (OOBA_PARAM_ROWS as readonly OobaParamRow[]).filter((row): row is OobaLeafRow => row.kind !== 'marker');

// The parameter block belongs to the models whose parameter block carries the chat format with the Ooba sampling fields.
export function showsOobaParams(aiModel: string): boolean {
    return isOobaParamsModel(aiModel);
}

// The custom stop strings show for the Ooba parameter models and for `ooba` itself.
export function showsLocalStopStrings(aiModel: string): boolean {
    return isOobaParamsModel(aiModel) || isOobaModel(aiModel);
}

// ---- Arguments (`Database.reverseProxyOobaArgs`) -----------------------------------------------------------------

// The text an argument row shows as its label: a localized prose key, or the argument's own name.
export type OobaArgLabelKey = 'userPrefix' | 'botPrefix' | 'systemPrefix' | 'systemMessage' | 'startMessage';

export interface OobaArgRow {
    key: Exclude<keyof OobaChatCompletionRequestParams, 'mode' | 'turn_template' | 'preset' | 'seed'>;
    kind: 'text' | 'number' | 'bool';
    // The modes the row shows in; a row of every mode is a common row.
    modes: readonly OobaArgMode[];
    labelKey: OobaArgLabelKey | null;
}

const ALL_MODES: readonly OobaArgMode[] = ['instruct', 'chat', 'chat-instruct'];
const INSTRUCT_ONLY: readonly OobaArgMode[] = ['instruct'];
const CHAT_MODES: readonly OobaArgMode[] = ['chat', 'chat-instruct'];
const CHAT_INSTRUCT_ONLY: readonly OobaArgMode[] = ['chat-instruct'];

function commonRow<K extends OobaArgRow['key'], T extends OobaArgRow['kind']>(key: K, kind: T) {
    return { key, kind, modes: ALL_MODES, labelKey: null } as const;
}

// In the order of the classic block.
export const OOBA_ARG_ROWS = [
    { key: 'name1_instruct', kind: 'text', modes: INSTRUCT_ONLY, labelKey: 'userPrefix' },
    { key: 'name2_instruct', kind: 'text', modes: INSTRUCT_ONLY, labelKey: 'botPrefix' },
    { key: 'context_instruct', kind: 'text', modes: INSTRUCT_ONLY, labelKey: 'systemPrefix' },
    { key: 'system_message', kind: 'text', modes: INSTRUCT_ONLY, labelKey: 'systemMessage' },
    { key: 'name1', kind: 'text', modes: CHAT_MODES, labelKey: 'userPrefix' },
    { key: 'name2', kind: 'text', modes: CHAT_MODES, labelKey: 'botPrefix' },
    { key: 'context', kind: 'text', modes: CHAT_MODES, labelKey: 'systemPrefix' },
    { key: 'greeting', kind: 'text', modes: CHAT_MODES, labelKey: 'startMessage' },
    { key: 'chat_instruct_command', kind: 'text', modes: CHAT_INSTRUCT_ONLY, labelKey: null },
    commonRow('tokenizer', 'text'),
    commonRow('min_p', 'number'),
    commonRow('top_k', 'number'),
    commonRow('repetition_penalty', 'number'),
    commonRow('repetition_penalty_range', 'number'),
    commonRow('typical_p', 'number'),
    commonRow('tfs', 'number'),
    commonRow('top_a', 'number'),
    commonRow('epsilon_cutoff', 'number'),
    commonRow('eta_cutoff', 'number'),
    commonRow('guidance_scale', 'number'),
    commonRow('penalty_alpha', 'number'),
    commonRow('mirostat_mode', 'number'),
    commonRow('mirostat_tau', 'number'),
    commonRow('mirostat_eta', 'number'),
    commonRow('encoder_repetition_penalty', 'number'),
    commonRow('no_repeat_ngram_size', 'number'),
    commonRow('min_length', 'number'),
    commonRow('num_beams', 'number'),
    commonRow('length_penalty', 'number'),
    commonRow('truncation_length', 'number'),
    commonRow('max_tokens_second', 'number'),
    commonRow('negative_prompt', 'text'),
    commonRow('custom_token_bans', 'text'),
    commonRow('grammar_string', 'text'),
    commonRow('temperature_last', 'bool'),
    commonRow('do_sample', 'bool'),
    commonRow('early_stopping', 'bool'),
    commonRow('auto_max_new_tokens', 'bool'),
    commonRow('ban_eos_token', 'bool'),
    commonRow('add_bos_token', 'bool'),
    commonRow('skip_special_tokens', 'bool'),
] as const satisfies readonly OobaArgRow[];

export interface OobaArgModeRow {
    key: 'mode';
    options: readonly { value: OobaArgMode; label: string }[];
    // The mode a block without a stored mode reads as.
    fallback: OobaArgMode;
}

export const OOBA_ARG_MODE_ROW: OobaArgModeRow = {
    key: 'mode',
    options: [
        { value: 'instruct', label: 'Instruct' },
        { value: 'chat', label: 'Chat' },
        { value: 'chat-instruct', label: 'Chat-Instruct' },
    ],
    fallback: 'instruct',
};

// Whether a row belongs to one of the modes only; the instruction-mode block hides these and the mode select.
export function isOobaArgModeRow(row: OobaArgRow): boolean {
    return row.modes.length < ALL_MODES.length;
}

// The argument block shows for the Ooba model, and for a reverse proxy while the Ooba switch is on.
export function showsOobaArgs(aiModel: string, reverseProxyOobaMode: boolean): boolean {
    return (reverseProxyOobaMode && aiModel === 'reverse_proxy') || aiModel === 'ooba';
}

// `ooba` takes its prompt format from the chat format block, so its argument block has no mode.
export function oobaArgsInstructionMode(aiModel: string): boolean {
    return isOobaModel(aiModel);
}

// The mode-independent rows, plus the rows of `mode` unless the block is in instruction mode.
export function oobaArgRowsForMode(instructionMode: boolean, mode: OobaArgMode): readonly OobaArgRow[] {
    const rows: readonly OobaArgRow[] = OOBA_ARG_ROWS;
    return instructionMode ? rows.filter((row) => !isOobaArgModeRow(row)) : rows.filter((row) => row.modes.includes(mode));
}

// The rows the block shows for the model pair and the stored mode; none while the block itself is hidden.
export function oobaArgRowsFor(aiModel: string, reverseProxyOobaMode: boolean, mode: OobaArgMode): readonly OobaArgRow[] {
    if (!showsOobaArgs(aiModel, reverseProxyOobaMode)) {
        return [];
    }
    return oobaArgRowsForMode(oobaArgsInstructionMode(aiModel), mode);
}

// The text a row shows as its label, given the localized prose texts.
export function oobaArgLabel(row: OobaArgRow, texts: Readonly<Record<OobaArgLabelKey, string>>): string {
    return row.labelKey === null ? row.key : texts[row.labelKey];
}

// ---- Optional encoding -------------------------------------------------------------------------------------------

export type OptionalKind = 'text' | 'number' | 'bool';
export type OptionalValue = string | number | boolean | null | undefined;

// An optional argument is off while it is `null` (what the page writes) or missing; the request then leaves it out.
export const OPTIONAL_OFF = null;

export function isOptionalOff(value: OptionalValue): value is null | undefined {
    return value === null || value === undefined;
}

// The value switching an optional argument on starts from.
export function optionalOnValue(kind: OptionalKind): string | number | boolean {
    if (kind === 'number') {
        return 0;
    }
    if (kind === 'bool') {
        return false;
    }
    return '';
}

// ---- Closure -----------------------------------------------------------------------------------------------------

// Every stored key has a row or an explicit reason it has none, so no key is left without an editor by accident.
// The leaves below are configured elsewhere or never edited as an Ooba parameter.
type OobaLeafKey = Extract<(typeof OOBA_PARAM_ROWS)[number], { key: string; kind: 'slider' | 'check' }>['key'];
type OobaParamNoEditor = 'max_new_tokens' | 'temperature' | 'encoder_repetition_penalty' | 'min_length' | 'num_beams' | 'penalty_alpha' | 'early_stopping' | 'seed' | 'truncation_length' | 'tfs' | 'epsilon_cutoff' | 'eta_cutoff';
const oobaParamsCovered: [Exclude<keyof OobaSettings, OobaLeafKey | OobaParamNoEditor | 'formating'>] extends [never] ? true : never = true;
void oobaParamsCovered;
type OobaFormatingNoEditor = 'header' | 'systemPrefix' | 'userPrefix' | 'assistantPrefix' | 'seperator';
const oobaFormatingCovered: [Exclude<keyof OobaSettings['formating'], 'useName' | OobaFormatingNoEditor>] extends [never] ? true : never = true;
void oobaFormatingCovered;
type OobaArgNoEditor = 'mode' | 'turn_template' | 'preset' | 'seed';
const oobaArgsCovered: [Exclude<keyof OobaChatCompletionRequestParams, (typeof OOBA_ARG_ROWS)[number]['key'] | OobaArgNoEditor>] extends [never] ? true : never = true;
void oobaArgsCovered;

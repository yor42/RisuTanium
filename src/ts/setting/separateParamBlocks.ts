/**
 * Separate parameter blocks
 *
 * The rows of one separate-parameters block (`SeparateParameters`), the purposes that own such a block, the clamps a written
 * value goes through and the validator of an imported block file. The classic editor (AllSeperateParameters and its Claude
 * thinking part) and the Studio preset form render from these rows, so a parameter has one id, one label, one range and one
 * visibility rule wherever it shows. The module imports no runtime language table and no database runtime value: labels are
 * language keys or literals that the caller resolves, and the stored shapes are read as types only.
 */

import type { languageEnglish } from '../../lang/en';
import type { LLMParameter } from '../process/request/shared';
import type { SeparateParameters } from '../storage/database.svelte';
import type { BlockParameter } from '../storage/taskParameterModes';
import { LLMFlags } from '../model/types';

type LanguageKey = { [K in keyof typeof languageEnglish]: (typeof languageEnglish)[K] extends string ? K : never }[keyof typeof languageEnglish] & string;

// A label is a language key (with the text classic falls back to when the key has no text) or a literal that is never translated.
export type SepLabel = { key: LanguageKey; fallback?: string } | { literal: string };

export interface SepOption<V> {
    value: V;
    label: SepLabel;
}

// What the rows read of a resolved model: its parameter names and flags.
export interface SepModelInfo {
    parameters: readonly LLMParameter[];
    flags: readonly number[];
}

export type SepNumberKey = BlockParameter;
export type SepTextKey = 'thinking_type' | 'adaptive_thinking_effort' | 'deepseek_thinking_type' | 'deepseek_reasoning_effort';
export type SepRowKey = SepNumberKey | SepTextKey;
// The numbers the segmented controls hold; every other number key is a slider.
type SepSegmentedKey = 'reasoning_effort' | 'verbosity';
export type SepSliderKey = Exclude<SepNumberKey, SepSegmentedKey>;

export interface SepSliderRow {
    kind: 'slider';
    key: SepSliderKey;
    // The suffix of the label element id, appended to the page's own id prefix.
    id: string;
    label: SepLabel;
    min: number;
    max: number;
    // Exactly one of `step` and `multiple` is set, as the classic slider is configured.
    step?: number;
    multiple?: number;
    // Decimals the slider shows; absent for whole numbers, as classic leaves them unset.
    fixed?: number;
    disableable: true;
    visible: (info: SepModelInfo, block: SeparateParameters) => boolean;
}

export interface SepSegmentedRow {
    kind: 'segmented';
    key: SepSegmentedKey;
    label: SepLabel;
    options: (info: SepModelInfo) => readonly SepOption<number>[];
    visible: (info: SepModelInfo, block: SeparateParameters) => boolean;
}

export interface SepSelectRow {
    kind: 'select';
    key: SepTextKey;
    id: string;
    label: SepLabel;
    options: (info: SepModelInfo) => readonly SepOption<string>[];
    visible: (info: SepModelInfo, block: SeparateParameters) => boolean;
}

export type SepRow = SepSliderRow | SepSegmentedRow | SepSelectRow;

const always = (): boolean => true;
const hasParameter = (info: SepModelInfo, name: LLMParameter): boolean => info.parameters.includes(name);
const hasXHighEffort = (info: SepModelInfo): boolean => info.flags.includes(LLMFlags.claudeXHighEffort);
const hasReasoningEffort = (info: SepModelInfo): boolean =>
    hasParameter(info, 'reasoning_effort') ||
    hasParameter(info, 'reasoning_effort_min_medium') ||
    hasParameter(info, 'reasoning_effort_none') ||
    hasParameter(info, 'reasoning_effort_xhigh') ||
    hasParameter(info, 'reasoning_effort_max');

// In the order of the classic editor.
export const SEP_PARAM_ROWS: readonly SepRow[] = [
    { kind: 'slider', key: 'temperature', id: 'temperature', label: { key: 'temperature' }, min: 0, max: 200, multiple: 0.01, fixed: 2, disableable: true, visible: (info) => hasParameter(info, 'temperature') },
    { kind: 'slider', key: 'top_k', id: 'top-k', label: { literal: 'Top K' }, min: 0, max: 100, step: 1, disableable: true, visible: always },
    { kind: 'slider', key: 'repetition_penalty', id: 'repetition-penalty', label: { literal: 'Repetition Penalty' }, min: 0, max: 2, step: 0.01, fixed: 2, disableable: true, visible: always },
    { kind: 'slider', key: 'min_p', id: 'min-p', label: { literal: 'Min P' }, min: 0, max: 1, step: 0.01, fixed: 2, disableable: true, visible: always },
    { kind: 'slider', key: 'top_a', id: 'top-a', label: { literal: 'Top A' }, min: 0, max: 1, step: 0.01, fixed: 2, disableable: true, visible: always },
    { kind: 'slider', key: 'top_p', id: 'top-p', label: { literal: 'Top P' }, min: 0, max: 1, step: 0.01, fixed: 2, disableable: true, visible: always },
    { kind: 'slider', key: 'frequency_penalty', id: 'frequency-penalty', label: { key: 'frequencyPenalty' }, min: 0, max: 200, step: 0.01, fixed: 2, disableable: true, visible: always },
    { kind: 'slider', key: 'presence_penalty', id: 'presence-penalty', label: { key: 'presensePenalty' }, min: 0, max: 200, step: 0.01, fixed: 2, disableable: true, visible: always },
    {
        kind: 'select', key: 'thinking_type', id: 'thinkingType', label: { key: 'thinkingType', fallback: 'Thinking Mode' },
        options: () => [
            { value: 'off', label: { key: 'optOff' } },
            { value: 'budget', label: { key: 'optBudgetManualTokens' } },
            { value: 'adaptive', label: { key: 'optAdaptive' } },
        ],
        visible: always,
    },
    { kind: 'slider', key: 'thinking_tokens', id: 'thinkingTokens', label: { key: 'thinkingTokens' }, min: 0, max: 64000, step: 200, fixed: 0, disableable: true, visible: (_info, block) => block.thinking_type === 'budget' },
    {
        kind: 'select', key: 'adaptive_thinking_effort', id: 'adaptiveEffort', label: { key: 'adaptiveThinkingEffort', fallback: 'Adaptive Thinking Effort' },
        options: (info) => [
            { value: 'low', label: { key: 'optLow' } },
            { value: 'medium', label: { key: 'optMedium' } },
            { value: 'high', label: { key: 'optHigh' } },
            ...(hasXHighEffort(info) ? [{ value: 'xhigh', label: { literal: 'XHigh' } }] : []),
            { value: 'max', label: { key: 'max' } },
        ],
        visible: (_info, block) => block.thinking_type === 'adaptive',
    },
    {
        kind: 'select', key: 'deepseek_thinking_type', id: 'deepseekThinking', label: { literal: 'DeepSeek Thinking Mode' },
        options: () => [
            { value: 'off', label: { key: 'optOff' } },
            { value: 'enabled', label: { key: 'optEnabled' } },
        ],
        visible: (_info, block) => block.deepseek_thinking_type !== undefined,
    },
    {
        kind: 'select', key: 'deepseek_reasoning_effort', id: 'deepseekEffort', label: { literal: 'DeepSeek Reasoning Effort' },
        options: () => [
            { value: 'low', label: { key: 'optLow' } },
            { value: 'high', label: { key: 'optHigh' } },
            { value: 'max', label: { key: 'max' } },
        ],
        visible: (_info, block) => block.deepseek_thinking_type === 'enabled',
    },
    {
        kind: 'segmented', key: 'reasoning_effort', label: { literal: 'Reasoning Effort' },
        options: (info): SepOption<number>[] => {
            const lowest: SepLabel = hasParameter(info, 'reasoning_effort_none') ? { key: 'none' } : { key: 'optMinimal' };
            return [
                ...(!hasParameter(info, 'reasoning_effort_min_medium') ? [{ value: -1, label: lowest }] : []),
                ...(!hasParameter(info, 'reasoning_effort_min_medium') ? [{ value: 0, label: { key: 'optLow' as const } }] : []),
                { value: 1, label: { key: 'optMedium' } },
                { value: 2, label: { key: 'optHigh' } },
                ...(hasParameter(info, 'reasoning_effort_xhigh') ? [{ value: 3, label: { literal: 'XHigh' } }] : []),
                ...(hasParameter(info, 'reasoning_effort_max') ? [{ value: 4, label: { literal: 'Max' } }] : []),
            ];
        },
        visible: hasReasoningEffort,
    },
    {
        kind: 'segmented', key: 'verbosity', label: { literal: 'Verbosity' },
        options: () => [
            { value: 0, label: { key: 'optLow' } },
            { value: 1, label: { key: 'optMedium' } },
            { value: 2, label: { key: 'optHigh' } },
        ],
        visible: (info) => hasParameter(info, 'verbosity'),
    },
];

export const SEP_ROW_KEYS: readonly SepRowKey[] = SEP_PARAM_ROWS.map((row) => row.key);

// The row of a key. Every key has one (a unit test pins the keys), so the lookup never misses.
export type SepRowOf<K extends SepRowKey> = K extends SepTextKey ? SepSelectRow : K extends SepSegmentedKey ? SepSegmentedRow : SepSliderRow;

export function sepRow<K extends SepRowKey>(key: K): SepRowOf<K> {
    const row = SEP_PARAM_ROWS.find((candidate) => candidate.key === key);
    if (row === undefined) {
        throw new Error(`No separate parameter row for ${key}`);
    }
    return row as SepRowOf<K>;
}

// The rows classic renders in the Claude thinking part, between the sampling sliders and the reasoning effort.
export const SEP_THINKING_KEYS: readonly SepRowKey[] = ['thinking_type', 'thinking_tokens', 'adaptive_thinking_effort', 'deepseek_thinking_type', 'deepseek_reasoning_effort'];

// The text of a label: the language text of a key (its fallback when the table has none) or the literal.
export function sepLabelText(label: SepLabel, table: Readonly<Record<LanguageKey, string>>): string {
    return 'literal' in label ? label.literal : table[label.key] ?? label.fallback ?? '';
}

// The four selects: no request reads them, so a row for one is shown with the "not used" note.
export const SEP_NOT_SENT_KEYS: readonly SepRowKey[] = ['thinking_type', 'adaptive_thinking_effort', 'deepseek_thinking_type', 'deepseek_reasoning_effort'];

// The scaled keys: a stored `null` is sent as 0 (on at 0), where it is skipped (off) for every other slider key.
export const NULL_SENDS_ZERO: readonly SepNumberKey[] = ['temperature', 'frequency_penalty', 'presence_penalty'];

// ---- Purposes ------------------------------------------------------------------------------------------------------

export type SepTaskPurpose = 'memory' | 'emotion' | 'translate' | 'otherAx';
export type SepPurpose = SepTaskPurpose | 'overrides';

export interface SepPurposeEntry {
    purpose: SepPurpose;
    // The purpose segment of a Studio value-row path (`presetSepParam<Purpose><Key>`).
    pathName: 'Memory' | 'Emotion' | 'Translate' | 'OtherAx' | 'Overrides';
    label: SepLabel;
    // The four tasks own a mode; `overrides` is a per-model map without one.
    task: boolean;
}

export const SEP_PURPOSES = [
    { purpose: 'memory', pathName: 'Memory', label: { key: 'longTermMemory' }, task: true },
    { purpose: 'emotion', pathName: 'Emotion', label: { key: 'emotionImage' }, task: true },
    { purpose: 'translate', pathName: 'Translate', label: { key: 'translator' }, task: true },
    { purpose: 'otherAx', pathName: 'OtherAx', label: { key: 'others' }, task: true },
    { purpose: 'overrides', pathName: 'Overrides', label: { literal: 'overrides' }, task: false },
] as const satisfies readonly SepPurposeEntry[];

// The model a purpose's rows are judged against: the slot's own model, else the sub model; `overrides` is the literal.
export function sepPurposeModel(purpose: SepPurpose, seperateModels: { readonly [slot: string]: unknown } | null | undefined, subModel: string): string {
    if (purpose === 'overrides') {
        return 'overrides';
    }
    const stored: unknown = seperateModels?.[purpose];
    return (typeof stored === 'string' && stored !== '' ? stored : '') || subModel;
}

// ---- Clamps --------------------------------------------------------------------------------------------------------

// Without the max parameter a 4 steps down to a 3 when xhigh exists, else a 2; without the xhigh parameter a 3 is a 2; with `reasoning_effort_min_medium` anything below 1 is a 1. `Number` keeps classic's
// coercion, which turns `null` into 1 there; `undefined` and NaN compare false and pass through.
export function clampReasoningEffort<T extends number | null | undefined>(value: T, parameters: readonly LLMParameter[]): T | number {
    let next: T | number = value;
    if (!parameters.includes('reasoning_effort_max') && next === 4) {
        next = parameters.includes('reasoning_effort_xhigh') ? 3 : 2;
    }
    if (!parameters.includes('reasoning_effort_xhigh') && next === 3) {
        next = 2;
    }
    if (parameters.includes('reasoning_effort_min_medium') && Number(next) < 1) {
        next = 1;
    }
    return next;
}

// A model without the xhigh flag cannot take 'xhigh'.
export function clampAdaptiveEffort<T extends string | null | undefined>(value: T, xhighAllowed: boolean): T | 'high' {
    return value === 'xhigh' && !xhighAllowed ? 'high' : value;
}

export type SepValue = number | string | null | undefined;

// The Studio write and import path: only a number `reasoning_effort` and a string `adaptive_thinking_effort` are clamped.
// `null` and every other value pass untouched, so a stored `null` is never rewritten.
export function clampForStudio(key: SepRowKey, value: SepValue, info: SepModelInfo): SepValue {
    if (key === 'reasoning_effort' && typeof value === 'number') {
        return clampReasoningEffort(value, info.parameters);
    }
    if (key === 'adaptive_thinking_effort' && typeof value === 'string') {
        return clampAdaptiveEffort(value, hasXHighEffort(info));
    }
    return value;
}

// ---- Import --------------------------------------------------------------------------------------------------------

export interface SepParamsParsed {
    // The row keys the file holds, in classic row order: a finite number or `null` for a number key, a string for a select key.
    values: Partial<Record<SepRowKey, number | string | null>>;
    // Accepted and never written (the block's own value stays).
    outputImageModal?: boolean;
}

export type SepParamsResult = { ok: true; parsed: SepParamsParsed } | { ok: false };

const FILE_KEYS: ReadonlySet<string> = new Set<string>([...SEP_ROW_KEYS, 'outputImageModal']);

// A file is accepted only when it is a JSON object whose every key is a member of `SeparateParameters`, each number key holds
// a finite number or `null`, each select key a string and `outputImageModal` a boolean. Any other file is refused whole.
export function parseSepParamsFile(text: string): SepParamsResult {
    let root: unknown;
    try {
        root = JSON.parse(text);
    } catch {
        return { ok: false };
    }
    if (typeof root !== 'object' || root === null || Array.isArray(root)) {
        return { ok: false };
    }
    const record: { readonly [key: string]: unknown } = root as { readonly [key: string]: unknown };
    for (const key of Object.keys(record)) {
        if (!FILE_KEYS.has(key)) {
            return { ok: false };
        }
    }
    const values: Partial<Record<SepRowKey, number | string | null>> = {};
    for (const row of SEP_PARAM_ROWS) {
        if (!Object.hasOwn(record, row.key)) {
            continue;
        }
        const value = record[row.key];
        if (row.kind === 'select') {
            if (typeof value !== 'string') {
                return { ok: false };
            }
            values[row.key] = value;
        } else if (value === null) {
            values[row.key] = null;
        } else if (typeof value === 'number' && Number.isFinite(value)) {
            values[row.key] = value;
        } else {
            return { ok: false };
        }
    }
    if (!Object.hasOwn(record, 'outputImageModal')) {
        return { ok: true, parsed: { values } };
    }
    const outputImageModal = record.outputImageModal;
    if (typeof outputImageModal !== 'boolean') {
        return { ok: false };
    }
    return { ok: true, parsed: { values, outputImageModal } };
}

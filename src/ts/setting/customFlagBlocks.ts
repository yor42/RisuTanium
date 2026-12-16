/**
 * Custom flag rows
 *
 * The flag buttons of the classic Bot Settings custom flags block (`Database.customFlags`, shown while
 * `Database.enableCustomFlags` is on), the rule that shows them and the toggle that edits the stored list. The label of a
 * button is the raw `LLMFlags` key name, untranslated. The module imports only the flag table (a leaf), never the model
 * list.
 */

import { LLMFlags } from '../model/types';

export interface CustomFlagRow {
    name: keyof typeof LLMFlags;
    flag: number;
}

// In the order of the classic block.
export const CUSTOM_FLAG_ROWS = [
    { name: 'hasImageInput', flag: 0 },
    { name: 'hasImageOutput', flag: 1 },
    { name: 'hasAudioInput', flag: 2 },
    { name: 'hasAudioOutput', flag: 3 },
    { name: 'hasPrefill', flag: 4 },
    { name: 'hasFullSystemPrompt', flag: 6 },
    { name: 'hasFirstSystemPrompt', flag: 7 },
    { name: 'hasStreaming', flag: 8 },
    { name: 'requiresAlternateRole', flag: 9 },
    { name: 'mustStartWithUserInput', flag: 10 },
    { name: 'hasVideoInput', flag: 12 },
    { name: 'OAICompletionTokens', flag: 13 },
    { name: 'DeveloperRole', flag: 14 },
    { name: 'geminiThinking', flag: 15 },
    { name: 'geminiBlockOff', flag: 16 },
    { name: 'deepSeekPrefix', flag: 17 },
    { name: 'deepSeekThinkingInput', flag: 18 },
    { name: 'deepSeekThinkingOutput', flag: 19 },
    { name: 'noCivilIntegrity', flag: 20 },
    { name: 'claudeThinking', flag: 21 },
    { name: 'claudeAdaptiveThinking', flag: 22 },
    { name: 'claudeXHighEffort', flag: 23 },
    { name: 'deepSeekThinkingToggle', flag: 24 },
    { name: 'claudeMidSystem', flag: 1000 },
    { name: 'kimiK3PreservedThinking', flag: 1001 },
] as const satisfies readonly CustomFlagRow[];

// The flags the classic block has no button for; a stored entry for one of them is kept as an unknown entry.
export const NO_CUSTOM_FLAG_BUTTONS = [
    'hasCache',
    'poolSupported',
    'noStructuredOutput',
    'geminiThinkingNoMinimal',
    'claudeThinkingOnByDefault',
    'claudeThinkingAlwaysOn',
] as const satisfies readonly (keyof typeof LLMFlags)[];

// The buttons show only while the switch is on; the stored list is never touched by showing or hiding them.
export function customFlagRowsFor(enabled: boolean): readonly CustomFlagRow[] {
    return enabled ? CUSTOM_FLAG_ROWS : [];
}

// A present flag leaves with every equal entry; an absent flag is appended. Unknown entries and the order of the rest stay.
export function toggledFlags(list: readonly number[], flag: number): number[] {
    return list.includes(flag) ? list.filter((entry) => entry !== flag) : [...list, flag];
}

// ---- Closure -----------------------------------------------------------------------------------------------------

// Every flag has a button or an explicit reason it has none, and every row names a flag. The value of each row is checked by the runtime closure test.
type RowName = (typeof CUSTOM_FLAG_ROWS)[number]['name'];
type NoButtonName = (typeof NO_CUSTOM_FLAG_BUTTONS)[number];
const flagsCovered: [Exclude<keyof typeof LLMFlags, RowName | NoButtonName>] extends [never] ? true : never = true;
void flagsCovered;
const rowsValid: [Exclude<RowName, keyof typeof LLMFlags>] extends [never] ? true : never = true;
void rowsValid;

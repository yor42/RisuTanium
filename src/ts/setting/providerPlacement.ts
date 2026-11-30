/**
 * Provider block placement
 *
 * Which provider blocks (chat format, reverse-proxy rows, the OpenRouter request model and provider lists) a model
 * shows. The classic Bot Settings page and the Studio preset form call these with the model names they hold, so both
 * place a block for the same models. The functions take
 * plain strings and read nothing else; `LLMFormat` comes from the light `types` module (not the model list, which a
 * page importing this module would otherwise load) and is read only when the format list is asked for, because several
 * tests replace the model modules and a read at module load would throw there.
 */

import { LLMFormat } from '../model/types';
import type { ModelGridPinnedItem } from '../model/modelGrid';
import type { Database } from '../storage/database.svelte';

export function isHordeKoboldModel(aiModel: string): boolean {
    return aiModel.startsWith('horde') || aiModel === 'kobold';
}

// The models whose parameter block carries the chat format with the separate Ooba sampling fields.
export function isOobaParamsModel(aiModel: string): boolean {
    return aiModel === 'textgen_webui' || aiModel === 'mancer' || aiModel.startsWith('local_') || aiModel.startsWith('hf:::');
}

export function isOobaModel(aiModel: string): boolean {
    return aiModel === 'ooba';
}

export function isOpenrouterModel(aiModel: string): boolean {
    return aiModel.startsWith('openrouter');
}

// The reverse-proxy rows follow the main model or the sub model.
export function isReverseProxyModel(aiModel: string, subModel: string): boolean {
    return aiModel === 'reverse_proxy' || subModel === 'reverse_proxy';
}

// Whether the model shows the chat format (template choice, and the Jinja text for the custom template). OpenRouter
// shows it only while its instruct prompt is on; a reverse proxy never does, whatever the Ooba switch says.
export function showsChatFormat(aiModel: string, useInstructPrompt: boolean): boolean {
    return isHordeKoboldModel(aiModel)
        || isOobaParamsModel(aiModel)
        || isOobaModel(aiModel)
        || (isOpenrouterModel(aiModel) && useInstructPrompt);
}

export interface ReverseProxyApiFormat {
    value: number;
    label: string;
}

// The request formats a reverse proxy may speak, in the order the classic select lists them.
export function reverseProxyApiFormats(): readonly ReverseProxyApiFormat[] {
    return [
        { value: LLMFormat.OpenAICompatible, label: 'OpenAI Compatible' },
        { value: LLMFormat.OpenAIResponseAPI, label: 'OpenAI Response API' },
        { value: LLMFormat.Anthropic, label: 'Anthropic Claude' },
        { value: LLMFormat.Mistral, label: 'Mistral' },
        { value: LLMFormat.GoogleCloud, label: 'Google Cloud' },
        { value: LLMFormat.Cohere, label: 'Cohere' },
    ];
}

// The OpenRouter request model shows for the exact model `openrouter`, as the main or the sub model.
export function showsOpenrouterRequestModel(aiModel: string, subModel: string): boolean {
    return aiModel === 'openrouter' || subModel === 'openrouter';
}

// The provider lists (order, only, ignore) follow the main model only, and every `openrouter*` model shows them.
export function showsOpenrouterProviderLists(aiModel: string): boolean {
    return isOpenrouterModel(aiModel);
}

// The models the request model grid offers first. A fresh array on every call, so a caller never shares one.
export function openrouterPinnedItems(): ModelGridPinnedItem[] {
    return [
        { id: 'risu/free', displayName: 'Free Auto', providerName: 'Risu' },
        { id: 'openrouter/auto', displayName: 'OpenRouter Auto', providerName: 'OpenRouter' },
    ];
}

export interface OpenrouterRow {
    id: string;
    field: string;
    container: string | null;
    labelKey: string;
    helpKey: string | null;
    shown: (aiModel: string, subModel: string) => boolean;
}

// The request model row has no help entry; its label is the Studio preset form's own text.
export const OPENROUTER_REQUEST_MODEL_ROW = {
    id: 'requestModel',
    field: 'openrouterRequestModel',
    container: null,
    labelKey: 'studioPresetOpenrouterModel',
    helpKey: null,
    shown: showsOpenrouterRequestModel,
} as const satisfies OpenrouterRow;

// The provider lists live in the `openrouterProvider` container, in the order the classic page lists them.
export const OPENROUTER_LIST_ROWS = [
    {
        id: 'order',
        field: 'order',
        container: 'openrouterProvider',
        labelKey: 'openRouterProviderOrder',
        helpKey: 'openRouterProviderOrder',
        shown: (aiModel: string) => showsOpenrouterProviderLists(aiModel),
    },
    {
        id: 'only',
        field: 'only',
        container: 'openrouterProvider',
        labelKey: 'openRouterProviderOnly',
        helpKey: 'openRouterProviderOnly',
        shown: (aiModel: string) => showsOpenrouterProviderLists(aiModel),
    },
    {
        id: 'ignore',
        field: 'ignore',
        container: 'openrouterProvider',
        labelKey: 'openRouterProviderIgnore',
        helpKey: 'openRouterProviderIgnore',
        shown: (aiModel: string) => showsOpenrouterProviderLists(aiModel),
    },
] as const satisfies readonly OpenrouterRow[];

export const OPENROUTER_ROWS = [OPENROUTER_REQUEST_MODEL_ROW, ...OPENROUTER_LIST_ROWS] as const;

// Every key of the stored `openrouterProvider` container has a list row, so no key is left without an editor.
type OpenrouterListField = (typeof OPENROUTER_LIST_ROWS)[number]['field'];
const openrouterContainerCovered: [Exclude<keyof Database['openrouterProvider'], OpenrouterListField>] extends [never] ? true : never = true;
void openrouterContainerCovered;

// The rows the model pair shows, in display order.
export function openrouterRowsFor(aiModel: string, subModel: string): readonly (typeof OPENROUTER_ROWS)[number][] {
    return OPENROUTER_ROWS.filter((row) => row.shown(aiModel, subModel));
}

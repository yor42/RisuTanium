/**
 * Provider block placement
 *
 * Which provider blocks (chat format, reverse-proxy rows) a model shows. The classic Bot Settings page and the Studio
 * preset form call these with the model names they hold, so both place a block for the same models. The functions take
 * plain strings and read nothing else; `LLMFormat` is read only when the format list is asked for, because several
 * tests replace the model modules and a read at module load would throw there.
 */

import { LLMFormat } from '../model/modellist';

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

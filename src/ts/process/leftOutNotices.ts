import { language } from '../../lang'
import { LLMFormat } from '../model/types'

/**
 * Notices for something the user turned on or attached that a model did not receive as such. Each shows once per model until
 * the app restarts, so it explains the behavior without repeating on every message.
 */

/** The formats whose requests never carry tools. Plugin models have a notice of their own. */
const FORMATS_WITHOUT_TOOLS: ReadonlySet<LLMFormat> = new Set([
    LLMFormat.Mistral, LLMFormat.Ollama, LLMFormat.Cohere, LLMFormat.NovelAI, LLMFormat.NovelList, LLMFormat.Kobold, LLMFormat.Ooba,
    LLMFormat.OobaLegacy, LLMFormat.Horde, LLMFormat.WebLLM, LLMFormat.OpenAILegacyInstruct, LLMFormat.NanoGPTLegacy, LLMFormat.AWSBedrockClaude,
])

const shown = new Set<string>()

async function toastOnce(key: string, text: () => string): Promise<void> {
    if (shown.has(key)) {
        return
    }
    shown.add(key)
    const { alertToast } = await import('../alert')
    alertToast(text())
}

/** Says that the tools of this main chat request are not sent, when `format`, the one it goes out in, cannot carry them. */
export async function noticeToolsLeftOut(request: { aiModel?: string, mainSend?: boolean, previewBody?: boolean, tools?: readonly unknown[] }, format: LLMFormat): Promise<void> {
    if (request.mainSend === true && !request.previewBody && (request.tools?.length ?? 0) > 0 && FORMATS_WITHOUT_TOOLS.has(format)) {
        await toastOnce(`tools\n${request.aiModel}`, () => language.modelTypeNoTools)
    }
}

/** Says that an attached image went out as a text description, because the model is not marked as able to see images. */
export async function noticeImageDescribed(aiModel: string): Promise<void> {
    await toastOnce(`image\n${aiModel}`, () => language.imageSentAsText)
}

export function resetLeftOutNoticesForTests(): void {
    shown.clear()
}

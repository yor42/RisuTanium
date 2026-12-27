/** The notices for tools and images a model did not receive: only when something was really left out, once per model. */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const alertToast = vi.hoisted(() => vi.fn())
vi.mock('../../alert', () => ({ alertToast }))

import { language } from '../../../lang'
import { LLMFormat } from '../../model/types'
import { noticeImageDescribed, noticeToolsLeftOut, resetLeftOutNoticesForTests } from '../leftOutNotices'

const request = (over: Partial<Parameters<typeof noticeToolsLeftOut>[0]> = {}) =>
    ({ aiModel: 'm', mainSend: true, previewBody: false, tools: [{}], ...over })

beforeEach(() => {
    alertToast.mockClear()
    resetLeftOutNoticesForTests()
})

describe('tools that a format cannot carry', () => {
    test('one notice per model, however many messages are sent', async () => {
        await noticeToolsLeftOut(request(), LLMFormat.Ollama)
        await noticeToolsLeftOut(request(), LLMFormat.Ollama)
        expect(alertToast.mock.calls).toEqual([[language.modelTypeNoTools]])
        await noticeToolsLeftOut(request({ aiModel: 'other' }), LLMFormat.Ollama)
        expect(alertToast).toHaveBeenCalledTimes(2)
    })

    test('Bedrock drops tools too', async () => {
        await noticeToolsLeftOut(request(), LLMFormat.AWSBedrockClaude)
        expect(alertToast.mock.calls).toEqual([[language.modelTypeNoTools]])
    })

    test.each([
        ['no tools', { tools: [] }, LLMFormat.Ollama],
        ['a side request', { mainSend: undefined }, LLMFormat.Ollama],
        ['a preview', { previewBody: true }, LLMFormat.Ollama],
        ['a format that carries tools', {}, LLMFormat.OpenAICompatible],
        ['a plugin model, which has its own notice', {}, LLMFormat.Plugin],
    ])('none for %s', async (_name, over, format) => {
        await noticeToolsLeftOut(request(over), format)
        expect(alertToast).not.toHaveBeenCalled()
    })
})

test('an image sent as text is named once per model, apart from the tools notice', async () => {
    await noticeToolsLeftOut(request(), LLMFormat.Ollama)
    await noticeImageDescribed('m')
    await noticeImageDescribed('m')
    expect(alertToast.mock.calls).toEqual([[language.modelTypeNoTools], [language.imageSentAsText]])
})

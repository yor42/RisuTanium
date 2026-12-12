// The send pipeline (process/index.svelte.ts and the modules only it reaches) and the request pipeline
// (process/request/request.ts and the provider modules only it reaches) load on first use. A type query is not an
// import edge, so this module stays free of both pipelines until a caller loads one.
import { alertError } from '../alert'
import { asError, createChunkLoader, type ChunkLoader } from '../chunkLoader'
import type { requestDataResponse } from './request/request'

export type SendModule = typeof import('./index.svelte')
export type RequestModule = typeof import('./request/request')

const sendLoader = createChunkLoader<SendModule>(() => import('./index.svelte'))
const requestLoader = createChunkLoader<RequestModule>(() => import('./request/request'))

export function loadSendModule(report?: (error: unknown) => void): Promise<SendModule> {
    return sendLoader.load(report)
}

export function peekSendModule(): SendModule | null {
    return sendLoader.peek()
}

export function loadRequestModule(report?: (error: unknown) => void): Promise<RequestModule> {
    return requestLoader.load(report)
}

export function peekRequestModule(): RequestModule | null {
    return requestLoader.peek()
}

type RequestChatData = RequestModule['requestChatData']

// `requestChatData` behind the request chunk. A warm chunk is called in the same turn, with no await added. A chunk that
// fails to load resolves the request's own failure shape, so each caller's provider-failure branch handles it; only that
// load failure is mapped, and the request's own results and rejections pass through unchanged.
export function createRequestCaller(
    loader: ChunkLoader<Pick<RequestModule, 'requestChatData'>>,
    report: (error: unknown) => void,
): (...args: Parameters<RequestChatData>) => Promise<requestDataResponse> {
    return (...args) => {
        const loaded = loader.peek()
        if (loaded) return loaded.requestChatData(...args)
        return loader.load(report).then(
            (module) => module.requestChatData(...args),
            (error: unknown): requestDataResponse => ({ type: 'fail', result: asError(error).message }),
        )
    }
}

export const requestChatDataLazy = createRequestCaller(requestLoader, (error) => alertError(asError(error)))

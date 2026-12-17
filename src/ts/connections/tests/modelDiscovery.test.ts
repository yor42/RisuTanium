import { describe, expect, it, vi } from 'vitest'
import type { Connection } from '../connections'
import type { TestFetcher } from '../connectionTest'
import { discoverModelIds } from '../modelDiscovery'
import { addDiscoveredModelsUnder, customModelsUnder } from '../customModelsUnder'
import type { Database } from 'src/ts/storage/database.svelte'

const conn: Connection = { id: 'c1', name: 'llama.cpp', provider: 'custom', key: '', url: 'http://127.0.0.1:8080/v1/' }
const signal = new AbortController().signal

describe('discoverModelIds', () => {
    it('asks <url>/models without an Authorization header when there is no key', async () => {
        const fetcher = vi.fn<TestFetcher>().mockResolvedValue({ status: 200, data: { data: [{ id: 'a.gguf' }, { id: 'a.gguf' }, { id: 'b' }] } })
        expect(await discoverModelIds(conn, '', fetcher, signal)).toEqual(['a.gguf', 'b'])
        expect(fetcher).toHaveBeenCalledWith('http://127.0.0.1:8080/v1/models', {}, signal)
    })

    it('reads the list beside a full chat URL (what the llama.cpp preset stores)', async () => {
        const fetcher = vi.fn<TestFetcher>().mockResolvedValue({ status: 200, data: { data: [{ id: 'a' }] } })
        expect(await discoverModelIds({ ...conn, url: 'http://127.0.0.1:8080/v1/chat/completions' }, '', fetcher, signal)).toEqual(['a'])
        expect(fetcher).toHaveBeenCalledWith('http://127.0.0.1:8080/v1/models', {}, signal)
    })

    it('sends the first key line as a bearer token and reads a models list of strings', async () => {
        const fetcher = vi.fn<TestFetcher>().mockResolvedValue({ status: 200, data: { models: ['m1'] } })
        expect(await discoverModelIds(conn, 'k1\nk2', fetcher, signal)).toEqual(['m1'])
        expect(fetcher.mock.calls[0][1]).toEqual({ Authorization: 'Bearer k1' })
    })

    it('returns null for a refusal, a failure, a bad body or a non-custom connection', async () => {
        expect(await discoverModelIds(conn, '', async () => ({ status: 401, data: {} }), signal)).toBeNull()
        expect(await discoverModelIds(conn, '', async () => { throw new Error('x') }, signal)).toBeNull()
        expect(await discoverModelIds(conn, '', async () => ({ status: 200, data: 'nope' }), signal)).toBeNull()
        expect(await discoverModelIds({ ...conn, provider: 'openai' }, '', async () => ({ status: 200, data: { data: [] } }), signal)).toBeNull()
        expect(await discoverModelIds({ ...conn, url: 'ftp://x' }, '', async () => ({ status: 200, data: { data: [] } }), signal)).toBeNull()
    })
})

describe('addDiscoveredModelsUnder', () => {
    it('adds only ids the connection has no model for, named by id, under that connection', () => {
        const db = { connections: [conn], customModels: [{ id: 'xcustom:::1', internalId: 'a.gguf', name: 'mine', connectionId: 'c1', tokenizer: 0, format: 0, params: '', flags: [] }] } as unknown as Database
        expect(addDiscoveredModelsUnder(db, 'c1', ['a.gguf', 'b'])).toBe(1)
        expect(customModelsUnder(db, 'c1').map((m) => [m.name, m.internalId])).toEqual([['mine', 'a.gguf'], ['b', 'b']])
        expect(addDiscoveredModelsUnder(db, 'c1', ['b'])).toBe(0)
        expect(addDiscoveredModelsUnder(db, 'missing', ['z'])).toBe(0)
    })
})

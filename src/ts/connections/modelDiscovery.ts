import type { Connection } from './connections'
import type { TestFetcher } from './connectionTest'

/**
 * The model ids a custom endpoint lists at `<url>/models` (the OpenAI-compatible list, which
 * llama-server serves at `/v1/models`). Returns null when the request fails, is refused or the
 * body has no usable list; never throws. Nothing is stored here.
 */
export async function discoverModelIds(
    conn: Connection,
    key: string,
    fetcher: TestFetcher,
    signal: AbortSignal,
): Promise<string[] | null> {
    const base = (conn.url ?? '').trim().replace(/\/+$/, '')
    if (conn.provider !== 'custom' || !/^https?:\/\//i.test(base)) return null
    const first = key.split('\n').map((line) => line.trim()).find((line) => line !== '') ?? ''
    const headers: { [name: string]: string } = first === '' || first.startsWith('${') ? {} : { Authorization: `Bearer ${first}` }
    let reply
    try {
        reply = await fetcher(`${base}/models`, headers, signal)
    } catch {
        return null
    }
    if (reply.status < 200 || reply.status >= 300) return null
    const body: unknown = reply.data
    if (typeof body !== 'object' || body === null) return null
    const list: unknown = (body as { data?: unknown }).data ?? (body as { models?: unknown }).models
    if (!Array.isArray(list)) return null
    const ids: string[] = []
    for (const item of list) {
        const entry: unknown = typeof item === 'string' ? item : (item as { id?: unknown } | null)?.id
        if (typeof entry === 'string' && entry.trim() !== '' && !ids.includes(entry)) ids.push(entry)
    }
    return ids
}

/**
 * The hosted measurement: asks for a yes, reads the key hidden, embeds the synthetic texts and writes the numbers.
 * The key lives only in this process. It is never an argument, an environment variable, a file or part of a message:
 * every message below is fixed text plus, at most, an HTTP status or a network code from a fixed list. Provider replies
 * and exception texts are never printed, because either could repeat the key.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { SETS } from './texts.mjs'
import { cosineMatrix, summarize } from './score.mjs'

/** The request the app sends (contextualEmbedding.ts): Context 4 adds the output options, Context 3 has none. */
export const MODELS = {
    voyageContext3: { api: 'voyage-context-3', options: {}, dimension: 1024 },
    voyageContext4: { api: 'voyage-context-4', options: { output_dimension: 2048, output_dtype: 'float' }, dimension: 2048 },
}

export function requestBody(model, role, texts) {
    return { model: MODELS[model].api, inputs: texts.map((t) => [t]), input_type: role, ...MODELS[model].options }
}

/** A failure whose message is safe to print. */
export class SafeError extends Error {}

const NETWORK_CODES = ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET', 'CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN']
const REQUEST_TIMEOUT_MS = 60_000

function networkMessage(error) {
    if (error?.name === 'TimeoutError') return 'Voyage did not answer within 60 seconds. Nothing was written.'
    const code = error?.cause?.code
    return `The connection to Voyage failed${NETWORK_CODES.includes(code) ? ` (${code})` : ''}. Nothing was written.`
}

function statusMessage(status) {
    if (status === 401 || status === 403) return `Voyage refused the key (HTTP ${status}). Nothing was written. Check the key and run the command again.`
    if (status === 429) return 'Voyage still reports too many requests (HTTP 429). Nothing was written. Wait a few minutes and run the command again.'
    return `Voyage answered with an error (HTTP ${status}). Nothing was written.`
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function embed({ url, key, model, role, texts, retryMs, say }) {
    for (let attempt = 0; ; attempt++) {
        let status, data
        try {
            const response = await fetch(url, {
                method: 'POST',
                redirect: 'error',
                headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(requestBody(model, role, texts)),
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            })
            status = response.status
            if (response.ok) data = await response.json()
            else await response.body?.cancel()
        } catch (error) {
            if (error instanceof SyntaxError) throw new SafeError('Voyage sent a reply that is not JSON. Nothing was written.')
            throw new SafeError(networkMessage(error))
        }
        if (status === 429 && attempt < 3) {
            say(`Voyage asks to slow down. Waiting ${Math.round(retryMs / 1000)} seconds, then trying again.`)
            await pause(retryMs)
            continue
        }
        if (status !== 200) throw new SafeError(statusMessage(status))
        const vectors = Array.isArray(data?.data) ? data.data.map((group) => group?.data?.[0]?.embedding) : []
        const width = MODELS[model].dimension
        const usable = vectors.length === texts.length
            && vectors.every((v) => Array.isArray(v) && v.length === width && v.every(Number.isFinite) && v.some((x) => x !== 0))
        if (!usable) throw new SafeError('Voyage sent a reply in an unexpected shape. Nothing was written.')
        return { vectors, tokens: Number.isFinite(data?.usage?.total_tokens) ? data.usage.total_tokens : 0 }
    }
}

export function plan() {
    const texts = Object.values(SETS).flatMap((rows) => rows.flatMap((r) => [r.doc, r.query]))
    // About 4 Latin characters or 1 Korean character per token; the real count comes back with the reply.
    const perModel = texts.reduce((sum, t) => sum + Array.from(t).reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 0.25 : 1), 0), 0)
    const models = Object.keys(MODELS).length
    return { texts: texts.length, models, requests: models * Object.keys(SETS).length * 2, tokens: Math.ceil(perModel * models / 1000) * 1000 }
}

/** `readLine` and `readHidden` ask the person; `say` prints. Returns the exit code. */
export async function run({ url, out, readLine, readHidden, say, retryMs = 65_000 }) {
    const p = plan()
    say(`This sends ${p.texts} made-up texts (English and Korean) to ${new URL(url).host}, once for each of ${p.models} models: ${p.requests} requests, about ${p.tokens} tokens.`)
    say('Nothing from your chats, lorebooks or settings is read or sent.')
    if (!/^y(es)?$/i.test((await readLine('Send them? Type yes to go on: ')).trim())) {
        say('Stopped. Nothing was sent.')
        return 1
    }
    const key = (await readHidden('Voyage API key (it stays invisible, then press Enter): ')).trim()
    if (!/^[\x21-\x7e]+$/.test(key)) {
        say('That is not a usable key (it is empty or has a character no key has). Nothing was sent.')
        return 1
    }
    try {
        const result = { version: 1, tokens: 0, models: {} }
        for (const model of Object.keys(MODELS)) {
            const matrices = {}
            for (const [lang, rows] of Object.entries(SETS)) {
                say(`${MODELS[model].api}, ${lang} ...`)
                const docs = await embed({ url, key, model, role: 'document', texts: rows.map((r) => r.doc), retryMs, say })
                const queries = await embed({ url, key, model, role: 'query', texts: rows.map((r) => r.query), retryMs, say })
                result.tokens += docs.tokens + queries.tokens
                matrices[lang] = cosineMatrix(queries.vectors, docs.vectors)
            }
            result.models[model] = { ...summarize(matrices), matrices }
        }
        try {
            mkdirSync(dirname(out), { recursive: true })
            writeFileSync(out, JSON.stringify(result) + '\n')
        } catch {
            throw new SafeError(`The result file could not be written: ${out}`)
        }
        for (const [model, r] of Object.entries(result.models)) {
            const found = Object.entries(r.languages).map(([l, s]) => `${l} finds ${s.atFloor.relatedFound} of ${s.atFloor.relatedPairs}`).join(', ')
            say(`${MODELS[model].api}: floor ${r.floor.toFixed(2)}, ${found}`)
        }
        say(`Done, ${result.tokens} tokens used. The numbers are in ${out}`)
        return 0
    } catch (error) {
        say(error instanceof SafeError ? error.message : 'The script stopped on an unexpected problem. Nothing was written.')
        return 1
    }
}

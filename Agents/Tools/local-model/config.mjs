// Endpoint configuration and the health/model probe for the maintainer's local llama.cpp router. Plain Node ESM, no
// application code. Localhost only: a base URL whose host is not loopback is refused before any request is made, so a
// mistyped LOCAL_MODEL_URL can never send a prompt to an external or RisuAI/Realm service.
import { performance } from 'node:perf_hooks'

export const DEFAULT_BASE_URL = 'http://127.0.0.1:9931'
export const DEFAULT_TIMEOUT_MS = 120000
export const DEFAULT_MAX_REQUESTS = 60
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

export class ConfigError extends Error {}
export class ProbeError extends Error {
  constructor(message, kind) { super(message); this.kind = kind }
}

/** `/v1`, a trailing slash and a path are dropped: the harness appends its own `/v1/...` and `/health`. */
export function normalizeBase(raw) {
  let url
  try { url = new URL(raw) } catch { throw new ConfigError(`LOCAL_MODEL_URL is not a URL: ${JSON.stringify(raw)}`) }
  if (url.protocol !== 'http:') throw new ConfigError(`LOCAL_MODEL_URL must be http: (got ${url.protocol}); the local server has no TLS`)
  if (!LOOPBACK.has(url.hostname)) throw new ConfigError(`refusing non-loopback host ${url.hostname}: the local-model harness talks to localhost only`)
  if (url.username || url.password) throw new ConfigError('LOCAL_MODEL_URL must not carry credentials')
  return `${url.protocol}//${url.host}`
}

function positiveInt(raw, name, fallback) {
  if (raw === undefined || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n <= 0) throw new ConfigError(`${name} must be a positive integer (got ${JSON.stringify(raw)})`)
  return n
}

/**
 * LOCAL_MODEL_URL (default http://127.0.0.1:9931), LOCAL_MODEL_NAME (default: the model the server reports as loaded),
 * LOCAL_MODEL_TIMEOUT_MS, LOCAL_MODEL_MAX_REQUESTS (hard cap on completions per run). No key: the server needs none,
 * and nothing here reads or sends one.
 */
export function resolveConfig(env = process.env) {
  return {
    baseUrl: normalizeBase(env.LOCAL_MODEL_URL || DEFAULT_BASE_URL),
    model: env.LOCAL_MODEL_NAME || '',
    timeoutMs: positiveInt(env.LOCAL_MODEL_TIMEOUT_MS, 'LOCAL_MODEL_TIMEOUT_MS', DEFAULT_TIMEOUT_MS),
    maxRequests: positiveInt(env.LOCAL_MODEL_MAX_REQUESTS, 'LOCAL_MODEL_MAX_REQUESTS', DEFAULT_MAX_REQUESTS),
  }
}

async function getJson(url, timeoutMs, fetchImpl) {
  const t0 = performance.now()
  let res
  try {
    res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'error' })
  } catch (e) {
    throw new ProbeError(`local model server is not reachable at ${url} (${e?.cause?.code ?? e?.cause?.message ?? e?.message ?? 'error'}). Start the llama.cpp router, or set LOCAL_MODEL_URL.`, 'down')
  }
  let text
  try { text = await res.text() } catch { throw new ProbeError(`local model server dropped the connection while answering ${url}`, 'down') }
  if (!res.ok) throw new ProbeError(`${url} answered HTTP ${res.status}`, 'status')
  let json
  try { json = JSON.parse(text) } catch { throw new ProbeError(`${url} did not return JSON`, 'badBody') }
  return { json, ms: performance.now() - t0 }
}

/**
 * Health, then the model list. Resolves to { baseUrl, model, loaded, contextLength, healthMs }; throws ProbeError
 * when the server is down, unhealthy, lists no model, or does not hold the requested model. A listed model whose
 * status is not "loaded" is reported (loaded: false) rather than refused, because a router may load on first use.
 */
export async function probe(cfg, fetchImpl = fetch) {
  const health = await getJson(`${cfg.baseUrl}/health`, 10000, fetchImpl)
  if (health.json?.status !== 'ok') throw new ProbeError(`${cfg.baseUrl}/health reports status ${JSON.stringify(health.json?.status)}, not "ok"`, 'unhealthy')
  const models = await getJson(`${cfg.baseUrl}/v1/models`, 10000, fetchImpl)
  const list = Array.isArray(models.json?.data) ? models.json.data : []
  if (list.length === 0) throw new ProbeError(`${cfg.baseUrl}/v1/models lists no model`, 'noModel')
  const entry = cfg.model
    ? list.find((m) => m?.id === cfg.model || (Array.isArray(m?.aliases) && m.aliases.includes(cfg.model)))
    : list.find((m) => m?.status?.value === 'loaded') ?? list[0]
  if (!entry) throw new ProbeError(`model ${JSON.stringify(cfg.model)} is not served; available: ${list.map((m) => m?.id).join(', ')}`, 'noModel')
  return {
    baseUrl: cfg.baseUrl,
    model: entry.id,
    loaded: entry.status?.value === 'loaded',
    contextLength: entry.meta?.n_ctx ?? entry.context_length ?? null,
    healthMs: Math.round(health.ms),
  }
}

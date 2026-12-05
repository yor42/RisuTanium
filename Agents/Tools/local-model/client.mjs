// One OpenAI-compatible chat completion against the local server, with a hard request cap and the measurements the rows
// record. Plain Node ESM. The base URL has already been through normalizeBase (loopback only); it is checked again here
// so a caller that builds its own config cannot bypass the rule.
import { performance } from 'node:perf_hooks'
import { normalizeBase } from './config.mjs'

/** Splits a completion message into the answer and the model's reasoning. `reasoning_content` is llama.cpp's field. */
export function readMessage(message) {
  const content = typeof message?.content === 'string' ? message.content : ''
  const reasoning = typeof message?.reasoning_content === 'string' ? message.reasoning_content : ''
  return { content, reasoning }
}

/** A leading <think>…</think> block some templates leave in `content`; the text after it is the answer. */
export function stripInlineThink(content) {
  return content.replace(/^\s*<think>[\s\S]*?<\/think>\s*/, '')
}

/**
 * Creates a client bound to one config and probe result. `post` returns
 * { ok, status, ms, content, answer, reasoningChars, finish, promptTokens, completionTokens, tokensPerSecond, error }.
 * `answer` is `content` with an inline think block removed; it is never taken from `reasoning_content`, so a reply cut
 * off inside the reasoning (finish "length", empty content) is reported as an empty answer rather than passed off as one.
 */
export function createClient(cfg, model, fetchImpl = fetch) {
  const base = normalizeBase(cfg.baseUrl)
  let sent = 0
  return {
    get sent() { return sent },
    async post(body) {
      if (sent >= cfg.maxRequests) throw new Error(`request cap ${cfg.maxRequests} reached (LOCAL_MODEL_MAX_REQUESTS)`)
      sent++
      const t0 = performance.now()
      try {
        const res = await fetchImpl(`${base}/v1/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model, stream: false, ...body }),
          signal: AbortSignal.timeout(cfg.timeoutMs),
          redirect: 'error',
        })
        const text = await res.text()
        const ms = performance.now() - t0
        let json = null
        try { json = JSON.parse(text) } catch { /* non-JSON error body */ }
        if (!res.ok || !json) return { ok: false, status: res.status, ms, error: text.slice(0, 200), content: '', answer: '', reasoningChars: 0 }
        const choice = json.choices?.[0]
        const { content, reasoning } = readMessage(choice?.message)
        return {
          ok: true,
          status: res.status,
          ms,
          content,
          answer: stripInlineThink(content).trim(),
          reasoningChars: reasoning.length,
          finish: choice?.finish_reason ?? null,
          promptTokens: json.usage?.prompt_tokens ?? null,
          completionTokens: json.usage?.completion_tokens ?? null,
          tokensPerSecond: json.timings?.predicted_per_second ?? null,
          error: '',
        }
      } catch (e) {
        return { ok: false, status: 0, ms: performance.now() - t0, error: String(e?.name === 'TimeoutError' ? 'timeout' : e?.message ?? e).slice(0, 200), content: '', answer: '', reasoningChars: 0 }
      }
    },
  }
}

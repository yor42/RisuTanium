// Prior user messages for the multi-message query study (#1002). Synthetic, deterministic per query id, and drawn from a
// separate random stream so adding them never changes a corpus or a query text of dataset.mjs.
//
// A query is the newest user message. The "last N user messages" a generator may use are the query plus the N-1 user
// messages before it. Three conditions say what those earlier messages hold:
//   neutral  scene filler only: the earlier messages say nothing about the fact (a floor on the cost of widening the query: filler holds no rare terms, so an off-topic message with its own names is not modelled)
//   lead1    the user message right before the query names the fact's actor, item name and object
//   lead2    the same, two user messages before the query (only a 3-message query reaches it)
// lead1 and lead2 are ASSUMPTIONS about how users talk, not measurements: how often a real turn spreads its subject over
// earlier messages is not known here. They bound what a multi-message query can gain; they do not predict it.
import { fillerSentence, mulberry32, obj, topic, EN, KO } from './dataset.mjs'

export const CONTEXTS = ['neutral', 'lead1', 'lead2']

function hashStr(s) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

function leadSentence(lang, f, r) {
  const T = lang === 'ko' ? KO : EN
  const o0 = T.objects[f.obj][0]
  const filler = fillerSentence(r, lang)
  if (lang === 'ko') return `${filler} ${topic(f.actor)} ${f.tok} ${obj(o0)} 계속 생각했다.`
  return `${filler} ${f.actor} kept thinking about the ${f.tok} ${o0}.`
}

/** The two user messages before the query, oldest first: [two back, one back]. */
export function priorMessages(chat, query, condition) {
  const r = mulberry32(hashStr(`ctx:${query.id}`))
  const f = chat.facts[query.fact]
  const lead = leadSentence(chat.lang, f, r)
  const a = fillerSentence(r, chat.lang) + ' ' + fillerSentence(r, chat.lang)
  const b = fillerSentence(r, chat.lang) + ' ' + fillerSentence(r, chat.lang)
  if (condition === 'lead1') return [a, lead]
  if (condition === 'lead2') return [lead, b]
  return [a, b]
}

const ASSISTANT_SENTENCES = 8

/**
 * The recent chat a judge request may carry for a query, oldest first: [assistant, user, assistant] as { role, text }. The
 * user turn is the message right before the query (priorMessages[1]); each assistant turn is scene filler from its own
 * random stream, names no fact and shares no sentence with the user messages. Only `neutral` and `lead1` reach that turn.
 * The assistant reply length is an assumption of the study, not a measurement of real replies.
 */
export function contextTurns(chat, query, condition) {
  if (condition !== 'neutral' && condition !== 'lead1') throw new Error(`no context turns for condition ${condition}`)
  const assistant = (k) => {
    const r = mulberry32(hashStr(`asst:${query.id}:${k}`))
    return Array.from({ length: ASSISTANT_SENTENCES }, () => fillerSentence(r, chat.lang)).join(' ')
  }
  return [
    { role: 'assistant', text: assistant(0) },
    { role: 'user', text: priorMessages(chat, query, condition)[1] },
    { role: 'assistant', text: assistant(1) },
  ]
}

/** The text of the last `n` user messages (1 = the query alone), oldest first, one per line. */
export function lastMessages(priors, queryText, n) {
  const all = [...priors, queryText]
  return all.slice(all.length - n).join('\n')
}

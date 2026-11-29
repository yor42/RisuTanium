// A deterministic SYNTHETIC concept embedder. It is not a real embedding model and its numbers are not what the app's
// models give. Words in the same concept row of dataset.mjs (synonyms) share one random unit vector; an unknown word gets
// its own vector from a hash of the word; a document is the normalised sum of its word vectors plus seeded noise.
// Its purpose is to give the hybrid path (denseOrder + fuseOrders from src) a vector side that can match a paraphrase,
// so the benchmark can show what fusion does when a dense signal exists. Treat dense results as an optimistic stand-in:
// there is no real-model confusion, only the noise knob.
import { EN, KO, mulberry32 } from './dataset.mjs'

export const DIM = 128
const NOISE = 0.35 // noise vector length relative to the signal vector; the signal is normalised to 1
const FILLER_WEIGHT = 0.3 // a scene-filler word counts this much against 1 for a concept word or a name: filler carries little meaning

// Function words carry no topic; they count FUNCTION_WEIGHT, like the stopword list of the engine's own tokenizer.
const FUNCTION_WEIGHT = 0.05
const FUNCTION_WORDS = new Set(('a an the and or but of to in on at by for with from as is are was were be it its this that these those he she we they them his her their my your our me him us not no do did have had so then there here what which who when where why how s t d ll re ve m exactly again once more anything about afterwards went someone matters now past while beside near 그 그녀는 그녀가 어디에 누가 무엇을 나중에 더는 이야기를 입에 올리지 않았다 가까이 곁에서 바라보며 선 사람들이').split(' '))

const PARTICLES = ['에서', '으로', '은', '는', '이', '가', '을', '를', '에', '의', '도', '로', '와', '과']

const conceptOf = new Map()
for (const T of [EN, KO]) {
  for (const group of [T.verbs, T.objects, T.places]) {
    for (const [id, surfaces] of Object.entries(group)) {
      for (const s of surfaces) conceptOf.set(s.toLowerCase(), id)
    }
  }
}
// Korean verb surfaces end in 다 in the corpus and in 지? in direct queries; match on the shared stem too.
const koStem = new Map()
for (const surfaces of Object.values(KO.verbs)) for (const s of surfaces) koStem.set(s.slice(0, -1), conceptOf.get(s))

function hashStr(s) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

const vecCache = new Map()
function conceptVec(id) {
  let v = vecCache.get(id)
  if (v) return v
  const r = mulberry32(hashStr('concept:' + id))
  v = new Float32Array(DIM)
  let n = 0
  for (let i = 0; i < DIM; i++) {
    // Box-Muller from the seeded stream
    const x = Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r())
    v[i] = x
    n += x * x
  }
  n = Math.sqrt(n)
  for (let i = 0; i < DIM; i++) v[i] /= n
  vecCache.set(id, v)
  return v
}

const fillerWords = new Set()
for (const T of [EN, KO]) for (const g of [T.adj, T.noun, T.action]) for (const p of g) for (const w of wordsOf(p)) fillerWords.add(w)
const stripParticle = (w) => { for (const p of PARTICLES) if (w.length > p.length && w.endsWith(p)) return w.slice(0, -p.length); return w }
const isFiller = (w) => fillerWords.has(w) || fillerWords.has(stripParticle(w))

function wordsOf(text) {
  return text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}-]+/gu) ?? []
}

function resolve(word) {
  const direct = conceptOf.get(word)
  if (direct) return direct
  const st = koStem.get(word.replace(/지$/, ''))
  if (st) return st
  for (const p of PARTICLES) {
    if (word.length > p.length && word.endsWith(p)) {
      const c = conceptOf.get(word.slice(0, -p.length))
      if (c) return c
    }
  }
  return 'w:' + word
}

export function embedText(text) {
  const sum = new Float32Array(DIM)
  for (const w of wordsOf(text)) {
    const c = resolve(w)
    const wt = FUNCTION_WORDS.has(w) ? FUNCTION_WEIGHT : c.startsWith('w:') && isFiller(w) ? FILLER_WEIGHT : 1
    const v = conceptVec(c)
    for (let i = 0; i < DIM; i++) sum[i] += wt * v[i]
  }
  let n = 0
  for (let i = 0; i < DIM; i++) n += sum[i] * sum[i]
  n = Math.sqrt(n) || 1
  const r = mulberry32(hashStr('noise:' + text))
  const out = new Float32Array(DIM)
  let nn = 0
  for (let i = 0; i < DIM; i++) {
    const g = Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r())
    out[i] = sum[i] / n + (NOISE / Math.sqrt(DIM)) * g
    nn += out[i] * out[i]
  }
  nn = Math.sqrt(nn)
  for (let i = 0; i < DIM; i++) out[i] /= nn
  return out
}

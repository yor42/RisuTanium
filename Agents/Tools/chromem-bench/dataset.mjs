// Synthetic ChroMemory benchmark corpus (English and Korean). Every sentence is invented for this harness; nothing comes
// from a real chat, card or user. Pure Node ESM, deterministic from the seed.
//
// A chat is a list of records (older messages, the engine's D0) plus queries (the newest message, which the engine
// ranks against D0). Each "fact" is a small episode of 2-3 relevant records about one actor, one verb, one object and
// one place. Distractor records share the actor only, or the object only, so keyword overlap alone is ambiguous.
// Query kinds:
//   direct      shares the actor, verb surface, object surface and the fact's invented item name (a rare token) with the
//               fact record: the lexical-friendly ask, like a user naming a proper noun
//   partial     shares only the actor and a synonym verb (the actor name is not rare: it occurs in many records)
//   paraphrase  shares no surface token: synonyms for verb and object, no actor (only a semantic ranker can match)
// Gold is labelled by record index plus an exact marker sentence, so a record split into several units has exactly the
// unit that holds the marker as relevant.

export function mulberry32(a) {
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pick = (r, arr) => arr[Math.floor(r() * arr.length)]
const shuffle = (r, arr) => {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Concept tables: concept id -> surface forms. Surface 0 is what fact records use; later surfaces are the synonyms the
// partial and paraphrase queries use. The embedder (embed.mjs) reads the same tables, so synonyms share a concept.
export const EN = {
  verbs: { hide: ['hid', 'stashed', 'concealed'], bury: ['buried', 'interred', 'covered'], lose: ['lost', 'misplaced', 'dropped'], lend: ['lent', 'loaned', 'handed'], steal: ['stole', 'swiped', 'pilfered'], promise: ['promised', 'vowed', 'pledged'], find: ['found', 'discovered', 'unearthed'], break: ['broke', 'shattered', 'cracked'] },
  objects: { relic: ['relic', 'artifact', 'heirloom'], blade: ['dagger', 'knife', 'stiletto'], key: ['key', 'latchkey', 'passkey'], map: ['map', 'chart', 'atlas'], ring: ['ring', 'signet', 'band'], letter: ['letter', 'missive', 'note'], lantern: ['lantern', 'lamp', 'beacon'], coin: ['coin', 'token', 'medallion'], flute: ['flute', 'whistle', 'pipe'], mirror: ['mirror', 'looking-glass', 'glass'] },
  places: { cellar: ['cellar', 'basement'], well: ['well', 'cistern'], attic: ['attic', 'loft'], chapel: ['chapel', 'shrine'], orchard: ['orchard', 'grove'], stable: ['stable', 'barn'], tower: ['tower', 'turret'], boathouse: ['boathouse', 'dock'], cave: ['cave', 'grotto'], garden: ['garden', 'courtyard'], forge: ['forge', 'smithy'], library: ['library', 'archive'] },
  adj: ['quiet', 'old', 'bright', 'heavy', 'narrow', 'warm', 'cold', 'pale', 'sharp', 'soft', 'tired', 'curious', 'distant', 'broad', 'gentle', 'restless', 'dusty', 'golden', 'hollow', 'silent'],
  noun: ['river', 'bridge', 'window', 'candle', 'carriage', 'market', 'harbor', 'meadow', 'staircase', 'fountain', 'corridor', 'lantern-post', 'barrel', 'blanket', 'kettle', 'hallway', 'bell', 'crowd', 'storm', 'road', 'fire', 'shadow', 'table', 'door', 'wall', 'field', 'sky', 'ship', 'stone', 'cloud'],
  action: ['wandered', 'paused', 'waited', 'listened', 'turned', 'smiled', 'sighed', 'nodded', 'leaned', 'laughed', 'whispered', 'watched', 'rested', 'hurried', 'lingered', 'shivered'],
}

export const KO = {
  verbs: { hide: ['숨겼다', '감췄다', '숨겨뒀다'], bury: ['묻었다', '파묻었다', '덮었다'], lose: ['잃어버렸다', '분실했다', '떨어뜨렸다'], lend: ['빌려줬다', '꿔줬다', '넘겨줬다'], steal: ['훔쳤다', '슬쩍했다', '가로챘다'], promise: ['약속했다', '맹세했다', '다짐했다'], find: ['찾았다', '발견했다', '캐냈다'], break: ['부쉈다', '깨뜨렸다', '망가뜨렸다'] },
  objects: { relic: ['유물', '보물', '가보'], blade: ['단검', '칼', '비수'], key: ['열쇠', '키', '자물쇠열쇠'], map: ['지도', '도면', '해도'], ring: ['반지', '인장', '가락지'], letter: ['편지', '서신', '쪽지'], lantern: ['등불', '랜턴', '호롱'], coin: ['동전', '주화', '메달'], flute: ['피리', '호루라기', '관악기'], mirror: ['거울', '체경', '유리'] },
  places: { cellar: ['지하실', '창고'], well: ['우물', '샘터'], attic: ['다락방', '다락'], chapel: ['예배당', '사당'], orchard: ['과수원', '숲'], stable: ['마구간', '외양간'], tower: ['탑', '망루'], boathouse: ['선착장', '부두'], cave: ['동굴', '석굴'], garden: ['정원', '안뜰'], forge: ['대장간', '풀무간'], library: ['서재', '문서고'] },
  adj: ['조용한', '오래된', '밝은', '무거운', '좁은', '따뜻한', '차가운', '창백한', '날카로운', '부드러운', '지친', '호기심 많은', '먼', '넓은', '온화한', '불안한', '먼지 쌓인', '황금빛', '텅 빈', '고요한'],
  noun: ['강', '다리', '창문', '촛불', '마차', '시장', '항구', '들판', '계단', '분수', '복도', '술통', '담요', '주전자', '현관', '종', '군중', '폭풍', '길', '모닥불', '그림자', '탁자', '문', '담장', '하늘', '배', '바위', '구름'],
  action: ['서성였다', '멈춰 섰다', '기다렸다', '귀를 기울였다', '돌아섰다', '미소 지었다', '한숨을 쉬었다', '고개를 끄덕였다', '기댔다', '웃었다', '속삭였다', '지켜보았다', '쉬었다', '서둘렀다', '머뭇거렸다', '몸서리쳤다'],
}

// Invented names. They are letters strings with no meaning; each chat draws its own cast so names recur across the
// chat's facts and distractors (the actor is deliberately not a rare term).
const EN_SYL = ['mi', 'ra', 'tor', 'van', 'el', 'sa', 'ko', 'dren', 'ly', 'bar', 'nes', 'fi', 'hal', 'qui', 'zor', 'pel', 'ing', 'dov', 'ash', 'wen']
const KO_SYL = ['소', '르', '안', '미', '렌', '하', '도', '윤', '채', '온', '시', '아', '라', '이', '준', '벼', '누', '리', '단', '빈']

function makeName(r, lang) {
  const syl = lang === 'ko' ? KO_SYL : EN_SYL
  const n = 2 + Math.floor(r() * 2)
  let s = ''
  for (let i = 0; i < n; i++) s += pick(r, syl)
  return lang === 'ko' ? s : s[0].toUpperCase() + s.slice(1)
}

export function castOf(r, lang, size, seen = new Set()) {
  const out = []
  while (out.length < size) {
    const n = makeName(r, lang)
    if (seen.has(n)) continue
    seen.add(n)
    out.push(n)
  }
  return out
}

// Hangul particles: choose by whether the last syllable has a final consonant (batchim).
const hasBatchim = (w) => {
  const c = w.charCodeAt(w.length - 1)
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0
}
export const topic = (w) => w + (hasBatchim(w) ? '은' : '는')
const subj = (w) => w + (hasBatchim(w) ? '이' : '가')
export const obj = (w) => w + (hasBatchim(w) ? '을' : '를')
const loc = (w) => w + '에'

export function fillerSentence(r, lang) {
  const T = lang === 'ko' ? KO : EN
  if (lang === 'ko') {
    const a = pick(r, T.adj)
    const n = pick(r, T.noun)
    const n2 = pick(r, T.noun)
    const v = pick(r, T.action)
    const f = Math.floor(r() * 3)
    if (f === 0) return `${a} ${topic(n)} ${loc(n2)} 가까이 ${v}.`
    if (f === 1) return `그녀는 ${a} ${obj(n)} 바라보며 ${v}.`
    return `${loc(n)} 선 사람들이 ${a} ${n2} 곁에서 ${v}.`
  }
  const a = pick(r, T.adj)
  const n = pick(r, T.noun)
  const n2 = pick(r, T.noun)
  const v = pick(r, T.action)
  const f = Math.floor(r() * 3)
  if (f === 0) return `The ${a} ${n} stood near the ${n2} as she ${v}.`
  if (f === 1) return `He ${v} beside the ${a} ${n}, watching the ${n2}.`
  return `Past the ${n2}, a ${a} ${n} ${v === 'smiled' ? 'glowed' : 'shone'} while they ${v}.`
}

function fillerRecord(r, lang, long) {
  const k = long ? 12 + Math.floor(r() * 8) : 2 + Math.floor(r() * 3)
  const parts = []
  for (let i = 0; i < k; i++) parts.push(fillerSentence(r, lang))
  return parts
}

// One fact sentence and its follow-up. `vi`, `oi` choose the surface used.
function factSentence(lang, A, verb, objc, place, vi, oi, pi, tok = '') {
  const T = lang === 'ko' ? KO : EN
  const v = T.verbs[verb][vi]
  const o = T.objects[objc][oi]
  const p = T.places[place][pi]
  if (lang === 'ko') return `${topic(A)} ${loc(p)} ${tok ? tok + ' ' : ''}${obj(o)} ${v}.`
  return `${A} ${v} the ${tok ? tok + ' ' : ''}${o} in the ${p}.`
}
function followSentence(lang, A, place) {
  const T = lang === 'ko' ? KO : EN
  const p = T.places[place][0]
  if (lang === 'ko') return `나중에 ${topic(A)} ${p} 이야기를 더는 입에 올리지 않았다.`
  return `Afterwards ${A} refused to say anything more about the ${p}.`
}

function queryText(lang, kind, f, r) {
  const T = lang === 'ko' ? KO : EN
  const lead = fillerSentence(r, lang)
  const verb0 = T.verbs[f.verb][0]
  const o0 = T.objects[f.obj][0]
  const o1 = T.objects[f.obj][1]
  const v1 = T.verbs[f.verb][1]
  const v2 = T.verbs[f.verb][2]
  if (lang === 'ko') {
    const stem = (v) => v.slice(0, -1) + '지?'
    if (kind === 'direct') return `${lead} ${topic(f.actor)} ${f.tok} ${obj(o0)} 어디에 ${stem(verb0)}`
    if (kind === 'partial') return `${lead} ${topic(f.actor)} 무엇을 ${stem(v1)}`
    return `${lead} 그 ${o1}${hasBatchim(o1) ? '은' : '는'} 누가 어디에 ${stem(v2)}`
  }
  const o2 = T.objects[f.obj][2]
  if (kind === 'direct') return `${lead} Where exactly did ${f.actor} ${T.verbs[f.verb][0]} the ${f.tok} ${o0}?`
  if (kind === 'partial') return `${lead} What was it ${f.actor} ${v1} again?`
  return `${lead} Where was that ${o1} ${v2} by someone? The ${o2} matters now.`
}

/**
 * One chat. `records` is D0 in order; `queries` are the newest messages to rank against it.
 * opts: records (target count, default 600), facts (default 24), seed, lang.
 */
export function makeChat({ lang, seed, records = 600, facts = 24 }) {
  const r = mulberry32((seed * 2654435761) >>> 0)
  const T = lang === 'ko' ? KO : EN
  const seen = new Set()
  const cast = castOf(r, lang, 12, seen)
  const verbs = Object.keys(T.verbs)
  const objs = Object.keys(T.objects)
  const places = Object.keys(T.places)

  // Facts: (actor, verb, obj) is unique per fact, so a direct query has one correct episode.
  const toks = castOf(r, lang, facts, seen)
  const used = new Set()
  const fl = []
  while (fl.length < facts) {
    const f = { actor: pick(r, cast), verb: pick(r, verbs), obj: pick(r, objs), place: pick(r, places), tok: toks[fl.length] }
    const key = `${f.actor}|${f.verb}|${f.obj}`
    if (used.has(key)) continue
    used.add(key)
    fl.push(f)
  }

  // Slots: each entry is one record's sentence list plus its label (null for filler/distractors).
  const slots = []
  const labelOf = new Map()
  fl.forEach((f, id) => {
    const marker = factSentence(lang, f.actor, f.verb, f.obj, f.place, 0, 0, 0, f.tok)
    const follow = followSentence(lang, f.actor, f.place)
    const embedLong = r() < 0.2
    const body = embedLong ? fillerRecord(r, lang, true) : fillerRecord(r, lang, false).slice(0, 1)
    const at = embedLong ? Math.floor(body.length / 2) : body.length
    const sents = body.slice(0, at).concat([marker]).concat(body.slice(at))
    slots.push({ sents, rel: [{ fact: id, marker }] })
    slots.push({ sents: [follow].concat(fillerRecord(r, lang, false).slice(0, 1)), rel: [{ fact: id, marker: follow }] })
    if (r() < 0.6) {
      // A third relevant record: a mention that repeats the object surface and the place.
      const third = lang === 'ko' ? `${loc(T.places[f.place][0])} 간 ${topic(f.actor)} ${f.tok} ${obj(T.objects[f.obj][0])} 다시 확인했다.` : `${f.actor} went to the ${T.places[f.place][0]} and checked on the ${f.tok} ${T.objects[f.obj][0]} once more.`
      slots.push({ sents: [third], rel: [{ fact: id, marker: third }] })
    }
    // Distractors: actor only, and object only (other actor). Each is a fresh sentence unrelated to the fact.
    for (let d = 0; d < 2; d++) {
      const v2 = pick(r, verbs.filter((v) => v !== f.verb))
      const o2 = pick(r, objs.filter((o) => o !== f.obj))
      slots.push({ sents: [factSentence(lang, f.actor, v2, o2, pick(r, places), 0, 0, 0)].concat(fillerRecord(r, lang, false).slice(0, 1)), rel: [] })
      const other = pick(r, cast.filter((c) => c !== f.actor))
      const v3 = pick(r, verbs.filter((v) => v !== f.verb))
      slots.push({ sents: [factSentence(lang, other, v3, f.obj, pick(r, places), 0, 0, 0)].concat(fillerRecord(r, lang, false).slice(0, 1)), rel: [] })
    }
  })
  // Fill with filler, 8% long records, then shuffle so facts sit at random positions.
  while (slots.length < records) slots.push({ sents: fillerRecord(r, lang, r() < 0.08), rel: [] })
  const order = shuffle(r, slots).slice(0, Math.max(records, slots.length))
  const recs = order.map((s, i) => ({ role: i % 2 === 0 ? 'user' : 'char', name: i % 2 === 0 ? (lang === 'ko' ? '나' : 'Sam') : (lang === 'ko' ? '아리' : 'Ari'), text: s.sents.join(' ') }))
  const relByFact = new Map()
  order.forEach((s, i) => {
    for (const rel of s.rel) {
      if (!relByFact.has(rel.fact)) relByFact.set(rel.fact, [])
      relByFact.get(rel.fact).push({ rec: i, marker: rel.marker })
    }
  })
  const queries = []
  fl.forEach((f, id) => {
    for (const kind of ['direct', 'partial', 'paraphrase']) {
      queries.push({ id: `${lang}-${seed}-${id}-${kind}`, kind, fact: id, text: queryText(lang, kind, f, r), relevant: relByFact.get(id) })
    }
  })
  void labelOf
  return { lang, seed, records: recs, queries, facts: fl }
}

export function makeCorpus({ langs = ['en', 'ko'], chats = 3, records = 600, facts = 24, seed = 5230 } = {}) {
  const out = []
  for (const lang of langs) for (let c = 0; c < chats; c++) out.push(makeChat({ lang, seed: seed + c * 101 + (lang === 'ko' ? 7 : 0), records, facts }))
  return out
}

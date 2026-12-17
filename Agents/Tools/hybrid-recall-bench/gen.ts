// Hybrid-shaped synthetic fixture for the B1.0 recall bench (issue #2162). Deterministic from a seed, no real data.
// Two corpus kinds: saved Hybrid conversations (user/assistant turns with planted personal facts) and user notes
// (short preference notes). Every planted fact has a unique generated value, so "the gold unit" is the unit whose text
// holds that value. Language: English, Korean, or both merged into one index (a bilingual user).
import { rawHash, type MessageRecord } from '../../../src/ts/process/memory/chroMemory/records'

export type Lang = 'en' | 'ko'
export type QueryStyle = 'direct' | 'topical' | 'partial' | 'paraphrase'
export const STYLES: readonly QueryStyle[] = ['direct', 'topical', 'partial', 'paraphrase']

export interface Fact {
    id: string
    lang: Lang
    topic: string
    context: string
    /** Generated token that occurs in exactly one record (the gold). */
    value: string
    /** Surface forms the corpus never contains (paraphrase stand-ins). */
    synTopic: string
    synContext: string
}

export interface QueryCase {
    factId: string
    lang: Lang
    style: QueryStyle
    text: string
}

export interface Fixture {
    records: MessageRecord[]
    facts: Fact[]
    queries: QueryCase[]
    /** Short filler user messages, used as the "earlier user messages" context of a query. */
    earlierUser: string[]
    textCodePoints: number
}

// ---- seeded PRNG -------------------------------------------------------------------------------------------------
export function rng(seed: number): () => number {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}
type Rnd = () => number
const pick = <T>(r: Rnd, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]
// Skewed pick: low indices are more frequent, like a real word distribution.
const skew = <T>(r: Rnd, xs: readonly T[]): T => xs[Math.floor(r() * r() * xs.length)]

// ---- vocabulary --------------------------------------------------------------------------------------------------
const words = (s: string): string[] => s.split(/\s+/).filter(Boolean)

const EN = {
    topics: words('tea coffee dog cat bicycle guitar novel hiking sushi jazz chess garden camera marathon pasta whiskey violin sneakers laptop podcast movie swimming cooking photography gaming comic wine cake ramen kimchi umbrella backpack watch glasses hat perfume camping fishing skiing yoga piano drums painting knitting travel reading beer chicken burger sandwich icecream chocolate apple strawberry watermelon potato tomato olive tofu cider'),
    contexts: words('mountain lakeside vintage spicy smoky quiet rainy midnight tiny giant wooden silver crimson northern southern ancient modern handmade imported seasonal bitter sweet salty frozen roasted organic foggy sunny windy cozy rustic elegant noisy gentle bold fresh dusty golden coastal alpine'),
    subj: ['The team', 'She', 'He', 'We', 'The assistant', 'My friend', 'The neighbor', 'The old man', 'A traveler', 'The teacher'],
    verb: words('walked_to talked_about remembered looked_at planned forgot described visited carried borrowed explained cleaned painted repaired packed studied counted tasted opened').map((w) => w.replace('_', ' ')),
    det: words('the a this that our their'),
    adj: words('old new small large heavy light busy empty long short bright dark warm cold early late plain strange simple careful'),
    noun: words('bridge market letter window river station kitchen library engine ticket street corner bottle blanket ladder report schedule budget meeting garage hallway roof fence basket mirror lantern clock drawer carpet shelf stairs tunnel harbor village museum theater office bakery pharmacy school hotel airport bench fountain statue tower castle island valley forest desert meadow orchard cabin barn wagon'),
    prep: words('near behind beside after before during across toward'),
}
const KO = {
    topics: words('차 커피 강아지 고양이 자전거 기타 소설 등산 초밥 재즈 체스 정원 카메라 마라톤 파스타 위스키 바이올린 운동화 노트북 팟캐스트 영화 수영 요리 사진 게임 만화 와인 케이크 라면 김치 우산 가방 시계 안경 모자 향수 캠핑 낚시 스키 요가 피아노 드럼 그림 뜨개질 여행 독서 맥주 치킨 햄버거 샌드위치 아이스크림 초콜릿 사과 딸기 수박 감자 토마토 올리브 두부 막걸리'),
    contexts: words('산속 호숫가 오래된 매운 훈제 조용한 비오는 한밤중 작은 거대한 나무 은색 붉은 북쪽 남쪽 고대 현대 수제 수입 계절 쓴 달콤한 짠 냉동 구운 유기농 안개 맑은 바람 아늑한 소박한 우아한 시끄러운 부드러운 대담한 신선한 먼지 황금 해안 고산'),
    subj: words('우리_팀은 그녀는 그는 나는 이웃은 노인은 여행자는 선생님은 친구는 어시스턴트는').map((w) => w.replace('_', ' ')),
    verb: words('걸었다 이야기했다 기억했다 바라보았다 계획했다 잊어버렸다 설명했다 방문했다 옮겼다 빌렸다 청소했다 칠했다 고쳤다 포장했다 공부했다 세어_보았다 맛보았다 열었다').map((w) => w.replace('_', ' ')),
    adj: words('낡은 새로운 작은 큰 무거운 가벼운 바쁜 빈 긴 짧은 밝은 어두운 따뜻한 차가운 이른 늦은 평범한 낯선 간단한 조심스러운'),
    noun: words('다리 시장 편지 창문 강 역 부엌 도서관 엔진 표 거리 모퉁이 병 담요 사다리 보고서 일정 예산 회의 차고 복도 지붕 울타리 바구니 거울 등불 시계탑 서랍 양탄자 선반 계단 터널 항구 마을 박물관 극장 사무실 빵집 약국 학교'),
}

const hasBatchim = (w: string): boolean => {
    const c = w.charCodeAt(w.length - 1)
    return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0
}
const josa = (w: string, withB: string, noB: string): string => w + (hasBatchim(w) ? withB : noB)

const CONS = 'bdfgklmnprstvz'
const VOW = 'aeiou'
// Syllables that no vocabulary word or particle above contains, so a generated word never matches corpus text by accident.
const HANGUL = '퀘쿼뷔쵸쥐뢰쇼뮤퓨휘궤뎌펴쏘톰픽쿠븐렉팡뚜쭈뿌쏴퀴콰'

function pseudoWord(r: Rnd, lang: Lang, used: Set<string>): string {
    for (;;) {
        let w = ''
        if (lang === 'en') {
            for (let i = 0; i < 3; i++) w += CONS[Math.floor(r() * CONS.length)] + VOW[Math.floor(r() * VOW.length)]
            w += CONS[Math.floor(r() * CONS.length)]
        } else {
            for (let i = 0; i < 3; i++) w += HANGUL[Math.floor(r() * HANGUL.length)]
        }
        if (!used.has(w)) {
            used.add(w)
            return w
        }
    }
}

// ---- sentences ---------------------------------------------------------------------------------------------------
function fillerSentence(r: Rnd, lang: Lang): string {
    if (lang === 'en') {
        const d = () => pick(r, EN.det)
        return `${pick(r, EN.subj)} ${pick(r, EN.verb)} ${d()} ${skew(r, EN.adj)} ${skew(r, EN.noun)} ${pick(r, EN.prep)} ${d()} ${skew(r, EN.noun)}.`
    }
    return `${pick(r, KO.subj)} ${josa(skew(r, KO.noun), '에서', '에서')} ${skew(r, KO.adj)} ${josa(skew(r, KO.noun), '을', '를')} ${pick(r, KO.verb)}.`
}

function joinSentences(sents: readonly string[], breaks = true): string {
    const out: string[] = []
    sents.forEach((x, i) => {
        out.push(x)
        if (breaks && i % 6 === 5 && i < sents.length - 1) out.push('\n\n')
    })
    return out.join(' ').replace(/ \n\n /g, '\n\n')
}

function fillerSentences(r: Rnd, lang: Lang, n: number): string[] {
    return Array.from({ length: n }, () => fillerSentence(r, lang))
}

function fillerText(r: Rnd, lang: Lang, sentences: number): string {
    return joinSentences(fillerSentences(r, lang, sentences))
}

/** A topic mention that is not a planted fact: shapes the document frequency of topic words (a few topics dominate, as in real histories). */
function topicMention(r: Rnd, lang: Lang): string {
    const t = skew(r, lang === 'en' ? EN.topics : KO.topics)
    const c = pick(r, lang === 'en' ? EN.contexts : KO.contexts)
    return lang === 'en' ? `Later the talk turned to ${c} ${t}.` : `나중에 이야기는 ${c} ${josa(t, '으로', '로')} 넘어갔다.`
}

function factText(f: Fact, variant: number): string {
    const { topic: T, context: C, value: V } = f
    if (f.lang === 'en') {
        return [
            `My favorite ${T} is the ${C} one called ${V}, remember that.`,
            `I always go for ${C} ${T}, specifically ${V}.`,
            `Note to self: the ${T} I bought last time was ${V}, a ${C} kind.`,
        ][variant % 3]
    }
    return [
        `내가 제일 좋아하는 ${josa(T, '은', '는')} ${C} ${josa(V, '이야', '야')}. 기억해 줘.`,
        `나는 항상 ${C} ${josa(T, '을', '를')} 고르는데, 특히 ${josa(V, '이', '가')} 좋아.`,
        `메모: 지난번에 산 ${josa(T, '은', '는')} ${josa(V, '이었다', '였다')}, ${C} 종류였다.`,
    ][variant % 3]
}

function queryTexts(f: Fact): Record<QueryStyle, string> {
    if (f.lang === 'en') {
        return {
            direct: `What was ${f.value} again?`,
            topical: `Which ${f.context} ${f.topic} do I like?`,
            partial: `Which ${f.synContext} ${f.topic} do I like?`,
            paraphrase: `Which ${f.synContext} ${f.synTopic} do I like?`,
        }
    }
    return {
        direct: `${josa(f.value, '은', '는')} 뭐였지?`,
        topical: `내가 좋아하는 ${f.context} ${josa(f.topic, '이', '가')} 뭐였어?`,
        partial: `내가 좋아하는 ${f.synContext} ${josa(f.topic, '이', '가')} 뭐였어?`,
        paraphrase: `내가 좋아하는 ${f.synContext} ${josa(f.synTopic, '이', '가')} 뭐였어?`,
    }
}

// ---- fact planning -----------------------------------------------------------------------------------------------
interface Plan {
    facts: Fact[]
    /** Confusers share a topic with a fact but have another context and value. */
    confusers: Fact[]
}

function planFacts(r: Rnd, lang: Lang, count: number, extraGeneric: number): Plan {
    const topics = lang === 'en' ? EN.topics : KO.topics
    const contexts = lang === 'en' ? EN.contexts : KO.contexts
    const usedWords = new Set<string>()
    const usedPairs = new Set<string>()
    // Facts and their confusers take unique (topic, context) pairs; generic filler notes only avoid those pairs and may repeat among themselves.
    const make = (id: string, topicPick?: string, generic = false): Fact => {
        let topic: string
        let context: string
        do {
            topic = topicPick ?? pick(r, topics)
            context = pick(r, contexts)
        } while (usedPairs.has(topic + '|' + context))
        if (!generic) usedPairs.add(topic + '|' + context)
        return { id, lang, topic, context, value: pseudoWord(r, lang, usedWords), synTopic: pseudoWord(r, lang, usedWords), synContext: pseudoWord(r, lang, usedWords) }
    }
    const facts = Array.from({ length: count }, (_, i) => make(`${lang}-f${i}`))
    const confusers = [...facts.map((f, i) => make(`${lang}-x${i}`, f.topic)), ...Array.from({ length: extraGeneric }, (_, i) => make(`${lang}-g${i}`, undefined, true))]
    return { facts, confusers }
}

const finish = (records: MessageRecord[], facts: Fact[], earlierUser: string[]): Fixture => ({
    records,
    facts,
    queries: facts.flatMap((f) => {
        const q = queryTexts(f)
        return STYLES.map((style) => ({ factId: f.id, lang: f.lang, style, text: q[style] }))
    }),
    earlierUser,
    textCodePoints: records.reduce((n, rec) => n + Array.from(rec.preWrap).length, 0),
})

const mkRecord = (chatId: string, index: number, role: 'user' | 'char', text: string): MessageRecord => ({
    chatId,
    index,
    role,
    name: role === 'user' ? 'User' : 'Assistant',
    rawHash: rawHash(text),
    preWrap: text,
})

// ---- corpora -----------------------------------------------------------------------------------------------------
export function factCountFor(messages: number): number {
    return Math.max(8, Math.min(40, Math.floor(messages / 25)))
}

/** Saved Hybrid conversations: about 20 messages each, user messages short, assistant replies long enough that some split at 1200 code points. */
export function genConversations(opts: { lang: Lang, messages: number, seed: number }): Fixture {
    const { lang, messages } = opts
    const r = rng(opts.seed ^ (lang === 'en' ? 0x51 : 0xa7))
    const plan = planFacts(r, lang, factCountFor(messages), 0)
    // Conversation layout: alternating user/assistant, 8-32 messages per conversation.
    const slots: Array<{ chat: number, idx: number, role: 'user' | 'char' }> = []
    let chat = 0
    while (slots.length < messages) {
        const len = Math.min(8 + Math.floor(r() * 25), messages - slots.length)
        for (let i = 0; i < len; i++) slots.push({ chat, idx: i, role: i % 2 === 0 ? 'user' : 'char' })
        chat++
    }
    const shuffled = (role: 'user' | 'char'): number[] => {
        const xs = slots.map((s, i) => (s.role === role ? i : -1)).filter((i) => i >= 0)
        for (let i = xs.length - 1; i > 0; i--) {
            const j = Math.floor(r() * (i + 1))
            ;[xs[i], xs[j]] = [xs[j], xs[i]]
        }
        return xs
    }
    // About 30% of the planted facts sit in an assistant reply (the assistant restating or answering), the rest in a user message.
    const userSlots = shuffled('user')
    const asstSlots = shuffled('char')
    const planted = new Map<number, Fact>()
    for (const f of [...plan.facts, ...plan.confusers]) {
        const slot = (r() < 0.3 ? asstSlots : userSlots).pop()
        if (slot !== undefined) planted.set(slot, f)
    }
    const earlierUser: string[] = []
    const records = slots.map((s, i) => {
        const f = planted.get(i)
        let text: string
        if (s.role === 'user') {
            text = f ? factText(f, Math.floor(r() * 3)) : fillerText(r, lang, 1 + Math.floor(r() * 3))
            if (f && r() < 0.5) text += ' ' + fillerText(r, lang, 1 + Math.floor(r() * 2))
            if (!f && r() < 0.2) text += ' ' + topicMention(r, lang)
            if (!f && earlierUser.length < 64) earlierUser.push(text)
        } else {
            // 20% of assistant replies are long (20-40 sentences, several units after the 1200 code point split).
            const long = r() < 0.2
            const sents = fillerSentences(r, lang, long ? 20 + Math.floor(r() * 20) : 3 + Math.floor(r() * 9))
            if (r() < 0.4) sents.push(topicMention(r, lang))
            if (f) sents.splice(Math.floor(r() * (sents.length + 1)), 0, factText(f, Math.floor(r() * 3)))
            // Half of the long replies are one unbroken block (a list or a code-like answer), so the unit splitter cuts at 1200 code points.
            text = joinSentences(sents, !(long && r() < 0.5))
        }
        return mkRecord(`${lang}-c${String(s.chat).padStart(4, '0')}`, s.idx, s.role, text)
    })
    return finish(records, plan.facts, earlierUser)
}

/** User notes: one short preference note per record. Facts and generic notes share one shape, so the topic words repeat across notes. */
export function genNotes(opts: { lang: Lang, notes: number, seed: number }): Fixture {
    const { lang, notes } = opts
    const r = rng(opts.seed ^ (lang === 'en' ? 0x33 : 0x99))
    const count = Math.max(4, Math.min(40, Math.floor(notes / 3)))
    const plan = planFacts(r, lang, count, Math.max(0, notes - 2 * count))
    const all = [...plan.facts, ...plan.confusers]
    for (let i = all.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1))
        ;[all[i], all[j]] = [all[j], all[i]]
    }
    const records = all.map((f, i) => mkRecord(`${lang}-notes`, i, 'user', factText(f, Math.floor(r() * 3))))
    const earlierUser = Array.from({ length: 16 }, () => fillerText(r, lang, 1 + Math.floor(r() * 2)))
    return finish(records, plan.facts, earlierUser)
}

/** One index over both languages (a bilingual user): records concatenated, queries of both languages kept. */
export function mergeFixtures(a: Fixture, b: Fixture): Fixture {
    return {
        records: [...a.records, ...b.records],
        facts: [...a.facts, ...b.facts],
        queries: [...a.queries, ...b.queries],
        earlierUser: [...a.earlierUser, ...b.earlierUser],
        textCodePoints: a.textCodePoints + b.textCodePoints,
    }
}

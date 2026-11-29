// Synthetic group-chat scenes for the speaker-order study (#993). Every name, role and line is invented; nothing comes
// from a real chat or card. A scene has 3-4 members, a short history, the user's last message and one gold member: the
// member the last message is for. The kinds separate what the app's name rule can and cannot see:
//   explicit-bare   the last message holds the target's name as its own space-separated word, no punctuation touching it
//   explicit-punct  the name is written the usual way, with a comma, question mark or full stop touching it
//   role            the target is addressed by role ("doctor"), never by name
//   reply-chain     the target's previous line asked something and the user answers it, no name or role
//   mention-trap    another member's name appears in the message, but the target is addressed by role
// Deterministic from the seed.

export const KINDS = ['explicit-bare', 'explicit-punct', 'role', 'reply-chain', 'mention-trap']

const BANK = {
  en: {
    names: ['Mira', 'Joss', 'Tamsin', 'Orrin', 'Bex', 'Corwin', 'Lysa', 'Dane'],
    roles: [['captain', 'the ship captain'], ['doctor', 'the ship doctor'], ['cook', 'the cook'], ['scout', 'the scout'], ['smith', 'the blacksmith'], ['pilot', 'the pilot']],
    bare: ['{N} what do you think about the plan', 'Could you hand me that rope {N} please', 'So {N} how long until we arrive'],
    punct: ['{N}, could you hand me that rope?', 'What do you think, {N}?', 'Thanks for waiting, {N}.'],
    role: ['{R}, could you look at this?', 'I need the {R} here right now.', 'What does the {R} say about this?'],
    chainQ: ['Which of the two doors should we open?', 'Do we trust the stranger or not?', 'Shall we rest here tonight?'],
    chainA: ['The left one, I think.', 'Not yet. Let us watch him first.', 'Yes, but only until dawn.'],
    trap: ['{X} says the bridge is out. {R}, what do you make of it?', 'After what {X} told me, I want the {R} to check the road.'],
    filler: ['The rain has stopped.', 'We should eat soon.', 'The lantern is almost out of oil.'],
  },
  ko: {
    names: ['민아', '준호', '서윤', '도현', '하린', '지후', '예린', '태오'],
    roles: [['선장', '배의 선장'], ['의사', '배의 의사'], ['요리사', '요리사'], ['정찰병', '정찰병'], ['대장장이', '대장장이'], ['조종사', '조종사']],
    bare: ['{N} 이 계획 어떻게 생각해', '그 밧줄 좀 줄래 {N} 부탁이야', '그래서 {N} 언제쯤 도착해'],
    punct: ['{N}, 그 밧줄 좀 건네줄래?', '{N}은 어떻게 생각해?', '기다려 줘서 고마워, {N}.'],
    role: ['{R}, 이것 좀 봐 줄래?', '지금 당장 {R}이 필요해.', '{R}은 이걸 어떻게 보고 있어?'],
    chainQ: ['두 문 중에 어느 쪽을 열까?', '저 낯선 사람을 믿어도 될까?', '오늘 밤은 여기서 쉴까?'],
    chainA: ['왼쪽이 좋겠어.', '아직은 아니야. 먼저 지켜보자.', '응, 하지만 새벽까지만.'],
    trap: ['{X}가 다리가 끊겼대. {R}, 어떻게 생각해?', '{X}한테 들은 얘기가 있어서 {R}이 길을 확인했으면 해.'],
    filler: ['비가 그쳤다.', '곧 밥을 먹어야겠다.', '등불의 기름이 거의 다 떨어졌다.'],
  },
}

function mulberry32(a) {
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0
    let t = Math.imul(a ^ a >>> 15, 1 | a)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

function pickMany(rng, arr, n) {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a.slice(0, n)
}

/** `perKind` scenes of each kind per language. Each scene: { id, lang, kind, members:[{id,name,role,desc}], history:[{who,text}], last, gold } */
export function makeScenes({ perKind = 30, seed = 993, langs = ['en', 'ko'] } = {}) {
  const rng = mulberry32(seed)
  const scenes = []
  for (const lang of langs) {
    const B = BANK[lang]
    for (const kind of KINDS) {
      for (let i = 0; i < perKind; i++) {
        const count = 3 + Math.floor(rng() * 2)
        const names = pickMany(rng, B.names, count)
        const roles = pickMany(rng, B.roles, count)
        const members = names.map((name, k) => ({ id: `m${k}`, name, role: roles[k][0], desc: roles[k][1] }))
        const goldIx = Math.floor(rng() * count)
        const gold = members[goldIx]
        const other = members.find((m, k) => k !== goldIx)
        const pick = (arr) => arr[Math.floor(rng() * arr.length)]
        const history = []
        for (let h = 0; h < 2; h++) history.push({ who: members[Math.floor(rng() * count)].id, text: pick(B.filler) })
        let last
        if (kind === 'explicit-bare') last = pick(B.bare).replace('{N}', gold.name)
        else if (kind === 'explicit-punct') last = pick(B.punct).replace('{N}', gold.name)
        else if (kind === 'role') last = pick(B.role).replace('{R}', gold.role)
        else if (kind === 'mention-trap') last = pick(B.trap).replace('{X}', other.name).replace('{R}', gold.role)
        else {
          const k = Math.floor(rng() * B.chainQ.length)
          history.push({ who: gold.id, text: B.chainQ[k] })
          last = B.chainA[k]
        }
        scenes.push({ id: `${lang}-${kind}-${i}`, lang, kind, members, history, last, gold: gold.id })
      }
    }
  }
  return scenes
}

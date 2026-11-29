// Synthetic emotion-classification corpus. Every sentence is invented for this harness; nothing comes from a real
// chat, character card or user. Gold = the emotion of the LAST cue sentence (the state the portrait should show now).
// A "shift" item puts a cue of a different label earlier in the reply, so a method that reads the whole reply
// (current C1/C2) and one that reads only the last N sentences can disagree.

export const BASIC = ['neutral', 'happy', 'sad', 'angry', 'surprised', 'fear', 'disgust']
export const CUSTOM = ['blush', 'sleepy', 'cooking', 'battle', 'swimming', 'crying_hard']
export const GOEMO = ['admiration', 'amusement', 'anger', 'annoyance', 'approval', 'caring', 'confusion', 'curiosity', 'desire', 'disappointment', 'disapproval', 'disgust', 'embarrassment', 'excitement', 'fear', 'gratitude', 'grief', 'joy', 'love', 'nervousness', 'optimism', 'pride', 'realization', 'relief', 'remorse', 'sadness', 'surprise', 'neutral']

const L = (lang, rows) => ({ lang, rows })

const BASIC_BANK = [
  L('en', {
    neutral: ['She puts the cup down on the table.', 'The clock on the wall reads half past three.'],
    happy: ['She laughs brightly and claps her hands, delighted.', '"This is wonderful!" she beams, grinning ear to ear.'],
    sad: ['Her voice breaks and tears slide down her cheeks.', 'She stares at the floor, heartbroken and silent.'],
    angry: ['"How dare you!" she snaps, slamming her fist on the desk.', 'Her jaw clenches and she glares at him with fury.'],
    surprised: ['"What?!" she gasps, eyes wide open in shock.', 'She jumps back, stunned by the sudden noise.'],
    fear: ['She trembles and backs into the corner, terrified.', '"Please, do not hurt me," she whispers, shaking.'],
    disgust: ['She wrinkles her nose and recoils at the rotten smell.', '"Ugh, that is revolting," she says, turning away.'],
  }),
  L('ko', {
    neutral: ['그녀는 컵을 탁자 위에 내려놓았다.', '벽시계가 세 시 반을 가리키고 있었다.'],
    happy: ['그녀는 환하게 웃으며 손뼉을 쳤다. "너무 좋아요!"', '"정말 기뻐요!" 그녀가 활짝 웃으며 말했다.'],
    sad: ['그녀의 목소리가 떨리고 뺨 위로 눈물이 흘러내렸다.', '그녀는 바닥만 바라보며 말없이 흐느꼈다.'],
    angry: ['"감히 어떻게!" 그녀가 책상을 주먹으로 내리쳤다.', '그녀는 이를 악물고 분노에 찬 눈으로 그를 노려보았다.'],
    surprised: ['"뭐라고요?!" 그녀가 눈을 휘둥그레 뜨며 소리쳤다.', '갑작스러운 소리에 그녀는 깜짝 놀라 뒤로 물러섰다.'],
    fear: ['그녀는 덜덜 떨며 구석으로 물러나 겁에 질렸다.', '"제발 해치지 마세요." 그녀가 떨리는 목소리로 속삭였다.'],
    disgust: ['그녀는 썩은 냄새에 코를 찡그리며 뒷걸음질 쳤다.', '"윽, 정말 역겨워요." 그녀가 고개를 돌렸다.'],
  }),
  L('ja', {
    neutral: ['彼女はカップをテーブルに置いた。', '壁の時計は三時半を指している。'],
    happy: ['彼女は嬉しそうに笑って手を叩いた。「すごく嬉しい！」', '「最高だよ！」と彼女は満面の笑みで言った。'],
    sad: ['彼女の声が震え、頬を涙が伝った。', '彼女は床を見つめたまま、静かにすすり泣いた。'],
    angry: ['「よくもそんなことを！」彼女は机を拳で叩いた。', '彼女は歯を食いしばり、怒りの目で彼を睨みつけた。'],
    surprised: ['「えっ！？」彼女は目を丸くして息をのんだ。', '突然の物音に、彼女は驚いて飛びのいた。'],
    fear: ['彼女は震えながら部屋の隅へ後ずさり、怯えていた。', '「お願い、傷つけないで」と彼女は震える声で囁いた。'],
    disgust: ['彼女は腐った臭いに鼻をしかめて後ずさった。', '「うっ、気持ち悪い」と彼女は顔をそむけた。'],
  }),
  L('es', {
    neutral: ['Ella deja la taza sobre la mesa.', 'El reloj de la pared marca las tres y media.'],
    happy: ['Ella ríe con alegría y aplaude, encantada.', '«¡Esto es maravilloso!», dice sonriendo de oreja a oreja.'],
    sad: ['Se le quiebra la voz y las lágrimas le recorren las mejillas.', 'Mira el suelo en silencio, con el corazón roto.'],
    angry: ['«¡Cómo te atreves!», grita golpeando el escritorio con el puño.', 'Aprieta la mandíbula y lo fulmina con la mirada, furiosa.'],
    surprised: ['«¡¿Qué?!», exclama con los ojos muy abiertos.', 'Da un salto atrás, atónita por el ruido repentino.'],
    fear: ['Tiembla y retrocede hasta la esquina, aterrada.', '«Por favor, no me hagas daño», susurra temblando.'],
    disgust: ['Arruga la nariz y retrocede ante el olor a podrido.', '«Puaj, qué asco», dice apartando la cara.'],
  }),
  L('fr', {
    neutral: ['Elle pose la tasse sur la table.', "L'horloge murale indique trois heures et demie."],
    happy: ['Elle rit aux éclats et applaudit, ravie.', "« C'est merveilleux ! » dit-elle en souriant jusqu'aux oreilles."],
    sad: ['Sa voix se brise et les larmes coulent sur ses joues.', 'Elle fixe le sol en silence, le cœur brisé.'],
    angry: ['« Comment oses-tu ! » lance-t-elle en frappant le bureau du poing.', 'Elle serre la mâchoire et le fusille du regard, furieuse.'],
    surprised: ["« Quoi ?! » s'exclame-t-elle, les yeux écarquillés.", 'Elle sursaute, stupéfaite par le bruit soudain.'],
    fear: ['Elle tremble et recule dans le coin, terrifiée.', "« S'il vous plaît, ne me faites pas de mal », murmure-t-elle en frissonnant."],
    disgust: ["Elle fronce le nez et recule devant l'odeur de pourri.", '« Beurk, c\'est répugnant », dit-elle en détournant le visage.'],
  }),
  L('de', {
    neutral: ['Sie stellt die Tasse auf den Tisch.', 'Die Wanduhr zeigt halb vier.'],
    happy: ['Sie lacht fröhlich und klatscht begeistert in die Hände.', '„Das ist wunderbar!“, strahlt sie über das ganze Gesicht.'],
    sad: ['Ihre Stimme bricht und Tränen laufen ihr über die Wangen.', 'Sie starrt schweigend auf den Boden, untröstlich.'],
    angry: ['„Wie kannst du es wagen!“, faucht sie und schlägt mit der Faust auf den Tisch.', 'Sie presst die Kiefer zusammen und funkelt ihn wütend an.'],
    surprised: ['„Was?!“, keucht sie mit weit aufgerissenen Augen.', 'Sie springt zurück, verblüfft über den plötzlichen Lärm.'],
    fear: ['Sie zittert und weicht verängstigt in die Ecke zurück.', '„Bitte tu mir nichts“, flüstert sie bebend.'],
    disgust: ['Sie rümpft die Nase und weicht dem fauligen Geruch aus.', '„Igitt, das ist widerlich“, sagt sie und wendet sich ab.'],
  }),
  L('zh', {
    neutral: ['她把杯子放在桌上。', '墙上的钟指向三点半。'],
    happy: ['她开心地笑着拍起手来。“太棒了！”', '“真是太好了！”她笑得合不拢嘴。'],
    sad: ['她的声音哽咽，眼泪顺着脸颊滑落。', '她默默地盯着地面，心都碎了。'],
    angry: ['“你怎么敢！”她一拳砸在桌子上。', '她咬紧牙关，怒视着他。'],
    surprised: ['“什么？！”她瞪大了眼睛倒吸一口气。', '突如其来的响声让她吓了一跳，向后退去。'],
    fear: ['她浑身发抖，吓得缩到了角落里。', '“求你，别伤害我。”她颤抖着低声说。'],
    disgust: ['她闻到腐臭味皱起鼻子，连连后退。', '“呕，太恶心了。”她转过头去。'],
  }),
]

const CUSTOM_BANK = [
  L('en', {
    neutral: ['She glances around the room.'],
    blush: ['Her cheeks turn bright red and she hides her face behind her hands.', '"D-do not look at me like that," she stammers, flushed to her ears.'],
    sleepy: ['She yawns, rubbing her eyes, head nodding toward the pillow.', '"Mmm... five more minutes," she mumbles, half asleep.'],
    cooking: ['She ties on her apron and stirs the simmering pot.', 'Steam rises as she chops the vegetables for dinner.'],
    battle: ['She draws her sword and drops into a fighting stance.', 'Armor gleaming, she charges at the enemy line.'],
    swimming: ['She dives into the pool and slices through the water.', 'In her swimsuit she floats on her back under the sun.'],
    crying_hard: ['She collapses to her knees, sobbing uncontrollably.', 'Tears pour down as she wails and cannot stop.'],
  }),
  L('ko', {
    neutral: ['그녀는 방 안을 둘러보았다.'],
    blush: ['그녀의 두 뺨이 새빨개져서 두 손으로 얼굴을 가렸다.', '"그, 그렇게 쳐다보지 마요..." 그녀가 귀까지 빨개져 더듬거렸다.'],
    sleepy: ['그녀는 하품을 하며 눈을 비비고 베개 쪽으로 고개를 떨구었다.', '"으음... 오 분만 더..." 그녀가 반쯤 잠든 채 중얼거렸다.'],
    cooking: ['그녀는 앞치마를 두르고 보글보글 끓는 냄비를 저었다.', '저녁 준비로 채소를 썰자 김이 모락모락 피어올랐다.'],
    battle: ['그녀는 검을 뽑아 들고 전투 자세를 취했다.', '갑옷을 번쩍이며 적진을 향해 돌격했다.'],
    swimming: ['그녀는 수영장에 뛰어들어 물살을 가르며 나아갔다.', '수영복 차림으로 햇살 아래 물 위에 누워 둥둥 떠 있었다.'],
    crying_hard: ['그녀는 무릎을 꿇고 주저앉아 걷잡을 수 없이 흐느꼈다.', '눈물이 쏟아지고 통곡이 멈추지 않았다.'],
  }),
  L('ja', {
    neutral: ['彼女は部屋を見回した。'],
    blush: ['彼女は頬を真っ赤にして両手で顔を隠した。', '「そ、そんな目で見ないで…」と耳まで赤くして口ごもった。'],
    sleepy: ['彼女はあくびをして目をこすり、枕のほうへ頭を傾けた。', '「うーん…あと五分…」と半分眠ったまま呟いた。'],
    cooking: ['彼女はエプロンを締めて、煮立つ鍋をかき混ぜた。', '夕食の野菜を刻むと、湯気が立ちのぼった。'],
    battle: ['彼女は剣を抜き、戦闘の構えをとった。', '鎧を輝かせ、敵陣へ突撃した。'],
    swimming: ['彼女はプールに飛び込み、水を切って泳いだ。', '水着姿で、日差しの下で仰向けに浮かんでいた。'],
    crying_hard: ['彼女は膝から崩れ落ち、声をあげて泣きじゃくった。', '涙があふれ、嗚咽が止まらなかった。'],
  }),
]

const GOEMO_BANK = [L('en', {
  admiration: ['"Your work is truly remarkable, I look up to you," she says in awe.', 'She stares at the master craftsman with deep respect.'],
  amusement: ['She snorts with laughter at the silly joke.', '"Oh, that is hilarious," she giggles.'],
  anger: ['"I will not forgive this!" she roars, shaking with rage.', 'Her fists clench in blazing anger.'],
  annoyance: ['She sighs and rolls her eyes at the constant interruptions.', '"Seriously, again?" she mutters, irritated.'],
  approval: ['She nods firmly. "Yes, that is the right call."', '"Good plan, I agree," she says.'],
  caring: ['She tucks the blanket around him gently. "Are you warm enough?"', 'She sits beside the patient, tending to him with concern.'],
  confusion: ['"Wait, I do not follow at all," she frowns, baffled.', 'She scratches her head, thoroughly puzzled by the map.'],
  curiosity: ['She leans in, eyes bright. "What is inside that box?"', '"How does it work?" she asks, fascinated.'],
  desire: ['She longs for the last slice of cake, eyes fixed on it.', '"I want that more than anything," she murmurs wistfully.'],
  disappointment: ['"I expected more from you," she says, deflated.', 'Her shoulders sag as the results come back poor.'],
  disapproval: ['She shakes her head sternly. "That is not acceptable."', '"I do not approve of this at all," she says coldly.'],
  disgust: ['She gags at the spoiled meat and pushes the plate away.', '"Revolting," she hisses, covering her nose.'],
  embarrassment: ['She wishes the ground would swallow her after tripping in front of everyone.', '"Oh no, everybody saw that," she groans, mortified.'],
  excitement: ['She bounces on her toes. "It is finally happening, I cannot wait!"', 'She squeals with thrilled anticipation.'],
  fear: ['Her heart pounds as footsteps approach in the dark.', '"Something is behind us," she whispers, petrified.'],
  gratitude: ['"Thank you so much, I truly owe you," she says, touched.', 'She bows deeply, grateful for the help.'],
  grief: ['She clutches the old photograph, mourning the loss of her friend.', '"He is gone," she weeps, utterly bereft.'],
  joy: ['She spins around the room radiant with happiness.', '"I am so happy today!" she sings.'],
  love: ['She gazes at him tenderly. "I adore you."', 'She hugs him close, her heart full of love.'],
  nervousness: ['She fidgets with her sleeve, anxious before the interview.', '"What if I fail?" she worries, hands trembling.'],
  optimism: ['"Things will get better, I am sure of it," she smiles hopefully.', 'She looks to the horizon, confident about tomorrow.'],
  pride: ['She lifts her chin, proud of what she has built.', '"I did this myself," she says with satisfaction.'],
  realization: ['"Oh! So that is why the door was locked," she realizes suddenly.', 'It clicks into place and she understands everything.'],
  relief: ['She exhales and sags, relieved that the danger has passed.', '"Thank goodness, it is over," she sighs.'],
  remorse: ['"I am so sorry, I should never have said that," she says, ashamed.', 'She lowers her head, regretting her cruel words.'],
  sadness: ['She wipes a tear, feeling hollow and down.', '"I feel so lonely," she says quietly.'],
  surprise: ['"No way!" she gasps, wide-eyed at the unexpected gift.', 'She freezes, taken aback by the news.'],
  neutral: ['She places the book back on the shelf.', 'The street outside is quiet.'],
})]

function mulberry32(a) {
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0
    let t = Math.imul(a ^ a >>> 15, 1 | a)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

// clean: a neutral/first-label sentence, then the cue. shift: a cue of a different label, then the target cue.
function build(setName, labels, bank, rnd) {
  const items = []
  for (const { lang, rows } of bank) {
    labels.forEach((label, li) => {
      const other = labels[(li + 1 + Math.floor(rnd() * (labels.length - 1))) % labels.length]
      const cue = rows[label][Math.floor(rnd() * rows[label].length)]
      const pre = rows[other][Math.floor(rnd() * rows[other].length)]
      const lead = (rows.neutral ?? rows[labels[0]])[0]
      items.push({ id: `${setName}-${lang}-${label}-clean`, set: setName, lang, kind: 'clean', gold: label, reply: `${lead} ${cue}` })
      items.push({ id: `${setName}-${lang}-${label}-shift`, set: setName, lang, kind: 'shift', gold: label, reply: `${pre} ${cue}` })
    })
  }
  return items
}

export function makeDataset(seed = 1337) {
  const rnd = mulberry32(seed)
  return [
    ...build('basic7', BASIC, BASIC_BANK, rnd),
    ...build('custom6', CUSTOM, CUSTOM_BANK, rnd),
    ...build('goemo28', GOEMO, GOEMO_BANK, rnd),
  ]
}

export const LABEL_SETS = { basic7: BASIC, custom6: CUSTOM, goemo28: GOEMO }

// Test-only: cue sentence -> label, used by the offline mock server to stand in for a model.
export function sentenceIndex() {
  const idx = new Map()
  for (const [bank, labels] of [[BASIC_BANK, BASIC], [CUSTOM_BANK, CUSTOM], [GOEMO_BANK, GOEMO]]) {
    for (const { rows } of bank) for (const label of labels) for (const s of rows[label]) if (!idx.has(s)) idx.set(s, label)
  }
  return idx
}

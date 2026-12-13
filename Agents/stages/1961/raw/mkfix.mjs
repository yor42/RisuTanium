import { buildCharacter, buildRoot } from 'file:///C:/Projects/RisuAI/Agents/Tools/save-gen/c806-library.mjs'
import { writeBin } from 'file:///C:/Projects/RisuAI/Agents/Tools/save-gen/c806-bin-write.mjs'
const base = { seed: 1961, characters: 3, chatsPerCharacter: 1, messagesPerChat: 1, modules: 0, archiveCharacters: false }
const specs = [['SC500',0,2,500],['SC300',1,2,300],['SC200',2,200,6]]
const chars = specs.map(([name,i,chats,msgs]) => { const c = buildCharacter({ ...base, heavy:{ index:i, chatsPerCharacter:chats, messagesPerChat:msgs, messageCountMax:msgs } }, i); c.name = name; c.chatPage = 0; return c })
const db = buildRoot(base, chars, [])
const r = writeBin({ database: db, out: process.argv[2], params: base })
console.log(r.fileBytes, r.sha256, chars.map(c=>[c.name,c.chats.length,c.chats[0].message.length]))

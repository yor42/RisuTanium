import fs from 'node:fs'
const out = 'C:\\Users\\yor42\\AppData\\Local\\Temp\\devbatch-1212\\runs\\A5\\cards\\'
fs.mkdirSync(out, { recursive: true })
const trig = (comment, code) => ({ comment, type: 'start', conditions: [], effect: [{ type: 'triggerlua', code }], lowLevelAccess: false })
const card = (name, triggers, extra = {}, first = null) => ({
  spec: 'chara_card_v3', spec_version: '3.0',
  data: {
    name, description: 'Synthetic Lua test card.', personality: '', scenario: '', first_mes: first ?? ('Hello from ' + name + '.'),
    mes_example: '', creator_notes: '', system_prompt: '', post_history_instructions: '', alternate_greetings: [], tags: [],
    creator: 'synthetic', character_version: '1',
    extensions: { risuai: { triggerscript: triggers, ...extra } }, group_only_greetings: [], assets: []
  }
})
const w = (f, c) => fs.writeFileSync(out + f, JSON.stringify(c))
// L1: onInput defined, then error() at top level (DV-1802-1, -3)
w('L1Err.json', card('L1Err', [trig('t1', "function onInput(id)\n  addChat(id, 'char', 'ONINPUT-RAN')\nend\nerror('synthetic boom')\n")]))
// L2: broken editDisplay listener + OK appending script (DV-1802-2)
w('L2Disp.json', card('L2Disp', [
  trig('broken', "listenEdit('editDisplay', function(id, data) return data .. ' [BROKEN]' end)\nerror('synthetic boom')\n"),
  trig('ok', "listenEdit('editDisplay', function(id, data) return data .. ' [OKAPP]' end)\n")]))
// L4: OK control, silent scripts
w('L4Ok.json', card('L4Ok', [trig('ok', "function onInput(id)\n  setChatVar(id, 'seen', 'yes')\nend\n")]))
// L5: visible markers for R50/R51: display edit, onInput and onOutput
w('L5Vis.json', card('L5Vis', [trig('vis', "listenEdit('editDisplay', function(id, data) return data .. ' [DISP-LUA]' end)\nfunction onInput(id)\n  addChat(id, 'char', 'LUA-IN-RAN')\nend\nfunction onOutput(id)\n  local n = getChatLength(id)\n  addChat(id, 'char', 'LUA-OUT-RAN')\nend\n")]))
// L6: simpleLLM from a button click, before any send (R55); low-level access needed for simpleLLM
w('L6Llm.json', card('L6Llm', [trig('llm', "function onButtonClick(id, data)\n  local r = simpleLLM(id, 'synthetic ping')\n  addChat(id, 'char', 'SLLM-DONE ' .. tostring(r and r.success))\nend\n")], { lowLevelAccess: true }, "Hello from L6Llm. <button risu-btn='go'>GOBTN</button>"))
console.log(fs.readdirSync(out))

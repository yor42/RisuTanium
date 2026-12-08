import { readFileSync, writeFileSync } from 'node:fs'
let s = readFileSync(new URL('./corpus2.mjs', import.meta.url), 'utf8')
s = s.replace("return `${r.padEnd(8)}", "const res = s === 0 ? M.UTF8ToString(lua.lua_tolstring ? lua.lua_tolstring(L, -1, null) : 0) : ''\n  return `${res} :: ${r.padEnd(8)}")
const lua = readFileSync(new URL('./gc.lua', import.meta.url), 'utf8')
for (const [name, pre] of [['default pause', ''], ['setpause 100', "collectgarbage('setpause', 100)"], ['generational', "collectgarbage('generational')"]]) {
  writeFileSync(new URL('./gc-' + name.replace(/ /g, '') + '.lua', import.meta.url), lua.replace('PAUSE', pre))
}
s = s.replace("readFileSync(new URL('./stair.lua', import.meta.url), 'utf8')],", "readFileSync(new URL('./gc-defaultpause.lua', import.meta.url), 'utf8')],\n  ['staircase pause100', readFileSync(new URL('./gc-setpause100.lua', import.meta.url), 'utf8')],\n  ['staircase generational', readFileSync(new URL('./gc-generational.lua', import.meta.url), 'utf8')],")
writeFileSync(new URL('./corpus3.mjs', import.meta.url), s)

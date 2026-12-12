import { open, R, sleep } from './h.mjs'
export const c = await open()
export const mclick = async (label, exact = false) => {
  const r = await c.ev(`(()=>{const L=${JSON.stringify(label)},E=${exact};const b=[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&(E?b.innerText.trim()===L:b.innerText.trim().startsWith(L))).pop();if(!b)return null;b.scrollIntoView({block:'center'});const q=b.getBoundingClientRect();return [q.x+q.width/2,q.y+q.height/2]})()`)
  if (!r) return false
  await c.mouse('mouseMoved', r[0], r[1]); await c.mouse('mousePressed', r[0], r[1]); await c.mouse('mouseReleased', r[0], r[1]); return true
}
export const xy = async (x, y) => { await c.mouse('mouseMoved', x, y); await c.mouse('mousePressed', x, y); await c.mouse('mouseReleased', x, y) }
export const btns = () => c.ev(`[...document.querySelectorAll('button')].filter(b=>b.offsetParent).map(b=>b.innerText.trim().slice(0,45)).filter(Boolean)`)
export { sleep }

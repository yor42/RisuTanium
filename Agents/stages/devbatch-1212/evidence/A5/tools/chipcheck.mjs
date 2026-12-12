import fs from 'node:fs'
const R='C:/Users/yor42/AppData/Local/Temp/devbatch-1212/runs/A5/'
export default async ({send,ev,sleep,touch}) => {
  const tag=process.env.NAME||'chip'
  const pos=async(txt)=>JSON.parse(await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(txt)}&&b.getBoundingClientRect().width>0);if(!b)return 'null';b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
  await ev(`(()=>{const t=document.querySelector('textarea');t.scrollIntoView({block:'center'});t.focus()})()`)
  await send('Input.insertText',{text:'chip check '+tag}); await sleep(400)
  let p=await pos('Send'); await touch(p.x,p.y)
  let ok=false
  for(let i=0;i<80&&!ok;i++){ await sleep(250); ok=await ev(`!![...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Allow file writes for this reply')`) }
  if(!ok) return 'no prompt'
  p=await pos('Allow file writes for this reply'); await touch(p.x,p.y)
  let chip=false
  for(let i=0;i<40&&!chip;i++){ await sleep(100); chip=await ev(`!!document.querySelector('[data-testid=utility-allowance]')`) }
  const m=async(label)=>JSON.parse(await ev(`(()=>{const q=s=>document.querySelector(s);const h=q('[data-testid=utility-header]'),c=q('[data-testid=utility-allowance]'),bd=q('[data-testid=utility-body]'),b=h&&h.querySelector('button');const R=e=>{if(!e)return null;const r=e.getBoundingClientRect();return {x:+r.x.toFixed(1),y:+r.y.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1),right:+r.right.toFixed(1)}};const bc=b&&b.getBoundingClientRect();const hit=bc?document.elementFromPoint(bc.x+bc.width/2,bc.y+bc.height/2):null;const hh=h&&h.querySelector('h1');const e=c&&c.querySelector('button');const ec=e&&e.getBoundingClientRect();const eh=ec?document.elementFromPoint(ec.x+ec.width/2,ec.y+ec.height/2):null;return JSON.stringify({label:${JSON.stringify(label)},vw:innerWidth,docScrollW:document.documentElement.scrollWidth,header:R(h),back:R(b),h1:R(hh),chip:R(c),chipText:c&&c.innerText.replace(/\\n/g,'|'),endBtn:R(e),endBtnHitIsEnd:eh?(eh===e||e.contains(eh)):null,bodyScrollTop:bd&&Math.round(bd.scrollTop),bodyScrollH:bd&&bd.scrollHeight,bodyClientH:bd&&bd.clientHeight,backHit:hit?(hit===b||b.contains(hit)):null,backHitTag:hit&&(hit.tagName+'|'+(hit.getAttribute('aria-label')||'')),chipWrapped:(c&&b)?(c.getBoundingClientRect().top>=b.getBoundingClientRect().bottom-1):null})})()`))
  const out={chipSeen:chip}
  await ev(`(()=>{const bd=document.querySelector('[data-testid=utility-body]');bd.scrollTop=0;return 1})()`); await sleep(200)
  out.top=await m('body-at-top')
  const s1=await send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(R+tag+'-top.png',Buffer.from(s1.data,'base64'))
  await ev(`(()=>{const bd=document.querySelector('[data-testid=utility-body]');bd.scrollTop=bd.scrollHeight;return 1})()`); await sleep(300)
  out.scrolled=await m('body-scrolled-to-bottom')
  const s2=await send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(R+tag+'-scrolled.png',Buffer.from(s2.data,'base64'))
  fs.writeFileSync(R+tag+'.json',JSON.stringify(out,null,1)); return out
}


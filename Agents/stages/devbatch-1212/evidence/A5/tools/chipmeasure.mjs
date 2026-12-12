import fs from 'node:fs'
const R='C:/Users/yor42/AppData/Local/Temp/devbatch-1212/runs/A5/'
export default async ({send,ev,sleep,touch}) => {
  const tag=process.env.NAME||'chip'
  await ev(`(()=>{if(!window.__hooked){window.__hooked=1;window.__reqs=[];const f=window.fetch;window.fetch=function(u,o){try{const b=o&&typeof o.body==='string'?JSON.parse(o.body):null;window.__reqs.push({u:String(u&&u.url||u).replace(/\\?.*/,''),tools:b&&Array.isArray(b.tools)?b.tools.map(t=>(t.function&&t.function.name)||t.name):null})}catch(e){window.__reqs.push({u:'err '+e.message})}return f.apply(this,arguments)}}return 1})()`)
  await ev(`(()=>{const t=document.querySelector('textarea');t.scrollIntoView({block:'center'});t.focus()})()`)
  await send('Input.insertText',{text:'chip check '+tag}); await sleep(400)
  const clickText=async(txt)=>{const r=JSON.parse(await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(txt)}&&b.getBoundingClientRect().width>0);if(!b)return 'null';b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(!r) return false; await touch(r.x,r.y); return true}
  await clickText('Send')
  let allowed=false
  for(let i=0;i<60&&!allowed;i++){ await sleep(500); if(await ev(`!![...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Allow file writes for this reply')`)){ allowed=await clickText('Allow file writes for this reply') } }
  const t1=Date.now()
  let chip=null
  for(let i=0;i<40&&!chip;i++){ await sleep(150); chip=await ev(`!!document.querySelector('[data-testid=utility-allowance]')`) }
  const m=async(label)=>JSON.parse(await ev(`(()=>{const q=s=>document.querySelector(s);const h=q('[data-testid=utility-header]'),c=q('[data-testid=utility-allowance]'),bd=q('[data-testid=utility-body]'),b=h&&h.querySelector('button');const R=e=>{if(!e)return null;const r=e.getBoundingClientRect();return {x:+r.x.toFixed(1),y:+r.y.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1)}};const bc=b&&b.getBoundingClientRect();const hit=bc?document.elementFromPoint(bc.x+bc.width/2,bc.y+bc.height/2):null;const hh=h&&h.querySelector('h1');return JSON.stringify({label:${JSON.stringify(label)},vw:innerWidth,header:R(h),back:R(b),h1:R(hh),chip:R(c),chipText:c&&c.innerText,bodyScrollTop:bd&&bd.scrollTop,bodyScrollH:bd&&bd.scrollHeight,bodyClientH:bd&&bd.clientHeight,backHit:hit?(hit===b||b.contains(hit)):null,backHitTag:hit&&(hit.tagName+'|'+(hit.getAttribute('aria-label')||''))})})()`))
  const out={allowed,chipSeen:chip,msAfterAllow:Date.now()-t1}
  out.before=await m('before-scroll')
  const shot1=await send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(R+tag+'-top.png',Buffer.from(shot1.data,'base64'))
  await ev(`(()=>{const bd=document.querySelector('[data-testid=utility-body]');bd.scrollTop=bd.scrollHeight;return 1})()`); await sleep(300)
  out.afterScroll=await m('after-scroll-to-bottom')
  const shot2=await send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(R+tag+'-scrolled.png',Buffer.from(shot2.data,'base64'))
  await ev(`(()=>{const bd=document.querySelector('[data-testid=utility-body]');bd.scrollTop=0;return 1})()`)
  // real touch on Back centre is not done here (would leave Utility); hit-test only.
  out.reqs=await ev(`JSON.stringify(window.__reqs)`)
  fs.writeFileSync(R+tag+'.json',JSON.stringify(out,null,1)); return out
}


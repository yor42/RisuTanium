import fs from 'node:fs'
import { connect, RUN } from './lib.mjs'
const c = await connect()
const r = await c.ev(`(async()=>{
 const cell=document.querySelector('[data-part=asset-cell]'); let sc=cell; while(sc&&!/(auto|scroll)/.test(getComputedStyle(sc).overflowY)) sc=sc.parentElement
 const ul=()=>document.querySelector('[data-part=asset-cell]')?.closest('ul,[role=list]')
 const raf=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
 const lis=()=>[...ul().querySelectorAll(':scope > li')]
 const cov=()=>{const s=sc.getBoundingClientRect(); const rs=lis().map(l=>l.getBoundingClientRect()).filter(b=>b.bottom>s.top&&b.top<s.bottom).sort((a,b)=>a.top-b.top); if(!rs.length) return {gap:true,n:0}; let y=Math.max(s.top,rs[0].top); const first=rs[0].top-s.top; let gap=0; let cur=rs[0].bottom; for(let i=1;i<rs.length;i++){ gap=Math.max(gap,rs[i].top-cur); cur=Math.max(cur,rs[i].bottom)} const tail=s.bottom-cur; return {gapTop:first>2?first:0,gapInner:gap,gapBottom:tail>2?tail:0,n:rs.length}}
 const total=Number(lis()[0].getAttribute('aria-setsize')); const ch=sc.clientHeight; const step=Math.round(ch*0.9)
 let maxInner=0, steps=0, maxNodes=0, minNodes=1e9, maxLi=0, gapSteps=0, firstGap=null, gapSamples=[]; const t0=performance.now()
 const base=sc.scrollTop
 for(let y=base;y<sc.scrollHeight;y+=step){ sc.scrollTop=y; await raf(); steps++; const n=document.querySelectorAll('*').length; maxNodes=Math.max(maxNodes,n); minNodes=Math.min(minNodes,n); const k=cov(); maxLi=Math.max(maxLi,lis().length); maxInner=Math.max(maxInner,k.gapInner||0); if(y>1000&&(k.gapTop>24||k.gapInner>24||k.gapBottom>24||k.n===0)){ gapSteps++; if(gapSamples.length<8) gapSamples.push([y,k]) } }
 sc.scrollTop=sc.scrollHeight; await raf(); await raf()
 const L=lis(); const last=L[L.length-1]; const lastInput=last.querySelector('input')
 const k2=cov()
 return JSON.stringify({maxInnerGapPx:maxInner,total,steps,step,clientHeight:ch,scrollHeight:sc.scrollHeight,ms:Math.round(performance.now()-t0),maxNodes,minNodes,maxLiMounted:maxLi,gapSteps,gapSamples,endPos:last.getAttribute('aria-posinset'),endName:lastInput&&lastInput.value,endCoverage:k2,scrollTopAtEnd:sc.scrollTop})
})()`)
fs.writeFileSync(RUN + '\\scroll-through.json', r); console.log(r)
await c.shot('scroll-end')
process.exit(0)


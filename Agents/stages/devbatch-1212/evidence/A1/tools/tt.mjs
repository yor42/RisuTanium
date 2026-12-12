// env TXT (exact label), optional NTH; taps visible button/menuitem/tab/label with that label; then prints visible labels
export default async ({ev,sleep,touch}) => {
  const txt=process.env.TXT; const nth=+(process.env.NTH||0)
  let res='no tap'
  if(txt){ const p=JSON.parse(await ev(`(()=>{const els=[...document.querySelectorAll('button,[role=menuitem],[role=tab],a,label,[role=switch],[role=checkbox]')].filter(b=>b.offsetParent!==null||getComputedStyle(b).position==='fixed').filter(b=>(b.innerText||b.getAttribute('aria-label')||'').trim()===${JSON.stringify(txt)});const e=els[${nth}];if(!e)return 'null';e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2,n:els.length})})()`)); if(p){ await sleep(250); const q=JSON.parse(await ev(`(()=>{const els=[...document.querySelectorAll('button,[role=menuitem],[role=tab],a,label,[role=switch],[role=checkbox]')].filter(b=>b.offsetParent!==null||getComputedStyle(b).position==='fixed').filter(b=>(b.innerText||b.getAttribute('aria-label')||'').trim()===${JSON.stringify(txt)});const r=els[${nth}].getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); await touch(q.x,q.y); res='tapped '+txt+' n='+p.n } else res='NOT FOUND '+txt
  }
  await sleep(+(process.env.WAIT||1400))
  const labels=await ev(`JSON.stringify([...document.querySelectorAll('button,[role=menuitem],[role=tab],a,label,[role=switch],[role=checkbox]')].filter(b=>b.offsetParent!==null||getComputedStyle(b).position==='fixed').map(b=>(b.innerText||b.getAttribute('aria-label')||'').trim().replace(/\\n/g,' ').slice(0,28)).filter(Boolean).slice(0,45))`)
  return res+' :: '+labels
}

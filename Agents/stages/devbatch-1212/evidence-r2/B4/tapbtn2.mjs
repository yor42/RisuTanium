// TXT env: prefix of a visible button/tab text to tap by CDP touch
export default async ({ ev, touch, sleep }) => {
  const t = process.env.TXT
  const p = JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button,[role=tab],a')].find(b=>b.offsetParent!==null&&b.innerText.trim().startsWith(${JSON.stringify(t)}));if(!e)return 'null';e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
  if (!p) return 'not found'
  await touch(p.x, p.y); await sleep(1500)
  return 'tapped ' + t + ' body=' + (await ev('document.body.innerText.slice(0,100)')).replace(/\n/g, '|')
}


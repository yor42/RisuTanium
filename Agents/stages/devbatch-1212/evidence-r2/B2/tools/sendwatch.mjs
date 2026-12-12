export default async ({ev,sleep,touch}) => {
  const r=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Send');const b=e.getBoundingClientRect();return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2})})()`)); await touch(r.x,r.y)
  for(let i=0;i<8;i++){ await sleep(700); console.log(i, (await ev(`document.body.innerText.replace(/\\n+/g,'|').slice(0,600)`))) }
}

export default async ({touch,sleep,ev})=>{
  await touch(+process.env.X,+process.env.Y,120); await sleep(1500)
  return await ev(`JSON.stringify([...document.querySelectorAll('button,[data-part*=library-row]')].filter(b=>b.offsetParent).map(b=>(b.getAttribute('aria-label')||b.innerText).trim().replace(/\\s+/g,' ').slice(0,25)).filter(Boolean).slice(0,40))`)
}

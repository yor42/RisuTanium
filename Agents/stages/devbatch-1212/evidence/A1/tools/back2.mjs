export default async ({send,ev,sleep,touch}) => {
  await touch(22,47); await sleep(1500)
  return await ev(`JSON.stringify({t:[...document.querySelectorAll('button')].filter(b=>b.offsetParent!==null).map(b=>(b.innerText||b.getAttribute('aria-label')||'').trim().slice(0,30)).filter(Boolean).slice(0,30)})`)
}

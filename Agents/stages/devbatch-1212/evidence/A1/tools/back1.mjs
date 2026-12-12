export default async ({send,ev,sleep,touch}) => {
  await touch(29,62); await sleep(1800)   // header arrow, css coords from screenshot (58/2.627,125/2.627)
  return await ev(`JSON.stringify({t:document.body.innerText.slice(0,200).replace(/\\n/g,' | '),rows:[...document.querySelectorAll('[data-part*=library-row]')].map(e=>e.innerText.split('\\n')[0])})`)
}

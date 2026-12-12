export default async ({ev,send,sleep}) => {
  await ev(`(()=>{const e=[...document.querySelectorAll('input[type=text]')].find(x=>x.placeholder==='https//...');e.focus();e.select()})()`)
  await send('Input.insertText',{text:process.env.URL})
  await sleep(300)
  await ev(`(()=>{const e=[...document.querySelectorAll('input[type=text]')].find(x=>x.placeholder==='https//...');e.dispatchEvent(new Event('change',{bubbles:true}));e.blur()})()`)
  await sleep(500)
  return ev(`JSON.stringify({u:[...document.querySelectorAll('input[type=text]')].find(x=>x.placeholder==='https//...').value,stream:[...document.querySelectorAll('input[type=checkbox]')].map(c=>c.checked)})`)
}

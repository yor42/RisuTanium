export default async ({ev,send,sleep}) => {
  await ev(`(()=>{const e=document.querySelector('[data-testid=utility-cap-input]');e.focus();e.select()})()`)
  await send('Input.insertText',{text:process.env.CAP}); await sleep(300)
  await ev(`(()=>{const e=document.querySelector('[data-testid=utility-cap-input]');e.dispatchEvent(new Event('change',{bubbles:true}));e.blur()})()`)
  await sleep(600)
  return ev(`document.querySelector('[data-testid=utility-cap-input]').value+' | '+document.body.innerText.slice(0,0)`)
}

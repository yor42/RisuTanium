export default async ({ev,send,sleep}) => {
  const setsel=async(i,k)=>{await ev(`(()=>{const s=document.querySelectorAll('select')[${i}];s.value=s.options[${k}].value;s.dispatchEvent(new Event('change',{bubbles:true}));s.dispatchEvent(new Event('input',{bubbles:true}))})()`); await sleep(500)}
  await setsel(0,1); await setsel(1,1)
  await ev(`(()=>{const e=document.querySelector('[data-testid=utility-cap-input]');e.focus();e.select()})()`)
  await send('Input.insertText',{text:process.env.CAP||'1000'}); await sleep(300)
  await ev(`(()=>{const e=document.querySelector('[data-testid=utility-cap-input]');e.dispatchEvent(new Event('change',{bubbles:true}));e.blur()})()`); await sleep(500)
  await ev(`(()=>{const t=document.querySelector('textarea');t.focus()})()`); await send('Input.insertText',{text:'list my files'}); await sleep(300)
  return ev(`JSON.stringify({sel:[...document.querySelectorAll('select')].map(s=>s.value),cap:document.querySelector('[data-testid=utility-cap-input]').value,ta:document.querySelector('textarea').value,dis:[...document.querySelectorAll('button')].filter(b=>b.textContent.trim()==='Send').map(b=>b.disabled)})`)
}

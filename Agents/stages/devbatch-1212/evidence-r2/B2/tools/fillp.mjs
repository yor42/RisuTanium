export default async ({ev,send,sleep}) => {
  const fill=async(sel,idx,text)=>{ await ev(`(()=>{const e=document.querySelectorAll(${JSON.stringify(sel)})[${idx}];e.focus();e.select&&e.select()})()`); await send('Input.insertText',{text}); await sleep(200); await ev(`(()=>{const e=document.querySelectorAll(${JSON.stringify(sel)})[${idx}];e.dispatchEvent(new Event('change',{bubbles:true}));e.blur()})()`); await sleep(300) }
  await fill('input[type=text]',0,'Synthetic task')
  await fill('textarea',0,'Use the tools when asked.')
  return ev(`document.body.innerText.slice(0,500)`)
}

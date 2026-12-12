export default async ({ev,send,sleep}) => {
  await ev(`(()=>{const t=document.querySelectorAll('textarea')[1];t.focus();t.select()})()`)
  await send('Input.insertText',{text:"function onInput(id)\n  addChat(id, 'char', 'ONINPUT-RAN')\nend\n"})
  await sleep(500)
  await ev(`document.querySelectorAll('textarea')[1].blur()`); await sleep(800)
  return await ev(`document.querySelectorAll('textarea')[1].value`)
}

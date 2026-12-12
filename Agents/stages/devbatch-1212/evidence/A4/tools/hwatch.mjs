export default async ({ev,sleep}) => {
  const rows=[]; const n=+(process.env.N||12), gap=+(process.env.GAP||5000)
  for(let i=0;i<n;i++){ let r; try{ r=await ev(`JSON.stringify((()=>{const m=[...document.querySelectorAll('[data-part=chat-message]')];const txt=m.map(x=>x.textContent).join(' ');return {t:new Date().toISOString(),vis:document.visibilityState,marker:txt.split('[mock-reply]').length-1,gen:document.querySelectorAll('[data-part=chat-stop],[aria-label*=Stop]').length,n:m.length,lastLen:m.length?m[m.length-1].textContent.length:0}})())`) }catch(e){ r='ERR '+e.message.slice(0,80) } rows.push(r); console.log(r); await sleep(gap) }
  return 'done'
}

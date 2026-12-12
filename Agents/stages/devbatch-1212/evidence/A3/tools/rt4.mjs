export default async ({ev,touch,sleep})=>{
 const tapxy=async(x,y)=>{await touch(x,y);await sleep(1800)}
 await ev(`document.querySelectorAll("[data-chat-index]").forEach(e=>{e.__tag=1}); __risuEditDisplay.reset(); 1`)
 const out={}
 await tapxy(53,141)  // gear (page css px: 105/2.63)
 out.afterGear=await ev(`document.body.innerText.split(String.fromCharCode(10)).slice(0,6).join(" | ")`)
 out.passesInSettings=await ev(`__risuEditDisplay.snapshot().totals.passes`)
 return JSON.stringify(out)
}

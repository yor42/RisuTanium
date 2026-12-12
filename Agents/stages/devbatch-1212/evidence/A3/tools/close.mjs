export default async ({send,ev,sleep,touch})=>{
 await touch(200,60); await sleep(1200)
 const a=await ev(`!!document.querySelector("[data-part=chat-sheet]")`)
 return JSON.stringify({sheetStill:a})
}

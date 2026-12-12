import fs from 'node:fs'
const j=JSON.parse(fs.readFileSync(process.argv[2],'utf8'))
console.log(JSON.stringify(j,(k,v)=>Array.isArray(v)&&v.length>6?'['+v.length+' items: '+JSON.stringify(v.slice(0,3)).slice(0,100)+']':v,1).slice(0,2200))

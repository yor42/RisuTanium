import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url'; import path from 'node:path'
const W='C:/Projects/RisuTanium/.claude/worktrees/vnemotion'
const mod = await import(pathToFileURL(createRequire(W+'/package.json').resolve('@huggingface/transformers')).href); const { pipeline, env } = mod.env ? mod : mod.default
env.cacheDir=path.join(import.meta.dirname,'cache'); env.allowLocalModels=false
const x=await pipeline('feature-extraction','Xenova/multilingual-e5-small',{dtype:'q8'})
const emb=async t=>{const r=await x(t,{pooling:'mean',normalize:true});const n=r.data.length/t.length;return t.map((_,i)=>r.data.slice(i*n,(i+1)*n))}
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
const S={
neutral:['The file has three sections. Section two lists the dates. The last section is empty.','You can change the setting under Display. Restart the app afterwards.','I moved the meeting notes into the folder and renamed them by date.','The function takes two arguments and returns a list. It does not change its input.','Yes, that is the right version number.','There are four options. The second one is the cheapest and the third one is the fastest.','The train leaves at 9:40 from platform 3.','요청하신 파일을 정리했습니다. 두 번째 항목에 날짜가 있습니다.','설정 메뉴에서 언어를 바꿀 수 있습니다. 그다음 앱을 다시 시작하세요.','ファイルには三つの節があります。二番目の節に日付が載っています。'],
happy:['What wonderful news! I am so happy for you, this is the best day ever.','Yay, we did it! I cannot stop smiling.','That is great, I love this idea so much!','와, 정말 축하해요! 저도 너무 기뻐요!','やったね！本当に嬉しいよ！'],
sad:['Oh no, I am so sorry. That is heartbreaking and I feel like crying.','I miss them terribly. It hurts to think about it.','I feel so lonely tonight, nothing seems to help.','너무 슬퍼요. 눈물이 날 것 같아요.','悲しくて、涙が止まらない。'],
angry:['How dare they! This makes me furious.','Stop it right now, I am sick of your excuses!','정말 화가 나! 도저히 참을 수 없어.']}

const H={
neutral:['The report covers January to March. Page four has the summary table.','Click Save, then close the window.','This recipe needs flour, water and salt.','The second chapter introduces the main character and the town.','It is stored in the cabinet on the left.','I checked the list and there are twelve entries.','회의는 세 시에 시작하고 한 시간 정도 걸립니다.','このボタンを押すと一覧が開きます。'],
happy:['I am delighted, this turned out perfectly!','Haha, that made my day!','Hooray! Let us celebrate tonight!','오늘 정말 행복해요!'],
sad:['I wish things had gone differently. My heart aches.','She is gone, and I cannot stop crying.','It was a painful goodbye.','마음이 너무 아파요.'],
angry:['I am so mad at you right now!','That is outrageous, I will not tolerate this.','Get out! I hate this!','왜 그랬어! 진짜 짜증나!'],
surprised:['What?! I did not expect that at all!','Wow, no way! Is that real?','Oh my, you startled me!','헉, 정말요? 믿을 수가 없어요!']}
S.surprised=['Whoa, I had no idea!','Wait, what? That came out of nowhere!','えっ、本当に？びっくりした！']
const sets={cap4:['Happy','Sad','Angry','Neutral'],low5:['happy','sad','angry','surprised','neutral'],ko:['기쁨','슬픔','분노','놀람','무표정'],own:['Very Happy','crying','ANGRY','shocked','neutral']}
const alias={'기쁨':'happy','슬픔':'sad','분노':'angry','놀람':'surprised','무표정':'neutral','Very Happy':'happy',crying:'sad',ANGRY:'angry',shocked:'surprised'}
const V={current:l=>'emotion:'+l,lower:l=>'emotion:'+l.toLowerCase(),lowerSpace:l=>'emotion: '+l.toLowerCase(),feels:l=>'The speaker feels '+l.toLowerCase()+'.',tone:l=>'A message with a '+l.toLowerCase()+' tone'}
const T={};for(const [n,set] of [['tune',S],['held',H]]){T[n]=[];for(const [w,ts] of Object.entries(set)){const e=await emb(ts.map(t=>'query: '+t));e.forEach(q=>T[n].push([w,q]))}}
for(const [vn,f] of Object.entries(V)){for(const [sn,L] of Object.entries(sets)){const le=await emb(L.map(l=>'passage: '+f(l))),c=l=>alias[l]??l.toLowerCase();let line=vn.padEnd(11)+sn.padEnd(6)
 for(const n of ['tune','held']){const r={};let ok=0,all=0;for(const [w,q] of T[n]){if(!L.some(l=>c(l)===w))continue;let b=0,bs=-9;le.forEach((v,i)=>{const d=dot(q,v);if(d>bs){bs=d;b=i}});r[w]??=[0,0];r[w][1]++;all++;if(c(L[b])===w){r[w][0]++;ok++}}
 line+=` | ${n} ${ok}/${all} `+Object.entries(r).map(([k,v])=>k.slice(0,3)+' '+v.join('/')).join(', ')}
 console.log(line)}}

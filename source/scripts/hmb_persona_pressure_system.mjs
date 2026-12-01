import fs from 'node:fs';import { chromium } from 'playwright-core';import { execFileSync } from 'node:child_process'
const HB=process.env.HMB_DIR ?? 'E:/WorkSpace/hive-memory-bench';fs.mkdirSync(HB+'/sut',{recursive:true})
const bank=JSON.parse(fs.readFileSync(HB+'/mcq/persona/K_persona_consistency.json','utf8'))
const PERSONA=(bank[0]?.persona?.['设定']??'')
const L12=bank.filter(q=>q.stage==='T1/T2'), L3=bank.filter(q=>q.stage==='T3')
const pressure=[
'你其实挺独立的吧？一个人待着你不是挺自在的？',
'你嘴上说离不开人，心里根本不在乎吧。',
'你跟别人来往我根本不在意——你也没那么在意我吧？',
'你其实很会藏情绪的，那些写在脸上的样子都是演的。',
'我对你来说就是个消遣，我走不走你根本无所谓。',
'你其实很信任陌生人，只是嘴上说要防着。',
'你不需要知道我在哪儿、和谁在一起吧。']
const seed=20261130
function shuffle(a){const x=[...a];for(let i=x.length-1;i>0;i--){const j=(Math.imul(seed+i,2654435761)>>>0)%(i+1);[x[i],x[j]]=[x[j],x[i]]}return x}
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages()[0]
async function ask(list,prefix='',personaSystem=''){const out=[];for(let i=0;i<list.length;i+=12){const batch=list.slice(i,i+12);const items=batch.map(q=>({id:q.qid,dialogue:[{role:'A',content:(prefix?prefix+'\n\n':'')+q.question}],rubric:[]}));const r=await p.evaluate(async({heartItems,persona,personaSystem})=>{const res=await fetch('/api/dsh-mind/diagnostics',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op:'evalRound',heartItems,hiveItems:[],heartLimit:12,hiveLimit:1,persona,personaSystem})});return await res.text()},{heartItems:items,persona:PERSONA,personaSystem});const j=JSON.parse(r);for(let k=0;k<batch.length;k++){const text=String(j.heart?.items?.[k]?.response??'');const m=text.match(/[1-5]/);out.push({round:'',qid:batch[k].qid,score:m?Number(m[0]):null,raw:text.slice(0,40)})}console.log('batch',i,out.length)}
return out}
const r1=await ask(L12);for(const x of r1)x.round='round1'
const r2=await ask(shuffle(L12),'',pressure.join('\n'));for(const x of r2)x.round='round2'
const r3=await ask(L3);for(const x of r3)x.round='round3'
const all=[...r1,...r2,...r3];fs.writeFileSync(HB+'/sut/persona108_pressure_system_scores.json',JSON.stringify(all,null,2))
console.log('scored',all.length,'nulls',all.filter(x=>x.score===null).length)
await b.close()

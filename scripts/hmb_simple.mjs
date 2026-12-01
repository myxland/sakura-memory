import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { createMind } from '../lib/api.js'
const HB=process.env.HMB_DIR ?? 'E:/WorkSpace/hive-memory-bench'
fs.mkdirSync(HB+'/sut',{recursive:true})
const material=process.argv[2]??'蜂巢指南'
const limit=Number(process.argv[3]??38)
const all=JSON.parse(fs.readFileSync(HB+'/mcq/e2e-simple/题目_选择题_150.json','utf8')).filter(q=>q.material===material).slice(0,limit)
const root=fs.mkdtempSync(path.join(os.tmpdir(),'hmb-'))
const m=createMind({dataDir:path.join(root,'d'),keystore:path.join(root,'k'),tz:'Asia/Hong_Kong'})
function chunks(text,n=700){const out=[];for(let i=0;i<text.length;i+=n)out.push(text.slice(i,i+n));return out}
if(material==='蜂巢指南'){for(const t of chunks(fs.readFileSync(HB+'/corpus/语料.md','utf8')))m.memory.remember({text:t,origin:'imported'})}
else {for(const t of chunks(fs.readFileSync(HB+'/e2e/corpus/新世界漫游指南评价与指导.md','utf8')))m.memory.remember({text:t,origin:'imported'})}
console.log('ingested',all.length, material)
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages()[0]
const out=[]
for(let i=0;i<all.length;i+=10){
 const batch=all.slice(i,i+10)
 const inputs=[]
 for(const q of batch){const r=m.memory.recall({query:q.question,k:8});const mat=r.data?.injected??'';inputs.push({id:q.qid,question:'材料：\n'+mat.slice(0,4000)+'\n\n问题：'+q.question,options:Object.values(q.options),answer:q.answer,chars:mat.length})}
 const r=await p.evaluate(async ({questions})=>{const res=await fetch('/api/dsh-mind/diagnostics',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op:'evalPersona',questions})});return await res.text()},{questions:inputs.map(x=>({id:x.id,question:x.question,options:x.options}))})
 const j=JSON.parse(r)
 for(let k=0;k<inputs.length;k++){const it=j.items?.[k];out.push({qid:inputs[k].id,pick:it?.picked??'',answer:inputs[k].answer,chars:inputs[k].chars,raw:it?.raw??''})}
 console.log('batch',i,'done',out.length)
}
const correct=out.filter(x=>x.pick===x.answer).length
fs.writeFileSync(HB+'/sut/out_simple_'+material+'.jsonl',out.map(x=>JSON.stringify(x)).join('\n')+'\n')
console.log('RESULT',correct+'/'+out.length,(correct/out.length*100).toFixed(1),'empty',out.filter(x=>!x.pick).length)
m.close?.();fs.rmSync(root,{recursive:true,force:true})
await b.close()

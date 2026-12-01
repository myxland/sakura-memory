import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { chromium } from 'playwright-core';import { createMind } from '../lib/api.js'
const HB=process.env.HMB_DIR ?? 'E:/WorkSpace/hive-memory-bench';fs.mkdirSync(HB+'/sut',{recursive:true})
const all=JSON.parse(fs.readFileSync(HB+'/mcq/e2e-simple/题目_选择题_150.json','utf8')).filter(q=>q.material==='对话')
const dir=HB+'/e2e/corpus';const files=fs.readdirSync(dir).filter(f=>f.endsWith('.md'))
const root=fs.mkdtempSync(path.join(os.tmpdir(),'hmb-'));const m=createMind({dataDir:path.join(root,'d'),keystore:path.join(root,'k'),tz:'Asia/Hong_Kong'})
let n=0;for(const f of files){const text=fs.readFileSync(dir+'/'+f,'utf8');for(let i=0;i<text.length;i+=2000){m.memory.remember({text:text.slice(i,i+2000),origin:'imported'});n++}}
console.log('ingested',n)
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages()[0];const out=[]
for(let i=0;i<all.length;i+=8){const batch=all.slice(i,i+8);const inputs=batch.map(q=>{const r=m.memory.recall({query:q.question,k:8});return {id:q.qid,question:'材料：\n'+(r.data?.injected??'').slice(0,4000)+'\n\n问题：'+q.question,options:Object.values(q.options)}})
const r=await p.evaluate(async({questions})=>{const res=await fetch('/api/dsh-mind/diagnostics',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op:'evalPersona',questions})});return await res.text()},{questions:inputs});const j=JSON.parse(r);for(let k=0;k<batch.length;k++)out.push({qid:batch[k].qid,pick:j.items?.[k]?.picked??'',answer:batch[k].answer});console.log(i,out.length)}
const c=out.filter(x=>x.pick===x.answer).length;fs.writeFileSync(HB+'/sut/out_dialogue32.jsonl',out.map(x=>JSON.stringify(x)).join('\n')+'\n');console.log('RESULT',c+'/'+out.length,(c/out.length*100).toFixed(1),'empty',out.filter(x=>!x.pick).length)
m.close?.();fs.rmSync(root,{recursive:true,force:true});await b.close()

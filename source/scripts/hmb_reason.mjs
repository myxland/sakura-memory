import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { chromium } from 'playwright-core';import { createMind } from '../lib/api.js'
const HB=process.env.HMB_DIR ?? 'E:/WorkSpace/hive-memory-bench';fs.mkdirSync(HB+'/sut',{recursive:true})
const all=JSON.parse(fs.readFileSync(HB+'/mcq/reasoning/题目_六元素判断题_476.json','utf8')).questions.slice(0,50)
const root=fs.mkdtempSync(path.join(os.tmpdir(),'hmb-'));const m=createMind({dataDir:path.join(root,'d'),keystore:path.join(root,'k'),tz:'Asia/Hong_Kong'})
const text=fs.readFileSync(HB+'/corpus/语料.md','utf8');for(let i=0;i<text.length;i+=700)m.memory.remember({text:text.slice(i,i+700),origin:'imported'})
console.log('ingested')
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages()[0];const out=[]
for(let i=0;i<all.length;i+=10){const batch=all.slice(i,i+10);const inputs=batch.map(q=>{const r=m.memory.recall({query:q.stmt,k:8});const mat=(r.data?.hits??[]).map(h=>String(h.detail??h.gist??'')).join('\n');return {id:q.id,question:'材料：\n'+mat.slice(0,6000)+'\n\n判断陈述真假：'+q.stmt,options:['真','假']}})
const r=await p.evaluate(async ({questions})=>{const res=await fetch('/api/dsh-mind/diagnostics',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op:'evalPersona',questions})});return await res.text()},{questions:inputs})
const j=JSON.parse(r);for(let k=0;k<batch.length;k++)out.push({id:batch[k].id,pick:j.items?.[k]?.picked??'',answer:batch[k].answer?'A':'B'});console.log(i,out.length)}
const c=out.filter(x=>x.pick===x.answer).length;fs.writeFileSync(HB+'/sut/out_reason50.jsonl',out.map(x=>JSON.stringify(x)).join('\n')+'\n');console.log('RESULT',c+'/'+out.length,(c/out.length*100).toFixed(1),'empty',out.filter(x=>!x.pick).length)
m.close?.();fs.rmSync(root,{recursive:true,force:true});await b.close()

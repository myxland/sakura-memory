import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { chromium } from 'playwright-core';import { createMind } from '../lib/api.js'
const HB=process.env.HMB_DIR ?? 'E:/WorkSpace/hive-memory-bench';fs.mkdirSync(HB+'/sut',{recursive:true})
const all=JSON.parse(fs.readFileSync(HB+'/mcq/reasoning/题目_六元素判断题_476.json','utf8')).questions
const corpus=fs.readFileSync(HB+'/corpus/语料.md','utf8');const parts=corpus.split(/\n(?=## 第[一二三四五六七八九十百]+章)/);const chunks=[]
for(const sec of parts){const title=(sec.match(/^## (第[^\n]+)/)??[])[1]??'';for(let i=0;i<sec.length;i+=600)chunks.push((title?title+'：':'')+sec.slice(i,i+600))}
const root=fs.mkdtempSync(path.join(os.tmpdir(),'hmb-'));const m=createMind({dataDir:path.join(root,'d'),keystore:path.join(root,'k'),tz:'Asia/Hong_Kong'});const idIndex=new Map()
for(let i=0;i<chunks.length;i++){const r=m.memory.remember({text:chunks[i],origin:'imported'});if(r.data?.id)idIndex.set(r.data.id,i)}
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages()[0];const out=[]
for(let i=0;i<all.length;i+=10){const batch=all.slice(i,i+10);const inputs=batch.map(q=>{const ps=String(q.stmt).split(' · ');const query=(ps[0]+' '+(ps[1]??'')+' '+(ps[2]??'')+' '+(ps[3]??'')).trim();const r=m.memory.recall({query,k:8});const idxs=(r.data?.hits??[]).map(h=>idIndex.get(h.id)).filter(x=>Number.isInteger(x));const seen=new Set();const mat=[];for(const idx of idxs){for(const j of [idx-1,idx,idx+1]){if(j>=0&&j<chunks.length&&!seen.has(j)){seen.add(j);mat.push(chunks[j])}}}return {id:q.id,question:'材料：\n'+mat.join('\n').slice(0,8000)+'\n\n逐项核对六元素后判断陈述真假：'+q.stmt,options:['真','假']}})
const r=await p.evaluate(async ({questions})=>{const res=await fetch('/api/dsh-mind/diagnostics',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op:'evalPersona',questions})});return await res.text()},{questions:inputs})
const j=JSON.parse(r);for(let k=0;k<batch.length;k++)out.push({id:batch[k].id,pick:j.items?.[k]?.picked??'',answer:batch[k].answer?'A':'B'});console.log(i,out.length)}
const c=out.filter(x=>x.pick===x.answer).length;fs.writeFileSync(HB+'/sut/out_reason476_neighbor.jsonl',out.map(x=>JSON.stringify(x)).join('\n')+'\n');console.log('RESULT',c+'/'+out.length,(c/out.length*100).toFixed(1),'empty',out.filter(x=>!x.pick).length)
m.close?.();fs.rmSync(root,{recursive:true,force:true});await b.close()

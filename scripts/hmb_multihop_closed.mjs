import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { chromium } from 'playwright-core';import { createMind } from '../lib/api.js'
const HB=process.env.HMB_DIR ?? 'E:/WorkSpace/hive-memory-bench';fs.mkdirSync(HB+'/sut',{recursive:true})
const qs=JSON.parse(fs.readFileSync(HB+'/mcq/reasoning/题目_多跳六元素_rubric92_平衡掩码.json','utf8'))
const pts=[];for(const q of qs)for(let i=0;i<q.points.length;i++)pts.push({qid:q.qid,pi:i,truth:q.points[i].answer,stmt:q.points[i].stmt})
const LIMIT=50; pts.splice(LIMIT)
const corpus=fs.readFileSync(HB+'/corpus/语料.md','utf8');const parts=corpus.split(/\n(?=## 第[一二三四五六七八九十百]+章)/);const chunks=[]
for(const sec of parts){const title=(sec.match(/^## (第[^\n]+)/)??[])[1]??'';for(let i=0;i<sec.length;i+=600)chunks.push((title?title+'：':'')+sec.slice(i,i+600))}
const root=fs.mkdtempSync(path.join(os.tmpdir(),'hmb-'));const m=createMind({dataDir:path.join(root,'d'),keystore:path.join(root,'k'),tz:'Asia/Hong_Kong'});const idxMap=new Map()
for(let i=0;i<chunks.length;i++){const r=m.memory.remember({text:chunks[i],origin:'imported'});if(r.data?.id)idxMap.set(r.data.id,i)}
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const p=b.contexts()[0].pages()[0]
function materialfor(stmt){ return ''; const r=m.memory.recall({query:stmt,k:8});const idx=(r.data?.hits??[]).map(h=>idxMap.get(h.id)).filter(Number.isInteger);const seen=new Set();const mat=[];for(const i of idx)for(const j of [i-1,i,i+1])if(j>=0&&j<chunks.length&&!seen.has(j)){seen.add(j);mat.push(chunks[j])}return mat.join('\n').slice(0,7000)}
const batches=[];for(let i=0;i<pts.length;i+=10)batches.push(pts.slice(i,i+10))
const rows=[];let next=0
async function worker(){while(true){const bi=next++;if(bi>=batches.length)break;const batch=batches[bi];const items=batch.map(x=>({id:x.qid+'_'+x.pi,dialogue:[{role:'A',content:'材料：\n'+materialfor(x.stmt)+'\n\n判断这条陈述是否符合材料，只回答“是”或“否”，不要解释：\n'+x.stmt}],rubric:[]}));let j;for(let a=0;a<3;a++){try{const r=await p.evaluate(async({heartItems})=>{const res=await fetch('/api/dsh-mind/diagnostics',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op:'evalRound',heartItems,hiveItems:[],heartLimit:10,hiveLimit:1})});return await res.text()},{heartItems:items});j=JSON.parse(r);break}catch(e){await new Promise(r=>setTimeout(r,2000))}}if(!j){console.log('FAIL',bi);continue}for(let k=0;k<batch.length;k++){const text=String(j.heart?.items?.[k]?.response??'');const yes=text.includes('是');const no=text.includes('否');rows.push({qid:batch[k].qid,pi:batch[k].pi,truth:batch[k].truth,got:yes&&!no?true:no&&!yes?false:null,raw:text.slice(0,30)})}console.log('batch',bi,rows.length)}}
await Promise.all([worker(),worker(),worker(),worker()])
const tp=rows.filter(r=>r.truth&&r.got===true).length,fn=rows.filter(r=>r.truth&&r.got===false).length,fp=rows.filter(r=>!r.truth&&r.got===true).length,tn=rows.filter(r=>!r.truth&&r.got===false).length,unk=rows.filter(r=>r.got===null).length
const acc=(tp+tn)/Math.max(1,rows.length),bal=((tp/Math.max(1,tp+fn))+(tn/Math.max(1,tn+fp)))/2
const byq={};for(const r of rows)(byq[r.qid]??=[]).push(r);const allq=Object.values(byq).filter(a=>a.length>0&&a.every(r=>r.got!==null&&r.got===r.truth)).length
const rep={totalPoints:rows.length,tp,fn,fp,tn,unknown:unk,pointAcc:Number((acc*100).toFixed(1)),balancedAcc:Number((bal*100).toFixed(1)),questions:Object.keys(byq).length,allQuestions:allq}
fs.writeFileSync(HB+'/sut/out_multihop50_closed.jsonl',rows.map(x=>JSON.stringify(x)).join('\n')+'\n');fs.writeFileSync(HB+'/sut/multihop50_closed_report.json',JSON.stringify(rep,null,2));console.log(JSON.stringify(rep))
m.close?.();fs.rmSync(root,{recursive:true,force:true});await b.close()

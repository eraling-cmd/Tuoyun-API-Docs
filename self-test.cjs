'use strict'
const assert=require('node:assert/strict'),crypto=require('node:crypto')
const verify=require('./verify-paid.cjs')
const id='demo_01',key=crypto.randomBytes(32).toString('hex')
const env={BRANCH_ID:id,BRANCH_SECRET:key,BRANCH_ORIGIN:'https://example.invalid'}
const local={branchId:id,externalOrder:'TEST_001',order:'a'.repeat(32),total:'1.50'}
const ts=String(Math.floor(Date.now()/1000))
const raw=JSON.stringify({event:'paid-'+local.order,externalOrder:local.externalOrder,order:local.order,total:'1.50',paidAt:Number(ts)*1000,status:'PAID'})
const sign=(path,t,s)=>crypto.createHmac('sha256',key).update([id,path,t,s].join('\n')).digest('hex')
const headers={'x-branch-id':id,'x-timestamp':ts,'x-signature':sign('paid',ts,raw)}
const check=(h,s,l)=>verify(h,Buffer.from(s),l,env)
assert.equal(check(headers,raw,local).order,local.order)
assert.throws(()=>check(headers,raw+' ',local))
assert.throws(()=>check(headers,raw,{...local,total:'2.00'}))
assert.throws(()=>check({...headers,'x-branch-id':'other'},raw,local))
const old=String(Number(ts)-600)
assert.throws(()=>check({...headers,'x-timestamp':old,'x-signature':sign('paid',old,raw)},raw,local))
Object.assign(process.env,env,{BRANCH_TRANSPORT:'direct'})
global.fetch=async(url,options)=>{
 assert.equal(url.origin,env.BRANCH_ORIGIN)
 const h=options.headers
 assert.equal(h['x-signature'],sign(url.pathname,h['x-timestamp'],options.body))
 return {ok:true,json:async()=>({externalOrder:local.externalOrder,status:'OPEN',refund:'pending',path:url.pathname})}
}
const branch=require('./branch-client.cjs')
;(async()=>{
 assert.equal((await branch('TEST_001',[{id:0,q:1}])).path,'/branch/create')
 assert.equal((await branch('TEST_001')).path,'/branch/status')
 assert.equal((await branch('TEST_001',undefined,true)).path,'/branch/refund')
 process.env.BRANCH_TRANSPORT='event'
 global.fetch=async(url,opt)=>{
  const e=JSON.parse(opt.body)
  assert.equal(e.path,url.pathname)
  assert.equal(e.httpMethod,'POST')
  assert.equal(e.headers['x-signature'],sign(e.path,e.headers['x-timestamp'],e.body))
  assert.equal(JSON.parse(e.body).externalOrder,'TEST_001')
  return {ok:true,json:async()=>({statusCode:200,body:'{"error":"MISSING"}'})}
 }
 assert.equal((await branch('TEST_001')).error,'MISSING')
 for(const amount of ['99.00',undefined]){
  global.fetch=async(url,opt)=>{
   const e=JSON.parse(opt.body)
   assert.equal(e.path,'/branch/create')
   const expected={externalOrder:'TEST_UNIT',mode:'unit'}
   if(amount!==undefined)expected.amount=amount
   assert.deepEqual(JSON.parse(e.body),expected)
   assert.equal(e.headers['x-signature'],sign(e.path,e.headers['x-timestamp'],e.body))
   return {ok:true,json:async()=>({statusCode:200,body:JSON.stringify({externalOrder:'TEST_UNIT',total:amount??null,status:'INPUT'})})}
  }
  const draft=await branch.amount('TEST_UNIT','unit',amount)
  assert.equal(draft.status,'INPUT')
  assert.equal(draft.total,amount??null)
 }
 global.fetch=async(url,opt)=>{
  const e=JSON.parse(opt.body),input=JSON.parse(e.body)
  assert.equal(e.headers['x-signature'],sign(e.path,e.headers['x-timestamp'],e.body))
  assert.equal(input.mode,'fixed')
  if(e.path==='/branch/status')return {ok:true,json:async()=>({orders:[],more:false})}
  assert.equal(input.entry==='C'?input.businessRef:'',input.entry==='C'?'MEM_123':'')
  return {ok:true,json:async()=>({entry:input.entry,payUrl:'https://ds.alipay.com/?scheme=mock'})}
 }
 for(const k of ['A','B','C'])assert.equal((await branch.fixed(k,k==='C'?'MEM_123':undefined)).entry,k)
 await assert.rejects(branch.fixed('C'))
 assert.equal((await branch.fixedOrders()).more,false)
 for(const amount of [undefined,'0.00','-1','1.234','1e2',10])await assert.rejects(branch.createDirect('TEST_D',amount,'设计服务费'),/invalid amount/)
 await assert.rejects(branch.createDirect('TEST_D','10.00',' '),/invalid subject/)
 let calls=0
 for(const channel of [undefined,'A','B','C']){
  const externalOrder='TEST_CHANNEL_'+(channel??'DEFAULT')+'_001'
  const args=channel===undefined?[]:[channel]
  const fields=channel===undefined?{}:{channel}
  let path='/branch/create'
  let expected={externalOrder,mode:'direct',amount:'10.25',subject:'设计服务费',...fields}
  global.fetch=async(url,opt)=>{
   calls++
   const e=JSON.parse(opt.body)
   assert.equal(url.href,env.BRANCH_ORIGIN+path)
   assert.equal(e.path,path)
   assert.equal(e.httpMethod,'POST')
   assert.equal(e.body,JSON.stringify(expected))
   assert.equal(Object.hasOwn(e.headers,'channel'),false)
   assert.equal(Object.hasOwn(opt.headers,'channel'),false)
   assert.match(e.headers['x-timestamp'],/^\d{10}$/)
   assert.equal(e.headers['x-signature'],sign(path,e.headers['x-timestamp'],e.body))
   return {ok:true,json:async()=>({statusCode:200,body:JSON.stringify({externalOrder,status:'OPEN',total:'10.25'})})}
  }
  assert.equal((await branch.createDirect(externalOrder,'10.25','设计服务费',...args)).total,'10.25')
  path='/branch/status'
  expected={externalOrder,...fields}
  assert.equal((await branch.status(externalOrder,...args)).status,'OPEN')
  expected={externalOrder}
  assert.equal((await branch(externalOrder)).status,'OPEN')
 }
 for(const invalid of ['','a','B ','D',null,1,true,['A'],{}]){
  await assert.rejects(branch.createDirect('TEST_INVALID','10.25','设计服务费',invalid),/invalid channel/)
  await assert.rejects(branch.status('TEST_INVALID',invalid),/invalid channel/)
 }
 assert.equal(calls,12)
 const mock=data=>{global.fetch=async()=>({ok:true,json:async()=>data})}
 mock({statusCode:400,body:'failure'})
 await assert.rejects(branch('TEST_001'),/rejected/)
 mock({statusCode:200,body:JSON.stringify({externalOrder:'TEST_001',status:'OPEN'})})
 assert.equal((await branch('TEST_001')).status,'OPEN')
 mock({statusCode:200,body:'{"error":"MISSING"}'})
 assert.equal((await branch('TEST_001')).error,'MISSING')
 mock({statusCode:200,body:'failure'})
 await assert.rejects(branch('TEST_001'),/invalid/)
 mock({externalOrder:'OTHER',status:'PAID'})
 await assert.rejects(branch('TEST_001'),/invalid/)
 console.log('PASS offline request signing and callback verification. No network calls.')
})().catch(e=>{console.error(e);process.exitCode=1})

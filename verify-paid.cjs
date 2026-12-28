'use strict'
const {createHmac,timingSafeEqual}=require('node:crypto')
module.exports=function verifyPaid(headers,raw,local,env=process.env){
 const {BRANCH_ID:id,BRANCH_SECRET:key}=env
 const ts=headers['x-timestamp'],sig=headers['x-signature']
 const check=ok=>{if(!ok)throw Error('Payment notification rejected')}
 check(Buffer.isBuffer(raw)&&raw.length<=90000&&id&&headers['x-branch-id']===id&&typeof key==='string'&&key.length>=32)
 check(typeof ts==='string'&&/^\d{10}$/.test(ts)&&Math.abs(Date.now()/1000-Number(ts))<=300)
 check(typeof sig==='string'&&/^[a-f0-9]{64}$/.test(sig))
 const expected=createHmac('sha256',key).update([id,'paid',ts,''].join('\n')).update(raw).digest()
 check(timingSafeEqual(expected,Buffer.from(sig,'hex')))
 const body=JSON.parse(raw.toString('utf8'))
 check(local&&local.branchId===id&&body.status==='PAID'&&body.event==='paid-'+body.order)
 check(/^[a-f0-9]{32}$/.test(body.order)&&body.order===local.order&&body.externalOrder===local.externalOrder)
 check(typeof body.total==='string'&&/^\d+\.\d{2}$/.test(body.total)&&body.total===local.total)
 check(Number.isSafeInteger(body.paidAt)&&body.paidAt>0)
 // Caller must persist event and state atomically before returning 2xx.
 return body
}

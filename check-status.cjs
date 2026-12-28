'use strict'
const check=require('./branch-client.cjs')
const order='CHECK_'+require('node:crypto').randomBytes(12).toString('hex')
check(order).then(r=>{
 if(r.error!=='MISSING')throw Error()
 console.log('PASS signed lookup. No order created.')
}).catch(()=>{console.error('Check configuration, transport and timestamp.');process.exitCode=1})

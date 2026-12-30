'use strict';
// 仅供子商户服务端使用。不要在小程序内保存密钥。
module.exports=async function branch(externalOrder,items,refund=false){
 return request(externalOrder,items,refund)
}
module.exports.amount=async(externalOrder,mode='unit',amount,subject)=>{
 if(!['direct','match','unit'].includes(mode)||amount!==undefined&&typeof amount!=='string')throw Error('invalid amount settings')
 return request(externalOrder,undefined,false,{mode,amount,subject})
}
module.exports.fixed=async(entry,businessRef)=>{
 if(!['A','B','C'].includes(entry)||(entry==='C'?typeof businessRef!=='string'||!/^[A-Za-z0-9_-]{1,48}$/.test(businessRef):businessRef!==undefined))throw Error('invalid fixed entry')
 return request(undefined,undefined,false,{mode:'fixed',entry,businessRef})
}
module.exports.fixedOrders=async(offset=0)=>request(undefined,undefined,false,{mode:'fixed',offset})
async function request(externalOrder,items,refund,custom){
 const {BRANCH_ORIGIN:origin,BRANCH_ID:id,BRANCH_SECRET:key}=process.env;
 if(refund&&items!==undefined)throw Error('refund takes only externalOrder');
 const lookup=items===undefined&&(!custom?.mode||custom.mode==='fixed'&&!custom.entry);
 const path=refund?'/branch/refund':lookup?'/branch/status':'/branch/create';
 const url=new URL(path,origin);
 if(url.protocol!=='https:'||url.username||url.password||!id||!key)throw Error('configuration');
 const body=JSON.stringify({externalOrder,items,...custom}),ts=String(Math.floor(Date.now()/1000));
 const sig=require('node:crypto').createHmac('sha256',key).update([id,path,ts,body].join('\n')).digest('hex');
 const headers={'x-branch-id':id,'x-timestamp':ts,'x-signature':sig};
 const cloud=process.env.BRANCH_TRANSPORT!=='direct';
 const payload=cloud?JSON.stringify({httpMethod:'POST',path,headers,body}):body;
 const r=await fetch(url,{method:'POST',body:payload,signal:AbortSignal.timeout(10000),redirect:'error',headers:{'content-type':'application/json',...headers}});
 if(!r.ok)throw Error('branch request rejected');
 let result=await r.json();
 if(result && Object.hasOwn(result,'statusCode')){
  if(result.statusCode!==200||typeof result.body!=='string')throw Error('branch request rejected');
  try{result=JSON.parse(result.body)}catch{throw Error('invalid branch response')}
 }
 if(custom&&custom.mode==='fixed'){
  if(result&&result.error)return result
  if(custom.entry?result&&result.entry===custom.entry&&typeof result.payUrl==='string'&&result.payUrl.startsWith('https://ds.alipay.com/'):result&&Array.isArray(result.orders)&&typeof result.more==='boolean')return result
  throw Error('invalid fixed response')
 }
 if(!result||typeof result!=='object'||Array.isArray(result)||
    (!result.error&&(result.externalOrder!==externalOrder||!(refund?result.refund:result.status)))){
  throw Error('invalid branch response');
 }
 return result;
};

function checkChannel(channel){
 if(channel!==undefined&&!['A','B','C'].includes(channel))throw Error('invalid channel')
}

/** 仅查单。channel 可选，只用于核验。 */
module.exports.status=async(externalOrder,channel)=>{
 checkChannel(channel)
 return request(externalOrder,undefined,false,{channel})
}

/** 商户确认启用 0.0.29 后才可按单传 channel。省略时保留旧正文。 */
module.exports.createDirect=async function createDirect(externalOrder,amount,subject,channel){
 if(arguments.length<3||arguments.length>4||typeof externalOrder!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(externalOrder)||/^FC_[a-f0-9]{32}$/.test(externalOrder))throw Error('invalid externalOrder')
 checkChannel(channel)
 if(typeof amount!=='string'||!/^(0|[1-9][0-9]*)(\.[0-9]{1,2})?$/.test(amount)||!/[1-9]/.test(amount))throw Error('invalid amount')
 if(typeof subject!=='string'||!subject.trim()||Array.from(subject.trim()).length>40)throw Error('invalid subject')
 if(process.env.BRANCH_TRANSPORT==='direct')throw Error('set BRANCH_TRANSPORT=event for cloud gateway')
 return request(externalOrder,undefined,false,{mode:'direct',amount,subject:subject.trim(),channel})
}

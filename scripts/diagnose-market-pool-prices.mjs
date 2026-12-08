const RPC="https://montralaunch.com/api/rpc";
const SITE=process.env.SITE_URL||"https://montra-radar.vercel.app";
const POOL_MANAGER="0xe2e105d3f7209a9da11f83ccf3e7398a753823f1";
const INITIALIZE="0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438";
const SWAP="0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";
async function rpc(method,params){
 const started=Date.now();
 for(let attempt=0;attempt<4;attempt++){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
  try{
   const response=await fetch(RPC,{method:"POST",headers:{"content-type":"application/json",accept:"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:controller.signal});
   const raw=await response.text();let body;try{body=JSON.parse(raw)}catch{body={raw:raw.slice(0,500)}}
   if(body.error?.code===-32005&&/busy/i.test(body.error.message||"")&&attempt<3){await new Promise(resolve=>setTimeout(resolve,1200*(attempt+1)));continue;}
   return{httpStatus:response.status,elapsedMs:Date.now()-started,retryAfter:response.headers.get("retry-after"),result:body.result??null,error:body.error??null,raw:body.raw??null,attempts:attempt+1};
  }catch(error){if(attempt===3)return{elapsedMs:Date.now()-started,error:{name:error.name,message:error.message},attempts:attempt+1};await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)));}
  finally{clearTimeout(timer)}
 }
}
const hex=n=>"0x"+BigInt(n).toString(16),num=v=>{if(typeof v==="number")return v;if(typeof v==="bigint")return Number(v);if(typeof v!=="string"||!(/^(0x[0-9a-f]+|[0-9]+)$/i.test(v)))return null;try{return Number(BigInt(v))}catch{return null}};
const word=(data,index)=>data?.slice(2+64*index,2+64*(index+1))||"";
function priceFromSqrt(log,token){
 const quote=token.quote||{},qa=String(quote.address||"0x0000000000000000000000000000000000000000").toLowerCase(),ta=String(token.address).toLowerCase();
 const td=Number(token.decimals??18),qd=Number(quote.decimals??18),currency0=qa<ta?qa:ta;
 const decimals0=currency0===ta?td:qd,decimals1=currency0===ta?qd:td;
 const sqrtIndex=log.topics?.[0]?.toLowerCase()===SWAP?2:3;
 const raw=word(log.data,sqrtIndex);if(!raw)return null;
 const sqrt=BigInt("0x"+raw),ratio=Math.pow(Number(sqrt)/Math.pow(2,96),2)*Math.pow(10,decimals0-decimals1);
 return currency0===ta?ratio:1/ratio;
}
async function readTokens(sort){
 const response=await fetch(SITE+"/api/montra?path=%2Fapi%2Ftokens&sort="+sort+"&limit=100",{headers:{accept:"application/json"},signal:AbortSignal.timeout(25000)});
 if(!response.ok)throw new Error("Radar "+sort+" market API returned HTTP "+response.status);
 const envelope=await response.json(),payload=envelope?.data,tokens=Array.isArray(payload?.tokens)?payload.tokens:Array.isArray(payload)?payload:[];
 return{envelope,tokens};
}
async function inspect(token,head,from,kind){
 const poolId=String(token.poolId).toLowerCase();
 const swaps=await rpc("eth_getLogs",[{address:POOL_MANAGER,topics:[SWAP,poolId],fromBlock:hex(from),toBlock:hex(head)}]);
 const swapLogs=Array.isArray(swaps.result)?swaps.result.sort((a,b)=>num(a.blockNumber)-num(b.blockNumber)||num(a.transactionIndex)-num(b.transactionIndex)||num(a.logIndex)-num(b.logIndex)):[];
 let initLog=null,initializeError=null;
 if(!swapLogs.length){
  const init=await rpc("eth_getLogs",[{address:POOL_MANAGER,topics:[INITIALIZE,poolId],fromBlock:hex(from),toBlock:hex(head)}]);
  initializeError=init.error||null;
  initLog=Array.isArray(init.result)?init.result.at(-1)||null:null;
 }
 const lastSwap=swapLogs.at(-1)||null,priceLog=lastSwap||initLog;
 const priceSource=lastSwap?"latest Swap":initLog?"Initialize opening price":"unavailable";
 const poolPrice=priceLog?priceFromSqrt(priceLog,token):null,apiPrice=Number(token.price);
 const mismatchPct=poolPrice!=null&&apiPrice>0?Math.abs(poolPrice-apiPrice)/apiPrice*100:null;
 const timeLog=lastSwap||initLog;
 let chainEventAt=null,blockTimestampError=null;
 if(timeLog){
  const block=await rpc("eth_getBlockByNumber",[timeLog.blockNumber,false]);
  if(block.result?.timestamp)chainEventAt=num(block.result.timestamp)*1000;
  else blockTimestampError=block.error||"Block timestamp unavailable";
 }
 const apiTime=kind==="untraded"?Number(token.launchedAt)||null:Number(token.lastTradeAt)||null;
 return{
  kind,symbol:token.symbol,address:token.address,poolId,marketCapUsd:Number(token.marketCapUsd),
  apiPriceQuote:apiPrice,poolPriceQuote:poolPrice,mismatchPct,priceSource,
  quote:{symbol:token.quote?.symbol||null,address:token.quote?.address||null,usd:Number(token.quote?.usd)||null},
  apiSwapCount:Number(token.swaps)||0,chainSwapCountInLast100k:swapLogs.length,
  apiLastTradeAt:token.lastTradeAt||null,chainLastSwapBlock:lastSwap?num(lastSwap.blockNumber):null,chainLastSwapAt:lastSwap?chainEventAt:null,
  apiLaunchedAt:token.launchedAt||null,chainInitializeBlock:initLog?num(initLog.blockNumber):null,chainInitializeAt:initLog?chainEventAt:null,
  apiVsChainEventSeconds:apiTime&&chainEventAt?Math.abs(apiTime-chainEventAt)/1000:null,
  queryErrors:{swaps:swaps.error||null,initialize:initializeError,blockTimestamp:blockTimestampError}
 };
}
const report={checkedAt:new Date().toISOString(),apiUrl:SITE+"/api/montra",rpc:RPC,requestedSamplesPerGroup:20,groups:{}};
const [newest,market]=await Promise.all([readTokens("new"),readTokens("trending")]);
report.api={newestFetchedAt:newest.envelope.fetchedAt||null,marketFetchedAt:market.envelope.fetchedAt||null,upstreamHost:newest.envelope.upstreamHost||market.envelope.upstreamHost||null,newestRecords:newest.tokens.length,marketRecords:market.tokens.length};
const headResponse=await rpc("eth_blockNumber",[]);
if(!headResponse.result)throw new Error("RPC did not return the current block: "+JSON.stringify(headResponse.error));
if(typeof headResponse.result!=="string"||!/^0x[0-9a-f]+$/i.test(headResponse.result))throw new Error("RPC returned an invalid eth_blockNumber result: "+JSON.stringify({result:headResponse.result,error:headResponse.error}));
const head=num(headResponse.result),from=Math.max(0,head-99999);
report.rpcHead=head;report.queryRange={from,to:head,blocks:head-from+1};
const cluster=market.tokens.filter(t=>Number(t.marketCapUsd)>=2000&&Number(t.marketCapUsd)<=2600&&Number(t.swaps)>0&&t.address&&t.poolId&&t.price!=null);
const active=[...cluster];
for(const token of market.tokens.filter(t=>Number(t.swaps)>0&&!active.some(x=>x.address===t.address)).sort((a,b)=>Math.abs(Number(a.marketCapUsd)-2500)-Math.abs(Number(b.marketCapUsd)-2500))){if(active.length>=20)break;if(token.address&&token.poolId&&token.price!=null)active.push(token);}
const untraded=newest.tokens.filter(t=>Number(t.swaps)===0&&!t.lastTradeAt&&t.address&&t.poolId&&t.price!=null).slice(0,10);
async function group(tokens,kind){
 const out=new Array(tokens.length);let cursor=0;
 async function worker(){while(true){const i=cursor++;if(i>=tokens.length)return;out[i]=await inspect(tokens[i],head,from,kind);}}
 await Promise.all(Array.from({length:1},worker));return out;
}
report.groups.activeTrades=await group(active.slice(0,10),"active");
report.groups.noTradeYet=await group(untraded,"untraded");
function summarize(rows){
 const compared=rows.filter(x=>x.poolPriceQuote!=null&&x.apiPriceQuote>0&&x.mismatchPct!=null);
 return{sampled:rows.length,withChainPrice:compared.length,matchingWithin1Pct:compared.filter(x=>x.mismatchPct<=1).length,mismatchesOver1Pct:compared.filter(x=>x.mismatchPct>1).length,missingChainPrice:rows.length-compared.length,averageMismatchPct:compared.length?compared.reduce((s,x)=>s+x.mismatchPct,0)/compared.length:null,apiZeroSwap:rows.filter(x=>x.apiSwapCount===0).length,chainZeroSwapsInWindow:rows.filter(x=>x.chainSwapCountInLast100k===0).length,apiAndChainEventTimeWithin60s:rows.filter(x=>x.apiVsChainEventSeconds!=null&&x.apiVsChainEventSeconds<=60).length,comparedEventTimes:rows.filter(x=>x.apiVsChainEventSeconds!=null).length,queryErrors:rows.filter(x=>x.queryErrors.swaps||x.queryErrors.initialize||x.queryErrors.blockTimestamp).length};
}
report.summary={
 activeTrades:summarize(report.groups.activeTrades),
 noTradeYet:{
  ...summarize(report.groups.noTradeYet),
  confirmedNoTradeOnChain:report.groups.noTradeYet.filter(x=>x.apiSwapCount===0&&x.chainSwapCountInLast100k===0&&!x.queryErrors.swaps&&!x.queryErrors.initialize).length,
  openingPriceMatchesWithin1Pct:report.groups.noTradeYet.filter(x=>x.poolPriceQuote!=null&&x.mismatchPct!=null&&x.mismatchPct<=1).length
 }
};
console.log(JSON.stringify(report,null,2));

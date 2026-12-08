const RPC="https://montralaunch.com/api/rpc";
const SITE=process.env.SITE_URL||"https://montra-radar.vercel.app";
const POOL_MANAGER="0xe2e105d3f7209a9da11f83ccf3e7398a753823f1";
const INITIALIZE="0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438";
const SWAP="0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";
async function rpc(method,params){
 const controller=new AbortController(),started=Date.now(),timer=setTimeout(()=>controller.abort(),25000);
 try{
  const response=await fetch(RPC,{method:"POST",headers:{"content-type":"application/json",accept:"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:controller.signal});
  const raw=await response.text();let body;try{body=JSON.parse(raw)}catch{body={raw:raw.slice(0,500)}}
  return{httpStatus:response.status,elapsedMs:Date.now()-started,retryAfter:response.headers.get("retry-after"),result:body.result??null,error:body.error??null,raw:body.raw??null};
 }catch(error){return{elapsedMs:Date.now()-started,error:{name:error.name,message:error.message}}}finally{clearTimeout(timer)}
}
const hex=n=>"0x"+BigInt(n).toString(16),num=v=>v==null?null:Number(BigInt(v));
const topicWord=v=>"0x"+String(v).replace(/^0x/,"").padStart(64,"0");
const word=(data,index)=>data?.slice(2+64*index,2+64*(index+1))||"";
const report={checkedAt:new Date().toISOString(),apiUrl:SITE+"/api/montra",rpc:RPC,sampleSizeRequested:20,samples:[]};
const response=await fetch(SITE+"/api/montra?path=%2Fapi%2Ftokens&sort=trending&limit=100",{headers:{accept:"application/json"},signal:AbortSignal.timeout(25000)});
if(!response.ok)throw new Error("Radar market API returned HTTP "+response.status);
const envelope=await response.json(),payload=envelope?.data,tokens=Array.isArray(payload?.tokens)?payload.tokens:Array.isArray(payload)?payload:[];
report.api={fetchedAt:envelope.fetchedAt||null,upstreamHost:envelope.upstreamHost||null,records:tokens.length};
const cluster=tokens.filter(t=>Number(t.marketCapUsd)>=2000&&Number(t.marketCapUsd)<=2600&&t.address&&t.poolId&&t.price!=null);
const chosen=[...cluster];
for(const token of tokens.filter(t=>!chosen.some(x=>x.address===t.address)).sort((a,b)=>Math.abs(Number(a.marketCapUsd)-2500)-Math.abs(Number(b.marketCapUsd)-2500))){if(chosen.length>=20)break;if(token.address&&token.poolId&&token.price!=null)chosen.push(token);}
const head=await rpc("eth_blockNumber",[]);
if(!head.result)throw new Error("RPC did not return the current block: "+JSON.stringify(head.error));
const headNumber=num(head.result),from=Math.max(0,headNumber-99999);
report.rpcHead=headNumber;report.swapQueryRange={from,to:headNumber,blocks:headNumber-from+1};
let next=0;
const results=new Array(chosen.slice(0,20).length);
async function worker(){
 while(true){
  const i=next++;if(i>=results.length)return;
  const token=chosen[i],poolId=String(token.poolId).toLowerCase();
  const swaps=await rpc("eth_getLogs",[{address:POOL_MANAGER,topics:[SWAP,poolId],fromBlock:hex(from),toBlock:hex(headNumber)}]);
  const swapLogs=Array.isArray(swaps.result)?swaps.result.sort((a,b)=>num(a.blockNumber)-num(b.blockNumber)||num(a.transactionIndex)-num(b.transactionIndex)||num(a.logIndex)-num(b.logIndex)):[];
  const quote=token.quote||{},quoteAddress=String(quote.address||"0x0000000000000000000000000000000000000000").toLowerCase(),tokenAddress=String(token.address).toLowerCase();
  const tokenDecimals=Number(token.decimals??18),quoteDecimals=Number(quote.decimals??18);
  let currentLog=swapLogs.at(-1)||null,priceSource="latest Swap";
  let initializeLog=null;
  if(!currentLog){
   const init=await rpc("eth_getLogs",[{address:POOL_MANAGER,topics:[INITIALIZE,poolId],fromBlock:hex(from),toBlock:hex(headNumber)}]);
   const initLogs=Array.isArray(init.result)?init.result:[];
   initializeLog=initLogs.at(-1)||null;
   if(initializeLog){currentLog=initializeLog;priceSource="Initialize opening price";}
  }
  let poolPrice=null,apiPrice=Number(token.price),mismatchPct=null,lastSwapAt=null,blockTimestampError=null;
  if(currentLog){
   const sqrtIndex=priceSource==="latest Swap"?2:3;
   const sqrt=BigInt("0x"+word(currentLog.data,sqrtIndex));
   const sqrtRatio=Number(sqrt)/Math.pow(2,96);
   const currency0=quoteAddress<tokenAddress?quoteAddress:tokenAddress;
   const decimals0=currency0===tokenAddress?tokenDecimals:quoteDecimals;
   const decimals1=currency0===tokenAddress?quoteDecimals:tokenDecimals;
   const currency1PerCurrency0=Math.pow(sqrtRatio,2)*Math.pow(10,decimals0-decimals1);
   poolPrice=currency0===tokenAddress?currency1PerCurrency0:1/currency1PerCurrency0;
   if(apiPrice>0&&Number.isFinite(poolPrice))mismatchPct=Math.abs(poolPrice-apiPrice)/apiPrice*100;
   if(priceSource==="latest Swap"){
    const block=await rpc("eth_getBlockByNumber",[currentLog.blockNumber,false]);
    if(block.result?.timestamp)lastSwapAt=num(block.result.timestamp)*1000;
    else blockTimestampError=block.error||"Block timestamp unavailable";
   }
  }
  results[i]={
   symbol:token.symbol,address:token.address,poolId,marketCapUsd:Number(token.marketCapUsd),apiPriceQuote:apiPrice,
   quote:{symbol:quote.symbol||null,address:quoteAddress,decimals:quoteDecimals,usd:Number(quote.usd)||null},
   apiLastTradeAt:token.lastTradeAt||null,reportedSwapCount:Number(token.swaps)||0,
   chainSwapCountInLast100k:swapLogs.length,latestSwapBlock:currentLog&&priceSource==="latest Swap"?num(currentLog.blockNumber):null,
   chainLastSwapAt:lastSwapAt,secondsBetweenApiAndChainLastSwap:lastSwapAt&&token.lastTradeAt?Math.abs(Number(token.lastTradeAt)-lastSwapAt)/1000:null,
   poolPriceQuote:poolPrice,mismatchPct,priceSource,
   queryError:swaps.error||null,blockTimestampError
  };
 }
}
await Promise.all(Array.from({length:5},worker));
report.samples=results;
const compared=results.filter(x=>x.poolPriceQuote!=null&&x.apiPriceQuote>0&&x.mismatchPct!=null);
report.summary={sampled:results.length,clusterRecords:cluster.length,withPoolPrice:compared.length,matchingWithin1Pct:compared.filter(x=>x.mismatchPct<=1).length,mismatchesOver1Pct:compared.filter(x=>x.mismatchPct>1).length,missingPoolPrice:results.length-compared.length,averageMismatchPct:compared.length?compared.reduce((s,x)=>s+x.mismatchPct,0)/compared.length:null,swapTimestampMatchesWithin60s:results.filter(x=>x.secondsBetweenApiAndChainLastSwap!=null&&x.secondsBetweenApiAndChainLastSwap<=60).length,swapTimestampCompared:results.filter(x=>x.secondsBetweenApiAndChainLastSwap!=null).length,apiNoTradeRecords:results.filter(x=>x.reportedSwapCount===0&&!x.apiLastTradeAt).length};
console.log(JSON.stringify(report,null,2));

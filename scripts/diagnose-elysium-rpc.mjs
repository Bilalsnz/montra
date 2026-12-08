const RPC = "https://montralaunch.com/api/rpc";
const POOL_MANAGER = "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1";
const MONTRA_HOOK = "0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec";
const INITIALIZE = "0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438";
const SWAP = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";
const timeoutMs = 25000;
async function rpc(method, params) {
  const controller = new AbortController(), started = Date.now();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(RPC, { method:"POST", headers:{"content-type":"application/json",accept:"application/json"}, body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}), signal:controller.signal });
    const text = await response.text(); let body;
    try { body = JSON.parse(text); } catch { body = { raw:text.slice(0,1200) }; }
    return {method,httpStatus:response.status,elapsedMs:Date.now()-started,retryAfter:response.headers.get("retry-after"),result:body.result??null,error:body.error??null,raw:body.raw??null};
  } catch(error) { return {method,elapsedMs:Date.now()-started,error:{message:error.message,name:error.name}}; }
  finally { clearTimeout(timer); }
}
const hex=n=>"0x"+BigInt(n).toString(16), number=v=>v==null?null:Number(BigInt(v));
const summary=r=>({httpStatus:r.httpStatus,elapsedMs:r.elapsedMs,retryAfter:r.retryAfter,error:r.error,raw:r.raw,count:Array.isArray(r.result)?r.result.length:null,firstBlock:Array.isArray(r.result)&&r.result.length?number(r.result[0].blockNumber):null,lastBlock:Array.isArray(r.result)&&r.result.length?number(r.result.at(-1).blockNumber):null});
const report={checkedAt:new Date().toISOString(),rpc:RPC,chainId:99901,contracts:{poolManager:POOL_MANAGER,montraLaunchHook:MONTRA_HOOK},documentedLimits:{readsPerMinutePerConnection:6000,logQueryWeight:10,maxBlocksUnfiltered:10000,maxBlocksWithContractAndIndexedTopic:100000,maxLogsPerResponse:10000,rateLimit:"HTTP 429, Retry-After header, JSON-RPC error -32005"},tests:{}};
const [chainId,head,genesis]=await Promise.all([rpc("eth_chainId",[]),rpc("eth_blockNumber",[]),rpc("eth_getBlockByNumber",["0x0",false])]);
report.tests.chainId={...summary(chainId),value:chainId.result};
report.tests.head={...summary(head),value:head.result};
report.tests.genesis=genesis.result?{...summary(genesis),blockNumber:number(genesis.result.number),timestamp:genesis.result.timestamp,hash:genesis.result.hash}:summary(genesis);
if(!head.result) report.fatal="RPC did not return a block number; log range tests skipped.";
else {
 const latest=number(head.result), filter={address:POOL_MANAGER,topics:[INITIALIZE]};
 const ranges=[{name:"genesis_100k",from:0,to:99999},{name:"middle_100k",from:Math.max(0,latest-500000),to:Math.max(0,latest-400001)},{name:"recent_100k",from:Math.max(0,latest-100000),to:Math.max(0,latest-1)},{name:"latest_10k",from:Math.max(0,latest-9999),to:latest}];
 report.tests.initializeRanges={};
 for(const range of ranges){
  if(range.to<range.from){report.tests.initializeRanges[range.name]={skipped:"Chain head is below the requested range."};continue;}
  const result=await rpc("eth_getLogs",[{...filter,fromBlock:hex(range.from),toBlock:hex(range.to)}]);
  report.tests.initializeRanges[range.name]={requested:range,...summary(result),montraHookMatches:Array.isArray(result.result)?result.result.filter(log=>{const word=log.data?.slice(2+64*2,2+64*3);return word&&("0x"+word.slice(-40)).toLowerCase()===MONTRA_HOOK;}).length:null};
 }
 const latestInit=await rpc("eth_getLogs",[{...filter,fromBlock:hex(Math.max(0,latest-99999)),toBlock:hex(latest)}]);
 const initLog=Array.isArray(latestInit.result)?[...latestInit.result].reverse().find(log=>log.topics?.[1]):null;
 if(initLog){
  const poolId=initLog.topics[1],createdAt=number(initLog.blockNumber),swapTo=Math.min(latest,createdAt+9999);
  const swaps=await rpc("eth_getLogs",[{address:POOL_MANAGER,topics:[SWAP,poolId],fromBlock:hex(createdAt),toBlock:hex(swapTo)}]);
  report.tests.samplePool={poolId,initializeBlock:createdAt,initializeTx:initLog.transactionHash,initializeHook:"0x"+initLog.data.slice(2+64*2,2+64*3).slice(-40),swapRange:{from:createdAt,to:swapTo},swaps:summary(swaps)};
 } else report.tests.samplePool={error:"No Initialize event returned in latest 100k-block sample.",latestInitializeQuery:summary(latestInit)};
 const tooWide=await rpc("eth_getLogs",[{...filter,fromBlock:hex(Math.max(0,latest-100000)),toBlock:hex(latest)}]);
 report.tests.overLimitRange={requestedBlocks:100001,...summary(tooWide)};
}
console.log(JSON.stringify(report,null,2));
if(report.fatal)process.exitCode=1;

const RPC = "https://montralaunch.com/api/rpc";
const POOL_MANAGER = "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1";
const MONTRA_HOOK = "0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec";
const INITIALIZE = "0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438";
const SWAP = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";
async function rpc(method, params) {
  const controller=new AbortController(),started=Date.now(),timer=setTimeout(()=>controller.abort(),25000);
  try {
    const response=await fetch(RPC,{method:"POST",headers:{"content-type":"application/json",accept:"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:controller.signal});
    const raw=await response.text();let body;try{body=JSON.parse(raw)}catch{body={raw:raw.slice(0,1000)}}
    return {method,httpStatus:response.status,elapsedMs:Date.now()-started,retryAfter:response.headers.get("retry-after"),result:body.result??null,error:body.error??null,raw:body.raw??null};
  } catch(error){return {method,elapsedMs:Date.now()-started,error:{name:error.name,message:error.message}}}
  finally{clearTimeout(timer)}
}
const hex=n=>"0x"+BigInt(n).toString(16),num=v=>v==null?null:Number(BigInt(v));
const brief=r=>({httpStatus:r.httpStatus,elapsedMs:r.elapsedMs,retryAfter:r.retryAfter,error:r.error,raw:r.raw,count:Array.isArray(r.result)?r.result.length:null,firstBlock:Array.isArray(r.result)&&r.result.length?num(r.result[0].blockNumber):null,lastBlock:Array.isArray(r.result)&&r.result.length?num(r.result.at(-1).blockNumber):null});
const hookMatches=logs=>Array.isArray(logs)?logs.filter(log=>{const word=log.data?.slice(2+64*2,2+64*3);return word&&("0x"+word.slice(-40)).toLowerCase()===MONTRA_HOOK}):[];
const report={checkedAt:new Date().toISOString(),rpc:RPC,chainId:99901,contracts:{poolManager:POOL_MANAGER,montraLaunchHook:MONTRA_HOOK},publishedLimits:{readsPerMinutePerConnection:6000,logQueryWeight:10,maxBlocksWithoutIndexedTopic:10000,maxBlocksWithContractAndIndexedTopic:100000,maxLogsPerResponse:10000,rateLimit:"HTTP 429, Retry-After header, JSON-RPC -32005"},tests:{}};
const [chain,head,genesis]=await Promise.all([rpc("eth_chainId",[]),rpc("eth_blockNumber",[]),rpc("eth_getBlockByNumber",["0x0",false])]);
report.tests.chainId={...brief(chain),value:chain.result};
report.tests.head={...brief(head),value:head.result};
report.tests.genesis=genesis.result?{...brief(genesis),number:num(genesis.result.number),timestamp:genesis.result.timestamp,hash:genesis.result.hash}:brief(genesis);
if(!head.result)report.fatal="No head block returned; range checks skipped.";
else{
 const latest=num(head.result),baseFilter={address:POOL_MANAGER,topics:[INITIALIZE]};
 const recent=await rpc("eth_getLogs",[{...baseFilter,fromBlock:hex(Math.max(0,latest-9999)),toBlock:hex(latest)}]);
 const recentMontra=hookMatches(recent.result);
 const currencyCounts=new Map();
 for(const log of recentMontra){for(const topic of [log.topics?.[2],log.topics?.[3]])if(topic){const address=("0x"+topic.slice(-40)).toLowerCase();currencyCounts.set(address,(currencyCounts.get(address)||0)+1)}}
 const quoteCurrency=[...currencyCounts.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0]||null;
 report.tests.recentInitialize={requestedBlocks:10000,...brief(recent),montraHookMatches:recentMontra.length,mostCommonIndexedCurrency:quoteCurrency,currencyFrequency:quoteCurrency?currencyCounts.get(quoteCurrency):0};
 report.tests.indexedTopic100k={};
 const windows=[{name:"genesis",from:0,to:99999},{name:"middle",from:Math.max(0,latest-500000),to:Math.max(0,latest-400001)},{name:"recent",from:Math.max(0,latest-100000),to:latest}];
 let sampleLog=null;
 for(const window of windows){
  if(!quoteCurrency){report.tests.indexedTopic100k[window.name]={error:"Could not derive an indexed quote currency from recent Montra Initialize events."};continue}
  const [currency0,currency1]=await Promise.all([
   rpc("eth_getLogs",[{address:POOL_MANAGER,topics:[INITIALIZE,null,quoteCurrency],fromBlock:hex(window.from),toBlock:hex(window.to)}]),
   rpc("eth_getLogs",[{address:POOL_MANAGER,topics:[INITIALIZE,null,null,quoteCurrency],fromBlock:hex(window.from),toBlock:hex(window.to)}])
  ]);
  const logs0=Array.isArray(currency0.result)?currency0.result:[],logs1=Array.isArray(currency1.result)?currency1.result:[];
  const unique=new Map([...logs0,...logs1].map(log=>[log.transactionHash+":"+log.logIndex,log]));
  const logs=[...unique.values()].sort((a,b)=>num(a.blockNumber)-num(b.blockNumber));
  const montra=hookMatches(logs);
  if(!sampleLog&&montra.length)sampleLog=montra[0];
  report.tests.indexedTopic100k[window.name]={requested:{from:window.from,to:window.to,blocks:window.to-window.from+1},currency0:brief(currency0),currency1:brief(currency1),uniqueInitializeLogs:logs.length,montraHookMatches:montra.length,firstMontraBlock:montra.length?num(montra[0].blockNumber):null,lastMontraBlock:montra.length?num(montra.at(-1).blockNumber):null};
 }
 if(sampleLog){
  const poolId=sampleLog.topics[1],launchBlock=num(sampleLog.blockNumber),swapEnd=Math.min(latest,launchBlock+99999);
  const swaps=await rpc("eth_getLogs",[{address:POOL_MANAGER,topics:[SWAP,poolId],fromBlock:hex(launchBlock),toBlock:hex(swapEnd)}]);
  report.tests.samplePool={poolId,launchBlock,launchTx:sampleLog.transactionHash,range:{from:launchBlock,to:swapEnd,blocks:swapEnd-launchBlock+1},swaps:brief(swaps)};
  const over=await rpc("eth_getLogs",[{address:POOL_MANAGER,topics:[SWAP,poolId],fromBlock:hex(Math.max(0,latest-100000)),toBlock:hex(latest)}]);
  report.tests.overLimitIndexedTopic={requestedBlocks:100001,...brief(over)};
 }else report.tests.samplePool={error:"No Montra Initialize log returned from indexed-currency historical windows."};
}
console.log(JSON.stringify(report,null,2));
if(report.fatal)process.exitCode=1;

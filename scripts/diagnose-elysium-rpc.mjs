const RPC="https://montralaunch.com/api/rpc";
const POOL_MANAGER="0xe2e105d3f7209a9da11f83ccf3e7398a753823f1";
const MONTRA_HOOK="0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec";
const INITIALIZE="0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438";
const SWAP="0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";
async function rpc(method,params){
 const started=Date.now();
 for(let attempt=0;attempt<4;attempt++){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
  try{
   const response=await fetch(RPC,{method:"POST",headers:{"content-type":"application/json",accept:"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:controller.signal});
   const raw=await response.text();let body;try{body=JSON.parse(raw)}catch{body={raw:raw.slice(0,1000)}}
   if(body.error?.code===-32005&&/busy/i.test(body.error.message||"")&&attempt<3){await new Promise(resolve=>setTimeout(resolve,1200*(attempt+1)));continue;}
   return{method,httpStatus:response.status,elapsedMs:Date.now()-started,retryAfter:response.headers.get("retry-after"),result:body.result??null,error:body.error??null,raw:body.raw??null,attempts:attempt+1};
  }catch(error){if(attempt===3)return{method,elapsedMs:Date.now()-started,error:{name:error.name,message:error.message},attempts:attempt+1};await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)));}
  finally{clearTimeout(timer)}
 }
}
const hex=n=>"0x"+BigInt(n).toString(16),num=v=>{if(typeof v==="number")return v;if(typeof v==="bigint")return Number(v);if(typeof v!=="string"||!(/^(0x[0-9a-f]+|[0-9]+)$/i.test(v)))return null;try{return Number(BigInt(v))}catch{return null}};
const topicAddress=a=>"0x"+a.toLowerCase().replace(/^0x/,"").padStart(64,"0");
const brief=r=>({httpStatus:r.httpStatus,elapsedMs:r.elapsedMs,retryAfter:r.retryAfter,error:r.error,raw:r.raw,count:Array.isArray(r.result)?r.result.length:null,firstBlock:Array.isArray(r.result)&&r.result.length?num(r.result[0].blockNumber):null,lastBlock:Array.isArray(r.result)&&r.result.length?num(r.result.at(-1).blockNumber):null});
const hookMatches=logs=>Array.isArray(logs)?logs.filter(log=>{const word=log.data?.slice(2+64*2,2+64*3);return word&&("0x"+word.slice(-40)).toLowerCase()===MONTRA_HOOK}):[];
const report={checkedAt:new Date().toISOString(),rpc:RPC,chainId:99901,contracts:{poolManager:POOL_MANAGER,montraLaunchHook:MONTRA_HOOK},publishedLimits:{readsPerMinutePerConnection:6000,logQueryWeight:10,maxBlocksWithoutIndexedTopic:10000,maxBlocksWithContractAndIndexedTopic:100000,maxLogsPerResponse:10000,rateLimit:"HTTP 429, Retry-After header, JSON-RPC -32005"},tests:{}};
const [chain,head,genesis]=await Promise.all([rpc("eth_chainId",[]),rpc("eth_blockNumber",[]),rpc("eth_getBlockByNumber",["0x0",false])]);
report.tests.chainId={...brief(chain),value:chain.result};
report.tests.head={...brief(head),value:head.result};
report.tests.genesis={...brief(genesis),resultType:genesis.result===null?"null":Array.isArray(genesis.result)?"array":typeof genesis.result,number:genesis.result?.number?num(genesis.result.number):null,timestamp:genesis.result?.timestamp||null,hash:genesis.result?.hash||null};
if(typeof head.result!=="string"||!/^0x[0-9a-f]+$/i.test(head.result))report.fatal="RPC returned an invalid eth_blockNumber result: "+JSON.stringify({result:head.result,error:head.error});
else{
 const latest=num(head.result);
 const [headBlock,rangeStartBlock]=await Promise.all([
  rpc("eth_getBlockByNumber",[head.result,false]),
  rpc("eth_getBlockByNumber",[hex(Math.max(0,latest-99999)),false])
 ]);
 report.tests.blockTimeRange={
  fromBlock:Math.max(0,latest-99999),toBlock:latest,
  fromTimestamp:rangeStartBlock.result?.timestamp?num(rangeStartBlock.result.timestamp):null,
  toTimestamp:headBlock.result?.timestamp?num(headBlock.result.timestamp):null,
  spanSeconds:rangeStartBlock.result?.timestamp&&headBlock.result?.timestamp?num(headBlock.result.timestamp)-num(rangeStartBlock.result.timestamp):null,
  errors:{from:rangeStartBlock.error||null,to:headBlock.error||null}
 };
 const base={address:POOL_MANAGER,topics:[INITIALIZE]};
 const recent=await rpc("eth_getLogs",[{...base,fromBlock:hex(Math.max(0,latest-9999)),toBlock:hex(latest)}]);
 const recentMontra=hookMatches(recent.result);
 const currencies=new Map();
 for(const log of recentMontra)for(const topic of [log.topics?.[2],log.topics?.[3]])if(topic){const a="0x"+topic.slice(-40);currencies.set(a.toLowerCase(),(currencies.get(a.toLowerCase())||0)+1)}
 const quote=[...currencies.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0]||"0x0000000000000000000000000000000000000000";
 report.tests.recentInitialize={requestedBlocks:10000,...brief(recent),montraHookMatches:recentMontra.length,mostCommonIndexedCurrency:quote,currencyFrequency:currencies.get(quote)||0};
 const indexed=topicAddress(quote);
 const windows=[];
 for(let i=0;i<22;i++){const to=latest-i*100000;const from=Math.max(0,to-99999);if(to>=from)windows.push({from,to,blocks:to-from+1});}
 if(!windows.some(w=>w.from===0))windows.push({from:0,to:99999,blocks:100000});
 const historyResults=new Array(windows.length);
 let cursor=0;
 async function worker(){while(true){const i=cursor++;if(i>=windows.length)return;const w=windows[i];const result=await rpc("eth_getLogs",[{address:POOL_MANAGER,topics:[INITIALIZE,null,indexed],fromBlock:hex(w.from),toBlock:hex(w.to)}]);const montra=hookMatches(result.result);historyResults[i]={range:w,...brief(result),montraHookMatches:montra.length,earliestMontraBlock:montra.length?Math.min(...montra.map(x=>num(x.blockNumber))):null,latestMontraBlock:montra.length?Math.max(...montra.map(x=>num(x.blockNumber))):null,logs:montra};}}
 await Promise.all(Array.from({length:1},worker));
 const successful=historyResults.filter(x=>x.httpStatus===200&&!x.error&&Array.isArray(x.logs));
 const errors=historyResults.filter(x=>x.error||x.httpStatus!==200);
 const montraLogs=successful.flatMap(x=>x.logs);
 montraLogs.sort((a,b)=>num(a.blockNumber)-num(b.blockNumber));

 const hookCodeAtLatest=await rpc("eth_getCode",[MONTRA_HOOK,head.result]);
 const hookCodeAtGenesis=await rpc("eth_getCode",[MONTRA_HOOK,"0x0"]);
 const hookDeployment={
  latestCodeHttpStatus:hookCodeAtLatest.httpStatus??null,
  latestCodeBytes:typeof hookCodeAtLatest.result==="string"&&hookCodeAtLatest.result.startsWith("0x")?(hookCodeAtLatest.result.length-2)/2:null,
  genesisCodeHttpStatus:hookCodeAtGenesis.httpStatus??null,
  genesisCode:hookCodeAtGenesis.result??null,
  error:hookCodeAtLatest.error||hookCodeAtGenesis.error||null
 };
 if(!hookDeployment.error&&typeof hookCodeAtLatest.result==="string"&&hookCodeAtLatest.result!=="0x"&&hookCodeAtGenesis.result==="0x"){
  let low=0,high=latest,binaryError=null;
  while(high-low>1){
   const mid=Math.floor((low+high)/2);
   const probe=await rpc("eth_getCode",[MONTRA_HOOK,hex(mid)]);
   if(probe.error||typeof probe.result!=="string"){binaryError=probe.error||{message:"eth_getCode returned no bytecode string"};break;}
   if(probe.result==="0x")low=mid;else high=mid;
  }
  hookDeployment.previousEmptyCodeBlock=low;
  hookDeployment.firstCodeBlock=binaryError?null:high;
  hookDeployment.firstCodeBytes=binaryError?null:(await rpc("eth_getCode",[MONTRA_HOOK,hex(high)])).result?.length>2?((await rpc("eth_getCode",[MONTRA_HOOK,hex(high)])).result.length-2)/2:0;
  hookDeployment.binarySearchError=binaryError;
  hookDeployment.scanStartBlock=Math.max(0,latest-2200000);
  hookDeployment.historyScanCoversHookLifetime=!binaryError&&high>=hookDeployment.scanStartBlock;
  hookDeployment.earliestMontraInitializeBlock=montraLogs.length?num(montraLogs[0].blockNumber):null;
  hookDeployment.firstInitializeAtOrAfterDeployment=!binaryError&&montraLogs.length>0&&num(montraLogs[0].blockNumber)>=high;
 }else if(!hookDeployment.error){hookDeployment.error="Hook bytecode was not present at latest or was already present at genesis; binary search was not run."}
 report.tests.hookDeployment=hookDeployment;
 report.tests.historyCoverageProbe={windowSizeBlocks:100000,windowsAttempted:windows.length,windowsSucceeded:successful.length,windowsFailed:errors.length,scanScope:"latest 2,200,000 blocks plus genesis 0-99,999; not a full-chain scan",errors:errors.map(({range,httpStatus,error,elapsedMs})=>({range,httpStatus,error,elapsedMs})),totalMontraInitializeLogs:montraLogs.length,earliestMontraLaunchBlock:montraLogs.length?num(montraLogs[0].blockNumber):null,latestMontraLaunchBlock:montraLogs.length?num(montraLogs.at(-1).blockNumber):null,oldestWindowWithMontraLogs:[...historyResults].reverse().find(x=>x.montraHookMatches>0)?.range||null,windowResults:historyResults.map(({range,httpStatus,error,elapsedMs,montraHookMatches})=>({range,httpStatus,error,elapsedMs,montraHookMatches})),genesisRange:historyResults.find(x=>x.range.from===0)||null,latestWindow:historyResults[0]?{range:historyResults[0].range,montraHookMatches:historyResults[0].montraHookMatches}:null};
 const sample=montraLogs[0]||null;
 if(sample){
  const poolId=sample.topics[1],launchBlock=num(sample.blockNumber),swapTo=Math.min(latest,launchBlock+99999);
  const swaps=await rpc("eth_getLogs",[{address:POOL_MANAGER,topics:[SWAP,poolId],fromBlock:hex(launchBlock),toBlock:hex(swapTo)}]);
  report.tests.samplePool={poolId,launchBlock,launchTx:sample.transactionHash,swapRange:{from:launchBlock,to:swapTo,blocks:swapTo-launchBlock+1},swaps:brief(swaps)};
  const over=await rpc("eth_getLogs",[{address:POOL_MANAGER,topics:[SWAP,poolId],fromBlock:hex(launchBlock),toBlock:hex(Math.min(latest,launchBlock+100000))}]);
  report.tests.overLimitIndexedTopic={requestedBlocks:100001,...brief(over)};
 }else report.tests.samplePool={error:"No Montra Initialize logs found in the historical HYPE-pair scan."};
}
console.log(JSON.stringify(report,null,2));
if(report.fatal)process.exitCode=1;

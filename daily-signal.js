(() => {
  const $ = selector => document.querySelector(selector);
  const generate = $("#dailySignalGenerate");
  if (!generate) return;
  const dateEl = $("#dailySignalDate");
  const status = $("#dailySignalStatus");
  const result = $("#dailySignalResult");
  const output = $("#dailySignalOutput");
  const sources = $("#dailySignalSources");
  const meta = $("#dailySignalMeta");
  const edition = $("#dailySignalEdition");
  const copy = $("#dailySignalCopy");
  const utcYesterday = () => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())-86400000).toISOString().slice(0,10);
  };
  const date = utcYesterday();
  dateEl.textContent = new Date(date+"T12:00:00Z").toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
  status.textContent = "Recap window: "+date+" (UTC). X Pulse is a partial public-data sample; daily market history is being collected and is not backfilled.";
  generate.addEventListener("click",async()=>{
    generate.disabled=true;
    generate.textContent="Building recap…";
    status.textContent="Collecting yesterday’s Montra/Elysium posts and available market snapshots, then asking Gemini to synthesize the evidence…";
    result.hidden=true;
    try{
      const response=await fetch("/api/daily-signal",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({date,edition:edition.value})});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(payload.error||"Could not generate The Daily Signal.");
      output.textContent=payload.recap;
      const s=payload.sources||{};
      sources.textContent=(s.posts||0)+" X POSTS · "+(s.officialPosts||0)+" OFFICIAL · "+(s.communityPosts||0)+" COMMUNITY · "+(s.replies||0)+" REPLIES";
      const marketText=s.marketSnapshot?(s.previousMarketSnapshot?"DAILY MARKET SNAPSHOTS":"ONE MARKET SNAPSHOT · NO DAY-OVER-DAY BASELINE"):"NO DAILY MARKET SNAPSHOT";
      meta.textContent=""+date+" UTC · "+marketText+" · "+String(s.scanStatus||"unknown").toUpperCase()+" SCAN";
      result.hidden=false;
      status.textContent="Recap generated. Review the source and coverage notes before sharing.";
    }catch(error){status.textContent=error.message||"Could not generate the recap. Try again.";}
    finally{generate.disabled=false;generate.innerHTML="✳ Generate yesterday’s recap <span>↗</span>";}
  });
  copy.addEventListener("click",async()=>{
    try{await navigator.clipboard.writeText(output.textContent);status.textContent="Recap copied to clipboard.";}
    catch{status.textContent="Clipboard access is unavailable in this browser. Select the recap text and copy it.";}
  });
})();

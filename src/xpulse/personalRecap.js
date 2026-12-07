const CACHE_PREFIX = "montra-radar:personal-x-recap:v1:";
const CACHE_TTL = 15 * 60 * 1000;
const $ = (root, selector) => root.querySelector(selector);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
const compact = value => Intl.NumberFormat("en", { notation:"compact", maximumFractionDigits:1 }).format(Number(value) || 0);
const DAY = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const STOP = new Set(("about after again all also and any are around back because been before being both but can can't come could day did does doing dont down each even every few for from get getting give got had has have having her here him his how into its just know like make many may more most much my new not now off one only our out over people really said same see she should since some still such take than that the their them then there these they thing think this those through time too use very want was way we well were what when where which who why will with would you your").split(" "));

export function normalizePosts(raw) {
  return (Array.isArray(raw) ? raw : []).map(post => {
    const text = String(post.text || post.full_text || "");
    const refs = Array.isArray(post.referenced_tweets) ? post.referenced_tweets : [];
    const retweet = refs.some(ref => ref.type === "retweeted") || Boolean(post.retweeted_status) || /^RT\s+@/i.test(text);
    const created = post.created_at || post.createdAt || post.timestamp;
    const time = created ? Date.parse(created) : 0;
    return {
      id: String(post.id || ""),
      text: text.replace(/^RT\s+@[^:]+:\s*/i, ""),
      createdAt: Number.isFinite(time) ? time : 0,
      likes: Number(post.like_count ?? post.favorite_count ?? 0) || 0,
      reposts: Number(post.retweet_count ?? post.repost_count ?? 0) || 0,
      replies: Number(post.reply_count ?? post.reply_count ?? 0) || 0,
      quotes: Number(post.quote_count ?? 0) || 0,
      retweet
    };
  }).filter(post => post.id && post.text && post.createdAt > 0)
    .sort((a,b) => b.createdAt - a.createdAt);
}
function engagement(post) { return post.likes + post.reposts * 2 + post.replies * 2 + post.quotes * 2; }
function tokens(text) { return (String(text).toLowerCase().match(/[a-z][a-z0-9_'-]{2,}/g) || []).filter(word => !STOP.has(word) && !/^\d+$/.test(word)); }
function tally(values, limit) {
  const map = new Map();
  values.forEach(value => map.set(value, (map.get(value) || 0) + 1));
  return [...map.entries()].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0])).slice(0,limit);
}
export function buildRecap(user, rawPosts) {
  const posts = normalizePosts(rawPosts);
  if (posts.length < 3) throw new Error("This account returned fewer than 3 usable public posts. There is not enough data to build a recap.");
  const originals = posts.filter(post => !post.retweet);
  const activePosts = originals.length ? originals : posts;
  const days = Array(7).fill(0), hours = Array(24).fill(0);
  activePosts.forEach(post => { const date = new Date(post.createdAt); days[date.getUTCDay()]++; hours[date.getUTCHours()]++; });
  const topPost = [...posts].sort((a,b) => engagement(b)-engagement(a))[0];
  const allText = activePosts.map(post => post.text).join(" ");
  const hashtags = [...allText.matchAll(/#([A-Za-z0-9_]{2,30})/g)].map(match => "#"+match[1].toLowerCase());
  const mentions = [...allText.matchAll(/@([A-Za-z0-9_]{1,15})/g)].map(match => "@"+match[1]);
  const words = tally(activePosts.flatMap(post => tokens(post.text)), 7);
  const tags = tally(hashtags, 5);
  const people = tally(mentions, 5);
  const peakDay = DAY[days.indexOf(Math.max(...days))];
  const peakHour = hours.indexOf(Math.max(...hours));
  const text = allText.toLowerCase();
  const archetypes = [
    ["Builder", /\b(build|building|ship|shipping|code|developer|product|launch|deploy|founder)\b/g],
    ["Researcher", /\b(research|analysis|data|study|report|evidence|insight|market)\b/g],
    ["Educator", /\b(learn|guide|tutorial|explain|thread|teach|lesson|how to)\b/g],
    ["Networker", /\b(community|connect|team|meet|gm|thanks|follow|people)\b/g]
  ].map(([name, pattern]) => ({ name, score:(text.match(pattern)||[]).length })).sort((a,b)=>b.score-a.score);
  const archetype = archetypes[0].score ? archetypes[0].name : "Conversation starter";
  return {
    user, posts, originals, days, hours, peakDay, peakHour, topPost,
    words, tags, people, archetype,
    totalEngagement: posts.reduce((sum, post) => sum + engagement(post), 0),
    totalLikes: posts.reduce((sum, post) => sum + post.likes, 0),
    totalReposts: posts.reduce((sum, post) => sum + post.reposts, 0),
    sampleStart: Math.min(...posts.map(post => post.createdAt)),
    sampleEnd: Math.max(...posts.map(post => post.createdAt))
  };
}
const COLORS = { navy:"#17133b", cream:"#fff9ef", purple:"#7455df", lime:"#c6f36b", pink:"#ff8fca", orange:"#ffb36c", blue:"#8ee4f0" };
const FONT = (weight,size) => weight+" "+size+"px Fredoka, Nunito, system-ui, sans-serif";
function rounded(ctx,x,y,w,h,r,color) { ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill(); }
function drawText(ctx,text,x,y,size,color,weight=600,align="left") { ctx.font=FONT(weight,size);ctx.fillStyle=color;ctx.textAlign=align;ctx.fillText(String(text),x,y); }
function wrap(ctx,text,x,y,maxWidth,lineHeight,maxLines) {
  const words=String(text||"").split(/\s+/);let lines=[],line="";
  for(const word of words){const next=line?line+" "+word:word;if(ctx.measureText(next).width>maxWidth&&line){lines.push(line);line=word;}else line=next;}
  if(line)lines.push(line);if(lines.length>maxLines){lines=lines.slice(0,maxLines);let last=lines[maxLines-1];while(last&&ctx.measureText(last+"…").width>maxWidth)last=last.slice(0,-1);lines[maxLines-1]=last+"…";}
  lines.forEach((value,index)=>ctx.fillText(value,x,y+index*lineHeight));return lines.length;
}
function drawPersonalCard(recap,type) {
  const W=1080,H=1440,canvas=document.createElement("canvas");canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Canvas is not available in this browser.");
  const bg=type==="cover"?COLORS.navy:type==="rhythm"?COLORS.lime:type==="top"?COLORS.pink:COLORS.cream;
  ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
  ctx.save();ctx.globalAlpha=.12;ctx.fillStyle=type==="cover"?COLORS.purple:COLORS.navy;
  for(let i=0;i<9;i++){ctx.beginPath();ctx.arc((i%3)*520-100,Math.floor(i/3)*560+80,150,0,Math.PI*2);ctx.fill();}ctx.restore();
  const ink=type==="cover"?COLORS.cream:COLORS.navy;
  if(type==="cover"){
    drawText(ctx,"YOUR X, IN A SNAPSHOT",80,130,30,COLORS.lime,700);
    drawText(ctx,"THE X RECAP",80,310,115,ink,700);
    drawText(ctx,"@"+recap.user.username,85,390,48,COLORS.pink,600);
    rounded(ctx,80,500,920,290,34,"#ffffff12");
    drawText(ctx,String(recap.posts.length),135,640,120,COLORS.lime,700);
    drawText(ctx,"RECENT POSTS",140,710,30,ink,600);
    drawText(ctx,String(recap.originals.length),570,640,120,COLORS.blue,700);
    drawText(ctx,"ORIGINALS",575,710,30,ink,600);
    drawText(ctx,compact(recap.totalEngagement),135,920,100,COLORS.orange,700);
    drawText(ctx,"SAMPLE ENGAGEMENT",140,985,28,ink,600);
    drawText(ctx,compact(recap.user.follower_count||0),570,920,100,COLORS.pink,700);
    drawText(ctx,"FOLLOWERS AT LOOKUP",575,985,28,ink,600);
    drawText(ctx,"A snapshot of up to 20 recent public posts.",80,1180,34,ink,500);
  } else if(type==="rhythm"){
    drawText(ctx,"YOUR POSTING RHYTHM",80,140,48,COLORS.navy,700);
    drawText(ctx,recap.peakDay,80,330,180,COLORS.purple,700);
    drawText(ctx,"MOST ACTIVE DAY · UTC",90,400,30,COLORS.navy,600);
    const max=Math.max(1,...recap.days);
    DAY.forEach((day,i)=>{const x=95+i*137,bh=430*(recap.days[i]/max);rounded(ctx,x,1000-bh,78,bh,18,i===recap.days.indexOf(max)?COLORS.purple:"#ffffffa8");drawText(ctx,day,x+39,1055,26,COLORS.navy,700,"center");drawText(ctx,String(recap.days[i]),x+39,970-bh,24,COLORS.navy,600,"center");});
    drawText(ctx,"Based on the returned post sample, not your full history.",80,1220,27,COLORS.navy,500);
  } else if(type==="top"){
    drawText(ctx,"YOUR TOP-PERFORMING POST",80,140,44,COLORS.navy,700);
    rounded(ctx,70,250,940,820,36,COLORS.cream);
    drawText(ctx,"@"+recap.user.username,120,340,35,COLORS.purple,700);
    ctx.font=FONT(500,42);ctx.fillStyle=COLORS.navy;ctx.textAlign="left";
    wrap(ctx,recap.topPost.text,120,450,830,58,8);
    drawText(ctx,compact(recap.topPost.likes)+" likes",120,930,34,COLORS.purple,700);
    drawText(ctx,compact(recap.topPost.reposts)+" reposts",430,930,34,COLORS.purple,700);
    drawText(ctx,compact(engagement(recap.topPost))+" engagement score",120,1000,28,COLORS.navy,600);
    drawText(ctx,"Ranked by likes + 2× reposts + 2× replies + 2× quotes.",80,1190,25,COLORS.navy,500);
  } else {
    drawText(ctx,"YOUR WORDS & WORLDS",80,140,48,COLORS.navy,700);
    drawText(ctx,"TOP WORDS",80,270,27,COLORS.purple,700);
    recap.words.slice(0,5).forEach((entry,i)=>drawText(ctx,entry[0],90,370+i*82,48-i*3,COLORS.navy,700));
    drawText(ctx,"HASHTAGS",590,270,27,COLORS.purple,700);
    recap.tags.slice(0,5).forEach((entry,i)=>drawText(ctx,entry[0],600,370+i*82,40-i*2,COLORS.navy,700));
    drawText(ctx,"PEOPLE YOU MENTION",80,820,27,COLORS.purple,700);
    drawText(ctx,recap.people.slice(0,4).map(entry=>entry[0]).join("  ·  ") || "No recurring mentions in this sample",90,880,28,COLORS.navy,600);
    drawText(ctx,"YOUR VIBE (JUST FOR FUN)",80,1010,27,COLORS.purple,700);
    drawText(ctx,recap.archetype.toUpperCase(),80,1080,90,COLORS.navy,700);
    drawText(ctx,"A playful text-pattern guess — not a personality assessment.",80,1160,25,COLORS.navy,500);
  }
  ctx.fillStyle=ink;ctx.globalAlpha=.8;drawText(ctx,"SAMPLE · "+recap.posts.length+" POSTS · XFETCH PUBLIC PROFILE DATA",65,1345,22,ink,600);
  drawText(ctx,"MONTRA RADAR",1015,1390,26,ink,700,"right");
  return canvas;
}
function download(canvas,filename) {
  canvas.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);},"image/png");
}
async function shareCard(recap,type,button,root) {
  button.disabled=true;
  try {
    const canvas=drawPersonalCard(recap,type);
    const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error("PNG export failed")),"image/png"));
    const file=new File([blob],"x-recap-"+type+".png",{type:"image/png"});
    const shareText="My X recap snapshot · @"+recap.user.username+" · made with Montra Radar";
    if(navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file],text:shareText});return;}catch(error){if(error?.name==="AbortError")return;}}
    download(canvas,"x-recap-"+type+".png");
    window.open("https://x.com/intent/post?text="+encodeURIComponent(shareText),"_blank","noopener,noreferrer");
  } finally { button.disabled=false; }
}
function render(recap,root) {
  const grid=$(root,"#personalRecapGrid");grid.replaceChildren();
  const cards=[["cover","Your X, in a snapshot"],["rhythm","Posting rhythm"],["top","Top-performing post"],["words","Words & worlds"]];
  cards.forEach(([type,title])=>{
    const figure=document.createElement("figure");figure.className="rx-cardfig";
    figure.append(drawPersonalCard(recap,type));
    const caption=document.createElement("figcaption");caption.textContent=title;figure.append(caption);
    const actions=document.createElement("div");actions.className="rx-actions";
    const share=document.createElement("button");share.type="button";share.className="rx-act primary";share.textContent="Share card";
    const png=document.createElement("button");png.type="button";png.className="rx-act";png.textContent="Save PNG";
    share.addEventListener("click",()=>shareCard(recap,type,share,root).catch(()=>{ $(root,"#personalRecapStatus").textContent="Could not share this card. Try Save PNG instead."; }));
    png.addEventListener("click",()=>download(drawPersonalCard(recap,type),"x-recap-"+type+".png"));
    actions.append(share,png);figure.append(actions);grid.append(figure);
  });
}
export function mountPersonalRecap(root) {
  if(!root)return;
  root.innerHTML='<div class="pr-head"><div><span class="rx-eyebrow">YOUR PERSONAL X RECAP</span><h3>Your X, wrapped.</h3><p>Enter a public X handle to turn its recent activity into shareable recap cards.</p></div><span class="pr-stamp">✳ YOUR DATA SNAPSHOT</span></div><form id="personalRecapForm" class="pr-form"><label for="personalRecapHandle">X USERNAME</label><div><span>@</span><input id="personalRecapHandle" name="username" maxlength="16" autocomplete="off" placeholder="yourusername" required><button type="submit" id="personalRecapSubmit">Make my recap ↗</button></div></form><p id="personalRecapStatus" class="rx-foot" aria-live="polite">Public profiles only. The first lookup uses the site owner’s xfetch credits; repeat lookups are cached for 15 minutes.</p><div id="personalRecapGrid" class="rx-cardgrid"></div><p class="pr-note">Important: this first version summarizes the latest sample returned by xfetch (up to 20 recent posts), not an account’s complete history. Counts, top posts and activity patterns are sample-based; reposts may appear in the sample. Times are UTC. The playful posting archetype is entertainment only.</p>';
  const form=$(root,"#personalRecapForm"),input=$(root,"#personalRecapHandle"),button=$(root,"#personalRecapSubmit"),status=$(root,"#personalRecapStatus");
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    const username=input.value.trim().replace(/^@/,"");
    if(!/^[A-Za-z0-9_]{1,15}$/.test(username)){status.textContent="Enter a valid X username (letters, numbers and underscores; max 15 characters).";return;}
    button.disabled=true;button.textContent="Building…";status.textContent="Fetching the public profile and recent posts…";
    try{
      let payload=null;const cacheKey=CACHE_PREFIX+username.toLowerCase();
      try{const cached=JSON.parse(localStorage.getItem(cacheKey)||"null");if(cached&&Date.now()-cached.savedAt<CACHE_TTL)payload=cached.payload;}catch{}
      if(!payload){
        const response=await fetch("/api/xfetch?username="+encodeURIComponent(username),{headers:{Accept:"application/json"},cache:"no-store"});
        payload=await response.json().catch(()=>null);
        if(!response.ok)throw new Error(payload?.error||"Profile lookup failed (HTTP "+response.status+").");
        try{localStorage.setItem(cacheKey,JSON.stringify({savedAt:Date.now(),payload}));}catch{}
      }
      const user=payload?.data?.user,posts=payload?.data?.recent_tweets;
      if(!user||!Array.isArray(posts))throw new Error("The profile response was incomplete. No recap was generated.");
      if(user.protected)throw new Error("This account is protected. Only public profiles can be used.");
      const recap=buildRecap(user,posts);render(recap,root);
      const credits=payload.meta?.credits?.charged;
      status.textContent="Recap ready for @"+user.username+" · "+recap.posts.length+" posts in sample · "+(credits!=null?"xfetch charged "+credits+" credits on this lookup.":"cached result.")+" · fetched "+new Date(payload.fetchedAt||Date.now()).toLocaleString()+".";
    }catch(error){status.textContent=error.message||"Could not build this recap.";$(root,"#personalRecapGrid").replaceChildren();}
    finally{button.disabled=false;button.textContent="Make my recap ↗";}
  });
}

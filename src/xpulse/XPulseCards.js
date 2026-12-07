import { computeCards } from "./stats.js";
import { drawCard, loadAvatars } from "./drawCards.js";

const FEED="/data/x-pulse.json";
const STATUS="/data/x-pulse-status.json";
let format="3:4",cards=[],avatars={},renderId=0,rootNode=null;

export async function mountXPulse(root) {
  if(!root)return;
  rootNode=root;
  root.innerHTML=`
    <div class="rx-head"><div><span class="rx-eyebrow">SHAREABLE SOCIAL RECAP</span><h3>Montra Pulse cards</h3><p>Data-backed snapshots from the latest public scan.</p></div>
      <div class="rx-seg" role="group" aria-label="Card format">
        <button type="button" data-f="3:4" aria-pressed="true">▯ Post 3:4</button>
        <button type="button" data-f="9:16" aria-pressed="false">▯ Story 9:16</button>
      </div>
    </div>
    <p class="rx-hint">Every format is redrawn at its own dimensions. Choose a card, then post it or export the full-resolution PNG.</p>
    <div class="rx-cardgrid" id="xp-grid"><div class="rx-empty">Loading the latest scan…</div></div>
    <p class="rx-foot" id="xp-foot" aria-live="polite"></p>`;
  root.querySelectorAll(".rx-seg button").forEach(button=>button.addEventListener("click",()=>{
    format=button.dataset.f;
    root.querySelectorAll(".rx-seg button").forEach(item=>item.setAttribute("aria-pressed",String(item===button)));
    paint();
  }));
  try{
    const response=await fetch(FEED,{cache:"no-store",headers:{Accept:"application/json"}});
    if(!response.ok)throw new Error(`The latest hourly scan is unavailable (HTTP ${response.status}).`);
    const snapshot=await response.json();
    let scanStatus=null;
    try{
      const statusResponse=await fetch(STATUS,{cache:"no-store",headers:{Accept:"application/json"}});
      if(statusResponse.ok)scanStatus=await statusResponse.json();
    }catch{}
    const lastGood=scanStatus?.lastSuccessAt||snapshot.retrievedAt||null;
    const ageHours=lastGood?Math.max(0,(Date.now()-new Date(lastGood).getTime())/36e5):Infinity;
    const stale=ageHours>3;
    const staleMessage=stale
      ? (scanStatus?.lastSuccessAt
        ? `SCANNER STALE · Last fully successful scan ${Math.floor(ageHours)}h ago.`
        : "SCANNER STALE · No fully successful scan has been recorded yet.")
      : "";
    const result=computeCards(snapshot.posts,{official:"MontraXYZ",hours:snapshot.windowHours||72,source:snapshot.source||"FxTwitter / FxEmbed",scanMode:snapshot.scanMode||""});
    cards=result.cards;
    const fallback=snapshot.scanMode==="official-account-replies-fallback";
    const foot=root.querySelector("#xp-foot");
    foot.classList.toggle("rx-stale",stale);
    foot.textContent=(staleMessage?staleMessage+" ":"")+(cards.length
      ? `Last scan ${snapshot.retrievedAt?new Date(snapshot.retrievedAt).toLocaleString():"time unavailable"} · ${snapshot.postCount??snapshot.posts.length} stored posts. ${fallback?"Reply fallback was used: these cards summarize replies under recent Montra-account posts, not all of X.":"Public scan results may still be incomplete; this is not a complete index of X."} Cards below their minimum data threshold are omitted.`
      : `Not enough data to produce recap cards. ${result.reason}`);
    avatars=await loadAvatars(cards);
    await paint();
  }catch(error){
    root.querySelector("#xp-grid").innerHTML=`<div class="rx-empty">${escapeHTML(error.message||"X Pulse recap is temporarily unavailable.")}</div>`;
    root.querySelector("#xp-foot").textContent="The hourly scanner and published JSON remain separate from this client-side card renderer.";
  }
}

function escapeHTML(value){return String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));}
async function paint(){
  if(!rootNode)return;
  const current=++renderId,grid=rootNode.querySelector("#xp-grid");
  if(!cards.length){grid.innerHTML='<div class="rx-empty">No cards meet the minimum data thresholds yet.</div>';return;}
  grid.innerHTML='<div class="rx-empty">Drawing recap cards…</div>';
  const figures=[];
  for(const card of cards){
    const canvas=await drawCard(card,{format,scale:.5,avatars});
    if(current!==renderId)return;
    const figure=document.createElement("figure");figure.className="rx-cardfig";
    figure.append(canvas);
    const caption=document.createElement("figcaption");caption.textContent=card.title;figure.append(caption);
    const actions=document.createElement("div");actions.className="rx-actions";
    const post=document.createElement("button");post.type="button";post.className="rx-act primary";post.textContent="Post on X";
    const png=document.createElement("button");png.type="button";png.className="rx-act";png.textContent="PNG";
    post.addEventListener("click",()=>postOnX(card));
    png.addEventListener("click",async()=>{png.disabled=true;try{save(await renderBlob(card),`montra-${card.type}-${format.replace(":","x")}.png`);}catch{rootNode.querySelector("#xp-foot").textContent="PNG export failed in this browser. Try again."; }finally{png.disabled=false;}});
    actions.append(post,png);figure.append(actions);figures.push(figure);
  }
  if(current===renderId)grid.replaceChildren(...figures);
}
async function renderBlob(card){
  const canvas=await drawCard(card,{format,scale:1,avatars});
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("PNG encoding failed")), "image/png"));
}
function save(blob,name){
  const url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download=name;
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
async function postOnX(card){
  try{
    const blob=await renderBlob(card),name=`montra-${card.type}.png`;
    const text=`${card.title} · Montra ecosystem recap, last ${card.meta.hours}h. Via Montra Radar https://montra-radar.vercel.app/#xpulse`;
    const file=new File([blob],name,{type:"image/png"});
    if(navigator.canShare?.({files:[file]})){
      try{await navigator.share({files:[file],text});return;}catch(error){if(error?.name==="AbortError")return;}
    }
    save(blob,name);
    window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}`,"_blank","noopener,noreferrer");
  }catch{
    if(rootNode)rootNode.querySelector("#xp-foot").textContent="Could not prepare the share image in this browser.";
  }
}

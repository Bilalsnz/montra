const C = { navy:"#06113f", sand:"#ffd98e", lime:"#c9f249", coral:"#ff6b45", pink:"#ffb5dc", violet:"#7a4dff", cream:"#fffaf0" };
const F = (weight, size) => `${weight} ${size}px Fredoka, Nunito, system-ui, sans-serif`;
const fmt = value => Intl.NumberFormat("en", { notation:"compact", maximumFractionDigits:1 }).format(value || 0);

function wrap(ctx, text, x, y, maxW, lineHeight, maxLines) {
  const lines = []; let line = "";
  for (const word of String(text || "").split(/\s+/)) {
    const next = line ? line + " " + word : word;
    if (ctx.measureText(next).width > maxW && line) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last && ctx.measureText(last + "…").width > maxW) last = last.slice(0, -1);
    lines[maxLines - 1] = last.trimEnd() + "…";
  }
  lines.forEach((value, index) => ctx.fillText(value, x, y + index * lineHeight));
  return y + lines.length * lineHeight;
}
function title(ctx, W, value, color, y = 170, size = 96) {
  ctx.fillStyle = color; ctx.font = F(700, size); ctx.textAlign = "center"; ctx.fillText(value, W / 2, y);
}
function avatar(ctx, images, person, cx, cy, radius) {
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.clip();
  const img = images[person.handle];
  if (img) ctx.drawImage(img, cx - radius, cy - radius, radius * 2, radius * 2);
  else {
    ctx.fillStyle = C.violet; ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.fillStyle = C.cream; ctx.font = F(700, radius); ctx.textAlign = "center";
    ctx.fillText((person.name || person.handle || "?")[0].toUpperCase(), cx, cy + radius * .35);
  }
  ctx.restore();
}
function pattern(ctx, W, H, label, color) {
  ctx.save(); ctx.fillStyle = color; ctx.font = F(700, 150); ctx.rotate(-.2);
  const step = ctx.measureText(label).width + 80;
  for (let row = 0, y = -200; y < H * 1.4; y += 170, row++)
    for (let x = -400 - (row % 2) * 200; x < W * 1.4; x += step) ctx.fillText(label, x, y);
  ctx.restore();
}
const DRAW = {
  cover(ctx, d, { W, avatars }) {
    ctx.fillStyle = C.sand; ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(W,0); ctx.lineTo(W,520);
    ctx.bezierCurveTo(800,650,300,380,0,570); ctx.closePath(); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.rect(0,0,W,570); ctx.clip(); pattern(ctx,W,700,"@MontraXYZ","rgba(122,77,255,.48)"); ctx.restore();
    title(ctx,W,"Montra",C.navy,300,170); title(ctx,W,"Pulse",C.navy,450,170);
    ctx.textAlign="left";
    [["Posts",fmt(d.__m.count)],["Voices",fmt(d.__m.voices)],["Engagement",fmt(d.total)]].forEach(([label,value],i)=>{
      const x=80+i*335; ctx.fillStyle=C.sand;ctx.font=F(600,34);ctx.fillText(label,x,700);
      ctx.fillStyle=C.lime;ctx.font=F(700,88);ctx.fillText(value,x,800);
    });
    ctx.fillStyle=C.sand;ctx.font=F(600,40);ctx.fillText("Top voices",80,920);
    d.top.forEach((person,i)=>{const y=990+i*70;ctx.fillStyle=C.cream;ctx.font=F(700,42);ctx.fillText(`#${i+1}  @${person.handle}`,80,y);});
  },
  voices(ctx,d,{W,avatars}) {
    title(ctx,W,"Top voices",C.navy);
    d.top.forEach((person,i)=>{const y=320+i*190;ctx.textAlign="left";ctx.fillStyle=C.navy;ctx.font=F(700,72);ctx.fillText(`#${i+1}`,80,y+20);
      avatar(ctx,avatars,person,300,y,62);ctx.font=F(700,48);ctx.fillText((person.name||person.handle).slice(0,19),390,y-4);
      ctx.font=F(500,32);ctx.fillStyle="rgba(6,17,63,.65)";ctx.fillText(`@${person.handle} · ${person.posts} posts · ${fmt(person.eng)} eng`,390,y+46);
    });
  },
  post(ctx,d,{W,avatars}) {
    title(ctx,W,"Post of the pulse",C.navy,170,82);
    ctx.fillStyle=C.pink;ctx.beginPath();
    for(let i=0;i<48;i++){const angle=i/48*Math.PI*2,r=i%2?420:520;ctx.lineTo(W/2+Math.cos(angle)*r,700+Math.sin(angle)*r*.8);}
    ctx.fill();
    ctx.fillStyle=C.cream;ctx.beginPath();ctx.roundRect(105,350,870,660,38);ctx.fill();
    const p=d.post;avatar(ctx,avatars,p,195,445,52);ctx.textAlign="left";ctx.fillStyle=C.navy;ctx.font=F(700,42);ctx.fillText((p.name||p.handle).slice(0,22),275,440);
    ctx.font=F(500,30);ctx.fillStyle="rgba(6,17,63,.65)";ctx.fillText("@"+p.handle,275,485);
    ctx.fillStyle=C.navy;ctx.font=F(600,44);wrap(ctx,p.text,145,585,790,58,6);
    ctx.font=F(600,30);ctx.fillStyle=C.violet;ctx.fillText(`${fmt(p.likes)} likes · ${fmt(p.reposts)} reposts · ${fmt(p.replies)} replies`,145,950);
  },
  hype(ctx,d,{W,avatars}) {
    ctx.fillStyle=C.navy;ctx.beginPath();ctx.arc(W/2,420,212,0,Math.PI*2);ctx.fill();avatar(ctx,avatars,d.who,W/2,420,190);
    ctx.fillStyle=C.navy;ctx.textAlign="center";ctx.font=F(700,70);ctx.fillText(`@ ${d.who.handle.slice(0,16)}`,W/2,780);
    ctx.fillText("THE LOUDEST VOICE",W/2,880);ctx.font=F(600,42);ctx.fillStyle=C.violet;
    ctx.fillText(`${d.who.posts} posts · ${fmt(d.who.eng)} engagement`,W/2,980);
  },
  prime(ctx,d,{W}) {
    title(ctx,W,"Prime time",C.cream);ctx.fillStyle=C.lime;ctx.font=F(700,280);ctx.textAlign="center";
    ctx.fillText(String(d.peak).padStart(2,"0")+":00",W/2,560);ctx.fillStyle=C.sand;ctx.font=F(700,76);ctx.fillText("UTC",W/2,660);
    ctx.fillStyle=C.cream;ctx.font=F(500,40);ctx.fillText("the hour this conversation peaked",W/2,750);
    const max=Math.max(1,...d.hrs),bw=34;
    d.hrs.forEach((value,hour)=>{const bh=40+(value/max)*300;ctx.fillStyle=hour===d.peak?C.lime:"rgba(255,250,240,.35)";
      ctx.beginPath();ctx.roundRect(60+hour*(bw+4),1150-bh,bw,bh,10);ctx.fill();});
  },
  topics(ctx,d,{W}) {
    title(ctx,W,"Hot topics",C.navy);
    d.topics.forEach(([tag,count],i)=>{const y=270+i*160;ctx.fillStyle=C.navy;ctx.beginPath();ctx.roundRect(95,y,890,124,62);ctx.fill();
      ctx.textAlign="left";ctx.fillStyle=C.cream;ctx.font=F(700,58);ctx.fillText(tag,145,y+82);
      ctx.textAlign="right";ctx.fillStyle=C.lime;ctx.fillText(`${count} posts`,935,y+82);});
  }
};
const BG={cover:C.navy,voices:C.lime,post:C.coral,hype:C.sand,prime:C.violet,topics:C.lime};
const DARK=new Set(["cover","prime"]);

export async function drawCard(card,{format="3:4",scale=.5,avatars={}}={}) {
  const W=1080,H=format==="9:16"?1920:1440;
  const canvas=document.createElement("canvas");canvas.width=Math.round(W*scale);canvas.height=Math.round(H*scale);
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Canvas is unavailable in this browser.");
  ctx.scale(scale,scale);
  try{await document.fonts.load(F(700,40));}catch{}
  ctx.fillStyle=BG[card.type]||C.cream;ctx.fillRect(0,0,W,H);
  const offsetY=format==="9:16"?240:0;
  ctx.save();ctx.translate(0,offsetY);
  DRAW[card.type](ctx,{...card.data,__m:card.meta},{W,H,avatars});
  ctx.restore();
  const ink=DARK.has(card.type)?C.cream:C.navy;
  ctx.fillStyle=ink;ctx.globalAlpha=.82;ctx.textAlign="left";ctx.font=F(600,23);
  ctx.fillText(`SOURCE · FXTWITTER / FXEMBED · LAST ${card.meta.hours}H · ${card.meta.count} POSTS`,55,H-166);
  if(card.meta.scanMode==="official-account-replies-fallback"){
    ctx.font=F(500,20);ctx.fillText("REPLY FALLBACK · conversation under Montra posts, not all of X",55,H-128);
  }
  ctx.globalAlpha=1;ctx.font=F(700,48);ctx.fillText("Montra Radar",55,H-62);
  ctx.textAlign="right";ctx.font=F(600,24);ctx.fillText("MONTRA-RADAR.VERCEL.APP/#XPULSE",W-55,H-64);
  return canvas;
}

export async function loadAvatars(cards) {
  const urls=new Map();
  for(const card of cards){
    const people=[...(card.data.top||[]),card.data.who,card.data.post].filter(Boolean);
    for(const person of people)if(person.avatar&&/^https:\/\/(pbs\.twimg\.com|abs\.twimg\.com)\//.test(person.avatar))urls.set(person.handle,person.avatar);
  }
  const result={};
  await Promise.all([...urls].map(async([handle,url])=>{
    try{const response=await fetch(`/api/avatar?u=${encodeURIComponent(url)}`);if(!response.ok)return;
      const blob=await response.blob();if(!blob.type.startsWith("image/"))return;
      result[handle]=await createImageBitmap(blob);
    }catch{}
  }));
  return result;
}

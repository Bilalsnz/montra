export const MIN = Object.freeze({ cover: 10, voices: 3, hype: 3, topEng: 3, primePosts: 20, primeDays: 2, topics: 3 });

export const eng = p => (p.likes || 0) + (p.reposts || 0) * 2 + (p.replies || 0) * 2;

export function normPost(p = {}) {
  const author = p.author && typeof p.author === "object" ? p.author : {};
  const handle = String(author.handle ?? author.screen_name ?? p.handle ?? p.screen_name ?? "").replace(/^@/, "");
  const created = p.createdAt ?? p.created_at ?? p.timestamp ?? p.date;
  const t = created ? new Date(created).getTime() : 0;
  return {
    id: String(p.id ?? p.url ?? ""),
    url: String(p.url ?? ""),
    text: String(p.text ?? ""),
    handle,
    name: String(author.name ?? p.authorName ?? p.name ?? (typeof p.author === "string" ? p.author : "") ?? handle),
    avatar: author.avatar ?? author.avatar_url ?? p.avatar ?? p.avatar_url ?? null,
    t: Number.isFinite(t) ? t : 0,
    likes: Math.max(0, Number(p.likes ?? p.metrics?.likes ?? 0) || 0),
    reposts: Math.max(0, Number(p.reposts ?? p.retweets ?? p.metrics?.reposts ?? 0) || 0),
    replies: Math.max(0, Number(p.replies ?? p.metrics?.replies ?? 0) || 0),
    kind: p.kind ?? "post"
  };
}

export function computeCards(raw, { official = "MontraXYZ", hours = 72, source = "FxTwitter / FxEmbed", scanMode = "", now = Date.now() } = {}) {
  const seen = new Set();
  const posts = (Array.isArray(raw) ? raw : []).map(normPost).filter(p => {
    const age = now - p.t;
    if (!p.handle || !p.id || !p.t || age < 0 || age > hours * 36e5 || seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
  if (posts.length < MIN.cover) return { cards: [], reason: `Only ${posts.length} valid posts in the last ${hours} hours; at least ${MIN.cover} are needed for a recap.` };

  const isOfficial = p => p.handle.toLowerCase() === official.toLowerCase();
  const people = new Map();
  for (const p of posts) {
    if (isOfficial(p)) continue;
    const person = people.get(p.handle) ?? { handle: p.handle, name: p.name, avatar: p.avatar, posts: 0, eng: 0 };
    person.posts += 1;
    person.eng += eng(p);
    person.avatar ||= p.avatar;
    people.set(p.handle, person);
  }
  const list = [...people.values()];
  const ranked = list.map(a => ({ ...a, score: a.posts * 3 + a.eng })).sort((a, b) => b.score - a.score);
  const meta = { count: posts.length, voices: people.size, hours, source, official, scanMode };
  const cards = [{
    type: "cover", title: "Montra Pulse", meta,
    data: { total: posts.reduce((sum, p) => sum + eng(p), 0), top: ranked.slice(0, 5) }
  }];

  if (ranked.length >= MIN.voices) cards.push({ type: "voices", title: "Top voices", meta, data: { top: ranked.slice(0, 5) } });

  const best = posts.filter(p => !isOfficial(p)).sort((a, b) => eng(b) - eng(a))[0];
  if (best && eng(best) >= MIN.topEng) cards.push({ type: "post", title: "Post of the pulse", meta, data: { post: best } });

  const loudest = [...list].sort((a, b) => b.posts - a.posts || b.eng - a.eng)[0];
  if (loudest && loudest.posts >= MIN.hype) cards.push({ type: "hype", title: "Loudest voice", meta, data: { who: loudest } });

  const days = new Set(posts.map(p => new Date(p.t).toISOString().slice(0, 10)));
  if (posts.length >= MIN.primePosts && days.size >= MIN.primeDays) {
    const hrs = Array(24).fill(0);
    posts.forEach(p => { hrs[new Date(p.t).getUTCHours()] += 1; });
    cards.push({ type: "prime", title: "Prime time", meta, data: { hrs, peak: hrs.indexOf(Math.max(...hrs)) } });
  }

  const tags = new Map();
  for (const p of posts) {
    const matches = p.text.match(/[$#][A-Za-z][\w]{1,14}/g) || [];
    for (const tag of new Set(matches.map(value => value.toLowerCase()))) tags.set(tag, (tags.get(tag) || 0) + 1);
  }
  const topics = [...tags].filter(([, count]) => count >= 2).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (topics.length >= MIN.topics) cards.push({ type: "topics", title: "Hot topics", meta, data: { topics } });

  return { cards, reason: "" };
}

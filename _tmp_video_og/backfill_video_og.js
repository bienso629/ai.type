const { MongoClient } = require('/home/yenai/projects/type/node_modules/mongodb');
const fs = require('fs');
const videoOg = require('/home/yenai/projects/type/custom-themes/nodebb-theme-weibo/video-og');

(async () => {
  const cfg = JSON.parse(fs.readFileSync('/home/yenai/projects/type/config.json', 'utf8'));
  const m = cfg.mongo;
  const auth = m.username ? `${encodeURIComponent(m.username)}:${encodeURIComponent(m.password)}@` : '';
  const uri = m.uri || `mongodb://${auth}${m.host || '127.0.0.1'}:${m.port || 27017}/${m.database}`;
  const client = new MongoClient(uri);
  await client.connect();
  const col = client.db(m.database).collection('objects');

  const allTopics = await col.find({ _key: /^topic:\d+$/ }).toArray();
  const active = allTopics
    .filter(t => Number(t.deleted) !== 1)
    .sort((a, b) => Number(b.tid) - Number(a.tid));
  const pids = active.map(t => `post:${t.mainPid}`);
  const posts = await col.find({ _key: { $in: pids } }).toArray();
  const pmap = {};
  for (const p of posts) pmap[String(p.pid)] = p;

  const candidates = [];
  for (const t of active) {
    if (t.thumb) continue;
    const p = pmap[String(t.mainPid)];
    const raw = (p && p.content) ? String(p.content) : '';
    if (!raw || videoOg.hasRealInlineImage(raw)) continue;
    const vid = videoOg.extractFirstVideo(raw);
    if (vid) {
      candidates.push({ tid: Number(t.tid), vid, raw, title: (t.title || '').slice(0, 50) });
    }
  }

  console.log(`Found ${candidates.length} video-only topics needing OG thumbnails.`);
  let ok = 0;
  let failed = [];
  const CONCURRENCY = 4;

  let idx = 0;
  async function worker() {
    while (idx < candidates.length) {
      const item = candidates[idx++];
      try {
        const res = await videoOg.generateVideoOgThumb(item.tid, item.raw, {
          siteUrl: 'https://type.vn',
          force: true,
        });
        if (res && res.url) {
          ok++;
          console.log(`OK   tid=${item.tid} [${item.vid.type}] -> ${Math.round(res.size / 1024)}KB (${item.title})`);
        } else {
          failed.push({ tid: item.tid, type: item.vid.type, ref: item.vid.id || item.vid.url, title: item.title });
          console.log(`FAIL tid=${item.tid} [${item.vid.type}] (${item.title})`);
        }
      } catch (e) {
        failed.push({ tid: item.tid, type: item.vid.type, err: e.message, title: item.title });
        console.log(`ERR  tid=${item.tid} [${item.vid.type}]: ${e.message}`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  console.log(`\n=== BACKFILL SUMMARY ===`);
  console.log(`Total candidates: ${candidates.length}, Generated OK: ${ok}, Failed (dead/private videos): ${failed.length}`);
  if (failed.length) {
    console.log('Failed list:');
    for (const f of failed) console.log(' ', JSON.stringify(f));
  }

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });

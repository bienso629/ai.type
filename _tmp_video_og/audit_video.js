const { MongoClient } = require('/home/yenai/projects/type/node_modules/mongodb');
const fs = require('fs');
const { execSync } = require('child_process');

(async () => {
  try {
    const sharp = require('/home/yenai/projects/type/node_modules/sharp');
    console.log('SHARP: OK', sharp.versions);
  } catch (e) {
    console.log('SHARP: MISSING', e.message);
  }
  try {
    const ff = execSync('command -v ffmpeg || true').toString().trim();
    console.log('FFMPEG:', ff || 'MISSING');
  } catch (e) {
    console.log('FFMPEG: ERROR');
  }
  console.log('public/uploads exists:', fs.existsSync('/home/yenai/projects/type/public/uploads'));
  console.log('build/public/uploads exists:', fs.existsSync('/home/yenai/projects/type/build/public/uploads'));
  try {
    console.log('build/public/uploads lstat:', fs.lstatSync('/home/yenai/projects/type/build/public/uploads').isSymbolicLink());
  } catch (e) {}

  const cfg = JSON.parse(fs.readFileSync('/home/yenai/projects/type/config.json', 'utf8'));
  const m = cfg.mongo;
  const auth = m.username ? `${encodeURIComponent(m.username)}:${encodeURIComponent(m.password)}@` : '';
  const uri = m.uri || `mongodb://${auth}${m.host || '127.0.0.1'}:${m.port || 27017}/${m.database}`;
  const client = new MongoClient(uri);
  await client.connect();
  const col = client.db(m.database).collection('objects');

  const topics = await col.find({ _key: /^topic:\d+$/ }).toArray();
  const active = topics.filter(t => Number(t.deleted) !== 1);
  const pids = active.map(t => `post:${t.mainPid}`);
  const posts = await col.find({ _key: { $in: pids } }).toArray();
  const pmap = {};
  for (const p of posts) pmap[String(p.pid)] = p;

  const stats = { totalVideo: 0, videoOnlyNoImg: 0, yt: 0, fb: 0, mp4: 0, otherIframe: 0 };
  const samples = [];
  for (const t of active) {
    const p = pmap[String(t.mainPid)];
    const raw = (p && p.content) ? String(p.content) : '';
    const hasImg = /(!\[[^\]]*\]\([^)]+\)|<img\b[^>]*\bsrc=)/i.test(raw);
    const hasThumb = Boolean(t.thumb);
    const ytM = raw.match(/(?:youtube\.com\/(?:[^\/\n\s]+\/\S+\/|(?:v|e(?:mbed)?|shorts)\/|\S*?[?&]v=)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i);
    const fbM = raw.match(/https?:\/\/(?:www\.|m\.|web\.)?(?:facebook\.com\/(?:reel|real|watch|[^\s)"'<>]*\/videos|share\/[vr])[^\s)"'<>]*|fb\.watch\/[^\s)"'<>]+)/i);
    const mp4M = raw.match(/https?:\/\/[^\s)"'<>]+\.(?:mp4|webm|mov)(?:\?[^\s)"'<>]*)?/i);
    if (ytM || fbM || mp4M) {
      stats.totalVideo++;
      if (!hasImg && !hasThumb) {
        stats.videoOnlyNoImg++;
        if (ytM) stats.yt++;
        else if (fbM) stats.fb++;
        else if (mp4M) stats.mp4++;
        samples.push({
          tid: Number(t.tid),
          type: ytM ? 'yt' : (fbM ? 'fb' : 'mp4'),
          url: ytM ? ytM[1] : (fbM ? fbM[0] : mp4M[0]),
          title: (t.title || '').slice(0, 50),
        });
      }
    }
  }
  console.log('\n=== VIDEO TOPIC STATS ===', stats);
  console.log('Video-only topics (first 15):');
  for (const s of samples.slice(0, 15)) console.log(' ', JSON.stringify(s));
  console.log('Total video-only needing OG thumb:', samples.length);

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });

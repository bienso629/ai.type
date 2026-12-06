const { MongoClient } = require('/home/yenai/projects/type/node_modules/mongodb');
const fs = require('fs');

(async () => {
  const cfg = JSON.parse(fs.readFileSync('/home/yenai/projects/type/config.json', 'utf8'));
  const m = cfg.mongo;
  const auth = m.username ? `${encodeURIComponent(m.username)}:${encodeURIComponent(m.password)}@` : '';
  const uri = m.uri || `mongodb://${auth}${m.host || '127.0.0.1'}:${m.port || 27017}/${m.database}`;
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(m.database);
  const col = db.collection('objects');

  // 1. Config / SEO / sitemap / robots / privileges
  const configDoc = await col.findOne({ _key: 'config' });
  console.log('=== CONFIG RELEVANT TO SEO/INDEXING ===');
  const keys = [
    'robots', 'sitemapTopics', 'sitemapPages', 'sitemapCategories',
    'privateUploads', 'privateTagListing', 'privateUserInfo',
    'allowGuestSearching', 'allowGuestUserSearching', 'allowGuestHandles',
    'disableChat', 'requireEmailConfirmation', 'homePageRoute', 'homePageCustom',
    'minimumTitleLength', 'minimumPostLength', 'topicsPerPage', 'postsPerPage',
    'rssFeedUrl', 'feeds:disableRSS', 'allowLocalLogin', 'siteTitle', 'description'
  ];
  for (const k of keys) {
    if (configDoc && configDoc[k] !== undefined) {
      console.log(`  ${k}:`, JSON.stringify(configDoc[k]));
    }
  }

  // 2. Topics stats
  const allTopics = await col.find({ _key: /^topic:\d+$/ }).toArray();
  const maxTid = allTopics.reduce((mx, t) => Math.max(mx, Number(t.tid) || 0), 0);
  const deletedTopics = allTopics.filter(t => Number(t.deleted) === 1);
  const activeTopics = allTopics.filter(t => Number(t.deleted) !== 1);
  console.log('\n=== TOPICS STATS ===');
  console.log(`Total topic docs in DB: ${allTopics.length}, max tid: ${maxTid}, purged gaps (~maxTid - total): ${maxTid - allTopics.length}`);
  console.log(`Active topics: ${activeTopics.length}, Soft-deleted topics: ${deletedTopics.length}`);

  // Categories and guest privileges
  const cats = await col.find({ _key: /^category:\d+$/ }).toArray();
  console.log('\n=== CATEGORIES & GUEST READ PRIVILEGES ===');
  const catMap = {};
  for (const c of cats.sort((a, b) => Number(a.cid) - Number(b.cid))) {
    catMap[c.cid] = c.name;
    const privDoc = await col.findOne({ _key: `group:cid:${c.cid}:privileges:groups:read:members`, value: 'guests' });
    const privFind = await col.findOne({ _key: `group:cid:${c.cid}:privileges:groups:find:members`, value: 'guests' });
    const privTopics = await col.findOne({ _key: `group:cid:${c.cid}:privileges:groups:topics:read:members`, value: 'guests' });
    const tCount = activeTopics.filter(t => Number(t.cid) === Number(c.cid)).length;
    console.log(`  cid=${c.cid} (${c.name}) | disabled=${c.disabled||0} | activeTopics=${tCount} | guest find=${!!privFind} read=${!!privDoc} topics:read=${!!privTopics}`);
  }

  // Global guest privileges
  console.log('\n=== GLOBAL GUEST PRIVILEGES ===');
  const globalPrivs = await col.find({ _key: /^group:cid:0:privileges:groups:.*:members$/, value: 'guests' }).toArray();
  console.log('  Guest global privileges:', globalPrivs.map(d => d._key.replace('group:cid:0:privileges:groups:', '').replace(':members', '')));

  // 3. Analyze main post content length & structure of active topics
  const mainPids = activeTopics.map(t => `post:${t.mainPid}`);
  const mainPosts = await col.find({ _key: { $in: mainPids } }).toArray();
  const postMap = {};
  for (const p of mainPosts) postMap[String(p.pid)] = p;

  const buckets = {
    '0-20 words (ultra-thin)': 0,
    '21-50 words (very thin)': 0,
    '51-100 words (thin)': 0,
    '101-250 words (short)': 0,
    '251-500 words (medium)': 0,
    '500+ words (substantial)': 0,
  };
  let hasVideoEmbed = 0;
  let hasImage = 0;
  let zeroReplies = 0;
  let sampleThin = [];
  let sampleRich = [];
  const titleLengths = [];
  const dupTitles = {};
  const creationByMonth = {};

  for (const t of activeTopics) {
    const p = postMap[String(t.mainPid)];
    const raw = (p && p.content) ? String(p.content) : '';
    // strip markdown image/url syntax and html tags to count real readable words
    const hasVid = /(youtube\.com|youtu\.be|facebook\.com\/(reel|watch|.*videos)|<video|<iframe|\.mp4)/i.test(raw);
    const hasImg = /(!\[.*?\]\(.*?\)|<img\s)/i.test(raw);
    if (hasVid) hasVideoEmbed++;
    if (hasImg) hasImage++;
    if ((Number(t.postcount) || 1) <= 1) zeroReplies++;

    const cleaned = raw
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[#*_`>~|-]+/g, ' ')
      .trim();
    const words = cleaned ? cleaned.split(/\s+/).filter(Boolean).length : 0;

    if (words <= 20) buckets['0-20 words (ultra-thin)']++;
    else if (words <= 50) buckets['21-50 words (very thin)']++;
    else if (words <= 100) buckets['51-100 words (thin)']++;
    else if (words <= 250) buckets['101-250 words (short)']++;
    else if (words <= 500) buckets['251-500 words (medium)']++;
    else buckets['500+ words (substantial)']++;

    if (words <= 30 && sampleThin.length < 10) {
      sampleThin.push({ tid: t.tid, words, postcount: t.postcount, hasVid, hasImg, title: (t.title || '').slice(0, 70) });
    }
    if (words >= 300 && sampleRich.length < 5) {
      sampleRich.push({ tid: t.tid, words, postcount: t.postcount, title: (t.title || '').slice(0, 70) });
    }
    titleLengths.push((t.title || '').length);
    const tKey = (t.title || '').trim().toLowerCase();
    dupTitles[tKey] = (dupTitles[tKey] || 0) + 1;

    const dt = new Date(Number(t.timestamp) || 0);
    const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    creationByMonth[ym] = (creationByMonth[ym] || 0) + 1;
  }

  console.log('\n=== ACTIVE TOPIC CONTENT DEPTH (REAL TEXT WORDS) ===');
  console.log(buckets);
  console.log(`Has video/embed: ${hasVideoEmbed}/${activeTopics.length}`);
  console.log(`Has image: ${hasImage}/${activeTopics.length}`);
  console.log(`Zero replies (postcount <= 1): ${zeroReplies}/${activeTopics.length}`);
  console.log('\nSample thin topics (<=30 words):');
  for (const s of sampleThin) console.log(' ', JSON.stringify(s));
  console.log('\nSample rich topics (>=300 words):');
  for (const s of sampleRich) console.log(' ', JSON.stringify(s));

  const dups = Object.entries(dupTitles).filter(([_, c]) => c > 1);
  console.log(`\nDuplicate titles count: ${dups.length}`, dups.slice(0, 5));

  console.log('\n=== TOPIC CREATION BY MONTH ===');
  for (const [ym, cnt] of Object.entries(creationByMonth).sort()) {
    console.log(`  ${ym}: ${cnt}`);
  }

  // 4. Count total posts, users, groups, tags (all these create URLs in NodeBB!)
  const totalPosts = await col.countDocuments({ _key: /^post:\d+$/ });
  const totalUsers = await col.countDocuments({ _key: /^user:\d+$/ });
  const totalGroups = await col.countDocuments({ _key: /^group:[^:]+$/ });
  const totalTags = await col.countDocuments({ _key: 'tags:topic:count' });
  const tagItems = await col.find({ _key: 'tags:topic:count' }).toArray();
  console.log('\n=== OTHER NODEBB ENTITIES (URL MULTIPLIERS) ===');
  console.log(`Total posts (each has /post/:pid redirect!): ${totalPosts}`);
  console.log(`Total users (each has /user/:slug + subpages): ${totalUsers}`);
  console.log(`Total groups (non-privilege): ${totalGroups}`);
  console.log(`Total tags (/tags/:tag): ${tagItems.length}`);

  // 5. Check posts with multiple replies -> how many /post/:pid exist beyond mainPid
  const multiReplyTopics = activeTopics.filter(t => Number(t.postcount) > 1).length;
  console.log(`Topics with replies (>1 post): ${multiReplyTopics}`);

  // 6. Check plugin list (any SEO/sitemap/noindex/auth plugins?)
  const activePlugins = await col.find({ _key: 'plugins:active' }).toArray();
  console.log('\n=== ACTIVE PLUGINS ===');
  console.log(activePlugins.map(d => d.value));

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });

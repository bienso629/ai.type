const { MongoClient } = require('/home/yenai/projects/type/node_modules/mongodb');
const fs = require('fs');
const path = require('path');

const NEW_CUSTOM_HTML = `<meta name="google-site-verification" content="thEoh_vueHQ-P8_Yzs05JgmIv4Omd0d9DvjJTcI43Ks" />
<meta name="zalo-platform-site-verification" content="NyxYTjpnQL8ixBzKofimN36Lc6JTuqquD3Op" />
<meta name="author" content="Diễn Đàn CNTT AI 2026" />
<link rel="preload" href="https://type.vn/assets/uploads/simplelightbox.min.css" as="style" onload="this.onload=null;this.rel='stylesheet'" />
<noscript><link rel="stylesheet" href="https://type.vn/assets/uploads/simplelightbox.min.css" /></noscript>
<script defer src="https://type.vn/assets/uploads/masonry.pkgd.min.js"></script>
<script defer src="https://type.vn/assets/uploads/imagesloaded.pkgd.min.js"></script>
<script defer src="https://type.vn/assets/uploads/simplelightbox.min.js"></script>
<script data-cfasync="false">
(function(){
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function(){ window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', 'G-0N5LBP7PHM');
  var loaded = false;
  function loadThirdParty(){
    if (loaded) return;
    loaded = true;
    ['pointerdown','touchstart','keydown','mousemove','scroll'].forEach(function(ev){
      window.removeEventListener(ev, loadThirdParty, true);
    });
    var g = document.createElement('script');
    g.async = true;
    g.src = 'https://www.googletagmanager.com/gtag/js?id=G-0N5LBP7PHM';
    document.head.appendChild(g);
    var a = document.createElement('script');
    a.async = true;
    a.crossOrigin = 'anonymous';
    a.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8995663168648457';
    document.head.appendChild(a);
  }
  ['pointerdown','touchstart','keydown','mousemove','scroll'].forEach(function(ev){
    window.addEventListener(ev, loadThirdParty, { passive: true, capture: true, once: true });
  });
  setTimeout(loadThirdParty, 6000);
})();
</script>`;

(async () => {
  const cfg = JSON.parse(fs.readFileSync('/home/yenai/projects/type/config.json', 'utf8'));
  const m = cfg.mongo;
  const auth = m.username ? `${encodeURIComponent(m.username)}:${encodeURIComponent(m.password)}@` : '';
  const uri = m.uri || `mongodb://${auth}${m.host || '127.0.0.1'}:${m.port || 27017}/${m.database}`;
  const client = new MongoClient(uri);
  await client.connect();
  const col = client.db(m.database).collection('objects');

  const doc = await col.findOne({ _key: 'config' });
  const backupDir = '/home/yenai/projects/type/backups';
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, 'customhtml_backup_20261206.json');
  if (!fs.existsSync(backupPath)) {
    fs.writeFileSync(backupPath, JSON.stringify({
      timestamp: new Date().toISOString(),
      previousCustomHTML: doc ? doc.customHTML : '',
    }, null, 2));
    console.log('Backed up customHTML to', backupPath);
  }

  await col.updateOne({ _key: 'config' }, { $set: { customHTML: NEW_CUSTOM_HTML } });
  console.log('Updated customHTML successfully. New length:', NEW_CUSTOM_HTML.length);

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });

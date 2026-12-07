const { MongoClient } = require('/home/yenai/projects/type/node_modules/mongodb');
const fs = require('fs');

const NEW_CUSTOM_HTML = `<meta name="google-site-verification" content="thEoh_vueHQ-P8_Yzs05JgmIv4Omd0d9DvjJTcI43Ks" />
<meta name="zalo-platform-site-verification" content="NyxYTjpnQL8ixBzKofimN36Lc6JTuqquD3Op" />
<meta name="author" content="Diễn Đàn CNTT AI 2026" />
<script data-cfasync="false">
(function(){
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function(){ window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', 'G-0N5LBP7PHM');
  var loaded = false;
  var evs = ['pointerdown','touchstart','keydown','wheel'];
  var mmX = null, mmY = null, mmReady = false;
  window.addEventListener('load', function(){ setTimeout(function(){ mmReady = true; }, 800); }, { once: true });
  function onMouseMove(e){
    if (loaded || !mmReady || !e || e.isTrusted === false) return;
    if (mmX === null) { mmX = e.clientX; mmY = e.clientY; return; }
    if (Math.abs(e.clientX - mmX) + Math.abs(e.clientY - mmY) >= 35) {
      loadOnInteract(e);
    }
  }
  function loadOnInteract(e){
    if (loaded) return;
    if (e && e.isTrusted === false) return;
    if (e && e.type === 'scroll' && (window.scrollY || window.pageYOffset || 0) < 40) return;
    loaded = true;
    evs.forEach(function(ev){ window.removeEventListener(ev, loadOnInteract, true); });
    window.removeEventListener('scroll', loadOnInteract, true);
    window.removeEventListener('mousemove', onMouseMove, true);
    var l = document.createElement('link');
    l.rel = 'stylesheet';
    l.media = 'print';
    l.onload = function(){ this.media = 'all'; };
    l.href = 'https://type.vn/assets/uploads/simplelightbox.min.css';
    document.head.appendChild(l);
    var sl = document.createElement('script');
    sl.defer = true;
    sl.src = 'https://type.vn/assets/uploads/simplelightbox.min.js';
    document.head.appendChild(sl);
    var g = document.createElement('script');
    g.async = true;
    g.src = 'https://www.googletagmanager.com/gtag/js?id=G-0N5LBP7PHM';
    document.head.appendChild(g);
    var a = document.createElement('script');
    a.async = true;
    a.crossOrigin = 'anonymous';
    a.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8995663168648457';
    document.head.appendChild(a);
    if (document.querySelector('.images-slide')) {
      ['https://type.vn/assets/uploads/imagesloaded.pkgd.min.js','https://type.vn/assets/uploads/masonry.pkgd.min.js'].forEach(function(src){
        var s = document.createElement('script');
        s.defer = true;
        s.src = src;
        document.head.appendChild(s);
      });
    }
  }
  evs.forEach(function(ev){
    window.addEventListener(ev, loadOnInteract, { passive: true, capture: true, once: true });
  });
  window.addEventListener('scroll', loadOnInteract, { passive: true, capture: true });
  window.addEventListener('mousemove', onMouseMove, { passive: true, capture: true });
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
  await col.updateOne({ _key: 'config' }, { $set: { customHTML: NEW_CUSTOM_HTML } });
  console.log('Updated customHTML v5 (removed raw mousemove leak + async simplelightbox CSS). Length:', NEW_CUSTOM_HTML.length);
  await client.close();
})().catch(e => { console.error(e); process.exit(1); });

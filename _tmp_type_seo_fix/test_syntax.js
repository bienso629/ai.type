const fs = require('fs');
const cheerio = require('/home/yenai/projects/type/node_modules/cheerio');
const vm = require('vm');

// 1. Validate plugin.json
const pj = JSON.parse(fs.readFileSync('/tmp/new_plugin.json', 'utf8'));
console.log('plugin.json valid, hooks:', pj.hooks.length);

// 2. Syntax check library.js
const libCode = fs.readFileSync('/tmp/new_library.js', 'utf8');
new vm.Script(libCode, { filename: 'library.js' });
console.log('library.js syntax OK, bytes:', libCode.length);

// 3. Test cheerio version & basic load
const $ = cheerio.load('<div id="__wf"><p>Xin chào <strong>thế giới</strong></p><div class="my-2 weibo-fb-embed fb-vertical weibo-media-float"><iframe src="https://fb.com"></iframe></div></div>', { decodeEntities: false });
console.log('cheerio test OK, children:', $('#__wf').contents().length, 'iframe preserved:', $('#__wf iframe').length);

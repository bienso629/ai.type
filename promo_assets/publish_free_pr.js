'use strict';
const fs = require('fs');

process.chdir('/home/yenai/projects/type');
const nconf = require('/home/yenai/projects/type/node_modules/nconf');
nconf.argv().env({ separator: '__' });
nconf.file({ file: '/home/yenai/projects/type/config.json' });
nconf.defaults({
  base_dir: '/home/yenai/projects/type',
  views_dir: '/home/yenai/projects/type/build/public/templates',
  upload_path: 'public/uploads',
  upload_url: '/assets/uploads',
  relative_path: '',
});

const db = require('/home/yenai/projects/type/src/database');
const meta = require('/home/yenai/projects/type/src/meta');
const topics = require('/home/yenai/projects/type/src/topics');

(async () => {
  await db.init();
  await meta.configs.init();

  const content = fs.readFileSync('/tmp/article_free_pr.md', 'utf8');
  const title = 'Tài Khoản Miễn Phí Trên AI Type Làm Được Những Gì? Trọn Bộ Công Cụ Sáng Tạo 0 Đồng Cho Người Viết';

  const result = await topics.post({
    uid: 1,
    cid: 4, // Chợ phần mềm
    title,
    content,
    tags: ['ai-type', 'mien-phi', 'viet-bai-ai'],
  });

  console.log(JSON.stringify({
    published: true,
    tid: result.topicData.tid,
    pid: result.postData.pid,
    cid: result.topicData.cid,
    uid: result.topicData.uid,
    title: result.topicData.title,
    url: `https://type.vn/topic/${result.topicData.slug}`,
  }, null, 2));

  await db.close();
  process.exit(0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});

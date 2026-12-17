const { MongoClient } = require('/home/yenai/projects/type/node_modules/mongodb');
const fs = require('fs');
const path = require('path');

(async () => {
  const cfg = JSON.parse(fs.readFileSync('/home/yenai/projects/type/config.json', 'utf8'));
  const m = cfg.mongo;
  const auth = m.username ? `${encodeURIComponent(m.username)}:${encodeURIComponent(m.password)}@` : '';
  const uri = m.uri || `mongodb://${auth}${m.host || '127.0.0.1'}:${m.port || 27017}/${m.database}`;
  const client = new MongoClient(uri);
  await client.connect();
  const col = client.db(m.database).collection('objects');

  const curCfg = await col.findOne({ _key: 'config' });
  const curSso = await col.findOne({ _key: 'settings:sso-google' });

  const backupDir = '/home/yenai/projects/type/backups';
  fs.mkdirSync(backupDir, { recursive: true });
  fs.writeFileSync(
    path.join(backupDir, 'reg_policy_backup_20261208.json'),
    JSON.stringify({
      savedAt: new Date().toISOString(),
      config: {
        registrationType: curCfg && curCfg.registrationType,
        registrationApprovalType: curCfg && curCfg.registrationApprovalType,
        registrationApprovalEmailVerification: curCfg && curCfg.registrationApprovalEmailVerification,
        requireEmailAddress: curCfg && curCfg.requireEmailAddress,
        sendValidationEmail: curCfg && curCfg.sendValidationEmail,
      },
      ssoGoogle: curSso,
    }, null, 2)
  );

  await col.updateOne(
    { _key: 'config' },
    {
      $set: {
        registrationType: 'normal',
        registrationApprovalType: 'admin-approval',
        registrationApprovalEmailVerification: 'verify',
        requireEmailAddress: 1,
        sendValidationEmail: 1,
      },
    }
  );

  await col.updateOne(
    { _key: 'settings:sso-google' },
    { $set: { autoconfirm: 'on' } },
    { upsert: true }
  );

  const afterCfg = await col.findOne({ _key: 'config' });
  const afterSso = await col.findOne({ _key: 'settings:sso-google' });
  console.log(JSON.stringify({
    updated: true,
    registrationType: afterCfg.registrationType,
    registrationApprovalType: afterCfg.registrationApprovalType,
    registrationApprovalEmailVerification: afterCfg.registrationApprovalEmailVerification,
    requireEmailAddress: afterCfg.requireEmailAddress,
    sendValidationEmail: afterCfg.sendValidationEmail,
    ssoGoogleAutoconfirm: afterSso && afterSso.autoconfirm,
  }, null, 2));

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });

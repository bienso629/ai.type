#!/usr/bin/env node
/**
 * Tiện ích lấy GDRIVE_REFRESH_TOKEN 1 lần duy nhất để dán vào GitHub Repository Secrets
 * cho phép GitHub Actions tự động upload bộ cài lên Google Drive cá nhân (My Drive).
 *
 * Cách dùng:
 *   node electron/scripts/get-gdrive-refresh-token.mjs --client-id="YOUR_ID" --client-secret="YOUR_SECRET"
 */

import http from 'node:http';
import { exec } from 'node:child_process';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > -1) out[a.slice(2, eq)] = a.slice(eq + 1);
      else if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
        out[a.slice(2)] = argv[i + 1];
        i++;
      }
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const clientId = (args['client-id'] || process.env.GDRIVE_CLIENT_ID || '').trim();
const clientSecret = (args['client-secret'] || process.env.GDRIVE_CLIENT_SECRET || '').trim();
const port = Number(args.port || 48721);
const redirectUri = (args['redirect-uri'] || `http://127.0.0.1:${port}`).trim();
const rawCodeInput = (args.code || args['callback-url'] || '').trim();

if (!clientId || !clientSecret) {
  console.error('Thiếu --client-id hoặc --client-secret (OAuth Client ID loại Desktop App từ Google Cloud Console).');
  console.error('Ví dụ: node electron/scripts/get-gdrive-refresh-token.mjs --client-id="..." --client-secret="..."');
  process.exit(1);
}

async function exchangeCodeForToken(rawCode) {
  let code = rawCode;
  let effectiveRedirectUri = redirectUri;
  if (rawCode.startsWith('http://') || rawCode.startsWith('https://')) {
    const parsed = new URL(rawCode);
    code = parsed.searchParams.get('code') || '';
    if (!args['redirect-uri']) {
      effectiveRedirectUri = `${parsed.origin}${parsed.pathname === '/' ? '' : parsed.pathname}`;
    }
  }
  if (!code) {
    throw new Error('Không tìm thấy tham số code hợp lệ.');
  }
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: effectiveRedirectUri,
      grant_type: 'authorization_code',
    }),
  });
  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData.refresh_token) {
    throw new Error(`Không lấy được refresh_token: ${JSON.stringify(tokenData)}`);
  }
  return tokenData;
}

if (rawCodeInput) {
  exchangeCodeForToken(rawCodeInput)
    .then((tokenData) => {
      console.log('\n=== THÊM 3 SECRET SAU VÀO GITHUB REPOSITORY SECRETS (Settings -> Secrets -> Actions) ===');
      console.log(`GDRIVE_CLIENT_ID     = ${clientId}`);
      console.log(`GDRIVE_CLIENT_SECRET = ${clientSecret}`);
      console.log(`GDRIVE_REFRESH_TOKEN = ${tokenData.refresh_token}`);
      console.log('========================================================================================\n');
      process.exit(0);
    })
    .catch((err) => {
      console.error(err.message || err);
      process.exit(1);
    });
} else {
const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
authUrl.searchParams.set('client_id', clientId);
authUrl.searchParams.set('redirect_uri', redirectUri);
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('scope', 'https://www.googleapis.com/auth/drive');
authUrl.searchParams.set('access_type', 'offline');
authUrl.searchParams.set('prompt', 'consent');

const server = http.createServer(async (req, res) => {
  try {
    const parsed = new URL(req.url, `http://127.0.0.1:${port}`);
    if (parsed.pathname !== '/' && parsed.pathname !== '/oauth2callback') {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const code = parsed.searchParams.get('code');
    const error = parsed.searchParams.get('error');
    if (error || !code) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`Xác thực thất bại: ${error || 'không nhận được code'}`);
      server.close();
      process.exit(1);
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.refresh_token) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`Không lấy được refresh_token: ${JSON.stringify(tokenData)}`);
      server.close();
      process.exit(1);
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><title>Google Drive OAuth Token</title>
<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:40px auto;padding:0 16px;color:#0f172a}
pre{background:#f1f5f9;padding:14px;border-radius:8px;overflow:auto;word-break:break-all;font-size:13px}
h2{color:#15803d}</style></head>
<body>
  <h2>Đã lấy thành công GDRIVE_REFRESH_TOKEN</h2>
  <p>Thêm 3 Secret sau vào GitHub Repo -> <b>Settings -> Secrets and variables -> Actions</b>:</p>
  <p><b>GDRIVE_CLIENT_ID</b></p><pre>${clientId}</pre>
  <p><b>GDRIVE_CLIENT_SECRET</b></p><pre>${clientSecret}</pre>
  <p><b>GDRIVE_REFRESH_TOKEN</b></p><pre>${tokenData.refresh_token}</pre>
  <p>Bạn có thể đóng tab này sau khi đã lưu xong 3 Secret.</p>
</body></html>`);

    console.log('\n=== THÊM 3 SECRET SAU VÀO GITHUB REPOSITORY SECRETS (Settings -> Secrets -> Actions) ===');
    console.log(`GDRIVE_CLIENT_ID     = ${clientId}`);
    console.log(`GDRIVE_CLIENT_SECRET = ${clientSecret}`);
    console.log(`GDRIVE_REFRESH_TOKEN = ${tokenData.refresh_token}`);
    console.log('========================================================================================\n');
    setTimeout(() => {
      server.close();
      process.exit(0);
    }, 500);
  } catch (err) {
    console.error(err);
    server.close();
    process.exit(1);
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`\nMở trình duyệt để cấp quyền Google Drive:\n${authUrl.toString()}\n`);
  const cmd =
    process.platform === 'darwin'
      ? `open "${authUrl.toString()}"`
      : process.platform === 'win32'
        ? `start "" "${authUrl.toString()}"`
        : `xdg-open "${authUrl.toString()}"`;
  exec(cmd, () => {});
});
}

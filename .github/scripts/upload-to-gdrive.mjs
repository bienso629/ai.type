#!/usr/bin/env node
/**
 * Tự động upload bộ cài đặt AI.Type từ GitHub Actions lên Google Drive Folder
 * và cập nhật update-manifest.json cho tính năng Auto-Update trong app.
 *
 * Hỗ trợ 2 chế độ xác thực (tự động nhận diện theo GitHub Secrets):
 * 1) OAuth2 Refresh Token (khuyên dùng cho Google Drive cá nhân / My Drive):
 *    - GDRIVE_CLIENT_ID
 *    - GDRIVE_CLIENT_SECRET
 *    - GDRIVE_REFRESH_TOKEN
 * 2) Service Account JSON (dùng cho Google Workspace Shared Drive):
 *    - GDRIVE_SERVICE_ACCOUNT_JSON (JSON thô hoặc base64)
 *
 * Biến môi trường tùy chọn:
 * - GDRIVE_FOLDER_ID (mặc định: 1p228LR7CLBpATu2ZuaG4_qHxQpmP_vvr)
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DEFAULT_FOLDER_ID = '1p228LR7CLBpATu2ZuaG4_qHxQpmP_vvr';
const CHUNK_SIZE = 16 * 1024 * 1024; // 16 MB (bội số của 256 KB theo chuẩn Google Drive Resumable Upload)

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq > -1) {
        out[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          out[key] = next;
          i++;
        } else {
          out[key] = 'true';
        }
      }
    }
  }
  return out;
}

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function compareSemver(a, b) {
  const pa = String(a || '').match(/(\d+)\.(\d+)\.(\d+)/);
  const pb = String(b || '').match(/(\d+)\.(\d+)\.(\d+)/);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  for (let i = 1; i <= 3; i++) {
    const diff = parseInt(pa[i], 10) - parseInt(pb[i], 10);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function getAccessToken() {
  const clientId = (process.env.GDRIVE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GDRIVE_CLIENT_SECRET || '').trim();
  const refreshToken = (process.env.GDRIVE_REFRESH_TOKEN || '').trim();

  if (clientId && clientSecret && refreshToken) {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) {
      throw new Error(`Không đổi được OAuth2 access_token: ${JSON.stringify(data)}`);
    }
    console.log('[GDrive] Xác thực thành công bằng OAuth2 Refresh Token.');
    return data.access_token;
  }

  const rawSa = (process.env.GDRIVE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawSa) {
    let saText = rawSa;
    if (!rawSa.startsWith('{')) {
      saText = Buffer.from(rawSa, 'base64').toString('utf8');
    }
    const sa = JSON.parse(saText);
    if (!sa.client_email || !sa.private_key) {
      throw new Error('GDRIVE_SERVICE_ACCOUNT_JSON thiếu client_email hoặc private_key.');
    }
    const now = Math.floor(Date.now() / 1000);
    const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = base64Url(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/drive',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
      })
    );
    const signInput = `${header}.${claim}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signInput);
    const signature = base64Url(signer.sign(sa.private_key));
    const jwt = `${signInput}.${signature}`;

    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    });
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) {
      throw new Error(`Không đổi được Service Account access_token: ${JSON.stringify(data)}`);
    }
    console.log(`[GDrive] Xác thực thành công bằng Service Account (${sa.client_email}).`);
    return data.access_token;
  }

  return null;
}

function guessMimeType(fileName) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'text/yaml';
  if (lower.endsWith('.zip')) return 'application/zip';
  if (lower.endsWith('.exe')) return 'application/vnd.microsoft.portable-executable';
  if (lower.endsWith('.dmg')) return 'application/x-apple-diskimage';
  if (lower.endsWith('.deb')) return 'application/vnd.debian.binary-package';
  if (lower.endsWith('.appx')) return 'application/vns.ms-appx';
  return 'application/octet-stream';
}

async function computeSha512Base64(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (c) => hash.update(c));
    stream.on('end', () => resolve(hash.digest('base64')));
    stream.on('error', reject);
  });
}

async function findExistingFile(token, folderId, fileName) {
  const escaped = fileName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = `'${folderId}' in parents and name = '${escaped}' and trashed = false`;
  const url =
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}` +
    `&fields=files(id,name,size)&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Lỗi tìm tệp "${fileName}" trên Drive: ${JSON.stringify(data)}`);
  }
  return (data.files && data.files[0]) || null;
}

async function ensurePublicReadPermission(token, fileId) {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ role: 'reader', type: 'anyone' }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    console.warn(`[GDrive] Cảnh báo không thể đặt quyền công khai cho ${fileId}: HTTP ${res.status} ${txt}`);
  }
}

async function uploadResumable(token, folderId, filePath, targetName = null) {
  const fileName = targetName || path.basename(filePath);
  const stat = fs.statSync(filePath);
  const totalSize = stat.size;
  const mimeType = guessMimeType(fileName);

  const existing = await findExistingFile(token, folderId, fileName);
  const isUpdate = Boolean(existing && existing.id);

  const initUrl = isUpdate
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existing.id)}?uploadType=resumable&supportsAllDrives=true`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true`;

  const metadata = isUpdate ? { name: fileName } : { name: fileName, parents: [folderId] };

  const initRes = await fetch(initUrl, {
    method: isUpdate ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': mimeType,
      'X-Upload-Content-Length': String(totalSize),
    },
    body: JSON.stringify(metadata),
  });

  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => '');
    throw new Error(`Không khởi tạo được phiên upload cho ${fileName}: HTTP ${initRes.status} ${errText}`);
  }

  const uploadUrl = initRes.headers.get('location');
  if (!uploadUrl) {
    throw new Error(`Thiếu Location header cho phiên upload ${fileName}.`);
  }

  console.log(
    `[GDrive] ${isUpdate ? 'Ghi đè' : 'Tải lên'} "${fileName}" (${(totalSize / 1048576).toFixed(2)} MB)...`
  );

  // Tệp rỗng (hiếm gặp)
  if (totalSize === 0) {
    const emptyRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Length': '0', 'Content-Type': mimeType },
    });
    const uploaded = await emptyRes.json();
    if (!emptyRes.ok) throw new Error(`Upload tệp rỗng thất bại: ${JSON.stringify(uploaded)}`);
    await ensurePublicReadPermission(token, uploaded.id);
    return { id: uploaded.id, name: fileName, size: 0 };
  }

  const fd = fs.openSync(filePath, 'r');
  let offset = 0;
  let uploadedFile = null;

  try {
    while (offset < totalSize) {
      const len = Math.min(CHUNK_SIZE, totalSize - offset);
      const buf = Buffer.allocUnsafe(len);
      fs.readSync(fd, buf, 0, len, offset);
      const end = offset + len - 1;

      let chunkDone = false;
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          const putRes = await fetch(uploadUrl, {
            method: 'PUT',
            headers: {
              'Content-Length': String(len),
              'Content-Type': mimeType,
              'Content-Range': `bytes ${offset}-${end}/${totalSize}`,
            },
            body: buf,
          });

          if (putRes.status === 308) {
            chunkDone = true;
            break;
          }
          if (putRes.status === 200 || putRes.status === 201) {
            uploadedFile = await putRes.json();
            chunkDone = true;
            break;
          }
          const txt = await putRes.text().catch(() => '');
          throw new Error(`HTTP ${putRes.status}: ${txt}`);
        } catch (err) {
          if (attempt === 4) throw err;
          console.warn(`[GDrive] Lỗi chunk ${offset}-${end} (lần ${attempt}/4): ${err.message}. Thử lại sau 3s...`);
          await new Promise((r) => setTimeout(r, 3000 * attempt));
        }
      }

      if (!chunkDone) {
        throw new Error(`Upload bị gián đoạn tại byte ${offset}.`);
      }
      offset += len;
      const pct = Math.min(100, Math.round((offset / totalSize) * 100));
      if (totalSize > CHUNK_SIZE) {
        console.log(`  -> ${fileName}: ${pct}% (${(offset / 1048576).toFixed(1)} / ${(totalSize / 1048576).toFixed(1)} MB)`);
      }
    }
  } finally {
    fs.closeSync(fd);
  }

  if (!uploadedFile || !uploadedFile.id) {
    throw new Error(`Không nhận được metadata tệp sau khi upload ${fileName}.`);
  }

  await ensurePublicReadPermission(token, uploadedFile.id);
  console.log(`[GDrive] Hoàn tất "${fileName}" -> fileId=${uploadedFile.id}`);
  return { id: uploadedFile.id, name: fileName, size: totalSize };
}

async function downloadJsonFile(token, fileId) {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  try {
    return await res.json();
  } catch (_) {
    return null;
  }
}

function classifyPlatformKey(platformArg, fileName) {
  const lower = fileName.toLowerCase();
  if (platformArg === 'win-store' && lower.endsWith('.appx')) return 'win32-store';
  if (platformArg === 'win32' && lower.endsWith('.exe')) return 'win32';
  if (platformArg === 'darwin') {
    if (lower.endsWith('.zip')) {
      return lower.includes('arm64') ? 'darwin-arm64' : 'darwin-x64';
    }
    if (lower.endsWith('.dmg')) {
      return lower.includes('arm64') ? 'darwin-arm64-dmg' : 'darwin-x64-dmg';
    }
  }
  if (platformArg === 'linux') {
    if (lower.endsWith('.appimage')) return 'linux-appimage';
    if (lower.endsWith('.deb')) return 'linux-deb';
  }
  return null;
}

async function updateRemoteManifest(token, folderId, appVersion, platformEntries) {
  if (!platformEntries || Object.keys(platformEntries).length === 0) return;

  // Chờ ngẫu nhiên nhẹ + đọc-gộp-ghi để tránh ghi đè lẫn nhau khi nhiều workflow xong gần nhau
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const existing = await findExistingFile(token, folderId, 'update-manifest.json');
      let manifest = {
        version: appVersion,
        updatedAt: new Date().toISOString(),
        folderId,
        platforms: {},
      };
      if (existing && existing.id) {
        const current = await downloadJsonFile(token, existing.id);
        if (current && typeof current === 'object') {
          manifest = {
            ...current,
            platforms: { ...(current.platforms || {}) },
          };
        }
      }

      for (const [k, info] of Object.entries(platformEntries)) {
        manifest.platforms[k] = info;
      }

      // Phiên bản tổng quát là phiên bản cao nhất đang có trong manifest
      let highest = appVersion;
      for (const p of Object.values(manifest.platforms)) {
        if (p && p.version && compareSemver(p.version, highest) > 0) {
          highest = p.version;
        }
      }
      manifest.version = highest;
      manifest.updatedAt = new Date().toISOString();
      manifest.folderId = folderId;

      const tmpPath = path.resolve(process.cwd(), `.tmp-update-manifest-${Date.now()}.json`);
      fs.writeFileSync(tmpPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
      try {
        await uploadResumable(token, folderId, tmpPath, 'update-manifest.json');
      } finally {
        try {
          fs.unlinkSync(tmpPath);
        } catch (_) {}
      }
      console.log(`[GDrive] Đã cập nhật update-manifest.json (version=${manifest.version}).`);
      return;
    } catch (err) {
      if (attempt === 3) {
        console.warn(`[GDrive] Không thể cập nhật update-manifest.json: ${err.message}`);
        return;
      }
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

function collectFilesFromDir(dirPath, filters) {
  if (!fs.existsSync(dirPath)) return [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    const lower = name.toLowerCase();
    if (lower.endsWith('.blockmap')) continue;
    const matched = filters.some((f) => {
      const fl = f.trim().toLowerCase();
      if (!fl) return false;
      if (fl.startsWith('.')) return lower.endsWith(fl);
      return lower === fl;
    });
    if (matched) {
      results.push(path.join(dirPath, name));
    }
  }
  return results;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const folderId = (args['folder-id'] || process.env.GDRIVE_FOLDER_ID || DEFAULT_FOLDER_ID).trim();
  const platformArg = (args.platform || '').trim();
  const dirArg = path.resolve(args.dir || 'electron/dist');
  const filterArg = (args.files || '').split(',').map((s) => s.trim()).filter(Boolean);

  let appVersion = (args.version || '').trim();
  if (!appVersion) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.resolve('electron/package.json'), 'utf8'));
      appVersion = pkg.version || '0.0.0';
    } catch (_) {
      appVersion = '0.0.0';
    }
  }

  const token = await getAccessToken();
  if (!token) {
    console.log(
      '::warning::Chưa cấu hình Google Drive Secrets (GDRIVE_CLIENT_ID + GDRIVE_CLIENT_SECRET + GDRIVE_REFRESH_TOKEN hoặc GDRIVE_SERVICE_ACCOUNT_JSON). Bỏ qua bước tự động đẩy lên Google Drive.'
    );
    return;
  }

  const filesToUpload = collectFilesFromDir(dirArg, filterArg);
  if (filesToUpload.length === 0) {
    console.log(`::warning::Không tìm thấy tệp nào khớp [${filterArg.join(', ')}] trong ${dirArg}.`);
    return;
  }

  console.log(`[GDrive] Chuẩn bị đẩy ${filesToUpload.length} tệp (v${appVersion}, platform=${platformArg}) lên thư mục ${folderId}`);

  const manifestUpdates = {};
  for (const filePath of filesToUpload) {
    const uploaded = await uploadResumable(token, folderId, filePath);
    const pKey = classifyPlatformKey(platformArg, uploaded.name);
    if (pKey) {
      const sha512 = await computeSha512Base64(filePath);
      manifestUpdates[pKey] = {
        version: appVersion,
        fileName: uploaded.name,
        fileId: uploaded.id,
        size: uploaded.size,
        sha512,
        updatedAt: new Date().toISOString(),
      };
    }
  }

  await updateRemoteManifest(token, folderId, appVersion, manifestUpdates);
  console.log('[GDrive] Đồng bộ lên Google Drive thành công!');
}

main().catch((err) => {
  console.error('[GDrive] Lỗi đồng bộ lên Google Drive:', err);
  process.exit(1);
});

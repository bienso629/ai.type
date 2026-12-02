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
 * - GDRIVE_KEEP_VERSIONS (mặc định: 1 — chỉ giữ N phiên bản mới nhất cho mỗi nền tảng/định dạng, xóa vĩnh viễn bản cũ để tiết kiệm dung lượng)
 *
 * Tham số CLI tùy chọn:
 * - --keep=N       : Số phiên bản mới nhất giữ lại cho mỗi định dạng (mặc định: 1, tối thiểu 1)
 * - --no-prune     : Không tự động xóa phiên bản cũ sau khi upload
 * - --prune-only   : Chỉ dọn dẹp các phiên bản cũ trên Google Drive (không upload tệp mới)
 * - --dry-run      : Chạy thử chế độ dọn dẹp (chỉ in danh sách tệp sẽ xóa, không xóa thật)
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const DEFAULT_FOLDER_ID = '1p228LR7CLBpATu2ZuaG4_qHxQpmP_vvr';
const DEFAULT_KEEP_VERSIONS = 1;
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

function classifyPlatformKeyFromFileName(fileName) {
  const lower = String(fileName || '').toLowerCase();
  if (!lower || lower.endsWith('.blockmap') || lower.endsWith('.yml') || lower.endsWith('.yaml') || lower.endsWith('.json')) {
    return null;
  }
  if (lower.endsWith('.appx')) return 'win32-store';
  if (lower.endsWith('.exe')) return 'win32';
  if (lower.endsWith('.zip')) return lower.includes('arm64') ? 'darwin-arm64' : 'darwin-x64';
  if (lower.endsWith('.dmg')) return lower.includes('arm64') ? 'darwin-arm64-dmg' : 'darwin-x64-dmg';
  if (lower.endsWith('.appimage')) return 'linux-appimage';
  if (lower.endsWith('.deb')) return 'linux-deb';
  return null;
}

export function reconcileManifestWithFolderFiles(
  currentManifest,
  liveFiles,
  platformEntries,
  appVersion,
  folderId
) {
  const hasLiveSnapshot = Array.isArray(liveFiles);
  const liveById = new Map();
  if (hasLiveSnapshot) {
    for (const f of liveFiles) {
      if (!f || !f.id || !f.name) continue;
      if (f.mimeType === 'application/vnd.google-apps.folder') continue;
      liveById.set(f.id, f);
    }
  }

  const nextPlatforms = {};
  const existingPlatforms =
    currentManifest && currentManifest.platforms && typeof currentManifest.platforms === 'object'
      ? currentManifest.platforms
      : {};

  // 1. Giữ lại các nền tảng đang có trong manifest cũ CHỈ KHI tệp vẫn còn tồn tại trên Google Drive
  for (const [k, entry] of Object.entries(existingPlatforms)) {
    if (!entry || !entry.fileId) continue;
    if (hasLiveSnapshot && !liveById.has(entry.fileId)) continue;
    nextPlatforms[k] = entry;
  }

  // 2. Gộp các tệp vừa upload ở workflow hiện tại (không hạ cấp nếu nền tảng đó đã có bản mới hơn còn sống trên Drive)
  for (const [k, info] of Object.entries(platformEntries || {})) {
    if (!info || !info.fileId) continue;
    const prev = nextPlatforms[k];
    if (prev && prev.version && info.version && compareSemver(prev.version, info.version) > 0) {
      continue;
    }
    nextPlatforms[k] = info;
  }

  // 3. Đối chiếu trực tiếp với danh sách tệp thực tế trên Drive để tránh mất cập nhật khi nhiều workflow chạy song song
  if (hasLiveSnapshot) {
    for (const f of liveById.values()) {
      const pKey = classifyPlatformKeyFromFileName(f.name);
      if (!pKey) continue;
      const ver = extractSemver(f.name);
      if (!ver) continue;
      const cur = nextPlatforms[pKey];
      if (cur && cur.fileId === f.id) continue;
      const curVer = cur && cur.version ? cur.version : '0.0.0';
      const cmp = compareSemver(ver, curVer);
      if (!cur || cmp > 0) {
        nextPlatforms[pKey] = {
          version: ver,
          fileName: f.name,
          fileId: f.id,
          size: Number(f.size || 0),
          sha512: null,
          updatedAt: f.modifiedTime || new Date().toISOString(),
        };
      }
    }
  }

  let highest = appVersion || '0.0.0';
  for (const p of Object.values(nextPlatforms)) {
    if (p && p.version && compareSemver(p.version, highest) > 0) {
      highest = p.version;
    }
  }

  return {
    ...(currentManifest && typeof currentManifest === 'object' ? currentManifest : {}),
    version: highest,
    updatedAt: new Date().toISOString(),
    folderId,
    platforms: nextPlatforms,
  };
}

async function updateRemoteManifest(token, folderId, appVersion, platformEntries) {
  if (!platformEntries || Object.keys(platformEntries).length === 0) return;

  // Đọc-đối chiếu thực tế trên Drive-gộp-ghi để tránh ghi đè fileId đã bị prune khi nhiều workflow xong gần nhau
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const existing = await findExistingFile(token, folderId, 'update-manifest.json');
      let current = null;
      if (existing && existing.id) {
        current = await downloadJsonFile(token, existing.id);
      }

      let liveFiles = null;
      try {
        liveFiles = await listFolderFiles(token, folderId);
      } catch (_) {
        liveFiles = null;
      }

      const manifest = reconcileManifestWithFolderFiles(
        current,
        liveFiles,
        platformEntries,
        appVersion,
        folderId
      );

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

function extractSemver(fileName) {
  const m = String(fileName || '').match(/(\d+\.\d+\.\d+)/);
  return m ? m[1] : null;
}

function classifyArtifactSlot(fileName) {
  const lower = String(fileName || '').toLowerCase();
  if (!lower) return null;

  // Bỏ qua các tệp metadata auto-update
  if (
    lower === 'update-manifest.json' ||
    lower === 'latest.yml' ||
    lower === 'latest-mac.yml' ||
    lower === 'latest-linux.yml'
  ) {
    return null;
  }

  const isBlockmap = lower.endsWith('.blockmap');
  const base = isBlockmap ? lower.slice(0, -'.blockmap'.length) : lower;
  const suffix = isBlockmap ? '-blockmap' : '';

  if (base.endsWith('.appx')) return `win32-store-appx${suffix}`;
  if (base.endsWith('.exe')) return `win32-exe${suffix}`;
  if (base.endsWith('.zip')) {
    return `${base.includes('arm64') ? 'darwin-arm64-zip' : 'darwin-x64-zip'}${suffix}`;
  }
  if (base.endsWith('.dmg')) {
    return `${base.includes('arm64') ? 'darwin-arm64-dmg' : 'darwin-x64-dmg'}${suffix}`;
  }
  if (base.endsWith('.appimage')) return `linux-appimage${suffix}`;
  if (base.endsWith('.deb')) return `linux-deb${suffix}`;
  return null;
}

async function listFolderFiles(token, folderId) {
  const allFiles = [];
  let pageToken = '';
  const q = `'${folderId}' in parents and trashed = false`;

  do {
    const url =
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}` +
      `&fields=nextPageToken,files(id,name,size,modifiedTime,mimeType)` +
      `&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(`Lỗi liệt kê tệp trong thư mục Drive ${folderId}: ${JSON.stringify(data)}`);
    }
    if (Array.isArray(data.files)) {
      allFiles.push(...data.files);
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return allFiles;
}

async function deleteFilePermanently(token, fileId, fileName) {
  const delUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`;
  const res = await fetch(delUrl, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.ok || res.status === 204 || res.status === 404) {
    return 'deleted';
  }

  // Fallback sang chuyển vào thùng rác nếu Shared Drive không cho phép xóa vĩnh viễn
  if (res.status === 403) {
    const trashUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`;
    const trashRes = await fetch(trashUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ trashed: true }),
    });
    if (trashRes.ok) {
      return 'trashed';
    }
  }

  const txt = await res.text().catch(() => '');
  throw new Error(`Không xóa được tệp "${fileName}" (${fileId}): HTTP ${res.status} ${txt}`);
}

export function planPruneOperations(files, options = {}) {
  const keepVersions = Math.max(1, Number.parseInt(String(options.keepVersions ?? DEFAULT_KEEP_VERSIONS), 10) || DEFAULT_KEEP_VERSIONS);
  const allowedSlots = options.allowedSlots ? new Set(options.allowedSlots) : null;
  const protectedFileIds = new Set(options.protectedFileIds || []);

  const bySlot = new Map();
  for (const f of files || []) {
    if (!f || !f.id || !f.name) continue;
    if (f.mimeType === 'application/vnd.google-apps.folder') continue;
    const slot = classifyArtifactSlot(f.name);
    if (!slot) continue;
    if (allowedSlots && !allowedSlots.has(slot)) continue;
    const version = extractSemver(f.name);
    if (!version) continue;
    if (!bySlot.has(slot)) bySlot.set(slot, []);
    bySlot.get(slot).push({
      ...f,
      slot,
      version,
      sizeNum: Number(f.size || 0),
      mtimeMs: Date.parse(f.modifiedTime || '') || 0,
    });
  }

  const toKeep = [];
  const toDelete = [];

  for (const [slot, items] of bySlot.entries()) {
    items.sort((a, b) => {
      const sem = compareSemver(b.version, a.version);
      if (sem !== 0) return sem;
      // Ưu tiên giữ bản đang được bảo vệ trong manifest/vừa upload
      const aProt = protectedFileIds.has(a.id) ? 1 : 0;
      const bProt = protectedFileIds.has(b.id) ? 1 : 0;
      if (aProt !== bProt) return bProt - aProt;
      return b.mtimeMs - a.mtimeMs;
    });

    const keptVersionSet = new Set();
    const seenKeptVersions = new Set();

    for (const item of items) {
      const isProtected = protectedFileIds.has(item.id);
      if (!keptVersionSet.has(item.version) && keptVersionSet.size < keepVersions) {
        keptVersionSet.add(item.version);
      }

      if (isProtected) {
        keptVersionSet.add(item.version);
        seenKeptVersions.add(item.version);
        toKeep.push(item);
        continue;
      }

      if (keptVersionSet.has(item.version) && !seenKeptVersions.has(item.version)) {
        // Giữ 1 tệp mới nhất cho mỗi (slot, version); nếu có bản trùng tên cũ hơn thì xóa
        seenKeptVersions.add(item.version);
        toKeep.push(item);
      } else {
        toDelete.push(item);
      }
    }
  }

  return { keepVersions, toKeep, toDelete };
}

async function pruneOldVersions(token, folderId, options = {}) {
  const { keepVersions = DEFAULT_KEEP_VERSIONS, allowedSlots = null, protectedFileIds = [], dryRun = false } = options;
  const allFiles = await listFolderFiles(token, folderId);

  const effectiveProtected = new Set(protectedFileIds);
  const manifestFile = allFiles.find((f) => String(f.name || '').toLowerCase() === 'update-manifest.json');
  if (manifestFile && manifestFile.id) {
    effectiveProtected.add(manifestFile.id);
    const manifest = await downloadJsonFile(token, manifestFile.id);
    if (manifest && manifest.platforms && typeof manifest.platforms === 'object') {
      for (const entry of Object.values(manifest.platforms)) {
        if (entry && entry.fileId) {
          effectiveProtected.add(entry.fileId);
        }
      }
    }
  }

  const plan = planPruneOperations(allFiles, {
    keepVersions,
    allowedSlots,
    protectedFileIds: effectiveProtected,
  });

  if (plan.toDelete.length === 0) {
    console.log(
      `[GDrive] Không có phiên bản cũ nào cần xóa (đang giữ tối đa ${plan.keepVersions} bản mới nhất/định dạng).`
    );
    return { deletedCount: 0, freedBytes: 0 };
  }

  let deletedCount = 0;
  let freedBytes = 0;
  const totalMb = (plan.toDelete.reduce((sum, f) => sum + f.sizeNum, 0) / 1048576).toFixed(2);
  console.log(
    `[GDrive] ${dryRun ? '[DRY-RUN] Dự kiến xóa' : 'Đang xóa'} ${plan.toDelete.length} tệp phiên bản cũ (~${totalMb} MB), giữ lại ${plan.toKeep.length} tệp mới nhất (keep=${plan.keepVersions})...`
  );

  for (const item of plan.toDelete) {
    const mb = (item.sizeNum / 1048576).toFixed(2);
    if (dryRun) {
      console.log(`  [DRY-RUN] Xóa [${item.slot} v${item.version}] "${item.name}" (${mb} MB, id=${item.id})`);
      continue;
    }
    try {
      const action = await deleteFilePermanently(token, item.id, item.name);
      deletedCount++;
      freedBytes += item.sizeNum;
      console.log(`  -> Đã ${action === 'trashed' ? 'chuyển thùng rác' : 'xóa vĩnh viễn'} [${item.slot} v${item.version}] "${item.name}" (${mb} MB)`);
    } catch (err) {
      console.warn(`  -> Cảnh báo bỏ qua "${item.name}": ${err.message}`);
    }
  }

  if (!dryRun) {
    console.log(
      `[GDrive] Dọn dẹp hoàn tất: đã xóa ${deletedCount}/${plan.toDelete.length} tệp cũ, giải phóng ~${(freedBytes / 1048576).toFixed(2)} MB.`
    );
  }
  return { deletedCount, freedBytes };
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
  const pruneOnly = args['prune-only'] === 'true';
  const noPrune = args['no-prune'] === 'true';
  const dryRun = args['dry-run'] === 'true';
  const keepVersions = Math.max(
    1,
    Number.parseInt(String(args.keep || process.env.GDRIVE_KEEP_VERSIONS || DEFAULT_KEEP_VERSIONS), 10) ||
      DEFAULT_KEEP_VERSIONS
  );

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
      '::warning::Chưa cấu hình Google Drive Secrets (GDRIVE_CLIENT_ID + GDRIVE_CLIENT_SECRET + GDRIVE_REFRESH_TOKEN hoặc GDRIVE_SERVICE_ACCOUNT_JSON). Bỏ qua bước thao tác Google Drive.'
    );
    return;
  }

  if (pruneOnly) {
    console.log(
      `[GDrive] Chạy dọn dẹp phiên bản cũ trên thư mục ${folderId} (keep=${keepVersions}, dryRun=${dryRun})`
    );
    await pruneOldVersions(token, folderId, {
      keepVersions,
      allowedSlots: null,
      protectedFileIds: [],
      dryRun,
    });
    return;
  }

  const filesToUpload = collectFilesFromDir(dirArg, filterArg);
  if (filesToUpload.length === 0) {
    console.log(`::warning::Không tìm thấy tệp nào khớp [${filterArg.join(', ')}] trong ${dirArg}.`);
    return;
  }

  console.log(`[GDrive] Chuẩn bị đẩy ${filesToUpload.length} tệp (v${appVersion}, platform=${platformArg}) lên thư mục ${folderId}`);

  const manifestUpdates = {};
  const uploadedIds = [];
  const uploadedSlots = new Set();

  for (const filePath of filesToUpload) {
    const uploaded = await uploadResumable(token, folderId, filePath);
    uploadedIds.push(uploaded.id);
    const slot = classifyArtifactSlot(uploaded.name);
    if (slot) {
      uploadedSlots.add(slot);
    }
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

  if (!noPrune && uploadedSlots.size > 0) {
    try {
      await pruneOldVersions(token, folderId, {
        keepVersions,
        allowedSlots: uploadedSlots,
        protectedFileIds: uploadedIds,
        dryRun,
      });
    } catch (pruneErr) {
      console.warn(`[GDrive] Cảnh báo lỗi khi dọn phiên bản cũ (upload vẫn thành công): ${pruneErr.message}`);
    }
  }

  console.log('[GDrive] Đồng bộ lên Google Drive thành công!');
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  main().catch((err) => {
    console.error('[GDrive] Lỗi đồng bộ lên Google Drive:', err);
    process.exit(1);
  });
}

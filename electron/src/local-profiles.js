// electron/src/local-profiles.js
// Profile 3D Data Store — Electron IPC + JSON files
//
// Cấu trúc thư mục:
// ~/Documents/ai.type/data/profiles/{username}/
//   ├── profile.json          ← thông tin cơ bản
//   ├── character.json        ← nhân vật (GLB, scale, vị trí)
//   ├── clothing.json         ← quần áo / phụ kiện (array)
//   ├── animations.json       ← danh sách animation clips (array)
//   ├── room.json             ← cài đặt phòng (đèn, màu, theme)
//   ├── props.json            ← đối tượng trong phòng (array)
//   ├── inventory.json        ← danh sách item user sở hữu
//   └── assets/              ← file GLB, PNG, ...
//         ├── {username}.glb  ← character GLB
//         ├── anims/          ← animation GLBs
//         ├── clothing/       ← clothing GLBs
//         └── props/          ← prop GLBs

const { ipcMain, app } = require('electron');
const fs   = require('fs');
const path = require('path');
const { sanitizeGlbBuffer, ensureGlbFileSanitized } = require('./glb-sanitizer');
const { readVaultText } = require('./vault-loader');

/**
 * Resolve cách thực thi kịch bản Python nội bộ:
 * - Bản đóng gói: giải mã trực tiếp trong RAM từ dist/vault.bin và nạp qua stdin (`python -`),
 *   không để tệp .py văn bản thuần trên đĩa.
 * - Môi trường dev: ưu tiên tệp nguồn local electron/scripts/<fileName>.
 */
function resolveScriptSource(fileName, vaultKey) {
    if (!app.isPackaged) {
        const devCandidates = [
            path.join(__dirname, '..', 'scripts', fileName),
            path.join(process.cwd(), 'electron', 'scripts', fileName),
        ];
        const devPath = devCandidates.find((p) => p && fs.existsSync(p));
        if (devPath) return { mode: 'file', scriptPath: devPath };
    }

    if (vaultKey) {
        const vaultCode = readVaultText(vaultKey);
        if (vaultCode) return { mode: 'stdin', code: vaultCode };
    }

    const fallbackCandidates = [
        path.join(__dirname, '..', 'scripts', fileName),
        path.join(process.resourcesPath || '', 'scripts', fileName),
        path.join(process.cwd(), 'electron', 'scripts', fileName),
    ];
    const fallbackPath = fallbackCandidates.find((p) => p && fs.existsSync(p));
    if (fallbackPath) return { mode: 'file', scriptPath: fallbackPath };

    return null;
}

function resolveMocapScriptSource() {
    return resolveScriptSource('video_mocap_3d.py', '__internal__/video_mocap_3d.py');
}

function resolveProp3dScriptSource() {
    return resolveScriptSource('generate_prop_3d.py', '__internal__/generate_prop_3d.py');
}

function resolveAi3dLibsDir() {
    const candidates = [
        path.join(__dirname, '..', 'scripts', 'ai3d_libs'),
        path.join(process.resourcesPath || '', 'scripts', 'ai3d_libs'),
        path.join(process.cwd(), 'electron', 'scripts', 'ai3d_libs'),
    ];
    return candidates.find((p) => p && !isInsideAsarArchive(p) && fs.existsSync(p)) || '';
}

/** Kiểm tra đường dẫn có nằm bên trong kho lưu trữ đóng gói .asar (chỉ đọc, không thể tạo thư mục/chạy venv) hay không */
function isInsideAsarArchive(targetPath) {
    if (!targetPath || typeof targetPath !== 'string') return false;
    return /(?:^|[\\/])[^\\/]+\.asar(?:$|[\\/])/i.test(targetPath);
}

/**
 * Tìm chính xác Python venv (ưu tiên CUDA tương thích GTX/RTX) và tệp mô hình 3D SMPL
 * hoạt động ổn định cả ở môi trường Dev lẫn bản đóng gói app.asar (/opt/AI.Type, Windows, macOS).
 * Tuyệt đối không bao giờ trả về đường dẫn ghi/tải mô hình nằm bên trong app.asar!
 */
function resolveMocapRuntime() {
    const os = require('os');
    const MODEL_FILE = 'nlf_l_multi_0.3.2.torchscript';
    const baseDirs = [];
    const seen = new Set();
    const pushBase = (dir) => {
        if (!dir || typeof dir !== 'string') return;
        const normalized = path.resolve(dir);
        if (isInsideAsarArchive(normalized) || seen.has(normalized)) return;
        seen.add(normalized);
        baseDirs.push(normalized);
    };

    if (!app.isPackaged) {
        pushBase(path.join(__dirname, '..', 'mocap-env'));
        pushBase(path.join(process.cwd(), 'electron', 'mocap-env'));
        pushBase(path.join(process.cwd(), 'mocap-env'));
    }

    if (process.resourcesPath) {
        pushBase(path.join(process.resourcesPath, 'mocap-env'));
    }

    let docsAiTypeDir = '';
    try {
        docsAiTypeDir = path.join(app.getPath('documents'), 'ai.type');
        pushBase(path.join(docsAiTypeDir, 'mocap-env'));
    } catch (_) {}

    let userDataDir = '';
    try {
        userDataDir = app.getPath('userData');
        pushBase(path.join(userDataDir, 'mocap-env'));
    } catch (_) {}

    // Nếu máy người dùng đã từng cài môi trường mocap-env trong thư mục dự án (ghi nhận bởi last_directory.txt),
    // tái sử dụng luôn .venv CUDA và tệp mô hình 493MB đã có thay vì rơi về python3 hệ thống hoặc tải lại.
    const hintFiles = [];
    if (docsAiTypeDir) hintFiles.push(path.join(docsAiTypeDir, 'last_directory.txt'));
    if (userDataDir) hintFiles.push(path.join(userDataDir, 'last_directory.txt'));
    for (const hf of hintFiles) {
        try {
            if (!fs.existsSync(hf)) continue;
            const rawDir = String(fs.readFileSync(hf, 'utf8') || '').trim();
            if (!rawDir || !fs.existsSync(rawDir)) continue;
            pushBase(path.join(rawDir, 'electron', 'mocap-env'));
            pushBase(path.join(rawDir, 'mocap-env'));
            pushBase(path.join(rawDir, '..', 'electron', 'mocap-env'));
        } catch (_) {}
    }

    const pyCandidates = [];
    if (process.env.AITYPE_MOCAP_PYTHON && !isInsideAsarArchive(process.env.AITYPE_MOCAP_PYTHON)) {
        pyCandidates.push(process.env.AITYPE_MOCAP_PYTHON);
    }
    for (const base of baseDirs) {
        if (process.platform === 'win32') {
            pyCandidates.push(path.join(base, '.venv', 'Scripts', 'python.exe'));
            pyCandidates.push(path.join(base, 'venv', 'Scripts', 'python.exe'));
        } else {
            pyCandidates.push(path.join(base, '.venv', 'bin', 'python'));
            pyCandidates.push(path.join(base, '.venv', 'bin', 'python3'));
            pyCandidates.push(path.join(base, 'venv', 'bin', 'python'));
        }
    }
    const fallbackPy = process.platform === 'win32' ? 'python' : 'python3';
    const pythonBin = pyCandidates.find((p) => p && !isInsideAsarArchive(p) && fs.existsSync(p)) || fallbackPy;

    const modelCandidates = [];
    if (process.env.AITYPE_MOCAP_MODEL && !isInsideAsarArchive(process.env.AITYPE_MOCAP_MODEL)) {
        modelCandidates.push(process.env.AITYPE_MOCAP_MODEL);
    }
    for (const base of baseDirs) {
        modelCandidates.push(path.join(base, 'models', MODEL_FILE));
    }
    if (userDataDir && !isInsideAsarArchive(userDataDir)) {
        modelCandidates.push(path.join(userDataDir, 'mocap-models', MODEL_FILE));
    }

    const isValidModelFile = (p) => {
        try {
            return Boolean(p && !isInsideAsarArchive(p) && fs.existsSync(p) && fs.statSync(p).size > 100_000_000);
        } catch (_) {
            return false;
        }
    };

    let modelPath = modelCandidates.find(isValidModelFile) || '';
    if (!modelPath) {
        // Đường dẫn ghi mặc định khi cần tự tải mô hình lần đầu: luôn nằm ngoài app.asar và có quyền ghi
        const writableDirs = [
            docsAiTypeDir ? path.join(docsAiTypeDir, 'mocap-env', 'models') : '',
            userDataDir ? path.join(userDataDir, 'mocap-models') : '',
            path.join(os.tmpdir(), 'aitype-mocap-models')
        ].filter((d) => d && !isInsideAsarArchive(d));

        let chosenDir = writableDirs[writableDirs.length - 1];
        for (const wd of writableDirs) {
            try {
                fs.mkdirSync(wd, { recursive: true });
                chosenDir = wd;
                break;
            } catch (_) {}
        }
        modelPath = path.join(chosenDir, MODEL_FILE);
    }

    return { pythonBin, modelPath };
}

function extractMocapErrorSummary(stderrBuf, stdoutTail = '') {
    const combined = `${stdoutTail || ''}\n${stderrBuf || ''}`;
    const lines = combined.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i];
        const jsonIdx = line.indexOf('{"type":');
        if (jsonIdx >= 0) {
            try {
                const parsed = JSON.parse(line.slice(jsonIdx));
                if (parsed && parsed.type === 'error' && parsed.error) {
                    return String(parsed.error).trim();
                }
            } catch (_) {}
        }
    }
    return String(stderrBuf || stdoutTail || '').trim().slice(-600);
}

// ── Path Helpers ──────────────────────────────────────────────────────────────

function getProfilesRoot() {
    return path.join(app.getPath('documents'), 'ai.type', 'data', 'profiles');
}

function getProfileDir(username) {
    const safe = (username || 'default').replace(/[^a-zA-Z0-9_\-\.]/g, '_');
    const dir  = path.join(getProfilesRoot(), safe);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return dir;
}

function getAssetsDir(username, sub = '') {
    const dir = sub
        ? path.join(getProfileDir(username), 'assets', sub)
        : path.join(getProfileDir(username), 'assets');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return dir;
}

// Đọc JSON file, trả về defaultValue nếu chưa có
function readJson(filePath, defaultValue = null) {
    if (!fs.existsSync(filePath)) return defaultValue;
    try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); }
    catch { return defaultValue; }
}

// Ghi JSON file
function writeJson(filePath, data) {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

// ── Default Data ───────────────────────────────────────────────────────────────

const DEFAULT_CHARACTER = {
    id: 'char_main',
    name: null,                  // hiển thị tên, null = dùng username
    glbPath: null,               // đường dẫn tuyệt đối trên đĩa
    position: { x: 0, y: 0, z: 0 },
    scale: 1.0,
    facingAngle: 0,
    activeAnimationName: null,   // tên animation đang phát (null = đứng im)
    createdAt: null,
    updatedAt: null
};

const DEFAULT_ROOM = {
    id: 'room_306',
    theme: 'default',
    lightsOn: true,
    ambientColor: '#ffffff',
    cameraPreset: 'DESK_VIEW',
    backgroundUrl: null,
    updatedAt: null
};

// Scene PlayCanvas mặc định trống: người dùng tự thêm đối tượng của họ.
const DEFAULT_PROPS = [];

// ── IPC Handlers ───────────────────────────────────────────────────────────────

function registerProfileHandlers(binaries = null) {

    // ─────────────────────────────────────────────────────────────
    // PROFILE (thông tin cơ bản)
    // ─────────────────────────────────────────────────────────────

    /** Lấy toàn bộ profile (gộp tất cả json files) */
    ipcMain.handle('profile:get', async (_event, { username } = {}) => {
        try {
            const dir = getProfileDir(username);
            const now = new Date().toISOString();

            // Đọc / tạo profile.json
            const profilePath = path.join(dir, 'profile.json');
            let profile = readJson(profilePath);
            if (!profile) {
                profile = { id: `profile_${username || 'admin'}`, username, createdAt: now, updatedAt: now };
                writeJson(profilePath, profile);
            }

            // Đọc tất cả sub-files, tạo default nếu chưa có
            const charPath  = path.join(dir, 'character.json');
            const roomPath  = path.join(dir, 'room.json');
            const clothPath = path.join(dir, 'clothing.json');
            const animPath  = path.join(dir, 'animations.json');
            const propPath  = path.join(dir, 'props.json');
            const invPath   = path.join(dir, 'inventory.json');

            if (!fs.existsSync(charPath))  writeJson(charPath,  { ...DEFAULT_CHARACTER, createdAt: now, updatedAt: now });
            if (!fs.existsSync(roomPath))  writeJson(roomPath,  { ...DEFAULT_ROOM, updatedAt: now });
            if (!fs.existsSync(clothPath)) writeJson(clothPath, []);
            if (!fs.existsSync(animPath))  writeJson(animPath,  []);
            if (!fs.existsSync(propPath))  writeJson(propPath,  DEFAULT_PROPS);
            if (!fs.existsSync(invPath))   writeJson(invPath,   { items: [] });

            return {
                success: true,
                data: {
                    ...profile,
                    character:   readJson(charPath,  DEFAULT_CHARACTER),
                    room:        readJson(roomPath,   DEFAULT_ROOM),
                    clothing:    readJson(clothPath,  []),
                    animations:  readJson(animPath,   []),
                    props:       readJson(propPath,   []),
                    inventory:   readJson(invPath,    { items: [] }),
                }
            };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    // ─────────────────────────────────────────────────────────────
    // CHARACTER
    // ─────────────────────────────────────────────────────────────

    /** Lưu thông tin character (không bao gồm file GLB) */
    ipcMain.handle('character:save', async (_event, { username, character } = {}) => {
        try {
            const filePath = path.join(getProfileDir(username), 'character.json');
            const existing = readJson(filePath, { ...DEFAULT_CHARACTER });
            const updated  = { ...existing, ...character, updatedAt: new Date().toISOString() };
            writeJson(filePath, updated);
            return { success: true, data: updated };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    /** Upload GLB file cho character, lưu vào assets/{username}.glb */
    ipcMain.handle('character:upload-glb', async (_event, { username, buffer } = {}) => {
        try {
            const safe    = (username || 'default').replace(/[^a-zA-Z0-9_\-\.]/g, '_');
            const assetsDir = getAssetsDir(username);
            const glbPath = path.join(assetsDir, `${safe}.glb`);
            const cleanBuf = sanitizeGlbBuffer(Buffer.from(buffer));
            fs.writeFileSync(glbPath, cleanBuf);

            // Cập nhật character.json
            const charPath = path.join(getProfileDir(username), 'character.json');
            const existing = readJson(charPath, { ...DEFAULT_CHARACTER });
            const updated  = { ...existing, glbPath, updatedAt: new Date().toISOString() };
            if (!updated.createdAt) updated.createdAt = updated.updatedAt;
            writeJson(charPath, updated);

            return { success: true, glbPath };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    /** Đọc GLB file thành ArrayBuffer */
    ipcMain.handle('asset:read-glb', async (_event, { filePath } = {}) => {
        try {
            if (!filePath || !fs.existsSync(filePath))
                return { success: false, error: 'File không tồn tại: ' + filePath };
            const buffer = ensureGlbFileSanitized(filePath);
            const exactAb = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
            return { success: true, buffer: exactAb };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    // ─────────────────────────────────────────────────────────────
    // ANIMATIONS
    // ─────────────────────────────────────────────────────────────

    /** Lấy danh sách animations */
    ipcMain.handle('animations:list', async (_event, { username } = {}) => {
        try {
            const filePath = path.join(getProfileDir(username), 'animations.json');
            return { success: true, data: readJson(filePath, []) };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    /** Upload 1 animation clip GLB */
    ipcMain.handle('animations:upload', async (_event, { username, name, buffer } = {}) => {
        try {
            const animDir = getAssetsDir(username, 'anims');
            const safe    = name.replace(/[^a-zA-Z0-9_\-\.]/g, '_');
            const glbPath = path.join(animDir, `${safe}.glb`);
            fs.writeFileSync(glbPath, Buffer.from(buffer));

            // Thêm vào animations.json
            const animListPath = path.join(getProfileDir(username), 'animations.json');
            const list = readJson(animListPath, []);
            const idx  = list.findIndex(a => a.name === name);
            const isWalk = /walk|run|move|chay|di/i.test(name);
            const entry = {
                id: safe,
                name,
                glbPath,
                isMovement: isWalk,
                speed: isWalk ? 11.0 : 0.0,
                uploadedAt: new Date().toISOString()
            };
            if (idx >= 0) list[idx] = { ...list[idx], ...entry }; else list.push(entry);
            writeJson(animListPath, list);

            return { success: true, data: entry };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    /** Xoá animation (hỗ trợ khớp theo id, name và cả tên clip nhúng trong GLB để tránh clip sống lại sau F5) */
    ipcMain.handle('animations:delete', async (_event, { username, id, name } = {}) => {
        const readEmbeddedClipName = (filePath) => {
            try {
                if (!filePath || !fs.existsSync(filePath)) return null;
                const fd = fs.openSync(filePath, 'r');
                try {
                    const hdr = Buffer.alloc(20);
                    const nRead = fs.readSync(fd, hdr, 0, 20, 0);
                    if (nRead < 20) return null;
                    if (hdr.readUInt32LE(0) !== 0x46546c67) return null; // 'glTF'
                    const jsonLen = hdr.readUInt32LE(12);
                    const jsonType = hdr.readUInt32LE(16);
                    if (jsonType !== 0x4e4f534a || jsonLen <= 0 || jsonLen > 50 * 1024 * 1024) return null;
                    const jsonBuf = Buffer.alloc(jsonLen);
                    const jRead = fs.readSync(fd, jsonBuf, 0, jsonLen, 20);
                    if (jRead < jsonLen) return null;
                    const gltf = JSON.parse(jsonBuf.toString('utf8'));
                    const embedded = gltf?.asset?.extras?.aitypeKeyframeClip || gltf?.extras?.aitypeKeyframeClip;
                    return embedded?.name ? String(embedded.name) : null;
                } finally {
                    fs.closeSync(fd);
                }
            } catch (_) {
                return null;
            }
        };

        try {
            const animListPath = path.join(getProfileDir(username), 'animations.json');
            const animDir = getAssetsDir(username, 'anims');
            const list = readJson(animListPath, []);
            const targetId = id ? String(id) : '';
            const targetName = name ? String(name) : '';
            const safeFromName = targetName ? targetName.replace(/[^a-zA-Z0-9_\-\.]/g, '_') : '';

            const kept = [];
            let removedCount = 0;
            const unlinkedPaths = new Set();

            for (const entry of list) {
                if (!entry) continue;
                const matchById = Boolean(targetId) && (entry.id === targetId || entry.name === targetId);
                const matchByName = Boolean(targetName) && (
                    entry.name === targetName ||
                    entry.id === targetName ||
                    (safeFromName && entry.id === safeFromName) ||
                    (entry.glbPath && readEmbeddedClipName(entry.glbPath) === targetName)
                );
                if (matchById || matchByName) {
                    removedCount++;
                    if (entry.glbPath && fs.existsSync(entry.glbPath)) {
                        try {
                            fs.unlinkSync(entry.glbPath);
                            unlinkedPaths.add(path.resolve(entry.glbPath));
                        } catch (_) {}
                    }
                } else {
                    kept.push(entry);
                }
            }

            // Xóa thêm tệp .glb mồ côi trùng tên an toàn hoặc chứa clip nhúng cùng tên trong assets/anims/
            const candidateNames = [targetId, safeFromName].filter(Boolean);
            for (const cand of candidateNames) {
                const candidatePath = path.join(animDir, `${cand}.glb`);
                const resolved = path.resolve(candidatePath);
                if (!unlinkedPaths.has(resolved) && fs.existsSync(candidatePath)) {
                    const stillReferenced = kept.some((e) => e?.glbPath && path.resolve(e.glbPath) === resolved);
                    if (!stillReferenced) {
                        try {
                            fs.unlinkSync(candidatePath);
                            unlinkedPaths.add(resolved);
                        } catch (_) {}
                    }
                }
            }

            if (targetName && fs.existsSync(animDir)) {
                for (const fname of fs.readdirSync(animDir)) {
                    if (!/\.glb$/i.test(fname)) continue;
                    const fullPath = path.join(animDir, fname);
                    const resolved = path.resolve(fullPath);
                    if (unlinkedPaths.has(resolved)) continue;
                    const stillReferenced = kept.some((e) => e?.glbPath && path.resolve(e.glbPath) === resolved);
                    if (!stillReferenced && readEmbeddedClipName(fullPath) === targetName) {
                        try {
                            fs.unlinkSync(fullPath);
                            unlinkedPaths.add(resolved);
                        } catch (_) {}
                    }
                }
            }

            writeJson(animListPath, kept);
            return { success: true, removedCount };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    /** Cập nhật cấu hình animation */
    ipcMain.handle('animations:update', async (_event, { username, id, patch } = {}) => {
        try {
            const animListPath = path.join(getProfileDir(username), 'animations.json');
            let list = readJson(animListPath, []);
            const idx = list.findIndex(a => a.id === id);
            if (idx >= 0) {
                list[idx] = { ...list[idx], ...patch };
                writeJson(animListPath, list);
                return { success: true, data: list[idx] };
            }
            return { success: false, error: 'Animation not found' };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    // ─────────────────────────────────────────────────────────────
    // CLOTHING / ACCESSORIES
    // ─────────────────────────────────────────────────────────────

    ipcMain.handle('clothing:list', async (_event, { username } = {}) => {
        try {
            const p = path.join(getProfileDir(username), 'clothing.json');
            return { success: true, data: readJson(p, []) };
        } catch (e) { return { success: false, error: e.message }; }
    });

    ipcMain.handle('clothing:upload', async (_event, { username, name, slot, buffer } = {}) => {
        try {
            // slot: 'hat' | 'top' | 'bottom' | 'shoes' | 'accessory'
            const clothDir = getAssetsDir(username, 'clothing');
            const safe     = name.replace(/[^a-zA-Z0-9_\-\.]/g, '_');
            const glbPath  = path.join(clothDir, `${safe}.glb`);
            fs.writeFileSync(glbPath, sanitizeGlbBuffer(Buffer.from(buffer)));

            const listPath = path.join(getProfileDir(username), 'clothing.json');
            const list = readJson(listPath, []);
            const entry = { id: safe, name, slot: slot || 'accessory', glbPath, equippedAt: new Date().toISOString() };
            const idx = list.findIndex(c => c.id === safe);
            if (idx >= 0) list[idx] = entry; else list.push(entry);
            writeJson(listPath, list);
            return { success: true, data: entry };
        } catch (e) { return { success: false, error: e.message }; }
    });

    ipcMain.handle('clothing:delete', async (_event, { username, id } = {}) => {
        try {
            const p = path.join(getProfileDir(username), 'clothing.json');
            let list = readJson(p, []);
            const entry = list.find(c => c.id === id);
            if (entry?.glbPath && fs.existsSync(entry.glbPath)) fs.unlinkSync(entry.glbPath);
            writeJson(p, list.filter(c => c.id !== id));
            return { success: true };
        } catch (e) { return { success: false, error: e.message }; }
    });

    // ─────────────────────────────────────────────────────────────
    // ROOM SETTINGS
    // ─────────────────────────────────────────────────────────────

    ipcMain.handle('room:get', async (_event, { username } = {}) => {
        try {
            const p = path.join(getProfileDir(username), 'room.json');
            return { success: true, data: readJson(p, { ...DEFAULT_ROOM }) };
        } catch (e) { return { success: false, error: e.message }; }
    });

    ipcMain.handle('room:save', async (_event, { username, room } = {}) => {
        try {
            const p = path.join(getProfileDir(username), 'room.json');
            const updated = { ...readJson(p, { ...DEFAULT_ROOM }), ...room, updatedAt: new Date().toISOString() };
            writeJson(p, updated);
            return { success: true, data: updated };
        } catch (e) { return { success: false, error: e.message }; }
    });

    ipcMain.handle('wall-photo:save', async (_event, { username, buffer } = {}) => {
        try {
            const assetsDir = path.join(getProfileDir(username), 'assets');
            fs.mkdirSync(assetsDir, { recursive: true });
            const photoPath = path.join(assetsDir, 'wall_photo.jpg');
            fs.writeFileSync(photoPath, Buffer.from(buffer));
            // Cập nhật room.json với wallPhotoPath
            const roomPath = path.join(getProfileDir(username), 'room.json');
            const room = readJson(roomPath, { ...DEFAULT_ROOM });
            room.wallPhotoPath = photoPath;
            room.updatedAt = new Date().toISOString();
            writeJson(roomPath, room);
            return { success: true, filePath: photoPath };
        } catch (e) { return { success: false, error: e.message }; }
    });

    ipcMain.handle('avatar:save', async (_event, { username, buffer, ext = 'png' } = {}) => {
        try {
            const assetsDir = path.join(getProfileDir(username), 'assets');
            fs.mkdirSync(assetsDir, { recursive: true });
            const cleanExt = (ext || 'png').replace('.', '');
            const avatarPath = path.join(assetsDir, `avatar.${cleanExt}`);
            fs.writeFileSync(avatarPath, Buffer.from(buffer));

            const p = path.join(getProfileDir(username), 'character.json');
            const charData = readJson(p, { ...DEFAULT_CHARACTER });
            charData.avatarPath = avatarPath;
            charData.updatedAt = new Date().toISOString();
            writeJson(p, charData);

            return { success: true, filePath: avatarPath };
        } catch (e) { return { success: false, error: e.message }; }
    });

    ipcMain.handle('avatar:get', async (_event, { username } = {}) => {
        try {
            const assetsDir = path.join(getProfileDir(username), 'assets');
            const pngPath = path.join(assetsDir, 'avatar.png');
            const jpgPath = path.join(assetsDir, 'avatar.jpg');
            const jpegPath = path.join(assetsDir, 'avatar.jpeg');

            let targetPath = null;
            if (fs.existsSync(pngPath)) targetPath = pngPath;
            else if (fs.existsSync(jpgPath)) targetPath = jpgPath;
            else if (fs.existsSync(jpegPath)) targetPath = jpegPath;

            if (targetPath) {
                const buf = fs.readFileSync(targetPath);
                const ext = path.extname(targetPath).substring(1);
                const base64 = buf.toString('base64');
                const dataUrl = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${base64}`;
                return { success: true, dataUrl, filePath: targetPath };
            }
            return { success: true, dataUrl: null };
        } catch (e) { return { success: false, error: e.message }; }
    });

    // ── Export Video & Frames ──
    function getExportsDir(username) {
        const safe = (username || 'default').replace(/[^a-zA-Z0-9_\-\.]/g, '_');
        const dir = path.join(app.getPath('documents'), 'ai.type', 'data', 'profiles', safe, 'exports');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        return dir;
    }

    ipcMain.handle('exports:save-video', async (_event, { username, buffer, filename } = {}) => {
        try {
            const exportsDir = getExportsDir(username);
            const name = filename || `video_${Date.now()}.webm`;
            const videoPath = path.join(exportsDir, name);
            fs.writeFileSync(videoPath, Buffer.from(buffer));
            return { success: true, filePath: videoPath, exportsDir };
        } catch (e) { return { success: false, error: e.message }; }
    });

    ipcMain.handle('exports:save-frame', async (_event, { username, sessionFolder, frameIndex, buffer } = {}) => {
        try {
            const exportsDir = getExportsDir(username);
            const folderPath = path.join(exportsDir, sessionFolder || 'frames');
            if (!fs.existsSync(folderPath)) fs.mkdirSync(folderPath, { recursive: true });
            const padIndex = String(frameIndex).padStart(5, '0');
            const framePath = path.join(folderPath, `frame_${padIndex}.png`);
            fs.writeFileSync(framePath, Buffer.from(buffer));
            return { success: true, filePath: framePath };
        } catch (e) { return { success: false, error: e.message }; }
    });

    ipcMain.handle('exports:open-folder', async (_event, { username } = {}) => {
        try {
            const { shell } = require('electron');
            const exportsDir = getExportsDir(username);
            await shell.openPath(exportsDir);
            return { success: true, exportsDir };
        } catch (e) { return { success: false, error: e.message }; }
    });

    // Chuyển WebM ghi từ Canvas 3D sang chuẩn H.264 MP4 (yuv420p, CFR 24fps, faststart) để gửi Mì Tôm AI (Seedance / Kling Motion Control)
    ipcMain.handle('exports:convert-webm-to-mp4', async (_event, { username, buffer, aspectRatio, maxDurationSec } = {}) => {
        const { spawn } = require('child_process');
        let tmpWebm = '';
        try {
            if (!buffer) return { success: false, error: 'Thiếu dữ liệu video WebM.' };
            const exportsDir = getExportsDir(username);
            const stamp = Date.now();
            tmpWebm = path.join(exportsDir, `_tmp_motion3d_${stamp}.webm`);
            const outMp4 = path.join(exportsDir, `motion3d_${stamp}.mp4`);
            fs.writeFileSync(tmpWebm, Buffer.from(buffer));

            const ratioMap = {
                '16:9': [1280, 720],
                '9:16': [720, 1280],
                '1:1':  [720, 720],
                '3:4':  [720, 960],
                '4:3':  [960, 720]
            };
            const [w, h] = ratioMap[String(aspectRatio || '16:9')] || [1280, 720];
            const ffmpegBin = (binaries && binaries.ffmpeg) ? binaries.ffmpeg : 'ffmpeg';
            const vf = `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1`;
            const args = [
                '-y',
                '-i', tmpWebm
            ];
            if (typeof maxDurationSec === 'number' && maxDurationSec > 0) {
                args.push('-t', String(Math.min(30, Math.max(2, maxDurationSec))));
            }
            args.push(
                '-vf', vf,
                '-r', '24',
                '-c:v', 'libx264',
                '-pix_fmt', 'yuv420p',
                '-preset', 'fast',
                '-crf', '22',
                '-an',
                '-movflags', '+faststart',
                outMp4
            );

            await new Promise((resolve, reject) => {
                const child = spawn(ffmpegBin, args, { windowsHide: true });
                let stderr = '';
                child.stderr.on('data', (chunk) => {
                    stderr += chunk.toString();
                    if (stderr.length > 4000) stderr = stderr.slice(-4000);
                });
                child.on('error', (err) => reject(err));
                child.on('close', (code) => {
                    if (code === 0) resolve();
                    else reject(new Error(`FFmpeg thoát với mã ${code}: ${stderr.slice(-400)}`));
                });
            });

            try { if (tmpWebm && fs.existsSync(tmpWebm)) fs.unlinkSync(tmpWebm); } catch (_) {}

            if (!fs.existsSync(outMp4)) {
                return { success: false, error: 'Không tạo được tệp MP4 đầu ra.' };
            }
            const mp4Buf = fs.readFileSync(outMp4);
            return {
                success: true,
                filePath: outMp4,
                exportsDir,
                sizeBytes: mp4Buf.length,
                base64: mp4Buf.toString('base64')
            };
        } catch (e) {
            try { if (tmpWebm && fs.existsSync(tmpWebm)) fs.unlinkSync(tmpWebm); } catch (_) {}
            return { success: false, error: e.message || String(e) };
        }
    });

    // Cắt đầu/cuối (trim) video MP4 cảnh 3D chuẩn khung hình bằng FFmpeg (H.264 CFR 24fps, yuv420p, faststart)
    ipcMain.handle('exports:trim-mp4', async (_event, { username, filePath, base64, startSec, endSec } = {}) => {
        const { spawn } = require('child_process');
        let tmpInput = '';
        try {
            const s = Math.max(0, Number(startSec) || 0);
            const e = Number(endSec);
            if (!Number.isFinite(e) || e <= s) {
                return { success: false, error: 'Khoảng thời gian cắt đầu/cuối không hợp lệ.' };
            }
            const trimDur = Math.round((e - s) * 1000) / 1000;
            if (trimDur < 0.3) {
                return { success: false, error: 'Đoạn video sau khi cắt cần dài tối thiểu 0.3 giây.' };
            }

            const exportsDir = getExportsDir(username);
            const stamp = Date.now();
            let inputPath = '';

            if (filePath && typeof filePath === 'string' && fs.existsSync(filePath)) {
                inputPath = filePath;
            } else if (base64 && typeof base64 === 'string') {
                const cleanB64 = base64.includes(',') ? base64.split(',')[1] : base64;
                tmpInput = path.join(exportsDir, `_tmp_trim_in_${stamp}.mp4`);
                fs.writeFileSync(tmpInput, Buffer.from(cleanB64, 'base64'));
                inputPath = tmpInput;
            } else {
                return { success: false, error: 'Không tìm thấy tệp video gốc để cắt.' };
            }

            const outMp4 = path.join(exportsDir, `motion3d_trim_${stamp}.mp4`);
            const ffmpegBin = (binaries && binaries.ffmpeg) ? binaries.ffmpeg : 'ffmpeg';
            // Đặt -ss trước -i để tua nhanh và re-encode H.264 để cắt chuẩn từng khung hình (không bị đứng hình keyframe đầu)
            const args = [
                '-y',
                '-ss', s.toFixed(3),
                '-i', inputPath,
                '-t', trimDur.toFixed(3),
                '-r', '24',
                '-c:v', 'libx264',
                '-pix_fmt', 'yuv420p',
                '-preset', 'fast',
                '-crf', '20',
                '-an',
                '-movflags', '+faststart',
                outMp4
            ];

            await new Promise((resolve, reject) => {
                const child = spawn(ffmpegBin, args, { windowsHide: true });
                let stderr = '';
                child.stderr.on('data', (chunk) => {
                    stderr += chunk.toString();
                    if (stderr.length > 4000) stderr = stderr.slice(-4000);
                });
                child.on('error', (err) => reject(err));
                child.on('close', (code) => {
                    if (code === 0) resolve();
                    else reject(new Error(`FFmpeg thoát với mã ${code}: ${stderr.slice(-400)}`));
                });
            });

            if (tmpInput && fs.existsSync(tmpInput)) {
                try { fs.unlinkSync(tmpInput); } catch (_) {}
            }
            if (!fs.existsSync(outMp4)) {
                return { success: false, error: 'Không tạo được tệp MP4 sau khi cắt.' };
            }
            const mp4Buf = fs.readFileSync(outMp4);
            return {
                success: true,
                filePath: outMp4,
                exportsDir,
                sizeBytes: mp4Buf.length,
                durationSec: trimDur,
                base64: mp4Buf.toString('base64')
            };
        } catch (err) {
            if (tmpInput && fs.existsSync(tmpInput)) {
                try { fs.unlinkSync(tmpInput); } catch (_) {}
            }
            return { success: false, error: err.message || String(err) };
        }
    });

    // Lưu video MP4 do Mì Tôm AI sinh ra xuống thư mục exports của profile
    ipcMain.handle('exports:save-ai-video', async (_event, { username, base64, filename } = {}) => {
        try {
            if (!base64 || typeof base64 !== 'string') {
                return { success: false, error: 'Thiếu dữ liệu base64 video.' };
            }
            const exportsDir = getExportsDir(username);
            const cleanB64 = base64.includes(',') ? base64.split(',')[1] : base64;
            const rawName = (filename || `ai_video_3d_${Date.now()}.mp4`).replace(/[^a-zA-Z0-9_\-\.]/g, '_');
            const outPath = path.join(exportsDir, rawName.endsWith('.mp4') ? rawName : `${rawName}.mp4`);
            fs.writeFileSync(outPath, Buffer.from(cleanB64, 'base64'));
            return { success: true, filePath: outPath, exportsDir };
        } catch (e) {
            return { success: false, error: e.message || String(e) };
        }
    });

    // Quản lý tiến trình 3D MoCap đang chạy (cả cục bộ lẫn từ xa trên Colab GPU) để hủy sạch
    let activeVideoMocapChild = null;
    let activeColabMocapTask = null;

    const getMocapScriptBase64 = (mocapSrc) => {
        if (!mocapSrc) return '';
        if (mocapSrc.mode === 'stdin' && mocapSrc.code) {
            return Buffer.from(mocapSrc.code, 'utf8').toString('base64');
        }
        if (mocapSrc.scriptPath && fs.existsSync(mocapSrc.scriptPath)) {
            return fs.readFileSync(mocapSrc.scriptPath).toString('base64');
        }
        return '';
    };

    const formatShortGpuName = (rawGpu) => {
        const txt = String(rawGpu || '').split(',')[0].trim();
        return txt || 'Tesla T4';
    };

    const resolveActiveColabGpuEndpoint = async ({ autoStart = false, sendProgress = null, abortSignal = null } = {}) => {
        const daemonBase = 'http://127.0.0.1:7868';
        let colabUrl = '';
        let gpuInfo = '';

        const makeSignal = (ms) => {
            const tSig = AbortSignal.timeout(ms);
            if (abortSignal && typeof AbortSignal.any === 'function') {
                return AbortSignal.any([tSig, abortSignal]);
            }
            return abortSignal || tSig;
        };

        const formatColabStartError = async (rawErr) => {
            const msg = String(rawErr || '').trim();
            if (/timed out|timeout|503|Service Unavailable/i.test(msg)) {
                let extra = '';
                try {
                    const stR = await fetch(`${daemonBase}/status`, { signal: AbortSignal.timeout(2000) });
                    if (stR.ok) {
                        const stJ = await stR.json();
                        const logs = Array.isArray(stJ?.logs) ? stJ.logs.slice(-10).join('\n') : '';
                        if (/giới hạn quota|limit_reached|412/i.test(logs)) {
                            extra = ' (các tài khoản Colab trước đó đã chạm giới hạn quota GPU T4 hôm nay)';
                        }
                    }
                } catch (_) {}
                return `Google Colab phản hồi quá lâu hoặc đang quá tải khi cấp phát GPU T4${extra}. Vui lòng thêm/đổi tài khoản Google Colab khác trong Cài đặt > Plugins > Colab GPU hoặc thử lại sau ít phút.`;
            }
            return msg || 'Không khởi tạo được máy ảo Colab GPU T4. Hãy kiểm tra tài khoản Google Colab trong Cài đặt > Plugins.';
        };

        const probeTunnel = async (url) => {
            if (!url) return null;
            const cleanUrl = String(url).trim().replace(/\/+$/, '');
            try {
                const r = await fetch(`${cleanUrl}/status`, { signal: AbortSignal.timeout(6000) });
                if (!r.ok) return null;
                const d = await r.json();
                return {
                    url: cleanUrl,
                    gpu: formatShortGpuName(d?.gpu || gpuInfo),
                    rawGpu: String(d?.gpu || gpuInfo || ''),
                    mocap3dReady: Boolean(
                        d?.mocap_3d_ready ||
                        (Array.isArray(d?.tools) && d.tools.some((t) => t && t.name === 'mocap_video_3d'))
                    ),
                    prop3dReady: Boolean(
                        d?.prop_3d_ready ||
                        (Array.isArray(d?.tools) && d.tools.some((t) => t && t.name === 'prop_3d_generate'))
                    ),
                    wanAnimateReady: Boolean(
                        d?.wan_animate_ready ||
                        (Array.isArray(d?.tools) && d.tools.some((t) => t && t.name === 'wan_animate_3d'))
                    )
                };
            } catch (_) {
                return null;
            }
        };

        try {
            const stResp = await fetch(`${daemonBase}/status`, { signal: AbortSignal.timeout(2500) });
            if (stResp.ok) {
                const st = await stResp.json();
                if (st?.is_connected && st?.colab_url) {
                    colabUrl = String(st.colab_url).trim();
                    gpuInfo = String(st.gpu || '');
                }
            }
        } catch (_) {}

        if (colabUrl) {
            const live = await probeTunnel(colabUrl);
            if (live) return { ok: true, ...live };
        }

        if (!autoStart) {
            return { ok: false, reason: 'not_connected', error: 'Chưa kết nối máy ảo Colab GPU.' };
        }

        if (typeof sendProgress === 'function') {
            sendProgress(4, 'Đang kiểm tra tài khoản & khởi chạy máy ảo Google Colab GPU T4...', 0, 0);
        }

        // Tu dong chon tai khoan Google Colab dang o trang thai 'ready'/'active' truoc khi goi /start_gpu
        // (tranh loi binary colab-agent cu bi ket 90s vao active_email dang limit_reached ma khong xoay toi tai khoan ready)
        let candidateEmails = [];
        let currentActiveEmail = '';
        try {
            const authResp = await fetch(`${daemonBase}/auth_status`, { signal: makeSignal(4000) });
            if (authResp.ok) {
                const authData = await authResp.json();
                currentActiveEmail = String(authData?.active_email || '').trim();
                const accounts = Array.isArray(authData?.accounts) ? authData.accounts : [];
                const healthy = [];
                const fallback = [];
                for (const acc of accounts) {
                    const email = String(acc?.email || '').trim();
                    if (!email) continue;
                    const st = String(acc?.status || '').toLowerCase();
                    if (st === 'ready' || st === 'active' || st === '') {
                        if (email === currentActiveEmail) healthy.unshift(email);
                        else healthy.push(email);
                    } else if (st !== 'expired') {
                        fallback.push(email);
                    }
                }
                candidateEmails = [...healthy, ...fallback];
            }
        } catch (_) {}

        const attempts = candidateEmails.length > 0 ? candidateEmails : [null];
        let lastStartErr = '';

        for (let ai = 0; ai < attempts.length; ai++) {
            const targetEmail = attempts[ai];
            if (abortSignal?.aborted) {
                return { ok: false, cancelled: true, reason: 'cancelled', error: 'Đã hủy khởi chạy Colab GPU.' };
            }

            if (targetEmail && targetEmail !== currentActiveEmail) {
                try {
                    if (typeof sendProgress === 'function') {
                        sendProgress(4, `Đang chuyển sang tài khoản Google Colab sẵn sàng (${targetEmail})...`, 0, 0);
                    }
                    const swResp = await fetch(`${daemonBase}/switch_account`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ email: targetEmail }),
                        signal: makeSignal(5000)
                    });
                    if (swResp.ok) {
                        currentActiveEmail = targetEmail;
                    }
                } catch (_) {}
            } else if (targetEmail && typeof sendProgress === 'function') {
                sendProgress(4, `Đang khởi chạy máy ảo Colab GPU T4 (${targetEmail})...`, 0, 0);
            }

            try {
                const startResp = await fetch(`${daemonBase}/start_gpu`, {
                    method: 'POST',
                    signal: makeSignal(900000)
                });
                if (!startResp.ok) {
                    return {
                        ok: false,
                        reason: 'daemon_error',
                        error: 'Không thể kết nối tới Colab GPU Agent (cổng 7868). Vui lòng bật plugin Colab GPU và đăng nhập Google trong Cài đặt > Plugins.'
                    };
                }
                const startData = await startResp.json();
                if (startData?.success && startData?.url) {
                    const live = await probeTunnel(startData.url);
                    if (live) return { ok: true, ...live };
                    return {
                        ok: false,
                        reason: 'tunnel_unreachable',
                        error: 'Máy ảo Colab GPU vừa bật nhưng đường hầm Cloudflare chưa phản hồi. Vui lòng thử lại sau vài giây.'
                    };
                }

                lastStartErr = String(startData?.error || '');
                // Neu tai khoan nay bi timeout/503/quota va van con tai khoan khac chua thu -> chuyen tiep!
                const isRetryableAccountErr = /timed out|timeout|503|Service Unavailable|quota|limit|412|TooManyAssignments/i.test(lastStartErr);
                if (isRetryableAccountErr && ai + 1 < attempts.length) {
                    continue;
                }
                const friendlyErr = await formatColabStartError(lastStartErr);
                return {
                    ok: false,
                    reason: 'start_failed',
                    error: friendlyErr
                };
            } catch (err) {
                if (abortSignal?.aborted || err?.name === 'AbortError') {
                    return { ok: false, cancelled: true, reason: 'cancelled', error: 'Đã hủy khởi chạy Colab GPU.' };
                }
                if (err?.name === 'TimeoutError') {
                    lastStartErr = 'timed out';
                    if (ai + 1 < attempts.length) continue;
                    return {
                        ok: false,
                        reason: 'start_timeout',
                        error: await formatColabStartError('timed out')
                    };
                }
                return {
                    ok: false,
                    reason: 'daemon_unreachable',
                    error: `Chưa bật Colab GPU Agent (cổng 7868): ${err?.message || err}. Vui lòng bật plugin Colab GPU trong Cài đặt > Plugins.`
                };
            }
        }

        return {
            ok: false,
            reason: 'start_failed',
            error: await formatColabStartError(lastStartErr)
        };
    };

    const terminateActiveVideoMocap = (reason = 'cancelled') => {
        let killed = false;
        const proc = activeVideoMocapChild;
        if (proc) {
            activeVideoMocapChild = null;
            try {
                proc._cancelledReason = reason;
                if (!proc.killed && proc.exitCode === null) {
                    proc.kill('SIGTERM');
                    setTimeout(() => {
                        try {
                            if (proc.exitCode === null && !proc.killed) proc.kill('SIGKILL');
                        } catch (_) {}
                    }, 700);
                }
                killed = true;
            } catch (_) {}
        }
        const remote = activeColabMocapTask;
        if (remote) {
            remote.cancelled = true;
            activeColabMocapTask = null;
            killed = true;
            if (remote.baseUrl && remote.taskId) {
                fetch(`${remote.baseUrl}/cancel_task/${encodeURIComponent(remote.taskId)}`, {
                    method: 'POST',
                    signal: AbortSignal.timeout(4000)
                }).catch(() => {});
            }
        }
        return killed;
    };

    ipcMain.handle('mocap:cancel-video-3d', async () => {
        const killed = terminateActiveVideoMocap('user');
        return { success: true, killed };
    });

    // Trích xuất chuyển động 3D SMPL thật từ video mẫu (hỗ trợ cả Colab GPU T4/L4/A100 lẫn máy cục bộ)
    ipcMain.handle('mocap:extract-video-3d', async (event, { username, filePath, buffer, filename, targetFps, maxFrames, numAug, maxDim, footMode, computeMode } = {}) => {
        const { spawn } = require('child_process');
        const os = require('os');
        let tmpVideo = '';
        let tmpOutJson = '';
        const sendProgress = (percent, stage, done = 0, total = 0) => {
            if (event && event.sender && !event.sender.isDestroyed()) {
                event.sender.send('mocap:progress', { type: 'progress', percent, stage, done, total });
            }
        };
        // Hủy job MoCap cũ nếu người dùng bấm chạy mới hoặc đổi video liên tục
        terminateActiveVideoMocap('superseded');
        try {
            const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e5)}`;
            let inputVideoPath = (typeof filePath === 'string' && filePath.trim() && fs.existsSync(filePath.trim()))
                ? filePath.trim()
                : '';

            let rawVideoBuf = null;
            if (!inputVideoPath) {
                if (!buffer) {
                    return { success: false, error: 'Thiếu tệp video mẫu đầu vào.' };
                }
                rawVideoBuf = Buffer.isBuffer(buffer)
                    ? buffer
                    : ArrayBuffer.isView(buffer)
                        ? Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength)
                        : Buffer.from(buffer);
            }

            // Nạp kịch bản 3D MoCap (ưu tiên giải mã trực tiếp trong RAM từ vault ở bản đóng gói)
            const mocapSrc = resolveMocapScriptSource();
            if (!mocapSrc) {
                return { success: false, error: 'Không tìm thấy kịch bản trích xuất 3D MoCap.' };
            }

            const resolvedFootMode = typeof footMode === 'string' && footMode.trim() ? footMode.trim() : 'auto';
            const mode = (typeof computeMode === 'string' ? computeMode.trim().toLowerCase() : 'auto') || 'auto';

            // ── NHÁNH COLAB GPU (CUDA Tensor Core T4 / L4 / A100) ──
            if (mode === 'colab' || mode === 'auto') {
                const colabConn = await resolveActiveColabGpuEndpoint({
                    autoStart: mode === 'colab',
                    sendProgress
                });

                if (colabConn.ok) {
                    if (!colabConn.mocap3dReady) {
                        if (mode === 'colab') {
                            return {
                                success: false,
                                error: 'Phiên Colab GPU đang chạy phiên bản cũ chưa có API 3D MoCap. Vui lòng vào Cài đặt > Plugins > Colab GPU bấm Dừng rồi Khởi chạy lại GPU T4.'
                            };
                        }
                    } else {
                        const remoteCtx = { baseUrl: colabConn.url, taskId: '', cancelled: false };
                        activeColabMocapTask = remoteCtx;
                        const shortGpu = colabConn.gpu || 'Tesla T4';

                        try {
                            sendProgress(6, `[Colab ${shortGpu}] Đang gửi video lên GPU Colab...`, 0, 0);
                            const vidBuf = rawVideoBuf || fs.readFileSync(inputVideoPath);
                            const scriptB64 = getMocapScriptBase64(mocapSrc);
                            if (!scriptB64) {
                                throw new Error('Không đọc được mã nguồn kịch bản 3D MoCap để gửi lên Colab.');
                            }

                            const startRes = await fetch(`${colabConn.url}/mocap_video_3d_async`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                    video_base64: vidBuf.toString('base64'),
                                    filename: String(filename || path.basename(inputVideoPath || 'video.mp4')),
                                    mocap_script_base64: scriptB64,
                                    target_fps: typeof targetFps === 'number' && targetFps > 0 ? targetFps : 0,
                                    max_frames: typeof maxFrames === 'number' && maxFrames > 0 ? Math.round(maxFrames) : 0,
                                    num_aug: typeof numAug === 'number' && numAug > 0 ? Math.round(numAug) : 0,
                                    max_dim: typeof maxDim === 'number' && maxDim > 0 ? Math.round(maxDim) : 0,
                                    foot_mode: resolvedFootMode
                                }),
                                signal: AbortSignal.timeout(120000)
                            });

                            if (startRes.status === 404) {
                                throw new Error('Phiên Colab GPU đang chạy bản cũ chưa hỗ trợ 3D MoCap. Vui lòng Dừng rồi Khởi chạy lại GPU T4 trong Cài đặt > Plugins.');
                            }
                            if (!startRes.ok) {
                                const errTxt = await startRes.text().catch(() => '');
                                throw new Error(`Colab GPU trả về HTTP ${startRes.status}: ${errTxt.slice(0, 240)}`);
                            }
                            const startJson = await startRes.json();
                            if (!startJson?.task_id) {
                                throw new Error('Colab GPU không trả về mã tác vụ 3D MoCap.');
                            }
                            remoteCtx.taskId = String(startJson.task_id);

                            // Poll tiến trình thực tế trên Colab GPU (tối đa 12 phút)
                            const deadline = Date.now() + 12 * 60 * 1000;
                            let pollFailures = 0;
                            while (Date.now() < deadline) {
                                if (remoteCtx.cancelled) {
                                    return { success: false, cancelled: true, error: 'Đã hủy trích xuất 3D MoCap trên Colab GPU.' };
                                }
                                await new Promise((r) => setTimeout(r, 1200));
                                if (remoteCtx.cancelled) {
                                    return { success: false, cancelled: true, error: 'Đã hủy trích xuất 3D MoCap trên Colab GPU.' };
                                }
                                try {
                                    const stResp = await fetch(`${colabConn.url}/status/${encodeURIComponent(remoteCtx.taskId)}`, {
                                        signal: AbortSignal.timeout(15000)
                                    });
                                    if (!stResp.ok) {
                                        pollFailures++;
                                        if (pollFailures >= 5) throw new Error(`Mất kết nối tới Colab GPU (HTTP ${stResp.status}).`);
                                        continue;
                                    }
                                    pollFailures = 0;
                                    const st = await stResp.json();
                                    const stGpu = formatShortGpuName(st?.gpu || shortGpu);
                                    if (st?.status === 'cancelled') {
                                        return { success: false, cancelled: true, error: 'Đã hủy trích xuất 3D MoCap trên Colab GPU.' };
                                    }
                                    if (st?.status === 'error') {
                                        throw new Error(st?.message || 'Xử lý 3D MoCap trên Colab GPU gặp lỗi.');
                                    }
                                    if (st?.status === 'done') {
                                        sendProgress(96, `[Colab ${stGpu}] Đang tải dữ liệu khung xương 3D về máy...`, 0, 0);
                                        const dlResp = await fetch(`${colabConn.url}/mocap_result/${encodeURIComponent(remoteCtx.taskId)}`, {
                                            signal: AbortSignal.timeout(90000)
                                        });
                                        if (!dlResp.ok) {
                                            throw new Error(`Không tải được kết quả 3D MoCap từ Colab (HTTP ${dlResp.status}).`);
                                        }
                                        const parsed = await dlResp.json();
                                        parsed.computeBackend = 'colab';
                                        parsed.gpuName = `Colab ${stGpu}`;
                                        parsed.device = `colab ${stGpu}`;
                                        sendProgress(100, `[Colab ${stGpu}] Hoàn tất trích xuất chuyển động 3D!`, Number(parsed.frameCount) || 0, Number(parsed.frameCount) || 0);
                                        return { success: true, data: parsed };
                                    }
                                    const pct = typeof st?.progress === 'number' ? st.progress : 10;
                                    const stageTxt = st?.stage ? `[Colab ${stGpu}] ${st.stage}` : `[Colab ${stGpu}] Đang giải phẫu 3D SMPL...`;
                                    sendProgress(pct, stageTxt, Number(st?.done) || 0, Number(st?.total) || 0);
                                } catch (pollErr) {
                                    if (remoteCtx.cancelled) {
                                        return { success: false, cancelled: true, error: 'Đã hủy trích xuất 3D MoCap trên Colab GPU.' };
                                    }
                                    if (/Colab GPU|thất bại|gặp lỗi|HTTP 5|không tồn tại/i.test(String(pollErr?.message || ''))) {
                                        throw pollErr;
                                    }
                                    pollFailures++;
                                    if (pollFailures >= 6) throw pollErr;
                                }
                            }
                            throw new Error('Quá thời gian chờ Colab GPU xử lý video.');
                        } finally {
                            if (activeColabMocapTask === remoteCtx) {
                                activeColabMocapTask = null;
                            }
                        }
                    }
                } else if (mode === 'colab') {
                    return { success: false, error: colabConn.error || 'Chưa kết nối được tới Google Colab GPU.' };
                }
            }

            // ── NHÁNH CỤC BỘ (LOCAL GPU / CPU) ──
            if (!inputVideoPath) {
                const ext = path.extname(String(filename || 'video.mp4')) || '.mp4';
                tmpVideo = path.join(os.tmpdir(), `aitype_mocap_in_${stamp}${ext}`);
                fs.writeFileSync(tmpVideo, rawVideoBuf);
                inputVideoPath = tmpVideo;
            }

            tmpOutJson = path.join(os.tmpdir(), `aitype_mocap_out_${stamp}.json`);

            const { pythonBin, modelPath } = resolveMocapRuntime();

            const args = [
                mocapSrc.mode === 'stdin' ? '-' : mocapSrc.scriptPath,
                '--video', inputVideoPath,
                '--out', tmpOutJson,
                '--model', modelPath,
                '--foot-mode', resolvedFootMode
            ];
            if (typeof targetFps === 'number' && targetFps > 0) {
                args.push('--fps', String(targetFps));
            }
            if (typeof maxFrames === 'number' && maxFrames > 0) {
                args.push('--max-frames', String(Math.round(maxFrames)));
            }
            if (typeof numAug === 'number' && numAug > 0) {
                args.push('--num-aug', String(Math.round(numAug)));
            }
            if (typeof maxDim === 'number' && maxDim > 0) {
                args.push('--max-dim', String(Math.round(maxDim)));
            }

            let cancelledByReason = '';
            await new Promise((resolve, reject) => {
                const child = spawn(pythonBin, args, {
                    windowsHide: true,
                    stdio: ['pipe', 'pipe', 'pipe'],
                    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' }
                });
                activeVideoMocapChild = child;
                if (mocapSrc.mode === 'stdin' && child.stdin) {
                    child.stdin.write(mocapSrc.code, 'utf8');
                    child.stdin.end();
                }
                let stdoutBuf = '';
                let stderrBuf = '';

                child.stdout.on('data', (chunk) => {
                    stdoutBuf += chunk.toString('utf8');
                    const lines = stdoutBuf.split(/\r?\n/);
                    stdoutBuf = lines.pop() || '';
                    for (const line of lines) {
                        const trimmed = line.trim();
                        if (!trimmed.startsWith('{')) continue;
                        try {
                            const msg = JSON.parse(trimmed);
                            if (msg && msg.type === 'progress' && event && event.sender && !event.sender.isDestroyed()) {
                                event.sender.send('mocap:progress', msg);
                            }
                        } catch (_) {}
                    }
                });

                child.stderr.on('data', (chunk) => {
                    stderrBuf += chunk.toString('utf8');
                    if (stderrBuf.length > 6000) stderrBuf = stderrBuf.slice(-6000);
                });

                child.on('error', (err) => {
                    if (activeVideoMocapChild === child) activeVideoMocapChild = null;
                    reject(err);
                });
                child.on('close', (code) => {
                    if (activeVideoMocapChild === child) activeVideoMocapChild = null;
                    if (child._cancelledReason) {
                        cancelledByReason = child._cancelledReason;
                        resolve();
                    } else if (code === 0) {
                        resolve();
                    } else {
                        const detail = extractMocapErrorSummary(stderrBuf, stdoutBuf);
                        reject(new Error(`Trích xuất 3D MoCap thất bại (mã ${code}): ${detail}`));
                    }
                });
            });

            if (cancelledByReason) {
                try { if (tmpVideo && fs.existsSync(tmpVideo)) fs.unlinkSync(tmpVideo); } catch (_) {}
                try { if (tmpOutJson && fs.existsSync(tmpOutJson)) fs.unlinkSync(tmpOutJson); } catch (_) {}
                return { success: false, cancelled: true, error: 'Đã hủy trích xuất 3D MoCap.' };
            }

            if (!fs.existsSync(tmpOutJson)) {
                return { success: false, error: 'Không tạo được tệp dữ liệu khớp xương 3D đầu ra.' };
            }
            const parsed = JSON.parse(fs.readFileSync(tmpOutJson, 'utf8'));
            try { if (tmpVideo && fs.existsSync(tmpVideo)) fs.unlinkSync(tmpVideo); } catch (_) {}
            try { if (tmpOutJson && fs.existsSync(tmpOutJson)) fs.unlinkSync(tmpOutJson); } catch (_) {}
            return { success: true, data: parsed };
        } catch (e) {
            try { if (tmpVideo && fs.existsSync(tmpVideo)) fs.unlinkSync(tmpVideo); } catch (_) {}
            try { if (tmpOutJson && fs.existsSync(tmpOutJson)) fs.unlinkSync(tmpOutJson); } catch (_) {}
            return { success: false, error: e.message || String(e) };
        }
    });

    // Trích xuất chính xác tư thế 3D toàn thân (20 khớp SMPL) từ ảnh tham chiếu bằng NLF NeurIPS 2024 (hỗ trợ Colab GPU & cục bộ)
    ipcMain.handle('mocap:extract-image-3d', async (event, { filePath, base64, buffer, filename, computeMode } = {}) => {
        const { spawn } = require('child_process');
        const os = require('os');
        let tmpImg = '';
        let tmpOutJson = '';
        try {
            const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e5)}`;
            let inputImgPath = (typeof filePath === 'string' && filePath.trim() && fs.existsSync(filePath.trim()))
                ? filePath.trim()
                : '';

            let imgBytes = null;
            if (!inputImgPath) {
                if (typeof base64 === 'string' && base64.trim()) {
                    const cleanB64 = base64.replace(/^data:[^;]+;base64,/, '');
                    imgBytes = Buffer.from(cleanB64, 'base64');
                } else if (buffer) {
                    imgBytes = Buffer.isBuffer(buffer)
                        ? buffer
                        : ArrayBuffer.isView(buffer)
                            ? Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength)
                            : Buffer.from(buffer);
                } else {
                    return { success: false, error: 'Thiếu ảnh tham chiếu đầu vào.' };
                }
            }

            const mocapSrc = resolveMocapScriptSource();
            if (!mocapSrc) {
                return { success: false, error: 'Không tìm thấy kịch bản trích xuất tư thế 3D.' };
            }

            const mode = (typeof computeMode === 'string' ? computeMode.trim().toLowerCase() : 'auto') || 'auto';
            if (mode === 'colab' || mode === 'auto') {
                const colabConn = await resolveActiveColabGpuEndpoint({ autoStart: mode === 'colab' });
                if (colabConn.ok && colabConn.mocap3dReady) {
                    const rawImg = imgBytes || fs.readFileSync(inputImgPath);
                    const scriptB64 = getMocapScriptBase64(mocapSrc);
                    const r = await fetch(`${colabConn.url}/mocap_image_3d`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            image_base64: rawImg.toString('base64'),
                            filename: String(filename || path.basename(inputImgPath || 'pose.jpg')),
                            mocap_script_base64: scriptB64
                        }),
                        signal: AbortSignal.timeout(180000)
                    });
                    if (r.ok) {
                        const j = await r.json();
                        if (j?.success && j?.data) {
                            return { success: true, data: j.data };
                        }
                        if (mode === 'colab') {
                            return { success: false, error: j?.error || 'Trích xuất tư thế 3D trên Colab GPU thất bại.' };
                        }
                    } else if (mode === 'colab') {
                        return { success: false, error: `Colab GPU trả về HTTP ${r.status}. Hãy khởi chạy lại GPU T4 nếu đang dùng phiên bản cũ.` };
                    }
                } else if (mode === 'colab') {
                    return { success: false, error: colabConn.error || 'Chưa kết nối được máy ảo Colab GPU.' };
                }
            }

            if (!inputImgPath) {
                const ext = path.extname(String(filename || 'pose.jpg')) || '.jpg';
                tmpImg = path.join(os.tmpdir(), `aitype_pose_in_${stamp}${ext}`);
                fs.writeFileSync(tmpImg, imgBytes);
                inputImgPath = tmpImg;
            }

            tmpOutJson = path.join(os.tmpdir(), `aitype_pose_out_${stamp}.json`);

            const { pythonBin, modelPath } = resolveMocapRuntime();

            const args = [
                mocapSrc.mode === 'stdin' ? '-' : mocapSrc.scriptPath,
                '--image', inputImgPath,
                '--out', tmpOutJson,
                '--model', modelPath
            ];

            await new Promise((resolve, reject) => {
                const child = spawn(pythonBin, args, {
                    windowsHide: true,
                    stdio: ['pipe', 'pipe', 'pipe'],
                    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' }
                });
                if (mocapSrc.mode === 'stdin' && child.stdin) {
                    child.stdin.write(mocapSrc.code, 'utf8');
                    child.stdin.end();
                }
                let stderrBuf = '';
                child.stderr.on('data', (chunk) => {
                    stderrBuf += chunk.toString('utf8');
                    if (stderrBuf.length > 6000) stderrBuf = stderrBuf.slice(-6000);
                });
                child.on('error', (err) => reject(err));
                child.on('close', (code) => {
                    if (code === 0) {
                        resolve();
                    } else {
                        const detail = extractMocapErrorSummary(stderrBuf);
                        reject(new Error(`Trích xuất tư thế 3D từ ảnh thất bại (mã ${code}): ${detail}`));
                    }
                });
            });

            if (!fs.existsSync(tmpOutJson)) {
                return { success: false, error: 'Không tạo được tệp dữ liệu tư thế 3D đầu ra.' };
            }
            const parsed = JSON.parse(fs.readFileSync(tmpOutJson, 'utf8'));
            try { if (tmpImg && fs.existsSync(tmpImg)) fs.unlinkSync(tmpImg); } catch (_) {}
            try { if (tmpOutJson && fs.existsSync(tmpOutJson)) fs.unlinkSync(tmpOutJson); } catch (_) {}
            return { success: true, data: parsed };
        } catch (e) {
            try { if (tmpImg && fs.existsSync(tmpImg)) fs.unlinkSync(tmpImg); } catch (_) {}
            try { if (tmpOutJson && fs.existsSync(tmpOutJson)) fs.unlinkSync(tmpOutJson); } catch (_) {}
            return { success: false, error: e.message || String(e) };
        }
    });

    // ─────────────────────────────────────────────────────────────
    // WAN 2.2 ANIMATE 1:1 (DWPose 3D -> Colab GPU, KHÔNG qua AI API)
    // ─────────────────────────────────────────────────────────────
    let activeWanAnimateTask = null;

    const resolveWanAnimateRunnerBase64 = () => {
        const candidates = [
            path.join(__dirname, '..', 'scripts', 'wan_animate_runner.py'),
            path.join(process.cwd(), 'electron', 'scripts', 'wan_animate_runner.py'),
            path.join(process.cwd(), 'scripts', 'wan_animate_runner.py')
        ];
        for (const p of candidates) {
            try {
                if (p && fs.existsSync(p)) {
                    return fs.readFileSync(p, 'utf8') ? Buffer.from(fs.readFileSync(p, 'utf8'), 'utf8').toString('base64') : '';
                }
            } catch (_) {}
        }
        return '';
    };

    ipcMain.handle('wan-animate:colab-status', async () => {
        try {
            const conn = await resolveActiveColabGpuEndpoint({ autoStart: false });
            if (conn && conn.ok) {
                return {
                    success: true,
                    connected: true,
                    url: conn.url,
                    gpu: conn.gpu,
                    wanAnimateReady: Boolean(conn.wanAnimateReady)
                };
            }
            return { success: true, connected: false, url: '', gpu: '', wanAnimateReady: false };
        } catch (e) {
            return { success: false, connected: false, error: e?.message || String(e) };
        }
    });

    ipcMain.handle('wan-animate:cancel', async () => {
        const task = activeWanAnimateTask;
        if (!task) return { success: true, cancelled: false };
        task.cancelled = true;
        if (task.abortController) {
            try { task.abortController.abort(); } catch (_) {}
        }
        if (task.baseUrl && task.taskId) {
            try {
                await fetch(`${task.baseUrl}/cancel_task/${encodeURIComponent(task.taskId)}`, {
                    method: 'POST',
                    signal: AbortSignal.timeout(5000)
                });
            } catch (_) {}
        }
        return { success: true, cancelled: true };
    });

    ipcMain.handle('wan-animate:run-colab', async (event, payload = {}) => {
        const {
            username,
            imageBase64,
            imageFilename,
            poseVideoBase64,
            mode,
            aspectRatio,
            resolution,
            prompt,
            steps,
            fps,
            seed
        } = payload || {};

        const sendProgress = (percent, stage, done = 0, total = 0, gpu = '') => {
            try {
                if (event?.sender && !event.sender.isDestroyed()) {
                    event.sender.send('wan-animate:progress', { percent, stage, done, total, gpu });
                }
            } catch (_) {}
        };

        try {
            if (!imageBase64 || !poseVideoBase64) {
                return { success: false, error: 'Thiếu ảnh nhân vật hoặc video khung xương DWPose 3D.' };
            }
            const runnerB64 = resolveWanAnimateRunnerBase64();
            if (!runnerB64) {
                return { success: false, error: 'Không tìm thấy kịch bản wan_animate_runner.py để gửi lên Colab GPU.' };
            }

            const abortController = new AbortController();
            const remoteCtx = { baseUrl: '', taskId: '', cancelled: false, abortController };
            activeWanAnimateTask = remoteCtx;

            const colabConn = await resolveActiveColabGpuEndpoint({
                autoStart: true,
                sendProgress,
                abortSignal: abortController.signal
            });
            if (remoteCtx.cancelled || colabConn?.cancelled) {
                return { success: false, cancelled: true, error: 'Đã hủy tác vụ Wan 2.2 Animate trên Colab GPU.' };
            }
            if (!colabConn || !colabConn.ok) {
                return {
                    success: false,
                    error: colabConn?.error || 'Chưa kết nối Colab GPU. Vui lòng bật Colab GPU trong Cài đặt > Plugins.'
                };
            }
            if (!colabConn.wanAnimateReady) {
                return {
                    success: false,
                    error: 'Phiên Colab GPU hiện tại đang chạy bản cũ chưa hỗ trợ Wan 2.2 Animate. Vui lòng vào Cài đặt > Plugins > Colab GPU bấm Dừng rồi Khởi chạy lại GPU.'
                };
            }

            remoteCtx.baseUrl = colabConn.url;
            const shortGpu = colabConn.gpu || 'Colab GPU';

            sendProgress(5, `[Colab ${shortGpu}] Đang gửi ảnh nhân vật & khung xương DWPose 3D lên GPU...`, 0, 0, shortGpu);

            const cleanImgB64 = String(imageBase64).includes(',') ? String(imageBase64).split(',')[1] : String(imageBase64);
            const cleanPoseB64 = String(poseVideoBase64).includes(',') ? String(poseVideoBase64).split(',')[1] : String(poseVideoBase64);

            const safeMode = ['fast_1_3b', 'turbo_14b', 'quality_14b', 'auto'].includes(String(mode || '').trim())
                ? String(mode).trim()
                : 'fast_1_3b';
            const cleanRes = String(resolution || '720p').trim();
            // Kem prefix mode:resolution de ngay ca khi phien Colab cu chua restart van tu dong nhan dung che do tang toc
            const wireResolution = cleanRes.includes(':') ? cleanRes : `${safeMode}:${cleanRes}`;

            const startRes = await fetch(`${colabConn.url}/wan_animate_async`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    image_base64: cleanImgB64,
                    image_filename: String(imageFilename || 'ref.png'),
                    pose_video_base64: cleanPoseB64,
                    runner_script_base64: runnerB64,
                    mode: safeMode,
                    aspect_ratio: String(aspectRatio || '9:16'),
                    resolution: wireResolution,
                    prompt: String(prompt || ''),
                    steps: Number(steps) || 0,
                    fps: Number(fps) || 0,
                    seed: Number(seed) || 42
                }),
                signal: AbortSignal.timeout(120000)
            });

            if (startRes.status === 404) {
                return {
                    success: false,
                    error: 'Phiên Colab GPU đang chạy bản cũ chưa có endpoint /wan_animate_async. Hãy Dừng và Khởi chạy lại Colab GPU trong Cài đặt > Plugins.'
                };
            }
            if (!startRes.ok) {
                const errTxt = await startRes.text().catch(() => '');
                return { success: false, error: `Colab từ chối tác vụ Wan 2.2 (${startRes.status}): ${errTxt.slice(0, 300)}` };
            }

            const startJson = await startRes.json();
            const taskId = String(startJson?.task_id || '').trim();
            if (!taskId) {
                return { success: false, error: 'Colab GPU không trả về task_id hợp lệ.' };
            }
            remoteCtx.taskId = taskId;

            // Poll tiến trình tối đa 40 phút (Wan 2.2 14B trên T4 có thể mất vài phút tải model lần đầu + render)
            const pollDeadline = Date.now() + 40 * 60 * 1000;
            let consecutiveNetErr = 0;

            while (Date.now() < pollDeadline) {
                if (remoteCtx.cancelled) {
                    return { success: false, cancelled: true, error: 'Đã hủy tác vụ Wan 2.2 Animate trên Colab GPU.' };
                }
                await new Promise((r) => setTimeout(r, 2500));
                if (remoteCtx.cancelled) {
                    return { success: false, cancelled: true, error: 'Đã hủy tác vụ Wan 2.2 Animate trên Colab GPU.' };
                }

                try {
                    const stRes = await fetch(`${colabConn.url}/status/${encodeURIComponent(taskId)}`, {
                        signal: AbortSignal.timeout(15000)
                    });
                    if (!stRes.ok) {
                        consecutiveNetErr++;
                        if (consecutiveNetErr >= 8) {
                            throw new Error(`Mất kết nối tới đường hầm Colab GPU (HTTP ${stRes.status}).`);
                        }
                        continue;
                    }
                    consecutiveNetErr = 0;
                    const stData = await stRes.json();
                    const st = String(stData?.status || '').toLowerCase();
                    if (st === 'cancelled') {
                        return { success: false, cancelled: true, error: 'Đã hủy tác vụ Wan 2.2 Animate.' };
                    }
                    if (st === 'error') {
                        return { success: false, error: String(stData?.message || 'Colab GPU Wan 2.2 Animate báo lỗi.') };
                    }
                    if (st === 'done') {
                        sendProgress(97, `[Colab ${shortGpu}] Đang tải video MP4 hoàn thiện về máy...`, 1, 1, shortGpu);
                        const dlRes = await fetch(`${colabConn.url}/wan_animate_result/${encodeURIComponent(taskId)}`, {
                            signal: AbortSignal.timeout(180000)
                        });
                        if (!dlRes.ok) {
                            return { success: false, error: `Không tải được video kết quả từ Colab (HTTP ${dlRes.status}).` };
                        }
                        const mp4ArrBuf = await dlRes.arrayBuffer();
                        const mp4Buf = Buffer.from(mp4ArrBuf);
                        if (mp4Buf.length < 1024) {
                            return { success: false, error: 'Video MP4 trả về từ Colab quá nhỏ hoặc hỏng.' };
                        }
                        const exportsDir = getExportsDir(username);
                        const outFile = path.join(exportsDir, `wan_animate_3d_${Date.now()}.mp4`);
                        fs.writeFileSync(outFile, mp4Buf);
                        sendProgress(100, 'Hoàn tất đắp da thịt 1:1 bằng Wan 2.2 Animate!', 1, 1, shortGpu);
                        return {
                            success: true,
                            filePath: outFile,
                            exportsDir,
                            sizeBytes: mp4Buf.length,
                            base64: mp4Buf.toString('base64'),
                            gpu: shortGpu
                        };
                    }

                    const pct = Number(stData?.progress) || 10;
                    const stage = String(stData?.stage || `[Colab ${shortGpu}] Đang chạy Wan 2.2 Animate...`);
                    sendProgress(pct, stage, Number(stData?.done) || 0, Number(stData?.total) || 0, shortGpu);
                } catch (pollErr) {
                    consecutiveNetErr++;
                    if (consecutiveNetErr >= 8) {
                        throw pollErr;
                    }
                }
            }

            return { success: false, error: 'Quá thời gian chờ render Wan 2.2 Animate trên Colab GPU (40 phút).' };
        } catch (err) {
            return { success: false, error: err?.message || String(err) };
        } finally {
            activeWanAnimateTask = null;
        }
    });

    // ─────────────────────────────────────────────────────────────
    // PROPS (đối tượng trong phòng)
    // ─────────────────────────────────────────────────────────────

    ipcMain.handle('props:list', async (_event, { username } = {}) => {
        try {
            const p = path.join(getProfileDir(username), 'props.json');
            return { success: true, data: readJson(p, []) };
        } catch (e) { return { success: false, error: e.message }; }
    });

    ipcMain.handle('props:save', async (_event, { username, props } = {}) => {
        try {
            const p = path.join(getProfileDir(username), 'props.json');
            writeJson(p, props);
            return { success: true };
        } catch (e) { return { success: false, error: e.message }; }
    });

    ipcMain.handle('props:upload', async (_event, { username, name, position, scale, buffer } = {}) => {
        try {
            const propDir = getAssetsDir(username, 'props');
            const safe    = name.replace(/[^a-zA-Z0-9_\-\.]/g, '_');
            const glbPath = path.join(propDir, `${safe}.glb`);
            if (buffer) fs.writeFileSync(glbPath, sanitizeGlbBuffer(Buffer.from(buffer)));

            const listPath = path.join(getProfileDir(username), 'props.json');
            const list = readJson(listPath, []);
            const entry = {
                id: `${safe}_${Date.now()}`, name, glbPath,
                position: position || { x: 0, y: 0, z: 0 },
                scale: scale || 1.0,
                addedAt: new Date().toISOString()
            };
            list.push(entry);
            writeJson(listPath, list);
            return { success: true, data: entry };
        } catch (e) { return { success: false, error: e.message }; }
    });

    ipcMain.handle('props:delete', async (_event, { username, id } = {}) => {
        try {
            const p = path.join(getProfileDir(username), 'props.json');
            let list = readJson(p, []);
            // Xoá file chỉ khi không còn prop nào khác dùng cùng GLB
            const entry = list.find(c => c.id === id);
            list = list.filter(c => c.id !== id);
            const stillUsed = list.some(c => c.glbPath === entry?.glbPath);
            if (!stillUsed && entry?.glbPath && fs.existsSync(entry.glbPath))
                fs.unlinkSync(entry.glbPath);
            writeJson(p, list);
            return { success: true };
        } catch (e) { return { success: false, error: e.message }; }
    });

    /** Lưu ảnh texture tuỳ chỉnh (do AI tạo hoặc người dùng tải lên) cho đối tượng 3D */
    ipcMain.handle('props:save-texture', async (_event, { username, propId, dataUrl } = {}) => {
        try {
            if (!dataUrl || typeof dataUrl !== 'string') {
                return { success: false, error: 'Thiếu dữ liệu ảnh texture' };
            }
            const texDir = getAssetsDir(username, 'textures');
            const safeProp = String(propId || 'prop').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 60);
            const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
            const extRaw = match ? match[1].toLowerCase() : 'png';
            const ext = extRaw === 'jpeg' ? 'jpg' : (extRaw === 'webp' ? 'webp' : 'png');
            const base64Body = match ? match[2] : dataUrl.replace(/^data:[^;]+;base64,/, '');
            const fileName = `tex_${safeProp}_${Date.now()}.${ext}`;
            const filePath = path.join(texDir, fileName);
            fs.writeFileSync(filePath, Buffer.from(base64Body, 'base64'));
            return { success: true, filePath };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    /** Đọc tệp ảnh texture đã lưu cho đối tượng 3D thành dataUrl */
    ipcMain.handle('props:read-texture', async (_event, { filePath } = {}) => {
        try {
            if (!filePath || !fs.existsSync(filePath)) {
                return { success: false, error: 'Không tìm thấy tệp texture: ' + filePath };
            }
            const buf = fs.readFileSync(filePath);
            const ext = path.extname(filePath).toLowerCase().replace('.', '');
            const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : (ext === 'webp' ? 'image/webp' : 'image/png');
            return { success: true, dataUrl: `data:${mime};base64,${buf.toString('base64')}` };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    let activeProp3dChild = null;
    let activeColabProp3dTask = null;
    let activeProp3dAgentReqId = '';

    const terminateActiveProp3d = (reason = 'cancelled') => {
        let killed = false;
        const proc = activeProp3dChild;
        if (proc) {
            activeProp3dChild = null;
            try {
                proc._cancelledReason = reason;
                if (!proc.killed && proc.exitCode === null) {
                    proc.kill('SIGTERM');
                    setTimeout(() => {
                        try { if (proc.exitCode === null && !proc.killed) proc.kill('SIGKILL'); } catch (_) {}
                    }, 700);
                }
                killed = true;
            } catch (_) {}
        }
        if (activeProp3dAgentReqId) {
            const reqIdToKill = activeProp3dAgentReqId;
            activeProp3dAgentReqId = '';
            try {
                const { cancelLocalCliAgent } = require('./local-cli-agent');
                if (cancelLocalCliAgent(reqIdToKill) > 0) {
                    killed = true;
                }
            } catch (_) {}
        }
        const remote = activeColabProp3dTask;
        if (remote) {
            remote.cancelled = true;
            activeColabProp3dTask = null;
            killed = true;
            if (remote.baseUrl && remote.taskId) {
                fetch(`${remote.baseUrl}/cancel_task/${encodeURIComponent(remote.taskId)}`, {
                    method: 'POST',
                    signal: AbortSignal.timeout(4000)
                }).catch(() => {});
            }
        }
        return killed;
    };

    ipcMain.handle('props:cancel-3d', async () => {
        const killed = terminateActiveProp3d('user');
        return { success: true, killed };
    });

    const resolveLocalProp3dPython = (spawnSync) => {
        const { pythonBin: mocapPy } = resolveMocapRuntime();
        const pyCandidates = Array.from(new Set([
            mocapPy,
            process.platform === 'win32' ? 'python' : 'python3',
            'python'
        ].filter(Boolean)));

        for (const checkExpr of [
            'import torch, cv2, numpy, scipy, PIL, trimesh, skimage, xatlas, transformers, diffusers',
            'import cv2, numpy, scipy, PIL, trimesh'
        ]) {
            for (const py of pyCandidates) {
                try {
                    const chk = spawnSync(py, ['-c', checkExpr], {
                        windowsHide: true,
                        timeout: 7000
                    });
                    if (chk.status === 0) return py;
                } catch (_) {}
            }
        }
        return mocapPy || pyCandidates[0] || 'python3';
    };

    /** Dựng mô hình đối tượng 3D .glb bằng AI Agent / Cloud AI Architect + Python Neural/CAD từ ảnh, video hoặc mô tả */
    ipcMain.handle('props:generate-3d', async (event, {
        username,
        name,
        prompt = '',
        mode = 'auto',
        aiModel = 'auto',
        aiProvider = 'auto',
        cliEngine = 'auto',
        cliModel = '',
        builderCode = '',
        metallicFactor = -1,
        roughnessFactor = -1,
        computeMode = 'auto',
        resolution = 0,
        maxFrames = 14,
        images = [],
        videoPath = '',
        videoBase64 = '',
        videoName = 'ref.mp4'
    } = {}) => {
        const { spawn, spawnSync } = require('child_process');
        const os = require('os');
        const tmpFiles = [];
        const tmpDirs = [];
        let tmpOutGlb = '';
        let cancelledByUser = false;

        const sendProgress = (percent, stage, done = 0, total = 0) => {
            if (event && event.sender && !event.sender.isDestroyed()) {
                event.sender.send('props:3d-progress', { type: 'progress', percent, stage, done, total });
            }
        };

        terminateActiveProp3d('superseded');

        try {
            const scriptSrc = resolveProp3dScriptSource();
            if (!scriptSrc) {
                return { success: false, error: 'Không tìm thấy chương trình Python electron/scripts/generate_prop_3d.py.' };
            }

            const imgList = Array.isArray(images) ? images : [];
            const hasVideoPath = typeof videoPath === 'string' && videoPath.trim() && fs.existsSync(videoPath.trim());
            const hasVideoB64 = typeof videoBase64 === 'string' && videoBase64.trim().length > 0;
            const hasBuilderCode = typeof builderCode === 'string' && builderCode.trim().length > 0;
            const hasPromptText = typeof prompt === 'string' && prompt.trim().length > 0;
            const normalizedProvider = String(aiProvider || 'auto').trim().toLowerCase();

            if (imgList.length === 0 && !hasVideoPath && !hasVideoB64 && !hasBuilderCode && !(hasPromptText && normalizedProvider === 'ai_agent')) {
                return { success: false, error: 'Vui lòng đính kèm ít nhất 1 ảnh, video tham chiếu hoặc mô tả bằng chữ.' };
            }

            const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e5)}`;
            const safePropName = String(name || 'Do_vat_AI').trim() || `Do_vat_AI_${stamp}`;
            const safeFile = safePropName.replace(/[^a-zA-Z0-9_\-\.]/g, '_').slice(0, 64) || 'prop_ai';
            const computePref = String(computeMode || 'auto').trim().toLowerCase();

            let glbBuffer = null;
            let usedBackend = 'local';
            let meshStats = {};

            // Ghi sẵn ảnh & video vào file tạm nếu cần dùng cho AI Agent Plugin hoặc Python cục bộ
            const writeInputsToTemp = (targetDir) => {
                const writtenImgPaths = [];
                const writtenViewTags = [];
                for (let i = 0; i < imgList.length; i++) {
                    const it = imgList[i];
                    if (!it || typeof it.base64 !== 'string' || !it.base64.trim()) continue;
                    const extRaw = String(it.mimeType || '').includes('jpeg') ? '.jpg' : (String(it.mimeType || '').includes('webp') ? '.webp' : '.png');
                    const imgP = path.join(targetDir, `aitype_prop3d_in_${stamp}_${i}${extRaw}`);
                    const cleanB64 = it.base64.includes(',') ? it.base64.split(',')[1] : it.base64;
                    fs.writeFileSync(imgP, Buffer.from(cleanB64, 'base64'));
                    writtenImgPaths.push(imgP);
                    writtenViewTags.push(String(it.viewAngle || 'auto'));
                    tmpFiles.push(imgP);
                }

                let localVideoPath = hasVideoPath ? videoPath.trim() : '';
                if (!localVideoPath && hasVideoB64) {
                    const vext = path.extname(String(videoName || 'ref.mp4')) || '.mp4';
                    localVideoPath = path.join(targetDir, `aitype_prop3d_vid_${stamp}${vext}`);
                    const cleanVB64 = videoBase64.includes(',') ? videoBase64.split(',')[1] : videoBase64;
                    fs.writeFileSync(localVideoPath, Buffer.from(cleanVB64, 'base64'));
                    tmpFiles.push(localVideoPath);
                }
                return { writtenImgPaths, writtenViewTags, localVideoPath };
            };

            // ── NHÁNH AI AGENT PLUGIN (AGY CLI / Claude CLI trực tiếp dựng/điều phối 3D) ──
            if (normalizedProvider === 'ai_agent' && !hasBuilderCode && computePref !== 'colab') {
                const { runLocalCliAgentInternal, detectLocalClis } = require('./local-cli-agent');
                const clis = await detectLocalClis(false);
                if (clis?.agy?.installed || clis?.claude?.installed) {
                    const agentWorkDir = path.join(os.tmpdir(), `aitype_prop3d_agent_${stamp}`);
                    fs.mkdirSync(agentWorkDir, { recursive: true });
                    tmpDirs.push(agentWorkDir);

                    const { writtenImgPaths, writtenViewTags, localVideoPath } = writeInputsToTemp(agentWorkDir);
                    const agentOutGlb = path.join(agentWorkDir, `${safeFile}_out.glb`);
                    const chosenPy = resolveLocalProp3dPython(spawnSync);
                    const ai3dLibsDir = resolveAi3dLibsDir();

                    let agentScriptPath = scriptSrc.scriptPath || '';
                    if (!agentScriptPath && scriptSrc.code) {
                        agentScriptPath = path.join(agentWorkDir, 'generate_prop_3d.py');
                        fs.writeFileSync(agentScriptPath, scriptSrc.code, 'utf8');
                    }

                    const agentReqId = `prop3d_${stamp}`;
                    activeProp3dAgentReqId = agentReqId;
                    sendProgress(14, '[AI Agent Plugin] Đang phân tích ảnh/mô tả & lập kế hoạch dựng 3D...', 0, 1);

                    const imgsDesc = writtenImgPaths.length > 0
                        ? writtenImgPaths.map((p, idx) => `  - Ảnh ${idx + 1}: "${p}" (tag góc hiện tại: ${writtenViewTags[idx] || 'auto'})`).join('\n')
                        : '  (Không có ảnh tĩnh)';
                    const vidDesc = localVideoPath ? `"${localVideoPath}"` : '(Không có video)';
                    const pbrHint = (Number(metallicFactor) >= 0 || Number(roughnessFactor) >= 0)
                        ? `Metallic=${Number(metallicFactor) >= 0 ? metallicFactor : 0.04}, Roughness=${Number(roughnessFactor) >= 0 ? roughnessFactor : 0.62}`
                        : 'Tự chọn realistic metallicFactor & roughnessFactor phù hợp chất liệu';

                    const agentPrompt = [
                        `Nhiệm vụ: Dựng mô hình 3D định dạng glTF 2.0 (.glb) chất lượng cao và lưu CHÍNH XÁC tại: "${agentOutGlb}".`,
                        `Tên đối tượng: "${safePropName}"`,
                        `Mô tả yêu cầu: "${String(prompt || safePropName).trim()}"`,
                        `Chế độ: ${mode || 'auto'}`,
                        `Ảnh tham chiếu:\n${imgsDesc}`,
                        `Video tham chiếu: ${vidDesc}`,
                        `Python runtime sẵn thư viện (trimesh, numpy, torch, PIL, cv2, xatlas): "${chosenPy}"`,
                        `Script 3D đa năng có sẵn (--exec-builder & --ai-model hunyuan): "${agentScriptPath}"`,
                        ai3dLibsDir ? `Thư mục AI 3D libs (--ai3d-libs): "${ai3dLibsDir}"` : '',
                        `Thông số PBR gợi ý: ${pbrHint}`,
                        ``,
                        `HƯỚNG DẪN THỰC THI BẮT BUỘC:`,
                        `1. Nếu có ảnh đính kèm, hãy MỞ VÀ QUAN SÁT TRỰC TIẾP các tệp ảnh bằng công cụ đọc ảnh để hiểu chính xác cấu tạo, tỷ lệ, màu sắc và góc chụp thực tế (front/left/back/right).`,
                        `2. Chọn chiến lược tối ưu nhất:`,
                        `   - CHIẾN LƯỢC A (Parametric CAD Python - dùng cho kiến trúc, nội thất, bàn ghế, thiết bị, vũ khí cứng, hình khối cơ học, hoặc khi CHỈ có mô tả chữ không có ảnh):`,
                        `     Viết một script Python hoàn chỉnh tại "${path.join(agentWorkDir, 'build_cad.py')}" định nghĩa hàm \`build_prop_mesh()\` trả về \`trimesh.Scene\` gồm các khối thành phần chi tiết sắc nét có màu/PBR chân thực (hoặc ghép nhiều primitive bo vát mượt, chân thực theo ảnh/mô tả). Sau đó thực thi:`,
                        `     \`"${chosenPy}" "${agentScriptPath}" --exec-builder "${path.join(agentWorkDir, 'build_cad.py')}" --out "${agentOutGlb}"\``,
                        `   - CHIẾN LƯỢC B (Multi-View Neural Hunyuan3D-2mv + xatlas - dùng cho nhân vật, động vật, thú bông, tượng hữu cơ, đối tượng điêu khắc phức tạp nhiều họa tiết từ ảnh/video):`,
                        `     * Nếu có ảnh nhưng THIẾU các góc nhìn (chỉ có 1 ảnh hoặc thiếu mặt sau/trái/phải) và mode không phải 'relief', nếu bạn có công cụ sinh ảnh/chỉnh ảnh hãy tạo thêm ảnh turnaround góc còn thiếu cùng nhân vật/nền trung tính trắng vào "${agentWorkDir}/view_*.png".`,
                        `     * Xác định lại chính xác \`--view-tags\` (front/left/back/right) theo đúng nội dung bạn nhìn thấy trong từng ảnh rồi chạy:`,
                        `     \`"${chosenPy}" "${agentScriptPath}" --out "${agentOutGlb}" --ai-model hunyuan --allow-network ${ai3dLibsDir ? `--ai3d-libs "${ai3dLibsDir}" ` : ''}--images <danh_sach_anh> --view-tags <front|left|back|right> ${localVideoPath ? `--video "${localVideoPath}"` : ''}\``,
                        `3. TỰ KIỂM TRA CHẤT LƯỢNG: Xác nhận file "${agentOutGlb}" đã tồn tại, dung lượng > 500 bytes, đúng header glTF 2.0, đứng trên mặt sàn Y=0 và kích thước ~0.96m.`,
                        `4. Sau khi hoàn tất, trả lời ngắn gọn kết quả dạng JSON {"ok": true, "strategy": "...", "triangles": ...}.`
                    ].filter(Boolean).join('\n');

                    let lastProgressPush = 0;
                    let streamedAcc = '';
                    const agentRes = await runLocalCliAgentInternal({
                        requestId: agentReqId,
                        engine: String(cliEngine || 'auto'),
                        model: String(cliModel || ''),
                        prompt: agentPrompt,
                        systemInstructions: 'Bạn là Kỹ sư Đồ họa 3D & CAD AI cao cấp. Luôn kiểm tra trực tiếp ảnh tham chiếu, thực thi lệnh thực tế để tạo tệp .glb chuẩn xác nhất và tự kiểm chứng tệp đầu ra trước khi kết thúc.',
                        skipTTS: true,
                        disableThinking: false,
                        timeoutMs: 420000,
                        extraDirs: [agentWorkDir, path.dirname(agentScriptPath), ai3dLibsDir].filter(Boolean)
                    }, {
                        onDelta: (chunk) => {
                            streamedAcc += chunk;
                            const now = Date.now();
                            if (now - lastProgressPush > 900) {
                                lastProgressPush = now;
                                const lines = streamedAcc.trim().split(/\r?\n/).filter(Boolean);
                                const tail = (lines[lines.length - 1] || '').replace(/[`*#]/g, '').trim().slice(0, 90);
                                const pct = Math.min(86, 20 + Math.round((streamedAcc.length / 4000) * 60));
                                sendProgress(pct, tail ? `[AI Agent] ${tail}` : '[AI Agent Plugin] Đang dựng mô hình 3D...', 0, 1);
                            }
                        }
                    });

                    const wasCancelledOrSuperseded = activeProp3dAgentReqId !== agentReqId;
                    if (activeProp3dAgentReqId === agentReqId) {
                        activeProp3dAgentReqId = '';
                    }
                    if (wasCancelledOrSuperseded || agentRes?.aborted) {
                        return { success: false, cancelled: true, error: 'Đã hủy dựng mô hình 3D.' };
                    }

                    if (fs.existsSync(agentOutGlb) && fs.statSync(agentOutGlb).size > 128) {
                        const probeBuf = fs.readFileSync(agentOutGlb);
                        if (probeBuf.length >= 20 && probeBuf.slice(0, 4).toString('ascii') === 'glTF') {
                            glbBuffer = probeBuf;
                            usedBackend = `ai-agent-${agentRes?.engine || 'cli'}`;
                        }
                    }

                    if (!glbBuffer) {
                        return {
                            success: false,
                            error: agentRes?.error
                                ? `AI Agent Plugin chưa hoàn thành mô hình 3D: ${agentRes.error}`
                                : 'AI Agent Plugin chưa xuất được tệp .GLB hợp lệ. Vui lòng thử lại hoặc chuyển sang chế độ khác.'
                        };
                    }
                } else {
                    return {
                        success: false,
                        error: 'Chưa cài đặt AGY CLI hoặc Claude CLI cho AI Agent Plugin. Vui lòng kiểm tra trong Cài đặt -> Plugins.'
                    };
                }
            }

            // ── NHÁNH COLAB GPU (nếu được chọn hoặc auto khi Colab đang bật) ──
            if (!glbBuffer && (computePref === 'colab' || computePref === 'auto')) {
                const colabConn = await resolveActiveColabGpuEndpoint({
                    autoStart: computePref === 'colab',
                    sendProgress
                });

                if (colabConn.ok && colabConn.prop3dReady) {
                    const remoteCtx = { baseUrl: colabConn.url, taskId: '', cancelled: false };
                    activeColabProp3dTask = remoteCtx;
                    const shortGpu = colabConn.gpu || 'Tesla T4';

                    try {
                        sendProgress(6, `[Colab ${shortGpu}] Đang gửi ảnh/video lên Colab GPU...`, 0, 1);
                        const scriptB64 = getMocapScriptBase64(scriptSrc);
                        const payloadImages = imgList
                            .filter((it) => it && typeof it.base64 === 'string' && it.base64.trim())
                            .map((it, idx) => ({
                                data_base64: it.base64.includes(',') ? it.base64.split(',')[1] : it.base64,
                                filename: it.name || `ref_${idx}.png`,
                                view_tag: String(it.viewAngle || 'auto')
                            }));

                        let ai3dLibsFiles = [];
                        const libsDir = resolveAi3dLibsDir();
                        if (libsDir) {
                            const walkLibs = (dir, relBase = '') => {
                                for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                                    if (entry.name === '__pycache__' || entry.name.endsWith('.pyc')) continue;
                                    const full = path.join(dir, entry.name);
                                    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
                                    if (entry.isDirectory()) {
                                        walkLibs(full, rel);
                                    } else if (entry.isFile() && /\.(py|yaml|json|txt)$/i.test(entry.name)) {
                                        ai3dLibsFiles.push({
                                            rel_path: rel,
                                            data_base64: fs.readFileSync(full).toString('base64')
                                        });
                                    }
                                }
                            };
                            try { walkLibs(libsDir); } catch (_) {}
                        }

                        let vidB64 = '';
                        if (hasVideoB64) {
                            vidB64 = videoBase64.includes(',') ? videoBase64.split(',')[1] : videoBase64;
                        } else if (hasVideoPath) {
                            vidB64 = fs.readFileSync(videoPath.trim()).toString('base64');
                        }

                        const startRes = await fetch(`${colabConn.url}/prop_3d_generate_async`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                images: payloadImages,
                                video_base64: vidB64 || null,
                                video_filename: videoName || (hasVideoPath ? path.basename(videoPath) : 'ref.mp4'),
                                prop_script_base64: scriptB64,
                                ai3d_libs_files: ai3dLibsFiles,
                                prompt: String(prompt || ''),
                                mode: String(mode || 'auto'),
                                ai_model: String(aiModel || 'auto'),
                                resolution: Number(resolution) || 0,
                                max_frames: Number(maxFrames) || 14,
                                allow_network: true,
                                ...(hasBuilderCode ? { builder_code: String(builderCode) } : {}),
                                ...(Number(metallicFactor) >= 0 ? { metallic: Number(metallicFactor) } : {}),
                                ...(Number(roughnessFactor) >= 0 ? { roughness: Number(roughnessFactor) } : {})
                            }),
                            signal: AbortSignal.timeout(120000)
                        });

                        if (!startRes.ok) {
                            const errTxt = await startRes.text().catch(() => '');
                            throw new Error(`Colab GPU trả về HTTP ${startRes.status}: ${errTxt.slice(0, 220)}`);
                        }
                        const startJson = await startRes.json();
                        if (!startJson?.task_id) {
                            throw new Error('Colab GPU không trả về mã tác vụ dựng 3D.');
                        }
                        remoteCtx.taskId = String(startJson.task_id);

                        const deadline = Date.now() + 8 * 60 * 1000;
                        let pollFailures = 0;
                        while (Date.now() < deadline) {
                            if (remoteCtx.cancelled) {
                                return { success: false, cancelled: true, error: 'Đã hủy dựng mô hình 3D trên Colab GPU.' };
                            }
                            await new Promise((r) => setTimeout(r, 1100));
                            if (remoteCtx.cancelled) {
                                return { success: false, cancelled: true, error: 'Đã hủy dựng mô hình 3D trên Colab GPU.' };
                            }
                            const stResp = await fetch(`${colabConn.url}/status/${encodeURIComponent(remoteCtx.taskId)}`, {
                                signal: AbortSignal.timeout(15000)
                            });
                            if (!stResp.ok) {
                                pollFailures++;
                                if (pollFailures >= 5) throw new Error(`Mất kết nối tới Colab GPU (HTTP ${stResp.status}).`);
                                continue;
                            }
                            pollFailures = 0;
                            const st = await stResp.json();
                            const stGpu = formatShortGpuName(st?.gpu || shortGpu);
                            if (st?.status === 'cancelled') {
                                return { success: false, cancelled: true, error: 'Đã hủy dựng mô hình 3D trên Colab GPU.' };
                            }
                            if (st?.status === 'error') {
                                throw new Error(st?.message || 'Colab GPU dựng 3D thất bại.');
                            }
                            if (st?.status === 'done') {
                                sendProgress(94, `[Colab ${stGpu}] Đang tải mô hình GLB về máy...`, 1, 1);
                                const dlResp = await fetch(`${colabConn.url}/prop_3d_result/${encodeURIComponent(remoteCtx.taskId)}`, {
                                    signal: AbortSignal.timeout(90000)
                                });
                                if (!dlResp.ok) {
                                    throw new Error(`Không tải được tệp GLB từ Colab (HTTP ${dlResp.status}).`);
                                }
                                glbBuffer = Buffer.from(await dlResp.arrayBuffer());
                                usedBackend = `Colab ${stGpu}`;
                                break;
                            }
                            const pct = typeof st?.progress === 'number' ? st.progress : 15;
                            const stageTxt = st?.stage ? `[Colab ${stGpu}] ${st.stage}` : `[Colab ${stGpu}] Đang dựng lưới 3D...`;
                            sendProgress(pct, stageTxt, Number(st?.done) || 0, Number(st?.total) || 1);
                        }
                        if (!glbBuffer) {
                            throw new Error('Quá thời gian chờ Colab GPU dựng mô hình 3D.');
                        }
                    } catch (colabErr) {
                        if (computePref === 'colab') {
                            throw colabErr;
                        }
                        sendProgress(8, 'Chuyển sang dựng mô hình 3D cục bộ...', 0, 1);
                    } finally {
                        if (activeColabProp3dTask === remoteCtx) {
                            activeColabProp3dTask = null;
                        }
                    }
                } else if (computePref === 'colab') {
                    return {
                        success: false,
                        error: colabConn.ok
                            ? 'Phiên Colab GPU hiện tại chưa bật API dựng Đối tượng 3D. Vui lòng khởi chạy lại Colab GPU trong Cài đặt > Plugins hoặc chọn chế độ Cục bộ.'
                            : (colabConn.error || 'Chưa kết nối được Google Colab GPU.')
                    };
                }
            }

            // ── NHÁNH CỤC BỘ (generate_prop_3d.py) ──
            if (!glbBuffer) {
                const chosenPy = resolveLocalProp3dPython(spawnSync);

                const { writtenImgPaths, writtenViewTags, localVideoPath } = writeInputsToTemp(os.tmpdir());

                let localBuilderPath = '';
                if (hasBuilderCode) {
                    localBuilderPath = path.join(os.tmpdir(), `aitype_prop3d_builder_${stamp}.py`);
                    fs.writeFileSync(localBuilderPath, String(builderCode), 'utf8');
                    tmpFiles.push(localBuilderPath);
                }

                tmpOutGlb = path.join(os.tmpdir(), `aitype_prop3d_out_${stamp}.glb`);
                tmpFiles.push(tmpOutGlb);

                const args = [
                    scriptSrc.mode === 'stdin' ? '-' : scriptSrc.scriptPath,
                    '--out', tmpOutGlb,
                    '--mode', String(mode || 'auto'),
                    '--ai-model', String(aiModel || 'auto'),
                    '--max-frames', String(Number(maxFrames) || 14),
                    '--allow-network'
                ];
                if (localBuilderPath) {
                    args.push('--exec-builder', localBuilderPath);
                }
                if (Number(metallicFactor) >= 0) {
                    args.push('--metallic', String(Number(metallicFactor)));
                }
                if (Number(roughnessFactor) >= 0) {
                    args.push('--roughness', String(Number(roughnessFactor)));
                }
                if (writtenImgPaths.length > 0) {
                    args.push('--images', ...writtenImgPaths);
                    args.push('--view-tags', ...writtenViewTags);
                }
                const ai3dLibsDir = resolveAi3dLibsDir();
                if (ai3dLibsDir) {
                    args.push('--ai3d-libs', ai3dLibsDir);
                }
                if (localVideoPath) {
                    args.push('--video', localVideoPath);
                }
                if (prompt) {
                    args.push('--prompt', String(prompt));
                }
                if (Number(resolution) > 0) {
                    args.push('--resolution', String(Math.round(Number(resolution))));
                }

                let cancelledByReason = '';
                await new Promise((resolve, reject) => {
                    const child = spawn(chosenPy, args, {
                        windowsHide: true,
                        stdio: ['pipe', 'pipe', 'pipe'],
                        env: {
                            ...process.env,
                            PYTHONIOENCODING: 'utf-8',
                            PYTHONUNBUFFERED: '1',
                            ...(ai3dLibsDir ? { AITYPE_AI3D_LIBS_DIR: ai3dLibsDir } : {})
                        }
                    });
                    activeProp3dChild = child;
                    if (scriptSrc.mode === 'stdin' && child.stdin) {
                        child.stdin.write(scriptSrc.code, 'utf8');
                        child.stdin.end();
                    }

                    let stdoutBuf = '';
                    let stderrBuf = '';

                    child.stdout.on('data', (chunk) => {
                        stdoutBuf += chunk.toString('utf8');
                        const lines = stdoutBuf.split(/\r?\n/);
                        stdoutBuf = lines.pop() || '';
                        for (const line of lines) {
                            const trimmed = line.trim();
                            if (!trimmed.startsWith('{')) continue;
                            try {
                                const msg = JSON.parse(trimmed);
                                if (msg?.type === 'progress') {
                                    sendProgress(msg.percent, msg.stage, msg.done, msg.total);
                                } else if (msg?.type === 'result') {
                                    meshStats = {
                                        vertexCount: msg.vertexCount || 0,
                                        triangleCount: msg.triangleCount || 0
                                    };
                                }
                            } catch (_) {}
                        }
                    });

                    child.stderr.on('data', (chunk) => {
                        stderrBuf += chunk.toString('utf8');
                        if (stderrBuf.length > 6000) stderrBuf = stderrBuf.slice(-6000);
                    });

                    child.on('error', (err) => {
                        if (activeProp3dChild === child) activeProp3dChild = null;
                        reject(err);
                    });

                    child.on('close', (code) => {
                        if (activeProp3dChild === child) activeProp3dChild = null;
                        if (child._cancelledReason) {
                            cancelledByReason = child._cancelledReason;
                            resolve();
                        } else if (code === 0) {
                            resolve();
                        } else {
                            const detail = extractMocapErrorSummary(stderrBuf, stdoutBuf);
                            reject(new Error(`Dựng mô hình 3D thất bại (mã ${code}): ${detail}`));
                        }
                    });
                });

                if (cancelledByReason) {
                    return { success: false, cancelled: true, error: 'Đã hủy dựng mô hình 3D.' };
                }

                if (!fs.existsSync(tmpOutGlb)) {
                    return { success: false, error: 'Không tạo được tệp GLB đầu ra.' };
                }
                glbBuffer = fs.readFileSync(tmpOutGlb);
                usedBackend = 'local-python';
            }

            // Chuẩn hóa GLB và lưu vĩnh viễn vào assets/props của profile
            sendProgress(96, 'Đang chuẩn hóa hình học GLB và lưu vào kho đối tượng...', 1, 1);
            const sanitizedGlb = sanitizeGlbBuffer(glbBuffer);
            const propDir = getAssetsDir(username, 'props');
            const finalFileName = `${safeFile}_${stamp}.glb`;
            const destGlbPath = path.join(propDir, finalFileName);
            fs.writeFileSync(destGlbPath, sanitizedGlb);

            const listPath = path.join(getProfileDir(username), 'props.json');
            const list = readJson(listPath, []);
            const entry = {
                id: `${safeFile}_${stamp}`,
                name: safePropName,
                glbPath: destGlbPath,
                position: { x: 0, y: 0, z: 0 },
                scale: 1.0,
                addedAt: new Date().toISOString()
            };
            list.push(entry);
            writeJson(listPath, list);

            sendProgress(100, 'Hoàn tất dựng mô hình 3D!', 1, 1);
            return {
                success: true,
                data: entry,
                meta: {
                    computeBackend: usedBackend,
                    ...meshStats
                }
            };
        } catch (err) {
            return { success: false, error: err?.message || String(err) };
        } finally {
            for (const f of tmpFiles) {
                try { if (f && fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {}
            }
            for (const d of tmpDirs) {
                try { if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true }); } catch (_) {}
            }
        }
    });

    // ─────────────────────────────────────────────────────────────
    // INVENTORY (danh sách item user sở hữu)
    // ─────────────────────────────────────────────────────────────

    ipcMain.handle('inventory:get', async (_event, { username } = {}) => {
        try {
            const p = path.join(getProfileDir(username), 'inventory.json');
            return { success: true, data: readJson(p, { items: [] }) };
        } catch (e) { return { success: false, error: e.message }; }
    });

    ipcMain.handle('inventory:add-item', async (_event, { username, item } = {}) => {
        try {
            const p = path.join(getProfileDir(username), 'inventory.json');
            const inv = readJson(p, { items: [] });
            inv.items.push({ ...item, addedAt: new Date().toISOString() });
            writeJson(p, inv);
            return { success: true, data: inv };
        } catch (e) { return { success: false, error: e.message }; }
    });

    ipcMain.handle('inventory:remove-item', async (_event, { username, itemId } = {}) => {
        try {
            const p = path.join(getProfileDir(username), 'inventory.json');
            const inv = readJson(p, { items: [] });
            inv.items = inv.items.filter(i => i.id !== itemId);
            writeJson(p, inv);
            return { success: true, data: inv };
        } catch (e) { return { success: false, error: e.message }; }
    });

    // ─────────────────────────────────────────────────────────────
    // LEGACY — giữ tương thích với code cũ
    // ─────────────────────────────────────────────────────────────

    /** @deprecated dùng character:save thay thế */
    ipcMain.handle('profile:save', async (_event, { username, profile } = {}) => {
        try {
            const safe = (username || 'admin').replace(/[^a-zA-Z0-9_\-\.]/g, '_');
            const dir = getProfileDir(safe);
            const now = new Date().toISOString();

            // Merge character fields nếu có
            const charPath = path.join(dir, 'character.json');
            const existingChar = readJson(charPath, { ...DEFAULT_CHARACTER });
            const charData = { ...existingChar, ...(profile?.character || {}), updatedAt: now };
            writeJson(charPath, charData);

            // Merge room fields nếu có
            const roomPath = path.join(dir, 'room.json');
            const existingRoom = readJson(roomPath, { ...DEFAULT_ROOM });
            const roomData = { ...existingRoom, ...(profile?.scene || profile?.room || {}), updatedAt: now };
            writeJson(roomPath, roomData);

            // Cập nhật profile.json
            const profilePath = path.join(dir, 'profile.json');
            const base = readJson(profilePath, { username: safe, createdAt: now });
            const updatedProfile = { ...base, ...profile, character: charData, scene: roomData, room: roomData, updatedAt: now };
            writeJson(profilePath, updatedProfile);

            return { success: true, data: updatedProfile };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    /** @deprecated dùng character:upload-glb thay thế */
    ipcMain.handle('profile:save-character-glb', async (_event, { username, buffer } = {}) => {
        // Forward sang handler mới
        return ipcMain.emit
            ? { success: false, error: 'use character:upload-glb' }
            : { success: false, error: 'forward failed' };
    });

    /** @deprecated dùng asset:read-glb thay thế */
    ipcMain.handle('profile:read-glb', async (_event, { filePath } = {}) => {
        try {
            if (!filePath || !fs.existsSync(filePath))
                return { success: false, error: 'File không tồn tại' };
            const buffer = ensureGlbFileSanitized(filePath);
            const exactAb = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
            return { success: true, buffer: exactAb };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('profile:check-character-glb', async (_event, { username } = {}) => {
        try {
            const charPath = path.join(getProfileDir(username), 'character.json');
            const char = readJson(charPath, null);
            if (char?.glbPath && fs.existsSync(char.glbPath))
                return { success: true, exists: true, glbPath: char.glbPath };
            return { success: true, exists: false };
        } catch (e) {
            return { success: false, exists: false, error: e.message };
        }
    });

    console.log('[LocalProfiles] All IPC handlers registered ✅');
}

module.exports = { registerProfileHandlers };

const { ipcMain, dialog, app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const https = require('https');

let sqlite3;
try {
    sqlite3 = require('sqlite3').verbose();
} catch (e) {
    try {
        sqlite3 = require('../node_modules/sqlite3').verbose();
    } catch (e2) {
        console.error('[local-articles] Không thể tải thư viện sqlite3:', e2);
    }
}

const articlesDbInstances = {};
let activeLocalUsername = 'admin';

function setActiveLocalUsername(username) {
    if (username && typeof username === 'string' && username.trim() && username !== 'all') {
        activeLocalUsername = username.trim();
    }
}

function getActiveLocalUsername() {
    return activeLocalUsername || 'admin';
}

function sanitizeUsername(username) {
    if (!username || typeof username !== 'string') return 'admin';
    const clean = username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '_');
    return clean || 'admin';
}

function getArticlesDbDir() {
    let documentsPath;
    try {
        if (app && app.getPath) {
            documentsPath = app.getPath('documents');
        }
    } catch (e) {}
    if (!documentsPath) {
        documentsPath = path.join(require('os').homedir(), 'Documents');
    }
    const dbDir = path.join(documentsPath, 'ai.type', 'data');
    if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
    }
    return dbDir;
}

function getArticlesDbPath(username = 'admin') {
    const sanitized = sanitizeUsername(username);
    const dbDir = getArticlesDbDir();
    if (sanitized === 'admin') {
        const adminPath = path.join(dbDir, 'articles_admin.sqlite');
        if (fs.existsSync(adminPath)) {
            return adminPath;
        }
        const legacyPath = path.join(dbDir, 'articles.sqlite');
        if (fs.existsSync(legacyPath)) {
            return legacyPath;
        }
        return adminPath;
    }
    return path.join(dbDir, `articles_${sanitized}.sqlite`);
}

function canonicalizeLocalDomainKey(rawDomain) {
    const raw = String(rawDomain || '').trim();
    if (!raw) return '';
    if (
        !/\s/.test(raw) &&
        (/^https?:\/\//i.test(raw) || /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/.*)?$/i.test(raw))
    ) {
        const stripped = raw
            .replace(/^https?:\/\//i, '')
            .replace(/^www\./i, '')
            .replace(/\/+$/, '')
            .toLowerCase();
        if (stripped) return stripped;
    }
    return raw;
}

function localDomainMatchKey(rawDomain) {
    return canonicalizeLocalDomainKey(rawDomain).toLowerCase();
}

function loadSyncedBackupCanonicalDomains(sanitizedUser) {
    const set = new Set();
    try {
        const backupDir = path.join(getArticlesDbDir(), 'backup');
        if (!fs.existsSync(backupDir)) return set;
        const safePrefix = sanitizeUsername(sanitizedUser || 'admin');
        const re = new RegExp(`^${safePrefix}_domain_[a-zA-Z0-9_-]+\\.json$`, 'i');
        const files = fs.readdirSync(backupDir).filter((f) => re.test(f));
        for (const f of files) {
            try {
                const parsed = JSON.parse(fs.readFileSync(path.join(backupDir, f), 'utf8'));
                if (Array.isArray(parsed)) {
                    for (const item of parsed) {
                        const k = localDomainMatchKey(item && item.domain);
                        if (k) set.add(k);
                    }
                }
            } catch (_) {}
        }
    } catch (_) {}
    return set;
}

function deduplicateLocalDomainsInDb(dbInstance, targetUser = 'admin') {
    const safeUser = sanitizeUsername(targetUser || getActiveLocalUsername() || 'admin');
    return new Promise((resolve) => {
        if (!dbInstance) return resolve(0);
        dbInstance.all('SELECT * FROM local_domains', [], (err, rows) => {
            if (err || !Array.isArray(rows) || rows.length === 0) {
                return resolve(0);
            }

            const syncedBackupSet = loadSyncedBackupCanonicalDomains(safeUser);
            const keysToDelete = new Set();
            const groups = new Map();

            for (const r of rows) {
                const rawDom = String(r.domain || '').trim();
                const canonical = canonicalizeLocalDomainKey(rawDom);
                const matchKey = localDomainMatchKey(rawDom);
                if (!canonical || !matchKey) {
                    if (rawDom) keysToDelete.add(rawDom);
                    continue;
                }

                let extra = {};
                let hasSyncId = false;
                if (r.extra_json) {
                    try {
                        extra = JSON.parse(r.extra_json) || {};
                        hasSyncId = !!(extra && extra._id);
                    } catch (_) {
                        extra = {};
                    }
                }

                // Loại bỏ các bản ghi tàn dư có tiền tố http(s):// được nạp tự động từ file mẫu cũ
                // khi người dùng đã đồng bộ danh sách domain thực tế về máy.
                if (
                    !hasSyncId &&
                    /^https?:\/\//i.test(rawDom) &&
                    syncedBackupSet.size > 0 &&
                    !syncedBackupSet.has(matchKey)
                ) {
                    keysToDelete.add(rawDom);
                    continue;
                }

                if (!groups.has(matchKey)) {
                    groups.set(matchKey, []);
                }
                const isLowerClone =
                    /\s/.test(canonical) &&
                    canonical === canonical.toLowerCase() &&
                    String(r.name || '').trim().toLowerCase() === canonical;
                const hasMixedCase = canonical !== canonical.toLowerCase();
                groups.get(matchKey).push({
                    row: r,
                    extra,
                    hasSyncId,
                    hasMixedCase,
                    isLowerClone,
                    rawDom,
                    canonical,
                    matchKey
                });
            }

            const rowsToUpsert = [];
            const backfillCols = [
                'username',
                'password',
                'note',
                'writing_style',
                'ga4_property_id',
                'server_ip',
                'server_username',
                'server_password'
            ];

            for (const [matchKey, items] of groups.entries()) {
                if (items.length === 1 && items[0].rawDom === items[0].canonical) {
                    continue;
                }

                // Giữ lại tên hiển thị chuẩn có viết hoa (tránh bị bản sao chữ thường từ Lịch viết bài ghi đè)
                // và chỉ gộp theo tên chuẩn hóa không phân biệt hoa/thường (không gộp theo _id).
                items.sort((a, b) => {
                    if (a.hasSyncId !== b.hasSyncId) return a.hasSyncId ? -1 : 1;
                    if (a.hasMixedCase !== b.hasMixedCase) return a.hasMixedCase ? -1 : 1;
                    if (a.isLowerClone !== b.isLowerClone) return a.isLowerClone ? 1 : -1;
                    const ta = Date.parse(a.row.updated_at || '') || 0;
                    const tb = Date.parse(b.row.updated_at || '') || 0;
                    if (tb !== ta) return tb - ta;
                    const aCanon = a.rawDom === a.canonical ? 1 : 0;
                    const bCanon = b.rawDom === b.canonical ? 1 : 0;
                    return bCanon - aCanon;
                });

                const winnerItem = items[0];
                const winner = { ...winnerItem.row };
                const targetDom = winnerItem.canonical;
                const mergedExtra = (winnerItem.extra && typeof winnerItem.extra === 'object')
                    ? { ...winnerItem.extra }
                    : {};

                for (const item of items) {
                    if (item.rawDom !== targetDom) {
                        keysToDelete.add(item.rawDom);
                    }
                }
                for (const other of items.slice(1)) {
                    for (const col of backfillCols) {
                        const curVal = winner[col] ? String(winner[col]).trim() : '';
                        const otherVal = other.row[col] ? String(other.row[col]).trim() : '';
                        if (!curVal && otherVal) {
                            winner[col] = other.row[col];
                        }
                    }
                    if ((!Number(winner.monthly_target) || Number(winner.monthly_target) === 0) && Number(other.row.monthly_target) > 0) {
                        winner.monthly_target = Number(other.row.monthly_target);
                    }
                    if (other.extra && typeof other.extra === 'object') {
                        for (const ek of Object.keys(other.extra)) {
                            if (mergedExtra[ek] === undefined || mergedExtra[ek] === null || mergedExtra[ek] === '') {
                                mergedExtra[ek] = other.extra[ek];
                            }
                        }
                    }
                }

                // Giữ trạng thái bật/tắt autoWrite mới nhất theo updated_at nếu có
                const newestAutoWriteItem = items
                    .filter((it) => it.extra && typeof it.extra.autoWrite === 'boolean')
                    .sort((a, b) => (Date.parse(b.row.updated_at || '') || 0) - (Date.parse(a.row.updated_at || '') || 0))[0];
                if (newestAutoWriteItem) {
                    mergedExtra.autoWrite = newestAutoWriteItem.extra.autoWrite;
                }

                winner.domain = targetDom;
                const rawName = String(winner.name || '').trim();
                if (!rawName || (/^https?:\/\//i.test(rawName) && localDomainMatchKey(rawName) === matchKey)) {
                    winner.name = targetDom;
                }
                winner.extra_json = JSON.stringify(mergedExtra);
                rowsToUpsert.push(winner);
            }

            if (keysToDelete.size === 0 && rowsToUpsert.length === 0) {
                return resolve(0);
            }

            dbInstance.serialize(() => {
                dbInstance.run('BEGIN TRANSACTION');
                for (const delDom of keysToDelete) {
                    dbInstance.run('DELETE FROM local_domains WHERE domain = ?', [delDom]);
                }
                if (rowsToUpsert.length > 0) {
                    const stmt = dbInstance.prepare(`
                        INSERT OR REPLACE INTO local_domains (
                            domain, name, username, password, note, monthly_target, writing_style,
                            ga4_property_id, server_ip, server_username, server_password, extra_json, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    `);
                    for (const w of rowsToUpsert) {
                        stmt.run(
                            w.domain,
                            w.name || w.domain,
                            w.username || '',
                            w.password || '',
                            w.note || '',
                            Number(w.monthly_target) || 0,
                            w.writing_style || '',
                            w.ga4_property_id || '',
                            w.server_ip || '',
                            w.server_username || '',
                            w.server_password || '',
                            w.extra_json || null,
                            w.created_at || new Date().toISOString(),
                            w.updated_at || new Date().toISOString()
                        );
                    }
                    stmt.finalize();
                }
                dbInstance.run('COMMIT', () => {
                    resolve(keysToDelete.size + rowsToUpsert.length);
                });
            });
        });
    });
}

function getArticlesDatabase(username) {
    const targetUser = username || activeLocalUsername || 'admin';
    const sanitized = sanitizeUsername(targetUser);
    if (articlesDbInstances[sanitized]) {
        return articlesDbInstances[sanitized];
    }
    const dbPath = getArticlesDbPath(sanitized);
    const dbInstance = new sqlite3.Database(dbPath);
    articlesDbInstances[sanitized] = dbInstance;

    dbInstance.serialize(() => {
        dbInstance.run(`PRAGMA journal_mode = WAL`);
        dbInstance.run(`PRAGMA synchronous = NORMAL`);
        dbInstance.run(`PRAGMA temp_store = MEMORY`);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_articles (
                uuid TEXT PRIMARY KEY,
                title TEXT,
                url TEXT,
                content TEXT,
                markdown TEXT,
                domain TEXT,
                username TEXT,
                thumbnail TEXT,
                description TEXT,
                source_json TEXT,
                done_json TEXT,
                trash_json TEXT,
                seo_json TEXT,
                arr_keyword_json TEXT,
                tags_json TEXT,
                style_json TEXT,
                format TEXT DEFAULT 'md',
                is_local INTEGER DEFAULT 1,
                is_encrypted INTEGER DEFAULT 0,
                encrypted_payload TEXT,
                created_at TEXT,
                updated_at TEXT
            )
        `);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_articles_username ON local_articles(username)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_articles_updated_at ON local_articles(updated_at)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_articles_user_updated ON local_articles(username, updated_at DESC)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_articles_domain_created ON local_articles(domain, created_at)`);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_chats (
                id TEXT PRIMARY KEY,
                conversation_id TEXT,
                username TEXT,
                question TEXT,
                content TEXT,
                answer TEXT,
                messages_json TEXT,
                created_at TEXT,
                updated_at TEXT
            )
        `);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_chats_username ON local_chats(username)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_chats_updated_at ON local_chats(updated_at)`);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_domains (
                domain TEXT PRIMARY KEY,
                name TEXT,
                username TEXT,
                password TEXT,
                note TEXT,
                monthly_target INTEGER DEFAULT 0,
                writing_style TEXT,
                ga4_property_id TEXT,
                server_ip TEXT,
                server_username TEXT,
                server_password TEXT,
                extra_json TEXT,
                created_at TEXT,
                updated_at TEXT
            )
        `);
        dbInstance.run(`ALTER TABLE local_domains ADD COLUMN extra_json TEXT`, () => {});

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_tasks (
                id TEXT PRIMARY KEY,
                username TEXT,
                domain_id TEXT,
                year INTEGER,
                month INTEGER,
                day INTEGER,
                title TEXT,
                status TEXT,
                done INTEGER DEFAULT 0,
                task_json TEXT,
                created_at TEXT,
                updated_at TEXT
            )
        `);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_tasks_username ON local_tasks(username)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_tasks_domain_id ON local_tasks(domain_id)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_tasks_year ON local_tasks(year)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_tasks_ym ON local_tasks(username, year, month)`);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_nodes (
                id TEXT PRIMARY KEY,
                title TEXT,
                url TEXT,
                username TEXT,
                uuids_json TEXT,
                raw_json TEXT,
                created_at TEXT,
                updated_at TEXT
            )
        `);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_nodes_username ON local_nodes(username)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_nodes_url ON local_nodes(url)`);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_comments (
                id TEXT PRIMARY KEY,
                uuid TEXT NOT NULL,
                blockid TEXT NOT NULL,
                author TEXT,
                username TEXT,
                comment_json TEXT,
                created_at TEXT,
                updated_at TEXT
            )
        `);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_comments_uuid ON local_comments(uuid)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_comments_blockid ON local_comments(blockid)`);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_forum_categories (
                cid INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                slug TEXT,
                description TEXT,
                disabled INTEGER DEFAULT 0,
                order_num INTEGER DEFAULT 0
            )
        `);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_collections (
                id TEXT PRIMARY KEY,
                title TEXT,
                url TEXT,
                picture TEXT,
                excerpt TEXT,
                username TEXT DEFAULT 'admin',
                uuids_json TEXT,
                count INTEGER DEFAULT 0,
                has_script INTEGER DEFAULT 0,
                created_at TEXT,
                updated_at TEXT
            )
        `);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_collections_username ON local_collections(username)`);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_link_collections (
                id TEXT PRIMARY KEY,
                title TEXT,
                ids_json TEXT,
                username TEXT DEFAULT 'admin',
                created_at TEXT,
                updated_at TEXT
            )
        `);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_links (
                id TEXT PRIMARY KEY,
                link TEXT,
                title TEXT,
                options_json TEXT,
                username TEXT DEFAULT 'admin',
                created_at TEXT,
                updated_at TEXT
            )
        `);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_facebook_posts (
                id TEXT PRIMARY KEY,
                uuid INTEGER,
                used INTEGER DEFAULT 0,
                facegroup TEXT,
                text TEXT,
                original_text TEXT,
                is_ai_rewritten INTEGER DEFAULT 0,
                images_json TEXT,
                generated_images_json TEXT,
                href_json TEXT,
                video TEXT,
                video_local TEXT,
                video_url TEXT,
                video_poster TEXT,
                has_video INTEGER DEFAULT 0,
                author_json TEXT,
                source_url TEXT DEFAULT '',
                username TEXT DEFAULT 'admin',
                created_at TEXT,
                updated_at TEXT
            )
        `);
        dbInstance.run(`ALTER TABLE local_facebook_posts ADD COLUMN video TEXT`, () => {});
        dbInstance.run(`ALTER TABLE local_facebook_posts ADD COLUMN video_local TEXT`, () => {});
        dbInstance.run(`ALTER TABLE local_facebook_posts ADD COLUMN video_url TEXT`, () => {});
        dbInstance.run(`ALTER TABLE local_facebook_posts ADD COLUMN video_poster TEXT`, () => {});
        dbInstance.run(`ALTER TABLE local_facebook_posts ADD COLUMN has_video INTEGER DEFAULT 0`, () => {});
        dbInstance.run(`ALTER TABLE local_facebook_posts ADD COLUMN author_json TEXT`, () => {});
        dbInstance.run(`ALTER TABLE local_facebook_posts ADD COLUMN original_text TEXT`, () => {});
        dbInstance.run(`ALTER TABLE local_facebook_posts ADD COLUMN is_ai_rewritten INTEGER DEFAULT 0`, () => {});
        dbInstance.run(`ALTER TABLE local_facebook_posts ADD COLUMN generated_images_json TEXT`, () => {});
        dbInstance.run(`ALTER TABLE local_facebook_posts ADD COLUMN source_url TEXT DEFAULT ''`, () => {});
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_fb_posts_facegroup ON local_facebook_posts(facegroup)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_fb_posts_source_url ON local_facebook_posts(source_url)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_fb_posts_created_at ON local_facebook_posts(created_at)`);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_gologin_tokens (
                id TEXT PRIMARY KEY,
                token TEXT,
                profiles_json TEXT,
                username TEXT DEFAULT 'admin',
                created_at TEXT,
                updated_at TEXT
            )
        `);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_scripts (
                uuid TEXT PRIMARY KEY,
                username TEXT DEFAULT 'admin',
                title TEXT,
                outline TEXT,
                script TEXT,
                created_at TEXT,
                updated_at TEXT
            )
        `);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_scripts_username ON local_scripts(username)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_scripts_updated_at ON local_scripts(updated_at)`);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_shopee_offers (
                id TEXT PRIMARY KEY,
                item_id TEXT,
                shop_id TEXT,
                username TEXT DEFAULT 'admin',
                product_name TEXT,
                shop_name TEXT,
                price REAL DEFAULT 0,
                price_min REAL DEFAULT 0,
                price_max REAL DEFAULT 0,
                original_price REAL DEFAULT 0,
                commission_rate REAL DEFAULT 0,
                commission_amount REAL DEFAULT 0,
                seller_commission_rate REAL DEFAULT 0,
                shopee_commission_rate REAL DEFAULT 0,
                extra_commission_rate REAL DEFAULT 0,
                product_commission_rate REAL DEFAULT 0,
                is_exclusive INTEGER DEFAULT 0,
                exclusive_rate REAL DEFAULT 0,
                exclusive_commission_amount REAL DEFAULT 0,
                video_url TEXT DEFAULT '',
                video_urls TEXT DEFAULT '[]',
                sales INTEGER DEFAULT 0,
                rating_star REAL DEFAULT 0,
                image_url TEXT,
                images TEXT DEFAULT '[]',
                attributes TEXT DEFAULT '[]',
                variations TEXT DEFAULT '[]',
                description TEXT DEFAULT '',
                product_link TEXT,
                offer_link TEXT,
                short_link TEXT,
                category_id TEXT,
                category_name TEXT,
                offer_id TEXT,
                offer_type TEXT,
                period_start_time INTEGER DEFAULT 0,
                period_end_time INTEGER DEFAULT 0,
                source_url TEXT,
                synced_at TEXT,
                created_at TEXT,
                updated_at TEXT
            )
        `);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_offers_user ON local_shopee_offers(username)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_offers_item ON local_shopee_offers(item_id)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_offers_comm ON local_shopee_offers(commission_rate DESC)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_offers_updated ON local_shopee_offers(updated_at DESC)`);
        // Migration an toàn bổ sung cột images, attributes, variations, description cho bảng local_shopee_offers đã tạo trước đó
        dbInstance.run(`ALTER TABLE local_shopee_offers ADD COLUMN images TEXT DEFAULT '[]'`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_offers ADD COLUMN attributes TEXT DEFAULT '[]'`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_offers ADD COLUMN variations TEXT DEFAULT '[]'`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_offers ADD COLUMN description TEXT DEFAULT ''`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_offers ADD COLUMN extra_commission_rate REAL DEFAULT 0`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_offers ADD COLUMN product_commission_rate REAL DEFAULT 0`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_offers ADD COLUMN is_exclusive INTEGER DEFAULT 0`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_offers ADD COLUMN exclusive_rate REAL DEFAULT 0`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_offers ADD COLUMN exclusive_commission_amount REAL DEFAULT 0`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_offers ADD COLUMN video_url TEXT DEFAULT ''`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_offers ADD COLUMN video_urls TEXT DEFAULT '[]'`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_offers ADD COLUMN last_seen_at TEXT DEFAULT ''`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_offers ADD COLUMN missed_runs INTEGER DEFAULT 0`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_offers ADD COLUMN is_active INTEGER DEFAULT 1`, () => {});
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_offers_active ON local_shopee_offers(username, is_active)`, () => {});
        // Đảm bảo is_active không bao giờ NULL và tạo composite index khớp mọi kiểu sắp xếp + lọc shop (tránh temp B-tree trên 100k+ SP)
        dbInstance.run(`UPDATE local_shopee_offers SET is_active = 1 WHERE is_active IS NULL`, () => {});
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_offers_u_act_upd ON local_shopee_offers(username, is_active, updated_at DESC)`, () => {});
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_offers_u_act_comm ON local_shopee_offers(username, is_active, commission_rate DESC, sales DESC)`, () => {});
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_offers_u_act_camt ON local_shopee_offers(username, is_active, commission_amount DESC, sales DESC)`, () => {});
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_offers_u_act_sales ON local_shopee_offers(username, is_active, sales DESC, commission_rate DESC)`, () => {});
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_offers_u_act_pasc ON local_shopee_offers(username, is_active, price ASC)`, () => {});
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_offers_u_act_pdesc ON local_shopee_offers(username, is_active, price DESC)`, () => {});
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_offers_u_act_shop ON local_shopee_offers(username, is_active, shop_name, shop_id)`, () => {});
        dbInstance.run(`CREATE TABLE IF NOT EXISTS local_migrations (key TEXT PRIMARY KEY, applied_at TEXT)`, () => {});

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_shopee_brand_shops (
                id TEXT PRIMARY KEY,
                shop_id TEXT DEFAULT '',
                offer_id TEXT DEFAULT '',
                username TEXT DEFAULT 'admin',
                name TEXT DEFAULT '',
                commission_rate REAL DEFAULT 0,
                seller_commission_rate REAL DEFAULT 0,
                category_name TEXT DEFAULT '',
                trace TEXT DEFAULT '',
                detail_url TEXT DEFAULT '',
                sync_status TEXT DEFAULT 'pending',
                last_product_count INTEGER DEFAULT 0,
                last_error TEXT DEFAULT '',
                last_synced_at TEXT DEFAULT '',
                created_at TEXT,
                updated_at TEXT
            )
        `);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_brand_shops_user ON local_shopee_brand_shops(username)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_brand_shops_status ON local_shopee_brand_shops(username, sync_status)`);
        dbInstance.run(`ALTER TABLE local_shopee_brand_shops ADD COLUMN last_seen_at TEXT DEFAULT ''`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_brand_shops ADD COLUMN missed_runs INTEGER DEFAULT 0`, () => {});
        dbInstance.run(`ALTER TABLE local_shopee_brand_shops ADD COLUMN is_active INTEGER DEFAULT 1`, () => {});
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_shopee_brand_shops_active_sync ON local_shopee_brand_shops(username, is_active, last_synced_at)`, () => {});

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_shopee_sync_meta (
                key TEXT PRIMARY KEY,
                username TEXT DEFAULT 'admin',
                value TEXT DEFAULT '',
                updated_at TEXT
            )
        `);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_tiktok_offers (
                id TEXT PRIMARY KEY,
                item_id TEXT,
                shop_id TEXT,
                creator_id TEXT DEFAULT '',
                share_region TEXT DEFAULT 'VN',
                username TEXT DEFAULT 'admin',
                product_name TEXT,
                shop_name TEXT DEFAULT '',
                price REAL DEFAULT 0,
                original_price REAL DEFAULT 0,
                commission_rate REAL DEFAULT 0,
                commission_amount REAL DEFAULT 0,
                sales INTEGER DEFAULT 0,
                rating_star REAL DEFAULT 0,
                image_url TEXT DEFAULT '',
                images TEXT DEFAULT '[]',
                attributes TEXT DEFAULT '[]',
                variations TEXT DEFAULT '[]',
                description TEXT DEFAULT '',
                product_link TEXT DEFAULT '',
                offer_link TEXT DEFAULT '',
                short_link TEXT DEFAULT '',
                offer_type TEXT DEFAULT 'tiktok_affiliate',
                source_url TEXT DEFAULT '',
                created_at TEXT,
                updated_at TEXT
            )
        `);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_tiktok_offers_user ON local_tiktok_offers(username)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_tiktok_offers_item ON local_tiktok_offers(item_id)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_tiktok_offers_updated ON local_tiktok_offers(updated_at DESC)`);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_lazada_offers (
                id TEXT PRIMARY KEY,
                item_id TEXT,
                shop_id TEXT,
                username TEXT DEFAULT 'admin',
                product_name TEXT,
                shop_name TEXT DEFAULT '',
                price REAL DEFAULT 0,
                price_min REAL DEFAULT 0,
                price_max REAL DEFAULT 0,
                original_price REAL DEFAULT 0,
                commission_rate REAL DEFAULT 0,
                commission_amount REAL DEFAULT 0,
                sales INTEGER DEFAULT 0,
                rating_star REAL DEFAULT 0,
                image_url TEXT DEFAULT '',
                images TEXT DEFAULT '[]',
                attributes TEXT DEFAULT '[]',
                variations TEXT DEFAULT '[]',
                description TEXT DEFAULT '',
                product_link TEXT DEFAULT '',
                offer_link TEXT DEFAULT '',
                short_link TEXT DEFAULT '',
                category_id TEXT DEFAULT '',
                category_name TEXT DEFAULT '',
                offer_id TEXT DEFAULT '',
                offer_type TEXT DEFAULT 'lazada_affiliate',
                source_url TEXT DEFAULT '',
                synced_at TEXT,
                created_at TEXT,
                updated_at TEXT
            )
        `);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_lazada_offers_user ON local_lazada_offers(username)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_lazada_offers_item ON local_lazada_offers(item_id)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_lazada_offers_comm ON local_lazada_offers(commission_rate DESC)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_lazada_offers_updated ON local_lazada_offers(updated_at DESC)`);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_youtube_channels (
                username TEXT NOT NULL DEFAULT 'admin',
                channel_key TEXT NOT NULL,
                channel_id TEXT DEFAULT '',
                uploads_playlist_id TEXT DEFAULT '',
                channel_url TEXT NOT NULL,
                channel_title TEXT DEFAULT '',
                thumbnail_url TEXT DEFAULT '',
                video_count INTEGER DEFAULT 0,
                last_scanned_at TEXT,
                created_at TEXT,
                updated_at TEXT,
                PRIMARY KEY (username, channel_key)
            )
        `);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_yt_channels_user_scanned ON local_youtube_channels(username, last_scanned_at DESC)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_yt_channels_url ON local_youtube_channels(username, channel_url)`);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_youtube_videos (
                username TEXT NOT NULL DEFAULT 'admin',
                channel_key TEXT NOT NULL,
                video_id TEXT NOT NULL,
                kind TEXT DEFAULT 'youtube#video',
                title TEXT DEFAULT '',
                description TEXT DEFAULT '',
                thumbnail_url TEXT DEFAULT '',
                channel_id TEXT DEFAULT '',
                channel_title TEXT DEFAULT '',
                published_at TEXT DEFAULT '',
                position INTEGER DEFAULT 0,
                view_count INTEGER,
                like_count INTEGER,
                comment_count INTEGER,
                raw_json TEXT,
                is_post_created INTEGER DEFAULT 0,
                post_uuid TEXT DEFAULT '',
                post_created_at TEXT DEFAULT '',
                created_at TEXT,
                updated_at TEXT,
                PRIMARY KEY (username, channel_key, video_id)
            )
        `);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_yt_videos_channel ON local_youtube_videos(username, channel_key, position ASC, published_at DESC)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_yt_videos_videoid ON local_youtube_videos(username, video_id)`);
        dbInstance.run(`ALTER TABLE local_youtube_videos ADD COLUMN is_post_created INTEGER DEFAULT 0`, () => {});
        dbInstance.run(`ALTER TABLE local_youtube_videos ADD COLUMN post_uuid TEXT DEFAULT ''`, () => {});
        dbInstance.run(`ALTER TABLE local_youtube_videos ADD COLUMN post_created_at TEXT DEFAULT ''`, () => {});

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_wp_posts (
                id TEXT PRIMARY KEY,
                title TEXT,
                hostname TEXT,
                content TEXT,
                excerpt TEXT,
                pub_date TEXT,
                raw_json TEXT,
                created_at TEXT,
                updated_at TEXT
            )
        `);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_wp_posts_hostname ON local_wp_posts(hostname)`);
        dbInstance.run(`CREATE INDEX IF NOT EXISTS idx_local_wp_posts_created ON local_wp_posts(created_at DESC)`);

        dbInstance.run(`
            CREATE TABLE IF NOT EXISTS local_statistics (
                id TEXT PRIMARY KEY,
                username TEXT,
                data_json TEXT,
                updated_at TEXT
            )
        `);

        // Tự động nạp dữ liệu kịch bản scripts từ backup nếu bảng đang trống và đúng user admin
        if (sanitized === 'admin') {
            dbInstance.get('SELECT COUNT(*) as count FROM local_scripts', (err, row) => {
                if (!err && (!row || row.count === 0)) {
                    try {
                        const backupCandidates = [
                            path.join(getArticlesDbDir(), 'backup', 'admin_scripts_2023.json'),
                            path.join(require('os').homedir(), 'Documents', 'Projects', 'Typing', 'backup', 'admin_scripts_2023.json'),
                            path.join(__dirname, '..', '..', 'backup', 'admin_scripts_2023.json')
                        ];
                        const backupFile = backupCandidates.find(f => fs.existsSync(f));
                        if (backupFile) {
                            const raw = fs.readFileSync(backupFile, 'utf8');
                            const list = JSON.parse(raw);
                            if (Array.isArray(list) && list.length > 0) {
                                const stmt = dbInstance.prepare(
                                    'INSERT OR REPLACE INTO local_scripts (uuid, username, title, outline, script, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
                                );
                                for (const item of list) {
                                    const uuid = item.uuid || item._id || item.id;
                                    if (!uuid) continue;
                                    const title = item.title || item.name || '';
                                    const outline = item.outline || '';
                                    const script = item.script || '';
                                    const createdAt = item.createdAt || new Date().toISOString();
                                    const updatedAt = item.updatedAt || createdAt;
                                    stmt.run(uuid, 'admin', title, outline, script, createdAt, updatedAt);
                                }
                                stmt.finalize();
                                console.log(`[local-scripts] Đã tự động nạp ${list.length} kịch bản từ backup.`);
                            }
                        }
                    } catch (e) {
                        console.error('[local-scripts] Lỗi khi nạp từ backup:', e);
                    }
                }
            });

            // Tự động nạp dữ liệu gologin tokens từ backup nếu bảng đang trống
            dbInstance.get('SELECT COUNT(*) as count FROM local_gologin_tokens', (err, row) => {
                if (!err && (!row || row.count === 0)) {
                    try {
                        const backupCandidates = [
                            path.join(require('os').homedir(), 'Documents', 'Projects', 'Typing', 'backup', 'admin_gologin_2023.json'),
                            path.join(__dirname, '..', '..', 'backup', 'admin_gologin_2023.json')
                        ];
                        const backupFile = backupCandidates.find(f => fs.existsSync(f));
                        if (backupFile) {
                            const raw = fs.readFileSync(backupFile, 'utf8');
                            const list = JSON.parse(raw);
                            if (Array.isArray(list) && list.length > 0) {
                                const stmt = dbInstance.prepare(
                                    'INSERT OR REPLACE INTO local_gologin_tokens (id, token, profiles_json, username, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
                                );
                                for (const item of list) {
                                    const id = item._id || item.id || crypto.randomUUID();
                                    const token = item.token || '';
                                    const profilesJson = JSON.stringify(item.profiles || []);
                                    const createdAt = item.createdAt || new Date().toISOString();
                                    const updatedAt = item.updatedAt || createdAt;
                                    stmt.run(id, token, profilesJson, 'admin', createdAt, updatedAt);
                                }
                                stmt.finalize();
                                console.log(`[local-gologin-tokens] Đã tự động nạp ${list.length} token GoLogin từ backup.`);
                            }
                        }
                    } catch (e) {
                        console.error('[local-gologin-tokens] Lỗi khi nạp từ backup:', e);
                    }
                }
            });

            // Tự động nạp dữ liệu collections từ backup nếu bảng đang trống hoặc chứa rel:
            dbInstance.get('SELECT COUNT(*) as count FROM local_collections WHERE id NOT LIKE "rel:%"', (err, row) => {
                if (!err && (!row || row.count === 0)) {
                    try {
                        const backupCandidates = [
                            path.join(getArticlesDbDir(), 'backup', 'admin_collections_2023.json'),
                            path.join(require('os').homedir(), 'Documents', 'Projects', 'Typing', 'backup', 'admin_collections_2023.json'),
                            path.join(__dirname, '..', '..', 'backup', 'admin_collections_2023.json')
                        ];
                        const backupFile = backupCandidates.find(f => fs.existsSync(f));
                        if (backupFile) {
                            const raw = fs.readFileSync(backupFile, 'utf8');
                            const rawCols = JSON.parse(raw);
                            if (Array.isArray(rawCols) && rawCols.length > 0) {
                                const collections = rawCols.filter(x => x && x.type === 'collection');
                                const rels = rawCols.filter(x => x && x.type === 'collection_uuid');
                                const uuidsByCol = {};
                                for (const r of rels) {
                                    if (r.collection_id && r.uuid) {
                                        if (!uuidsByCol[r.collection_id]) uuidsByCol[r.collection_id] = [];
                                        if (!uuidsByCol[r.collection_id].includes(r.uuid)) {
                                            uuidsByCol[r.collection_id].push(r.uuid);
                                        }
                                    }
                                }

                                dbInstance.serialize(() => {
                                    dbInstance.run('DELETE FROM local_collections WHERE id LIKE "rel:%"');
                                    const stmt = dbInstance.prepare(`
                                        INSERT OR REPLACE INTO local_collections (id, title, url, picture, excerpt, username, uuids_json, count, has_script, created_at, updated_at)
                                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                                    `);
                                    for (const c of collections) {
                                        const id = c._id || c.id;
                                        if (!id) continue;
                                        const colUuids = uuidsByCol[id] || (Array.isArray(c.uuids) ? c.uuids : (Array.isArray(c.uuid) ? c.uuid : []));
                                        stmt.run(
                                            id,
                                            c.title || '',
                                            c.url || '',
                                            c.picture || '',
                                            c.excerpt || '',
                                            'admin',
                                            JSON.stringify(colUuids),
                                            colUuids.length,
                                            c.has_script ? 1 : 0,
                                            c.createdAt || new Date().toISOString(),
                                            c.updatedAt || new Date().toISOString()
                                        );
                                    }
                                    stmt.finalize();
                                    console.log(`[local-collections] Đã tự động nạp ${collections.length} bộ sưu tập từ backup.`);
                                });
                            }
                        }
                    } catch (e) {
                        console.error('[local-collections] Lỗi khi nạp từ backup:', e);
                    }
                }
            });

            // Tự động nạp dữ liệu link collections từ backup nếu bảng đang trống
            dbInstance.get('SELECT COUNT(*) as count FROM local_link_collections', (err, row) => {
                if (!err && (!row || row.count === 0)) {
                    try {
                        const backupCandidates = [
                            path.join(require('os').homedir(), 'Documents', 'Projects', 'Typing', 'backup', 'admin_link_collections_2023.json'),
                            path.join(__dirname, '..', '..', 'backup', 'admin_link_collections_2023.json')
                        ];
                        const backupFile = backupCandidates.find(f => fs.existsSync(f));
                        if (backupFile) {
                            const raw = fs.readFileSync(backupFile, 'utf8');
                            const list = JSON.parse(raw);
                            if (Array.isArray(list) && list.length > 0) {
                                const stmt = dbInstance.prepare(
                                    'INSERT OR REPLACE INTO local_link_collections (id, title, ids_json, username, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
                                );
                                for (const item of list) {
                                    const id = item._id || item.id;
                                    const title = item.title || 'Bộ sưu tập link';
                                    const idsJson = JSON.stringify(item.ids || []);
                                    const createdAt = item.createdAt || new Date().toISOString();
                                    const updatedAt = item.updatedAt || createdAt;
                                    stmt.run(id, title, idsJson, 'admin', createdAt, updatedAt);
                                }
                                stmt.finalize();
                                console.log(`[local-link-collections] Đã tự động nạp ${list.length} bộ sưu tập link từ backup.`);
                            }
                        }
                    } catch (e) {
                        console.error('[local-link-collections] Lỗi khi nạp từ backup:', e);
                    }
                }
            });

            // Tự động nạp dữ liệu links từ backup nếu bảng đang trống
            dbInstance.get('SELECT COUNT(*) as count FROM local_links', (err, row) => {
                if (!err && (!row || row.count === 0)) {
                    try {
                        const backupCandidates = [
                            path.join(require('os').homedir(), 'Documents', 'Projects', 'Typing', 'backup', 'admin_links_2023.json'),
                            path.join(__dirname, '..', '..', 'backup', 'admin_links_2023.json')
                        ];
                        const backupFile = backupCandidates.find(f => fs.existsSync(f));
                        if (backupFile) {
                            const raw = fs.readFileSync(backupFile, 'utf8');
                            const list = JSON.parse(raw);
                            if (Array.isArray(list) && list.length > 0) {
                                const stmt = dbInstance.prepare(
                                    'INSERT OR REPLACE INTO local_links (id, link, title, options_json, username, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
                                );
                                for (const item of list) {
                                    const id = item._id || item.id;
                                    const link = item.link || '';
                                    const title = item.title || link;
                                    const optionsJson = JSON.stringify(item.options || {});
                                    const createdAt = item.createdAt || new Date().toISOString();
                                    const updatedAt = item.updatedAt || createdAt;
                                    stmt.run(id, link, title, optionsJson, 'admin', createdAt, updatedAt);
                                }
                                stmt.finalize();
                                console.log(`[local-links] Đã tự động nạp ${list.length} link từ backup.`);
                            }
                        }
                    } catch (e) {
                        console.error('[local-links] Lỗi khi nạp từ backup:', e);
                    }
                }
            });

            // Tự động nạp dữ liệu facebook posts từ backup nếu bảng đang trống
            dbInstance.get('SELECT COUNT(*) as count FROM local_facebook_posts', (err, row) => {
                if (!err && (!row || row.count === 0)) {
                    try {
                        const backupCandidates = [
                            path.join(require('os').homedir(), 'Documents', 'Projects', 'Typing', 'backup', 'admin_facebook_posts_2023.json'),
                            path.join(__dirname, '..', '..', 'backup', 'admin_facebook_posts_2023.json')
                        ];
                        const backupFile = backupCandidates.find(f => fs.existsSync(f));
                        if (backupFile) {
                            const raw = fs.readFileSync(backupFile, 'utf8');
                            const list = JSON.parse(raw);
                            if (Array.isArray(list) && list.length > 0) {
                                const stmt = dbInstance.prepare(
                                    'INSERT OR REPLACE INTO local_facebook_posts (id, uuid, used, facegroup, text, images_json, href_json, source_url, username, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                                );
                                for (const item of list) {
                                    const id = item._id || item.id;
                                    const uuidVal = item.uuid || 0;
                                    const used = item.used ? 1 : 0;
                                    const facegroup = item.facegroup || '';
                                    const text = item.text || '';
                                    const imagesJson = JSON.stringify(item.images || []);
                                    const hrefJson = JSON.stringify(item.href || []);
                                    const sourceUrl = String(item.sourceUrl || item.source_url || '').trim();
                                    const createdAt = item.createdAt || new Date().toISOString();
                                    const updatedAt = item.updatedAt || createdAt;
                                    stmt.run(id, uuidVal, used, facegroup, text, imagesJson, hrefJson, sourceUrl, 'admin', createdAt, updatedAt);
                                }
                                stmt.finalize();
                                console.log(`[local-facebook-posts] Đã tự động nạp ${list.length} bài viết facebook từ backup.`);
                            }
                        }
                    } catch (e) {
                        console.error('[local-facebook-posts] Lỗi khi nạp từ backup:', e);
                    }
                }
            });
        }

        // Khởi tạo danh mục diễn đàn mặc định nếu chưa có
        dbInstance.get('SELECT COUNT(*) as count FROM local_forum_categories', (err, row) => {
            if (!err && (!row || row.count === 0)) {
                const defaultCategories = [
                    { cid: 1, name: 'Cafe Buổi Sáng', slug: '1/cafe-buổi-sáng', description: 'Những tin tức mới nhất cập nhật về thế giới công nghệ AI năm 2023', order_num: 1 },
                    { cid: 3, name: 'Giới thiệu Phim', slug: '3/giới-thiệu-phim', description: 'Thành viên được quyền tải tài nguyên hình ảnh, video miễn phí', order_num: 2 },
                    { cid: 28, name: 'Giới thiệu Trò chơi', slug: '28/giới-thiệu-trò-chơi', description: 'Thông tin & đánh giá các Game hay đang chơi mới nhất.', order_num: 3 },
                    { cid: 15, name: 'Chuyện đời', slug: '15/chuyện-đời', description: 'Nơi mọi người cùng chia sẻ câu chuyện của mình.', order_num: 4 },
                    { cid: 27, name: 'Radio Chill Phết', slug: '27/radio-chill-phết', description: 'Nghe Radio và Audio ngay cả khi bạn phải thường xuyên di chuyển.', order_num: 5 },
                    { cid: 25, name: 'Truyện Hay Phết', slug: '25/truyện-hay-phết', description: 'Đọc truyện online, đọc truyện chữ, truyện bao hay mà chỉ có mỗi AD thích.', order_num: 6 },
                    { cid: 29, name: 'Mô hình AI Thiết kế', slug: '29/mô-hình-ai-thiết-kế', description: 'Trong này toàn quái vật', order_num: 7 },
                    { cid: 8, name: 'Mô hình AI Âm thanh', slug: '8/mô-hình-ai-âm-thanh', description: 'Hỗ trợ sáng tạo thiết kế âm thanh, nhạc và thuyết minh', order_num: 8 },
                    { cid: 7, name: 'Mô hình AI sáng tạo Hình ảnh', slug: '7/mô-hình-ai-sáng-tạo-hình-ảnh', description: 'Công cụ hỗ trợ thiết kế & chỉnh sửa hình ảnh đẹp lung linh cho bạn', order_num: 9 },
                    { cid: 6, name: 'Mô hình AI sáng tạo Video', slug: '6/mô-hình-ai-sáng-tạo-video', description: 'Công cụ hỗ trợ bạn thiết kế mọi loại video yêu thích để đăng lên Tiktok, Youtube và Facebook', order_num: 10 },
                    { cid: 5, name: 'Mô hình AI viết', slug: '5/mô-hình-ai-viết', description: 'Hỏi nhanh đáp lẹ chính là AI tụi mình', order_num: 11 },
                    { cid: 24, name: 'Học làm Video', slug: '24/học-làm-video', description: 'Các bài hướng dẫn tập chỉnh sửa video bằng Davinci Resolve do con gà AD lượm được', order_num: 12 },
                    { cid: 13, name: 'Content SEO', slug: '13/content-seo', description: 'Content SEO chính là cầu nối giữa website của bạn đến các công cụ tìm kiếm.', order_num: 13 },
                    { cid: 10, name: 'Lập trình Python', slug: '10/lập-trình-python', description: 'Tìm hiểu về ngôn ngữ lập trình Python dùng cho AI ngay từ bây giờ', order_num: 14 },
                    { cid: 12, name: 'Bí Kíp Viết', slug: '12/bí-kíp-viết', description: 'Để viết tốt, bạn không chỉ cứ ngồi vào bạn và viết. Mà bên cạnh đó, bạn phải đọc mỗi ngày.', order_num: 15 },
                    { cid: 4, name: 'Chợ phần mềm', slug: '4/chợ-phần-mềm', description: 'Gian hàng buôn bán phần mềm của anh em.', order_num: 16 },
                    { cid: 14, name: 'Phần mềm AI.TYPE', slug: '14/phần-mềm-ai-type', description: 'Giới thiệu và hướng dẫn sử dụng phần mềm tự động tạo bài viết AI.TYPE', order_num: 17 }
                ];
                const stmt = dbInstance.prepare(
                    'INSERT OR REPLACE INTO local_forum_categories (cid, name, slug, description, disabled, order_num) VALUES (?, ?, ?, ?, 0, ?)'
                );
                for (const cat of defaultCategories) {
                    stmt.run(cat.cid, cat.name, cat.slug, cat.description, cat.order_num);
                }
                stmt.finalize();
            }
        });

        // Chỉ tự động nạp nodes, domains, articles từ backup cho tài khoản admin
        if (sanitized === 'admin') {
            // Tự động nạp dữ liệu từ thư mục backup nếu bảng local_nodes đang trống
            dbInstance.get('SELECT COUNT(*) as count FROM local_nodes', (err, row) => {
                if (!err && (!row || row.count === 0)) {
                    try {
                        const backupCandidates = [
                            path.join(require('os').homedir(), 'Documents', 'Projects', 'Typing', 'backup', 'admin_nodes_2023.json'),
                            path.join(__dirname, '..', '..', 'backup', 'admin_nodes_2023.json')
                        ];
                        const backupFile = backupCandidates.find(f => fs.existsSync(f));
                        if (backupFile) {
                            const rawContent = fs.readFileSync(backupFile, 'utf8');
                            const nodes = JSON.parse(rawContent);
                            if (Array.isArray(nodes) && nodes.length > 0) {
                                const stmt = dbInstance.prepare(`
                                    INSERT OR REPLACE INTO local_nodes (id, title, url, username, uuids_json, raw_json, created_at, updated_at)
                                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                                `);
                                for (const n of nodes) {
                                    const nodeId = n._id || n.id;
                                    const url = n.url || '';
                                    let title = n.title;
                                    if (!title && Array.isArray(n.meta)) {
                                        for (const m of n.meta) {
                                            if (m && typeof m === 'object' && ((m.name && m.name.toLowerCase().includes('title')) || (m.property && m.property.toLowerCase().includes('title')))) {
                                                title = m.content;
                                                break;
                                            }
                                        }
                                    }
                                    if (!title && n.heading && Array.isArray(n.heading.h1)) {
                                        const h1s = n.heading.h1.filter(x => x && x.trim());
                                        if (h1s.length > 0) title = h1s[0];
                                    }
                                    if (!title) title = url || 'Node';

                                    const username = 'admin';
                                    const uuids = JSON.stringify(n.uuids || []);
                                    const rawJson = JSON.stringify(n);
                                    const createdAt = n.createdAt || n.updatedAt || new Date().toISOString();
                                    const updatedAt = n.updatedAt || createdAt;
                                    stmt.run(nodeId, title, url, username, uuids, rawJson, createdAt, updatedAt);
                                }
                                stmt.finalize();
                                console.log(`[local-nodes] Đã tự động nạp ${nodes.length} bản ghi node từ backup.`);
                            }
                        }
                    } catch (backupErr) {
                        console.error('[local-nodes] Lỗi khi nạp từ backup:', backupErr);
                    }
                }
            });

            // Tự động gộp các bản ghi domain trùng lặp (http/https vs chuẩn hóa) và chỉ nạp từ backup của đúng user khi bảng trống hoàn toàn
            deduplicateLocalDomainsInDb(dbInstance, sanitized).then(() => {
                dbInstance.get('SELECT COUNT(*) as count FROM local_domains', (err, row) => {
                    if (!err && (!row || row.count === 0)) {
                        try {
                            const userBackupFile = path.join(getArticlesDbDir(), 'backup', `${sanitized}_domain_2023.json`);
                            if (fs.existsSync(userBackupFile)) {
                                const rawContent = fs.readFileSync(userBackupFile, 'utf8');
                                const domains = JSON.parse(rawContent);
                                if (Array.isArray(domains) && domains.length > 0) {
                                    const stmt = dbInstance.prepare(`
                                        INSERT OR REPLACE INTO local_domains (
                                            domain, name, username, password, note, monthly_target, writing_style,
                                            ga4_property_id, server_ip, server_username, server_password, extra_json, created_at, updated_at
                                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                                    `);
                                    const extraKeys = ['_id', '_rev', 'disabledDates', 'monthlyTargets', 'autoWrite', 'domainType'];
                                    for (const d of domains) {
                                        const cleanDom = canonicalizeLocalDomainKey(d && d.domain);
                                        if (!cleanDom) continue;
                                        const encPass = encryptDomainPassword(decryptDomainPassword(d.password || ''));
                                        const encServerPass = encryptDomainPassword(decryptDomainPassword(d.serverPassword || ''));
                                        const extra = {};
                                        for (const k of extraKeys) {
                                            if (d[k] !== undefined) extra[k] = d[k];
                                        }
                                        const now = new Date().toISOString();
                                        const rawName = (d.name && String(d.name).trim()) || cleanDom;
                                        const cleanName = (/^https?:\/\//i.test(rawName) && canonicalizeLocalDomainKey(rawName) === cleanDom)
                                            ? cleanDom
                                            : rawName;
                                        stmt.run(
                                            cleanDom,
                                            cleanName,
                                            d.username || '',
                                            encPass,
                                            d.note || '',
                                            Number(d.monthlyTarget) || 0,
                                            d.writingStyle || '',
                                            d.ga4PropertyId || '',
                                            d.serverIp || '',
                                            d.serverUsername || '',
                                            encServerPass,
                                            JSON.stringify(extra),
                                            d.createdAt || now,
                                            d.updatedAt || now
                                        );
                                    }
                                    stmt.finalize();
                                }
                            }
                        } catch (backupErr) {
                            console.error('[local-domains] Lỗi khi nạp từ backup:', backupErr);
                        }
                    }
                });
            });

            // Tự động nạp dữ liệu bài viết từ backup nếu bảng local_articles đang trống
            dbInstance.get('SELECT COUNT(*) as count FROM local_articles', (err, row) => {
                if (!err && (!row || row.count === 0)) {
                    try {
                        const backupCandidates = [
                            path.join(getArticlesDbDir(), 'backup', 'admin_archives_2023.json'),
                            path.join(require('os').homedir(), 'Documents', 'Projects', 'Typing', 'backup', 'admin_archives_2023.json'),
                            path.join(__dirname, '..', '..', 'backup', 'admin_archives_2023.json')
                        ];
                        const backupFile = backupCandidates.find(f => fs.existsSync(f));
                        if (backupFile) {
                            const rawContent = fs.readFileSync(backupFile, 'utf8');
                            const archives = JSON.parse(rawContent);
                            if (Array.isArray(archives) && archives.length > 0) {
                                const stmt = dbInstance.prepare(`
                                    INSERT OR REPLACE INTO local_articles (
                                        uuid, title, url, content, markdown, domain, username,
                                        thumbnail, description, source_json, done_json, trash_json,
                                        seo_json, arr_keyword_json, tags_json, style_json,
                                        format, is_local, is_encrypted, encrypted_payload,
                                        created_at, updated_at
                                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                                `);
                                for (const doc of archives) {
                                    const uuid = doc.uuid || doc._id;
                                    if (!uuid) continue;
                                    const title = doc.title || (doc.name ? doc.name : '');
                                    const url = doc.url || '';
                                    const content = doc.content || '';
                                    const markdown = doc.markdown || '';
                                    const domain = doc.domain || '';
                                    const username = doc.username || 'admin';
                                    const thumbnail = doc.thumbnail || '';
                                    const description = doc.description || '';
                                    const sourceJson = JSON.stringify(doc.source || {});
                                    const doneJson = JSON.stringify(doc.done || {});
                                    const trashJson = JSON.stringify(doc.trash || {});
                                    const seoJson = JSON.stringify(doc.seo || {});
                                    const arrKeywordJson = JSON.stringify(doc.arr_keyword || []);
                                    const tagsJson = JSON.stringify(doc.tags || []);
                                    const styleJson = JSON.stringify(doc.style || {});
                                    const format = doc.format || 'md';
                                    const isLocal = 1;
                                    const isEncrypted = 0;
                                    const encryptedPayload = '';
                                    const createdAt = doc.createdAt || doc.created_at || new Date().toISOString();
                                    const updatedAt = doc.updatedAt || doc.updated_at || createdAt;

                                    stmt.run(
                                        uuid, title, url, content, markdown, domain, username,
                                        thumbnail, description, sourceJson, doneJson, trashJson,
                                        seoJson, arrKeywordJson, tagsJson, styleJson,
                                        format, isLocal, isEncrypted, encryptedPayload,
                                        createdAt, updatedAt
                                    );
                                }
                                stmt.finalize();
                                console.log(`[local-articles] Đã tự động nạp ${archives.length} bài viết từ backup archives.`);
                            }
                        }
                    } catch (backupErr) {
                        console.error('[local-articles] Lỗi khi nạp archives từ backup:', backupErr);
                    }
                }
            });
        }
    });
    return dbInstance;
}

function getLocalArticlesDir(username = 'admin') {
    let documentsPath;
    try {
        if (app && app.getPath) {
            documentsPath = app.getPath('documents');
        }
    } catch (e) {}
    if (!documentsPath) {
        documentsPath = path.join(require('os').homedir(), 'Documents');
    }
    const articlesDir = path.join(documentsPath, 'ai.type', 'local_articles', username);
    if (!fs.existsSync(articlesDir)) {
        fs.mkdirSync(articlesDir, { recursive: true });
    }
    return articlesDir;
}

function sanitizeFilename(name) {
    return (name || 'bai-viet-cuc-bo')
        .toString()
        .trim()
        .replace(/[/\\?%*:|"<>]/g, '_')
        .substring(0, 100);
}

const NANOID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz-';
function generateNanoId(size = 10) {
    let id = '';
    const bytes = crypto.randomBytes(size);
    for (let i = 0; i < size; i++) {
        id += NANOID_ALPHABET[bytes[i] & 63];
    }
    return id;
}

function encryptContent(text, password) {
    const salt = crypto.randomBytes(16);
    const key = crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
    let encrypted = cipher.update(text || '', 'utf8', 'hex');
    encrypted += cipher.final('hex');
    return {
        salt: salt.toString('hex'),
        iv: iv.toString('hex'),
        data: encrypted
    };
}

const SERVER_MASTER_KEYS = [
    'ai_type_secret_key_2026_!@#',
    '31d0a5e6e04fc470418db218464e8ac165816e8309afdd801725e3c2f42c43b8',
    'ai.type.vn-secret-key-2026'
];

function decryptContent(encryptedObj, password) {
    const keysToTry = [password, ...SERVER_MASTER_KEYS].filter(Boolean);
    for (const key of keysToTry) {
        try {
            const salt = Buffer.from(encryptedObj.salt, 'hex');
            const iv = Buffer.from(encryptedObj.iv, 'hex');
            const derivedKey = crypto.pbkdf2Sync(key, salt, 100000, 32, 'sha256');
            const decipher = crypto.createDecipheriv('aes-256-cbc', derivedKey, iv);
            let decrypted = decipher.update(encryptedObj.data, 'hex', 'utf8');
            decrypted += decipher.final('utf8');
            if (decrypted) {
                return { success: true, text: decrypted };
            }
        } catch (e) {}
    }
    return { success: false, error: 'Mật khẩu giải mã không chính xác!' };
}

function getMachineKey() {
    let machineId = '';
    try {
        if (fs.existsSync('/etc/machine-id')) {
            machineId = fs.readFileSync('/etc/machine-id', 'utf8').trim();
        } else if (fs.existsSync('/var/lib/dbus/machine-id')) {
            machineId = fs.readFileSync('/var/lib/dbus/machine-id', 'utf8').trim();
        }
    } catch (e) {}
    if (!machineId) {
        machineId = require('os').hostname() + '_' + require('os').userInfo().username;
    }
    return crypto.createHash('sha256').update(machineId + '_ai_type_domain_vault_salt_2026').digest('hex').substring(0, 32);
}

function encryptDomainPassword(plainText) {
    if (!plainText) return '';
    const str = String(plainText).trim();
    if (!str) return '';
    if (str.startsWith('ENC_AES256:')) return str; // Đã được mã hoá trước đó
    try {
        const key = Buffer.from(getMachineKey(), 'utf8');
        const iv = crypto.randomBytes(16);
        const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
        let encrypted = cipher.update(str, 'utf8', 'hex');
        encrypted += cipher.final('hex');
        return `ENC_AES256:${iv.toString('hex')}:${encrypted}`;
    } catch (err) {
        console.error('[encryptDomainPassword] Lỗi mã hoá:', err);
        return plainText;
    }
}

function decryptDomainPassword(cipherText) {
    if (!cipherText) return '';
    let str = String(cipherText).trim();
    if (!str) return '';

    // 1. Giải mã định dạng mã hóa cục bộ ENC_AES256:IV:CIPHER
    if (str.startsWith('ENC_AES256:')) {
        try {
            const parts = str.split(':');
            if (parts.length === 3) {
                const iv = Buffer.from(parts[1], 'hex');
                const encryptedData = parts[2];
                const key = Buffer.from(getMachineKey(), 'utf8');
                const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
                let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
                decrypted += decipher.final('utf8');
                str = decrypted;
            }
        } catch (err) {
            console.error('[decryptDomainPassword] Lỗi giải mã ENC_AES256:', err);
            return '';
        }
    }

    // 2. Giải mã định dạng mã hóa từ backend type.vn (IV_HEX:CIPHER_HEX, IV dài 32 ký tự hex)
    if (str && str.includes(':')) {
        const defaultKey = 'yEnAi_vX2n#8pM!xZ9yQ@1kW5rT$4sY&';
        let key = (process.env.CRYPTO_SECRET_KEY || defaultKey).padEnd(32, '0').substring(0, 32);
        try {
            const textParts = str.split(':');
            if (textParts.length === 2 && textParts[0].length === 32) {
                const iv = Buffer.from(textParts[0], 'hex');
                const encryptedText = Buffer.from(textParts[1], 'hex');
                const decipher = crypto.createDecipheriv('aes-256-cbc', Buffer.from(key), iv);
                let decrypted = decipher.update(encryptedText);
                decrypted = Buffer.concat([decrypted, decipher.final()]);
                const res = decrypted.toString();
                if (res) return res;
            }
        } catch (e) {
            // Giữ nguyên chuỗi nếu không phải khóa này
        }
    }

    return str;
}

function htmlToMarkdownFallback(html) {
    if (!html) return '';
    let text = html.toString();

    // Tables
    text = text.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (match, tableBody) => {
        const rows = [];
        const trMatches = Array.from(tableBody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi));
        for (const tr of trMatches) {
            const cells = [];
            const thtdMatches = Array.from(tr[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi));
            for (const cell of thtdMatches) {
                cells.push(cell[1].replace(/<[^>]+>/g, '').trim());
            }
            if (cells.length > 0) rows.push(cells);
        }
        if (rows.length === 0) return '';
        let mdTable = '\n\n| ' + rows[0].join(' | ') + ' |\n';
        mdTable += '| ' + rows[0].map(() => '---').join(' | ') + ' |\n';
        for (let r = 1; r < rows.length; r++) {
            mdTable += '| ' + rows[r].join(' | ') + ' |\n';
        }
        return mdTable + '\n';
    });

    // Images
    text = text.replace(/<img[^>]*src=["']([^"']+)["'][^>]*alt=["']([^"']*)["'][^>]*>/gi, '\n\n![$2]($1)\n\n');
    text = text.replace(/<img[^>]*alt=["']([^"']*)["'][^>]*src=["']([^"']+)["'][^>]*>/gi, '\n\n![$1]($2)\n\n');
    text = text.replace(/<img[^>]*src=["']([^"']+)["'][^>]*>/gi, '\n\n![]($1)\n\n');

    // Headings
    text = text.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n\n# $1\n\n');
    text = text.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n\n## $1\n\n');
    text = text.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n\n### $1\n\n');
    text = text.replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, '\n\n#### $1\n\n');
    text = text.replace(/<h5[^>]*>([\s\S]*?)<\/h5>/gi, '\n\n##### $1\n\n');
    text = text.replace(/<h6[^>]*>([\s\S]*?)<\/h6>/gi, '\n\n###### $1\n\n');

    // Bold, Italic, Links
    text = text.replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**');
    text = text.replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, '**$1**');
    text = text.replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '*$1*');
    text = text.replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, '*$1*');
    text = text.replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)');

    // Paragraphs, Blockquotes, Line breaks
    text = text.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, '\n\n> $1\n\n');
    text = text.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, '\n\n$1\n\n');
    text = text.replace(/<br\s*\/?>/gi, '\n');

    // Clean remaining tags & HTML entities
    text = text.replace(/<[^>]+>/g, '');
    text = text.replace(/&nbsp;/gi, ' ');
    text = text.replace(/&amp;/gi, '&');
    text = text.replace(/&lt;/gi, '<');
    text = text.replace(/&gt;/gi, '>');
    text = text.replace(/&quot;/gi, '"');
    text = text.replace(/&#39;/gi, "'");
    text = text.replace(/\n{3,}/g, '\n\n').trim();

    return text;
}

const PORTABLE_CONFIG_KDF_ITERATIONS = 210000;
const PORTABLE_DEFAULT_APP_SECRET = 'ai.type.portable.v2::app-default::7f9c2e4b1a8d6035e9c1b4a7d2f8063e';
const PORTABLE_USER_PASS_PREFIX = 'ai.type.portable.v2::user::';

function enforceOwnerOnlyFileMode(targetPath) {
    try {
        if (targetPath && fs.existsSync(targetPath)) {
            fs.chmodSync(targetPath, 0o600);
        }
    } catch (_) {}
}

function deriveLocalSettingsMachineKey(safeAccountId, saltBuffer) {
    const secret = `${getMachineKey()}::${safeAccountId}::ai.type.local.vault.v2`;
    return crypto.pbkdf2Sync(secret, saltBuffer, 150000, 32, 'sha256');
}

function isOsKeychainAvailable() {
    try {
        return !!(
            safeStorage &&
            typeof safeStorage.isEncryptionAvailable === 'function' &&
            safeStorage.isEncryptionAvailable()
        );
    } catch (_) {
        return false;
    }
}

function encryptPortableConfigBundle(bundleObj, rawPassword = '') {
    const cleanPass = typeof rawPassword === 'string' ? rawPassword : '';
    const passwordProtected = cleanPass.length > 0;
    const effectivePassphrase = passwordProtected
        ? `${PORTABLE_USER_PASS_PREFIX}${cleanPass}`
        : PORTABLE_DEFAULT_APP_SECRET;

    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const key = crypto.pbkdf2Sync(
        effectivePassphrase,
        salt,
        PORTABLE_CONFIG_KDF_ITERATIONS,
        32,
        'sha256'
    );
    const plainJson = JSON.stringify(bundleObj || {});
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encBuf = Buffer.concat([cipher.update(plainJson, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    return {
        format: 'ai.type.account-settings.encrypted',
        version: 2,
        passwordProtected,
        exportedAt: new Date().toISOString(),
        salt: salt.toString('base64'),
        iv: iv.toString('base64'),
        tag: tag.toString('base64'),
        cipher: encBuf.toString('base64')
    };
}

function decryptPortableConfigBundle(envelope, rawPassword = '') {
    if (!envelope || typeof envelope !== 'object') {
        return { ok: false, error: 'Dữ liệu gói cấu hình mã hóa không hợp lệ.' };
    }
    const cleanPass = typeof rawPassword === 'string' ? rawPassword : '';
    if (envelope.passwordProtected && !cleanPass) {
        return { ok: false, needsPassword: true, error: 'File cấu hình này được bảo vệ bằng mật khẩu.' };
    }
    const effectivePassphrase = envelope.passwordProtected
        ? `${PORTABLE_USER_PASS_PREFIX}${cleanPass}`
        : PORTABLE_DEFAULT_APP_SECRET;

    try {
        const iterations = Number(envelope.iterations) > 0
            ? Math.min(Number(envelope.iterations), 1000000)
            : PORTABLE_CONFIG_KDF_ITERATIONS;
        const salt = Buffer.from(String(envelope.salt || ''), 'base64');
        const iv = Buffer.from(String(envelope.iv || ''), 'base64');
        const tag = Buffer.from(String(envelope.tag || ''), 'base64');
        const cipherBuf = Buffer.from(String(envelope.cipher || ''), 'base64');
        if (salt.length < 8 || iv.length < 12 || tag.length !== 16 || cipherBuf.length === 0) {
            return { ok: false, error: 'Cấu trúc dữ liệu mã hóa bị hỏng hoặc thiếu tham số.' };
        }

        const key = crypto.pbkdf2Sync(effectivePassphrase, salt, iterations, 32, 'sha256');
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(tag);
        const decText = Buffer.concat([decipher.update(cipherBuf), decipher.final()]).toString('utf8');
        const parsed = JSON.parse(decText);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return { ok: false, error: 'Dữ liệu sau giải mã không đúng định dạng cấu hình.' };
        }
        return { ok: true, data: parsed };
    } catch (_) {
        return {
            ok: false,
            wrongPassword: !!envelope.passwordProtected,
            error: envelope.passwordProtected
                ? 'Mật khẩu giải mã không chính xác!'
                : 'Không thể giải mã file cấu hình (file bị hỏng hoặc đã bị chỉnh sửa).'
        };
    }
}

function getAccountSettingsFilePath(accountId = 'admin') {
    const safeId = sanitizeUsername(accountId || getActiveLocalUsername() || 'admin');
    return path.join(getArticlesDbDir(), `account_settings_${safeId}.json`);
}

function writeLocalAccountSettingsFile(accountId = 'admin', settingsObj = {}) {
    const resolvedAccount = String(accountId || getActiveLocalUsername() || 'admin').trim() || 'admin';
    const safeId = sanitizeUsername(resolvedAccount);
    const filePath = getAccountSettingsFilePath(resolvedAccount);
    const cleanSettings = (settingsObj && typeof settingsObj === 'object' && !Array.isArray(settingsObj))
        ? settingsObj
        : {};
    const plainJson = JSON.stringify(cleanSettings);
    const updatedAt = new Date().toISOString();

    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const key = deriveLocalSettingsMachineKey(safeId, salt);
    const machineCipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encBuf = Buffer.concat([machineCipher.update(plainJson, 'utf8'), machineCipher.final()]);
    const tag = machineCipher.getAuthTag();
    const m2Envelope = {
        salt: salt.toString('base64'),
        iv: iv.toString('base64'),
        tag: tag.toString('base64'),
        cipher: encBuf.toString('base64')
    };

    let record;
    if (isOsKeychainAvailable()) {
        const encryptedBuf = safeStorage.encryptString(plainJson);
        record = {
            format: 'ai.type.account-settings.vault',
            version: 2,
            m: 1,
            account: resolvedAccount,
            updatedAt,
            cipher: encryptedBuf.toString('base64'),
            m2: m2Envelope
        };
    } else {
        record = {
            format: 'ai.type.account-settings.vault',
            version: 2,
            m: 2,
            account: resolvedAccount,
            updatedAt,
            salt: m2Envelope.salt,
            iv: m2Envelope.iv,
            tag: m2Envelope.tag,
            cipher: m2Envelope.cipher
        };
    }

    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
    enforceOwnerOnlyFileMode(tmpPath);
    fs.renameSync(tmpPath, filePath);
    enforceOwnerOnlyFileMode(filePath);
    return { filePath, updatedAt };
}

function decryptMachineVaultEnvelope(safeId, env) {
    if (!env || !env.salt || !env.iv || !env.tag || !env.cipher) return null;
    const salt = Buffer.from(String(env.salt), 'base64');
    const iv = Buffer.from(String(env.iv), 'base64');
    const tag = Buffer.from(String(env.tag), 'base64');
    const cipherBuf = Buffer.from(String(env.cipher), 'base64');
    const key = deriveLocalSettingsMachineKey(safeId, salt);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(cipherBuf), decipher.final()]).toString('utf8');
}

function readLocalAccountSettingsFile(accountId = 'admin') {
    const resolvedAccount = String(accountId || getActiveLocalUsername() || 'admin').trim() || 'admin';
    const safeId = sanitizeUsername(resolvedAccount);
    const filePath = getAccountSettingsFilePath(resolvedAccount);
    try {
        if (!fs.existsSync(filePath)) {
            return { exists: false, filePath, settings: null, updatedAt: null };
        }
        enforceOwnerOnlyFileMode(filePath);
        const rawText = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
        const parsed = JSON.parse(rawText);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return { exists: false, filePath, settings: null, updatedAt: null };
        }

        // Định dạng Vault v2 đã mã hóa bảo mật trên đĩa
        if (parsed.format === 'ai.type.account-settings.vault' && parsed.version === 2) {
            let decJson = '';
            let recoveredViaMachineKey = false;
            if (parsed.m === 1 || parsed.mode === 'os-keychain') {
                if (isOsKeychainAvailable()) {
                    try {
                        decJson = safeStorage.decryptString(Buffer.from(String(parsed.cipher || ''), 'base64'));
                    } catch (ssErr) {
                        // Khác Keychain identity (vd: chuyển qua lại giữa bản Dev Electron và bản đóng gói) -> thử giải mã bằng khóa phần cứng cùng máy (m2)
                        if (parsed.m2) {
                            try {
                                decJson = decryptMachineVaultEnvelope(safeId, parsed.m2) || '';
                                recoveredViaMachineKey = Boolean(decJson);
                            } catch (_) {}
                        }
                        if (!decJson) {
                            console.warn(
                                `[LocalAccountSettings] Khóa Keychain khác phiên bản build (${safeId}) — sẽ tự đồng bộ lại Vault từ phiên hiện tại.`
                            );
                            return {
                                exists: false,
                                filePath,
                                settings: null,
                                updatedAt: null,
                                keychainMismatch: true
                            };
                        }
                    }
                } else if (parsed.m2) {
                    decJson = decryptMachineVaultEnvelope(safeId, parsed.m2) || '';
                    recoveredViaMachineKey = Boolean(decJson);
                } else {
                    return {
                        exists: false,
                        filePath,
                        settings: null,
                        updatedAt: null,
                        error: 'Không thể mở khóa dữ liệu cấu hình trên hệ thống này.'
                    };
                }
            } else if (parsed.m === 2 || parsed.mode === 'machine-aes-256-gcm') {
                decJson = decryptMachineVaultEnvelope(safeId, parsed) || '';
            } else {
                return { exists: false, filePath, settings: null, updatedAt: null };
            }

            if (!decJson) {
                return { exists: false, filePath, settings: null, updatedAt: null };
            }

            const settings = JSON.parse(decJson);
            if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
                return { exists: false, filePath, settings: null, updatedAt: null };
            }

            // Nếu vừa mở khóa dự phòng bằng m2 hoặc file v2 cũ chưa có m2 -> tự động nâng cấp ghi lại Vault kèm cả m1 + m2
            if (recoveredViaMachineKey || (parsed.m === 1 && !parsed.m2)) {
                try {
                    writeLocalAccountSettingsFile(resolvedAccount, settings);
                } catch (_) {}
            }

            return {
                exists: true,
                filePath,
                settings,
                updatedAt: parsed.updatedAt || null
            };
        }

        // Tự động nâng cấp file plaintext v1 cũ sang định dạng Vault v2 mã hóa + quyền 0600
        const legacySettings = (parsed.settings && typeof parsed.settings === 'object' && !Array.isArray(parsed.settings))
            ? parsed.settings
            : parsed;
        const legacyUpdatedAt = parsed.updatedAt || new Date().toISOString();
        try {
            writeLocalAccountSettingsFile(resolvedAccount, legacySettings);
        } catch (migErr) {
            console.warn('[LocalAccountSettings] Không thể tự động nâng cấp mã hóa file v1:', migErr);
        }
        return {
            exists: true,
            filePath,
            settings: legacySettings,
            updatedAt: legacyUpdatedAt
        };
    } catch (err) {
        console.error('[LocalAccountSettings] Lỗi đọc/giải mã file cấu hình local:', err);
        return { exists: false, filePath, settings: null, updatedAt: null, error: err.message };
    }
}

function registerLocalArticlesHandlers() {
    ipcMain.removeHandler('settings-mirror:save');
    ipcMain.handle('settings-mirror:save', async (_event, payload) => {
        try {
            if (payload && typeof payload === 'object' && payload.action === 'export-dialog') {
                const accountId = String(payload.accountId || getActiveLocalUsername() || 'admin').trim() || 'admin';
                const safeId = sanitizeUsername(accountId);
                const dateStr = new Date().toISOString().slice(0, 10);
                const defaultRootDir = path.dirname(getArticlesDbDir());
                const defaultPath = path.join(defaultRootDir, `ai-type-config-${safeId}-${dateStr}.json`);
                const rawBundle = (payload.bundle && typeof payload.bundle === 'object')
                    ? payload.bundle
                    : {
                        format: 'ai.type.account-settings',
                        version: 1,
                        exportedAt: new Date().toISOString(),
                        account: accountId,
                        settings: (payload.settings && typeof payload.settings === 'object') ? payload.settings : {}
                    };

                const encryptedEnvelope = rawBundle.format === 'ai.type.account-settings.encrypted'
                    ? rawBundle
                    : encryptPortableConfigBundle(rawBundle, payload.password || '');

                const { canceled, filePath } = await dialog.showSaveDialog({
                    title: 'Xuất cấu hình tài khoản AI.Type đã mã hóa (.json)',
                    defaultPath,
                    filters: [{ name: 'AI.Type Encrypted Config (*.json)', extensions: ['json'] }]
                });
                if (canceled || !filePath) {
                    return { ok: false, canceled: true };
                }
                const finalPath = filePath.toLowerCase().endsWith('.json') ? filePath : `${filePath}.json`;
                fs.mkdirSync(path.dirname(finalPath), { recursive: true });
                fs.writeFileSync(finalPath, JSON.stringify(encryptedEnvelope, null, 2), {
                    encoding: 'utf8',
                    mode: 0o600
                });
                enforceOwnerOnlyFileMode(finalPath);
                return {
                    ok: true,
                    filePath: finalPath,
                    passwordProtected: !!encryptedEnvelope.passwordProtected
                };
            }

            if (!payload || typeof payload !== 'object') {
                return { ok: false, error: 'Payload không hợp lệ.' };
            }
            const accountId = String(payload.accountId || payload.username || getActiveLocalUsername() || 'admin').trim() || 'admin';
            if (!payload.settings || typeof payload.settings !== 'object' || Array.isArray(payload.settings)) {
                return { ok: false, error: 'Thiếu dữ liệu settings hợp lệ.' };
            }
            const saved = writeLocalAccountSettingsFile(accountId, payload.settings);
            return { ok: true, filePath: saved.filePath, updatedAt: saved.updatedAt };
        } catch (err) {
            console.error('[LocalAccountSettings] Lỗi lưu/xuất cấu hình local:', err);
            return { ok: false, error: String((err && err.message) || err) };
        }
    });

    ipcMain.removeHandler('settings-mirror:load');
    ipcMain.handle('settings-mirror:load', async (_event, payload) => {
        try {
            if (payload && typeof payload === 'object' && payload.action === 'decrypt-envelope') {
                const dec = decryptPortableConfigBundle(payload.envelope, payload.password || '');
                return dec;
            }

            if (payload && typeof payload === 'object' && payload.action === 'import-dialog') {
                const defaultRootDir = path.dirname(getArticlesDbDir());
                const { canceled, filePaths } = await dialog.showOpenDialog({
                    title: 'Nhập cấu hình tài khoản AI.Type (.json)',
                    defaultPath: defaultRootDir,
                    properties: ['openFile'],
                    filters: [{ name: 'AI.Type Config (*.json)', extensions: ['json'] }]
                });
                if (canceled || !Array.isArray(filePaths) || filePaths.length === 0) {
                    return { ok: false, canceled: true };
                }
                const selectedPath = filePaths[0];
                const rawText = fs.readFileSync(selectedPath, 'utf8').replace(/^\uFEFF/, '');
                const parsed = JSON.parse(rawText);
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                    return { ok: false, error: 'File JSON không đúng định dạng cấu hình tài khoản.' };
                }

                if (parsed.format === 'ai.type.account-settings.encrypted') {
                    if (parsed.passwordProtected && !payload.password) {
                        return {
                            ok: true,
                            needsPassword: true,
                            filePath: selectedPath,
                            encryptedEnvelope: parsed
                        };
                    }
                    const dec = decryptPortableConfigBundle(parsed, payload.password || '');
                    if (!dec.ok) {
                        return {
                            ok: false,
                            wrongPassword: !!dec.wrongPassword,
                            needsPassword: !!dec.needsPassword,
                            filePath: selectedPath,
                            encryptedEnvelope: parsed,
                            error: dec.error
                        };
                    }
                    return { ok: true, filePath: selectedPath, data: dec.data };
                }

                return { ok: true, filePath: selectedPath, data: parsed };
            }

            const accountId = (payload && typeof payload === 'object')
                ? (payload.accountId || payload.username || getActiveLocalUsername() || 'admin')
                : (payload || getActiveLocalUsername() || 'admin');
            const loaded = readLocalAccountSettingsFile(accountId);
            return {
                ok: true,
                exists: loaded.exists,
                filePath: loaded.filePath,
                settings: loaded.settings,
                updatedAt: loaded.updatedAt
            };
        } catch (err) {
            console.error('[LocalAccountSettings] Lỗi đọc/nhập cấu hình local:', err);
            return { ok: false, exists: false, settings: null, error: String((err && err.message) || err) };
        }
    });

    ipcMain.removeHandler('settings-mirror:clear');
    ipcMain.handle('settings-mirror:clear', async (_event, payload) => {
        try {
            const accountId = (payload && typeof payload === 'object')
                ? (payload.accountId || payload.username || getActiveLocalUsername() || 'admin')
                : (payload || getActiveLocalUsername() || 'admin');
            const filePath = getAccountSettingsFilePath(accountId);
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }
            return { ok: true, filePath };
        } catch (err) {
            return { ok: false, error: String((err && err.message) || err) };
        }
    });

    ipcMain.handle('set-active-local-user', async (event, payload) => {
        try {
            const username = (payload && typeof payload === 'object') ? (payload.username || payload.name || payload.email) : payload;
            setActiveLocalUsername(username);
            getArticlesDatabase(username);
            return { success: true, activeUser: activeLocalUsername };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    // Khởi tạo bảng ngay khi đăng ký handler
    getArticlesDatabase();

    /**
     * Ghi bài viết trực tiếp vào database SQLite local (articles.sqlite)
     */
    ipcMain.handle('save-local-article', async (event, payload) => {
        try {
            const {
                title,
                url,
                content,
                markdown,
                domain,
                username = 'admin',
                uuid,
                tags,
                source,
                done,
                trash,
                seo,
                arr_keyword,
                style,
                thumbnail,
                description,
                format = 'md',
                password
            } = payload || {};

            if (!content && !title && !markdown && (!done || done.length === 0)) {
                return { success: false, error: 'Tiêu đề hoặc nội dung bài viết không được để trống' };
            }

            const targetUuid = uuid || generateNanoId(10);
            const isEncrypted = !!password;
            let storedContent = content || '';
            let pureMarkdown = markdown || htmlToMarkdownFallback(content || (Array.isArray(done) ? done.join('\n\n') : ''));
            let encryptedPayload = null;

            if (isEncrypted) {
                encryptedPayload = encryptContent(content || (Array.isArray(done) ? done.join('\n\n') : ''), password);
                storedContent = '[NỘI DUNG ĐÃ ĐƯỢC MÃ HÓA AES-256 BẰNG MẬT KHẨU]';
                pureMarkdown = '[NỘI DUNG ĐÃ ĐƯỢC MÃ HÓA AES-256 BẰNG MẬT KHẨU]';
            }

            const nowIso = new Date().toISOString();
            const createdAt = payload.created_at || payload.createdAt || nowIso;
            const updatedAt = nowIso;
            const domainStr = typeof domain === 'object' && domain ? (domain.domain || 'local.ai.type') : (domain || 'local.ai.type');

            const sourceJson = source ? JSON.stringify(source) : null;
            const doneJson = done ? JSON.stringify(done) : (content ? JSON.stringify([content]) : null);
            const trashJson = trash ? JSON.stringify(trash) : null;
            const seoJson = seo ? JSON.stringify(seo) : null;
            const arrKeywordJson = arr_keyword ? JSON.stringify(arr_keyword) : null;
            const tagsJson = tags ? JSON.stringify(tags) : null;
            const styleJson = style ? JSON.stringify(style) : null;
            const encPayloadJson = encryptedPayload ? JSON.stringify(encryptedPayload) : null;

            const db = getArticlesDatabase(username);
            await new Promise((resolve, reject) => {
                const query = `
                    INSERT INTO local_articles (
                        uuid, title, url, content, markdown, domain, username, thumbnail, description,
                        source_json, done_json, trash_json, seo_json, arr_keyword_json, tags_json, style_json,
                        format, is_local, is_encrypted, encrypted_payload, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(uuid) DO UPDATE SET
                        title = excluded.title,
                        url = excluded.url,
                        content = excluded.content,
                        markdown = excluded.markdown,
                        domain = excluded.domain,
                        username = excluded.username,
                        thumbnail = excluded.thumbnail,
                        description = excluded.description,
                        source_json = excluded.source_json,
                        done_json = excluded.done_json,
                        trash_json = excluded.trash_json,
                        seo_json = excluded.seo_json,
                        arr_keyword_json = excluded.arr_keyword_json,
                        tags_json = excluded.tags_json,
                        style_json = excluded.style_json,
                        format = excluded.format,
                        is_local = excluded.is_local,
                        is_encrypted = excluded.is_encrypted,
                        encrypted_payload = excluded.encrypted_payload,
                        updated_at = excluded.updated_at
                `;

                db.run(query, [
                    targetUuid,
                    title || 'Bài viết chưa đặt tên',
                    url || '',
                    isEncrypted ? storedContent : (content || ''),
                    pureMarkdown,
                    domainStr,
                    username,
                    thumbnail || '',
                    description || '',
                    sourceJson,
                    doneJson,
                    trashJson,
                    seoJson,
                    arrKeywordJson,
                    tagsJson,
                    styleJson,
                    format,
                    1,
                    isEncrypted ? 1 : 0,
                    encPayloadJson,
                    createdAt,
                    updatedAt
                ], function (err) {
                    if (err) reject(err);
                    else resolve();
                });
            });

            // Tùy chọn lưu thêm bản sao file .md phụ trong local_articles
            try {
                const articlesDir = getLocalArticlesDir(username);
                const safeTitle = sanitizeFilename(title);
                const filenameBase = `${safeTitle}_${targetUuid}`;
                const mdHeader = `# ${title || 'Bài viết chưa đặt tên'}\n\n> **Domain**: ${domainStr} | **Tạo lúc**: ${createdAt} ${isEncrypted ? '| **BẢO VỆ MẬT KHẨU (AES-256)**' : ''}\n\n---\n\n`;
                const mdPath = path.join(articlesDir, `${filenameBase}.md`);
                fs.writeFileSync(mdPath, mdHeader + (isEncrypted ? `\`\`\`encrypted\n${JSON.stringify(encryptedPayload)}\n\`\`\`` : pureMarkdown), 'utf8');
            } catch (e) {}

            return {
                success: true,
                uuid: targetUuid,
                dbPath: getArticlesDbPath(),
                is_encrypted: isEncrypted,
                message: `Đã lưu thành công bài viết vào local database: ${getArticlesDbPath()}`
            };
        } catch (error) {
            console.error('[save-local-article] Lỗi khi lưu bài viết vào database local:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Mở hộp thoại Save Dialog cho phép người dùng chọn nơi lưu file Markdown (.md) hoặc JSON (.json) trên máy
     */
    ipcMain.handle('export-local-article-dialog', async (event, payload) => {
        try {
            const { title, content, markdown, domain, tags, format = 'md', password } = payload || {};
            const safeTitle = sanitizeFilename(title);
            const defaultExtension = format === 'json' ? 'json' : 'md';

            const { canceled, filePath } = await dialog.showSaveDialog({
                title: 'Lưu bài viết xuống ổ đĩa cục bộ',
                defaultPath: `${safeTitle}.${defaultExtension}`,
                filters: [
                    { name: 'Markdown File (*.md)', extensions: ['md'] },
                    { name: 'JSON Metadata File (*.json)', extensions: ['json'] }
                ]
            });

            if (canceled || !filePath) return { success: false, canceled: true };

            const isEncrypted = !!password;
            let outputContent = content || '';
            let pureMarkdown = markdown || htmlToMarkdownFallback(content || '');
            let encryptedPayload = null;

            if (isEncrypted) {
                encryptedPayload = encryptContent(content || '', password);
                outputContent = '[NỘI DUNG ĐÃ ĐƯỢC MÃ HÓA AES-256 BẰNG MẬT KHẨU]';
                pureMarkdown = '[NỘI DUNG ĐÃ ĐƯỢC MÃ HÓA AES-256 BẰNG MẬT KHẨU]';
            }

            const ext = path.extname(filePath).toLowerCase();
            if (ext === '.json') {
                const data = {
                    title: title || 'Bài viết chưa đặt tên',
                    content: outputContent,
                    markdown: pureMarkdown,
                    encrypted_payload: encryptedPayload,
                    domain: domain || 'local.ai.type',
                    tags: tags || [],
                    is_local: true,
                    is_encrypted: isEncrypted,
                    exported_at: new Date().toISOString()
                };
                fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
            } else {
                const mdHeader = `# ${title || 'Bài viết chưa đặt tên'}\n\n> **Domain**: ${domain || 'local.ai.type'} | **Xuất lúc**: ${new Date().toLocaleString('vi-VN')} ${isEncrypted ? '| **BẢO VỆ MẬT KHẨU (AES-256)**' : ''}\n\n---\n\n`;
                fs.writeFileSync(filePath, mdHeader + (isEncrypted ? `\`\`\`encrypted\n${JSON.stringify(encryptedPayload)}\n\`\`\`` : pureMarkdown), 'utf8');
            }

            return { success: true, filePath, message: `Đã xuất bài viết ra tệp: ${filePath}` };
        } catch (error) {
            console.error('Lỗi khi xuất bài viết:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Lấy danh sách các bài viết lưu trong database local SQLite (articles.sqlite)
     * Mặc định chỉ truy xuất metadata siêu nhẹ (bỏ qua content/markdown/done_json/base64 trong source_json)
     * để không bao giờ gây nghẽn IPC / treo luồng UI khi nạp danh sách hàng nghìn bài viết.
     */
    ipcMain.handle('list-local-articles', async (event, payload) => {
        try {
            const {
                username = getActiveLocalUsername(),
                uuids,
                keyword,
                domain,
                includeContent = false
            } = payload || {};
            const db = getArticlesDatabase(username);

            const rows = await new Promise((resolve, reject) => {
                const selectCols = includeContent
                    ? 'a.*, (s.uuid IS NOT NULL) AS has_script'
                    : `a.uuid,
                       a.title,
                       a.url,
                       a.domain,
                       a.username,
                       CASE WHEN length(a.thumbnail) <= 4096 THEN a.thumbnail ELSE NULL END AS thumbnail,
                       substr(a.description, 1, 600) AS description,
                       a.tags_json,
                       CASE
                           WHEN a.source_json IS NOT NULL AND json_valid(a.source_json) THEN json_object(
                               'wp_domain', json_extract(a.source_json, '$.wp_domain'),
                               'wp_post_link', json_extract(a.source_json, '$.wp_post_link'),
                               'wp_link', json_extract(a.source_json, '$.wp_link'),
                               'wp_post_id', json_extract(a.source_json, '$.wp_post_id'),
                               'post_url', json_extract(a.source_json, '$.post_url'),
                               'wpPosts', json_extract(a.source_json, '$.wpPosts'),
                               'encrypted', json_extract(a.source_json, '$.encrypted'),
                               'is_encrypted', json_extract(a.source_json, '$.is_encrypted'),
                               'style', json_extract(a.source_json, '$.style')
                           )
                           ELSE NULL
                       END AS source_json,
                       a.is_local,
                       a.is_encrypted,
                       a.created_at,
                       a.updated_at,
                       (s.uuid IS NOT NULL) AS has_script`;

                let query = `SELECT ${selectCols} FROM local_articles a LEFT JOIN local_scripts s ON a.uuid = s.uuid`;
                const conditions = [];
                const params = [];

                if (username && username !== 'all') {
                    conditions.push('a.username = ?');
                    params.push(username);
                }

                if (Array.isArray(uuids) && uuids.length > 0) {
                    const placeholders = uuids.map(() => '?').join(',');
                    conditions.push(`a.uuid IN (${placeholders})`);
                    params.push(...uuids);
                } else if (typeof uuids === 'string' && uuids.trim()) {
                    conditions.push('a.uuid = ?');
                    params.push(uuids.trim());
                }

                if (keyword && keyword.trim()) {
                    conditions.push('(a.title LIKE ? OR a.description LIKE ?)');
                    const kw = `%${keyword.trim()}%`;
                    params.push(kw, kw);
                }

                if (domain && domain.trim()) {
                    conditions.push('a.domain = ?');
                    params.push(domain.trim());
                }

                if (conditions.length > 0) {
                    query += ' WHERE ' + conditions.join(' AND ');
                }

                query += ' ORDER BY a.updated_at DESC, a.created_at DESC';

                db.all(query, params, (err, resultRows) => {
                    if (err) reject(err);
                    else resolve(resultRows || []);
                });
            });

            const articles = rows.map(r => {
                let parsedTags = [];
                try {
                    if (r.tags_json) parsedTags = JSON.parse(r.tags_json);
                } catch (e) {}

                let parsedSource = null;
                try {
                    if (r.source_json) parsedSource = JSON.parse(r.source_json);
                } catch (e) {}

                let parsedDone = null;
                if (includeContent && r.done_json) {
                    try {
                        parsedDone = JSON.parse(r.done_json);
                    } catch (e) {}
                }

                const item = {
                    uuid: r.uuid,
                    title: r.title,
                    url: r.url,
                    domain: r.domain,
                    username: r.username,
                    thumbnail: r.thumbnail,
                    description: r.description,
                    tags: parsedTags,
                    source: parsedSource,
                    is_local: true,
                    is_encrypted: !!r.is_encrypted,
                    has_script: !!r.has_script,
                    created_at: r.created_at,
                    updated_at: r.updated_at
                };

                if (includeContent) {
                    item.done = parsedDone;
                    item.content = r.content;
                    item.markdown = r.markdown;
                }

                return item;
            });

            return { success: true, articles, total: articles.length };
        } catch (error) {
            console.error('[list-local-articles] Lỗi khi lấy danh sách từ SQLite local:', error);
            return { success: false, error: error.message, articles: [] };
        }
    });

    /**
     * Đọc chi tiết một bài viết cục bộ từ database SQLite local (Giải mã nếu có mật khẩu)
     */
    ipcMain.handle('read-local-article', async (event, payload) => {
        try {
            const { uuid, username = getActiveLocalUsername(), password } = payload || {};
            if (!uuid) {
                return { success: false, error: 'Thiếu UUID bài viết cục bộ' };
            }

            const db = getArticlesDatabase(username);
            const row = await new Promise((resolve, reject) => {
                db.get('SELECT * FROM local_articles WHERE uuid = ?', [uuid], (err, r) => {
                    if (err) reject(err);
                    else resolve(r);
                });
            });

            if (!row) {
                return { success: false, error: 'Không tìm thấy bài viết trong database local' };
            }

            let parsedSource = null;
            try {
                if (row.source_json) parsedSource = JSON.parse(row.source_json);
            } catch (e) {}

            let parsedDone = null;
            try {
                if (row.done_json) parsedDone = JSON.parse(row.done_json);
            } catch (e) {}

            let parsedTrash = null;
            try {
                if (row.trash_json) parsedTrash = JSON.parse(row.trash_json);
            } catch (e) {}

            let parsedSeo = null;
            try {
                if (row.seo_json) parsedSeo = JSON.parse(row.seo_json);
            } catch (e) {}

            let parsedArrKeyword = null;
            try {
                if (row.arr_keyword_json) parsedArrKeyword = JSON.parse(row.arr_keyword_json);
            } catch (e) {}

            let parsedTags = [];
            try {
                if (row.tags_json) parsedTags = JSON.parse(row.tags_json);
            } catch (e) {}

            let parsedStyle = null;
            try {
                if (row.style_json) parsedStyle = JSON.parse(row.style_json);
            } catch (e) {}

            let encryptedPayload = null;
            try {
                if (row.encrypted_payload) encryptedPayload = JSON.parse(row.encrypted_payload);
            } catch (e) {}

            const article = {
                uuid: row.uuid,
                title: row.title,
                url: row.url,
                content: row.content,
                markdown: row.markdown,
                domain: row.domain,
                username: row.username,
                thumbnail: row.thumbnail,
                description: row.description,
                source: parsedSource,
                done: parsedDone,
                trash: parsedTrash,
                seo: parsedSeo,
                arr_keyword: parsedArrKeyword,
                tags: parsedTags,
                style: parsedStyle,
                is_local: true,
                is_encrypted: !!row.is_encrypted,
                encrypted_payload: encryptedPayload,
                created_at: row.created_at,
                createdAt: row.created_at,
                updated_at: row.updated_at,
                updatedAt: row.updated_at
            };

            if (article.is_encrypted) {
                if (!password) {
                    return {
                        success: true,
                        is_encrypted: true,
                        article: {
                            ...article,
                            content: '',
                            done: []
                        }
                    };
                }

                if (!article.encrypted_payload) {
                    return { success: false, error: 'Dữ liệu mã hóa bị hỏng hoặc không hợp lệ' };
                }

                const result = decryptContent(article.encrypted_payload, password);
                if (!result.success) {
                    return { success: false, error: result.error, is_encrypted: true };
                }

                return {
                    success: true,
                    is_encrypted: true,
                    unlocked: true,
                    article: {
                        ...article,
                        content: result.text,
                        done: [result.text]
                    }
                };
            }

            return { success: true, is_encrypted: false, article, data: article };
        } catch (error) {
            console.error('[read-local-article] Lỗi khi đọc bài viết từ SQLite local:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Xóa bài viết khỏi database SQLite local
     */
    ipcMain.handle('delete-local-article', async (event, payload) => {
        try {
            const { uuid, username = getActiveLocalUsername() } = payload || {};
            if (!uuid) return { success: false, error: 'Thiếu UUID bài viết' };

            const db = getArticlesDatabase(username);
            const deletedCount = await new Promise((resolve, reject) => {
                db.run('DELETE FROM local_articles WHERE uuid = ?', [uuid], function (err) {
                    if (err) reject(err);
                    else resolve(this.changes || 0);
                });
            });

            // Đồng thời dọn dẹp các file md phụ nếu có
            try {
                const articlesDir = getLocalArticlesDir(username);
                const files = fs.readdirSync(articlesDir);
                for (const file of files) {
                    if (file.includes(uuid)) {
                        fs.unlinkSync(path.join(articlesDir, file));
                    }
                }
            } catch (e) {}

            return { success: true, deletedCount, message: `Đã xóa bài viết khỏi local database (${deletedCount} bản ghi)` };
        } catch (error) {
            console.error('[delete-local-article] Lỗi khi xóa bài viết khỏi SQLite local:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Lấy danh sách bộ sưu tập từ database SQLite local
     */
    ipcMain.handle('list-local-collections', async (event, payload) => {
        try {
            const { username = getActiveLocalUsername() } = payload || {};
            const db = getArticlesDatabase(username);

            const rows = await new Promise((resolve, reject) => {
                db.all('SELECT * FROM local_collections WHERE id NOT LIKE "rel:%" ORDER BY updated_at DESC', [], (err, resultRows) => {
                    if (err) reject(err);
                    else resolve(resultRows || []);
                });
            });

            const collections = rows.map(r => {
                let parsedUuids = [];
                try {
                    if (r.uuids_json) parsedUuids = JSON.parse(r.uuids_json);
                } catch (e) {}

                return {
                    _id: r.id,
                    id: r.id,
                    title: r.title,
                    url: r.url,
                    picture: r.picture,
                    excerpt: r.excerpt,
                    username: r.username,
                    uuid: parsedUuids,
                    count: parsedUuids.length,
                    has_script: !!r.has_script,
                    createdAt: r.created_at,
                    updatedAt: r.updated_at
                };
            });

            return { success: true, data: collections, total: collections.length };
        } catch (error) {
            console.error('[list-local-collections] Lỗi:', error);
            return { success: false, error: error.message, data: [] };
        }
    });

    /**
     * Tạo hoặc lưu bộ sưu tập cục bộ
     */
    ipcMain.handle('save-local-collection', async (event, payload) => {
        try {
            const { id = crypto.randomUUID(), title, url, picture = '', excerpt = '', username = getActiveLocalUsername(), uuid = [] } = payload || {};
            if (!title) {
                return { success: false, message: 'Tiêu đề bộ sưu tập không được để trống.' };
            }
            const db = getArticlesDatabase(username);
            const uuidsList = Array.isArray(uuid) ? uuid : (uuid ? [uuid] : []);
            const now = new Date().toISOString();

            await new Promise((resolve, reject) => {
                const stmt = db.prepare(`
                    INSERT INTO local_collections (id, title, url, picture, excerpt, username, uuids_json, count, has_script, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        title = excluded.title,
                        url = excluded.url,
                        picture = excluded.picture,
                        excerpt = excluded.excerpt,
                        uuids_json = excluded.uuids_json,
                        count = excluded.count,
                        updated_at = excluded.updated_at
                `);
                stmt.run(
                    id,
                    title,
                    url || title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
                    picture,
                    excerpt,
                    username,
                    JSON.stringify(uuidsList),
                    uuidsList.length,
                    now,
                    now,
                    (err) => (err ? reject(err) : resolve())
                );
                stmt.finalize();
            });

            return { success: true, id, message: 'Lưu bộ sưu tập cục bộ thành công.' };
        } catch (error) {
            console.error('[save-local-collection] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Cập nhật bộ sưu tập cục bộ (đổi tên tiêu đề, cập nhật danh sách uuid...)
     */
    ipcMain.handle('update-local-collection', async (event, payload) => {
        try {
            const { _id, id, title, uuid, username = getActiveLocalUsername() } = payload || {};
            const colId = _id || id;
            if (!colId) {
                return { success: false, message: 'Thiếu ID bộ sưu tập cần cập nhật.' };
            }
            const db = getArticlesDatabase(username);

            const existing = await new Promise((resolve, reject) => {
                db.get('SELECT * FROM local_collections WHERE id = ?', [colId], (err, row) => {
                    if (err) reject(err);
                    else resolve(row || null);
                });
            });

            if (!existing) {
                return { success: false, message: 'Không tìm thấy bộ sưu tập cần cập nhật.' };
            }

            let uuidsList;
            if (uuid !== undefined) {
                uuidsList = Array.isArray(uuid) ? uuid : (uuid ? [uuid] : []);
            } else {
                try {
                    uuidsList = existing.uuids_json ? JSON.parse(existing.uuids_json) : [];
                } catch (e) {
                    uuidsList = [];
                }
            }
            const now = new Date().toISOString();

            await new Promise((resolve, reject) => {
                db.run(
                    `UPDATE local_collections SET
                        title = ?,
                        uuids_json = ?,
                        count = ?,
                        updated_at = ?
                    WHERE id = ?`,
                    [
                        title !== undefined && title !== null ? title : existing.title,
                        JSON.stringify(uuidsList),
                        uuidsList.length,
                        now,
                        colId
                    ],
                    (err) => (err ? reject(err) : resolve())
                );
            });

            return { success: true, id: colId, message: 'Cập nhật bộ sưu tập cục bộ thành công.' };
        } catch (error) {
            console.error('[update-local-collection] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Thêm bài viết vào bộ sưu tập cục bộ
     */
    ipcMain.handle('store-local-collection', async (event, payload) => {
        try {
            const { _id, id, uuid, username = getActiveLocalUsername() } = payload || {};
            const colId = _id || id;
            if (!colId || !uuid) {
                return { success: false, message: 'Thiếu thông tin bộ sưu tập hoặc bài viết.' };
            }
            const db = getArticlesDatabase(username);
            const row = await new Promise((resolve, reject) => {
                db.get('SELECT * FROM local_collections WHERE id = ?', [colId], (err, r) => err ? reject(err) : resolve(r));
            });
            if (!row) {
                return { success: false, message: 'Không tìm thấy bộ sưu tập.' };
            }

            let uuids = [];
            try {
                if (row.uuids_json) uuids = JSON.parse(row.uuids_json);
            } catch (e) {}

            if (!uuids.includes(uuid)) {
                uuids.push(uuid);
            }
            const now = new Date().toISOString();

            await new Promise((resolve, reject) => {
                db.run(
                    'UPDATE local_collections SET uuids_json = ?, count = ?, updated_at = ? WHERE id = ?',
                    [JSON.stringify(uuids), uuids.length, now, colId],
                    (err) => err ? reject(err) : resolve()
                );
            });

            return { success: true, message: 'Thêm vào bộ sưu tập thành công.' };
        } catch (error) {
            console.error('[store-local-collection] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Xóa bài viết khỏi bộ sưu tập cục bộ
     */
    ipcMain.handle('remove-from-local-collection', async (event, payload) => {
        try {
            const { _id, id, uuid, username = getActiveLocalUsername() } = payload || {};
            const colId = _id || id;
            if (!colId || !uuid) {
                return { success: false, message: 'Thiếu thông tin bộ sưu tập hoặc bài viết.' };
            }
            const db = getArticlesDatabase(username);
            const row = await new Promise((resolve, reject) => {
                db.get('SELECT * FROM local_collections WHERE id = ?', [colId], (err, r) => err ? reject(err) : resolve(r));
            });
            if (!row) {
                return { success: false, message: 'Không tìm thấy bộ sưu tập.' };
            }

            let uuids = [];
            try {
                if (row.uuids_json) uuids = JSON.parse(row.uuids_json);
            } catch (e) {}

            uuids = uuids.filter(u => u !== uuid);
            const now = new Date().toISOString();

            await new Promise((resolve, reject) => {
                db.run(
                    'UPDATE local_collections SET uuids_json = ?, count = ?, updated_at = ? WHERE id = ?',
                    [JSON.stringify(uuids), uuids.length, now, colId],
                    (err) => err ? reject(err) : resolve()
                );
            });

            return { success: true, message: 'Đã gỡ bài viết khỏi bộ sưu tập.' };
        } catch (error) {
            console.error('[remove-from-local-collection] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Helper bóc tách Title, Meta Description, Meta Keywords từ HTML website
     */
    function extractHtmlMetadata(html) {
        if (!html || typeof html !== 'string') {
            return { title: '', description: '', keywords: '', sampleText: '' };
        }
        let title = '';
        const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
        if (titleMatch) title = titleMatch[1].trim();

        let description = '';
        const descRegexes = [
            /<meta\s+[^>]*name=["']description["'][^>]*content=["']([^"']*)["']/i,
            /<meta\s+[^>]*content=["']([^"']*)["'][^>]*name=["']description["']/i,
            /<meta\s+[^>]*property=["']og:description["'][^>]*content=["']([^"']*)["']/i,
            /<meta\s+[^>]*content=["']([^"']*)["'][^>]*property=["']og:description["']/i,
            /<meta\s+[^>]*name=["']twitter:description["'][^>]*content=["']([^"']*)["']/i
        ];
        for (const reg of descRegexes) {
            const m = html.match(reg);
            if (m && m[1]) {
                description = m[1].trim();
                break;
            }
        }

        let keywords = '';
        const kwRegexes = [
            /<meta\s+[^>]*name=["']keywords["'][^>]*content=["']([^"']*)["']/i,
            /<meta\s+[^>]*content=["']([^"']*)["'][^>]*name=["']keywords["']/i
        ];
        for (const reg of kwRegexes) {
            const m = html.match(reg);
            if (m && m[1]) {
                keywords = m[1].trim();
                break;
            }
        }

        // Lấy headings
        const headings = [];
        const headingRegex = /<h[1-3][^>]*>(.*?)<\/h[1-3]>/gi;
        let match;
        while ((match = headingRegex.exec(html)) !== null && headings.length < 8) {
            const cleanText = match[1].replace(/<[^>]+>/g, '').trim();
            if (cleanText) headings.push(cleanText);
        }

        // Clean body sample text
        let cleanBody = html.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
                            .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
                            .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, ' ')
                            .replace(/<[^>]+>/g, ' ')
                            .replace(/\s+/g, ' ')
                            .trim();
        const sampleText = (headings.length > 0 ? `Tiêu đề mục: ${headings.join(' | ')}. ` : '') + cleanBody.substring(0, 1000);

        return { title, description, keywords, sampleText };
    }

    /**
     * Bóc tách thông tin trang web trực tiếp từ Electron main process (bypass CORS & timeout)
     */
    ipcMain.handle('fetch-domain-metadata', async (event, rawDomain) => {
        if (!rawDomain) return { title: '', description: '', keywords: '', sampleText: '', isLive: false };
        let targetUrl = rawDomain.trim();
        if (!/^https?:\/\//i.test(targetUrl)) {
            targetUrl = 'https://' + targetUrl;
        }

        const http = require('http');
        const https = require('https');
        const { URL } = require('url');

        function fetchUrl(urlStr, redirectCount = 0) {
            return new Promise((resolve) => {
                if (redirectCount > 4) {
                    return resolve({ success: false, error: 'Quá nhiều chuyển hướng' });
                }
                try {
                    const parsedUrl = new URL(urlStr);
                    const client = parsedUrl.protocol === 'https:' ? https : http;
                    const req = client.get(urlStr, {
                        headers: {
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
                        },
                        timeout: 10000
                    }, (res) => {
                        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                            let nextUrl = res.headers.location;
                            if (!nextUrl.startsWith('http')) {
                                nextUrl = new URL(nextUrl, urlStr).toString();
                            }
                            return resolve(fetchUrl(nextUrl, redirectCount + 1));
                        }
                        if (res.statusCode !== 200) {
                            return resolve({ success: false, statusCode: res.statusCode });
                        }
                        let data = '';
                        res.on('data', chunk => {
                            data += chunk;
                            if (data.length > 2000000) { // Giới hạn 2MB
                                req.destroy();
                                resolve({ success: true, html: data });
                            }
                        });
                        res.on('end', () => resolve({ success: true, html: data }));
                    });
                    req.on('error', err => resolve({ success: false, error: err.message }));
                    req.on('timeout', () => { req.destroy(); resolve({ success: false, error: 'Timeout' }); });
                } catch (err) {
                    resolve({ success: false, error: err.message });
                }
            });
        }

        try {
            let res = await fetchUrl(targetUrl);
            // Thử fallback sang http nếu https thất bại
            if (!res.success && targetUrl.startsWith('https://')) {
                const fallbackHttp = targetUrl.replace(/^https:\/\//i, 'http://');
                res = await fetchUrl(fallbackHttp);
            }

            if (res.success && res.html) {
                const meta = extractHtmlMetadata(res.html);
                return {
                    ...meta,
                    isLive: true
                };
            }
            return { title: '', description: '', keywords: '', sampleText: '', isLive: false };
        } catch (e) {
            return { title: '', description: '', keywords: '', sampleText: '', isLive: false };
        }
    });

    /**
     * Lưu hoặc cập nhật thông tin tên miền vào bảng local_domains
     */
    ipcMain.handle('save-local-domain', async (event, domainData) => {
        try {
            const isWrapped = !!(domainData && typeof domainData.domain === 'object' && domainData.domain !== null);
            const record = isWrapped ? domainData.domain : domainData;
            const cleanDomain = canonicalizeLocalDomainKey((record && typeof record.domain === 'string') ? record.domain : '');
            if (!cleanDomain) {
                return { success: false, error: 'Thiếu domain' };
            }

            // QUAN TRỌNG: record.username là tài khoản đăng nhập website/WordPress của tên miền,
            // tuyệt đối không dùng record.username để xác định file SQLite của tài khoản AI.TYPE.
            const targetUser = (isWrapped && (domainData.accountUsername || domainData.ownerUsername || domainData.username || domainData.user))
                || record.accountUsername
                || record.ownerUsername
                || getActiveLocalUsername();
            const db = getArticlesDatabase(targetUser);
            const now = new Date().toISOString();
            const rawOldDomain = ((isWrapped ? domainData.oldDomain : record.oldDomain) || '').trim();
            const cleanOldDomain = canonicalizeLocalDomainKey(rawOldDomain);
            const newMatchKey = localDomainMatchKey(cleanDomain);
            const oldMatchKey = cleanOldDomain ? localDomainMatchKey(cleanOldDomain) : '';

            // Đối chiếu không phân biệt hoa/thường bằng JS (SQLite LOWER() không xử lý đầy đủ chữ Việt có dấu)
            const allLocalRows = await new Promise((resolve) => {
                db.all('SELECT domain, name, created_at, extra_json FROM local_domains', [], (err, rows) => {
                    resolve((!err && Array.isArray(rows)) ? rows : []);
                });
            });
            const oldMatches = oldMatchKey
                ? allLocalRows.filter((r) => localDomainMatchKey(r.domain) === oldMatchKey)
                : [];
            const newMatches = allLocalRows.filter((r) => localDomainMatchKey(r.domain) === newMatchKey);
            const preferMixed = (rows) =>
                rows.find((r) => {
                    const d = String(r.domain || '').trim();
                    return d && d !== d.toLowerCase();
                }) || rows[0] || null;

            const existingRow = (oldMatchKey && oldMatchKey !== newMatchKey)
                ? (preferMixed(oldMatches) || preferMixed(newMatches))
                : (preferMixed(newMatches) || preferMixed(oldMatches));

            // Nếu caller không truyền oldDomain và gửi tên kênh chữ thường trùng bản ghi đang có chữ hoa, giữ nguyên chữ hoa gốc
            const preserveExistingCasing =
                !rawOldDomain &&
                !!existingRow &&
                localDomainMatchKey(existingRow.domain) === newMatchKey &&
                existingRow.domain !== cleanDomain &&
                /\s/.test(cleanDomain) &&
                cleanDomain === cleanDomain.toLowerCase();
            const targetDomain = preserveExistingCasing ? String(existingRow.domain).trim() : cleanDomain;
            const rawIncomingName = (record.name && String(record.name).trim()) || '';
            const targetName =
                preserveExistingCasing && (!rawIncomingName || localDomainMatchKey(rawIncomingName) === newMatchKey)
                    ? (String(existingRow.name || '').trim() || targetDomain)
                    : (rawIncomingName || targetDomain);

            let mergedExtra = {};
            if (existingRow && existingRow.extra_json) {
                try {
                    mergedExtra = JSON.parse(existingRow.extra_json) || {};
                } catch (e) {
                    mergedExtra = {};
                }
            }

            delete mergedExtra.plan;
            const preservedExtraKeys = ['_id', '_rev', 'disabledDates', 'monthlyTargets', 'autoWrite', 'domainType', 'affiliateEnabled'];
            for (const key of preservedExtraKeys) {
                if (record[key] !== undefined) {
                    mergedExtra[key] = record[key];
                }
            }
            if (record.affiliateSyncKey !== undefined) {
                mergedExtra.affiliateSyncKey = record.affiliateSyncKey
                    ? encryptDomainPassword(String(record.affiliateSyncKey))
                    : '';
            }

            const monthlyTargetNum = Number(record.monthlyTarget) || 0;
            const encryptedPassword = encryptDomainPassword(record.password || '');
            const encryptedServerPassword = encryptDomainPassword(record.serverPassword || '');
            const createdAt = (existingRow && existingRow.created_at) || record.createdAt || now;
            const extraJsonStr = JSON.stringify(mergedExtra);

            await new Promise((resolve, reject) => {
                db.serialize(() => {
                    const staleVariants = new Set([
                        `https://${targetDomain}`,
                        `http://${targetDomain}`,
                        `https://${cleanDomain}`,
                        `http://${cleanDomain}`,
                    ]);
                    for (const mr of [...oldMatches, ...newMatches]) {
                        const md = String(mr.domain || '').trim();
                        if (md && md !== targetDomain) staleVariants.add(md);
                    }
                    if (rawOldDomain && rawOldDomain !== targetDomain) staleVariants.add(rawOldDomain);
                    if (cleanOldDomain && cleanOldDomain !== targetDomain) staleVariants.add(cleanOldDomain);
                    if (cleanDomain && cleanDomain !== targetDomain) staleVariants.add(cleanDomain);
                    for (const staleDom of staleVariants) {
                        db.run('DELETE FROM local_domains WHERE domain = ?', [staleDom]);
                    }
                    db.run(`
                        INSERT INTO local_domains (
                            domain, name, username, password, note, monthly_target, writing_style,
                            ga4_property_id, server_ip, server_username, server_password, extra_json, updated_at, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(domain) DO UPDATE SET
                            name = excluded.name,
                            username = excluded.username,
                            password = excluded.password,
                            note = excluded.note,
                            monthly_target = excluded.monthly_target,
                            writing_style = excluded.writing_style,
                            ga4_property_id = excluded.ga4_property_id,
                            server_ip = excluded.server_ip,
                            server_username = excluded.server_username,
                            server_password = excluded.server_password,
                            extra_json = excluded.extra_json,
                            updated_at = excluded.updated_at
                    `, [
                        targetDomain,
                        targetName,
                        record.username || '',
                        encryptedPassword,
                        record.note || '',
                        monthlyTargetNum,
                        record.writingStyle || '',
                        record.ga4PropertyId || '',
                        record.serverIp || '',
                        record.serverUsername || '',
                        encryptedServerPassword,
                        extraJsonStr,
                        now,
                        createdAt
                    ], function(err) {
                        if (err) reject(err);
                        else resolve(this);
                    });
                });
            });

            return {
                success: true,
                message: 'Đã lưu tên miền cục bộ thành công',
                data: {
                    ...mergedExtra,
                    affiliateSyncKey: record.affiliateSyncKey || decryptDomainPassword(mergedExtra.affiliateSyncKey || ''),
                    domain: targetDomain,
                    name: targetName,
                    username: record.username || '',
                    password: record.password || '',
                    note: record.note || '',
                    monthlyTarget: monthlyTargetNum,
                    writingStyle: record.writingStyle || '',
                    ga4PropertyId: record.ga4PropertyId || '',
                    serverIp: record.serverIp || '',
                    serverUsername: record.serverUsername || '',
                    serverPassword: record.serverPassword || '',
                    createdAt: createdAt,
                    updatedAt: now
                }
            };
        } catch (error) {
            console.error('[save-local-domain] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Lấy danh sách domains duy nhất từ database SQLite local (chuẩn từ bảng local_domains đã được backup/sync)
     */
    ipcMain.handle('list-local-domains', async (event, payload) => {
        try {
            const targetUser = (payload && (payload.accountUsername || payload.ownerUsername || payload.username || payload.user)) || getActiveLocalUsername();
            const db = getArticlesDatabase(targetUser);

            // Tự động gộp các bản ghi trùng lặp (http/https vs chuẩn hóa) trước khi trả danh sách
            await deduplicateLocalDomainsInDb(db, targetUser);

            // 1. Lấy tất cả tên miền đã lưu trong bảng local_domains (đã đồng bộ từ JSON backup)
            const savedDomains = await new Promise((resolve, reject) => {
                db.all('SELECT * FROM local_domains ORDER BY domain ASC', [], (err, rows) => {
                    if (err) reject(err);
                    else resolve(rows || []);
                });
            });

            // Map trực tiếp từ bảng local_domains chuẩn, tự giải mã mật khẩu cấp RAM
            const domains = savedDomains.map(sd => {
                const dom = (sd.domain || '').trim();
                let extra = {};
                if (sd.extra_json) {
                    try {
                        extra = JSON.parse(sd.extra_json) || {};
                        if (extra && typeof extra === 'object') {
                            delete extra.plan;
                            if (extra.affiliateSyncKey) {
                                extra.affiliateSyncKey = decryptDomainPassword(extra.affiliateSyncKey);
                            }
                        }
                    } catch (e) {
                        extra = {};
                    }
                }
                return {
                    ...extra,
                    domain: dom,
                    name: sd.name || dom,
                    username: sd.username || '',
                    password: decryptDomainPassword(sd.password || ''),
                    note: sd.note || '',
                    monthlyTarget: Number(sd.monthly_target) || 0,
                    writingStyle: sd.writing_style || '',
                    ga4PropertyId: sd.ga4_property_id || '',
                    serverIp: sd.server_ip || '',
                    serverUsername: sd.server_username || '',
                    serverPassword: decryptDomainPassword(sd.server_password || ''),
                    createdAt: sd.created_at || extra.createdAt,
                    updatedAt: sd.updated_at || extra.updatedAt
                };
            }).filter(d => !!d.domain);

            return { success: true, data: domains, total: domains.length };
        } catch (error) {
            console.error('[list-local-domains] Lỗi:', error);
            return { success: false, error: error.message, data: [] };
        }
    });

    /**
     * Lấy danh sách tasks từ database SQLite local
     */
    ipcMain.handle('list-local-tasks', async (event, payload) => {
        try {
            const targetUser = (payload && (payload.username || payload.user)) || getActiveLocalUsername();
            const db = getArticlesDatabase(targetUser);
            const rawTargetYear = payload?.targetYear ?? payload?.year;
            const year = rawTargetYear ? parseInt(rawTargetYear, 10) : null;
            const month = payload?.month ? parseInt(payload.month, 10) : null;

            // 1. Lấy tasks từ bảng local_tasks
            let query = 'SELECT * FROM local_tasks WHERE 1=1';
            const params = [];

            if (year && !month) {
                query += ' AND year = ?';
                params.push(year);
            }
            if (payload?.domain) {
                query += ' AND domain_id = ?';
                params.push(payload.domain);
            }

            query += ' ORDER BY created_at DESC';

            const rows = await new Promise((resolve, reject) => {
                db.all(query, params, (err, resultRows) => {
                    if (err) reject(err);
                    else resolve(resultRows || []);
                });
            });

            const tasksMap = new Map();

            rows.forEach(r => {
                let taskObj = {};
                try {
                    taskObj = r.task_json ? JSON.parse(r.task_json) : {};
                } catch (e) {
                    taskObj = {};
                }

                let resolvedYear = r.year;
                let resolvedMonth = r.month;
                let resolvedDay = r.day;
                if (taskObj && taskObj.startDate) {
                    const parsedStart = new Date(taskObj.startDate);
                    if (!isNaN(parsedStart.getTime())) {
                        resolvedYear = parsedStart.getFullYear();
                        resolvedMonth = parsedStart.getMonth() + 1;
                        resolvedDay = parsedStart.getDate();
                    }
                }

                if (year && resolvedYear && Number(resolvedYear) !== year) return;
                if (month && resolvedMonth && Number(resolvedMonth) !== month) return;

                const t = {
                    ...taskObj,
                    _id: r.id,
                    id: r.id,
                    username: r.username,
                    domain_id: r.domain_id,
                    domain: r.domain_id,
                    year: resolvedYear,
                    month: resolvedMonth,
                    day: resolvedDay,
                    title: r.title,
                    name: r.title,
                    status: r.status,
                    done: !!r.done
                };
                tasksMap.set(r.id, t);
            });

            // 2. Tự động đồng bộ các bài viết từ bảng local_articles sang thành task hiển thị trên lịch
            let articleQuery = 'SELECT uuid, domain, username, title, created_at, seo_json FROM local_articles WHERE domain IS NOT NULL AND domain != ""';
            const articleParams = [];
            if (payload?.domain) {
                articleQuery += ' AND (domain = ? OR domain LIKE ?)';
                articleParams.push(payload.domain, `%${payload.domain}%`);
            }

            const articleRows = await new Promise((resolve, reject) => {
                db.all(articleQuery, articleParams, (err, resultRows) => {
                    if (err) reject(err);
                    else resolve(resultRows || []);
                });
            });

            for (const art of articleRows) {
                const artId = 'article_task_' + art.uuid;
                if (tasksMap.has(artId)) continue;

                let dObj = new Date(art.created_at || Date.now());
                if (isNaN(dObj.getTime())) dObj = new Date();
                const artYear = dObj.getFullYear();
                const artMonth = dObj.getMonth() + 1;
                const artDay = dObj.getDate();

                if (year && artYear !== year) continue;
                if (month && artMonth !== month) continue;

                const startStr = `${artYear}-${String(artMonth).padStart(2, '0')}-${String(artDay).padStart(2, '0')}T08:00:00`;
                const endStr = `${artYear}-${String(artMonth).padStart(2, '0')}-${String(artDay).padStart(2, '0')}T17:00:00`;

                let metaText = '';
                if (art.seo_json) {
                    try {
                        const parsedSeo = JSON.parse(art.seo_json);
                        metaText = parsedSeo.description?.text || parsedSeo.mainkey || '';
                    } catch (e) {}
                }

                tasksMap.set(artId, {
                    _id: artId,
                    id: artId,
                    article_uuid: art.uuid,
                    username: art.username || 'admin',
                    domain_id: art.domain,
                    domain: art.domain,
                    domainName: art.domain,
                    year: artYear,
                    month: artMonth,
                    day: artDay,
                    title: art.title,
                    name: art.title,
                    status: 'done',
                    done: true,
                    startDate: startStr,
                    endDate: endStr,
                    meta: metaText,
                    created_at: art.created_at || new Date().toISOString()
                });
            }

            const tasks = Array.from(tasksMap.values());
            return { success: true, data: tasks, result: tasks, total: tasks.length };
        } catch (error) {
            console.error('[list-local-tasks] Lỗi:', error);
            return { success: false, error: error.message, data: [], result: [] };
        }
    });

    /**
     * Thêm hoặc cập nhật task vào database SQLite local
     */
    ipcMain.handle('save-local-task', async (event, payload) => {
        try {
            const task = payload?.task || payload || {};
            const username = payload?.username || task.username || getActiveLocalUsername();
            const db = getArticlesDatabase(username);
            const id = task._id || task.id || ('local_task_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7));
            const domainId = task.domain_id || task.domain || task.domainName || '';
            const parsedStart = task.startDate ? new Date(task.startDate) : null;
            const hasValidStart = parsedStart && !isNaN(parsedStart.getTime());
            const year = task.year ? parseInt(task.year, 10) : (hasValidStart ? parsedStart.getFullYear() : new Date().getFullYear());
            const month = task.month ? parseInt(task.month, 10) : (hasValidStart ? (parsedStart.getMonth() + 1) : (new Date().getMonth() + 1));
            const day = task.day ? parseInt(task.day, 10) : (hasValidStart ? parsedStart.getDate() : new Date().getDate());
            const title = task.title || task.name || '';
            const status = task.status || (task.done ? 'done' : 'pending');
            const done = task.done ? 1 : 0;
            const now = new Date().toISOString();

            const taskJson = JSON.stringify({
                ...task,
                _id: id,
                id: id,
                username: username,
                domain_id: domainId,
                year: year,
                month: month,
                day: day,
                title: title,
                status: status,
                done: !!done,
                updated_at: now
            });

            await new Promise((resolve, reject) => {
                db.run(`
                    INSERT INTO local_tasks (
                        id, username, domain_id, year, month, day, title, status, done, task_json, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        username = excluded.username,
                        domain_id = excluded.domain_id,
                        year = excluded.year,
                        month = excluded.month,
                        day = excluded.day,
                        title = excluded.title,
                        status = excluded.status,
                        done = excluded.done,
                        task_json = excluded.task_json,
                        updated_at = excluded.updated_at
                `, [
                    id,
                    username,
                    domainId,
                    year,
                    month,
                    day,
                    title,
                    status,
                    done,
                    taskJson,
                    task.created_at || now,
                    now
                ], function(err) {
                    if (err) reject(err);
                    else resolve(this);
                });
            });

            return {
                success: true,
                id: id,
                _id: id,
                rev: '1-' + Date.now(),
                _rev: '1-' + Date.now(),
                message: 'Đã lưu task cục bộ thành công'
            };
        } catch (error) {
            console.error('[save-local-task] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Xóa task khỏi database SQLite local
     */
    ipcMain.handle('delete-local-task', async (event, payload) => {
        try {
            const targetUser = (payload && (payload.username || payload.user)) || getActiveLocalUsername();
            const db = getArticlesDatabase(targetUser);
            const task = payload?.task || payload || {};
            const id = task._id || task.id || (typeof payload === 'string' ? payload : null);

            if (!id) {
                return { success: false, error: 'Thiếu id của task để xóa' };
            }

            await new Promise((resolve, reject) => {
                db.run('DELETE FROM local_tasks WHERE id = ?', [id], function(err) {
                    if (err) reject(err);
                    else resolve(this);
                });
            });

            return { success: true, message: 'Đã xóa task cục bộ thành công' };
        } catch (error) {
            console.error('[delete-local-task] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Lấy số lượng thống kê từ database SQLite local
     */
    ipcMain.handle('get-local-statistics', async (event, payload) => {
        try {
            const targetUser = (payload && (payload.username || payload.user)) || getActiveLocalUsername();
            const db = getArticlesDatabase(targetUser);
            const rowCount = await new Promise((resolve, reject) => {
                db.get('SELECT COUNT(*) as total FROM local_articles', (err, row) => {
                    if (err) reject(err);
                    else resolve(row ? row.total : 0);
                });
            });

            // Tính toán domainStats trực tiếp từ local_articles theo tháng
            const domainRows = await new Promise((resolve, reject) => {
                db.all('SELECT domain, strftime("%m", created_at) as month, count(*) as cnt FROM local_articles WHERE domain IS NOT NULL GROUP BY domain, strftime("%m", created_at)', [], (err, rows) => {
                    if (err) reject(err);
                    else resolve(rows || []);
                });
            });

            const calculatedDomainStats = {};
            domainRows.forEach(r => {
                let dom = (r.domain || '').trim().toLowerCase();
                if (dom.startsWith('http://')) dom = dom.substring(7);
                if (dom.startsWith('https://')) dom = dom.substring(8);
                if (dom.startsWith('www.')) dom = dom.substring(4);
                if (dom.endsWith('/')) dom = dom.substring(0, dom.length - 1);
                if (!dom || dom.includes('[object') || dom.includes('object object')) return;

                const m = parseInt(r.month, 10);
                if (!calculatedDomainStats[dom]) {
                    calculatedDomainStats[dom] = {};
                }
                calculatedDomainStats[dom][m] = (calculatedDomainStats[dom][m] || 0) + (r.cnt || 0);
            });

            // Lấy thêm từ local_statistics nếu có
            const statsRow = await new Promise((resolve) => {
                db.get('SELECT * FROM local_statistics LIMIT 1', (err, row) => {
                    if (err || !row) resolve(null);
                    else {
                        try {
                            resolve(row.data_json ? JSON.parse(row.data_json) : null);
                        } catch (e) {
                            resolve(null);
                        }
                    }
                });
            });

            const mergedStats = {
                archives: rowCount,
                total: rowCount,
                done: statsRow?.done || 0,
                money: statsRow?.money || 0,
                writing: statsRow?.writing || 0,
                domainStats: Object.keys(calculatedDomainStats).length > 0 ? calculatedDomainStats : (statsRow?.domainStats || {})
            };

            return {
                success: true,
                total: rowCount,
                data: mergedStats
            };
        } catch (error) {
            console.error('[get-local-statistics] Lỗi:', error);
            return { success: false, error: error.message, total: 0 };
        }
    });

    /**
     * Lưu/Cập nhật cuộc trò chuyện vào database SQLite local
     */
    ipcMain.handle('save-local-chat', async (event, payload) => {
        try {
            const {
                _id,
                id,
                conversation_id,
                username = getActiveLocalUsername(),
                question = '',
                content = '',
                answer = '',
                messages = []
            } = payload || {};

            const db = getArticlesDatabase(username);
            const chatId = _id || id || `chat_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
            const messagesJson = JSON.stringify(messages || []);
            const now = new Date().toISOString();

            await new Promise((resolve, reject) => {
                db.run(`
                    INSERT INTO local_chats (id, conversation_id, username, question, content, answer, messages_json, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        question = excluded.question,
                        content = excluded.content,
                        answer = excluded.answer,
                        messages_json = excluded.messages_json,
                        conversation_id = COALESCE(excluded.conversation_id, local_chats.conversation_id),
                        updated_at = excluded.updated_at
                `, [chatId, conversation_id || null, username, question, content, answer, messagesJson, now, now], function (err) {
                    if (err) reject(err);
                    else resolve(this);
                });
            });

            return {
                success: true,
                _id: chatId,
                id: chatId,
                data: { _id: chatId, id: chatId, conversation_id }
            };
        } catch (error) {
            console.error('[save-local-chat] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Lấy danh sách các cuộc trò chuyện từ SQLite local
     */
    ipcMain.handle('list-local-chats', async (event, payload) => {
        try {
            const { username = getActiveLocalUsername(), page } = payload || {};
            const db = getArticlesDatabase(username);
            const pageSize = page?.size || 25;
            const pageOffset = (page?.pageNumber || 0) * pageSize;

            const rows = await new Promise((resolve, reject) => {
                db.all('SELECT * FROM local_chats WHERE username = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?', [username, pageSize, pageOffset], (err, resultRows) => {
                    if (err) reject(err);
                    else resolve(resultRows || []);
                });
            });

            const chats = rows.map(r => {
                let parsedMessages = [];
                try {
                    if (r.messages_json) parsedMessages = JSON.parse(r.messages_json);
                } catch (e) {}

                return {
                    _id: r.id,
                    id: r.id,
                    conversation_id: r.conversation_id,
                    username: r.username,
                    question: r.question,
                    content: r.content,
                    answer: r.answer,
                    messages: parsedMessages,
                    createdAt: r.created_at,
                    updatedAt: r.updated_at
                };
            });

            return {
                success: true,
                data: {
                    docs: chats,
                    bookmark: null
                }
            };
        } catch (error) {
            console.error('[list-local-chats] Lỗi:', error);
            return { success: false, error: error.message, data: { docs: [] } };
        }
    });

    /**
     * Lấy tổng số cuộc trò chuyện từ SQLite local
     */
    ipcMain.handle('get-local-chat-total', async (event, payload) => {
        try {
            const { username = getActiveLocalUsername() } = payload || {};
            const db = getArticlesDatabase(username);
            const total = await new Promise((resolve, reject) => {
                db.get('SELECT COUNT(*) as cnt FROM local_chats WHERE username = ?', [username], (err, row) => {
                    if (err) reject(err);
                    else resolve(row ? row.cnt : 0);
                });
            });

            return { success: true, data: { total: total, chatgpt: total } };
        } catch (error) {
            console.error('[get-local-chat-total] Lỗi:', error);
            return { success: false, error: error.message, data: { total: 0 } };
        }
    });

    /**
     * Xóa cuộc trò chuyện khỏi SQLite local
     */
    ipcMain.handle('delete-local-chat', async (event, payload) => {
        try {
            const { id, username = getActiveLocalUsername() } = payload || {};
            if (!id) return { success: false, error: 'Thiếu ID' };

            const db = getArticlesDatabase(username);
            await new Promise((resolve, reject) => {
                db.run('DELETE FROM local_chats WHERE id = ?', [id], function (err) {
                    if (err) reject(err);
                    else resolve(this);
                });
            });

            return { success: true };
        } catch (error) {
            console.error('[delete-local-chat] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Lấy danh sách WP2MD từ SQLite local
     */
    ipcMain.handle('list-local-wp2md', async (event, payload) => {
        try {
            const { keyword = '', page } = payload || {};
            const db = getArticlesDatabase((payload && payload.username) || getActiveLocalUsername());
            const pageSize = page?.size || 25;
            const pageOffset = (page?.pageNumber || 0) * pageSize;

            let sql = 'SELECT id, title, hostname, created_at, updated_at, raw_json FROM local_wp_posts';
            const params = [];

            if (keyword && keyword.trim()) {
                sql += ' WHERE title LIKE ? OR hostname LIKE ?';
                const kw = `%${keyword.trim()}%`;
                params.push(kw, kw);
            }

            sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
            params.push(pageSize, pageOffset);

            const rows = await new Promise((resolve, reject) => {
                db.all(sql, params, (err, resultRows) => {
                    if (err) reject(err);
                    else resolve(resultRows || []);
                });
            });

            const docs = rows.map(r => {
                let parsed = {};
                try {
                    if (r.raw_json) parsed = JSON.parse(r.raw_json);
                } catch (e) {}

                return {
                    _id: r.id,
                    id: r.id,
                    title: r.title || parsed.title || parsed.object?.title || '',
                    hostname: r.hostname || parsed.hostname || 'localhost',
                    createdAt: r.created_at || parsed.createdAt,
                    updatedAt: r.updated_at || parsed.updatedAt,
                    object: parsed.object || {}
                };
            });

            return {
                success: true,
                data: {
                    docs: docs,
                    bookmark: null
                }
            };
        } catch (error) {
            console.error('[list-local-wp2md] Lỗi:', error);
            return { success: false, error: error.message, data: { docs: [] } };
        }
    });

    /**
     * Lấy tổng số lượng bản ghi WP2MD từ SQLite local
     */
    ipcMain.handle('get-local-wp2md-total', async (event, payload) => {
        try {
            const { keyword = '' } = payload || {};
            const db = getArticlesDatabase((payload && payload.username) || getActiveLocalUsername());

            let sql = 'SELECT COUNT(*) as cnt FROM local_wp_posts';
            const params = [];

            if (keyword && keyword.trim()) {
                sql += ' WHERE title LIKE ? OR hostname LIKE ?';
                const kw = `%${keyword.trim()}%`;
                params.push(kw, kw);
            }

            const total = await new Promise((resolve, reject) => {
                db.get(sql, params, (err, row) => {
                    if (err) reject(err);
                    else resolve(row ? row.cnt : 0);
                });
            });

            return {
                success: true,
                data: {
                    total: total,
                    wp2md: total
                }
            };
        } catch (error) {
            console.error('[get-local-wp2md-total] Lỗi:', error);
            return { success: false, error: error.message, data: { total: 0 } };
        }
    });

    /**
     * Lấy chi tiết bản ghi WP2MD từ SQLite local
     */
    ipcMain.handle('get-local-wp2md-details', async (event, payload) => {
        try {
            const { id } = payload || {};
            if (!id) return { success: false, error: 'Thiếu ID' };

            const db = getArticlesDatabase((payload && payload.username) || getActiveLocalUsername());
            const row = await new Promise((resolve, reject) => {
                db.get('SELECT * FROM local_wp_posts WHERE id = ?', [id], (err, resultRow) => {
                    if (err) reject(err);
                    else resolve(resultRow);
                });
            });

            if (!row) {
                return { success: false, error: 'Không tìm thấy bản ghi' };
            }

            let parsed = {};
            try {
                if (row.raw_json) parsed = JSON.parse(row.raw_json);
            } catch (e) {}

            return {
                success: true,
                data: {
                    _id: row.id,
                    id: row.id,
                    title: row.title || parsed.title || parsed.object?.title || '',
                    hostname: row.hostname || parsed.hostname || 'localhost',
                    object: parsed.object || {
                        title: row.title || '',
                        'content:encoded': row.content || '',
                        link: parsed.object?.link || ''
                    }
                }
            };
        } catch (error) {
            console.error('[get-local-wp2md-details] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Chuyển đổi bài viết WordPress sang Markdown cục bộ
     */
    ipcMain.handle('convert-local-wp2md', async (event, payload) => {
        try {
            const { id } = payload || {};
            if (!id) return { success: false, error: 'Thiếu ID' };

            const db = getArticlesDatabase((payload && payload.username) || getActiveLocalUsername());
            const row = await new Promise((resolve, reject) => {
                db.get('SELECT * FROM local_wp_posts WHERE id = ?', [id], (err, resultRow) => {
                    if (err) reject(err);
                    else resolve(resultRow);
                });
            });

            if (!row) return { success: false, error: 'Không tìm thấy bản ghi' };

            let parsed = {};
            try {
                if (row.raw_json) parsed = JSON.parse(row.raw_json);
            } catch (e) {}

            const htmlContent = parsed.object?.['content:encoded'] || row.content || '';
            const mdResult = htmlToMarkdownFallback(htmlContent);

            return {
                success: true,
                data: {
                    result: mdResult,
                    title: row.title || parsed.title || ''
                }
            };
        } catch (error) {
            console.error('[convert-local-wp2md] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Lấy danh sách Nodes từ SQLite local
     */
    ipcMain.handle('list-local-nodes', async (event, payload) => {
        try {
            const { username = getActiveLocalUsername(), keyword = '', page, bookmark } = payload || {};
            const db = getArticlesDatabase(username);
            const pageSize = page?.size || 100;
            const pageOffset = (page?.pageNumber || 0) * pageSize;

            let sql = 'SELECT * FROM local_nodes WHERE (username = ? OR username IS NULL)';
            const params = [username];

            if (keyword && keyword.trim()) {
                sql += ' AND (title LIKE ? OR url LIKE ?)';
                const kw = `%${keyword.trim()}%`;
                params.push(kw, kw);
            }

            sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
            params.push(pageSize, pageOffset);

            const rows = await new Promise((resolve, reject) => {
                db.all(sql, params, (err, resultRows) => {
                    if (err) reject(err);
                    else resolve(resultRows || []);
                });
            });

            const docs = rows.map(r => {
                let parsed = {};
                try {
                    if (r.raw_json) parsed = JSON.parse(r.raw_json);
                } catch (e) {}

                let uuids = [];
                try {
                    if (r.uuids_json) uuids = JSON.parse(r.uuids_json);
                    else if (parsed.uuids && Array.isArray(parsed.uuids)) uuids = parsed.uuids;
                } catch (e) {}

                return {
                    _id: r.id,
                    id: r.id,
                    title: r.title || parsed.title || 'Node',
                    url: r.url || parsed.url || '',
                    uuids: uuids,
                    createdAt: r.created_at || parsed.createdAt,
                    updatedAt: r.updated_at || parsed.updatedAt,
                    ...parsed
                };
            });

            return {
                success: true,
                data: {
                    docs: docs,
                    bookmark: null
                }
            };
        } catch (error) {
            console.error('[list-local-nodes] Lỗi:', error);
            return { success: false, error: error.message, data: { docs: [] } };
        }
    });

    /**
     * Lấy tổng số lượng Node từ SQLite local
     */
    ipcMain.handle('get-local-nodes-total', async (event, payload) => {
        try {
            const { username = getActiveLocalUsername(), keyword = '' } = payload || {};
            const db = getArticlesDatabase(username);

            let sql = 'SELECT COUNT(*) as cnt FROM local_nodes WHERE (username = ? OR username IS NULL)';
            const params = [username];

            if (keyword && keyword.trim()) {
                sql += ' AND (title LIKE ? OR url LIKE ?)';
                const kw = `%${keyword.trim()}%`;
                params.push(kw, kw);
            }

            const total = await new Promise((resolve, reject) => {
                db.get(sql, params, (err, row) => {
                    if (err) reject(err);
                    else resolve(row ? row.cnt : 0);
                });
            });

            return {
                success: true,
                data: {
                    total: total,
                    node: total
                }
            };
        } catch (error) {
            console.error('[get-local-nodes-total] Lỗi:', error);
            return { success: false, error: error.message, data: { total: 0 } };
        }
    });

    /**
     * Lưu Node cục bộ vào SQLite
     */
    ipcMain.handle('save-local-node', async (event, payload) => {
        try {
            const { url, type, node, username = getActiveLocalUsername() } = payload || {};
            if (!node && !url) return { success: false, error: 'Dữ liệu node không hợp lệ' };

            const db = getArticlesDatabase(username);
            const nodeData = node || {};
            const nodeId = nodeData._id || nodeData.id || `node_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
            const title = nodeData.title || url || 'Node';
            const nodeUrl = url || nodeData.url || '';
            const uuids = Array.isArray(nodeData.uuids) ? nodeData.uuids : [];
            const now = new Date().toISOString();

            await new Promise((resolve, reject) => {
                const sql = `
                    INSERT INTO local_nodes (id, title, url, username, uuids_json, raw_json, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        title = excluded.title,
                        url = excluded.url,
                        uuids_json = excluded.uuids_json,
                        raw_json = excluded.raw_json,
                        updated_at = excluded.updated_at
                `;
                db.run(sql, [nodeId, title, nodeUrl, username, JSON.stringify(uuids), JSON.stringify(nodeData), now, now], function(err) {
                    if (err) reject(err);
                    else resolve(this);
                });
            });

            return { success: true, id: nodeId, message: 'Đã lưu node cục bộ' };
        } catch (error) {
            console.error('[save-local-node] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Lấy chi tiết Node từ SQLite local
     */
    ipcMain.handle('get-local-node-details', async (event, payload) => {
        try {
            const { id, username = getActiveLocalUsername() } = payload || {};
            if (!id) return { success: false, error: 'Thiếu ID' };

            const db = getArticlesDatabase(username);
            const row = await new Promise((resolve, reject) => {
                db.get('SELECT * FROM local_nodes WHERE id = ?', [id], (err, resultRow) => {
                    if (err) reject(err);
                    else resolve(resultRow);
                });
            });

            if (!row) {
                return { success: false, error: 'Không tìm thấy node' };
            }

            let parsed = {};
            try {
                if (row.raw_json) parsed = JSON.parse(row.raw_json);
            } catch (e) {}

            let uuids = [];
            try {
                if (row.uuids_json) uuids = JSON.parse(row.uuids_json);
            } catch (e) {}

            return {
                success: true,
                data: {
                    _id: row.id,
                    id: row.id,
                    title: row.title,
                    url: row.url,
                    uuids: uuids,
                    createdAt: row.created_at,
                    updatedAt: row.updated_at,
                    ...parsed
                }
            };
        } catch (error) {
            console.error('[get-local-node-details] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * ==========================================
     * WORDPRESS LOCAL PROXY IPC HANDLERS
     * Tự động request trực tiếp từ máy local lên Website WordPress (bỏ qua API Server trung gian)
     * ==========================================
     */

    function buildWpAuthHeader(username, password) {
        if (!username || !password || password.startsWith('****') || username.startsWith('****')) return {};
        const cleanPass = decryptDomainPassword(password);
        if (!cleanPass || cleanPass.startsWith('****')) return {};
        const token = Buffer.from(`${username}:${cleanPass}`).toString('base64');
        return { 'Authorization': `Basic ${token}` };
    }

    async function getEffectiveWpAuth(rawDomain, username, password) {
        let cleanUser = (username || '').trim();
        let cleanPass = (password || '').trim();
        if (cleanUser && cleanPass && !cleanUser.startsWith('****') && !cleanPass.startsWith('****')) {
            return { username: cleanUser, password: cleanPass };
        }
        const cleanDomain = (rawDomain || '').trim();
        const cleanHost = cleanDomain.replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();
        const cleanHttp = 'http://' + cleanHost;
        const cleanHttps = 'https://' + cleanHost;

        return new Promise((resolve) => {
            const db = getArticlesDatabase();
            db.get(
                'SELECT username, password FROM local_domains WHERE LOWER(domain) = ? OR LOWER(domain) = ? OR LOWER(domain) = ? OR LOWER(domain) LIKE ? OR LOWER(domain) LIKE ? LIMIT 1',
                [cleanHttps, cleanHttp, cleanHost, '%' + cleanHost + '%', '%' + cleanHost.replace(/^www\./, '') + '%'],
                (err, row) => {
                    if (row) {
                        resolve({
                            username: (cleanUser && !cleanUser.startsWith('****')) ? cleanUser : row.username,
                            password: (cleanPass && !cleanPass.startsWith('****')) ? cleanPass : row.password
                        });
                    } else {
                        resolve({ username: cleanUser, password: cleanPass });
                    }
                }
            );
        });
    }

    // 1. Lấy danh sách chuyên mục WordPress trực tiếp từ Local
    ipcMain.handle('wp:categories', async (event, payload) => {
        try {
            let { domain, username, password, apppass } = payload || {};
            if (!domain) return { success: false, error: 'Thiếu domain' };
            if (!domain.startsWith('http://') && !domain.startsWith('https://')) {
                domain = 'https://' + domain;
            }
            if (domain.endsWith('/')) domain = domain.slice(0, -1);

            // Trường hợp đặc biệt: domain chính xác là diễn đàn type.vn (sử dụng API diễn đàn NodeBB)
            const cleanDomainHost = domain.replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();
            const isTypeVnForum = cleanDomainHost === 'type.vn' || cleanDomainHost === 'www.type.vn';
            if (isTypeVnForum) {
                try {
                    const onlineResp = await fetch('https://type.vn/api/categories', {
                        headers: { 'User-Agent': 'Mozilla/5.0 AI.Type/1.0' },
                        signal: AbortSignal.timeout(3000)
                    });
                    if (onlineResp.ok) {
                        const onlineJson = await onlineResp.json();
                        const list = onlineJson?.categories || [];
                        if (Array.isArray(list) && list.length > 0) {
                            return {
                                success: true,
                                data: list.map(c => ({
                                    id: c.cid,
                                    cid: c.cid,
                                    name: c.name,
                                    slug: c.slug
                                }))
                            };
                        }
                    }
                } catch (e) {}

                // Fallback từ SQLite
                const db = getArticlesDatabase();
                const rows = await new Promise((resolve) => {
                    db.all('SELECT * FROM local_forum_categories WHERE disabled = 0 ORDER BY order_num ASC, cid ASC', [], (err, r) => {
                        resolve(r || []);
                    });
                });
                return {
                    success: true,
                    data: rows.map(r => ({
                        id: r.cid,
                        cid: r.cid,
                        name: r.name,
                        slug: r.slug
                    }))
                };
            }

            const effectiveAuth = await getEffectiveWpAuth(domain, username, apppass || password);
            const apiUrl = `${domain}/wp-json/wp/v2/categories?per_page=100`;
            const authHeader = buildWpAuthHeader(effectiveAuth.username, effectiveAuth.password);
            const headers = {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AI.Type/1.0',
                ...authHeader
            };

            let resp = null;
            try {
                resp = await fetch(apiUrl, { method: 'GET', headers, signal: AbortSignal.timeout(10000) });
            } catch (err) {
                // Thử fallback http nếu domain https bị lỗi kết nối
                if (domain.startsWith('https://')) {
                    const httpUrl = apiUrl.replace('https://', 'http://');
                    try {
                        resp = await fetch(httpUrl, { method: 'GET', headers, signal: AbortSignal.timeout(10000) });
                    } catch (e2) {}
                }
            }

            // Nếu 401 Unauthorized hoặc 403 Forbidden với auth header, thử request public không header
            if ((!resp || resp.status === 401 || resp.status === 403) && authHeader.Authorization) {
                try {
                    const publicResp = await fetch(apiUrl, {
                        method: 'GET',
                        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AI.Type/1.0' },
                        signal: AbortSignal.timeout(10000)
                    });
                    if (publicResp.ok) {
                        resp = publicResp;
                    }
                } catch (e3) {}
            }

            if (!resp || !resp.ok) {
                return { success: false, error: resp ? `WordPress phản hồi lỗi HTTP ${resp.status}` : 'Không thể kết nối đến WordPress', data: [] };
            }
            const data = await resp.json();
            return { success: true, data: Array.isArray(data) ? data : [] };
        } catch (error) {
            console.error('[wp:categories] Lỗi:', error);
            return { success: false, error: error.message, data: [] };
        }
    });

    // 2. Tạo chuyên mục WordPress mới trực tiếp từ Local
    ipcMain.handle('wp:create-category', async (event, payload) => {
        try {
            let { domain, name, username, password, apppass, parent, description } = payload || {};
            if (!domain || !name) return { success: false, error: 'Thiếu tên chuyên mục hoặc domain' };
            if (!domain.startsWith('http://') && !domain.startsWith('https://')) {
                domain = 'https://' + domain;
            }
            if (domain.endsWith('/')) domain = domain.slice(0, -1);

            const effectiveAuth = await getEffectiveWpAuth(domain, username, apppass || password);
            const authHeader = buildWpAuthHeader(effectiveAuth.username, effectiveAuth.password);
            if (!authHeader.Authorization) {
                return { success: false, error: 'Không tìm thấy tài khoản/mật khẩu ứng dụng WordPress để tạo chuyên mục.' };
            }

            const bodyData = { name };
            if (parent) bodyData.parent = parent;
            if (description) bodyData.description = description;

            const apiUrl = `${domain}/wp-json/wp/v2/categories`;
            const resp = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AI.Type/1.0',
                    ...authHeader
                },
                body: JSON.stringify(bodyData)
            });

            if (!resp.ok) {
                const errText = await resp.text();
                return { success: false, error: `WordPress từ chối tạo chuyên mục (HTTP ${resp.status}): ${errText}` };
            }

            const resData = await resp.json();
            return { success: true, data: resData, id: resData.id };
        } catch (error) {
            console.error('[wp:create-category] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    // 3. Lấy danh sách thẻ (Tags) WordPress trực tiếp từ Local
    ipcMain.handle('wp:tags', async (event, payload) => {
        try {
            let { domain, username, password, apppass } = payload || {};
            if (!domain) return { success: false, error: 'Thiếu domain' };
            if (!domain.startsWith('http://') && !domain.startsWith('https://')) {
                domain = 'https://' + domain;
            }
            if (domain.endsWith('/')) domain = domain.slice(0, -1);

            const effectiveAuth = await getEffectiveWpAuth(domain, username, apppass || password);
            const apiUrl = `${domain}/wp-json/wp/v2/tags?per_page=100`;
            const authHeader = buildWpAuthHeader(effectiveAuth.username, effectiveAuth.password);
            const headers = {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AI.Type/1.0',
                ...authHeader
            };

            let resp = null;
            try {
                resp = await fetch(apiUrl, { method: 'GET', headers, signal: AbortSignal.timeout(10000) });
            } catch (err) {
                if (domain.startsWith('https://')) {
                    const httpUrl = apiUrl.replace('https://', 'http://');
                    try {
                        resp = await fetch(httpUrl, { method: 'GET', headers, signal: AbortSignal.timeout(10000) });
                    } catch (e2) {}
                }
            }

            if ((!resp || resp.status === 401 || resp.status === 403) && authHeader.Authorization) {
                try {
                    const publicResp = await fetch(apiUrl, {
                        method: 'GET',
                        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AI.Type/1.0' },
                        signal: AbortSignal.timeout(10000)
                    });
                    if (publicResp.ok) {
                        resp = publicResp;
                    }
                } catch (e3) {}
            }

            if (!resp || !resp.ok) {
                return { success: false, error: resp ? `WordPress phản hồi lỗi HTTP ${resp.status}` : 'Không thể kết nối đến WordPress', data: [] };
            }
            const data = await resp.json();
            return { success: true, data: Array.isArray(data) ? data : [] };
        } catch (error) {
            console.error('[wp:tags] Lỗi:', error);
            return { success: false, error: error.message, data: [] };
        }
    });

    // 4. Tạo thẻ (Tag) WordPress mới trực tiếp từ Local
    ipcMain.handle('wp:create-tag', async (event, payload) => {
        try {
            let { domain, name, username, password, apppass, description } = payload || {};
            if (!domain || !name) return { success: false, error: 'Thiếu tên thẻ hoặc domain' };
            if (!domain.startsWith('http://') && !domain.startsWith('https://')) {
                domain = 'https://' + domain;
            }
            if (domain.endsWith('/')) domain = domain.slice(0, -1);

            const effectiveAuth = await getEffectiveWpAuth(domain, username, apppass || password);
            const authHeader = buildWpAuthHeader(effectiveAuth.username, effectiveAuth.password);
            if (!authHeader.Authorization) {
                return { success: false, error: 'Không tìm thấy tài khoản/mật khẩu ứng dụng WordPress để tạo thẻ.' };
            }

            const bodyData = { name };
            if (description) bodyData.description = description;

            const apiUrl = `${domain}/wp-json/wp/v2/tags`;
            const resp = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AI.Type/1.0',
                    ...authHeader
                },
                body: JSON.stringify(bodyData)
            });

            if (!resp.ok) {
                const errText = await resp.text();
                return { success: false, error: `WordPress từ chối tạo thẻ (HTTP ${resp.status}): ${errText}` };
            }

            const resData = await resp.json();
            return { success: true, data: resData, id: resData.id };
        } catch (error) {
            console.error('[wp:create-tag] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    // 5. Upload Media / Ảnh lên WordPress trực tiếp từ Local
    ipcMain.handle('wp:upload-media', async (event, payload) => {
        try {
            let { domain, b64, base64, imagePath, username, password, apppass } = payload || {};
            if (!domain) return { success: false, error: 'Thiếu domain' };
            if (!domain.startsWith('http://') && !domain.startsWith('https://')) {
                domain = 'https://' + domain;
            }
            if (domain.endsWith('/')) domain = domain.slice(0, -1);

            const effectiveAuth = await getEffectiveWpAuth(domain, username, apppass || password);
            const authHeader = buildWpAuthHeader(effectiveAuth.username, effectiveAuth.password);
            if (!authHeader.Authorization) {
                return { success: false, error: 'Không tìm thấy tài khoản/mật khẩu ứng dụng WordPress để tải ảnh lên.' };
            }

            let fileBuffer = null;
            let fileName = 'image_' + Date.now() + '.png';
            let mimeType = 'image/png';

            const rawB64 = b64 || base64;
            if (rawB64) {
                let pureB64 = rawB64;
                if (typeof rawB64 === 'string' && rawB64.startsWith('data:')) {
                    const parts = rawB64.split(',');
                    pureB64 = parts[1] || '';
                    const header = parts[0];
                    const mimeMatch = header.match(/^data:([^;]+)/);
                    if (mimeMatch) mimeType = mimeMatch[1];
                    const nameMatch = header.match(/;name=([^;]+)/);
                    if (nameMatch) {
                        try { fileName = decodeURIComponent(nameMatch[1]); } catch (e) { fileName = nameMatch[1]; }
                    } else {
                        const ext = mimeType.split('/')[1] || 'png';
                        fileName = 'image_' + Date.now() + '.' + (ext === 'jpeg' ? 'jpg' : ext);
                    }
                }
                fileBuffer = Buffer.from(pureB64, 'base64');
            } else if (imagePath) {
                let cleanPath = imagePath;
                if (cleanPath.startsWith('file://')) cleanPath = cleanPath.slice(7);
                cleanPath = decodeURIComponent(cleanPath);
                if (fs.existsSync(cleanPath)) {
                    fileBuffer = fs.readFileSync(cleanPath);
                    fileName = path.basename(cleanPath);
                    const ext = fileName.split('.').pop()?.toLowerCase();
                    if (ext === 'jpg' || ext === 'jpeg') mimeType = 'image/jpeg';
                    else if (ext === 'webp') mimeType = 'image/webp';
                    else if (ext === 'gif') mimeType = 'image/gif';
                }
            }

            if (!fileBuffer || fileBuffer.length === 0) {
                return { success: false, error: 'Dữ liệu hình ảnh trống hoặc không hợp lệ.' };
            }

            const apiUrl = `${domain}/wp-json/wp/v2/media`;
            const resp = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': mimeType,
                    'Content-Disposition': `attachment; filename="${fileName}"`,
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AI.Type/1.0',
                    ...authHeader
                },
                body: fileBuffer
            });

            if (!resp.ok) {
                const errText = await resp.text();
                return { success: false, error: `WordPress từ chối tải ảnh lên (HTTP ${resp.status}): ${errText}` };
            }

            const resData = await resp.json();
            return {
                success: true,
                data: resData,
                id: resData.id,
                source_url: resData.source_url
            };
        } catch (error) {
            console.error('[wp:upload-media] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    // 6. Lấy danh sách bài viết WordPress trực tiếp từ Local
    ipcMain.handle('wp:posts', async (event, payload) => {
        try {
            let { domain, username, password, apppass, page = 1, per_page = 100, keyword, category, status } = payload || {};
            if (!domain) return { success: false, error: 'Thiếu domain' };
            if (!domain.startsWith('http://') && !domain.startsWith('https://')) {
                domain = 'https://' + domain;
            }
            if (domain.endsWith('/')) domain = domain.slice(0, -1);

            const effectiveAuth = await getEffectiveWpAuth(domain, username, apppass || password);
            let authHeader = buildWpAuthHeader(effectiveAuth.username, effectiveAuth.password);

            const queryParams = new URLSearchParams();
            queryParams.append('page', String(page));
            queryParams.append('per_page', String(per_page));
            queryParams.append('_embed', 'true');

            if (Object.keys(authHeader).length > 0) {
                queryParams.append('context', 'edit');
                if (status) {
                    if (Array.isArray(status)) {
                        status.forEach(s => queryParams.append('status[]', s));
                    } else {
                        queryParams.append('status', status);
                    }
                } else {
                    ['publish', 'draft', 'pending', 'trash'].forEach(s => queryParams.append('status[]', s));
                }
            }

            if (keyword && keyword.trim()) {
                queryParams.append('search', keyword.trim());
            }
            if (category) {
                queryParams.append('categories', String(category));
            }

            const apiUrl = `${domain}/wp-json/wp/v2/posts?${queryParams.toString()}`;
            const headers = {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AI.Type/1.0',
                ...authHeader
            };

            let resp = await fetch(apiUrl, { method: 'GET', headers });
            if (!resp.ok && Object.keys(authHeader).length > 0) {
                // Nếu xác thực thất bại hoặc quyền status bị cấm (HTTP 400/401/403), tự động fallback sang lấy danh sách public
                const fallbackParams = new URLSearchParams();
                fallbackParams.append('page', String(page));
                fallbackParams.append('per_page', String(per_page));
                fallbackParams.append('_embed', 'true');
                if (keyword && keyword.trim()) fallbackParams.append('search', keyword.trim());
                if (category) fallbackParams.append('categories', String(category));
                const fallbackUrl = `${domain}/wp-json/wp/v2/posts?${fallbackParams.toString()}`;
                resp = await fetch(fallbackUrl, {
                    method: 'GET',
                    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AI.Type/1.0' }
                });
            }
            if (!resp.ok) {
                return { success: false, error: `WordPress phản hồi HTTP ${resp.status}`, data: [] };
            }
            const data = await resp.json();
            return { success: true, data: Array.isArray(data) ? data : [] };
        } catch (error) {
            console.error('[wp:posts] Lỗi:', error);
            return { success: false, error: error.message, data: [] };
        }
    });

    // 7. Cập nhật bài viết WordPress trực tiếp từ Local
    ipcMain.handle('wp:update-post', async (event, payload) => {
        try {
            let { domain, id, wp_post_id, post_id, username, password, apppass, status, title, content, excerpt, featured_media } = payload || {};
            const targetId = id || wp_post_id || post_id;
            if (!domain || !targetId) return { success: false, error: 'Thiếu domain hoặc post id' };
            if (!domain.startsWith('http://') && !domain.startsWith('https://')) {
                domain = 'https://' + domain;
            }
            if (domain.endsWith('/')) domain = domain.slice(0, -1);

            const effectiveAuth = await getEffectiveWpAuth(domain, username, apppass || password);
            const authHeader = buildWpAuthHeader(effectiveAuth.username, effectiveAuth.password);
            if (!authHeader.Authorization) {
                return { success: false, error: 'Không tìm thấy tài khoản/mật khẩu ứng dụng WordPress hợp lệ để cập nhật bài viết.' };
            }

            const bodyData = {};
            if (status) bodyData.status = status;
            if (title) bodyData.title = title;
            if (content) bodyData.content = content;
            if (excerpt) bodyData.excerpt = excerpt;
            if (featured_media) bodyData.featured_media = featured_media;

            const apiUrl = `${domain}/wp-json/wp/v2/posts/${targetId}`;
            const resp = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AI.Type/1.0',
                    ...authHeader
                },
                body: JSON.stringify(bodyData)
            });

            if (!resp.ok) {
                const errText = await resp.text();
                return { success: false, error: `WordPress từ chối cập nhật bài (HTTP ${resp.status}): ${errText}` };
            }

            const resData = await resp.json();
            return { success: true, data: resData, id: targetId };
        } catch (error) {
            console.error('[wp:update-post] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    // 8. Tạo bài viết WordPress trực tiếp từ Local
    ipcMain.handle('wp:create-post', async (event, payload) => {
        try {
            let { domain, username, password, apppass, status = 'publish', title, content, excerpt, featured_media, categories, tags } = payload || {};
            if (!domain || !title) return { success: false, error: 'Thiếu domain hoặc tiêu đề bài viết' };
            if (!domain.startsWith('http://') && !domain.startsWith('https://')) {
                domain = 'https://' + domain;
            }
            if (domain.endsWith('/')) domain = domain.slice(0, -1);

            const effectiveAuth = await getEffectiveWpAuth(domain, username, apppass || password);
            const authHeader = buildWpAuthHeader(effectiveAuth.username, effectiveAuth.password);
            if (!authHeader.Authorization) {
                return { success: false, error: 'Không tìm thấy tài khoản/mật khẩu ứng dụng WordPress để đăng bài.' };
            }

            const bodyData = {
                title: title,
                content: content || '',
                status: status
            };
            if (excerpt) bodyData.excerpt = excerpt;
            if (featured_media) bodyData.featured_media = featured_media;
            if (categories) bodyData.categories = categories;
            if (tags) bodyData.tags = tags;

            const apiUrl = `${domain}/wp-json/wp/v2/posts`;
            const resp = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AI.Type/1.0',
                    ...authHeader
                },
                body: JSON.stringify(bodyData)
            });

            if (!resp.ok) {
                const errText = await resp.text();
                return { success: false, error: `WordPress từ chối đăng bài (HTTP ${resp.status}): ${errText}` };
            }

            const resData = await resp.json();
            return { success: true, data: resData, id: resData.id };
        } catch (error) {
            console.error('[wp:create-post] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    // 9. Xóa bài viết WordPress trực tiếp từ Local
    ipcMain.handle('wp:delete-post', async (event, payload) => {
        try {
            let { domain, id, wp_post_id, post_id, username, password, apppass, force = false } = payload || {};
            const targetId = id || wp_post_id || post_id;
            if (!domain || !targetId) return { success: false, error: 'Thiếu domain hoặc post id' };
            if (!domain.startsWith('http://') && !domain.startsWith('https://')) {
                domain = 'https://' + domain;
            }
            if (domain.endsWith('/')) domain = domain.slice(0, -1);

            const effectiveAuth = await getEffectiveWpAuth(domain, username, apppass || password);
            const authHeader = buildWpAuthHeader(effectiveAuth.username, effectiveAuth.password);
            const apiUrl = `${domain}/wp-json/wp/v2/posts/${targetId}?force=${force ? 'true' : 'false'}`;
            const resp = await fetch(apiUrl, {
                method: 'DELETE',
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AI.Type/1.0',
                    ...authHeader
                }
            });

            if (!resp.ok) {
                const errText = await resp.text();
                return { success: false, error: `WordPress từ chối xóa bài (HTTP ${resp.status}): ${errText}` };
            }

            const resData = await resp.json();
            return { success: true, data: resData, id: targetId };
        } catch (error) {
            console.error('[wp:delete-post] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Lấy danh sách bình luận / ghi chú cục bộ của bài viết theo uuid
     */
    ipcMain.handle('list-local-comments', async (event, payload) => {
        try {
            const { uuid, username = getActiveLocalUsername() } = payload || {};
            if (!uuid) {
                return { success: true, data: [] };
            }

            const db = getArticlesDatabase(username);
            const rows = await new Promise((resolve, reject) => {
                db.all(
                    'SELECT * FROM local_comments WHERE uuid = ? ORDER BY created_at ASC',
                    [uuid],
                    (err, r) => {
                        if (err) reject(err);
                        else resolve(r || []);
                    }
                );
            });

            const comments = rows.map((row) => {
                let commentObj = {};
                try {
                    if (row.comment_json) {
                        commentObj = JSON.parse(row.comment_json);
                    }
                } catch (e) {}

                return {
                    _id: row.id,
                    id: row.id,
                    uuid: row.uuid,
                    blockid: row.blockid,
                    author: row.author,
                    username: row.username,
                    comment: commentObj,
                    createdAt: row.created_at,
                    updatedAt: row.updated_at
                };
            });

            return { success: true, data: comments };
        } catch (error) {
            console.error('[list-local-comments] Lỗi:', error);
            return { success: false, data: [], error: error.message };
        }
    });

    /**
     * Lưu bình luận / ghi chú cục bộ cho block trong bài viết
     */
    ipcMain.handle('save-local-comment', async (event, payload) => {
        try {
            const { uuid, blockid, author = 'admin', username = 'admin', comment } = payload || {};
            if (!uuid || !blockid) {
                return { success: false, error: 'Thiếu uuid hoặc blockid để lưu bình luận' };
            }

            const commentId = generateNanoId(16);
            const nowIso = (comment && comment.createdAt) ? new Date(comment.createdAt).toISOString() : new Date().toISOString();
            const commentData = {
                content: (comment && comment.content) ? comment.content : '',
                username: (comment && comment.username) ? comment.username : username,
                childrens: (comment && Array.isArray(comment.childrens)) ? comment.childrens : [],
                createdAt: nowIso
            };
            const commentJson = JSON.stringify(commentData);

            const db = getArticlesDatabase(username || commentData.username || getActiveLocalUsername());
            await new Promise((resolve, reject) => {
                db.run(
                    `INSERT INTO local_comments (id, uuid, blockid, author, username, comment_json, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                    [commentId, uuid, blockid, author, username, commentJson, nowIso, nowIso],
                    function (err) {
                        if (err) reject(err);
                        else resolve();
                    }
                );
            });

            const returnedData = {
                _id: commentId,
                id: commentId,
                uuid: uuid,
                blockid: blockid,
                author: author,
                username: username,
                comment: commentData,
                createdAt: nowIso,
                updatedAt: nowIso
            };

            return { success: true, data: returnedData };
        } catch (error) {
            console.error('[save-local-comment] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Kiểm tra đồng tác giả cục bộ (môi trường offline luôn cho phép tác giả hiện tại)
     */
    ipcMain.handle('check-local-together', async (event, payload) => {
        return { success: true, data: { allow: true, local: true } };
    });

    /**
     * Lấy danh mục diễn đàn cục bộ từ SQLite
     */
    ipcMain.handle('list-local-forum-categories', async (event, payload) => {
        try {
            const db = getArticlesDatabase();

            // Cố gắng đồng bộ danh mục mới nhất trực tiếp từ type.vn/api/categories nếu có mạng
            try {
                const onlineResp = await fetch('https://type.vn/api/categories', {
                    headers: { 'User-Agent': 'Mozilla/5.0 AI.Type/1.0' },
                    signal: AbortSignal.timeout(3000)
                });
                if (onlineResp.ok) {
                    const onlineJson = await onlineResp.json();
                    const list = onlineJson?.categories || [];
                    if (Array.isArray(list) && list.length > 0) {
                        const insertStmt = db.prepare(
                            'INSERT OR REPLACE INTO local_forum_categories (cid, name, slug, description, disabled, order_num) VALUES (?, ?, ?, ?, ?, ?)'
                        );
                        for (const item of list) {
                            insertStmt.run(
                                item.cid,
                                item.name,
                                item.slug || '',
                                item.description || '',
                                item.disabled ? 1 : 0,
                                item.order || item.cid || 0
                            );
                        }
                        insertStmt.finalize();
                    }
                }
            } catch (fetchErr) {
                // Môi trường offline hoặc timeout, tiếp tục đọc từ SQLite
            }

            const rows = await new Promise((resolve, reject) => {
                db.all(
                    'SELECT * FROM local_forum_categories WHERE disabled = 0 ORDER BY order_num ASC, cid ASC',
                    [],
                    (err, r) => {
                        if (err) reject(err);
                        else resolve(r || []);
                    }
                );
            });

            const categories = rows.map((r) => ({
                cid: r.cid,
                name: r.name,
                slug: r.slug,
                description: r.description
            }));

            return {
                success: true,
                data: {
                    response: {
                        categories: categories
                    }
                }
            };
        } catch (error) {
            console.error('[list-local-forum-categories] Lỗi:', error);
            return {
                success: true,
                data: {
                    response: {
                        categories: [
                            { cid: 1, name: 'Cafe Buổi Sáng', slug: '1/cafe-buổi-sáng' },
                            { cid: 3, name: 'Giới thiệu Phim', slug: '3/giới-thiệu-phim' },
                            { cid: 28, name: 'Giới thiệu Trò chơi', slug: '28/giới-thiệu-trò-chơi' },
                            { cid: 15, name: 'Chuyện đời', slug: '15/chuyện-đời' },
                            { cid: 27, name: 'Radio Chill Phết', slug: '27/radio-chill-phết' },
                            { cid: 25, name: 'Truyện Hay Phết', slug: '25/truyện-hay-phết' },
                            { cid: 29, name: 'Mô hình AI Thiết kế', slug: '29/mô-hình-ai-thiết-kế' },
                            { cid: 8, name: 'Mô hình AI Âm thanh', slug: '8/mô-hình-ai-âm-thanh' },
                            { cid: 7, name: 'Mô hình AI sáng tạo Hình ảnh', slug: '7/mô-hình-ai-sáng-tạo-hình-ảnh' },
                            { cid: 6, name: 'Mô hình AI sáng tạo Video', slug: '6/mô-hình-ai-sáng-tạo-video' },
                            { cid: 5, name: 'Mô hình AI viết', slug: '5/mô-hình-ai-viết' },
                            { cid: 24, name: 'Học làm Video', slug: '24/học-làm-video' },
                            { cid: 13, name: 'Content SEO', slug: '13/content-seo' },
                            { cid: 10, name: 'Lập trình Python', slug: '10/lập-trình-python' },
                            { cid: 12, name: 'Bí Kíp Viết', slug: '12/bí-kíp-viết' },
                            { cid: 4, name: 'Chợ phần mềm', slug: '4/chợ-phần-mềm' },
                            { cid: 14, name: 'Phần mềm AI.TYPE', slug: '14/phần-mềm-ai-type' }
                        ]
                    }
                }
            };
        }
    });

    /**
     * Tạo bài viết thảo luận diễn đàn cục bộ
     */
    ipcMain.handle('create-local-forum-topic', async (event, payload) => {
        return {
            success: true,
            message: 'Đã tạo chủ đề diễn đàn cục bộ thành công',
            data: {
                tid: Date.now(),
                ...payload
            }
        };
    });

    /**
     * Lấy danh sách bộ sưu tập liên kết (Link Collections) từ SQLite
     */
    ipcMain.handle('list-local-link-collections', async (event, payload) => {
        try {
            const targetUser = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(targetUser);
            const rows = await new Promise((resolve, reject) => {
                db.all('SELECT * FROM local_link_collections ORDER BY updated_at DESC', [], (err, r) => {
                    if (err) reject(err);
                    else resolve(r || []);
                });
            });

            const collections = rows.map(r => {
                let parsedIds = [];
                try {
                    if (r.ids_json) parsedIds = JSON.parse(r.ids_json);
                } catch (e) {}

                return {
                    _id: r.id,
                    id: r.id,
                    title: r.title,
                    ids: parsedIds,
                    createdAt: r.created_at,
                    updatedAt: r.updated_at
                };
            });

            return { success: true, data: collections, total: collections.length };
        } catch (error) {
            console.error('[list-local-link-collections] Lỗi:', error);
            return { success: false, data: [], error: error.message };
        }
    });

    /**
     * Lấy danh sách links trong một bộ sưu tập liên kết từ SQLite
     */
    ipcMain.handle('get-local-links-in-collection', async (event, payload) => {
        try {
            const { id, username = getActiveLocalUsername() } = payload || {};
            const db = getArticlesDatabase(username);

            let targetIds = [];
            if (id) {
                const colRow = await new Promise((resolve) => {
                    db.get('SELECT ids_json FROM local_link_collections WHERE id = ?', [id], (err, r) => resolve(r));
                });
                if (!colRow) {
                    return { success: true, data: [], total: 0 };
                }
                if (colRow.ids_json) {
                    try {
                        const parsed = JSON.parse(colRow.ids_json);
                        targetIds = Array.isArray(parsed) ? parsed.filter(Boolean) : [];
                    } catch (e) {}
                }
                if (targetIds.length === 0) {
                    return { success: true, data: [], total: 0 };
                }
            }

            let linksQuery = 'SELECT * FROM local_links';
            let params = [];
            if (targetIds.length > 0) {
                const placeholders = targetIds.map(() => '?').join(',');
                linksQuery += ` WHERE id IN (${placeholders})`;
                params = targetIds;
            }

            const rows = await new Promise((resolve, reject) => {
                db.all(linksQuery, params, (err, r) => {
                    if (err) reject(err);
                    else resolve(r || []);
                });
            });

            const links = rows.map(r => {
                let parsedOptions = {};
                try {
                    if (r.options_json) parsedOptions = JSON.parse(r.options_json);
                } catch (e) {}

                return {
                    _id: r.id,
                    id: r.id,
                    link: r.link,
                    title: r.title,
                    options: parsedOptions,
                    createdAt: r.created_at,
                    updatedAt: r.updated_at
                };
            });

            return { success: true, data: links, total: links.length };
        } catch (error) {
            console.error('[get-local-links-in-collection] Lỗi:', error);
            return { success: false, data: [], error: error.message };
        }
    });

    /**
     * Tạo mới bộ sưu tập liên kết (Link Collection) vào SQLite cục bộ
     */
    ipcMain.handle('save-local-link-collection', async (event, payload) => {
        try {
            const targetUser = (payload && payload.username) || getActiveLocalUsername();
            const title = String((payload && payload.title) || '').trim();
            if (!title) {
                return { success: false, message: 'Tiêu đề bộ sưu tập link không được để trống.' };
            }
            const colId = String((payload && (payload._id || payload.id)) || crypto.randomUUID()).trim();
            const rawIds = payload && payload.ids;
            const idsList = Array.from(
                new Set(
                    (Array.isArray(rawIds) ? rawIds : (rawIds ? [rawIds] : []))
                        .map((x) => String(x || '').trim())
                        .filter(Boolean),
                ),
            );
            const db = getArticlesDatabase(targetUser);
            const now = new Date().toISOString();

            await new Promise((resolve, reject) => {
                db.run(
                    `INSERT INTO local_link_collections (id, title, ids_json, username, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?)
                     ON CONFLICT(id) DO UPDATE SET
                        title = excluded.title,
                        ids_json = excluded.ids_json,
                        updated_at = excluded.updated_at`,
                    [colId, title, JSON.stringify(idsList), targetUser, now, now],
                    (err) => (err ? reject(err) : resolve()),
                );
            });

            return {
                success: true,
                data: {
                    _id: colId,
                    id: colId,
                    title,
                    ids: idsList,
                    createdAt: now,
                    updatedAt: now,
                },
            };
        } catch (error) {
            console.error('[save-local-link-collection] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Cập nhật một hoặc nhiều bộ sưu tập liên kết (Link Collections) vào SQLite cục bộ
     */
    ipcMain.handle('store-local-link-collection', async (event, payload) => {
        try {
            const targetUser = (payload && payload.username) || getActiveLocalUsername();
            const items = Array.isArray(payload && payload.collections)
                ? payload.collections
                : (payload && (payload._id || payload.id) ? [payload] : []);
            if (items.length === 0) {
                return { success: false, message: 'Không có bộ sưu tập link nào để cập nhật.' };
            }

            const db = getArticlesDatabase(targetUser);
            const now = new Date().toISOString();
            const updatedList = [];

            for (const item of items) {
                if (!item || typeof item !== 'object') continue;
                const colId = String(item._id || item.id || crypto.randomUUID()).trim();
                const existing = await new Promise((resolve) => {
                    db.get('SELECT * FROM local_link_collections WHERE id = ?', [colId], (err, r) => resolve(r || null));
                });

                const title = String(
                    item.title !== undefined && item.title !== null && String(item.title).trim()
                        ? item.title
                        : (existing && existing.title) || '',
                ).trim();
                if (!title) continue;

                let existingIds = [];
                if (existing && existing.ids_json) {
                    try {
                        const parsed = JSON.parse(existing.ids_json);
                        existingIds = Array.isArray(parsed) ? parsed : [];
                    } catch (e) {}
                }
                const incomingIds = Array.isArray(item.ids) ? item.ids : (item.ids ? [item.ids] : existingIds);
                const mergedIds = Array.from(
                    new Set(
                        incomingIds
                            .map((x) => String(x || '').trim())
                            .filter(Boolean),
                    ),
                );
                const createdAt = (existing && existing.created_at) || item.createdAt || now;

                await new Promise((resolve, reject) => {
                    db.run(
                        `INSERT INTO local_link_collections (id, title, ids_json, username, created_at, updated_at)
                         VALUES (?, ?, ?, ?, ?, ?)
                         ON CONFLICT(id) DO UPDATE SET
                            title = excluded.title,
                            ids_json = excluded.ids_json,
                            updated_at = excluded.updated_at`,
                        [colId, title, JSON.stringify(mergedIds), targetUser, createdAt, now],
                        (err) => (err ? reject(err) : resolve()),
                    );
                });

                updatedList.push({
                    _id: colId,
                    id: colId,
                    title,
                    ids: mergedIds,
                    createdAt,
                    updatedAt: now,
                });
            }

            return {
                success: true,
                data: updatedList,
            };
        } catch (error) {
            console.error('[store-local-link-collection] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Xóa link khỏi bộ sưu tập liên kết hoặc xóa cả bộ sưu tập trong SQLite cục bộ
     */
    ipcMain.handle('remove-local-link-collection', async (event, payload) => {
        try {
            const targetUser = (payload && payload.username) || getActiveLocalUsername();
            const colId = String((payload && (payload._id || payload.id)) || '').trim();
            if (!colId) {
                return { success: false, message: 'Thiếu ID bộ sưu tập link.' };
            }
            const db = getArticlesDatabase(targetUser);
            const rawRemoveIds = payload && (payload.ids || payload.linkId || payload.uuid);
            const removeIds = Array.isArray(rawRemoveIds)
                ? rawRemoveIds.map((x) => String(x || '').trim()).filter(Boolean)
                : (rawRemoveIds ? [String(rawRemoveIds).trim()] : []);

            if (removeIds.length === 0) {
                await new Promise((resolve, reject) => {
                    db.run('DELETE FROM local_link_collections WHERE id = ?', [colId], (err) => (err ? reject(err) : resolve()));
                });
                return { success: true, id: colId };
            }

            const existing = await new Promise((resolve) => {
                db.get('SELECT * FROM local_link_collections WHERE id = ?', [colId], (err, r) => resolve(r || null));
            });
            if (!existing) {
                return { success: false, message: 'Không tìm thấy bộ sưu tập link.' };
            }
            let currentIds = [];
            try {
                const parsed = existing.ids_json ? JSON.parse(existing.ids_json) : [];
                currentIds = Array.isArray(parsed) ? parsed : [];
            } catch (e) {}
            const removeSet = new Set(removeIds);
            const nextIds = currentIds.filter((x) => !removeSet.has(String(x || '').trim()));
            const now = new Date().toISOString();

            await new Promise((resolve, reject) => {
                db.run(
                    'UPDATE local_link_collections SET ids_json = ?, updated_at = ? WHERE id = ?',
                    [JSON.stringify(nextIds), now, colId],
                    (err) => (err ? reject(err) : resolve()),
                );
            });

            return {
                success: true,
                data: {
                    _id: colId,
                    id: colId,
                    title: existing.title,
                    ids: nextIds,
                    createdAt: existing.created_at,
                    updatedAt: now,
                },
            };
        } catch (error) {
            console.error('[remove-local-link-collection] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Lấy toàn bộ links cục bộ từ local_links
     */
    ipcMain.handle('list-local-links', async (event, payload) => {
        try {
            const username = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(username);
            const keyword = (payload && payload.keyword) ? String(payload.keyword).trim().toLowerCase() : '';
            const page = payload && payload.page ? payload.page : null;

            let query = 'SELECT * FROM local_links WHERE (username = ? OR username = "admin")';
            let params = [username];

            if (keyword) {
                query += ' AND (LOWER(link) LIKE ? OR LOWER(title) LIKE ?)';
                params.push(`%${keyword}%`, `%${keyword}%`);
            }

            // Đếm tổng số link
            let countQuery = query.replace('SELECT *', 'SELECT COUNT(*) as count');
            const totalCount = await new Promise((resolve) => {
                db.get(countQuery, params, (err, row) => {
                    resolve((row && row.count) || 0);
                });
            });

            query += ' ORDER BY created_at DESC';

            if (page && page.size) {
                const pageSize = Number(page.size);
                const pageNumber = page.pageNumber ? Number(page.pageNumber) : 0;
                query += ` LIMIT ${pageSize} OFFSET ${pageNumber * pageSize}`;
            }

            const rows = await new Promise((resolve, reject) => {
                db.all(query, params, (err, r) => {
                    if (err) reject(err);
                    else resolve(r || []);
                });
            });

            const links = rows.map(r => {
                let parsedOptions = {};
                try {
                    if (r.options_json) parsedOptions = JSON.parse(r.options_json);
                } catch (e) {}

                return {
                    _id: r.id,
                    id: r.id,
                    link: r.link,
                    title: r.title,
                    options: parsedOptions,
                    createdAt: r.created_at,
                    updatedAt: r.updated_at
                };
            });

            return {
                success: true,
                data: {
                    docs: links,
                    total: totalCount,
                    bookmark: 'local-done'
                },
                total: totalCount
            };
        } catch (error) {
            console.error('[list-local-links] Lỗi:', error);
            return {
                success: false,
                data: { docs: [], total: 0, bookmark: '' },
                total: 0,
                error: error.message
            };
        }
    });

    /**
     * Thêm mới link cục bộ vào local_links
     */
    ipcMain.handle('add-local-link', async (event, payload) => {
        try {
            const targetUser = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(targetUser);
            const link = (payload && payload.link) ? payload.link.trim() : '';
            const title = (payload && payload.title) || link;
            const optionsJson = JSON.stringify((payload && payload.options) || {});
            const username = (payload && payload.username) || 'admin';
            const now = new Date().toISOString();
            const id = crypto.randomUUID();

            if (!link) {
                return { success: false, message: 'Link không hợp lệ' };
            }

            // Kiểm tra link trùng
            const existing = await new Promise((resolve, reject) => {
                db.get('SELECT id FROM local_links WHERE link = ?', [link], (err, r) => {
                    if (err) reject(err);
                    else resolve(r);
                });
            });

            if (existing) {
                return { success: false, message: 'Link này đã tồn tại.' };
            }

            await new Promise((resolve, reject) => {
                db.run(
                    'INSERT INTO local_links (id, link, title, options_json, username, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                    [id, link, title, optionsJson, username, now, now],
                    function(err) {
                        if (err) reject(err);
                        else resolve(this);
                    }
                );
            });

            return {
                success: true,
                data: {
                    _id: id,
                    id: id,
                    link: link,
                    title: title,
                    options: (payload && payload.options) || {},
                    createdAt: now,
                    updatedAt: now
                }
            };
        } catch (error) {
            console.error('[add-local-link] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    /**
     * Cập nhật link cục bộ trong local_links
     */
    ipcMain.handle('update-local-link', async (event, payload) => {
        try {
            const targetUser = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(targetUser);
            const id = (payload && (payload._id || payload.id)) ? String(payload._id || payload.id).trim() : '';
            const link = (payload && payload.link) ? payload.link.trim() : '';
            const title = (payload && payload.title) || link;
            const optionsJson = JSON.stringify((payload && payload.options) || {});
            const now = new Date().toISOString();

            if (!id) {
                return { success: false, message: 'ID link không hợp lệ' };
            }

            const res = await new Promise((resolve, reject) => {
                db.run(
                    'UPDATE local_links SET link = ?, title = ?, options_json = ?, updated_at = ? WHERE id = ?',
                    [link, title, optionsJson, now, id],
                    function(err) {
                        if (err) reject(err);
                        else resolve(this);
                    }
                );
            });

            return {
                success: true,
                data: {
                    modifiedCount: res.changes || 1
                }
            };
        } catch (error) {
            console.error('[update-local-link] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });


    const normalizeFacebookLinkUrl = (rawUrl) => {
        const raw = String(rawUrl || '').trim();
        if (!raw) return '';
        try {
            const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
            const parsed = new URL(withProto);
            let host = parsed.hostname.toLowerCase().replace(/^(www|m|mbasic|mobile|web|touch)\./, '');
            if (host === 'fb.com') host = 'facebook.com';
            const pathname = (parsed.pathname || '').replace(/\/+/g, '/').replace(/\/+$/, '').toLowerCase();
            if (pathname === '/profile.php' || pathname === '/permalink.php' || pathname === '/story.php') {
                const idParam = parsed.searchParams.get('id');
                const fbidParam = parsed.searchParams.get('story_fbid');
                if (fbidParam && idParam) return `${host}${pathname}?story_fbid=${fbidParam}&id=${idParam}`;
                if (idParam) return `${host}${pathname}?id=${idParam}`;
            }
            return `${host}${pathname}`;
        } catch (_) {
            return raw
                .toLowerCase()
                .replace(/^https?:\/\//, '')
                .replace(/^(www|m|mbasic|mobile|web|touch)\./, '')
                .replace(/^fb\.com(\/|$)/, 'facebook.com$1')
                .split('#')[0]
                .split('?')[0]
                .replace(/\/+$/, '');
        }
    };

    const matchesFacebookLinkFilter = (row, rawFilterUrl) => {
        const target = normalizeFacebookLinkUrl(rawFilterUrl);
        if (!target) return true;

        let hrefList = [];
        let authorObj = null;
        try {
            if (row.href_json) hrefList = JSON.parse(row.href_json);
            else if (Array.isArray(row.href)) hrefList = row.href;
        } catch (_) {}
        try {
            if (row.author_json) authorObj = JSON.parse(row.author_json);
            else if (row.author && typeof row.author === 'object') authorObj = row.author;
        } catch (_) {}

        const rawUrls = [
            ...(Array.isArray(hrefList) ? hrefList : []),
            authorObj && authorObj.link ? authorObj.link : '',
            row.video_url || row.videoUrl || '',
            row.video || ''
        ].filter((u) => typeof u === 'string' && u.trim() !== '');
        const normUrls = rawUrls.map(normalizeFacebookLinkUrl).filter(Boolean);

        const isHomeFeed = target === 'facebook.com';
        const isGroupsFeed =
            target === 'facebook.com/groups/feed' ||
            target === 'facebook.com/groups' ||
            target === 'facebook.com/groups/discover';
        const groupMatch = !isGroupsFeed ? target.match(/^facebook\.com\/groups\/([^/?#]+)/) : null;
        const specificGroupSlug = groupMatch ? groupMatch[1] : '';

        const matchesSpecificTarget = () => {
            if (specificGroupSlug) {
                const groupPrefix = `facebook.com/groups/${specificGroupSlug}`;
                if (normUrls.some((nu) => nu === groupPrefix || nu.startsWith(`${groupPrefix}/`))) {
                    return true;
                }
                const escapedSlug = specificGroupSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const vanityRe = new RegExp(`[?&]idorvanity=${escapedSlug}(?:&|$)`, 'i');
                return rawUrls.some((u) => vanityRe.test(u));
            }
            return normUrls.some(
                (nu) => nu === target || nu.startsWith(`${target}/`) || nu.startsWith(`${target}?`)
            );
        };

        const postSource = normalizeFacebookLinkUrl(row.source_url || row.sourceUrl || '');
        if (postSource) {
            if (postSource === target) return true;
            if (!isHomeFeed && !isGroupsFeed && matchesSpecificTarget()) return true;
            return false;
        }

        // Bài viết cũ chưa có source_url: suy luận từ danh sách href / author
        const isGroupPost =
            normUrls.some((nu) => nu.startsWith('facebook.com/groups/')) ||
            rawUrls.some((u) => /[?&](set=gm\.|idorvanity=)/i.test(u));

        if (isGroupsFeed) {
            return isGroupPost;
        }
        if (isHomeFeed) {
            const hasAnyFbUrl = normUrls.some((nu) => nu === 'facebook.com' || nu.startsWith('facebook.com/'));
            return !isGroupPost && hasAnyFbUrl;
        }
        return matchesSpecificTarget();
    };

    const extractNetflixVideoIdFromPost = (rowOrItem) => {
        if (!rowOrItem || typeof rowOrItem !== 'object') return '';
        const rawId = String(rowOrItem._id || rowOrItem.id || '').trim();
        const idMatch = rawId.match(/^netflix_(\d{5,20})$/i);
        if (idMatch) return idMatch[1];

        const candidates = [];
        if (Array.isArray(rowOrItem.href)) {
            candidates.push(...rowOrItem.href);
        } else if (typeof rowOrItem.href_json === 'string' && rowOrItem.href_json.includes('netflix.com')) {
            try {
                const parsed = JSON.parse(rowOrItem.href_json);
                if (Array.isArray(parsed)) candidates.push(...parsed);
            } catch (_) {
                candidates.push(rowOrItem.href_json);
            }
        }
        if (rowOrItem.video_url) candidates.push(rowOrItem.video_url);
        if (rowOrItem.videoUrl) candidates.push(rowOrItem.videoUrl);
        if (rowOrItem.text && String(rowOrItem.text).includes('netflix.com/')) {
            candidates.push(String(rowOrItem.text));
        }

        for (const c of candidates) {
            const m = String(c || '').match(/netflix\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:title|watch)\/(\d{5,20})(?=$|[/?#\s"'\]])/i);
            if (m) return m[1];
        }
        return '';
    };

    const scoreNetflixRowRichness = (r) => {
        const text = String(r?.text || '');
        let score = 0;
        if (r?.is_ai_rewritten) score += 20;
        if (text.includes('Nội dung:')) score += 10;
        if (r?.video_local) score += 5;
        if (String(r?.id || '').startsWith('netflix_')) score += 2;
        score += Math.min(text.length / 200, 3);
        return score;
    };

    const deduplicateLocalPostRows = (rows) => {
        if (!Array.isArray(rows) || rows.length <= 1) return rows || [];
        const bestByNetflixId = new Map();
        for (const r of rows) {
            const nfId = extractNetflixVideoIdFromPost(r);
            if (!nfId) continue;
            const prev = bestByNetflixId.get(nfId);
            if (!prev || scoreNetflixRowRichness(r) > scoreNetflixRowRichness(prev)) {
                bestByNetflixId.set(nfId, r);
            }
        }
        if (bestByNetflixId.size === 0) return rows;
        const emittedNf = new Set();
        const out = [];
        for (const r of rows) {
            const nfId = extractNetflixVideoIdFromPost(r);
            if (!nfId) {
                out.push(r);
                continue;
            }
            if (emittedNf.has(nfId)) continue;
            emittedNf.add(nfId);
            out.push(bestByNetflixId.get(nfId));
        }
        return out;
    };

    /**
     * Lấy danh sách bài viết Facebook (FacePosts/Trend) từ SQLite local
     */
    ipcMain.handle('list-local-facebook-posts', async (event, payload) => {
        try {
            const { keyword = '', page, facegroup, sourceUrl = '', link = '' } = payload || {};
            const activeLinkFilter = String(sourceUrl || link || '').trim();
            const pageSize = (page && page.size) ? Number(page.size) : 25;
            const pageOffset = (page && page.pageNumber) ? Number(page.pageNumber) * pageSize : 0;

            const targetUser = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(targetUser);
            let whereClauses = [];
            let params = [];

            const normalizeTrendSearchText = (val) =>
                String(val ?? '')
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .replace(/đ/g, 'd')
                    .replace(/Đ/g, 'D')
                    .toLowerCase()
                    .trim();

            const kwTokens = keyword && String(keyword).trim()
                ? normalizeTrendSearchText(keyword).split(/\s+/).filter(Boolean)
                : [];

            if (facegroup) {
                whereClauses.push('facegroup = ?');
                params.push(facegroup);
            }

            const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

            const allRows = await new Promise((resolve, reject) => {
                db.all(
                    `SELECT * FROM local_facebook_posts ${whereSql} ORDER BY created_at DESC`,
                    params,
                    (err, r) => {
                        if (err) reject(err);
                        else resolve(r || []);
                    }
                );
            });

            let filteredRows = allRows;
            if (kwTokens.length > 0) {
                filteredRows = filteredRows.filter((r) => {
                    const haystack = normalizeTrendSearchText(
                        `${r.text || ''} ${r.original_text || ''} ${r.author_json || ''} ${r.source_url || ''} ${r.href_json || ''}`
                    );
                    return kwTokens.every((t) => haystack.includes(t));
                });
            }
            if (activeLinkFilter) {
                filteredRows = filteredRows.filter((r) => matchesFacebookLinkFilter(r, activeLinkFilter));
            }
            const dedupedRows = deduplicateLocalPostRows(filteredRows);
            const totalElements = dedupedRows.length;
            const rows = dedupedRows.slice(pageOffset, pageOffset + pageSize);

            const docs = rows.map(r => {
                let parsedImages = [];
                let parsedGeneratedImages = [];
                let parsedHref = [];
                let parsedAuthor = null;
                try {
                    if (r.images_json) parsedImages = JSON.parse(r.images_json);
                } catch (e) {}
                try {
                    if (r.generated_images_json) parsedGeneratedImages = JSON.parse(r.generated_images_json);
                } catch (e) {}
                try {
                    if (r.href_json) parsedHref = JSON.parse(r.href_json);
                } catch (e) {}
                try {
                    if (r.author_json) parsedAuthor = JSON.parse(r.author_json);
                } catch (e) {}

                return {
                    _id: r.id,
                    id: r.id,
                    uuid: r.uuid,
                    used: r.used,
                    facegroup: r.facegroup,
                    sourceUrl: r.source_url || '',
                    source_url: r.source_url || '',
                    text: r.text,
                    originalText: r.original_text || null,
                    isAiRewritten: Boolean(r.is_ai_rewritten),
                    images: parsedImages,
                    generatedImages: parsedGeneratedImages,
                    href: parsedHref,
                    video: r.video || r.video_local || r.video_url || null,
                    videoLocal: r.video_local || null,
                    videoUrl: r.video_url || null,
                    videoPoster: r.video_poster || null,
                    hasVideo: Boolean(r.has_video || r.video_local || r.video_url || r.video),
                    author: parsedAuthor || undefined,
                    createdAt: r.created_at,
                    updatedAt: r.updated_at
                };
            });

            return {
                success: true,
                data: {
                    docs: docs,
                    total_rows: totalElements,
                    bookmark: `bkm_${pageOffset + docs.length}`
                }
            };
        } catch (error) {
            console.error('[list-local-facebook-posts] Lỗi:', error);
            return {
                success: false,
                data: {
                    docs: [],
                    total_rows: 0
                },
                error: error.message
            };
        }
    });

    /**
     * Tra hàng loạt cờ viết lại bằng AI (is_ai_rewritten) của bài viết Facebook theo id/uuid
     * Dùng để merge cờ highlight khi danh sách nạp từ server (CouchDB) - server không lưu cờ này
     */
    ipcMain.handle('get-local-facebook-posts-ai-flags', async (event, payload) => {
        try {
            const targetUser = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(targetUser);
            const ids = Array.isArray(payload?.ids) ? payload.ids.map((v) => String(v).trim()).filter(Boolean) : [];
            const uuids = Array.isArray(payload?.uuids) ? payload.uuids.map((v) => String(v).trim()).filter(Boolean) : [];
            const flags = {};

            const collect = (rows) => {
                for (const r of rows || []) {
                    if (!r) continue;
                    if (r.id) flags[String(r.id)] = Boolean(r.is_ai_rewritten);
                    if (r.uuid !== undefined && r.uuid !== null) flags[String(r.uuid)] = Boolean(r.is_ai_rewritten);
                }
            };

            if (ids.length > 0) {
                const chunkSize = 400;
                for (let i = 0; i < ids.length; i += chunkSize) {
                    const chunk = ids.slice(i, i + chunkSize);
                    const placeholders = chunk.map(() => '?').join(',');
                    const rows = await new Promise((resolve, reject) => {
                        db.all(
                            `SELECT id, uuid, is_ai_rewritten FROM local_facebook_posts WHERE id IN (${placeholders})`,
                            chunk,
                            (err, r) => (err ? reject(err) : resolve(r || []))
                        );
                    });
                    collect(rows);
                }
            }

            if (uuids.length > 0) {
                const chunkSize = 400;
                for (let i = 0; i < uuids.length; i += chunkSize) {
                    const chunk = uuids.slice(i, i + chunkSize).map((u) => {
                        const n = Number(u);
                        return Number.isFinite(n) && String(n) === u ? n : u;
                    });
                    const placeholders = chunk.map(() => '?').join(',');
                    const rows = await new Promise((resolve, reject) => {
                        db.all(
                            `SELECT id, uuid, is_ai_rewritten FROM local_facebook_posts WHERE uuid IN (${placeholders}) OR CAST(uuid AS TEXT) IN (${chunk.map(() => '?').join(',')})`,
                            [...chunk, ...uuids.slice(i, i + chunkSize)],
                            (err, r) => (err ? reject(err) : resolve(r || []))
                        );
                    });
                    collect(rows);
                }
            }

            return { success: true, data: { flags } };
        } catch (error) {
            console.error('[get-local-facebook-posts-ai-flags] Lỗi:', error);
            return { success: true, data: { flags: {} } };
        }
    });

    /**
     * Lưu bài viết Facebook (kèm ảnh/video đã tải cục bộ) vào SQLite local
     */
    ipcMain.handle('save-local-facebook-post', async (event, payload) => {
        try {
            const item = (payload && payload.data) || payload || {};
            const targetUser = (payload && payload.username) || item.username || getActiveLocalUsername();
            const db = getArticlesDatabase(targetUser);

            const now = new Date().toISOString();
            const uuidVal = Number(item.uuid) || Date.now();
            const nfVideoId = extractNetflixVideoIdFromPost(item);
            const id = nfVideoId
                ? `netflix_${nfVideoId}`
                : String(item._id || item.id || `fb_${uuidVal}_${Math.random().toString(36).slice(2, 7)}`);
            const used = item.used ? Number(item.used) : 0;
            const facegroup = item.facegroup ? String(item.facegroup) : '';
            let sourceUrl = String(item.sourceUrl || item.source_url || '').trim();

            // Dọn bản trùng cũ của cùng phim Netflix (nếu trước đây lưu bằng id ngẫu nhiên fb_...)
            if (nfVideoId) {
                const candidateOldRows = await new Promise((resolve) => {
                    db.all(
                        `SELECT id, source_url, href_json, text FROM local_facebook_posts WHERE id != ? AND (href_json LIKE ? OR text LIKE ?)`,
                        [id, `%netflix.com/%title/${nfVideoId}%`, `%netflix.com/%title/${nfVideoId}%`],
                        (err, r) => resolve(r || [])
                    );
                });
                const duplicateIds = [];
                for (const oldRow of candidateOldRows) {
                    if (extractNetflixVideoIdFromPost(oldRow) === nfVideoId) {
                        duplicateIds.push(oldRow.id);
                        if (!sourceUrl && oldRow.source_url) {
                            sourceUrl = String(oldRow.source_url).trim();
                        }
                    }
                }
                if (duplicateIds.length > 0) {
                    const placeholders = duplicateIds.map(() => '?').join(',');
                    await new Promise((resolve) => {
                        db.run(`DELETE FROM local_facebook_posts WHERE id IN (${placeholders})`, duplicateIds, () => resolve());
                    });
                }
            }

            if (!sourceUrl) {
                const existingRow = await new Promise((resolve) => {
                    db.get('SELECT source_url FROM local_facebook_posts WHERE id = ?', [id], (err, r) => resolve(r || null));
                });
                if (existingRow && existingRow.source_url) {
                    sourceUrl = String(existingRow.source_url).trim();
                }
            }
            const text = item.text ? String(item.text) : '';
            const originalText = item.originalText ? String(item.originalText) : null;
            const isAiRewritten = item.isAiRewritten ? 1 : 0;
            // Chỉ lưu đường dẫn/URL ảnh (tuyệt đối không lưu dữ liệu base64 data: vào DB)
            const sanitizeImageList = (arr) =>
                Array.isArray(arr)
                    ? arr.filter((u) => typeof u === 'string' && u.trim() !== '' && !u.trim().toLowerCase().startsWith('data:'))
                    : [];
            const cleanImages = sanitizeImageList(item.images);
            const cleanGeneratedImages = sanitizeImageList(item.generatedImages);
            const imagesJson = JSON.stringify(cleanImages);
            const generatedImagesJson = JSON.stringify(cleanGeneratedImages);
            const hrefJson = JSON.stringify(Array.isArray(item.href) ? item.href : []);
            const video = item.video ? String(item.video) : null;
            const videoLocal = item.videoLocal ? String(item.videoLocal) : null;
            const videoUrl = item.videoUrl ? String(item.videoUrl) : null;
            const videoPoster = item.videoPoster ? String(item.videoPoster) : null;
            const hasVideo = item.hasVideo || videoLocal || videoUrl || video ? 1 : 0;
            const authorJson = item.author ? JSON.stringify(item.author) : null;
            const createdAt = item.createdAt || now;
            const updatedAt = now;

            await new Promise((resolve, reject) => {
                db.run(
                    `INSERT OR REPLACE INTO local_facebook_posts (
                        id, uuid, used, facegroup, text, original_text, is_ai_rewritten,
                        images_json, generated_images_json, href_json,
                        video, video_local, video_url, video_poster, has_video, author_json, source_url,
                        username, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        id, uuidVal, used, facegroup, text, originalText, isAiRewritten,
                        imagesJson, generatedImagesJson, hrefJson,
                        video, videoLocal, videoUrl, videoPoster, hasVideo, authorJson, sourceUrl,
                        targetUser, createdAt, updatedAt
                    ],
                    (err) => {
                        if (err) reject(err);
                        else resolve();
                    }
                );
            });

            return {
                success: true,
                data: {
                    ...item,
                    _id: id,
                    id,
                    uuid: uuidVal,
                    sourceUrl,
                    source_url: sourceUrl,
                    text,
                    originalText,
                    isAiRewritten: Boolean(isAiRewritten),
                    images: cleanImages,
                    generatedImages: cleanGeneratedImages,
                    createdAt,
                    updatedAt,
                }
            };
        } catch (error) {
            console.error('[save-local-facebook-post] Lỗi:', error);
            return { success: false, error: error.message };
        }
    });

    // ── Lấy danh sách GoLogin tokens cục bộ ──
    ipcMain.handle('list-local-gologin-tokens', async (event, payload) => {
        try {
            const username = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(username);

            const rows = await new Promise((resolve, reject) => {
                db.all(
                    'SELECT * FROM local_gologin_tokens WHERE username = ? OR username = "admin" ORDER BY created_at DESC',
                    [username],
                    (err, r) => {
                        if (err) reject(err);
                        else resolve(r || []);
                    }
                );
            });

            const tokens = rows.map(r => {
                let profiles = [];
                try {
                    if (r.profiles_json) profiles = JSON.parse(r.profiles_json);
                } catch (e) {}

                return {
                    _id: r.id,
                    id: r.id,
                    token: r.token,
                    profiles: profiles,
                    createdAt: r.created_at,
                    updatedAt: r.updated_at
                };
            });

            return {
                success: true,
                data: tokens
            };
        } catch (error) {
            console.error('[list-local-gologin-tokens] Lỗi:', error);
            return {
                success: false,
                data: [],
                error: error.message
            };
        }
    });

    // ── Thêm mới GoLogin token cục bộ ──
    ipcMain.handle('add-local-gologin-token', async (event, payload) => {
        try {
            const targetUser = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(targetUser);
            const token = (payload && payload.token) ? payload.token.trim() : '';
            const username = (payload && payload.username) || 'admin';

            if (!token) {
                return { success: false, message: 'Token không hợp lệ' };
            }

            // Kiểm tra token đã tồn tại chưa
            const existing = await new Promise((resolve, reject) => {
                db.get('SELECT * FROM local_gologin_tokens WHERE token = ?', [token], (err, row) => {
                    if (err) reject(err);
                    else resolve(row);
                });
            });

            if (existing) {
                return {
                    success: false,
                    message: 'Mã token này đã tồn tại.'
                };
            }

            const id = crypto.randomUUID();
            const now = new Date().toISOString();
            const profilesJson = JSON.stringify([]);

            await new Promise((resolve, reject) => {
                db.run(
                    'INSERT INTO local_gologin_tokens (id, token, profiles_json, username, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
                    [id, token, profilesJson, username, now, now],
                    function(err) {
                        if (err) reject(err);
                        else resolve(this);
                    }
                );
            });

            return {
                success: true,
                data: {
                    _id: id,
                    id: id,
                    token: token,
                    profiles: [],
                    createdAt: now,
                    updatedAt: now
                }
            };
        } catch (error) {
            console.error('[add-local-gologin-token] Lỗi:', error);
            return {
                success: false,
                error: error.message
            };
        }
    });

    // ── Cập nhật profiles cho GoLogin token cục bộ ──
    ipcMain.handle('update-local-gologin-token', async (event, payload) => {
        try {
            const targetUser = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(targetUser);
            const token = (payload && payload.token) ? payload.token.trim() : '';
            const profiles = (payload && payload.profiles) ? payload.profiles : [];
            const username = (payload && payload.username) || 'admin';
            const now = new Date().toISOString();

            if (!token) {
                return { success: false, message: 'Token không hợp lệ' };
            }

            const profilesJson = JSON.stringify(profiles);

            // Kiểm tra token có tồn tại không
            const existing = await new Promise((resolve, reject) => {
                db.get('SELECT * FROM local_gologin_tokens WHERE token = ?', [token], (err, row) => {
                    if (err) reject(err);
                    else resolve(row);
                });
            });

            if (existing) {
                await new Promise((resolve, reject) => {
                    db.run(
                        'UPDATE local_gologin_tokens SET profiles_json = ?, updated_at = ? WHERE token = ?',
                        [profilesJson, now, token],
                        function(err) {
                            if (err) reject(err);
                            else resolve(this);
                        }
                    );
                });
            } else {
                const id = crypto.randomUUID();
                await new Promise((resolve, reject) => {
                    db.run(
                        'INSERT INTO local_gologin_tokens (id, token, profiles_json, username, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
                        [id, token, profilesJson, username, now, now],
                        function(err) {
                            if (err) reject(err);
                            else resolve(this);
                        }
                    );
                });
            }

            return {
                success: true,
                data: {
                    token: token,
                    profiles: profiles
                }
            };
        } catch (error) {
            console.error('[update-local-gologin-token] Lỗi:', error);
            return {
                success: false,
                error: error.message
            };
        }
    });

    // ── Xóa profile thuộc GoLogin token cục bộ ──
    ipcMain.handle('delete-local-gologin-profile', async (event, payload) => {
        try {
            const targetUser = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(targetUser);
            const token = (payload && payload.token) ? payload.token.trim() : '';
            const profileId = (payload && (payload.profileId || payload.id)) ? String(payload.profileId || payload.id).trim() : '';
            const now = new Date().toISOString();

            if (!profileId) {
                return { success: false, message: 'profileId không hợp lệ' };
            }

            let rows = [];
            if (token) {
                rows = await new Promise((resolve, reject) => {
                    db.all('SELECT * FROM local_gologin_tokens WHERE token = ?', [token], (err, r) => {
                        if (err) reject(err);
                        else resolve(r || []);
                    });
                });
            } else {
                rows = await new Promise((resolve, reject) => {
                    db.all('SELECT * FROM local_gologin_tokens', (err, r) => {
                        if (err) reject(err);
                        else resolve(r || []);
                    });
                });
            }

            let deleted = false;
            for (const row of rows) {
                let profiles = [];
                try {
                    if (row.profiles_json) profiles = JSON.parse(row.profiles_json);
                } catch (e) {}

                const initialLen = profiles.length;
                profiles = profiles.filter(p => p.id !== profileId && p._id !== profileId);
                if (profiles.length !== initialLen) {
                    deleted = true;
                    await new Promise((resolve, reject) => {
                        db.run(
                            'UPDATE local_gologin_tokens SET profiles_json = ?, updated_at = ? WHERE id = ?',
                            [JSON.stringify(profiles), now, row.id],
                            function(err) {
                                if (err) reject(err);
                                else resolve(this);
                            }
                        );
                    });
                }
            }

            return {
                success: true,
                deleted: deleted
            };
        } catch (error) {
            console.error('[delete-local-gologin-profile] Lỗi:', error);
            return {
                success: false,
                error: error.message
            };
        }
    });

    // Handler ghi file backup theo lô và đồng bộ toàn bộ file backup JSON vào database SQLite cục bộ của tài khoản
    ipcMain.handle('sync-backup-to-local-sqlite', async (event, args) => {
        try {
            const {
                mode = 'sync-sqlite',
                username = getActiveLocalUsername(),
                year = 2023
            } = args || {};
            const backupDir = path.join(getArticlesDbDir(), 'backup');
            if (!fs.existsSync(backupDir)) {
                fs.mkdirSync(backupDir, { recursive: true });
            }

            // Chế độ A: Ghi từng lô (chunk) dữ liệu tải từ Server xuống file JSON trong Documents/ai.type/data/backup
            if (mode === 'write-batch') {
                const rawDbName = String(args.dbName || '').trim();
                const safeDbFile = rawDbName.replace(/[^a-zA-Z0-9._$-]/g, '_');
                if (!safeDbFile) {
                    return { success: false, error: 'Tên cơ sở dữ liệu không hợp lệ.' };
                }
                const tmpPath = path.join(backupDir, `${safeDbFile}.jsonl.tmp`);
                const finalPath = path.join(backupDir, `${safeDbFile}.json`);

                if (args.reset) {
                    fs.writeFileSync(tmpPath, '', 'utf8');
                }
                const batchDocs = Array.isArray(args.docs) ? args.docs : [];
                if (batchDocs.length > 0) {
                    const lines = batchDocs.map(d => JSON.stringify(d)).join('\n') + '\n';
                    fs.appendFileSync(tmpPath, lines, 'utf8');
                }
                if (args.finalizeDb) {
                    const rawLines = fs.existsSync(tmpPath)
                        ? fs.readFileSync(tmpPath, 'utf8').split('\n').filter(Boolean)
                        : [];
                    const outStream = fs.createWriteStream(finalPath, { encoding: 'utf8' });
                    await new Promise((resolve, reject) => {
                        outStream.on('error', reject);
                        outStream.on('finish', resolve);
                        outStream.write('[\n');
                        for (let i = 0; i < rawLines.length; i++) {
                            outStream.write(i < rawLines.length - 1 ? `${rawLines[i]},\n` : `${rawLines[i]}\n`);
                        }
                        outStream.end(']\n');
                    });
                    try {
                        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
                    } catch (_) {}
                }
                return {
                    success: true,
                    mode: 'write-batch',
                    file: `${safeDbFile}.json`,
                    written: batchDocs.length,
                    finalized: !!args.finalizeDb
                };
            }

            // Chế độ B: Ghi file metadata tổng kết đợt sao lưu
            if (mode === 'write-metadata') {
                const safeUser = sanitizeUsername(username);
                const metaPath = path.join(backupDir, `_backup_metadata_${safeUser}.json`);
                fs.writeFileSync(metaPath, JSON.stringify(args.metadata || {}, null, 2), 'utf8');
                return { success: true, mode: 'write-metadata', file: metaPath };
            }

            // Chế độ C (mặc định): Nạp toàn bộ file JSON của tài khoản (mọi năm + general) vào SQLite cục bộ
            activeLocalUsername = sanitizeUsername(username);
            const db = getArticlesDatabase(username);

            let couchPrefix = `${String(username || '').trim()}_`.toLowerCase().replace(/[^a-z0-9_$-]/g, '_');
            if (!/^[a-z]/.test(couchPrefix)) {
                couchPrefix = 'db_' + couchPrefix;
            }
            const rawPrefix = `${username}_`;
            const allBackupFiles = fs.readdirSync(backupDir).filter(f => f.endsWith('.json') && !f.startsWith('_backup_metadata_'));

            const loadDocsForType = (typeName) => {
                const matchedFiles = allBackupFiles
                    .filter((fileName) => {
                        const base = fileName.slice(0, -5); // bỏ .json
                        let rest = '';
                        if (base.startsWith(couchPrefix)) {
                            rest = base.slice(couchPrefix.length);
                        } else if (base.startsWith(rawPrefix)) {
                            rest = base.slice(rawPrefix.length);
                        } else {
                            return false;
                        }
                        const lastIdx = rest.lastIndexOf('_');
                        const parsedType = lastIdx > 0 ? rest.slice(0, lastIdx) : rest;
                        return parsedType === typeName;
                    })
                    .sort((a, b) => a.localeCompare(b));

                // Fallback tương thích tên file cố định theo year nếu có
                if (matchedFiles.length === 0) {
                    const legacyName = `${username}_${typeName}_${year}.json`;
                    if (fs.existsSync(path.join(backupDir, legacyName))) {
                        matchedFiles.push(legacyName);
                    }
                }

                const merged = [];
                for (const f of matchedFiles) {
                    try {
                        const parsed = JSON.parse(fs.readFileSync(path.join(backupDir, f), 'utf8'));
                        if (Array.isArray(parsed) && parsed.length > 0) {
                            for (const item of parsed) {
                                if (item && typeof item === 'object') merged.push(item);
                            }
                        }
                    } catch (err) {
                        console.error(`[sync-backup-to-local-sqlite] Lỗi đọc file ${f}:`, err.message);
                    }
                }
                return merged;
            };

            const runBatchTx = (sql, rowsBinder) =>
                new Promise((resolve, reject) => {
                    db.serialize(() => {
                        db.run('BEGIN TRANSACTION');
                        const stmt = db.prepare(sql);
                        try {
                            rowsBinder(stmt);
                        } catch (bindErr) {
                            stmt.finalize(() => {
                                db.run('ROLLBACK', () => reject(bindErr));
                            });
                            return;
                        }
                        stmt.finalize((err) => {
                            if (err) {
                                db.run('ROLLBACK', () => reject(err));
                            } else {
                                db.run('COMMIT', (cErr) => (cErr ? reject(cErr) : resolve()));
                            }
                        });
                    });
                });

            const results = {};
            const nowIso = new Date().toISOString();

            // 1. Đồng bộ local_articles từ *_archives_*.json
            const archives = loadDocsForType('archives');
            if (archives.length > 0) {
                try {
                    let count = 0;
                    await runBatchTx(
                        `INSERT OR REPLACE INTO local_articles (
                            uuid, title, url, content, markdown, domain, username,
                            thumbnail, description, source_json, done_json, trash_json,
                            seo_json, arr_keyword_json, tags_json, style_json,
                            format, is_local, is_encrypted, encrypted_payload,
                            created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        (stmt) => {
                            for (const doc of archives) {
                                const uuid = doc.uuid || doc._id;
                                if (!uuid) continue;
                                const doneArr = Array.isArray(doc.done)
                                    ? doc.done
                                    : (doc.done && Array.isArray(doc.done.p) ? doc.done.p : []);
                                const derivedContent =
                                    doc.content ||
                                    (doneArr.length > 0 ? doneArr.filter(x => typeof x === 'string').join('\n\n') : '');
                                const derivedMarkdown =
                                    doc.markdown || htmlToMarkdownFallback(derivedContent);
                                const domainStr =
                                    doc.domain && typeof doc.domain === 'object'
                                        ? String(doc.domain.domain || '')
                                        : String(doc.domain || '');
                                const hasLocalEncPayload = !!(
                                    doc.encrypted_payload &&
                                    (typeof doc.encrypted_payload === 'object' || String(doc.encrypted_payload).trim())
                                );
                                const encPayloadStr = hasLocalEncPayload
                                    ? (typeof doc.encrypted_payload === 'string'
                                        ? doc.encrypted_payload
                                        : JSON.stringify(doc.encrypted_payload))
                                    : '';

                                stmt.run(
                                    String(uuid),
                                    doc.title || doc.name || '',
                                    doc.url || '',
                                    derivedContent,
                                    derivedMarkdown,
                                    domainStr,
                                    doc.username || username,
                                    doc.thumbnail || '',
                                    doc.description || (doc.seo && doc.seo.description && doc.seo.description.text) || '',
                                    JSON.stringify(doc.source || {}),
                                    JSON.stringify(Array.isArray(doc.done) ? doc.done : doneArr),
                                    JSON.stringify(doc.trash || []),
                                    JSON.stringify(doc.seo || {}),
                                    JSON.stringify(doc.arr_keyword || []),
                                    JSON.stringify(doc.tags || []),
                                    JSON.stringify(doc.style || {}),
                                    doc.format || 'md',
                                    1,
                                    hasLocalEncPayload ? 1 : 0,
                                    encPayloadStr,
                                    doc.createdAt || doc.created_at || nowIso,
                                    doc.updatedAt || doc.updated_at || nowIso
                                );
                                count++;
                            }
                        }
                    );
                    results.articles = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp archives:', e);
                }
            }

            // 2. Đồng bộ local_wp_posts từ *_wp2md_*.json
            const wpPosts = loadDocsForType('wp2md');
            if (wpPosts.length > 0) {
                try {
                    let count = 0;
                    await runBatchTx(
                        `INSERT OR REPLACE INTO local_wp_posts (
                            id, title, hostname, content, excerpt, pub_date, raw_json, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        (stmt) => {
                            for (const p of wpPosts) {
                                const id = p.id || p._id;
                                if (!id) continue;
                                const obj = (p.object && typeof p.object === 'object') ? p.object : {};
                                stmt.run(
                                    String(id),
                                    p.title || obj.title || '',
                                    p.hostname || p.domain || '',
                                    p.content || obj['content:encoded'] || obj.content || '',
                                    p.excerpt || obj['excerpt:encoded'] || obj.excerpt || '',
                                    p.pub_date || obj.pubDate || p.date || '',
                                    JSON.stringify(p),
                                    p.created_at || p.createdAt || nowIso,
                                    p.updated_at || p.updatedAt || nowIso
                                );
                                count++;
                            }
                        }
                    );
                    results.wp_posts = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp wp2md:', e);
                }
            }

            // 3. Đồng bộ local_domains từ *_domain_*.json (chuẩn hóa khóa domain, xóa tàn dư trùng lặp http/https & giữ mật khẩu cục bộ)
            const domains = loadDocsForType('domain');
            if (domains.length > 0) {
                try {
                    const existingRows = await new Promise((resolve) => {
                        db.all('SELECT * FROM local_domains', [], (err, rows) => {
                            resolve(!err && Array.isArray(rows) ? rows : []);
                        });
                    });
                    const existingByCanon = new Map();
                    for (const r of existingRows) {
                        const ck = localDomainMatchKey(r.domain);
                        if (!ck) continue;
                        const prev = existingByCanon.get(ck) || {};
                        existingByCanon.set(ck, {
                            username: prev.username || r.username || '',
                            password: prev.password || r.password || '',
                            ga4_property_id: prev.ga4_property_id || r.ga4_property_id || '',
                            server_ip: prev.server_ip || r.server_ip || '',
                            server_username: prev.server_username || r.server_username || '',
                            server_password: prev.server_password || r.server_password || ''
                        });
                    }

                    // Khử trùng lặp ngay trong mảng domains từ backup theo khóa chuẩn hóa không phân biệt hoa/thường
                    const dedupedDomainsMap = new Map();
                    for (const d of domains) {
                        const cleanDom = canonicalizeLocalDomainKey(d && d.domain);
                        const matchKey = localDomainMatchKey(cleanDom);
                        if (!cleanDom || !matchKey) continue;
                        const prev = dedupedDomainsMap.get(matchKey);
                        if (!prev) {
                            dedupedDomainsMap.set(matchKey, { cleanDom, doc: d });
                        } else {
                            const prevMixed = prev.cleanDom !== prev.cleanDom.toLowerCase();
                            const curMixed = cleanDom !== cleanDom.toLowerCase();
                            const tPrev = Date.parse(prev.doc.updatedAt || prev.doc.createdAt || '') || 0;
                            const tCur = Date.parse(d.updatedAt || d.createdAt || '') || 0;
                            if ((curMixed && !prevMixed) || (curMixed === prevMixed && tCur >= tPrev)) {
                                dedupedDomainsMap.set(matchKey, { cleanDom, doc: d });
                            }
                        }
                    }

                    let count = 0;
                    await new Promise((resolve, reject) => {
                        db.serialize(() => {
                            db.run('BEGIN TRANSACTION');
                            db.run('DELETE FROM local_domains');
                            const stmt = db.prepare(`
                                INSERT OR REPLACE INTO local_domains (
                                    domain, name, username, password, note, monthly_target, writing_style,
                                    ga4_property_id, server_ip, server_username, server_password, extra_json, created_at, updated_at
                                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            `);
                            try {
                                const extraKeys = ['_id', '_rev', 'disabledDates', 'monthlyTargets', 'autoWrite', 'domainType'];
                                for (const [matchKey, entry] of dedupedDomainsMap.entries()) {
                                    const cleanDom = entry.cleanDom;
                                    const d = entry.doc;
                                    const fallbackLocal = existingByCanon.get(matchKey) || {};
                                    const plainPwd = decryptDomainPassword(d.password || '');
                                    const plainServerPwd = decryptDomainPassword(d.serverPassword || '');
                                    const encPwd = (plainPwd && plainPwd !== '********')
                                        ? encryptDomainPassword(plainPwd)
                                        : (fallbackLocal.password || '');
                                    const encServerPwd = (plainServerPwd && plainServerPwd !== '********')
                                        ? encryptDomainPassword(plainServerPwd)
                                        : (fallbackLocal.server_password || '');
                                    const extra = {};
                                    for (const k of extraKeys) {
                                        if (d[k] !== undefined) extra[k] = d[k];
                                    }
                                    const rawName = (d.name && String(d.name).trim()) || cleanDom;
                                    const cleanName = (/^https?:\/\//i.test(rawName) && canonicalizeLocalDomainKey(rawName) === cleanDom)
                                        ? cleanDom
                                        : rawName;
                                    stmt.run(
                                        cleanDom,
                                        cleanName,
                                        (d.username && d.username !== '********') ? String(d.username) : (fallbackLocal.username || ''),
                                        encPwd,
                                        d.note || '',
                                        Number(d.monthlyTarget) || 0,
                                        d.writingStyle || '',
                                        d.ga4PropertyId || fallbackLocal.ga4_property_id || '',
                                        d.serverIp || fallbackLocal.server_ip || '',
                                        (d.serverUsername && d.serverUsername !== '********') ? String(d.serverUsername) : (fallbackLocal.server_username || ''),
                                        encServerPwd,
                                        JSON.stringify(extra),
                                        d.createdAt || nowIso,
                                        d.updatedAt || nowIso
                                    );
                                    count++;
                                }
                            } catch (bindErr) {
                                stmt.finalize(() => {
                                    db.run('ROLLBACK', () => reject(bindErr));
                                });
                                return;
                            }
                            stmt.finalize((err) => {
                                if (err) {
                                    db.run('ROLLBACK', () => reject(err));
                                } else {
                                    db.run('COMMIT', (cErr) => (cErr ? reject(cErr) : resolve()));
                                }
                            });
                        });
                    });
                    results.domains = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp domains:', e);
                }
            }

            // 4. Đồng bộ local_tasks từ *_tasks_*.json (suy ra đúng year/month/day từ startDate và name)
            const tasks = loadDocsForType('tasks');
            if (tasks.length > 0) {
                try {
                    let count = 0;
                    await runBatchTx(
                        `INSERT OR REPLACE INTO local_tasks (
                            id, username, domain_id, year, month, day, title, status, done, task_json, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        (stmt) => {
                            for (const t of tasks) {
                                const id = t._id || t.id;
                                if (!id) continue;
                                const parsedStart = t.startDate ? new Date(t.startDate) : null;
                                const validStart = parsedStart && !isNaN(parsedStart.getTime());
                                const tYear = t.year ? parseInt(t.year, 10) : (validStart ? parsedStart.getFullYear() : new Date().getFullYear());
                                const tMonth = t.month ? parseInt(t.month, 10) : (validStart ? parsedStart.getMonth() + 1 : 1);
                                const tDay = t.day ? parseInt(t.day, 10) : (validStart ? parsedStart.getDate() : 1);
                                const tTitle = t.title || t.name || '';
                                const isDone = !!(t.done || t.isDone || t.completed || t.status === 'done');
                                const tStatus = t.status || (isDone ? 'done' : 'pending');
                                const domId = t.domain_id || t.domain || t.domainName || '';

                                stmt.run(
                                    String(id),
                                    t.username || username,
                                    domId,
                                    tYear,
                                    tMonth,
                                    tDay,
                                    tTitle,
                                    tStatus,
                                    isDone ? 1 : 0,
                                    JSON.stringify({
                                        ...t,
                                        _id: String(id),
                                        id: String(id),
                                        domain_id: domId,
                                        year: tYear,
                                        month: tMonth,
                                        day: tDay,
                                        title: tTitle,
                                        name: tTitle,
                                        status: tStatus,
                                        done: isDone
                                    }),
                                    t.createdAt || t.created_at || nowIso,
                                    t.updatedAt || t.updated_at || nowIso
                                );
                                count++;
                            }
                        }
                    );
                    results.tasks = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp tasks:', e);
                }
            }

            // 5. Đồng bộ local_nodes từ *_nodes_*.json
            const nodes = loadDocsForType('nodes');
            if (nodes.length > 0) {
                try {
                    let count = 0;
                    await runBatchTx(
                        `INSERT OR REPLACE INTO local_nodes (
                            id, title, url, username, uuids_json, raw_json, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                        (stmt) => {
                            for (const n of nodes) {
                                const id = n._id || n.id;
                                if (!id) continue;
                                let title = n.title;
                                if (!title && Array.isArray(n.meta)) {
                                    for (const m of n.meta) {
                                        if (m && typeof m === 'object' && ((m.name && m.name.toLowerCase().includes('title')) || (m.property && m.property.toLowerCase().includes('title')))) {
                                            title = m.content;
                                            break;
                                        }
                                    }
                                }
                                if (!title && n.heading && Array.isArray(n.heading.h1)) {
                                    const h1s = n.heading.h1.filter(x => x && x.trim());
                                    if (h1s.length > 0) title = h1s[0];
                                }
                                if (!title) title = n.url || 'Node';

                                stmt.run(
                                    String(id),
                                    title,
                                    n.url || '',
                                    username,
                                    JSON.stringify(n.uuids || []),
                                    JSON.stringify(n),
                                    n.createdAt || n.updatedAt || nowIso,
                                    n.updatedAt || nowIso
                                );
                                count++;
                            }
                        }
                    );
                    results.nodes = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp nodes:', e);
                }
            }

            // 6. Đồng bộ local_facebook_posts từ *_facebook_posts_*.json (giữ đủ video, author, AI rewrite, source_url)
            const fbPosts = loadDocsForType('facebook_posts');
            if (fbPosts.length > 0) {
                try {
                    let count = 0;
                    await runBatchTx(
                        `INSERT OR REPLACE INTO local_facebook_posts (
                            id, uuid, used, facegroup, text, original_text, is_ai_rewritten,
                            images_json, generated_images_json, href_json,
                            video, video_local, video_url, video_poster, has_video,
                            author_json, source_url, username, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        (stmt) => {
                            for (const f of fbPosts) {
                                const id = f._id || f.id;
                                if (!id) continue;
                                const videoVal = f.video || null;
                                const videoLocalVal = f.videoLocal || f.video_local || null;
                                const videoUrlVal = f.videoUrl || f.video_url || null;
                                const hasVid = !!(f.hasVideo || f.has_video || videoVal || videoLocalVal || videoUrlVal);
                                stmt.run(
                                    String(id),
                                    f.uuid || 0,
                                    Number(f.used) > 0 ? Number(f.used) : 0,
                                    f.facegroup || '',
                                    f.text || '',
                                    f.originalText || f.original_text || null,
                                    (f.isAiRewritten || f.is_ai_rewritten) ? 1 : 0,
                                    JSON.stringify(Array.isArray(f.images) ? f.images : []),
                                    JSON.stringify(Array.isArray(f.generatedImages) ? f.generatedImages : []),
                                    JSON.stringify(Array.isArray(f.href) ? f.href : []),
                                    videoVal,
                                    videoLocalVal,
                                    videoUrlVal,
                                    f.videoPoster || f.video_poster || null,
                                    hasVid ? 1 : 0,
                                    f.author ? JSON.stringify(f.author) : null,
                                    String(f.sourceUrl || f.source_url || '').trim(),
                                    username,
                                    f.createdAt || nowIso,
                                    f.updatedAt || nowIso
                                );
                                count++;
                            }
                        }
                    );
                    results.facebook_posts = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp facebook posts:', e);
                }
            }

            // 7. Đồng bộ local_link_collections & local_links
            const linkCollections = loadDocsForType('link_collections');
            if (linkCollections.length > 0) {
                try {
                    let count = 0;
                    await runBatchTx(
                        `INSERT OR REPLACE INTO local_link_collections (id, title, ids_json, username, created_at, updated_at)
                         VALUES (?, ?, ?, ?, ?, ?)`,
                        (stmt) => {
                            for (const c of linkCollections) {
                                const id = c._id || c.id;
                                if (!id) continue;
                                stmt.run(
                                    String(id),
                                    c.title || 'Bộ sưu tập',
                                    JSON.stringify(c.ids || []),
                                    username,
                                    c.createdAt || nowIso,
                                    c.updatedAt || nowIso
                                );
                                count++;
                            }
                        }
                    );
                    results.link_collections = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp link collections:', e);
                }
            }

            const links = loadDocsForType('links');
            if (links.length > 0) {
                try {
                    let count = 0;
                    await runBatchTx(
                        `INSERT OR REPLACE INTO local_links (id, link, title, options_json, username, created_at, updated_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?)`,
                        (stmt) => {
                            for (const l of links) {
                                const id = l._id || l.id;
                                if (!id) continue;
                                stmt.run(
                                    String(id),
                                    l.link || '',
                                    l.title || l.link || '',
                                    JSON.stringify(l.options || {}),
                                    username,
                                    l.createdAt || nowIso,
                                    l.updatedAt || nowIso
                                );
                                count++;
                            }
                        }
                    );
                    results.links = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp links:', e);
                }
            }

            // 8. Đồng bộ local_gologin_tokens
            const gologinTokens = loadDocsForType('gologin');
            if (gologinTokens.length > 0) {
                try {
                    let count = 0;
                    await runBatchTx(
                        `INSERT OR REPLACE INTO local_gologin_tokens (id, token, profiles_json, username, created_at, updated_at)
                         VALUES (?, ?, ?, ?, ?, ?)`,
                        (stmt) => {
                            for (const tk of gologinTokens) {
                                const id = tk._id || tk.id;
                                if (!id) continue;
                                stmt.run(
                                    String(id),
                                    tk.token || '',
                                    JSON.stringify(tk.profiles || []),
                                    username,
                                    tk.createdAt || nowIso,
                                    tk.updatedAt || nowIso
                                );
                                count++;
                            }
                        }
                    );
                    results.gologin = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp gologin:', e);
                }
            }

            // 9. Đồng bộ local_collections từ *_collections_*.json
            const rawCols = loadDocsForType('collections');
            if (rawCols.length > 0) {
                try {
                    const collections = rawCols.filter(x => x && (x.type === 'collection' || (!x.type && x.title)));
                    const rels = rawCols.filter(x => x && x.type === 'collection_uuid');
                    const uuidsByCol = {};
                    for (const r of rels) {
                        if (r.collection_id && r.uuid) {
                            if (!uuidsByCol[r.collection_id]) uuidsByCol[r.collection_id] = [];
                            if (!uuidsByCol[r.collection_id].includes(r.uuid)) {
                                uuidsByCol[r.collection_id].push(r.uuid);
                            }
                        }
                    }

                    let count = 0;
                    await new Promise((resolve) => db.run('DELETE FROM local_collections WHERE id LIKE "rel:%"', () => resolve()));
                    await runBatchTx(
                        `INSERT OR REPLACE INTO local_collections (id, title, url, picture, excerpt, username, uuids_json, count, has_script, created_at, updated_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        (stmt) => {
                            for (const c of collections) {
                                const id = c._id || c.id;
                                if (!id) continue;
                                const colUuids = uuidsByCol[id] || (Array.isArray(c.uuids) ? c.uuids : (Array.isArray(c.uuid) ? c.uuid : []));
                                stmt.run(
                                    String(id),
                                    c.title || '',
                                    c.url || '',
                                    c.picture || '',
                                    c.excerpt || '',
                                    username,
                                    JSON.stringify(colUuids),
                                    colUuids.length,
                                    c.has_script ? 1 : 0,
                                    c.createdAt || nowIso,
                                    c.updatedAt || nowIso
                                );
                                count++;
                            }
                        }
                    );
                    results.collections = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp collections:', e);
                }
            }

            // 10. Đồng bộ local_chats từ *_chatgpt_*.json
            const chats = loadDocsForType('chatgpt');
            if (chats.length > 0) {
                try {
                    let count = 0;
                    await runBatchTx(
                        `INSERT OR REPLACE INTO local_chats (id, conversation_id, username, question, content, answer, messages_json, created_at, updated_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        (stmt) => {
                            for (const c of chats) {
                                const id = c._id || c.id;
                                if (!id) continue;
                                stmt.run(
                                    String(id),
                                    c.conversation_id || c.cid || '',
                                    username,
                                    c.question || '',
                                    c.content || '',
                                    c.answer || '',
                                    JSON.stringify(c.messages || []),
                                    c.createdAt || nowIso,
                                    c.updatedAt || nowIso
                                );
                                count++;
                            }
                        }
                    );
                    results.chats = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp chats:', e);
                }
            }

            // 11. Đồng bộ local_scripts từ *_scripts_*.json
            const scripts = loadDocsForType('scripts');
            if (scripts.length > 0) {
                try {
                    let count = 0;
                    await runBatchTx(
                        `INSERT OR REPLACE INTO local_scripts (uuid, username, title, outline, script, created_at, updated_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?)`,
                        (stmt) => {
                            for (const s of scripts) {
                                const uuid = s.uuid || s._id || s.id;
                                if (!uuid) continue;
                                stmt.run(
                                    String(uuid),
                                    username,
                                    s.title || s.name || '',
                                    typeof s.outline === 'string' ? s.outline : JSON.stringify(s.outline || ''),
                                    typeof s.script === 'string' ? s.script : JSON.stringify(s.script || ''),
                                    s.createdAt || nowIso,
                                    s.updatedAt || nowIso
                                );
                                count++;
                            }
                        }
                    );
                    results.scripts = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp scripts:', e);
                }
            }

            // 12. Đồng bộ local_comments từ *_comments_*.json
            const comments = loadDocsForType('comments');
            if (comments.length > 0) {
                try {
                    let count = 0;
                    await runBatchTx(
                        `INSERT OR REPLACE INTO local_comments (id, uuid, blockid, author, username, comment_json, created_at, updated_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                        (stmt) => {
                            for (const cm of comments) {
                                const id = cm._id || cm.id;
                                if (!id || !cm.uuid || !cm.blockid) continue;
                                stmt.run(
                                    String(id),
                                    String(cm.uuid),
                                    String(cm.blockid),
                                    cm.author || cm.username || username,
                                    cm.username || username,
                                    JSON.stringify(cm.comment || {}),
                                    cm.createdAt || nowIso,
                                    cm.updatedAt || nowIso
                                );
                                count++;
                            }
                        }
                    );
                    results.comments = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp comments:', e);
                }
            }

            // 13. Đồng bộ local_shopee_offers từ *_shopee_offers_*.json
            const shopeeOffers = loadDocsForType('shopee_offers');
            if (shopeeOffers.length > 0) {
                try {
                    let count = 0;
                    await runBatchTx(
                        `INSERT OR REPLACE INTO local_shopee_offers (
                            id, item_id, shop_id, username, product_name, shop_name,
                            price, price_min, price_max, original_price,
                            commission_rate, commission_amount, seller_commission_rate, shopee_commission_rate,
                            sales, rating_star, image_url, images, attributes, variations, description,
                            product_link, offer_link, short_link,
                            category_id, category_name, offer_id, offer_type,
                            period_start_time, period_end_time, source_url,
                            synced_at, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        (stmt) => {
                            for (const o of shopeeOffers) {
                                const id = o._id || o.id;
                                if (!id) continue;
                                stmt.run(
                                    String(id),
                                    String(o.item_id || o.itemId || ''),
                                    String(o.shop_id || o.shopId || ''),
                                    username,
                                    o.product_name || o.productName || '',
                                    o.shop_name || o.shopName || '',
                                    Number(o.price) || 0,
                                    Number(o.price_min || o.priceMin) || 0,
                                    Number(o.price_max || o.priceMax) || 0,
                                    Number(o.original_price || o.originalPrice) || 0,
                                    Number(o.commission_rate || o.commissionRate) || 0,
                                    Number(o.commission_amount || o.commissionAmount) || 0,
                                    Number(o.seller_commission_rate || o.sellerCommissionRate) || 0,
                                    Number(o.shopee_commission_rate || o.shopeeCommissionRate) || 0,
                                    Number(o.sales) || 0,
                                    Number(o.rating_star || o.ratingStar) || 0,
                                    o.image_url || o.imageUrl || '',
                                    typeof o.images === 'string' ? o.images : JSON.stringify(Array.isArray(o.images) ? o.images : []),
                                    typeof o.attributes === 'string' ? o.attributes : JSON.stringify(Array.isArray(o.attributes) ? o.attributes : []),
                                    typeof o.variations === 'string' ? o.variations : JSON.stringify(Array.isArray(o.variations) ? o.variations : []),
                                    typeof o.description === 'string' ? o.description : '',
                                    o.product_link || o.productLink || '',
                                    o.offer_link || o.offerLink || '',
                                    o.short_link || o.shortLink || '',
                                    String(o.category_id || o.categoryId || ''),
                                    o.category_name || o.categoryName || '',
                                    String(o.offer_id || o.offerId || ''),
                                    o.offer_type || o.offerType || 'shopee_affiliate',
                                    Number(o.period_start_time) || 0,
                                    Number(o.period_end_time) || 0,
                                    o.source_url || o.sourceUrl || '',
                                    o.syncedAt || o.synced_at || nowIso,
                                    o.createdAt || o.created_at || nowIso,
                                    o.updatedAt || o.updated_at || nowIso
                                );
                                count++;
                            }
                        }
                    );
                    results.shopee_offers = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp shopee_offers:', e);
                }
            }

            // 14. Đồng bộ local_lazada_offers từ *_lazada_offers_*.json (nếu có)
            const lazadaOffers = loadDocsForType('lazada_offers');
            if (lazadaOffers.length > 0) {
                try {
                    let count = 0;
                    await runBatchTx(
                        `INSERT OR REPLACE INTO local_lazada_offers (
                            id, item_id, shop_id, username, product_name, shop_name,
                            price, price_min, price_max, original_price,
                            commission_rate, commission_amount, sales, rating_star,
                            image_url, images, attributes, variations, description,
                            product_link, offer_link, short_link,
                            category_id, category_name, offer_id, offer_type,
                            source_url, synced_at, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        (stmt) => {
                            for (const o of lazadaOffers) {
                                const id = o._id || o.id;
                                if (!id) continue;
                                stmt.run(
                                    String(id),
                                    String(o.item_id || o.itemId || ''),
                                    String(o.shop_id || o.shopId || ''),
                                    username,
                                    o.product_name || o.productName || '',
                                    o.shop_name || o.shopName || '',
                                    Number(o.price) || 0,
                                    Number(o.price_min || o.priceMin) || 0,
                                    Number(o.price_max || o.priceMax) || 0,
                                    Number(o.original_price || o.originalPrice) || 0,
                                    Number(o.commission_rate || o.commissionRate) || 0,
                                    Number(o.commission_amount || o.commissionAmount) || 0,
                                    Number(o.sales) || 0,
                                    Number(o.rating_star || o.ratingStar) || 0,
                                    o.image_url || o.imageUrl || '',
                                    typeof o.images === 'string' ? o.images : JSON.stringify(Array.isArray(o.images) ? o.images : []),
                                    typeof o.attributes === 'string' ? o.attributes : JSON.stringify(Array.isArray(o.attributes) ? o.attributes : []),
                                    typeof o.variations === 'string' ? o.variations : JSON.stringify(Array.isArray(o.variations) ? o.variations : []),
                                    typeof o.description === 'string' ? o.description : '',
                                    o.product_link || o.productLink || '',
                                    o.offer_link || o.offerLink || '',
                                    o.short_link || o.shortLink || '',
                                    String(o.category_id || o.categoryId || ''),
                                    o.category_name || o.categoryName || '',
                                    String(o.offer_id || o.offerId || ''),
                                    o.offer_type || o.offerType || 'lazada_affiliate',
                                    o.source_url || o.sourceUrl || '',
                                    o.syncedAt || o.synced_at || nowIso,
                                    o.createdAt || o.created_at || nowIso,
                                    o.updatedAt || o.updated_at || nowIso
                                );
                                count++;
                            }
                        }
                    );
                    results.lazada_offers = count;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp lazada_offers:', e);
                }
            }

            // 15. Đồng bộ local_statistics từ *_statistic_*.json
            const statisticsDocs = loadDocsForType('statistic');
            if (statisticsDocs.length > 0) {
                try {
                    let totalDone = 0;
                    let totalMoney = 0;
                    let totalWriting = 0;
                    for (const st of statisticsDocs) {
                        const tbl = (st && st.table && typeof st.table === 'object') ? st.table : {};
                        totalDone += Number(tbl.done || st.done) || 0;
                        totalMoney += Number(tbl.money || st.money) || 0;
                        totalWriting += Number(tbl.writing || st.writing) || 0;
                    }
                    await new Promise((resolve) => {
                        db.run(
                            `INSERT OR REPLACE INTO local_statistics (id, username, data_json, updated_at) VALUES (?, ?, ?, ?)`,
                            [
                                'summary',
                                username,
                                JSON.stringify({ done: totalDone, money: totalMoney, writing: totalWriting, rawCount: statisticsDocs.length }),
                                nowIso
                            ],
                            () => resolve()
                        );
                    });
                    results.statistics = statisticsDocs.length;
                } catch (e) {
                    console.error('[sync-backup-to-local-sqlite] Lỗi nạp statistics:', e);
                }
            }

            // Tạo thêm bản snapshot của file SQLite tài khoản vào thư mục backup
            const userSqlitePath = getArticlesDbPath(username);
            try {
                if (fs.existsSync(userSqlitePath)) {
                    fs.copyFileSync(userSqlitePath, path.join(backupDir, path.basename(userSqlitePath)));
                }
            } catch (_) {}

            console.log('[sync-backup-to-local-sqlite] Hoàn tất nạp vào SQLite:', results);
            return {
                success: true,
                dbPath: userSqlitePath,
                backupDir,
                results
            };
        } catch (error) {
            console.error('[sync-backup-to-local-sqlite] Lỗi:', error);
            return {
                success: false,
                error: error.message
            };
        }
    });

    // ===== QUẢN LÝ KỊCH BẢN LOCAL (LOCAL SCRIPTS) =====
    ipcMain.handle('save-local-script', async (event, payload) => {
        try {
            const { uuid, username = getActiveLocalUsername(), title, outline, script } = payload || {};
            if (!uuid) return { success: false, error: 'Thiếu uuid của kịch bản' };

            const db = getArticlesDatabase(username);
            const now = new Date().toISOString();

            return await new Promise((resolve) => {
                db.get('SELECT created_at FROM local_scripts WHERE uuid = ?', [uuid], (err, row) => {
                    const createdAt = (row && row.created_at) ? row.created_at : now;
                    db.run(
                        `INSERT OR REPLACE INTO local_scripts (uuid, username, title, outline, script, created_at, updated_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?)`,
                        [uuid, username, title || '', outline || '', script || '', createdAt, now],
                        function (err2) {
                            if (err2) {
                                console.error('[save-local-script] Lỗi lưu kịch bản vào SQLite:', err2);
                                return resolve({ success: false, error: err2.message });
                            }
                            resolve({ success: true, uuid });
                        }
                    );
                });
            });
        } catch (e) {
            console.error('[save-local-script] Exception:', e);
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('get-local-script', async (event, payload) => {
        try {
            const { uuid, username = getActiveLocalUsername() } = payload || {};
            if (!uuid) return { success: false, error: 'Thiếu uuid' };

            const db = getArticlesDatabase(username);
            return await new Promise((resolve) => {
                db.get('SELECT * FROM local_scripts WHERE uuid = ?', [uuid], (err, row) => {
                    if (err) {
                        console.error('[get-local-script] Lỗi đọc SQLite:', err);
                        return resolve({ success: false, error: err.message });
                    }
                    if (!row) {
                        return resolve({ success: false, notFound: true, message: 'Chưa có kịch bản cho bài viết này trong SQLite' });
                    }
                    resolve({
                        success: true,
                        data: {
                            uuid: row.uuid,
                            username: row.username,
                            title: row.title,
                            outline: row.outline,
                            script: row.script,
                            createdAt: row.created_at,
                            updatedAt: row.updated_at
                        }
                    });
                });
            });
        } catch (e) {
            console.error('[get-local-script] Exception:', e);
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('list-local-scripts', async (event, payload) => {
        try {
            const { username = getActiveLocalUsername() } = payload || {};
            const db = getArticlesDatabase(username);
            return await new Promise((resolve) => {
                db.all(
                    'SELECT uuid, username, title, outline, created_at, updated_at FROM local_scripts WHERE username = ? ORDER BY updated_at DESC',
                    [username],
                    (err, rows) => {
                        if (err) {
                            return resolve({ success: false, error: err.message, data: [] });
                        }
                        const formatted = (rows || []).map((r) => ({
                            uuid: r.uuid,
                            username: r.username,
                            title: r.title,
                            outline: r.outline,
                            createdAt: r.created_at,
                            updatedAt: r.updated_at
                        }));
                        resolve({ success: true, data: formatted });
                    }
                );
            });
        } catch (e) {
            return { success: false, error: e.message, data: [] };
        }
    });

    // Chuẩn hóa tên shop Shopee (loại bỏ NBSP, gộp khoảng trắng liên tiếp, cắt đầu/cuối)
    const normalizeShopeeShopName = (val) =>
        String(val ?? '')
            .replace(/\u00a0/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

    const normalizeShopeeShopKey = (val) => normalizeShopeeShopName(val).toLowerCase();

    const isRealShopeeAffiliateUrl = (u) => {
        const s = String(u || '').trim().toLowerCase();
        return /^https?:\/\//.test(s) && (
            s.includes('s.shopee.vn/') ||
            s.includes('shope.ee/') ||
            s.includes('shp.ee/') ||
            s.includes('utm_source=an_') ||
            s.includes('utm_medium=affiliates') ||
            s.includes('mmp_pid=an_')
        );
    };

    const parseJsonArraySafe = (raw) => {
        if (Array.isArray(raw)) return raw;
        try {
            const parsed = typeof raw === 'string' && raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    };

    const isSyncedShopeeCatalogUrl = (src) => /(affiliate\.shopee\.[^/]+\/(?:offer|api\/v3\/offer)\/|\/api\/v3\/offer\/)/i.test(String(src || ''));

    const isXtraShopeeOfferRow = (row) => {
        const typeLower = String(row?.offer_type || '').trim().toLowerCase();
        const srcLower = String(row?.source_url || '').trim().toLowerCase();
        return (
            typeLower === 'commission_xtra' ||
            srcLower.includes('/brand_offer') ||
            srcLower.includes('/shop_offer') ||
            srcLower.includes('/extra_offer') ||
            srcLower.includes('/xtra')
        );
    };

    const deduplicatedShopeeUsers = new Set();
    const deduplicatingShopeePromises = new Map();

    const getShopeeDedupeKey = (db, username) =>
        `${String(db?.filename || 'mem')}::${String(username || '').trim().toLowerCase()}`;

    const rankShopeeOfferRecord = (r) => {
        if (!r) return 0;
        let score = 0;
        const itemId = String(r.item_id || '').trim();
        const shopId = String(r.shop_id || '').trim();
        const shopName = normalizeShopeeShopName(r.shop_name);
        const id = String(r.id || '').trim();
        if (shopId) score += 1000;
        if (shopName) score += 500;
        if (shopId && itemId && id === `offer_${shopId}_${itemId}`) score += 300;
        if (String(r.offer_type || '').trim() === 'commission_xtra') score += 120;
        if (isRealShopeeAffiliateUrl(r.short_link)) score += 100;
        if (isRealShopeeAffiliateUrl(r.offer_link)) score += 60;
        const imgs = parseJsonArraySafe(r.images);
        score += Math.min(50, imgs.length * 5);
        if (String(r.video_url || '').trim()) score += 20;
        score += Math.min(30, Math.floor(String(r.description || '').trim().length / 100));
        return score;
    };

    const mergeUniqueStringList = (a, b) => {
        const out = [];
        const seen = new Set();
        for (const item of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
            const s = String(item || '').trim();
            if (!s || seen.has(s)) continue;
            seen.add(s);
            out.push(s);
        }
        return out;
    };

    const pickNonEmptyIsoMin = (a, b) => {
        const sa = String(a || '').trim();
        const sb = String(b || '').trim();
        if (!sa) return sb;
        if (!sb) return sa;
        return sa <= sb ? sa : sb;
    };

    const pickNonEmptyIsoMax = (a, b) => {
        const sa = String(a || '').trim();
        const sb = String(b || '').trim();
        if (!sa) return sb;
        if (!sb) return sa;
        return sa >= sb ? sa : sb;
    };

    const isPlaceholderShopeeName = (name) => !name || /^Sản phẩm Shopee #\d*$/i.test(String(name).trim());

    const mergeTwoShopeeOfferDbRows = (primary, secondary, opts = {}) => {
        const replaceImgs = opts.replaceImages === true;
        const pName = String(primary.product_name || '').trim();
        const sName = String(secondary.product_name || '').trim();
        const productName = !isPlaceholderShopeeName(pName)
            ? pName
            : (!isPlaceholderShopeeName(sName) ? sName : (pName || sName));

        const pImgs = parseJsonArraySafe(primary.images);
        const sImgs = parseJsonArraySafe(secondary.images);
        const pCover = String(primary.image_url || '').trim();
        const sCover = String(secondary.image_url || '').trim();
        const mergedImages = replaceImgs
            ? mergeShopeeImageList(pImgs, [], pCover)
            : mergeShopeeImageList(pImgs, sImgs, pCover || sCover);
        const finalImageUrl = replaceImgs
            ? (pCover || mergedImages[0] || '')
            : (pCover || sCover || mergedImages[0] || '');

        const pAttrs = parseJsonArraySafe(primary.attributes);
        const sAttrs = parseJsonArraySafe(secondary.attributes);
        const pVars = parseJsonArraySafe(primary.variations);
        const sVars = parseJsonArraySafe(secondary.variations);
        const pDesc = String(primary.description || '').trim();
        const sDesc = String(secondary.description || '').trim();

        const pShort = isRealShopeeAffiliateUrl(primary.short_link) ? String(primary.short_link).trim() : '';
        const sShort = isRealShopeeAffiliateUrl(secondary.short_link) ? String(secondary.short_link).trim() : '';
        const shortLink = pShort || sShort;
        const pOffer = String(primary.offer_link || '').trim();
        const sOffer = String(secondary.offer_link || '').trim();
        const offerLink = shortLink ||
            (isRealShopeeAffiliateUrl(pOffer) ? pOffer : '') ||
            (isRealShopeeAffiliateUrl(sOffer) ? sOffer : '') ||
            pOffer || sOffer;

        const pVideos = parseJsonArraySafe(primary.video_urls);
        const sVideos = parseJsonArraySafe(secondary.video_urls);
        const videoUrl = String(primary.video_url || '').trim() || String(secondary.video_url || '').trim() ||
            String(pVideos[0] || sVideos[0] || '').trim();
        const videoUrls = mergeUniqueStringList(
            videoUrl ? [videoUrl, ...pVideos] : pVideos,
            sVideos
        );

        const itemId = String(primary.item_id || secondary.item_id || '').trim();
        const shopId = String(primary.shop_id || secondary.shop_id || '').trim();
        const productLink = String(primary.product_link || secondary.product_link || '').trim() ||
            (shopId && itemId ? `https://shopee.vn/product/${shopId}/${itemId}` : '');

        const pType = String(primary.offer_type || '').trim();
        const sType = String(secondary.offer_type || '').trim();
        const offerType = (pType === 'commission_xtra' || sType === 'commission_xtra')
            ? 'commission_xtra'
            : (pType || sType || 'product_offer');

        return {
            id: primary.id || secondary.id,
            item_id: itemId,
            shop_id: shopId,
            username: primary.username || secondary.username,
            product_name: productName || (itemId ? `Sản phẩm Shopee #${itemId}` : ''),
            shop_name: normalizeShopeeShopName(primary.shop_name) || normalizeShopeeShopName(secondary.shop_name),
            price: Number(primary.price) > 0 ? Number(primary.price) : (Number(secondary.price) || 0),
            price_min: Number(primary.price_min) > 0 ? Number(primary.price_min) : (Number(secondary.price_min) || 0),
            price_max: Number(primary.price_max) > 0 ? Number(primary.price_max) : (Number(secondary.price_max) || 0),
            original_price: Number(primary.original_price) > 0 ? Number(primary.original_price) : (Number(secondary.original_price) || 0),
            commission_rate: Number(primary.commission_rate) > 0 ? Number(primary.commission_rate) : (Number(secondary.commission_rate) || 0),
            commission_amount: Number(primary.commission_amount) > 0 ? Number(primary.commission_amount) : (Number(secondary.commission_amount) || 0),
            seller_commission_rate: Number(primary.commission_rate) > 0 ? (Number(primary.seller_commission_rate) || 0) : (Number(primary.seller_commission_rate) > 0 ? Number(primary.seller_commission_rate) : (Number(secondary.seller_commission_rate) || 0)),
            shopee_commission_rate: Number(primary.commission_rate) > 0 ? (Number(primary.shopee_commission_rate) || 0) : (Number(primary.shopee_commission_rate) > 0 ? Number(primary.shopee_commission_rate) : (Number(secondary.shopee_commission_rate) || 0)),
            extra_commission_rate: Number(primary.commission_rate) > 0 ? (Number(primary.extra_commission_rate) || 0) : (Number(primary.extra_commission_rate) > 0 ? Number(primary.extra_commission_rate) : (Number(secondary.extra_commission_rate) || 0)),
            product_commission_rate: Number(primary.commission_rate) > 0 ? (Number(primary.product_commission_rate) || 0) : (Number(primary.product_commission_rate) > 0 ? Number(primary.product_commission_rate) : (Number(secondary.product_commission_rate) || 0)),
            is_exclusive: (primary.is_exclusive || secondary.is_exclusive || Number(primary.exclusive_rate) > 0 || Number(secondary.exclusive_rate) > 0) ? 1 : 0,
            exclusive_rate: Number(primary.exclusive_rate) > 0 ? Number(primary.exclusive_rate) : (Number(secondary.exclusive_rate) || 0),
            exclusive_commission_amount: Number(primary.exclusive_commission_amount) > 0 ? Number(primary.exclusive_commission_amount) : (Number(secondary.exclusive_commission_amount) || 0),
            video_url: videoUrl,
            video_urls: JSON.stringify(videoUrls),
            sales: Number(primary.sales) > 0 ? Math.max(0, Math.round(Number(primary.sales))) : Math.max(0, Math.round(Number(secondary.sales) || 0)),
            rating_star: Number(primary.rating_star) > 0 ? Number(primary.rating_star) : (Number(secondary.rating_star) || 0),
            image_url: finalImageUrl,
            images: JSON.stringify(mergedImages),
            attributes: JSON.stringify((pAttrs.length > 0 ? pAttrs : sAttrs).slice(0, 40)),
            variations: JSON.stringify((pVars.length > 0 ? pVars : sVars).slice(0, 10)),
            description: (pDesc.length >= sDesc.length ? pDesc : sDesc).slice(0, 8000),
            product_link: productLink,
            offer_link: offerLink,
            short_link: shortLink,
            category_id: String(primary.category_id || '').trim() || String(secondary.category_id || '').trim(),
            category_name: String(primary.category_name || '').trim() || String(secondary.category_name || '').trim(),
            offer_id: String(primary.offer_id || '').trim() || String(secondary.offer_id || '').trim(),
            offer_type: offerType,
            period_start_time: Number(primary.period_start_time) > 0 ? Math.round(Number(primary.period_start_time)) : Math.max(0, Math.round(Number(secondary.period_start_time) || 0)),
            period_end_time: Number(primary.period_end_time) > 0 ? Math.round(Number(primary.period_end_time)) : Math.max(0, Math.round(Number(secondary.period_end_time) || 0)),
            source_url: String(primary.source_url || '').trim() || String(secondary.source_url || '').trim(),
            synced_at: pickNonEmptyIsoMax(primary.synced_at, secondary.synced_at),
            created_at: pickNonEmptyIsoMin(primary.created_at, secondary.created_at),
            updated_at: pickNonEmptyIsoMax(primary.updated_at, secondary.updated_at)
        };
    };

    const SHOPEE_OFFER_UPSERT_SQL = (shouldReplaceAllImages) => `
        INSERT INTO local_shopee_offers (
            id, item_id, shop_id, username, product_name, shop_name,
            price, price_min, price_max, original_price,
            commission_rate, commission_amount, seller_commission_rate, shopee_commission_rate,
            extra_commission_rate, product_commission_rate, is_exclusive, exclusive_rate, exclusive_commission_amount,
            video_url, video_urls,
            sales, rating_star, image_url, images, attributes, variations, description,
            product_link, offer_link, short_link,
            category_id, category_name, offer_id, offer_type,
            period_start_time, period_end_time, source_url,
            synced_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            item_id = CASE WHEN excluded.item_id != '' THEN excluded.item_id ELSE local_shopee_offers.item_id END,
            shop_id = CASE WHEN excluded.shop_id != '' THEN excluded.shop_id ELSE local_shopee_offers.shop_id END,
            product_name = CASE WHEN excluded.product_name != '' THEN excluded.product_name ELSE local_shopee_offers.product_name END,
            shop_name = CASE WHEN excluded.shop_name != '' THEN excluded.shop_name ELSE local_shopee_offers.shop_name END,
            price = CASE WHEN excluded.price > 0 THEN excluded.price ELSE local_shopee_offers.price END,
            price_min = CASE WHEN excluded.price_min > 0 THEN excluded.price_min ELSE local_shopee_offers.price_min END,
            price_max = CASE WHEN excluded.price_max > 0 THEN excluded.price_max ELSE local_shopee_offers.price_max END,
            original_price = CASE WHEN excluded.original_price > 0 THEN excluded.original_price ELSE local_shopee_offers.original_price END,
            commission_rate = CASE WHEN excluded.commission_rate > 0 THEN excluded.commission_rate ELSE local_shopee_offers.commission_rate END,
            commission_amount = CASE WHEN excluded.commission_amount > 0 THEN excluded.commission_amount ELSE local_shopee_offers.commission_amount END,
            seller_commission_rate = CASE WHEN excluded.commission_rate > 0 THEN excluded.seller_commission_rate WHEN excluded.seller_commission_rate > 0 THEN excluded.seller_commission_rate ELSE local_shopee_offers.seller_commission_rate END,
            shopee_commission_rate = CASE WHEN excluded.commission_rate > 0 THEN excluded.shopee_commission_rate WHEN excluded.shopee_commission_rate > 0 THEN excluded.shopee_commission_rate ELSE local_shopee_offers.shopee_commission_rate END,
            extra_commission_rate = CASE WHEN excluded.commission_rate > 0 THEN excluded.extra_commission_rate WHEN excluded.extra_commission_rate > 0 THEN excluded.extra_commission_rate ELSE local_shopee_offers.extra_commission_rate END,
            product_commission_rate = CASE WHEN excluded.commission_rate > 0 THEN excluded.product_commission_rate WHEN excluded.product_commission_rate > 0 THEN excluded.product_commission_rate ELSE local_shopee_offers.product_commission_rate END,
            is_exclusive = CASE WHEN excluded.is_exclusive != 0 THEN excluded.is_exclusive ELSE local_shopee_offers.is_exclusive END,
            exclusive_rate = CASE WHEN excluded.exclusive_rate > 0 THEN excluded.exclusive_rate ELSE local_shopee_offers.exclusive_rate END,
            exclusive_commission_amount = CASE WHEN excluded.exclusive_commission_amount > 0 THEN excluded.exclusive_commission_amount ELSE local_shopee_offers.exclusive_commission_amount END,
            video_url = CASE WHEN excluded.video_url != '' THEN excluded.video_url ELSE local_shopee_offers.video_url END,
            video_urls = CASE WHEN excluded.video_urls != '' AND excluded.video_urls != '[]' THEN excluded.video_urls ELSE local_shopee_offers.video_urls END,
            sales = CASE WHEN excluded.sales > 0 THEN excluded.sales ELSE local_shopee_offers.sales END,
            rating_star = CASE WHEN excluded.rating_star > 0 THEN excluded.rating_star ELSE local_shopee_offers.rating_star END,
            image_url = ${shouldReplaceAllImages ? 'excluded.image_url' : "CASE WHEN excluded.image_url != '' THEN excluded.image_url ELSE local_shopee_offers.image_url END"},
            images = ${shouldReplaceAllImages ? 'excluded.images' : "CASE WHEN excluded.images != '' AND excluded.images != '[]' THEN excluded.images ELSE local_shopee_offers.images END"},
            attributes = CASE WHEN excluded.attributes != '' AND excluded.attributes != '[]' THEN excluded.attributes ELSE local_shopee_offers.attributes END,
            variations = CASE WHEN excluded.variations != '' AND excluded.variations != '[]' THEN excluded.variations ELSE local_shopee_offers.variations END,
            description = CASE WHEN length(excluded.description) > length(COALESCE(local_shopee_offers.description, '')) THEN excluded.description ELSE local_shopee_offers.description END,
            product_link = CASE WHEN excluded.product_link != '' THEN excluded.product_link ELSE local_shopee_offers.product_link END,
            offer_link = CASE
                WHEN (excluded.offer_link LIKE '%s.shopee.vn/%' OR excluded.offer_link LIKE '%shope.ee/%' OR excluded.offer_link LIKE '%shp.ee/%' OR excluded.offer_link LIKE '%utm_source=an_%' OR excluded.offer_link LIKE '%utm_medium=affiliates%') THEN excluded.offer_link
                WHEN (local_shopee_offers.offer_link LIKE '%s.shopee.vn/%' OR local_shopee_offers.offer_link LIKE '%shope.ee/%' OR local_shopee_offers.offer_link LIKE '%shp.ee/%' OR local_shopee_offers.offer_link LIKE '%utm_source=an_%' OR local_shopee_offers.offer_link LIKE '%utm_medium=affiliates%') THEN local_shopee_offers.offer_link
                WHEN excluded.offer_link != '' THEN excluded.offer_link
                ELSE local_shopee_offers.offer_link
            END,
            short_link = CASE
                WHEN (excluded.short_link LIKE '%s.shopee.vn/%' OR excluded.short_link LIKE '%shope.ee/%' OR excluded.short_link LIKE '%shp.ee/%' OR excluded.short_link LIKE '%utm_source=an_%') THEN excluded.short_link
                WHEN excluded.short_link != '' AND COALESCE(local_shopee_offers.short_link, '') = '' THEN excluded.short_link
                ELSE local_shopee_offers.short_link
            END,
            category_id = CASE WHEN excluded.category_id != '' THEN excluded.category_id ELSE local_shopee_offers.category_id END,
            category_name = CASE WHEN excluded.category_name != '' THEN excluded.category_name ELSE local_shopee_offers.category_name END,
            offer_id = CASE WHEN excluded.offer_id != '' THEN excluded.offer_id ELSE local_shopee_offers.offer_id END,
            offer_type = CASE
                WHEN excluded.offer_type = 'commission_xtra' OR local_shopee_offers.offer_type = 'commission_xtra' THEN 'commission_xtra'
                WHEN excluded.offer_type != '' THEN excluded.offer_type
                ELSE local_shopee_offers.offer_type
            END,
            period_start_time = CASE WHEN excluded.period_start_time > 0 THEN excluded.period_start_time ELSE local_shopee_offers.period_start_time END,
            period_end_time = CASE WHEN excluded.period_end_time > 0 THEN excluded.period_end_time ELSE local_shopee_offers.period_end_time END,
            source_url = CASE WHEN excluded.source_url != '' THEN excluded.source_url ELSE local_shopee_offers.source_url END,
            created_at = CASE WHEN excluded.created_at != '' AND (COALESCE(local_shopee_offers.created_at, '') = '' OR excluded.created_at < local_shopee_offers.created_at) THEN excluded.created_at ELSE local_shopee_offers.created_at END,
            last_seen_at = excluded.synced_at,
            missed_runs = 0,
            is_active = 1,
            synced_at = excluded.synced_at,
            updated_at = excluded.updated_at
    `;

    const bindShopeeOfferRow = (stmt, row) => {
        stmt.run(
            row.id,
            row.item_id,
            row.shop_id,
            row.username,
            row.product_name,
            row.shop_name,
            row.price,
            row.price_min,
            row.price_max,
            row.original_price,
            row.commission_rate,
            row.commission_amount,
            row.seller_commission_rate,
            row.shopee_commission_rate,
            row.extra_commission_rate,
            row.product_commission_rate,
            row.is_exclusive,
            row.exclusive_rate,
            row.exclusive_commission_amount,
            row.video_url,
            row.video_urls,
            row.sales,
            row.rating_star,
            row.image_url,
            row.images,
            row.attributes,
            row.variations,
            row.description,
            row.product_link,
            row.offer_link,
            row.short_link,
            row.category_id,
            row.category_name,
            row.offer_id,
            row.offer_type,
            row.period_start_time,
            row.period_end_time,
            row.source_url,
            row.synced_at,
            row.created_at,
            row.updated_at
        );
    };

    const mergeAndDeduplicateLocalShopeeOffers = async (db, username) => {
        // 1. Chỉ tìm item_id thực sự bị trùng bằng SQL (tuyệt đối không SELECT * toàn bộ 100k+ dòng vào RAM)
        const dupItemIds = await new Promise((resolve) => {
            db.all(
                "SELECT item_id FROM local_shopee_offers WHERE username = ? AND COALESCE(item_id, '') != '' GROUP BY item_id HAVING COUNT(*) > 1",
                [username],
                (err, rows) => resolve(!err && Array.isArray(rows) ? rows.map((r) => String(r.item_id || '').trim()).filter(Boolean) : []),
            );
        });

        const upserts = [];
        const deleteIds = [];
        let mergedGroups = 0;

        if (dupItemIds.length > 0) {
            const CHUNK = 200;
            const groups = new Map();
            for (let i = 0; i < dupItemIds.length; i += CHUNK) {
                const slice = dupItemIds.slice(i, i + CHUNK);
                const placeholders = slice.map(() => '?').join(',');
                const dupRows = await new Promise((resolve) => {
                    db.all(
                        `SELECT * FROM local_shopee_offers WHERE username = ? AND item_id IN (${placeholders})`,
                        [username, ...slice],
                        (err, rows) => resolve(!err && Array.isArray(rows) ? rows : []),
                    );
                });
                for (const r of dupRows) {
                    const itemId = String(r.item_id || '').trim();
                    const key = itemId ? `item:${itemId}` : `id:${String(r.id || '').trim()}`;
                    const list = groups.get(key);
                    if (list) list.push(r);
                    else groups.set(key, [r]);
                }
            }

            for (const list of groups.values()) {
                if (list.length <= 1) continue;
                mergedGroups += 1;
                const sorted = [...list].sort((a, b) => rankShopeeOfferRecord(b) - rankShopeeOfferRecord(a));
                let merged = sorted[0];
                for (let i = 1; i < sorted.length; i++) {
                    merged = mergeTwoShopeeOfferDbRows(merged, sorted[i]);
                }
                const canonicalId = (merged.shop_id && merged.item_id)
                    ? `offer_${merged.shop_id}_${merged.item_id}`
                    : merged.id;
                merged.id = canonicalId;
                for (const row of list) {
                    if (row.id !== canonicalId) {
                        deleteIds.push(row.id);
                    }
                }
                upserts.push(merged);
            }
        }

        // 2. Chỉ quét DISTINCT shop_name (~2k chuỗi thay vì 170k+ bản ghi đầy đủ) để chuẩn hóa tên shop
        const distinctShops = await new Promise((resolve) => {
            db.all(
                "SELECT DISTINCT shop_name FROM local_shopee_offers WHERE username = ? AND TRIM(COALESCE(shop_name, '')) != ''",
                [username],
                (err, rows) => resolve(!err && Array.isArray(rows) ? rows : []),
            );
        });
        const shopUpdates = [];
        for (const r of distinctShops) {
            const rawShop = String(r.shop_name || '');
            const normShop = normalizeShopeeShopName(rawShop);
            if (normShop !== rawShop) {
                shopUpdates.push({ from: rawShop, to: normShop });
            }
        }

        if (upserts.length > 0 || deleteIds.length > 0 || shopUpdates.length > 0) {
            await new Promise((resolve, reject) => {
                db.serialize(() => {
                    db.run('BEGIN TRANSACTION');
                    const finish = (err) => {
                        if (err) {
                            db.run('ROLLBACK');
                            return reject(err);
                        }
                        db.run('COMMIT', (comErr) => (comErr ? reject(comErr) : resolve()));
                    };

                    if (deleteIds.length > 0) {
                        const delStmt = db.prepare('DELETE FROM local_shopee_offers WHERE id = ? AND username = ?');
                        for (const did of deleteIds) delStmt.run(did, username);
                        delStmt.finalize();
                    }
                    if (shopUpdates.length > 0) {
                        const shopStmt = db.prepare('UPDATE local_shopee_offers SET shop_name = ? WHERE username = ? AND shop_name = ?');
                        for (const su of shopUpdates) shopStmt.run(su.to, username, su.from);
                        shopStmt.finalize();
                    }
                    if (upserts.length > 0) {
                        const upsertStmt = db.prepare(SHOPEE_OFFER_UPSERT_SQL(false));
                        for (const row of upserts) bindShopeeOfferRow(upsertStmt, row);
                        upsertStmt.finalize((finErr) => finish(finErr));
                    } else {
                        finish(null);
                    }
                });
            });
        }

        const totalInDb = await new Promise((resolve) => {
            db.get('SELECT COUNT(*) as cnt FROM local_shopee_offers WHERE username = ?', [username], (err, row) => {
                resolve(!err && row ? row.cnt : 0);
            });
        });

        // Sửa lại các bản ghi bị cộng đúp default_commission_rate (tổng) + seller_commission_rate từ phiên bản cũ
        const rateRepair = await repairShopeeCommissionRates(db, username);

        // Ghi dấu migration đã dedupe để các lần mở app sau không quét lại toàn bảng
        const dedupeMigrationKey = `shopee_offers_dedupe_v1::${String(username || '').trim().toLowerCase()}`;
        await new Promise((resolve) => {
            db.run(
                'CREATE TABLE IF NOT EXISTS local_migrations (key TEXT PRIMARY KEY, applied_at TEXT)',
                () => {
                    db.run(
                        'INSERT OR REPLACE INTO local_migrations (key, applied_at) VALUES (?, ?)',
                        [dedupeMigrationKey, new Date().toISOString()],
                        () => resolve(),
                    );
                },
            );
        });

        return {
            mergedGroups,
            deletedDuplicates: deleteIds.length,
            normalizedShops: shopUpdates.length,
            repairedRates: rateRepair.repairedTotal,
            totalInDb
        };
    };

    const repairShopeeCommissionRates = async (db, username) => {
        const migrationKey = `shopee_commission_rate_fix_v1::${String(username || '').trim().toLowerCase()}`;
        await new Promise((resolve) => {
            db.run(
                'CREATE TABLE IF NOT EXISTS local_migrations (key TEXT PRIMARY KEY, applied_at TEXT)',
                () => resolve()
            );
        });
        const alreadyApplied = await new Promise((resolve) => {
            db.get('SELECT key FROM local_migrations WHERE key = ? LIMIT 1', [migrationKey], (err, row) => {
                resolve(!err && !!row);
            });
        });
        if (alreadyApplied) {
            return { fixedDoubleCount: 0, fixedShopeeOnly: 0, repairedTotal: 0 };
        }

        const rows = await new Promise((resolve) => {
            db.all(
                `SELECT id, price, commission_rate, commission_amount, seller_commission_rate, shopee_commission_rate
                 FROM local_shopee_offers
                 WHERE username = ?
                   AND seller_commission_rate > 0
                   AND shopee_commission_rate > seller_commission_rate`,
                [username],
                (err, r) => resolve(!err && Array.isArray(r) ? r : [])
            );
        });

        const updates = [];
        let fixedDoubleCount = 0;
        let fixedShopeeOnly = 0;
        for (const r of rows) {
            const scr = Number(r.seller_commission_rate) || 0;
            const spcr = Number(r.shopee_commission_rate) || 0;
            const cr = Number(r.commission_rate) || 0;
            const price = Number(r.price) || 0;
            const diff = Number((spcr - scr).toFixed(2));
            // Chỉ sửa chính xác dấu hiệu của bug cũ: default_commission_rate = seller + Shopee gốc (2.5% hoặc 7%)
            if (!(Math.abs(diff - 2.5) < 0.01 || Math.abs(diff - 7) < 0.01)) continue;

            if (Math.abs(cr - (scr + spcr)) < 0.05) {
                const nextCr = spcr;
                const nextSpcr = diff;
                const nextCa = price > 0 ? Math.round((price * nextCr) / 100) : 0;
                updates.push({ id: r.id, cr: nextCr, spcr: nextSpcr, ca: nextCa });
                fixedDoubleCount += 1;
            } else if (Math.abs(cr - spcr) < 0.05) {
                updates.push({ id: r.id, cr, spcr: diff, ca: Number(r.commission_amount) || 0 });
                fixedShopeeOnly += 1;
            }
        }

        const nowIso = new Date().toISOString();
        await new Promise((resolve, reject) => {
            db.serialize(() => {
                db.run('BEGIN TRANSACTION');
                if (updates.length > 0) {
                    const stmt = db.prepare(
                        'UPDATE local_shopee_offers SET commission_rate = ?, shopee_commission_rate = ?, commission_amount = ? WHERE id = ? AND username = ?'
                    );
                    for (const u of updates) {
                        stmt.run(u.cr, u.spcr, u.ca, u.id, username);
                    }
                    stmt.finalize();
                }
                db.run(
                    'INSERT OR IGNORE INTO local_migrations (key, applied_at) VALUES (?, ?)',
                    [migrationKey, nowIso],
                    (migErr) => {
                        if (migErr) {
                            db.run('ROLLBACK');
                            return reject(migErr);
                        }
                        db.run('COMMIT', (comErr) => (comErr ? reject(comErr) : resolve()));
                    }
                );
            });
        });

        return { fixedDoubleCount, fixedShopeeOnly, repairedTotal: updates.length };
    };

    const ensureShopeeOffersDeduplicated = async (db, username) => {
        const key = getShopeeDedupeKey(db, username);
        if (deduplicatedShopeeUsers.has(key)) return;
        const inFlight = deduplicatingShopeePromises.get(key);
        if (inFlight) {
            await inFlight;
            return;
        }
        const task = (async () => {
            try {
                // Kiểm tra cờ local_migrations đã chạy dedupe trước đó (tránh quét lại khi khởi động lại app)
                const dedupeMigrationKey = `shopee_offers_dedupe_v1::${String(username || '').trim().toLowerCase()}`;
                const alreadyMigrated = await new Promise((resolve) => {
                    db.get(
                        'SELECT key FROM local_migrations WHERE key = ? LIMIT 1',
                        [dedupeMigrationKey],
                        (err, row) => resolve(!err && !!row),
                    );
                });
                if (alreadyMigrated) {
                    deduplicatedShopeeUsers.add(key);
                    return;
                }
                const res = await mergeAndDeduplicateLocalShopeeOffers(db, username);
                deduplicatedShopeeUsers.add(key);
                if (res.deletedDuplicates > 0 || res.normalizedShops > 0 || res.repairedRates > 0) {
                    console.log(`[ShopeeDedupe] ${username}: gộp ${res.mergedGroups} nhóm, xóa ${res.deletedDuplicates} bản trùng, chuẩn hóa ${res.normalizedShops} tên shop, sửa ${res.repairedRates} dòng hoa hồng sai (còn ${res.totalInDb} SP)`);
                }
            } catch (e) {
                console.error('[ShopeeDedupe] Lỗi gộp trùng:', e);
            } finally {
                deduplicatingShopeePromises.delete(key);
            }
        })();
        deduplicatingShopeePromises.set(key, task);
        await task;
    };

    // Helper gộp danh sách ảnh Shopee không làm mất ảnh cũ đã đồng bộ/chụp chi tiết trước đó
    const mergeShopeeImageList = (incoming, existing, coverUrl) => {
        const seen = new Set();
        const out = [];
        const pushOne = (raw) => {
            const u = String(raw || '').trim();
            if (!u || !/^https?:\/\//i.test(u)) return;
            const fk = (u.split('/file/')[1] || u)
                .split('@')[0]
                .split('?')[0]
                .replace(/_tn(?=\.[a-z0-9]+$|$)/i, '')
                .replace(/\.(?:webp|jpg|jpeg|png)$/i, '')
                .toLowerCase();
            if (!seen.has(fk)) {
                seen.add(fk);
                out.push(u);
            }
        };
        if (coverUrl) pushOne(coverUrl);
        if (Array.isArray(incoming)) incoming.forEach(pushOne);
        if (Array.isArray(existing)) existing.forEach(pushOne);
        return out.slice(0, 30);
    };

    const formatLocalShopeeOfferRow = (r) => ({
        _id: r.id,
        id: r.id,
        type: 'shopee_offer',
        item_id: r.item_id,
        shop_id: r.shop_id,
        username: r.username,
        product_name: r.product_name,
        shop_name: r.shop_name,
        price: r.price,
        price_min: r.price_min,
        price_max: r.price_max,
        original_price: r.original_price,
        commission_rate: r.commission_rate,
        commission_amount: r.commission_amount,
        seller_commission_rate: r.seller_commission_rate,
        shopee_commission_rate: r.shopee_commission_rate,
        extra_commission_rate: r.extra_commission_rate || r.seller_commission_rate || 0,
        product_commission_rate: r.product_commission_rate || 0,
        is_exclusive: Boolean(r.is_exclusive || (r.exclusive_rate && r.exclusive_rate > 0)),
        exclusive_rate: r.exclusive_rate || 0,
        exclusive_commission_amount: r.exclusive_commission_amount || 0,
        video_url: r.video_url || '',
        video_urls: (() => {
            try {
                const parsed = typeof r.video_urls === 'string' && r.video_urls ? JSON.parse(r.video_urls) : [];
                return Array.isArray(parsed) ? parsed.filter(Boolean) : (r.video_url ? [r.video_url] : []);
            } catch (_) {
                return r.video_url ? [r.video_url] : [];
            }
        })(),
        sales: r.sales,
        rating_star: r.rating_star,
        image_url: r.image_url,
        images: (() => {
            try {
                const parsed = typeof r.images === 'string' && r.images ? JSON.parse(r.images) : [];
                return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
            } catch (_) {
                return [];
            }
        })(),
        attributes: (() => {
            try {
                const parsed = typeof r.attributes === 'string' && r.attributes ? JSON.parse(r.attributes) : [];
                return Array.isArray(parsed) ? parsed : [];
            } catch (_) {
                return [];
            }
        })(),
        variations: (() => {
            try {
                const parsed = typeof r.variations === 'string' && r.variations ? JSON.parse(r.variations) : [];
                return Array.isArray(parsed) ? parsed : [];
            } catch (_) {
                return [];
            }
        })(),
        description: typeof r.description === 'string' ? r.description : '',
        product_link: r.product_link,
        offer_link: r.offer_link,
        short_link: r.short_link,
        category_id: r.category_id,
        category_name: r.category_name,
        offer_id: r.offer_id,
        offer_type: r.offer_type,
        period_start_time: r.period_start_time,
        period_end_time: r.period_end_time,
        is_expired: (() => {
            const end = Number(r.period_end_time) || 0;
            if (end <= 0) return false;
            const endMs = end > 1e12 ? end : end * 1000;
            return endMs < Date.now();
        })(),
        last_seen_at: r.last_seen_at || r.synced_at || r.updated_at || '',
        missed_runs: Number(r.missed_runs) || 0,
        is_active: r.is_active === 0 ? false : true,
        source_url: r.source_url,
        syncedAt: r.synced_at,
        createdAt: r.created_at,
        updatedAt: r.updated_at
    });

    /**
     * Gộp & xóa toàn bộ sản phẩm Shopee Offer trùng lặp (cùng item_id) và chuẩn hóa tên shop trong SQLite cục bộ
     */
    ipcMain.handle('deduplicate-local-shopee-offers', async (event, payload) => {
        try {
            const username = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(username);
            const result = await mergeAndDeduplicateLocalShopeeOffers(db, username);
            deduplicatedShopeeUsers.add(getShopeeDedupeKey(db, username));
            return { success: true, ...result };
        } catch (e) {
            console.error('[deduplicate-local-shopee-offers] Lỗi:', e);
            return { success: false, error: e.message };
        }
    });

    /**
     * Đồng bộ hàng loạt sản phẩm Shopee Affiliate Offer vào bảng SQLite local_shopee_offers của tài khoản
     * Đảm bảo tuyệt đối không sinh bản ghi trùng theo item_id; hỗ trợ đối soát xóa theo phạm vi an toàn (reconcileScope)
     */
    ipcMain.handle('save-local-shopee-offers', async (event, payload) => {
        try {
            const {
                username = getActiveLocalUsername(),
                offers = [],
                sourceUrl = 'https://affiliate.shopee.vn/offer/product_offer',
                reconcile = false,
                activeIds = [],
                activeItemIds = [],
                reconcileScope = 'all',
                reconcileShopId = '',
                activeShopIds = [],
                replaceImages = false
            } = payload || {};
            const shouldReplaceAllImages = replaceImages === true;
            const cleanScope = ['all', 'product_offer', 'commission_xtra', 'shop', 'shops_list'].includes(reconcileScope)
                ? reconcileScope
                : 'all';
            const cleanReconcileShopId = String(reconcileShopId || '').trim();
            const activeIdSet = new Set((Array.isArray(activeIds) ? activeIds : []).map((x) => String(x || '').trim()).filter(Boolean));
            const activeItemIdSet = new Set((Array.isArray(activeItemIds) ? activeItemIds : []).map((x) => String(x || '').trim()).filter(Boolean));
            const activeShopIdSet = new Set((Array.isArray(activeShopIds) ? activeShopIds : []).map((x) => String(x || '').trim()).filter(Boolean));

            const shouldReconcile = reconcile === true && (
                (cleanScope === 'shops_list' && activeShopIdSet.size > 0) ||
                (cleanScope === 'shop' && cleanReconcileShopId.length > 0 && (activeIdSet.size > 0 || activeItemIdSet.size > 0)) ||
                ((cleanScope === 'all' || cleanScope === 'product_offer' || cleanScope === 'commission_xtra') && (activeIdSet.size > 0 || activeItemIdSet.size > 0))
            );
            if ((!Array.isArray(offers) || offers.length === 0) && !shouldReconcile) {
                return { success: true, saved: 0, pruned: 0, totalInDb: 0 };
            }

            const db = getArticlesDatabase(username);
            const now = new Date().toISOString();

            // Bước 1: Chuẩn hóa và gộp trùng ngay trong batch đầu vào theo item_id (ưu tiên bản có shop_id / offer_<shopId>_<itemId>)
            const normalizeIncomingOffer = (raw) => {
                if (!raw || typeof raw !== 'object') return null;
                const itemId = String(raw.item_id || raw.itemId || '').trim();
                const shopId = String(raw.shop_id || raw.shopId || '').trim();
                const productName = String(raw.product_name || raw.productName || raw.name || '').trim();
                const productLink = String(raw.product_link || raw.productLink || '').trim() ||
                    (shopId && itemId ? `https://shopee.vn/product/${shopId}/${itemId}` : '');
                if (!itemId && !productName && !productLink) return null;

                const rawShortLink = String(raw.short_link || raw.shortLink || '').trim();
                const rawOfferLink = String(raw.offer_link || raw.offerLink || '').trim();
                const cleanShortLink = isRealShopeeAffiliateUrl(rawShortLink) ? rawShortLink : '';
                const offerLink = cleanShortLink || (isRealShopeeAffiliateUrl(rawOfferLink) ? rawOfferLink : '');
                const rawId = String(raw._id || raw.id || '').trim();
                const id = (itemId && shopId)
                    ? `offer_${shopId}_${itemId}`
                    : (rawId || (itemId ? `offer_${itemId}` : `offer_h_${crypto.createHash('sha1').update(productLink || productName).digest('hex').slice(0, 20)}`));
                const rawImagesArr = Array.isArray(raw.images) ? raw.images : [];
                const imgUrlStr = String(raw.image_url || raw.imageUrl || '').trim();

                return {
                    id,
                    item_id: itemId,
                    shop_id: shopId,
                    username,
                    product_name: productName || (itemId ? `Sản phẩm Shopee #${itemId}` : ''),
                    shop_name: normalizeShopeeShopName(raw.shop_name || raw.shopName || ''),
                    price: Number(raw.price) || 0,
                    price_min: Number(raw.price_min ?? raw.priceMin ?? raw.price) || 0,
                    price_max: Number(raw.price_max ?? raw.priceMax ?? raw.price) || 0,
                    original_price: Number(raw.original_price ?? raw.originalPrice) || 0,
                    commission_rate: Number(raw.commission_rate ?? raw.commissionRate) || 0,
                    commission_amount: Number(raw.commission_amount ?? raw.commissionAmount) || 0,
                    seller_commission_rate: Number(raw.seller_commission_rate ?? raw.sellerCommissionRate ?? raw.extra_commission_rate) || 0,
                    shopee_commission_rate: Number(raw.shopee_commission_rate ?? raw.shopeeCommissionRate) || 0,
                    extra_commission_rate: Number(raw.extra_commission_rate ?? raw.extraCommissionRate ?? raw.seller_commission_rate) || 0,
                    product_commission_rate: Number(raw.product_commission_rate ?? raw.productCommissionRate ?? raw.shop_commission_rate) || 0,
                    is_exclusive: raw.is_exclusive ? 1 : (Number(raw.exclusive_rate ?? raw.exclusiveRate) > 0 ? 1 : 0),
                    exclusive_rate: Number(raw.exclusive_rate ?? raw.exclusiveRate ?? raw.exclusive_commission_rate) || 0,
                    exclusive_commission_amount: Number(raw.exclusive_commission_amount ?? raw.exclusiveCommissionAmount) || 0,
                    video_url: String(raw.video_url || raw.videoUrl || (Array.isArray(raw.video_urls) && raw.video_urls[0]) || '').trim(),
                    video_urls: JSON.stringify(Array.isArray(raw.video_urls) ? raw.video_urls : (raw.video_url ? [raw.video_url] : [])),
                    sales: Math.max(0, Math.round(Number(raw.sales) || 0)),
                    rating_star: Number(raw.rating_star ?? raw.ratingStar) || 0,
                    image_url: imgUrlStr,
                    images: JSON.stringify(rawImagesArr),
                    attributes: JSON.stringify(Array.isArray(raw.attributes) ? raw.attributes.slice(0, 40) : []),
                    variations: JSON.stringify(Array.isArray(raw.variations) ? raw.variations.slice(0, 10) : []),
                    description: typeof raw.description === 'string' ? raw.description.trim().slice(0, 8000) : '',
                    product_link: productLink,
                    offer_link: offerLink,
                    short_link: cleanShortLink,
                    category_id: String(raw.category_id || raw.categoryId || '').trim(),
                    category_name: String(raw.category_name || raw.categoryName || '').trim(),
                    offer_id: String(raw.offer_id || raw.offerId || '').trim(),
                    offer_type: String(raw.offer_type || raw.offerType || 'product_offer').trim(),
                    period_start_time: Math.max(0, Math.round(Number(raw.period_start_time ?? raw.periodStartTime) || 0)),
                    period_end_time: Math.max(0, Math.round(Number(raw.period_end_time ?? raw.periodEndTime) || 0)),
                    source_url: String(raw.source_url || sourceUrl || '').trim(),
                    synced_at: now,
                    created_at: raw.createdAt || raw.created_at || now,
                    updated_at: now,
                    _replaceImages: shouldReplaceAllImages || raw.replaceImages === true
                };
            };

            const batchMap = new Map();
            if (Array.isArray(offers) && offers.length > 0) {
                for (const raw of offers) {
                    const norm = normalizeIncomingOffer(raw);
                    if (!norm) continue;
                    const groupKey = norm.item_id ? `item:${norm.item_id}` : `id:${norm.id}`;
                    const prev = batchMap.get(groupKey);
                    if (!prev) {
                        batchMap.set(groupKey, norm);
                    } else {
                        const prevScore = rankShopeeOfferRecord(prev);
                        const normScore = rankShopeeOfferRecord(norm);
                        const primary = normScore >= prevScore ? norm : prev;
                        const secondary = normScore >= prevScore ? prev : norm;
                        const merged = mergeTwoShopeeOfferDbRows(primary, secondary, {
                            replaceImages: norm._replaceImages || prev._replaceImages
                        });
                        merged.id = (merged.shop_id && merged.item_id)
                            ? `offer_${merged.shop_id}_${merged.item_id}`
                            : merged.id;
                        merged._replaceImages = norm._replaceImages || prev._replaceImages;
                        batchMap.set(groupKey, merged);
                    }
                }
            }

            const dedupedBatch = Array.from(batchMap.values());

            // Bước 2: Đọc trước toàn bộ bản ghi hiện có khớp theo id HOẶC item_id để gộp thông minh và loại bỏ bản sao cũ
            const existingById = new Map();
            const existingByItemId = new Map();
            if (dedupedBatch.length > 0) {
                const batchIds = Array.from(new Set(dedupedBatch.map((x) => x.id).filter(Boolean)));
                const batchItemIds = Array.from(new Set(dedupedBatch.map((x) => x.item_id).filter(Boolean)));
                const recordExisting = (rows) => {
                    for (const r of rows) {
                        existingById.set(r.id, r);
                        const iid = String(r.item_id || '').trim();
                        if (iid) {
                            const arr = existingByItemId.get(iid);
                            if (arr) {
                                if (!arr.some((x) => x.id === r.id)) arr.push(r);
                            } else {
                                existingByItemId.set(iid, [r]);
                            }
                        }
                    }
                };
                for (let ci = 0; ci < batchIds.length; ci += 200) {
                    const chunk = batchIds.slice(ci, ci + 200);
                    const ph = chunk.map(() => '?').join(',');
                    const rows = await new Promise((resolve) => {
                        db.all(
                            `SELECT * FROM local_shopee_offers WHERE username = ? AND id IN (${ph})`,
                            [username, ...chunk],
                            (err, r) => resolve(!err && Array.isArray(r) ? r : [])
                        );
                    });
                    recordExisting(rows);
                }
                for (let ci = 0; ci < batchItemIds.length; ci += 200) {
                    const chunk = batchItemIds.slice(ci, ci + 200);
                    const ph = chunk.map(() => '?').join(',');
                    const rows = await new Promise((resolve) => {
                        db.all(
                            `SELECT * FROM local_shopee_offers WHERE username = ? AND item_id IN (${ph})`,
                            [username, ...chunk],
                            (err, r) => resolve(!err && Array.isArray(r) ? r : [])
                        );
                    });
                    recordExisting(rows);
                }
            }

            // Bước 3: Hợp nhất bản ghi mới với mọi bản ghi trùng item_id cũ và lập danh sách sibling cần xóa
            const rowsToUpsert = [];
            const siblingIdsToDelete = new Set();
            for (const incoming of dedupedBatch) {
                const matchedMap = new Map();
                if (incoming.id && existingById.has(incoming.id)) {
                    matchedMap.set(incoming.id, existingById.get(incoming.id));
                }
                if (incoming.item_id && existingByItemId.has(incoming.item_id)) {
                    for (const er of existingByItemId.get(incoming.item_id)) {
                        matchedMap.set(er.id, er);
                    }
                }
                const matchedList = Array.from(matchedMap.values());
                let finalRow = incoming;
                if (matchedList.length > 0) {
                    const sortedExisting = [...matchedList].sort((a, b) => rankShopeeOfferRecord(b) - rankShopeeOfferRecord(a));
                    let existingBase = sortedExisting[0];
                    for (let i = 1; i < sortedExisting.length; i++) {
                        existingBase = mergeTwoShopeeOfferDbRows(existingBase, sortedExisting[i]);
                    }
                    finalRow = mergeTwoShopeeOfferDbRows(incoming, existingBase, {
                        replaceImages: incoming._replaceImages === true
                    });
                    finalRow.synced_at = now;
                    finalRow.updated_at = now;
                    finalRow.id = (finalRow.shop_id && finalRow.item_id)
                        ? `offer_${finalRow.shop_id}_${finalRow.item_id}`
                        : (incoming.id || existingBase.id);
                    for (const er of matchedList) {
                        if (er.id !== finalRow.id) {
                            siblingIdsToDelete.add(er.id);
                        }
                    }
                }
                rowsToUpsert.push(finalRow);
            }

            const savedCount = rowsToUpsert.length > 0 ? await new Promise((resolve, reject) => {
                db.serialize(() => {
                    db.run('BEGIN TRANSACTION');
                    if (siblingIdsToDelete.size > 0) {
                        const delDupStmt = db.prepare('DELETE FROM local_shopee_offers WHERE id = ? AND username = ?');
                        for (const dupId of siblingIdsToDelete) {
                            delDupStmt.run(dupId, username);
                        }
                        delDupStmt.finalize();
                    }
                    const stmt = db.prepare(SHOPEE_OFFER_UPSERT_SQL(shouldReplaceAllImages));
                    for (const row of rowsToUpsert) {
                        bindShopeeOfferRow(stmt, row);
                    }
                    stmt.finalize((finErr) => {
                        if (finErr) {
                            db.run('ROLLBACK');
                            return reject(finErr);
                        }
                        db.run('COMMIT', (comErr) => {
                            if (comErr) return reject(comErr);
                            resolve(rowsToUpsert.length);
                        });
                    });
                });
            }) : 0;

            let pruned = 0;
            if (shouldReconcile) {
                const existingRows = await new Promise((resolve) => {
                    db.all(
                        'SELECT id, item_id, shop_id, offer_type, source_url FROM local_shopee_offers WHERE username = ?',
                        [username],
                        (err, rows) => resolve(!err && rows ? rows : [])
                    );
                });
                const staleIds = existingRows
                    .filter((r) => {
                        if (!isSyncedShopeeCatalogUrl(r.source_url)) {
                            // Luôn giữ nguyên sản phẩm do người dùng gắn link thủ công ngoài danh mục Affiliate
                            return false;
                        }
                        const rItemId = String(r.item_id || '').trim();
                        const rShopId = String(r.shop_id || '').trim();
                        const isActiveProduct = activeIdSet.has(r.id) || (rItemId && activeItemIdSet.has(rItemId));
                        if (cleanScope === 'shop') {
                            return rShopId === cleanReconcileShopId && !isActiveProduct;
                        }
                        if (cleanScope === 'shops_list') {
                            return isXtraShopeeOfferRow(r) && rShopId !== '' && !activeShopIdSet.has(rShopId);
                        }
                        if (cleanScope === 'commission_xtra') {
                            return isXtraShopeeOfferRow(r) && !isActiveProduct;
                        }
                        if (cleanScope === 'product_offer') {
                            return /\/offer\/product_offer/i.test(String(r.source_url || '')) && !isXtraShopeeOfferRow(r) && !isActiveProduct;
                        }
                        return !isActiveProduct;
                    })
                    .map((r) => r.id);

                if (staleIds.length > 0) {
                    if (cleanScope === 'shop') {
                        // Đối soát mềm theo từng shop: vắng mặt 1 lần chỉ tăng missed_runs, >= 2 lần ẩn (is_active = 0), >= 4 lần mới xóa cứng
                        await new Promise((resolve, reject) => {
                            db.serialize(() => {
                                db.run('BEGIN TRANSACTION');
                                const markStmt = db.prepare(
                                    `UPDATE local_shopee_offers
                                     SET missed_runs = COALESCE(missed_runs, 0) + 1,
                                         is_active = CASE WHEN COALESCE(missed_runs, 0) + 1 >= 2 THEN 0 ELSE COALESCE(is_active, 1) END,
                                         updated_at = ?
                                     WHERE id = ? AND username = ?`,
                                );
                                for (const sid of staleIds) {
                                    markStmt.run(now, sid, username);
                                }
                                markStmt.finalize((finErr) => {
                                    if (finErr) {
                                        db.run('ROLLBACK');
                                        return reject(finErr);
                                    }
                                    db.run(
                                        `DELETE FROM local_shopee_offers WHERE username = ? AND shop_id = ? AND COALESCE(missed_runs, 0) >= 4`,
                                        [username, cleanReconcileShopId],
                                    );
                                    db.run('COMMIT', (comErr) => (comErr ? reject(comErr) : resolve()));
                                });
                            });
                        });
                        pruned = staleIds.length;
                    } else {
                        await new Promise((resolve, reject) => {
                            db.serialize(() => {
                                db.run('BEGIN TRANSACTION');
                                const delStmt = db.prepare('DELETE FROM local_shopee_offers WHERE id = ? AND username = ?');
                                for (const sid of staleIds) {
                                    delStmt.run(sid, username);
                                }
                                delStmt.finalize((finErr) => {
                                    if (finErr) {
                                        db.run('ROLLBACK');
                                        return reject(finErr);
                                    }
                                    db.run('COMMIT', (comErr) => (comErr ? reject(comErr) : resolve()));
                                });
                            });
                        });
                        pruned = staleIds.length;
                    }
                }
            }

            const totalInDb = await new Promise((resolve) => {
                db.get('SELECT COUNT(*) as cnt FROM local_shopee_offers WHERE username = ? AND COALESCE(is_active, 1) = 1', [username], (err, row) => {
                    resolve(!err && row ? row.cnt : 0);
                });
            });

            return { success: true, saved: savedCount, deduped: siblingIdsToDelete.size, pruned, totalInDb };
        } catch (e) {
            console.error('[save-local-shopee-offers] Lỗi:', e);
            return { success: false, error: e.message };
        }
    });

    /**
     * Lưu bền vững danh sách shop brand_offer (kèm link chi tiết /offer/brand_offer/{id}?trace=...)
     * vào database SQLite riêng của từng user (bảng local_shopee_brand_shops + local_shopee_sync_meta).
     */
    ipcMain.handle('save-local-shopee-brand-shops', async (event, payload) => {
        try {
            const username = (payload && payload.username) || getActiveLocalUsername();
            const shops = Array.isArray(payload && payload.shops) ? payload.shops : [];
            const hasCatalogCompleted = typeof (payload && payload.catalogCompleted) === 'boolean';
            const catalogCompleted = hasCatalogCompleted ? payload.catalogCompleted : false;
            const resetProgress = Boolean(payload && payload.resetProgress);
            const sweepMissing = Boolean(payload && payload.sweepMissing);
            const activeShopIds = Array.isArray(payload && payload.activeShopIds)
                ? payload.activeShopIds.map((x) => String(x || '').trim()).filter(Boolean)
                : [];
            const db = getArticlesDatabase(username);
            const now = new Date().toISOString();

            const normalizeDetailUrl = (raw) => {
                const rawUrl = String((raw && (raw.detailUrl || raw.detail_url)) || '').trim();
                if (rawUrl && /\/offer\/(?:brand_offer|shop_offer)\/\d+/i.test(rawUrl)) {
                    return rawUrl.startsWith('http')
                        ? rawUrl
                        : `https://affiliate.shopee.vn${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
                }
                const idPart = String((raw && (raw.offerId || raw.offer_id || raw.shopId || raw.shop_id || raw.id)) || '').trim();
                if (!/^\d{3,14}$/.test(idPart)) return '';
                const trace = String((raw && raw.trace) || '').trim();
                return `https://affiliate.shopee.vn/offer/brand_offer/${idPart}${trace ? `?trace=${encodeURIComponent(trace)}` : ''}`;
            };

            const dedup = new Map();
            for (const s of shops) {
                if (!s || typeof s !== 'object') continue;
                const detailUrl = normalizeDetailUrl(s);
                const m = detailUrl.match(/\/offer\/(?:brand_offer|shop_offer)\/(\d+)/i);
                const offerId = String(s.offerId || s.offer_id || (m ? m[1] : '') || '').trim();
                const shopId = String(s.shopId || s.shop_id || '').trim();
                const id = String(offerId || (m ? m[1] : '') || shopId || s.id || '').trim();
                if (!id) continue;
                let trace = String(s.trace || '').trim();
                if (!trace && detailUrl) {
                    try {
                        trace = new URL(detailUrl).searchParams.get('trace') || '';
                    } catch (_) {}
                }
                const name = String(s.name || s.shop_name || `Shop ${id}`).trim();
                const rate = Number(s.rate ?? s.commission_rate ?? 0) || 0;
                const sellerRate = Number(s.sellerRate ?? s.seller_commission_rate ?? rate) || 0;
                const categoryName = String(s.categoryName || s.category_name || '').trim();
                const syncStatus = ['pending', 'completed', 'error'].includes(String(s.syncStatus || s.sync_status || ''))
                    ? String(s.syncStatus || s.sync_status)
                    : '';
                const prev = dedup.get(id);
                if (!prev) {
                    dedup.set(id, {
                        id,
                        shop_id: shopId || id,
                        offer_id: offerId || id,
                        name,
                        commission_rate: rate,
                        seller_commission_rate: sellerRate,
                        category_name: categoryName,
                        trace,
                        detail_url: detailUrl,
                        sync_status: syncStatus,
                        last_product_count: Number(s.lastProductCount ?? s.last_product_count ?? 0) || 0,
                    });
                } else {
                    const bestUrl = detailUrl.includes('trace=')
                        ? detailUrl
                        : (prev.detail_url.includes('trace=') ? prev.detail_url : (detailUrl || prev.detail_url));
                    const bestName = (name && !/^Shop \d+$/.test(name)) ? name : prev.name;
                    dedup.set(id, {
                        ...prev,
                        shop_id: shopId || prev.shop_id,
                        offer_id: offerId || prev.offer_id,
                        name: bestName,
                        commission_rate: Math.max(rate, prev.commission_rate),
                        seller_commission_rate: Math.max(sellerRate, prev.seller_commission_rate),
                        category_name: categoryName || prev.category_name,
                        trace: trace || prev.trace,
                        detail_url: bestUrl,
                        sync_status: syncStatus || prev.sync_status,
                        last_product_count: Math.max(Number(s.lastProductCount ?? s.last_product_count ?? 0) || 0, prev.last_product_count),
                    });
                }
            }

            const rows = Array.from(dedup.values());
            await new Promise((resolve, reject) => {
                db.serialize(() => {
                    db.run('BEGIN TRANSACTION');
                    if (resetProgress) {
                        db.run(
                            `UPDATE local_shopee_brand_shops SET sync_status = 'pending', last_error = '', updated_at = ? WHERE username = ?`,
                            [now, username],
                        );
                    }
                    if (rows.length > 0) {
                        const stmt = db.prepare(`
                            INSERT INTO local_shopee_brand_shops (
                                id, shop_id, offer_id, username, name,
                                commission_rate, seller_commission_rate, category_name,
                                trace, detail_url, sync_status, last_product_count,
                                last_error, last_synced_at, created_at, updated_at
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)
                            ON CONFLICT(id) DO UPDATE SET
                                shop_id = CASE WHEN excluded.shop_id != '' THEN excluded.shop_id ELSE local_shopee_brand_shops.shop_id END,
                                offer_id = CASE WHEN excluded.offer_id != '' THEN excluded.offer_id ELSE local_shopee_brand_shops.offer_id END,
                                username = excluded.username,
                                name = CASE
                                    WHEN excluded.name != '' AND excluded.name NOT GLOB 'Shop [0-9]*' THEN excluded.name
                                    WHEN COALESCE(local_shopee_brand_shops.name, '') = '' THEN excluded.name
                                    ELSE local_shopee_brand_shops.name
                                END,
                                commission_rate = CASE WHEN excluded.commission_rate > local_shopee_brand_shops.commission_rate THEN excluded.commission_rate ELSE local_shopee_brand_shops.commission_rate END,
                                seller_commission_rate = CASE WHEN excluded.seller_commission_rate > local_shopee_brand_shops.seller_commission_rate THEN excluded.seller_commission_rate ELSE local_shopee_brand_shops.seller_commission_rate END,
                                category_name = CASE WHEN excluded.category_name != '' THEN excluded.category_name ELSE local_shopee_brand_shops.category_name END,
                                trace = CASE WHEN excluded.trace != '' THEN excluded.trace ELSE local_shopee_brand_shops.trace END,
                                detail_url = CASE
                                    WHEN excluded.detail_url LIKE '%trace=%' THEN excluded.detail_url
                                    WHEN local_shopee_brand_shops.detail_url LIKE '%trace=%' THEN local_shopee_brand_shops.detail_url
                                    WHEN excluded.detail_url != '' THEN excluded.detail_url
                                    ELSE local_shopee_brand_shops.detail_url
                                END,
                                sync_status = CASE
                                    WHEN excluded.sync_status = 'completed' THEN 'completed'
                                    WHEN local_shopee_brand_shops.sync_status = 'completed' THEN 'completed'
                                    WHEN excluded.sync_status != '' THEN excluded.sync_status
                                    ELSE local_shopee_brand_shops.sync_status
                                END,
                                last_product_count = CASE WHEN excluded.last_product_count > 0 THEN excluded.last_product_count ELSE local_shopee_brand_shops.last_product_count END,
                                last_seen_at = excluded.updated_at,
                                missed_runs = 0,
                                is_active = 1,
                                updated_at = excluded.updated_at
                        `);
                        for (const r of rows) {
                            stmt.run(
                                r.id,
                                r.shop_id,
                                r.offer_id,
                                username,
                                r.name,
                                r.commission_rate,
                                r.seller_commission_rate,
                                r.category_name,
                                r.trace,
                                r.detail_url,
                                r.sync_status || 'pending',
                                r.last_product_count,
                                r.sync_status === 'completed' ? now : '',
                                now,
                                now,
                            );
                        }
                        stmt.finalize();
                    }
                    if (sweepMissing && activeShopIds.length >= 50) {
                        const uniqActive = Array.from(new Set(activeShopIds));
                        const placeholders = uniqActive.map(() => '?').join(',');
                        db.run(
                            `UPDATE local_shopee_brand_shops
                             SET missed_runs = COALESCE(missed_runs, 0) + 1,
                                 is_active = CASE WHEN COALESCE(missed_runs, 0) + 1 >= 3 THEN 0 ELSE COALESCE(is_active, 1) END,
                                 updated_at = ?
                             WHERE username = ?
                               AND id NOT IN (${placeholders})
                               AND COALESCE(shop_id, '') NOT IN (${placeholders})`,
                            [now, username, ...uniqActive, ...uniqActive],
                        );
                    }
                    if (hasCatalogCompleted) {
                        db.run(
                            `INSERT INTO local_shopee_sync_meta (key, username, value, updated_at)
                             VALUES (?, ?, ?, ?)
                             ON CONFLICT(key) DO UPDATE SET username = excluded.username, value = excluded.value, updated_at = excluded.updated_at`,
                            [`brand_catalog_completed::${sanitizeUsername(username)}`, username, catalogCompleted ? '1' : '0', now],
                        );
                    }
                    db.run('COMMIT', (err) => {
                        if (err) {
                            db.run('ROLLBACK', () => reject(err));
                        } else {
                            resolve();
                        }
                    });
                });
            });

            const totalInDb = await new Promise((resolve) => {
                db.get('SELECT COUNT(*) as cnt FROM local_shopee_brand_shops WHERE username = ?', [username], (err, row) => {
                    resolve(!err && row ? row.cnt : 0);
                });
            });
            return { success: true, saved: rows.length, totalInDb };
        } catch (e) {
            console.error('[save-local-shopee-brand-shops] Lỗi:', e);
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('list-local-shopee-brand-shops', async (event, payload) => {
        try {
            const username = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(username);
            const rows = await new Promise((resolve) => {
                db.all(
                    `SELECT id, shop_id, offer_id, name, commission_rate, seller_commission_rate,
                            category_name, trace, detail_url, sync_status, last_product_count,
                            last_error, last_synced_at, last_seen_at, missed_runs, is_active, updated_at
                     FROM local_shopee_brand_shops
                     WHERE username = ?
                     ORDER BY COALESCE(is_active, 1) DESC,
                              CASE WHEN sync_status = 'completed' THEN 1 ELSE 0 END ASC,
                              CASE WHEN COALESCE(last_synced_at, '') = '' THEN 0 ELSE 1 END ASC,
                              last_synced_at ASC,
                              id ASC`,
                    [username],
                    (err, resultRows) => resolve(!err && Array.isArray(resultRows) ? resultRows : []),
                );
            });
            const metaRow = await new Promise((resolve) => {
                db.get(
                    `SELECT value, updated_at FROM local_shopee_sync_meta WHERE key = ?`,
                    [`brand_catalog_completed::${sanitizeUsername(username)}`],
                    (err, row) => resolve(!err && row ? row : null),
                );
            });
            const shops = rows.map((r) => ({
                id: r.id,
                shopId: r.shop_id || r.id,
                offerId: r.offer_id || r.id,
                name: r.name || `Shop ${r.id}`,
                rate: Number(r.commission_rate) || 0,
                sellerRate: Number(r.seller_commission_rate) || 0,
                categoryName: r.category_name || '',
                trace: r.trace || '',
                detailUrl: r.detail_url || '',
                syncStatus: r.sync_status || 'pending',
                lastProductCount: Number(r.last_product_count) || 0,
                lastError: r.last_error || '',
                lastSyncedAt: r.last_synced_at || '',
                lastSeenAt: r.last_seen_at || '',
                missedRuns: Number(r.missed_runs) || 0,
                isActive: r.is_active === 0 ? false : true,
            }));
            const completedShopIds = shops.filter((s) => s.syncStatus === 'completed' && s.isActive !== false).map((s) => s.id);
            return {
                success: true,
                shops,
                catalogCompleted: Boolean(metaRow && metaRow.value === '1'),
                catalogUpdatedAt: metaRow ? metaRow.updated_at : '',
                completedShopIds,
                totalInDb: shops.length,
            };
        } catch (e) {
            console.error('[list-local-shopee-brand-shops] Lỗi:', e);
            return { success: false, shops: [], completedShopIds: [], catalogCompleted: false, totalInDb: 0, error: e.message };
        }
    });

    ipcMain.handle('mark-local-shopee-brand-shop-status', async (event, payload) => {
        try {
            const username = (payload && payload.username) || getActiveLocalUsername();
            const shopId = String((payload && (payload.shopId || payload.id)) || '').trim();
            if (!shopId) return { success: false, error: 'Thiếu shopId' };
            const syncStatus = ['pending', 'completed', 'error'].includes(String(payload && payload.syncStatus))
                ? String(payload.syncStatus)
                : 'completed';
            const productCount = Math.max(0, Number(payload && payload.productCount) || 0);
            const lastError = String((payload && payload.error) || '').trim().slice(0, 500);
            const db = getArticlesDatabase(username);
            const now = new Date().toISOString();
            await new Promise((resolve, reject) => {
                db.run(
                    `UPDATE local_shopee_brand_shops
                     SET sync_status = ?,
                         last_product_count = CASE WHEN ? > 0 THEN ? ELSE last_product_count END,
                         last_error = ?,
                         last_synced_at = ?,
                         last_seen_at = CASE WHEN ? = 'completed' THEN ? ELSE last_seen_at END,
                         missed_runs = CASE WHEN ? = 'completed' THEN 0 ELSE missed_runs END,
                         is_active = CASE WHEN ? = 'completed' THEN 1 ELSE is_active END,
                         updated_at = ?
                     WHERE id = ? AND username = ?`,
                    [syncStatus, productCount, productCount, lastError, now, syncStatus, now, syncStatus, syncStatus, now, shopId, username],
                    (err) => (err ? reject(err) : resolve()),
                );
            });
            return { success: true };
        } catch (e) {
            console.error('[mark-local-shopee-brand-shop-status] Lỗi:', e);
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('clear-local-shopee-brand-shops-progress', async (event, payload) => {
        try {
            const username = (payload && payload.username) || getActiveLocalUsername();
            const clearCatalog = Boolean(payload && payload.clearCatalog);
            const db = getArticlesDatabase(username);
            const now = new Date().toISOString();
            await new Promise((resolve, reject) => {
                db.serialize(() => {
                    db.run('BEGIN TRANSACTION');
                    if (clearCatalog) {
                        db.run(`DELETE FROM local_shopee_brand_shops WHERE username = ?`, [username]);
                    } else {
                        db.run(
                            `UPDATE local_shopee_brand_shops SET sync_status = 'pending', last_error = '', updated_at = ? WHERE username = ?`,
                            [now, username],
                        );
                    }
                    db.run(
                        `INSERT INTO local_shopee_sync_meta (key, username, value, updated_at)
                         VALUES (?, ?, '0', ?)
                         ON CONFLICT(key) DO UPDATE SET username = excluded.username, value = '0', updated_at = excluded.updated_at`,
                        [`brand_catalog_completed::${sanitizeUsername(username)}`, username, now],
                    );
                    db.run('COMMIT', (err) => {
                        if (err) {
                            db.run('ROLLBACK', () => reject(err));
                        } else {
                            resolve();
                        }
                    });
                });
            });
            return { success: true };
        } catch (e) {
            console.error('[clear-local-shopee-brand-shops-progress] Lỗi:', e);
            return { success: false, error: e.message };
        }
    });

    /**
     * Lấy danh sách danh mục đang có sản phẩm trong kho Shopee Offer cục bộ (gộp theo category_id, ưu tiên category_name)
     */
    ipcMain.handle('list-local-shopee-offer-categories', async (event, payload) => {
        try {
            const username = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(username);
            await ensureShopeeOffersDeduplicated(db, username);
            const rows = await new Promise((resolve) => {
                db.all(
                    `SELECT category_id, category_name, COUNT(*) as cnt
                     FROM local_shopee_offers
                     WHERE username = ? AND (TRIM(COALESCE(category_id, '')) != '' OR TRIM(COALESCE(category_name, '')) != '')
                     GROUP BY category_id, category_name`,
                    [username],
                    (err, resultRows) => resolve(!err && Array.isArray(resultRows) ? resultRows : []),
                );
            });
            const groups = new Map();
            for (const r of rows) {
                const cid = String(r.category_id || '').trim();
                const cname = String(r.category_name || '').trim();
                const key = cid || cname;
                if (!key) continue;
                const cur = groups.get(key);
                const cnt = Number(r.cnt) || 0;
                if (cur) {
                    cur.count += cnt;
                    if (!cur.name && cname) cur.name = cname;
                } else {
                    groups.set(key, { id: cid, name: cname, count: cnt });
                }
            }
            const data = [...groups.values()]
                .map((g) => ({ id: g.id, name: g.name || g.id, count: g.count }))
                .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));
            return { success: true, data };
        } catch (e) {
            console.error('[list-local-shopee-offer-categories] Lỗi:', e);
            return { success: false, error: e?.message || '', data: [] };
        }
    });

    /**
     * Đếm số sản phẩm chưa có danh mục trong kho Shopee Offer cục bộ
     */
        /**
     * Lấy danh sách thương hiệu / Shop trong kho Shopee Offer cục bộ
     */
    ipcMain.handle('list-local-shopee-offer-shops', async (event, payload) => {
        try {
            const username = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(username);
            await ensureShopeeOffersDeduplicated(db, username);
            const [rows, brandRows] = await Promise.all([
                new Promise((resolve) => {
                    db.all(
                        "SELECT shop_id, shop_name, COUNT(*) as cnt FROM local_shopee_offers WHERE username = ? AND is_active = 1 AND TRIM(COALESCE(shop_name, '')) != '' GROUP BY shop_id, shop_name",
                        [username],
                        (err, resultRows) => resolve(!err && Array.isArray(resultRows) ? resultRows : []),
                    );
                }),
                new Promise((resolve) => {
                    db.all(
                        "SELECT id, shop_id, name FROM local_shopee_brand_shops WHERE username = ? AND COALESCE(is_active, 1) = 1 AND TRIM(COALESCE(name, '')) != ''",
                        [username],
                        (err, resultRows) => resolve(!err && Array.isArray(resultRows) ? resultRows : []),
                    );
                }),
            ]);
            const shopGroups = new Map();
            const shopIdToKey = new Map();
            const ensureGroup = (key) => {
                let g = shopGroups.get(key);
                if (!g) {
                    g = {
                        nameCounts: new Map(),
                        shopIdCounts: new Map(),
                        totalCount: 0,
                    };
                    shopGroups.set(key, g);
                }
                return g;
            };
            for (const r of rows) {
                const displayName = normalizeShopeeShopName(r.shop_name);
                const sid = String(r.shop_id || '').trim();
                const nameKey = displayName.toLowerCase();
                if (!nameKey && !sid) continue;
                const existingKey = (sid && shopIdToKey.get(sid)) || nameKey;
                const key = existingKey || `sid:${sid}`;
                const cnt = Number(r.cnt) || 0;
                const g = ensureGroup(key);
                if (displayName) {
                    g.nameCounts.set(displayName, (g.nameCounts.get(displayName) || 0) + cnt);
                }
                if (sid) {
                    g.shopIdCounts.set(sid, (g.shopIdCounts.get(sid) || 0) + cnt);
                    if (!shopIdToKey.has(sid)) shopIdToKey.set(sid, key);
                }
                g.totalCount += cnt;
            }
            for (const b of brandRows) {
                const displayName = normalizeShopeeShopName(b.name);
                const sid = String(b.shop_id || b.id || '').trim();
                const nameKey = displayName.toLowerCase();
                if (!nameKey && !sid) continue;
                const existingKey = (sid && shopIdToKey.get(sid)) || (nameKey && shopGroups.has(nameKey) ? nameKey : '');
                if (existingKey) {
                    const g = shopGroups.get(existingKey);
                    if (g) {
                        if (sid && !g.shopIdCounts.has(sid)) {
                            g.shopIdCounts.set(sid, 1);
                            shopIdToKey.set(sid, existingKey);
                        }
                        if (displayName && g.nameCounts.size === 0) {
                            g.nameCounts.set(displayName, 1);
                        }
                    }
                    continue;
                }
                const key = nameKey || `sid:${sid}`;
                const g = ensureGroup(key);
                if (displayName) {
                    g.nameCounts.set(displayName, (g.nameCounts.get(displayName) || 0) + 1);
                }
                if (sid) {
                    g.shopIdCounts.set(sid, (g.shopIdCounts.get(sid) || 0) + 1);
                    shopIdToKey.set(sid, key);
                }
            }
            const data = [...shopGroups.values()]
                .map((g) => {
                    const bestName = g.nameCounts.size > 0
                        ? [...g.nameCounts.entries()].sort((a, b) => {
                              if (b[1] !== a[1]) return b[1] - a[1];
                              const aUpper = (a[0].match(/[A-ZÀ-Ỹ]/g) || []).length;
                              const bUpper = (b[0].match(/[A-ZÀ-Ỹ]/g) || []).length;
                              return bUpper - aUpper || a[0].localeCompare(b[0], 'vi');
                          })[0][0]
                        : '';
                    const bestShopId = g.shopIdCounts.size > 0
                        ? [...g.shopIdCounts.entries()].sort((a, b) => b[1] - a[1])[0][0]
                        : '';
                    return {
                        id: bestShopId,
                        name: bestName || `Shop ${bestShopId}`,
                        count: g.totalCount,
                    };
                })
                .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));
            return { success: true, data };
        } catch (e) {
            console.error('[list-local-shopee-offer-shops] Lỗi:', e);
            return { success: false, error: e?.message || '', data: [] };
        }
    });

ipcMain.handle('count-local-shopee-offer-uncategorized', async (event, payload) => {
        try {
            const username = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(username);
            const total = await new Promise((resolve) => {
                db.get(
                    "SELECT COUNT(*) as cnt FROM local_shopee_offers WHERE username = ? AND TRIM(COALESCE(category_id, '')) = '' AND TRIM(COALESCE(category_name, '')) = ''",
                    [username],
                    (err, row) => resolve(!err && row ? Number(row.cnt) || 0 : 0),
                );
            });
            return { success: true, data: total };
        } catch (e) {
            return { success: false, error: e?.message || '', data: 0 };
        }
    });

    /**
     * Đọc danh sách sản phẩm Shopee Affiliate Offer từ SQLite cục bộ của tài khoản
     */
    ipcMain.handle('list-local-shopee-offers', async (event, payload) => {
        try {
            const {
                username = getActiveLocalUsername(),
                keyword = '',
                categoryId = '',
                categoryName = '',
                shopName = '',
                shopId = '',
                uncategorized = false,
                includeInactive = false,
                hideExpired = false,
                sortBy = 'updatedAt',
                afterId = '',
                includeTotal = false,
                updatedSince = '',
                updatedAfter = '',
                updatedAfterId = '',
                page = {}
            } = payload || {};
            const pageNumber = Math.max(0, parseInt(page.pageNumber, 10) || 0);
            const size = Math.min(500, Math.max(1, parseInt(page.size, 10) || 50));
            const trimmedAfterId = String(afterId || '').trim();
            const trimmedUpdatedSince = String(updatedSince || '').trim();
            const trimmedUpdatedAfter = String(updatedAfter || '').trim();
            const trimmedUpdatedAfterId = String(updatedAfterId || '').trim();
            const db = getArticlesDatabase(username);
            await ensureShopeeOffersDeduplicated(db, username);

            const orderMap = {
                commission_rate: 'commission_rate DESC, sales DESC',
                commission_amount: 'commission_amount DESC, sales DESC',
                sales: 'sales DESC, commission_rate DESC',
                price_asc: 'price ASC',
                price_desc: 'price DESC',
                updatedAt: 'updated_at DESC',
                updated_asc: 'updated_at ASC, id ASC',
                id_asc: 'id ASC'
            };
            const orderClause = orderMap[sortBy] || 'updated_at DESC';

            const normalizeOfferSearchText = (val) =>
                String(val ?? '')
                    .replace(/\u00a0/g, ' ')
                    .replace(/\s+/g, ' ')
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .replace(/đ/g, 'd')
                    .replace(/Đ/g, 'D')
                    .toLowerCase()
                    .trim();

            const kwTokens = String(keyword || '').trim()
                ? normalizeOfferSearchText(keyword).split(/\s+/).filter(Boolean)
                : [];
            const trimmedShopName = String(shopName || '').trim();
            const normShopName = trimmedShopName ? normalizeOfferSearchText(trimmedShopName) : '';
            const trimmedShopId = String(shopId || '').trim();

            const whereParts = ['username = ?'];
            const params = [username];
            if (!includeInactive) {
                whereParts.push('is_active = 1');
            }
            if (hideExpired) {
                whereParts.push('(COALESCE(period_end_time, 0) <= 0 OR (CASE WHEN period_end_time > 1000000000000 THEN period_end_time ELSE period_end_time * 1000 END) >= ?)');
                params.push(Date.now());
            }
            if (!normShopName && trimmedShopId) {
                whereParts.push('shop_id = ?');
                params.push(trimmedShopId);
            }
            const trimmedCategoryId = String(categoryId || '').trim();
            const trimmedCategoryName = String(categoryName || '').trim();
            if (trimmedCategoryId || trimmedCategoryName) {
                const categoryParts = [];
                if (trimmedCategoryId) {
                    categoryParts.push('category_id = ?');
                    params.push(trimmedCategoryId);
                }
                if (trimmedCategoryName) {
                    categoryParts.push('category_name = ?');
                    params.push(trimmedCategoryName);
                }
                whereParts.push('(' + categoryParts.join(' OR ') + ')');
            } else if (uncategorized === true) {
                whereParts.push("TRIM(COALESCE(category_id, '')) = '' AND TRIM(COALESCE(category_name, '')) = ''");
            }
            const whereSql = whereParts.join(' AND ');

            let totalDocs = 0;
            let rows = [];

            if (kwTokens.length === 0 && normShopName) {
                // Chỉ lọc theo shop: tìm nhanh shop_name thực tế trong SQL rồi phân trang LIMIT/OFFSET (không kéo toàn bộ SELECT * về JS)
                const distinctShopRows = await new Promise((resolve) => {
                    db.all(
                        `SELECT DISTINCT shop_name FROM local_shopee_offers WHERE ${whereSql} AND shop_name != ''`,
                        params,
                        (err, resultRows) => resolve(!err && Array.isArray(resultRows) ? resultRows : []),
                    );
                });
                const matchedNames = distinctShopRows
                    .map((r) => String(r.shop_name || ''))
                    .filter((sn) => sn && normalizeOfferSearchText(sn) === normShopName);
                const shopOrParts = [];
                const shopParams = [...params];
                if (matchedNames.length > 0) {
                    shopOrParts.push(`shop_name IN (${matchedNames.map(() => '?').join(',')})`);
                    shopParams.push(...matchedNames);
                }
                if (trimmedShopId) {
                    shopOrParts.push('shop_id = ?');
                    shopParams.push(trimmedShopId);
                }
                if (shopOrParts.length === 0) {
                    totalDocs = 0;
                    rows = [];
                } else {
                    const shopWhereSql = `${whereSql} AND (${shopOrParts.join(' OR ')})`;
                    totalDocs = await new Promise((resolve) => {
                        db.get(`SELECT COUNT(*) as cnt FROM local_shopee_offers WHERE ${shopWhereSql}`, shopParams, (err, row) => {
                            resolve(!err && row ? row.cnt : 0);
                        });
                    });
                    rows = await new Promise((resolve, reject) => {
                        db.all(
                            `SELECT * FROM local_shopee_offers WHERE ${shopWhereSql} ORDER BY ${orderClause} LIMIT ? OFFSET ?`,
                            [...shopParams, size, pageNumber * size],
                            (err, resultRows) => (err ? reject(err) : resolve(resultRows || [])),
                        );
                    });
                }
            } else if (kwTokens.length > 0) {
                // Tìm từ khóa tiếng Việt không dấu theo 2 pha: chỉ quét cột nhẹ để lọc, sau đó mới SELECT * đúng 50 dòng của trang hiện tại
                const lightRows = await new Promise((resolve, reject) => {
                    db.all(
                        `SELECT id, product_name, shop_name, category_name, item_id, shop_id, product_link FROM local_shopee_offers WHERE ${whereSql} ORDER BY ${orderClause}`,
                        params,
                        (err, resultRows) => (err ? reject(err) : resolve(resultRows || []))
                    );
                });
                const filteredIds = [];
                for (const r of lightRows) {
                    if (normShopName || trimmedShopId) {
                        const rowShopNorm = normalizeOfferSearchText(r.shop_name || '');
                        const rowShopId = String(r.shop_id || '').trim();
                        const matchShop =
                            (normShopName && rowShopNorm === normShopName) ||
                            (trimmedShopId && rowShopId === trimmedShopId);
                        if (!matchShop) continue;
                    }
                    const haystack = normalizeOfferSearchText(
                        `${r.product_name || ''} ${r.shop_name || ''} ${r.category_name || ''} ${r.item_id || ''} ${r.shop_id || ''} ${r.product_link || ''}`
                    );
                    if (!kwTokens.every((t) => haystack.includes(t))) continue;
                    filteredIds.push(r.id);
                }
                totalDocs = filteredIds.length;
                const pageIds = filteredIds.slice(pageNumber * size, pageNumber * size + size);
                if (pageIds.length > 0) {
                    const placeholders = pageIds.map(() => '?').join(',');
                    const fullRows = await new Promise((resolve, reject) => {
                        db.all(
                            `SELECT * FROM local_shopee_offers WHERE id IN (${placeholders})`,
                            pageIds,
                            (err, resultRows) => (err ? reject(err) : resolve(resultRows || [])),
                        );
                    });
                    const byId = new Map(fullRows.map((r) => [r.id, r]));
                    rows = pageIds.map((id) => byId.get(id)).filter(Boolean);
                } else {
                    rows = [];
                }
            } else {
                const isIdAsc = sortBy === 'id_asc';
                const isUpdatedAsc = sortBy === 'updated_asc';
                const useCursor = isIdAsc && Boolean(trimmedAfterId);
                if (!useCursor || includeTotal === true || isUpdatedAsc) {
                    totalDocs = await new Promise((resolve) => {
                        db.get(`SELECT COUNT(*) as cnt FROM local_shopee_offers WHERE ${whereSql}`, params, (err, row) => {
                            resolve(!err && row ? row.cnt : 0);
                        });
                    });
                }

                rows = await new Promise((resolve, reject) => {
                    if (isUpdatedAsc) {
                        const updWhereParts = [...whereParts];
                        const updParams = [...params];
                        if (trimmedUpdatedAfter) {
                            if (trimmedUpdatedAfterId) {
                                updWhereParts.push('(updated_at > ? OR (updated_at = ? AND id > ?))');
                                updParams.push(trimmedUpdatedAfter, trimmedUpdatedAfter, trimmedUpdatedAfterId);
                            } else {
                                updWhereParts.push('updated_at > ?');
                                updParams.push(trimmedUpdatedAfter);
                            }
                        } else if (trimmedUpdatedSince) {
                            updWhereParts.push('updated_at >= ?');
                            updParams.push(trimmedUpdatedSince);
                        }
                        db.all(
                            `SELECT * FROM local_shopee_offers WHERE ${updWhereParts.join(' AND ')} ORDER BY updated_at ASC, id ASC LIMIT ?`,
                            [...updParams, size],
                            (err, resultRows) => (err ? reject(err) : resolve(resultRows || []))
                        );
                    } else if (isIdAsc) {
                        // Dung toan tu + de SQLite duyet truc tiep chi muc khoa chinh id thay vi quet temp B-tree 170k+ dong
                        const idWhereParts = whereParts.map((part) => {
                            if (part === 'username = ?') return '+username = ?';
                            if (part === 'is_active = 1') return '+is_active = 1';
                            return part;
                        });
                        const idParams = [...params];
                        if (useCursor) {
                            idWhereParts.push('id > ?');
                            idParams.push(trimmedAfterId);
                        }
                        const idOffset = useCursor ? 0 : pageNumber * size;
                        db.all(
                            `SELECT * FROM local_shopee_offers WHERE ${idWhereParts.join(' AND ')} ORDER BY id ASC LIMIT ? OFFSET ?`,
                            [...idParams, size, idOffset],
                            (err, resultRows) => (err ? reject(err) : resolve(resultRows || []))
                        );
                    } else {
                        db.all(
                            `SELECT * FROM local_shopee_offers WHERE ${whereSql} ORDER BY ${orderClause} LIMIT ? OFFSET ?`,
                            [...params, size, pageNumber * size],
                            (err, resultRows) => (err ? reject(err) : resolve(resultRows || []))
                        );
                    }
                });
            }

            const docs = rows.map(formatLocalShopeeOfferRow);

            return {
                success: true,
                data: {
                    docs,
                    totalDocs,
                    totalInDb: totalDocs,
                    page: pageNumber,
                    size
                }
            };
        } catch (e) {
            console.error('[list-local-shopee-offers] Lỗi:', e);
            return { success: false, error: e.message, data: { docs: [], totalDocs: 0, page: 0, size: 50 } };
        }
    });

    /**
     * Đọc đầy đủ 1 sản phẩm Shopee Offer từ SQLite cục bộ theo id hoặc itemId (kèm toàn bộ images/attributes/variations/description)
     */
    ipcMain.handle('get-local-shopee-offer', async (event, payload) => {
        try {
            const {
                username = getActiveLocalUsername(),
                id = '',
                itemId = '',
                shopId = '',
            } = payload || {};
            const db = getArticlesDatabase(username);
            const cleanId = String(id || '').trim() || (shopId && itemId ? `offer_${shopId}_${itemId}` : '');
            const cleanItemId = String(itemId || '').trim();

            let row = null;
            if (cleanId) {
                row = await new Promise((resolve) => {
                    db.get(
                        'SELECT * FROM local_shopee_offers WHERE id = ? AND username = ? LIMIT 1',
                        [cleanId, username],
                        (err, r) => resolve(!err && r ? r : null)
                    );
                });
            }
            if (!row && cleanItemId) {
                row = await new Promise((resolve) => {
                    db.get(
                        'SELECT * FROM local_shopee_offers WHERE item_id = ? AND username = ? ORDER BY updated_at DESC LIMIT 1',
                        [cleanItemId, username],
                        (err, r) => resolve(!err && r ? r : null)
                    );
                });
            }
            if (!row) {
                return { success: true, data: null };
            }
            return { success: true, data: formatLocalShopeeOfferRow(row) };
        } catch (e) {
            return { success: false, error: e.message, data: null };
        }
    });

    /**
     * Xóa 1 sản phẩm Shopee Offer khỏi SQLite cục bộ theo id / item_id
     */
    ipcMain.handle('delete-local-shopee-offer', async (event, payload) => {
        try {
            const {
                username = getActiveLocalUsername(),
                id = '',
                itemId = '',
                item_id = '',
                shopId = '',
                shop_id = '',
            } = payload || {};
            const cleanId = String(id || '').trim();
            const cleanItemId = String(itemId || item_id || '').trim();
            const cleanShopId = String(shopId || shop_id || '').trim();
            if (!cleanId && !cleanItemId) {
                return { success: false, error: 'Thiếu mã sản phẩm cần xóa.' };
            }

            const db = getArticlesDatabase(username);
            const whereClauses = [];
            const params = [username];
            if (cleanId) {
                whereClauses.push('id = ?');
                params.push(cleanId);
            }
            if (cleanItemId) {
                if (cleanShopId) {
                    whereClauses.push("(item_id = ? AND (shop_id = '' OR shop_id IS NULL OR shop_id = ?))");
                    params.push(cleanItemId, cleanShopId);
                } else {
                    whereClauses.push('item_id = ?');
                    params.push(cleanItemId);
                }
            }

            const deleted = await new Promise((resolve, reject) => {
                db.run(
                    `DELETE FROM local_shopee_offers WHERE username = ? AND (${whereClauses.join(' OR ')})`,
                    params,
                    function (err) {
                        if (err) reject(err);
                        else resolve(this && typeof this.changes === 'number' ? this.changes : 0);
                    }
                );
            });

            const totalInDb = await new Promise((resolve) => {
                db.get(
                    'SELECT COUNT(*) as total FROM local_shopee_offers WHERE username = ?',
                    [username],
                    (err, r) => resolve(!err && r ? (r.total || 0) : 0)
                );
            });

            return { success: true, deleted, totalInDb };
        } catch (e) {
            console.error('[delete-local-shopee-offer] Lỗi:', e);
            return { success: false, error: e?.message || 'Không thể xóa sản phẩm Shopee.' };
        }
    });

    /**
     * Lấy hàng loạt dữ liệu chi tiết cục bộ (images/attributes/variations/description) theo danh sách id/itemIds để gộp vào kết quả từ Server
     */
    ipcMain.handle('get-local-shopee-offers-by-ids', async (event, payload) => {
        try {
            const {
                username = getActiveLocalUsername(),
                ids = [],
                itemIds = [],
            } = payload || {};
            const cleanIds = Array.isArray(ids) ? Array.from(new Set(ids.map((x) => String(x || '').trim()).filter(Boolean))) : [];
            const cleanItemIds = Array.isArray(itemIds) ? Array.from(new Set(itemIds.map((x) => String(x || '').trim()).filter(Boolean))) : [];
            if (cleanIds.length === 0 && cleanItemIds.length === 0) {
                return { success: true, data: [] };
            }

            const db = getArticlesDatabase(username);
            const resultMap = new Map();

            for (let i = 0; i < cleanIds.length; i += 200) {
                const chunk = cleanIds.slice(i, i + 200);
                const placeholders = chunk.map(() => '?').join(',');
                const rows = await new Promise((resolve) => {
                    db.all(
                        `SELECT * FROM local_shopee_offers WHERE username = ? AND id IN (${placeholders})`,
                        [username, ...chunk],
                        (err, r) => resolve(!err && Array.isArray(r) ? r : [])
                    );
                });
                for (const r of rows) resultMap.set(r.id, formatLocalShopeeOfferRow(r));
            }

            for (let i = 0; i < cleanItemIds.length; i += 200) {
                const chunk = cleanItemIds.slice(i, i + 200);
                const placeholders = chunk.map(() => '?').join(',');
                const rows = await new Promise((resolve) => {
                    db.all(
                        `SELECT * FROM local_shopee_offers WHERE username = ? AND item_id IN (${placeholders})`,
                        [username, ...chunk],
                        (err, r) => resolve(!err && Array.isArray(r) ? r : [])
                    );
                });
                for (const r of rows) {
                    if (!resultMap.has(r.id)) resultMap.set(r.id, formatLocalShopeeOfferRow(r));
                }
            }

            return { success: true, data: Array.from(resultMap.values()) };
        } catch (e) {
            return { success: false, error: e.message, data: [] };
        }
    });

    /**
     * Lưu danh sách toàn bộ hình ảnh, chi tiết (attributes/variations) và mô tả sản phẩm Shopee đã tải về cho 1 offer vào SQLite cục bộ
     * Hỗ trợ gộp thông minh không làm mất ảnh cũ và tự động thêm mới nếu offer chưa có trong SQLite
     */
    ipcMain.handle('update-local-shopee-offer-images', async (event, payload) => {
        try {
            const {
                username = getActiveLocalUsername(),
                id = '',
                itemId = '',
                shopId = '',
                productName = '',
                imageUrl = '',
                productLink = '',
                offerLink = '',
                price = 0,
                originalPrice = 0,
                shopName = '',
                sales = 0,
                ratingStar = 0,
                images = [],
                attributes = null,
                variations = null,
                description = null,
                replaceImages = false,
            } = payload || {};
            const shouldReplaceImages = replaceImages === true;
            const cleanImages = Array.isArray(images)
                ? Array.from(new Set(images.map((u) => String(u || '').trim()).filter(Boolean))).slice(0, 30)
                : [];
            const hasAttrs = Array.isArray(attributes) && attributes.length > 0;
            const hasVars = Array.isArray(variations) && variations.length > 0;
            const hasDesc = typeof description === 'string' && description.trim().length > 0;
            const cleanPrice = Math.max(0, Math.round(Number(price) || 0));
            const cleanOrigPrice = Math.max(0, Math.round(Number(originalPrice) || 0));
            const cleanSales = Math.max(0, Math.round(Number(sales) || 0));
            const cleanRating = Number(ratingStar) > 0 && Number(ratingStar) <= 5 ? Number(ratingStar) : 0;
            const cleanShopName = String(shopName || '').trim();
            const cleanProductName = String(productName || '').trim();

            if (!shouldReplaceImages && cleanImages.length === 0 && !hasAttrs && !hasVars && !hasDesc && cleanPrice <= 0) {
                return { success: true, updated: 0 };
            }

            const db = getArticlesDatabase(username);
            const targetId = String(id || '').trim() || (shopId && itemId ? `offer_${shopId}_${itemId}` : (itemId ? `offer_${itemId}` : ''));
            const cleanItemId = String(itemId || '').trim();
            const now = new Date().toISOString();

            let existingRow = null;
            if (targetId) {
                existingRow = await new Promise((resolve) => {
                    db.get(
                        'SELECT * FROM local_shopee_offers WHERE id = ? AND username = ? LIMIT 1',
                        [targetId, username],
                        (err, r) => resolve(!err && r ? r : null)
                    );
                });
            }
            if (!existingRow && cleanItemId) {
                existingRow = await new Promise((resolve) => {
                    db.get(
                        'SELECT * FROM local_shopee_offers WHERE item_id = ? AND username = ? ORDER BY updated_at DESC LIMIT 1',
                        [cleanItemId, username],
                        (err, r) => resolve(!err && r ? r : null)
                    );
                });
            }

            let prevImgs = [];
            let prevAttrs = [];
            let prevVars = [];
            let prevDesc = '';
            if (existingRow) {
                try { prevImgs = JSON.parse(existingRow.images || '[]'); } catch (_) {}
                try { prevAttrs = JSON.parse(existingRow.attributes || '[]'); } catch (_) {}
                try { prevVars = JSON.parse(existingRow.variations || '[]'); } catch (_) {}
                prevDesc = typeof existingRow.description === 'string' ? existingRow.description : '';
            }

            const mergedImages = shouldReplaceImages
                ? cleanImages
                : mergeShopeeImageList(cleanImages, prevImgs, imageUrl || existingRow?.image_url || '');
            const cleanImageUrl = String(imageUrl || '').trim();
            const nextImageUrl = shouldReplaceImages
                ? ((cleanImageUrl && mergedImages.includes(cleanImageUrl)) ? cleanImageUrl : (mergedImages[0] || ''))
                : (String(existingRow?.image_url || '').trim() || cleanImageUrl || mergedImages[0] || '');
            const mergedAttrs = hasAttrs ? attributes.slice(0, 40) : (Array.isArray(prevAttrs) ? prevAttrs : []);
            const mergedVars = hasVars ? variations.slice(0, 10) : (Array.isArray(prevVars) ? prevVars : []);
            const incomingDesc = hasDesc ? description.trim().slice(0, 8000) : '';
            const mergedDesc = incomingDesc.length >= prevDesc.length ? incomingDesc : prevDesc;

            if (existingRow) {
                const nextPrice = cleanPrice > 0 ? cleanPrice : (Number(existingRow.price) || 0);
                const nextPriceMin = cleanPrice > 0 ? cleanPrice : (Number(existingRow.price_min) || nextPrice);
                const nextPriceMax = cleanPrice > 0 ? cleanPrice : (Number(existingRow.price_max) || nextPrice);
                const nextOrigPrice = cleanOrigPrice > 0 ? cleanOrigPrice : (Number(existingRow.original_price) || 0);
                const nextCommRate = Number(existingRow.commission_rate) || 0;
                const nextCommAmt =
                    cleanPrice > 0 && nextCommRate > 0
                        ? Math.round((cleanPrice * nextCommRate) / 100)
                        : (Number(existingRow.commission_amount) || 0);
                const nextShopName = cleanShopName || String(existingRow.shop_name || '').trim();
                const nextProductName = cleanProductName || String(existingRow.product_name || '').trim();
                const nextSales = cleanSales > 0 ? cleanSales : (Number(existingRow.sales) || 0);
                const nextRating = cleanRating > 0 ? cleanRating : (Number(existingRow.rating_star) || 0);
                await new Promise((resolve) => {
                    db.run(
                        `UPDATE local_shopee_offers
                         SET product_name = ?, shop_name = ?, price = ?, price_min = ?, price_max = ?, original_price = ?, commission_amount = ?, sales = ?, rating_star = ?,
                             image_url = ?, images = ?, attributes = ?, variations = ?, description = ?, updated_at = ?
                         WHERE id = ? AND username = ?`,
                        [
                            nextProductName,
                            nextShopName,
                            nextPrice,
                            nextPriceMin,
                            nextPriceMax,
                            nextOrigPrice,
                            nextCommAmt,
                            nextSales,
                            nextRating,
                            nextImageUrl,
                            JSON.stringify(mergedImages),
                            JSON.stringify(mergedAttrs),
                            JSON.stringify(mergedVars),
                            mergedDesc,
                            now,
                            existingRow.id,
                            username,
                        ],
                        () => resolve()
                    );
                });
                return { success: true, updated: mergedImages.length };
            }

            if (targetId) {
                await new Promise((resolve) => {
                    db.run(
                        `INSERT OR IGNORE INTO local_shopee_offers (
                            id, item_id, shop_id, username, product_name, price,
                            image_url, images, attributes, variations, description,
                            product_link, offer_link, synced_at, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        [
                            targetId,
                            cleanItemId,
                            String(shopId || '').trim(),
                            username,
                            String(productName || '').trim() || `Sản phẩm Shopee #${cleanItemId}`,
                            Number(price) || 0,
                            String(imageUrl || mergedImages[0] || '').trim(),
                            JSON.stringify(mergedImages),
                            JSON.stringify(mergedAttrs),
                            JSON.stringify(mergedVars),
                            mergedDesc,
                            String(productLink || '').trim(),
                            String(offerLink || productLink || '').trim(),
                            now,
                            now,
                            now,
                        ],
                        () => resolve()
                    );
                });
            }
            return { success: true, updated: mergedImages.length };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    // =========================================================================
    // TIKTOK SHOP AFFILIATE — GẮN LINK THỦ CÔNG & KHO SẢN PHẨM TIKTOK CỤC BỘ
    // =========================================================================

    const formatLocalTiktokOfferRow = (r) => ({
        _id: r.id,
        id: r.id,
        item_id: r.item_id || '',
        shop_id: r.shop_id || '',
        creator_id: r.creator_id || '',
        share_region: r.share_region || 'VN',
        product_name: r.product_name || '',
        shop_name: r.shop_name || '',
        price: Number(r.price) || 0,
        price_min: Number(r.price) || 0,
        price_max: Number(r.price) || 0,
        original_price: Number(r.original_price) || 0,
        commission_rate: Number(r.commission_rate) || 0,
        commission_amount: Number(r.commission_amount) || 0,
        sales: Number(r.sales) || 0,
        rating_star: Number(r.rating_star) || 0,
        image_url: r.image_url || '',
        images: (() => {
            try {
                const parsed = typeof r.images === 'string' && r.images ? JSON.parse(r.images) : [];
                return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
            } catch (_) {
                return [];
            }
        })(),
        attributes: (() => {
            try {
                const parsed = typeof r.attributes === 'string' && r.attributes ? JSON.parse(r.attributes) : [];
                return Array.isArray(parsed) ? parsed : [];
            } catch (_) {
                return [];
            }
        })(),
        variations: (() => {
            try {
                const parsed = typeof r.variations === 'string' && r.variations ? JSON.parse(r.variations) : [];
                return Array.isArray(parsed) ? parsed : [];
            } catch (_) {
                return [];
            }
        })(),
        description: typeof r.description === 'string' ? r.description : '',
        product_link: r.product_link || '',
        offer_link: r.offer_link || r.short_link || '',
        short_link: r.short_link || r.offer_link || '',
        offer_type: r.offer_type || 'tiktok_affiliate',
        source_url: r.source_url || '',
        syncedAt: r.updated_at,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
    });

    function inspectSingleRedirectHop(targetUrl, timeoutMs = 10000) {
        return new Promise((resolve) => {
            try {
                const parsed = new URL(targetUrl);
                const client = parsed.protocol === 'http:' ? http : https;
                const req = client.request(
                    {
                        protocol: parsed.protocol,
                        hostname: parsed.hostname,
                        port: parsed.port || undefined,
                        path: `${parsed.pathname}${parsed.search}`,
                        method: 'GET',
                        headers: {
                            'User-Agent':
                                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                            'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
                        },
                        timeout: timeoutMs,
                    },
                    (res) => {
                        const statusCode = res.statusCode || 0;
                        const location = res.headers?.location ? String(res.headers.location).trim() : '';
                        // Chỉ cần đọc Location header của redirect 3xx; không tải body nếu đã có redirect
                        res.resume();
                        try {
                            req.destroy();
                        } catch (_) {}
                        resolve({ statusCode, location });
                    },
                );
                req.on('timeout', () => {
                    try {
                        req.destroy();
                    } catch (_) {}
                    resolve({ statusCode: 0, location: '' });
                });
                req.on('error', () => {
                    resolve({ statusCode: 0, location: '' });
                });
                req.end();
            } catch (_) {
                resolve({ statusCode: 0, location: '' });
            }
        });
    }

    function parseTiktokMetadataFromUrl(rawUrl) {
        const result = {
            itemId: '',
            shopId: '',
            creatorId: '',
            shareRegion: '',
            title: '',
            image: '',
            description: '',
            shopName: '',
            price: 0,
        };
        if (!rawUrl) return result;
        try {
            const u = new URL(rawUrl);
            const pathMatch =
                u.pathname.match(/\/(?:view\/)?product\/(\d{6,})/i) ||
                u.pathname.match(/\/pdp\/(\d{6,})/i);
            if (pathMatch && pathMatch[1]) {
                result.itemId = pathMatch[1];
            }
            if (!result.itemId) {
                const qItem = u.searchParams.get('product_id') || u.searchParams.get('item_id') || u.searchParams.get('id') || '';
                if (/^\d{6,}$/.test(qItem.trim())) {
                    result.itemId = qItem.trim();
                }
            }
            const qShop = u.searchParams.get('shop_id') || u.searchParams.get('seller_id') || '';
            if (qShop.trim()) result.shopId = qShop.trim();

            const qRegion = u.searchParams.get('share_region') || u.searchParams.get('region') || '';
            if (qRegion.trim()) result.shareRegion = qRegion.trim().toUpperCase();

            // Giải mã crm_scenario (ví dụ base64 -> "pdp_creator_7296380388082222081")
            const crmRaw = u.searchParams.get('crm_scenario') || '';
            if (crmRaw) {
                try {
                    const decoded = Buffer.from(crmRaw, 'base64').toString('utf8');
                    const cm = decoded.match(/creator[_:-]?(\d{6,})/i) || decoded.match(/(\d{10,})/);
                    if (cm && cm[1]) {
                        result.creatorId = cm[1];
                    }
                } catch (_) {}
            }

            // Đọc og_info JSON được TikTok nhúng sẵn trong URL chuyển hướng (chứa title + image chuẩn 800x800)
            const ogRaw = u.searchParams.get('og_info') || '';
            if (ogRaw) {
                try {
                    const ogObj = JSON.parse(ogRaw);
                    if (ogObj && typeof ogObj === 'object') {
                        if (typeof ogObj.title === 'string' && ogObj.title.trim()) {
                            result.title = ogObj.title.trim();
                        }
                        if (typeof ogObj.image === 'string' && ogObj.image.trim()) {
                            result.image = ogObj.image.trim();
                        }
                        if (typeof ogObj.description === 'string' && ogObj.description.trim()) {
                            result.description = ogObj.description.trim();
                        }
                        if (typeof ogObj.shop_name === 'string' && ogObj.shop_name.trim()) {
                            result.shopName = ogObj.shop_name.trim();
                        }
                        const rawPrice = ogObj.price ?? ogObj.sale_price ?? 0;
                        const numPrice = typeof rawPrice === 'number' ? rawPrice : Number(String(rawPrice).replace(/[^\d.]/g, ''));
                        if (Number.isFinite(numPrice) && numPrice > 0) {
                            result.price = Math.round(numPrice);
                        }
                    }
                } catch (_) {}
            }
        } catch (_) {}
        return result;
    }

    /**
     * Phân tích link tiếp thị liên kết TikTok Shop (vt.tiktok.com, vm.tiktok.com, www.tiktok.com/view/product/...)
     * bằng cách đọc header chuyển hướng 301/302 (nhanh ~50ms, không bị chặn trang) để trích xuất Product ID, tên sản phẩm, ảnh và Creator ID.
     */
    ipcMain.handle('resolve-tiktok-affiliate-link', async (_event, payload) => {
        try {
            const rawText = String(typeof payload === 'string' ? payload : payload?.url || '').trim();
            if (!rawText) {
                return { success: false, error: 'Vui lòng nhập hoặc dán link Affiliate TikTok.' };
            }

            const urlMatch = rawText.match(/https?:\/\/[^\s<>"']+/i);
            if (!urlMatch) {
                return { success: false, error: 'Không tìm thấy đường dẫn hợp lệ (cần bắt đầu bằng https://).' };
            }
            const originalUrl = urlMatch[0].replace(/[),.;!?]+$/, '');
            let parsedStart;
            try {
                parsedStart = new URL(originalUrl);
            } catch (_) {
                return { success: false, error: 'Đường dẫn không đúng định dạng URL.' };
            }

            const host = parsedStart.hostname.toLowerCase();
            if (!host.includes('tiktok.com') && !host.includes('tiktokv.com')) {
                return { success: false, error: 'Vui lòng nhập link thuộc TikTok / TikTok Shop (ví dụ: https://vt.tiktok.com/...).' };
            }

            // Nếu người dùng dán cả đoạn chia sẻ có kèm tên sản phẩm trước link -> giữ làm tiêu đề dự phòng
            const hintTitle = rawText
                .replace(urlMatch[0], ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 260);

            let currentUrl = originalUrl;
            const visited = new Set([currentUrl]);
            const mergedMeta = parseTiktokMetadataFromUrl(currentUrl);

            const mergeMeta = (incoming) => {
                if (!incoming) return;
                if (!mergedMeta.itemId && incoming.itemId) mergedMeta.itemId = incoming.itemId;
                if (!mergedMeta.shopId && incoming.shopId) mergedMeta.shopId = incoming.shopId;
                if (!mergedMeta.creatorId && incoming.creatorId) mergedMeta.creatorId = incoming.creatorId;
                if (!mergedMeta.shareRegion && incoming.shareRegion) mergedMeta.shareRegion = incoming.shareRegion;
                if (!mergedMeta.title && incoming.title) mergedMeta.title = incoming.title;
                if (!mergedMeta.image && incoming.image) mergedMeta.image = incoming.image;
                if (!mergedMeta.description && incoming.description) mergedMeta.description = incoming.description;
                if (!mergedMeta.shopName && incoming.shopName) mergedMeta.shopName = incoming.shopName;
                if (!mergedMeta.price && incoming.price > 0) mergedMeta.price = incoming.price;
            };

            // Theo dõi tối đa 5 bước redirect 3xx (dừng ngay khi có đủ og_info + itemId)
            for (let hop = 0; hop < 5; hop++) {
                if (mergedMeta.itemId && mergedMeta.title && mergedMeta.image) {
                    break;
                }
                const { statusCode, location } = await inspectSingleRedirectHop(currentUrl, 10000);
                if (statusCode >= 300 && statusCode < 400 && location) {
                    let nextUrl = location;
                    try {
                        nextUrl = new URL(location, currentUrl).toString();
                    } catch (_) {}
                    if (!nextUrl || visited.has(nextUrl)) break;
                    visited.add(nextUrl);
                    currentUrl = nextUrl;
                    mergeMeta(parseTiktokMetadataFromUrl(nextUrl));
                    if (mergedMeta.itemId && (mergedMeta.title || mergedMeta.image)) {
                        break;
                    }
                } else {
                    break;
                }
            }

            const itemId = mergedMeta.itemId || '';
            const shortHash = crypto
                .createHash('sha1')
                .update(itemId || originalUrl)
                .digest('hex')
                .slice(0, 16);
            const id = itemId ? `tiktok_${itemId}` : `tiktok_${shortHash}`;
            const productName =
                mergedMeta.title ||
                hintTitle ||
                (itemId ? `Sản phẩm TikTok Shop #${itemId}` : 'Sản phẩm TikTok Shop');
            const imageUrl = mergedMeta.image || '';
            const productLink = itemId
                ? `https://www.tiktok.com/view/product/${itemId}`
                : currentUrl;

            return {
                success: true,
                data: {
                    _id: id,
                    id,
                    item_id: itemId,
                    shop_id: mergedMeta.shopId || '',
                    creator_id: mergedMeta.creatorId || '',
                    share_region: mergedMeta.shareRegion || 'VN',
                    product_name: productName,
                    shop_name: mergedMeta.shopName || '',
                    price: mergedMeta.price || 0,
                    original_price: 0,
                    commission_rate: 0,
                    commission_amount: 0,
                    sales: 0,
                    rating_star: 0,
                    image_url: imageUrl,
                    images: imageUrl ? [imageUrl] : [],
                    attributes: [],
                    variations: [],
                    description: mergedMeta.description || '',
                    product_link: productLink,
                    offer_link: originalUrl,
                    short_link: originalUrl,
                    offer_type: 'tiktok_affiliate',
                    source_url: currentUrl,
                },
            };
        } catch (e) {
            console.error('[resolve-tiktok-affiliate-link] Lỗi:', e);
            return { success: false, error: e?.message || 'Không thể phân tích link TikTok Affiliate.' };
        }
    });

    function parseShopeeMetadataFromUrl(rawUrl) {
        const result = {
            shopId: '',
            itemId: '',
            title: '',
            embeddedUrl: '',
        };
        if (!rawUrl) return result;
        try {
            const u = new URL(rawUrl);
            const fullPath = `${u.pathname}${u.search}`;

            // Kiểm tra link lồng trong tham số (vd: an_redir?origin_link=...)
            for (const qKey of ['origin_link', 'redir', 'url', 'redirect', 'target_url']) {
                const embedded = u.searchParams.get(qKey);
                if (embedded && /https?:\/\//i.test(embedded)) {
                    result.embeddedUrl = embedded.trim();
                    break;
                }
            }

            // Dạng 1: /product/<shopId>/<itemId> hoặc /opaanlp/<shopId>/<itemId>
            const mProd = u.pathname.match(/\/(?:product|opaanlp)\/(\d{4,})\/(\d{4,})/i);
            if (mProd) {
                result.shopId = mProd[1];
                result.itemId = mProd[2];
            }

            // Dạng 2: /Ten-san-pham-i.<shopId>.<itemId>
            if (!result.shopId || !result.itemId) {
                const mSlug = u.pathname.match(/\/([^/]*)-i\.(\d{4,})\.(\d{4,})/i);
                if (mSlug) {
                    result.shopId = result.shopId || mSlug[2];
                    result.itemId = result.itemId || mSlug[3];
                    if (mSlug[1]) {
                        try {
                            const decoded = decodeURIComponent(mSlug[1]).replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
                            if (decoded.length >= 3) {
                                result.title = decoded.slice(0, 260);
                            }
                        } catch (_) {}
                    }
                }
            }

            // Dạng 3: Query params shop_id / shopid & item_id / itemid
            if (!result.shopId) {
                const qShop = u.searchParams.get('shop_id') || u.searchParams.get('shopid') || '';
                if (/^\d{4,}$/.test(qShop.trim())) result.shopId = qShop.trim();
            }
            if (!result.itemId) {
                const qItem = u.searchParams.get('item_id') || u.searchParams.get('itemid') || '';
                if (/^\d{4,}$/.test(qItem.trim())) result.itemId = qItem.trim();
            }

            // Quét thêm trong toàn bộ path+query đề phòng link mã hóa
            if (!result.shopId || !result.itemId) {
                let decodedFull = fullPath;
                try {
                    decodedFull = decodeURIComponent(fullPath);
                } catch (_) {}
                const mAny =
                    decodedFull.match(/\/(?:product|opaanlp)\/(\d{4,})\/(\d{4,})/i) ||
                    decodedFull.match(/-i\.(\d{4,})\.(\d{4,})/i);
                if (mAny) {
                    result.shopId = result.shopId || mAny[1];
                    result.itemId = result.itemId || mAny[2];
                }
            }
        } catch (_) {}
        return result;
    }

    /**
     * Phân tích link tiếp thị liên kết / sản phẩm Shopee (s.shopee.vn, shope.ee, vn.shp.ee, shopee.vn/...)
     * bằng cách đọc header chuyển hướng 3xx để trích xuất shop_id, item_id, tên sơ bộ và giữ nguyên link Affiliate.
     */
    ipcMain.handle('resolve-shopee-affiliate-link', async (_event, payload) => {
        try {
            const rawText = String(typeof payload === 'string' ? payload : payload?.url || '').trim();
            if (!rawText) {
                return { success: false, error: 'Vui lòng nhập hoặc dán link Affiliate / sản phẩm Shopee.' };
            }

            const urlMatch = rawText.match(/https?:\/\/[^\s<>"']+/i);
            if (!urlMatch) {
                return { success: false, error: 'Không tìm thấy đường dẫn hợp lệ (cần bắt đầu bằng https://).' };
            }
            const originalUrl = urlMatch[0].replace(/[),.;!?]+$/, '');
            let parsedStart;
            try {
                parsedStart = new URL(originalUrl);
            } catch (_) {
                return { success: false, error: 'Đường dẫn không đúng định dạng URL.' };
            }

            const host = parsedStart.hostname.toLowerCase();
            if (!/(?:shopee\.|shope\.ee|shp\.ee)/i.test(host)) {
                return {
                    success: false,
                    error: 'Vui lòng nhập link thuộc Shopee (ví dụ: https://s.shopee.vn/... hoặc https://shopee.vn/...).',
                };
            }

            const hintTitle = rawText
                .replace(urlMatch[0], ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 260);

            let currentUrl = originalUrl;
            const visited = new Set([currentUrl]);
            const mergedMeta = parseShopeeMetadataFromUrl(currentUrl);

            const mergeMeta = (incoming) => {
                if (!incoming) return;
                if (!mergedMeta.shopId && incoming.shopId) mergedMeta.shopId = incoming.shopId;
                if (!mergedMeta.itemId && incoming.itemId) mergedMeta.itemId = incoming.itemId;
                if (!mergedMeta.title && incoming.title) mergedMeta.title = incoming.title;
            };

            if (mergedMeta.embeddedUrl) {
                mergeMeta(parseShopeeMetadataFromUrl(mergedMeta.embeddedUrl));
            }

            for (let hop = 0; hop < 6; hop++) {
                if (mergedMeta.shopId && mergedMeta.itemId) break;
                const { statusCode, location } = await inspectSingleRedirectHop(currentUrl, 10000);
                if (statusCode >= 300 && statusCode < 400 && location) {
                    let nextUrl = location;
                    try {
                        nextUrl = new URL(location, currentUrl).toString();
                    } catch (_) {}
                    if (!nextUrl || visited.has(nextUrl)) break;
                    visited.add(nextUrl);
                    currentUrl = nextUrl;
                    const parsedHop = parseShopeeMetadataFromUrl(nextUrl);
                    mergeMeta(parsedHop);
                    if (parsedHop.embeddedUrl) {
                        mergeMeta(parseShopeeMetadataFromUrl(parsedHop.embeddedUrl));
                    }
                } else {
                    break;
                }
            }

            const shopId = mergedMeta.shopId || '';
            const itemId = mergedMeta.itemId || '';
            const shortHash = crypto
                .createHash('sha1')
                .update(`${shopId}_${itemId}` !== '_' ? `${shopId}_${itemId}` : originalUrl)
                .digest('hex')
                .slice(0, 16);
            const id = shopId && itemId ? `shopee_${shopId}_${itemId}` : itemId ? `shopee_${itemId}` : `shopee_${shortHash}`;

            const isAffiliateShortOrTracked =
                /(?:^|\.)(?:s\.shopee\.|shope\.ee|shp\.ee)/i.test(host) ||
                /an_redir|aff_sid=|utm_medium=affiliates|mmp_pid=|uls_trackid=/i.test(originalUrl);

            const productLink =
                shopId && itemId
                    ? `https://shopee.vn/product/${shopId}/${itemId}`
                    : currentUrl;
            const productName =
                mergedMeta.title ||
                hintTitle ||
                (itemId ? `Sản phẩm Shopee #${itemId}` : 'Sản phẩm Shopee');

            return {
                success: true,
                data: {
                    _id: id,
                    id,
                    shop_id: shopId,
                    item_id: itemId,
                    product_name: productName,
                    shop_name: '',
                    price: 0,
                    original_price: 0,
                    commission_rate: 0,
                    commission_amount: 0,
                    sales: 0,
                    rating_star: 0,
                    image_url: '',
                    images: [],
                    attributes: [],
                    variations: [],
                    description: '',
                    product_link: productLink,
                    offer_link: isAffiliateShortOrTracked ? originalUrl : '',
                    short_link: isAffiliateShortOrTracked ? originalUrl : '',
                    offer_type: 'product_offer',
                    source_url: currentUrl,
                },
            };
        } catch (e) {
            console.error('[resolve-shopee-affiliate-link] Lỗi:', e);
            return { success: false, error: e?.message || 'Không thể phân tích link Shopee.' };
        }
    });

    ipcMain.handle('save-local-tiktok-offer', async (_event, payload) => {
        try {
            const { username = getActiveLocalUsername(), offer = null } = payload || {};
            if (!offer || typeof offer !== 'object') {
                return { success: false, error: 'Dữ liệu sản phẩm TikTok không hợp lệ.' };
            }
            const db = getArticlesDatabase(username);
            const now = new Date().toISOString();

            const itemId = String(offer.item_id || '').trim();
            const shortLink = String(offer.short_link || offer.offer_link || '').trim();
            const offerLink = String(offer.offer_link || offer.short_link || '').trim();
            const productLink = String(offer.product_link || '').trim() || (itemId ? `https://www.tiktok.com/view/product/${itemId}` : offerLink);
            const productName = String(offer.product_name || '').trim() || (itemId ? `Sản phẩm TikTok Shop #${itemId}` : 'Sản phẩm TikTok Shop');
            const id =
                String(offer._id || offer.id || '').trim() ||
                (itemId
                    ? `tiktok_${itemId}`
                    : `tiktok_${crypto.createHash('sha1').update(shortLink || productLink || productName).digest('hex').slice(0, 16)}`);

            const price = Math.max(0, Number(offer.price) || 0);
            const commissionRate = Math.max(0, Number(offer.commission_rate) || 0);
            const commissionAmount =
                Number(offer.commission_amount) > 0
                    ? Math.round(Number(offer.commission_amount))
                    : price > 0 && commissionRate > 0
                      ? Math.round((price * commissionRate) / 100)
                      : 0;

            const imageUrl = String(offer.image_url || '').trim();
            const imagesArr = Array.isArray(offer.images)
                ? offer.images.map((x) => String(x || '').trim()).filter(Boolean)
                : [];
            if (imageUrl && !imagesArr.includes(imageUrl)) {
                imagesArr.unshift(imageUrl);
            }

            await new Promise((resolve, reject) => {
                db.run(
                    `INSERT INTO local_tiktok_offers (
                        id, item_id, shop_id, creator_id, share_region, username,
                        product_name, shop_name, price, original_price,
                        commission_rate, commission_amount, sales, rating_star,
                        image_url, images, attributes, variations, description,
                        product_link, offer_link, short_link, offer_type, source_url,
                        created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        item_id = CASE WHEN excluded.item_id != '' THEN excluded.item_id ELSE local_tiktok_offers.item_id END,
                        shop_id = CASE WHEN excluded.shop_id != '' THEN excluded.shop_id ELSE local_tiktok_offers.shop_id END,
                        creator_id = CASE WHEN excluded.creator_id != '' THEN excluded.creator_id ELSE local_tiktok_offers.creator_id END,
                        share_region = CASE WHEN excluded.share_region != '' THEN excluded.share_region ELSE local_tiktok_offers.share_region END,
                        product_name = excluded.product_name,
                        shop_name = excluded.shop_name,
                        price = excluded.price,
                        original_price = excluded.original_price,
                        commission_rate = excluded.commission_rate,
                        commission_amount = excluded.commission_amount,
                        sales = excluded.sales,
                        rating_star = excluded.rating_star,
                        image_url = excluded.image_url,
                        images = excluded.images,
                        attributes = excluded.attributes,
                        variations = excluded.variations,
                        description = excluded.description,
                        product_link = excluded.product_link,
                        offer_link = excluded.offer_link,
                        short_link = excluded.short_link,
                        source_url = CASE WHEN excluded.source_url != '' THEN excluded.source_url ELSE local_tiktok_offers.source_url END,
                        updated_at = excluded.updated_at`,
                    [
                        id,
                        itemId,
                        String(offer.shop_id || '').trim(),
                        String(offer.creator_id || '').trim(),
                        String(offer.share_region || 'VN').trim(),
                        username,
                        productName,
                        String(offer.shop_name || '').trim(),
                        price,
                        Math.max(0, Number(offer.original_price) || 0),
                        commissionRate,
                        commissionAmount,
                        Math.max(0, Math.round(Number(offer.sales) || 0)),
                        Math.max(0, Number(offer.rating_star) || 0),
                        imageUrl,
                        JSON.stringify(imagesArr),
                        JSON.stringify(Array.isArray(offer.attributes) ? offer.attributes : []),
                        JSON.stringify(Array.isArray(offer.variations) ? offer.variations : []),
                        String(offer.description || '').trim(),
                        productLink,
                        offerLink,
                        shortLink,
                        String(offer.offer_type || 'tiktok_affiliate'),
                        String(offer.source_url || '').trim(),
                        String(offer.createdAt || now),
                        now,
                    ],
                    (err) => (err ? reject(err) : resolve()),
                );
            });

            const savedRow = await new Promise((resolve) => {
                db.get(
                    'SELECT * FROM local_tiktok_offers WHERE id = ? AND username = ? LIMIT 1',
                    [id, username],
                    (err, r) => resolve(!err && r ? formatLocalTiktokOfferRow(r) : null),
                );
            });

            return { success: true, data: savedRow };
        } catch (e) {
            console.error('[save-local-tiktok-offer] Lỗi:', e);
            return { success: false, error: e?.message || 'Không thể lưu sản phẩm TikTok.' };
        }
    });

    ipcMain.handle('get-local-tiktok-offer', async (_event, payload) => {
        try {
            const {
                username = getActiveLocalUsername(),
                id = '',
                itemId = '',
            } = payload || {};
            const db = getArticlesDatabase(username);
            const cleanId = String(id || '').trim();
            const cleanItemId = String(itemId || '').trim();

            let row = null;
            if (cleanId) {
                row = await new Promise((resolve) => {
                    db.get(
                        'SELECT * FROM local_tiktok_offers WHERE id = ? AND username = ? LIMIT 1',
                        [cleanId, username],
                        (err, r) => resolve(!err && r ? r : null),
                    );
                });
            }
            if (!row && cleanItemId) {
                row = await new Promise((resolve) => {
                    db.get(
                        'SELECT * FROM local_tiktok_offers WHERE item_id = ? AND username = ? ORDER BY updated_at DESC LIMIT 1',
                        [cleanItemId, username],
                        (err, r) => resolve(!err && r ? r : null),
                    );
                });
            }
            if (!row) {
                return { success: true, data: null };
            }
            return { success: true, data: formatLocalTiktokOfferRow(row) };
        } catch (e) {
            return { success: false, error: e?.message || '', data: null };
        }
    });

    ipcMain.handle('list-local-tiktok-offers', async (_event, payload) => {
        try {
            const {
                username = getActiveLocalUsername(),
                keyword = '',
                sortBy = 'updatedAt',
            } = payload || {};
            const db = getArticlesDatabase(username);

            const orderMap = {
                commission_rate: 'commission_rate DESC, updated_at DESC',
                commission_amount: 'commission_amount DESC, updated_at DESC',
                price_asc: 'price ASC, updated_at DESC',
                price_desc: 'price DESC, updated_at DESC',
                updatedAt: 'updated_at DESC',
            };
            const orderClause = orderMap[sortBy] || 'updated_at DESC';

            const trimmedKw = String(keyword || '').trim().toLowerCase();
            const whereParts = ['username = ?'];
            const params = [username];
            if (trimmedKw) {
                whereParts.push(
                    '(LOWER(product_name) LIKE ? OR LOWER(shop_name) LIKE ? OR item_id LIKE ? OR LOWER(short_link) LIKE ? OR LOWER(product_link) LIKE ?)',
                );
                const likeVal = `%${trimmedKw}%`;
                params.push(likeVal, likeVal, likeVal, likeVal, likeVal);
            }
            const whereSql = whereParts.join(' AND ');

            const rows = await new Promise((resolve, reject) => {
                db.all(
                    `SELECT * FROM local_tiktok_offers WHERE ${whereSql} ORDER BY ${orderClause}`,
                    params,
                    (err, resultRows) => (err ? reject(err) : resolve(resultRows || [])),
                );
            });

            const docs = rows.map(formatLocalTiktokOfferRow);
            return {
                success: true,
                data: {
                    docs,
                    totalDocs: docs.length,
                },
            };
        } catch (e) {
            console.error('[list-local-tiktok-offers] Lỗi:', e);
            return { success: false, error: e?.message || '', data: { docs: [], totalDocs: 0 } };
        }
    });

    ipcMain.handle('delete-local-tiktok-offer', async (_event, payload) => {
        try {
            const { username = getActiveLocalUsername(), id = '' } = payload || {};
            const cleanId = String(id || '').trim();
            if (!cleanId) return { success: false, error: 'Thiếu mã sản phẩm cần xóa.' };
            const db = getArticlesDatabase(username);
            await new Promise((resolve, reject) => {
                db.run(
                    'DELETE FROM local_tiktok_offers WHERE id = ? AND username = ?',
                    [cleanId, username],
                    (err) => (err ? reject(err) : resolve()),
                );
            });
            return { success: true };
        } catch (e) {
            console.error('[delete-local-tiktok-offer] Lỗi:', e);
            return { success: false, error: e?.message || 'Không thể xóa sản phẩm.' };
        }
    });

    function parseLazadaMetadataFromUrl(rawUrl) {
        const result = {
            itemId: '',
            shopId: '',
            title: '',
            embeddedUrl: '',
        };
        try {
            const u = new URL(rawUrl);
            const pathName = decodeURIComponent(u.pathname || '');

            // Dạng phổ biến: /products/<slug>-i123456789-s987654321.html hoặc /products/i123456789.html
            const mProd = pathName.match(/-i(\d{5,})(?:-s\d+)?(?:\.html)?/i) || pathName.match(/\/i(\d{5,})(?:-s\d+)?(?:\.html)?/i);
            if (mProd && mProd[1]) {
                result.itemId = mProd[1];
                const slugPart = pathName
                    .replace(/^\/products\//i, '')
                    .replace(/-i\d+(?:-s\d+)?(?:\.html)?$/i, '')
                    .replace(/[-_]+/g, ' ')
                    .trim();
                if (slugPart && slugPart.length >= 4 && !/^pdp$/i.test(slugPart)) {
                    result.title = slugPart.slice(0, 260);
                }
            }

            const qItem =
                u.searchParams.get('itemId') ||
                u.searchParams.get('item_id') ||
                u.searchParams.get('productId') ||
                u.searchParams.get('offerId') ||
                '';
            if (!result.itemId && /^\d{5,}$/.test(qItem.trim())) {
                result.itemId = qItem.trim();
            }

            const qShop =
                u.searchParams.get('shopId') ||
                u.searchParams.get('shop_id') ||
                u.searchParams.get('sellerId') ||
                u.searchParams.get('seller_id') ||
                '';
            if (qShop.trim()) {
                result.shopId = qShop.trim();
            }

            const embedded =
                u.searchParams.get('url') ||
                u.searchParams.get('target_url') ||
                u.searchParams.get('redirect') ||
                u.searchParams.get('origin_link') ||
                '';
            if (embedded && /^https?:\/\//i.test(embedded.trim())) {
                result.embeddedUrl = embedded.trim();
            }
        } catch (_) {}
        return result;
    }

    function formatLocalLazadaOfferRow(row) {
        if (!row) return null;
        let images = [];
        let attributes = [];
        let variations = [];
        try {
            const parsed = JSON.parse(row.images || '[]');
            if (Array.isArray(parsed)) images = parsed;
        } catch (_) {}
        try {
            const parsed = JSON.parse(row.attributes || '[]');
            if (Array.isArray(parsed)) attributes = parsed;
        } catch (_) {}
        try {
            const parsed = JSON.parse(row.variations || '[]');
            if (Array.isArray(parsed)) variations = parsed;
        } catch (_) {}
        return {
            _id: row.id,
            id: row.id,
            item_id: row.item_id || '',
            shop_id: row.shop_id || '',
            username: row.username || 'admin',
            product_name: row.product_name || '',
            shop_name: row.shop_name || '',
            price: Number(row.price) || 0,
            price_min: Number(row.price_min) || Number(row.price) || 0,
            price_max: Number(row.price_max) || Number(row.price) || 0,
            original_price: Number(row.original_price) || 0,
            commission_rate: Number(row.commission_rate) || 0,
            commission_amount: Number(row.commission_amount) || 0,
            sales: Number(row.sales) || 0,
            rating_star: Number(row.rating_star) || 0,
            image_url: row.image_url || images[0] || '',
            images,
            attributes,
            variations,
            description: row.description || '',
            product_link: row.product_link || '',
            offer_link: row.offer_link || '',
            short_link: row.short_link || '',
            category_id: row.category_id || '',
            category_name: row.category_name || '',
            offer_id: row.offer_id || '',
            offer_type: row.offer_type || 'lazada_affiliate',
            source_url: row.source_url || '',
            syncedAt: row.synced_at || row.updated_at || '',
            createdAt: row.created_at || '',
            updatedAt: row.updated_at || '',
        };
    }

    function isRealLazadaAffiliateUrl(u) {
        const s = String(u || '').trim().toLowerCase();
        return (
            /^https?:\/\//.test(s) &&
            (s.includes('s.lazada.') ||
                s.includes('c.lazada.') ||
                s.includes('lzd.co/') ||
                s.includes('exlaz=') ||
                s.includes('sub_aff_id=') ||
                s.includes('laz_trackid=') ||
                s.includes('aff_short_key=') ||
                s.includes('click_track_info='))
        );
    }

    function mergeLazadaImageList(incoming, existing, cover) {
        const seen = new Set();
        const out = [];
        const normKey = (raw) =>
            String(raw || '')
                .trim()
                .split('?')[0]
                .replace(/_\d+x\d+q\d+\.(?:jpg|jpeg|png|webp)(?:_\.webp)?$/i, '')
                .toLowerCase();
        const pushOne = (raw) => {
            const u = String(raw || '').trim();
            if (!u || !/^https?:\/\//i.test(u)) return;
            const k = normKey(u);
            if (!k || seen.has(k)) return;
            seen.add(k);
            out.push(u);
        };
        if (cover) pushOne(cover);
        if (Array.isArray(incoming)) incoming.forEach(pushOne);
        if (Array.isArray(existing)) existing.forEach(pushOne);
        return out.slice(0, 30);
    }

    const LAZADA_OPEN_API_BASE = 'https://api.lazada.vn/rest';

    function parseCommissionPercent(raw) {
        if (typeof raw === 'number' && Number.isFinite(raw)) {
            return raw > 0 && raw <= 1 ? Number((raw * 100).toFixed(2)) : Number(raw.toFixed(2));
        }
        const s = String(raw || '').trim();
        if (!s) return 0;
        const n = parseFloat(s.replace('%', '').replace(',', '.'));
        if (!Number.isFinite(n) || n <= 0) return 0;
        if (!s.includes('%') && n <= 1) return Number((n * 100).toFixed(2));
        return Number(n.toFixed(2));
    }

    async function callLazadaOpenApi(apiPath, extraParams = {}, creds = {}) {
        const appKey = String(creds?.appKey || '').trim();
        const appSecret = String(creds?.appSecret || '').trim();
        const userToken = String(creds?.userToken || '').trim();
        if (!appKey || !appSecret || !userToken) {
            return {
                ok: false,
                code: 'MISSING_CREDENTIALS',
                error: 'Thiếu LiteApp Key, LiteApp Secret hoặc User Token của Lazada Affiliate.',
            };
        }

        const params = {
            app_key: appKey,
            timestamp: String(Date.now()),
            sign_method: 'sha256',
            userToken,
        };
        for (const [k, v] of Object.entries(extraParams || {})) {
            if (v === undefined || v === null) continue;
            const sv = String(v).trim();
            if (!sv) continue;
            params[k] = sv;
        }

        const sortedKeys = Object.keys(params).sort();
        let signBase = apiPath;
        for (const k of sortedKeys) {
            signBase += k + params[k];
        }
        params.sign = crypto
            .createHmac('sha256', appSecret)
            .update(signBase)
            .digest('hex')
            .toUpperCase();

        const qs = new URLSearchParams(params).toString();
        const url = `${LAZADA_OPEN_API_BASE}${apiPath}?${qs}`;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        try {
            const resp = await fetch(url, {
                method: 'GET',
                headers: {
                    Accept: 'application/json',
                    'User-Agent': 'AI.Type-LazadaAffiliate/1.0',
                },
                signal: controller.signal,
            });
            const text = await resp.text();
            let json = null;
            try {
                json = JSON.parse(text);
            } catch (_) {}

            if (!resp.ok || !json) {
                return {
                    ok: false,
                    code: `HTTP_${resp.status}`,
                    error: json?.message || `Lazada API trả về HTTP ${resp.status}.`,
                };
            }
            if (String(json.code || '') !== '0' || json?.result?.success === false) {
                return {
                    ok: false,
                    code: String(json.code || 'API_ERROR'),
                    error:
                        json?.result?.message ||
                        json?.message ||
                        `Lazada API báo lỗi (code=${json.code || 'unknown'}).`,
                    raw: json,
                };
            }
            return { ok: true, data: json?.result?.data, raw: json };
        } catch (e) {
            return {
                ok: false,
                code: 'NETWORK_ERROR',
                error: e?.name === 'AbortError'
                    ? 'Hết thời gian chờ kết nối Lazada Open API (15s).'
                    : e?.message || 'Không thể kết nối tới Lazada Open API.',
            };
        } finally {
            clearTimeout(timer);
        }
    }

    async function batchGetLazadaPromoLinksByIds(productIds, creds, subAffId = '') {
        const map = new Map();
        const uniqueIds = Array.from(
            new Set(
                (Array.isArray(productIds) ? productIds : [])
                    .map((x) => String(x || '').trim())
                    .filter((x) => /^\d+$/.test(x)),
            ),
        );
        if (uniqueIds.length === 0) return { map, error: '' };

        const cleanSub = String(subAffId || '').trim().slice(0, 64);
        let lastError = '';
        const CHUNK = 40;
        for (let i = 0; i < uniqueIds.length; i += CHUNK) {
            const slice = uniqueIds.slice(i, i + CHUNK);
            const params = {
                inputType: 'productId',
                inputValue: slice.join(','),
            };
            if (cleanSub) params.subAffId = cleanSub;
            const res = await callLazadaOpenApi('/marketing/getlink', params, creds);
            if (!res.ok) {
                lastError = res.error || lastError;
                continue;
            }
            const list = Array.isArray(res?.data?.productBatchGetLinkInfoList)
                ? res.data.productBatchGetLinkInfoList
                : [];
            for (const row of list) {
                const pid = String(row?.productId || '').trim();
                const link = String(row?.regularPromotionLink || row?.offerPromotionLink || '').trim();
                if (!pid || !link) continue;
                map.set(pid, {
                    short_link: link,
                    offer_link: link,
                    commission_rate: parseCommissionPercent(row?.regularCommission),
                    product_name: String(row?.productName || '').trim(),
                });
            }
        }
        return { map, error: lastError };
    }

    function mapLazadaFeedItemToOffer(raw, linkInfo = null) {
        if (!raw || typeof raw !== 'object') return null;
        const productId = String(raw.productId || raw.itemId || '').trim();
        const productName = String(raw.productName || linkInfo?.product_name || '').trim();
        if (!productId && !productName) return null;

        const id = productId
            ? `lazada_${productId}`
            : `lazada_${crypto.createHash('sha1').update(productName).digest('hex').slice(0, 16)}`;
        const pictures = Array.isArray(raw.pictures)
            ? raw.pictures
                  .map((u) => String(u || '').trim())
                  .filter((u) => /^https?:\/\//i.test(u))
            : [];
        const price = Math.max(0, Math.round(Number(raw.discountPrice) || 0));
        const commRate =
            parseCommissionPercent(raw.totalCommissionRate) ||
            parseCommissionPercent(raw.cpsCommissionRate) ||
            parseCommissionPercent(linkInfo?.commission_rate);
        const commAmtRaw = Number(raw.totalCommissionAmount ?? raw.cpsCommissionAmount ?? 0);
        const commAmt =
            Number.isFinite(commAmtRaw) && commAmtRaw > 0
                ? Math.round(commAmtRaw)
                : price > 0 && commRate > 0
                  ? Math.round((price * commRate) / 100)
                  : 0;
        const sales = Math.max(0, Math.round(Number(raw.sales7d) || 0));
        const rawBrand = String(raw.brandName || '').trim();
        const shopName = rawBrand && !/^no\s*brand$/i.test(rawBrand) ? rawBrand : '';
        const promoLink = String(linkInfo?.short_link || linkInfo?.offer_link || '').trim();
        const cleanPromo = isRealLazadaAffiliateUrl(promoLink) ? promoLink : '';

        return {
            _id: id,
            id,
            item_id: productId,
            shop_id: raw.sellerId ? String(raw.sellerId) : '',
            product_name: productName || (productId ? `Sản phẩm Lazada #${productId}` : 'Sản phẩm Lazada'),
            shop_name: shopName,
            price,
            price_min: price,
            price_max: price,
            original_price: 0,
            commission_rate: commRate,
            commission_amount: commAmt,
            sales,
            rating_star: 0,
            image_url: pictures[0] || '',
            images: pictures.slice(0, 30),
            attributes: [],
            variations: [],
            description: '',
            product_link: productId ? `https://www.lazada.vn/products/i${productId}.html` : '',
            offer_link: cleanPromo,
            short_link: cleanPromo,
            category_id: raw.categoryL1 ? String(raw.categoryL1) : '',
            category_name: '',
            offer_id: '',
            offer_type: raw.bonusOfferFlag ? 'lazada_bonus' : 'lazada_api',
            source_url: 'https://api.lazada.vn/rest/marketing/product/feed',
        };
    }

    /**
     * Phân tích link Affiliate / sản phẩm Lazada (s.lazada.vn, c.lazada.vn, lzd.co, lazada.vn/products/...)
     * - Nếu đã có LiteApp Key + LiteApp Secret + User Token -> ưu tiên gọi trực tiếp Lazada Open API
     *   (/marketing/getlink + /marketing/product/feed theo productIds) để lấy link Affiliate thật, giá, ảnh và hoa hồng.
     * - Fallback theo dõi chuyển hướng 3xx để lấy item_id, shop_id, tên sơ bộ và giữ nguyên link Affiliate.
     */
    ipcMain.handle('resolve-lazada-affiliate-link', async (_event, payload) => {
        try {
            const rawText = String(typeof payload === 'string' ? payload : payload?.url || '').trim();
            if (!rawText) {
                return { success: false, error: 'Vui lòng nhập hoặc dán link Affiliate / sản phẩm Lazada.' };
            }

            const creds = {
                appKey: String(payload?.appKey || '').trim(),
                appSecret: String(payload?.appSecret || '').trim(),
                userToken: String(payload?.userToken || '').trim(),
            };
            const subAffId = String(payload?.subAffId || '').trim().slice(0, 64);
            const hasApiCreds = Boolean(creds.appKey && creds.appSecret && creds.userToken);

            const urlMatch = rawText.match(/https?:\/\/[^\s<>"']+/i);
            if (!urlMatch) {
                return { success: false, error: 'Không tìm thấy đường dẫn hợp lệ (cần bắt đầu bằng https://).' };
            }
            const originalUrl = urlMatch[0].replace(/[),.;!?]+$/, '');
            let parsedStart;
            try {
                parsedStart = new URL(originalUrl);
            } catch (_) {
                return { success: false, error: 'Đường dẫn không đúng định dạng URL.' };
            }

            const host = parsedStart.hostname.toLowerCase();
            if (!/(?:lazada\.|lzd\.co)/i.test(host)) {
                return {
                    success: false,
                    error: 'Vui lòng nhập link thuộc Lazada (ví dụ: https://s.lazada.vn/... hoặc https://www.lazada.vn/products/...).',
                };
            }

            const hintTitle = rawText
                .replace(urlMatch[0], ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 260);

            let currentUrl = originalUrl;
            const visited = new Set([currentUrl]);
            const mergedMeta = parseLazadaMetadataFromUrl(currentUrl);

            const mergeMeta = (incoming) => {
                if (!incoming) return;
                if (!mergedMeta.shopId && incoming.shopId) mergedMeta.shopId = incoming.shopId;
                if (!mergedMeta.itemId && incoming.itemId) mergedMeta.itemId = incoming.itemId;
                if (!mergedMeta.title && incoming.title) mergedMeta.title = incoming.title;
            };

            if (mergedMeta.embeddedUrl) {
                mergeMeta(parseLazadaMetadataFromUrl(mergedMeta.embeddedUrl));
            }

            let apiPromoLink = '';
            let apiProductName = '';
            let apiCommissionRate = 0;
            let fromApi = false;

            // Tầng 1: Nếu có bộ 3 Lazada Open API -> gọi /marketing/getlink trực tiếp với URL đầu vào
            if (hasApiCreds) {
                const glParams = { inputType: 'url', inputValue: originalUrl };
                if (subAffId) glParams.subAffId = subAffId;
                const glRes = await callLazadaOpenApi('/marketing/getlink', glParams, creds);
                if (glRes.ok) {
                    const urlInfo = Array.isArray(glRes?.data?.urlBatchGetLinkInfoList)
                        ? glRes.data.urlBatchGetLinkInfoList[0]
                        : null;
                    if (urlInfo) {
                        fromApi = true;
                        const pid = String(urlInfo.productId || '').trim();
                        if (pid && !mergedMeta.itemId) mergedMeta.itemId = pid;
                        const promo = String(urlInfo.regularPromotionLink || urlInfo.offerPromotionLink || '').trim();
                        if (isRealLazadaAffiliateUrl(promo)) apiPromoLink = promo;
                        if (urlInfo.productName && !/^no\s*brand$/i.test(String(urlInfo.productName).trim())) {
                            apiProductName = String(urlInfo.productName).trim();
                        }
                        apiCommissionRate = parseCommissionPercent(urlInfo.regularCommission);
                    }
                }
            }

            // Nếu chưa có itemId hoặc vẫn là shortlink -> theo dõi redirect để lấy thêm metadata URL
            if (!mergedMeta.itemId) {
                for (let hop = 0; hop < 6; hop++) {
                    if (mergedMeta.itemId && !/(?:^|\.)(?:s\.lazada\.|c\.lazada\.|lzd\.co)/i.test(new URL(currentUrl).hostname)) {
                        break;
                    }
                    const { statusCode, location } = await inspectSingleRedirectHop(currentUrl, 10000);
                    if (statusCode >= 300 && statusCode < 400 && location) {
                        let nextUrl = location;
                        try {
                            nextUrl = new URL(location, currentUrl).toString();
                        } catch (_) {}
                        if (!nextUrl || visited.has(nextUrl)) break;
                        visited.add(nextUrl);
                        currentUrl = nextUrl;
                        const parsedHop = parseLazadaMetadataFromUrl(nextUrl);
                        mergeMeta(parsedHop);
                        if (parsedHop.embeddedUrl) {
                            mergeMeta(parseLazadaMetadataFromUrl(parsedHop.embeddedUrl));
                        }
                    } else {
                        break;
                    }
                }
            }

            // Nếu đã có itemId nhưng chưa tạo được promoLink từ URL -> gọi /marketing/getlink bằng productId
            if (hasApiCreds && mergedMeta.itemId && /^\d+$/.test(mergedMeta.itemId) && !apiPromoLink) {
                const { map } = await batchGetLazadaPromoLinksByIds([mergedMeta.itemId], creds, subAffId);
                const info = map.get(mergedMeta.itemId);
                if (info) {
                    fromApi = true;
                    if (isRealLazadaAffiliateUrl(info.short_link)) apiPromoLink = info.short_link;
                    if (!apiCommissionRate && info.commission_rate > 0) apiCommissionRate = info.commission_rate;
                    if (!apiProductName && info.product_name && !/^no\s*brand$/i.test(info.product_name)) {
                        apiProductName = info.product_name;
                    }
                }
            }

            // Tầng 2: Nếu có itemId + bộ 3 API -> gọi /marketing/product/feed với productIds để lấy đầy đủ ảnh, giá, hoa hồng, lượt bán
            let feedItem = null;
            if (hasApiCreds && mergedMeta.itemId && /^\d+$/.test(mergedMeta.itemId)) {
                const feedRes = await callLazadaOpenApi(
                    '/marketing/product/feed',
                    {
                        offerType: '1',
                        limit: '10',
                        page: '1',
                        productIds: JSON.stringify([Number(mergedMeta.itemId)]),
                    },
                    creds,
                );
                if (feedRes.ok && Array.isArray(feedRes.data) && feedRes.data.length > 0) {
                    feedItem =
                        feedRes.data.find((x) => String(x?.productId || '') === mergedMeta.itemId) ||
                        feedRes.data[0];
                    if (feedItem) fromApi = true;
                }
            }

            const shopId = (feedItem?.sellerId ? String(feedItem.sellerId) : '') || mergedMeta.shopId || '';
            const itemId = mergedMeta.itemId || (feedItem?.productId ? String(feedItem.productId) : '') || '';
            const shortHash = crypto
                .createHash('sha1')
                .update(itemId || originalUrl)
                .digest('hex')
                .slice(0, 16);
            const id = itemId ? `lazada_${itemId}` : `lazada_${shortHash}`;

            const isAffiliateShortOrTracked = isRealLazadaAffiliateUrl(originalUrl);
            const finalPromoLink = apiPromoLink || (isAffiliateShortOrTracked ? originalUrl : '');
            const productLink =
                currentUrl && !/(?:^|\.)(?:s\.lazada\.|c\.lazada\.|lzd\.co)/i.test(new URL(currentUrl).hostname)
                    ? currentUrl
                    : itemId
                      ? `https://www.lazada.vn/products/i${itemId}.html`
                      : originalUrl;

            const feedPictures = Array.isArray(feedItem?.pictures)
                ? feedItem.pictures.map((u) => String(u || '').trim()).filter((u) => /^https?:\/\//i.test(u))
                : [];
            const price = Math.max(0, Math.round(Number(feedItem?.discountPrice) || 0));
            const commissionRate =
                parseCommissionPercent(feedItem?.totalCommissionRate) ||
                parseCommissionPercent(feedItem?.cpsCommissionRate) ||
                apiCommissionRate ||
                0;
            const rawCommAmt = Number(feedItem?.totalCommissionAmount ?? feedItem?.cpsCommissionAmount ?? 0);
            const commissionAmount =
                Number.isFinite(rawCommAmt) && rawCommAmt > 0
                    ? Math.round(rawCommAmt)
                    : price > 0 && commissionRate > 0
                      ? Math.round((price * commissionRate) / 100)
                      : 0;
            const sales = Math.max(0, Math.round(Number(feedItem?.sales7d) || 0));
            const rawBrand = String(feedItem?.brandName || '').trim();
            const shopName = rawBrand && !/^no\s*brand$/i.test(rawBrand) ? rawBrand : '';
            const productName =
                String(feedItem?.productName || '').trim() ||
                apiProductName ||
                mergedMeta.title ||
                hintTitle ||
                (itemId ? `Sản phẩm Lazada #${itemId}` : 'Sản phẩm Lazada');

            return {
                success: true,
                fromApi,
                data: {
                    _id: id,
                    id,
                    shop_id: shopId,
                    item_id: itemId,
                    product_name: productName,
                    shop_name: shopName,
                    price,
                    original_price: 0,
                    commission_rate: commissionRate,
                    commission_amount: commissionAmount,
                    sales,
                    rating_star: 0,
                    image_url: feedPictures[0] || '',
                    images: feedPictures.slice(0, 30),
                    attributes: [],
                    variations: [],
                    description: '',
                    product_link: productLink,
                    offer_link: finalPromoLink,
                    short_link: finalPromoLink,
                    category_id: feedItem?.categoryL1 ? String(feedItem.categoryL1) : '',
                    offer_type: feedItem?.bonusOfferFlag ? 'lazada_bonus' : fromApi ? 'lazada_api' : 'lazada_affiliate',
                    source_url: fromApi ? 'https://api.lazada.vn/rest/marketing/product/feed' : currentUrl,
                },
            };
        } catch (e) {
            console.error('[resolve-lazada-affiliate-link] Lỗi:', e);
            return { success: false, error: e?.message || 'Không thể phân tích link Lazada.' };
        }
    });

    /**
     * Đồng bộ danh sách sản phẩm từ Lazada Affiliate Open API (/marketing/product/feed)
     * kèm tự động tạo link Affiliate rút gọn hàng loạt qua /marketing/getlink (tối đa 40 SP/lần).
     */
    ipcMain.handle('lazada-fetch-product-feed', async (_event, payload) => {
        try {
            const {
                appKey = '',
                appSecret = '',
                userToken = '',
                offerType = '1',
                page = 1,
                limit = 100,
                categoryL1 = '',
                productIds = [],
                subAffId = '',
                withAffiliateLinks = true,
            } = payload || {};

            const creds = { appKey, appSecret, userToken };
            const reqParams = {
                offerType: String(offerType || '1'),
                page: String(Math.max(1, parseInt(page, 10) || 1)),
                limit: String(Math.min(100, Math.max(1, parseInt(limit, 10) || 100))),
            };
            if (categoryL1) reqParams.categoryL1 = String(categoryL1).trim();
            if (Array.isArray(productIds) && productIds.length > 0) {
                const nums = productIds
                    .map((x) => Number(String(x || '').trim()))
                    .filter((n) => Number.isFinite(n) && n > 0);
                if (nums.length > 0) {
                    reqParams.productIds = JSON.stringify(nums);
                }
            }

            const feedRes = await callLazadaOpenApi('/marketing/product/feed', reqParams, creds);
            if (!feedRes.ok) {
                return {
                    success: false,
                    code: feedRes.code || 'API_ERROR',
                    error: feedRes.error || 'Không thể lấy dữ liệu từ Lazada Affiliate Open API.',
                    offers: [],
                };
            }

            const rawList = Array.isArray(feedRes.data) ? feedRes.data : [];
            let linkMap = new Map();
            let linkWarning = '';
            if (withAffiliateLinks && rawList.length > 0) {
                const ids = rawList.map((x) => String(x?.productId || '').trim()).filter(Boolean);
                const gl = await batchGetLazadaPromoLinksByIds(ids, creds, subAffId);
                linkMap = gl.map;
                linkWarning = gl.error || '';
            }

            const offers = rawList
                .map((raw) => {
                    const pid = String(raw?.productId || '').trim();
                    return mapLazadaFeedItemToOffer(raw, pid ? linkMap.get(pid) : null);
                })
                .filter(Boolean);

            return {
                success: true,
                offers,
                count: offers.length,
                page: Number(reqParams.page),
                limit: Number(reqParams.limit),
                warning: linkWarning,
            };
        } catch (e) {
            console.error('[lazada-fetch-product-feed] Lỗi:', e);
            return {
                success: false,
                error: e?.message || 'Lỗi khi gọi Lazada Affiliate Product Feed API.',
                offers: [],
            };
        }
    });

    /**
     * Tạo link tiếp thị liên kết Lazada Affiliate (https://s.lazada.vn/...) hàng loạt bằng Open API (/marketing/getlink).
     */
    ipcMain.handle('generate-lazada-affiliate-links', async (_event, payload) => {
        try {
            const {
                items = [],
                appKey = '',
                appSecret = '',
                userToken = '',
                subAffId = '',
            } = payload || {};

            const creds = { appKey, appSecret, userToken };
            if (!String(appKey || '').trim() || !String(appSecret || '').trim() || !String(userToken || '').trim()) {
                return {
                    success: false,
                    links: [],
                    error: 'Vui lòng cấu hình đầy đủ LiteApp Key, LiteApp Secret và User Token trong tab Lazada Affiliate.',
                };
            }

            const normalizedItems = (Array.isArray(items) ? items : [])
                .map((it) => ({
                    id: String(it?._id || it?.id || '').trim(),
                    item_id: String(it?.item_id || it?.itemId || '').trim(),
                    product_link: String(it?.product_link || it?.productLink || it?.url || '').trim(),
                }))
                .filter((it) => !!it.item_id || !!it.product_link);

            if (normalizedItems.length === 0) {
                return { success: false, links: [], error: 'Không có sản phẩm Lazada hợp lệ để tạo link Affiliate.' };
            }

            const links = [];
            let lastError = '';
            const cleanSub = String(subAffId || '').trim().slice(0, 64);

            // 1. Nhóm có item_id số -> batch gọi /marketing/getlink với inputType=productId
            const withPid = normalizedItems.filter((it) => /^\d+$/.test(it.item_id));
            const withoutPid = normalizedItems.filter((it) => !/^\d+$/.test(it.item_id));

            if (withPid.length > 0) {
                const { map, error } = await batchGetLazadaPromoLinksByIds(
                    withPid.map((x) => x.item_id),
                    creds,
                    cleanSub,
                );
                if (error) lastError = error;
                for (const it of withPid) {
                    const found = map.get(it.item_id);
                    if (found?.short_link) {
                        links.push({
                            id: it.id || `lazada_${it.item_id}`,
                            item_id: it.item_id,
                            short_link: found.short_link,
                            offer_link: found.offer_link,
                            commission_rate: found.commission_rate || 0,
                        });
                    } else if (it.product_link) {
                        withoutPid.push(it);
                    }
                }
            }

            // 2. Nhóm chỉ có URL (hoặc fallback khi productId không trả về) -> gọi inputType=url
            for (const it of withoutPid) {
                if (!it.product_link) continue;
                const params = { inputType: 'url', inputValue: it.product_link };
                if (cleanSub) params.subAffId = cleanSub;
                const res = await callLazadaOpenApi('/marketing/getlink', params, creds);
                if (!res.ok) {
                    lastError = res.error || lastError;
                    continue;
                }
                const info = Array.isArray(res?.data?.urlBatchGetLinkInfoList)
                    ? res.data.urlBatchGetLinkInfoList[0]
                    : null;
                const link = String(info?.regularPromotionLink || info?.offerPromotionLink || '').trim();
                if (isRealLazadaAffiliateUrl(link)) {
                    links.push({
                        id: it.id || (info?.productId ? `lazada_${info.productId}` : ''),
                        item_id: it.item_id || String(info?.productId || ''),
                        short_link: link,
                        offer_link: link,
                        commission_rate: parseCommissionPercent(info?.regularCommission),
                    });
                } else if (Array.isArray(res?.data?.errorInfoList) && res.data.errorInfoList[0]?.errorMsg) {
                    lastError = res.data.errorInfoList[0].errorMsg;
                }
            }

            return {
                success: links.length > 0,
                links,
                error: links.length > 0 ? '' : lastError || 'Không tạo được link Affiliate từ Lazada Open API.',
            };
        } catch (e) {
            console.error('[generate-lazada-affiliate-links] Lỗi:', e);
            return { success: false, links: [], error: e?.message || 'Lỗi tạo link Lazada Affiliate.' };
        }
    });

    ipcMain.handle('save-local-lazada-offers', async (_event, payload) => {
        try {
            const {
                username = getActiveLocalUsername(),
                sourceUrl = 'https://adsense.lazada.vn/index.htm',
                replaceImages = false,
            } = payload || {};
            const offers = Array.isArray(payload?.offers)
                ? payload.offers
                : payload?.offer && typeof payload.offer === 'object'
                  ? [payload.offer]
                  : [];

            const db = getArticlesDatabase(username);
            const now = new Date().toISOString();
            const shouldReplaceAllImages = replaceImages === true;

            const existingDetailMap = new Map();
            if (offers.length > 0) {
                const candidateIds = offers
                    .map((raw) => {
                        if (!raw || typeof raw !== 'object') return '';
                        const itemId = String(raw.item_id || raw.itemId || '').trim();
                        const productLink = String(raw.product_link || raw.productLink || '').trim();
                        const productName = String(raw.product_name || raw.productName || raw.name || '').trim();
                        return (
                            String(raw._id || raw.id || '').trim() ||
                            (itemId
                                ? `lazada_${itemId}`
                                : productLink || productName
                                  ? `lazada_${crypto.createHash('sha1').update(productLink || productName).digest('hex').slice(0, 16)}`
                                  : '')
                        );
                    })
                    .filter(Boolean);

                if (candidateIds.length > 0) {
                    const placeholders = candidateIds.map(() => '?').join(',');
                    const existingRows = await new Promise((resolve) => {
                        db.all(
                            `SELECT id, images, attributes, variations, description FROM local_lazada_offers WHERE username = ? AND id IN (${placeholders})`,
                            [username, ...candidateIds],
                            (err, rows) => resolve(!err && rows ? rows : []),
                        );
                    });
                    for (const r of existingRows) {
                        let imgs = [];
                        let attrs = [];
                        let vars = [];
                        try { imgs = JSON.parse(r.images || '[]'); } catch (_) {}
                        try { attrs = JSON.parse(r.attributes || '[]'); } catch (_) {}
                        try { vars = JSON.parse(r.variations || '[]'); } catch (_) {}
                        existingDetailMap.set(r.id, {
                            images: Array.isArray(imgs) ? imgs : [],
                            attributes: Array.isArray(attrs) ? attrs : [],
                            variations: Array.isArray(vars) ? vars : [],
                            description: typeof r.description === 'string' ? r.description : '',
                        });
                    }
                }
            }

            const savedCount = offers.length > 0 ? await new Promise((resolve, reject) => {
                db.serialize(() => {
                    db.run('BEGIN TRANSACTION');
                    const stmt = db.prepare(`
                        INSERT INTO local_lazada_offers (
                            id, item_id, shop_id, username, product_name, shop_name,
                            price, price_min, price_max, original_price,
                            commission_rate, commission_amount,
                            sales, rating_star, image_url, images, attributes, variations, description,
                            product_link, offer_link, short_link,
                            category_id, category_name, offer_id, offer_type, source_url,
                            synced_at, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET
                            item_id = CASE WHEN excluded.item_id != '' THEN excluded.item_id ELSE local_lazada_offers.item_id END,
                            shop_id = CASE WHEN excluded.shop_id != '' THEN excluded.shop_id ELSE local_lazada_offers.shop_id END,
                            product_name = CASE WHEN excluded.product_name != '' THEN excluded.product_name ELSE local_lazada_offers.product_name END,
                            shop_name = CASE WHEN excluded.shop_name != '' THEN excluded.shop_name ELSE local_lazada_offers.shop_name END,
                            price = CASE WHEN excluded.price > 0 THEN excluded.price ELSE local_lazada_offers.price END,
                            price_min = CASE WHEN excluded.price_min > 0 THEN excluded.price_min ELSE local_lazada_offers.price_min END,
                            price_max = CASE WHEN excluded.price_max > 0 THEN excluded.price_max ELSE local_lazada_offers.price_max END,
                            original_price = CASE WHEN excluded.original_price > 0 THEN excluded.original_price ELSE local_lazada_offers.original_price END,
                            commission_rate = CASE WHEN excluded.commission_rate > 0 THEN excluded.commission_rate ELSE local_lazada_offers.commission_rate END,
                            commission_amount = CASE WHEN excluded.commission_amount > 0 THEN excluded.commission_amount ELSE local_lazada_offers.commission_amount END,
                            sales = CASE WHEN excluded.sales > 0 THEN excluded.sales ELSE local_lazada_offers.sales END,
                            rating_star = CASE WHEN excluded.rating_star > 0 THEN excluded.rating_star ELSE local_lazada_offers.rating_star END,
                            image_url = ${shouldReplaceAllImages ? 'excluded.image_url' : "CASE WHEN excluded.image_url != '' THEN excluded.image_url ELSE local_lazada_offers.image_url END"},
                            images = ${shouldReplaceAllImages ? 'excluded.images' : "CASE WHEN excluded.images != '' AND excluded.images != '[]' THEN excluded.images ELSE local_lazada_offers.images END"},
                            attributes = CASE WHEN excluded.attributes != '' AND excluded.attributes != '[]' THEN excluded.attributes ELSE local_lazada_offers.attributes END,
                            variations = CASE WHEN excluded.variations != '' AND excluded.variations != '[]' THEN excluded.variations ELSE local_lazada_offers.variations END,
                            description = CASE WHEN length(excluded.description) >= length(COALESCE(local_lazada_offers.description, '')) AND excluded.description != '' THEN excluded.description ELSE local_lazada_offers.description END,
                            product_link = CASE WHEN excluded.product_link != '' THEN excluded.product_link ELSE local_lazada_offers.product_link END,
                            offer_link = CASE WHEN excluded.offer_link != '' THEN excluded.offer_link ELSE local_lazada_offers.offer_link END,
                            short_link = CASE WHEN excluded.short_link != '' THEN excluded.short_link ELSE local_lazada_offers.short_link END,
                            category_id = CASE WHEN excluded.category_id != '' THEN excluded.category_id ELSE local_lazada_offers.category_id END,
                            category_name = CASE WHEN excluded.category_name != '' THEN excluded.category_name ELSE local_lazada_offers.category_name END,
                            offer_id = CASE WHEN excluded.offer_id != '' THEN excluded.offer_id ELSE local_lazada_offers.offer_id END,
                            offer_type = CASE WHEN excluded.offer_type != '' THEN excluded.offer_type ELSE local_lazada_offers.offer_type END,
                            source_url = CASE WHEN excluded.source_url != '' THEN excluded.source_url ELSE local_lazada_offers.source_url END,
                            synced_at = excluded.synced_at,
                            updated_at = excluded.updated_at
                    `);

                    let count = 0;
                    for (const raw of offers) {
                        if (!raw || typeof raw !== 'object') continue;
                        const itemId = String(raw.item_id || raw.itemId || '').trim();
                        const shopId = String(raw.shop_id || raw.shopId || '').trim();
                        const productName = String(raw.product_name || raw.productName || raw.name || '').trim();
                        const productLink =
                            String(raw.product_link || raw.productLink || '').trim() ||
                            (itemId ? `https://www.lazada.vn/products/i${itemId}.html` : '');
                        const rawShortLink = String(raw.short_link || raw.shortLink || '').trim();
                        const rawOfferLink = String(raw.offer_link || raw.offerLink || '').trim();
                        const cleanShortLink = isRealLazadaAffiliateUrl(rawShortLink) ? rawShortLink : '';
                        const offerLink = cleanShortLink || (isRealLazadaAffiliateUrl(rawOfferLink) ? rawOfferLink : rawOfferLink);
                        if (!itemId && !productName && !productLink) continue;

                        const id =
                            String(raw._id || raw.id || '').trim() ||
                            (itemId
                                ? `lazada_${itemId}`
                                : `lazada_${crypto.createHash('sha1').update(productLink || productName).digest('hex').slice(0, 16)}`);

                        const prevDetail = existingDetailMap.get(id) || { images: [], attributes: [], variations: [], description: '' };
                        const rawImagesArr = Array.isArray(raw.images) ? raw.images : [];
                        const imgUrlStr = String(raw.image_url || raw.imageUrl || '').trim();
                        const shouldReplaceOfferImages = shouldReplaceAllImages || raw.replaceImages === true;
                        const mergedImages = shouldReplaceOfferImages
                            ? mergeLazadaImageList(rawImagesArr, [], imgUrlStr)
                            : mergeLazadaImageList(rawImagesArr, prevDetail.images, imgUrlStr);
                        const finalImgUrlStr = shouldReplaceOfferImages
                            ? (imgUrlStr || mergedImages[0] || '')
                            : imgUrlStr;
                        const mergedAttrs = Array.isArray(raw.attributes) && raw.attributes.length > 0
                            ? raw.attributes.slice(0, 40)
                            : prevDetail.attributes;
                        const mergedVars = Array.isArray(raw.variations) && raw.variations.length > 0
                            ? raw.variations.slice(0, 10)
                            : prevDetail.variations;
                        const incomingDesc = typeof raw.description === 'string' ? raw.description.trim().slice(0, 8000) : '';
                        const mergedDesc = incomingDesc.length >= prevDetail.description.length ? incomingDesc : prevDetail.description;

                        const price = Math.max(0, Number(raw.price) || 0);
                        const commissionRate = Math.max(0, Number(raw.commission_rate ?? raw.commissionRate) || 0);
                        const commissionAmount =
                            Number(raw.commission_amount ?? raw.commissionAmount) > 0
                                ? Math.round(Number(raw.commission_amount ?? raw.commissionAmount))
                                : price > 0 && commissionRate > 0
                                  ? Math.round((price * commissionRate) / 100)
                                  : 0;

                        stmt.run(
                            id,
                            itemId,
                            shopId,
                            username,
                            productName || (itemId ? `Sản phẩm Lazada #${itemId}` : 'Sản phẩm Lazada'),
                            String(raw.shop_name || raw.shopName || '').trim(),
                            price,
                            Math.max(0, Number(raw.price_min ?? raw.priceMin ?? price) || 0),
                            Math.max(0, Number(raw.price_max ?? raw.priceMax ?? price) || 0),
                            Math.max(0, Number(raw.original_price ?? raw.originalPrice) || 0),
                            commissionRate,
                            commissionAmount,
                            Math.max(0, Math.round(Number(raw.sales) || 0)),
                            Math.max(0, Number(raw.rating_star ?? raw.ratingStar) || 0),
                            finalImgUrlStr,
                            JSON.stringify(mergedImages),
                            JSON.stringify(mergedAttrs),
                            JSON.stringify(mergedVars),
                            mergedDesc,
                            productLink,
                            offerLink,
                            cleanShortLink,
                            String(raw.category_id || raw.categoryId || '').trim(),
                            String(raw.category_name || raw.categoryName || '').trim(),
                            String(raw.offer_id || raw.offerId || '').trim(),
                            String(raw.offer_type || raw.offerType || 'lazada_affiliate').trim(),
                            String(raw.source_url || sourceUrl || '').trim(),
                            now,
                            String(raw.createdAt || raw.created_at || now),
                            now,
                        );
                        count += 1;
                    }

                    stmt.finalize((finErr) => {
                        if (finErr) {
                            db.run('ROLLBACK');
                            return reject(finErr);
                        }
                        db.run('COMMIT', (comErr) => {
                            if (comErr) return reject(comErr);
                            resolve(count);
                        });
                    });
                });
            }) : 0;

            const totalInDb = await new Promise((resolve) => {
                db.get('SELECT COUNT(*) as cnt FROM local_lazada_offers WHERE username = ?', [username], (err, r) => {
                    resolve(!err && r ? Number(r.cnt) || 0 : 0);
                });
            });

            return { success: true, saved: savedCount, totalInDb };
        } catch (e) {
            console.error('[save-local-lazada-offers] Lỗi:', e);
            return { success: false, error: e?.message || 'Không thể lưu sản phẩm Lazada.' };
        }
    });

    ipcMain.handle('get-local-lazada-offer', async (_event, payload) => {
        try {
            const {
                username = getActiveLocalUsername(),
                id = '',
                itemId = '',
            } = payload || {};
            const db = getArticlesDatabase(username);
            const cleanId = String(id || '').trim();
            const cleanItemId = String(itemId || '').trim();

            let row = null;
            if (cleanId) {
                row = await new Promise((resolve) => {
                    db.get(
                        'SELECT * FROM local_lazada_offers WHERE id = ? AND username = ? LIMIT 1',
                        [cleanId, username],
                        (err, r) => resolve(!err && r ? r : null),
                    );
                });
            }
            if (!row && cleanItemId) {
                row = await new Promise((resolve) => {
                    db.get(
                        'SELECT * FROM local_lazada_offers WHERE item_id = ? AND username = ? ORDER BY updated_at DESC LIMIT 1',
                        [cleanItemId, username],
                        (err, r) => resolve(!err && r ? r : null),
                    );
                });
            }
            return { success: true, data: row ? formatLocalLazadaOfferRow(row) : null };
        } catch (e) {
            return { success: false, error: e?.message || '', data: null };
        }
    });

    /**
     * Lấy danh sách danh mục đang có sản phẩm trong kho Lazada Offer cục bộ (gộp theo category_id)
     */
    ipcMain.handle('list-local-lazada-offer-categories', async (_event, payload) => {
        try {
            const username = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(username);
            const rows = await new Promise((resolve) => {
                db.all(
                    `SELECT category_id, category_name, COUNT(*) as cnt
                     FROM local_lazada_offers
                     WHERE username = ? AND (TRIM(COALESCE(category_id, '')) != '' OR TRIM(COALESCE(category_name, '')) != '')
                     GROUP BY category_id, category_name`,
                    [username],
                    (err, resultRows) => resolve(!err && Array.isArray(resultRows) ? resultRows : []),
                );
            });
            const groups = new Map();
            for (const r of rows) {
                const cid = String(r.category_id || '').trim();
                const cname = String(r.category_name || '').trim();
                const key = cid || cname;
                if (!key) continue;
                const cur = groups.get(key);
                const cnt = Number(r.cnt) || 0;
                if (cur) {
                    cur.count += cnt;
                    if (!cur.name && cname) cur.name = cname;
                } else {
                    groups.set(key, { id: cid, name: cname, count: cnt });
                }
            }
            const data = [...groups.values()]
                .map((g) => ({ id: g.id, name: g.name || g.id, count: g.count }))
                .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));
            return { success: true, data };
        } catch (e) {
            console.error('[list-local-lazada-offer-categories] Lỗi:', e);
            return { success: false, error: e?.message || '', data: [] };
        }
    });

    /**
     * Đếm số sản phẩm chưa có danh mục trong kho Lazada Offer cục bộ
     */
    ipcMain.handle('count-local-lazada-offer-uncategorized', async (_event, payload) => {
        try {
            const username = (payload && payload.username) || getActiveLocalUsername();
            const db = getArticlesDatabase(username);
            const total = await new Promise((resolve) => {
                db.get(
                    "SELECT COUNT(*) as cnt FROM local_lazada_offers WHERE username = ? AND TRIM(COALESCE(category_id, '')) = '' AND TRIM(COALESCE(category_name, '')) = ''",
                    [username],
                    (err, row) => resolve(!err && row ? Number(row.cnt) || 0 : 0),
                );
            });
            return { success: true, data: total };
        } catch (e) {
            return { success: false, error: e?.message || '', data: 0 };
        }
    });

    ipcMain.handle('list-local-lazada-offers', async (_event, payload) => {
        try {
            const {
                username = getActiveLocalUsername(),
                keyword = '',
                categoryId = '',
                categoryName = '',
                uncategorized = false,
                sortBy = 'updatedAt',
                afterId = '',
                pageNumber = 0,
                size = 50,
            } = payload || {};
            const trimmedAfterId = String(afterId || '').trim();
            const db = getArticlesDatabase(username);

            const orderMap = {
                commission_rate: 'commission_rate DESC, sales DESC, updated_at DESC',
                commission_amount: 'commission_amount DESC, sales DESC, updated_at DESC',
                sales: 'sales DESC, commission_rate DESC, updated_at DESC',
                price_asc: 'price ASC, updated_at DESC',
                price_desc: 'price DESC, updated_at DESC',
                updatedAt: 'updated_at DESC',
                id_asc: 'id ASC',
            };
            const orderClause = orderMap[sortBy] || 'updated_at DESC';

            const trimmedKw = String(keyword || '').trim().toLowerCase();
            const whereParts = ['username = ?'];
            const params = [username];
            if (trimmedKw) {
                whereParts.push(
                    '(LOWER(product_name) LIKE ? OR LOWER(shop_name) LIKE ? OR item_id LIKE ? OR LOWER(short_link) LIKE ? OR LOWER(product_link) LIKE ?)',
                );
                const likeVal = `%${trimmedKw}%`;
                params.push(likeVal, likeVal, likeVal, likeVal, likeVal);
            }
            const trimmedCategoryId = String(categoryId || '').trim();
            const trimmedCategoryName = String(categoryName || '').trim();
            if (trimmedCategoryId || trimmedCategoryName) {
                const categoryParts = [];
                if (trimmedCategoryId) {
                    categoryParts.push('category_id = ?');
                    params.push(trimmedCategoryId);
                }
                if (trimmedCategoryName) {
                    categoryParts.push('category_name = ?');
                    params.push(trimmedCategoryName);
                }
                whereParts.push('(' + categoryParts.join(' OR ') + ')');
            } else if (uncategorized === true) {
                whereParts.push("TRIM(COALESCE(category_id, '')) = '' AND TRIM(COALESCE(category_name, '')) = ''");
            }
            const whereSql = whereParts.join(' AND ');

            const isIdAsc = sortBy === 'id_asc';
            const useCursor = isIdAsc && Boolean(trimmedAfterId);
            const totalDocs = useCursor
                ? 0
                : await new Promise((resolve) => {
                    db.get(
                        `SELECT COUNT(*) as cnt FROM local_lazada_offers WHERE ${whereSql}`,
                        params,
                        (err, r) => resolve(!err && r ? Number(r.cnt) || 0 : 0),
                    );
                });

            const safeSize = Math.min(500, Math.max(1, parseInt(size, 10) || 50));
            const safePage = Math.max(0, parseInt(pageNumber, 10) || 0);
            const offset = safePage * safeSize;

            const rows = await new Promise((resolve, reject) => {
                if (isIdAsc) {
                    const idWhereParts = whereParts.map((part) => (part === 'username = ?' ? '+username = ?' : part));
                    const idParams = [...params];
                    if (useCursor) {
                        idWhereParts.push('id > ?');
                        idParams.push(trimmedAfterId);
                    }
                    const idOffset = useCursor ? 0 : offset;
                    db.all(
                        `SELECT * FROM local_lazada_offers WHERE ${idWhereParts.join(' AND ')} ORDER BY id ASC LIMIT ? OFFSET ?`,
                        [...idParams, safeSize, idOffset],
                        (err, resultRows) => (err ? reject(err) : resolve(resultRows || [])),
                    );
                } else {
                    db.all(
                        `SELECT * FROM local_lazada_offers WHERE ${whereSql} ORDER BY ${orderClause} LIMIT ? OFFSET ?`,
                        [...params, safeSize, offset],
                        (err, resultRows) => (err ? reject(err) : resolve(resultRows || [])),
                    );
                }
            });

            return {
                success: true,
                data: {
                    docs: rows.map(formatLocalLazadaOfferRow),
                    totalDocs,
                    page: safePage,
                    size: safeSize,
                },
            };
        } catch (e) {
            console.error('[list-local-lazada-offers] Lỗi:', e);
            return { success: false, error: e?.message || '', data: { docs: [], totalDocs: 0 } };
        }
    });

    ipcMain.handle('delete-local-lazada-offer', async (_event, payload) => {
        try {
            const { username = getActiveLocalUsername(), id = '' } = payload || {};
            const cleanId = String(id || '').trim();
            if (!cleanId) return { success: false, error: 'Thiếu mã sản phẩm cần xóa.' };
            const db = getArticlesDatabase(username);
            await new Promise((resolve, reject) => {
                db.run(
                    'DELETE FROM local_lazada_offers WHERE id = ? AND username = ?',
                    [cleanId, username],
                    (err) => (err ? reject(err) : resolve()),
                );
            });
            return { success: true };
        } catch (e) {
            console.error('[delete-local-lazada-offer] Lỗi:', e);
            return { success: false, error: e?.message || 'Không thể xóa sản phẩm.' };
        }
    });

    // Lưu / đọc danh sách bài ghim (Sticky) trong thư mục dữ liệu dùng chung (Documents/ai.type/data)
    // để đồng bộ xuyên suốt giữa bản cài đặt, bản [DEV] và cả chế độ ngoại tuyến.
    ipcMain.handle('get-local-sticky-articles', async (_event, payload) => {
        try {
            const username = sanitizeUsername(payload?.username || getActiveLocalUsername());
            const filePath = path.join(getArticlesDbDir(), `sticky_articles_${username}.json`);
            if (!fs.existsSync(filePath)) {
                return { success: true, uuids: [], updatedAt: 0 };
            }
            const raw = fs.readFileSync(filePath, 'utf8');
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                return {
                    success: true,
                    uuids: Array.from(new Set(parsed.filter((u) => typeof u === 'string' && u.trim()))),
                    updatedAt: 0,
                };
            }
            const uuids = Array.isArray(parsed?.uuids)
                ? Array.from(new Set(parsed.uuids.filter((u) => typeof u === 'string' && u.trim())))
                : [];
            const updatedAt = Number(parsed?.updatedAt) > 0 ? Number(parsed.updatedAt) : 0;
            return { success: true, uuids, updatedAt };
        } catch (e) {
            console.error('[get-local-sticky-articles] Lỗi:', e);
            return { success: false, uuids: [], updatedAt: 0, error: e?.message || '' };
        }
    });

    ipcMain.handle('save-local-sticky-articles', async (_event, payload) => {
        try {
            const username = sanitizeUsername(payload?.username || getActiveLocalUsername());
            const uuids = Array.isArray(payload?.uuids)
                ? Array.from(new Set(payload.uuids.filter((u) => typeof u === 'string' && u.trim())))
                : [];
            const updatedAt = Number(payload?.updatedAt) > 0 ? Number(payload.updatedAt) : Date.now();
            const filePath = path.join(getArticlesDbDir(), `sticky_articles_${username}.json`);
            const tmpPath = `${filePath}.tmp`;
            fs.writeFileSync(tmpPath, JSON.stringify({ uuids, updatedAt }, null, 2), 'utf8');
            fs.renameSync(tmpPath, filePath);
            console.log(`[Sticky IPC] Đã lưu ${uuids.length} bài ghim vào ${filePath}`);
            return { success: true, uuids, updatedAt };
        } catch (e) {
            console.error('[save-local-sticky-articles] Lỗi:', e);
            return { success: false, error: e?.message || '' };
        }
    });

    // =========================================================================
    // YOUTUBE CHANNELS & VIDEOS CACHE (SQLite cục bộ trong articles_<user>.sqlite)
    // =========================================================================
    const youtubeWriteQueues = {};
    const enqueueYoutubeWrite = (queueKey, taskFn) => {
        const prev = youtubeWriteQueues[queueKey] || Promise.resolve();
        const next = prev.then(taskFn, taskFn);
        youtubeWriteQueues[queueKey] = next.catch(() => {});
        return next;
    };

    const normalizeYoutubeChannelUrl = (rawUrl) => {
        const input = String(rawUrl || '').trim();
        if (!input) return '';
        const listMatch = input.match(/[?&]list=([a-zA-Z0-9_-]+)/);
        const withoutQuery = input.split('?')[0].replace(/\/+$/, '');
        if (
            listMatch &&
            listMatch[1] &&
            !withoutQuery.includes('/@') &&
            !withoutQuery.includes('/channel/') &&
            !withoutQuery.includes('/user/')
        ) {
            return `https://www.youtube.com/playlist?list=${listMatch[1]}`;
        }
        return withoutQuery
            .replace(/^http:\/\//i, 'https://')
            .replace(/^https:\/\/(m\.)?youtube\.com/i, 'https://www.youtube.com')
            .replace(/\/(videos|shorts|streams|playlists|featured)$/i, '')
            .replace(/\/+$/, '');
    };

    const formatLocalYoutubeChannelRow = (row) => {
        if (!row) return null;
        return {
            channelKey: row.channel_key || '',
            channelId: row.channel_id || '',
            uploadsPlaylistId: row.uploads_playlist_id || '',
            channelUrl: row.channel_url || '',
            channelTitle: row.channel_title || '',
            thumbnailUrl: row.thumbnail_url || '',
            videoCount: Number(row.video_count || 0),
            lastScannedAt: row.last_scanned_at || row.updated_at || '',
            createdAt: row.created_at || '',
            updatedAt: row.updated_at || '',
        };
    };

    const formatLocalYoutubeVideoRow = (row) => {
        if (!row) return null;
        let raw = null;
        try {
            if (row.raw_json) raw = JSON.parse(row.raw_json);
        } catch (_e) {}

        const videoId = String(row.video_id || raw?.id?.videoId || '').trim();
        const kind = row.kind || raw?.id?.kind || 'youtube#video';
        const fallbackThumb = videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '';
        const thumbUrl =
            raw?.snippet?.thumbnails?.maxres?.url ||
            raw?.snippet?.thumbnails?.standard?.url ||
            row.thumbnail_url ||
            raw?.snippet?.thumbnails?.high?.url ||
            raw?.snippet?.thumbnails?.medium?.url ||
            raw?.snippet?.thumbnails?.default?.url ||
            fallbackThumb;

        const viewCount =
            row.view_count !== null && row.view_count !== undefined ? Number(row.view_count) : null;
        const likeCount =
            row.like_count !== null && row.like_count !== undefined ? Number(row.like_count) : null;
        const commentCount =
            row.comment_count !== null && row.comment_count !== undefined ? Number(row.comment_count) : null;

        const baseSnippet = (raw && raw.snippet && typeof raw.snippet === 'object') ? raw.snippet : {};
        const baseThumbs = (baseSnippet.thumbnails && typeof baseSnippet.thumbnails === 'object') ? baseSnippet.thumbnails : {};

        return {
            ...(raw && typeof raw === 'object' ? raw : {}),
            id: {
                ...(raw && raw.id && typeof raw.id === 'object' ? raw.id : {}),
                kind,
                videoId,
            },
            snippet: {
                ...baseSnippet,
                title: row.title !== undefined && row.title !== null ? row.title : (baseSnippet.title || ''),
                description:
                    row.description !== undefined && row.description !== null
                        ? row.description
                        : (baseSnippet.description || ''),
                channelId: row.channel_id || baseSnippet.channelId || '',
                channelTitle: row.channel_title || baseSnippet.channelTitle || '',
                publishedAt: row.published_at || baseSnippet.publishedAt || '',
                thumbnails: {
                    ...baseThumbs,
                    high: {
                        ...(baseThumbs.high || {}),
                        url: thumbUrl,
                    },
                },
            },
            statistics:
                viewCount !== null || likeCount !== null || commentCount !== null
                    ? { viewCount, likeCount, commentCount }
                    : (raw?.statistics || null),
            viewCount,
            likeCount,
            commentCount,
            isPostCreated: Boolean(row.is_post_created) || Boolean(raw?.isPostCreated),
            postUuid: String(row.post_uuid || raw?.postUuid || ''),
            postCreatedAt: String(row.post_created_at || raw?.postCreatedAt || ''),
        };
    };

    ipcMain.handle('list-local-youtube-channels', async (_event, payload) => {
        try {
            const username = String(payload?.username || getActiveLocalUsername() || 'admin').trim() || 'admin';
            const keyword = String(payload?.keyword || '').trim().toLowerCase();
            const limit = Number(payload?.limit) > 0 ? Math.min(Number(payload.limit), 200) : 100;
            const db = getArticlesDatabase(username);

            const whereParts = ['username = ?'];
            const params = [username];
            if (keyword) {
                whereParts.push('(LOWER(channel_title) LIKE ? OR LOWER(channel_url) LIKE ? OR LOWER(channel_id) LIKE ?)');
                const likeVal = `%${keyword}%`;
                params.push(likeVal, likeVal, likeVal);
            }
            params.push(limit);

            const rows = await new Promise((resolve, reject) => {
                db.all(
                    `SELECT * FROM local_youtube_channels
                     WHERE ${whereParts.join(' AND ')}
                     ORDER BY last_scanned_at DESC, updated_at DESC
                     LIMIT ?`,
                    params,
                    (err, resultRows) => (err ? reject(err) : resolve(resultRows || [])),
                );
            });

            return {
                success: true,
                data: rows.map(formatLocalYoutubeChannelRow),
            };
        } catch (e) {
            console.error('[list-local-youtube-channels] Lỗi:', e);
            return { success: false, data: [], error: e?.message || '' };
        }
    });

    ipcMain.handle('get-local-youtube-channel-videos', async (_event, payload) => {
        try {
            const username = String(payload?.username || getActiveLocalUsername() || 'admin').trim() || 'admin';
            const rawKey = String(payload?.channelKey || '').trim();
            const rawUrl = normalizeYoutubeChannelUrl(payload?.channelUrl || '');
            const db = getArticlesDatabase(username);

            let channelRow = null;
            if (rawKey) {
                channelRow = await new Promise((resolve, reject) => {
                    db.get(
                        `SELECT * FROM local_youtube_channels
                         WHERE username = ? AND (channel_key = ? OR channel_id = ? OR uploads_playlist_id = ?)
                         ORDER BY last_scanned_at DESC
                         LIMIT 1`,
                        [username, rawKey, rawKey, rawKey],
                        (err, row) => (err ? reject(err) : resolve(row || null)),
                    );
                });
            }

            if (!channelRow && rawUrl) {
                channelRow = await new Promise((resolve, reject) => {
                    db.get(
                        `SELECT * FROM local_youtube_channels
                         WHERE username = ? AND LOWER(channel_url) = LOWER(?)
                         ORDER BY last_scanned_at DESC
                         LIMIT 1`,
                        [username, rawUrl],
                        (err, row) => (err ? reject(err) : resolve(row || null)),
                    );
                });
            }

            if (!channelRow) {
                return { success: true, channel: null, items: [] };
            }

            const videoRows = await new Promise((resolve, reject) => {
                db.all(
                    `SELECT * FROM local_youtube_videos
                     WHERE username = ? AND channel_key = ?
                     ORDER BY position ASC, published_at DESC`,
                    [username, channelRow.channel_key],
                    (err, resultRows) => (err ? reject(err) : resolve(resultRows || [])),
                );
            });

            // Đối chiếu thêm bảng local_articles để tự động đánh dấu các video đã từng được viết bài
            const articleRows = await new Promise((resolve) => {
                db.all(
                    `SELECT uuid, url, created_at FROM local_articles
                     WHERE username = ? AND url LIKE '%youtube.com/watch%'`,
                    [username],
                    (err, r) => resolve(!err && r ? r : []),
                );
            });
            const articleByVideoId = new Map();
            for (const art of articleRows) {
                const m = String(art?.url || '').match(/[?&]v=([a-zA-Z0-9_-]{6,20})/);
                if (m && m[1] && !articleByVideoId.has(m[1])) {
                    articleByVideoId.set(m[1], {
                        uuid: art.uuid || '',
                        createdAt: art.created_at || '',
                    });
                }
            }

            const formattedItems = videoRows
                .map((row) => {
                    const formatted = formatLocalYoutubeVideoRow(row);
                    if (!formatted) return null;
                    const vid = formatted.id?.videoId;
                    if (!formatted.isPostCreated && vid && articleByVideoId.has(vid)) {
                        const matchedArt = articleByVideoId.get(vid);
                        formatted.isPostCreated = true;
                        formatted.postUuid = matchedArt.uuid;
                        formatted.postCreatedAt = matchedArt.createdAt;
                    }
                    return formatted;
                })
                .filter(Boolean);

            return {
                success: true,
                channel: formatLocalYoutubeChannelRow(channelRow),
                items: formattedItems,
            };
        } catch (e) {
            console.error('[get-local-youtube-channel-videos] Lỗi:', e);
            return { success: false, channel: null, items: [], error: e?.message || '' };
        }
    });

    ipcMain.handle('save-local-youtube-channel-videos', async (_event, payload) => {
        const username = String(payload?.username || getActiveLocalUsername() || 'admin').trim() || 'admin';
        const queueKey = sanitizeUsername(username);

        return enqueueYoutubeWrite(queueKey, async () => {
            try {
                const db = getArticlesDatabase(username);
                const ch = payload?.channel || {};
                const items = Array.isArray(payload?.items) ? payload.items : [];
                const replaceAll = payload?.replaceAll !== false;
                const normalizedUrl = normalizeYoutubeChannelUrl(ch.channelUrl || '');
                const uploadsPlaylistId = String(ch.uploadsPlaylistId || '').trim();
                const firstItemSnippet = items[0]?.snippet || {};
                const channelId = String(ch.channelId || firstItemSnippet.channelId || '').trim();
                const channelTitle = String(ch.channelTitle || firstItemSnippet.channelTitle || '').trim();
                const thumbnailUrl = String(ch.thumbnailUrl || '').trim();

                const channelKey =
                    String(ch.channelKey || '').trim() ||
                    uploadsPlaylistId ||
                    channelId ||
                    normalizedUrl.toLowerCase();

                if (!channelKey || !normalizedUrl) {
                    return { success: false, error: 'Thiếu thông tin kênh YouTube cần lưu.' };
                }

                const now = new Date().toISOString();

                // Nếu trước đó kênh này đã từng được lưu bằng khóa URL khác nhưng cùng channel_id / uploads_playlist_id,
                // dọn bản ghi cũ để không bị trùng trong danh sách đề xuất.
                if (uploadsPlaylistId || channelId) {
                    const dupRows = await new Promise((resolve) => {
                        db.all(
                            `SELECT channel_key FROM local_youtube_channels
                             WHERE username = ? AND channel_key != ?
                               AND (
                                   (uploads_playlist_id != '' AND uploads_playlist_id = ?)
                                   OR (channel_id != '' AND channel_id = ?)
                                   OR LOWER(channel_url) = LOWER(?)
                               )`,
                            [username, channelKey, uploadsPlaylistId, channelId, normalizedUrl],
                            (err, rows) => resolve(!err && rows ? rows : []),
                        );
                    });
                    for (const dup of dupRows) {
                        await new Promise((resolve) => {
                            db.run(
                                'DELETE FROM local_youtube_videos WHERE username = ? AND channel_key = ?',
                                [username, dup.channel_key],
                                () => resolve(),
                            );
                        });
                        await new Promise((resolve) => {
                            db.run(
                                'DELETE FROM local_youtube_channels WHERE username = ? AND channel_key = ?',
                                [username, dup.channel_key],
                                () => resolve(),
                            );
                        });
                    }
                }

                // Deduplicate items by videoId while preserving order
                const dedupedItems = [];
                const seenVideoIds = new Set();
                for (let idx = 0; idx < items.length; idx++) {
                    const it = items[idx];
                    const vid = String(it?.id?.videoId || it?.id?.playlistId || '').trim();
                    if (!vid || seenVideoIds.has(vid)) continue;
                    seenVideoIds.add(vid);
                    dedupedItems.push({ item: it, videoId: vid, position: dedupedItems.length });
                }

                // Giữ lại trạng thái "Đã viết bài" (is_post_created, post_uuid, post_created_at) khi quét lại kênh
                const existingPostRows = await new Promise((resolve) => {
                    db.all(
                        `SELECT video_id, is_post_created, post_uuid, post_created_at
                         FROM local_youtube_videos
                         WHERE username = ? AND is_post_created = 1`,
                        [username],
                        (err, r) => resolve(!err && r ? r : []),
                    );
                });
                const writtenMap = new Map();
                for (const er of existingPostRows) {
                    if (er?.video_id) {
                        writtenMap.set(er.video_id, {
                            isPostCreated: 1,
                            postUuid: er.post_uuid || '',
                            postCreatedAt: er.post_created_at || '',
                        });
                    }
                }
                const articleRows = await new Promise((resolve) => {
                    db.all(
                        `SELECT uuid, url, created_at FROM local_articles
                         WHERE username = ? AND url LIKE '%youtube.com/watch%'`,
                        [username],
                        (err, r) => resolve(!err && r ? r : []),
                    );
                });
                for (const art of articleRows) {
                    const m = String(art?.url || '').match(/[?&]v=([a-zA-Z0-9_-]{6,20})/);
                    if (m && m[1] && !writtenMap.has(m[1])) {
                        writtenMap.set(m[1], {
                            isPostCreated: 1,
                            postUuid: art.uuid || '',
                            postCreatedAt: art.created_at || '',
                        });
                    }
                }

                await new Promise((resolve, reject) => {
                    db.serialize(() => {
                        db.run('BEGIN TRANSACTION');

                        if (replaceAll) {
                            db.run(
                                'DELETE FROM local_youtube_videos WHERE username = ? AND channel_key = ?',
                                [username, channelKey],
                            );
                        }

                        const videoStmt = db.prepare(`
                            INSERT INTO local_youtube_videos (
                                username, channel_key, video_id, kind, title, description,
                                thumbnail_url, channel_id, channel_title, published_at,
                                position, view_count, like_count, comment_count,
                                is_post_created, post_uuid, post_created_at,
                                raw_json, created_at, updated_at
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            ON CONFLICT(username, channel_key, video_id) DO UPDATE SET
                                kind = excluded.kind,
                                title = excluded.title,
                                description = excluded.description,
                                thumbnail_url = excluded.thumbnail_url,
                                channel_id = CASE WHEN excluded.channel_id != '' THEN excluded.channel_id ELSE local_youtube_videos.channel_id END,
                                channel_title = CASE WHEN excluded.channel_title != '' THEN excluded.channel_title ELSE local_youtube_videos.channel_title END,
                                published_at = CASE WHEN excluded.published_at != '' THEN excluded.published_at ELSE local_youtube_videos.published_at END,
                                position = excluded.position,
                                view_count = excluded.view_count,
                                like_count = excluded.like_count,
                                comment_count = excluded.comment_count,
                                is_post_created = CASE WHEN excluded.is_post_created = 1 THEN 1 ELSE local_youtube_videos.is_post_created END,
                                post_uuid = CASE WHEN excluded.post_uuid != '' THEN excluded.post_uuid ELSE local_youtube_videos.post_uuid END,
                                post_created_at = CASE WHEN excluded.post_created_at != '' THEN excluded.post_created_at ELSE local_youtube_videos.post_created_at END,
                                raw_json = excluded.raw_json,
                                updated_at = excluded.updated_at
                        `);

                        for (const entry of dedupedItems) {
                            const it = entry.item;
                            const sn = it.snippet || {};
                            const thumbs = sn.thumbnails || {};
                            const thumb =
                                thumbs.maxres?.url ||
                                thumbs.standard?.url ||
                                thumbs.high?.url ||
                                thumbs.medium?.url ||
                                thumbs.default?.url ||
                                `https://i.ytimg.com/vi/${entry.videoId}/hqdefault.jpg`;

                            const vc = it.viewCount !== null && it.viewCount !== undefined && !isNaN(Number(it.viewCount))
                                ? Number(it.viewCount)
                                : null;
                            const lc = it.likeCount !== null && it.likeCount !== undefined && !isNaN(Number(it.likeCount))
                                ? Number(it.likeCount)
                                : null;
                            const cc = it.commentCount !== null && it.commentCount !== undefined && !isNaN(Number(it.commentCount))
                                ? Number(it.commentCount)
                                : null;

                            const prevWritten = writtenMap.get(entry.videoId);
                            const isPostCreated = it.isPostCreated || prevWritten?.isPostCreated ? 1 : 0;
                            const postUuid = String(it.postUuid || prevWritten?.postUuid || '');
                            const postCreatedAt = String(it.postCreatedAt || prevWritten?.postCreatedAt || '');

                            videoStmt.run(
                                username,
                                channelKey,
                                entry.videoId,
                                String(it.id?.kind || 'youtube#video'),
                                String(sn.title || ''),
                                String(sn.description || ''),
                                String(thumb || ''),
                                String(sn.channelId || channelId || ''),
                                String(sn.channelTitle || channelTitle || ''),
                                String(sn.publishedAt || ''),
                                entry.position,
                                vc,
                                lc,
                                cc,
                                isPostCreated,
                                postUuid,
                                postCreatedAt,
                                JSON.stringify({
                                    ...it,
                                    isPostCreated: Boolean(isPostCreated),
                                    postUuid,
                                    postCreatedAt,
                                }),
                                now,
                                now,
                            );
                        }

                        videoStmt.finalize((finErr) => {
                            if (finErr) {
                                db.run('ROLLBACK');
                                return reject(finErr);
                            }

                            db.run(
                                `INSERT INTO local_youtube_channels (
                                    username, channel_key, channel_id, uploads_playlist_id,
                                    channel_url, channel_title, thumbnail_url, video_count,
                                    last_scanned_at, created_at, updated_at
                                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                                ON CONFLICT(username, channel_key) DO UPDATE SET
                                    channel_id = CASE WHEN excluded.channel_id != '' THEN excluded.channel_id ELSE local_youtube_channels.channel_id END,
                                    uploads_playlist_id = CASE WHEN excluded.uploads_playlist_id != '' THEN excluded.uploads_playlist_id ELSE local_youtube_channels.uploads_playlist_id END,
                                    channel_url = excluded.channel_url,
                                    channel_title = CASE WHEN excluded.channel_title != '' THEN excluded.channel_title ELSE local_youtube_channels.channel_title END,
                                    thumbnail_url = CASE WHEN excluded.thumbnail_url != '' THEN excluded.thumbnail_url ELSE local_youtube_channels.thumbnail_url END,
                                    video_count = excluded.video_count,
                                    last_scanned_at = excluded.last_scanned_at,
                                    updated_at = excluded.updated_at`,
                                [
                                    username,
                                    channelKey,
                                    channelId,
                                    uploadsPlaylistId,
                                    normalizedUrl,
                                    channelTitle,
                                    thumbnailUrl,
                                    dedupedItems.length,
                                    now,
                                    now,
                                    now,
                                ],
                                (chErr) => {
                                    if (chErr) {
                                        db.run('ROLLBACK');
                                        return reject(chErr);
                                    }
                                    db.run('COMMIT', (comErr) => (comErr ? reject(comErr) : resolve()));
                                },
                            );
                        });
                    });
                });

                const savedRow = await new Promise((resolve) => {
                    db.get(
                        'SELECT * FROM local_youtube_channels WHERE username = ? AND channel_key = ? LIMIT 1',
                        [username, channelKey],
                        (err, row) => resolve(!err ? row : null),
                    );
                });

                return {
                    success: true,
                    savedCount: dedupedItems.length,
                    channel: formatLocalYoutubeChannelRow(savedRow),
                };
            } catch (e) {
                console.error('[save-local-youtube-channel-videos] Lỗi:', e);
                return { success: false, error: e?.message || 'Không thể lưu danh sách video vào CSDL.' };
            }
        });
    });

    ipcMain.handle('update-local-youtube-video', async (_event, payload) => {
        const username = String(payload?.username || getActiveLocalUsername() || 'admin').trim() || 'admin';
        const queueKey = sanitizeUsername(username);

        return enqueueYoutubeWrite(queueKey, async () => {
            try {
                const db = getArticlesDatabase(username);
                const videoId = String(payload?.videoId || '').trim();
                const channelKey = String(payload?.channelKey || '').trim();
                if (!videoId) return { success: false, error: 'Thiếu videoId.' };

                const rows = await new Promise((resolve, reject) => {
                    db.all(`SELECT * FROM local_youtube_videos WHERE username = ? AND video_id = ?`, [username, videoId], (err, r) =>
                        err ? reject(err) : resolve(r || []),
                    );
                });

                const now = new Date().toISOString();
                if (rows.length === 0 && channelKey) {
                    const isPostCreated = payload?.isPostCreated !== undefined ? (payload.isPostCreated ? 1 : 0) : 0;
                    const postUuid = payload?.postUuid !== undefined ? String(payload.postUuid || '') : '';
                    const postCreatedAt = payload?.postCreatedAt !== undefined ? String(payload.postCreatedAt || now) : (isPostCreated ? now : '');
                    const initTitle = payload?.title !== undefined ? String(payload.title) : '';
                    const initDesc = payload?.description !== undefined ? String(payload.description) : '';
                    await new Promise((resolve, reject) => {
                        db.run(
                            `INSERT OR IGNORE INTO local_youtube_videos (
                                username, channel_key, video_id, kind, title, description,
                                is_post_created, post_uuid, post_created_at, created_at, updated_at
                            ) VALUES (?, ?, ?, 'youtube#video', ?, ?, ?, ?, ?, ?, ?)`,
                            [username, channelKey, videoId, initTitle, initDesc, isPostCreated, postUuid, postCreatedAt, now, now],
                            (err) => (err ? reject(err) : resolve()),
                        );
                    });
                    return { success: true, updated: 1 };
                }

                for (const row of rows) {
                    const nextTitle = payload?.title !== undefined ? String(payload.title) : row.title;
                    const nextDesc = payload?.description !== undefined ? String(payload.description) : row.description;
                    const nextIsPostCreated =
                        payload?.isPostCreated !== undefined
                            ? (payload.isPostCreated ? 1 : 0)
                            : Number(row.is_post_created || 0);
                    const nextPostUuid =
                        payload?.postUuid !== undefined
                            ? String(payload.postUuid || '')
                            : String(row.post_uuid || '');
                    const nextPostCreatedAt =
                        payload?.postCreatedAt !== undefined
                            ? String(payload.postCreatedAt || '')
                            : (nextIsPostCreated && !row.post_created_at ? now : String(row.post_created_at || ''));

                    let rawObj = null;
                    try {
                        if (row.raw_json) rawObj = JSON.parse(row.raw_json);
                    } catch (_e) {}
                    if (rawObj && typeof rawObj === 'object') {
                        rawObj.snippet = {
                            ...(rawObj.snippet || {}),
                            title: nextTitle,
                            description: nextDesc,
                        };
                        rawObj.isPostCreated = Boolean(nextIsPostCreated);
                        rawObj.postUuid = nextPostUuid;
                        rawObj.postCreatedAt = nextPostCreatedAt;
                    }
                    await new Promise((resolve, reject) => {
                        db.run(
                            `UPDATE local_youtube_videos
                             SET title = ?, description = ?,
                                 is_post_created = ?, post_uuid = ?, post_created_at = ?,
                                 raw_json = ?, updated_at = ?
                             WHERE username = ? AND channel_key = ? AND video_id = ?`,
                            [
                                nextTitle,
                                nextDesc,
                                nextIsPostCreated,
                                nextPostUuid,
                                nextPostCreatedAt,
                                rawObj ? JSON.stringify(rawObj) : row.raw_json,
                                now,
                                username,
                                row.channel_key,
                                videoId,
                            ],
                            (err) => (err ? reject(err) : resolve()),
                        );
                    });
                }

                return { success: true, updated: rows.length };
            } catch (e) {
                console.error('[update-local-youtube-video] Lỗi:', e);
                return { success: false, error: e?.message || '' };
            }
        });
    });

    ipcMain.handle('delete-local-youtube-channel', async (_event, payload) => {
        const username = String(payload?.username || getActiveLocalUsername() || 'admin').trim() || 'admin';
        const queueKey = sanitizeUsername(username);

        return enqueueYoutubeWrite(queueKey, async () => {
            try {
                const db = getArticlesDatabase(username);
                const channelKey = String(payload?.channelKey || '').trim();
                if (!channelKey) return { success: false, error: 'Thiếu channelKey.' };

                await new Promise((resolve, reject) => {
                    db.serialize(() => {
                        db.run('BEGIN TRANSACTION');
                        db.run(
                            'DELETE FROM local_youtube_videos WHERE username = ? AND channel_key = ?',
                            [username, channelKey],
                        );
                        db.run(
                            'DELETE FROM local_youtube_channels WHERE username = ? AND channel_key = ?',
                            [username, channelKey],
                            (err) => {
                                if (err) {
                                    db.run('ROLLBACK');
                                    return reject(err);
                                }
                                db.run('COMMIT', (comErr) => (comErr ? reject(comErr) : resolve()));
                            },
                        );
                    });
                });

                return { success: true };
            } catch (e) {
                console.error('[delete-local-youtube-channel] Lỗi:', e);
                return { success: false, error: e?.message || '' };
            }
        });
    });
}

module.exports = {
    registerLocalArticlesHandlers,
    getArticlesDatabase,
    getArticlesDbPath,
    getLocalArticlesDir,
    encryptContent,
    decryptContent
};

export const POLICY_CONSENT_VERSION = '2026-12-14';
export const POLICY_CONSENT_STORAGE_KEY = 'ai_type_policy_consent_map_v1';

export interface PolicyConsentEntry {
    accepted: boolean;
    version: string;
    acceptedAt: string;
    account?: string;
    consentLogId?: number;
    recordedOnServer?: boolean;
}

export function getConsentDeviceLabel(): string {
    try {
        const ua = String(navigator?.userAgent || '').toLowerCase();
        let os = 'Desktop';
        if (ua.includes('windows')) os = 'Windows';
        else if (ua.includes('mac os') || ua.includes('macintosh')) os = 'macOS';
        else if (ua.includes('linux')) os = 'Linux';
        const isElectron = !!(window as any)?.electron;
        return isElectron ? `AI.Type Desktop (${os})` : `Trình duyệt (${os})`;
    } catch (_) {
        return 'AI.Type Desktop';
    }
}

const POLICY_ROUTE_PREFIXES = [
    '/policy',
    '/privacy-policy',
    '/chinh-sach-mua-hang',
    '/chinh-sach-giao-nhan',
    '/chinh-sach-bao-hanh',
    '/dieu-khoan-su-dung',
];

const AUTH_ROUTE_PREFIXES = [
    '/sign-in',
    '/sign-out',
    '/sign-up',
    '/forgot-password',
    '/reset-password',
    '/confirmation-required',
    '/unlock-session',
];

function stripQueryAndHash(rawUrl: string): string {
    return String(rawUrl || '')
        .split('?')[0]
        .split('#')[0]
        .trim()
        .toLowerCase();
}

export function isPolicyRoute(rawUrl: string): boolean {
    const clean = stripQueryAndHash(rawUrl);
    if (!clean) return false;
    return POLICY_ROUTE_PREFIXES.some(
        (prefix) => clean === prefix || clean.startsWith(`${prefix}/`),
    );
}

export function isAuthRoute(rawUrl: string): boolean {
    const clean = stripQueryAndHash(rawUrl);
    if (!clean) return false;
    return AUTH_ROUTE_PREFIXES.some(
        (prefix) => clean === prefix || clean.startsWith(`${prefix}/`),
    );
}

export function normalizeConsentAccountKey(userOrKey: any): string {
    if (!userOrKey) return 'default';
    if (typeof userOrKey === 'string') {
        const s = userOrKey.trim().toLowerCase();
        return s || 'default';
    }
    const candidate =
        userOrKey.email || userOrKey.username || userOrKey.name || userOrKey.id || '';
    const normalized = String(candidate).trim().toLowerCase();
    return normalized || 'default';
}

function readConsentMap(): Record<string, PolicyConsentEntry> {
    try {
        const raw = localStorage.getItem(POLICY_CONSENT_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
}

function writeConsentMap(map: Record<string, PolicyConsentEntry>): void {
    try {
        localStorage.setItem(POLICY_CONSENT_STORAGE_KEY, JSON.stringify(map));
    } catch (_) {}
}

export function hasAcceptedPolicies(userOrKey?: any): boolean {
    const map = readConsentMap();
    const key = normalizeConsentAccountKey(userOrKey);
    const entry = map[key];
    if (entry?.accepted === true && entry?.version === POLICY_CONSENT_VERSION) {
        return true;
    }
    // Kiểm tra thêm theo tên/email thay thế nếu đối tượng user có cả 2 trường
    if (userOrKey && typeof userOrKey === 'object') {
        const altKeys = [userOrKey.email, userOrKey.name, userOrKey.id]
            .map((v) => String(v || '').trim().toLowerCase())
            .filter(Boolean);
        for (const ak of altKeys) {
            const altEntry = map[ak];
            if (altEntry?.accepted === true && altEntry?.version === POLICY_CONSENT_VERSION) {
                return true;
            }
        }
    }
    return false;
}

export function recordPolicyAcceptance(
    userOrKey?: any,
    extra?: { consentLogId?: number; recordedOnServer?: boolean; acceptedAt?: string },
): PolicyConsentEntry {
    const map = readConsentMap();
    const key = normalizeConsentAccountKey(userOrKey);
    const entry: PolicyConsentEntry = {
        accepted: true,
        version: POLICY_CONSENT_VERSION,
        acceptedAt: extra?.acceptedAt || new Date().toISOString(),
        account: key,
        ...(extra?.consentLogId ? { consentLogId: extra.consentLogId } : {}),
        ...(extra?.recordedOnServer ? { recordedOnServer: true } : {}),
    };
    map[key] = entry;
    if (userOrKey && typeof userOrKey === 'object') {
        const altKeys = [userOrKey.email, userOrKey.name, userOrKey.id]
            .map((v) => String(v || '').trim().toLowerCase())
            .filter(Boolean);
        for (const ak of altKeys) {
            map[ak] = entry;
        }
    }
    writeConsentMap(map);
    return entry;
}

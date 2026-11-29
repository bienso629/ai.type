import Base64 from 'crypto-js/enc-base64';
import HmacSHA256 from 'crypto-js/hmac-sha256';
import Utf8 from 'crypto-js/enc-utf8';

// -----------------------------------------------------------------------------------------------------
// @ AUTH UTILITIES
//
// Methods are derivations of the Auth0 Angular-JWT helper service methods
// https://github.com/auth0/angular2-jwt
// -----------------------------------------------------------------------------------------------------

export type LicenseInvalidReason = 'ok' | 'missing' | 'mismatch' | 'invalid' | 'free' | 'expired';

export interface LicenseEvaluation {
    valid: boolean;
    reason: LicenseInvalidReason;
    isFree: boolean;
    isExpired: boolean;
    expirationDate: Date | null;
    parsed: any | null;
}

export class AuthUtils {
    private static readonly _secret: any = 'sh-0hPYnFVwEa5ydU9zWP9ET3BlbkFJeb81DqndysS0Zun3pOmK';

    /**
     * Constructor
     */
    constructor() { }

    // -----------------------------------------------------------------------------------------------------
    // @ Public methods
    // -----------------------------------------------------------------------------------------------------

    /**
     * Is token expired?
     *
     * @param token
     * @param offsetSeconds
     */
    static isTokenExpired(token: string, offsetSeconds?: number): boolean {
        // Return if there is no token
        if (!token || token === '') {
            return true;
        }

        // Get the expiration date
        const date = this._getTokenExpirationDate(token);

        offsetSeconds = offsetSeconds || 0;

        if (date === null) {
            return true;
        }

        // Check if the token is expired
        return !(date.valueOf() > new Date().valueOf() + offsetSeconds * 1000);
    }

    // -----------------------------------------------------------------------------------------------------
    // @ Private methods
    // -----------------------------------------------------------------------------------------------------

    /**
     * Base64 decoder
     * Credits: https://github.com/atk
     *
     * @param str
     * @public
     */
    public static _b64decode(str: string): string {
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
        let output = '';

        str = String(str).replace(/=+$/, '');

        if (str.length % 4 === 1) {
            throw new Error(
                '\'atob\' failed: The string to be decoded is not correctly encoded.'
            );
        }

        /* eslint-disable */
        for (
            // initialize result and counters
            let bc = 0, bs: any, buffer: any, idx = 0;
            // get next character
            (buffer = str.charAt(idx++));
            // character found in table? initialize bit storage and add its ascii value;
            ~buffer &&
                (
                    (bs = bc % 4 ? bs * 64 + buffer : buffer),
                    // and if not first of each 4 characters,
                    // convert the first 8 bits to one ascii character
                    bc++ % 4
                )
                ? (output += String.fromCharCode(255 & (bs >> ((-2 * bc) & 6))))
                : 0
        ) {
            // try to find character in table (0-63, not found => -1)
            buffer = chars.indexOf(buffer);
        }
        /* eslint-enable */

        return output;
    }

    /**
     * Base64 unicode decoder
     *
     * @param str
     * @public
     */
    public static _b64DecodeUnicode(str: any): string {
        return decodeURIComponent(
            Array.prototype.map
                .call(this._b64decode(str), (c: any) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
                .join('')
        );
    }

    /**
     * URL Base 64 decoder
     *
     * @param str
     * @public
     */
    public static _urlBase64Decode(str: string): string {
        let output = str.replace(/-/g, '+').replace(/_/g, '/');

        switch (output.length % 4) {
            case 0:
                {
                    break;
                }
            case 2:
                {
                    output += '==';
                    break;
                }
            case 3:
                {
                    output += '=';
                    break;
                }
            default:
                {
                    throw Error('Illegal base64url string!');
                }
        }

        return this._b64DecodeUnicode(output);
    }

    /**
     * Decode token
     *
     * @param token
     * @public
     */
    public static _decodeToken(token: string): any {
        // Return if there is no token
        if (!token) {
            return null;
        }

        // Split the token
        const parts = token.split('.');

        if (parts.length !== 3) {
            throw new Error('The inspected token doesn\'t appear to be a JWT. Check to make sure it has three parts and see https://jwt.io for more.');
        }

        // Decode the token using the Base64 decoder
        const decoded = this._urlBase64Decode(parts[1]);

        if (!decoded) {
            throw new Error('Cannot decode the token.');
        }

        return JSON.parse(decoded);
    }

    /**
     * Get token expiration date
     *
     * @param token
     * @public
     */
    public static _getTokenExpirationDate(token: string): Date | null {
        // Get the decoded token
        const decodedToken = this._decodeToken(token);

        // Return if the decodedToken doesn't have an 'exp' field
        if (!decodedToken.hasOwnProperty('exp')) {
            return null;
        }

        // Convert the expiration date
        const date = new Date(0);
        date.setUTCSeconds(decodedToken.exp);

        return date;
    }

    // -----------------------------------------------------------------------------------------------------
    // @ public methods
    // -----------------------------------------------------------------------------------------------------

    /**
     * Return base64 encoded version of the given string
     *
     * @param source
     * @public
     */
    public static _base64url(source: any): string {
        // Encode in classical base64
        let encodedSource = Base64.stringify(source);

        // Remove padding equal characters
        encodedSource = encodedSource.replace(/=+$/, '');

        // Replace characters according to base64url specifications
        encodedSource = encodedSource.replace(/\+/g, '-');
        encodedSource = encodedSource.replace(/\//g, '_');

        // Return the base64 encoded string
        return encodedSource;
    }

    /**
     * Generates a JWT token using CryptoJS library.
     *
     * This generator is for mocking purposes only and it is NOT
     * safe to use it in production frontend applications!
     *
     * @public
     */
    public static _generateJWTToken(user?: any): string {
        // Define token header
        const header = {
            alg: 'HS256',
            typ: 'JWT'
        };

        // Calculate the issued at and expiration dates
        const date = new Date();
        const iat = Math.floor(date.getTime() / 1000);
        const exp = Math.floor((date.setDate(date.getDate() + 7)) / 1000);

        // Define token payload
        const payload = {
            iat: iat,
            iss: 'ai.type',
            exp: exp,
            user: user || null
        };

        // Stringify and encode the header
        const stringifiedHeader = Utf8.parse(JSON.stringify(header));
        const encodedHeader = this._base64url(stringifiedHeader);

        // Stringify and encode the payload
        const stringifiedPayload = Utf8.parse(JSON.stringify(payload));
        const encodedPayload = this._base64url(stringifiedPayload);

        // Sign the encoded header and mock-api
        let signature: any = encodedHeader + '.' + encodedPayload;
        signature = HmacSHA256(signature, this._secret);
        signature = this._base64url(signature);

        // Build and return the token
        return encodedHeader + '.' + encodedPayload + '.' + signature;
    }

    /**
     * Verify the given token
     *
     * @param token
     * @public
     */
    public static _verifyJWTToken(token: string): boolean {
        // Split the token into parts
        const parts = token.split('.');
        const header = parts[0];
        const payload = parts[1];
        const signature = parts[2];
        const data = HmacSHA256(header + '.' + payload, this._secret);

        // Re-sign and encode the header and payload using the secret
        const signatureCheck = this._base64url(data);

        // Verify that the resulting signature is valid
        return (signature === signatureCheck);
    }

    /**
     * Generates a JWT token using CryptoJS library.
     *
     * This generator is for mocking purposes only and it is NOT
     * safe to use it in production frontend applications!
     *
     * @public
     */
    public static _generateActiveInfo(data: any, deviceUUID: string): string {
        // Define token header
        const header = {
            alg: 'HS256',
            typ: 'JWT'
        };

        // Calculate the issued at and expiration dates
        let date: Date;
        if (typeof data.expirationDate === 'number') {
            date = new Date(data.expirationDate > 1e11 ? data.expirationDate : data.expirationDate * 1000);
        } else if (typeof data.expirationDate === 'string') {
            date = new Date(data.expirationDate);
            if (isNaN(date.getTime())) {
                const parts = data.expirationDate.split(/[\/\- :]/);
                if (parts.length >= 3) {
                    // Try DD/MM/YYYY
                    date = new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0]));
                }
            }
        } else {
            date = new Date();
        }

        if (isNaN(date.getTime())) {
            date = new Date();
            date.setDate(date.getDate() + 30);
        }

        const iat = Math.floor(Date.now() / 1000);
        const exp = Math.floor((date.getTime() + 7 * 24 * 60 * 60 * 1000) / 1000);

        // Define token payload
        const payload = {
            iat: iat,
            iss: 'ai.type',
            exp: exp,
            user: data
        };

        // Stringify and encode the header
        const stringifiedHeader = Utf8.parse(JSON.stringify(header));
        const encodedHeader = this._base64url(stringifiedHeader);

        // Stringify and encode the payload
        const stringifiedPayload = Utf8.parse(JSON.stringify(payload));
        const encodedPayload = this._base64url(stringifiedPayload);

        // Sign the encoded header and mock-api
        let signature: any = encodedHeader + '.' + encodedPayload;
        signature = HmacSHA256(signature, deviceUUID);
        signature = this._base64url(signature);

        // Build and return the token
        return encodedHeader + '.' + encodedPayload + '.' + signature;
    }

    /**
     * Verify the given token
     *
     * @param token
     * @public
     */
    public static _verifyActiveInfo(token: string, deviceUUID: string): boolean {
        // Split the token into parts
        const parts = token.split('.');
        const header = parts[0];
        const payload = parts[1];
        const signature = parts[2];
        const data = HmacSHA256(header + '.' + payload, deviceUUID);

        // Re-sign and encode the header and payload using the secret
        const signatureCheck = this._base64url(data);

        // Verify that the resulting signature is valid
        return (signature === signatureCheck);
    }

    /**
     * Verify the given token
     *
     * @param token
     * @public
     */
    public static _getActiveInfo(token: string): any {
        // Return if there is no token
        if (!token) {
            return null;
        }

        // Split the token
        const parts = token.split('.');

        if (parts.length !== 3) {
            throw new Error('The inspected token doesn\'t appear to be a JWT. Check to make sure it has three parts and see https://jwt.io for more.');
        }

        // Decode the token using the Base64 decoder
        const decoded = this._urlBase64Decode(parts[1]);

        if (!decoded) {
            throw new Error('Cannot decode the token.');
        }

        return JSON.parse(decoded);
    }

    /**
     * Parse expirationDate từ payload license (hỗ trợ epoch ms/s, ISO string, DD/MM/YYYY [HH:mm[:ss]])
     */
    public static parseLicenseExpirationDate(rawExpiration: any): Date | null {
        if (rawExpiration === null || rawExpiration === undefined || rawExpiration === '') {
            return null;
        }
        if (rawExpiration instanceof Date) {
            return isNaN(rawExpiration.getTime()) ? null : rawExpiration;
        }
        if (typeof rawExpiration === 'number') {
            if (!Number.isFinite(rawExpiration) || rawExpiration <= 0) {
                return null;
            }
            const date = new Date(rawExpiration > 1e11 ? rawExpiration : rawExpiration * 1000);
            return isNaN(date.getTime()) ? null : date;
        }
        if (typeof rawExpiration === 'string') {
            const trimmed = rawExpiration.trim();
            if (!trimmed) {
                return null;
            }
            if (/^\d+$/.test(trimmed)) {
                const num = Number(trimmed);
                if (!Number.isFinite(num) || num <= 0) {
                    return null;
                }
                const date = new Date(num > 1e11 ? num : num * 1000);
                return isNaN(date.getTime()) ? null : date;
            }
            // Hỗ trợ định dạng DD/MM/YYYY hoặc DD/MM/YYYY HH:mm[:ss]
            const dmyMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
            if (dmyMatch) {
                const day = Number(dmyMatch[1]);
                const month = Number(dmyMatch[2]) - 1;
                const year = Number(dmyMatch[3]);
                const hasTime = dmyMatch[4] !== undefined;
                const hours = hasTime ? Number(dmyMatch[4]) : 23;
                const minutes = hasTime ? Number(dmyMatch[5]) : 59;
                const seconds = hasTime ? Number(dmyMatch[6] || 0) : 59;
                const ms = hasTime ? 0 : 999;
                const date = new Date(year, month, day, hours, minutes, seconds, ms);
                return isNaN(date.getTime()) ? null : date;
            }
            const date = new Date(trimmed);
            return isNaN(date.getTime()) ? null : date;
        }
        return null;
    }

    /**
     * Kiểm tra payload đã giải mã có phải bản miễn phí hoặc thiếu thông tin kích hoạt hợp lệ không
     */
    public static isFreeOrInvalidLicensePayload(parsed: any): boolean {
        if (!parsed || !parsed.user) {
            return true;
        }
        const user = parsed.user;
        const appId = String(user.appId || parsed.appId || '').toLowerCase();
        const plan = String(user.plan || user.type || parsed.plan || parsed.type || '').toLowerCase();
        const customerName = String(user.info?.customerName || '').toLowerCase();

        // 1. Kiểm tra từ khóa free trực tiếp
        if (appId.includes('free') || plan.includes('free') || customerName.includes('miễn phí') || customerName.includes('free')) {
            return true;
        }

        // 2. Phải có email khách hàng hợp lệ (không phải rỗng, không phải '0', có chứa '@')
        const customerEmail = String(user.info?.email || '').trim().toLowerCase();
        if (!customerEmail || customerEmail === '0' || customerEmail === 'null' || !customerEmail.includes('@')) {
            return true;
        }

        // 3. Phải có licenseKey hoặc appToken
        if (!user.licenseKey && !user.appToken) {
            return true;
        }

        return false;
    }

    /**
     * Đánh giá toàn diện trạng thái license key (chưa kích hoạt / miễn phí / sai tài khoản / hết hạn / hợp lệ).
     * Kiểm tra chính xác theo user.expirationDate (không dùng grace +7 ngày của JWT exp).
     */
    public static evaluateActiveInfo(
        activeInfoStr: string | null | undefined,
        options?: {
            tokenMismatch?: any;
            currentIdentifiers?: string[];
            nowMs?: number;
        }
    ): LicenseEvaluation {
        const nowMs = typeof options?.nowMs === 'number' ? options.nowMs : Date.now();
        const tokenMismatch = options?.tokenMismatch;

        if (tokenMismatch === true || tokenMismatch === 'true') {
            return {
                valid: false,
                reason: 'mismatch',
                isFree: true,
                isExpired: false,
                expirationDate: null,
                parsed: null
            };
        }

        if (!activeInfoStr || activeInfoStr === 'null' || activeInfoStr === 'undefined' || typeof activeInfoStr !== 'string') {
            return {
                valid: false,
                reason: 'missing',
                isFree: true,
                isExpired: false,
                expirationDate: null,
                parsed: null
            };
        }

        let parsed: any = null;
        try {
            parsed = this._getActiveInfo(activeInfoStr);
        } catch (_) {
            parsed = null;
        }

        if (!parsed || !parsed.user) {
            return {
                valid: false,
                reason: 'invalid',
                isFree: true,
                isExpired: false,
                expirationDate: null,
                parsed: null
            };
        }

        const userObj = parsed.user;
        const currentIdentifiers = (options?.currentIdentifiers || [])
            .filter((val) => typeof val === 'string' && val.trim().length > 0)
            .map((v) => v.trim().toLowerCase());

        if (currentIdentifiers.length > 0) {
            const activeOwners = [
                userObj?.username,
                userObj?.name,
                userObj?.email,
                userObj?.info?.customerName,
                userObj?.info?.email,
            ]
                .filter((val) => typeof val === 'string' && val.trim().length > 0)
                .map((v: string) => v.trim().toLowerCase());

            const hasValidKey = !!(userObj?.licenseKey || userObj?.appToken);
            const isMatch =
                hasValidKey ||
                activeOwners.length === 0 ||
                currentIdentifiers.some((id) => activeOwners.includes(id));

            if (!isMatch) {
                return {
                    valid: false,
                    reason: 'mismatch',
                    isFree: true,
                    isExpired: false,
                    expirationDate: null,
                    parsed: null
                };
            }
        }

        const isFree = this.isFreeOrInvalidLicensePayload(parsed);

        const rawExpiration = userObj.expirationDate;
        let expirationDate: Date | null = null;
        if (rawExpiration !== null && rawExpiration !== undefined && rawExpiration !== '') {
            expirationDate = this.parseLicenseExpirationDate(rawExpiration);
        } else {
            try {
                expirationDate = this._getTokenExpirationDate(activeInfoStr);
            } catch (_) {
                expirationDate = null;
            }
        }

        const isExpired = !expirationDate || expirationDate.getTime() <= nowMs;

        if (isFree) {
            return {
                valid: false,
                reason: 'free',
                isFree: true,
                isExpired,
                expirationDate,
                parsed
            };
        }

        if (isExpired) {
            return {
                valid: false,
                reason: 'expired',
                isFree: false,
                isExpired: true,
                expirationDate,
                parsed
            };
        }

        return {
            valid: true,
            reason: 'ok',
            isFree: false,
            isExpired: false,
            expirationDate,
            parsed
        };
    }

    /**
     * Is license key expired?
     * Kiểm tra trực tiếp theo user.expirationDate (không cộng grace 7 ngày của JWT exp).
     *
     * @param token
     * @param offsetSeconds
     */
    static isLicenseKeyExpired(token: string, offsetSeconds?: number): boolean {
        if (!token || token === '') {
            return true;
        }

        offsetSeconds = offsetSeconds || 0;
        const evaluation = this.evaluateActiveInfo(token, {
            nowMs: Date.now() + offsetSeconds * 1000
        });

        return evaluation.isExpired || !evaluation.expirationDate;
    }
}

import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import * as CryptoTS from 'crypto-ts';

@Injectable({
    providedIn: 'root',
    
})
export class HelperService {
    public openChatGPTWithSEO$ = new Subject<{ question?: string, answer?: string, loading?: boolean, goiy?: string, attachedFile?: any }>();

    constructor() {}

    public textToNumber(text: string): number {
        return text
            .split('')
            .map((c) => c.charCodeAt(0))
            .reduce((a, b) => a + b, 0);
    }

    public generateNanoId(size: number = 10): string {
        const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz-';
        let id = '';
        if (typeof window !== 'undefined' && window.crypto && window.crypto.getRandomValues) {
            const bytes = new Uint8Array(size);
            window.crypto.getRandomValues(bytes);
            for (let i = 0; i < size; i++) {
                id += alphabet[bytes[i] & 63];
            }
        } else {
            for (let i = 0; i < size; i++) {
                id += alphabet[Math.floor(Math.random() * alphabet.length)];
            }
        }
        return id;
    }

    public updateStatistics(field: string, increment: number): void {
        let statistics = localStorage.getItem('statistics');
        let statistics_ai_writer = statistics
            ? JSON.parse(statistics)
            : {
                  done: 0,
                  money: 0,
                  archives: 0,
                  writing: 0,
                  chatgpt: 0,
                  wp2md: 0,
                  faceposts: 0,
                  links: 0,
              };

        statistics_ai_writer[field] += increment;
        localStorage.setItem(
            'statistics',
            JSON.stringify(statistics_ai_writer),
        );
    }

    private _sanitizeJsonCandidate(raw: string): string {
        let s = String(raw || '').trim();
        // Remove invalid escape characters like \_
        s = s.replace(/\\(?!["\\/bfnrtu])/g, '\\\\');
        // Remove trailing commas
        s = s.replace(/,\s*([}\]])/g, '$1');
        // Remove control characters
        s = s.replace(/[\u0000-\u001F]+/g, '');
        return s;
    }

    private _tryParseJsonCandidate(raw: string): { ok: boolean; value?: any; err?: any } {
        try {
            return { ok: true, value: JSON.parse(this._sanitizeJsonCandidate(raw)) };
        } catch (err) {
            return { ok: false, err };
        }
    }

    private _extractBalancedJsonBlocks(text: string): string[] {
        const blocks: string[] = [];
        const n = text.length;
        let i = 0;

        while (i < n) {
            const ch = text[i];
            if (ch !== '{' && ch !== '[') {
                i++;
                continue;
            }

            const stack: string[] = [ch === '{' ? '}' : ']'];
            let inString = false;
            let escaped = false;
            let j = i + 1;
            let closedAt = -1;

            while (j < n && stack.length > 0) {
                const c = text[j];
                if (inString) {
                    if (escaped) {
                        escaped = false;
                    } else if (c === '\\') {
                        escaped = true;
                    } else if (c === '"') {
                        inString = false;
                    }
                } else {
                    if (c === '"') {
                        inString = true;
                    } else if (c === '{') {
                        stack.push('}');
                    } else if (c === '[') {
                        stack.push(']');
                    } else if (c === '}' || c === ']') {
                        if (stack[stack.length - 1] === c) {
                            stack.pop();
                            if (stack.length === 0) {
                                closedAt = j;
                                break;
                            }
                        } else {
                            break;
                        }
                    }
                }
                j++;
            }

            if (closedAt !== -1) {
                blocks.push(text.substring(i, closedAt + 1));
                i = closedAt + 1;
            } else {
                i++;
            }
        }

        return blocks;
    }

    public safeJsonParseFromAI(text: string): any {
        try {
            if (!text) throw new Error('Empty AI response');

            const rawTrimmed = text.trim();

            // 1. Fast path: thử bóc toàn bộ chuỗi theo cách chuẩn trước
            let jsonText = rawTrimmed
                .replace(/```json/gi, '')
                .replace(/```/g, '')
                .trim();

            const firstBrace = jsonText.indexOf('{');
            const firstBracket = jsonText.indexOf('[');
            const start =
                firstBrace !== -1 && firstBracket !== -1
                    ? Math.min(firstBrace, firstBracket)
                    : Math.max(firstBrace, firstBracket);

            let primarySlice = jsonText;
            if (start !== -1) {
                const isArray = jsonText[start] === '[';
                const endChar = isArray ? ']' : '}';
                const end = jsonText.lastIndexOf(endChar);
                primarySlice =
                    end !== -1 && end >= start
                        ? jsonText.substring(start, end + 1)
                        : jsonText.substring(start);
            }

            const fastRes = this._tryParseJsonCandidate(primarySlice);
            if (fastRes.ok) {
                return fastRes.value;
            }

            // 2. Fallback 1: Nếu response có chứa khối markdown ```json ... ``` hoàn chỉnh
            // (VD dính đoạn stream dở dang từ lượt trước rồi mới tới khối ```json``` ở lượt sau), ưu tiên khối cuối cùng hợp lệ
            const fencedMatches = Array.from(
                rawTrimmed.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi),
            );
            for (let k = fencedMatches.length - 1; k >= 0; k--) {
                const candidate = (fencedMatches[k][1] || '').trim();
                if (!candidate) continue;
                const parsed = this._tryParseJsonCandidate(candidate);
                if (parsed.ok) {
                    return parsed.value;
                }
            }

            // 3. Fallback 2: Quét tất cả các khối JSON cân bằng dấu ngoặc trong chuỗi, ưu tiên khối hoàn chỉnh cuối cùng
            const balancedBlocks = this._extractBalancedJsonBlocks(jsonText);
            for (let k = balancedBlocks.length - 1; k >= 0; k--) {
                const parsed = this._tryParseJsonCandidate(balancedBlocks[k]);
                if (parsed.ok) {
                    return parsed.value;
                }
            }

            throw fastRes.err;
        } catch (err: any) {
            console.error('AI JSON parse failed');
            console.error('Original:', text);
            throw new Error(`${err.message} | RAW: ${text.substring(0, 150)}`);
        }
    }

    public encrypt(object: object, key: string): String {
        const ciphertext = CryptoTS.AES.encrypt(
            JSON.stringify(object),
            key,
        ).toString();
        return ciphertext;
    }

    public decrypt(hashed: string, key: string): Object {
        const byte = CryptoTS.AES.decrypt(hashed, key);
        const decryptedData = JSON.parse(byte.toString(CryptoTS.enc.Utf8));

        return decryptedData;
    }
}

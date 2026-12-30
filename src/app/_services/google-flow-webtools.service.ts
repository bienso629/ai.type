import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import {
    isNativeElectronEnv,
    isRemoteBridgeEnabled,
    resolveRemoteMediaUrl,
} from 'app/core/services/remote-bridge.client';
import { isGoogleFlowAiWatermarkEnabled } from 'app/_services/user-settings.service';

export interface FlowBackgroundTaskState {
    isBusy: boolean;
    mode: 'image' | 'video' | '';
    projectName: string;
    statusText: string;
    lastFinishedMessage: string;
    error: string;
    updatedAt: number;
}

export interface FlowReferenceImageInput {
    base64: string;
    mimeType: string;
    fileName?: string;
    role?: 'style' | 'continuity' | 'character' | 'start_frame' | 'reference';
    label?: string;
}

export interface FlowCharacterRegistrationInput {
    name: string;
    description?: string;
    base64?: string;
    mimeType?: string;
    fileName?: string;
}

export interface FlowGenerateImageParams {
    prompt: string;
    aspectRatio: '9:16' | '16:9' | '1:1' | '4:3' | '3:4';
    referenceImages?: FlowReferenceImageInput[];
    characters?: FlowCharacterRegistrationInput[];
    styleDescription?: string;
    projectKey?: string;
    projectName?: string;
    savedProjectUrl?: string;
    onStatus?: (msg: string) => void;
    isCancelled?: () => boolean;
}

export interface FlowGenerateImageResult {
    base64: string;
    dataUrl: string;
    mimeType: string;
    mediaUrl: string;
    projectUrl?: string;
    projectName?: string;
}

export interface FlowGenerateVideoParams {
    prompt: string;
    aspectRatio: '9:16' | '16:9';
    durationSec?: number;
    voiceName?: string;
    referenceImages?: FlowReferenceImageInput[];
    characters?: FlowCharacterRegistrationInput[];
    styleDescription?: string;
    videoSubMode?: 'ingredients' | 'frames';
    projectKey?: string;
    projectName?: string;
    savedProjectUrl?: string;
    onStatus?: (msg: string) => void;
    isCancelled?: () => boolean;
}

export interface FlowGenerateVideoResult {
    localPath: string;
    videoUrl: string;
    mimeType: string;
    durationSec: number;
    appliedDurationSec?: number;
    durationMessage?: string;
    voiceAttached?: boolean;
    voiceMessage?: string;
    projectUrl?: string;
    projectName?: string;
}

interface FlowSavedProjectEntry {
    url: string;
    title: string;
    updatedAt: string;
}

@Injectable({
    providedIn: 'root',
})
export class GoogleFlowWebToolsService {
    private static readonly KNOWN_FLOW_VOICES: ReadonlyMap<string, { name: string; desc: string }> = new Map(
        [
            { name: 'Achernar', desc: 'Female, soft, high pitch' },
            { name: 'Aoede', desc: 'Female, breezy, mid pitch' },
            { name: 'Autonoe', desc: 'Female, bright, mid pitch' },
            { name: 'Callirrhoe', desc: 'Female, easy-going, mid pitch' },
            { name: 'Despina', desc: 'Female, smooth, mid pitch' },
            { name: 'Erinome', desc: 'Female, clear' },
            { name: 'Gacrux', desc: 'Female, mature' },
            { name: 'Kore', desc: 'Female, firm' },
            { name: 'Laomedeia', desc: 'Female, upbeat' },
            { name: 'Leda', desc: 'Female, youthful' },
            { name: 'Pulcherrima', desc: 'Female, forward' },
            { name: 'Sulafat', desc: 'Female, warm' },
            { name: 'Vindemiatrix', desc: 'Female, gentle' },
            { name: 'Zephyr', desc: 'Female, bright' },
            { name: 'Achird', desc: 'Male, friendly, mid pitch' },
            { name: 'Algenib', desc: 'Male, gravelly, low pitch' },
            { name: 'Algieba', desc: 'Male, easy-going, mid-low pitch' },
            { name: 'Alnilam', desc: 'Male, firm, mid-low pitch' },
            { name: 'Charon', desc: 'Male, informative, lower pitch' },
            { name: 'Enceladus', desc: 'Male, breathy, lower pitch' },
            { name: 'Fenrir', desc: 'Male, excitable' },
            { name: 'Iapetus', desc: 'Male, clear' },
            { name: 'Orus', desc: 'Male, firm' },
            { name: 'Puck', desc: 'Male, upbeat' },
            { name: 'Rasalgethi', desc: 'Male, informative' },
            { name: 'Sadachbia', desc: 'Male, lively' },
            { name: 'Sadaltager', desc: 'Male, knowledgeable' },
            { name: 'Schedar', desc: 'Male, even' },
            { name: 'Umbriel', desc: 'Male, easy-going' },
            { name: 'Zubenelgenubi', desc: 'Male, casual' },
        ].map((v) => [v.name.toLowerCase(), v]),
    );

    private resolveFlowVoiceInfo(
        explicit?: string,
        promptText?: string,
    ): { name: string; desc: string } | null {
        const direct = String(explicit || '').trim();
        if (direct) {
            const matched = GoogleFlowWebToolsService.KNOWN_FLOW_VOICES.get(direct.toLowerCase());
            if (matched) return matched;
        }
        const rawPrompt = String(promptText || '');
        const match = rawPrompt.match(/\[Voice:\s*([^\-\]\r\n"]+?)(?:\s*-\s*|\s*\])/i);
        if (match?.[1]) {
            const candidate = match[1].trim().toLowerCase();
            const matched = GoogleFlowWebToolsService.KNOWN_FLOW_VOICES.get(candidate);
            if (matched) return matched;
        }
        return null;
    }

    private async attachFlowVoiceIngredient(
        webview: any,
        voiceName: string,
        onStatus?: (msg: string) => void,
    ): Promise<{ attached: boolean; message?: string }> {
        if (!voiceName) return { attached: false };
        onStatus?.(`Đang gắn giọng đọc Google Flow "${voiceName}" vào câu lệnh...`);

        const pickerRootJs = `
            const getPickerRoot = () => {
                const panes = Array.from(document.querySelectorAll('.cdk-overlay-pane, [role="dialog"]'))
                    .filter(p => {
                        const st = window.getComputedStyle(p);
                        if (st.display === 'none' || st.visibility === 'hidden') return false;
                        return /giọng\\s*nói|voices?|tìm\\s*kiếm\\s*thành\\s*phần|thêm\\s*vào\\s*câu\\s*lệnh|add\\s+to\\s+prompt|tất\\s*cả|nhân\\s*vật|hình\\s*đại\\s*diện/i.test(p.textContent || '');
                    });
                return panes[panes.length - 1] || null;
            };
        `;

        // 1) Mở bảng Thành phần (nếu chưa mở)
        const alreadyOpen = await this.execJs<boolean>(webview, `(() => {
            ${pickerRootJs}
            return !!getPickerRoot();
        })()`).catch(() => false);

        if (!alreadyOpen) {
            const openInfo = await this.execJs<{ ok: boolean; x?: number; y?: number }>(webview, `(() => {
                document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());
                const direct =
                    document.querySelector('button.add-menu-trigger') ||
                    document.querySelector('button[aria-label*="Thêm thành phần" i], button[aria-label*="Add ingredient" i], button[aria-label*="ingredient" i], button[aria-label*="Add to prompt" i]');
                let target = direct;
                if (!target) {
                    const boxBtns = Array.from(document.querySelectorAll(
                        'flow-creative-agent-prompt-box button, flow-prompt-box button, flow-base-prompt-box button'
                    ));
                    target = boxBtns.find(b => {
                        const txt = (b.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
                        return txt === 'add' || txt === '+' || /add_circle/i.test(txt);
                    }) || null;
                }
                if (!target) return { ok: false };
                target.scrollIntoView({ block: 'center' });
                const r = target.getBoundingClientRect();
                target.click();
                return { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 };
            })()`).catch(() => ({ ok: false }));

            if (!openInfo?.ok) {
                return {
                    attached: false,
                    message: `Không mở được bảng Thành phần trên Google Flow để chọn giọng "${voiceName}".`,
                };
            }
            await this.sleep(500);
            const openedNow = await this.execJs<boolean>(webview, `(() => { ${pickerRootJs} return !!getPickerRoot(); })()`).catch(() => false);
            if (!openedNow && 'x' in openInfo && openInfo.x && openInfo.y) {
                await this.sendTrustedClickAt(webview, openInfo.x, openInfo.y);
                await this.sleep(500);
            }
        }

        // 2) Chuyển sang tab "Giọng nói" / "Voices" (không phụ thuộc tên ligature icon phía trước)
        const clickVoiceTab = async (useTrusted: boolean) => {
            const res: { ok: boolean; x?: number; y?: number; tabText?: string; summary?: string } =
                await this.execJs<{ ok: boolean; x?: number; y?: number; tabText?: string; summary?: string }>(webview, `((clickNow) => {
                ${pickerRootJs}
                const root = getPickerRoot() || document;
                const items = Array.from(root.querySelectorAll('button, [role="tab"], [role="menuitem"], [role="option"], a, div[tabindex="0"], li'));
                const matched = items.filter(el => {
                    const r = el.getBoundingClientRect();
                    if (r.width < 30 || r.height < 18 || r.height > 72) return false;
                    const t = (el.textContent || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
                    return t.length > 0 && t.length <= 48 && /\\b(giọng\\s*nói|voices?)\\b/i.test(t);
                });
                matched.sort((a, b) => (a.textContent || '').length - (b.textContent || '').length);
                const voiceTab = matched.find(el => ['BUTTON', 'A', 'LI'].includes(el.tagName) || el.getAttribute('role') === 'tab') || matched[0];
                if (voiceTab) {
                    const r = voiceTab.getBoundingClientRect();
                    if (clickNow) voiceTab.click();
                    return {
                        ok: true,
                        x: r.left + r.width / 2,
                        y: r.top + r.height / 2,
                        tabText: (voiceTab.textContent || '').replace(/\\s+/g, ' ').trim(),
                    };
                }
                const summary = items.slice(0, 18).map(el => (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 24)).filter(Boolean).join(', ');
                return { ok: false, summary };
            })(${JSON.stringify(!useTrusted)})`).catch(() => ({ ok: false }));
            if (res?.ok && useTrusted && res.x && res.y) {
                await this.sendTrustedClickAt(webview, res.x, res.y);
            }
            return res;
        };

        let tabClicked = await clickVoiceTab(false);
        await this.sleep(450);
        const hasVoiceList = async () => this.execJs<boolean>(webview, `(() => {
            ${pickerRootJs}
            const root = getPickerRoot();
            if (!root) return false;
            return /\\b(achernar|achird|algenib|algieba|alnilam|aoede|charon|despina|enceladus)\\b/i.test(root.textContent || '');
        })()`).catch(() => false);
        if (tabClicked?.ok && !(await hasVoiceList())) {
            tabClicked = await clickVoiceTab(true);
            await this.sleep(550);
        }

        if (!tabClicked?.ok) {
            await this.execJs(webview, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`).catch(() => {});
            console.info('[GoogleFlow][Voice] tab not found:', tabClicked);
            return {
                attached: false,
                message: `Không thấy tab "Giọng nói" trong bảng Thành phần Google Flow để gắn "${voiceName}".`,
            };
        }

        // 3) Chỉ gõ ô tìm kiếm nếu tên giọng chưa hiển thị sẵn trong danh sách
        const locateVoiceRow = async (): Promise<{ ok: boolean; x?: number; y?: number; text?: string }> => this.execJs<{ ok: boolean; x?: number; y?: number; text?: string }>(webview, `((name) => {
            ${pickerRootJs}
            const root = getPickerRoot();
            if (!root) return { ok: false };
            const wordRe = new RegExp('\\\\b' + name.replace(/[^a-z0-9]/gi, '\\\\$&') + '\\\\b', 'i');
            const candidates = Array.from(root.querySelectorAll('button, [role="option"], [role="listitem"], [role="radio"], li, div'))
                .filter(el => {
                    if (el.tagName === 'INPUT') return false;
                    const r = el.getBoundingClientRect();
                    if (r.width < 60 || r.height < 22 || r.height > 120) return false;
                    const st = window.getComputedStyle(el);
                    if (st.display === 'none' || st.visibility === 'hidden') return false;
                    const txt = (el.textContent || '').replace(/\\s+/g, ' ').trim();
                    if (!txt || txt.length > 160) return false;
                    if (/hội thoại mẫu|tuỳ chỉnh đặc điểm|thêm vào câu lệnh/i.test(txt)) return false;
                    return wordRe.test(txt);
                });
            candidates.sort((a, b) => (a.textContent || '').length - (b.textContent || '').length);
            const hit = candidates.find(el => /(male|female|nam|nữ|pitch|soft|friendly|gravelly|smooth|firm|breezy|bright|easy-going|informative|breathy|clear|mature|upbeat|youthful|forward|warm|gentle|excitable|lively|knowledgeable|even|casual)/i.test(el.textContent || '')) || candidates[0];
            if (!hit) return { ok: false };
            hit.scrollIntoView({ block: 'center' });
            const r = hit.getBoundingClientRect();
            return {
                ok: true,
                x: r.left + r.width / 2,
                y: r.top + r.height / 2,
                text: (hit.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 70),
            };
        })(${JSON.stringify(voiceName)})`).catch(() => ({ ok: false }));

        let row = await locateVoiceRow();
        if (!row?.ok) {
            await this.execJs(webview, `((name) => {
                ${pickerRootJs}
                const root = getPickerRoot() || document;
                const search = root.querySelector('input[placeholder*="Tìm kiếm" i], input[placeholder*="Search" i], input[type="search"], input[type="text"]');
                if (!search) return false;
                search.focus();
                const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
                if (setter) setter.call(search, name);
                else search.value = name;
                search.dispatchEvent(new Event('input', { bubbles: true }));
                search.dispatchEvent(new Event('change', { bubbles: true }));
                return true;
            })(${JSON.stringify(voiceName)})`).catch(() => false);
            await this.sleep(550);
            row = await locateVoiceRow();
        }

        if (row?.ok && row.x && row.y) {
            await this.sendTrustedClickAt(webview, row.x, row.y);
            await this.sleep(450);
        }

        // 4) Tìm và bấm chuột thật (isTrusted=true) vào nút "Thêm vào câu lệnh" / "Add to prompt"
        const clickAddBtn = async (): Promise<{ ok: boolean; disabled?: boolean; text?: string }> => {
            const btnInfo: { ok: boolean; x?: number; y?: number; disabled?: boolean; text?: string } =
                await this.execJs<{ ok: boolean; x?: number; y?: number; disabled?: boolean; text?: string }>(webview, `(() => {
                ${pickerRootJs}
                const root = getPickerRoot() || document;
                const btns = Array.from(root.querySelectorAll('button, [role="button"]')).filter(b => {
                    const r = b.getBoundingClientRect();
                    const st = window.getComputedStyle(b);
                    return r.width > 40 && r.height > 20 && st.display !== 'none' && st.visibility !== 'hidden';
                });
                const addBtn = btns.find(b => /thêm\\s+vào\\s+câu\\s+lệnh|add\\s+to\\s+prompt/i.test((b.textContent || '').replace(/\\s+/g, ' ').trim()));
                if (!addBtn) return { ok: false };
                const disabled = !!addBtn.disabled || addBtn.getAttribute('aria-disabled') === 'true';
                const r = addBtn.getBoundingClientRect();
                return {
                    ok: true,
                    disabled,
                    x: r.left + r.width / 2,
                    y: r.top + r.height / 2,
                    text: (addBtn.textContent || '').replace(/\\s+/g, ' ').trim(),
                };
            })()`).catch(() => ({ ok: false }));

            if (!btnInfo?.ok || btnInfo.disabled || !btnInfo.x || !btnInfo.y) {
                return { ok: false, disabled: btnInfo?.disabled, text: btnInfo?.text };
            }
            await this.sendTrustedClickAt(webview, btnInfo.x, btnInfo.y);
            return { ok: true, text: btnInfo.text };
        };

        let addRes = await clickAddBtn();
        if (!addRes.ok && row?.ok && row.x && row.y) {
            await this.sendTrustedClickAt(webview, row.x, row.y);
            await this.sleep(500);
            addRes = await clickAddBtn();
        }
        await this.sleep(550);

        // 5) Kiểm tra modal đã tự đóng hoặc chip giọng đọc đã gắn trong composer chưa
        const verifyState = await this.execJs<{ modalStillOpen: boolean; chipPresent: boolean }>(webview, `((name) => {
            ${pickerRootJs}
            const modalStillOpen = !!getPickerRoot();
            const composer = document.querySelector('flow-creative-agent-prompt-box, flow-prompt-box, flow-base-prompt-box');
            const chipPresent = composer
                ? new RegExp('\\\\b' + name.replace(/[^a-z0-9]/gi, '\\\\$&') + '\\\\b', 'i').test(composer.textContent || '')
                : false;
            return { modalStillOpen, chipPresent };
        })(${JSON.stringify(voiceName)})`).catch(() => ({ modalStillOpen: false, chipPresent: false }));

        if (verifyState.modalStillOpen) {
            await this.execJs(webview, `(() => {
                document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());
            })()`).catch(() => {});
            await this.sleep(250);
        }

        const attached = Boolean(addRes.ok && (!verifyState.modalStillOpen || verifyState.chipPresent));
        console.info('[GoogleFlow][Voice]', { voiceName, tabClicked, row, addRes, verifyState, attached });
        if (attached) {
            onStatus?.(`Đã gắn giọng đọc Google Flow "${voiceName}" vào câu lệnh.`);
            return { attached: true };
        }
        return {
            attached: false,
            message: !row?.ok
                ? `Không tìm thấy giọng đọc "${voiceName}" trong tab Giọng nói của Google Flow.`
                : addRes.disabled
                  ? `Đã thấy "${voiceName}" nhưng nút "Thêm vào câu lệnh" đang bị khóa trên Google Flow.`
                  : `Chưa gắn được chip giọng đọc "${voiceName}" vào câu lệnh trên Google Flow.`,
        };
    }

    private static readonly PROJECT_MAP_STORAGE_KEY = 'aitype_google_flow_projects_v1';
    private static readonly CHARACTER_MAP_STORAGE_KEY = 'aitype_google_flow_characters_v1';
    private _isBusy = false;
    private _manualCancelRequested = false;
    private _activeRemoteJobId = '';
    private _desktopRemoteBridgeInit = false;
    private _remoteCancelledJobs = new Set<string>();
    private _remoteQueueTail: Promise<void> = Promise.resolve();
    private _restoreStagedViewport: ((keepVisible?: boolean) => void) | null = null;
    private _taskState$ = new BehaviorSubject<FlowBackgroundTaskState>({
        isBusy: false,
        mode: '',
        projectName: '',
        statusText: '',
        lastFinishedMessage: '',
        error: '',
        updatedAt: 0,
    });
    readonly taskState$ = this._taskState$.asObservable();

    get isBusy(): boolean {
        return this._isBusy;
    }

    get currentTaskState(): FlowBackgroundTaskState {
        return this._taskState$.value;
    }

    private updateTaskState(patch: Partial<FlowBackgroundTaskState>): void {
        this._taskState$.next({
            ...this._taskState$.value,
            ...patch,
            updatedAt: Date.now(),
        });
    }

    cancelActiveTask(): void {
        if (!this._isBusy) return;
        this._manualCancelRequested = true;
        if (this._activeRemoteJobId && isRemoteBridgeEnabled()) {
            const jobId = this._activeRemoteJobId;
            (window as any).electron?.invoke?.('remote-flow:cancel', { jobId })?.catch?.(() => {});
        }
        this.updateTaskState({
            statusText: 'Đang hủy tiến trình Google Flow...',
        });
    }

    /**
     * Chỉ chạy trên Desktop Electron thật: lắng nghe yêu cầu Google Flow từ iPad vệ tinh qua Remote Bridge
     * và điều phối sang thẻ <webview> Google Flow cục bộ của Desktop.
     */
    initDesktopRemoteFlowBridge(): void {
        if (this._desktopRemoteBridgeInit || !isNativeElectronEnv()) return;
        const elec = (window as any).electron;
        if (!elec || typeof elec.on !== 'function' || typeof elec.invoke !== 'function') return;
        this._desktopRemoteBridgeInit = true;

        elec.on('remote-flow:cancel-request', (payload: any) => {
            const jobId = String(payload?.jobId || '').trim();
            if (!jobId) return;
            this._remoteCancelledJobs.add(jobId);
            if (this._activeRemoteJobId === jobId) {
                this._manualCancelRequested = true;
            }
        });

        elec.on('remote-flow:request', (payload: any) => {
            const jobId = String(payload?.jobId || '').trim();
            const mode: 'image' | 'video' | '' =
                payload?.mode === 'video' ? 'video' : payload?.mode === 'image' ? 'image' : '';
            const params = payload?.params && typeof payload.params === 'object' ? payload.params : {};
            if (!jobId || !mode) return;

            this._remoteQueueTail = this._remoteQueueTail
                .then(() => this.executeDesktopRemoteJob(jobId, mode, params))
                .catch(() => {});
        });
    }

    private async executeDesktopRemoteJob(
        jobId: string,
        mode: 'image' | 'video',
        rawParams: any,
    ): Promise<void> {
        const elec = (window as any).electron;
        const reportProgress = (statusText: string, status: 'queued' | 'running' = 'running') => {
            elec.invoke('remote-flow:report-progress', { jobId, status, statusText }).catch(() => {});
        };
        const isCancelled = () => this._remoteCancelledJobs.has(jobId);

        try {
            // Nếu Desktop đang bận một tác vụ Google Flow khác -> xếp hàng chờ tới khi rảnh (tối đa 10 phút)
            const waitStart = Date.now();
            if (this._isBusy) {
                reportProgress('Desktop đang xử lý tác vụ Google Flow khác, đang chờ lượt...', 'queued');
            }
            while (this._isBusy) {
                if (isCancelled()) {
                    throw new Error('Đã hủy tiến trình Google Flow.');
                }
                if (Date.now() - waitStart > 600000) {
                    throw new Error('Hết thời gian chờ lượt Google Flow trên Desktop (10 phút).');
                }
                await new Promise((r) => setTimeout(r, 1500));
            }
            if (isCancelled()) {
                throw new Error('Đã hủy tiến trình Google Flow.');
            }

            this._activeRemoteJobId = jobId;
            reportProgress(
                mode === 'video'
                    ? 'Desktop đã nhận lệnh, đang dựng video trên Google Flow...'
                    : 'Desktop đã nhận lệnh, đang tạo ảnh trên Google Flow...',
                'running',
            );

            const sharedParams = {
                ...rawParams,
                onStatus: (msg: string) => reportProgress(msg, 'running'),
                isCancelled,
            };

            const result = mode === 'video'
                ? await this.generateVideo(sharedParams)
                : await this.generateImage(sharedParams);

            await elec.invoke('remote-flow:report-result', {
                jobId,
                ok: true,
                result,
            });
        } catch (err: any) {
            const msg = String(err?.message || err || 'Lỗi chạy Google Flow trên Desktop.');
            await elec.invoke('remote-flow:report-result', {
                jobId,
                ok: false,
                cancelled: isCancelled() || /hủy/i.test(msg),
                error: msg,
            }).catch(() => {});
        } finally {
            this._remoteCancelledJobs.delete(jobId);
            if (this._activeRemoteJobId === jobId) {
                this._activeRemoteJobId = '';
            }
        }
    }

    private async blobUrlToBase64Pair(url: string, fallbackMime: string): Promise<{ base64: string; dataUrl: string; mimeType: string }> {
        const resp = await fetch(url);
        if (!resp.ok) {
            throw new Error(`Không tải được ảnh kết quả từ Desktop (HTTP ${resp.status}).`);
        }
        const blob = await resp.blob();
        const mimeType = blob.type || fallbackMime || 'image/png';
        const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Không đọc được dữ liệu ảnh từ Desktop.'));
            reader.readAsDataURL(blob);
        });
        const base64 = dataUrl.includes(';base64,') ? dataUrl.split(';base64,')[1] || '' : '';
        return { base64, dataUrl, mimeType };
    }

    private async runRemoteFlowJob<T extends FlowGenerateImageResult | FlowGenerateVideoResult>(
        mode: 'image' | 'video',
        params: FlowGenerateImageParams | FlowGenerateVideoParams,
    ): Promise<T> {
        if (this._isBusy) {
            throw new Error('Google Flow đang bận xử lý một tác vụ khác. Vui lòng đợi hoàn tất.');
        }
        const elec = (window as any).electron;
        if (!elec || typeof elec.invoke !== 'function') {
            throw new Error('Chưa kết nối Desktop Remote Bridge để chạy Google Flow.');
        }
        this._isBusy = true;
        this._manualCancelRequested = false;
        const projLabel = this.normalizeProjectTitle(
            params.projectName || (mode === 'video' ? 'Dựng video Google Flow' : 'Tạo ảnh Google Flow'),
        );
        const emitStatus = (msg: string) => {
            this.updateTaskState({ statusText: msg });
            params.onStatus?.(msg);
        };
        this.updateTaskState({
            isBusy: true,
            mode,
            projectName: projLabel,
            statusText: 'Đang gửi tác vụ Google Flow sang Desktop...',
            lastFinishedMessage: '',
            error: '',
        });

        let unsub: (() => void) | null = null;
        let pollTimer: any = null;
        let cancelTimer: any = null;
        let jobId = '';
        let sentCancel = false;
        try {
            const { onStatus: _ignoredOnStatus, isCancelled: _ignoredIsCancelled, ...serializableParams } = params as any;
            const initial = await elec.invoke('remote-flow:enqueue', {
                mode,
                params: serializableParams,
            });
            jobId = String(initial?.jobId || '').trim();
            if (!jobId) {
                throw new Error('Desktop không trả về mã tác vụ Google Flow.');
            }
            this._activeRemoteJobId = jobId;
            if (initial?.statusText) emitStatus(initial.statusText);

            const finalJob = await new Promise<any>((resolve, reject) => {
                let settled = false;
                const finish = (job: any) => {
                    if (settled || !job) return;
                    if (job.statusText) emitStatus(job.statusText);
                    if (job.status === 'done') {
                        settled = true;
                        resolve(job);
                    } else if (job.status === 'error' || job.status === 'cancelled') {
                        settled = true;
                        reject(new Error(job.error || job.statusText || 'Tác vụ Google Flow trên Desktop đã dừng.'));
                    }
                };

                if (typeof elec.on === 'function') {
                    unsub = elec.on('remote-flow:progress', (evt: any) => {
                        if (evt?.jobId === jobId) finish(evt);
                    });
                }

                // Poll định kỳ làm lưới an toàn khi iPad ngủ/khóa màn hình hoặc WebSocket tự kết nối lại
                const startedAt = Date.now();
                const maxWaitMs = mode === 'video' ? 12 * 60 * 1000 : 8 * 60 * 1000;
                pollTimer = setInterval(async () => {
                    if (settled) return;
                    if (Date.now() - startedAt > maxWaitMs) {
                        settled = true;
                        reject(new Error('Hết thời gian chờ kết quả Google Flow từ Desktop.'));
                        return;
                    }
                    try {
                        const state = await elec.invoke('remote-flow:get-job', { jobId });
                        if (state) finish(state);
                    } catch (_) {}
                }, 3000);

                cancelTimer = setInterval(() => {
                    if (settled || sentCancel) return;
                    if (this._manualCancelRequested || Boolean(params.isCancelled?.())) {
                        sentCancel = true;
                        elec.invoke('remote-flow:cancel', { jobId }).catch(() => {});
                    }
                }, 500);
            });

            const rawResult = finalJob?.result || {};
            if (mode === 'image') {
                const rawMediaUrl = String(
                    rawResult.mediaUrl || (rawResult.localPath ? `file://${rawResult.localPath}` : ''),
                );
                const remoteMediaUrl = rawMediaUrl ? resolveRemoteMediaUrl(rawMediaUrl) : '';
                let base64 = String(rawResult.base64 || '');
                let dataUrl = String(rawResult.dataUrl || '');
                let mimeType = String(rawResult.mimeType || 'image/png');
                if ((!base64 || !dataUrl) && remoteMediaUrl) {
                    const pair = await this.blobUrlToBase64Pair(remoteMediaUrl, mimeType);
                    base64 = pair.base64;
                    dataUrl = pair.dataUrl;
                    mimeType = pair.mimeType;
                }
                const imgRes: FlowGenerateImageResult = {
                    base64,
                    dataUrl,
                    mimeType,
                    mediaUrl: rawMediaUrl || remoteMediaUrl,
                    projectUrl: rawResult.projectUrl,
                    projectName: rawResult.projectName,
                };
                this.updateTaskState({
                    isBusy: false,
                    statusText: '',
                    lastFinishedMessage: `Đã tạo ảnh xong trên Desktop cho dự án "${imgRes.projectName || projLabel}".`,
                    error: '',
                });
                return imgRes as T;
            } else {
                const localPath = String(rawResult.localPath || '');
                const rawVideoUrl = localPath ? `file://${localPath}` : String(rawResult.videoUrl || '');
                const vidRes: FlowGenerateVideoResult = {
                    localPath,
                    videoUrl: rawVideoUrl ? resolveRemoteMediaUrl(rawVideoUrl) : String(rawResult.videoUrl || ''),
                    mimeType: String(rawResult.mimeType || 'video/mp4'),
                    durationSec: Number(rawResult.durationSec || 10),
                    projectUrl: rawResult.projectUrl,
                    projectName: rawResult.projectName,
                };
                this.updateTaskState({
                    isBusy: false,
                    statusText: '',
                    lastFinishedMessage: `Đã dựng video xong trên Desktop cho dự án "${vidRes.projectName || projLabel}".`,
                    error: '',
                });
                return vidRes as T;
            }
        } catch (err: any) {
            this.updateTaskState({
                isBusy: false,
                statusText: '',
                error: String(err?.message || err || 'Lỗi chạy Google Flow từ xa.'),
            });
            throw err;
        } finally {
            if (unsub) {
                try { unsub(); } catch (_) {}
            }
            if (pollTimer) clearInterval(pollTimer);
            if (cancelTimer) clearInterval(cancelTimer);
            if (this._activeRemoteJobId === jobId) {
                this._activeRemoteJobId = '';
            }
            this._isBusy = false;
        }
    }

    releaseStagedViewport(keepVisible = true): void {
        const fn = this._restoreStagedViewport;
        if (fn) {
            try {
                fn(keepVisible);
            } catch (_) {}
            this._restoreStagedViewport = null;
            return;
        }
        if (keepVisible) {
            const popup = document.querySelector('.gemini-popup') as HTMLElement | null;
            if (
                popup &&
                (popup.style.pointerEvents === 'none' ||
                    popup.style.getPropertyPriority('opacity') === 'important' ||
                    popup.style.getPropertyValue('opacity') === '0.001')
            ) {
                popup.style.removeProperty('opacity');
                popup.style.removeProperty('pointer-events');
                popup.style.setProperty('z-index', '99999');
                popup.style.setProperty('position', 'absolute');
                popup.style.removeProperty('display');
            }
            const container = document.getElementById('webview-container-div') as HTMLElement | null;
            if (container && container.style.getPropertyPriority('display') === 'important') {
                container.style.removeProperty('display');
            }
        }
    }

    private withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            let settled = false;
            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                reject(new Error(`${label} quá thời gian chờ (${Math.round(timeoutMs / 1000)}s).`));
            }, timeoutMs);
            Promise.resolve(promise).then(
                (val) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    resolve(val);
                },
                (err) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    reject(err);
                },
            );
        });
    }

    private execJs<T = any>(webview: any, code: string, timeoutMs = 15000): Promise<T> {
        if (!webview || typeof webview.executeJavaScript !== 'function') {
            return Promise.reject(new Error('Webview Google Flow không sẵn sàng.'));
        }
        return this.withTimeout(
            webview.executeJavaScript(code),
            timeoutMs,
            'Google Flow Web Tools không phản hồi',
        );
    }

    private async safeLoadUrl(webview: any, url: string, timeoutMs = 20000): Promise<void> {
        if (webview && typeof webview.loadURL === 'function') {
            await this.withTimeout(
                Promise.resolve(webview.loadURL(url)),
                timeoutMs,
                'Tải trang Google Flow',
            );
            return;
        }
        await this.execJs(webview, `location.href = ${JSON.stringify(url)}`, timeoutMs);
    }

    dismissTaskState(): void {
        if (this._isBusy) return;
        this.updateTaskState({
            mode: '',
            projectName: '',
            statusText: '',
            lastFinishedMessage: '',
            error: '',
        });
    }

    private sleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    private getElectronBridge(): any {
        return (window as any).electron || (window as any).electronAPI || null;
    }

    private normalizeProjectTitle(rawName?: string): string {
        const cleaned = String(rawName || '')
            .replace(/[\r\n\t]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (!cleaned) return 'AI.Type Product';
        if (cleaned.length <= 72) return cleaned;
        return cleaned.slice(0, 72).trim();
    }

    private normalizeMatchKey(text?: string): string {
        return String(text || '')
            .toLowerCase()
            .normalize('NFC')
            .replace(/\s+/g, ' ')
            .trim();
    }

    private readSavedProjectMap(): Record<string, FlowSavedProjectEntry> {
        try {
            const raw = localStorage.getItem(GoogleFlowWebToolsService.PROJECT_MAP_STORAGE_KEY);
            if (!raw) return {};
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (_) {
            return {};
        }
    }

    private writeSavedProjectMap(map: Record<string, FlowSavedProjectEntry>): void {
        try {
            localStorage.setItem(GoogleFlowWebToolsService.PROJECT_MAP_STORAGE_KEY, JSON.stringify(map));
        } catch (_) {}
    }

    private extractProjectBaseUrl(rawUrl?: string): string {
        const str = String(rawUrl || '').trim();
        const m = str.match(/https?:\/\/flow\.google\.com\/project\/[a-zA-Z0-9_-]+/i);
        return m ? m[0] : '';
    }

    getSavedProjectInfo(projectKey?: string, projectName?: string): FlowSavedProjectEntry | null {
        const map = this.readSavedProjectMap();
        const key1 = this.normalizeMatchKey(projectKey);
        if (key1 && map[key1]?.url) return map[key1];
        const key2 = this.normalizeMatchKey(projectName);
        if (key2 && map[`name:${key2}`]?.url) return map[`name:${key2}`];
        return null;
    }

    private saveProjectInfo(projectKey: string | undefined, title: string, projectUrl: string): void {
        const baseUrl = this.extractProjectBaseUrl(projectUrl);
        if (!baseUrl) return;
        const map = this.readSavedProjectMap();
        const entry: FlowSavedProjectEntry = {
            url: baseUrl,
            title,
            updatedAt: new Date().toISOString(),
        };
        const key1 = this.normalizeMatchKey(projectKey);
        const key2 = this.normalizeMatchKey(title);
        if (key1) map[key1] = entry;
        if (key2) map[`name:${key2}`] = entry;
        this.writeSavedProjectMap(map);
    }

    private clearSavedProjectInfo(projectKey?: string, projectName?: string): void {
        const map = this.readSavedProjectMap();
        let changed = false;
        const key1 = this.normalizeMatchKey(projectKey);
        const key2 = this.normalizeMatchKey(projectName);
        if (key1 && map[key1]) {
            delete map[key1];
            changed = true;
        }
        if (key2 && map[`name:${key2}`]) {
            delete map[`name:${key2}`];
            changed = true;
        }
        if (changed) this.writeSavedProjectMap(map);
    }

    private findFlowWebviewInDom(): any | null {
        const container = document.getElementById('webview-container-div');
        if (!container) return null;
        const webviews = Array.from(container.querySelectorAll('webview')) as any[];
        let fallbackMatch: any | null = null;
        for (const wv of webviews) {
            try {
                const liveUrl = typeof wv.getURL === 'function' ? String(wv.getURL() || '') : '';
                const attrSrc = String(wv.getAttribute('src') || '');
                const checkHost = (u: string) => {
                    try {
                        return new URL(u).hostname.toLowerCase() === 'flow.google.com';
                    } catch (_) {
                        return false;
                    }
                };
                if (checkHost(liveUrl) || checkHost(attrSrc)) {
                    return wv;
                }
                if (
                    !fallbackMatch &&
                    (liveUrl.toLowerCase().includes('flow.google.com') ||
                        attrSrc.toLowerCase().includes('flow.google.com'))
                ) {
                    fallbackMatch = wv;
                }
            } catch (_) {}
        }
        return fallbackMatch;
    }

    private revealFlowWebTools(): void {
        // Giải phóng style staging ẩn phía sau (nếu có) trước khi đưa popup Web Tools ra trước
        this.releaseStagedViewport(true);
        window.dispatchEvent(
            new CustomEvent('open-web-tool', {
                detail: {
                    id: 'flow.google.com',
                    name: 'Google Flow',
                    url: 'https://flow.google.com/',
                    keepCurrentUrl: true,
                    silent: false,
                },
            }),
        );
    }

    /**
     * Đảm bảo thẻ <webview> của Google Flow có kích thước desktop thực (>= 1024x760) khi tự động thao tác:
     * - Nếu người dùng đang mở sẵn cửa sổ Web Tools (hiển thị rõ trên màn hình), giữ nguyên để họ theo dõi trực tiếp.
     * - Nếu cửa sổ Web Tools đang đóng (`display: none`) hoặc thu nhỏ, tạm đặt ở chế độ staging vô hình phía sau
     *   lớp Dialog (`z-index: 1`, dưới `.cdk-overlay-container` ở `z-index: 1000`) để Chromium render đầy đủ
     *   `<cdk-virtual-scroll-viewport>` của menu Thành phần và tính đúng tọa độ cho `sendInputEvent`.
     * - Ngay khi người dùng bấm mở bất kỳ Web Tool nào (sự kiện `toggle-gemini` / `releaseStagedViewport(true)`),
     *   gỡ ngay các thuộc tính `!important` để cửa sổ hiện rõ và tương tác bình thường, không bị khóa hoặc tự ẩn lại.
     */
    private async withFlowViewportReady<T>(webview: any, fn: () => Promise<T>): Promise<T> {
        const popup = document.querySelector('.gemini-popup') as HTMLElement | null;
        const container = document.getElementById('webview-container-div') as HTMLElement | null;
        if (!popup || !container || !webview) {
            return fn();
        }

        const popupStyle = window.getComputedStyle(popup);
        const containerStyle = window.getComputedStyle(container);
        const popupRect = popup.getBoundingClientRect();
        const isAlreadyVisibleAndLarge =
            popupStyle.display !== 'none' &&
            containerStyle.display !== 'none' &&
            popupStyle.pointerEvents !== 'none' &&
            Number(popupStyle.opacity || '1') > 0.5 &&
            popupRect.width >= 480 &&
            popupRect.height >= 500;

        const prevWvStates: Array<{ el: HTMLElement; display: string }> = [];
        Array.from(container.querySelectorAll('webview')).forEach((el: any) => {
            prevWvStates.push({ el, display: el.style.display });
            el.style.display = el === webview ? 'flex' : 'none';
        });

        let restored = false;
        let releasedByUser = false;
        const prevPopupCss = popup.getAttribute('style') || '';
        const prevContainerCss = container.getAttribute('style') || '';
        const prevWvOpacity = webview.style.opacity;

        const onUserToggleGemini = (e: any) => {
            if (e?.detail?.forceClose) return;
            restore(true);
        };

        const restore = (keepVisible = false) => {
            if (restored) return;
            restored = true;
            window.removeEventListener('toggle-gemini', onUserToggleGemini);
            if (!isAlreadyVisibleAndLarge) {
                popup.setAttribute('style', prevPopupCss);
                container.setAttribute('style', prevContainerCss);
                if (keepVisible) {
                    releasedByUser = true;
                    popup.style.removeProperty('opacity');
                    popup.style.removeProperty('pointer-events');
                    popup.style.setProperty('z-index', '99999');
                    popup.style.setProperty('position', 'absolute');
                    popup.style.display = 'flex';
                    container.style.removeProperty('display');
                }
            }
            webview.style.opacity = prevWvOpacity;
            if (!keepVisible && !releasedByUser) {
                for (const st of prevWvStates) {
                    try {
                        st.el.style.display = st.display;
                    } catch (_) {}
                }
            }
            if (this._restoreStagedViewport === restore) {
                this._restoreStagedViewport = null;
            }
        };

        if (!isAlreadyVisibleAndLarge) {
            this._restoreStagedViewport = restore;
            window.addEventListener('toggle-gemini', onUserToggleGemini);
            popup.style.setProperty('display', 'flex', 'important');
            popup.style.setProperty('position', 'fixed', 'important');
            popup.style.setProperty('left', '16px', 'important');
            popup.style.setProperty('top', '16px', 'important');
            popup.style.setProperty('width', '1024px', 'important');
            popup.style.setProperty('height', '760px', 'important');
            popup.style.setProperty('opacity', '0.001', 'important');
            popup.style.setProperty('pointer-events', 'none', 'important');
            popup.style.setProperty('z-index', '1', 'important');
            container.style.setProperty('display', 'flex', 'important');
            webview.style.opacity = '1';
            await this.sleep(400);
        }

        try {
            return await fn();
        } finally {
            restore(false);
        }
    }

    /**
     * Kiểm tra phiên đăng nhập thực tế với máy chủ Google Flow bằng fetch có cookie.
     * Bắt được tình huống trang Angular SPA vẫn giữ giao diện/dự án cũ trong RAM nhưng cookie Google đã hết hạn (HTTP 401 trên batchexecute).
     */
    private async checkLiveFlowAuth(
        webview: any,
    ): Promise<{ authenticated: boolean; reason: string }> {
        try {
            const res = await this.execJs(webview, `(async () => {
                try {
                    const r = await fetch('/', { credentials: 'include', cache: 'no-store' });
                    if (r.status === 401 || r.status === 403) {
                        return { authenticated: false, reason: 'http_' + r.status };
                    }
                    if (String(r.url || '').includes('accounts.google.com')) {
                        return { authenticated: false, reason: 'redirect_login' };
                    }
                    const html = await r.text();
                    const hasToken = html.includes('SNlM0e');
                    const hasSignIn = html.includes('accounts.google.com/ServiceLogin');
                    if (!hasToken && hasSignIn) {
                        return { authenticated: false, reason: 'service_login_html' };
                    }
                    return { authenticated: true, reason: hasToken ? 'snlm0e_ok' : 'status_200' };
                } catch (_) {
                    return { authenticated: true, reason: 'probe_skipped' };
                }
            })()`);
            if (res && typeof res.authenticated === 'boolean') {
                return res;
            }
        } catch (_) {}
        return { authenticated: true, reason: 'probe_unavailable' };
    }

    private async tryAutoRefreshFlowSession(
        webview: any,
        partition: string,
        targetUrl: string,
        onStatus?: (msg: string) => void,
    ): Promise<boolean> {
        const bridge = this.getElectronBridge();
        if (!bridge?.requestWebToolExtensionSync) return false;
        const toolId = String(webview?.getAttribute?.('data-tool-id') || '');

        // Kiểm tra nhanh xem Extension AI.Type Session Bridge trên Chrome có đang kết nối không (tránh treo 16s vô ích)
        if (typeof bridge.getWebToolPartitionStatus === 'function') {
            let extConnected = false;
            for (let chk = 0; chk < 2; chk++) {
                try {
                    const st = await bridge.getWebToolPartitionStatus({
                        partition,
                        url: 'https://flow.google.com/',
                    });
                    if (st?.extensionConnected) {
                        extConnected = true;
                        break;
                    }
                } catch (_) {}
                if (chk === 0) await this.sleep(400);
            }
            if (!extConnected) {
                return false;
            }
        }

        onStatus?.('Phiên Google Flow vừa hết hạn — đang tự hút lại cookie mới từ Chrome...');
        try {
            const syncRes = await bridge.requestWebToolExtensionSync({
                url: 'https://flow.google.com/',
                partition,
                toolId,
            });
            if (!syncRes?.success || syncRes?.hasRealAuth === false) return false;
            const dest = targetUrl && targetUrl.includes('flow.google.com') && !targetUrl.includes('/about')
                ? targetUrl
                : 'https://flow.google.com/';
            await this.safeLoadUrl(webview, dest).catch(() => {});
            await this.sleep(2500);
            const postState = await this.execJs(webview, `({
                href: location.href,
                pathname: location.pathname,
                hasSignInLink: !!document.querySelector('a[href*="accounts.google.com/ServiceLogin"]')
            })`);
            if (
                postState?.href?.includes('accounts.google.com') ||
                (String(postState?.pathname || '').startsWith('/about') && postState?.hasSignInLink)
            ) {
                return false;
            }
            const liveAuth = await this.checkLiveFlowAuth(webview);
            return liveAuth.authenticated;
        } catch (_) {
            return false;
        }
    }

    private async handleExpiredFlowSession(
        webview: any,
        partition: string,
        targetUrl: string,
        onStatus?: (msg: string) => void,
    ): Promise<boolean> {
        const refreshed = await this.tryAutoRefreshFlowSession(webview, partition, targetUrl, onStatus);
        if (refreshed) return true;

        // Tải lại trang để xóa giao diện SPA cũ trong RAM, hiển thị đúng màn hình yêu cầu đăng nhập cho người dùng
        try {
            if (typeof webview.reloadIgnoringCache === 'function') {
                webview.reloadIgnoringCache();
            } else if (typeof webview.loadURL === 'function') {
                await this.safeLoadUrl(webview, 'https://flow.google.com/').catch(() => {});
            }
        } catch (_) {}
        this.revealFlowWebTools();
        throw new Error(
            'Phiên đăng nhập Google Flow trên Web Tools đã hết hạn (HTTP 401). Hãy đăng nhập lại trực tiếp trên khung Google Flow vừa mở hoặc bấm Hút phiên từ Chrome (biểu tượng chìa khóa trong Web Tools) rồi thử lại.',
        );
    }

    private async ensureFlowWebview(
        onStatus?: (msg: string) => void,
        isCancelled?: () => boolean,
    ): Promise<{ webview: any; partition: string }> {
        let webview = this.findFlowWebviewInDom();
        if (!webview) {
            onStatus?.('Đang khởi động Google Flow trên Web Tools...');
            window.dispatchEvent(
                new CustomEvent('open-web-tool', {
                    detail: {
                        id: 'flow.google.com',
                        name: 'Google Flow',
                        url: 'https://flow.google.com/',
                        keepCurrentUrl: true,
                        silent: true,
                    },
                }),
            );
            for (let i = 0; i < 40; i++) {
                if (isCancelled?.()) throw new Error('Đã hủy tiến trình tạo bằng Google Flow.');
                await this.sleep(300);
                webview = this.findFlowWebviewInDom();
                if (webview) break;
            }
        }
        if (!webview) {
            throw new Error(
                'Không tìm thấy thẻ Google Flow trên Web Tools. Hãy thêm hoặc import Google Flow vào Web Tools trước.',
            );
        }

        const partition = String(webview.getAttribute('partition') || 'persist:gemini-webview');
        let triedAutoRefresh = false;

        // Chờ webview sẵn sàng thực thi JS
        for (let i = 0; i < 50; i++) {
            if (isCancelled?.()) throw new Error('Đã hủy tiến trình tạo bằng Google Flow.');
            try {
                const state = await this.execJs(webview, 
                    `({
                        ready: document.readyState,
                        href: location.href,
                        pathname: location.pathname,
                        hasBody: !!document.body,
                        hasSignInLink: !!document.querySelector('a[href*="accounts.google.com/ServiceLogin"]')
                    })`,
                );
                if (state?.hasBody && state?.href && state.href !== 'about:blank') {
                    const needsAuth =
                        state.href.includes('accounts.google.com') ||
                        state.href.includes('/signin') ||
                        (String(state.pathname || '').startsWith('/about') && state.hasSignInLink);
                    if (needsAuth) {
                        if (!triedAutoRefresh) {
                            triedAutoRefresh = true;
                            const refreshed = await this.tryAutoRefreshFlowSession(
                                webview,
                                partition,
                                'https://flow.google.com/',
                                onStatus,
                            );
                            if (refreshed) break;
                        }
                        this.revealFlowWebTools();
                        throw new Error(
                            'Google Flow trên Web Tools chưa đăng nhập. Hãy đăng nhập hoặc bấm Hút phiên từ Chrome trên Web Tools rồi thử lại.',
                        );
                    }
                    if (state.ready === 'complete' || state.ready === 'interactive') {
                        // Xác thực trực tiếp với máy chủ (bắt trường hợp trang SPA còn cache giao diện cũ nhưng cookie Google đã hết hạn 401)
                        if (state.href.includes('flow.google.com')) {
                            const liveAuth = await this.checkLiveFlowAuth(webview);
                            if (!liveAuth.authenticated) {
                                if (!triedAutoRefresh) {
                                    triedAutoRefresh = true;
                                    await this.handleExpiredFlowSession(
                                        webview,
                                        partition,
                                        state.href,
                                        onStatus,
                                    );
                                    break;
                                }
                                this.revealFlowWebTools();
                                throw new Error(
                                    'Phiên đăng nhập Google Flow trên Web Tools đã hết hạn (HTTP 401). Hãy đăng nhập lại hoặc bấm Hút phiên từ Chrome trên Web Tools rồi thử lại.',
                                );
                            }
                        }
                        break;
                    }
                }
            } catch (err: any) {
                if (
                    err?.message?.includes('chưa đăng nhập') ||
                    err?.message?.includes('hết hạn') ||
                    err?.message?.includes('HTTP 401')
                ) {
                    throw err;
                }
            }
            await this.sleep(400);
        }

        return { webview, partition };
    }

    private async waitForFlowComposer(
        webview: any,
        maxWaitMs = 20000,
        isCancelled?: () => boolean,
    ): Promise<{ ok: boolean; url: string; title: string; loadError?: boolean; loadErrorText?: string }> {
        const start = Date.now();
        while (Date.now() - start < maxWaitMs) {
            if (isCancelled?.()) throw new Error('Đã hủy tiến trình tạo bằng Google Flow.');
            try {
                const st = await this.execJs(webview, `({
                    href: location.href,
                    pathname: location.pathname,
                    hasComposer: !!document.querySelector('.ProseMirror') && !!(document.querySelector('.settings-trigger-button') || document.querySelector('button.generate-icon-button') || document.querySelector('flow-base-prompt-box, flow-prompt-box')),
                    title: (document.querySelector('input.editable-text-input')?.value || '').trim(),
                    loadErrorText: (document.querySelector('.project-load-error-container, .project-load-error-card')?.textContent || '').replace(/\\s+/g, ' ').trim()
                })`);
                if (st?.href?.includes('accounts.google.com')) {
                    this.revealFlowWebTools();
                    throw new Error('Google Flow trên Web Tools cần đăng nhập trước khi tạo ảnh/video.');
                }
                if (st?.loadErrorText) {
                    return {
                        ok: false,
                        url: this.extractProjectBaseUrl(st.href),
                        title: '',
                        loadError: true,
                        loadErrorText: st.loadErrorText,
                    };
                }
                if (st?.hasComposer && /\/project\/[a-zA-Z0-9_-]+/i.test(st?.pathname || '')) {
                    return {
                        ok: true,
                        url: this.extractProjectBaseUrl(st.href),
                        title: st.title || '',
                    };
                }
            } catch (err: any) {
                if (err?.message?.includes('đăng nhập')) throw err;
            }
            await this.sleep(450);
        }
        return { ok: false, url: '', title: '' };
    }

    private async renameCurrentFlowProject(webview: any, targetTitle: string): Promise<boolean> {
        const desired = this.normalizeProjectTitle(targetTitle);
        for (let attempt = 0; attempt < 2; attempt++) {
            const currentTitle = await this.execJs(webview, 
                `(document.querySelector('input.editable-text-input')?.value || '').trim()`,
            );
            if (this.normalizeMatchKey(currentTitle) === this.normalizeMatchKey(desired)) {
                return true;
            }

            // Bước 1: Focus input để Flow chuyển từ state "viewing" -> "editing"
            const focused = await this.execJs(webview, `(() => {
                const inp = document.querySelector('input.editable-text-input');
                if (!inp) return false;
                inp.scrollIntoView({ block: 'center' });
                inp.click();
                inp.focus();
                inp.dispatchEvent(new Event('focus', { bubbles: true }));
                return true;
            })()`);
            if (!focused) {
                await this.sleep(400);
                continue;
            }
            await this.sleep(220);

            // Bước 2: Gán giá trị mới bằng native HTMLInputElement setter + dispatch 'input'
            await this.execJs(webview, `((nextTitle) => {
                const inp = document.querySelector('input.editable-text-input');
                if (!inp) return false;
                const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
                if (setter) setter.call(inp, nextTitle);
                else inp.value = nextTitle;
                inp.dispatchEvent(new Event('input', { bubbles: true }));
                return true;
            })(${JSON.stringify(desired)})`);
            await this.sleep(220);

            // Bước 3: Lưu bằng Enter (keydown.enter gọi aCc(b) -> textSubmit; KHÔNG blur trước vì blur hủy edit!)
            await this.execJs(webview, `(() => {
                const inp = document.querySelector('input.editable-text-input');
                if (inp) {
                    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
                }
            })()`);
            await this.sleep(260);

            // Nếu nút "Xong" / "Done" trong .edit-mode-buttons-group vẫn đang hiện -> bấm xác nhận
            await this.execJs(webview, `(() => {
                const group = document.querySelector('.edit-mode-buttons-group');
                if (!group) return;
                const doneBtn = Array.from(group.querySelectorAll('button')).find(b => {
                    const aria = (b.getAttribute('aria-label') || '').toLowerCase();
                    const txt = (b.textContent || '').toLowerCase();
                    return aria.includes('xong') || aria.includes('done') || aria.includes('lưu') || txt.includes('check');
                });
                if (doneBtn) doneBtn.click();
            })()`);
            await this.sleep(450);

            const verified = await this.execJs(webview, 
                `(document.querySelector('input.editable-text-input')?.value || '').trim()`,
            );
            if (this.normalizeMatchKey(verified) === this.normalizeMatchKey(desired)) {
                return true;
            }
        }
        return false;
    }

    private async ensureProductFlowProject(
        webview: any,
        options: {
            projectKey?: string;
            projectName?: string;
            savedProjectUrl?: string;
            onStatus?: (msg: string) => void;
            isCancelled?: () => boolean;
        },
    ): Promise<{ projectUrl: string; projectName: string }> {
        const partition = String(webview?.getAttribute?.('partition') || 'persist:gemini-webview');
        const targetTitle = this.normalizeProjectTitle(options.projectName);
        const savedEntry = this.getSavedProjectInfo(options.projectKey, targetTitle);
        const preferredUrl = this.extractProjectBaseUrl(options.savedProjectUrl || savedEntry?.url || '');

        const state0 = await this.execJs(webview, `({
            href: location.href,
            pathname: location.pathname,
            hasComposer: !!document.querySelector('.ProseMirror') && !!(document.querySelector('.settings-trigger-button') || document.querySelector('button.generate-icon-button') || document.querySelector('flow-base-prompt-box, flow-prompt-box')),
            hasSignInLink: !!document.querySelector('a[href*="accounts.google.com/ServiceLogin"]'),
            currentTitle: (document.querySelector('input.editable-text-input')?.value || '').trim()
        })`);

        if (
            state0?.href?.includes('accounts.google.com') ||
            (String(state0?.pathname || '').startsWith('/about') && state0?.hasSignInLink)
        ) {
            this.revealFlowWebTools();
            throw new Error('Google Flow trên Web Tools cần đăng nhập trước khi tạo ảnh/video.');
        }

        const currentBaseUrl = this.extractProjectBaseUrl(state0?.href || '');

        // Trường hợp 1: Đang ở đúng project của sản phẩm này (khớp URL đã lưu hoặc khớp tên sản phẩm)
        const isAlreadyOnTargetProject =
            !!currentBaseUrl &&
            ((preferredUrl && currentBaseUrl.toLowerCase() === preferredUrl.toLowerCase()) ||
                (!preferredUrl &&
                    options.projectName &&
                    this.normalizeMatchKey(state0?.currentTitle) === this.normalizeMatchKey(targetTitle)));

        if (isAlreadyOnTargetProject) {
            if (state0?.pathname?.includes('/edit/')) {
                options.onStatus?.(`Đang quay về dự án "${targetTitle}" trên Google Flow...`);
                await this.execJs(webview, `(() => {
                    const b = document.querySelector('button[aria-label*="quay lại"], button[aria-label*="Back"]');
                    if (b) b.click();
                    else history.back();
                })()`);
                await this.sleep(1000);
            }
            const ready = await this.waitForFlowComposer(webview, 12000, options.isCancelled);
            if (ready.ok) {
                if (options.projectName && this.normalizeMatchKey(ready.title) !== this.normalizeMatchKey(targetTitle)) {
                    await this.renameCurrentFlowProject(webview, targetTitle);
                }
                this.saveProjectInfo(options.projectKey, targetTitle, ready.url);
                return { projectUrl: ready.url, projectName: targetTitle };
            }
        }

        // Trường hợp 2: Đã có URL project đã lưu cho sản phẩm này -> mở thẳng project đó
        if (preferredUrl) {
            options.onStatus?.(`Đang mở dự án "${targetTitle}" trên Google Flow...`);
            try {
                await this.safeLoadUrl(webview, preferredUrl);
            } catch (_) {
                await this.execJs(webview, `location.href = ${JSON.stringify(preferredUrl)}`).catch(() => {});
            }
            const loaded = await this.waitForFlowComposer(webview, 18000, options.isCancelled);
            if (loaded.loadError) {
                const liveAuth = await this.checkLiveFlowAuth(webview);
                if (!liveAuth.authenticated) {
                    const recovered = await this.handleExpiredFlowSession(webview, partition, preferredUrl, options.onStatus);
                    if (recovered) {
                        const retried = await this.waitForFlowComposer(webview, 18000, options.isCancelled);
                        if (retried.ok && retried.url.toLowerCase() === preferredUrl.toLowerCase()) {
                            if (options.projectName && this.normalizeMatchKey(retried.title) !== this.normalizeMatchKey(targetTitle)) {
                                await this.renameCurrentFlowProject(webview, targetTitle);
                            }
                            this.saveProjectInfo(options.projectKey, targetTitle, retried.url);
                            return { projectUrl: retried.url, projectName: targetTitle };
                        }
                    }
                }
            }
            if (loaded.ok && loaded.url.toLowerCase() === preferredUrl.toLowerCase()) {
                if (options.projectName && this.normalizeMatchKey(loaded.title) !== this.normalizeMatchKey(targetTitle)) {
                    await this.renameCurrentFlowProject(webview, targetTitle);
                }
                this.saveProjectInfo(options.projectKey, targetTitle, loaded.url);
                return { projectUrl: loaded.url, projectName: targetTitle };
            }
            // Project đã bị xóa trên Flow -> xóa cache cũ để tìm/tạo mới bên dưới
            this.clearSavedProjectInfo(options.projectKey, targetTitle);
        }

        // Trường hợp 3: Chưa có project cho sản phẩm -> về trang chủ Flow để tìm project cùng tên hoặc tạo dự án mới riêng
        options.onStatus?.(`Đang kiểm tra / khởi tạo dự án "${targetTitle}" trên Google Flow...`);
        const isAtHome = !currentBaseUrl && (!state0?.pathname || state0.pathname === '/');
        if (!isAtHome) {
            const clickedHome = await this.execJs(webview, `(() => {
                const homeBtn = document.querySelector('button[aria-label="Trang chủ"], button[aria-label="Home"], a[href="/"]');
                if (homeBtn) {
                    homeBtn.click();
                    return true;
                }
                return false;
            })()`);
            if (!clickedHome) {
                await this.safeLoadUrl(webview, 'https://flow.google.com/').catch(() => {});
            }
        }

        // Chờ trang chủ Flow hiển thị danh sách project và nút Dự án mới
        let homeReady = false;
        for (let i = 0; i < 35; i++) {
            if (options.isCancelled?.()) throw new Error('Đã hủy tiến trình tạo bằng Google Flow.');
            const hs = await this.execJs(webview, `({
                href: location.href,
                pathname: location.pathname,
                hasSignInLink: !!document.querySelector('a[href*="accounts.google.com/ServiceLogin"]'),
                hasNewBtn: !!(document.querySelector('button.projects-grid-new-project-button, button.new-project-button, button.new-project-fab') || Array.from(document.querySelectorAll('button.mat-mdc-fab, button')).find(b => /dự án mới|new project/i.test(b.textContent || ''))),
                cardCount: document.querySelectorAll('.project-card, a.project-thumbnail-container').length
            })`);
            if (
                hs?.href?.includes('accounts.google.com') ||
                (String(hs?.pathname || '').startsWith('/about') && hs?.hasSignInLink)
            ) {
                this.revealFlowWebTools();
                throw new Error('Google Flow trên Web Tools cần đăng nhập trước khi tạo ảnh/video.');
            }
            if (hs?.hasNewBtn) {
                homeReady = true;
                break;
            }
            await this.sleep(450);
        }

        if (homeReady && options.projectName) {
            // Đợi nhẹ để danh sách thẻ project kịp render nếu vừa chuyển từ trang con về Home
            await this.sleep(500);
            const matchedHref = await this.execJs(webview, `((targetNorm) => {
                const norm = (s) => String(s || '').toLowerCase().normalize('NFC').replace(/\\s+/g, ' ').trim();
                const cards = Array.from(document.querySelectorAll('.project-card'));
                for (const card of cards) {
                    const titleEl = card.querySelector('.project-title-text, .project-title-label');
                    const linkEl = card.querySelector('a.project-thumbnail-container');
                    if (!linkEl) continue;
                    const title = norm(titleEl ? titleEl.textContent : card.textContent);
                    if (title && title === targetNorm) {
                        linkEl.click();
                        return linkEl.href || linkEl.getAttribute('href') || 'clicked';
                    }
                }
                return '';
            })(${JSON.stringify(this.normalizeMatchKey(targetTitle))})`);

            if (matchedHref) {
                options.onStatus?.(`Đã tìm thấy dự án "${targetTitle}" trên Google Flow — đang mở...`);
                const opened = await this.waitForFlowComposer(webview, 18000, options.isCancelled);
                if (opened.loadError) {
                    const liveAuth = await this.checkLiveFlowAuth(webview);
                    if (!liveAuth.authenticated) {
                        const targetDest = this.extractProjectBaseUrl(matchedHref) || 'https://flow.google.com/';
                        const recovered = await this.handleExpiredFlowSession(webview, partition, targetDest, options.onStatus);
                        if (recovered) {
                            const retried = await this.waitForFlowComposer(webview, 18000, options.isCancelled);
                            if (retried.ok) {
                                this.saveProjectInfo(options.projectKey, targetTitle, retried.url);
                                return { projectUrl: retried.url, projectName: targetTitle };
                            }
                        }
                    }
                }
                if (opened.ok) {
                    this.saveProjectInfo(options.projectKey, targetTitle, opened.url);
                    return { projectUrl: opened.url, projectName: targetTitle };
                }
            }
        }

        // Không có dự án cùng tên -> tạo dự án mới riêng cho sản phẩm này và đặt tên theo tên sản phẩm
        options.onStatus?.(`Đang tạo dự án mới "${targetTitle}" trên Google Flow...`);
        const clickNewProjectBtn = async () => {
            await this.execJs(webview, `(() => {
                const newBtn =
                    document.querySelector('button.projects-grid-new-project-button, button.new-project-button, button.new-project-fab') ||
                    Array.from(document.querySelectorAll('button.mat-mdc-fab, button')).find(b =>
                        /dự án mới|new project/i.test(b.textContent || '')
                    );
                if (newBtn) {
                    newBtn.click();
                    return 'clicked_new';
                }
                return 'none';
            })()`);
        };

        await clickNewProjectBtn();

        let created = await this.waitForFlowComposer(webview, 22000, options.isCancelled);
        if (!created.ok) {
            const liveAuth = await this.checkLiveFlowAuth(webview);
            if (!liveAuth.authenticated) {
                const recovered = await this.handleExpiredFlowSession(webview, partition, 'https://flow.google.com/', options.onStatus);
                if (recovered) {
                    await this.sleep(800);
                    await clickNewProjectBtn();
                    created = await this.waitForFlowComposer(webview, 22000, options.isCancelled);
                }
            }
        }
        if (!created.ok) {
            this.revealFlowWebTools();
            throw new Error(
                created.loadError
                    ? 'Google Flow báo "Không tải được dự án" (phiên đăng nhập có thể đã hết hạn hoặc máy chủ Google tạm lỗi). Hãy kiểm tra trên khung Web Tools vừa mở.'
                    : 'Không tìm thấy ô nhập prompt trên Google Flow. Hãy kiểm tra xem trang Google Flow trên Web Tools đã đăng nhập và mở sẵn chưa.',
            );
        }

        // Đặt tên dự án ngay theo tên sản phẩm
        await this.sleep(500);
        options.onStatus?.(`Đang đặt tên dự án "${targetTitle}" trên Google Flow...`);
        await this.renameCurrentFlowProject(webview, targetTitle);
        this.saveProjectInfo(options.projectKey, targetTitle, created.url);
        return { projectUrl: created.url, projectName: targetTitle };
    }

    private ensureAllMediaSidebarTab(webview: any): Promise<void> {
        return this.execJs(webview, `(() => {
            const items = Array.from(document.querySelectorAll('button.mat-mdc-list-item, [role="tab"], nav button'));
            const allTab = items.find(b => /tất cả nội dung|all media|all assets/i.test(b.textContent || ''));
            if (allTab) {
                const isSelected =
                    allTab.getAttribute('aria-selected') === 'true' ||
                    allTab.getAttribute('aria-current') === 'page' ||
                    allTab.classList.contains('active') ||
                    allTab.classList.contains('selected');
                if (!isSelected) allTab.click();
            }
            // Nếu đang ở bộ lọc tab Nhân vật/Hình ảnh/Video phía trên -> quay về tab Tất cả (grid_view)
            const toolbarBtns = Array.from(document.querySelectorAll('button'));
            const allFilterBtn = toolbarBtns.find(b => {
                const aria = (b.getAttribute('aria-label') || '').toLowerCase();
                const title = (b.getAttribute('title') || '').toLowerCase();
                const txt = (b.textContent || '').trim().toLowerCase();
                const rect = b.getBoundingClientRect();
                if (rect.top > 180 || rect.width < 20 || rect.width > 80) return false;
                return txt === 'grid_view' || txt === 'apps' || aria.includes('tất cả') || title.includes('tất cả') || aria === 'all';
            });
            if (allFilterBtn) allFilterBtn.click();
        })()`).then(() => this.sleep(300)).catch(() => {});
    }

    private readSyncedCharactersMap(): Record<string, string[]> {
        try {
            const raw = localStorage.getItem(GoogleFlowWebToolsService.CHARACTER_MAP_STORAGE_KEY);
            if (!raw) return {};
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (_) {
            return {};
        }
    }

    private markCharacterSyncedInFlow(projectUrl: string, charName: string): void {
        const base = this.extractProjectBaseUrl(projectUrl);
        const normName = this.normalizeMatchKey(charName);
        if (!base || !normName) return;
        const map = this.readSyncedCharactersMap();
        const list = Array.isArray(map[base]) ? map[base] : [];
        if (!list.includes(normName)) {
            list.push(normName);
            map[base] = list;
            try {
                localStorage.setItem(GoogleFlowWebToolsService.CHARACTER_MAP_STORAGE_KEY, JSON.stringify(map));
            } catch (_) {}
        }
    }

    private isCharacterSyncedInFlow(projectUrl: string, charName: string): boolean {
        const base = this.extractProjectBaseUrl(projectUrl);
        const normName = this.normalizeMatchKey(charName);
        if (!base || !normName) return false;
        const map = this.readSyncedCharactersMap();
        return Array.isArray(map[base]) && map[base].includes(normName);
    }

    /**
     * Đồng bộ nhân vật của dự án sang tab "Nhân vật" (Characters -> "+ Nhân vật mới") của Google Flow.
     * - Hoạt động tổng quát cho mọi dự án & mọi nhân vật (không hardcode tên/đặc điểm riêng).
     * - Lưu cache theo projectUrl để không tạo trùng hoặc mở lại tab Nhân vật ở từng cảnh.
     * - Nếu giao diện modal "+ Nhân vật mới" của Google Flow thay đổi và không khớp selector,
     *   tự đóng overlay an toàn và fallback sang gắn chip Ingredients trực tiếp (không làm hỏng tiến trình tạo video).
     */
    private async ensureFlowProjectCharacters(
        webview: any,
        projectUrl: string,
        characters: FlowCharacterRegistrationInput[] | undefined,
        onStatus?: (msg: string) => void,
        isCancelled?: () => boolean,
    ): Promise<string[]> {
        const validChars = (Array.isArray(characters) ? characters : [])
            .map((c) => ({
                name: String(c?.name || '').trim(),
                description: String(c?.description || '').trim(),
                base64: String(c?.base64 || '').trim(),
                mimeType: String(c?.mimeType || 'image/png'),
                fileName: String(c?.fileName || '').trim(),
            }))
            .filter((c) => !!c.name);
        if (validChars.length === 0) return [];

        const verifiedNames: string[] = [];
        const pendingChars: typeof validChars = [];
        for (const ch of validChars) {
            if (this.isCharacterSyncedInFlow(projectUrl, ch.name)) {
                verifiedNames.push(ch.name);
            } else {
                pendingChars.push(ch);
            }
        }
        if (pendingChars.length === 0) return verifiedNames;

        // Mở tab bộ lọc "Nhân vật" trên thanh công cụ phía trên của project Google Flow
        const openedTab = await this.execJs(webview, `(() => {
            const btns = Array.from(document.querySelectorAll('button, [role="tab"]'));
            const charBtn = btns.find(b => {
                const rect = b.getBoundingClientRect();
                if (rect.width < 18 || rect.height < 18 || rect.top > 200) return false;
                const aria = (b.getAttribute('aria-label') || '').toLowerCase();
                const title = (b.getAttribute('title') || '').toLowerCase();
                const txt = (b.textContent || '').trim().toLowerCase();
                return aria.includes('nhân vật') || aria.includes('character') ||
                    title.includes('nhân vật') || title.includes('character') ||
                    txt === 'accessibility_new' || txt === 'accessibility' ||
                    txt === 'person' || txt === 'boy' || txt === 'man';
            });
            if (charBtn) {
                charBtn.click();
                return true;
            }
            return false;
        })()`).catch(() => false);

        if (!openedTab) {
            return verifiedNames;
        }
        await this.sleep(500);

        for (const ch of pendingChars) {
            if (isCancelled?.()) break;
            const normName = this.normalizeMatchKey(ch.name);

            // Kiểm tra xem nhân vật đã tồn tại sẵn trong tab Nhân vật chưa
            const alreadyExists = await this.execJs(webview, `((targetNorm) => {
                const norm = (s) => String(s || '').toLowerCase().normalize('NFC').replace(/\\s+/g, ' ').trim();
                const cards = Array.from(document.querySelectorAll('button, a, [role="button"], mat-card, .project-card, [class*="character"]'));
                return cards.some(el => {
                    const r = el.getBoundingClientRect();
                    if (r.top < 80 || r.height < 40 || r.height > 420) return false;
                    const t = norm(el.textContent || '');
                    if (!t || t.includes('nhân vật mới') || t.includes('new character') || t.includes('hình đại diện của tôi') || t.includes('my avatar')) return false;
                    return t === targetNorm || t.includes(targetNorm);
                });
            })(${JSON.stringify(normName)})`).catch(() => false);

            if (alreadyExists) {
                this.markCharacterSyncedInFlow(projectUrl, ch.name);
                verifiedNames.push(ch.name);
                continue;
            }

            if (!ch.base64) continue;
            onStatus?.(`Đang tạo nhân vật "${ch.name}" trong mục Nhân vật của Google Flow...`);

            // Bấm thẻ "+ Nhân vật mới" / "New character"
            const clickedNew = await this.execJs(webview, `(() => {
                const candidates = Array.from(document.querySelectorAll('button, [role="button"], a, div[tabindex], mat-card'));
                const btn = candidates.find(el => {
                    const t = (el.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
                    const r = el.getBoundingClientRect();
                    return r.width > 60 && r.height > 40 && (t === 'nhân vật mới' || t === '+ nhân vật mới' || t.includes('nhân vật mới') || t.includes('new character'));
                });
                if (btn) {
                    btn.click();
                    return true;
                }
                return false;
            })()`).catch(() => false);

            if (!clickedNew) {
                onStatus?.(`Không mở được nút "+ Nhân vật mới" cho "${ch.name}" — vẫn tiếp tục gắn ảnh tham chiếu trực tiếp.`);
                continue;
            }
            await this.sleep(700);

            // Chặn OS file dialog và tải ảnh nhân vật lên modal tạo nhân vật
            const slug = this.slugifyAscii(ch.name) || 'char';
            const ext = ch.mimeType.includes('png') ? 'png' : ch.mimeType.includes('webp') ? 'webp' : 'jpg';
            const uploadPayload = {
                base64: ch.base64,
                mimeType: ch.mimeType,
                fileName: `${slug}_${Date.now().toString(36)}.${ext}`,
            };

            const uploadedImg = await this.execJs(webview, `((f) => {
                let captured = null;
                const origClick = HTMLInputElement.prototype.click;
                HTMLInputElement.prototype.click = function () {
                    if (this.type === 'file') {
                        captured = this;
                        return;
                    }
                    return origClick.apply(this, arguments);
                };
                try {
                    const scope = document.querySelector('.cdk-overlay-pane, [role="dialog"], mat-dialog-container') || document;
                    const uploadBtn = Array.from(scope.querySelectorAll('button, [role="button"], label')).find(el => {
                        const txt = ((el.textContent || '') + ' ' + (el.getAttribute('aria-label') || '')).toLowerCase();
                        return /tải.*lên|upload|chọn ảnh|add image|import/i.test(txt);
                    });
                    if (uploadBtn) uploadBtn.click();
                } finally {
                    HTMLInputElement.prototype.click = origClick;
                }
                if (!captured) {
                    const scope = document.querySelector('.cdk-overlay-pane, [role="dialog"], mat-dialog-container') || document;
                    captured = scope.querySelector('input[type="file"]') || document.querySelector('input[type="file"]');
                }
                if (!captured) return false;
                const binStr = atob(f.base64);
                const bytes = new Uint8Array(binStr.length);
                for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
                const dt = new DataTransfer();
                dt.items.add(new File([bytes], f.fileName, { type: f.mimeType }));
                captured.files = dt.files;
                captured.dispatchEvent(new Event('input', { bubbles: true }));
                captured.dispatchEvent(new Event('change', { bubbles: true }));
                return true;
            })(${JSON.stringify(uploadPayload)})`).catch(() => false);

            if (!uploadedImg) {
                onStatus?.(`Chưa thấy ô tải ảnh trong modal Nhân vật của Flow cho "${ch.name}" — dùng ảnh tham chiếu trực tiếp.`);
                await this.execJs(webview, `(() => {
                    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                    document.querySelectorAll('.cdk-overlay-pane button[aria-label="Đóng"], .cdk-overlay-pane button[aria-label="Close"]').forEach(b => b.click());
                })()`).catch(() => {});
                await this.sleep(300);
                continue;
            }
            await this.sleep(1500);

            // Điền tên nhân vật & mô tả (description + anatomy lock)
            const filledInfo = await this.execJs(webview, `((nameVal, descVal) => {
                const scope = document.querySelector('.cdk-overlay-pane, [role="dialog"], mat-dialog-container') || document;
                const setVal = (el, v) => {
                    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
                    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
                    el.focus();
                    if (setter) setter.call(el, v);
                    else el.value = v;
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                };
                const inputs = Array.from(scope.querySelectorAll('input[type="text"], input:not([type])'));
                const nameInput = inputs.find(i => {
                    const hint = ((i.getAttribute('placeholder') || '') + ' ' + (i.getAttribute('aria-label') || '')).toLowerCase();
                    return /tên|name/i.test(hint);
                }) || inputs[0];
                let okName = false;
                if (nameInput && nameVal) {
                    setVal(nameInput, nameVal);
                    okName = true;
                }
                const descEl =
                    Array.from(scope.querySelectorAll('textarea')).find(t => {
                        const hint = ((t.getAttribute('placeholder') || '') + ' ' + (t.getAttribute('aria-label') || '')).toLowerCase();
                        return /mô tả|thông tin|description|info|prompt|tính cách|personality|trait/i.test(hint);
                    }) ||
                    scope.querySelector('textarea') ||
                    scope.querySelector('.ProseMirror');
                let okDesc = false;
                if (descEl && descVal) {
                    if (descEl.tagName === 'TEXTAREA') {
                        setVal(descEl, descVal.slice(0, 1200));
                        okDesc = true;
                    } else {
                        descEl.focus();
                        document.execCommand('selectAll', false);
                        document.execCommand('insertText', false, descVal.slice(0, 1200));
                        descEl.dispatchEvent(new Event('input', { bubbles: true }));
                        okDesc = true;
                    }
                }
                return { okName, okDesc };
            })(${JSON.stringify(ch.name)}, ${JSON.stringify(ch.description)})`).catch(() => ({ okName: false, okDesc: false }));

            await this.sleep(400);

            // Bấm nút Lưu / Tạo / Xong nếu nút đang sẵn sàng
            const savedClick = await this.execJs(webview, `(() => {
                const scope = document.querySelector('.cdk-overlay-pane, [role="dialog"], mat-dialog-container') || document;
                const btns = Array.from(scope.querySelectorAll('button')).filter(b => !b.disabled && b.getAttribute('aria-disabled') !== 'true');
                const saveBtn = btns.find(b => {
                    const t = (b.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
                    const aria = (b.getAttribute('aria-label') || '').toLowerCase();
                    return /^(lưu|tạo|tạo nhân vật|xong|hoàn tất|save|create|create character|done|confirm|xác nhận)$/i.test(t) ||
                        /lưu|tạo nhân vật|save character|create character/i.test(aria);
                });
                if (saveBtn) {
                    saveBtn.click();
                    return true;
                }
                return false;
            })()`).catch(() => false);

            let verified = false;
            if (savedClick || filledInfo?.okName) {
                for (let retry = 0; retry < 12; retry++) {
                    if (isCancelled?.()) break;
                    await this.sleep(800);
                    const foundCard = await this.execJs(webview, `((targetNorm) => {
                        const norm = (s) => String(s || '').toLowerCase().normalize('NFC').replace(/\\s+/g, ' ').trim();
                        const hasOpenDialog = !!document.querySelector('[role="dialog"], mat-dialog-container');
                        if (hasOpenDialog) return false;
                        const cards = Array.from(document.querySelectorAll('button, a, [role="button"], mat-card, .project-card, [class*="character"]'));
                        return cards.some(el => {
                            const r = el.getBoundingClientRect();
                            if (r.top < 80 || r.height < 40 || r.height > 420) return false;
                            const t = norm(el.textContent || '');
                            return t && !t.includes('nhân vật mới') && !t.includes('new character') && t.includes(targetNorm);
                        });
                    })(${JSON.stringify(normName)})`).catch(() => false);
                    if (foundCard) {
                        verified = true;
                        break;
                    }
                }
            }

            if (verified) {
                this.markCharacterSyncedInFlow(projectUrl, ch.name);
                verifiedNames.push(ch.name);
                onStatus?.(`Đã đăng ký nhân vật "${ch.name}" vào mục Nhân vật Google Flow.`);
            } else {
                onStatus?.(`Chưa xác nhận lưu được nhân vật "${ch.name}" trong modal Nhân vật Flow — đóng modal và dùng ảnh tham chiếu trực tiếp.`);
                await this.execJs(webview, `(() => {
                    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                    document.querySelectorAll('.cdk-overlay-pane button[aria-label="Đóng"], .cdk-overlay-pane button[aria-label="Close"], [role="dialog"] button[aria-label="Đóng"], [role="dialog"] button[aria-label="Close"]').forEach(b => b.click());
                })()`).catch(() => {});
                await this.sleep(300);
            }
        }

        // Quay lại chế độ xem Tất cả nội dung nghe nhìn
        await this.ensureAllMediaSidebarTab(webview);
        return verifiedNames;
    }

    private async clearPromptComposer(webview: any): Promise<void> {
        await this.execJs(webview, `(() => {
            // Đóng mọi overlay đang mở
            document.querySelectorAll('.cdk-overlay-pane button[aria-label="Đóng"], .cdk-overlay-pane button[aria-label="Close"]').forEach(b => b.click());
            document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());

            // Nếu bảng Creative Agent đang mở trang Cài đặt tác nhân -> bấm quay lại khung chat
            const agentPanel = document.querySelector('flow-agent-panel');
            if (agentPanel && !agentPanel.querySelector('.ProseMirror')) {
                const backBtn = Array.from(agentPanel.querySelectorAll('button')).find(b =>
                    (b.textContent || '').includes('arrow_back')
                );
                if (backBtn) backBtn.click();
            }

            // Hỗ trợ cả giao diện cũ (flow-prompt-box) lẫn giao diện Creative Agent mới (flow-base-prompt-box / flow-creative-agent-prompt-box)
            const box = document.querySelector('flow-prompt-box, flow-base-prompt-box, flow-creative-agent-prompt-box');
            const clearBtn = box?.querySelector('button.clear-button, button[aria-label*="Xoá câu lệnh"], button[aria-label*="Xóa câu lệnh"], button[aria-label*="Clear prompt"]');
            if (clearBtn && !clearBtn.disabled) {
                try { clearBtn.click(); } catch (_) {}
            }

            // Gỡ các chip thành phần cũ còn sót trong thanh thành phần
            const chipBtns = Array.from(document.querySelectorAll(
                'flow-prompt-box button.chip-container, flow-base-prompt-box button.chip-container, flow-creative-agent-prompt-box button.chip-container, flow-ingredient-bar button.chip-container'
            ));
            chipBtns.forEach(chip => {
                const cancelIcon = chip.querySelector('.hover-icon-overlay, mat-icon, button, [role="button"]');
                try { (cancelIcon || chip).click(); } catch (_) {}
            });

            const pm = document.querySelector('.ProseMirror');
            if (pm) {
                pm.focus();
                document.execCommand('selectAll', false);
                document.execCommand('delete', false);
            }
        })()`);
        await this.sleep(450);
    }

    private async isCreativeAgentPromptUi(webview: any): Promise<boolean> {
        try {
            return Boolean(
                await this.execJs(webview, 
                    `!!document.querySelector('flow-creative-agent-prompt-box, flow-agent-panel')`,
                ),
            );
        } catch (_) {
            return false;
        }
    }

    private async ensureCreativeAgentAutoConfirmVideo(webview: any): Promise<void> {
        try {
            const opened = await this.execJs(webview, `(() => {
                const btn = document.querySelector('flow-agent-panel button[aria-label*="Cài đặt tác nhân"], flow-agent-panel button[aria-label*="Agent settings"]');
                if (!btn) return false;
                btn.click();
                return true;
            })()`);
            if (!opened) return;
            await this.sleep(400);
            await this.execJs(webview, `(() => {
                const panel = document.querySelector('flow-agent-panel');
                if (!panel) return;
                const neverBtn = Array.from(panel.querySelectorAll('button, [role="radio"], [role="option"], mat-radio-button, mat-button-toggle button')).find(el => {
                    const t = (el.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
                    return t === 'không bao giờ' || t.startsWith('không bao giờ') || t === 'never' || t.startsWith('never');
                });
                if (neverBtn && neverBtn.getAttribute('aria-checked') !== 'true') {
                    neverBtn.click();
                }
            })()`);
            await this.sleep(250);
            await this.execJs(webview, `(() => {
                const panel = document.querySelector('flow-agent-panel');
                const backBtn = Array.from(panel?.querySelectorAll('button') || []).find(b =>
                    (b.textContent || '').includes('arrow_back')
                );
                if (backBtn) backBtn.click();
            })()`);
            await this.sleep(350);
        } catch (_) {}
    }

    private async applyFlowVideoDuration(
        webview: any,
        targetDurationSec: number,
        onStatus?: (msg: string) => void,
    ): Promise<{ appliedDurationSec?: number; durationMessage?: string }> {
        const res = await this.execJs<{
            mode?: string;
            picked?: number;
            exact?: boolean;
            min?: number;
            max?: number;
            step?: number;
            available?: number[];
            overlaySummary?: string;
        }>(webview, `((target) => {
            const parseDur = (txt) => {
                const m = String(txt || '').replace(/\\s+/g, ' ').trim().match(/^(\\d+(?:\\.\\d+)?)\\s*(?:giây|s|sec|seconds?)$/i);
                return m ? Number(m[1]) : NaN;
            };
            const parseAnyDur = (txt) => {
                const m = String(txt || '').replace(/\\s+/g, ' ').trim().match(/\\b(\\d+(?:\\.\\d+)?)\\s*(?:giây|s|sec|seconds?)\\b/i);
                return m ? Number(m[1]) : NaN;
            };
            const chooseBest = (items) => {
                const sorted = [...items].sort((a, b) => a.sec - b.sec);
                const exact = sorted.find(x => Math.abs(x.sec - target) < 0.01);
                if (exact) return { item: exact, exact: true, sorted };
                const ge = sorted.find(x => x.sec >= target);
                if (ge) return { item: ge, exact: false, sorted };
                return { item: sorted[sorted.length - 1], exact: false, sorted };
            };
            const panes = Array.from(document.querySelectorAll('.cdk-overlay-pane'))
                .filter(p => {
                    const style = window.getComputedStyle(p);
                    if (style.display === 'none' || style.visibility === 'hidden') return false;
                    return !!p.querySelector('input[type="range"], [role="slider"], select, button[role="radio"], [role="combobox"], mat-select, button');
                });
            const root = panes[panes.length - 1] || document;
            const labelHint = (el) => {
                let cur = el;
                for (let d = 0; d < 4 && cur; d++) {
                    const t = (cur.textContent || '') + ' ' + (cur.getAttribute?.('aria-label') || '');
                    if (/độ dài|thời lượng|duration|length|giây|sec/i.test(t)) return true;
                    cur = cur.parentElement;
                }
                return false;
            };

            // 1) Native range slider (Angular Material <mat-slider> / Omni Flash 1.2)
            const rangeInputs = Array.from(root.querySelectorAll('input[type="range"]'));
            const rangeEl = rangeInputs.find(labelHint) || (rangeInputs.length === 1 ? rangeInputs[0] : null);
            if (rangeEl) {
                const min = Number(rangeEl.min || rangeEl.getAttribute('aria-valuemin') || 1);
                const max = Number(rangeEl.max || rangeEl.getAttribute('aria-valuemax') || 15);
                const step = Number(rangeEl.step || 1) || 1;
                const clamped = Math.max(min, Math.min(max, min + Math.round((target - min) / step) * step));
                const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
                try { rangeEl.focus(); } catch (_) {}
                if (setter) setter.call(rangeEl, String(clamped));
                else rangeEl.value = String(clamped);
                rangeEl.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
                rangeEl.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
                try { rangeEl.blur(); } catch (_) {}
                const finalVal = Number(rangeEl.value);
                return {
                    mode: 'range_slider',
                    picked: Number.isFinite(finalVal) ? finalVal : clamped,
                    exact: Math.abs((Number.isFinite(finalVal) ? finalVal : clamped) - target) < 0.01,
                    min,
                    max,
                    step,
                };
            }

            // 2) Custom ARIA [role="slider"] (no inner <input type="range">)
            const ariaSliders = Array.from(root.querySelectorAll('[role="slider"]'));
            const ariaEl = ariaSliders.find(labelHint) || (ariaSliders.length === 1 ? ariaSliders[0] : null);
            if (ariaEl) {
                const min = Number(ariaEl.getAttribute('aria-valuemin') || 1);
                const max = Number(ariaEl.getAttribute('aria-valuemax') || 15);
                let cur = Number(ariaEl.getAttribute('aria-valuenow') || min);
                const clamped = Math.max(min, Math.min(max, Math.round(target)));
                try { ariaEl.focus(); } catch (_) {}
                const key = clamped > cur ? 'ArrowRight' : 'ArrowLeft';
                const steps = Math.min(40, Math.abs(clamped - cur));
                for (let k = 0; k < steps; k++) {
                    ariaEl.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
                    ariaEl.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }));
                }
                let after = Number(ariaEl.getAttribute('aria-valuenow') || NaN);
                if (!Number.isFinite(after) || Math.abs(after - clamped) > 0.5) {
                    const rect = ariaEl.getBoundingClientRect();
                    if (rect.width > 0 && max > min) {
                        const x = rect.left + rect.width * ((clamped - min) / (max - min));
                        const y = rect.top + rect.height / 2;
                        ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(ev => {
                            ariaEl.dispatchEvent(new MouseEvent(ev, { bubbles: true, cancelable: true, clientX: x, clientY: y }));
                        });
                        after = Number(ariaEl.getAttribute('aria-valuenow') || NaN);
                    }
                }
                return {
                    mode: 'aria_slider',
                    picked: Number.isFinite(after) ? after : undefined,
                    exact: Number.isFinite(after) ? Math.abs(after - target) < 0.01 : false,
                    min,
                    max,
                };
            }

            // 3) Native <select>
            const selects = Array.from(root.querySelectorAll('select'));
            const durSelect = selects.find(s => Array.from(s.options).some(o => Number.isFinite(parseDur(o.textContent))));
            if (durSelect) {
                const opts = Array.from(durSelect.options)
                    .map(el => ({ el, sec: parseDur(el.textContent) }))
                    .filter(x => Number.isFinite(x.sec) && x.sec > 0);
                if (opts.length > 0) {
                    const best = chooseBest(opts);
                    durSelect.value = best.item.el.value;
                    durSelect.dispatchEvent(new Event('input', { bubbles: true }));
                    durSelect.dispatchEvent(new Event('change', { bubbles: true }));
                    return {
                        mode: 'select',
                        picked: best.item.sec,
                        exact: best.exact,
                        min: best.sorted[0].sec,
                        max: best.sorted[best.sorted.length - 1].sec,
                        available: best.sorted.map(x => x.sec),
                    };
                }
            }

            // 4) Radio buttons (e.g. "4 giây", "8 giây", "10 giây", "15 giây", "4s", "8s", "10s")
            const radios = Array.from(root.querySelectorAll('button[role="radio"]'))
                .map(el => ({ el, sec: parseDur(el.textContent) }))
                .filter(x => Number.isFinite(x.sec) && x.sec > 0);
            if (radios.length > 0) {
                const best = chooseBest(radios);
                if (best.item.el.getAttribute('aria-checked') !== 'true') {
                    best.item.el.click();
                }
                return {
                    mode: 'radio',
                    picked: best.item.sec,
                    exact: best.exact,
                    min: best.sorted[0].sec,
                    max: best.sorted[best.sorted.length - 1].sec,
                    available: best.sorted.map(x => x.sec),
                };
            }

            // 5) Dropdown button / mat-select / combobox (SVG chevron or arrow_drop_down)
            const triggers = Array.from(root.querySelectorAll('button, [role="combobox"], mat-select'));
            const durBtn = triggers.find(b => {
                if (b.getAttribute('role') === 'radio') return false;
                const txt = (b.textContent || '').replace(/\\s+/g, ' ').trim();
                if (!/\\b\\d+(?:\\.\\d+)?\\s*(?:giây|s|sec|seconds?)\\b/i.test(txt)) return false;
                if (/\\b(720p|1080p|360p|4k|x1|x2|x4|9:16|16:9|1:1)\\b/i.test(txt)) return false;
                return (
                    b.getAttribute('role') === 'combobox' ||
                    b.tagName === 'MAT-SELECT' ||
                    b.hasAttribute('aria-haspopup') ||
                    /arrow_drop_down|expand_more/i.test(txt) ||
                    !!b.querySelector('svg, mat-icon')
                );
            });
            if (durBtn) {
                const curSec = parseAnyDur(durBtn.textContent);
                if (Number.isFinite(curSec) && Math.abs(curSec - target) < 0.01) {
                    return { mode: 'dropdown_current', picked: curSec, exact: true };
                }
                durBtn.click();
                return { mode: 'dropdown_opened' };
            }

            // Diagnostic summary when no duration control was matched
            const summary = Array.from(root.querySelectorAll('input, select, [role="slider"], [role="combobox"], button[role="radio"], button'))
                .slice(0, 20)
                .map(el => {
                    const txt = (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 28);
                    return el.tagName.toLowerCase() + (el.getAttribute('type') ? ':' + el.getAttribute('type') : '') + (el.getAttribute('role') ? '[' + el.getAttribute('role') + ']' : '') + (txt ? '(' + txt + ')' : '');
                })
                .join(', ');
            return { mode: 'none', overlaySummary: summary };
        })(${targetDurationSec})`);

        let effectiveRes = res || {};
        if (res?.mode === 'dropdown_opened') {
            await this.sleep(350);
            const dropRes = await this.execJs<{
                picked?: number;
                exact?: boolean;
                min?: number;
                max?: number;
                available?: number[];
            }>(webview, `((target) => {
                const parseDur = (txt) => {
                    const m = String(txt || '').replace(/\\s+/g, ' ').trim().match(/^(\\d+(?:\\.\\d+)?)\\s*(?:giây|s|sec|seconds?)$/i);
                    return m ? Number(m[1]) : NaN;
                };
                const allPanes = Array.from(document.querySelectorAll('.cdk-overlay-pane'));
                const opts = allPanes
                    .flatMap(p => Array.from(p.querySelectorAll('[role="menuitem"], [role="option"], mat-option, button')))
                    .filter(el => !/arrow_drop_down|expand_more/i.test(el.textContent || '') && !el.hasAttribute('aria-haspopup'))
                    .map(el => ({ el, sec: parseDur(el.textContent) }))
                    .filter(x => Number.isFinite(x.sec) && x.sec > 0);
                if (opts.length === 0) return {};
                const sorted = [...opts].sort((a, b) => a.sec - b.sec);
                const exact = sorted.find(x => Math.abs(x.sec - target) < 0.01);
                const best = exact || sorted.find(x => x.sec >= target) || sorted[sorted.length - 1];
                best.el.click();
                return {
                    picked: best.sec,
                    exact: Boolean(exact),
                    min: sorted[0].sec,
                    max: sorted[sorted.length - 1].sec,
                    available: sorted.map(x => x.sec),
                };
            })(${targetDurationSec})`);
            await this.sleep(300);
            effectiveRes = { ...res, ...dropRes };
        }

        let durationMessage = '';
        if (effectiveRes.max && effectiveRes.max < targetDurationSec) {
            const rangeText = effectiveRes.available?.length
                ? `${effectiveRes.available.join('s, ')}s`
                : `${effectiveRes.min || 1}s–${effectiveRes.max}s`;
            durationMessage = `Google Flow trên tài khoản/model hiện tại chỉ hỗ trợ thời lượng ${rangeText} (yêu cầu ${targetDurationSec}s) — đã chọn tối đa ${effectiveRes.picked || effectiveRes.max}s.`;
            onStatus?.(durationMessage);
        } else if (effectiveRes.mode === 'none') {
            durationMessage = `Không tìm thấy mục chỉnh thời lượng trong popover Google Flow (yêu cầu ${targetDurationSec}s).`;
            onStatus?.(durationMessage);
        }
        console.info('[GoogleFlow][Duration] apply result:', {
            targetDurationSec,
            ...effectiveRes,
        });
        return {
            appliedDurationSec: effectiveRes.picked,
            durationMessage: durationMessage || undefined,
        };
    }

    private async configureFlowSettings(
        webview: any,
        options: {
            mode: 'image' | 'video';
            aspectRatio: '9:16' | '16:9' | '1:1' | '4:3' | '3:4';
            videoSubMode?: 'ingredients' | 'frames';
            durationSec?: number;
        },
        onStatus?: (msg: string) => void,
        durationDiagOut?: { appliedDurationSec?: number; durationMessage?: string },
    ): Promise<boolean> {
        const targetDurationSec =
            options.mode === 'video' &&
            Number.isFinite(Number(options.durationSec)) &&
            Number(options.durationSec) > 0
                ? Math.max(1, Math.round(Number(options.durationSec)))
                : 0;
        const isCreativeAgent = await this.isCreativeAgentPromptUi(webview);
        if (isCreativeAgent) {
            onStatus?.(
                options.mode === 'image'
                    ? `Đang chuẩn bị tạo Hình ảnh (${options.aspectRatio} · x1) trên Google Flow...`
                    : `Đang chuẩn bị dựng Video (${options.aspectRatio}${targetDurationSec ? ` · ${targetDurationSec}s` : ''} · x1) trên Google Flow...`,
            );
            if (options.mode === 'video') {
                await this.ensureCreativeAgentAutoConfirmVideo(webview);
            } else if (options.mode === 'image') {
                const hasSettingsTrigger = await this.execJs<boolean>(webview, `(() => {
                    const trig = document.querySelector('.settings-trigger-button');
                    if (!trig || trig.hidden) return false;
                    const r = trig.getBoundingClientRect();
                    return r.width > 10 && r.height > 10;
                })()`).catch(() => false);
                if (hasSettingsTrigger) {
                    await this.execJs(webview, `(() => {
                        document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());
                        const trig = document.querySelector('.settings-trigger-button');
                        if (trig && !trig.hidden) trig.click();
                    })()`).catch(() => {});
                    await this.sleep(400);
                    await this.ensureFlowImageModeSelected(webview);
                    await this.applyFlowImageAspectRatio(webview, options.aspectRatio, onStatus);
                    await this.execJs(webview, `(() => {
                        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                        document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());
                    })()`).catch(() => {});
                    await this.sleep(250);
                } else {
                    // Thử 1: nút tỉ lệ nằm trực tiếp trong composer của Creative Agent
                    let setOk = await this.applyFlowImageAspectRatio(
                        webview,
                        options.aspectRatio,
                        onStatus,
                        'flow-creative-agent-prompt-box, flow-base-prompt-box, flow-prompt-box',
                        false,
                    );
                    // Thử 2: mở "Cài đặt tác nhân" / "Agent settings" trong flow-agent-panel
                    if (!setOk) {
                        const openedAgentSettings = await this.execJs<boolean>(webview, `(() => {
                            const btn = document.querySelector('flow-agent-panel button[aria-label*="Cài đặt tác nhân"], flow-agent-panel button[aria-label*="Agent settings"]');
                            if (!btn) return false;
                            btn.click();
                            return true;
                        })()`).catch(() => false);
                        if (openedAgentSettings) {
                            await this.sleep(450);
                            setOk = await this.applyFlowImageAspectRatio(
                                webview,
                                options.aspectRatio,
                                onStatus,
                                'flow-agent-panel, .cdk-overlay-pane',
                                true,
                            );
                            await this.execJs(webview, `(() => {
                                document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                                const panel = document.querySelector('flow-agent-panel');
                                const backBtn = Array.from(panel?.querySelectorAll('button') || []).find(b =>
                                    (b.textContent || '').includes('arrow_back')
                                );
                                if (backBtn) backBtn.click();
                            })()`).catch(() => {});
                            await this.sleep(350);
                        } else {
                            const domSummary = await this.execJs<string>(webview, `(() => {
                                const btns = Array.from(document.querySelectorAll('flow-agent-panel button, flow-creative-agent-prompt-box button, flow-base-prompt-box button, .settings-trigger-button'))
                                    .filter(b => { const r = b.getBoundingClientRect(); return r.width > 10 && r.height > 10; })
                                    .map(b => (b.textContent || b.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim())
                                    .filter(Boolean)
                                    .slice(0, 12);
                                return btns.join(' | ');
                            })()`).catch(() => '');
                            console.info('[GoogleFlow][ImageAspect] no settings trigger in Creative Agent:', { aspectRatio: options.aspectRatio, domSummary });
                            onStatus?.(`Lưu ý: Creative Agent không có nút cài đặt tỉ lệ ${options.aspectRatio} (đang thấy: ${domSummary || 'trống'}).`);
                        }
                    }
                }
            }
            return true;
        }

        onStatus?.(
            options.mode === 'image'
                ? `Đang thiết lập chế độ Hình ảnh (${options.aspectRatio} · x1) trên Google Flow...`
                : `Đang thiết lập chế độ Video (${options.aspectRatio}${targetDurationSec ? ` · ${targetDurationSec}s` : ''} · x1) trên Google Flow...`,
        );

        const modeTarget = options.mode;
        const aspectTarget = options.aspectRatio;
        const subModeTarget = options.videoSubMode || 'ingredients';

        // 1) Mở popover cài đặt và chọn Mode (Hình ảnh / Video)
        await this.execJs(webview, `(() => {
            document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());
            const trig = document.querySelector('.settings-trigger-button');
            if (trig && !trig.hidden) trig.click();
        })()`);
        await this.sleep(450);

        await this.execJs(webview, `(() => {
            const radios = Array.from(document.querySelectorAll('.cdk-overlay-pane button[role="radio"]'));
            const modeBtn = radios.find(b => {
                const t = (b.textContent || '').trim().toLowerCase();
                return ${JSON.stringify(modeTarget)} === 'image'
                    ? (t.includes('hình ảnh') || t.includes('image'))
                    : t.includes('video');
            });
            if (modeBtn && modeBtn.getAttribute('aria-checked') !== 'true') {
                modeBtn.click();
            }
        })()`);
        await this.sleep(450);
        if (modeTarget === 'image') {
            await this.ensureFlowImageModeSelected(webview);
        }

        // 2) Chọn x1 + tỉ lệ khung hình + sub-mode (nếu là video)
        await this.execJs(webview, `(() => {
            const radios = Array.from(document.querySelectorAll('.cdk-overlay-pane button[role="radio"]'));
            const clickRadio = (pred) => {
                const btn = radios.find(pred);
                if (btn && btn.getAttribute('aria-checked') !== 'true') btn.click();
            };

            // Luôn đặt x1 để tránh tốn tín dụng thừa
            clickRadio(b => (b.textContent || '').trim().toLowerCase() === 'x1');

            if (${JSON.stringify(modeTarget)} === 'video') {
                if (${JSON.stringify(subModeTarget)} === 'frames') {
                    clickRadio(b => /khung hình|frame/i.test(b.textContent || ''));
                } else {
                    clickRadio(b => /thành phần|ingredient/i.test(b.textContent || ''));
                }
                clickRadio(b => (b.textContent || '').includes(${JSON.stringify(aspectTarget)}));
            }
        })()`);
        await this.sleep(350);

        // 2b) Mode Video -> chọn thời lượng (slider mat-slider / ARIA slider / select / radio / dropdown)
        if (modeTarget === 'video' && targetDurationSec > 0) {
            const durDiag = await this.applyFlowVideoDuration(
                webview,
                targetDurationSec,
                onStatus,
            );
            if (durationDiagOut) {
                Object.assign(durationDiagOut, durDiag);
            }
        }

        // Mode Hình ảnh -> chọn tỉ lệ khung hình (hỗ trợ cả radio buttons lẫn dropdown/combobox không phụ thuộc ligature arrow_drop_down)
        if (modeTarget === 'image') {
            await this.applyFlowImageAspectRatio(webview, aspectTarget, onStatus);
        }

        // Đóng popover cài đặt
        await this.execJs(webview, `(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());
        })()`);
        await this.sleep(300);

        if (modeTarget === 'video' && targetDurationSec > 0 && durationDiagOut) {
            const triggerText = await this.execJs<string>(
                webview,
                `(() => (document.querySelector('.settings-trigger-button')?.textContent || '').replace(/\\s+/g, ' ').trim())()`,
            ).catch(() => '');
            const m = String(triggerText || '').match(/(\d+(?:\.\d+)?)\s*(?:giây|s|sec|seconds?)/i);
            const triggerSec = m ? Number(m[1]) : NaN;
            if (Number.isFinite(triggerSec) && triggerSec > 0) {
                durationDiagOut.appliedDurationSec = triggerSec;
                if (
                    Math.abs(triggerSec - targetDurationSec) > 0.5 &&
                    !durationDiagOut.durationMessage
                ) {
                    durationDiagOut.durationMessage = `Google Flow vẫn hiển thị ${triggerSec}s sau khi cấu hình ${targetDurationSec}s (${triggerText}).`;
                }
            }
            console.info('[GoogleFlow][Duration] trigger after close:', {
                targetDurationSec,
                triggerText,
                appliedDurationSec: durationDiagOut.appliedDurationSec,
                durationMessage: durationDiagOut.durationMessage,
            });
        }
        return false;
    }

    private async ensureFlowImageModeSelected(webview: any): Promise<boolean> {
        const res: { found: boolean; checked: boolean; x?: number; y?: number; text?: string } =
            await this.execJs<{ found: boolean; checked: boolean; x?: number; y?: number; text?: string }>(webview, `(() => {
                const els = Array.from(document.querySelectorAll('.cdk-overlay-pane button[role="radio"], .cdk-overlay-pane [role="radio"], .cdk-overlay-pane [role="tab"], .cdk-overlay-pane mat-button-toggle button'));
                const modeBtn = els.find(b => {
                    const r = b.getBoundingClientRect();
                    if (r.width < 12 || r.height < 12) return false;
                    const t = ((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')).trim().toLowerCase();
                    return t.includes('hình ảnh') || t.includes('image');
                });
                if (!modeBtn) return { found: false, checked: false };
                const checked =
                    modeBtn.getAttribute('aria-checked') === 'true' ||
                    modeBtn.getAttribute('aria-selected') === 'true' ||
                    modeBtn.getAttribute('aria-pressed') === 'true';
                if (!checked) modeBtn.click();
                const r = modeBtn.getBoundingClientRect();
                return {
                    found: true,
                    checked:
                        modeBtn.getAttribute('aria-checked') === 'true' ||
                        modeBtn.getAttribute('aria-selected') === 'true' ||
                        modeBtn.getAttribute('aria-pressed') === 'true',
                    x: r.left + r.width / 2,
                    y: r.top + r.height / 2,
                    text: (modeBtn.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 40),
                };
            })()`).catch(() => ({ found: false, checked: false }));

        if (res.found && !res.checked && res.x && res.y) {
            await this.sleep(200);
            await this.sendTrustedClickAt(webview, res.x, res.y);
            await this.sleep(400);
        } else if (res.found) {
            await this.sleep(250);
        }
        return res.found;
    }

    private async applyFlowImageAspectRatio(
        webview: any,
        aspectTarget: string,
        onStatus?: (msg: string) => void,
        rootSelector: string = '.cdk-overlay-pane',
        emitWarning: boolean = true,
    ): Promise<boolean> {
        const cleanTarget = String(aspectTarget || '').trim();
        if (!cleanTarget) return false;

        // Tránh \b vì Angular Material ghép text icon + label không có dấu cách (VD: "crop_portrait9:16", "crop_landscape4:3")
        const ratioPattern = new RegExp(`(^|[^\\d])${cleanTarget.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\d]|$)`);
        const readTxtJs = `
            const readTxt = (el) => {
                try {
                    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                    const parts = [];
                    let n;
                    while ((n = w.nextNode())) {
                        const s = (n.nodeValue || '').trim();
                        if (s) parts.push(s);
                    }
                    const aria = (el.getAttribute && el.getAttribute('aria-label')) || '';
                    if (aria.trim()) parts.push(aria.trim());
                    return parts.join(' ').replace(/\\s+/g, ' ').trim();
                } catch (_) {
                    return (((el.innerText || el.textContent || '') + ' ' + (el.getAttribute?.('aria-label') || '')).replace(/\\s+/g, ' ').trim());
                }
            };
            const makeRatioRe = (t) => new RegExp('(^|[^\\\\d])' + t + '([^\\\\d]|$)');
            const arRe = /(^|[^\\d])(9:16|16:9|1:1|4:3|3:4)([^\\d]|$)/;
        `;
        const iconHintMap: Record<string, string[]> = {
            '16:9': ['crop_16_9', 'widescreen'],
            '9:16': ['crop_9_16'],
            '1:1': ['crop_square'],
            '4:3': ['crop_4_3'],
            '3:4': ['crop_3_4'],
        };
        const iconHints = iconHintMap[cleanTarget] || [];

        // 1) Thử chọn trực tiếp từ nhóm radio / tab / toggle button trong vùng rootSelector
        const radioRes: { found: boolean; checked: boolean; x?: number; y?: number; text?: string } =
            await this.execJs<{ found: boolean; checked: boolean; x?: number; y?: number; text?: string }>(webview, `((target, hints, rootSel) => {
                ${readTxtJs}
                const re = makeRatioRe(target);
                const roots = Array.from(document.querySelectorAll(rootSel));
                const radios = roots.flatMap(rt => Array.from(rt.querySelectorAll('button[role="radio"], [role="radio"], [role="menuitemradio"], mat-button-toggle button, [role="tab"]')));
                const visible = radios.filter(el => {
                    const r = el.getBoundingClientRect();
                    return r.width > 12 && r.height > 12;
                });
                // Ưu tiên khớp chính xác chữ tỉ lệ (VD: "4:3"), sau đó mới fallback theo icon gợi ý
                const match =
                    visible.find(el => re.test(readTxt(el))) ||
                    visible.find(el => {
                        const low = readTxt(el).toLowerCase();
                        return hints.some(h => h.length > 3 && low.includes(h));
                    });
                if (!match) return { found: false, checked: false };
                const isChecked = (el) =>
                    el.getAttribute('aria-checked') === 'true' ||
                    el.getAttribute('aria-selected') === 'true' ||
                    el.getAttribute('aria-pressed') === 'true';
                if (!isChecked(match)) match.click();
                const r = match.getBoundingClientRect();
                return {
                    found: true,
                    checked: isChecked(match),
                    x: r.left + r.width / 2,
                    y: r.top + r.height / 2,
                    text: readTxt(match).slice(0, 40),
                };
            })(${JSON.stringify(cleanTarget)}, ${JSON.stringify(iconHints)}, ${JSON.stringify(rootSelector)})`).catch(() => ({ found: false, checked: false }));

        if (radioRes.found) {
            if (!radioRes.checked && radioRes.x && radioRes.y) {
                await this.sleep(200);
                await this.sendTrustedClickAt(webview, radioRes.x, radioRes.y);
                await this.sleep(250);
            }
            console.info('[GoogleFlow][ImageAspect] radio result:', { cleanTarget, rootSelector, radioRes });
            return true;
        }

        // 2) Thử mở dropdown / combobox chứa tỉ lệ khung hình (không bắt buộc có chữ arrow_drop_down)
        const triggerRes: {
            found: boolean;
            already: boolean;
            x?: number;
            y?: number;
            text?: string;
            paneCountBefore?: number;
            candidates?: string[];
        } = await this.execJs(webview, `((target, rootSel) => {
            ${readTxtJs}
            const targetRe = makeRatioRe(target);
            const paneCountBefore = Array.from(document.querySelectorAll('.cdk-overlay-pane')).filter(p => {
                const st = window.getComputedStyle(p);
                return st.display !== 'none' && st.visibility !== 'hidden' && p.querySelector('button, [role="menuitem"], [role="menuitemradio"], [role="option"], mat-option');
            }).length;
            const roots = Array.from(document.querySelectorAll(rootSel));
            const btns = roots.flatMap(rt => Array.from(rt.querySelectorAll('button, [role="combobox"], mat-select'))).filter(b => {
                const r = b.getBoundingClientRect();
                return r.width > 12 && r.height > 12;
            });
            const candidates = btns
                .map(b => readTxt(b))
                .filter(Boolean)
                .slice(0, 20);
            const arBtn = btns.find(b => {
                if (b.getAttribute('role') === 'radio') return false;
                const txt = readTxt(b);
                if (!arRe.test(txt)) return false;
                const role = (b.getAttribute('role') || '').toLowerCase();
                return (
                    b.tagName === 'MAT-SELECT' ||
                    role === 'combobox' ||
                    b.hasAttribute('aria-haspopup') ||
                    /arrow_drop_down|expand_more|keyboard_arrow_down/i.test(txt) ||
                    !!b.querySelector('svg, mat-icon') ||
                    txt.length <= 24
                );
            });
            if (!arBtn) return { found: false, already: false, paneCountBefore, candidates };
            const t = readTxt(arBtn);
            if (targetRe.test(t)) return { found: true, already: true, text: t, paneCountBefore };
            arBtn.click();
            const r = arBtn.getBoundingClientRect();
            return { found: true, already: false, x: r.left + r.width / 2, y: r.top + r.height / 2, text: t, paneCountBefore };
        })(${JSON.stringify(cleanTarget)}, ${JSON.stringify(rootSelector)})`).catch(() => ({ found: false, already: false }));

        if (triggerRes.found && triggerRes.already) {
            console.info('[GoogleFlow][ImageAspect] already set:', { cleanTarget, rootSelector, text: triggerRes.text });
            return true;
        }
        if (!triggerRes.found) {
            console.info('[GoogleFlow][ImageAspect] trigger not found:', { cleanTarget, rootSelector, candidates: triggerRes.candidates });
            if (emitWarning) {
                const list = (triggerRes.candidates || []).slice(0, 10).join(' | ');
                onStatus?.(`Lưu ý: Không tìm thấy nút chọn tỉ lệ ${cleanTarget} trên Google Flow (đang thấy: ${list || 'trống'}).`);
            }
            return false;
        }

        await this.sleep(350);

        const countActivePanes = async () =>
            this.execJs<number>(webview, `Array.from(document.querySelectorAll('.cdk-overlay-pane')).filter(p => {
                const st = window.getComputedStyle(p);
                return st.display !== 'none' && st.visibility !== 'hidden' && p.querySelector('button, [role="menuitem"], [role="menuitemradio"], [role="option"], mat-option');
            }).length`).catch(() => 0);

        const beforeCount = Number(triggerRes.paneCountBefore || 0);
        if ((await countActivePanes()) <= beforeCount && triggerRes.x && triggerRes.y) {
            await this.sendTrustedClickAt(webview, triggerRes.x, triggerRes.y);
            await this.sleep(350);
        }

        const clickOption = async (useTrusted: boolean) => {
            const optRes: { found: boolean; x?: number; y?: number; text?: string; menuItems?: string[] } =
                await this.execJs<{ found: boolean; x?: number; y?: number; text?: string; menuItems?: string[] }>(webview, `((target, triggerText, clickNow) => {
                    ${readTxtJs}
                    const targetRe = makeRatioRe(target);
                    const panes = Array.from(document.querySelectorAll('.cdk-overlay-pane')).filter(p => {
                        const st = window.getComputedStyle(p);
                        return st.display !== 'none' && st.visibility !== 'hidden' && p.querySelector('[role="menuitem"], [role="menuitemradio"], [role="option"], mat-option, button');
                    });
                    const searchRoot = panes.length > 0 ? panes[panes.length - 1] : document;
                    const opts = Array.from(searchRoot.querySelectorAll('[role="menuitem"], [role="menuitemradio"], [role="option"], mat-option, button')).filter(el => {
                        const r = el.getBoundingClientRect();
                        return r.width > 12 && r.height > 12;
                    });
                    const menuItems = opts
                        .map(el => readTxt(el))
                        .filter(Boolean)
                        .slice(0, 20);
                    const match = opts.find(el => {
                        const txt = readTxt(el);
                        if (!targetRe.test(txt)) return false;
                        if (triggerText && txt === triggerText && /arrow_drop_down|expand_more|keyboard_arrow_down/i.test(txt)) return false;
                        return true;
                    });
                    if (!match) return { found: false, menuItems };
                    const r = match.getBoundingClientRect();
                    if (clickNow) match.click();
                    return {
                        found: true,
                        x: r.left + r.width / 2,
                        y: r.top + r.height / 2,
                        text: readTxt(match).slice(0, 40),
                    };
                })(${JSON.stringify(cleanTarget)}, ${JSON.stringify(triggerRes.text || '')}, ${JSON.stringify(!useTrusted)})`).catch(() => ({ found: false }));
            if (optRes.found && useTrusted && optRes.x && optRes.y) {
                await this.sendTrustedClickAt(webview, optRes.x, optRes.y);
            }
            return optRes;
        };

        let optRes = await clickOption(false);
        await this.sleep(300);

        const readCurrentRatioText = async () =>
            this.execJs<string>(
                webview,
                `((rootSel) => {
                    ${readTxtJs}
                    const roots = Array.from(document.querySelectorAll(rootSel + ', .settings-trigger-button'));
                    const btns = roots.flatMap(rt => rt.matches('.settings-trigger-button') ? [rt] : Array.from(rt.querySelectorAll('button, [role="combobox"], mat-select')));
                    const hit = btns.find(b => arRe.test(readTxt(b)));
                    return hit ? readTxt(hit) : '';
                })(${JSON.stringify(rootSelector)})`,
            ).catch(() => '');

        let verified = await readCurrentRatioText();
        if (!ratioPattern.test(String(verified || '')) && optRes.found && optRes.x && optRes.y) {
            await this.sendTrustedClickAt(webview, optRes.x, optRes.y);
            await this.sleep(300);
            verified = await readCurrentRatioText();
        }

        const ok = ratioPattern.test(String(verified || ''));
        if (!ok && emitWarning) {
            const items = (optRes.menuItems || []).slice(0, 10).join(' | ');
            onStatus?.(`Lưu ý: Google Flow chưa xác nhận được tỉ lệ ${cleanTarget} (đang hiển thị: ${verified || 'không rõ'}; menu: ${items || 'không có'}).`);
        }
        console.info('[GoogleFlow][ImageAspect] dropdown result:', { cleanTarget, rootSelector, triggerRes, optRes, verified, ok });
        return ok;
    }

    private slugifyAscii(raw?: string): string {
        return String(raw || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .replace(/Đ/g, 'D')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 24);
    }

    private buildAsymmetricAnatomyLock(promptText?: string): string {
        const text = String(promptText || '');
        if (!text || text.includes('ANATOMY LEFT/RIGHT LOCK')) return '';
        const low = text.toLowerCase();
        const hasMark =
            /(hình xăm|xăm|tattoo|sẹo|scar|vết bớt|birthmark|bịt mắt|eyepatch|băng|bandage|armband|đồng hồ|watch|khuyên|earring|vòng tay|bracelet|túi đeo|strap|rẽ ngôi|hair part|tay giả|chân giả|prosthetic|cụt|missing|một bên|one-sided)/i.test(
                low,
            );
        const leftArm =
            /((bắp|cánh|cổ|bàn)\s+)?tay\s+trái|vai\s+trái|left\s+(upper\s+|fore)?arm|left\s+bicep|left\s+shoulder|left\s+wrist|left\s+hand/i.test(
                low,
            );
        const rightArm =
            /((bắp|cánh|cổ|bàn)\s+)?tay\s+phải|vai\s+phải|right\s+(upper\s+|fore)?arm|right\s+bicep|right\s+shoulder|right\s+wrist|right\s+hand/i.test(
                low,
            );
        const anyLeft =
            leftArm ||
            /(mắt|tai|má|chân|đùi|ngực|bên)\s+trái|left\s+(eye|ear|cheek|leg|thigh|chest|side)/i.test(
                low,
            );
        const anyRight =
            rightArm ||
            /(mắt|tai|má|chân|đùi|ngực|bên)\s+phải|right\s+(eye|ear|cheek|leg|thigh|chest|side)/i.test(
                low,
            );

        if (hasMark && leftArm && !rightArm) {
            return '[ANATOMY LEFT/RIGHT LOCK - NO MIRRORING]: Any asymmetrical mark/accessory on the arm belongs STRICTLY on the character\'s ANATOMICAL LEFT ARM ONLY (viewer\'s RIGHT side when facing the camera; viewer\'s LEFT side when seen from behind; visible directly in left-side profile). The character\'s ANATOMICAL RIGHT ARM MUST remain unmarked/bare. STRICTLY DO NOT flip or mirror the character horizontally.';
        }
        if (hasMark && rightArm && !leftArm) {
            return '[ANATOMY LEFT/RIGHT LOCK - NO MIRRORING]: Any asymmetrical mark/accessory on the arm belongs STRICTLY on the character\'s ANATOMICAL RIGHT ARM ONLY (viewer\'s LEFT side when facing the camera; viewer\'s RIGHT side when seen from behind; visible directly in right-side profile). The character\'s ANATOMICAL LEFT ARM MUST remain unmarked/bare. STRICTLY DO NOT flip or mirror the character horizontally.';
        }
        if (anyLeft || anyRight) {
            return '[ANATOMY LEFT/RIGHT LOCK - NO MIRRORING]: Preserve exact anatomical left vs right orientation for every asymmetrical trait (face, eyes, ears, limbs, tattoos, scars, accessories, hair parting). Character\'s anatomical LEFT appears on VIEWER\'S RIGHT when facing the camera and VIEWER\'S LEFT from behind (vice versa for RIGHT). STRICTLY DO NOT mirror horizontally.';
        }
        return '';
    }

    private stripDuplicateStyleAuthority(promptText: string, hasVisualStyleAnchor: boolean): string {
        let cleaned = String(promptText || '');
        if (hasVisualStyleAnchor) {
            cleaned = cleaned.replace(/\[GLOBAL STYLE AUTHORITY:[^\]]*\]\s*/gi, '');
        }
        return cleaned.trim();
    }

    private buildReferenceRolesHeader(
        uploadedMeta: { fileName: string; role: string; label?: string }[],
        mode: 'image' | 'video',
        subMode: 'ingredients' | 'frames' | undefined,
        aspectRatio: string,
        isCreativeAgent: boolean,
        promptText?: string,
        registeredFlowChars: string[] = [],
        styleDescription?: string,
        durationSec?: number,
        voiceInfo?: { name: string; desc: string } | null,
        voiceAttached?: boolean,
    ): string {
        const lines: string[] = [];
        const durHint =
            mode === 'video' && Number.isFinite(Number(durationSec)) && Number(durationSec) > 0
                ? `, duration ${Math.max(1, Math.round(Number(durationSec)))}s`
                : '';
        const orientationMap: Record<string, string> = {
            '16:9': '16:9 widescreen landscape (horizontal, wider than tall)',
            '9:16': '9:16 vertical portrait (tall, narrower than wide)',
            '1:1': '1:1 square (equal width and height)',
            '4:3': '4:3 standard landscape (horizontal)',
            '3:4': '3:4 vertical portrait (tall)',
        };
        const aspectSpec = orientationMap[String(aspectRatio || '').trim()] || String(aspectRatio || '');
        if (isCreativeAgent) {
            lines.push(
                `[Generate 1 single ${mode} only (1x), strict aspect ratio ${aspectSpec}${durHint}, execute immediately without asking confirmation.]`,
            );
        } else if (mode === 'image' && aspectSpec) {
            lines.push(`[Aspect ratio: ${aspectSpec}]`);
        }
        if (mode === 'video' && voiceInfo) {
            lines.push(
                voiceAttached
                    ? `[VOICE LOCK]: Speak all dialogue STRICTLY using the attached Google Flow voice "${voiceInfo.name}" (${voiceInfo.desc}). Do NOT substitute or randomize the voice.`
                    : `[VOICE LOCK]: Use Google Flow built-in voice "${voiceInfo.name}" (${voiceInfo.desc}) consistently for all spoken dialogue. Strictly keep the specified gender and vocal tone; do NOT substitute or randomize.`,
            );
        }
        const cleanStyleDesc = String(styleDescription || '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 360);
        if (cleanStyleDesc) {
            lines.push(
                mode === 'video'
                    ? `[VIDEO ART STYLE LOCK (0s -> END)]: ${cleanStyleDesc} Render EVERY single frame from 0s through the final frame strictly in this exact art style.`
                    : `[ART STYLE SPECIFICATION]: ${cleanStyleDesc} Render the entire image strictly in this exact art style.`,
            );
        }
        if (uploadedMeta.length === 0) {
            return lines.join('\n');
        }
        const styleIndices: number[] = [];
        const continuityIndices: number[] = [];
        const charEntries: string[] = [];
        let hasStartFrame = false;

        uploadedMeta.forEach((m, i) => {
            const num = i + 1;
            const role = m.role || 'reference';
            const cleanLabel = String(m.label || '').trim();
            if (role === 'style') {
                styleIndices.push(num);
                lines.push(
                    `[REF #${num} - SOLE VISUAL STYLE (${m.fileName})]: Match the EXACT art medium, linework/brushwork, shading, texture, palette, and lighting mood of image #${num} 1:1. Do NOT copy unrelated people or objects from image #${num}.`,
                );
            } else if (role === 'continuity') {
                continuityIndices.push(num);
                lines.push(
                    `[REF #${num} - SCENE CONTINUITY ANCHOR (${m.fileName})]: Approved earlier frame from this SAME video. Lock its EXACT rendering density, line thickness, shading contrast, color grading, and recurring character body build (shoulder/torso/waist width, limb thickness, head-to-body ratio, age). Compose the new action/angle — do NOT copy its pose.`,
                );
            } else if (role === 'character') {
                const who = cleanLabel ? ` "${cleanLabel}"` : '';
                charEntries.push(`image #${num}${who}`);
                lines.push(
                    `[REF #${num} - CHARACTER${who} (${m.fileName})]: Keep exact face, age, hair, glasses, tattoos, outfit, and EXACT body proportions (same shoulder/torso/waist width, limb thickness, muscle/fat ratio, height, head-to-body ratio — do NOT make noticeably skinnier, broader, or heavier). Render ONE naturally posed character; remove turnaround grids/labels.`,
                );
            } else if (role === 'start_frame') {
                hasStartFrame = true;
                lines.push(
                    `[REF #${num} - START FRAME & SOLE VISUAL STYLE (${m.fileName})]: Begin strictly from image #${num}. Every single second from 0s through the final frame MUST stay locked in the EXACT SAME visual medium, rendering technique, linework/brushwork, shading, texture, color grading, character face, age, outfit, asymmetric marks, and body proportions as image #${num}.`,
                );
            } else {
                const who = cleanLabel ? ` "${cleanLabel}"` : '';
                lines.push(
                    `[REF #${num} - REFERENCE${who} (${m.fileName})]: Use attached image #${num} as visual reference.`,
                );
            }
        });

        if (styleIndices.length > 0 && continuityIndices.length > 0) {
            lines.push(
                `[MASTER CONSISTENCY LOCK]: Combine REF #${styleIndices[0]}'s visual medium with REF #${continuityIndices[0]}'s exact line weight, shading density, palette, and character physique 1:1. Treat the attached images as the sole visual style authority.`,
            );
        } else if (styleIndices.length > 0 && charEntries.length > 0) {
            lines.push(
                `[STYLE + CHARACTER BINDING]: Render ${charEntries.join(', ')} STRICTLY in REF #${styleIndices[0]}'s exact visual medium while preserving exact character body proportions. Treat REF #${styleIndices[0]} as the sole visual style authority.`,
            );
        } else if (styleIndices.length > 0) {
            lines.push(
                `[STYLE BINDING]: Treat REF #${styleIndices[0]} as the sole visual style authority; match its rendering medium, shading, and palette 1:1.`,
            );
        } else if (continuityIndices.length > 0) {
            lines.push(
                `[CONTINUITY BINDING]: Match REF #${continuityIndices[0]}'s exact visual style, line weight, palette, and character body proportions 1:1.`,
            );
        } else if (mode === 'video' && subMode === 'frames' && hasStartFrame) {
            lines.push('[VIDEO MODE: Opening Start Frame is the immutable visual contract for the entire clip.]');
        }
        if (mode === 'video' && (hasStartFrame || styleIndices.length > 0 || continuityIndices.length > 0)) {
            lines.push(
                '[TEMPORAL STYLE LOCK (0s -> END)]: Keep the exact visual medium, rendering texture, line weight, lighting style, and color grading 100% uniform from the very first frame to the very last frame. Animate ONLY motion, expression, camera movement, and physics — do NOT shift rendering medium mid-clip.',
            );
        }
        if (registeredFlowChars.length > 0) {
            lines.push(
                `[FLOW CHARACTERS]: ${registeredFlowChars.map((n) => `@${n}`).join(', ')}`,
            );
        }
        if (charEntries.length > 0 || registeredFlowChars.length > 0 || continuityIndices.length > 0) {
            lines.push(
                '[PHYSIQUE LOCK]: Maintain identical height, shoulder/torso width, waist, arm/leg thickness, face shape, and apparent age across every shot — do NOT thin out, bulk up, or distort proportions.',
            );
        }
        if (charEntries.length > 0 || hasStartFrame || registeredFlowChars.length > 0 || continuityIndices.length > 0) {
            const anatomyLock = this.buildAsymmetricAnatomyLock(promptText);
            if (anatomyLock) lines.push(anatomyLock);
        }
        return lines.join('\n');
    }

    private async uploadAndAttachReferenceImages(
        webview: any,
        images: FlowReferenceImageInput[],
        maxImages: number,
        triggerMode: 'ingredients' | 'start_frame' = 'ingredients',
        onStatus?: (msg: string) => void,
        isCancelled?: () => boolean,
    ): Promise<{ fileName: string; role: string; label?: string }[]> {
        const cleanList = (Array.isArray(images) ? images : [])
            .filter((img) => img && img.base64 && img.base64.length > 64)
            .slice(0, triggerMode === 'start_frame' ? 1 : Math.max(1, maxImages));
        if (cleanList.length === 0) return [];

        const stamp = Date.now().toString(36);
        const prepared = cleanList.map((img, idx) => {
            const mime = img.mimeType || 'image/jpeg';
            const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
            const role = img.role || (triggerMode === 'start_frame' ? 'start_frame' : 'reference');
            const labelSlug = this.slugifyAscii(img.label || img.fileName?.replace(/\.[a-z0-9]+$/i, ''));
            const prefix =
                role === 'style'
                    ? 'style'
                    : role === 'continuity'
                      ? 'anchor'
                      : role === 'character'
                        ? `char${labelSlug ? '_' + labelSlug : ''}`
                        : role === 'start_frame'
                          ? 'start_frame'
                          : 'aitype_ref';
            return {
                base64: img.base64,
                mimeType: mime,
                fileName: `${prefix}_${stamp}_${idx + 1}.${ext}`,
                role,
                label: img.label || (role === 'character' ? img.fileName : undefined),
            };
        });
        const uploadedNames = prepared.map((p) => p.fileName);
        const uploadedMeta = prepared.map((p) => ({
            fileName: p.fileName,
            role: p.role,
            label: p.label,
        }));

        const openPickerOverlay = async (): Promise<boolean> => {
            return this.execJs(webview, `((mode) => {
                document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());
                if (mode === 'start_frame') {
                    const emptyChips = Array.from(document.querySelectorAll(
                        'flow-prompt-box button.empty-chip, flow-base-prompt-box button.empty-chip, flow-creative-agent-prompt-box button.empty-chip'
                    ));
                    const startBtn =
                        emptyChips.find(b => /bắt đầu|start|first/i.test(b.textContent || '')) ||
                        emptyChips[0] ||
                        document.querySelector('flow-prompt-box .frame-trigger button, flow-base-prompt-box .frame-trigger button');
                    if (startBtn) {
                        startBtn.click();
                        return true;
                    }
                }
                const addBtn =
                    document.querySelector('button.add-menu-trigger') ||
                    document.querySelector('button[aria-label*="Thêm thành phần"], button[aria-label*="ingredient"], button[aria-label*="Add to prompt"]');
                if (!addBtn) return false;
                addBtn.click();
                return true;
            })(${JSON.stringify(triggerMode)})`);
        };

        onStatus?.(
            triggerMode === 'start_frame'
                ? 'Đang tải ảnh khung hình bắt đầu (Start Frame) lên Google Flow...'
                : `Đang tải ${prepared.length} ảnh tham chiếu lên Google Flow...`,
        );

        // 1) Mở menu chọn thành phần hoặc ô "Bắt đầu" (Frames)
        const opened = await openPickerOverlay();
        if (!opened) {
            throw new Error(
                triggerMode === 'start_frame'
                    ? 'Không tìm thấy ô gắn Khung hình bắt đầu (Bắt đầu) trên Google Flow.'
                    : 'Không tìm thấy nút Thêm thành phần trên Google Flow.',
            );
        }
        await this.sleep(500);

        // 2) Chặn OS file dialog bằng hook HTMLInputElement.prototype.click (hỗ trợ cả nút Desktop sidebar-upload-btn lẫn Mobile upload-button)
        const injectedOk = await this.execJs(webview, `((filesPayload) => {
            let capturedInput = null;
            const origClick = HTMLInputElement.prototype.click;
            HTMLInputElement.prototype.click = function () {
                if (this.type === 'file') {
                    capturedInput = this;
                    return;
                }
                return origClick.apply(this, arguments);
            };
            try {
                const uploadBtn =
                    document.querySelector('.cdk-overlay-pane button.sidebar-upload-btn') ||
                    document.querySelector('.cdk-overlay-pane button.upload-button') ||
                    document.querySelector('.cdk-overlay-pane button[aria-label*="Tải nội dung"], .cdk-overlay-pane button[aria-label*="Upload"]') ||
                    Array.from(document.querySelectorAll('.cdk-overlay-pane button')).find(b =>
                        /tải nội dung|upload/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || ''))
                    );
                if (uploadBtn) uploadBtn.click();
            } finally {
                HTMLInputElement.prototype.click = origClick;
            }
            if (!capturedInput) {
                capturedInput = document.querySelector('input[type="file"]');
            }
            if (!capturedInput) return { ok: false, reason: 'no_file_input' };

            const dt = new DataTransfer();
            for (const f of filesPayload) {
                const binStr = atob(f.base64);
                const bytes = new Uint8Array(binStr.length);
                for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
                const file = new File([bytes], f.fileName, { type: f.mimeType });
                dt.items.add(file);
            }
            capturedInput.files = dt.files;
            capturedInput.dispatchEvent(new Event('input', { bubbles: true }));
            capturedInput.dispatchEvent(new Event('change', { bubbles: true }));
            return { ok: true, count: dt.files.length };
        })(${JSON.stringify(prepared)})`);

        if (!injectedOk?.ok) {
            await this.execJs(webview, `(() => {
                document.querySelectorAll('.cdk-overlay-pane button[aria-label="Đóng"], .cdk-overlay-pane button[aria-label="Close"]').forEach(b => b.click());
                document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());
            })()`);
            throw new Error(
                `Không thể tải ảnh tham chiếu lên Google Flow (${injectedOk?.reason || 'không thấy nút tải tệp'}).`,
            );
        }

        // 3) Chờ tất cả ảnh thực sự tải xong lên máy chủ Google Flow (không còn disabled / spinner và đã sẵn sàng chọn)
        let uploadedReady = false;
        for (let i = 0; i < 60; i++) {
            if (isCancelled?.()) throw new Error('Đã hủy tiến trình tạo bằng Google Flow.');
            await this.sleep(600);

            const waitState = await this.execJs(webview, `((expectedNames) => {
                const stripExt = (n) => String(n || '').toLowerCase().replace(/\\.[a-z0-9]+$/i, '');
                const readyGridTexts = Array.from(document.querySelectorAll('flow-grid-tile-container'))
                    .filter(t => {
                        const spin = t.querySelector('mat-spinner, mat-progress-bar, .mdc-circular-progress, [role="progressbar"]');
                        const img = t.querySelector('img[src*="/asb/"]');
                        return !spin && img && img.complete && img.naturalWidth > 50;
                    })
                    .map(t => (t.textContent || '').toLowerCase());
                const readyOverlayTexts = Array.from(document.querySelectorAll('.cdk-overlay-pane button.asset-item'))
                    .filter(b => {
                        const spin = b.querySelector('mat-spinner, mat-progress-bar, .mdc-circular-progress, [role="progressbar"]');
                        return !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !spin;
                    })
                    .map(b => (b.textContent || '').toLowerCase());
                const allReady = [...readyGridTexts, ...readyOverlayTexts];
                const readyCount = expectedNames.filter(n => {
                    const low = n.toLowerCase();
                    const base = stripExt(n);
                    return allReady.some(t => t.includes(low) || (base.length >= 6 && t.includes(base)));
                }).length;
                const chipCount = document.querySelectorAll(
                    'flow-prompt-box button.chip-container, flow-base-prompt-box button.chip-container, flow-creative-agent-prompt-box button.chip-container, flow-ingredient-bar button.chip-container'
                ).length;
                return { readyCount, chipCount };
            })(${JSON.stringify(uploadedNames)})`);

            if (waitState?.chipCount >= uploadedNames.length) {
                uploadedReady = true;
                break;
            }
            if (waitState?.readyCount >= uploadedNames.length) {
                uploadedReady = true;
                break;
            }
        }

        if (!uploadedReady) {
            await this.sleep(1000);
        }

        // 4) Gắn LẦN LƯỢT từng ảnh vừa tải vào thanh prompt (xử lý cả layout 2 cột Desktop với detail-add-to-prompt-btn lẫn chọn trực tiếp)
        onStatus?.(
            triggerMode === 'start_frame'
                ? 'Đang khóa ảnh khung hình bắt đầu vào ô Bắt đầu trên Google Flow...'
                : `Đang gắn ${uploadedNames.length} ảnh tham chiếu vào câu lệnh Google Flow...`,
        );

        const getChipCount = async (): Promise<number> => {
            const c = await this.execJs(webview, 
                `document.querySelectorAll('flow-prompt-box button.chip-container, flow-base-prompt-box button.chip-container, flow-creative-agent-prompt-box button.chip-container, flow-ingredient-bar button.chip-container').length`,
            );
            return Number(c) || 0;
        };

        if ((await getChipCount()) < uploadedNames.length) {
            for (let idx = 0; idx < uploadedNames.length; idx++) {
                if (isCancelled?.()) throw new Error('Đã hủy tiến trình tạo bằng Google Flow.');
                const targetName = uploadedNames[idx];
                const beforeChips = await getChipCount();
                if (beforeChips >= uploadedNames.length) break;

                // Đảm bảo overlay chọn ảnh đang mở
                const menuHasItems = await this.execJs(webview, 
                    `document.querySelectorAll('.cdk-overlay-pane button.asset-item').length > 0`,
                );
                if (!menuHasItems) {
                    await openPickerOverlay();
                    await this.sleep(500);
                }

                // Tìm và bấm đúng button.asset-item tương ứng với targetName (đợi tới khi hết disabled/spinner nếu vừa upload xong)
                let clickedItem = false;
                for (let retry = 0; retry < 20; retry++) {
                    const pickState = await this.execJs(webview, `((name, attempt) => {
                        const vp = document.querySelector('.cdk-overlay-pane cdk-virtual-scroll-viewport');
                        if (vp && attempt === 0) vp.scrollTop = 0;
                        const low = String(name || '').toLowerCase();
                        const base = low.replace(/\\.[a-z0-9]+$/i, '');
                        const btns = Array.from(document.querySelectorAll('.cdk-overlay-pane button.asset-item'));
                        const match = btns.find(b => {
                            const txt = (b.textContent || '').toLowerCase();
                            return txt.includes(low) || (base.length >= 6 && txt.includes(base));
                        });
                        if (match) {
                            const spin = match.querySelector('mat-spinner, mat-progress-bar, .mdc-circular-progress, [role="progressbar"]');
                            if (match.disabled || match.getAttribute('aria-disabled') === 'true' || spin) {
                                return 'busy';
                            }
                            match.click();
                            return 'clicked';
                        }
                        if (vp && attempt > 0 && attempt <= 5) {
                            vp.scrollTop += 260;
                        }
                        return 'not_found';
                    })(${JSON.stringify(targetName)}, ${retry})`);
                    if (pickState === 'clicked') {
                        clickedItem = true;
                        break;
                    }
                    await this.sleep(500);
                }

                if (clickedItem) {
                    await this.sleep(350);
                    // Ở layout Desktop 2 cột, bấm asset-item chỉ chọn preview -> cần bấm thêm "Thêm vào câu lệnh" (detail-add-to-prompt-btn) nếu overlay còn mở
                    const afterItemChips = await getChipCount();
                    if (afterItemChips <= beforeChips) {
                        await this.execJs(webview, `(() => {
                            const confirmBtn =
                                document.querySelector('.cdk-overlay-pane button.detail-add-to-prompt-btn') ||
                                Array.from(document.querySelectorAll('.cdk-overlay-pane button')).find(b =>
                                    /thêm vào câu lệnh|add to prompt/i.test(b.textContent || '')
                                );
                            if (confirmBtn && !confirmBtn.disabled) confirmBtn.click();
                        })()`);
                        await this.sleep(450);
                    }
                }
            }
        }

        // Đóng overlay còn mở (nếu có)
        await this.execJs(webview, `(() => {
            document.querySelectorAll('.cdk-overlay-pane button[aria-label="Đóng"], .cdk-overlay-pane button[aria-label="Close"]').forEach(b => b.click());
            document.querySelectorAll('.cdk-overlay-backdrop').forEach(b => b.click());
        })()`);
        await this.sleep(350);

        // Xác nhận cứng: đã có ảnh thực sự gắn vào thanh prompt — tuyệt đối không âm thầm chạy text-only làm sai ảnh gốc!
        const finalChips = await getChipCount();
        if (finalChips === 0) {
            this.revealFlowWebTools();
            throw new Error(
                triggerMode === 'start_frame'
                    ? 'Chưa gắn được ảnh khung hình bắt đầu (Start Frame) vào ô Bắt đầu trên Google Flow. Vui lòng kiểm tra trên khung Web Tools.'
                    : 'Chưa gắn được ảnh tham chiếu vào câu lệnh Google Flow. Vui lòng kiểm tra trên khung Web Tools.',
            );
        }
        if (finalChips < uploadedMeta.length) {
            onStatus?.(`Cảnh báo: chỉ gắn được ${finalChips}/${uploadedMeta.length} ảnh tham chiếu vào Google Flow.`);
        }

        return uploadedMeta;
    }

    openProductFlowProject(projectUrl?: string): void {
        const cleanUrl = this.extractProjectBaseUrl(projectUrl);
        this.revealFlowWebTools();
        if (cleanUrl) {
            setTimeout(() => {
                const wv = this.findFlowWebviewInDom();
                if (!wv) return;
                try {
                    const liveUrl = typeof wv.getURL === 'function' ? String(wv.getURL() || '') : '';
                    if (!liveUrl.toLowerCase().includes(cleanUrl.toLowerCase())) {
                        if (typeof wv.loadURL === 'function') {
                            wv.loadURL(cleanUrl).catch(() => {});
                        } else {
                            wv.setAttribute('src', cleanUrl);
                        }
                    }
                } catch (_) {}
            }, 350);
        }
    }

    private async captureBaselineTiles(
        webview: any,
    ): Promise<{ urls: Set<string>; failedCount: number; href: string }> {
        const res = await this.execJs(webview, `(() => {
            const norm = (u) => String(u || '').replace(/=[swh]\\d+[^/?#]*$/, '');
            const out = [];
            let failedCount = 0;
            const mediaSelector = 'img[src*="/asb/"], img[src*="googleusercontent.com"], img[src*="googleapis.com"], img[src^="blob:"]';
            document.querySelectorAll('flow-grid-tile-container').forEach(tile => {
                const img = tile.querySelector(mediaSelector);
                if (img && img.src) {
                    out.push(norm(img.src));
                }
                const vid = tile.querySelector('video');
                const vSrc = vid ? (vid.currentSrc || vid.src || '') : '';
                if (vSrc) {
                    out.push(norm(vSrc));
                }
                if (!img && !vSrc) {
                    const low = (tile.textContent || '').toLowerCase();
                    if (/không thành công|không thể tạo|chính sách|policy|failed|unsuccessful|violat|lỗi|vi phạm/i.test(low)) {
                        failedCount++;
                    }
                }
            });
            // Ghi nhận thêm media trên trang chi tiết /edit/ (nếu Flow đang ở đó)
            document.querySelectorAll('video').forEach(v => {
                const s = v.currentSrc || v.src || '';
                if (s) out.push(norm(s));
            });
            return { urls: out, failedCount, href: location.href || '' };
        })()`);
        return {
            urls: new Set(Array.isArray(res?.urls) ? res.urls : []),
            failedCount: Number(res?.failedCount) || 0,
            href: String(res?.href || ''),
        };
    }

    private async sendTrustedClickAt(webview: any, x: number, y: number): Promise<void> {
        const ix = Math.max(2, Math.round(x));
        const iy = Math.max(2, Math.round(y));
        try {
            if (typeof webview.focus === 'function') webview.focus();
        } catch (_) {}
        if (typeof webview.sendInputEvent === 'function') {
            await this.withTimeout(
                Promise.resolve(webview.sendInputEvent({ type: 'mouseMove', x: ix, y: iy })),
                2500,
                'Gửi sự kiện di chuột',
            ).catch(() => {});
            await this.sleep(70);
            await this.withTimeout(
                Promise.resolve(webview.sendInputEvent({ type: 'mouseDown', x: ix, y: iy, button: 'left', clickCount: 1 })),
                2500,
                'Gửi sự kiện nhấn chuột',
            ).catch(() => {});
            await this.sleep(70);
            await this.withTimeout(
                Promise.resolve(webview.sendInputEvent({ type: 'mouseUp', x: ix, y: iy, button: 'left', clickCount: 1 })),
                2500,
                'Gửi sự kiện thả chuột',
            ).catch(() => {});
        }
    }

    private async sendTrustedEnter(webview: any): Promise<void> {
        try {
            if (typeof webview.focus === 'function') webview.focus();
        } catch (_) {}
        if (typeof webview.sendInputEvent === 'function') {
            await this.withTimeout(
                Promise.resolve(webview.sendInputEvent({ type: 'keyDown', keyCode: 'Return' })),
                2500,
                'Gửi phím Enter',
            ).catch(() => {});
            await this.sleep(60);
            await this.withTimeout(
                Promise.resolve(webview.sendInputEvent({ type: 'keyUp', keyCode: 'Return' })),
                2500,
                'Thả phím Enter',
            ).catch(() => {});
        }
    }

    private async checkGenerationSubmissionState(
        webview: any,
        baselineTileCount: number,
    ): Promise<{
        started: boolean;
        pmLen: number;
        inProgressCount: number;
        captchaVisible: boolean;
        errorToast: string;
    }> {
        return this.execJs(webview, `((baseCount) => {
            const pm = document.querySelector('.ProseMirror');
            const pmLen = pm ? (pm.textContent || '').trim().length : 0;

            const bframes = Array.from(document.querySelectorAll('iframe[src*="recaptcha"][src*="bframe"]'));
            const captchaVisible = bframes.some(fr => {
                const r = fr.getBoundingClientRect();
                const st = window.getComputedStyle(fr);
                return r.width > 80 && r.height > 80 && st.visibility !== 'hidden' && st.display !== 'none';
            });

            let errorToast = '';
            const alerts = Array.from(document.querySelectorAll('mat-snack-bar-container, .mat-mdc-snack-bar-label, [role="alert"], .mdc-snackbar__label'));
            for (const a of alerts) {
                const t = (a.textContent || '').trim();
                if (t && /không thể|lỗi|hết tín dụng|tín dụng|chính sách|policy|credit|failed|unable|limit|giới hạn|vi phạm|quá dài|too long/i.test(t)) {
                    errorToast = t;
                    break;
                }
            }

            const tiles = Array.from(document.querySelectorAll('flow-grid-tile-container'));
            let inProgressCount = 0;
            for (const tile of tiles) {
                const txt = (tile.textContent || '').trim();
                const hasSpin = !!tile.querySelector('mat-spinner, mat-progress-bar, .mdc-circular-progress, [role="progressbar"]');
                if (hasSpin || /\\b\\d{1,2}%\\b/.test(txt) || /đang tạo|generating|queued|hàng đợi/i.test(txt)) {
                    inProgressCount++;
                }
            }

            const started = pmLen < 12 || inProgressCount > 0 || tiles.length > baseCount;
            return { started, pmLen, inProgressCount, captchaVisible, errorToast };
        })(${JSON.stringify(baselineTileCount)})`);
    }

    private async fillPromptAndClickGenerate(webview: any, promptText: string): Promise<void> {
        const safePrompt = String(promptText || '').trim().slice(0, 3400);
        if (!safePrompt) throw new Error('Prompt trống, không thể gửi tới Google Flow.');

        const baselineTileCount: number = await this.execJs(webview, 
            `document.querySelectorAll('flow-grid-tile-container').length`,
        );

        // Chèn prompt vào ProseMirror (giữ nguyên các chip thành phần đã đính)
        const insertedLen: number = await this.execJs(webview, `((text) => {
            const pm = document.querySelector('.ProseMirror');
            if (!pm) throw new Error('Không tìm thấy ô nhập prompt ProseMirror trên Google Flow.');
            pm.scrollIntoView({ block: 'center' });
            pm.focus();
            try {
                const range = document.createRange();
                range.selectNodeContents(pm);
                range.collapse(false);
                const sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(range);
            } catch (_) {}
            document.execCommand('insertText', false, text);
            pm.dispatchEvent(new Event('input', { bubbles: true }));
            return (pm.textContent || '').trim().length;
        })(${JSON.stringify(safePrompt)})`);

        if (!insertedLen && typeof webview.insertText === 'function') {
            await this.execJs(webview, `document.querySelector('.ProseMirror')?.focus()`);
            await webview.insertText(safePrompt);
        }

        // Chờ nút Bắt đầu tạo sẵn sàng rồi lấy tọa độ chính xác trong viewport để gửi input thật (isTrusted = true)
        let btnCoords: { x: number; y: number } | null = null;
        for (let i = 0; i < 15; i++) {
            await this.sleep(250);
            btnCoords = await this.execJs(webview, `(() => {
                const btn =
                    document.querySelector('button.generate-icon-button') ||
                    document.querySelector('button[aria-label*="Bắt đầu tạo"], button[aria-label*="Generate"], button[aria-label*="Create"]');
                if (!btn || btn.disabled) return null;
                btn.scrollIntoView({ block: 'center', inline: 'center' });
                const r = btn.getBoundingClientRect();
                if (r.width < 4 || r.height < 4 || r.top < 0 || r.left < 0) return null;
                return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
            })()`);
            if (btnCoords) break;
        }

        if (!btnCoords) {
            this.revealFlowWebTools();
            throw new Error('Nút Bắt đầu tạo trên Google Flow chưa kích hoạt. Hãy kiểm tra lại trên khung Web Tools.');
        }

        // Lượt 1: Bấm chuột thật qua Electron sendInputEvent (Google Flow yêu cầu event.isTrusted cho tác vụ 0 tín dụng)
        await this.sendTrustedClickAt(webview, btnCoords.x, btnCoords.y);

        // Xác nhận trong 4.5 giây xem Flow đã thực sự nhận lệnh tạo chưa
        for (let w = 0; w < 9; w++) {
            await this.sleep(500);
            const st = await this.checkGenerationSubmissionState(webview, baselineTileCount);
            if (st?.errorToast) throw new Error(`Google Flow báo lỗi: ${st.errorToast}`);
            if (st?.captchaVisible) {
                this.revealFlowWebTools();
                return;
            }
            if (st?.started) return;
        }

        // Lượt 2 (dự phòng): Focus ProseMirror + nhấn phím Enter thật qua sendInputEvent
        await this.execJs(webview, `(() => {
            const pm = document.querySelector('.ProseMirror');
            if (pm) {
                pm.scrollIntoView({ block: 'center' });
                pm.focus();
            }
        })()`);
        await this.sleep(150);
        await this.sendTrustedEnter(webview);

        for (let w = 0; w < 8; w++) {
            await this.sleep(500);
            const st = await this.checkGenerationSubmissionState(webview, baselineTileCount);
            if (st?.errorToast) throw new Error(`Google Flow báo lỗi: ${st.errorToast}`);
            if (st?.captchaVisible) {
                this.revealFlowWebTools();
                return;
            }
            if (st?.started) return;
        }

        // Thất bại nhanh thay vì treo 180s vô nghĩa — mở khung Web Tools để người dùng thấy rõ tình trạng
        this.revealFlowWebTools();
        throw new Error(
            'Google Flow chưa nhận lệnh tạo (câu lệnh vẫn còn trong ô nhập). Vui lòng kiểm tra thông báo/tín dụng trên khung Google Flow vừa mở.',
        );
    }

    private async clickFlowAlwaysApproveButton(webview: any): Promise<string> {
        const findCode = `(() => {
            const norm = (s) => String(s || '')
                .replace(/\\b(check|done|done_all|verified|task_alt|check_circle|close|clear)\\b/gi, ' ')
                .replace(/\\s+/g, ' ')
                .trim();
            const isVisible = (el) => {
                if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
                const r = el.getBoundingClientRect();
                if (r.width < 20 || r.height < 16) return false;
                const st = window.getComputedStyle(el);
                return st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity || '1') > 0;
            };
            const btns = Array.from(document.querySelectorAll('button, [role="button"]')).filter(isVisible);
            const alwaysBtn = btns.find((b) => {
                const t = norm((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')).toLowerCase();
                return /luôn\\s+phê\\s+duyệt|always\\s+approve/i.test(t);
            });
            const singleBtn = alwaysBtn ? null : btns.find((b) => {
                const t = norm((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')).toLowerCase();
                if (!/(?:^|\\s)(phê\\s+duyệt|approve)(?:\\s|$)/i.test(t)) return false;
                if (/từ\\s+chối|reject|deny|decline/i.test(t)) return false;
                const ctx = b.closest('flow-agent-panel, flow-creative-agent-prompt-box, [role="dialog"], .cdk-overlay-pane, form') || b.parentElement?.parentElement || b.parentElement;
                const ctxText = norm(ctx?.textContent || '').toLowerCase();
                return /từ\\s+chối|reject|deny|decline|tín\\s+dụng|credit/i.test(ctxText);
            });
            const target = alwaysBtn || singleBtn;
            if (!target) return null;
            target.scrollIntoView({ block: 'center', inline: 'center' });
            const r = target.getBoundingClientRect();
            return {
                x: r.left + r.width / 2,
                y: r.top + r.height / 2,
                label: norm(target.textContent || target.getAttribute('aria-label') || '').slice(0, 80),
                isAlways: !!alwaysBtn,
            };
        })()`;
        try {
            const info = await this.execJs<{ x: number; y: number; label: string; isAlways: boolean } | null>(webview, findCode);
            if (!info) return '';
            await this.sendTrustedClickAt(webview, info.x, info.y);
            await this.sleep(600);
            const stillThere = await this.execJs<boolean>(webview, `((targetInfo) => {
                const norm = (s) => String(s || '')
                    .replace(/\\b(check|done|done_all|verified|task_alt|check_circle|close|clear)\\b/gi, ' ')
                    .replace(/\\s+/g, ' ')
                    .trim();
                const btns = Array.from(document.querySelectorAll('button, [role="button"]')).filter((el) => {
                    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
                    const r = el.getBoundingClientRect();
                    const st = window.getComputedStyle(el);
                    return r.width >= 20 && r.height >= 16 && st.display !== 'none' && st.visibility !== 'hidden';
                });
                const match = btns.find((b) => {
                    const t = norm((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')).toLowerCase();
                    return targetInfo.isAlways
                        ? /luôn\\s+phê\\s+duyệt|always\\s+approve/i.test(t)
                        : /(?:^|\\s)(phê\\s+duyệt|approve)(?:\\s|$)/i.test(t);
                });
                if (match) {
                    match.click();
                    return true;
                }
                return false;
            })(${JSON.stringify({ isAlways: info.isAlways })})`);
            if (stillThere) {
                await this.sleep(400);
            }
            return info.label || (info.isAlways ? 'Luôn phê duyệt trong dự án' : 'Phê duyệt');
        } catch (_) {
            return '';
        }
    }

    /**
     * Creative Agent (flow-agent-panel) hay dừng giữa chừng để hỏi ngược người dùng
     * (VD: "Tạo 1 video với chi phí là 12 tín dụng?" hoặc "...Would you like to proceed with 720p?").
     * Ưu tiên bấm "Luôn phê duyệt trong dự án" / "Always approve in project", sau đó mới chọn khẳng định.
     */
    private async answerFlowAgentQuestion(webview: any): Promise<void> {
        try {
            const approvedLabel = await this.clickFlowAlwaysApproveButton(webview);
            if (approvedLabel) {
                return;
            }
            const clicked = await this.execJs(webview, `(() => {
                const panel = document.querySelector('flow-agent-panel');
                if (!panel) return '';
                const norm = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
                const isYes = (t) => {
                    const l = norm(t).toLowerCase();
                    return /luôn\\s+phê\\s+duyệt|always\\s+approve/i.test(l) ||
                        /^(yes|có|ok|okay|đồng ý|phê duyệt|approve|proceed|tiếp tục|continue|confirm|xác nhận|đúng|sure|go ahead)\\b/.test(l) ||
                        l === 'yes' || l === 'có';
                };
                // 1) Nút/trường lựa chọn trong bong bóng chat của tác nhân (ưu tiên "Luôn phê duyệt")
                const candidates = Array.from(panel.querySelectorAll(
                    'flow-a2ui-multiple-choice button, .multiple-choice-container button, [role="radiogroup"] button, [role="radiogroup"] [role="radio"], .choice-button, button.choice-option, button'
                ));
                const alwaysBtn = candidates.find(b => /luôn\\s+phê\\s+duyệt|always\\s+approve/i.test(norm(b.textContent) + ' ' + norm(b.getAttribute('aria-label'))));
                if (alwaysBtn) { alwaysBtn.click(); return norm(alwaysBtn.textContent).slice(0, 80); }
                const yesBtn = candidates.find(b => isYes(b.textContent) || isYes(b.getAttribute('aria-label')));
                if (yesBtn) { yesBtn.click(); return norm(yesBtn.textContent).slice(0, 80); }
                return '';
            })()`);
            if (clicked) {
                return;
            }
            // Fallback: gửi câu trả lời khẳng định qua ô prompt
            await this.execJs(webview, `(() => {
                const pm = document.querySelector('.ProseMirror');
                if (!pm) return;
                pm.scrollIntoView({ block: 'center' });
                pm.focus();
                document.execCommand('insertText', false, 'Yes, proceed with 720p immediately. Do not ask any more questions.');
            })()`);
            await this.sleep(300);
            await this.sendTrustedEnter(webview);
        } catch (_) {}
    }

    private async waitForNewFlowOutput(
        webview: any,
        options: {
            mode: 'image' | 'video';
            baselineUrls: Set<string>;
            baselineFailedCount?: number;
            baselineHref?: string;
            uploadedFileNames: string[];
            partition: string;
            filePrefix: string;
            onStatus?: (msg: string) => void;
            isCancelled?: () => boolean;
            timeoutMs: number;
        },
    ): Promise<{
        base64?: string;
        dataUrl?: string;
        localPath?: string;
        mimeType: string;
        mediaUrl: string;
        durationSec?: number;
    }> {
        const startedAt = Date.now();
        const baselineArr = Array.from(options.baselineUrls);
        const uploadedLow = options.uploadedFileNames.map((n) => n.toLowerCase());
        let captchaRevealed = false;
        let agentAskCount = 0;
        let lastAnsweredAsk = '';
        let approvalClickCount = 0;
        let consecutivePollErrors = 0;
        let unexpectedVideoChecks = 0;

        while (Date.now() - startedAt < options.timeoutMs) {
            if (options.isCancelled?.()) {
                throw new Error('Đã hủy tiến trình tạo bằng Google Flow.');
            }
            await this.sleep(2000);

            const elapsedSec = Math.round((Date.now() - startedAt) / 1000);
            let poll: any = null;
            try {
                poll = await this.execJs(webview, `((cfg) => {
                const norm = (u) => String(u || '').replace(/=s\\d+[^/?#]*$/, '');
                const baseline = new Set(cfg.baseline);
                const uploaded = cfg.uploaded;

                // 1) Kiểm tra thách thức reCAPTCHA hiển thị (tuyệt đối không vượt/tự giải — nhường người dùng xác nhận)
                const bframes = Array.from(document.querySelectorAll('iframe[src*="recaptcha"][src*="bframe"]'));
                const captchaVisible = bframes.some(fr => {
                    const r = fr.getBoundingClientRect();
                    const st = window.getComputedStyle(fr);
                    return r.width > 80 && r.height > 80 && st.visibility !== 'hidden' && st.display !== 'none';
                });

                // 2) Kiểm tra thông báo lỗi từ Flow snackbar/alert (dùng textContent để không rỗng khi ẩn)
                let errorToast = '';
                const alerts = Array.from(document.querySelectorAll('mat-snack-bar-container, .mat-mdc-snack-bar-label, [role="alert"], .mdc-snackbar__label'));
                for (const a of alerts) {
                    const t = (a.textContent || '').trim();
                    if (t && /không thể|lỗi|hết tín dụng|tín dụng|chính sách|policy|credit|failed|unable|limit|giới hạn|vi phạm/i.test(t)) {
                        errorToast = t;
                        break;
                    }
                }

                // 3) Quét các tile kết quả mới nhất trên lưới dự án
                const normMedia = (u) => String(u || '').replace(/=[swh]\\d+[^/?#]*$/, '');
                const mediaSelector = 'img[src*="/asb/"], img[src*="googleusercontent.com"], img[src*="googleapis.com"], img[src^="blob:"]';
                const tiles = Array.from(document.querySelectorAll('flow-grid-tile-container'));
                let inProgressCount = 0;
                let progressLabel = '';
                let unexpectedVideoTile = false;
                const failedMsgs = [];

                for (let idx = 0; idx < tiles.length; idx++) {
                    const tile = tiles[idx];
                    const tileText = (tile.textContent || '').replace(/\\s+/g, ' ').trim();
                    const tileLow = tileText.toLowerCase();
                    const hasSpinner = !!tile.querySelector('mat-spinner, mat-progress-bar, .mdc-circular-progress, [role="progressbar"]');
                    const pctMatch = tileText.match(/\\b(\\d{1,2})%\\b/);
                    if (hasSpinner || pctMatch || /đang tạo|generating|queued/i.test(tileLow)) {
                        inProgressCount++;
                        if (pctMatch && !progressLabel) progressLabel = pctMatch[0];
                        continue;
                    }
                    const vidEl = tile.querySelector('video');
                    const vidSrc = vidEl ? (vidEl.currentSrc || vidEl.src || (vidEl.querySelector('source')?.src || '')) : '';
                    const img = tile.querySelector(mediaSelector);
                    if (!img && !vidSrc) {
                        if (/không thành công|không thể tạo|chính sách|policy|failed|unsuccessful|violat|lỗi|vi phạm/i.test(tileLow)) {
                            const cleanedFail = tileText.replace(/\\b(warning|refresh|undo|delete|redo|more_vert)\\b/gi, '').replace(/\\s+/g, ' ').trim();
                            failedMsgs.push(cleanedFail.slice(0, 180) || 'Không thành công (có thể vi phạm chính sách nội dung)');
                        }
                        continue;
                    }
                    if (img && (!img.complete || img.naturalWidth < 100) && !vidSrc) continue;
                    const candidateUrl = vidSrc || img.src;
                    const base = normMedia(candidateUrl);
                    if (baseline.has(base)) continue;
                    if (img && baseline.has(normMedia(img.src))) continue;
                    if (uploaded.some(u => tileLow.includes(u))) continue;

                    const isVideoTile =
                        !!vidSrc ||
                        tileLow.includes('play_circle') ||
                        tileLow.includes('play_arrow') ||
                        !!tile.querySelector('video, [aria-label*="play" i], [aria-label*="phát" i]') ||
                        /\\b\\d+:\\d{2}\\b/.test(tileText) ||
                        /\\b\\d+\\s*(?:giây|sec|seconds?)\\b/i.test(tileText);
                    if (cfg.mode === 'video' && !isVideoTile) continue;
                    if (cfg.mode === 'image' && isVideoTile) {
                        unexpectedVideoTile = true;
                        continue;
                    }

                    return {
                        found: true,
                        tileIndex: idx,
                        baseUrl: base,
                        rawImgSrc: img ? img.src : '',
                        directVideoSrc: /^https?:\\/\\//i.test(vidSrc) ? vidSrc : '',
                        directVideoDuration: vidEl && Number.isFinite(vidEl.duration) && vidEl.duration > 0.5 ? vidEl.duration : 0,
                        isVideoTile,
                        directDetailView: false,
                        captchaVisible,
                        errorToast: ''
                    };
                }

                // Fallback: nếu Flow tự chuyển thẳng vào trang chi tiết /edit/<id> (không còn lưới tile)
                if (tiles.length === 0 && /\\/edit\\//i.test(location.href) && location.href !== (cfg.baselineHref || '')) {
                    if (cfg.mode === 'video') {
                        const v = document.querySelector('video');
                        const s = v ? (v.currentSrc || v.src || (v.querySelector('source')?.src || '')) : '';
                        if (s && /^https?:\\/\\//i.test(s) && !baseline.has(normMedia(s))) {
                            return {
                                found: true,
                                tileIndex: -1,
                                baseUrl: normMedia(s),
                                directVideoSrc: s,
                                directVideoDuration: v && Number.isFinite(v.duration) && v.duration > 0.5 ? v.duration : 0,
                                isVideoTile: true,
                                directDetailView: true,
                                captchaVisible,
                                errorToast: '',
                            };
                        }
                    } else {
                        const detailImgs = Array.from(document.querySelectorAll(mediaSelector)).filter(el => el.complete && el.naturalWidth >= 256);
                        const match = detailImgs.find(el => !baseline.has(normMedia(el.src)));
                        if (match) {
                            return {
                                found: true,
                                tileIndex: -1,
                                baseUrl: normMedia(match.src),
                                rawImgSrc: match.src,
                                isVideoTile: false,
                                directDetailView: true,
                                captchaVisible,
                                errorToast: '',
                            };
                        }
                    }
                }

                // Chỉ báo lỗi nếu xuất hiện thẻ lỗi MỚI so với trước khi bấm Tạo (tránh nhận nhầm thẻ lỗi cũ khi thử lại)
                const newFailedTileMsg = failedMsgs.length > (cfg.baselineFailedCount || 0) ? failedMsgs[0] : '';

                // Phát hiện hộp hỏi phê duyệt tín dụng ("Tạo 1 video với chi phí là X tín dụng?" -> "Luôn phê duyệt trong dự án" / "Phê duyệt")
                let approvalPromptText = '';
                try {
                    const normBtn = (s) => String(s || '')
                        .replace(/\\b(check|done|done_all|verified|task_alt|check_circle|close|clear)\\b/gi, ' ')
                        .replace(/\\s+/g, ' ')
                        .trim();
                    const allBtns = Array.from(document.querySelectorAll('button, [role="button"]')).filter((el) => {
                        if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
                        const r = el.getBoundingClientRect();
                        if (r.width < 20 || r.height < 16) return false;
                        const st = window.getComputedStyle(el);
                        return st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity || '1') > 0;
                    });
                    const alwaysBtn = allBtns.find((b) =>
                        /luôn\\s+phê\\s+duyệt|always\\s+approve/i.test(normBtn((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')))
                    );
                    const singleApproveBtn = alwaysBtn ? null : allBtns.find((b) => {
                        const t = normBtn((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')).toLowerCase();
                        if (!/(?:^|\\s)(phê\\s+duyệt|approve)(?:\\s|$)/i.test(t) || /từ\\s+chối|reject|deny|decline/i.test(t)) return false;
                        const ctx = b.closest('flow-agent-panel, flow-creative-agent-prompt-box, [role="dialog"], .cdk-overlay-pane, form') || b.parentElement?.parentElement || b.parentElement;
                        return /từ\\s+chối|reject|deny|decline|tín\\s+dụng|credit/i.test(normBtn(ctx?.textContent || '').toLowerCase());
                    });
                    const targetBtn = alwaysBtn || singleApproveBtn;
                    if (targetBtn) {
                        approvalPromptText = normBtn(targetBtn.textContent || targetBtn.getAttribute('aria-label') || '').slice(0, 80);
                    }
                } catch (_) {}

                // Phát hiện Creative Agent dừng hỏi ngược người dùng chờ xác nhận:
                // - Có vùng lựa chọn đang chờ (multiple-choice / radiogroup), HOẶC
                // - Dòng trả lời cuối cùng của tác nhân là câu hỏi chờ xác nhận (would you / proceed / do you want ...)
                let agentAskText = '';
                try {
                    const panel = document.querySelector('flow-agent-panel');
                    if (panel) {
                        const pendingChoice = Array.from(panel.querySelectorAll('flow-a2ui-multiple-choice, .multiple-choice-container, [role="radiogroup"]')).find(el => {
                            const r = el.getBoundingClientRect();
                            return r.width > 40 && r.height > 20 && getComputedStyle(el).visibility !== 'hidden';
                        });
                        if (pendingChoice) {
                            const t = (pendingChoice.textContent || '').replace(/\\s+/g, ' ').trim();
                            if (t) agentAskText = t.slice(0, 220);
                        }
                        if (!agentAskText) {
                            const rows = Array.from(panel.querySelectorAll('.agent-message-content'));
                            const last = rows.length > 0 ? rows[rows.length - 1] : null;
                            if (last) {
                                const t = (last.textContent || '').replace(/\\s+/g, ' ').trim();
                                const low = t.toLowerCase();
                                const inFlight = !!last.querySelector('mat-spinner, mat-progress-bar, [role="progressbar"]');
                                if (!inFlight && t.endsWith('?') && /(would you|do you want|shall i|want me to|proceed|continue|shall we|bạn có muốn|tiếp tục|đồng ý|phê duyệt|tín dụng|credit)/i.test(low)) {
                                    agentAskText = t.slice(0, 220);
                                }
                            }
                        }
                    }
                } catch (_) {}

                return { found: false, inProgressCount, progressLabel, captchaVisible, errorToast: errorToast || newFailedTileMsg, agentAskText, approvalPromptText, unexpectedVideoTile };
            })(${JSON.stringify({ baseline: baselineArr, baselineFailedCount: options.baselineFailedCount || 0, baselineHref: options.baselineHref || '', uploaded: uploadedLow, mode: options.mode })})`);
                consecutivePollErrors = 0;
            } catch (pollErr: any) {
                consecutivePollErrors++;
                if (consecutivePollErrors >= 5) {
                    this.revealFlowWebTools();
                    throw new Error(
                        pollErr?.message ||
                            'Google Flow Web Tools không phản hồi liên tiếp. Hãy kiểm tra lại cửa sổ Google Flow vừa mở.',
                    );
                }
                options.onStatus?.(`Google Flow tạm chậm phản hồi (${consecutivePollErrors}/5) — đang thử lại... (${elapsedSec}s)`);
                continue;
            }

            if (poll?.captchaVisible) {
                if (!captchaRevealed) {
                    captchaRevealed = true;
                    this.revealFlowWebTools();
                }
                options.onStatus?.(
                    'Google Flow yêu cầu xác minh người thật (reCAPTCHA) — vui lòng xác nhận trực tiếp trên khung Web Tools bên phải...',
                );
                continue;
            }

            if (poll?.errorToast) {
                throw new Error(`Google Flow báo lỗi: ${poll.errorToast}`);
            }

            if (options.mode === 'image' && poll?.unexpectedVideoTile && !poll?.inProgressCount) {
                unexpectedVideoChecks++;
                if (unexpectedVideoChecks >= 2) {
                    throw new Error(
                        'FLOW_RETURNED_VIDEO_INSTEAD_OF_IMAGE: Google Flow trả về video thay vì ảnh khung hình.',
                    );
                }
            } else {
                unexpectedVideoChecks = 0;
            }

            // Tự bấm "Luôn phê duyệt trong dự án" (ưu tiên) hoặc "Phê duyệt" khi Google Flow hỏi xác nhận chi phí tín dụng
            if (poll?.approvalPromptText) {
                if (approvalClickCount < 5) {
                    approvalClickCount++;
                    const approvedLabel = await this.clickFlowAlwaysApproveButton(webview);
                    if (approvedLabel) {
                        options.onStatus?.(`Google Flow hỏi xác nhận tín dụng — đã tự bấm "${approvedLabel}"...`);
                    }
                    await this.sleep(1000);
                }
                continue;
            }

            // Creative Agent hay dừng hỏi ngược người dùng (VD: "Omni 1.2 Flash does not support 1080p... Would you like to proceed with 720p?")
            // -> Tự trả lời "Yes, proceed" để tác nhân tiếp tục dựng ngay thay vì ngồi chờ timeout 6 phút.
            if (poll?.agentAskText) {
                if (agentAskCount < 3 && poll.agentAskText !== lastAnsweredAsk) {
                    agentAskCount++;
                    lastAnsweredAsk = poll.agentAskText;
                    options.onStatus?.('Google Flow đang hỏi xác nhận — tự trả lời để tiếp tục tạo...');
                    await this.answerFlowAgentQuestion(webview);
                    await this.sleep(1500);
                }
                continue;
            }

            if (!poll?.found) {
                const pctPart = poll?.progressLabel ? ` ${poll.progressLabel}` : '';
                options.onStatus?.(
                    options.mode === 'image'
                        ? `Đang chờ Google Flow tạo ảnh...${pctPart} (${elapsedSec}s)`
                        : `Đang chờ Google Flow dựng video...${pctPart} (${elapsedSec}s)`,
                );
                continue;
            }

            // Đã có kết quả mới!
            const bridge = this.getElectronBridge();

            if (options.mode === 'image') {
                const rawBase = String(poll.baseUrl || poll.rawImgSrc || '');
                const fullImageUrl =
                    /\/asb\/|googleusercontent\.com/i.test(rawBase) &&
                    !/^blob:|^data:/i.test(rawBase) &&
                    !/[?#]/.test(rawBase) &&
                    !/=s0\b/.test(rawBase)
                        ? `${rawBase}=s0`
                        : (poll.rawImgSrc || rawBase);
                options.onStatus?.('Đang tải ảnh gốc độ phân giải cao từ Google Flow...');
                let downloaded: any = null;
                if (bridge?.fetchWebToolPartitionMedia && /^https?:\/\//i.test(fullImageUrl)) {
                    for (let attempt = 0; attempt < 2; attempt++) {
                        downloaded = await bridge.fetchWebToolPartitionMedia({
                            url: fullImageUrl,
                            partition: options.partition,
                            returnBase64: true,
                            saveToTemp: false,
                            filePrefix: options.filePrefix,
                        });
                        if (downloaded?.success && downloaded?.base64) break;
                        if (attempt === 0) await this.sleep(900);
                    }
                }
                if (!downloaded?.success || !downloaded?.base64) {
                    downloaded = await this.fetchMediaViaWebview(webview, fullImageUrl);
                }
                if (poll.directDetailView) {
                    await this.navigateBackToFlowGrid(webview);
                }
                if (!downloaded?.base64) {
                    throw new Error('Không thể tải ảnh kết quả từ Google Flow.');
                }
                return {
                    base64: downloaded.base64,
                    dataUrl: downloaded.dataUrl || `data:${downloaded.mimeType || 'image/png'};base64,${downloaded.base64}`,
                    mimeType: downloaded.mimeType || 'image/png',
                    mediaUrl: fullImageUrl,
                };
            }

            // Mode VIDEO: mở trang chi tiết /edit/<assetId> để lấy trực tiếp URL <video src> MP4 gốc
            options.onStatus?.('Video trên Google Flow đã dựng xong — đang lấy tệp MP4 chất lượng gốc...');
            let videoInfo: { src: string; duration: number } | null = null;
            if (poll.directVideoSrc) {
                videoInfo = {
                    src: poll.directVideoSrc,
                    duration: poll.directVideoDuration > 0.5 ? poll.directVideoDuration : 0,
                };
            }

            const clickVideoTile = async (useTrusted: boolean) => {
                if (poll.tileIndex < 0) return;
                if (useTrusted) {
                    const rect = await this.execJs<{ x: number; y: number } | null>(webview, `((idx) => {
                        const tiles = Array.from(document.querySelectorAll('flow-grid-tile-container'));
                        const tile = tiles[idx];
                        if (!tile) return null;
                        const target = tile.querySelector('a[href], img, video') || tile;
                        target.scrollIntoView({ block: 'center' });
                        const r = target.getBoundingClientRect();
                        if (r.width < 10 || r.height < 10) return null;
                        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
                    })(${JSON.stringify(poll.tileIndex)})`).catch(() => null);
                    if (rect) {
                        await this.sendTrustedClickAt(webview, rect.x, rect.y);
                        return;
                    }
                }
                await this.execJs(webview, `((idx) => {
                    const tiles = Array.from(document.querySelectorAll('flow-grid-tile-container'));
                    const tile = tiles[idx];
                    const target = tile?.querySelector('a[href], img, video') || tile;
                    if (target) target.click();
                })(${JSON.stringify(poll.tileIndex)})`).catch(() => {});
            };

            if (!videoInfo) {
                await clickVideoTile(false);
                for (let vAttempt = 0; vAttempt < 35; vAttempt++) {
                    if (options.isCancelled?.()) break;
                    await this.sleep(600);
                    if (vAttempt === 5 || vAttempt === 12) {
                        await clickVideoTile(true);
                    }
                    const vRes = await this.execJs<{ src: string; duration: number } | null>(webview, `(() => {
                        const v = document.querySelector('video');
                        if (!v) return null;
                        const src = v.currentSrc || v.src || (v.querySelector('source')?.src || '');
                        if (!src || !/^https?:\\/\\//i.test(src)) return null;
                        return {
                            src,
                            duration: Number.isFinite(v.duration) && v.duration > 0.5 ? v.duration : 0,
                        };
                    })()`).catch(() => null);
                    if (vRes?.src) {
                        let realDur = Number(vRes.duration) || 0;
                        // Đợi metadata video tải xong (tránh gán nhầm 10s cho clip 15s!)
                        if (realDur <= 0.5) {
                            for (let dTry = 0; dTry < 10; dTry++) {
                                await this.sleep(500);
                                const d = await this.execJs<number>(webview, `(() => {
                                    const v = document.querySelector('video');
                                    return v && Number.isFinite(v.duration) && v.duration > 0.5 ? v.duration : 0;
                                })()`).catch(() => 0);
                                if (d > 0.5) {
                                    realDur = d;
                                    break;
                                }
                            }
                        }
                        videoInfo = { src: vRes.src, duration: realDur };
                        break;
                    }
                }
            } else if (videoInfo.duration <= 0.5) {
                for (let dTry = 0; dTry < 10; dTry++) {
                    await this.sleep(500);
                    const d = await this.execJs<number>(webview, `(() => {
                        const v = document.querySelector('video');
                        return v && Number.isFinite(v.duration) && v.duration > 0.5 ? v.duration : 0;
                    })()`).catch(() => 0);
                    if (d > 0.5) {
                        videoInfo.duration = d;
                        break;
                    }
                }
            }

            if (!videoInfo?.src) {
                await this.navigateBackToFlowGrid(webview);
                throw new Error('Không lấy được đường dẫn video MP4 từ trang chi tiết Google Flow.');
            }

            options.onStatus?.('Đang tải tệp video MP4 từ Google Flow về máy...');
            let dlVid: any = null;
            if (bridge?.fetchWebToolPartitionMedia) {
                for (let attempt = 0; attempt < 2; attempt++) {
                    dlVid = await bridge.fetchWebToolPartitionMedia({
                        url: videoInfo.src,
                        partition: options.partition,
                        saveToTemp: true,
                        returnBase64: false,
                        filePrefix: options.filePrefix,
                    });
                    if (dlVid?.success && dlVid?.localPath) break;
                    if (attempt === 0) await this.sleep(1000);
                }
            }

            // Fallback: tải trực tiếp trong session webview rồi lưu qua saveBase64 nếu fetch partition lỗi
            if ((!dlVid?.success || !dlVid?.localPath) && bridge?.saveBase64) {
                const viaWv = await this.fetchMediaViaWebview(webview, videoInfo.src);
                if (viaWv?.base64) {
                    const saved = await bridge.saveBase64({
                        base64: viaWv.base64,
                        fileName: `${options.filePrefix}_${Date.now()}.mp4`,
                        folder: 'flow_videos',
                        username: 'tmp',
                    });
                    if (saved?.success && saved?.path) {
                        dlVid = {
                            success: true,
                            localPath: saved.path,
                            mimeType: viaWv.mimeType || 'video/mp4',
                        };
                    }
                }
            }

            // Quay lại trang lưới dự án sau khi lấy xong để lượt tạo tiếp theo không kẹt ở /edit/
            await this.navigateBackToFlowGrid(webview);

            if (!dlVid?.success || !dlVid?.localPath) {
                throw new Error(dlVid?.error || 'Không thể tải tệp video MP4 từ Google Flow về máy.');
            }

            return {
                localPath: dlVid.localPath,
                mimeType: dlVid.mimeType || 'video/mp4',
                mediaUrl: videoInfo.src,
                durationSec: videoInfo.duration > 0.5 ? videoInfo.duration : 0,
            };
        }

        throw new Error(
            options.mode === 'image'
                ? 'Hết thời gian chờ Google Flow tạo ảnh (3 phút).'
                : 'Hết thời gian chờ Google Flow dựng video (6 phút).',
        );
    }

    private async navigateBackToFlowGrid(webview: any): Promise<void> {
        try {
            const onEdit = await this.execJs<boolean>(
                webview,
                `(() => /\\/edit\\//i.test(location.href || ''))()`,
            ).catch(() => false);
            if (!onEdit) return;
            await this.execJs(webview, `(() => {
                const byAria = document.querySelector('button[aria-label*="quay lại" i], button[aria-label*="back" i]');
                if (byAria) { byAria.click(); return; }
                const byIcon = Array.from(document.querySelectorAll('button')).find(b => /arrow_back/i.test(b.textContent || ''));
                if (byIcon) { byIcon.click(); return; }
                history.back();
            })()`).catch(() => {});
            await this.sleep(450);
        } catch (_) {}
    }

    private async fetchMediaViaWebview(
        webview: any,
        url: string,
    ): Promise<{ base64: string; dataUrl: string; mimeType: string } | null> {
        try {
            return await this.execJs(webview, `(async (u) => {
                const resp = await fetch(u, { credentials: 'include' });
                if (!resp.ok) return null;
                const blob = await resp.blob();
                const mimeType = blob.type || 'image/png';
                const dataUrl = await new Promise((resolve, reject) => {
                    const fr = new FileReader();
                    fr.onload = () => resolve(fr.result);
                    fr.onerror = reject;
                    fr.readAsDataURL(blob);
                });
                const idx = String(dataUrl).indexOf(',');
                return {
                    mimeType,
                    dataUrl: String(dataUrl),
                    base64: idx >= 0 ? String(dataUrl).slice(idx + 1) : ''
                };
            })(${JSON.stringify(url)})`, 30000);
        } catch (_) {
            return null;
        }
    }

    private async applyAiWatermarkToImage(
        base64: string,
        mimeType: string,
    ): Promise<{ base64: string; dataUrl: string; mimeType: string }> {
        const cleanBase64 = String(base64 || '').replace(/^data:[^;]+;base64,/, '');
        const outMime =
            mimeType === 'image/jpeg' || mimeType === 'image/webp' || mimeType === 'image/png'
                ? mimeType
                : 'image/png';
        const fallbackDataUrl = `data:${outMime};base64,${cleanBase64}`;
        if (!cleanBase64 || typeof document === 'undefined' || typeof Image === 'undefined') {
            return { base64: cleanBase64, dataUrl: fallbackDataUrl, mimeType: outMime };
        }
        try {
            const img = await new Promise<HTMLImageElement>((resolve, reject) => {
                const el = new Image();
                el.onload = () => resolve(el);
                el.onerror = () => reject(new Error('Không thể đọc ảnh để gắn watermark'));
                el.src = fallbackDataUrl;
            });
            const w = img.naturalWidth || img.width;
            const h = img.naturalHeight || img.height;
            if (!w || !h) {
                return { base64: cleanBase64, dataUrl: fallbackDataUrl, mimeType: outMime };
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                return { base64: cleanBase64, dataUrl: fallbackDataUrl, mimeType: outMime };
            }
            ctx.drawImage(img, 0, 0, w, h);

            const text = 'Hình ảnh do AI tạo ra mang tính chất tham khảo';
            const minSide = Math.min(w, h);
            const margin = Math.max(10, Math.round(minSide * 0.02));
            let fontSize = Math.max(11, Math.min(28, Math.round(minSide * 0.024)));
            ctx.font = `600 ${fontSize}px "Noto Sans", "Inter", "Segoe UI", Arial, sans-serif`;

            let padX = Math.max(8, Math.round(fontSize * 0.55));
            let padY = Math.max(5, Math.round(fontSize * 0.35));
            let textW = ctx.measureText(text).width;
            const maxPillW = Math.max(80, w - margin * 2);
            if (textW + padX * 2 > maxPillW) {
                const scale = Math.max(0.55, (maxPillW - padX * 2) / Math.max(1, textW));
                fontSize = Math.max(9, Math.floor(fontSize * scale));
                padX = Math.max(6, Math.round(fontSize * 0.5));
                padY = Math.max(4, Math.round(fontSize * 0.32));
                ctx.font = `600 ${fontSize}px "Noto Sans", "Inter", "Segoe UI", Arial, sans-serif`;
                textW = ctx.measureText(text).width;
            }

            const pillW = Math.min(maxPillW, Math.ceil(textW + padX * 2));
            const pillH = Math.ceil(fontSize + padY * 2);
            const x = w - margin - pillW;
            const y = h - margin - pillH;
            const radius = Math.min(8, Math.round(pillH / 3));

            ctx.save();
            ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
            ctx.beginPath();
            ctx.moveTo(x + radius, y);
            ctx.lineTo(x + pillW - radius, y);
            ctx.quadraticCurveTo(x + pillW, y, x + pillW, y + radius);
            ctx.lineTo(x + pillW, y + pillH - radius);
            ctx.quadraticCurveTo(x + pillW, y + pillH, x + pillW - radius, y + pillH);
            ctx.lineTo(x + radius, y + pillH);
            ctx.quadraticCurveTo(x, y + pillH, x, y + pillH - radius);
            ctx.lineTo(x, y + radius);
            ctx.quadraticCurveTo(x, y, x + radius, y);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';
            ctx.fillText(text, x + padX, y + pillH / 2 + 0.5, pillW - padX * 2);
            ctx.restore();

            const outDataUrl =
                outMime === 'image/png'
                    ? canvas.toDataURL('image/png')
                    : canvas.toDataURL(outMime, 0.95);
            const outBase64 = outDataUrl.split(',')[1] || cleanBase64;
            return { base64: outBase64, dataUrl: outDataUrl, mimeType: outMime };
        } catch (err) {
            console.warn('[GoogleFlow][Watermark] Không thể gắn watermark:', err);
            return { base64: cleanBase64, dataUrl: fallbackDataUrl, mimeType: outMime };
        }
    }

    async generateImage(params: FlowGenerateImageParams): Promise<FlowGenerateImageResult> {
        if (isRemoteBridgeEnabled()) {
            return this.runRemoteFlowJob<FlowGenerateImageResult>('image', params);
        }
        if (this._isBusy) {
            throw new Error('Google Flow đang bận xử lý một tác vụ khác. Vui lòng đợi hoàn tất.');
        }
        this._isBusy = true;
        this._manualCancelRequested = false;
        const effectiveIsCancelled = () => this._manualCancelRequested || Boolean(params.isCancelled?.());
        const projLabel = this.normalizeProjectTitle(params.projectName || 'Tạo ảnh Google Flow');
        const emitStatus = (msg: string) => {
            this.updateTaskState({ statusText: msg });
            params.onStatus?.(msg);
        };
        this.updateTaskState({
            isBusy: true,
            mode: 'image',
            projectName: projLabel,
            statusText: 'Đang khởi động Google Flow để tạo ảnh...',
            lastFinishedMessage: '',
            error: '',
        });
        try {
            const { webview, partition } = await this.ensureFlowWebview(emitStatus, effectiveIsCancelled);
            const result = await this.withFlowViewportReady(webview, async () => {
                const proj = await this.ensureProductFlowProject(webview, {
                    projectKey: params.projectKey,
                    projectName: params.projectName,
                    savedProjectUrl: params.savedProjectUrl,
                    onStatus: emitStatus,
                    isCancelled: effectiveIsCancelled,
                });
                const registeredFlowChars = await this.ensureFlowProjectCharacters(
                    webview,
                    proj.projectUrl,
                    params.characters,
                    emitStatus,
                    effectiveIsCancelled,
                );
                await this.ensureAllMediaSidebarTab(webview);
                await this.clearPromptComposer(webview);
                const isCreativeAgent = await this.configureFlowSettings(
                    webview,
                    { mode: 'image', aspectRatio: params.aspectRatio },
                    emitStatus,
                );
                const uploadedMeta = await this.uploadAndAttachReferenceImages(
                    webview,
                    params.referenceImages || [],
                    6,
                    'ingredients',
                    emitStatus,
                    effectiveIsCancelled,
                );
                const baseline = await this.captureBaselineTiles(webview);
                emitStatus('Đang gửi câu lệnh tạo ảnh sang Google Flow...');
                const hasStyleChip = uploadedMeta.some((m) => m.role === 'style');
                const hasStartFrameChip = uploadedMeta.some((m) => m.role === 'start_frame');
                const dedupedPrompt = this.stripDuplicateStyleAuthority(
                    params.prompt,
                    hasStyleChip || hasStartFrameChip,
                );
                const roleHeader = this.buildReferenceRolesHeader(
                    uploadedMeta,
                    'image',
                    'ingredients',
                    params.aspectRatio,
                    isCreativeAgent,
                    dedupedPrompt,
                    registeredFlowChars,
                    params.styleDescription,
                );
                const effectiveImagePrompt = roleHeader
                    ? `${roleHeader}\n\n${dedupedPrompt}`
                    : dedupedPrompt;
                await this.fillPromptAndClickGenerate(webview, effectiveImagePrompt);
                const output = await this.waitForNewFlowOutput(webview, {
                    mode: 'image',
                    baselineUrls: baseline.urls,
                    baselineFailedCount: baseline.failedCount,
                    baselineHref: baseline.href,
                    uploadedFileNames: uploadedMeta.map((m) => m.fileName),
                    partition,
                    filePrefix: 'flow_img',
                    onStatus: emitStatus,
                    isCancelled: effectiveIsCancelled,
                    timeoutMs: 180000,
                });
                const rawResult = {
                    base64: output.base64 || '',
                    dataUrl: output.dataUrl || '',
                    mimeType: output.mimeType || 'image/png',
                    mediaUrl: output.mediaUrl,
                    projectUrl: proj.projectUrl,
                    projectName: proj.projectName,
                };
                if (rawResult.base64 && isGoogleFlowAiWatermarkEnabled()) {
                    emitStatus('Đang gắn watermark vào hình ảnh Google Flow...');
                    const wm = await this.applyAiWatermarkToImage(
                        rawResult.base64,
                        rawResult.mimeType,
                    );
                    rawResult.base64 = wm.base64;
                    rawResult.dataUrl = wm.dataUrl;
                    rawResult.mimeType = wm.mimeType;
                }
                return rawResult;
            });
            this.updateTaskState({
                isBusy: false,
                statusText: '',
                lastFinishedMessage: `Đã tạo ảnh xong cho dự án "${result.projectName || projLabel}".`,
                error: '',
            });
            return result;
        } catch (err: any) {
            this.updateTaskState({
                isBusy: false,
                statusText: '',
                error: String(err?.message || err || 'Lỗi tạo ảnh Google Flow.'),
            });
            throw err;
        } finally {
            this._isBusy = false;
        }
    }

    async generateVideo(params: FlowGenerateVideoParams): Promise<FlowGenerateVideoResult> {
        if (isRemoteBridgeEnabled()) {
            return this.runRemoteFlowJob<FlowGenerateVideoResult>('video', params);
        }
        if (this._isBusy) {
            throw new Error('Google Flow đang bận xử lý một tác vụ khác. Vui lòng đợi hoàn tất.');
        }
        this._isBusy = true;
        this._manualCancelRequested = false;
        const effectiveIsCancelled = () => this._manualCancelRequested || Boolean(params.isCancelled?.());
        const projLabel = this.normalizeProjectTitle(params.projectName || 'Dựng video Google Flow');
        const emitStatus = (msg: string) => {
            this.updateTaskState({ statusText: msg });
            params.onStatus?.(msg);
        };
        this.updateTaskState({
            isBusy: true,
            mode: 'video',
            projectName: projLabel,
            statusText: 'Đang khởi động Google Flow để dựng video...',
            lastFinishedMessage: '',
            error: '',
        });
        try {
            const { webview, partition } = await this.ensureFlowWebview(emitStatus, effectiveIsCancelled);
            const result = await this.withFlowViewportReady(webview, async () => {
                const proj = await this.ensureProductFlowProject(webview, {
                    projectKey: params.projectKey,
                    projectName: params.projectName,
                    savedProjectUrl: params.savedProjectUrl,
                    onStatus: emitStatus,
                    isCancelled: effectiveIsCancelled,
                });
                const registeredFlowChars = await this.ensureFlowProjectCharacters(
                    webview,
                    proj.projectUrl,
                    params.characters,
                    emitStatus,
                    effectiveIsCancelled,
                );
                await this.ensureAllMediaSidebarTab(webview);
                await this.clearPromptComposer(webview);
                const subMode = params.videoSubMode || 'frames';
                const durationDiag: {
                    appliedDurationSec?: number;
                    durationMessage?: string;
                } = {};
                const isCreativeAgent = await this.configureFlowSettings(
                    webview,
                    {
                        mode: 'video',
                        aspectRatio: params.aspectRatio,
                        videoSubMode: subMode,
                        durationSec: params.durationSec,
                    },
                    emitStatus,
                    durationDiag,
                );
                const uploadedMeta = await this.uploadAndAttachReferenceImages(
                    webview,
                    params.referenceImages || [],
                    subMode === 'frames' ? 1 : 3,
                    subMode === 'frames' ? 'start_frame' : 'ingredients',
                    emitStatus,
                    effectiveIsCancelled,
                );
                const resolvedVoiceInfo = this.resolveFlowVoiceInfo(
                    params.voiceName,
                    params.prompt,
                );
                const voiceAttachResult = resolvedVoiceInfo
                    ? await this.attachFlowVoiceIngredient(
                          webview,
                          resolvedVoiceInfo.name,
                          emitStatus,
                      )
                    : { attached: false };
                const baseline = await this.captureBaselineTiles(webview);
                emitStatus('Đang gửi câu lệnh dựng video sang Google Flow...');
                const hasStyleChip = uploadedMeta.some((m) => m.role === 'style');
                const hasStartFrameChip = uploadedMeta.some((m) => m.role === 'start_frame');
                const dedupedPrompt = this.stripDuplicateStyleAuthority(
                    params.prompt,
                    hasStyleChip || hasStartFrameChip,
                );
                const roleHeader = this.buildReferenceRolesHeader(
                    uploadedMeta,
                    'video',
                    subMode,
                    params.aspectRatio,
                    isCreativeAgent,
                    dedupedPrompt,
                    registeredFlowChars,
                    params.styleDescription,
                    params.durationSec,
                    resolvedVoiceInfo,
                    voiceAttachResult.attached,
                );
                const effectiveVideoPrompt = roleHeader
                    ? `${roleHeader}\n\n${dedupedPrompt}`
                    : dedupedPrompt;
                await this.fillPromptAndClickGenerate(webview, effectiveVideoPrompt);
                const output = await this.waitForNewFlowOutput(webview, {
                    mode: 'video',
                    baselineUrls: baseline.urls,
                    baselineFailedCount: baseline.failedCount,
                    baselineHref: baseline.href,
                    uploadedFileNames: uploadedMeta.map((m) => m.fileName),
                    partition,
                    filePrefix: 'flow_vid',
                    onStatus: emitStatus,
                    isCancelled: effectiveIsCancelled,
                    timeoutMs: 360000,
                });
                return {
                    localPath: output.localPath || '',
                    videoUrl: output.mediaUrl,
                    mimeType: output.mimeType || 'video/mp4',
                    durationSec: output.durationSec || 0,
                    appliedDurationSec: durationDiag.appliedDurationSec,
                    durationMessage: durationDiag.durationMessage,
                    voiceAttached: resolvedVoiceInfo ? voiceAttachResult.attached : undefined,
                    voiceMessage: voiceAttachResult.message,
                    projectUrl: proj.projectUrl,
                    projectName: proj.projectName,
                };
            });
            this.updateTaskState({
                isBusy: false,
                statusText: '',
                lastFinishedMessage: `Đã dựng video xong cho dự án "${result.projectName || projLabel}".`,
                error: '',
            });
            return result;
        } catch (err: any) {
            this.updateTaskState({
                isBusy: false,
                statusText: '',
                error: String(err?.message || err || 'Lỗi dựng video Google Flow.'),
            });
            throw err;
        } finally {
            this._isBusy = false;
        }
    }
}

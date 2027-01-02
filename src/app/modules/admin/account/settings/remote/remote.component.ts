import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Subject, takeUntil } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import jsQR from 'jsqr';

const decodeQr = (typeof jsQR === 'function' ? jsQR : (jsQR as any)?.default) as typeof jsQR;
import {
    RemoteBridgeStatus,
    clearRemoteBridgeConfig,
    hasNativeElectronRuntime,
    isHttpsBridgeUrl,
    isTailscaleUrl,
    loadRemoteBridgeConfig,
    normalizeBridgeUrl,
    remoteBridgeStatus$,
    saveRemoteBridgeConfig,
    testRemoteBridgeConnection,
} from 'app/core/services/remote-bridge.client';

@Component({
    selector: 'settings-remote',
    templateUrl: './remote.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false,
})
export class SettingsRemoteComponent implements OnInit, OnDestroy {
    isDesktopElectron: boolean = false;
    selectedTabIndex: number = 0;
    status: RemoteBridgeStatus = { mode: 'standalone', url: '' };

    // Desktop server state
    serverInfo: any = null;
    publicUrl: string = '';
    publicUrlInput: string = '';
    tailscaleUrl: string = '';
    preferredUrl: string = '';
    pairingJson: string = '';
    customToken: string = '';
    showDesktopToken: boolean = false;
    isBusy: boolean = false;

    // Mobile/Tablet client state
    clientUrl: string = '';
    clientToken: string = '';
    showClientToken: boolean = false;
    showTailscaleInput: boolean = false;
    isQrScannerOpen: boolean = false;
    qrCameraError: string = '';
    qrStatusText: string = '';

    @ViewChild('qrVideo') qrVideoRef?: ElementRef<HTMLVideoElement>;
    @ViewChild('qrCanvas') qrCanvasRef?: ElementRef<HTMLCanvasElement>;
    @ViewChild('qrFileInput') qrFileInputRef?: ElementRef<HTMLInputElement>;

    private _qrStream: MediaStream | null = null;
    private _qrRafId: number | null = null;
    private _lastQrScanAt: number = 0;
    private _qrScanTick: number = 0;

    private _unsubscribeAll: Subject<void> = new Subject<void>();

    constructor(
        private _cd: ChangeDetectorRef,
        private _toastr: ToastrService,
    ) {}

    private _getNativeElectronAPI(): any {
        const w = window as any;
        return w.__aiTypeNativeElectronAPI || (!w.__aiTypeRemoteShim ? w.electronAPI : null);
    }

    ngOnInit(): void {
        this.isDesktopElectron = hasNativeElectronRuntime();

        remoteBridgeStatus$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((st) => {
                this.status = st;
                this._cd.markForCheck();
            });

        const saved = loadRemoteBridgeConfig();
        if (saved) {
            this.clientUrl = saved.url;
            this.clientToken = saved.token;
        }

        if (this.isDesktopElectron) {
            if (saved?.enabled) {
                this.selectedTabIndex = 1;
            }
            this.loadDesktopInfo();
        }
    }

    ngOnDestroy(): void {
        this.stopQrScanner();
        this._unsubscribeAll.next();
        this._unsubscribeAll.complete();
    }

    async loadDesktopInfo(): Promise<void> {
        const api = this._getNativeElectronAPI();
        if (!api?.getRemoteBridgeInfo) return;
        this.isBusy = true;
        this._cd.markForCheck();
        try {
            const info = await api.getRemoteBridgeInfo();
            this._applyServerInfo(info);
        } catch (err: any) {
            this._toastr.error(err?.message || 'Không lấy được thông tin Remote Bridge.');
        } finally {
            this.isBusy = false;
            this._cd.markForCheck();
        }
    }

    async toggleServerEnabled(enabled: boolean): Promise<void> {
        const api = this._getNativeElectronAPI();
        if (!api?.setRemoteBridgeEnabled) return;
        this.isBusy = true;
        this._cd.markForCheck();
        try {
            const info = await api.setRemoteBridgeEnabled({ enabled });
            this._applyServerInfo(info);
            this._toastr.success(enabled ? 'Đã bật Desktop Bridge.' : 'Đã tắt Desktop Bridge.');
        } catch (err: any) {
            this._toastr.error(err?.message || 'Cập nhật trạng thái thất bại.');
        } finally {
            this.isBusy = false;
            this._cd.markForCheck();
        }
    }

    async rotateToken(): Promise<void> {
        const api = this._getNativeElectronAPI();
        if (!api?.rotateRemoteBridgeToken) return;
        this.isBusy = true;
        this._cd.markForCheck();
        try {
            const info = await api.rotateRemoteBridgeToken();
            this._applyServerInfo(info);
            this._toastr.success('Đã tạo mã ghép nối mới và ngắt kết nối cũ.');
        } catch (err: any) {
            this._toastr.error(err?.message || 'Không đổi được token.');
        } finally {
            this.isBusy = false;
            this._cd.markForCheck();
        }
    }

    async saveCustomToken(): Promise<void> {
        const api = this._getNativeElectronAPI();
        if (!api?.setRemoteBridgeToken) return;
        const token = String(this.customToken || '').trim();
        if (token.length < 8) {
            this._toastr.error('Mã token phải có ít nhất 8 ký tự.');
            return;
        }
        if (/\s/.test(token)) {
            this._toastr.error('Mã token không được chứa khoảng trắng.');
            return;
        }
        this.isBusy = true;
        this._cd.markForCheck();
        try {
            const info = await api.setRemoteBridgeToken({ token });
            if (!info || info.ok === false) {
                this._toastr.error(info?.error || 'Không lưu được token.');
                return;
            }
            this._applyServerInfo(info);
            this._toastr.success('Đã lưu mã token mới và ngắt kết nối cũ.');
        } catch (err: any) {
            this._toastr.error(err?.message || 'Không lưu được token.');
        } finally {
            this.isBusy = false;
            this._cd.markForCheck();
        }
    }

    async savePublicUrl(): Promise<void> {
        const api = this._getNativeElectronAPI();
        if (!api?.setRemoteBridgePublicUrl) return;
        const raw = normalizeBridgeUrl(this.publicUrlInput);
        if (raw && !isHttpsBridgeUrl(raw)) {
            this._toastr.error('Địa chỉ công khai phải dùng HTTPS hợp lệ (VD: https://bridge.type.vn), không kèm đường dẫn con.');
            return;
        }
        this.isBusy = true;
        this._cd.markForCheck();
        try {
            const info = await api.setRemoteBridgePublicUrl({ publicUrl: raw });
            if (!info || info.ok === false) {
                this._toastr.error(info?.error || 'Không lưu được địa chỉ công khai.');
                return;
            }
            this._applyServerInfo(info);
            this._toastr.success(raw ? 'Đã lưu địa chỉ kết nối công khai (HTTPS).' : 'Đã xóa địa chỉ công khai, quay về Tailscale.');
        } catch (err: any) {
            this._toastr.error(err?.message || 'Không lưu được địa chỉ công khai.');
        } finally {
            this.isBusy = false;
            this._cd.markForCheck();
        }
    }

    private _applyServerInfo(info: any): void {
        this.serverInfo = info;
        this.customToken = String(info?.token || '');
        const rawPublicUrl = info?.publicUrl ? normalizeBridgeUrl(info.publicUrl) : '';
        this.publicUrl = isHttpsBridgeUrl(rawPublicUrl) ? rawPublicUrl : '';
        this.publicUrlInput = this.publicUrl;
        const candidateList: string[] = [
            info?.tailscaleUrl,
            info?.url,
            info?.preferredUrl,
            ...(Array.isArray(info?.urls) ? info.urls : []),
        ].filter(Boolean);
        this.tailscaleUrl = candidateList.find((u) => isTailscaleUrl(u)) || '';
        this.preferredUrl = this.publicUrl || this.tailscaleUrl || '';
        this.pairingJson = this.serverInfo?.token && this.preferredUrl
            ? JSON.stringify({
                  url: this.preferredUrl,
                  token: this.serverInfo.token,
              })
            : '';
    }

    async copyText(text: string, label: string): Promise<void> {
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            this._toastr.success(`Đã sao chép ${label}.`);
        } catch (_) {
            this._toastr.warning('Không tự sao chép được, vui lòng chọn và copy thủ công.');
        }
    }

    tryParsePairingInput(rawInput?: string): boolean {
        const raw = String(rawInput ?? this.clientToken ?? '').trim();
        if (!raw.startsWith('{')) return false;
        try {
            const parsed = JSON.parse(raw);
            if (!parsed?.url && !parsed?.token) return false;
            if (parsed.url) this.clientUrl = normalizeBridgeUrl(parsed.url);
            if (parsed.token) this.clientToken = String(parsed.token).trim();
            this._toastr.success('Đã tách thông tin từ mã QR.');
            this._cd.markForCheck();
            return true;
        } catch (_) {
            return false;
        }
    }

    async connectToDesktop(): Promise<void> {
        this.tryParsePairingInput(this.clientToken);
        const url = normalizeBridgeUrl(this.clientUrl);
        const token = String(this.clientToken || '').trim();
        if (!url) {
            this.showTailscaleInput = true;
            this._toastr.error('Chưa có địa chỉ app chính. Quét/dán chuỗi từ mã QR hoặc nhập địa chỉ HTTPS / Tailscale.');
            this._cd.markForCheck();
            return;
        }
        if (!token) {
            this._toastr.error('Vui lòng nhập token kết nối.');
            return;
        }
        this.isBusy = true;
        this._cd.markForCheck();
        try {
            const info = await testRemoteBridgeConnection(url, token);
            saveRemoteBridgeConfig({
                url,
                token,
                enabled: true,
                label: info.hostname || '',
            });
            this._toastr.success(`Kết nối thành công tới ${info.hostname || 'Desktop'}. Đang tải lại...`);
            setTimeout(() => window.location.reload(), 500);
        } catch (err: any) {
            this._toastr.error(err?.message || 'Không kết nối được tới app chính.');
        } finally {
            this.isBusy = false;
            this._cd.markForCheck();
        }
    }

    async openQrScanner(): Promise<void> {
        if (this.isQrScannerOpen) {
            this.stopQrScanner();
            return;
        }
        this.qrCameraError = '';
        this.qrStatusText = 'Đang mở camera...';
        this.isQrScannerOpen = true;
        // Bắt Angular render ngay thẻ <video> vì component dùng OnPush
        this._cd.detectChanges();

        if (!navigator?.mediaDevices?.getUserMedia) {
            this.qrCameraError = 'iPad/trình duyệt không hỗ trợ mở camera trực tiếp. Hãy bấm "Chọn ảnh QR".';
            this.qrStatusText = '';
            this._cd.markForCheck();
            return;
        }

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    facingMode: { ideal: 'environment' },
                    width: { ideal: 1280 },
                    height: { ideal: 720 },
                },
                audio: false,
            });
            if (!this.isQrScannerOpen) {
                stream.getTracks().forEach((t) => t.stop());
                return;
            }
            this._qrStream = stream;
            await this._attachQrVideoStream(0);
        } catch (err: any) {
            this.qrStatusText = '';
            this.qrCameraError = err?.name === 'NotAllowedError'
                ? 'Chưa được cấp quyền camera. Hãy cấp quyền hoặc bấm "Chọn ảnh QR".'
                : `Không mở được camera (${err?.message || err?.name || 'lỗi'}). Hãy thử "Chọn ảnh QR".`;
            this._cd.markForCheck();
        }
    }

    private async _attachQrVideoStream(attempt: number): Promise<void> {
        if (!this.isQrScannerOpen || !this._qrStream) return;
        this._cd.detectChanges();
        const video = this.qrVideoRef?.nativeElement;
        if (!video) {
            if (attempt < 15) {
                requestAnimationFrame(() => void this._attachQrVideoStream(attempt + 1));
            } else {
                this.qrStatusText = '';
                this.qrCameraError = 'Không khởi tạo được khung camera. Hãy thử bấm "Chọn ảnh QR".';
                this._cd.markForCheck();
            }
            return;
        }
        try {
            video.muted = true;
            video.defaultMuted = true;
            video.playsInline = true;
            video.autoplay = true;
            video.setAttribute('playsinline', 'true');
            video.setAttribute('webkit-playsinline', 'true');
            video.srcObject = this._qrStream;
            await video.play();
            this.qrStatusText = 'Đưa mã QR trên Desktop vào giữa khung xanh...';
            this._lastQrScanAt = 0;
            this._qrScanTick = 0;
            this._cd.markForCheck();
            this._scanQrLoop();
        } catch (err: any) {
            this.qrStatusText = '';
            this.qrCameraError = `Không phát được hình ảnh camera (${err?.message || err?.name || 'WKWebView'}). Hãy dùng nút "Chọn ảnh QR".`;
            this._cd.markForCheck();
        }
    }

    stopQrScanner(): void {
        if (this._qrRafId !== null) {
            cancelAnimationFrame(this._qrRafId);
            this._qrRafId = null;
        }
        if (this._qrStream) {
            this._qrStream.getTracks().forEach((t) => t.stop());
            this._qrStream = null;
        }
        const video = this.qrVideoRef?.nativeElement;
        if (video) {
            video.srcObject = null;
        }
        this.isQrScannerOpen = false;
        this.qrCameraError = '';
        this.qrStatusText = '';
        this._cd.markForCheck();
    }

    triggerQrImagePicker(): void {
        this.qrFileInputRef?.nativeElement?.click();
    }

    private _decodeQrFromRegion(
        source: HTMLVideoElement | HTMLImageElement,
        sx: number,
        sy: number,
        sw: number,
        sh: number,
        maxDim: number,
        canvas: HTMLCanvasElement,
    ): string | null {
        if (typeof decodeQr !== 'function') {
            throw new Error('Thư viện đọc QR chưa khởi tạo đúng.');
        }
        const scale = Math.min(1, maxDim / Math.max(sw, sh, 1));
        const dw = Math.max(1, Math.round(sw * scale));
        const dh = Math.max(1, Math.round(sh * scale));
        if (canvas.width !== dw || canvas.height !== dh) {
            canvas.width = dw;
            canvas.height = dh;
        }
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
        const imgData = ctx.getImageData(0, 0, dw, dh);
        const code = decodeQr(imgData.data, dw, dh, { inversionAttempts: 'attemptBoth' });
        return code?.data || null;
    }

    onQrImageSelected(event: Event): void {
        const input = event.target as HTMLInputElement;
        const file = input?.files?.[0];
        if (input) input.value = '';
        if (!file) return;

        const reader = new FileReader();
        reader.onload = () => {
            const img = new Image();
            img.onload = () => {
                try {
                    const canvas = document.createElement('canvas');
                    // Thử quét toàn ảnh độ nét cao trước, sau đó cắt giữa vuông để tăng khả năng bắt QR dày
                    let decoded = this._decodeQrFromRegion(img, 0, 0, img.width, img.height, 1400, canvas);
                    if (!decoded) {
                        const side = Math.min(img.width, img.height);
                        const sx = Math.round((img.width - side) / 2);
                        const sy = Math.round((img.height - side) / 2);
                        decoded = this._decodeQrFromRegion(img, sx, sy, side, side, 1024, canvas);
                    }
                    if (!decoded) {
                        this._toastr.error('Không tìm thấy mã QR hợp lệ trong ảnh. Hãy chụp gần và thẳng hơn.');
                        return;
                    }
                    this._handleDecodedQr(decoded);
                } catch (err: any) {
                    this._toastr.error(err?.message || 'Lỗi khi giải mã ảnh QR.');
                }
            };
            img.onerror = () => this._toastr.error('Không đọc được ảnh mã QR.');
            img.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
    }

    private _scanQrLoop(): void {
        if (!this.isQrScannerOpen) return;
        const now = performance.now();
        if (now - this._lastQrScanAt >= 120) {
            this._lastQrScanAt = now;
            const video = this.qrVideoRef?.nativeElement;
            const canvas = this.qrCanvasRef?.nativeElement;
            if (video && canvas && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
                try {
                    const vw = video.videoWidth;
                    const vh = video.videoHeight;
                    const side = Math.min(vw, vh);
                    const useCenterCrop = this._qrScanTick % 2 === 0;
                    this._qrScanTick += 1;
                    const decoded = useCenterCrop
                        ? this._decodeQrFromRegion(
                              video,
                              Math.round((vw - side) / 2),
                              Math.round((vh - side) / 2),
                              side,
                              side,
                              960,
                              canvas,
                          )
                        : this._decodeQrFromRegion(video, 0, 0, vw, vh, 1280, canvas);
                    if (decoded) {
                        this._handleDecodedQr(decoded);
                        return;
                    }
                } catch (err: any) {
                    this.qrCameraError = err?.message || 'Lỗi khi đọc mã QR từ camera.';
                    this.qrStatusText = '';
                    this._cd.markForCheck();
                    return;
                }
            }
        }
        this._qrRafId = requestAnimationFrame(() => this._scanQrLoop());
    }

    private _handleDecodedQr(rawData: string): void {
        const parsedOk = this.tryParsePairingInput(rawData);
        if (!parsedOk) {
            this.clientToken = String(rawData || '').trim();
        }
        this.stopQrScanner();
        if (this.clientUrl && this.clientToken) {
            this.connectToDesktop();
        } else {
            this._toastr.info('Đã đọc mã QR. Hãy nhập thêm địa chỉ HTTPS hoặc Tailscale nếu thiếu.');
            this._cd.markForCheck();
        }
    }

    disconnectDesktop(): void {
        clearRemoteBridgeConfig();
        this._toastr.success('Đã ngắt kết nối Desktop Bridge. Đang tải lại...');
        setTimeout(() => window.location.reload(), 400);
    }
}

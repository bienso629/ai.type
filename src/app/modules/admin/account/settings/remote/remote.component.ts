import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { Subject, takeUntil } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import {
    RemoteBridgeStatus,
    clearRemoteBridgeConfig,
    isNativeElectronEnv,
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
    status: RemoteBridgeStatus = { mode: 'standalone', url: '' };

    // Desktop server state
    serverInfo: any = null;
    tailscaleUrl: string = '';
    pairingJson: string = '';
    customToken: string = '';
    showDesktopToken: boolean = false;
    isBusy: boolean = false;

    // Mobile/Tablet client state
    clientUrl: string = '';
    clientToken: string = '';
    showClientToken: boolean = false;
    showTailscaleInput: boolean = false;

    private _unsubscribeAll: Subject<void> = new Subject<void>();

    constructor(
        private _cd: ChangeDetectorRef,
        private _toastr: ToastrService,
    ) {}

    ngOnInit(): void {
        this.isDesktopElectron = isNativeElectronEnv();

        remoteBridgeStatus$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((st) => {
                this.status = st;
                this._cd.markForCheck();
            });

        if (this.isDesktopElectron) {
            this.loadDesktopInfo();
        } else {
            const saved = loadRemoteBridgeConfig();
            if (saved) {
                this.clientUrl = saved.url;
                this.clientToken = saved.token;
            }
        }
    }

    ngOnDestroy(): void {
        this._unsubscribeAll.next();
        this._unsubscribeAll.complete();
    }

    async loadDesktopInfo(): Promise<void> {
        const api = (window as any).electronAPI;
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
        const api = (window as any).electronAPI;
        if (!api?.setRemoteBridgeEnabled) return;
        this.isBusy = true;
        this._cd.markForCheck();
        try {
            const info = await api.setRemoteBridgeEnabled({ enabled });
            this._applyServerInfo(info);
            this._toastr.success(enabled ? 'Đã bật Desktop Bridge (Tailscale).' : 'Đã tắt Desktop Bridge.');
        } catch (err: any) {
            this._toastr.error(err?.message || 'Cập nhật trạng thái thất bại.');
        } finally {
            this.isBusy = false;
            this._cd.markForCheck();
        }
    }

    async rotateToken(): Promise<void> {
        const api = (window as any).electronAPI;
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
        const api = (window as any).electronAPI;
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

    private _applyServerInfo(info: any): void {
        this.serverInfo = info;
        this.customToken = String(info?.token || '');
        const candidateList: string[] = [
            info?.url,
            info?.preferredUrl,
            ...(Array.isArray(info?.urls) ? info.urls : []),
        ].filter(Boolean);
        this.tailscaleUrl = candidateList.find((u) => isTailscaleUrl(u)) || '';
        this.pairingJson = this.serverInfo?.token && this.tailscaleUrl
            ? JSON.stringify({
                  url: this.tailscaleUrl,
                  token: this.serverInfo.token,
                  hostname: this.serverInfo.hostname,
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
            this._toastr.error('Chưa có địa chỉ Desktop. Quét/dán chuỗi từ mã QR hoặc nhập địa chỉ Tailscale.');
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
            this._toastr.error(err?.message || 'Không kết nối được tới Desktop qua Tailscale.');
        } finally {
            this.isBusy = false;
            this._cd.markForCheck();
        }
    }

    disconnectDesktop(): void {
        clearRemoteBridgeConfig();
        this._toastr.success('Đã ngắt kết nối Desktop Bridge. Đang tải lại...');
        setTimeout(() => window.location.reload(), 400);
    }
}

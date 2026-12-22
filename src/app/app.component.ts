import {
    Component,
    OnDestroy,
    OnInit,
    signal,
    AfterViewInit,
    ChangeDetectorRef,
    NgZone,
    ChangeDetectionStrategy,
} from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { NavigationEnd, Router } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { AppTitleService } from 'app/core/services/app-title.service';
import { FuseConfirmationService } from '@fuse/services/confirmation';
import { AuthUtils } from 'app/core/auth/auth.utils';
import { LicenseStateService } from 'app/core/auth/license-state.service';
import { DeviceUUID } from 'device-uuid';
import { UserService } from './core/user/user.service';
import { AuthService } from './core/auth/auth.service';
import { ForumService } from './_services/forum';
import { Subject, takeUntil, take, filter, timeout, firstValueFrom } from 'rxjs';
import { User } from './core/user/user.types';
import { MatDialog } from '@angular/material/dialog';
import { MultiAccountService } from './_services/multi-account.service';
import { UserSettingsService, getSettings } from './_services/user-settings.service';
import { ToastrService } from 'ngx-toastr';
import { LicenseKeyService } from 'app/_services/licensekey';

import { FontService } from './_services/font.service';
import { GenaiService } from './genai.service';
import {
    ShopeeOffersService,
    ShopeeOfferSyncState,
} from './_services/shopee-offers.service';
import {
    LazadaOffersService,
    LazadaOfferSyncState,
} from './_services/lazada-offers.service';
import {
    AppUpdateService,
    AppUpdateState,
} from './_services/app-update.service';
import { ElectronToolsDispatcherService } from './_services/electron-tools-dispatcher.service';
import {
    POLICY_CONSENT_VERSION,
    getConsentDeviceLabel,
    hasAcceptedPolicies,
    isAuthRoute,
    isPolicyRoute,
    recordPolicyAcceptance,
} from './core/auth/policy-consent.util';

@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrls: ['./app.component.scss'],
    providers: [LicenseKeyService],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class AppComponent implements OnInit, OnDestroy, AfterViewInit {
    user: User;
    uuid = new DeviceUUID().get();

    checkActiveInfo = false;
    dialogRef: any;

    // Biến để lưu ID của timer giúp dọn dẹp sau này
    private intervalId: any;
    private _groupCheckIntervalId: any;
    private _isCheckingPurchasedGroup = false;
    private _isForcingGroupLogout = false;
    private _hasShownLicenseLockToast = false;
    private _lastGroupCheckedUserKey = '';
    private readonly _purchasedGroupCheckIntervalMs = 1000 * 20;
    private readonly _licenseCheckIntervalMs = 1000 * 30;
    private readonly _onWindowFocusOrOnline = () => {
        this._verifyPurchasedGroupMembership(false, 3000);
        this._enforceLicenseAccess(true);
    };
    private readonly _onVisibilityChange = () => {
        if (typeof document !== 'undefined' && !document.hidden) {
            this._verifyPurchasedGroupMembership(false, 3000);
            this._enforceLicenseAccess(true);
        }
    };

    private _onToggleGemini: ((e: any) => void) | null = null;
    private _onSendToGoogleFlow: ((e: any) => void) | null = null;
    private _onOpenColabGpuBridge: ((e: any) => void) | null = null;
    private _onStartRecording: ((e: any) => void) | null = null;

    // 5 phút kiểm tra một lần
    private readonly ONE_HOUR_MS = 1000 * 60 * 5;
    private _unsubscribeAll: Subject<any> = new Subject<any>();

    // ===== UI Gemini Popup State =====
    isWebviewVisible = false;
    isWebviewMinimized = false;
    isWebviewMaximized = false;
    popupTitle = 'Gemini';
    popupFavicon =
        'https://www.google.com/s2/favicons?domain=gemini.google.com&sz=64';
    popupHomeUrl = 'https://gemini.google.com/app?hl=vi';
    activeWebviewUrl = '';
    isWebviewMobileMode = false;
    private _savedDesktopPopupWidth = 860;
    shopeeSyncState: ShopeeOfferSyncState = {
        isSyncing: false,
        currentPage: 0,
        totalPages: 0,
        pagesSynced: 0,
        collectedCount: 0,
        savedServerCount: 0,
        savedLocalCount: 0,
        totalInDb: 0,
        statusText: '',
        lastFinishedMessage: '',
        error: '',
    };
    lazadaSyncState: LazadaOfferSyncState = {
        isSyncing: false,
        stopping: false,
        currentPage: 0,
        totalPages: 0,
        pagesSynced: 0,
        collectedCount: 0,
        savedLocalCount: 0,
        totalInDb: 0,
        statusText: '',
        lastFinishedMessage: '',
        error: '',
    };
    appUpdateState: AppUpdateState | null = null;
    isUpdateModalVisible = false;
    isPolicyConsentModalVisible = false;
    policyConsentChecked = false;
    isSavingPolicyConsent = false;
    policyConsentError = '';
    private readonly _onWebviewUrlChanged = (e: any) => {
        const nextUrl = e?.detail?.url;
        if (typeof nextUrl === 'string' && nextUrl) {
            this.ngZone.run(() => {
                this.activeWebviewUrl = nextUrl;
                this.cdr.detectChanges();
            });
        }
    };

    private _syncPolicyConsentGate(url?: string): void {
        const currentUrl = String(url ?? this.router.url ?? '');
        const hasActiveUser = !!(this.user && (this.user.email || this.user.id || this.user.name));
        if (!hasActiveUser || isAuthRoute(currentUrl) || isPolicyRoute(currentUrl)) {
            if (this.isPolicyConsentModalVisible) {
                this.isPolicyConsentModalVisible = false;
                this.cdr.detectChanges();
            }
            return;
        }

        let accepted = hasAcceptedPolicies(this.user);
        if (!accepted) {
            try {
                const stored = this.multiAccountService.getItem('policy_consent');
                if (stored?.accepted === true && stored?.version === POLICY_CONSENT_VERSION) {
                    recordPolicyAcceptance(this.user);
                    accepted = true;
                }
            } catch (_) {}
        }

        const shouldShow = !accepted;
        if (this.isPolicyConsentModalVisible !== shouldShow) {
            this.isPolicyConsentModalVisible = shouldShow;
            if (shouldShow) {
                this.policyConsentChecked = false;
            }
            this.cdr.detectChanges();
        }
    }

    onPolicyConsentCheckboxChange(event: Event): void {
        const input = event?.target as HTMLInputElement | null;
        this.policyConsentChecked = !!input?.checked;
        this.policyConsentError = '';
        this.cdr.detectChanges();
    }

    async confirmPolicyConsent(): Promise<void> {
        if (!this.policyConsentChecked || this.isSavingPolicyConsent) return;
        this.isSavingPolicyConsent = true;
        this.policyConsentError = '';
        this.cdr.detectChanges();

        try {
            const appVersion =
                this.appUpdateState?.currentVersion ||
                this.appUpdateService?.currentState?.currentVersion ||
                '';
            const res = await firstValueFrom(
                this._forumService
                    .recordPolicyConsent({
                        uid: this.user?.id,
                        username: this.user?.name,
                        email: this.user?.email,
                        policyVersion: POLICY_CONSENT_VERSION,
                        appVersion,
                        source: 'active_session_modal',
                        deviceUuid: this.uuid,
                        deviceLabel: getConsentDeviceLabel(),
                        server: 'vn.s3',
                    })
                    .pipe(take(1), timeout(15000)),
            );

            if (!res?.success || !res?.data?.recordedOnServer) {
                this.policyConsentError =
                    res?.message ||
                    'Không thể lưu xác nhận đồng ý chính sách lên máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.';
                return;
            }

            const entry = recordPolicyAcceptance(this.user, {
                consentLogId: res.data.consentLogId,
                recordedOnServer: true,
                acceptedAt: res.data.acceptedAt,
            });
            try {
                this.multiAccountService.setItem('policy_consent', entry);
            } catch (_) {}
            this.isPolicyConsentModalVisible = false;
            this.policyConsentChecked = false;
            this.policyConsentError = '';
        } catch (err: any) {
            this.policyConsentError =
                err?.message ||
                'Không thể kết nối máy chủ để lưu xác nhận chính sách. Vui lòng thử lại.';
        } finally {
            this.isSavingPolicyConsent = false;
            this.cdr.detectChanges();
        }
    }

    openPolicyFromConsentModal(path: string): void {
        this.isPolicyConsentModalVisible = false;
        this.cdr.detectChanges();
        this.router.navigate([path]);
    }

    declinePolicyConsent(): void {
        this.isPolicyConsentModalVisible = false;
        this.policyConsentChecked = false;
        this.cdr.detectChanges();
        this.router.navigate(['/sign-out']);
    }

    // Toggle webview: ẩn/hiện nhanh (mở cho cả tài khoản Miễn phí và Pro)
    toggleWebview() {
        this.isWebviewVisible = !this.isWebviewVisible;
        if (this.isWebviewVisible) {
            this.isWebviewMinimized = false;
        }
    }

    private applyMinimizedWebviewStyles(popupEl: HTMLElement) {
        const targetWidth = this.isShopeeAffiliateTool || this.isLazadaAffiliateTool
            ? 700
            : this.isGoogleTool
              ? 520
              : 480;
        const maxSafeWidth =
            typeof window !== 'undefined' && window.innerWidth > 0
                ? Math.max(320, window.innerWidth - 40)
                : targetWidth;
        const minWidth = Math.min(targetWidth, maxSafeWidth);
        popupEl.style.transform = 'none';
        popupEl.style.height = '40px';
        popupEl.style.minHeight = '40px';
        popupEl.style.width = `${minWidth}px`;
        popupEl.style.top = 'calc(100vh - 54px)';
        popupEl.style.left = `calc(100vw - ${minWidth + 20}px)`;
    }

    // Thu nhỏ / Khôi phục khung Popup WebTools xuống góc dưới bên phải màn hình
    toggleMinimizeWebview() {
        this.isWebviewMinimized = !this.isWebviewMinimized;
        const popupEl = document.querySelector('.gemini-popup') as HTMLElement;
        if (!popupEl) return;

        if (this.isWebviewMinimized) {
            this.applyMinimizedWebviewStyles(popupEl);
        } else if (this.isWebviewMaximized) {
            this.applyMaximizedWebviewStyles(popupEl, true);
        } else {
            this.applyMaximizedWebviewStyles(popupEl, false);
        }
    }

    // Phóng to toàn màn hình / Khôi phục kích thước chuẩn 600px bên phải của khung Popup WebTools
    toggleMaximizeWebview() {
        this.isWebviewMinimized = false;
        this.isWebviewMaximized = !this.isWebviewMaximized;
        const popupEl = document.querySelector('.gemini-popup') as HTMLElement;
        if (!popupEl) return;
        this.applyMaximizedWebviewStyles(popupEl, this.isWebviewMaximized);
    }

    private applyMaximizedWebviewStyles(
        popupEl: HTMLElement,
        maximized: boolean,
    ) {
        popupEl.style.transform = 'none';
        popupEl.style.minHeight = '400px';
        if (maximized) {
            popupEl.style.top = '12px';
            popupEl.style.left = '16px';
            popupEl.style.width = 'calc(100vw - 32px)';
            popupEl.style.height = 'calc(100vh - 24px)';
        } else {
            const w = this.isWebviewMobileMode
                ? 414
                : this._savedDesktopPopupWidth || 600;
            popupEl.style.top = '20px';
            popupEl.style.left = `calc(100vw - ${w + 20}px)`;
            popupEl.style.width = `${w}px`;
            popupEl.style.height = 'calc(100vh - 40px)';
        }
    }

    // Chuyển đổi chế độ Giả lập Điện thoại (Thu nhỏ khung cửa sổ Popup + Mobile UA + m.facebook.com) cho WebTools
    toggleWebviewMobileMode(forceMobile?: boolean) {
        this.isWebviewMobileMode =
            forceMobile !== undefined ? forceMobile : !this.isWebviewMobileMode;
        const popupEl = document.querySelector('.gemini-popup') as HTMLElement;
        const webview = this.getActiveWebview();

        const mobileUA =
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
        const desktopUA =
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

        if (this.isWebviewMobileMode) {
            if (popupEl) {
                if (popupEl.offsetWidth > 430) {
                    this._savedDesktopPopupWidth = popupEl.offsetWidth;
                }
                popupEl.style.width = '414px';
            }
            if (webview) {
                webview.style.width = '100%';
                webview.style.maxWidth = '100%';
                webview.style.margin = '0';
                webview.style.borderLeft = 'none';
                webview.style.borderRight = 'none';
            }
        } else {
            if (popupEl) {
                popupEl.style.width = `${this._savedDesktopPopupWidth || 860}px`;
            }
            if (webview) {
                webview.style.width = '100%';
                webview.style.maxWidth = '100%';
                webview.style.margin = '0';
                webview.style.borderLeft = 'none';
                webview.style.borderRight = 'none';
            }
        }

        if (!webview) return;

        let currentUrl = '';
        try {
            currentUrl =
                typeof webview.getURL === 'function'
                    ? webview.getURL()
                    : webview.getAttribute('src') || this.popupHomeUrl || '';
        } catch (_) {
            currentUrl = webview.getAttribute('src') || this.popupHomeUrl || '';
        }

        if (this.isWebviewMobileMode) {
            try {
                if (typeof webview.setUserAgent === 'function') {
                    webview.setUserAgent(mobileUA);
                }
            } catch (_) {}

            let targetUrl = currentUrl;
            if (/^https?:\/\/(www\.|web\.)?facebook\.com/i.test(targetUrl)) {
                targetUrl = targetUrl.replace(
                    /^https?:\/\/(www\.|web\.)?facebook\.com/i,
                    'https://m.facebook.com',
                );
            }
            if (targetUrl && typeof webview.loadURL === 'function') {
                webview.loadURL(targetUrl, { userAgent: mobileUA });
            } else if (typeof webview.reload === 'function') {
                webview.reload();
            }
        } else {
            try {
                if (typeof webview.setUserAgent === 'function') {
                    webview.setUserAgent(desktopUA);
                }
            } catch (_) {}

            let targetUrl = currentUrl;
            if (/^https?:\/\/m\.facebook\.com/i.test(targetUrl)) {
                targetUrl = targetUrl.replace(
                    /^https?:\/\/m\.facebook\.com/i,
                    'https://www.facebook.com',
                );
            }
            if (targetUrl && typeof webview.loadURL === 'function') {
                webview.loadURL(targetUrl, { userAgent: desktopUA });
            } else if (typeof webview.reload === 'function') {
                webview.reload();
            }
        }
    }

    // Lấy thẻ webview đang được hiển thị trong container
    private getActiveWebview(): any {
        const container = document.getElementById('webview-container-div');
        if (!container) return null;
        const webviews = Array.from(container.querySelectorAll('webview')) as any[];
        if (webviews.length === 0) return null;
        const visibleWv = webviews.find(
            (wv) => wv.style.display !== 'none' && wv.offsetParent !== null,
        );
        return visibleWv || webviews.find((wv) => wv.style.display !== 'none') || webviews[webviews.length - 1];
    }

    // Nút quay lại trang trước trong webview
    webviewGoBack() {
        const webview = this.getActiveWebview();
        if (webview) {
            try {
                if (typeof webview.canGoBack === 'function' && webview.canGoBack()) {
                    webview.goBack();
                    return;
                }
            } catch (err) {}
            if (typeof webview.executeJavaScript === 'function') {
                webview.executeJavaScript('window.history.back();');
            }
        }
    }

    // Mở lại trang chủ của webview hiện tại hoặc tải lại trang
    webviewGoHome() {
        const webview = this.getActiveWebview();
        if (webview) {
            const homeUrl = this.popupHomeUrl || webview.getAttribute('src');
            if (homeUrl && typeof webview.loadURL === 'function') {
                webview.loadURL(homeUrl);
            } else if (typeof webview.reload === 'function') {
                webview.reload();
            }
        }
    }

    // Mở trang WebTool hiện tại trong khung Google Chrome App Mode (hỗ trợ DRM Widevine VMP như Netflix/Spotify và vượt chặn bảo mật)
    async openInChromeApp() {
        const webview = this.getActiveWebview();
        let currentUrl = this.popupHomeUrl || '';
        if (webview) {
            try {
                currentUrl =
                    typeof webview.getURL === 'function'
                        ? webview.getURL()
                        : webview.getAttribute('src') || this.popupHomeUrl || '';
            } catch (_) {
                currentUrl = webview.getAttribute('src') || this.popupHomeUrl || '';
            }
        }

        const popupEl = document.querySelector('.gemini-popup') as HTMLElement;
        let bounds: {
            offsetLeft?: number;
            offsetTop?: number;
            width?: number;
            height?: number;
        } | null = null;
        if (popupEl) {
            const rect = popupEl.getBoundingClientRect();
            if (rect.width >= 300 && rect.height >= 350) {
                bounds = {
                    offsetLeft: Math.round(rect.left),
                    offsetTop: Math.round(rect.top),
                    width: Math.round(rect.width),
                    height: Math.round(rect.height),
                };
            }
        }

        // Ẩn ngay khung <webview> nội bộ để cửa sổ Chrome App thế chỗ đúng tại vị trí Popup đó
        this.isWebviewVisible = false;
        this.cdr.detectChanges();

        const electron = (window as any).electron || (window as any).electronAPI;
        if (electron?.launchChromeAppTool) {
            await electron.launchChromeAppTool({
                url: currentUrl,
                bounds,
            });
            return;
        }
        if ((window as any).electron?.invoke) {
            await (window as any).electron.invoke('launch-chrome-app-tool', {
                url: currentUrl,
                bounds,
            });
            return;
        }
        window.open(currentUrl, '_blank');
    }

    // Kiểm tra xem công cụ hiện tại có phải công cụ thuộc hệ sinh thái Google hay không
    get isGoogleTool(): boolean {
        const url = (this.popupHomeUrl || '').toLowerCase();
        const title = (this.popupTitle || '').toLowerCase();
        return (
            url.includes('google.com') ||
            url.includes('gemini') ||
            url.includes('colab') ||
            title.includes('google') ||
            title.includes('gemini') ||
            title.includes('colab')
        );
    }

    // Kiểm tra xem tài khoản có quyền Affiliate và Web Tools đang mở trang Shopee Affiliate hay không
    get isShopeeAffiliateTool(): boolean {
        const activeUser = this.user || this._userService.user;
        if (!this._userService.canAccessAffiliate(activeUser)) {
            return false;
        }
        const url = (this.activeWebviewUrl || this.popupHomeUrl || '').toLowerCase();
        const title = (this.popupTitle || '').toLowerCase();
        return (
            url.includes('affiliate.shopee.') ||
            url.includes('shopee.vn/offer') ||
            title.includes('shopee affiliate') ||
            title.includes('product_offer')
        );
    }

    // Bắt đầu hoặc dừng đồng bộ sản phẩm Shopee Offer vào database collection của tài khoản
    toggleSyncShopeeOffers(mode: 'multi_category' | 'current_view' = 'multi_category'): void {
        const activeUser = this.user || this._userService.user;
        if (!this._userService.canAccessAffiliate(activeUser)) {
            this.toastr.warning('Chỉ tài khoản thuộc nhóm "nhóm-làm-affiliate" mới được phép sử dụng tính năng Affiliate.');
            return;
        }
        if (this.shopeeSyncState.isSyncing) {
            this._shopeeOffersService.stopSync(!!this.shopeeSyncState.stopping);
            return;
        }
        const webview = this.getActiveWebview();
        if (!webview) {
            this.toastr.warning('Vui lòng mở trang Shopee Affiliate trong Web Tools trước.');
            return;
        }
        this._shopeeOffersService.syncAllFromWebview(webview, { mode, keepExisting: true });
    }

    resumeSyncShopeeOffers(): void {
        this.toggleSyncShopeeOffers('multi_category');
    }

    // Dừng ngay tiến trình đồng bộ đang lag/treo và khởi động lại từ trang 1
    restartSyncShopeeOffers(): void {
        const activeUser = this.user || this._userService.user;
        if (!this._userService.canAccessAffiliate(activeUser)) {
            this.toastr.warning('Chỉ tài khoản thuộc nhóm "nhóm-làm-affiliate" mới được phép sử dụng tính năng Affiliate.');
            return;
        }
        const webview = this.getActiveWebview();
        if (!webview) {
            this._shopeeOffersService.forceStopSync('', true);
            this.toastr.warning('Vui lòng mở trang Shopee Affiliate trong Web Tools trước.');
            return;
        }
        this._shopeeOffersService.restartSyncFromWebview(webview, true);
    }

    dismissShopeeSyncStatus(): void {
        this._shopeeOffersService.dismissStatusMessage();
    }

    // Kiểm tra Web Tools đang mở trang Lazada Affiliate hay không
    get isLazadaAffiliateTool(): boolean {
        const activeUser = this.user || this._userService.user;
        if (!this._userService.canAccessAffiliate(activeUser)) {
            return false;
        }
        const url = (this.activeWebviewUrl || this.popupHomeUrl || '').toLowerCase();
        const title = (this.popupTitle || '').toLowerCase();
        return (
            url.includes('adsense.lazada.') ||
            url.includes('affiliate.lazada.') ||
            title.includes('lazada affiliate')
        );
    }

    toggleSyncLazadaOffers(): void {
        const activeUser = this.user || this._userService.user;
        if (!this._userService.canAccessAffiliate(activeUser)) {
            this.toastr.warning('Chỉ tài khoản thuộc nhóm "nhóm-làm-affiliate" mới được phép sử dụng tính năng Affiliate.');
            return;
        }
        if (this.lazadaSyncState.isSyncing) {
            this._lazadaOffersService.stopSync(!!this.lazadaSyncState.stopping);
            return;
        }
        const webview = this.getActiveWebview();
        if (!webview) {
            this.toastr.warning('Vui lòng mở trang Lazada Affiliate trong Web Tools trước.');
            return;
        }
        this._lazadaOffersService.syncAllFromWebview(webview);
    }

    restartSyncLazadaOffers(): void {
        const activeUser = this.user || this._userService.user;
        if (!this._userService.canAccessAffiliate(activeUser)) {
            this.toastr.warning('Chỉ tài khoản thuộc nhóm "nhóm-làm-affiliate" mới được phép sử dụng tính năng Affiliate.');
            return;
        }
        const webview = this.getActiveWebview();
        if (!webview) {
            this._lazadaOffersService.forceStopSync('', true);
            this.toastr.warning('Vui lòng mở trang Lazada Affiliate trong Web Tools trước.');
            return;
        }
        this._lazadaOffersService.restartSyncFromWebview(webview);
    }

    dismissLazadaSyncStatus(): void {
        this._lazadaOffersService.dismissStatusMessage();
    }

    openShopeeOffersInSettings(): void {
        const activeUser = this.user || this._userService.user;
        if (!this._userService.canAccessAffiliate(activeUser)) {
            this.toastr.warning('Chỉ tài khoản thuộc nhóm "nhóm-làm-affiliate" mới được phép truy cập Affiliate.');
            return;
        }
        this.isWebviewMinimized = true;
        const popupEl = document.querySelector('.gemini-popup') as HTMLElement;
        if (popupEl) {
            this.applyMinimizedWebviewStyles(popupEl);
        }
        this.router.navigate(['/settings'], {
            queryParams: { tab: 'affiliate' },
        });
    }

    // Mở trang đăng nhập Google bằng Chrome thật (Stealth Login)
    async openLoginBrowser() {
        const electron = (window as any).electron;
        if (electron?.googleStealthLogin) {
            const webview = this.getActiveWebview();
            const currentUrl =
                webview && typeof webview.getURL === 'function'
                    ? webview.getURL()
                    : this.popupHomeUrl || '';
            const loginTarget =
                currentUrl &&
                currentUrl.includes('google.com') &&
                !currentUrl.includes('accounts.google.com')
                    ? `https://accounts.google.com/ServiceLogin?hl=vi&continue=${encodeURIComponent(currentUrl)}`
                    : 'https://accounts.google.com/ServiceLogin?hl=vi&continue=https%3A%2F%2Fmyaccount.google.com%2F';

            await electron.googleStealthLogin(loginTarget);
            const container = document.getElementById('webview-container-div');
            if (container) {
                container.querySelectorAll('webview').forEach((wv: any) => {
                    try {
                        if (wv.reloadIgnoringCache) {
                            wv.reloadIgnoringCache();
                        } else if (wv.reload) {
                            wv.reload();
                        }
                    } catch (e) {}
                });
            }
            return;
        }

        const webview = this.getActiveWebview();
        if (webview && typeof webview.executeJavaScript === 'function') {
            webview.executeJavaScript(`
                (function() {
                    const iframe = document.createElement('iframe');
                    iframe.style.display = 'none';
                    iframe.src = 'https://accounts.google.com/ServiceLogin?trigger-stealth-login=true';
                    document.body.appendChild(iframe);
                    setTimeout(() => {
                        try { document.body.removeChild(iframe); } catch(e){}
                    }, 5000);
                })();
            `).catch(() => {
                if (typeof webview.loadURL === 'function') {
                    const curUrl = webview.getURL ? webview.getURL() : (this.popupHomeUrl || 'https://accounts.google.com/ServiceLogin');
                    webview.loadURL(`https://accounts.google.com/ServiceLogin?trigger-stealth-login=true&continue=${encodeURIComponent(curUrl)}`);
                }
            });
        }
    }

    // ===============================

    private _promptUpgradeForProFeature(featureLabel: string): void {
        this.ngZone.run(() => {
            this.toastr.warning(
                `${featureLabel} là tính năng dành cho tài khoản Pro. Vui lòng thanh toán nâng cấp lên Pro để mở khóa.`,
                'Nâng cấp tài khoản Pro',
                { timeOut: 5000 },
            );
            this.router.navigate(['/settings'], {
                queryParams: { tab: 'active' },
            });
        });
    }

    private _enforceLicenseAccess(showNotice: boolean = false, targetUrl?: string): boolean {
        if (!this._authService.authenticated || !this._userService.user) {
            return true;
        }

        const evaluation = this._licenseStateService.refresh();
        if (evaluation.valid) {
            this._hasShownLicenseLockToast = false;
            return true;
        }

        const currentUrl = targetUrl || this.router.url || '';
        // Chỉ chặn khi người dùng đang đứng trên một route thuộc gói Pro; các tính năng Miễn phí vẫn hoạt động bình thường
        if (!this._licenseStateService.isProRoute(currentUrl)) {
            if (showNotice && evaluation.reason === 'expired' && !this._hasShownLicenseLockToast) {
                this._hasShownLicenseLockToast = true;
                this.ngZone.run(() => {
                    this.toastr.info(
                        'Bản quyền Pro đã hết hạn. Tài khoản đã tự động chuyển về chế độ Miễn phí — bạn vẫn có thể sử dụng các tính năng cơ bản hoặc gia hạn để dùng lại tính năng Pro.',
                        'Chuyển sang chế độ Miễn phí',
                        { timeOut: 6000 },
                    );
                });
            }
            return true;
        }

        this.ngZone.run(() => {
            if (showNotice && !this._hasShownLicenseLockToast) {
                this._hasShownLicenseLockToast = true;
                const msg =
                    evaluation.reason === 'expired'
                        ? 'Bản quyền Pro đã hết hạn. Vui lòng gia hạn để tiếp tục sử dụng các tính năng Pro.'
                        : 'Tính năng này dành cho tài khoản Pro. Vui lòng thanh toán nâng cấp tài khoản lên Pro.';
                this.toastr.warning(msg, 'Yêu cầu tài khoản Pro', {
                    timeOut: 6000,
                });
            }
            this.router.navigate(['/settings'], {
                queryParams: { tab: 'active' },
                replaceUrl: true,
            });
        });
        return false;
    }

    updateTime(): void {
        this.multiAccountService.isReady.then(() => {
            const activeInfo = this.multiAccountService.getItem('active_info');
            if ((window as any).electron) {
                (window as any).electron
                    .invoke('register-license', activeInfo || null)
                    .catch(() => {});
            }
            this._enforceLicenseAccess(false);
            if (activeInfo && activeInfo != 'null' && activeInfo != 'undefined') {
                this.syncActiveInfo(activeInfo);
            }
        });
    }

    private isSyncingLicense: boolean = false;
    private lastSyncUser: string = '';
    private lastSyncTime: number = 0;

    private syncActiveInfo(activeInfoStr: string): void {
        if (this.isSyncingLicense) return;

        let activeInfoObj: any = null;
        try {
            activeInfoObj = AuthUtils._getActiveInfo(activeInfoStr);
        } catch (_) {
            activeInfoObj = null;
        }
        if (
            !activeInfoObj ||
            !activeInfoObj.user ||
            !activeInfoObj.user.licenseKey
        )
            return;
        if (!this.user || !this.user.name) return;

        const now = Date.now();
        // Tránh gọi trùng lặp API activate liên tục cho cùng 1 user trong vòng 10 giây
        if (
            this.lastSyncUser === this.user.name &&
            now - this.lastSyncTime < 10000
        ) {
            return;
        }

        this.isSyncingLicense = true;
        this.lastSyncUser = this.user.name;
        this.lastSyncTime = now;

        const du = new DeviceUUID().parse();
        const syncUsername = activeInfoObj.user.username || activeInfoObj.user.info?.customerName || this.user.name;
        const syncEmail = activeInfoObj.user.email || activeInfoObj.user.info?.email || this.user.email;

        this._licenseKeyService
            .activate({
                username: syncUsername,
                email: syncEmail,
                machine: {
                    uuid: this.uuid,
                    du: du,
                },
                licensekey: activeInfoObj.user.licenseKey,
            })
            .pipe(take(1))
            .subscribe({
                next: async (result) => {
                    this.isSyncingLicense = false;
                    if (result && result.success && result.data) {
                        const rawDoc = result.data;
                        const rawAppId = String(rawDoc.appId || '').toLowerCase();
                        const rawPlan = String(rawDoc.plan || rawDoc.type || '').toLowerCase();
                        const rawCustName = String(rawDoc.info?.customerName || '').toLowerCase();
                        const rawInfoEmail = String(rawDoc.info?.email || '').trim().toLowerCase();
                        const isExplicitlyFree =
                            rawAppId.includes('free') ||
                            rawPlan.includes('free') ||
                            rawCustName.includes('miễn phí') ||
                            rawCustName.includes('free') ||
                            rawInfoEmail === '0' ||
                            rawInfoEmail === 'null';

                        // Giữ lại info.email/customerName hợp lệ nếu bản ghi trả phí cũ trên PouchDB thiếu trường info.email
                        const fallbackEmail =
                            activeInfoObj.user.info?.email ||
                            activeInfoObj.user.email ||
                            this.user?.email ||
                            '';
                        const syncedDoc =
                            !isExplicitlyFree && (!rawInfoEmail || !rawInfoEmail.includes('@')) && fallbackEmail && fallbackEmail.includes('@')
                                ? {
                                      ...rawDoc,
                                      username: rawDoc.username || syncUsername,
                                      email: rawDoc.email || fallbackEmail,
                                      info: {
                                          ...(rawDoc.info || {}),
                                          customerName:
                                              rawDoc.info?.customerName ||
                                              activeInfoObj.user.info?.customerName ||
                                              syncUsername,
                                          email: fallbackEmail,
                                      },
                                  }
                                : rawDoc;

                        const newActiveInfo = AuthUtils._generateActiveInfo(
                            syncedDoc,
                            this.uuid,
                        );
                        if (newActiveInfo) {
                            await this.multiAccountService.setItem(
                                'active_info',
                                newActiveInfo,
                            );
                            try {
                                // Không ghi vào key global để tránh lây chéo license giữa các tài khoản
                                localStorage.removeItem('active_info');
                                localStorage.removeItem('ai_type_backup_active_info');
                            } catch (e) {}
                            if ((window as any).electron) {
                                await (window as any).electron
                                    .invoke('register-license', newActiveInfo)
                                    .catch(() => {});
                            }
                            this._licenseStateService.refresh();
                            this._enforceLicenseAccess(true);
                        }
                    } else if (result && result.success === false && result.status === 403) {
                        // Máy chủ xác nhận mã bản quyền đã bị thu hồi hoặc không hợp lệ
                        await this.multiAccountService.removeItem('active_info');
                        try {
                            localStorage.removeItem('active_info');
                            localStorage.removeItem('ai_type_backup_active_info');
                        } catch (e) {}
                        if ((window as any).electron) {
                            await (window as any).electron
                                .invoke('register-license', null)
                                .catch(() => {});
                        }
                        this._licenseStateService.refresh();
                        this._enforceLicenseAccess(true);
                    }
                },
                error: (err) => {
                    this.isSyncingLicense = false;
                },
            });
    }

    /**
     * Constructor
     */
    constructor(
        private _userService: UserService,
        private _authService: AuthService,
        private _forumService: ForumService,
        private _fuseConfirmationService: FuseConfirmationService,
        public dialog: MatDialog,
        private router: Router,
        private multiAccountService: MultiAccountService,
        private cdr: ChangeDetectorRef,
        private toastr: ToastrService,
        private ngZone: NgZone,
        private _translocoService: TranslocoService,
        private _licenseKeyService: LicenseKeyService,
        private _fontService: FontService,
        private _titleService: Title,
        private _genaiService: GenaiService,
        private _userSettingsService: UserSettingsService,
        private _shopeeOffersService: ShopeeOffersService,
        private _lazadaOffersService: LazadaOffersService,
        private _licenseStateService: LicenseStateService,
        public appUpdateService: AppUpdateService,
        private _electronTools: ElectronToolsDispatcherService,
    ) {
        // Khôi phục tài khoản đang Active và chờ DB nạp xong trước khi đọc settings
        // [Fix 2026-11-10] loadActiveAccount là async (nạp IndexedDB mất vài trăm ms).
        // Nếu đọc settings ngay lập tức, RAM còn rỗng => ghi nhầm settings mặc định rỗng
        // đè mất session thật (nguyên nhân settings bị xóa mỗi lần mở app).
        // isReady đã tự gọi loadActiveAccount() trong constructor của service;
        // chỉ cần chờ promise này xong thì RAM chắc chắn đã có session thật.
        this.multiAccountService.isReady.then(() => {
            // [Refactor 2026-11-11] Settings chi luu/doc tren server: doc ban sao cache RAM
            // cua du lieu server, khong tao/ghi settings mac dinh vao local nua.
            const settings: any = getSettings();
            if (settings && settings.language) {
                this._translocoService.setActiveLang(settings.language);
            }
        });

        // Khi settings moi duoc tai/luu tu server (resolver, luu cau hinh...) => dong bo ngon ngu
        this._userSettingsService.settings$.subscribe((s: any) => {
            if (s && s.language) {
                this._translocoService.setActiveLang(s.language);
            }
        });

        // We use native DOM events in ngAfterViewInit instead of ResizeObserver to prevent lag
    }

    ngOnInit() {
        // Lắng nghe sự kiện chuyển trang để cập nhật tiêu đề chuẩn cho Window & kiểm tra quyền nhóm "nhóm-đã-mua-ai-type"
        this.router.events
            .pipe(
                filter((event) => event instanceof NavigationEnd),
                takeUntil(this._unsubscribeAll),
            )
            .subscribe((event: any) => {
                const targetUrl = event.urlAfterRedirects || event.url || '';
                if (this._titleService instanceof AppTitleService) {
                    this._titleService.handleRouteChange(targetUrl);
                }
                if (
                    !targetUrl.startsWith('/sign-in') &&
                    !targetUrl.startsWith('/sign-out') &&
                    !targetUrl.startsWith('/sign-up')
                ) {
                    this._verifyPurchasedGroupMembership(false, 5000);
                    this._enforceLicenseAccess(false, targetUrl);
                }
                this._syncPolicyConsentGate(targetUrl);
            });

        // Khởi tạo font hệ thống
        this._fontService.initFontSystem();

        // Lắng nghe trạng thái tự động cập nhật từ Google Drive
        this.appUpdateService.state$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((state) => {
                this.appUpdateState = state;
                this.cdr.detectChanges();
            });
        this.appUpdateService.modalVisible$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((visible) => {
                this.isUpdateModalVisible = visible;
                this.cdr.detectChanges();
            });

        // Xoá CSS variable gây lỗi co rút các Dialog của Angular Material (luôn set 100vw)
        document.documentElement.style.setProperty(
            '--main-pane-width',
            '100vw',
        );

        // Kiểm tra định kỳ trạng thái hết hạn license (30 giây/lần, chỉ tính cục bộ không gây tải mạng)
        this.intervalId = setInterval(() => {
            this._enforceLicenseAccess(true);
        }, this._licenseCheckIntervalMs);

        // Chế độ Miễn phí được phép đăng nhập bình thường, không buộc đăng xuất khi không thuộc nhóm trả phí

        // Subscribe to user changes
        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;
                // Run updateTime after user is loaded so syncActiveInfo has user data
                this.updateTime();

                if (user && (user.email || user.id || user.name)) {
                    const uKey = String(user.email || user.id || user.name).trim().toLowerCase();
                    const curUrl = this.router.url || '';
                    const isAuthRoute =
                        curUrl.startsWith('/sign-in') ||
                        curUrl.startsWith('/sign-out') ||
                        curUrl.startsWith('/sign-up');
                    if (uKey !== this._lastGroupCheckedUserKey && !isAuthRoute) {
                        this._lastGroupCheckedUserKey = uKey;
                        this._isForcingGroupLogout = false;
                        this._verifyPurchasedGroupMembership(true);
                    }
                } else {
                    this._lastGroupCheckedUserKey = '';
                }
                this._syncPolicyConsentGate(this.router.url || '');
            });

        // Định kỳ 20 giây, khi chuyển tab/lấy lại focus hoặc có mạng trở lại: kiểm tra tài khoản còn trong "nhóm-đã-mua-ai-type" hay không
        this._groupCheckIntervalId = setInterval(() => {
            this._verifyPurchasedGroupMembership(true);
        }, this._purchasedGroupCheckIntervalMs);
        window.addEventListener('focus', this._onWindowFocusOrOnline);
        window.addEventListener('online', this._onWindowFocusOrOnline);
        window.addEventListener('webview-url-changed', this._onWebviewUrlChanged);
        document.addEventListener('visibilitychange', this._onVisibilityChange);

        this._shopeeOffersService.syncState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((st) => {
                this.ngZone.run(() => {
                    this.shopeeSyncState = st;
                    this.cdr.detectChanges();
                });
            });

        this._lazadaOffersService.syncState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((st) => {
                this.ngZone.run(() => {
                    this.lazadaSyncState = st;
                    this.cdr.detectChanges();
                });
            });

        // Lắng nghe sự kiện toggle webview từ main.js qua phím tắt
        if ((window as any).electron) {
            // Đăng ký license cho main.js kiểm tra sau khi IndexedDB nạp xong
            this.multiAccountService.isReady.then(() => {
                const activeInfo = this.multiAccountService.getItem('active_info');
                (window as any).electron
                    .invoke('register-license', activeInfo || null)
                    .catch(() => {});
            });

            // Lắng nghe lệnh force-renewal từ main.js
            (window as any).electron.onForceRenewal(() => {
                this._enforceLicenseAccess(true);
            });

            this._electronTools
                .onAction('toggle-gemini-webview', 'hide-gemini-webview')
                .pipe(takeUntil(this._unsubscribeAll))
                .subscribe((data: any) => {
                    if (data.action === 'toggle-gemini-webview') {
                        this.toggleWebview();
                        this.cdr.detectChanges();
                    } else if (data.action === 'hide-gemini-webview') {
                        this.isWebviewVisible = false;
                        this.cdr.detectChanges();
                    }
                });
        }

        // Lắng nghe sự kiện qua DOM event từ chuỗi button bên Layout
        this._onToggleGemini = (e: any) => {
            const ensurePopupInteractive = () => {
                const popupEl = document.querySelector('.gemini-popup') as HTMLElement | null;
                if (popupEl) {
                    const wasStaged =
                        popupEl.style.pointerEvents === 'none' ||
                        popupEl.style.getPropertyPriority('opacity') === 'important' ||
                        popupEl.style.getPropertyValue('opacity') === '0.001';
                    if (wasStaged) {
                        popupEl.style.removeProperty('opacity');
                        popupEl.style.removeProperty('pointer-events');
                        popupEl.style.setProperty('z-index', '99999');
                        popupEl.style.setProperty('position', 'absolute');
                        this.applyMaximizedWebviewStyles(popupEl, this.isWebviewMaximized);
                    }
                    if (popupEl.style.getPropertyPriority('display') === 'important') {
                        popupEl.style.removeProperty('display');
                    }
                }
                const containerEl = document.getElementById('webview-container-div');
                if (containerEl && containerEl.style.getPropertyPriority('display') === 'important') {
                    containerEl.style.removeProperty('display');
                }
            };
            if (e && e.detail && e.detail.forceClose) {
                this.isWebviewVisible = false;
                this.cdr.detectChanges();
                return;
            }
            if (e && e.detail && e.detail.forceOpen) {
                this.isWebviewVisible = true;
                ensurePopupInteractive();
                if (this.isWebviewMinimized) {
                    this.isWebviewMinimized = false;
                    const popupEl = document.querySelector('.gemini-popup') as HTMLElement;
                    if (popupEl) {
                        this.applyMaximizedWebviewStyles(popupEl, this.isWebviewMaximized);
                    }
                }
                if (e.detail.title) {
                    this.popupTitle = e.detail.title;
                }
                if (e.detail.url) {
                    this.popupHomeUrl = e.detail.url;
                    this.activeWebviewUrl = e.detail.url;
                    try {
                        const domain = new URL(e.detail.url).hostname;
                        this.popupFavicon = `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;
                    } catch (err) {
                        this.popupFavicon = './assets/images/logo/favicon.svg';
                    }
                }
            } else {
                this.toggleWebview();
                if (this.isWebviewVisible) {
                    ensurePopupInteractive();
                }
            }
            this.cdr.detectChanges();
        };
        window.addEventListener('toggle-gemini', this._onToggleGemini);

        // Gửi sang Google Flow
        this._onSendToGoogleFlow = (e: any) => {
            const prompt = e.detail?.prompt;
            if (prompt) {
                this.isWebviewVisible = true;
                this.cdr.detectChanges();

                const url = 'https://labs.google/fx/tools/flow';
                const container = document.getElementById('webview-container-div');
                let webview: any = document.querySelector(
                    '#webview-container-div webview',
                );
                let isNew = false;
                if (!webview && container) {
                    webview = this._createPopupWebview('flow.google.com', url);
                    container.appendChild(webview);
                    isNew = true;
                }
                if (webview) {
                    const currentUrl =
                        !isNew && typeof webview.getURL === 'function'
                            ? String(webview.getURL() || '')
                            : '';

                    const injectScript = () => {
                        const safePrompt = prompt
                            .replace(/\\/g, '\\\\')
                            .replace(/`/g, '\\`')
                            .replace(/\$/g, '\\$');
                        webview.executeJavaScript(`
                            setTimeout(() => {
                                // Google Flow đặt toàn bộ giao diện trong một Iframe bảo mật chéo nguồn (Cross-Origin),
                                // khiến việc dùng code can thiệp trực tiếp từ bên ngoài bị trình duyệt chặn hoàn toàn.
                                // Do đó, cách ổn định nhất là chép vào Clipboard để người dùng tự Paste.
                                
                                navigator.clipboard.writeText(\`${safePrompt}\`).then(() => {
                                    // Tạo một thông báo nổi (Toast) nhỏ góc màn hình
                                    const toast = document.createElement('div');
                                    toast.innerHTML = '✨ <b>Đã copy Prompt!</b><br>Bạn hãy nhấp vào ô "Bạn muốn tạo gì?" và bấm <b>Ctrl + V</b> nhé.';
                                    toast.style.cssText = 'position: fixed; bottom: 30px; right: 30px; background: #4f46e5; color: white; padding: 15px 20px; border-radius: 8px; font-family: sans-serif; box-shadow: 0 4px 12px rgba(0,0,0,0.3); z-index: 999999; animation: slideIn 0.3s ease-out;';
                                    
                                    const style = document.createElement('style');
                                    style.innerHTML = '@keyframes slideIn { from { transform: translateY(100px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }';
                                    document.head.appendChild(style);
                                    document.body.appendChild(toast);
                                    
                                    setTimeout(() => {
                                        toast.style.opacity = '0';
                                        toast.style.transition = 'opacity 0.5s';
                                        setTimeout(() => toast.remove(), 500);
                                    }, 5000);
                                }).catch(e => console.log('Clipboard error: ', e));
                            }, 1000);
                        `);
                    };

                    if (isNew) {
                        webview.addEventListener(
                            'did-stop-loading',
                            function handler() {
                                webview.removeEventListener(
                                    'did-stop-loading',
                                    handler,
                                );
                                injectScript();
                            },
                        );
                    } else if (!currentUrl.includes('labs.google/fx/tools/flow')) {
                        webview.loadURL(url);
                        webview.addEventListener(
                            'did-stop-loading',
                            function handler() {
                                webview.removeEventListener(
                                    'did-stop-loading',
                                    handler,
                                );
                                injectScript();
                            },
                        );
                    } else {
                        injectScript();
                    }
                }
            }
        };
        window.addEventListener('send-to-google-flow', this._onSendToGoogleFlow);

        // Lắng nghe sự kiện mở & tự động chạy Colab GPU Bridge
        this._onOpenColabGpuBridge = (e: any) => {
            if (!this._userService.canAccessPlugins(this.user || this._userService.user)) {
                this.isWebviewVisible = false;
                this.cdr.detectChanges();
                this.toastr.warning(
                    'Chỉ tài khoản thuộc nhóm "nhóm-sử-dụng-plugins" mới được phép sử dụng Colab GPU.',
                    'Colab GPU',
                );
                return;
            }
            this.isWebviewVisible = true;
            this.popupTitle = 'Google Colab GPU';
            this.popupFavicon =
                'https://colab.research.google.com/img/colab_favicon_256px.png';
            this.cdr.detectChanges();

            const targetUrl =
                'https://colab.research.google.com/#create=true';
            const container = document.getElementById('webview-container-div');
            let webview: any =
                document.querySelector('#webview-container-div webview') ||
                document.querySelector('webview');
            let isNewColabWebview = false;
            if (!webview && container) {
                webview = this._createPopupWebview('colab-gpu', targetUrl);
                container.appendChild(webview);
                isNewColabWebview = true;
            }
            if (webview) {

                const pyCode = `# === AI.TYPE GPU BRIDGE & OMNIVOICE RUNNER ===
import os, sys, time, subprocess, json, base64, threading, io, traceback, re, shutil
print("⏳ [ai.type] Đang chuẩn bị môi trường GPU & OmniVoice...")

os.system("wget -q -nc https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb && dpkg -i cloudflared-linux-amd64.deb > /dev/null 2>&1")
os.system("pip install -q fastapi uvicorn pydantic requests soundfile torchaudio sentence-transformers faiss-gpu pypdf pdfplumber > /dev/null 2>&1")
os.system("pip install -q omnivoice > /dev/null 2>&1 || pip install -q git+https://github.com/k2-fsa/OmniVoice.git > /dev/null 2>&1")

import torch
import soundfile as sf
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel
from typing import Dict, Any, Optional
import uvicorn, requests

VOICES_DIR = "/content/voices"
OUTPUT_DIR = "/content/tts_output"
os.makedirs(VOICES_DIR, exist_ok=True)
os.makedirs(OUTPUT_DIR, exist_ok=True)

omnivoice_model = None
device = "cuda:0" if torch.cuda.is_available() else "cpu"
dtype = torch.float16 if torch.cuda.is_available() else torch.float32

try:
    from omnivoice import OmniVoice
    omnivoice_model = OmniVoice.from_pretrained("k2-fsa/OmniVoice", device_map=device, dtype=dtype)
    print(f"✅ OmniVoice đã sẵn sàng trên GPU: {device}")
except Exception as e:
    print(f"⚠️ Sẽ nạp OmniVoice khi có yêu cầu đầu tiên: {e}")

app = FastAPI(title="ai.type Colab Bridge", version="1.2.3")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

class ToolCallRequest(BaseModel):
    name: str
    arguments: Dict[str, Any] = {}

class AudioAsyncRequest(BaseModel):
    text: str
    voice: Optional[str] = "yenai"
    ref_audio_name: Optional[str] = "yenai.wav"
    ref_text: Optional[str] = ""
    speed: Optional[float] = 1.0
    num_step: Optional[int] = 16
    ref_audio_base64: Optional[str] = None

tasks_db = {}

@app.get("/")
@app.get("/status")
def server_status():
    gpu_info = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
    vram_free = round(torch.cuda.mem_get_info()[0] / (1024**3), 2) if torch.cuda.is_available() else 0
    return {
        "status": "online",
        "gpu": f"{gpu_info} ({vram_free}GB VRAM Free)",
        "version": "1.2.3",
        "omnivoice_loaded": omnivoice_model is not None,
        "available_voices": [f for f in os.listdir(VOICES_DIR) if f.endswith(('.wav', '.mp3'))]
    }

@app.get("/status/{task_id}")
def get_task_status(task_id: str):
    if task_id not in tasks_db:
        return {"status": "error", "message": "Task không tồn tại"}
    return tasks_db[task_id]

@app.get("/download/{filename}")
def download_file(filename: str):
    file_path = os.path.join(OUTPUT_DIR, filename)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File không tồn tại")
    return FileResponse(file_path, media_type="audio/wav", filename=filename)

@app.post("/cancel_task/{task_id}")
def cancel_task(task_id: str):
    if task_id in tasks_db:
        tasks_db[task_id]["status"] = "cancelled"
    return {"success": True}

def run_omnivoice_task(task_id: str, req: AudioAsyncRequest):
    global omnivoice_model
    try:
        tasks_db[task_id] = {"status": "processing", "progress": 20}
        if omnivoice_model is None:
            from omnivoice import OmniVoice
            omnivoice_model = OmniVoice.from_pretrained("k2-fsa/OmniVoice", device_map=device, dtype=dtype)

        ref_audio_path = None
        if req.ref_audio_base64:
            ref_audio_path = os.path.join(VOICES_DIR, f"{task_id}_ref.wav")
            with open(ref_audio_path, "wb") as f:
                f.write(base64.b64decode(req.ref_audio_base64))
        else:
            target_name = req.ref_audio_name or "yenai.wav"
            candidates = [
                os.path.join(VOICES_DIR, target_name),
                os.path.join(VOICES_DIR, target_name.lower()),
                os.path.join(VOICES_DIR, f"{target_name}.wav"),
                os.path.join(VOICES_DIR, "yenai.wav"),
                os.path.join(VOICES_DIR, "mpsg.wav")
            ]
            for c in candidates:
                if os.path.exists(c):
                    ref_audio_path = c
                    break

        if tasks_db.get(task_id, {}).get("status") == "cancelled":
            return

        gen_kwargs = {"text": req.text}
        if ref_audio_path and os.path.exists(ref_audio_path):
            gen_kwargs["ref_audio"] = ref_audio_path
            ref_text_to_use = req.ref_text.strip() if req.ref_text else ""
            if not ref_text_to_use:
                default_texts = {
                    "yenai": "Đêm giao thừa, cả nhà không ai lo cắm mặt vào điện thoại, chúng tôi ngồi bên nhau, kể chuyện, cười đùa, chờ đợi tiếng pháo nổ giòn giã ngoài ngõ.",
                    "mpsg": "Rachel đã ly dị, đã mất việc, đã chìm trong rượu và cay đắng, chẳng còn nơi nào để đến và đi."
                }
                for k, v in default_texts.items():
                    if k in os.path.basename(ref_audio_path).lower():
                        ref_text_to_use = v
                        break
            if ref_text_to_use:
                gen_kwargs["ref_text"] = ref_text_to_use

        tasks_db[task_id]["progress"] = 50
        audio_list = omnivoice_model.generate(**gen_kwargs)

        out_filename = f"{task_id}.wav"
        out_filepath = os.path.join(OUTPUT_DIR, out_filename)
        sf.write(out_filepath, audio_list[0], 24000)

        tasks_db[task_id] = {
            "status": "done",
            "download_url": f"/download/{out_filename}",
            "task_id": task_id
        }
    except Exception as e:
        traceback.print_exc()
        tasks_db[task_id] = {"status": "error", "message": str(e)}

@app.post("/generate_audio_async")
def generate_audio_async(req: AudioAsyncRequest):
    task_id = f"task_{int(time.time()*1000)}_{os.urandom(3).hex()}"
    tasks_db[task_id] = {"status": "pending", "progress": 0}
    threading.Thread(target=run_omnivoice_task, args=(task_id, req), daemon=True).start()
    return {"task_id": task_id, "status": "started"}

@app.post("/restart_runtime")
def restart_runtime():
    try:
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
            import gc
            gc.collect()
            torch.cuda.empty_cache()
        return {"status": "success", "message": "Runtime restarted (VRAM cache cleared)"}
    except Exception as e:
        return {"status": "error", "message": str(e)}

@app.post("/call_tool")
def handle_call_tool(req: ToolCallRequest):
    tool, args = req.name, req.arguments
    if tool == "omnivoice_tts":
        text = args.get("text", "")
        voice_name = args.get("voice", "yenai")
        ref_audio_b64 = args.get("ref_audio_base64", None)
        req_obj = AudioAsyncRequest(text=text, ref_audio_name=f"{voice_name}.wav", ref_audio_base64=ref_audio_b64)
        task_id = f"tool_{int(time.time()*1000)}_{os.urandom(3).hex()}"
        run_omnivoice_task(task_id, req_obj)
        result = tasks_db.get(task_id, {})
        if result.get("status") == "done":
            wav_path = os.path.join(OUTPUT_DIR, f"{task_id}.wav")
            with open(wav_path, "rb") as f:
                wav_b64 = base64.b64encode(f.read()).decode("ascii")
            return {"status": "success", "audio_base64": wav_b64, "download_url": result.get("download_url")}
        return {"status": "error", "error": result.get("message", "Xử lý thất bại")}
    elif tool == "execute_code":
        code, lang = args.get("code", ""), args.get("language", "python")
        if lang in ["bash", "shell"]:
            res = subprocess.run(code, shell=True, capture_output=True, text=True, timeout=120)
            return {"stdout": res.stdout, "stderr": res.stderr, "returncode": res.returncode}
        else:
            old_stdout = sys.stdout
            sys.stdout = io.StringIO()
            try:
                exec(code, globals())
                output = sys.stdout.getvalue()
            finally:
                sys.stdout = old_stdout
            return {"stdout": output, "status": "success"}
    elif tool in ["mineru_parse_pdf", "build_faiss_from_pdf"]:
        pdf_b64, filename = args.get("pdf_base64", ""), args.get("filename", "document.pdf")
        try:
            pdf_bytes = base64.b64decode(pdf_b64)
            temp_path = f"/tmp/{filename}"
            with open(temp_path, "wb") as f: f.write(pdf_bytes)
            import pypdf
            reader = pypdf.PdfReader(temp_path)
            extracted = "".join([f"\\n--- [Trang {i+1}] ---\\n" + (p.extract_text() or "") for i, p in enumerate(reader.pages)])
            return {"status": "success", "filename": filename, "total_pages": len(reader.pages), "text": extracted}
        except Exception as e:
            return {"error": str(e), "traceback": traceback.format_exc()}
    elif tool == "restart_runtime":
        if torch.cuda.is_available(): torch.cuda.empty_cache()
        return {"status": "success"}
    return {"error": f"Unknown tool {tool}"}

def run_server():
    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="warning")
threading.Thread(target=run_server, daemon=True).start()

cmd = "cloudflared tunnel --url http://127.0.0.1:8000"
proc = subprocess.Popen(cmd.split(), stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
tunnel_url = ""
start = time.time()
while time.time() - start < 30:
    line = proc.stderr.readline()
    if "trycloudflare.com" in line:
        m = re.search(r"https://[a-zA-Z0-9-]+\\.trycloudflare\\.com", line)
        if m:
            tunnel_url = m.group(0)
            break
    time.sleep(0.5)

if tunnel_url:
    print(f"🎉 [ai.type] Tunnel URL: {tunnel_url}")
    gpu = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
    try:
        requests.post("http://127.0.0.1:7868/register_tunnel", json={"url": tunnel_url, "gpu": gpu}, timeout=5)
        print("✅ [ai.type] ĐÃ TỰ ĐỘNG BẮT TAY KẾT NỐI VỚI APP AI.TYPE THÀNH CÔNG!")
    except Exception as e:
        print("⚠️ Chưa gửi được tới local daemon:", e)
`;
                // Sao chép code vào clipboard máy chủ trước
                try {
                    navigator.clipboard.writeText(pyCode);
                } catch (e) {}

                const safePyCode = pyCode
                    .replace(/\\/g, '\\\\')
                    .replace(/`/g, '\\`')
                    .replace(/\$/g, '\\$');

                const injectColabScript = () => {
                    webview.executeJavaScript(`
                        (() => {
                            const code = \`${safePyCode}\`;
                            
                            const notify = (msg, isSuccess = false) => {
                                let el = document.getElementById('aitype-colab-toast');
                                if (!el) {
                                    el = document.createElement('div');
                                    el.id = 'aitype-colab-toast';
                                    el.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);background:#0f172a;color:#38bdf8;padding:12px 24px;border-radius:12px;font-family:sans-serif;font-size:14px;font-weight:600;box-shadow:0 8px 30px rgba(0,0,0,0.6);border:1.5px solid #38bdf8;z-index:9999999;transition:all 0.3s ease;text-align:center;';
                                    document.body.appendChild(el);
                                }
                                el.style.borderColor = isSuccess ? '#10b981' : '#38bdf8';
                                el.style.color = isSuccess ? '#34d399' : '#38bdf8';
                                el.innerHTML = msg;
                            };

                            notify('🚀 [ai.type] Đang kết nối với Colab & nạp mã GPU Bridge...');

                            let attempts = 0;
                            const interval = setInterval(() => {
                                attempts++;
                                let injected = false;

                                // Cách 1: Monaco Models
                                try {
                                    if (window.monaco && window.monaco.editor) {
                                        const models = window.monaco.editor.getModels();
                                        if (models && models.length > 0) {
                                            models[0].setValue(code);
                                            injected = true;
                                        }
                                    }
                                } catch(e) {}

                                // Cách 2: Textarea / Colab Editor DOM
                                if (!injected) {
                                    const textarea = document.querySelector('textarea.inputarea') || 
                                                     document.querySelector('colab-editor textarea') ||
                                                     document.querySelector('.cell.code textarea');
                                    if (textarea) {
                                        textarea.focus();
                                        document.execCommand('selectAll', false, null);
                                        document.execCommand('insertText', false, code);
                                        injected = true;
                                    }
                                }

                                if (injected) {
                                    clearInterval(interval);
                                    notify('⏳ Đang tự động bấm nút Chạy (Run)...');

                                    setTimeout(() => {
                                        let clicked = false;
                                        
                                        // Thử click nút Play của Cell
                                        const runComponent = document.querySelector('colab-run-button');
                                        if (runComponent) {
                                            const innerBtn = runComponent.shadowRoot ? runComponent.shadowRoot.querySelector('button') : null;
                                            if (innerBtn) {
                                                innerBtn.click();
                                                clicked = true;
                                            } else {
                                                runComponent.click();
                                                clicked = true;
                                            }
                                        }

                                        // Thử click menu Runtime -> Run All
                                        if (!clicked) {
                                            const runtimeMenu = document.querySelector('#runtime-menu-button');
                                            if (runtimeMenu) {
                                                runtimeMenu.click();
                                                setTimeout(() => {
                                                    const runAllMenuItem = document.querySelector('div[command="runall"]') || document.querySelector('colab-menu-item[command="runall"]');
                                                    if (runAllMenuItem) runAllMenuItem.click();
                                                }, 200);
                                                clicked = true;
                                            }
                                        }

                                        // Fallback Ctrl + Enter
                                        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', ctrlKey: true, bubbles: true }));

                                        notify('✅ [ai.type] Đã kích hoạt chạy GPU Bridge! Đang kết nối về App...', true);
                                        setTimeout(() => {
                                            const el = document.getElementById('aitype-colab-toast');
                                            if (el) el.style.opacity = '0';
                                        }, 8000);
                                    }, 1000);
                                    return;
                                }

                                if (attempts > 35) {
                                    clearInterval(interval);
                                    notify('ℹ️ [ai.type] Mã đã được Copy! Bạn chỉ cần bấm <b>Ctrl + V</b> và bấm <b>Play (▶)</b> nhé.');
                                }
                            }, 800);
                        })();
                    `);
                };

                if (!isNewColabWebview && typeof webview.loadURL === 'function') {
                    webview.loadURL(targetUrl);
                }
                webview.addEventListener(
                    'did-stop-loading',
                    function handler() {
                        webview.removeEventListener(
                            'did-stop-loading',
                            handler,
                        );
                        setTimeout(() => injectColabScript(), 2000);
                    },
                );
            }
        };
        window.addEventListener('open-colab-gpu-bridge', this._onOpenColabGpuBridge);

        // Lắng nghe sự kiện thu âm hệ thống (cho phép dùng ở chế độ Miễn phí cùng AI Writer)
        this._onStartRecording = (e: any) => {
            this.startRecordingSystemAudio();
        };
        window.addEventListener('start-recording', this._onStartRecording);
    }

    isRecordingSystemAudio: boolean = false;
    mediaRecorder: any = null;

    setRecordingState(state: boolean) {
        this.isRecordingSystemAudio = state;
        window.dispatchEvent(
            new CustomEvent('recording-state-changed', { detail: state }),
        );
    }

    showMessage(
        title: string,
        message: string,
        iconName: string = 'feather:info',
        color: string = 'primary',
    ) {
        if (this.dialogRef) this._fuseConfirmationService.close();

        this.dialogRef = this._fuseConfirmationService.open({
            title: title,
            message: message,
            icon: {
                show: true,
                name: iconName,
                color: color as any,
            },
            actions: {
                confirm: {
                    show: true,
                    label: 'Đóng',
                    color: 'primary',
                },
                cancel: {
                    show: false,
                    label: '',
                },
            },
            dismissible: true,
        });
    }

    async startRecordingSystemAudio() {
        // Tự động chuyển sang màn hình AI Writer
        this.router.navigate(['/ai-writer']);

        if (this.isRecordingSystemAudio && this.mediaRecorder) {
            this.mediaRecorder.stop();
            this.setRecordingState(false);
            return;
        }

        try {
            const isElectron = !!(window as any).electron?.invoke;

            let stream: MediaStream;

            if (isElectron) {
                // Khởi tạo file ghi âm mới trên backend Desktop
                await (window as any).electron.invoke('init-system-audio');

                // Lấy danh sách các màn hình/cửa sổ đang mở
                const sources = await (window as any).electron.invoke(
                    'desktop-capturer-get-sources',
                    { types: ['window', 'screen'] },
                );

                const mainScreen = sources.find((s: any) =>
                    s.id.startsWith('screen:'),
                );

                if (!mainScreen) {
                    console.error('Không tìm thấy màn hình.');
                    return;
                }

                stream = await navigator.mediaDevices.getUserMedia({
                    audio: {
                        mandatory: {
                            chromeMediaSource: 'desktop',
                            chromeMediaSourceId: mainScreen.id,
                        },
                    } as any,
                    video: {
                        mandatory: {
                            chromeMediaSource: 'desktop',
                            chromeMediaSourceId: mainScreen.id,
                        },
                    } as any,
                });
            } else {
                // Môi trường iPad / Mobile / Web browser: Yêu cầu quyền Microphone chuẩn
                stream = await navigator.mediaDevices.getUserMedia({
                    audio: true,
                    video: false,
                });
            }

            // Lọc bỏ hình ảnh nếu có, chỉ giữ lại kênh âm thanh
            const audioTrack = stream.getAudioTracks()[0];
            const audioStream = new MediaStream([audioTrack]);

            // Xác định mimeType phù hợp nhất của thiết bị
            let options: MediaRecorderOptions = {};
            if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
                options = { mimeType: 'audio/webm;codecs=opus' };
            } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
                options = { mimeType: 'audio/mp4' };
            } else if (MediaRecorder.isTypeSupported('audio/aac')) {
                options = { mimeType: 'audio/aac' };
            }

            this.mediaRecorder = new MediaRecorder(audioStream, options);
            const audioChunks: Blob[] = [];

            this.mediaRecorder.ondataavailable = (e: any) => {
                if (e.data && e.data.size > 0) {
                    audioChunks.push(e.data);
                }
            };

            this.mediaRecorder.onstop = async () => {
                this.toastr.info(
                    'Hệ thống đang dịch âm thanh thành văn bản...',
                    'Đang xử lý',
                );

                try {
                    const actualMime = options.mimeType || 'audio/webm';
                    const audioBlob = new Blob(audioChunks, { type: actualMime });

                    if (isElectron) {
                        const arrayBuffer = await audioBlob.arrayBuffer();
                        const uint8Array = new Uint8Array(arrayBuffer);
                        const savedAudioPath = await (
                            window as any
                        ).electron.invoke('save-system-audio', uint8Array);

                        const settings = getSettings();
                        const secretKeyStr = settings?.secretKey || '';
                        const secretKeys = secretKeyStr
                            ? secretKeyStr.split(';')
                            : [];
                        const geminiKey =
                            secretKeys.length > 1
                                ? secretKeys[1]
                                : secretKeys[0] || '';

                        if (geminiKey) {
                            const text = await (window as any).electron.invoke(
                                'transcribe-system-audio',
                                { apiKey: geminiKey, audioPath: savedAudioPath },
                            );
                            if (text) {
                                window.dispatchEvent(
                                    new CustomEvent('stt-transcribed', {
                                        detail: text,
                                    }),
                                );
                            }
                        } else {
                            this.toastr.warning(
                                'Chưa cấu hình API Key của Gemini trong Cài đặt',
                                'Lỗi cấu hình',
                            );
                        }
                    } else {
                        // iPad / Mobile / Web browser: Chuyển Blob thành base64 và gửi trực tiếp cho Gemini
                        const base64Audio = await new Promise<string>((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onloadend = () => {
                                const b64 = (reader.result as string).split(',')[1];
                                resolve(b64);
                            };
                            reader.onerror = reject;
                            reader.readAsDataURL(audioBlob);
                        });

                        const res: any = await this._genaiService.generateContent({
                            model: 'gemini-3.8-flash',
                            contents: [
                                {
                                    role: 'user',
                                    parts: [
                                        {
                                            inlineData: {
                                                mimeType: actualMime,
                                                data: base64Audio,
                                            },
                                        },
                                        {
                                            text: 'Hãy chép lại chính xác từng lời nói trong đoạn âm thanh này sang văn bản tiếng Việt. Chỉ trả về nội dung lời nói, không giải thích gì thêm.',
                                        },
                                    ],
                                },
                            ],
                        });

                        const transcribedText =
                            res?.text ||
                            res?.candidates?.[0]?.content?.parts?.[0]?.text ||
                            '';

                        if (transcribedText) {
                            window.dispatchEvent(
                                new CustomEvent('stt-transcribed', {
                                    detail: transcribedText.trim(),
                                }),
                            );
                        } else {
                            this.toastr.warning(
                                'Không nhận diện được giọng nói trong đoạn thu âm.',
                            );
                        }
                    }
                } catch (e) {
                    console.error('Lỗi xử lý file hoặc dịch STT:', e);
                    this.toastr.error(
                        'Có lỗi xảy ra khi dịch âm thanh.',
                        'Lỗi phân tích',
                    );
                }

                // Tắt luồng mic
                stream.getTracks().forEach((track: any) => track.stop());
            };

            // Bắt đầu ghi âm
            this.setRecordingState(true);
            this.mediaRecorder.start(1000);
            this.toastr.info(
                'Đang ghi âm qua Microphone. Bấm lại nút Micro để kết thúc và chép lời.',
                'Bắt đầu ghi âm',
            );
        } catch (err: any) {
            console.error('Lỗi thu âm:', err);
            this.setRecordingState(false);
            if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
                this.toastr.error(
                    'Quyền truy cập Microphone bị từ chối. Vui lòng cho phép quyền trong Cài đặt Safari/Thiết bị.',
                    'Quyền truy cập',
                );
            } else {
                this.toastr.error(
                    'Không thể khởi động ghi âm. Vui lòng kiểm tra quyền truy cập Microphone.',
                    'Lỗi hệ thống',
                );
            }
        }
    }

    private _createPopupWebview(toolId: string, initialUrl: string): any {
        const webview = document.createElement('webview');
        webview.setAttribute('data-tool-id', toolId);
        // Tách phân vùng riêng để không ảnh hưởng cookie của toàn app
        webview.setAttribute('partition', 'persist:gemini-webview');
        webview.setAttribute('src', initialUrl);
        webview.setAttribute('allowpopups', 'true');
        webview.setAttribute('plugins', 'true');
        webview.setAttribute(
            'webpreferences',
            'plugins=yes, autoplayPolicy=no-user-gesture-required',
        );
        webview.setAttribute(
            'allow',
            'encrypted-media; autoplay; fullscreen; picture-in-picture; clipboard-read; clipboard-write; microphone; camera; geolocation; midi',
        );
        // Không ghi đè thuộc tính useragent bằng navigator.userAgent của Electron
        // để webview kế thừa nguyên vẹn User-Agent của Chrome thật từ partition persist:gemini-webview

        webview.style.width = '100%';
        webview.style.height = '100%';
        webview.style.border = 'none';
        webview.style.display = 'flex';
        webview.style.flex = '1';
        webview.style.opacity = '0';
        webview.style.transition = 'opacity 0.2s ease-in-out';

        setTimeout(() => {
            webview.style.opacity = '1';
        }, 1000);

        webview.addEventListener('dom-ready', () => {
            const scrollbarCSS = `
                ::-webkit-scrollbar { width: 6px; height: 6px; }
                ::-webkit-scrollbar-track { background: transparent; }
                ::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.2); border-radius: 10px; }
                ::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.4); }
            `;
            try {
                (webview as any).insertCSS(scrollbarCSS);
            } catch (e) {
                console.warn('Không thể inject CSS vào webview:', e);
            }
            setTimeout(() => {
                webview.style.opacity = '1';
            }, 50);
        });

        return webview;
    }

    ngAfterViewInit() {
        // Không khởi tạo sẵn webview Gemini ngầm khi mở app (tránh chạy nền accounts.google.com và hiện thẻ rác "1").
        // Webview chỉ được tạo theo nhu cầu khi người dùng mở một Web Tool hoặc tính năng tương ứng.
        setTimeout(() => {
            const container = document.getElementById('webview-container-div');
            if (!container) return;

            const setAllWebviewsPointerEvents = (value: string) => {
                container.querySelectorAll('webview').forEach((wv: any) => {
                    wv.style.pointerEvents = value;
                });
            };

            const electronApi = (window as any).electron;
            if (electronApi?.onGoogleAuthSynced) {
                electronApi.onGoogleAuthSynced(() => {
                    container.querySelectorAll('webview').forEach((wv: any) => {
                        try {
                            if (wv.reloadIgnoringCache) {
                                wv.reloadIgnoringCache();
                            } else if (wv.reload) {
                                wv.reload();
                            }
                        } catch (e) {}
                    });
                });
            }

            // Xử lý chống lag mượt mà khi kéo viền (resize) hoặc kéo thanh tiêu đề (drag)
            const popupEl = document.querySelector(
                '.gemini-popup',
            ) as HTMLElement;
            if (popupEl) {
                popupEl.addEventListener('mousedown', () => {
                    setAllWebviewsPointerEvents('none');
                });

                const resizeHandle = document.querySelector(
                    '.gemini-resize-handle',
                ) as HTMLElement;
                if (resizeHandle) {
                    let isResizing = false;
                    let startX = 0;
                    let startY = 0;
                    let startWidth = 0;
                    let startHeight = 0;

                    resizeHandle.addEventListener(
                        'mousedown',
                        (e: MouseEvent) => {
                            isResizing = true;
                            startX = e.clientX;
                            startY = e.clientY;
                            startWidth = popupEl.offsetWidth;
                            startHeight = popupEl.offsetHeight;

                            setAllWebviewsPointerEvents('none');
                            document.body.style.cursor = 'nwse-resize';
                            document.body.style.userSelect = 'none';

                            e.preventDefault();
                            e.stopPropagation();
                        },
                    );

                    window.addEventListener(
                        'mousemove',
                        (e: MouseEvent) => {
                            if (!isResizing) return;

                            const newWidth = Math.max(
                                300,
                                startWidth + (e.clientX - startX),
                            );
                            const newHeight = Math.max(
                                400,
                                startHeight + (e.clientY - startY),
                            );

                            popupEl.style.width = newWidth + 'px';
                            popupEl.style.height = newHeight + 'px';
                        },
                    );

                    window.addEventListener('mouseup', () => {
                        if (isResizing) {
                            isResizing = false;
                            document.body.style.cursor = '';
                            document.body.style.userSelect = '';
                        }
                    });
                }
            }
            window.addEventListener('mouseup', () => {
                setAllWebviewsPointerEvents('auto');
            });
        }, 500);
    }

    private _verifyPurchasedGroupMembership(force = false, minCooldownMs = 10000): void {
        const activeUser = this._userService.user;
        if (!activeUser || (!activeUser.id && !activeUser.name && !activeUser.email)) {
            return;
        }
        if (this._isCheckingPurchasedGroup || this._isForcingGroupLogout) {
            return;
        }
        const currentUrl = this.router.url || '';
        if (
            currentUrl.startsWith('/sign-in') ||
            currentUrl.startsWith('/sign-out') ||
            currentUrl.startsWith('/sign-up')
        ) {
            return;
        }
        if (!force && this._userService.isGroupsSyncedRecently(activeUser, minCooldownMs)) {
            return;
        }

        const expectedUserId = String(activeUser.id ?? '');
        const expectedUserEmail = String(activeUser.email || '').trim().toLowerCase();
        const server = activeUser.server || 'vn.s3';
        this._isCheckingPurchasedGroup = true;

        this._forumService
            .getGroups(server)
            .pipe(take(1), timeout(25000), takeUntil(this._unsubscribeAll))
            .subscribe({
                next: (result) => {
                    this._isCheckingPurchasedGroup = false;
                    const currentUser = this._userService.user;
                    if (!currentUser) return;
                    if (
                        (expectedUserId && String(currentUser.id ?? '') !== expectedUserId) ||
                        (expectedUserEmail && String(currentUser.email || '').trim().toLowerCase() !== expectedUserEmail)
                    ) {
                        return;
                    }

                    if (
                        result &&
                        result.success &&
                        result.data &&
                        this._userService.hasPurchasedGroupDefinition(result.data.groups)
                    ) {
                        this._userService.markGroupsSynced(currentUser);
                        const purchasedGroup = result.data.groups.find((g: any) =>
                            this._userService.hasPurchasedGroupDefinition([g]),
                        );
                        if (purchasedGroup?.members) {
                            this.multiAccountService.setItem('members', purchasedGroup.members);
                        }

                        const freshGroups = this._userService.extractGroupsFromForumResponse(
                            currentUser,
                            result.data.groups,
                        );
                        const updatedUser: User = { ...currentUser, groups: freshGroups };

                        const prevKey = JSON.stringify([...(currentUser.groups || [])].sort());
                        const nextKey = JSON.stringify([...freshGroups].sort());
                        if (prevKey !== nextKey) {
                            const updatedToken = AuthUtils._generateJWTToken(updatedUser);
                            this._authService.accessToken = updatedToken;
                            this._userService.user = updatedUser;
                            this.multiAccountService.setItem('user', updatedUser);
                            if (updatedUser.email) {
                                this.multiAccountService.saveAccount(updatedUser.email, {
                                    user: updatedUser,
                                    profile: updatedUser,
                                    accessToken: updatedToken,
                                });
                            }
                        }
                    }
                },
                error: () => {
                    this._isCheckingPurchasedGroup = false;
                },
            });
    }

    private _forceLogoutMissingPurchasedGroup(userSnapshot?: User | null, reason?: string): void {
        if (this._isForcingGroupLogout) {
            return;
        }
        this._isForcingGroupLogout = true;
        this._lastGroupCheckedUserKey = '';

        const targetUser = userSnapshot || this._userService.user;
        const doSignOutAndRedirect = () => {
            try {
                this.multiAccountService.clearSessionLocalStorage();
                sessionStorage.clear();
            } catch (_) {}

            this._authService
                .signOut()
                .pipe(take(1))
                .subscribe({
                    next: () => {
                        this._finishForcedLogoutRedirect(reason);
                    },
                    error: () => {
                        this._finishForcedLogoutRedirect(reason);
                    },
                });
        };

        // Cập nhật cache nhóm mới nhất (không còn "nhóm-đã-mua-ai-type") vào danh sách tài khoản đã lưu trước khi xóa phiên active
        if (targetUser?.email) {
            const cleanUser = {
                ...targetUser,
                groups: (targetUser.groups || []).filter(
                    (g) => String(g || '').normalize('NFC').trim().toLowerCase() !== UserService.PURCHASED_GROUP_SLUG,
                ),
            };
            this.multiAccountService
                .saveAccount(targetUser.email, { user: cleanUser, profile: cleanUser, accessToken: null })
                .then(() => this.multiAccountService.forceSave())
                .then(() => doSignOutAndRedirect())
                .catch(() => doSignOutAndRedirect());
        } else {
            doSignOutAndRedirect();
        }
    }

    private _finishForcedLogoutRedirect(reason?: string): void {
        this.ngZone.run(() => {
            this.toastr.warning(
                reason ||
                    'Tài khoản của bạn không còn thuộc nhóm "nhóm-đã-mua-ai-type" nên đã tự động đăng xuất.',
                'Phiên đăng nhập kết thúc',
                { timeOut: 6000 },
            );
            this.router
                .navigate(['/sign-in'], {
                    queryParams: { reason: 'missing_purchased_group' },
                    replaceUrl: true,
                })
                .finally(() => {
                    setTimeout(() => {
                        this._isForcingGroupLogout = false;
                    }, 1200);
                });
        });
    }

    ngOnDestroy() {
        // 3. QUAN TRỌNG: Xóa timer khi component bị hủy để tránh rò rỉ bộ nhớ (memory leak)
        if (this.intervalId) {
            clearInterval(this.intervalId);
        }
        if (this._groupCheckIntervalId) {
            clearInterval(this._groupCheckIntervalId);
        }
        window.removeEventListener('focus', this._onWindowFocusOrOnline);
        window.removeEventListener('online', this._onWindowFocusOrOnline);
        window.removeEventListener('webview-url-changed', this._onWebviewUrlChanged);
        if (this._onToggleGemini) {
            window.removeEventListener('toggle-gemini', this._onToggleGemini);
        }
        if (this._onSendToGoogleFlow) {
            window.removeEventListener('send-to-google-flow', this._onSendToGoogleFlow);
        }
        if (this._onOpenColabGpuBridge) {
            window.removeEventListener('open-colab-gpu-bridge', this._onOpenColabGpuBridge);
        }
        if (this._onStartRecording) {
            window.removeEventListener('start-recording', this._onStartRecording);
        }
        document.removeEventListener('visibilitychange', this._onVisibilityChange);
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    error(message?: string) {
        // đóng trước khi mở
        if (this.dialogRef) this._fuseConfirmationService.close();

        this.dialogRef = this._fuseConfirmationService.open({
            title: 'Thông báo!',
            message: message
                ? message
                : 'Yêu cầu hiển thị của bạn không được tìm thấy vào lúc này.',
            icon: {
                show: true,
                name: 'feather:alert-triangle',
                color: 'error',
            },
            actions: {
                confirm: {
                    show: true,
                    label: 'Đóng',
                    color: 'warn',
                },
                cancel: {
                    show: false,
                    label: 'Đóng lại',
                },
            },
            dismissible: false,
        });

        // Subscribe to afterClosed from the dialog reference
        this.dialogRef.afterClosed().subscribe((_) => {
            this.router.navigate(['/settings'], {
                queryParams: { tab: 'active' },
            });
        });
    }
}

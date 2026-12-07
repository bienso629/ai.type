import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { AuthUtils, LicenseEvaluation } from 'app/core/auth/auth.utils';

@Injectable({
    providedIn: 'root',
})
export class LicenseStateService {
    private _cachedRawToken: string | null | undefined = undefined;
    private _cachedMismatch: any = undefined;
    private _cachedDecodedEval: LicenseEvaluation | null = null;
    private _licenseStateSubject: BehaviorSubject<LicenseEvaluation>;

    public readonly licenseState$: Observable<LicenseEvaluation>;

    constructor(private _multiAccountService: MultiAccountService) {
        const initial = this.evaluate();
        this._licenseStateSubject = new BehaviorSubject<LicenseEvaluation>(initial);
        this.licenseState$ = this._licenseStateSubject.asObservable();

        this._multiAccountService.activeAccount$.subscribe(() => {
            this.refresh();
        });

        if (this._multiAccountService.isReady) {
            this._multiAccountService.isReady.then(() => {
                this.refresh();
            });
        }
    }

    /**
     * Đánh giá trạng thái bản quyền hiện tại theo thời gian thực (luôn so sánh hạn dùng với nowMs)
     */
    public evaluate(nowMs: number = Date.now()): LicenseEvaluation {
        const tokenMismatch = this._multiAccountService.getItem('token_mismatch');
        const activeInfoStr = this._multiAccountService.getItem('active_info');

        // Tái sử dụng kết quả decode JWT nếu token chưa đổi, nhưng LUÔN so sánh lại thời điểm hết hạn với nowMs
        if (
            this._cachedDecodedEval &&
            this._cachedRawToken === activeInfoStr &&
            this._cachedMismatch === tokenMismatch
        ) {
            const base = this._cachedDecodedEval;
            if (base.reason === 'ok' || base.reason === 'expired' || base.reason === 'free') {
                const expTime = base.expirationDate ? base.expirationDate.getTime() : null;
                const isExpired = expTime === null || expTime <= nowMs;
                if (base.isFree) {
                    return { ...base, valid: false, reason: 'free', isExpired };
                }
                if (isExpired) {
                    return { ...base, valid: false, reason: 'expired', isExpired: true };
                }
                return { ...base, valid: true, reason: 'ok', isExpired: false };
            }
            return base;
        }

        const evaluated = AuthUtils.evaluateActiveInfo(activeInfoStr, {
            tokenMismatch,
            nowMs,
        });

        this._cachedRawToken = activeInfoStr;
        this._cachedMismatch = tokenMismatch;
        this._cachedDecodedEval = evaluated;

        return evaluated;
    }

    /**
     * Làm mới và phát sự kiện trạng thái bản quyền cho toàn bộ UI / Guard / Navigation
     */
    public refresh(nowMs: number = Date.now()): LicenseEvaluation {
        this._cachedRawToken = undefined;
        this._cachedMismatch = undefined;
        this._cachedDecodedEval = null;

        const nextState = this.evaluate(nowMs);
        const prevState = this._licenseStateSubject?.value;
        const changed =
            !prevState ||
            prevState.valid !== nextState.valid ||
            prevState.reason !== nextState.reason ||
            prevState.isExpired !== nextState.isExpired ||
            prevState.isFree !== nextState.isFree ||
            (prevState.expirationDate?.getTime() || 0) !== (nextState.expirationDate?.getTime() || 0);

        if (changed && this._licenseStateSubject) {
            this._licenseStateSubject.next(nextState);
        }

        return nextState;
    }

    public get currentState(): LicenseEvaluation {
        return this.evaluate();
    }

    public static readonly PRO_ROUTE_PREFIXES: readonly string[] = [
        '/voice2video',
        '/ai-text2speech',
        '/nodes',
        '/import',
        '/all-tube',
        '/profiles',
        '/woocommerce',
        '/customers',
        '/zalo',
        '/chatbot',
        '/ai-crawl',
        '/face2node',
        '/data',
        '/amxh',
        '/schedule',
        '/profile',
    ];

    public isLicenseValid(nowMs?: number): boolean {
        return this.evaluate(nowMs).valid;
    }

    /**
     * Tài khoản có đang ở gói Pro trả phí còn hạn sử dụng hay không
     */
    public isPro(nowMs?: number): boolean {
        return this.evaluate(nowMs).valid;
    }

    /**
     * Tài khoản có đang ở chế độ Miễn phí (chưa kích hoạt / miễn phí / đã hết hạn Pro) hay không
     */
    public isFreeMode(nowMs?: number): boolean {
        return !this.evaluate(nowMs).valid;
    }

    public isLicenseLocked(nowMs?: number): boolean {
        return !this.evaluate(nowMs).valid;
    }

    /**
     * Kiểm tra URL có thuộc nhóm route/tab chỉ dành cho tài khoản Pro hay không
     */
    public isProRoute(url: string | null | undefined): boolean {
        if (!url) {
            return false;
        }
        try {
            const normalized = url.startsWith('/') ? url : `/${url}`;
            const parsed = new URL(normalized, 'http://localhost');
            const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
            if (cleanPath === '/settings') {
                const tab = (parsed.searchParams.get('tab') || '').trim().toLowerCase();
                return tab === 'plugins' || tab === 'affiliate';
            }
            return LicenseStateService.PRO_ROUTE_PREFIXES.some(
                (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`),
            );
        } catch (_) {
            return false;
        }
    }

    /**
     * Kiểm tra URL có phải đúng màn hình Gia hạn (/settings?tab=active) hay không
     */
    public isRenewalRoute(url: string | null | undefined): boolean {
        if (!url) {
            return false;
        }
        try {
            const normalized = url.startsWith('/') ? url : `/${url}`;
            const parsed = new URL(normalized, 'http://localhost');
            const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
            const tab = (parsed.searchParams.get('tab') || '').trim().toLowerCase();
            return cleanPath === '/settings' && tab === 'active';
        } catch (_) {
            return false;
        }
    }

    /**
     * Kiểm tra URL có thuộc nhóm trang xác thực (đăng nhập / đăng xuất / quên mật khẩu) hay không
     */
    public isAuthRoute(url: string | null | undefined): boolean {
        if (!url) {
            return false;
        }
        try {
            const normalized = url.startsWith('/') ? url : `/${url}`;
            const parsed = new URL(normalized, 'http://localhost');
            const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
            return (
                cleanPath === '/sign-in' ||
                cleanPath === '/sign-out' ||
                cleanPath === '/sign-up' ||
                cleanPath === '/forgot-password' ||
                cleanPath === '/reset-password' ||
                cleanPath === '/confirmation-required' ||
                cleanPath === '/unlock-session'
            );
        } catch (_) {
            return false;
        }
    }

    /**
     * Khi đã đăng nhập nhưng chưa kích hoạt hoặc hết hạn bản quyền:
     * chỉ cho phép màn hình Gia hạn (/settings?tab=active) và đăng xuất (/sign-out).
     */
    public isAllowedWhenLocked(url: string | null | undefined): boolean {
        if (this.isRenewalRoute(url)) {
            return true;
        }
        if (!url) {
            return false;
        }
        try {
            const normalized = url.startsWith('/') ? url : `/${url}`;
            const parsed = new URL(normalized, 'http://localhost');
            const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
            return cleanPath === '/sign-out';
        } catch (_) {
            return false;
        }
    }
}

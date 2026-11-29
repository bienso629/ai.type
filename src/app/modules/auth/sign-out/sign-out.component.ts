import {
    Component,
    OnDestroy,
    OnInit,
    ViewEncapsulation,
    ChangeDetectionStrategy,
} from '@angular/core';
import { Router } from '@angular/router';
import { finalize, Subject, takeUntil, takeWhile, tap, timer } from 'rxjs';
import { AuthService } from 'app/core/auth/auth.service';
import { UserClientService } from 'app/_services/user';
import { User } from 'app/core/user/user.types';
import { UserService } from 'app/core/user/user.service';
import { MultiAccountService } from 'app/_services/multi-account.service';

@Component({
    selector: 'auth-sign-out',
    templateUrl: './sign-out.component.html',
    providers: [UserClientService],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class AuthSignOutComponent implements OnInit, OnDestroy {
    countdown: number = 5;
    countdownMapping: any = {
        '=1': '# second',
        other: '# seconds',
    };

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    /**
     * Constructor
     */
    constructor(
        private _authService: AuthService,
        private _userService: UserService,
        private _userClientService: UserClientService,
        private _router: Router,
        private _multiAccountService: MultiAccountService,
    ) {}

    // -----------------------------------------------------------------------------------------------------
    // @ Lifecycle hooks
    // -----------------------------------------------------------------------------------------------------

    /**
     * On init
     */
    ngOnInit(): void {
        // Xóa dữ liệu phiên dùng chung nhưng giữ lại bản sao lưu active_info cô lập theo từng tài khoản
        this._multiAccountService.clearSessionLocalStorage();

        // Sign out
        this._authService.signOut().subscribe(() => {
            try {
                this._multiAccountService.clearSessionLocalStorage();
                sessionStorage.clear();
            } catch (e) {}
        });

        // Redirect after the countdown
        timer(1000, 1000)
            .pipe(
                finalize(() => {
                    this._router.navigate(['/sign-in']);
                }),
                takeWhile(() => this.countdown > 0),
                takeUntil(this._unsubscribeAll),
                tap(() => this.countdown--),
            )
            .subscribe();

        return;
    }

    /**
     * On destroy
     */
    ngOnDestroy(): void {
        // Unsubscribe from all subscriptions
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }
}

import { Injectable } from '@angular/core';
import { HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from '@angular/common/http';
import { catchError, Observable, throwError } from 'rxjs';
import { AuthService } from 'app/core/auth/auth.service';
import { AuthUtils } from 'app/core/auth/auth.utils';

@Injectable()
export class AuthInterceptor implements HttpInterceptor {
    /**
     * Constructor
     */
    constructor(private _authService: AuthService) {
    }

    /**
     * Intercept
     *
     * @param req
     * @param next
     */
    intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
        // Clone the request object
        let newReq = req.clone();
        let url = req.url;

        // Request
        //
        // If the access token didn't expire, add the Authorization header.
        // We won't add the Authorization header if the access token expired.
        // This will force the server to return a "401 Unauthorized" response
        // for the protected API routes which our response interceptor will
        // catch and delete the access token from the local storage while logging
        // the user out from the app.
        const isApiRequest =
            url.indexOf('localhost:1122') >= 0 ||
            /\/\/api(?:v\d+)?\.type\.vn(?:\/|$)/i.test(url) ||
            url.indexOf('api.vn.hcm.s0.type.vn') >= 0;

        if (isApiRequest) {
            if (
                this._authService.accessToken &&
                !AuthUtils.isTokenExpired(this._authService.accessToken)
            ) {
                newReq = req.clone({
                    headers: req.headers.set('Authorization', 'Bearer ' + this._authService.accessToken)
                });
            }

            // Response
            return next.handle(newReq).pipe(
                catchError((error) => {
                    // Catch "401 Unauthorized" responses (không tự reload khi đang đăng nhập hoặc chưa có phiên)
                    const isAuthEndpoint = /\/(login|sign-in|auth|admin-login|admin-config)/i.test(url);
                    if (
                        error instanceof HttpErrorResponse &&
                        error.status === 401 &&
                        this._authService.authenticated &&
                        !isAuthEndpoint
                    ) {
                        this._authService.signOut().subscribe({
                            next: () => location.reload(),
                            error: () => location.reload()
                        });
                    }

                    return throwError(error);
                })
            );
        } else {
            return next.handle(newReq).pipe(
                catchError((error) => {
                    return throwError(error);
                })
            );
        }
    }
}
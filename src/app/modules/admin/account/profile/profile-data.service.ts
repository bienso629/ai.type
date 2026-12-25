import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, from, of } from 'rxjs';
import { catchError, map, tap, switchMap } from 'rxjs/operators';

// ── Interfaces ──────────────────────────────────────────────────
export interface CharacterProfile {
    name: string;
    animationState: string;
    skin: string;
    glbPath: string | null;      // đường dẫn tuyệt đối trên đĩa (qua Electron IPC)
    position?: { x: number; y: number; z: number };
    scale?: number;
    facingAngle?: number;
}

export interface SceneProfile {
    cameraPreset: string;
    lightsOn: boolean;
    lighting?: Record<string, any>;
    camera?: Record<string, any>;
    aiVideo3d?: Record<string, any> | null;
    activeDesignPresetId?: string | null;
}

export interface ProfileAsset {
    name: string;
    path: string;
    size: number;
}

export interface UserProfile {
    username: string;
    character: CharacterProfile;
    scene: SceneProfile;
    customizations: Record<string, any>;
    createdAt: string | null;
    updatedAt: string | null;
    _assets?: ProfileAsset[];
}

// ── Electron IPC bridge (exposed qua contextBridge trong preload.js) ──
declare const window: Window & {
    electron: {
        getProfile: (username: string) => Promise<{ success: boolean; data: UserProfile; isNew?: boolean }>;
        saveProfile: (username: string, patch: Partial<UserProfile>) => Promise<{ success: boolean; data: UserProfile }>;
        saveCharacterGlb: (username: string, buffer: ArrayBuffer) => Promise<{ success: boolean; glbPath: string; data: UserProfile }>;
        checkCharacterGlb: (username: string) => Promise<{ success: boolean; exists: boolean; glbPath: string | null }>;
        readGlb: (glbPath: string) => Promise<{ success: boolean; buffer?: ArrayBuffer; error?: string }>;
        saveProps: (username: string, props: any[]) => Promise<{ success: boolean }>;
    };
};

// ── Service ──────────────────────────────────────────────────────

@Injectable()
export class ProfileDataService {

    private _profile$ = new BehaviorSubject<UserProfile | null>(null);
    readonly profile$ = this._profile$.asObservable();

    private _username: string = '';

    get currentProfile(): UserProfile | null {
        return this._profile$.value;
    }

    get username(): string {
        return this._username;
    }

    /**
     * Load profile qua Electron IPC — đọc thẳng từ file system.
     * Tự động tạo profile.json mặc định nếu user chưa có.
     */
    loadProfile(username: string): Observable<UserProfile> {
        this._username = username || 'admin';

        return from(window.electron.getProfile(this._username)).pipe(
            map(res => {
                if (!res.success) throw new Error('Không đọc được profile');
                return res.data;
            }),
            tap(profile => this._profile$.next(profile)),
            catchError(err => {
                console.warn('[ProfileDataService] Lỗi load profile, dùng mặc định:', err);
                const fallback = this._makeDefaultProfile(this._username);
                this._profile$.next(fallback);
                return of(fallback);
            })
        );
    }

    /**
     * Lưu (merge) profile — ghi thẳng xuống ~/Documents/ai.type/data/profiles/{username}/profile.json
     */
    saveProfile(patch: Partial<UserProfile>): Observable<UserProfile> {
        if (!this._username) this._username = 'admin';

        return from(window.electron.saveProfile(this._username, patch)).pipe(
            map(res => {
                if (!res.success) throw new Error('Không lưu được profile');
                return res.data;
            }),
            tap(updated => this._profile$.next(updated)),
            catchError(err => {
                console.warn('[ProfileDataService] Lỗi lưu profile:', err);
                const current = this._profile$.value;
                const merged = { ...(current ?? this._makeDefaultProfile(this._username)), ...patch } as UserProfile;
                this._profile$.next(merged);
                return of(merged);
            })
        );
    }

    /** Lưu character settings */
    saveCharacter(character: Partial<CharacterProfile>): Observable<UserProfile> {
        const current = this._profile$.value;
        return this.saveProfile({
            character: { ...(current?.character ?? {}), ...character } as CharacterProfile
        });
    }

    /** Lưu scene settings */
    saveScene(scene: Partial<SceneProfile>): Observable<UserProfile> {
        const current = this._profile$.value;
        return this.saveProfile({
            scene: { ...(current?.scene ?? {}), ...scene } as SceneProfile
        });
    }

    /**
     * Lưu âm thầm một phần cấu hình scene (VD: dữ liệu/lịch sử VIDEO CẢNH 3D, activeDesignPresetId)
     * xuống đĩa mà KHÔNG phát lại profile$ (tránh làm re-run applyProfile/mergeProps trên canvas 3D).
     */
    saveSceneSilent(scene: Partial<SceneProfile>): Observable<void> {
        if (!this._username) this._username = 'admin';
        const current = this._profile$.value;
        const mergedScene = { ...(current?.scene ?? { cameraPreset: 'DESK_VIEW', lightsOn: true }), ...scene } as SceneProfile;
        if (current) {
            current.scene = mergedScene;
        }
        if (!window.electron?.saveProfile) {
            return of(undefined);
        }
        return from(window.electron.saveProfile(this._username, { scene: mergedScene })).pipe(
            map(() => undefined),
            catchError(err => {
                console.warn('[ProfileDataService] Lỗi lưu âm thầm scene:', err);
                return of(undefined);
            })
        );
    }

    /** Lưu customization key bất kỳ */
    saveCustomization(key: string, value: any): Observable<UserProfile> {
        const current = this._profile$.value;
        return this.saveProfile({
            customizations: { ...(current?.customizations ?? {}), [key]: value }
        });
    }

    /** Lưu danh sách đối tượng 3D trực tiếp xuống file props.json (loại bỏ cờ runtime tạm trước khi lưu) */
    saveProps(props: any[]): Observable<UserProfile> {
        if (!this._username) this._username = 'admin';
        const cleanProps = Array.isArray(props)
            ? props.map(p => {
                if (!p || typeof p !== 'object') return p;
                const copy = { ...p };
                delete (copy as any)._inserting;
                delete (copy as any)._glbLoaded;
                if ((copy as any).customTexturePath) {
                    delete (copy as any).customTextureDataUrl;
                }
                return copy;
            })
            : props;
        const persistProps$ = window.electron?.saveProps
            ? from(window.electron.saveProps(this._username, cleanProps)).pipe(
                catchError(e => {
                    console.warn('[ProfileDataService] Error saving props.json via IPC:', e);
                    return of({ success: false });
                })
            )
            : of({ success: true });
        return persistProps$.pipe(
            switchMap(() => this.saveProfile({ props: cleanProps } as any))
        );
    }

    /**
     * Thêm 1 entry đối tượng GLB vào props.json (không kèm transform).
     * Dùng cho chế độ "chỉ nằm trong danh sách" — chưa insert vào scene canvas.
     * Đồng thời phát _profile$ để component nhận entry mới qua stream.
     */
    addPropEntry(entry: { id: string; name: string; glbPath: string; addedAt: string }): Observable<UserProfile> {
        if (!this._username) this._username = 'admin';

        const current = this._profile$.value as any;
        const props = Array.isArray(current?.props) ? [...current.props] : [];

        // Tránh trùng lặp nếu trùng glbPath
        if (props.some((p: any) => p?.glbPath === entry.glbPath)) {
            this._profile$.next(current);
            return of(current);
        }
        props.push({ ...entry, visible: false });
        current.props = props;
        this._profile$.next(current);

        if (window.electron?.saveProps) {
            window.electron.saveProps(this._username, props).catch(e => console.warn('[ProfileDataService] Error saving props.json via IPC:', e));
        }
        return this.saveProfile({ props } as any);
    }

    /**
     * Upload CHARACTER GLB riêng của user.
     * File được lưu tại ~/Documents/ai.type/data/profiles/{username}/assets/{username}.glb
     * Sau khi lưu xong tự cập nhật profile.character.glbPath.
     */
    uploadCharacterGlb(file: File): Observable<{ glbPath: string }> {
        if (!this._username) throw new Error('Username chưa được set');

        return from(file.arrayBuffer()).pipe(
            switchMap(buffer =>
                from(window.electron.saveCharacterGlb(this._username, buffer))
            ),
            map(res => {
                if (!res.success) throw new Error('Không lưu được GLB');
                this._profile$.next(res.data);
                return { glbPath: res.glbPath };
            }),
            catchError(err => {
                console.error('[ProfileDataService] Lỗi upload character GLB:', err);
                throw err;
            })
        );
    }

    /**
     * Kiểm tra xem {username}.glb có trên đĩa không.
     * Dùng để quyết định load GLB nào khi init scene.
     */
    checkCharacterGlb(): Observable<{ exists: boolean; glbPath: string | null }> {
        if (!this._username) return of({ exists: false, glbPath: null });

        return from(window.electron.checkCharacterGlb(this._username)).pipe(
            map(res => ({ exists: res.exists, glbPath: res.glbPath ?? null })),
            catchError(() => of({ exists: false, glbPath: null }))
        );
    }

    /**
     * Đọc GLB file từ đĩa thành Blob URL để PlayCanvas có thể load.
     * PlayCanvas dùng URL nên cần convert buffer → blob → object URL.
     */
    readGlbAsObjectUrl(glbPath: string): Observable<string> {
        return from(window.electron.readGlb(glbPath)).pipe(
            map(res => {
                if (!res.success || !res.buffer) throw new Error('Không đọc được GLB: ' + glbPath);
                const blob = new Blob([res.buffer], { type: 'model/gltf-binary' });
                return URL.createObjectURL(blob);
            }),
            catchError(err => {
                console.error('[ProfileDataService] Lỗi đọc GLB:', err);
                throw err;
            })
        );
    }

    private _makeDefaultProfile(username: string): UserProfile {
        return {
            username,
            character: {
                name: username || 'Yên',
                animationState: 'Walk',
                skin: 'default',
                glbPath: null,
                position: { x: -9.0, y: 2.8, z: -32.0 },
                scale: 1.0,
                facingAngle: 180
            },
            scene: { cameraPreset: 'DESK_VIEW', lightsOn: true },
            customizations: {},
            createdAt: null,
            updatedAt: null,
            _assets: []
        };
    }
}

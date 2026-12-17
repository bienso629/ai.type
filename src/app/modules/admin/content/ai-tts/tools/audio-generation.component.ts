import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslocoModule } from '@jsverse/transloco';
import {
    Component,
    Inject,
    OnInit,
    ChangeDetectorRef,
    OnDestroy,
    NgZone,
    ChangeDetectionStrategy,
} from '@angular/core';
import {
    MAT_DIALOG_DATA,
    MatDialogRef,
    MatDialogModule,
} from '@angular/material/dialog';

import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatSelectModule } from '@angular/material/select';
import { MatInputModule } from '@angular/material/input';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import { Subject, takeUntil } from 'rxjs';
import { MyKeysService } from 'app/_services/mykey';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { UserService } from 'app/core/user/user.service';

import { getSettings } from 'app/_services/user-settings.service';

@Component({
    selector: 'app-video-generation',
    imports: [
        TranslocoModule,
        MatTooltipModule,
        MatDialogModule,
        MatProgressBarModule,
        MatProgressSpinnerModule,
        MatIconModule,
        MatButtonModule,
        MatSelectModule,
        MatInputModule,
        MatSlideToggleModule,
        FormsModule,
    ],
    providers: [MyKeysService],
    template: `
        <div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon class="icon-size-5 text-primary-600 dark:text-primary-400">bolt</mat-icon>
                    </div>
                    <div class="min-w-0">
                        <div class="flex items-center gap-2">
                            <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                                Tạo giọng đọc
                            </h2>
                            @if (canUseColabGpu && isColabConnected) {
                                <span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 shrink-0">
                                    Colab GPU Online
                                </span>
                            }
                        </div>
                        <p class="text-[13px] text-secondary m-0 mt-0.5 truncate">
                            Chọn giọng đọc, tốc độ và cao độ để tổng hợp âm thanh
                        </p>
                    </div>
                </div>
                <div class="flex items-center gap-3 shrink-0">
                    @if (canUseColabGpu && isColabPluginActive) {
                        <mat-slide-toggle
                            [checked]="isColabConnected"
                            [disabled]="isColabConnecting"
                            (change)="toggleColabGpu($event.checked)"
                            color="primary"
                            [matTooltip]="
                                isColabConnecting
                                    ? 'Đang xử lý kết nối Colab GPU...'
                                    : isColabConnected
                                    ? 'Colab GPU đang BẬT. Nhấp để ngắt kết nối'
                                    : 'BẬT để kết nối Google Colab GPU'
                            "
                        >
                            <span class="text-[13px] font-semibold whitespace-nowrap select-none">
                                Colab GPU
                            </span>
                        </mat-slide-toggle>
                    }
                    <button
                        type="button"
                        mat-icon-button
                        (click)="cancel()"
                        matTooltip="Đóng"
                    >
                        <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                    </button>
                </div>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 flex flex-col gap-4 min-h-0">
                    @if (!data?.standaloneTTSNode) {
                        <div
                            class="bg-blue-50 p-4 rounded-md border border-blue-100 flex items-start"
                        >
                            <mat-icon class="text-blue-500 mr-3 mt-0.5"
                                >info</mat-icon
                            >
                            @if (
                                $safeNavigationMigration(
                                    data?.targetSceneIndex
                                ) === null ||
                                $safeNavigationMigration(
                                    data?.targetSceneIndex
                                ) === undefined
                            ) {
                                <p
                                    class="text-sm text-blue-800 leading-relaxed m-0"
                                >
                                    Hệ thống sẽ chuyển đổi tổng cộng
                                    <strong>{{ totalTasks }}</strong> câu thoại
                                    (subtitle) thành âm thanh ở chế độ chạy
                                    ngầm.
                                </p>
                            }
                            @if (
                                $safeNavigationMigration(
                                    data?.targetSceneIndex
                                ) !== null &&
                                $safeNavigationMigration(
                                    data?.targetSceneIndex
                                ) !== undefined
                            ) {
                                <p
                                    class="text-sm text-blue-800 leading-relaxed m-0"
                                >
                                    Hệ thống sẽ chuyển đổi lại
                                    <strong>{{ totalTasks }}</strong> câu thoại
                                    bên trong phân cảnh này thành âm thanh ở chế
                                    độ chạy ngầm.
                                </p>
                            }
                        </div>
                    }

                    @if (data?.standaloneTTSNode) {
                        <div class="mb-2">
                            <mat-form-field
                                appearance="outline"
                                class="w-full fuse-mat-dense"
                                subscriptSizing="dynamic"
                            >
                                <mat-label>Nội dung văn bản</mat-label>
                                <textarea
                                    matInput
                                    [(ngModel)]="
                                        data.standaloneTTSNode.data.text
                                    "
                                    rows="5"
                                    placeholder="Nhập văn bản cần chuyển đổi thành giọng nói..."
                                ></textarea>
                            </mat-form-field>
                        </div>
                    }

                    <mat-form-field
                        appearance="outline"
                        class="w-full fuse-mat-dense"
                        subscriptSizing="dynamic"
                    >
                        <mat-label>Giọng đọc (Voice)</mat-label>
                        <mat-select [(ngModel)]="selectedVoice">
                            @for (v of voiceList; track v) {
                                <mat-option [value]="v.id">
                                    {{ v.name }}
                                </mat-option>
                            }
                        </mat-select>
                    </mat-form-field>

                    <mat-form-field
                        appearance="outline"
                        class="w-full fuse-mat-dense"
                        subscriptSizing="dynamic"
                    >
                        <mat-label>Tốc độ (Rate)</mat-label>
                        <mat-select [(ngModel)]="selectedRate">
                            <mat-option [value]="0.5"
                                >0.5x (Rất chậm)</mat-option
                            >
                            <mat-option [value]="0.6">0.6x</mat-option>
                            <mat-option [value]="0.7">0.7x</mat-option>
                            <mat-option [value]="0.8">0.8x (Chậm)</mat-option>
                            <mat-option [value]="0.9">0.9x</mat-option>
                            <mat-option [value]="1.0">1.0x (Chuẩn)</mat-option>
                            <mat-option [value]="1.1">1.1x</mat-option>
                            <mat-option [value]="1.2"
                                >1.2x (Nhanh nhẹ)</mat-option
                            >
                            <mat-option [value]="1.3">1.3x</mat-option>
                            <mat-option [value]="1.4">1.4x</mat-option>
                            <mat-option [value]="1.5"
                                >1.5x (Rất nhanh)</mat-option
                            >
                            <mat-option [value]="1.7">1.7x</mat-option>
                            <mat-option [value]="2.0"
                                >2.0x (Cực nhanh)</mat-option
                            >
                        </mat-select>
                        <mat-icon matSuffix class="icon-size-5">speed</mat-icon>
                    </mat-form-field>

                    <mat-form-field
                        appearance="outline"
                        class="w-full fuse-mat-dense"
                        subscriptSizing="dynamic"
                    >
                        <mat-label>Cao độ (Pitch)</mat-label>
                        <mat-select [(ngModel)]="selectedPitch">
                            <mat-option [value]="-20"
                                >-20 (Cực trầm)</mat-option
                            >
                            <mat-option [value]="-15">-15</mat-option>
                            <mat-option [value]="-10"
                                >-10 (Trầm thấp)</mat-option
                            >
                            <mat-option [value]="-5">-5 (Trầm nhẹ)</mat-option>
                            <mat-option [value]="-2">-2 (Hơi trầm)</mat-option>
                            <mat-option [value]="0">0 (Mặc định)</mat-option>
                            <mat-option [value]="2">+2 (Hơi cao)</mat-option>
                            <mat-option [value]="5">+5 (Cao nhẹ)</mat-option>
                            <mat-option [value]="10"
                                >+10 (Trong trẻo)</mat-option
                            >
                            <mat-option [value]="15">+15</mat-option>
                            <mat-option [value]="20"
                                >+20 (Chibi/Child)</mat-option
                            >
                        </mat-select>
                        <mat-icon matSuffix class="icon-size-5"
                            >graphic_eq</mat-icon
                        >
                    </mat-form-field>
                    @if (isGenerating) {
                        <div class="p-3 bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800 rounded-lg">
                            <div class="flex items-center gap-2 mb-2 text-primary-700 dark:text-primary-300 text-[13px] font-semibold">
                                <mat-spinner diameter="16" strokeWidth="2.5"></mat-spinner>
                                <span>{{ generatingStatus || 'Đang tạo giọng đọc AI...' }}</span>
                            </div>
                            <mat-progress-bar mode="indeterminate" class="rounded-full overflow-hidden"></mat-progress-bar>
                        </div>
                    }
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button
                    type="button"
                    mat-button
                    [disabled]="isGenerating"
                    (click)="cancel()"
                >
                    Hủy
                </button>
                <button
                    type="button"
                    mat-flat-button
                    [color]="'primary'"
                    [disabled]="isGenerating"
                    (click)="startParallelProcess()"
                >
                    @if (isGenerating) {
                        <mat-icon class="icon-size-4 !text-white animate-spin" [svgIcon]="'feather:loader'"></mat-icon>
                    } @else {
                        <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:volume-2'"></mat-icon>
                    }
                    <span class="ml-2">{{ isGenerating ? 'Đang tạo Audio...' : 'Bắt đầu tạo Audio' }}</span>
                </button>
            </div>
        </div>
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [
        `
            :host {
                display: block;
            }
            .mat-mdc-progress-bar {
                --mdc-linear-progress-active-indicator-color: #4f46e5;
            }
        `,
    ],
})
export class AudioGenerationComponent implements OnInit, OnDestroy {
    voiceList = [
        { id: 'vi-VN-NamMinhNeural', name: 'Nam Minh' },
        { id: 'vi-VN-HoaiMyNeural', name: 'Hoài My' },
    ];
    selectedVoice = 'vi-VN-HoaiMyNeural';
    selectedRate: number = 1.0;
    selectedPitch: number = 0;

    isStarted = false;
    isFinished = false;
    isGenerating = false;
    generatingStatus = '';
    totalTasks = 0;
    completedTasks = 0;
    progress = 0;
    currentStatus = 'Đang chờ cấu hình...';

    isColabConnected: boolean = false;
    isColabPluginActive: boolean = false;
    isColabConnecting: boolean = false;

    get canUseColabGpu(): boolean {
        return this._userService.canAccessPlugins(this._userService.user);
    }

    myvoices: any = [];
    isCancelled = false;

    private _unsubscribeAll: Subject<any> = new Subject<any>();
    private readonly STORAGE_CLIPS_KEY = 'ai_type_video_ready_data';

    constructor(
        private _voice: MyKeysService,
        public dialogRef: MatDialogRef<AudioGenerationComponent>,
        @Inject(MAT_DIALOG_DATA) public data: any,
        private toastr: ToastrService,
        private cd: ChangeDetectorRef,
        private multiAccountService: MultiAccountService,
        private ngZone: NgZone,
        private _userService: UserService,
    ) {}

    saveData() {
        if (!this.data || !this.data.uuid) return;
        const storageKey = `${this.STORAGE_CLIPS_KEY}_${this.data.uuid}`;
        this.multiAccountService.setItem(storageKey, this.data);
    }

    async checkColabStatus() {
        if (!this.canUseColabGpu) {
            this.isColabPluginActive = false;
            await this.updateColabVoices(false);
            return;
        }
        try {
            let connected = false;
            let pluginActive = false;

            // Kiểm tra cấu hình sst từ cài đặt người dùng
            let settings = getSettings() || {};
            try {
                
            } catch (e) {}
            const sstUrl = (settings.sst || '').trim().replace(/\/+$/, '');
            if (settings && settings.colabPluginEnabled) {
                pluginActive = true;
            }

            if ((window as any).electronAPI && (window as any).electronAPI.checkColabGpuStatus) {
                const res = await (window as any).electronAPI.checkColabGpuStatus();
                connected = !!(res && res.is_connected);
                if (res && res.plugin_active !== undefined) {
                    pluginActive = !!res.plugin_active;
                }
            } else {
                try {
                    const resp = await fetch('http://127.0.0.1:7868/status', { signal: AbortSignal.timeout(1500) });
                    if (resp.ok) {
                        const data = await resp.json();
                        connected = !!(data && data.is_connected);
                        pluginActive = true;
                    }
                } catch (e) {}
            }

            // Nếu daemon local chưa connected nhưng có sstUrl, ping thử tới endpoint sstUrl/status để kiểm tra kết nối thực sự
            if (!connected && sstUrl) {
                try {
                    const sstResp = await fetch(`${sstUrl}/status`, { signal: AbortSignal.timeout(2000) });
                    if (sstResp.ok) {
                        const sstData = await sstResp.json();
                        connected = !!(sstData && sstData.is_connected);
                        if (connected) pluginActive = true;
                    }
                } catch (e) {}
            }

            this.isColabPluginActive = pluginActive;
            await this.updateColabVoices(connected);
        } catch (e) {
            this.isColabPluginActive = false;
            await this.updateColabVoices(false);
        }
    }

    async updateColabVoices(connected: boolean) {
        const effectiveConnected = this.canUseColabGpu && connected;
        this.isColabConnected = effectiveConnected;

        if (effectiveConnected) {
            let omniVoices: any[] = [];
            if ((window as any).electron && (window as any).electron.invoke) {
                try {
                    const dynamicVoices = await (window as any).electron.invoke('get-colab-voices');
                    if (Array.isArray(dynamicVoices) && dynamicVoices.length > 0) {
                        omniVoices = dynamicVoices;
                    }
                } catch (err) {
                    console.error('Lỗi lấy danh sách OmniVoice:', err);
                }
            }
            if (omniVoices.length === 0) {
                omniVoices = [
                    { id: 'omnivoice-yenai', name: 'OmniVoice - Yenai (Colab GPU)' },
                    { id: 'omnivoice-mpsg', name: 'OmniVoice - MPSG (Colab GPU)' }
                ];
            }

            omniVoices.forEach(ov => {
                const existing = this.voiceList.find(v => v.id === ov.id);
                const displayName = ov.name.includes('Colab') ? ov.name : `OmniVoice - ${ov.name} (Colab GPU)`;
                if (!existing) {
                    this.voiceList.push({ ...ov, name: displayName });
                } else {
                    existing.name = displayName;
                }
            });
        } else {
            this.voiceList = this.voiceList.filter(v => !v.id.startsWith('omnivoice-'));
            if (this.selectedVoice.startsWith('omnivoice-')) {
                this.selectedVoice = 'vi-VN-HoaiMyNeural';
            }
        }
        this.cd.detectChanges();
    }

    async toggleColabGpu(enable: boolean) {
        if (!this.canUseColabGpu) {
            this.toastr.warning('Chỉ tài khoản thuộc nhóm "nhóm-sử-dụng-plugins" mới được phép sử dụng Colab GPU.', 'Colab GPU');
            return;
        }
        if (this.isColabConnecting) return;

        if (enable) {
            await this.openColabBridge();
        } else {
            await this.stopColabBridge();
        }
    }

    async stopColabBridge() {
        if (!this.canUseColabGpu) return;
        if (this.isColabConnecting) return;

        this.isColabConnecting = true;
        this.cd.detectChanges();
        this.toastr.info('Đang ngắt kết nối và tắt máy ảo Colab GPU...', 'Colab GPU');

        try {
            if ((window as any).electronAPI && (window as any).electronAPI.stopColabGpu) {
                const res = await (window as any).electronAPI.stopColabGpu();
                if (res && res.success) {
                    this.toastr.success(res.message || 'Đã tắt máy ảo Colab GPU thành công.', 'Colab GPU');
                } else {
                    this.toastr.warning(res?.error || 'Không thể dừng máy ảo Colab GPU.', 'Colab GPU');
                }
            } else {
                await fetch('http://127.0.0.1:7868/stop_gpu', { method: 'POST', signal: AbortSignal.timeout(3000) });
                this.toastr.success('Đã gửi yêu cầu tắt máy ảo Colab GPU.', 'Colab GPU');
            }
        } catch (e: any) {
            this.toastr.warning('Lỗi khi tắt Colab GPU: ' + (e?.message || e), 'Colab GPU');
        } finally {
            await this.updateColabVoices(false);
            this.isColabConnecting = false;
            this.cd.detectChanges();
        }
    }

    async openColabBridge() {
        if (!this.canUseColabGpu) {
            this.toastr.warning('Chỉ tài khoản thuộc nhóm "nhóm-sử-dụng-plugins" mới được phép sử dụng Colab GPU.', 'Colab GPU');
            return;
        }
        if (this.isColabConnecting) return;

        if (!(window as any).electronAPI || !(window as any).electronAPI.startColabGpu) {
            this.toastr.warning('Chỉ hỗ trợ kích hoạt Colab GPU trên ứng dụng Desktop Electron.');
            return;
        }

        this.isColabConnecting = true;
        this.cd.detectChanges();
        this.toastr.info('Đang kết nối & khởi chạy máy ảo GPU Tesla T4 trên Colab...', 'Colab GPU');

        try {
            const res = await (window as any).electronAPI.startColabGpu();
            if (res && res.success) {
                this.toastr.success(res.message || `Đã kết nối GPU Colab (${res.gpu || 'Tesla T4'}) thành công!`, 'Colab GPU');
                await this.updateColabVoices(true);
            } else {
                this.toastr.error(res?.error || 'Không thể khởi tạo GPU Colab. Vui lòng kiểm tra tab Plugins trong Cài đặt.', 'Colab GPU');
                await this.updateColabVoices(false);
            }
        } catch (e: any) {
            this.toastr.error('Lỗi kết nối Colab Agent Plugin: ' + (e?.message || e), 'Colab GPU');
            await this.updateColabVoices(false);
        } finally {
            this.isColabConnecting = false;
            this.cd.detectChanges();
        }
    }

    getMyKeys() {
        this.checkColabStatus();
    }

    async startParallelProcess(): Promise<void> {
        if (this.isGenerating) return;

        // Nếu có callback onGenerate được truyền qua data (như VideoTimelineDialog)
        if (this.data && typeof this.data.onGenerate === 'function') {
            const textToSpeak = this.data?.standaloneTTSNode?.data?.text;
            if (!textToSpeak || !textToSpeak.trim()) {
                this.toastr.warning('Vui lòng nhập nội dung văn bản để tạo giọng đọc.');
                return;
            }

            this.isGenerating = true;
            this.generatingStatus = 'Đang kết nối AI và tạo giọng đọc...';
            this.cd.detectChanges();

            try {
                const config = {
                    action: 'start',
                    selectedVoice: this.selectedVoice,
                    selectedRate: this.selectedRate,
                    selectedPitch: this.selectedPitch,
                    myvoices: this.myvoices,
                };
                const result = await this.data.onGenerate(config, textToSpeak.trim(), (statusMsg: string) => {
                    this.generatingStatus = statusMsg;
                    this.cd.detectChanges();
                });

                if (result !== false) {
                    this.dialogRef.close({
                        action: 'completed',
                        result: result,
                    });
                }
            } catch (err: any) {
                console.error('Lỗi khi thực thi onGenerate:', err);
                this.toastr.error('Đã xảy ra lỗi khi tạo giọng đọc: ' + (err?.message || err));
            } finally {
                this.isGenerating = false;
                this.generatingStatus = '';
                this.cd.detectChanges();
            }
            return;
        }

        // Logic mặc định đóng dialog truyền config cho caller
        this.dialogRef.close({
            action: 'start',
            selectedVoice: this.selectedVoice,
            selectedRate: this.selectedRate,
            selectedPitch: this.selectedPitch,
            myvoices: this.myvoices,
        });
    }
    cancel(): void {
        this.dialogRef.close(null);
    }

    ngOnInit(): void {
        if (this.data && this.data.standaloneTTSNode) {
            this.totalTasks = !this.data.standaloneTTSNode.data.audioUrl
                ? 1
                : 0;
        } else if (this.data && this.data.scenes) {
            let count = 0;
            this.data.scenes.forEach((scene: any, sIdx: number) => {
                if (
                    this.data.targetSceneIndex !== undefined &&
                    this.data.targetSceneIndex !== null &&
                    this.data.targetSceneIndex !== sIdx
                ) {
                    return;
                }
                scene.subtitles.forEach((sub: any) => {
                    if (!sub.audioUrl) {
                        count++;
                    }
                });
            });
            this.totalTasks = count;
        }
        this.getMyKeys();
    }

    ngOnDestroy(): void {
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }
}

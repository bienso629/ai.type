import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    Inject,
    OnDestroy,
    OnInit,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import {
    FlowReferenceImageInput,
    GoogleFlowWebToolsService,
} from 'app/_services/google-flow-webtools.service';
import {
    isNativeElectronEnv,
    isRemoteBridgeEnabled,
} from 'app/core/services/remote-bridge.client';
import { GenaiService } from 'app/genai.service';
import { ToastrService } from 'ngx-toastr';

export type AiEditImageEngine = 'google_flow' | 'default';
export type AiEditAspectRatio = '1:1' | '4:3' | '3:4' | '16:9' | '9:16';

export interface AiEditImageDialogData {
    imageSrc: string;
    imageAlt?: string;
    imageIndex: number;
    projectKey?: string;
    projectName?: string;
    onApplyEditedImage: (payload: {
        base64: string;
        mimeType: string;
        prompt: string;
        mode: 'replace' | 'new' | 'outline';
    }) => Promise<boolean>;
}

@Component({
    selector: 'ai-edit-image-dialog',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div
            class="flex flex-col bg-card text-default rounded-xl overflow-hidden w-full max-h-[90vh]"
            style="width: min(820px, 94vw);"
        >
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon class="icon-size-5 text-primary-600 dark:text-primary-400" [svgIcon]="'heroicons_outline:sparkles'"></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">Sửa hình ảnh bằng AI</h2>
                        <p class="text-[13px] text-secondary m-0 mt-0.5 truncate">
                            {{ headerProviderSubtitle }}
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    mat-icon-button
                    [disabled]="isEditing || isApplying"
                    (click)="close()"
                    matTooltip="Đóng"
                >
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 min-h-0 overflow-y-auto p-6 flex flex-col gap-4">
                <!-- Chọn công cụ chỉnh sửa & tỉ lệ khung hình -->
                <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-200 dark:border-gray-700">
                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="text-sm font-medium text-secondary shrink-0">Nguồn xử lý:</span>
                        @if (canUseGoogleFlow) {
                            <button
                                type="button"
                                class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-sm font-medium border cursor-pointer transition-colors"
                                [ngClass]="
                                    selectedEngine === 'google_flow'
                                        ? 'bg-primary text-white border-teal-300'
                                        : 'bg-white dark:bg-gray-800 text-secondary border-gray-300 dark:border-gray-600 hover:border-primary hover:text-default'
                                "
                                [disabled]="isEditing || isApplying"
                                (click)="setEngine('google_flow')"
                            >
                                <mat-icon class="icon-size-4 text-current" [svgIcon]="'heroicons_outline:sparkles'"></mat-icon>
                                <span>{{ isRemoteFlow ? 'Google Flow (Desktop)' : 'Google Flow' }}</span>
                            </button>
                        }
                        <button
                            type="button"
                            class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-sm font-medium border cursor-pointer transition-colors"
                            [ngClass]="
                                selectedEngine === 'default'
                                    ? 'bg-primary text-white border-teal-300'
                                    : 'bg-white dark:bg-gray-800 text-secondary border-gray-300 dark:border-gray-600 hover:border-primary hover:text-default'
                            "
                            [disabled]="isEditing || isApplying"
                            (click)="setEngine('default')"
                        >
                            <mat-icon class="icon-size-4 text-current" [svgIcon]="'feather:cpu'"></mat-icon>
                            <span>AI hệ thống</span>
                        </button>
                    </div>

                    @if (selectedEngine === 'google_flow' && canUseGoogleFlow) {
                        <div class="flex items-center gap-1.5 flex-wrap">
                            <span class="text-sm text-secondary shrink-0">Tỉ lệ:</span>
                            @for (ratio of aspectRatios; track ratio) {
                                <button
                                    type="button"
                                    class="px-2 py-0.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors"
                                    [ngClass]="
                                        selectedAspectRatio === ratio
                                            ? 'bg-teal-600 text-white border-teal-300'
                                            : 'bg-white dark:bg-gray-800 text-secondary border-gray-300 dark:border-gray-600 hover:border-primary hover:text-default'
                                    "
                                    [disabled]="isEditing || isApplying"
                                    (click)="selectAspectRatio(ratio)"
                                >
                                    {{ ratio }}
                                </button>
                            }
                        </div>
                    }
                </div>

                <!-- So sánh Ảnh gốc & Ảnh sau khi sửa -->
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div class="flex flex-col gap-1">
                        <div class="flex items-center justify-between">
                            <span class="text-sm font-semibold text-secondary">Ảnh gốc</span>
                            @if (resultDataUrl && !isEditing) {
                                <button
                                    type="button"
                                    class="text-sm font-medium text-primary px-2 py-0.5 rounded-full border border-teal-300 bg-white dark:bg-gray-800 cursor-pointer hover:bg-teal-50 dark:hover:bg-teal-950/40"
                                    (click)="useResultAsSource()"
                                    matTooltip="Dùng ảnh vừa sửa làm ảnh gốc để chỉnh tiếp vòng mới"
                                >
                                    Dùng kết quả để sửa tiếp
                                </button>
                            }
                        </div>
                        <div class="relative rounded-lg border bg-card p-1.5 overflow-hidden h-56 flex items-center justify-center">
                            <img
                                [src]="workingSourceSafeUrl"
                                [alt]="data.imageAlt || 'Ảnh gốc'"
                                referrerpolicy="no-referrer"
                                class="w-full h-full object-contain rounded"
                                (load)="onSourceImageLoaded($event)"
                            />
                        </div>
                    </div>

                    <div class="flex flex-col gap-1">
                        <div class="flex items-center justify-between">
                            <span class="text-sm font-semibold text-secondary">Kết quả AI</span>
                            @if (resultDataUrl && !isEditing) {
                                <span class="px-2 py-0.5 text-xs font-semibold rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                                    Hoàn tất
                                </span>
                            }
                        </div>
                        <div class="relative rounded-lg border bg-card p-1.5 overflow-hidden h-56 flex items-center justify-center">
                            @if (isEditing) {
                                <div class="flex flex-col items-center justify-center gap-2 text-secondary px-4 text-center">
                                    <mat-icon class="icon-size-7 animate-spin text-primary" [svgIcon]="'feather:loader'"></mat-icon>
                                    <div class="text-sm font-medium">
                                        {{ flowStatusText || 'AI đang chỉnh sửa hình ảnh...' }}
                                    </div>
                                    @if (selectedEngine === 'google_flow') {
                                        <button
                                            type="button"
                                            class="mt-1 px-2.5 py-1 rounded-full text-xs font-semibold border border-red-300 bg-white dark:bg-gray-800 text-red-600 dark:text-red-400 cursor-pointer hover:bg-red-50 dark:hover:bg-red-950/40"
                                            (click)="cancelFlowEdit()"
                                        >
                                            Hủy tiến trình
                                        </button>
                                    }
                                </div>
                            } @else if (resultDataUrl) {
                                <img
                                    [src]="resultDataUrl"
                                    alt="Ảnh sau khi AI sửa"
                                    class="w-full h-full object-contain rounded"
                                />
                            } @else {
                                <div class="flex flex-col items-center justify-center gap-1.5 text-hint px-4 text-center">
                                    <mat-icon class="icon-size-7" [svgIcon]="'feather:image'"></mat-icon>
                                    <div class="text-sm">Nhập yêu cầu bên dưới rồi bấm <strong>Sửa ảnh</strong></div>
                                </div>
                            }
                        </div>
                    </div>
                </div>

                <!-- Gợi ý nhanh gọn 1 dòng -->
                <div class="flex flex-wrap items-center gap-1.5">
                    <span class="text-sm text-secondary shrink-0">Gợi ý:</span>
                    @for (preset of quickPrompts; track preset.label) {
                        <button
                            type="button"
                            class="px-2.5 py-0.5 rounded-full text-sm border cursor-pointer transition-colors bg-card text-default border-gray-300 dark:border-gray-600 hover:border-primary"
                            [disabled]="isEditing || isApplying"
                            [matTooltip]="preset.prompt"
                            (click)="applyQuickPrompt(preset.prompt)"
                        >
                            {{ preset.label }}
                        </button>
                    }
                </div>

                <!-- Ô nhập mô tả yêu cầu chỉnh sửa chuẩn custom-textarea của app -->
                <mat-form-field
                    class="w-full custom-textarea fuse-mat-dense fuse-mat-emphasized-affix"
                    [subscriptSizing]="'dynamic'"
                >
                    <mat-label>Yêu cầu chỉnh sửa hình ảnh (Ctrl + Enter để chạy)</mat-label>
                    <textarea
                        matInput
                        class="min-h-20 max-h-40 w-full"
                        rows="3"
                        cdkTextareaAutosize
                        cdkAutosizeMinRows="3"
                        cdkAutosizeMaxRows="6"
                        [(ngModel)]="editPrompt"
                        [disabled]="isEditing || isApplying"
                        placeholder="Mô tả chi tiết điều bạn muốn sửa (VD: Xóa chữ và logo trên ảnh, thay nền studio gỗ sáng, ánh sáng sắc nét tự nhiên...)"
                        (keydown.control.enter)="runAiEdit()"
                    ></textarea>
                </mat-form-field>
            </div>

            <!-- Footer gọn 1 thanh ngang duy nhất -->
            <div class="px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 flex items-center justify-between gap-3 shrink-0">
                <!-- Ảnh tham khảo phụ (tùy chọn) -->
                <div class="flex items-center gap-1 shrink-0">
                    <button
                        type="button"
                        mat-icon-button
                        color="primary"
                        [disabled]="isEditing || isApplying"
                        (click)="refInput.click()"
                        matTooltip="Đính kèm ảnh tham khảo phong cách/nền (tùy chọn)"
                    >
                        <mat-icon class="icon-size-4" [svgIcon]="'feather:paperclip'"></mat-icon>
                    </button>
                    <input
                        #refInput
                        type="file"
                        accept="image/*"
                        class="hidden"
                        (change)="onRefSelected($event)"
                    />
                    @if (referenceImageDataUrl) {
                        <div class="relative inline-block">
                            <img
                                [src]="referenceImageDataUrl"
                                alt="Ảnh tham khảo"
                                class="w-9 h-9 rounded object-cover border"
                            />
                            @if (!isEditing && !isApplying) {
                                <button
                                    type="button"
                                    class="absolute -top-1.5 -right-1.5 bg-red-500 hover:bg-red-600 text-white w-4 h-4 rounded-full flex items-center justify-center p-0 cursor-pointer border-0"
                                    (click)="referenceImageDataUrl = null"
                                    matTooltip="Gỡ ảnh tham khảo"
                                >
                                    <mat-icon class="icon-size-3 text-white" [svgIcon]="'feather:x'"></mat-icon>
                                </button>
                            }
                        </div>
                    } @else {
                        <span
                            class="text-sm text-secondary cursor-pointer hover:text-primary whitespace-nowrap"
                            (click)="!isEditing && !isApplying && refInput.click()"
                        >
                            Ảnh tham khảo
                        </span>
                    }
                </div>

                <!-- Các nút thao tác -->
                <div class="flex items-center gap-1.5 shrink-0">
                    @if (resultBase64) {
                        <button
                            type="button"
                            mat-flat-button
                            class="!px-3 !bg-amber-500 hover:!bg-amber-600 !text-white disabled:!text-white/90 disabled:opacity-65 whitespace-nowrap"
                            [disabled]="isEditing || isApplying || !editPrompt.trim()"
                            (click)="runAiEdit()"
                        >
                            <mat-icon
                                class="icon-size-4 !text-white"
                                [class.animate-spin]="isEditing"
                                [svgIcon]="isEditing ? 'feather:loader' : 'heroicons_outline:sparkles'"
                            ></mat-icon>
                            <span class="ml-1.5">{{ isEditing ? 'Đang sửa...' : 'Sửa lại' }}</span>
                        </button>
                        <button
                            type="button"
                            mat-flat-button
                            class="!px-3 !bg-blue-600 hover:!bg-blue-700 !text-white disabled:!text-white/90 disabled:opacity-65 whitespace-nowrap"
                            [disabled]="isEditing || isApplying"
                            (click)="applyResult('new')"
                        >
                            <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:plus-square'"></mat-icon>
                            <span class="ml-1.5">Lưu ảnh mới</span>
                        </button>
                        <button
                            type="button"
                            mat-flat-button
                            class="!px-3 !bg-indigo-600 hover:!bg-indigo-700 !text-white disabled:!text-white/90 disabled:opacity-65 whitespace-nowrap"
                            [disabled]="isEditing || isApplying"
                            (click)="applyResult('outline')"
                        >
                            <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:arrow-right'"></mat-icon>
                            <span class="ml-1.5">Vào Dàn ý</span>
                        </button>
                        <button
                            type="button"
                            mat-flat-button
                            class="!px-3 disabled:opacity-65 whitespace-nowrap"
                            [color]="'primary'"
                            [disabled]="isEditing || isApplying"
                            (click)="applyResult('replace')"
                        >
                            <mat-icon
                                class="icon-size-4 !text-white"
                                [class.animate-spin]="isApplying"
                                [svgIcon]="isApplying ? 'feather:loader' : 'feather:check'"
                            ></mat-icon>
                            <span class="ml-1.5">{{ isApplying ? 'Đang lưu...' : 'Thay ảnh gốc' }}</span>
                        </button>
                    } @else {
                        <button
                            type="button"
                            mat-button
                            [disabled]="isEditing || isApplying"
                            (click)="close()"
                        >
                            Đóng
                        </button>
                        <button
                            type="button"
                            mat-flat-button
                            [color]="'primary'"
                            [disabled]="isEditing || isApplying || !editPrompt.trim()"
                            (click)="runAiEdit()"
                        >
                            <mat-icon
                                class="icon-size-4 !text-white"
                                [class.animate-spin]="isEditing"
                                [svgIcon]="isEditing ? 'feather:loader' : 'heroicons_outline:sparkles'"
                            ></mat-icon>
                            <span class="ml-2">{{ isEditing ? 'Đang sửa...' : 'Sửa ảnh' }}</span>
                        </button>
                    }
                </div>
            </div>
        </div>
    `,
})
export class AiEditImageDialog implements OnInit, OnDestroy {
    private static readonly ENGINE_STORAGE_KEY = 'ai_edit_image_engine';

    workingSourceSrc = '';
    workingSourceSafeUrl: SafeUrl = '';
    editPrompt = '';
    referenceImageDataUrl: string | null = null;

    canUseGoogleFlow = false;
    isRemoteFlow = false;
    selectedEngine: AiEditImageEngine = 'default';
    selectedAspectRatio: AiEditAspectRatio = '16:9';
    aspectRatioManuallyPicked = false;
    readonly aspectRatios: AiEditAspectRatio[] = ['1:1', '4:3', '3:4', '16:9', '9:16'];
    flowStatusText = '';

    isEditing = false;
    isApplying = false;
    resultBase64 = '';
    resultMimeType = 'image/png';
    resultDataUrl = '';
    activeProviderLabel = '';
    usedProviderLabel = '';

    readonly quickPrompts: Array<{ label: string; prompt: string }> = [
        {
            label: 'Xóa chữ & logo',
            prompt: 'Xóa toàn bộ chữ, logo và watermark trên ảnh, giữ nguyên chủ thể sắc nét tự nhiên',
        },
        {
            label: 'Nền studio sạch',
            prompt: 'Thay nền studio tối giản sạch đẹp, ánh sáng chuyên nghiệp, giữ nguyên chủ thể',
        },
        {
            label: 'Làm nét ảnh',
            prompt: 'Làm nét ảnh, tăng chất lượng chi tiết, khử nhiễu và cân bằng ánh sáng hài hòa',
        },
        {
            label: 'Nền bàn làm việc',
            prompt: 'Đặt sản phẩm lên bàn làm việc hiện đại, ánh sáng tự nhiên, bố cục gọn đẹp',
        },
    ];

    private _destroyed = false;
    private _flowCancelRequested = false;

    constructor(
        @Inject(MAT_DIALOG_DATA) public data: AiEditImageDialogData,
        private _dialogRef: MatDialogRef<AiEditImageDialog>,
        private _genaiService: GenaiService,
        private _googleFlowService: GoogleFlowWebToolsService,
        private _toastr: ToastrService,
        private _cd: ChangeDetectorRef,
        private _sanitizer: DomSanitizer,
    ) {}

    get headerProviderSubtitle(): string {
        if (this.usedProviderLabel) return this.usedProviderLabel;
        if (this.selectedEngine === 'google_flow' && this.canUseGoogleFlow) {
            return this.isRemoteFlow
                ? 'Google Flow (chạy qua máy tính Desktop)'
                : 'Google Flow (Web Tools)';
        }
        return this.activeProviderLabel || 'AI hệ thống';
    }

    ngOnInit(): void {
        this._setWorkingSource(String(this.data?.imageSrc || '').trim());
        this.isRemoteFlow = isRemoteBridgeEnabled();
        this.canUseGoogleFlow = isNativeElectronEnv() || this.isRemoteFlow;
        if (this.canUseGoogleFlow) {
            let saved: string | null = null;
            try {
                saved = localStorage.getItem(AiEditImageDialog.ENGINE_STORAGE_KEY);
            } catch (_) {}
            this.selectedEngine = saved === 'default' ? 'default' : 'google_flow';
        } else {
            this.selectedEngine = 'default';
        }
        this._genaiService
            .getActiveAiProviderLabel(false)
            .then((label) => {
                if (this._destroyed) return;
                this.activeProviderLabel = label || '';
                this._cd.markForCheck();
            })
            .catch(() => {});
    }

    setEngine(engine: AiEditImageEngine): void {
        if (this.isEditing || this.isApplying) return;
        const next: AiEditImageEngine =
            engine === 'google_flow' && this.canUseGoogleFlow ? 'google_flow' : 'default';
        this.selectedEngine = next;
        this.usedProviderLabel = '';
        try {
            localStorage.setItem(AiEditImageDialog.ENGINE_STORAGE_KEY, next);
        } catch (_) {}
        this._cd.markForCheck();
    }

    selectAspectRatio(ratio: AiEditAspectRatio): void {
        if (this.isEditing || this.isApplying) return;
        this.selectedAspectRatio = ratio;
        this.aspectRatioManuallyPicked = true;
        this._cd.markForCheck();
    }

    onSourceImageLoaded(event: Event): void {
        if (this.aspectRatioManuallyPicked) return;
        const img = event?.target as HTMLImageElement | null;
        const w = Number(img?.naturalWidth || 0);
        const h = Number(img?.naturalHeight || 0);
        if (w <= 0 || h <= 0) return;
        const ratio = w / h;
        const candidates: Array<{ label: AiEditAspectRatio; val: number }> = [
            { label: '1:1', val: 1 },
            { label: '4:3', val: 4 / 3 },
            { label: '3:4', val: 3 / 4 },
            { label: '16:9', val: 16 / 9 },
            { label: '9:16', val: 9 / 16 },
        ];
        let best = candidates[0];
        let minDiff = Math.abs(Math.log(ratio / best.val));
        for (const c of candidates.slice(1)) {
            const diff = Math.abs(Math.log(ratio / c.val));
            if (diff < minDiff) {
                minDiff = diff;
                best = c;
            }
        }
        if (this.selectedAspectRatio !== best.label) {
            this.selectedAspectRatio = best.label;
            this._cd.markForCheck();
        }
    }

    cancelFlowEdit(): void {
        this._flowCancelRequested = true;
        this.flowStatusText = 'Đang hủy tiến trình Google Flow...';
        try {
            this._googleFlowService.cancelActiveTask();
        } catch (_) {}
        this._cd.markForCheck();
    }

    private _setWorkingSource(src: string): void {
        this.workingSourceSrc = src;
        this.workingSourceSafeUrl = src
            ? this._sanitizer.bypassSecurityTrustUrl(src)
            : '';
    }

    ngOnDestroy(): void {
        this._destroyed = true;
    }

    close(): void {
        this._dialogRef.close();
    }

    applyQuickPrompt(text: string): void {
        this.editPrompt = text;
        this._cd.markForCheck();
    }

    useResultAsSource(): void {
        if (!this.resultDataUrl) return;
        this.aspectRatioManuallyPicked = false;
        this._setWorkingSource(this.resultDataUrl);
        this.resultBase64 = '';
        this.resultDataUrl = '';
        this._toastr.info('Đã đưa ảnh kết quả sang làm ảnh gốc để chỉnh tiếp.');
        this._cd.markForCheck();
    }

    onRefSelected(event: any): void {
        const file = event?.target?.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (e: any) => {
            if (this._destroyed) return;
            this.referenceImageDataUrl = String(e?.target?.result || '');
            this._cd.markForCheck();
        };
        reader.readAsDataURL(file);
        try {
            event.target.value = '';
        } catch (_) {}
    }

    async runAiEdit(): Promise<void> {
        const promptText = String(this.editPrompt || '').trim();
        if (!promptText) {
            this._toastr.warning('Vui lòng nhập yêu cầu chỉnh sửa hình ảnh.');
            return;
        }
        if (this.isEditing || this.isApplying) return;

        this.isEditing = true;
        this.flowStatusText = '';
        this._flowCancelRequested = false;
        this._cd.markForCheck();

        try {
            const sourceInline = await this._loadImageAsInlineData(this.workingSourceSrc);
            if (!sourceInline) {
                this._toastr.error('Không đọc được dữ liệu ảnh gốc để gửi lên AI.');
                return;
            }

            if (this.selectedEngine === 'google_flow' && this.canUseGoogleFlow) {
                const extFromMime = (mime: string) =>
                    mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
                const flowRefs: FlowReferenceImageInput[] = [
                    {
                        base64: sourceInline.data,
                        mimeType: sourceInline.mimeType,
                        fileName: `edit_source.${extFromMime(sourceInline.mimeType)}`,
                        role: 'reference',
                        label: 'Source image to edit',
                    },
                ];
                if (this.referenceImageDataUrl) {
                    const refInline = this._parseDataUrl(this.referenceImageDataUrl);
                    if (refInline) {
                        flowRefs.push({
                            base64: refInline.data,
                            mimeType: refInline.mimeType,
                            fileName: `edit_style_ref.${extFromMime(refInline.mimeType)}`,
                            role: 'style',
                            label: 'Style and background reference',
                        });
                    }
                }

                let flowPrompt = `Edit attached image #1 precisely according to this request: "${promptText}". Preserve the main subject identity, framing, and natural lighting of image #1 unless explicitly asked to change them. Output ONE clean, sharp, high-resolution edited image.`;
                if (flowRefs.length > 1) {
                    flowPrompt += ' Use attached image #2 as the style/background reference while keeping the main subject from image #1.';
                }
                flowPrompt += ' If any text appears in the edited image, keep or render it strictly in Vietnamese language.';

                const projectName = String(
                    this.data?.projectName || this.data?.imageAlt || 'Chỉnh sửa ảnh AI',
                ).trim();
                const projectKey = String(
                    this.data?.projectKey || `ai_edit_image:${projectName}`,
                ).trim();

                this.flowStatusText = this.isRemoteFlow
                    ? 'Đang gửi yêu cầu sang Google Flow trên máy tính Desktop...'
                    : 'Đang gửi ảnh và yêu cầu sang Google Flow...';
                this._cd.markForCheck();

                const flowRes = await this._googleFlowService.generateImage({
                    prompt: flowPrompt,
                    aspectRatio: this.selectedAspectRatio,
                    referenceImages: flowRefs,
                    projectKey,
                    projectName,
                    onStatus: (msg: string) => {
                        if (this._destroyed) return;
                        this.flowStatusText = msg;
                        this._cd.markForCheck();
                    },
                    isCancelled: () => this._flowCancelRequested || this._destroyed,
                });

                if (this._destroyed) return;
                if (!flowRes?.base64) {
                    this._toastr.error('Google Flow chưa trả về hình ảnh sau chỉnh sửa.');
                    return;
                }

                const cleanB64 = String(flowRes.base64).replace(/^data:[^;]+;base64,/, '');
                const outMime = flowRes.mimeType || 'image/png';
                this.usedProviderLabel = this.isRemoteFlow
                    ? 'Google Flow (qua Desktop)'
                    : 'Google Flow (Web Tools)';
                this.resultBase64 = cleanB64;
                this.resultMimeType = outMime;
                this.resultDataUrl = flowRes.dataUrl || `data:${outMime};base64,${cleanB64}`;
                this._toastr.success('Google Flow đã chỉnh sửa hình ảnh xong!', 'Hoàn tất');
                return;
            }

            let fullPrompt = `Chỉnh sửa hình ảnh gốc được đính kèm theo đúng yêu cầu sau:\n"${promptText}"\n\nYêu cầu bắt buộc: Giữ bố cục và chủ thể chính tự nhiên, chất lượng sắc nét, đúng ý người dùng.`;
            if (this.referenceImageDataUrl) {
                fullPrompt += ' Sử dụng hình ảnh thứ hai làm ảnh tham khảo phong cách/bối cảnh.';
            }
            fullPrompt += ' If there is any text generated in the image, it MUST be written in Vietnamese language.';

            const parts: any[] = [
                { text: fullPrompt },
                { inlineData: sourceInline },
            ];

            if (this.referenceImageDataUrl) {
                const refInline = this._parseDataUrl(this.referenceImageDataUrl);
                if (refInline) {
                    parts.push({ inlineData: refInline });
                }
            }

            const resp: any = await this._genaiService.generateContent({
                model: 'gemini-3.1-flash-image-preview',
                contents: [{ role: 'user', parts }],
                config: {
                    responseModalities: ['TEXT', 'IMAGE'],
                    isImageEdit: true,
                    skipSimilarityCheck: true,
                    allowImageToImageFallback: true,
                },
            } as any);

            if (this._destroyed) return;
            this.usedProviderLabel = this._genaiService.lastUsedProvider || this.activeProviderLabel;

            let outBase64 = '';
            let outMime = 'image/png';
            const respParts = resp?.candidates?.[0]?.content?.parts || [];
            for (const p of respParts) {
                if (p?.inlineData?.data) {
                    outBase64 = String(p.inlineData.data).replace(/^data:[^;]+;base64,/, '');
                    if (p.inlineData.mimeType) {
                        outMime = p.inlineData.mimeType;
                    }
                    break;
                }
            }

            if (!outBase64) {
                this._toastr.error('AI chưa trả về hình ảnh sau chỉnh sửa. Hãy thử diễn đạt lại yêu cầu.');
                return;
            }

            this.resultBase64 = outBase64;
            this.resultMimeType = outMime;
            this.resultDataUrl = `data:${outMime};base64,${outBase64}`;
            this._toastr.success('AI đã chỉnh sửa hình ảnh xong!', 'Hoàn tất');
        } catch (err: any) {
            if (!this._destroyed) {
                if (this._flowCancelRequested) {
                    this._toastr.info('Đã hủy chỉnh sửa ảnh bằng Google Flow.');
                } else {
                    console.error('[AiEditImageDialog] Lỗi sửa ảnh bằng AI:', err);
                    this._toastr.error(err?.message || 'Có lỗi xảy ra khi sửa hình ảnh bằng AI.');
                }
            }
        } finally {
            if (!this._destroyed) {
                this.isEditing = false;
                this.flowStatusText = '';
                this._flowCancelRequested = false;
                this._cd.markForCheck();
            }
        }
    }

    async applyResult(mode: 'replace' | 'new' | 'outline'): Promise<void> {
        if (!this.resultBase64 || this.isApplying || this.isEditing) return;

        this.isApplying = true;
        this._cd.markForCheck();
        try {
            const ok = await this.data.onApplyEditedImage({
                base64: this.resultBase64,
                mimeType: this.resultMimeType,
                prompt: this.editPrompt.trim(),
                mode,
            });
            if (ok && !this._destroyed) {
                this._dialogRef.close({ applied: true, mode });
            }
        } finally {
            if (!this._destroyed) {
                this.isApplying = false;
                this._cd.markForCheck();
            }
        }
    }

    private _parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
        const m = String(dataUrl || '').match(/^data:([^;]+);base64,(.+)$/i);
        if (!m) return null;
        return { mimeType: m[1] || 'image/png', data: m[2] };
    }

    private async _loadImageAsInlineData(src: string): Promise<{ mimeType: string; data: string } | null> {
        const clean = String(src || '').trim();
        if (!clean) return null;

        // 1. data:image/...;base64,...
        if (clean.startsWith('data:')) {
            return this._parseDataUrl(clean);
        }

        const electron = (window as any).electron;

        // 2. Đường dẫn media://, file:// hoặc đường dẫn ổ đĩa cục bộ qua Electron
        if (
            clean.startsWith('media://') ||
            clean.startsWith('file://') ||
            clean.startsWith('/') ||
            /^[a-zA-Z]:[\\/]/.test(clean)
        ) {
            if (electron?.invoke) {
                try {
                    const res = await electron.invoke('read-file-base64', { filePath: clean });
                    if (res?.dataUrl) {
                        const parsed = this._parseDataUrl(String(res.dataUrl));
                        if (parsed) return parsed;
                    }
                    const rawB64 = typeof res === 'string' ? res : (res?.base64 || res?.data || '');
                    if (rawB64) {
                        const parsed = this._parseDataUrl(rawB64);
                        if (parsed) return parsed;
                        const lower = clean.toLowerCase();
                        const mimeType = lower.endsWith('.png')
                            ? 'image/png'
                            : lower.endsWith('.webp')
                              ? 'image/webp'
                              : 'image/jpeg';
                        return { mimeType, data: String(rawB64).replace(/^data:[^;]+;base64,/, '') };
                    }
                } catch (_) {}
            }
        }

        // 3. URL HTTP(S): ưu tiên tải qua Electron main process (không vướng CORS)
        if (/^https?:\/\//i.test(clean) && electron?.invoke) {
            try {
                const dl = await electron.invoke('download-url-base64', { url: clean, timeoutMs: 15000 });
                if (dl?.success && dl?.base64) {
                    const ct = String(dl.contentType || 'image/jpeg').split(';')[0].trim();
                    const mimeType = ct.startsWith('image/') ? ct : 'image/jpeg';
                    return { mimeType, data: String(dl.base64).replace(/^data:[^;]+;base64,/, '') };
                }
            } catch (_) {}
        }

        // 4. Fallback fetch trực tiếp trình duyệt
        try {
            const resp = await fetch(clean);
            if (resp.ok) {
                const blob = await resp.blob();
                const dataUrl = await new Promise<string>((resolve, reject) => {
                    const r = new FileReader();
                    r.onload = () => resolve(String(r.result || ''));
                    r.onerror = () => reject(new Error('FileReader error'));
                    r.readAsDataURL(blob);
                });
                const parsed = this._parseDataUrl(dataUrl);
                if (parsed) return parsed;
            }
        } catch (_) {}

        return null;
    }
}

import { Component, Inject, ChangeDetectionStrategy } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

@Component({
    selector: 'app-video-editor-settings-dialog',
    templateUrl: './video-editor-settings-dialog.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
    styles: [
        `
            .dual-range-input {
                -webkit-appearance: none;
                appearance: none;
                background: transparent;
                pointer-events: none;
                margin: 0;
            }
            .dual-range-input::-webkit-slider-runnable-track {
                height: 6px;
                background: transparent;
            }
            .dual-range-input::-webkit-slider-thumb {
                -webkit-appearance: none;
                appearance: none;
                pointer-events: auto;
                width: 16px;
                height: 16px;
                border-radius: 9999px;
                background: #059669;
                border: 2px solid #ffffff;
                box-shadow: 0 1px 3px rgba(0, 0, 0, 0.28);
                cursor: pointer;
                margin-top: -5px;
                transition: transform 0.12s ease, background-color 0.12s ease;
            }
            .dual-range-input::-webkit-slider-thumb:hover {
                transform: scale(1.12);
                background: #047857;
            }
            .dual-range-input::-moz-range-track {
                height: 6px;
                background: transparent;
            }
            .dual-range-input::-moz-range-thumb {
                pointer-events: auto;
                width: 16px;
                height: 16px;
                border-radius: 9999px;
                background: #059669;
                border: 2px solid #ffffff;
                box-shadow: 0 1px 3px rgba(0, 0, 0, 0.28);
                cursor: pointer;
            }
        `,
    ],
})
export class VideoEditorSettingsDialogComponent {
    extraPrompt = '';
    videoFormat = 'video';
    aspectRatio = '16:9';
    resolution = '720p';
    minDuration = 0;
    maxDuration = 0;
    attachedVideoFiles: any[] = [];
    hasVideoProject = false;
    isAnalyzing = false;

    readonly aspectRatioOptions = [
        { value: '21:9', label: '21:9', iconW: 22, iconH: 10 },
        { value: '16:9', label: '16:9', iconW: 20, iconH: 12 },
        { value: '4:3', label: '4:3', iconW: 18, iconH: 14 },
        { value: '1:1', label: '1:1', iconW: 15, iconH: 15 },
        { value: '3:4', label: '3:4', iconW: 14, iconH: 18 },
        { value: '9:16', label: '9:16', iconW: 12, iconH: 20 },
    ];

    readonly resolutionOptions = [
        { value: '480p', label: '480P' },
        { value: '720p', label: '720P' },
        { value: '1080p', label: '1080P' },
        { value: '4k', label: '4K' },
    ];

    readonly durationTicks = [0, 5, 10, 15, 20, 25, 30];

    constructor(
        public dialogRef: MatDialogRef<VideoEditorSettingsDialogComponent>,
        @Inject(MAT_DIALOG_DATA) public data: any,
    ) {
        if (data) {
            this.extraPrompt = data.extraPrompt || '';
            this.videoFormat = data.videoFormat || 'video';
            const incomingRatio = String(data.aspectRatio || '16:9').trim();
            this.aspectRatio = this.aspectRatioOptions.some((o) => o.value === incomingRatio)
                ? incomingRatio
                : '16:9';
            const incomingRes = String(data.resolution || '720p').trim().toLowerCase();
            this.resolution = this.resolutionOptions.some((o) => o.value === incomingRes)
                ? incomingRes
                : '720p';
            const parsedMin = Number(data.minDuration);
            this.minDuration = Number.isFinite(parsedMin)
                ? Math.max(0, Math.min(30, Math.round(parsedMin)))
                : 0;
            const parsedMax = Number(data.maxDuration);
            this.maxDuration = Number.isFinite(parsedMax)
                ? Math.max(0, Math.min(30, Math.round(parsedMax)))
                : 0;
            this.normalizeDuration();
            this.hasVideoProject = !!data.hasVideoProject;
            this.isAnalyzing = !!data.isAnalyzing;
            if (Array.isArray(data.attachedVideoFiles)) {
                this.attachedVideoFiles = [...data.attachedVideoFiles];
            }
        }
    }

    getFileName(item: any): string {
        return item?.name || item?.file?.name || 'Tệp đính kèm';
    }

    isStyleImage(item: any): boolean {
        const mime = String(item?.mimeType || item?.type || item?.file?.type || '').toLowerCase();
        if (mime.startsWith('image/')) return true;
        const name = this.getFileName(item).toLowerCase();
        return /\.(png|jpe?g|webp|gif|bmp)$/i.test(name);
    }

    get hasStyleImage(): boolean {
        return this.attachedVideoFiles.some((f) => this.isStyleImage(f));
    }

    selectAspectRatio(value: string) {
        this.aspectRatio = value;
    }

    selectResolution(value: string) {
        this.resolution = value;
    }

    onMinDurationChange(rawValue: any) {
        if (rawValue === '' || rawValue === null || rawValue === undefined) {
            this.minDuration = 0;
            return;
        }
        const num = Number(rawValue);
        if (!Number.isFinite(num)) {
            return;
        }
        const clamped = Math.max(0, Math.min(30, Math.round(num)));
        this.minDuration = clamped;
        if (this.maxDuration > 0 && this.minDuration > this.maxDuration) {
            this.maxDuration = this.minDuration;
        } else if (this.maxDuration === 0 && this.minDuration > 0) {
            // Khi kéo Min từ trạng thái Tự do (0-0), kéo Max đi cùng để tạo khoảng hợp lệ
            this.maxDuration = this.minDuration;
        }
    }

    onMaxDurationChange(rawValue: any) {
        if (rawValue === '' || rawValue === null || rawValue === undefined) {
            this.maxDuration = 0;
            return;
        }
        const num = Number(rawValue);
        if (!Number.isFinite(num)) {
            return;
        }
        const clamped = Math.max(0, Math.min(30, Math.round(num)));
        this.maxDuration = clamped;
        if (this.maxDuration === 0) {
            this.minDuration = 0;
        } else if (this.minDuration > this.maxDuration) {
            this.minDuration = this.maxDuration;
        }
    }

    onTickClick(tick: number) {
        if (tick === 0) {
            this.resetDurationFreedom();
            return;
        }
        if (this.minDuration === 0 && this.maxDuration === 0) {
            this.maxDuration = tick;
            return;
        }
        const distMin = Math.abs(tick - this.minDuration);
        const distMax = Math.abs(tick - this.maxDuration);
        if (distMin < distMax) {
            this.onMinDurationChange(tick);
        } else {
            this.onMaxDurationChange(tick);
        }
    }

    resetDurationFreedom() {
        this.minDuration = 0;
        this.maxDuration = 0;
    }

    normalizeDuration() {
        const minNum = Number(this.minDuration);
        const maxNum = Number(this.maxDuration);
        this.minDuration = Number.isFinite(minNum)
            ? Math.max(0, Math.min(30, Math.round(minNum)))
            : 0;
        this.maxDuration = Number.isFinite(maxNum)
            ? Math.max(0, Math.min(30, Math.round(maxNum)))
            : 0;
        if (this.maxDuration > 0 && this.minDuration > this.maxDuration) {
            this.minDuration = this.maxDuration;
        }
    }

    get durationRangeLabel(): string {
        if (this.minDuration === 0 && this.maxDuration === 0) {
            return '';
        }
        if (this.minDuration > 0 && this.maxDuration === 0) {
            return `Tối thiểu ${this.minDuration}s / cảnh`;
        }
        if (this.minDuration === 0 && this.maxDuration > 0) {
            return `Tối đa ${this.maxDuration}s / cảnh`;
        }
        if (this.minDuration === this.maxDuration) {
            return `${this.minDuration}s / cảnh`;
        }
        return `${this.minDuration}s – ${this.maxDuration}s / cảnh`;
    }

    get minThumbPct(): number {
        return Math.max(0, Math.min(100, (this.minDuration / 30) * 100));
    }

    get maxThumbPct(): number {
        const effectiveMax = this.maxDuration > 0 ? this.maxDuration : this.minDuration;
        return Math.max(0, Math.min(100, (effectiveMax / 30) * 100));
    }

    onVideoAttachmentSelected(event: any) {
        if (event.target.files && event.target.files.length > 0) {
            const newFiles: File[] = Array.from(event.target.files);
            this.attachedVideoFiles = [...this.attachedVideoFiles, ...newFiles];
            event.target.value = '';
        }
    }

    removeFile(index: number) {
        this.attachedVideoFiles.splice(index, 1);
    }

    clearAllFiles() {
        this.attachedVideoFiles = [];
    }

    submit(action: 'create' | 'script') {
        this.normalizeDuration();
        this.dialogRef.close({
            action,
            extraPrompt: this.extraPrompt,
            videoFormat: this.videoFormat,
            aspectRatio: this.aspectRatio,
            resolution: this.resolution,
            minDuration: this.minDuration,
            maxDuration: this.maxDuration,
            attachedVideoFiles: this.attachedVideoFiles,
        });
    }

    cancel() {
        this.dialogRef.close();
    }
}

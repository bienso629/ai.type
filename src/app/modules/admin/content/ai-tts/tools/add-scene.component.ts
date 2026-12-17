import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslocoModule } from '@jsverse/transloco';
import { Component, Inject, ChangeDetectionStrategy } from '@angular/core';

import { FormsModule } from '@angular/forms';
import {
    MatDialogModule,
    MatDialogRef,
    MAT_DIALOG_DATA,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { ToastrService } from 'ngx-toastr';
import { GenaiService } from 'app/genai.service';

import { getSettings } from 'app/_services/user-settings.service';

@Component({
    selector: 'app-add-scene',
    imports: [
        TranslocoModule,
        MatTooltipModule,
        TranslocoModule,
        FormsModule,
        MatDialogModule,
        MatFormFieldModule,
        MatInputModule,
        MatButtonModule,
        MatIconModule,
        MatProgressSpinnerModule,
        MatSelectModule,
    ],
    template: `
        <div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh] min-w-[480px]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon class="icon-size-5 text-primary-600 dark:text-primary-400" [svgIcon]="'feather:film'"></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Thêm Scene mới thủ công
                        </h2>
                    </div>
                </div>
                <button type="button" mat-icon-button (click)="onCancel()" matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 flex flex-col gap-4 min-h-0">
                <mat-form-field class="w-full fuse-mat-dense fuse-mat-emphasized-affix" [subscriptSizing]="'dynamic'">
                    <mat-label>Chọn câu thoại có sẵn</mat-label>
                    <mat-select
                        [(ngModel)]="data.selectedClip"
                        placeholder="Tìm và chọn một câu thoại..."
                        required
                        (selectionChange)="generateAIPrompt()"
                    >
                        @for (
                            item of data.availableClips;
                            track item;
                            let i = $index
                        ) {
                            <mat-option
                                [value]="item"
                                [title]="item.description"
                            >
                                <span class="line-clamp-1"
                                    >#{{ i + 1 }} {{ item.description }}</span
                                >
                            </mat-option>
                        }
                    </mat-select>
                </mat-form-field>

                <div class="flex flex-col gap-2 w-full">
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-[14px] font-semibold text-gray-700 dark:text-gray-200">
                            Prompt (Mô tả hình ảnh bằng tiếng Anh)
                        </span>
                        @if (isGenerating) {
                            <div class="flex items-center text-primary gap-1.5">
                                <mat-spinner diameter="16"></mat-spinner>
                                <span class="text-[12px] font-medium">Đang tạo...</span>
                            </div>
                        }
                    </div>
                    <mat-form-field class="w-full custom-textarea fuse-mat-dense fuse-mat-emphasized-affix" [subscriptSizing]="'dynamic'">
                        <textarea
                            matInput
                            [(ngModel)]="data.prompt"
                            rows="4"
                            required
                            class="px-2"
                            placeholder="Hệ thống sẽ tự động tạo Prompt dựa trên Câu thoại và Nội dung truyện (Master Prompt)..."
                        ></textarea>
                        <mat-hint>Mô tả càng chi tiết, AI tạo ảnh càng đẹp.</mat-hint>
                    </mat-form-field>
                </div>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button type="button" mat-button (click)="onCancel()">Hủy</button>
                <button
                    type="button"
                    mat-flat-button
                    [color]="'primary'"
                    [mat-dialog-close]="data"
                    [disabled]="!data.selectedClip || !data.prompt?.trim()"
                >
                    <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:plus'"></mat-icon>
                    <span class="ml-2">Thêm vào Timeline</span>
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
            mat-form-field {
                width: 100%;
            }
        `,
    ],
})
export class AddSceneComponent {
    isGenerating: boolean = false;

    constructor(
        public dialogRef: MatDialogRef<AddSceneComponent>,
        private toastr: ToastrService,
        private _genaiService: GenaiService,
        @Inject(MAT_DIALOG_DATA)
        public data: {
            selectedClip: any;
            prompt: string;
            characters?: any[];
            masterPrompt?: string;
            availableClips?: any[];
        },
    ) {
        // Đảm bảo data không bị undefined
        if (!this.data) {
            this.data = { selectedClip: null, prompt: '' };
        }
    }

    onCancel(): void {
        this.dialogRef.close();
    }

    async generateAIPrompt() {
        if (!this.data.selectedClip) {
            this.toastr.warning(
                'Vui lòng chọn một câu thoại trước khi sử dụng AI sinh Prompt.',
            );
            return;
        }

        const subtitleText = this.data.selectedClip.description;

        const settings = getSettings();
        let secretKey;
        try {
            secretKey = settings.secretKey
                ? settings.secretKey.split(';')
                : undefined;
        } catch {}

        const keys = secretKey
            ? secretKey.map((k: string) => k.trim()).filter((k: string) => k)
            : [];
        if (keys.length === 0) {
            this.toastr.error(
                'Thiếu API Key hợp lệ cho AI (Gemini). Vui lòng kiểm tra Cài đặt.',
            );
            return;
        }

        // Lấy ngẫu nhiên API key để dàn trải quota (Load Balancing)
        const geminiKey = keys[Math.floor(Math.random() * keys.length)];

        this.isGenerating = true;

        let characterContext = '';
        if (this.data.characters && this.data.characters.length > 0) {
            const charList = this.data.characters
                .map(
                    (c: any) =>
                        `- Name: ${c.name || c.role}\n  Appearance: ${c.appearance || 'Unknown'}`,
                )
                .join('\n');
            characterContext = `\nCASTING INFORMATION:\n${charList}\n`;
        }

        let masterContext = '';
        if (this.data.masterPrompt) {
            masterContext = `\nMASTER PROMPT (Global Style):\n${this.data.masterPrompt}\n`;
        }

        const promptText = `
            You are a professional Cinematic Director and AI Prompt Engineer.
            I have a set of subtitles for a scene in my video.
            Please generate a highly detailed image generation prompt in ENGLISH for this scene.

            ${masterContext}
            ${characterContext}

            SUBTITLES:
            "${subtitleText}"

            RULES:
            1. Respond ONLY with the prompt text. No explanations, no introductory text.
            2. Focus on describing the character's ACTIONS, EXPRESSIONS, AND ENVIRONMENT based on the subtitles.
            3. DO NOT describe the art style, lighting, or camera angles if the MASTER PROMPT already covers it, just focus on the scene contents.
            4. If characters from the CASTING INFORMATION are mentioned or implied, use their names or roles, but do not re-describe their appearance.
            5. The result must be purely in English.
        `;

        try {
            const response = await this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: [{ text: promptText }] }],
            });

            if (response && response.text) {
                this.data.prompt = response.text.trim();
                this.toastr.success('AI đã sinh Prompt thành công!');
            } else {
                throw new Error('Empty response');
            }
        } catch (error: any) {
            console.error('Error generating prompt:', error);
            const isOverloaded =
                error?.message?.includes('503') || error?.status === 503;
            if (isOverloaded) {
                this.toastr.error(
                    'Hệ thống AI đang quá tải (503). Vui lòng thử lại sau vài giây.',
                );
            } else {
                this.toastr.error('Lỗi khi sinh Prompt. Vui lòng thử lại.');
            }
        } finally {
            this.isGenerating = false;
        }
    }
}

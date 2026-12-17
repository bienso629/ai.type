import {
    Component,
    Inject,
    OnInit,
    ChangeDetectionStrategy,
} from '@angular/core';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { Clipboard } from '@angular/cdk/clipboard';
import { ToastrService } from 'ngx-toastr';

interface ScreenplayLine {
    type: string;
    text: string;
}

@Component({
    selector: 'script-dialog',
    template: `
        <div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            svgIcon="heroicons_outline:document-text"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Kịch Bản Tập Phim
                        </h2>
                    </div>
                </div>
                <button mat-icon-button mat-dialog-close type="button" matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 min-h-0">
                <div
                    class="bg-gray-50 border border-gray-200 rounded-lg p-6 font-mono text-sm leading-relaxed text-gray-900 screenplay-container shadow-inner"
                >
                    <div class="screenplay-content">
                        @for (item of parsedLines; track item) {
                            @if (item.type === 'slugline') {
                                <div class="screenplay-slugline">
                                    {{ item.text }}
                                </div>
                            }
                            @if (item.type === 'action') {
                                <div class="screenplay-action">
                                    {{ item.text }}
                                </div>
                            }
                            @if (item.type === 'character') {
                                <div class="screenplay-character">
                                    {{ item.text }}
                                </div>
                            }
                            @if (item.type === 'parenthetical') {
                                <div class="screenplay-parenthetical">
                                    {{ item.text }}
                                </div>
                            }
                            @if (item.type === 'dialogue') {
                                <div class="screenplay-dialogue">
                                    {{ item.text }}
                                </div>
                            }
                            @if (item.type === 'empty') {
                                <div class="screenplay-empty"></div>
                            }
                        }
                    </div>
                </div>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-between gap-3 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <span class="text-[13px] text-gray-500 dark:text-gray-400 truncate">
                    Đã lưu trữ kịch bản thành công
                </span>
                <div class="flex items-center gap-2 shrink-0">
                    <button type="button" mat-button mat-dialog-close>Đóng</button>
                    <button
                        type="button"
                        mat-flat-button
                        [color]="'primary'"
                        (click)="copyToClipboard()"
                    >
                        <mat-icon
                            class="icon-size-4 !text-white"
                            svgIcon="heroicons_outline:clipboard-copy"
                        ></mat-icon>
                        <span class="ml-2">Copy kịch bản</span>
                    </button>
                </div>
            </div>
        </div>
    `,
    styles: [
        `
            .screenplay-container {
                max-width: 100%;
                background-color: #fbfbfb;
                box-shadow: inset 0 2px 4px 0 rgba(0, 0, 0, 0.06);
            }
            .screenplay-content {
                font-family: 'Courier New', Courier, monospace;
                color: #111;
                font-size: 14px;
                line-height: 1.5;
            }
            .screenplay-slugline {
                font-weight: bold;
                text-transform: uppercase;
                margin-top: 1.2rem;
                margin-bottom: 0.4rem;
                text-align: left !important;
            }
            .screenplay-action {
                text-align: left !important;
                margin-top: 0.4rem;
                margin-bottom: 0.4rem;
            }
            .screenplay-character {
                font-weight: bold;
                text-transform: uppercase;
                text-align: left !important;
                margin-left: 35%;
                margin-top: 0.8rem;
                margin-bottom: 0.1rem;
            }
            .screenplay-parenthetical {
                text-align: left !important;
                margin-left: 28%;
                margin-right: 20%;
                margin-top: 0.1rem;
                margin-bottom: 0.1rem;
                color: #555;
            }
            .screenplay-dialogue {
                text-align: left !important;
                margin-left: 20%;
                margin-right: 20%;
                margin-top: 0.1rem;
                margin-bottom: 0.6rem;
            }
            .screenplay-empty {
                height: 0.8rem;
            }
        `,
    ],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ScriptDialog implements OnInit {
    parsedLines: ScreenplayLine[] = [];

    constructor(
        public dialogRef: MatDialogRef<ScriptDialog>,
        @Inject(MAT_DIALOG_DATA)
        public data: { scriptText: string; title: string },
        private clipboard: Clipboard,
        private toastr: ToastrService,
    ) {}

    ngOnInit(): void {
        this.parseScriptText();
    }

    parseScriptText() {
        if (!this.data.scriptText) {
            this.parsedLines = [];
            return;
        }

        // Normalize HTML tags to newlines and plain text
        let processedText = this.data.scriptText || '';

        // 1. Replace br tags with newlines
        processedText = processedText.replace(/<br\s*\/?>/gi, '\n');

        // 2. Replace closing block tags with newlines
        processedText = processedText.replace(
            /<\/p>|<\/div>|<\/h[1-6]>/gi,
            '\n',
        );

        // 3. Strip all other remaining HTML tags
        processedText = processedText.replace(/<\/?[^>]+(>|$)/g, '');

        // 4. Decode HTML entities (e.g. &nbsp; &amp; &lt; &gt; &quot;)
        const doc = new DOMParser().parseFromString(processedText, 'text/html');
        processedText = doc.documentElement.textContent || processedText;

        // 5. Replace all non-breaking spaces and special unicode spaces with normal space
        processedText = processedText.replace(
            /[\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/g,
            ' ',
        );

        // 6. Normalize multiple consecutive spaces and tabs to a single space (while keeping newlines)
        processedText = processedText.replace(/[ \t]+/g, ' ');

        const rawLines = processedText.split('\n');
        this.parsedLines = [];
        let lastType = '';

        for (let line of rawLines) {
            const trimmed = line.trim();
            if (!trimmed) {
                this.parsedLines.push({ type: 'empty', text: '' });
                lastType = ''; // Reset state on blank lines to separate paragraphs correctly
                continue;
            }

            // Remove markdown bold tags and normalize multiple spaces to a single space
            let clean = trimmed
                .replace(/^\*\*|\*\*$/g, '')
                .replace(/\s+/g, ' ')
                .trim();

            // Identify Sluglines
            const isSlugline =
                /^(INT\.|EXT\.|INT\/EXT\.|I\/E\.|CẢNH\s+\d+|PHÂN\s+CẢNH\s+\d+)/i.test(
                    clean,
                ) ||
                /^(INT\s|EXT\s)/i.test(clean) ||
                (clean.toUpperCase() === clean &&
                    (clean.includes(' - ') || clean.includes(' – ')));

            if (isSlugline) {
                this.parsedLines.push({
                    type: 'slugline',
                    text: clean.toUpperCase(),
                });
                lastType = 'slugline';
                continue;
            }

            // Identify Parentheticals
            const isParenthetical =
                clean.startsWith('(') && clean.endsWith(')');
            if (isParenthetical) {
                this.parsedLines.push({ type: 'parenthetical', text: clean });
                lastType = 'parenthetical';
                continue;
            }

            // Identify Character Names
            const isCharacter =
                clean.toUpperCase() === clean &&
                !/[.?!:,]$/.test(clean) &&
                clean.split(/\s+/).length <= 4;

            if (isCharacter && lastType !== 'character') {
                this.parsedLines.push({ type: 'character', text: clean });
                lastType = 'character';
                continue;
            }

            // Identify Dialogue continuation
            if (lastType === 'dialogue' && !isCharacter) {
                const lastItem = this.parsedLines[this.parsedLines.length - 1];
                if (lastItem && lastItem.type === 'dialogue') {
                    lastItem.text += ' ' + clean;
                } else {
                    this.parsedLines.push({ type: 'dialogue', text: clean });
                }
                lastType = 'dialogue';
                continue;
            }

            // Identify Dialogue
            if (lastType === 'character' || lastType === 'parenthetical') {
                this.parsedLines.push({ type: 'dialogue', text: clean });
                lastType = 'dialogue';
                continue;
            }

            // Default: Action
            const lastItem = this.parsedLines[this.parsedLines.length - 1];
            if (lastItem && lastItem.type === 'action') {
                lastItem.text += ' ' + clean;
            } else {
                this.parsedLines.push({ type: 'action', text: clean });
            }
            lastType = 'action';
        }
    }

    copyToClipboard() {
        if (this.data.scriptText) {
            this.clipboard.copy(this.data.scriptText);
            this.toastr.success('Đã copy kịch bản vào clipboard!');
        }
    }
}

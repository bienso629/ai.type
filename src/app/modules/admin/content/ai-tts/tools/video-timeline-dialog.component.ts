import { CommonModule, DecimalPipe } from '@angular/common';
import { TranslocoModule } from '@jsverse/transloco';
import {
    Component,
    OnInit,
    ViewChild,
    ElementRef,
    Inject,
    CUSTOM_ELEMENTS_SCHEMA,
    ChangeDetectorRef,
    NgZone,
    HostListener,
    OnDestroy,
    TemplateRef,
    AfterViewInit,
    Optional,
    ChangeDetectionStrategy,
} from '@angular/core';
import { DomSanitizer, SafeUrl, SafeResourceUrl } from '@angular/platform-browser';
import { GoogleGenAI } from '@google/genai';
import {
    MAT_DIALOG_DATA,
    MatDialogRef,
    MatDialog,
    MatDialogModule,
} from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';

import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import WaveSurfer from 'wavesurfer.js';

import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { MatDividerModule } from '@angular/material/divider';
import {
    DragDropModule,
    CdkDragDrop,
    moveItemInArray,
} from '@angular/cdk/drag-drop';
import {
    ScrollingModule,
    CdkVirtualScrollViewport,
} from '@angular/cdk/scrolling';

import { AddSceneComponent } from './add-scene.component';
import { DirectorModeComponent } from './director-mode.component';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import { FuseConfirmationService } from '@fuse/services/confirmation/confirmation.service';
import { Router, ActivatedRoute } from '@angular/router';
import { Clipboard } from '@angular/cdk/clipboard';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { ProjectStoreService } from 'app/_services/project-store.service';
import { EditScenePromptDialogComponent } from './edit-scene-prompt-dialog.component';
import { GenaiService } from 'app/genai.service';
import { VideoProjectConfigDialogComponent } from './video-project-config-dialog.component';
import { BroadcastPreviewDialogComponent } from './broadcast-preview-dialog.component';
import { CropVideoDialogComponent } from './crop-video-dialog.component';
import { AudioGenerationComponent } from './audio-generation.component';

interface electron {
    selectLocalFile: (filePath: string) => Promise<string>;
}

export interface VideoFrameTemplate {
    id: string;
    name: string;
    aspectRatio: '21:9' | '16:9' | '4:3' | '1:1' | '3:4' | '9:16';
    icon: string;
    bgPath: string;
    maskPath?: string;
    thumbPath: string;
    bgDataUrl?: string;
    thumbDataUrl?: string;
    bgVideoUrl?: string;
    description?: string;
    _thumbBroken?: boolean;
    quad: {
        topLeft: { x: number; y: number };
        topRight: { x: number; y: number };
        bottomRight: { x: number; y: number };
        bottomLeft: { x: number; y: number };
    };
    canvasWidth: number;
    canvasHeight: number;
}

import { getSettings } from 'app/_services/user-settings.service';

@Component({
    selector: 'app-video-timeline-dialog',
    templateUrl: 'video-timeline-dialog.component.html',
    imports: [
        CommonModule,
        DecimalPipe,
        TranslocoModule,
        FormsModule,
        MatDialogModule,
        MatButtonModule,
        MatIconModule,
        MatInputModule,
        DragDropModule,
        ScrollingModule,
        MatProgressSpinnerModule,
        MatTooltipModule,
        MatMenuModule,
        MatDividerModule,
    ],
    styles: [
        `
            input[type='range'].volume-slider {
                -webkit-appearance: none;
                appearance: none;
                background: #27272a;
                height: 6px;
                border-radius: 9999px;
                border: 0 !important;
                outline: none !important;
                box-shadow: none !important;
                cursor: pointer;
            }
            input[type='range'].volume-slider:focus {
                outline: none !important;
                border: 0 !important;
                box-shadow: none !important;
            }
            input[type='range'].volume-slider::-webkit-slider-runnable-track {
                -webkit-appearance: none;
                border: 0 !important;
                outline: none !important;
                box-shadow: none !important;
                background: transparent;
                height: 6px;
            }
            input[type='range'].volume-slider::-webkit-slider-thumb {
                -webkit-appearance: none;
                appearance: none;
                width: 14px;
                height: 14px;
                border-radius: 50%;
                background: #a855f7;
                border: 0 !important;
                outline: none !important;
                box-shadow: 0 0 6px rgba(168, 85, 247, 0.6);
                cursor: pointer;
                margin-top: -4px;
            }
            input[type='range'].volume-slider::-moz-range-track {
                border: 0 !important;
                outline: none !important;
                background: transparent;
                height: 6px;
            }
            input[type='range'].volume-slider::-moz-range-thumb {
                width: 14px;
                height: 14px;
                border-radius: 50%;
                background: #a855f7;
                border: 0 !important;
                outline: none !important;
                box-shadow: 0 0 6px rgba(168, 85, 247, 0.6);
                cursor: pointer;
            }
            select {
                padding-right: 28px !important;
                background-image: url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3e%3cpath stroke='%239ca3af' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='M6 8l4 4 4-4'/%3e%3c/svg%3e") !important;
                background-position: right 6px center !important;
                background-repeat: no-repeat !important;
                background-size: 16px 16px !important;
                -webkit-appearance: none !important;
                -moz-appearance: none !important;
                appearance: none !important;
            }
            select option,
            select optgroup {
                background-color: #171821;
                color: #e5e7eb;
            }
            @keyframes aiSwarmScanY {
                0% {
                    transform: translateY(0%);
                    opacity: 0.25;
                }
                50% {
                    opacity: 0.95;
                }
                100% {
                    transform: translateY(100%);
                    opacity: 0.25;
                }
            }
            @keyframes aiSwarmRipple {
                0% {
                    transform: translate(-50%, -50%) scale(0.35);
                    opacity: 0.75;
                }
                100% {
                    transform: translate(-50%, -50%) scale(2.8);
                    opacity: 0;
                }
            }
            @keyframes aiSwarmSlicePop {
                0% {
                    transform: scaleY(0.15);
                    opacity: 0;
                }
                100% {
                    transform: scaleY(1);
                    opacity: 1;
                }
            }
            @keyframes aiSwarmAurora {
                0% {
                    transform: translateX(-18%) scale(1.05);
                    opacity: 0.45;
                }
                50% {
                    transform: translateX(18%) scale(1.18);
                    opacity: 0.85;
                }
                100% {
                    transform: translateX(-18%) scale(1.05);
                    opacity: 0.45;
                }
            }
            .ai-swarm-aurora {
                animation: aiSwarmAurora 4.8s ease-in-out infinite;
            }
            .ai-swarm-scan-line {
                animation: aiSwarmScanY 2.1s ease-in-out infinite alternate;
            }
            .ai-swarm-ripple {
                animation: aiSwarmRipple 0.7s ease-out forwards;
            }
            .ai-swarm-slice {
                transform-origin: center;
                animation: aiSwarmSlicePop 0.45s ease-out forwards;
            }
            .ai-swarm-cursor {
                transition:
                    transform 620ms cubic-bezier(0.22, 1, 0.36, 1),
                    opacity 260ms ease;
                will-change: transform, opacity;
            }
            .ai-swarm-ghost {
                transition:
                    transform 680ms cubic-bezier(0.22, 1, 0.36, 1),
                    opacity 280ms ease;
                will-change: transform, opacity;
            }
        `,
    ],
    changeDetection: ChangeDetectionStrategy.Eager,
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class VideoTimelineDialogComponent
    implements OnInit, OnDestroy, AfterViewInit
{
    private saveTimeout: any = null;
    private readonly STORAGE_CLIPS_KEY = 'ai_type_video_ready_data';

    // [THÊM BIẾN NÀY] Trạng thái hiển thị Master Prompt
    showMasterPrompt: boolean = true;
    isGeneratingCharacter: boolean = false;

    // --- Frame Templates (Mockup 9:16) ---
    AVAILABLE_FRAMES: VideoFrameTemplate[] = [
        {
            id: 'none',
            name: 'Không dùng khung (Mặc định)',
            aspectRatio: '16:9',
            icon: 'fullscreen',
            bgPath: '',
            maskPath: '',
            thumbPath: '',
            description: 'Phát video toàn màn hình gốc không lồng khung mockup',
            quad: {
                topLeft: { x: 0, y: 0 },
                topRight: { x: 1920, y: 0 },
                bottomRight: { x: 1920, y: 1080 },
                bottomLeft: { x: 0, y: 1080 },
            },
            canvasWidth: 1920,
            canvasHeight: 1080,
        },
        {
            id: 'tiktok_frame_1',
            name: 'TikTok Video Frame No.1 (9:16)',
            aspectRatio: '9:16',
            icon: 'desktop_windows',
            bgPath: 'src/assets/video_frames/tiktok_frame_bg.jpg',
            maskPath: 'src/assets/video_frames/tiktok_frame_mask.png',
            thumbPath: 'src/assets/video_frames/tiktok_frame_thumb.jpg',
            description:
                'Khung bàn làm việc Gaming PC 3D nghiêng TikTok 9:16 chuẩn nghệ thuật',
            quad: {
                topLeft: { x: 380.7, y: 1261.2 },
                topRight: { x: 1964.0, y: 1378.5 },
                bottomRight: { x: 1958.0, y: 2275.0 },
                bottomLeft: { x: 395.7, y: 2376.3 },
            },
            canvasWidth: 2286,
            canvasHeight: 4096,
        },
        {
            id: 'tiktok_frame_2',
            name: 'TikTok Video Frame No.2 (9:16)',
            aspectRatio: '9:16',
            icon: 'tv',
            bgPath: 'src/assets/video_frames/tiktok_frame_2_bg.jpg',
            maskPath: 'src/assets/video_frames/tiktok_frame_2_mask.png',
            thumbPath: 'src/assets/video_frames/tiktok_frame_2_thumb.jpg',
            description:
                'Khung Mockup No.2 TikTok 9:16 sang trọng, phối cảnh chuẩn nét',
            quad: {
                topLeft: { x: 493.0, y: 421.0 },
                topRight: { x: 1794.0, y: 421.0 },
                bottomRight: { x: 1794.0, y: 2589.0 },
                bottomLeft: { x: 505.4, y: 2597.0 },
            },
            canvasWidth: 2286,
            canvasHeight: 4096,
        },
        {
            id: 'youtube_frame_3',
            name: 'YouTube Video Frame No.3 (16:9)',
            aspectRatio: '16:9',
            icon: 'smart_display',
            bgPath: 'src/assets/video_frames/youtube_frame_3_bg.jpg',
            maskPath: 'src/assets/video_frames/youtube_frame_3_mask.png',
            thumbPath: 'src/assets/video_frames/youtube_frame_3_thumb.jpg',
            description:
                'Khung TV phòng khách gia đình YouTube 16:9 siêu nét, không gian ấm cúng',
            quad: {
                topLeft: { x: 1128.0, y: 532.0 },
                topRight: { x: 2970.0, y: 532.0 },
                bottomRight: { x: 2970.0, y: 1581.0 },
                bottomLeft: { x: 1135.5, y: 1588.0 },
            },
            canvasWidth: 4096,
            canvasHeight: 2286,
        },
        {
            id: 'tiktok_frame_4',
            name: 'TikTok Video Frame No.4 (9:16)',
            aspectRatio: '9:16',
            icon: 'stay_current_portrait',
            bgPath: 'src/assets/video_frames/tiktok_frame_4_bg.jpg',
            maskPath: 'src/assets/video_frames/tiktok_frame_4_mask.png',
            thumbPath: 'src/assets/video_frames/tiktok_frame_4_thumb.jpg',
            description:
                'Khung Mockup No.4 TikTok 9:16 phối cảnh 3D nghiêng hiện đại',
            quad: {
                topLeft: { x: 819.0, y: 1012.5 },
                topRight: { x: 1670.5, y: 879.5 },
                bottomRight: { x: 1660.5, y: 2632.5 },
                bottomLeft: { x: 828.0, y: 2546.0 },
            },
            canvasWidth: 2286,
            canvasHeight: 4096,
        },
        {
            id: 'tiktok_frame_5',
            name: 'TikTok Video Frame No.5 (9:16)',
            aspectRatio: '9:16',
            icon: 'mobile_friendly',
            bgPath: 'src/assets/video_frames/tiktok_frame_5_bg.jpg',
            maskPath: 'src/assets/video_frames/tiktok_frame_5_mask.png',
            thumbPath: 'src/assets/video_frames/tiktok_frame_5_thumb.jpg',
            description:
                'Khung Mockup No.5 TikTok 9:16 góc nghiêng nghệ thuật, phối cảnh độc đáo',
            quad: {
                topLeft: { x: 135.0, y: 901.5 },
                topRight: { x: 2234.5, y: 679.0 },
                bottomRight: { x: 2158.5, y: 2329.5 },
                bottomLeft: { x: 200.5, y: 2059.0 },
            },
            canvasWidth: 2286,
            canvasHeight: 4096,
        },
        {
            id: 'tiktok_frame_6',
            name: 'TikTok Video Frame No.6 (9:16)',
            aspectRatio: '9:16',
            icon: 'stay_current_portrait',
            bgPath: 'src/assets/video_frames/tiktok_frame_6_bg.jpg',
            maskPath: 'src/assets/video_frames/tiktok_frame_6_mask.png',
            thumbPath: 'src/assets/video_frames/tiktok_frame_6_thumb.jpg',
            description:
                'Khung Mockup No.6 TikTok 9:16 phối cảnh chuẩn nét từ Group 7',
            quad: {
                topLeft: { x: 589.5, y: 640.5 },
                topRight: { x: 1613.0, y: 640.5 },
                bottomRight: { x: 1613.0, y: 2410.5 },
                bottomLeft: { x: 575.5, y: 2410.5 },
            },
            canvasWidth: 2286,
            canvasHeight: 4096,
        },
        {
            id: 'tiktok_frame_7',
            name: 'TikTok Video Frame No.7 (9:16)',
            aspectRatio: '9:16',
            icon: 'stay_current_portrait',
            bgPath: 'src/assets/video_frames/tiktok_frame_7_bg.jpg',
            maskPath: 'src/assets/video_frames/tiktok_frame_7_mask.png',
            thumbPath: 'src/assets/video_frames/tiktok_frame_7_thumb.jpg',
            description:
                'Khung Mockup No.7 TikTok 9:16 góc nghiêng nghệ thuật từ Group 7.1',
            quad: {
                topLeft: { x: 502.0, y: 779.5 },
                topRight: { x: 1296.5, y: 910.0 },
                bottomRight: { x: 1284.5, y: 2269.0 },
                bottomLeft: { x: 472.5, y: 2216.5 },
            },
            canvasWidth: 2286,
            canvasHeight: 4096,
        },
        {
            id: 'tiktok_frame_8',
            name: 'TikTok Video Frame No.8 (9:16)',
            aspectRatio: '9:16',
            icon: 'stay_current_portrait',
            bgPath: 'src/assets/video_frames/tiktok_frame_8_bg.jpg',
            maskPath: 'src/assets/video_frames/tiktok_frame_8_mask.png',
            thumbPath: 'src/assets/video_frames/tiktok_frame_8_thumb.jpg',
            description:
                'Khung Mockup No.8 TikTok 9:16 phối cảnh góc nghiêng từ Group 8',
            quad: {
                topLeft: { x: 819.0, y: 1214.5 },
                topRight: { x: 2146.0, y: 990.0 },
                bottomRight: { x: 2142.0, y: 2187.5 },
                bottomLeft: { x: 820.0, y: 2048.5 },
            },
            canvasWidth: 2286,
            canvasHeight: 4096,
        },
    ];

    selectedFrame: VideoFrameTemplate | null = null;
    isFrameModalOpen: boolean = false;
    isExportingFrameVideo: boolean = false;
    showGrid: boolean = true;
    frameFilterRatio: 'all' | '16:9' | '9:16' = 'all';

    get currentSelectedVideo(): any {
        if (this.activeVideo) return this.activeVideo;
        if (this.selectedContextData?.video)
            return this.selectedContextData.video;
        if (
            this.activeItem &&
            (this.activeItem.videoUrl ||
                this.getItemType(this.activeItem) === 'video')
        ) {
            return this.activeItem;
        }
        return this.getCurrentVisibleVideo();
    }

    get filteredFrames(): VideoFrameTemplate[] {
        if (this.frameFilterRatio === 'all') {
            return this.AVAILABLE_FRAMES;
        }
        return this.AVAILABLE_FRAMES.filter(
            (frame) =>
                frame.id === 'none' ||
                frame.aspectRatio === this.frameFilterRatio,
        );
    }

    getEffectiveAspectRatio(): string {
        if (
            this.selectedFrame &&
            this.selectedFrame.id !== 'none' &&
            this.selectedFrame.aspectRatio
        ) {
            return this.selectedFrame.aspectRatio;
        }
        return this.projectData?.aspectRatio || '16:9';
    }

    toggleGrid() {
        this.showGrid = !this.showGrid;
    }

    // ==================== CUSTOM VIDEO FRAMES (SVG Upload) ====================
    isUploadingFrame: boolean = false;
    pendingFrameEdit: any = null;
    // Trạng thái chỉnh sửa 4 góc của khung tùy chỉnh có sẵn
    editingFrame: any = null;
    editingFrameOriginalQuad: any = null;
    editingFrameBgDataUrl: string | null = null;
    draggingEditQuadCorner: string | null = null;
    draggingQuadCorner: string | null = null;
    quadCorners: string[] = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];

    // Trạng thái tạo khung SVG bằng AI từ prompt + tệp đính kèm
    isAiSvgModalOpen: boolean = false;
    isGeneratingAiSvg: boolean = false;
    isAiSvgDragOver: boolean = false;
    aiSvgMode: 'artwork' | 'vector' = 'artwork';
    aiSvgStylePreset: string = 'free';
    aiSvgPrompt: string = '';
    aiSvgName: string = '';
    aiSvgAspectRatio: 'auto' | '9:16' | '16:9' = 'auto';
    aiSvgIncludeVideoFrame: boolean = true;
    aiSvgError: string = '';
    aiSvgStatus: string = '';
    readonly aiSvgStylePresets: Array<{
        id: string;
        label: string;
        direction: string;
    }> = [
        {
            id: 'free',
            label: 'Tự do',
            direction: '',
        },
        {
            id: 'stadium',
            label: 'Sân vận động',
            direction:
                'Dramatic night football/sports stadium interior with towering floodlights, lush green turf below, cheering bokeh crowd, glowing metallic accents, and a massive sharp-cornered stadium jumbotron / LED display billboard dominating the center as the video screen.',
        },
        {
            id: 'gaming',
            label: 'Gaming 3D',
            direction:
                'Ultra-detailed 3D moody gaming desk setup with RGB mechanical keyboard, collectible figurines, ambient cyan/purple/blue LED strips, dark wood desk surface, and a sleek bezel-less gaming monitor centered in frame as the video screen.',
        },
        {
            id: 'living_room',
            label: 'Phòng khách TV',
            direction:
                'Cozy cinematic modern living room at night, warm lamp lighting, wooden TV console with popcorn bowl and indoor plants, subtle depth of field, and a large wall-mounted flat-screen smart TV centered in frame as the video screen.',
        },
        {
            id: 'cyberpunk',
            label: 'Cyberpunk Neon',
            direction:
                'Vibrant futuristic cyberpunk rooftop/street studio bathed in electric magenta, cyan, and violet neon lighting, glossy reflections, subtle volumetric mist, holographic side accents, and a bold framed futuristic display screen centered in frame.',
        },
        {
            id: 'podcast',
            label: 'Studio Podcast',
            direction:
                'High-end broadcast podcast/news studio with dark acoustic foam panels, sleek boom microphone on the side, warm amber key light and cool blue rim light, glowing desk edge, and a large crisp studio monitor screen centered in frame.',
        },
        {
            id: 'museum',
            label: 'Bảo tàng nghệ thuật',
            direction:
                'Luxurious classical European art gallery / study room with tall wooden bookshelves, soft daylight streaming from a side window, polished wood paneling, and a grand ornate gilded gold picture frame hanging on the wall as the video screen.',
        },
        {
            id: 'cinema',
            label: 'Rạp chiếu phim',
            direction:
                'Grand atmospheric movie theater with plush dark crimson velvet curtains framing the sides, dramatic warm projector beam haze, subtle bokeh aisle lights, and a huge clean cinema projection screen centered in frame.',
        },
        {
            id: 'luxury',
            label: 'Sang trọng tối giản',
            direction:
                'High-fashion editorial studio backdrop with smooth travertine marble, brushed champagne gold accents, soft natural sunlight shadows, subtle botanical silhouette, and a crisp architectural display panel centered in frame.',
        },
    ];
    aiSvgAttachments: Array<{
        id: string;
        token: string;
        name: string;
        mimeType: string;
        size: number;
        kind: 'image' | 'svg' | 'text';
        dataUrl?: string;
        base64?: string;
        textContent?: string;
        embedMode: 'embed' | 'reference';
    }> = [];
    aiSvgResult: {
        name: string;
        aspectRatio: '9:16' | '16:9';
        canvasWidth: number;
        canvasHeight: number;
        svgText: string;
        bgDataUrl: string;
        quad: {
            topLeft: { x: number; y: number };
            topRight: { x: number; y: number };
            bottomRight: { x: number; y: number };
            bottomLeft: { x: number; y: number };
        };
        detectionMethod: 'ai' | 'chroma' | 'polygon' | 'manual';
    } | null = null;

    openAiSvgModal(): void {
        this.aiSvgError = '';
        this.aiSvgStatus = '';
        this.isAiSvgDragOver = false;
        this.isAiSvgModalOpen = true;
        this.cd.detectChanges();
    }

    closeAiSvgModal(): void {
        this.isAiSvgModalOpen = false;
        this.isAiSvgDragOver = false;
        this.cd.detectChanges();
    }

    onAiSvgFilesSelected(event: Event): void {
        const input = event.target as HTMLInputElement;
        const files = Array.from(input?.files || []);
        if (input) input.value = '';
        if (files.length > 0) {
            void this.addAiSvgFiles(files);
        }
    }

    onAiSvgDragOver(event: DragEvent): void {
        event.preventDefault();
        event.stopPropagation();
        if (!this.isAiSvgDragOver) {
            this.isAiSvgDragOver = true;
            this.cd.detectChanges();
        }
    }

    onAiSvgDragLeave(event: DragEvent): void {
        event.preventDefault();
        event.stopPropagation();
        this.isAiSvgDragOver = false;
        this.cd.detectChanges();
    }

    onAiSvgDrop(event: DragEvent): void {
        event.preventDefault();
        event.stopPropagation();
        this.isAiSvgDragOver = false;
        const files = Array.from(event.dataTransfer?.files || []);
        if (files.length > 0) {
            void this.addAiSvgFiles(files);
        } else {
            this.cd.detectChanges();
        }
    }

    onAiSvgPaste(event: ClipboardEvent): void {
        const items = Array.from(event.clipboardData?.items || []);
        const imageFiles: File[] = [];
        for (const item of items) {
            if (item.kind === 'file' && item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) imageFiles.push(file);
            }
        }
        if (imageFiles.length > 0) {
            void this.addAiSvgFiles(imageFiles);
        }
    }

    private reindexAiSvgTokens(): void {
        let idx = 1;
        for (const att of this.aiSvgAttachments) {
            if (att.kind === 'image' || att.kind === 'svg') {
                att.token = `{{ASSET_${idx++}}}`;
            } else {
                att.token = '';
            }
        }
    }

    removeAiSvgAttachment(id: string): void {
        this.aiSvgAttachments = this.aiSvgAttachments.filter((a) => a.id !== id);
        this.reindexAiSvgTokens();
        this.cd.detectChanges();
    }

    toggleAiSvgEmbedMode(att: {
        kind: 'image' | 'svg' | 'text';
        embedMode: 'embed' | 'reference';
    }): void {
        if (att.kind !== 'image') return;
        att.embedMode = att.embedMode === 'embed' ? 'reference' : 'embed';
        this.cd.detectChanges();
    }

    formatAiSvgFileSize(bytes: number): string {
        if (!bytes || bytes < 1024) return `${bytes || 0} B`;
        if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }

    private readFileAsDataUrl(file: File): Promise<string> {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(reader.error || new Error('Không đọc được tệp'));
            reader.readAsDataURL(file);
        });
    }

    private readImageDimensionsFromDataUrl(
        dataUrl: string,
    ): Promise<{ width: number; height: number } | null> {
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
            img.onerror = () => resolve(null);
            img.src = dataUrl;
        });
    }

    private async addAiSvgFiles(files: File[]): Promise<void> {
        const MAX_FILES = 6;
        for (const file of files) {
            if (this.aiSvgAttachments.length >= MAX_FILES) {
                this.toastr.warning(`Chỉ đính kèm tối đa ${MAX_FILES} tệp cùng lúc.`);
                break;
            }
            const lowerName = (file.name || '').toLowerCase();
            const isSvg = lowerName.endsWith('.svg') || file.type === 'image/svg+xml';
            const isImage =
                !isSvg &&
                (/^image\/(png|jpe?g|webp|gif)$/i.test(file.type) ||
                    /\.(png|jpe?g|webp|gif)$/i.test(lowerName));
            const isText =
                /\.(txt|md|json)$/i.test(lowerName) ||
                /^text\/(plain|markdown)|application\/json$/i.test(file.type);

            try {
                if (isSvg) {
                    if (file.size > 2 * 1024 * 1024) {
                        this.toastr.warning(`Tệp SVG "${file.name}" vượt quá 2MB.`);
                        continue;
                    }
                    const textContent = await file.text();
                    const utf8B64 = btoa(unescape(encodeURIComponent(textContent)));
                    this.aiSvgAttachments.push({
                        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                        token: '',
                        name: file.name || 'template.svg',
                        mimeType: 'image/svg+xml',
                        size: file.size,
                        kind: 'svg',
                        dataUrl: `data:image/svg+xml;base64,${utf8B64}`,
                        base64: utf8B64,
                        textContent,
                        embedMode: 'reference',
                    });
                } else if (isImage) {
                    if (file.size > 8 * 1024 * 1024) {
                        this.toastr.warning(`Ảnh "${file.name}" vượt quá 8MB.`);
                        continue;
                    }
                    const dataUrl = await this.readFileAsDataUrl(file);
                    const mimeMatch = dataUrl.match(/^data:([^;]+);base64,(.*)$/);
                    this.aiSvgAttachments.push({
                        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                        token: '',
                        name: file.name || `image-${this.aiSvgAttachments.length + 1}.png`,
                        mimeType: mimeMatch?.[1] || file.type || 'image/png',
                        size: file.size,
                        kind: 'image',
                        dataUrl,
                        base64: mimeMatch?.[2] || '',
                        embedMode: 'embed',
                    });
                } else if (isText) {
                    if (file.size > 256 * 1024) {
                        this.toastr.warning(`Tệp "${file.name}" vượt quá 256KB.`);
                        continue;
                    }
                    const textContent = await file.text();
                    this.aiSvgAttachments.push({
                        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                        token: '',
                        name: file.name || 'brief.txt',
                        mimeType: file.type || 'text/plain',
                        size: file.size,
                        kind: 'text',
                        textContent,
                        embedMode: 'reference',
                    });
                } else {
                    this.toastr.warning(
                        `Bỏ qua "${file.name}": chỉ hỗ trợ ảnh (PNG/JPG/WEBP/GIF), SVG, TXT, MD, JSON.`,
                    );
                }
            } catch (err: any) {
                this.toastr.warning(`Không đọc được tệp "${file.name}": ${err?.message || err}`);
            }
        }
        this.reindexAiSvgTokens();
        this.cd.detectChanges();
    }

    private extractAiSvgPayload(rawText: string): {
        name?: string;
        aspectRatio?: string;
        quad?: any;
        svg?: string;
    } | null {
        const cleaned = String(rawText || '')
            .replace(/^```(?:json|xml|svg)?\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();
        if (!cleaned) return null;

        try {
            const parsed = JSON.parse(cleaned);
            if (parsed && typeof parsed === 'object') {
                return parsed;
            }
        } catch (_) {}

        const objStart = cleaned.indexOf('{');
        const objEnd = cleaned.lastIndexOf('}');
        if (objStart >= 0 && objEnd > objStart) {
            try {
                const parsed = JSON.parse(cleaned.slice(objStart, objEnd + 1));
                if (parsed && typeof parsed === 'object') {
                    return parsed;
                }
            } catch (_) {}
        }

        const svgMatch = cleaned.match(/<svg[\s\S]*?<\/svg>/i);
        if (svgMatch) {
            return { svg: svgMatch[0] };
        }
        return null;
    }

    private sanitizeGeneratedSvg(
        rawSvg: string,
        width: number,
        height: number,
        assetMap: Record<string, string>,
    ): { svgText: string; doc: Document } | null {
        let svg = String(rawSvg || '').trim();
        if (!svg) return null;

        const svgMatch = svg.match(/<svg[\s\S]*<\/svg>/i);
        if (svgMatch) svg = svgMatch[0];

        // Thay thế placeholder {{ASSET_N}} bằng data URI thực tế
        for (const [token, dataUri] of Object.entries(assetMap)) {
            if (!token || !dataUri) continue;
            svg = svg.split(token).join(dataUri);
        }

        // Gỡ script, foreignObject và handler sự kiện inline để an toàn khi render canvas
        svg = svg
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
            .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

        const parseSvgDoc = (markup: string) =>
            new DOMParser().parseFromString(markup, 'image/svg+xml');

        let doc = parseSvgDoc(svg);
        if (doc.querySelector('parsererror')) {
            // Sửa nhanh ký tự & trần trong text node rồi parse lại
            const fixed = svg.replace(
                /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g,
                '&amp;',
            );
            doc = parseSvgDoc(fixed);
        }
        if (doc.querySelector('parsererror')) return null;

        const svgEl = doc.querySelector('svg');
        if (!svgEl) return null;

        svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        svgEl.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
        svgEl.setAttribute('width', String(width));
        svgEl.setAttribute('height', String(height));
        if (!svgEl.getAttribute('viewBox')) {
            svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);
        }

        // Gỡ mọi đường dẫn ngoài http(s) để tránh lỗi tainted canvas khi xuất JPEG
        for (const el of Array.from(svgEl.querySelectorAll('image, use'))) {
            for (const attr of ['href', 'xlink:href']) {
                const val = el.getAttribute(attr);
                if (val && /^https?:\/\//i.test(val.trim())) {
                    el.removeAttribute(attr);
                }
            }
        }

        const serialized = new XMLSerializer().serializeToString(svgEl);
        return { svgText: serialized, doc };
    }

    private isValidAiQuad(q: any, w: number, h: number): boolean {
        if (!q || !q.topLeft || !q.topRight || !q.bottomRight || !q.bottomLeft) {
            return false;
        }
        const pts = [q.topLeft, q.topRight, q.bottomRight, q.bottomLeft];
        for (const p of pts) {
            const x = Number(p.x);
            const y = Number(p.y);
            if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
            if (x < -1 || y < -1 || x > w + 1 || y > h + 1) return false;
        }
        const normalizedPts = pts.map((p) => ({ x: Number(p.x), y: Number(p.y) }));
        const area = this.polygonArea(normalizedPts);
        const canvasArea = w * h;
        return area >= canvasArea * 0.05 && area <= canvasArea * 0.96;
    }

    private extractTaggedScreenQuad(doc: Document): any | null {
        const el = doc.querySelector('#video-screen, [data-video-screen]');
        if (!el) return null;
        const tag = el.tagName.toLowerCase();
        if (tag === 'polygon') {
            const pts = this.parseSvgPoints(el.getAttribute('points'));
            if (pts.length >= 3) return this.normalizeQuad(this.quadFromPoints(pts));
        } else if (tag === 'rect') {
            const x = parseFloat(el.getAttribute('x') || '0') || 0;
            const y = parseFloat(el.getAttribute('y') || '0') || 0;
            const w = parseFloat(el.getAttribute('width') || '0') || 0;
            const h = parseFloat(el.getAttribute('height') || '0') || 0;
            if (w > 0 && h > 0) {
                return this.normalizeQuad(
                    this.quadFromPoints([
                        { x, y },
                        { x: x + w, y },
                        { x: x + w, y: y + h },
                        { x, y: y + h },
                    ]),
                );
            }
        }
        return null;
    }

    private fitImageToCanvasDataUrl(
        dataUrl: string,
        targetW: number,
        targetH: number,
    ): Promise<string | null> {
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = targetW;
                    canvas.height = targetH;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) {
                        resolve(null);
                        return;
                    }
                    const srcW = img.naturalWidth || targetW;
                    const srcH = img.naturalHeight || targetH;
                    // Cover-crop giữ nguyên tỉ lệ, không bóp méo hình nền
                    const scale = Math.max(targetW / srcW, targetH / srcH);
                    const drawW = srcW * scale;
                    const drawH = srcH * scale;
                    const dx = (targetW - drawW) / 2;
                    const dy = (targetH - drawH) / 2;
                    ctx.fillStyle = '#090b12';
                    ctx.fillRect(0, 0, targetW, targetH);
                    ctx.drawImage(img, dx, dy, drawW, drawH);
                    resolve(canvas.toDataURL('image/jpeg', 0.92));
                } catch (e) {
                    console.warn('[fitImageToCanvasDataUrl] Lỗi:', e);
                    resolve(null);
                }
            };
            img.onerror = () => resolve(null);
            img.src = dataUrl;
        });
    }

    private buildRasterBackedSvg(
        bgDataUrl: string,
        width: number,
        height: number,
        quad: {
            topLeft: { x: number; y: number };
            topRight: { x: number; y: number };
            bottomRight: { x: number; y: number };
            bottomLeft: { x: number; y: number };
        },
    ): string {
        const pts = [
            `${Math.round(quad.topLeft.x)},${Math.round(quad.topLeft.y)}`,
            `${Math.round(quad.topRight.x)},${Math.round(quad.topRight.y)}`,
            `${Math.round(quad.bottomRight.x)},${Math.round(quad.bottomRight.y)}`,
            `${Math.round(quad.bottomLeft.x)},${Math.round(quad.bottomLeft.y)}`,
        ].join(' ');
        return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><image href="${bgDataUrl}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/><polygon id="video-screen" points="${pts}" fill="#00ff00" fill-opacity="0"/></svg>`;
    }

    private async locateScreenQuadWithVision(
        bgDataUrl: string,
        width: number,
        height: number,
    ): Promise<any | null> {
        const m = bgDataUrl.match(/^data:([^;]+);base64,(.*)$/);
        if (!m?.[2]) return null;
        try {
            const resp: any = await this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [
                    {
                        role: 'user',
                        parts: [
                            {
                                text: 'Find the 4 exact corners of the main blank/green/blue display screen (TV, monitor, billboard, picture frame, or placeholder cutout) where a video should be placed. Return ONLY JSON with coordinates normalized on a 0..1000 scale for BOTH x and y:\n{"topLeft":{"x":0,"y":0},"topRight":{"x":0,"y":0},"bottomRight":{"x":0,"y":0},"bottomLeft":{"x":0,"y":0}}',
                            },
                            {
                                inlineData: {
                                    mimeType: m[1] || 'image/jpeg',
                                    data: m[2],
                                },
                            },
                        ],
                    },
                ],
                config: {
                    temperature: 0,
                    maxOutputTokens: 512,
                    responseMimeType: 'application/json',
                    skipTTS: true,
                    maxTurns: 1,
                } as any,
            });
            let rawText = '';
            if (typeof resp === 'string') rawText = resp;
            else if (resp?.text) rawText = typeof resp.text === 'function' ? resp.text() : resp.text;
            else if (resp?.candidates?.[0]?.content?.parts?.[0]?.text) {
                rawText = resp.candidates[0].content.parts[0].text;
            }
            const clean = String(rawText || '').replace(/```json/gi, '').replace(/```/g, '').trim();
            const parsed = JSON.parse(clean);
            if (
                !parsed?.topLeft ||
                !parsed?.topRight ||
                !parsed?.bottomRight ||
                !parsed?.bottomLeft
            ) {
                return null;
            }
            const scalePt = (p: any) => ({
                x: Math.min(width, Math.max(0, Math.round((Number(p.x) / 1000) * width))),
                y: Math.min(height, Math.max(0, Math.round((Number(p.y) / 1000) * height))),
            });
            const candidate = {
                topLeft: scalePt(parsed.topLeft),
                topRight: scalePt(parsed.topRight),
                bottomRight: scalePt(parsed.bottomRight),
                bottomLeft: scalePt(parsed.bottomLeft),
            };
            if (!this.isValidAiQuad(candidate, width, height)) return null;
            return this.normalizeQuad(candidate);
        } catch (err) {
            console.warn('[locateScreenQuadWithVision] Lỗi:', err);
            return null;
        }
    }

    async generateAiSvgFrame(): Promise<void> {
        const userPrompt = this.aiSvgPrompt.trim();
        const preset =
            this.aiSvgStylePresets.find((p) => p.id === this.aiSvgStylePreset) ||
            this.aiSvgStylePresets[0];
        if (
            !userPrompt &&
            this.aiSvgAttachments.length === 0 &&
            (this.aiSvgMode !== 'artwork' || !preset.direction)
        ) {
            this.toastr.warning(
                'Vui lòng nhập prompt mô tả, chọn phong cách hoặc đính kèm ít nhất 1 tệp.',
            );
            return;
        }
        if (this.isGeneratingAiSvg) return;

        this.isGeneratingAiSvg = true;
        this.aiSvgError = '';
        this.aiSvgStatus = 'Đang chuẩn bị dữ liệu video & tệp đính kèm...';
        this.cd.detectChanges();

        try {
            const curVideo = this.currentSelectedVideo;
            let sampleFrameDataUrl = '';
            if (this.aiSvgIncludeVideoFrame && curVideo) {
                if (curVideo.videoUrl) {
                    const seekAt = Math.max(0.2, Math.min(2, (Number(curVideo.duration) || 2) * 0.25));
                    sampleFrameDataUrl = await this.captureVideoThumbnail(curVideo.videoUrl, seekAt);
                }
                if (!sampleFrameDataUrl && curVideo.imageUrl) {
                    const rawImg = String(curVideo.imageUrl);
                    if (rawImg.startsWith('data:image/')) {
                        sampleFrameDataUrl = rawImg;
                    }
                }
            }

            let targetRatio: '9:16' | '16:9';
            if (this.aiSvgAspectRatio === '9:16' || this.aiSvgAspectRatio === '16:9') {
                targetRatio = this.aiSvgAspectRatio;
            } else if (sampleFrameDataUrl) {
                const dims = await this.readImageDimensionsFromDataUrl(sampleFrameDataUrl);
                targetRatio = dims && dims.width >= dims.height ? '16:9' : '9:16';
            } else {
                targetRatio = this.frameFilterRatio === '16:9' ? '16:9' : '9:16';
            }

            const width = targetRatio === '16:9' ? 1920 : 1080;
            const height = targetRatio === '16:9' ? 1080 : 1920;

            const assetMap: Record<string, string> = {};
            const assetNotes: string[] = [];
            const parts: any[] = [];

            let svgContext = '';
            let textContext = '';

            for (const att of this.aiSvgAttachments) {
                if (att.kind === 'image' && att.dataUrl && att.base64) {
                    if (att.embedMode === 'embed' && att.token) {
                        assetMap[att.token] = att.dataUrl;
                        assetNotes.push(
                            `- ${att.token}: "${att.name}" (chế độ NHÚNG — có thể chèn trực tiếp vào SVG bằng <image href="${att.token}" .../>)`,
                        );
                    } else {
                        assetNotes.push(
                            `- "${att.name}" (chế độ THAM CHIẾU — chỉ lấy phong cách/màu sắc/bố cục, KHÔNG chèn thẻ <image>)`,
                        );
                    }
                    parts.push({
                        inlineData: {
                            mimeType: att.mimeType,
                            data: att.base64,
                        },
                    });
                } else if (att.kind === 'svg' && att.textContent) {
                    if (att.token && att.dataUrl) {
                        assetMap[att.token] = att.dataUrl;
                    }
                    svgContext += `\n--- Tệp SVG đính kèm: ${att.name}${att.token ? ` (token ${att.token})` : ''} ---\n${att.textContent.slice(0, 16000)}\n`;
                } else if (att.kind === 'text' && att.textContent) {
                    textContext += `\n--- Tệp nội dung đính kèm: ${att.name} ---\n${att.textContent.slice(0, 8000)}\n`;
                }
            }

            if (sampleFrameDataUrl) {
                const m = sampleFrameDataUrl.match(/^data:([^;]+);base64,(.*)$/);
                if (m?.[2]) {
                    parts.push({
                        inlineData: {
                            mimeType: m[1] || 'image/jpeg',
                            data: m[2],
                        },
                    });
                }
            }

            // ===== CHẾ ĐỘ 1 (MẶC ĐỊNH): SINH ẢNH MOCKUP 3D / NGHỆ THUẬT ĐA SẮC -> ĐÓNG GÓI SVG =====
            if (this.aiSvgMode === 'artwork') {
                const videoHint = curVideo?.prompt
                    ? `Video topic context: "${String(curVideo.prompt).slice(0, 240)}".`
                    : '';
                const artworkPrompt = `Create an ultra-detailed, photorealistic, vivid, rich cinematic ${targetRatio} video mockup background scene (${width}x${height} aspect ratio).
${preset.direction ? `Art direction preset: ${preset.direction}` : ''}
${userPrompt ? `User creative prompt: "${userPrompt}"` : 'Design a stunning, rich, colorful environment that naturally matches the attached reference images and video mood.'}
${videoHint}
${textContext ? `Additional design notes:\n${textContext.slice(0, 2000)}` : ''}
${sampleFrameDataUrl ? 'The last attached image is a frame from the target video — harmonize the surrounding lighting, color palette, and mood with that video.' : ''}
${this.aiSvgAttachments.some((a) => a.kind === 'image') ? 'Incorporate the style, props, colors, or branding/logos from the attached image(s) naturally onto the surrounding environment/frame/desk/wall (do NOT place them on the green screen surface).' : ''}

CRITICAL TECHNICAL REQUIREMENTS FOR VIDEO MOCKUP MASKING:
- Inside this rich cinematic scene, feature ONE large, prominent, cleanly framed display screen (e.g., monitor, TV, LED billboard, stadium jumbotron, ornate picture frame, or floating glass screen) occupying roughly 45% to 75% of the image area.
- The entire inner surface of that display screen MUST be filled with a 100% FLAT, SOLID, UNIFORM PURE BRIGHT CHROMA GREEN (#00FF00) with crisp sharp straight edges and four clearly defined corners (slight natural 3D perspective is welcome, but straight edges!).
- ABSOLUTELY NO text, NO logos, NO icons, NO watermarks, NO reflections, NO glare, NO shadows, NO gradients, NO hands, NO objects overlapping inside that solid #00FF00 green screen area.
- Make everything OUTSIDE the #00FF00 screen extraordinarily rich, colorful, atmospheric, textured, cinematic, and visually diverse — NOT flat vector clipart, NOT simple icon shapes! Use real depth of field, volumetric lighting, rich materials, and compelling props/scenery.
- No extra random UI borders or watermarks on the image edges.`;

                const imageParts = [{ text: artworkPrompt }, ...parts];

                this.aiSvgStatus = 'AI đang vẽ bối cảnh khung mockup 3D nghệ thuật...';
                this.cd.detectChanges();

                const imgResp: any = await this._genaiService.generateContent({
                    model: 'gemini-3.1-flash-image-preview',
                    contents: [{ role: 'user', parts: imageParts }],
                    config: {
                        aspectRatio: targetRatio,
                        responseModalities: ['IMAGE'],
                        imageConfig: {
                            aspectRatio: targetRatio,
                            imageSize: '2K',
                        },
                    } as any,
                });

                let generatedDataUrl = '';
                const respParts = imgResp?.candidates?.[0]?.content?.parts || [];
                for (const p of respParts) {
                    if (p?.inlineData?.data) {
                        const mime = p.inlineData.mimeType || 'image/png';
                        generatedDataUrl = `data:${mime};base64,${p.inlineData.data}`;
                        break;
                    }
                }
                if (!generatedDataUrl) {
                    throw new Error(
                        'Model sinh ảnh không trả về hình ảnh. Kiểm tra cấu hình AI tạo ảnh trong Cài đặt hoặc chuyển sang chế độ Vector SVG thuần.',
                    );
                }

                this.aiSvgStatus = 'Đang chuẩn hóa kích thước & tự động dò 4 góc màn hình...';
                this.cd.detectChanges();

                const bgDataUrl = await this.fitImageToCanvasDataUrl(generatedDataUrl, width, height);
                if (!bgDataUrl) {
                    throw new Error('Không thể xử lý ảnh khung vừa tạo.');
                }

                let finalQuad: any = null;
                let detectionMethod: 'ai' | 'chroma' | 'polygon' | 'manual' = 'manual';

                const chroma = await this.detectGreenScreenQuad(bgDataUrl, width, height);
                if (chroma) {
                    finalQuad = chroma.quad;
                    detectionMethod = 'chroma';
                } else {
                    this.aiSvgStatus = 'Đang nhờ AI Vision định vị 4 góc màn hình...';
                    this.cd.detectChanges();
                    const visionQuad = await this.locateScreenQuadWithVision(bgDataUrl, width, height);
                    if (visionQuad) {
                        finalQuad = visionQuad;
                        detectionMethod = 'ai';
                    } else {
                        finalQuad = this.getDefaultQuad(width, height);
                        detectionMethod = 'manual';
                    }
                }

                const svgText = this.buildRasterBackedSvg(bgDataUrl, width, height, finalQuad);
                const fallbackName =
                    preset.id !== 'free'
                        ? `Khung ${preset.label}`
                        : (userPrompt ? userPrompt.slice(0, 36) : 'Khung AI 3D');
                const frameName = (this.aiSvgName.trim() || fallbackName).slice(0, 120);

                this.aiSvgResult = {
                    name: frameName,
                    aspectRatio: targetRatio,
                    canvasWidth: width,
                    canvasHeight: height,
                    svgText,
                    bgDataUrl,
                    quad: finalQuad,
                    detectionMethod,
                };
                this.aiSvgStatus = '';
                this.toastr.success(`Đã tạo khung mockup "${frameName}"!`);
                return;
            }

            // ===== CHẾ ĐỘ 2: VECTOR SVG THUẦN (CHỈNH SỬA ĐỒ HỌA VECTOR) =====

            const videoDesc = curVideo
                ? `Video đang chọn: thời lượng ${Number(curVideo.duration || 0).toFixed(1)}s${curVideo.prompt ? `, nội dung: "${String(curVideo.prompt).slice(0, 300)}"` : ''}.`
                : 'Không có metadata video cụ thể.';

            const instruction = `Hãy thiết kế MỘT khung Mockup Video SVG hoàn chỉnh, đẹp mắt, sắc nét và đúng tỉ lệ ${targetRatio} (${width}x${height}).

${videoDesc}
${sampleFrameDataUrl ? 'Ảnh cuối cùng trong danh sách ảnh đính kèm là khung hình mẫu trích từ chính video đang chọn — hãy phối màu, ánh sáng và bố cục hài hòa với video này.' : ''}
${userPrompt ? `Yêu cầu thiết kế của người dùng:\n"""${userPrompt}"""` : 'Người dùng không nhập prompt riêng — hãy thiết kế khung đẹp phù hợp nhất với các tệp đính kèm và khung hình video.'}
${this.aiSvgName.trim() ? `Tên khung mong muốn: "${this.aiSvgName.trim()}".` : ''}
${assetNotes.length > 0 ? `\nDanh sách tệp ảnh đính kèm:\n${assetNotes.join('\n')}` : ''}
${svgContext ? `\nSVG tham khảo / chỉnh sửa:${svgContext}` : ''}
${textContext ? `\nGhi chú / yêu cầu bổ sung từ tệp văn bản:${textContext}` : ''}

QUY TẮC BẮT BUỘC:
1. Chỉ trả về đúng JSON hợp lệ theo schema:
{
  "name": "Tên ngắn gọn của khung (<= 60 ký tự)",
  "aspectRatio": "${targetRatio}",
  "canvasWidth": ${width},
  "canvasHeight": ${height},
  "quad": {
    "topLeft": { "x": number, "y": number },
    "topRight": { "x": number, "y": number },
    "bottomRight": { "x": number, "y": number },
    "bottomLeft": { "x": number, "y": number }
  },
  "svg": "<svg xmlns=\\"http://www.w3.org/2000/svg\\" width=\\"${width}\\" height=\\"${height}\\" viewBox=\\"0 0 ${width} ${height}\\">...</svg>"
}
2. Thẻ <svg> bắt buộc kích thước đúng ${width}x${height}, viewBox="0 0 ${width} ${height}".
3. BẮT BUỘC vẽ vùng màn hình lồng video bằng một thẻ <polygon id="video-screen" fill="#00ff00" points="x1,y1 x2,y2 x3,y3 x4,y4" /> (hoặc <rect id="video-screen" fill="#00ff00" ... />) khớp CHÍNH XÁC với 4 tọa độ trong trường "quad". Không đặt chữ/sticker/hình đè che kín bên trong vùng màn hình #video-screen; mọi họa tiết, tiêu đề, badge, logo đặt ở phần khung bao quanh.
4. Vùng màn hình video nên rộng và rõ (chiếm khoảng 50% đến 85% chiều rộng/chiều cao phù hợp bố cục ${targetRatio}).
5. TUYỆT ĐỐI KHÔNG dùng URL ngoài (http/https), KHÔNG dùng <script>, KHÔNG dùng <foreignObject>. Chỉ dùng vector SVG thuần (gradient, filter glow/shadow nhẹ, path, shape, text) và các placeholder {{ASSET_N}} được phép nhúng ở trên (nếu có).
6. Không chèn base64 thật vào SVG — chỉ dùng đúng chuỗi token {{ASSET_N}} trong thuộc tính href nếu muốn nhúng ảnh đó.`;

            parts.unshift({ text: instruction });

            this.aiSvgStatus = 'AI đang phác thảo và vẽ khung SVG...';
            this.cd.detectChanges();

            const response: any = await this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts }],
                config: {
                    maxOutputTokens: 16384,
                    temperature: 0.4,
                    responseMimeType: 'application/json',
                    skipTTS: true,
                    maxTurns: 1,
                    systemInstruction:
                        'Bạn là chuyên gia thiết kế khung mockup video SVG cao cấp (TikTok 9:16 & YouTube 16:9). Luôn trả về JSON đúng cấu trúc chứa SVG sạch, thẩm mỹ và vùng #video-screen khớp chính xác với quad.',
                } as any,
            });

            let rawText = '';
            if (typeof response === 'string') {
                rawText = response;
            } else if (response?.text) {
                rawText = typeof response.text === 'function' ? response.text() : response.text;
            } else if (response?.candidates?.[0]?.content?.parts?.length) {
                rawText = response.candidates[0].content.parts
                    .map((p: any) => p?.text || '')
                    .join('\n');
            }

            const payload = this.extractAiSvgPayload(rawText);
            if (!payload?.svg) {
                throw new Error('AI không trả về mã SVG hợp lệ. Hãy thử lại hoặc mô tả rõ hơn.');
            }

            this.aiSvgStatus = 'Đang dựng bản xem trước và nhận diện 4 góc màn hình...';
            this.cd.detectChanges();

            const sanitized = this.sanitizeGeneratedSvg(payload.svg, width, height, assetMap);
            if (!sanitized) {
                throw new Error('Mã SVG AI sinh ra bị lỗi cú pháp XML. Vui lòng bấm Tạo lại.');
            }

            const bgDataUrl = await this.rasterizeSvgToJpeg(sanitized.svgText, width, height);
            if (!bgDataUrl) {
                throw new Error('Không thể render bản xem trước từ SVG vừa tạo.');
            }

            let finalQuad: any = null;
            let detectionMethod: 'ai' | 'chroma' | 'polygon' | 'manual' = 'manual';

            if (this.isValidAiQuad(payload.quad, width, height)) {
                finalQuad = this.normalizeQuad({
                    topLeft: {
                        x: Math.round(Number(payload.quad.topLeft.x)),
                        y: Math.round(Number(payload.quad.topLeft.y)),
                    },
                    topRight: {
                        x: Math.round(Number(payload.quad.topRight.x)),
                        y: Math.round(Number(payload.quad.topRight.y)),
                    },
                    bottomRight: {
                        x: Math.round(Number(payload.quad.bottomRight.x)),
                        y: Math.round(Number(payload.quad.bottomRight.y)),
                    },
                    bottomLeft: {
                        x: Math.round(Number(payload.quad.bottomLeft.x)),
                        y: Math.round(Number(payload.quad.bottomLeft.y)),
                    },
                });
                detectionMethod = 'ai';
            } else {
                const tagged = this.extractTaggedScreenQuad(sanitized.doc);
                if (tagged) {
                    finalQuad = tagged;
                    detectionMethod = 'polygon';
                } else {
                    const extracted = this.extractQuadFromSvgDoc(sanitized.doc);
                    if (extracted) {
                        finalQuad = extracted;
                        detectionMethod = 'polygon';
                    } else {
                        const chroma = await this.detectGreenScreenQuad(bgDataUrl, width, height);
                        if (chroma) {
                            finalQuad = chroma.quad;
                            detectionMethod = 'chroma';
                        } else {
                            finalQuad = this.getDefaultQuad(width, height);
                            detectionMethod = 'manual';
                        }
                    }
                }
            }

            const frameName = (this.aiSvgName.trim() || String(payload.name || '').trim() || 'Khung AI SVG').slice(0, 120);
            this.aiSvgResult = {
                name: frameName,
                aspectRatio: targetRatio,
                canvasWidth: width,
                canvasHeight: height,
                svgText: sanitized.svgText,
                bgDataUrl,
                quad: finalQuad,
                detectionMethod,
            };
            this.aiSvgStatus = '';
            this.toastr.success(`Đã tạo khung SVG "${frameName}"!`);
        } catch (err: any) {
            console.error('[generateAiSvgFrame] Lỗi:', err);
            this.aiSvgError = err?.message || String(err);
            this.aiSvgStatus = '';
            this.toastr.error(`Lỗi tạo khung SVG: ${this.aiSvgError}`);
        } finally {
            this.isGeneratingAiSvg = false;
            this.cd.detectChanges();
        }
    }

    getAiSvgPreviewHeight(): number {
        const r = this.aiSvgResult;
        if (!r || !r.canvasWidth) return 320;
        const maxW = 280;
        const maxH = 380;
        const h = (maxW * r.canvasHeight) / r.canvasWidth;
        return Math.round(Math.min(h, maxH));
    }

    getAiSvgPreviewWidth(): number {
        const r = this.aiSvgResult;
        if (!r || !r.canvasHeight) return 280;
        const h = this.getAiSvgPreviewHeight();
        return Math.round((h * r.canvasWidth) / r.canvasHeight);
    }

    getAiSvgPreviewPolygonPoints(): string {
        const q = this.aiSvgResult?.quad;
        if (!q) return '';
        return [
            `${q.topLeft?.x ?? 0},${q.topLeft?.y ?? 0}`,
            `${q.topRight?.x ?? 0},${q.topRight?.y ?? 0}`,
            `${q.bottomRight?.x ?? 0},${q.bottomRight?.y ?? 0}`,
            `${q.bottomLeft?.x ?? 0},${q.bottomLeft?.y ?? 0}`,
        ].join(' ');
    }

    downloadSvgText(svgText?: string, name?: string): void {
        if (!svgText) return;
        const safeName =
            String(name || 'ai-video-frame')
                .toLowerCase()
                .replace(/[^a-z0-9-_]+/gi, '-')
                .replace(/^-+|-+$/g, '') || 'ai-video-frame';
        const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeName}.svg`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    applyAiSvgToPendingEdit(): void {
        const r = this.aiSvgResult;
        if (!r) return;
        this.pendingFrameEdit = {
            name: r.name,
            aspectRatio: r.aspectRatio,
            canvasWidth: r.canvasWidth,
            canvasHeight: r.canvasHeight,
            bgDataUrl: r.bgDataUrl,
            quad: {
                topLeft: { ...r.quad.topLeft },
                topRight: { ...r.quad.topRight },
                bottomRight: { ...r.quad.bottomRight },
                bottomLeft: { ...r.quad.bottomLeft },
            },
            autoDetected: r.detectionMethod !== 'manual',
            detectionMethod: r.detectionMethod,
            svgText: r.svgText,
        };
        this.isAiSvgModalOpen = false;
        this.cd.detectChanges();
    }

    startSvgFrameUpload() {
        this.customSvgInput?.nativeElement.click();
    }

    cancelPendingFrame() {
        this.pendingFrameEdit = null;
        this.draggingQuadCorner = null;
        this.cd.detectChanges();
    }

    async onCustomSvgSelected(event: Event) {
        const input = event.target as HTMLInputElement;
        const file = input?.files?.[0];
        input.value = '';
        if (!file) return;
        if (!/\.svg$/i.test(file.name)) {
            this.toastr.error('Vui lòng chọn tệp có đuôi .svg');
            return;
        }
        if (file.size > 15 * 1024 * 1024) {
            this.toastr.error('Tệp SVG quá lớn (tối đa 15MB)');
            return;
        }
        this.isUploadingFrame = true;
        this.cd.detectChanges();
        try {
            const svgText = await file.text();
            const parsed = this.parseSvgFrameTemplate(svgText);
            if (!parsed) throw new Error('Không đọc được kích thước nội tại của SVG');
            const bgDataUrl = await this.rasterizeSvgToJpeg(parsed.svgText, parsed.width, parsed.height);
            if (!bgDataUrl) throw new Error('Không vẽ được nền từ SVG (ảnh trong SVG cần nhúng dạng data URI)');
            // Uu tien quet chroma green-screen tren anh da render, sau do moi toi polygon trang trong SVG
            const chroma = await this.detectGreenScreenQuad(bgDataUrl, parsed.width, parsed.height);
            let finalQuad = parsed.quad;
            let detectionMethod: 'chroma' | 'polygon' | 'manual' = 'manual';
            if (chroma) {
                finalQuad = chroma.quad;
                detectionMethod = 'chroma';
            } else if (parsed.autoDetected) {
                detectionMethod = 'polygon';
            }
            this.pendingFrameEdit = {
                name: file.name.replace(/\.svg$/i, '').slice(0, 120),
                aspectRatio: parsed.width >= parsed.height ? '16:9' : '9:16',
                canvasWidth: parsed.width,
                canvasHeight: parsed.height,
                bgDataUrl: bgDataUrl,
                quad: finalQuad,
                autoDetected: detectionMethod !== 'manual',
                detectionMethod: detectionMethod,
            };
            this.isUploadingFrame = false;
            this.cd.detectChanges();
        } catch (err: any) {
            console.error('[onCustomSvgSelected] Lỗi:', err);
            this.toastr.error(`Lỗi đọc SVG: ${err?.message || err}`);
            this.isUploadingFrame = false;
            this.cd.detectChanges();
        }
    }

    private parseSvgFrameTemplate(svgText: string) {
        const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
        const svgEl = doc.querySelector('svg');
        if (!svgEl) return null;
        let width = parseFloat(svgEl.getAttribute('width') || '');
        let height = parseFloat(svgEl.getAttribute('height') || '');
        if (!width || !height) {
            const vb = (svgEl.getAttribute('viewBox') || '')
                .split(/[\s,]+/)
                .map(Number)
                .filter((n) => !isNaN(n));
            if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
                width = vb[2];
                height = vb[3];
            }
        }
        if (!width || !height) return null;
        const MAX_DIM = 4096;
        const MAX_AREA = 16000000;
        let scale = 1;
        if (width > MAX_DIM || height > MAX_DIM) {
            scale = Math.min(MAX_DIM / width, MAX_DIM / height);
        }
        if (width * height * scale * scale > MAX_AREA) {
            scale = Math.min(scale, Math.sqrt(MAX_AREA / (width * height)));
        }
        width = Math.max(64, Math.round(width * scale));
        height = Math.max(64, Math.round(height * scale));
        const detected = this.extractQuadFromSvgDoc(doc);
        return {
            svgText: svgText,
            width: width,
            height: height,
            quad: detected || this.getDefaultQuad(width, height),
            autoDetected: !!detected,
        };
    }

    private getDefaultQuad(width: number, height: number) {
        return {
            topLeft: { x: Math.round(width * 0.2), y: Math.round(height * 0.2) },
            topRight: { x: Math.round(width * 0.8), y: Math.round(height * 0.2) },
            bottomRight: { x: Math.round(width * 0.8), y: Math.round(height * 0.8) },
            bottomLeft: { x: Math.round(width * 0.2), y: Math.round(height * 0.8) },
        };
    }

    private extractQuadFromSvgDoc(doc: Document) {
        let best: { pts: { x: number; y: number }[]; area: number } | null = null;
        for (const p of Array.from(doc.querySelectorAll('polygon'))) {
            if (!this.isWhiteFill(this.getElementFill(p))) continue;
            const pts = this.parseSvgPoints(p.getAttribute('points'));
            if (pts.length < 3) continue;
            const area = this.polygonArea(pts);
            if (!best || area > best.area) best = { pts: pts, area: area };
        }
        for (const r of Array.from(doc.querySelectorAll('rect'))) {
            if (!this.isWhiteFill(this.getElementFill(r))) continue;
            const x = parseFloat(r.getAttribute('x') || '0') || 0;
            const y = parseFloat(r.getAttribute('y') || '0') || 0;
            const w = parseFloat(r.getAttribute('width') || '0') || 0;
            const h = parseFloat(r.getAttribute('height') || '0') || 0;
            if (w <= 0 || h <= 0) continue;
            const area = w * h;
            const pts = [
                { x: x, y: y },
                { x: x + w, y: y },
                { x: x + w, y: y + h },
                { x: x, y: y + h },
            ];
            if (!best || area > best.area) best = { pts: pts, area: area };
        }
        if (!best) return null;
        return this.normalizeQuad(this.quadFromPoints(best.pts));
    }

    private getElementFill(el: Element): string | null {
        const attr = el.getAttribute('fill');
        if (attr) return attr;
        const style = el.getAttribute('style') || '';
        const m = style.match(/fill\s*:\s*([^;]+)/i);
        return m ? m[1].trim() : null;
    }

    private isWhiteFill(fill: string | null): boolean {
        if (!fill) return false;
        const f = fill.trim().toLowerCase().replace(/\s+/g, '');
        return (
            f === 'white' ||
            f === '#fff' ||
            f === '#ffffff' ||
            f === 'rgb(255,255,255)'
        );
    }

    private parseSvgPoints(pointsAttr: string | null): { x: number; y: number }[] {
        if (!pointsAttr) return [];
        const nums = pointsAttr
            .trim()
            .split(/[\s,]+/)
            .map(Number)
            .filter((n) => !isNaN(n));
        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i + 1 < nums.length; i += 2) {
            pts.push({ x: nums[i], y: nums[i + 1] });
        }
        return pts;
    }

    private polygonArea(pts: { x: number; y: number }[]): number {
        let area = 0;
        for (let i = 0; i < pts.length; i++) {
            const a = pts[i];
            const b = pts[(i + 1) % pts.length];
            area += a.x * b.y - b.x * a.y;
        }
        return Math.abs(area) / 2;
    }

    private quadFromPoints(pts: { x: number; y: number }[]) {
        if (pts.length === 4) {
            return {
                topLeft: pts[0],
                topRight: pts[1],
                bottomRight: pts[2],
                bottomLeft: pts[3],
            };
        }
        const xs = pts.map((p) => p.x);
        const ys = pts.map((p) => p.y);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        return {
            topLeft: { x: minX, y: minY },
            topRight: { x: maxX, y: minY },
            bottomRight: { x: maxX, y: maxY },
            bottomLeft: { x: minX, y: maxY },
        };
    }

    private normalizeQuad(quad: {
        topLeft: { x: number; y: number };
        topRight: { x: number; y: number };
        bottomRight: { x: number; y: number };
        bottomLeft: { x: number; y: number };
    }) {
        const pts = [quad.topLeft, quad.topRight, quad.bottomRight, quad.bottomLeft];
        const sorted = [...pts].sort((a, b) => a.y - b.y);
        const top = [sorted[0], sorted[1]].sort((a, b) => a.x - b.x);
        const bottom = [sorted[2], sorted[3]].sort((a, b) => a.x - b.x);
        return {
            topLeft: top[0],
            topRight: top[1],
            bottomRight: bottom[1],
            bottomLeft: bottom[0],
        };
    }

    /**
     * Quet chroma key: tim vung man hinh xanh (green screen) lien thong lon nhat
     * tren anh da rasterize, sau do suy ra 4 goc perspective:
     * - Gan nhan lien thong (connected component) de bo qua cac chi tiet xanh nho
     * - Noi suy duong bien trai/phai bang least-squares de dinh vi 4 goc chinh xac
     * Tra ve null neu khong tim thay vung xanh dang tin cay.
     */
    private detectGreenScreenQuad(
        dataUrl: string,
        canvasW: number,
        canvasH: number
    ): Promise<{ quad: any; coverage: number } | null> {
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                try {
                    // Quet o do phan giai giam (canh dai nhat 512px) de nhanh va giam soi phan giai
                    const scale = Math.min(1, 512 / Math.max(1, Math.max(canvasW, canvasH)));
                    const w = Math.max(8, Math.round(canvasW * scale));
                    const h = Math.max(8, Math.round(canvasH * scale));
                    const c = document.createElement('canvas');
                    c.width = w;
                    c.height = h;
                    const ctx = c.getContext('2d', { willReadFrequently: true });
                    if (!ctx) {
                        resolve(null);
                        return;
                    }
                    ctx.drawImage(img, 0, 0, w, h);
                    const data = ctx.getImageData(0, 0, w, h).data;
                    // Danh dau pixel xanh chroma: G cao, R/B thap ro lech, chiu dai sang toi
                    const mask = new Uint8Array(w * h);
                    let greenTotal = 0;
                    for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
                        const r = data[p];
                        const g = data[p + 1];
                        const b = data[p + 2];
                        const a = data[p + 3];
                        if (a >= 40 && g >= 80 && g - Math.max(r, b) >= 60 && g / (Math.max(r, b) + 1) >= 1.8) {
                            mask[i] = 1;
                            greenTotal++;
                        }
                    }
                    if (greenTotal < w * h * 0.01) {
                        resolve(null);
                        return;
                    }
                    // Connected component (BFS 4 huong) tim mam xanh lon nhat
                    const labels = new Int32Array(w * h);
                    let bestId = 0;
                    let bestSize = 0;
                    let labelId = 0;
                    const stack = new Int32Array(w * h);
                    for (let i = 0; i < mask.length; i++) {
                        if (!mask[i] || labels[i]) continue;
                        labelId++;
                        let size = 0;
                        let sp = 0;
                        stack[sp++] = i;
                        labels[i] = labelId;
                        while (sp > 0) {
                            const cur = stack[--sp];
                            size++;
                            const cx = cur % w;
                            const cy = (cur - cx) / w;
                            if (cx > 0 && mask[cur - 1] && !labels[cur - 1]) {
                                labels[cur - 1] = labelId;
                                stack[sp++] = cur - 1;
                            }
                            if (cx < w - 1 && mask[cur + 1] && !labels[cur + 1]) {
                                labels[cur + 1] = labelId;
                                stack[sp++] = cur + 1;
                            }
                            if (cy > 0 && mask[cur - w] && !labels[cur - w]) {
                                labels[cur - w] = labelId;
                                stack[sp++] = cur - w;
                            }
                            if (cy < h - 1 && mask[cur + w] && !labels[cur + w]) {
                                labels[cur + w] = labelId;
                                stack[sp++] = cur + w;
                            }
                        }
                        if (size > bestSize) {
                            bestSize = size;
                            bestId = labelId;
                        }
                    }
                    if (bestSize < w * h * 0.015) {
                        resolve(null);
                        return;
                    }
                    const coverage = bestSize / (w * h);
                    if (coverage > 0.92) {
                        resolve(null);
                        return;
                    }
                    // Thong ke bien theo hang (trai/phai) va theo cot (tren/duoi)
                    const rowLeft = new Int32Array(h).fill(-1);
                    const rowRight = new Int32Array(h).fill(-1);
                    const colTop = new Int32Array(w).fill(-1);
                    const colBottom = new Int32Array(w).fill(-1);
                    let top = -1;
                    let bottom = -1;
                    let left = -1;
                    let right = -1;
                    for (let y = 0; y < h; y++) {
                        const base = y * w;
                        for (let x = 0; x < w; x++) {
                            if (labels[base + x] !== bestId) continue;
                            if (rowLeft[y] === -1) rowLeft[y] = x;
                            rowRight[y] = x;
                            if (colTop[x] === -1) colTop[x] = y;
                            colBottom[x] = y;
                        }
                        if (rowLeft[y] !== -1) {
                            if (top === -1) top = y;
                            bottom = y;
                        }
                    }
                    for (let x = 0; x < w; x++) {
                        if (colTop[x] !== -1) {
                            if (left === -1) left = x;
                            right = x;
                        }
                    }
                    if (top < 0 || bottom <= top || left < 0 || right <= left) {
                        resolve(null);
                        return;
                    }
                    // Hop quy duong bien bang least-squares + loai diem ngoai lai (toi da 3 vong)
                    const fitLine = (
                        idxFrom: number,
                        idxTo: number,
                        getVal: (i: number) => number,
                        isMissing: (i: number) => boolean
                    ) => {
                        let active: number[] = [];
                        for (let i = idxFrom; i <= idxTo; i++) {
                            if (!isMissing(i)) active.push(i);
                        }
                        let fit: { a: number; b: number } | null = null;
                        for (let round = 0; round < 3; round++) {
                            const n = active.length;
                            if (n < 4) return null;
                            let si = 0;
                            let sv = 0;
                            let sii = 0;
                            let siv = 0;
                            for (const i of active) {
                                const v = getVal(i);
                                si += i;
                                sv += v;
                                sii += i * i;
                                siv += i * v;
                            }
                            const denom = n * sii - si * si;
                            if (denom === 0) {
                                fit = { a: 0, b: sv / n };
                            } else {
                                const a = (n * siv - si * sv) / denom;
                                fit = { a: a, b: (sv - a * si) / n };
                            }
                            const kept: number[] = [];
                            for (const i of active) {
                                if (Math.abs(getVal(i) - (fit.a * i + fit.b)) <= 3) kept.push(i);
                            }
                            if (kept.length === active.length) break;
                            active = kept;
                        }
                        return fit;
                    };
                    // Cat bo 10% moi dau tran de loai vung cong cua goc (bien chuyen tiep giua 2 canh ke)
                    const trimH = Math.max(2, Math.round((bottom - top) * 0.1));
                    const trimW = Math.max(2, Math.round((right - left) * 0.1));
                    const edgeLeft = fitLine(
                        top + trimH,
                        bottom - trimH,
                        (y) => rowLeft[y],
                        (y) => rowLeft[y] === -1
                    );
                    const edgeRight = fitLine(
                        top + trimH,
                        bottom - trimH,
                        (y) => rowRight[y],
                        (y) => rowRight[y] === -1
                    );
                    const edgeTop = fitLine(
                        left + trimW,
                        right - trimW,
                        (x) => colTop[x],
                        (x) => colTop[x] === -1
                    );
                    const edgeBottom = fitLine(
                        left + trimW,
                        right - trimW,
                        (x) => colBottom[x],
                        (x) => colBottom[x] === -1
                    );
                    if (!edgeLeft || !edgeRight || !edgeTop || !edgeBottom) {
                        resolve(null);
                        return;
                    }
                    // Giao duong thang: canh dung x = aV*y + bV va canh nam y = aH*x + bH
                    const intersect = (
                        v: { a: number; b: number },
                        hLine: { a: number; b: number }
                    ) => {
                        const denom = 1 - v.a * hLine.a;
                        if (Math.abs(denom) < 1e-6) return null;
                        const x = (v.a * hLine.b + v.b) / denom;
                        const y = (hLine.a * v.b + hLine.b) / denom;
                        return { x: x, y: y };
                    };
                    const cTL = intersect(edgeLeft, edgeTop);
                    const cTR = intersect(edgeRight, edgeTop);
                    const cBR = intersect(edgeRight, edgeBottom);
                    const cBL = intersect(edgeLeft, edgeBottom);
                    if (!cTL || !cTR || !cBR || !cBL) {
                        resolve(null);
                        return;
                    }
                    const clampPt = (pt: { x: number; y: number }) => ({
                        x: Math.min(canvasW, Math.max(0, Math.round(pt.x / scale))),
                        y: Math.min(canvasH, Math.max(0, Math.round(pt.y / scale))),
                    });
                    const quad = this.normalizeQuad({
                        topLeft: clampPt(cTL),
                        topRight: clampPt(cTR),
                        bottomRight: clampPt(cBR),
                        bottomLeft: clampPt(cBL),
                    });
                    resolve({ quad: quad, coverage: coverage });
                } catch (e) {
                    console.warn('[detectGreenScreenQuad] Loi:', e);
                    resolve(null);
                }
            };
            img.onerror = () => resolve(null);
            img.src = dataUrl;
        });
    }

    private rasterizeSvgToJpeg(svgText: string, w: number, h: number): Promise<string | null> {
        return new Promise((resolve) => {
            let url = '';
            try {
                const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
                url = URL.createObjectURL(svgBlob);
                const img = new Image();
                img.onload = () => {
                    try {
                        const canvas = document.createElement('canvas');
                        canvas.width = w;
                        canvas.height = h;
                        const ctx = canvas.getContext('2d');
                        if (!ctx) {
                            URL.revokeObjectURL(url);
                            resolve(null);
                            return;
                        }
                        ctx.fillStyle = '#000000';
                        ctx.fillRect(0, 0, w, h);
                        ctx.drawImage(img, 0, 0, w, h);
                        URL.revokeObjectURL(url);
                        resolve(canvas.toDataURL('image/jpeg', 0.92));
                    } catch (e) {
                        console.error('[rasterizeSvgToJpeg] Lỗi vẽ canvas:', e);
                        URL.revokeObjectURL(url);
                        resolve(null);
                    }
                };
                img.onerror = () => {
                    URL.revokeObjectURL(url);
                    resolve(null);
                };
                img.src = url;
            } catch (e) {
                if (url) URL.revokeObjectURL(url);
                resolve(null);
            }
        });
    }

    private makeThumbFromDataUrl(dataUrl: string, srcW: number, srcH: number): Promise<string | null> {
        return new Promise((resolve) => {
            try {
                const scale = Math.min(1, 480 / Math.max(1, srcW));
                const tw = Math.max(1, Math.round(srcW * scale));
                const th = Math.max(1, Math.round(srcH * scale));
                const img = new Image();
                img.onload = () => {
                    try {
                        const c = document.createElement('canvas');
                        c.width = tw;
                        c.height = th;
                        const ctx = c.getContext('2d');
                        if (!ctx) {
                            resolve(null);
                            return;
                        }
                        ctx.drawImage(img, 0, 0, tw, th);
                        resolve(c.toDataURL('image/jpeg', 0.82));
                    } catch (e) {
                        resolve(null);
                    }
                };
                img.onerror = () => resolve(null);
                img.src = dataUrl;
            } catch (e) {
                resolve(null);
            }
        });
    }

    buildQuadMaskPng(
        quad: {
            topLeft: { x: number; y: number };
            topRight: { x: number; y: number };
            bottomRight: { x: number; y: number };
            bottomLeft: { x: number; y: number };
        },
        w: number,
        h: number,
    ): string {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return '';
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(quad.topLeft.x, quad.topLeft.y);
        ctx.lineTo(quad.topRight.x, quad.topRight.y);
        ctx.lineTo(quad.bottomRight.x, quad.bottomRight.y);
        ctx.lineTo(quad.bottomLeft.x, quad.bottomLeft.y);
        ctx.closePath();
        ctx.fill();
        return canvas.toDataURL('image/png');
    }

    private mapCustomFrame(meta: any): VideoFrameTemplate {
        const validRatios: Array<'21:9' | '16:9' | '4:3' | '1:1' | '3:4' | '9:16'> = [
            '21:9',
            '16:9',
            '4:3',
            '1:1',
            '3:4',
            '9:16',
        ];
        const fallbackRatio: '16:9' | '9:16' =
            Number(meta.canvasWidth) >= Number(meta.canvasHeight) ? '16:9' : '9:16';
        return {
            id: String(meta.id),
            name: String(meta.name || 'Khung tùy chỉnh'),
            aspectRatio: validRatios.includes(meta.aspectRatio)
                ? meta.aspectRatio
                : fallbackRatio,
            icon: 'add_photo_alternate',
            bgPath: String(meta.bgPath || ''),
            maskPath: String(meta.maskPath || ''),
            thumbPath: String(meta.thumbPath || meta.bgPath || ''),
            description: `Khung tùy chỉnh từ SVG (${meta.canvasWidth}x${meta.canvasHeight})`,
            quad: meta.quad,
            canvasWidth: Number(meta.canvasWidth) || 2286,
            canvasHeight: Number(meta.canvasHeight) || 4096,
        };
    }

    async loadCustomFrames() {
        const electron = (window as any).electron;
        if (!electron?.invoke) return;
        try {
            const res = await electron.invoke('list-custom-frames');
            if (res?.success && Array.isArray(res.frames)) {
                this.AVAILABLE_FRAMES = this.AVAILABLE_FRAMES.filter(
                    (f) => !f.id.startsWith('custom_'),
                );
                for (const meta of res.frames) {
                    this.AVAILABLE_FRAMES.push(this.mapCustomFrame(meta));
                }
            }
        } catch (e) {
            console.warn('[loadCustomFrames] Lỗi:', e);
        }
    }

    async savePendingCustomFrame() {
        const p = this.pendingFrameEdit;
        if (!p) return;
        const electron = (window as any).electron;
        if (!electron?.invoke) {
            this.toastr.error('Tính năng này chỉ khả dụng trên ứng dụng Desktop');
            return;
        }
        this.isUploadingFrame = true;
        this.cd.detectChanges();
        try {
            const maskPng = this.buildQuadMaskPng(p.quad, p.canvasWidth, p.canvasHeight);
            if (!maskPng) throw new Error('Không tạo được ảnh mask từ vùng màn hình');
            const thumb = await this.makeThumbFromDataUrl(p.bgDataUrl, p.canvasWidth, p.canvasHeight);
            const res = await electron.invoke('save-custom-frame', {
                name: p.name || 'Khung tùy chỉnh',
                quad: p.quad,
                canvasWidth: p.canvasWidth,
                canvasHeight: p.canvasHeight,
                aspectRatio: p.aspectRatio,
                bgJpegBase64: String(p.bgDataUrl).split(',')[1] || '',
                maskPngBase64: maskPng.split(',')[1] || '',
                thumbJpegBase64: thumb ? thumb.split(',')[1] : null,
            });
            if (res?.success && res.frame) {
                const newFrame = this.mapCustomFrame(res.frame);
                this.AVAILABLE_FRAMES.push(newFrame);
                this.pendingFrameEdit = null;
                this.toastr.success(`Đã thêm khung tùy chỉnh: ${newFrame.name}`);
            } else {
                throw new Error(res?.error || 'Lưu khung thất bại');
            }
        } catch (err: any) {
            console.error('[savePendingCustomFrame] Lỗi:', err);
            this.toastr.error(`Lỗi lưu khung: ${err?.message || err}`);
        } finally {
            this.isUploadingFrame = false;
            this.cd.detectChanges();
        }
    }

    async deleteCustomFrame(event: Event, frame: VideoFrameTemplate) {
        event.stopPropagation();
        if (!frame.id.startsWith('custom_')) return;
        const electron = (window as any).electron;
        if (!electron?.invoke) return;
        const res = await electron.invoke('delete-custom-frame', { frameId: frame.id });
        if (res?.success) {
            this.AVAILABLE_FRAMES = this.AVAILABLE_FRAMES.filter((f) => f.id !== frame.id);
            const cur = this.currentSelectedVideo;
            if (cur && cur.frame?.id === frame.id) {
                cur.frame = null;
                this.selectedFrame = null;
                this.mockupVideoStyle = {};
            }
            if (this.selectedFrame?.id === frame.id) this.selectedFrame = null;
            this.toastr.info(`Đã xóa khung tùy chỉnh: ${frame.name}`);
            this.cd.detectChanges();
        } else {
            this.toastr.error(res?.error || 'Xóa khung thất bại');
        }
    }

    getQuadEditHeight(): number {
        const p = this.pendingFrameEdit;
        if (!p || !p.canvasWidth) return 320;
        return Math.round((320 * p.canvasHeight) / p.canvasWidth);
    }

    getQuadPolygonPoints(): string {
        const q = this.pendingFrameEdit?.quad;
        if (!q) return '';
        return [
            `${q.topLeft?.x ?? 0},${q.topLeft?.y ?? 0}`,
            `${q.topRight?.x ?? 0},${q.topRight?.y ?? 0}`,
            `${q.bottomRight?.x ?? 0},${q.bottomRight?.y ?? 0}`,
            `${q.bottomLeft?.x ?? 0},${q.bottomLeft?.y ?? 0}`,
        ].join(' ');
    }

    getQuadCornerLeft(corner: string): number {
        const p = this.pendingFrameEdit;
        const x = p?.quad?.[corner]?.x || 0;
        const w = p?.canvasWidth || 1;
        return (x / w) * 100;
    }

    getQuadCornerTop(corner: string): number {
        const p = this.pendingFrameEdit;
        const y = p?.quad?.[corner]?.y || 0;
        const h = p?.canvasHeight || 1;
        return (y / h) * 100;
    }

    onQuadHandleDown(event: MouseEvent, corner: string) {
        event.preventDefault();
        event.stopPropagation();
        this.draggingQuadCorner = corner;
    }

    onQuadEditMouseMove(event: MouseEvent) {
        if (!this.draggingQuadCorner || !this.pendingFrameEdit) return;
        const container = this.quadEditContainer?.nativeElement;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const rx = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
        const ry = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
        this.pendingFrameEdit.quad[this.draggingQuadCorner] = {
            x: Math.round(rx * this.pendingFrameEdit.canvasWidth),
            y: Math.round(ry * this.pendingFrameEdit.canvasHeight),
        };
    }

    onQuadEditMouseUp() {
        this.draggingQuadCorner = null;
    }

    resetPendingQuad() {
        const p = this.pendingFrameEdit;
        if (!p) return;
        p.quad = this.getDefaultQuad(p.canvasWidth, p.canvasHeight);
        this.cd.detectChanges();
    }

    // ==================== CHỈNH SỬA 4 GÓC KHUNG CÓ SẴN ====================
    async editCustomFrameQuad(event: Event, frame: VideoFrameTemplate) {
        event.stopPropagation();
        if (!frame || !frame.id.startsWith('custom_')) return;
        const electron = (window as any).electron;
        if (!electron?.invoke) {
            this.toastr.error(
                'Tính năng này chỉ khả dụng trên ứng dụng Desktop',
            );
            return;
        }
        this.editingFrame = frame;
        this.editingFrameOriginalQuad = JSON.parse(
            JSON.stringify(frame.quad),
        );
        this.editingFrameBgDataUrl = null;
        this.cd.detectChanges();
        try {
            const res = await electron.invoke('read-file-base64', {
                filePath: frame.bgPath,
            });
            if (res?.success && res.dataUrl) {
                this.editingFrameBgDataUrl = res.dataUrl;
            }
        } catch (e) {
            console.warn('[editCustomFrameQuad] Không nạp được ảnh nền:', e);
        }
        this.cd.detectChanges();
    }

    cancelEditQuad() {
        this.editingFrame = null;
        this.editingFrameOriginalQuad = null;
        this.editingFrameBgDataUrl = null;
        this.draggingEditQuadCorner = null;
        this.cd.detectChanges();
    }

    resetEditQuad() {
        if (!this.editingFrame || !this.editingFrameOriginalQuad) return;
        this.editingFrame.quad = JSON.parse(
            JSON.stringify(this.editingFrameOriginalQuad),
        );
        this.cd.detectChanges();
    }

    async saveEditedQuad() {
        const frame = this.editingFrame;
        if (!frame) return;
        const electron = (window as any).electron;
        if (!electron?.invoke) {
            this.toastr.error(
                'Tính năng này chỉ khả dụng trên ứng dụng Desktop',
            );
            return;
        }
        this.isUploadingFrame = true;
        this.cd.detectChanges();
        try {
            const maskPng = this.buildQuadMaskPng(
                frame.quad,
                frame.canvasWidth,
                frame.canvasHeight,
            );
            if (!maskPng)
                throw new Error('Không tạo được mask từ vùng màn hình mới');
            const res = await electron.invoke('update-custom-frame-quad', {
                frameId: frame.id,
                quad: frame.quad,
                maskPngBase64: maskPng.split(',')[1] || '',
            });
            if (!res?.success)
                throw new Error(res?.error || 'Cập nhật khung thất bại');
            // Đồng bộ quad mới cho mọi video đang dùng khung này
            if (this.projectData?.scenes) {
                for (const sc of this.projectData.scenes) {
                    for (const v of sc.videos || []) {
                        if (v.frame && v.frame.id === frame.id) {
                            v.frame.quad = JSON.parse(
                                JSON.stringify(frame.quad),
                            );
                        }
                    }
                }
            }
            if (this.selectedFrame?.id === frame.id) {
                this.updateMockupVideoStyle();
            }
            this.editingFrame = null;
            this.editingFrameOriginalQuad = null;
            this.editingFrameBgDataUrl = null;
            this.toastr.success(
                `Đã cập nhật vị trí màn hình của khung: ${frame.name}`,
            );
        } catch (err: any) {
            console.error('[saveEditedQuad] Lỗi:', err);
            this.toastr.error(`Lỗi cập nhật khung: ${err?.message || err}`);
        } finally {
            this.isUploadingFrame = false;
            this.cd.detectChanges();
        }
    }

    getEditQuadHeight(): number {
        const f = this.editingFrame;
        if (!f || !f.canvasWidth) return 320;
        return Math.round((320 * f.canvasHeight) / f.canvasWidth);
    }

    getEditQuadPolygonPoints(): string {
        const q = this.editingFrame?.quad;
        if (!q) return '';
        return [
            `${q.topLeft?.x ?? 0},${q.topLeft?.y ?? 0}`,
            `${q.topRight?.x ?? 0},${q.topRight?.y ?? 0}`,
            `${q.bottomRight?.x ?? 0},${q.bottomRight?.y ?? 0}`,
            `${q.bottomLeft?.x ?? 0},${q.bottomLeft?.y ?? 0}`,
        ].join(' ');
    }

    getEditQuadCornerLeft(corner: string): number {
        const f = this.editingFrame;
        const x = f?.quad?.[corner]?.x || 0;
        return (x / (f?.canvasWidth || 1)) * 100;
    }

    getEditQuadCornerTop(corner: string): number {
        const f = this.editingFrame;
        const y = f?.quad?.[corner]?.y || 0;
        return (y / (f?.canvasHeight || 1)) * 100;
    }

    onEditQuadHandleDown(event: MouseEvent, corner: string) {
        event.preventDefault();
        event.stopPropagation();
        this.draggingEditQuadCorner = corner;
    }

    onEditQuadMouseMove(event: MouseEvent) {
        if (!this.draggingEditQuadCorner || !this.editingFrame) return;
        const container = this.editQuadContainer?.nativeElement;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const rx = Math.min(
            1,
            Math.max(0, (event.clientX - rect.left) / rect.width),
        );
        const ry = Math.min(
            1,
            Math.max(0, (event.clientY - rect.top) / rect.height),
        );
        this.editingFrame.quad[this.draggingEditQuadCorner] = {
            x: Math.round(rx * this.editingFrame.canvasWidth),
            y: Math.round(ry * this.editingFrame.canvasHeight),
        };
    }

    onEditQuadMouseUp() {
        this.draggingEditQuadCorner = null;
    }

    async redetectPendingQuad() {
        const p = this.pendingFrameEdit;
        if (!p || !p.bgDataUrl) return;
        this.isUploadingFrame = true;
        this.cd.detectChanges();
        try {
            const chroma = await this.detectGreenScreenQuad(
                p.bgDataUrl,
                p.canvasWidth,
                p.canvasHeight
            );
            if (chroma) {
                p.quad = chroma.quad;
                p.autoDetected = true;
                p.detectionMethod = 'chroma';
                this.toastr.success(
                    `Đã nhận diện màn hình xanh (độ phủ ${(chroma.coverage * 100).toFixed(1)}%)`
                );
            } else {
                p.autoDetected = false;
                p.detectionMethod = 'manual';
                this.toastr.warning(
                    'Không tìm thấy vùng xanh rõ ràng — hãy kéo 4 điểm thủ công'
                );
            }
        } finally {
            this.isUploadingFrame = false;
            this.cd.detectChanges();
        }
    }

    async loadFrameAssets() {
        const electron = (window as any).electron;
        for (const frame of this.AVAILABLE_FRAMES) {
            if (frame.id === 'none') continue;
            try {
                if (electron && electron.readFileBase64) {
                    if (frame.thumbPath && !frame.thumbDataUrl) {
                        const thumbRes = await electron.readFileBase64(
                            frame.thumbPath,
                        );
                        if (thumbRes && thumbRes.dataUrl) {
                            frame.thumbDataUrl = thumbRes.dataUrl;
                            frame._thumbBroken = false;
                        }
                    }
                    if (frame.bgPath && !frame.bgDataUrl) {
                        const bgRes = await electron.readFileBase64(
                            frame.bgPath,
                        );
                        if (bgRes && bgRes.dataUrl)
                            frame.bgDataUrl = bgRes.dataUrl;
                    }
                }
            } catch (err) {
                console.warn(
                    '[loadFrameAssets] Lỗi tải asset cho frame:',
                    frame.id,
                    err,
                );
            }
        }
        this.cd.detectChanges();
    }

    onFrameThumbError(frame: VideoFrameTemplate) {
        if (!frame) return;
        frame._thumbBroken = true;
        this.cd.detectChanges();
    }

    openFrameModal() {
        this.isFrameModalOpen = true;
        this.loadFrameAssets();
        this.loadCustomFrames();
        this.cd.detectChanges();
    }

    closeFrameModal() {
        this.isFrameModalOpen = false;
        this.cd.detectChanges();
    }

    async selectFrame(frame: VideoFrameTemplate) {
        const targetVideo = this.currentSelectedVideo;
        if (!targetVideo) {
            this.toastr.warning(
                'Vui lòng chọn 1 video trên Timeline trước khi chọn khung!',
            );
            this.isFrameModalOpen = false;
            return;
        }

        if (frame.id === 'none') {
            targetVideo.frame = null;
            this.selectedFrame = null;
            this.mockupVideoStyle = {};
            this.toastr.info('Đã tắt khung Frame cho video đang chọn.');
        } else {
            targetVideo.frame = { ...frame };
            this.selectedFrame = targetVideo.frame;
            if (!targetVideo.frame.bgDataUrl) {
                await this.loadFrameAssets();
            }
            this.updateMockupVideoStyle();
            this.toastr.success(
                `Đã áp dụng khung [${frame.name}] cho video đang chọn!`,
            );
        }

        this.saveData(false, true);
        this.isFrameModalOpen = false;
        this.cd.detectChanges();
    }

    getHomographyMatrix3D(
        src: [number, number][],
        dst: [number, number][],
    ): number[] {
        const A: number[][] = [];
        const B: number[] = [];
        for (let i = 0; i < 4; i++) {
            const [sx, sy] = src[i];
            const [dx, dy] = dst[i];
            A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
            B.push(dx);
            A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
            B.push(dy);
        }
        for (let i = 0; i < 8; i++) {
            let max = i;
            for (let j = i + 1; j < 8; j++) {
                if (Math.abs(A[j][i]) > Math.abs(A[max][i])) max = j;
            }
            [A[i], A[max]] = [A[max], A[i]];
            [B[i], B[max]] = [B[max], B[i]];

            for (let j = i + 1; j < 8; j++) {
                const factor = A[j][i] / A[i][i];
                for (let k = i; k < 8; k++) A[j][k] -= factor * A[i][k];
                B[j] -= factor * B[i];
            }
        }
        const h: number[] = new Array(8);
        for (let i = 7; i >= 0; i--) {
            let sum = 0;
            for (let j = i + 1; j < 8; j++) sum += A[i][j] * h[j];
            h[i] = (B[i] - sum) / A[i][i];
        }
        return [
            h[0],
            h[3],
            0,
            h[6],
            h[1],
            h[4],
            0,
            h[7],
            0,
            0,
            1,
            0,
            h[2],
            h[5],
            0,
            1,
        ];
    }

    getMockupScreenStyle(containerEl?: HTMLElement): { [key: string]: string } {
        if (!this.selectedFrame) return {};
        const q = this.selectedFrame.quad;
        if (!q) return {};
        const canvasW = this.selectedFrame.canvasWidth || 2286;
        const canvasH = this.selectedFrame.canvasHeight || 4096;

        const frameW =
            containerEl && containerEl.clientWidth > 0
                ? containerEl.clientWidth
                : this.selectedFrame.aspectRatio === '16:9'
                  ? 640
                  : 360;
        const frameH =
            containerEl && containerEl.clientHeight > 0
                ? containerEl.clientHeight
                : this.selectedFrame.aspectRatio === '16:9'
                  ? 360
                  : 645;

        // Tính kích thước tự nhiên thực tế của vùng Mockup Quad
        const topEdge = Math.hypot(
            q.topRight.x - q.topLeft.x,
            q.topRight.y - q.topLeft.y,
        );
        const bottomEdge = Math.hypot(
            q.bottomRight.x - q.bottomLeft.x,
            q.bottomRight.y - q.bottomLeft.y,
        );
        const leftEdge = Math.hypot(
            q.bottomLeft.x - q.topLeft.x,
            q.bottomLeft.y - q.topLeft.y,
        );
        const rightEdge = Math.hypot(
            q.bottomRight.x - q.topRight.x,
            q.bottomRight.y - q.topRight.y,
        );

        const screenVirtualW = Math.max(
            100,
            Math.round((topEdge + bottomEdge) / 2),
        );
        const screenVirtualH = Math.max(
            100,
            Math.round((leftEdge + rightEdge) / 2),
        );

        const src: [number, number][] = [
            [0, 0],
            [screenVirtualW, 0],
            [screenVirtualW, screenVirtualH],
            [0, screenVirtualH],
        ];

        // Mở rộng 4 góc ra 4px theo tỷ lệ canvas để phủ khít viền màn hình (scale 4px)
        const scale4 = 4;
        const dst: [number, number][] = [
            [
                ((q.topLeft.x - scale4) / canvasW) * frameW,
                ((q.topLeft.y - scale4) / canvasH) * frameH,
            ],
            [
                ((q.topRight.x + scale4) / canvasW) * frameW,
                ((q.topRight.y - scale4) / canvasH) * frameH,
            ],
            [
                ((q.bottomRight.x + scale4) / canvasW) * frameW,
                ((q.bottomRight.y + scale4) / canvasH) * frameH,
            ],
            [
                ((q.bottomLeft.x - scale4) / canvasW) * frameW,
                ((q.bottomLeft.y + scale4) / canvasH) * frameH,
            ],
        ];

        const m = this.getHomographyMatrix3D(src, dst);
        const matrixStr = `matrix3d(${m.map((v) => Number(v.toFixed(8))).join(', ')})`;

        return {
            position: 'absolute',
            left: '0px',
            top: '0px',
            width: `${screenVirtualW}px`,
            height: `${screenVirtualH}px`,
            transform: matrixStr,
            '-webkit-transform': matrixStr,
            'transform-origin': '0 0',
            '-webkit-transform-origin': '0 0',
            display: 'flex',
            'align-items': 'center',
            'justify-content': 'center',
            'background-color': '#000000',
            overflow: 'hidden',
        };
    }

    updateMockupVideoStyle(containerEl?: HTMLElement) {
        // Handled dynamically by getMockupScreenStyle
    }

    clearSelectedFrame(event?: MouseEvent) {
        if (event) event.stopPropagation();
        const targetVideo = this.currentSelectedVideo;
        if (targetVideo) {
            targetVideo.frame = null;
        }
        this.selectedFrame = null;
        this.mockupVideoStyle = {};
        this.saveData();
        this.toastr.info('Đã tắt khung Frame cho video.');
        this.cd.detectChanges();
    }

    getMockupBoundingBox(): {
        x: number;
        y: number;
        width: number;
        height: number;
    } {
        if (!this.selectedFrame)
            return { x: 0, y: 0, width: 1920, height: 1080 };
        const q = this.selectedFrame.quad;
        const minX = Math.min(q.topLeft.x, q.bottomLeft.x);
        const minY = Math.min(q.topLeft.y, q.topRight.y);
        const maxX = Math.max(q.topRight.x, q.bottomRight.x);
        const maxY = Math.max(q.bottomLeft.y, q.bottomRight.y);
        return {
            x: minX,
            y: minY,
            width: Math.max(1, maxX - minX),
            height: Math.max(1, maxY - minY),
        };
    }

    private cleanPathForExport(rawPath: string): string {
        if (!rawPath) return '';
        let p = String(rawPath).trim();
        if (p.startsWith('media://')) p = decodeURIComponent(p.substring(8));
        else if (p.startsWith('file://'))
            p = decodeURIComponent(p.substring(7));
        if (p.match(/^\/[a-zA-Z]:[\\/]/)) p = p.substring(1);
        if (
            p.startsWith('http://localhost') ||
            p.startsWith('http://127.0.0.1')
        ) {
            try {
                const parsed = new URL(p);
                const rawFile =
                    parsed.searchParams.get('file') ||
                    parsed.searchParams.get('path');
                if (rawFile) p = rawFile;
            } catch (e) {}
        }
        return p;
    }

    collectTimelineExportData() {
        const totalDuration = Math.max(1, this.getMaxTimelineTime());
        const baseClips: any[] = [];
        const overlayClips: any[] = [];
        const allSubs: any[] = [];
        const audioClips: any[] = [];

        if (this.projectData?.scenes) {
            for (let sIdx = 0; sIdx < this.projectData.scenes.length; sIdx++) {
                const scene = this.projectData.scenes[sIdx];

                // 1. Thu thập Video Clips (Track 0 làm base/nền, Track 1+ làm overlay)
                if (scene.videos) {
                    for (const v of scene.videos) {
                        if (v.disabled) continue;
                        const rawVUrl =
                            v.videoUrl ||
                            v.url ||
                            v.src ||
                            v.path ||
                            v.videoPath ||
                            v.file ||
                            v.sourceUrl ||
                            v.dataUrl ||
                            v._raw?.videoUrl ||
                            v._raw?.url ||
                            v._raw?.src ||
                            v._raw?.path ||
                            v.imageUrl;
                        const p = this.cleanPathForExport(rawVUrl);
                        if (!p) continue;
                        const tIdx = Number(v.trackIndex) || 0;
                        const sTime = Number(v.startTime) || 0;
                        const dur = Number(v.duration) || 5;
                        const trimS = Number(v.trimStart) || 0;

                        // Logic chuẩn: Chỉ có Video của Track 1 (tIdx === 0 trong data) mới nằm TRONG FRAME (Base Clips)
                        // Tất cả video từ Track 2 trở đi (tIdx >= 1) nằm NGOÀI / ĐÈ LÊN TRÊN FRAME (Overlay Clips)
                        if (tIdx === 0) {
                            baseClips.push({
                                type: 'video',
                                path: p,
                                startTime: sTime,
                                duration: dur,
                                trimStart: trimS,
                                trackIndex: 0,
                            });
                        } else {
                            overlayClips.push({
                                type: 'video',
                                path: p,
                                startTime: sTime,
                                duration: dur,
                                trimStart: trimS,
                                trackIndex: tIdx,
                            });
                        }

                        // Nếu video này có âm thanh và chưa bị mute hoặc chưa bị tách thành extracted audio
                        const isMuted =
                            v.muted || this.hasExtractedAudio(scene, v);
                        if (!isMuted) {
                            audioClips.push({
                                path: p,
                                startTime: sTime,
                                duration: dur,
                                trimStart: trimS,
                                volume: 1,
                            });
                        }
                    }
                }

                // 2. Thu thập Image Clips (Track Images -> đưa vào overlayClips đè lên trên)
                if (scene.images) {
                    for (const img of scene.images) {
                        if (img.disabled) continue;
                        const imgUrl =
                            img.imageUrl ||
                            img.url ||
                            img.src ||
                            img.controlImageUrl ||
                            img.imagePath ||
                            img.path ||
                            img.dataUrl ||
                            img._raw?.imageUrl ||
                            img._raw?.url ||
                            img._raw?.src;
                        const p = this.cleanPathForExport(imgUrl);
                        if (!p) continue;
                        const sTime = Number(img.startTime) || 0;
                        const dur = Number(img.duration) || 5;
                        overlayClips.push({
                            type: 'image',
                            path: p,
                            startTime: sTime,
                            duration: dur,
                            trackIndex: 99,
                        });
                    }
                }

                // 3. Thu thập Subtitles & Texts
                if (scene.subtitles) {
                    for (const sub of scene.subtitles) {
                        if (sub.disabled) continue;
                        const matchingExt = scene.extractedAudios
                            ? scene.extractedAudios.find(
                                  (a: any) =>
                                      (sub.audioId &&
                                          a.id &&
                                          sub.audioId === a.id) ||
                                      Math.abs(
                                          (Number(a.startTime) || 0) -
                                              (Number(sub.startTime) || 0),
                                      ) < 0.25,
                              )
                            : null;

                        let original =
                            sub.originalText ||
                            (sub.translations &&
                                (sub.translations['original'] ||
                                    sub.translations['en'])) ||
                            matchingExt?.originalText ||
                            '';
                        let vietnamese =
                            sub.vietnameseText ||
                            (sub.translations && sub.translations['vi']) ||
                            matchingExt?.vietnameseText ||
                            '';

                        if (
                            !vietnamese &&
                            sub.text &&
                            this.isLikelyVietnamese(sub.text)
                        ) {
                            vietnamese = sub.text;
                        }
                        if (
                            !original &&
                            sub.text &&
                            !this.isLikelyVietnamese(sub.text)
                        ) {
                            original = sub.text;
                        }

                        let primary = '';
                        let secondary = '';
                        if (
                            original &&
                            vietnamese &&
                            original.trim().toLowerCase() !==
                                vietnamese.trim().toLowerCase()
                        ) {
                            primary = original.trim();
                            secondary = vietnamese.trim();
                        } else {
                            primary = (
                                sub.text ||
                                original ||
                                vietnamese ||
                                ''
                            ).trim();
                        }

                        if (primary || secondary) {
                            allSubs.push({
                                startTime: Number(sub.startTime) || 0,
                                duration: Number(sub.duration) || 3,
                                primaryText: primary,
                                secondaryText: secondary,
                                fontFamily:
                                    sub.fontFamily || this.currentSubtitleFont,
                                fontSize:
                                    sub.fontSize ||
                                    this.currentSubtitleFontSize,
                            });
                        }

                        // Nếu subtitle có gắn audioUrl riêng
                        if (sub.audioUrl) {
                            const ap = this.cleanPathForExport(sub.audioUrl);
                            if (ap) {
                                audioClips.push({
                                    path: ap,
                                    startTime: Number(sub.startTime) || 0,
                                    duration: Number(sub.duration) || 3,
                                    trimStart: 0,
                                    volume: 1,
                                });
                            }
                        }
                    }
                }

                if (scene.texts) {
                    for (const txt of scene.texts) {
                        if (txt.disabled) continue;
                        const textStr = (txt.text || '').trim();
                        if (textStr) {
                            allSubs.push({
                                startTime: Number(txt.startTime) || 0,
                                duration: Number(txt.duration) || 3,
                                primaryText: textStr,
                                secondaryText: '',
                                fontFamily:
                                    txt.fontFamily || this.currentSubtitleFont,
                                fontSize:
                                    txt.fontSize ||
                                    this.currentSubtitleFontSize,
                            });
                        }
                    }
                }

                // 4. Thu thập Track Extracted Audios (Âm thanh bóc tách / Audio files)
                if (scene.extractedAudios) {
                    for (const audio of scene.extractedAudios) {
                        const isMuted = this.isAudioMuted(audio, scene);
                        if (isMuted) continue;
                        const ap = this.cleanPathForExport(
                            audio.audioUrl || audio.path || audio.url,
                        );
                        if (ap) {
                            const vol =
                                audio.volume !== undefined
                                    ? Math.max(0, audio.volume / 100)
                                    : 1;
                            audioClips.push({
                                path: ap,
                                startTime: Number(audio.startTime) || 0,
                                duration: Number(audio.duration) || 5,
                                trimStart: Number(audio.trimStart) || 0,
                                volume: vol,
                            });
                        }
                    }
                }
            }
        }

        // Sắp xếp các clip theo thời gian startTime
        baseClips.sort((a, b) => a.startTime - b.startTime);
        overlayClips.sort((a, b) => a.startTime - b.startTime);
        allSubs.sort((a, b) => a.startTime - b.startTime);
        audioClips.sort((a, b) => a.startTime - b.startTime);

        return {
            totalDuration,
            baseClips,
            overlayClips,
            allSubs,
            audioClips,
        };
    }

    async exportVideoWithFrame() {
        const targetVideo = this.currentSelectedVideo;
        const targetFrame = targetVideo?.frame || this.selectedFrame;

        if (!targetVideo) {
            this.toastr.warning(
                'Vui lòng chọn 1 video trên Timeline để xuất khung!',
            );
            return;
        }

        if (!targetFrame || targetFrame.id === 'none') {
            this.toastr.warning(
                'Video đang chọn chưa được cài đặt khung Mockup Frame nào!',
            );
            return;
        }

        const electron = (window as any).electron;
        if (!electron || !electron.renderVideoWithFrame) {
            this.toastr.error(
                'Môi trường Electron chưa hỗ trợ render video with frame!',
            );
            return;
        }

        // Thu thập file video nguồn của chính video đang chọn
        const rawVideoUrl =
            targetVideo.videoUrl ||
            targetVideo.url ||
            targetVideo.src ||
            targetVideo.path ||
            targetVideo.videoPath ||
            targetVideo.file ||
            targetVideo.sourceUrl ||
            targetVideo.dataUrl ||
            targetVideo._raw?.videoUrl ||
            targetVideo.imageUrl;
        let cleanVideoPath = this.cleanPathForExport(rawVideoUrl);
        if (!cleanVideoPath && this.previewVideoUrl) {
            cleanVideoPath = this.cleanPathForExport(this.previewVideoUrl);
        }

        if (!cleanVideoPath) {
            this.toastr.error(
                'Chưa tìm thấy file video nguồn của video đang chọn để ghép vào khung!',
            );
            return;
        }

        const vStart = Number(targetVideo.startTime) || 0;
        const vDur = Math.max(0.5, Number(targetVideo.duration) || 5);
        const vEnd = vStart + vDur;
        const vTrimStart = Number(targetVideo.trimStart) || 0;

        // Clip nền duy nhất: chính video đang chọn
        const baseClips: any[] = [
            {
                type: 'video',
                path: cleanVideoPath,
                startTime: 0,
                duration: vDur,
                trimStart: vTrimStart,
                trackIndex: 0,
            },
        ];

        // Lấy các overlay, subtitles và audio clips thuộc khoảng thời gian [vStart, vEnd] và offset về mốc 0
        const overlayClips: any[] = [];
        const allSubs: any[] = [];
        const audioClips: any[] = [];

        // Nếu video này có âm thanh gốc và không bị tắt (và chưa bị tách thành extractedAudios)
        const targetScene = this.projectData?.scenes?.find((s: any) => s.videos?.includes(targetVideo));
        const isMuted = targetVideo.muted || (targetScene && this.hasExtractedAudio(targetScene, targetVideo));
        if (!isMuted) {
            audioClips.push({
                path: cleanVideoPath,
                startTime: 0,
                duration: vDur,
                trimStart: vTrimStart,
                volume: 1,
            });
        }

        if (this.projectData?.scenes) {
            for (const scene of this.projectData.scenes) {
                // 1. Overlay videos (Track 1+) nằm trong khoảng [vStart, vEnd]
                if (scene.videos) {
                    for (const v of scene.videos) {
                        if (v.disabled || v === targetVideo) continue;
                        const tIdx = Number(v.trackIndex) || 0;
                        if (tIdx === 0) continue; // Chỉ lấy overlay từ Track 1+

                        const sTime = Number(v.startTime) || 0;
                        const dur = Number(v.duration) || 5;
                        const eTime = sTime + dur;

                        if (sTime < vEnd && eTime > vStart) {
                            const oUrl =
                                v.videoUrl ||
                                v.url ||
                                v.src ||
                                v.path ||
                                v.videoPath ||
                                v.file ||
                                v.sourceUrl ||
                                v.dataUrl ||
                                v._raw?.videoUrl;
                            const p = this.cleanPathForExport(oUrl);
                            if (p) {
                                const relStart = Math.max(0, sTime - vStart);
                                const clipOffset = Math.max(0, vStart - sTime);
                                const clipTrim =
                                    (Number(v.trimStart) || 0) + clipOffset;
                                const clipDur = Math.min(
                                    dur - clipOffset,
                                    vDur - relStart,
                                );

                                if (clipDur > 0.1) {
                                    overlayClips.push({
                                        type: 'video',
                                        path: p,
                                        startTime: relStart,
                                        duration: clipDur,
                                        trimStart: clipTrim,
                                        trackIndex: tIdx,
                                    });
                                }
                            }
                        }
                    }
                }

                // 2. Overlay Images
                if (scene.images) {
                    for (const img of scene.images) {
                        if (img.disabled) continue;
                        const sTime = Number(img.startTime) || 0;
                        const dur = Number(img.duration) || 5;
                        const eTime = sTime + dur;

                        if (sTime < vEnd && eTime > vStart) {
                            const imgUrl =
                                img.imageUrl ||
                                img.url ||
                                img.src ||
                                img.controlImageUrl ||
                                img.imagePath ||
                                img.path ||
                                img.dataUrl ||
                                img._raw?.imageUrl;
                            const p = this.cleanPathForExport(imgUrl);
                            if (p) {
                                const relStart = Math.max(0, sTime - vStart);
                                const clipDur = Math.min(
                                    dur - Math.max(0, vStart - sTime),
                                    vDur - relStart,
                                );
                                if (clipDur > 0.1) {
                                    overlayClips.push({
                                        type: 'image',
                                        path: p,
                                        startTime: relStart,
                                        duration: clipDur,
                                        trackIndex: 99,
                                    });
                                }
                            }
                        }
                    }
                }

                // 3. Phụ đề thuộc phân đoạn video
                if (scene.subtitles) {
                    for (const sub of scene.subtitles) {
                        if (sub.disabled) continue;
                        const sTime = Number(sub.startTime) || 0;
                        const dur = Number(sub.duration) || 3;
                        const eTime = sTime + dur;

                        if (sTime < vEnd && eTime > vStart) {
                            let original =
                                sub.originalText ||
                                (sub.translations &&
                                    (sub.translations['original'] ||
                                        sub.translations['en'])) ||
                                '';
                            let vietnamese =
                                sub.vietnameseText ||
                                (sub.translations && sub.translations['vi']) ||
                                '';

                            if (
                                !vietnamese &&
                                sub.text &&
                                this.isLikelyVietnamese(sub.text)
                            ) {
                                vietnamese = sub.text;
                            }
                            if (
                                !original &&
                                sub.text &&
                                !this.isLikelyVietnamese(sub.text)
                            ) {
                                original = sub.text;
                            }

                            let primary = '';
                            let secondary = '';
                            if (
                                original &&
                                vietnamese &&
                                original.trim().toLowerCase() !==
                                    vietnamese.trim().toLowerCase()
                            ) {
                                primary = original.trim();
                                secondary = vietnamese.trim();
                            } else {
                                primary = (
                                    sub.text ||
                                    original ||
                                    vietnamese ||
                                    ''
                                ).trim();
                            }

                            if (primary || secondary) {
                                const relStart = Math.max(0, sTime - vStart);
                                const clipDur = Math.min(
                                    dur - Math.max(0, vStart - sTime),
                                    vDur - relStart,
                                );
                                if (clipDur > 0.1) {
                                    allSubs.push({
                                        startTime: relStart,
                                        duration: clipDur,
                                        primaryText: primary,
                                        secondaryText: secondary,
                                        fontFamily:
                                            sub.fontFamily ||
                                            this.currentSubtitleFont,
                                        fontSize:
                                            sub.fontSize ||
                                            this.currentSubtitleFontSize,
                                    });
                                }
                            }

                            if (sub.audioUrl) {
                                const ap = this.cleanPathForExport(
                                    sub.audioUrl,
                                );
                                if (ap) {
                                    const relStart = Math.max(
                                        0,
                                        sTime - vStart,
                                    );
                                    const clipDur = Math.min(
                                        dur - Math.max(0, vStart - sTime),
                                        vDur - relStart,
                                    );
                                    if (clipDur > 0.1) {
                                        audioClips.push({
                                            path: ap,
                                            startTime: relStart,
                                            duration: clipDur,
                                            trimStart: 0,
                                            volume: 1,
                                        });
                                    }
                                }
                            }
                        }
                    }
                }

                // 3.5. Cac clip Text (chu viet tren Track Van ban / scene.texts)
                if (scene.texts) {
                    for (const txt of scene.texts) {
                        if (txt.disabled) continue;
                        const textStr = (txt.text || '').trim();
                        if (!textStr) continue;

                        const sTime = Number(txt.startTime) || 0;
                        const dur = Number(txt.duration) || 3;
                        const eTime = sTime + dur;

                        if (sTime < vEnd && eTime > vStart) {
                            const relStart = Math.max(0, sTime - vStart);
                            const clipDur = Math.min(
                                dur - Math.max(0, vStart - sTime),
                                vDur - relStart,
                            );
                            if (clipDur > 0.1) {
                                allSubs.push({
                                    startTime: relStart,
                                    duration: clipDur,
                                    primaryText: textStr,
                                    secondaryText: '',
                                    fontFamily:
                                        txt.fontFamily || this.currentSubtitleFont,
                                    fontSize:
                                        txt.fontSize ||
                                        this.currentSubtitleFontSize,
                                });
                            }
                        }
                    }
                }

                // 4. Extracted Audios
                if (scene.extractedAudios) {
                    for (const audio of scene.extractedAudios) {
                        const isAudioMut = this.isAudioMuted(audio, scene);
                        if (isAudioMut) continue;
                        const sTime = Number(audio.startTime) || 0;
                        const dur = Number(audio.duration) || 5;
                        const eTime = sTime + dur;

                        if (sTime < vEnd && eTime > vStart) {
                            const ap = this.cleanPathForExport(
                                audio.audioUrl || audio.path || audio.url,
                            );
                            if (ap) {
                                const relStart = Math.max(0, sTime - vStart);
                                const clipOffset = Math.max(0, vStart - sTime);
                                const clipTrim =
                                    (Number(audio.trimStart) || 0) + clipOffset;
                                const clipDur = Math.min(
                                    dur - clipOffset,
                                    vDur - relStart,
                                );
                                const vol =
                                    audio.volume !== undefined
                                        ? Math.max(0, audio.volume / 100)
                                        : 1;

                                if (clipDur > 0.1) {
                                    audioClips.push({
                                        path: ap,
                                        startTime: relStart,
                                        duration: clipDur,
                                        trimStart: clipTrim,
                                        volume: vol,
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }

        // Sắp xếp các clip theo thời gian startTime
        overlayClips.sort((a, b) => a.startTime - b.startTime);
        allSubs.sort((a, b) => a.startTime - b.startTime);
        audioClips.sort((a, b) => a.startTime - b.startTime);

        const frameBgPath =
            targetFrame.bgPath || `src/assets/video_frames/tiktok_frame_bg.jpg`;
        const frameMaskPath =
            targetFrame.maskPath ||
            `src/assets/video_frames/tiktok_frame_mask.png`;

        const outDir = `/home/yenai/Downloads/AI.TYPING/${this.data?.uuid || 'exports'}`;
        const targetVideoName = targetVideo.id || `video_${Math.round(vStart)}`;
        const outputPath = `${outDir}/video_frame_${targetVideoName}_${Date.now()}.mp4`;

        this.isExportingFrameVideo = true;
        this.cd.detectChanges();
        this.toastr.info(
            `Đang xuất khung cho video đã chọn (${vDur.toFixed(1)}s, khung: ${targetFrame.name})...`,
            'Đang render',
        );

        let cleanBgVideoPath = targetFrame.bgVideoUrl
            ? this.cleanPathForExport(targetFrame.bgVideoUrl)
            : '';

        try {
            const res = await electron.renderVideoWithFrame({
                videoPath: cleanVideoPath,
                totalDuration: vDur,
                baseClips: baseClips,
                overlays: overlayClips,
                audioClips: audioClips,
                subtitles: allSubs,
                frameBgPath: frameBgPath,
                frameBgVideoPath: cleanBgVideoPath,
                frameMaskPath: frameMaskPath,
                outputPath: outputPath,
                quad: targetFrame.quad,
                canvasWidth: targetFrame.canvasWidth,
                canvasHeight: targetFrame.canvasHeight,
                subtitleBottom: this.currentSubtitleBottom,
                subtitleFontSize: this.currentSubtitleFontSize,
                subtitleFontFamily: this.currentSubtitleFont,
                previewHeight:
                    this.mockupFrameContainer?.nativeElement?.clientHeight ||
                    this.mainVideoPlayer?.nativeElement?.clientHeight ||
                    570,
                previewWidth:
                    this.mockupFrameContainer?.nativeElement?.clientWidth ||
                    this.mainVideoPlayer?.nativeElement?.clientWidth ||
                    320,
            });

            if (res && res.success) {
                this.toastr.success(
                    `Đã xuất video lồng khung thành công: ${outputPath}`,
                    'Hoàn tất',
                );
                if (electron.selectLocalFile) {
                    electron.selectLocalFile(outputPath);
                }
            } else {
                throw new Error(res?.error || 'Lỗi render FFmpeg');
            }
        } catch (err: any) {
            console.error('[exportVideoWithFrame] Lỗi:', err);
            this.toastr.error(`Lỗi xuất video: ${err?.message || err}`);
        } finally {
            this.isExportingFrameVideo = false;
            this.cd.detectChanges();
        }
    }

    async exportVideoWithSubtitles() {
        // 1. Nếu đang chọn khung Mockup 9:16 -> Xuất video lồng khung 9:16 kèm phụ đề
        if (this.selectedFrame && this.selectedFrame.id !== 'none') {
            return this.exportVideoWithFrame();
        }

        // 2. Nếu là video bình thường -> Xuất video gốc và BẮN THẲNG SUBTITLES lên video
        const electron = (window as any).electron;
        if (
            !electron ||
            (!electron.renderVideoWithSubtitles &&
                !electron.renderVideoWithFrame)
        ) {
            this.toastr.warning(
                'Chức năng xuất video phụ đề chỉ hỗ trợ trên ứng dụng Electron Desktop!',
            );
            return;
        }

        const timelineData = this.collectTimelineExportData();
        const { totalDuration, baseClips, overlayClips, allSubs, audioClips } =
            timelineData;

        let cleanVideoPath =
            baseClips.length > 0
                ? baseClips[0].path
                : overlayClips.length > 0
                  ? overlayClips[0].path
                  : '';
        if (!cleanVideoPath && this.previewVideoUrl) {
            cleanVideoPath = this.cleanPathForExport(this.previewVideoUrl);
        }

        if (
            !cleanVideoPath &&
            baseClips.length === 0 &&
            overlayClips.length === 0
        ) {
            this.toastr.error(
                'Không tìm thấy file video hoặc hình ảnh nguồn để xuất!',
            );
            return;
        }

        const outDir = `/home/yenai/Downloads/AI.TYPING/${this.data?.uuid || 'exports'}`;
        const safeTitle = (this.projectData?.title || 'video')
            .replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1E00-\u1EFF]/g, '_')
            .substring(0, 50);
        const outputPath = `${outDir}/${safeTitle}_hardsub_${Date.now()}.mp4`;

        this.isExportingFrameVideo = true;
        this.cd.detectChanges();
        this.toastr.info(
            `Đang xuất video gộp đầy đủ (Thời lượng: ${totalDuration.toFixed(1)}s, ${baseClips.length} clip gốc, ${overlayClips.length} lớp overlay, ${audioClips.length} track âm thanh, ${allSubs.length} phụ đề)...`,
            'Đang xử lý',
        );

        try {
            const res = await electron.renderVideoWithSubtitles({
                videoPath: cleanVideoPath,
                totalDuration: totalDuration,
                baseClips: baseClips,
                overlays: overlayClips,
                audioClips: audioClips,
                subtitles: allSubs,
                outputPath: outputPath,
                subtitleBottom: this.currentSubtitleBottom,
                subtitleFontSize: this.currentSubtitleFontSize,
                subtitleFontFamily: this.currentSubtitleFont,
                previewHeight:
                    this.mainVideoPlayer?.nativeElement?.clientHeight || 450,
                previewWidth:
                    this.mainVideoPlayer?.nativeElement?.clientWidth || 800,
            });

            if (res && res.success) {
                this.toastr.success(
                    `Đã xuất video thành công: ${outputPath}`,
                    'Hoàn tất',
                );
                if (electron.selectLocalFile) {
                    electron.selectLocalFile(outputPath);
                }
            } else {
                throw new Error(res?.error || 'Lỗi render FFmpeg');
            }
        } catch (err: any) {
            console.error('[exportVideoWithSubtitles] Lỗi:', err);
            this.toastr.error(`Lỗi xuất video: ${err?.message || err}`);
        } finally {
            this.isExportingFrameVideo = false;
            this.cd.detectChanges();
        }
    }

    // Loading / Blind status
    isExtractingAudio: boolean = false;
    isProcessing: boolean = false;
    isProcessingVideo: boolean = false;
    processingStatusTitle: string = '';
    processingStatusMessage: string = '';

    // AI Swarm Multi-Cursor Showcase (autonomous AI video editor choreography)
    aiSwarmActive: boolean = false;
    aiSwarmFading: boolean = false;
    aiSwarmPhase: 'detect' | 'analyze' | 'cut' | 'assemble' | 'edit' | 'done' =
        'detect';
    aiSwarmStatusText: string = '';
    aiSwarmStrategy: string = '';
    aiSwarmPlanSteps: string[] = [];
    aiSwarmActiveStepIndex: number = 0;
    aiSwarmSceneCount: number = 0;
    aiSwarmSelectedCount: number = 0;
    aiSwarmHasCustomPrompt: boolean = false;
    aiSwarmCursors: Array<{
        id: string;
        name: string;
        color: string;
        x: number;
        y: number;
        action: string;
        clicking: boolean;
        visible: boolean;
    }> = [];
    aiSwarmPreviewRect: {
        left: number;
        top: number;
        width: number;
        height: number;
    } | null = null;
    aiSwarmTrackRect: {
        left: number;
        top: number;
        width: number;
        height: number;
    } | null = null;
    aiSwarmTrayRect: {
        left: number;
        top: number;
        width: number;
    } | null = null;
    aiSwarmHighlightRect: {
        left: number;
        top: number;
        width: number;
        height: number;
        color: string;
        label: string;
    } | null = null;
    aiSwarmSlices: Array<{ leftPx: number; active: boolean; color: string }> =
        [];
    aiSwarmGhostCards: Array<{
        id: number;
        label: string;
        range: string;
        thumbUrl?: string | null;
        role?: string;
        x: number;
        y: number;
        color: string;
        opacity: number;
        scale: number;
        rotate: number;
        carrying: boolean;
        carriedBy?: string | null;
    }> = [];
    private aiSwarmTimer: any = null;
    private aiSwarmHideTimer: any = null;
    private aiSwarmAbortToken: number = 0;
    private aiSwarmTick: number = 0;
    private aiSwarmTrackIndex: number = 0;
    private aiSwarmBlockId: string = '';
    private aiSwarmClipTrimStart: number = 0;
    private aiSwarmClipDuration: number = 10;
    private aiSwarmVideoStart: number = 0;
    private aiSwarmFrames: any[] = [];
    private aiSwarmNaturalScenes: Array<{
        startTime: number;
        endTime: number;
        sourceVideoIndex?: number;
    }> = [];
    aiSwarmLiveFrame: {
        url: string;
        label: string;
        time: string;
    } | null = null;
    private aiSwarmPlannedScenes: Array<{
        startTime: number;
        endTime: number;
        prompt?: string;
        role?: string;
        editAction?: string;
        scale?: number;
        muted?: boolean;
    }> = [];

    // Lưu lại Scene hiện tại đang được xử lý (khi bấm Prompt)
    activeDownloadScene: any = null;

    isEditingMasterPrompt: boolean = false;

    allClips: any[] = []; // Chứa danh sách tất cả các câu thoại có trong project

    // --- Timeline & Drag Logic ---
    readonly minPixelsPerSecond: number = 5; // 20% zoom (5 / 25 * 100)
    pixelsPerSecond: number = 25;
    draggingVideo: any = null;
    dragType: 'move' | 'left' | 'right' | null = null;
    dragStartX: number = 0;
    dragStartLeft: number = 0;
    dragStartWidth: number = 0;
    activeSnapTime: number | null = null;

    // --- Timeline Zoom & Scale ---
    zoomInTimeline(event?: MouseEvent) {
        if (event) {
            event.stopPropagation();
        }
        if (this.pixelsPerSecond < 200) {
            this.pixelsPerSecond = Math.min(200, this.pixelsPerSecond + 10);
            this.onZoomChanged();
        }
    }

    zoomOutTimeline(event?: MouseEvent) {
        if (event) {
            event.stopPropagation();
        }
        // Giới hạn zoom nhỏ nhất ở mức 20% (5 px/s) để timeline vẫn dễ nhìn và thao tác
        if (this.pixelsPerSecond > this.minPixelsPerSecond) {
            this.pixelsPerSecond = Math.max(
                this.minPixelsPerSecond,
                this.pixelsPerSecond - 10,
            );
            this.onZoomChanged();
        }
    }

    resetZoom(event?: MouseEvent) {
        if (event) {
            event.stopPropagation();
        }
        this.pixelsPerSecond = 25;
        this.onZoomChanged();
    }

    private zoomDebounceTimer: any = null;
    onZoomChanged() {
        this.updateTimelineTotalWidth();
        if (this.zoomDebounceTimer) {
            clearTimeout(this.zoomDebounceTimer);
        }
        this.zoomDebounceTimer = setTimeout(() => {
            if (this.hasAnyExtractedAudio) {
                this.initWaveSurfers();
            }
        }, 150);
    }

    rulerTicks: number[] = Array.from({ length: 50 }, (_, i) => i);
    trackIndices: number[] = [0];
    timelineTotalWidth: number = 5000;
    currentSubtitleInfo: {
        primaryText: string;
        secondaryText?: string;
        fontFamily?: string;
        fontSize?: number;
        bottom?: number;
    } | null = null;
    filteredMediaItems: any[] = [];
    mockupVideoStyle: { [key: string]: string } = {};

    updateRulerTicks() {
        const count = Math.max(
            50,
            Math.ceil(this.timelineTotalWidth / (10 * this.pixelsPerSecond)) +
                5,
        );
        if (this.rulerTicks.length !== count) {
            this.rulerTicks = Array.from({ length: count }, (_, i) => i);
        }
        if (
            this.trackIndices.length !== this.trackCount ||
            (this.trackCount > 1 && this.trackIndices[0] === 0)
        ) {
            // Hiển thị Track cao hơn ở trên (Track 2 nằm trên Track 1)
            this.trackIndices = Array.from(
                { length: this.trackCount },
                (_, i) => this.trackCount - 1 - i,
            );
        }
    }

    trackByIndex(index: number, item: any): number {
        return index;
    }

    updateTimelineTotalWidth() {
        let maxTime = 120;
        if (this.projectData?.scenes) {
            for (const scene of this.projectData.scenes) {
                if (scene.images) {
                    for (const img of scene.images) {
                        const end = (img.startTime || 0) + (img.duration || 5);
                        if (end > maxTime) maxTime = end;
                    }
                }
                if (scene.videos) {
                    for (const v of scene.videos) {
                        const end = (v.startTime || 0) + (v.duration || 5);
                        if (end > maxTime) maxTime = end;
                    }
                }
                if (scene.subtitles) {
                    for (const s of scene.subtitles) {
                        const end = (s.startTime || 0) + (s.duration || 2);
                        if (end > maxTime) maxTime = end;
                    }
                }
                if (scene.texts) {
                    for (const t of scene.texts) {
                        const end = (t.startTime || 0) + (t.duration || 3);
                        if (end > maxTime) maxTime = end;
                    }
                }
                if (scene.extractedAudios) {
                    for (const a of scene.extractedAudios) {
                        const end = (a.startTime || 0) + (a.duration || 5);
                        if (end > maxTime) maxTime = end;
                    }
                }
            }
        }
        this.timelineTotalWidth = Math.max(
            5000,
            Math.ceil((maxTime + 30) * this.pixelsPerSecond + 300),
        );
        this.updateRulerTicks();
    }

    get rulerTickCount(): number {
        return this.rulerTicks.length;
    }

    // --- Preview Area ---
    previewVideoUrl: string | null = null;
    previewImageUrl: string | null = null;
    previewOverlayImageUrl: string | null = null;
    previewOverlayVideoUrl: string | null = null;
    previewAudioUrl: string | null = null;

    // --- Timeline Player ---
    isPlayingTimeline: boolean = false;
    isPreviewPlaying: boolean = false;

    // --- Transform & Interactive Resize / Scale Controls ---
    isTransformDragging = false;
    transformDragTarget:
        | 'tl'
        | 'tr'
        | 'bl'
        | 'br'
        | 't'
        | 'b'
        | 'l'
        | 'r'
        | 'box'
        | null = null;
    transformStartMouse = { x: 0, y: 0 };
    transformStartBounds = {
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        scale: 1,
        textBottom: 20,
        fontSize: 24,
    };
    transformContainerRect: DOMRect | null = null;

    get hasAnyExtractedAudio(): boolean {
        if (!this.projectData || !this.projectData.scenes) return false;
        return this.projectData.scenes.some(
            (scene: any) =>
                scene.extractedAudios && scene.extractedAudios.length > 0,
        );
    }

    get hasAnySubtitle(): boolean {
        if (!this.projectData || !this.projectData.scenes) return false;
        return this.projectData.scenes.some(
            (scene: any) =>
                scene.subtitles &&
                scene.subtitles.some((sub: any) => sub.audioUrl),
        );
    }

    get hasAnyTextTrack(): boolean {
        if (!this.projectData || !this.projectData.scenes) return false;
        return this.projectData.scenes.some(
            (scene: any) => scene.subtitles && scene.subtitles.length > 0,
        );
    }

    private _buildSubtitleInfoFromSub(sub: any, scene?: any) {
        if (!sub || sub.disabled) return null;
        const matchingExt = scene?.extractedAudios
            ? scene.extractedAudios.find(
                  (a: any) =>
                      (sub.audioId && a.id && sub.audioId === a.id) ||
                      Math.abs(
                          (Number(a.startTime) || 0) -
                              (Number(sub.startTime) || 0),
                      ) < 0.25,
              )
            : null;

        let original =
            sub.originalText ||
            (sub.translations &&
                (sub.translations['original'] || sub.translations['en'])) ||
            matchingExt?.originalText ||
            '';
        let vietnamese =
            sub.vietnameseText ||
            (sub.translations && sub.translations['vi']) ||
            matchingExt?.vietnameseText ||
            '';

        if (
            this.currentSubtitleLang === 'vi' &&
            sub.text &&
            this.isLikelyVietnamese(sub.text)
        ) {
            vietnamese = sub.text;
        } else if (
            (this.currentSubtitleLang === 'original' ||
                this.currentSubtitleLang === 'en') &&
            sub.text &&
            !this.isLikelyVietnamese(sub.text)
        ) {
            original = sub.text;
        }

        if (
            !vietnamese &&
            sub.text &&
            this.isLikelyVietnamese(sub.text)
        ) {
            vietnamese = sub.text;
        }
        if (
            !original &&
            sub.text &&
            !this.isLikelyVietnamese(sub.text)
        ) {
            original = sub.text;
        }

        if (
            original &&
            vietnamese &&
            original.trim().toLowerCase() !== vietnamese.trim().toLowerCase()
        ) {
            return {
                primaryText: original.trim(),
                secondaryText: vietnamese.trim(),
                fontFamily: sub.fontFamily || this.currentSubtitleFont,
                fontSize: sub.fontSize || this.currentSubtitleFontSize,
                bottom:
                    sub.bottom !== undefined
                        ? sub.bottom
                        : this.currentSubtitleBottom,
            };
        }

        const mainText = sub.text || original || vietnamese || '';
        return mainText
            ? {
                  primaryText: mainText,
                  fontFamily: sub.fontFamily || this.currentSubtitleFont,
                  fontSize: sub.fontSize || this.currentSubtitleFontSize,
                  bottom:
                      sub.bottom !== undefined
                          ? sub.bottom
                          : this.currentSubtitleBottom,
              }
            : null;
    }

    private _buildSubtitleInfoFromText(txt: any) {
        if (!txt || txt.disabled) return null;
        const mainText = txt.text || '';
        if (!mainText) return null;
        return {
            primaryText: mainText,
            fontFamily: txt.fontFamily || this.currentSubtitleFont,
            fontSize: txt.fontSize || this.currentSubtitleFontSize,
            bottom:
                txt.bottom !== undefined
                    ? txt.bottom
                    : this.currentSubtitleBottom,
        };
    }

    updateActiveSubtitleInfo() {
        if (!this.projectData || !this.projectData.scenes) {
            this.currentSubtitleInfo = null;
            return;
        }

        // Khi đang tạm dừng và người dùng chọn trực tiếp một đoạn Phụ đề / Text còn bật,
        // hiển thị ngay đoạn đó trên preview để mọi chỉnh sửa (chữ, font, cỡ chữ, vị trí) cập nhật tức thì.
        if (
            !this.isPlayingTimeline &&
            this.activeItem &&
            !this.activeItem.disabled &&
            this.getItemType(this.activeItem) === 'text'
        ) {
            for (const scene of this.projectData.scenes) {
                if (scene.subtitles && scene.subtitles.includes(this.activeItem)) {
                    this.currentSubtitleInfo = this._buildSubtitleInfoFromSub(
                        this.activeItem,
                        scene,
                    );
                    return;
                }
                if (scene.texts && scene.texts.includes(this.activeItem)) {
                    this.currentSubtitleInfo = this._buildSubtitleInfoFromText(
                        this.activeItem,
                    );
                    return;
                }
            }
        }

        for (const scene of this.projectData.scenes) {
            if (scene.subtitles) {
                for (const sub of scene.subtitles) {
                    if (sub.disabled) continue;
                    const start = sub.startTime || 0;
                    const end = start + (sub.duration || 3);
                    if (
                        this.currentTimelineTime >= start &&
                        this.currentTimelineTime < end
                    ) {
                        this.currentSubtitleInfo =
                            this._buildSubtitleInfoFromSub(sub, scene);
                        return;
                    }
                }
            }

            if (scene.texts) {
                for (const txt of scene.texts) {
                    if (txt.disabled) continue;
                    const start = txt.startTime || 0;
                    const end = start + (txt.duration || 3);
                    if (
                        this.currentTimelineTime >= start &&
                        this.currentTimelineTime < end
                    ) {
                        const info = this._buildSubtitleInfoFromText(txt);
                        if (info) {
                            this.currentSubtitleInfo = info;
                            return;
                        }
                    }
                }
            }
        }
        this.currentSubtitleInfo = null;
    }

    /** Lay text phu de theo ma ngon ngu tu 1 item (goc hoac ban sao) */
    getSubtitleTextByLang(sub: any, langCode: string): string {
        if (!sub) return '';
        if (langCode === 'vi') {
            return (
                sub.vietnameseText ||
                (sub.translations && sub.translations['vi']) ||
                ''
            );
        }
        if (langCode === 'original' || langCode === 'en') {
            return (
                sub.originalText ||
                (sub.translations && sub.translations['original']) ||
                (sub.translations && sub.translations['en']) ||
                ''
            );
        }
        return (sub.translations && sub.translations[langCode]) || '';
    }

    /** Ghi text vao dung slot ngon ngu cua item phu de */
    setSubtitleTextByLang(sub: any, langCode: string, text: string): void {
        if (!sub) return;
        if (langCode === 'vi') {
            sub.vietnameseText = text;
            if (!sub.translations) sub.translations = {};
            sub.translations['vi'] = text;
        } else {
            sub.originalText = text;
            if (!sub.translations) sub.translations = {};
            sub.translations['original'] = text;
            sub.translations['en'] = text;
        }
    }

    onSubtitleTextChange(sub: any) {
        if (!sub) return;

        const text = (sub.text || '').trim();
        if (text) {
            // GHI DONG THOI (dual-write): luon cap nhat ca 2 ban dich
            // de moi ngon ngu hien thi luon khop voi noi dung vua sua.
            sub.originalText = text;
            sub.vietnameseText = text;
            if (!sub.translations) sub.translations = {};
            sub.translations['original'] = text;
            sub.translations['en'] = text;
            sub.translations['vi'] = text;
            // Danh dau phu de da duoc sua tay de sync khong ghi de lai
            sub.textEdited = true;
        } else {
            // Xoa rong: chi xoa ngon ngu dang chon, giu ngon ngu con lai
            if (this.currentSubtitleLang === 'vi') {
                sub.vietnameseText = '';
                if (!sub.translations) sub.translations = {};
                sub.translations['vi'] = '';
            } else {
                sub.originalText = '';
                if (!sub.translations) sub.translations = {};
                sub.translations['original'] = '';
                sub.translations['en'] = '';
            }
        }

        this.updateActiveSubtitleInfo();
        this.updateFilteredMediaItems();
        this.markDirty();
        this.saveData();
        this.cd.detectChanges();
    }


    get currentSubtitleText(): string | null {
        const info = this.currentSubtitleInfo;
        if (!info) return null;
        return info.secondaryText
            ? `${info.primaryText}\n${info.secondaryText}`
            : info.primaryText;
    }

    currentTimelineTime: number = 0;
    timelineTimer: any = null;
    activeVideo: any = null;
    activeImage: any = null;
    activeOverlayVideo: any = null;
    activeAudio: any = null;

    // ViewChild cho tính năng upload khung SVG tùy chỉnh
    @ViewChild('customSvgInput')
    customSvgInput?: ElementRef<HTMLInputElement>;
    @ViewChild('quadEditContainer')
    quadEditContainer?: ElementRef<HTMLDivElement>;
    @ViewChild('editQuadContainer')
    editQuadContainer?: ElementRef<HTMLDivElement>;

    // Khai báo ViewChild để truy cập video tag trong template
    @ViewChild('mockupFrameContainer')
    mockupFrameContainer?: ElementRef<HTMLDivElement>;
    @ViewChild('mainVideoPlayer')
    mainVideoPlayer?: ElementRef<HTMLVideoElement>;
    @ViewChild('mainImagePlayer')
    mainImagePlayer?: ElementRef<HTMLImageElement>;
    @ViewChild('overlayImagePlayer')
    overlayImagePlayer?: ElementRef<HTMLImageElement>;
    @ViewChild('overlayVideoPlayer')
    overlayVideoPlayer?: ElementRef<HTMLVideoElement>;
    @ViewChild('mainAudioPlayer')
    mainAudioPlayer?: ElementRef<HTMLAudioElement>;
    @ViewChild('playheadNeedle') playheadNeedle?: ElementRef<HTMLDivElement>;
    @ViewChild('imageContextMenuTrigger', { read: MatMenuTrigger })
    imageContextMenuTrigger?: MatMenuTrigger;
    @ViewChild('videoContextMenuTrigger', { read: MatMenuTrigger })
    videoContextMenuTrigger?: MatMenuTrigger;
    @ViewChild('gridPreviewContextMenuTrigger', { read: MatMenuTrigger })
    gridPreviewContextMenuTrigger?: MatMenuTrigger;
    @ViewChild('audioContextMenuTrigger', { read: MatMenuTrigger })
    audioContextMenuTrigger?: MatMenuTrigger;
    @ViewChild('textContextMenuTrigger', { read: MatMenuTrigger })
    textContextMenuTrigger?: MatMenuTrigger;
    @ViewChild('customTextContextMenuTrigger', { read: MatMenuTrigger })
    customTextContextMenuTrigger?: MatMenuTrigger;

    contextMenuPosition = { x: 0, y: 0 };
    selectedContextData: any = null;

    // Quản lý chọn nhiều item & kéo chọn vùng (Marquee selection)
    selectedItems = new Set<any>();
    isMarqueeSelecting = false;
    marqueeStartPos = { x: 0, y: 0 };
    marqueeBox = { left: 0, top: 0, width: 0, height: 0, visible: false };

    isItemSelected(item: any): boolean {
        return item ? this.selectedItems.has(item) : false;
    }

    onTracksAreaMouseDown(e: MouseEvent) {
        if (e.button !== 0) return;
        const target = e.target as HTMLElement;
        // Bỏ qua nếu bấm vào: sticky header, button, resize scrubber/trim, video move drag
        if (
            target.closest('.sticky') ||
            target.closest('button') ||
            target.closest('.cursor-ew-resize') ||
            target.closest('.cursor-move')
        ) {
            return;
        }

        e.preventDefault();

        const container = document.getElementById('timeline-content-inner');
        if (!container) return;

        const rect = container.getBoundingClientRect();
        this.isMarqueeSelecting = true;
        this.marqueeStartPos = {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
        };
        this.marqueeBox = {
            left: this.marqueeStartPos.x,
            top: this.marqueeStartPos.y,
            width: 0,
            height: 0,
            visible: false,
        };

        if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
            if (!target.closest('.timeline-block')) {
                this.selectedItems.clear();
                this.activeItem = null;
            }
        }
    }

    @HostListener('document:mousemove', ['$event'])
    onDocumentMouseMove(e: MouseEvent) {
        if (this.isTransformDragging) {
            this.onTransformDragMove(e);
            return;
        }
        if (!this.isMarqueeSelecting) return;
        e.preventDefault();

        const container = document.getElementById('timeline-content-inner');
        if (!container) return;

        const rect = container.getBoundingClientRect();
        const curX = e.clientX - rect.left;
        const curY = e.clientY - rect.top;

        const left = Math.min(this.marqueeStartPos.x, curX);
        const top = Math.min(this.marqueeStartPos.y, curY);
        const width = Math.abs(curX - this.marqueeStartPos.x);
        const height = Math.abs(curY - this.marqueeStartPos.y);

        if (width > 3 || height > 3) {
            this.marqueeBox = {
                left,
                top,
                width,
                height,
                visible: true,
            };

            // Tính toán khoảng thời gian (trục X)
            const selStartPx = Math.max(0, left);
            const selEndPx = Math.max(0, left + width);
            const selStartTime = selStartPx / this.pixelsPerSecond;
            const selEndTime = selEndPx / this.pixelsPerSecond;

            // Tính toán khoảng quét theo trục Y (để chọn riêng từng Track: Video, Phụ đề, hoặc Audio)
            const selTop = top;
            const selBottom = top + height;

            const imagesTrackEl = document.getElementById(
                'timeline-track-images',
            );
            const videoTrackEl = document.getElementById(
                'timeline-track-video',
            );
            const subsTrackEl = document.getElementById(
                'timeline-track-subtitles',
            );
            const textsTrackEl = document.getElementById(
                'timeline-track-texts',
            );
            const audioTrackEl = document.getElementById(
                'timeline-track-audio',
            );

            let selectImages = false;
            let selectVideo = false;
            let selectSubs = false;
            let selectTexts = false;
            let selectAudio = false;

            if (imagesTrackEl) {
                const tr = imagesTrackEl.getBoundingClientRect();
                const trackTop = tr.top - rect.top;
                const trackBottom = tr.bottom - rect.top;
                if (selBottom >= trackTop && selTop <= trackBottom)
                    selectImages = true;
            }

            if (videoTrackEl) {
                const tr = videoTrackEl.getBoundingClientRect();
                const trackTop = tr.top - rect.top;
                const trackBottom = tr.bottom - rect.top;
                if (selBottom >= trackTop && selTop <= trackBottom)
                    selectVideo = true;
            } else {
                if (selBottom >= 28 && selTop <= 124) selectVideo = true;
            }

            if (subsTrackEl) {
                const tr = subsTrackEl.getBoundingClientRect();
                const trackTop = tr.top - rect.top;
                const trackBottom = tr.bottom - rect.top;
                if (selBottom >= trackTop && selTop <= trackBottom)
                    selectSubs = true;
            } else {
                if (selBottom >= 124 && selTop <= 180) selectSubs = true;
            }

            if (textsTrackEl) {
                const tr = textsTrackEl.getBoundingClientRect();
                const trackTop = tr.top - rect.top;
                const trackBottom = tr.bottom - rect.top;
                if (selBottom >= trackTop && selTop <= trackBottom)
                    selectTexts = true;
            }

            if (audioTrackEl) {
                const tr = audioTrackEl.getBoundingClientRect();
                const trackTop = tr.top - rect.top;
                const trackBottom = tr.bottom - rect.top;
                if (selBottom >= trackTop && selTop <= trackBottom)
                    selectAudio = true;
            } else {
                if (selBottom >= 180 && selTop <= 280) selectAudio = true;
            }

            if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
                this.selectedItems.clear();
            }

            if (this.projectData && this.projectData.scenes) {
                for (const scene of this.projectData.scenes) {
                    // Check images (chỉ khi vùng chọn chạm vào dòng Hình ảnh)
                    if (selectImages && scene.images) {
                        for (const img of scene.images) {
                            const iStart = img.startTime || 0;
                            const iEnd = iStart + (img.duration || 5);
                            if (iEnd > selStartTime && iStart < selEndTime) {
                                this.selectedItems.add(img);
                            }
                        }
                    }
                    // Check videos (chỉ khi vùng chọn chạm vào dòng Video)
                    if (selectVideo && scene.videos) {
                        for (const v of scene.videos) {
                            const vStart = v.startTime || 0;
                            const vEnd = vStart + (v.duration || 5);
                            if (vEnd > selStartTime && vStart < selEndTime) {
                                this.selectedItems.add(v);
                            }
                        }
                    }
                    // Check subtitles (chỉ khi vùng chọn chạm vào dòng Phụ đề)
                    if (selectSubs && scene.subtitles) {
                        for (const sub of scene.subtitles) {
                            const sStart = sub.startTime || 0;
                            const sEnd = sStart + (sub.duration || 3);
                            if (sEnd > selStartTime && sStart < selEndTime) {
                                this.selectedItems.add(sub);
                            }
                        }
                    }
                    // Check texts (chỉ khi vùng chọn chạm vào dòng Text riêng biệt)
                    if (selectTexts && scene.texts) {
                        for (const txt of scene.texts) {
                            const tStart = txt.startTime || 0;
                            const tEnd = tStart + (txt.duration || 3);
                            if (tEnd > selStartTime && tStart < selEndTime) {
                                this.selectedItems.add(txt);
                            }
                        }
                    }
                    // Check extractedAudios (chỉ khi vùng chọn chạm vào dòng Âm thanh gốc)
                    if (selectAudio && scene.extractedAudios) {
                        for (const ext of scene.extractedAudios) {
                            const eStart = ext.startTime || 0;
                            const eEnd = eStart + (ext.duration || 5);
                            if (eEnd > selStartTime && eStart < selEndTime) {
                                this.selectedItems.add(ext);
                            }
                        }
                    }
                }
            }
        }
    }

    @HostListener('document:mouseup', ['$event'])
    onDocumentMouseUp(e: MouseEvent) {
        if (this.isTransformDragging) {
            this.onTransformDragEnd();
        }
        if (!this.isMarqueeSelecting) return;
        this.isMarqueeSelecting = false;
        this.marqueeBox.visible = false;
        if (this.selectedItems.size > 0 && !this.activeItem) {
            this.activeItem = Array.from(this.selectedItems)[0];
        }
        this.cd.detectChanges();
    }

    selectAllItems() {
        this.selectedItems.clear();
        if (!this.projectData || !this.projectData.scenes) return;

        let totalCount = 0;
        for (const scene of this.projectData.scenes) {
            if (scene.images) {
                for (const img of scene.images) {
                    this.selectedItems.add(img);
                    totalCount++;
                }
            }
            if (scene.videos) {
                for (const v of scene.videos) {
                    this.selectedItems.add(v);
                    totalCount++;
                }
            }
            if (scene.subtitles) {
                for (const s of scene.subtitles) {
                    this.selectedItems.add(s);
                    totalCount++;
                }
            }
            if (scene.texts) {
                for (const t of scene.texts) {
                    this.selectedItems.add(t);
                    totalCount++;
                }
            }
            if (scene.extractedAudios) {
                for (const a of scene.extractedAudios) {
                    this.selectedItems.add(a);
                    totalCount++;
                }
            }
        }

        if (totalCount > 0) {
            this.toastr.info(
                `Đã chọn toàn bộ ${totalCount} đối tượng trên Timeline! Nhấn Delete / Backspace để xoá.`,
            );
            this.cd.detectChanges();
        }
    }

    deleteSelectedItems() {
        let count = 0;
        if (this.selectedItems.size === 0) {
            if (this.activeItem) {
                this.selectedItems.add(this.activeItem);
            } else {
                return;
            }
        }

        if (this.projectData && this.projectData.scenes) {
            for (
                let sceneIdx = 0;
                sceneIdx < this.projectData.scenes.length;
                sceneIdx++
            ) {
                const scene = this.projectData.scenes[sceneIdx];

                if (scene.images) {
                    const beforeLen = scene.images.length;
                    scene.images.forEach((img: any) => {
                        if (this.selectedItems.has(img)) {
                            this.addMediaItemToPool('image', img);
                        }
                    });
                    scene.images = scene.images.filter(
                        (img: any) => !this.selectedItems.has(img),
                    );
                    count += beforeLen - scene.images.length;
                }

                if (scene.videos) {
                    const beforeLen = scene.videos.length;
                    scene.videos.forEach((v: any) => {
                        if (this.selectedItems.has(v)) {
                            this.addMediaItemToPool('video', v);
                        }
                    });
                    scene.videos = scene.videos.filter(
                        (v: any) => !this.selectedItems.has(v),
                    );
                    count += beforeLen - scene.videos.length;
                }

                if (scene.subtitles) {
                    const beforeLen = scene.subtitles.length;
                    scene.subtitles = scene.subtitles.filter(
                        (s: any) => !this.selectedItems.has(s),
                    );
                    count += beforeLen - scene.subtitles.length;
                }

                if (scene.texts) {
                    const beforeLen = scene.texts.length;
                    scene.texts = scene.texts.filter(
                        (t: any) => !this.selectedItems.has(t),
                    );
                    count += beforeLen - scene.texts.length;
                }

                if (scene.extractedAudios) {
                    const beforeLen = scene.extractedAudios.length;
                    scene.extractedAudios.forEach((a: any) => {
                        if (this.selectedItems.has(a)) {
                            this.addMediaItemToPool('audio', a);
                        }
                    });
                    scene.extractedAudios = scene.extractedAudios.filter(
                        (a: any) => !this.selectedItems.has(a),
                    );
                    count += beforeLen - scene.extractedAudios.length;
                }
            }
        }

        this.selectedItems.clear();
        this.activeItem = null;
        this.activeVideo = null;
        this.activeOverlayVideo = null;
        this.previewVideoUrl = null;
        this.previewImageUrl = null;
        this.previewOverlayImageUrl = null;
        this.previewOverlayVideoUrl = null;
        this.previewAudioUrl = null;
        this.currentSubtitleInfo = null;
        if (this.isPlayingTimeline) {
            this.pauseTimeline();
        }
        this.currentTimelineTime = 0;

        // Nếu không còn bất kỳ video hay hình ảnh nào trong toàn bộ dự án -> tắt mockup frame
        const hasRemainingMedia = this.projectData?.scenes?.some(
            (s: any) =>
                (s.videos && s.videos.length > 0) ||
                (s.images && s.images.length > 0),
        );
        if (!hasRemainingMedia) {
            this.selectedFrame = null;
        }

        if (count > 0) {
            this.toastr.success(`Đã xoá ${count} mục khỏi Timeline!`);
            this.normalizeData();
            this.saveData(true);
            this.updateActiveSubtitleInfo();
            this.updateTimelineSync(true);
            this.cd.markForCheck();
            this.cd.detectChanges();
            setTimeout(() => {
                this.cleanupOrphanedWaveSurfers();
                this.updateLines();
                this.initWaveSurfers();
            }, 50);
        }
    }

    onPreviewContextMenu(event: MouseEvent) {
        event.preventDefault();
        event.stopPropagation();
        if (this.activeVideo) {
            // Tìm sceneIdx và vIdx của activeVideo
            let foundScene = null;
            let foundSceneIdx = -1;
            let foundVIdx = -1;
            if (this.projectData?.scenes) {
                for (
                    let sIdx = 0;
                    sIdx < this.projectData.scenes.length;
                    sIdx++
                ) {
                    const scene = this.projectData.scenes[sIdx];
                    if (scene.videos) {
                        const vIdx = scene.videos.indexOf(this.activeVideo);
                        if (vIdx !== -1) {
                            foundScene = scene;
                            foundSceneIdx = sIdx;
                            foundVIdx = vIdx;
                            break;
                        }
                    }
                }
            }
            this.onGridPreviewContextMenu(
                event,
                this.activeVideo,
                foundScene,
                foundSceneIdx,
                foundVIdx,
                'video',
            );
        } else if (
            this.activeItem &&
            this.activeItem.imageUrl &&
            !this.activeItem.videoUrl
        ) {
            let foundScene = null;
            let foundSceneIdx = -1;
            let foundImgIdx = -1;
            if (this.projectData?.scenes) {
                for (
                    let sIdx = 0;
                    sIdx < this.projectData.scenes.length;
                    sIdx++
                ) {
                    const scene = this.projectData.scenes[sIdx];
                    if (scene.images) {
                        const imgIdx = scene.images.indexOf(this.activeItem);
                        if (imgIdx !== -1) {
                            foundScene = scene;
                            foundSceneIdx = sIdx;
                            foundImgIdx = imgIdx;
                            break;
                        }
                    }
                }
            }
            this.onGridPreviewContextMenu(
                event,
                this.activeItem,
                foundScene,
                foundSceneIdx,
                foundImgIdx,
                'image',
            );
        } else {
            // Tìm video tại mốc thời gian hiện tại
            let currentVideo = null;
            let currentScene = null;
            let currentSceneIdx = -1;
            let currentVIdx = -1;
            const cTime = this.currentTimelineTime || 0;

            if (this.projectData?.scenes) {
                for (
                    let sIdx = 0;
                    sIdx < this.projectData.scenes.length;
                    sIdx++
                ) {
                    const scene = this.projectData.scenes[sIdx];
                    if (scene.videos) {
                        for (let vIdx = 0; vIdx < scene.videos.length; vIdx++) {
                            const v = scene.videos[vIdx];
                            const vStart = v.startTime || 0;
                            const vEnd = vStart + (v.duration || 5);
                            if (cTime >= vStart && cTime <= vEnd) {
                                currentVideo = v;
                                currentScene = scene;
                                currentSceneIdx = sIdx;
                                currentVIdx = vIdx;
                                break;
                            }
                        }
                    }
                    if (currentVideo) break;
                }
            }

            if (currentVideo) {
                this.onGridPreviewContextMenu(
                    event,
                    currentVideo,
                    currentScene,
                    currentSceneIdx,
                    currentVIdx,
                    'video',
                );
            } else if (
                this.projectData?.scenes?.length &&
                this.projectData.scenes[0]?.videos?.length
            ) {
                const firstScene = this.projectData.scenes[0];
                const firstVideo = firstScene.videos[0];
                this.onGridPreviewContextMenu(
                    event,
                    firstVideo,
                    firstScene,
                    0,
                    0,
                    'video',
                );
            }
        }
    }

    onGridPreviewContextMenu(
        event: MouseEvent,
        item: any,
        scene: any,
        sceneIdx: number,
        itemIdx: number,
        type: 'video' | 'image' = 'video',
    ) {
        event.preventDefault();
        event.stopPropagation();
        if (item && !this.selectedItems.has(item)) {
            this.selectedItems.clear();
            this.selectedItems.add(item);
            this.activeItem = item;
            if (type === 'video') {
                this.activeVideo = item;
            }
        }
        if (type === 'video') {
            this.selectedContextData = {
                video: item,
                scene,
                sceneIdx,
                vIdx: itemIdx,
                type: 'video',
            };
        } else {
            this.selectedContextData = {
                item,
                scene,
                sceneIdx,
                imgIdx: itemIdx,
                type: 'image',
            };
        }
        this.contextMenuPosition = { x: event.clientX, y: event.clientY };
        this.cd.detectChanges();
        if (this.gridPreviewContextMenuTrigger) {
            this.gridPreviewContextMenuTrigger.openMenu();
        }
    }

    onVideoContextMenu(
        event: MouseEvent,
        video: any,
        scene: any,
        sceneIdx: number,
        vIdx: number,
    ) {
        event.preventDefault();
        event.stopPropagation();
        if (!this.selectedItems.has(video)) {
            this.selectedItems.clear();
            this.selectedItems.add(video);
            this.activeItem = video;
        }
        this.activeVideo = video;
        this.selectedFrame = video?.frame || null;
        if (this.selectedFrame && !this.selectedFrame.bgDataUrl) {
            this.loadFrameAssets();
        }
        this.selectedContextData = {
            video,
            scene,
            sceneIdx,
            vIdx,
            type: 'video',
        };
        this.contextMenuPosition = { x: event.clientX, y: event.clientY };
        this.cd.detectChanges();
        if (this.videoContextMenuTrigger) {
            this.videoContextMenuTrigger.openMenu();
        }
    }

    onAudioContextMenu(
        event: MouseEvent,
        item: any,
        scene: any,
        sceneIdx: number,
        itemIdx: number,
        type: 'sub' | 'extracted',
    ) {
        event.preventDefault();
        event.stopPropagation();
        if (!this.selectedItems.has(item)) {
            this.selectedItems.clear();
            this.selectedItems.add(item);
            this.activeItem = item;
        }
        this.selectedContextData = {
            item,
            scene,
            sceneIdx,
            subIdx: type === 'sub' ? itemIdx : undefined,
            aIdx: type === 'extracted' ? itemIdx : undefined,
            type,
        };
        this.contextMenuPosition = { x: event.clientX, y: event.clientY };
        this.cd.detectChanges();
        if (this.audioContextMenuTrigger) {
            this.audioContextMenuTrigger.openMenu();
        }
    }

    onTextContextMenu(
        event: MouseEvent,
        item: any,
        scene: any,
        sceneIdx: number,
        subIdx: number,
    ) {
        this.onSubtitleContextMenu(event, item, scene, sceneIdx, subIdx);
    }

    onSubtitleContextMenu(
        event: MouseEvent,
        item: any,
        scene: any,
        sceneIdx: number,
        subIdx: number,
    ) {
        event.preventDefault();
        event.stopPropagation();
        if (!this.selectedItems.has(item)) {
            this.selectedItems.clear();
            this.selectedItems.add(item);
            this.activeItem = item;
        }
        this.selectedContextData = {
            item,
            scene,
            sceneIdx,
            subIdx,
            type: 'text',
        };
        this.contextMenuPosition = { x: event.clientX, y: event.clientY };
        this.cd.detectChanges();
        if (this.textContextMenuTrigger) {
            this.textContextMenuTrigger.openMenu();
        }
    }

    onImageContextMenu(
        event: MouseEvent,
        item: any,
        scene: any,
        sceneIdx: number,
        imgIdx: number,
    ) {
        event.preventDefault();
        event.stopPropagation();
        if (!this.selectedItems.has(item)) {
            this.selectedItems.clear();
            this.selectedItems.add(item);
            this.activeItem = item;
        }
        this.selectedContextData = {
            item,
            scene,
            sceneIdx,
            imgIdx,
            type: 'image',
        };
        this.contextMenuPosition = { x: event.clientX, y: event.clientY };
        this.cd.detectChanges();
        if (this.imageContextMenuTrigger) {
            this.imageContextMenuTrigger.openMenu();
        }
    }

    getMediaFileName(item: any): string {
        if (!item) return '';
        if (typeof item === 'string') {
            const clean = item.split('?')[0].split('#')[0];
            const name =
                clean.substring(clean.lastIndexOf('/') + 1) ||
                clean.substring(clean.lastIndexOf('\\') + 1);
            try {
                return decodeURIComponent(name) || item;
            } catch (e) {
                return name || item;
            }
        }
        const raw = item._raw || item;
        const candidateUrl =
            item.videoUrl ||
            item.imageUrl ||
            item.audioUrl ||
            item.src ||
            item.url ||
            item.path ||
            item.fileName ||
            item.name ||
            raw.videoUrl ||
            raw.imageUrl ||
            raw.audioUrl ||
            raw.src ||
            raw.url ||
            raw.path ||
            raw.fileName ||
            raw.name ||
            raw.controlImageUrl;

        if (candidateUrl && typeof candidateUrl === 'string') {
            const clean = candidateUrl.split('?')[0].split('#')[0];
            const name =
                clean.substring(clean.lastIndexOf('/') + 1) ||
                clean.substring(clean.lastIndexOf('\\') + 1);
            if (name && name.trim()) {
                try {
                    return decodeURIComponent(name.trim());
                } catch (e) {
                    return name.trim();
                }
            }
        }

        if (item.prompt || raw.prompt) {
            return (item.prompt || raw.prompt).trim();
        }
        if (item.title || raw.title) {
            return (item.title || raw.title).trim();
        }
        if (item.text || raw.text) {
            return (item.text || raw.text).trim();
        }
        if (item.sceneIdx !== undefined && item.sceneIdx !== null) {
            const prefix = item.type === 'image' ? 'Hình ảnh ' : 'Video ';
            return `${prefix}${item.sceneIdx + 1}`;
        }
        return 'Tập tin media';
    }

    onCustomTextContextMenu(
        event: MouseEvent,
        item: any,
        scene: any,
        sceneIdx: number,
        textIdx: number,
    ) {
        event.preventDefault();
        event.stopPropagation();
        if (!this.selectedItems.has(item)) {
            this.selectedItems.clear();
            this.selectedItems.add(item);
            this.activeItem = item;
        }
        this.selectedContextData = {
            item,
            scene,
            sceneIdx,
            textIdx,
            type: 'customText',
        };
        this.contextMenuPosition = { x: event.clientX, y: event.clientY };
        this.cd.detectChanges();
        if (this.customTextContextMenuTrigger) {
            this.customTextContextMenuTrigger.openMenu();
        }
    }

    openEditTextDialog(sub: any) {
        if (!sub) return;
        const newText = prompt('Chỉnh sửa nội dung phụ đề:', sub.text || '');
        if (newText !== null) {
            sub.text = newText.trim();
            this.saveData();
            this.toastr.success('Đã cập nhật nội dung phụ đề!');
        }
    }

    openEditCustomTextDialog(txt: any) {
        if (!txt) return;
        const currentContent = txt.text || '';
        const newText = prompt(
            'Chỉnh sửa nội dung văn bản (Track Text):',
            currentContent,
        );
        if (newText !== null) {
            txt.text = newText.trim();
            this.updateActiveSubtitleInfo();
            this.updateTimelineSync(true);
            this.saveData();
            this.cd.detectChanges();
            this.toastr.success('Đã cập nhật nội dung văn bản!');
        }
    }

    addNewTextTrackItem() {
        this.addNewSubtitleItem();
    }

    addNewSubtitleItem(customText?: string) {
        if (!this.projectData) this.projectData = { scenes: [] };
        if (!this.projectData.scenes || this.projectData.scenes.length === 0) {
            this.projectData.scenes.push({
                id: `scene_${Date.now()}`,
                subtitles: [],
                texts: [],
                videos: [],
                prompt: '',
            });
        }
        const text =
            typeof customText === 'string' && customText.trim()
                ? customText.trim()
                : 'Đoạn phụ đề mới';

        let targetScene = this.projectData.scenes[0];
        for (const sc of this.projectData.scenes) {
            const scStart = Number(sc.startTime) || 0;
            const scEnd = scStart + (Number(sc.duration) || 5);
            if (
                this.currentTimelineTime >= scStart &&
                this.currentTimelineTime < scEnd
            ) {
                targetScene = sc;
                break;
            }
        }
        if (!targetScene.subtitles) targetScene.subtitles = [];

        const startTime = this.currentTimelineTime || 0;
        const newItem = {
            id: Date.now(),
            text: text,
            startTime: startTime,
            duration: 3,
            type: 'subtitle',
            fontSize: this.currentSubtitleFontSize || 24,
            fontFamily: this.currentSubtitleFont || 'Inter',
            bottom: this.currentSubtitleBottom || 40,
            x: 0,
            y: 0,
        };
        targetScene.subtitles.push(newItem);

        this.setActiveItem(newItem);
        this.updateTimelineTotalWidth();
        this.updateRulerTicks();
        this.updateActiveSubtitleInfo();
        this.updateTimelineSync(true);
        this.saveData();
        this.cd.detectChanges();
        this.toastr.success('Đã thêm đoạn phụ đề mới!');
    }

    addNewCustomTextItem(customText?: string) {
        if (!this.projectData) this.projectData = { scenes: [] };
        if (!this.projectData.scenes || this.projectData.scenes.length === 0) {
            this.projectData.scenes.push({
                id: `scene_${Date.now()}`,
                subtitles: [],
                texts: [],
                videos: [],
                prompt: '',
            });
        }
        const text =
            typeof customText === 'string' && customText.trim()
                ? customText.trim()
                : 'Văn bản mới';

        let targetScene = this.projectData.scenes[0];
        for (const sc of this.projectData.scenes) {
            const scStart = Number(sc.startTime) || 0;
            const scEnd = scStart + (Number(sc.duration) || 5);
            if (
                this.currentTimelineTime >= scStart &&
                this.currentTimelineTime < scEnd
            ) {
                targetScene = sc;
                break;
            }
        }
        if (!targetScene.texts) targetScene.texts = [];

        const startTime = this.currentTimelineTime || 0;
        const newItem = {
            id: Date.now(),
            text: text,
            startTime: startTime,
            duration: 3,
            type: 'customText',
            fontSize: this.currentSubtitleFontSize || 24,
            fontFamily: this.currentSubtitleFont || 'Inter',
            bottom: this.currentSubtitleBottom || 40,
            x: 0,
            y: 0,
        };
        targetScene.texts.push(newItem);

        this.setActiveItem(newItem);
        this.updateTimelineTotalWidth();
        this.updateRulerTicks();
        this.updateActiveSubtitleInfo();
        this.updateTimelineSync(true);
        this.saveData();
        this.cd.detectChanges();
        this.toastr.success('Đã thêm đoạn Text mới vào Track Văn bản!');
    }

    removeCustomText(sceneIdx: number, textIdx: number) {
        const scene = this.projectData?.scenes?.[sceneIdx];
        if (!scene || !scene.texts) return;

        this.alert({
            title: 'Xóa đoạn Text',
            message:
                'Bạn có chắc chắn muốn xóa đoạn Text này khỏi Track Text không?',
            confirm: 'Xóa',
            cb: () => {
                scene.texts.splice(textIdx, 1);
                this.selectedItems.clear();
                this.activeItem = null;
                this.updateActiveSubtitleInfo();
                this.updateTimelineSync(true);
                this.saveData();
                this.toastr.warning('Đã xóa đoạn text!');
                this.cd.detectChanges();
            },
        });
    }

    async addNewImageItem() {
        if (!this.projectData) this.projectData = { scenes: [] };
        if (!this.projectData.scenes || this.projectData.scenes.length === 0) {
            this.projectData.scenes.push({
                id: `scene_${Date.now()}`,
                subtitles: [],
                texts: [],
                videos: [],
                images: [],
                prompt: '',
            });
        }

        const electronApi = (window as any).electron;
        if (
            electronApi &&
            electronApi.getPathForFile &&
            electronApi.selectLocalFile
        ) {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/*';
            input.onchange = async (e: any) => {
                const file = e.target.files[0];
                if (!file) return;

                let originalPath = '';
                if (electronApi.getPathForFile) {
                    try { originalPath = electronApi.getPathForFile(file) || ''; } catch (err) {}
                }
                if (!originalPath && (file as any).path) {
                    originalPath = (file as any).path;
                }

                this.toastr.info('Đang xử lý hình ảnh, vui lòng đợi...');
                const uuid = this.projectData?.uuid || this.data?.uuid;
                const customDir = uuid ? `tts/admin/${uuid}` : undefined;
                let finalPath = '';

                if (originalPath && electronApi.selectLocalFile) {
                    const localFilePath = await electronApi.selectLocalFile(
                        originalPath,
                        customDir,
                    );
                    finalPath = localFilePath.startsWith('file://')
                        ? localFilePath
                        : `file://${localFilePath.replace(/\\/g, '/')}`;
                } else if (originalPath) {
                    finalPath = `file://${originalPath.replace(/\\/g, '/')}`;
                } else {
                    finalPath = URL.createObjectURL(file);
                }

                const firstScene = this.projectData.scenes[0];
                if (!firstScene.images) firstScene.images = [];

                let maxStart = this.currentTimelineTime || 0;
                firstScene.images.forEach((img: any) => {
                    const end = (img.startTime || 0) + (img.duration || 5);
                    if (end > maxStart) maxStart = end;
                });

                const newItem = {
                    id: Date.now(),
                    imageUrl: finalPath,
                    title:
                        file.name ||
                        'Hình ảnh ' + (firstScene.images.length + 1),
                    startTime: maxStart,
                    duration: 5,
                    type: 'image',
                };
                firstScene.images.push(newItem);

                this.setActiveItem(newItem);
                this.previewImageUrl = finalPath;
                this.previewVideoUrl = null;
                this.updateTimelineTotalWidth();
                this.updateRulerTicks();
                this.saveData(true);
                this.cd.detectChanges();
                this.toastr.success('Đã thêm Hình ảnh mới vào Track Hình ảnh!');
            };
            input.click();
            return;
        }

        const imgUrl = prompt(
            'Nhập đường dẫn hình ảnh (URL hoặc đường dẫn file):',
        );
        if (!imgUrl || !imgUrl.trim()) return;

        const firstScene = this.projectData.scenes[0];
        if (!firstScene.images) firstScene.images = [];

        const startTime = this.currentTimelineTime || 0;
        const newItem = {
            id: Date.now(),
            imageUrl: imgUrl.trim(),
            title: 'Hình ảnh ' + (firstScene.images.length + 1),
            startTime: startTime,
            duration: 5,
            type: 'image',
        };
        firstScene.images.push(newItem);

        this.setActiveItem(newItem);
        this.previewImageUrl = imgUrl.trim();
        this.previewVideoUrl = null;
        this.updateTimelineTotalWidth();
        this.updateRulerTicks();
        this.saveData(true);
        this.cd.detectChanges();
        this.toastr.success('Đã thêm Hình ảnh mới vào Track Hình ảnh!');
    }

    removeImageItem(sceneIdx: number, imgIdx: number) {
        const scene = this.projectData?.scenes?.[sceneIdx];
        if (!scene || !scene.images) return;

        this.alert({
            title: 'Xóa Hình ảnh',
            message:
                'Bạn có chắc chắn muốn xóa hình ảnh này khỏi Track Hình ảnh không?',
            confirm: 'Xóa',
            cb: () => {
                scene.images.splice(imgIdx, 1);
                this.selectedItems.clear();
                this.activeItem = null;
                const hasRemainingMedia = this.projectData?.scenes?.some(
                    (s: any) =>
                        (s.videos && s.videos.length > 0) ||
                        (s.images && s.images.length > 0),
                );
                if (!hasRemainingMedia) {
                    this.selectedFrame = null;
                }
                this.updateTimelineSync(true);
                this.saveData();
                this.toastr.warning('Đã xóa hình ảnh!');
                this.cd.detectChanges();
            },
        });
    }

    toggleDisableItem(item: any) {
        if (!item) return;
        item.disabled = !item.disabled;
        this.updateTimelineSync(true);
        this.saveData();
        this.cd.detectChanges();
    }

    getTrackItems(
        trackType: 'images' | 'video' | 'subtitles' | 'texts' | 'audio',
        trackIndex: number = 0,
    ): any[] {
        const result: any[] = [];
        const scenes = this.projectData?.scenes;
        if (!Array.isArray(scenes)) return result;

        for (const scene of scenes) {
            if (!scene) continue;
            if (trackType === 'images' && Array.isArray(scene.images)) {
                result.push(...scene.images);
            } else if (trackType === 'video' && Array.isArray(scene.videos)) {
                for (const v of scene.videos) {
                    if ((Number(v?.trackIndex) || 0) === trackIndex) {
                        result.push(v);
                    }
                }
            } else if (trackType === 'subtitles' && Array.isArray(scene.subtitles)) {
                result.push(...scene.subtitles);
            } else if (trackType === 'texts' && Array.isArray(scene.texts)) {
                result.push(...scene.texts);
            } else if (trackType === 'audio' && Array.isArray(scene.extractedAudios)) {
                result.push(...scene.extractedAudios);
            }
        }
        return result;
    }

    hasTrackItems(
        trackType: 'images' | 'video' | 'subtitles' | 'texts' | 'audio',
        trackIndex: number = 0,
    ): boolean {
        return this.getTrackItems(trackType, trackIndex).length > 0;
    }

    isTrackDisabled(
        trackType: 'images' | 'video' | 'subtitles' | 'texts' | 'audio',
        trackIndex: number = 0,
    ): boolean {
        const items = this.getTrackItems(trackType, trackIndex);
        if (items.length === 0) return false;
        return items.every((item) => !!item?.disabled);
    }

    toggleTrackDisabled(
        trackType: 'images' | 'video' | 'subtitles' | 'texts' | 'audio',
        trackIndex: number = 0,
        event?: MouseEvent,
    ): void {
        if (event) {
            event.stopPropagation();
        }
        const items = this.getTrackItems(trackType, trackIndex);
        if (items.length === 0) return;

        const nextDisabled = !this.isTrackDisabled(trackType, trackIndex);
        for (const item of items) {
            if (item) item.disabled = nextDisabled;
        }

        const scenes = this.projectData?.scenes || [];
        if (trackType === 'video') {
            for (let sIdx = 0; sIdx < scenes.length; sIdx++) {
                const scene = scenes[sIdx];
                if (!Array.isArray(scene?.videos) || !Array.isArray(scene?.extractedAudios)) {
                    continue;
                }
                const trackVideos = scene.videos.filter(
                    (v: any) => (Number(v?.trackIndex) || 0) === trackIndex,
                );
                for (const video of trackVideos) {
                    const vStart = Number(video.startTime) || 0;
                    const vEnd = vStart + (Number(video.duration) || 5);
                    for (let aIdx = 0; aIdx < scene.extractedAudios.length; aIdx++) {
                        const audio = scene.extractedAudios[aIdx];
                        if (!this.isExtractedFromVideoAudio(audio)) continue;
                        const aStart = Number(audio.startTime) || 0;
                        const aEnd = aStart + (Number(audio.duration) || 5);
                        if (
                            (aStart >= vStart - 0.05 && aStart < vEnd) ||
                            (aEnd > vStart && aEnd <= vEnd + 0.05)
                        ) {
                            audio.disabled = nextDisabled;
                            if (nextDisabled) {
                                const ws = this.wavesurfers[`waveform-${sIdx}-${aIdx}`];
                                if (ws && ws.isPlaying()) ws.pause();
                            }
                        }
                    }
                }
            }
        } else if (trackType === 'subtitles' && nextDisabled) {
            for (let sIdx = 0; sIdx < scenes.length; sIdx++) {
                const subs = scenes[sIdx]?.subtitles || [];
                for (let subIdx = 0; subIdx < subs.length; subIdx++) {
                    const ws = this.wavesurfers[`waveform-sub-${sIdx}-${subIdx}`];
                    if (ws && ws.isPlaying()) ws.pause();
                }
            }
        } else if (trackType === 'audio' && nextDisabled) {
            for (let sIdx = 0; sIdx < scenes.length; sIdx++) {
                const audios = scenes[sIdx]?.extractedAudios || [];
                for (let aIdx = 0; aIdx < audios.length; aIdx++) {
                    const ws = this.wavesurfers[`waveform-${sIdx}-${aIdx}`];
                    if (ws && ws.isPlaying()) ws.pause();
                }
            }
        }

        this.updateTimelineSync(true);
        this.saveData();
        this.cd.detectChanges();

        const labelMap: Record<typeof trackType, string> = {
            images: 'Hình ảnh',
            video: `Track ${trackIndex + 1}`,
            subtitles: 'Phụ đề',
            texts: 'Text',
            audio: 'Âm thanh',
        };
        this.toastr.info(
            nextDisabled
                ? `Đã tạm tắt toàn bộ ${labelMap[trackType]}.`
                : `Đã bật lại toàn bộ ${labelMap[trackType]}.`,
        );
    }

    addNextImageAfter(img: any, sceneIdx: number, imgIdx: number) {
        const targetScene =
            this.projectData?.scenes?.[sceneIdx] ||
            this.projectData?.scenes?.[0];
        if (!targetScene) return;
        if (!targetScene.images) targetScene.images = [];

        const nextStartTime = (img?.startTime || 0) + (img?.duration || 5);
        const electronApi = (window as any).electron;

        if (
            electronApi &&
            electronApi.getPathForFile &&
            electronApi.selectLocalFile
        ) {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/*';
            input.onchange = async (e: any) => {
                const file = e.target.files[0];
                if (!file) return;

                let originalPath = '';
                if (electronApi.getPathForFile) {
                    try { originalPath = electronApi.getPathForFile(file) || ''; } catch (err) {}
                }
                if (!originalPath && (file as any).path) {
                    originalPath = (file as any).path;
                }

                this.toastr.info('Đang xử lý hình ảnh, vui lòng đợi...');
                const uuid = this.projectData?.uuid || this.data?.uuid;
                const customDir = uuid ? `tts/admin/${uuid}` : undefined;
                let finalPath = '';

                if (originalPath && electronApi.selectLocalFile) {
                    const localFilePath = await electronApi.selectLocalFile(
                        originalPath,
                        customDir,
                    );
                    finalPath = localFilePath.startsWith('file://')
                        ? localFilePath
                        : `file://${localFilePath.replace(/\\/g, '/')}`;
                } else if (originalPath) {
                    finalPath = `file://${originalPath.replace(/\\/g, '/')}`;
                } else {
                    finalPath = URL.createObjectURL(file);
                }

                const newItem = {
                    id: Date.now(),
                    imageUrl: finalPath,
                    title:
                        file.name ||
                        'Hình ảnh ' + (targetScene.images.length + 1),
                    startTime: nextStartTime,
                    duration: 5,
                    type: 'image',
                };
                targetScene.images.splice(imgIdx + 1, 0, newItem);

                this.setActiveItem(newItem);
                this.previewImageUrl = finalPath;
                this.previewVideoUrl = null;
                this.updateTimelineTotalWidth();
                this.updateRulerTicks();
                this.saveData(true);
                this.cd.detectChanges();
                this.toastr.success('Đã thêm Hình ảnh tiếp theo vào timeline!');
            };
            input.click();
            return;
        }

        const imgUrl = prompt(
            'Nhập đường dẫn hình ảnh tiếp theo (URL hoặc file):',
        );
        if (!imgUrl || !imgUrl.trim()) return;

        const newItem = {
            id: Date.now(),
            imageUrl: imgUrl.trim(),
            title: 'Hình ảnh ' + (targetScene.images.length + 1),
            startTime: nextStartTime,
            duration: 5,
            type: 'image',
        };
        targetScene.images.splice(imgIdx + 1, 0, newItem);

        this.setActiveItem(newItem);
        this.previewImageUrl = imgUrl.trim();
        this.previewVideoUrl = null;
        this.updateTimelineTotalWidth();
        this.updateRulerTicks();
        this.saveData(true);
        this.cd.detectChanges();
        this.toastr.success('Đã thêm Hình ảnh tiếp theo vào timeline!');
    }

    addNextVideoAfter(video: any, sceneIdx: number, vIdx: number) {
        const targetScene =
            this.projectData?.scenes?.[sceneIdx] ||
            this.projectData?.scenes?.[0];
        if (!targetScene) return;
        if (!targetScene.videos) targetScene.videos = [];

        const nextStartTime = (video?.startTime || 0) + (video?.duration || 5);
        const electronApi = (window as any).electron;

        if (
            electronApi &&
            electronApi.getPathForFile &&
            electronApi.selectLocalFile
        ) {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'video/*,image/*';
            input.onchange = async (e: any) => {
                const file = e.target.files[0];
                if (!file) return;

                let originalPath = '';
                if (electronApi.getPathForFile) {
                    try { originalPath = electronApi.getPathForFile(file) || ''; } catch (err) {}
                }
                if (!originalPath && (file as any).path) {
                    originalPath = (file as any).path;
                }

                this.toastr.info('Đang xử lý media, vui lòng đợi...');
                const uuid = this.projectData?.uuid || this.data?.uuid;
                const customDir = uuid ? `tts/admin/${uuid}` : undefined;
                let finalPath = '';

                if (originalPath && electronApi.selectLocalFile) {
                    const localFilePath = await electronApi.selectLocalFile(
                        originalPath,
                        customDir,
                    );
                    finalPath = localFilePath.startsWith('file://')
                        ? localFilePath
                        : `file://${localFilePath.replace(/\\/g, '/')}`;
                } else if (originalPath) {
                    finalPath = `file://${originalPath.replace(/\\/g, '/')}`;
                } else {
                    finalPath = URL.createObjectURL(file);
                }

                let realDur = 5;
                if (electronApi.getMediaDuration && finalPath.startsWith('file://')) {
                    try {
                        const durRes =
                            await electronApi.getMediaDuration(finalPath);
                        if (durRes && durRes.success && durRes.duration > 0) {
                            realDur = Math.round(durRes.duration * 10) / 10;
                        }
                    } catch (err) {}
                }

                const isImage = file.type && file.type.startsWith('image/');
                const newVideo: any = {
                    id: `video_${Date.now()}`,
                    prompt: '',
                    startTime: nextStartTime,
                    duration: realDur,
                    maxDuration: realDur,
                    videoUrl: isImage ? null : finalPath,
                    imageUrl: isImage ? finalPath : null,
                    isCompleted: true,
                };

                targetScene.videos.splice(vIdx + 1, 0, newVideo);
                this.setActiveItem(newVideo);
                if (newVideo.videoUrl) {
                    this.previewVideoUrl = newVideo.videoUrl;
                    this.previewImageUrl = null;
                } else {
                    this.previewVideoUrl = null;
                    this.previewImageUrl = newVideo.imageUrl;
                }
                this.updateTimelineTotalWidth();
                this.updateRulerTicks();
                this.normalizeData();
                this.saveData(true);
                this.cd.detectChanges();
                this.toastr.success(
                    'Đã thêm Video/Media tiếp theo vào timeline!',
                );
            };
            input.click();
            return;
        }

        const onlineUrl = prompt(
            'Nhập đường dẫn Video hoặc Ảnh tiếp theo (URL online hoặc file):',
        );
        if (!onlineUrl || !onlineUrl.trim()) return;

        const isImg = /\.(jpg|jpeg|png|webp|gif|bmp)(\?.*)?$/i.test(
            onlineUrl.trim(),
        );
        const newVideo: any = {
            id: `video_${Date.now()}`,
            prompt: '',
            startTime: nextStartTime,
            duration: 5,
            maxDuration: 5,
            videoUrl: isImg ? null : onlineUrl.trim(),
            imageUrl: isImg ? onlineUrl.trim() : null,
            isCompleted: true,
        };

        targetScene.videos.splice(vIdx + 1, 0, newVideo);
        this.setActiveItem(newVideo);
        if (newVideo.videoUrl) {
            this.previewVideoUrl = newVideo.videoUrl;
            this.previewImageUrl = null;
        } else {
            this.previewVideoUrl = null;
            this.previewImageUrl = newVideo.imageUrl;
        }
        this.updateTimelineTotalWidth();
        this.updateRulerTicks();
        this.normalizeData();
        this.saveData(true);
        this.cd.detectChanges();
        this.toastr.success('Đã thêm Video/Media tiếp theo vào timeline!');
    }

    addNextSubtitleAfter(sub: any, sceneIdx: number, sIdx: number) {
        const targetScene =
            this.projectData?.scenes?.[sceneIdx] ||
            this.projectData?.scenes?.[0];
        if (!targetScene) return;
        if (!targetScene.subtitles) targetScene.subtitles = [];

        const nextStartTime = (sub?.startTime || 0) + (sub?.duration || 3);
        const text = prompt('Nhập nội dung đoạn phụ đề kế tiếp:');
        if (!text || !text.trim()) return;

        const newItem = {
            id: Date.now(),
            text: text.trim(),
            startTime: nextStartTime,
            duration: 3,
            type: 'subtitle',
        };
        targetScene.subtitles.splice(sIdx + 1, 0, newItem);

        this.setActiveItem(newItem);
        this.updateTimelineTotalWidth();
        this.updateRulerTicks();
        this.updateActiveSubtitleInfo();
        this.saveData();
        this.cd.detectChanges();
        this.toastr.success('Đã thêm đoạn phụ đề kế tiếp vào timeline!');
    }

    addNextTextAfter(txt: any, sceneIdx: number, tIdx: number) {
        const targetScene =
            this.projectData?.scenes?.[sceneIdx] ||
            this.projectData?.scenes?.[0];
        if (!targetScene) return;
        if (!targetScene.texts) targetScene.texts = [];

        const nextStartTime = (txt?.startTime || 0) + (txt?.duration || 3);
        const text = prompt('Nhập nội dung đoạn Text kế tiếp:');
        if (!text || !text.trim()) return;

        const newItem = {
            id: Date.now(),
            text: text.trim(),
            startTime: nextStartTime,
            duration: 3,
            type: 'customText',
        };
        targetScene.texts.splice(tIdx + 1, 0, newItem);

        this.setActiveItem(newItem);
        this.updateTimelineTotalWidth();
        this.updateRulerTicks();
        this.saveData();
        this.cd.detectChanges();
        this.toastr.success('Đã thêm đoạn Text kế tiếp vào timeline!');
    }

    addNextAudioAfter(audio: any, sceneIdx: number, aIdx: number) {
        const targetScene =
            this.projectData?.scenes?.[sceneIdx] ||
            this.projectData?.scenes?.[0];
        if (!targetScene) return;
        if (!targetScene.extractedAudios) targetScene.extractedAudios = [];

        const nextStartTime = (audio?.startTime || 0) + (audio?.duration || 5);
        const electronApi = (window as any).electron;

        if (
            electronApi &&
            electronApi.getPathForFile &&
            electronApi.selectLocalFile
        ) {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'audio/*';
            input.onchange = async (e: any) => {
                const file = e.target.files[0];
                if (!file) return;

                let originalPath = '';
                if (electronApi.getPathForFile) {
                    try { originalPath = electronApi.getPathForFile(file) || ''; } catch (err) {}
                }
                if (!originalPath && (file as any).path) {
                    originalPath = (file as any).path;
                }

                this.toastr.info('Đang xử lý file âm thanh, vui lòng đợi...');
                const uuid = this.projectData?.uuid || this.data?.uuid;
                const customDir = uuid ? `tts/admin/${uuid}` : undefined;
                let finalPath = '';

                if (originalPath && electronApi.selectLocalFile) {
                    const localFilePath = await electronApi.selectLocalFile(
                        originalPath,
                        customDir,
                    );
                    finalPath = localFilePath.startsWith('file://')
                        ? localFilePath
                        : `file://${localFilePath.replace(/\\/g, '/')}`;
                } else if (originalPath) {
                    finalPath = `file://${originalPath.replace(/\\/g, '/')}`;
                } else {
                    finalPath = URL.createObjectURL(file);
                }

                let realDur = 5;
                if (electronApi.getMediaDuration && finalPath.startsWith('file://')) {
                    try {
                        const durRes =
                            await electronApi.getMediaDuration(finalPath);
                        if (durRes && durRes.success && durRes.duration > 0) {
                            realDur = Math.round(durRes.duration * 10) / 10;
                        }
                    } catch (err) {}
                }

                const newAudio: any = {
                    id: `audio_${Date.now()}`,
                    audioUrl: finalPath,
                    text: file.name || 'Âm thanh tải lên',
                    startTime: nextStartTime,
                    duration: realDur,
                    maxDuration: realDur,
                    sourceType: 'upload',
                    isIndependentAudio: true,
                };

                targetScene.extractedAudios.splice(aIdx + 1, 0, newAudio);
                this.setActiveItem(newAudio);
                this.updateTimelineTotalWidth();
                this.updateRulerTicks();
                this.saveData(true);
                this.cd.detectChanges();
                this.toastr.success(
                    'Đã thêm File âm thanh tiếp theo vào timeline!',
                );
            };
            input.click();
            return;
        }

        const audioUrl = prompt(
            'Nhập đường dẫn File âm thanh tiếp theo (URL hoặc file):',
        );
        if (!audioUrl || !audioUrl.trim()) return;

        const newAudio: any = {
            id: `audio_${Date.now()}`,
            audioUrl: audioUrl.trim(),
            text: 'Âm thanh tải lên',
            startTime: nextStartTime,
            duration: 5,
            maxDuration: 5,
            sourceType: 'upload',
            isIndependentAudio: true,
        };

        targetScene.extractedAudios.splice(aIdx + 1, 0, newAudio);
        this.setActiveItem(newAudio);
        this.updateTimelineTotalWidth();
        this.updateRulerTicks();
        this.saveData(true);
        this.cd.detectChanges();
        this.toastr.success('Đã thêm File âm thanh tiếp theo vào timeline!');
    }

    appendMediaItemToTimeline(item: any, event?: MouseEvent) {
        if (event) event.stopPropagation();
        if (!item || !this.projectData) return;
        if (!this.projectData.scenes || this.projectData.scenes.length === 0) {
            this.projectData.scenes.push({
                id: `scene_${Date.now()}`,
                subtitles: [],
                texts: [],
                videos: [],
                images: [],
                prompt: '',
            });
        }

        const raw = item._raw || item;
        const targetSceneIdx =
            item.sceneIdx !== undefined &&
            item.sceneIdx >= 0 &&
            item.sceneIdx < this.projectData.scenes.length
                ? item.sceneIdx
                : 0;
        const targetScene = this.projectData.scenes[targetSceneIdx];

        if (item.type === 'video') {
            if (!targetScene.videos) targetScene.videos = [];
            // Tính max end time trong track videos
            let maxEnd = 0;
            targetScene.videos.forEach((v: any) => {
                const end = (v.startTime || 0) + (v.duration || 5);
                if (end > maxEnd) maxEnd = end;
            });
            const vIdx =
                item.vIdx !== undefined && item.vIdx >= 0
                    ? item.vIdx
                    : targetScene.videos.length - 1;
            const insertIndex =
                vIdx >= 0 ? vIdx + 1 : targetScene.videos.length;

            const cloned: any = {
                ...raw,
                id: `video_${Date.now()}`,
                startTime: maxEnd,
                duration: raw.duration || 5,
                maxDuration: raw.maxDuration || raw.duration || 5,
            };
            targetScene.videos.splice(insertIndex, 0, cloned);
            this.setActiveItem(cloned);
            if (cloned.videoUrl) {
                this.previewVideoUrl = cloned.videoUrl;
                this.previewImageUrl = null;
            } else {
                this.previewVideoUrl = null;
                this.previewImageUrl = cloned.imageUrl;
            }
            this.updateTimelineTotalWidth();
            this.updateRulerTicks();
            this.normalizeData();
            this.saveData(true);
            this.cd.detectChanges();
            this.toastr.success(
                'Đã thêm Video xuống timeline tiếp tục kế bên!',
            );
        } else if (item.type === 'image') {
            if (!targetScene.images) targetScene.images = [];
            let maxEnd = 0;
            targetScene.images.forEach((img: any) => {
                const end = (img.startTime || 0) + (img.duration || 5);
                if (end > maxEnd) maxEnd = end;
            });
            const imgIdx =
                item.imgIdx !== undefined && item.imgIdx >= 0
                    ? item.imgIdx
                    : targetScene.images.length - 1;
            const insertIndex =
                imgIdx >= 0 ? imgIdx + 1 : targetScene.images.length;

            const cloned: any = {
                ...raw,
                id: Date.now(),
                startTime: maxEnd,
                duration: raw.duration || 5,
            };
            targetScene.images.splice(insertIndex, 0, cloned);
            this.setActiveItem(cloned);
            this.previewImageUrl = cloned.imageUrl || cloned.controlImageUrl;
            this.previewVideoUrl = null;
            this.updateTimelineTotalWidth();
            this.updateRulerTicks();
            this.saveData(true);
            this.cd.detectChanges();
            this.toastr.success(
                'Đã thêm Hình ảnh xuống timeline tiếp tục kế bên!',
            );
        } else if (item.type === 'audio' || item.type === 'extractedAudio') {
            if (!targetScene.extractedAudios) targetScene.extractedAudios = [];
            let maxEnd = 0;
            targetScene.extractedAudios.forEach((a: any) => {
                const end = (a.startTime || 0) + (a.duration || 5);
                if (end > maxEnd) maxEnd = end;
            });
            const aIdx =
                item.aIdx !== undefined && item.aIdx >= 0
                    ? item.aIdx
                    : targetScene.extractedAudios.length - 1;
            const insertIndex =
                aIdx >= 0 ? aIdx + 1 : targetScene.extractedAudios.length;

            const cloned: any = {
                ...raw,
                id: `audio_${Date.now()}`,
                startTime: maxEnd,
                duration: raw.duration || 5,
                maxDuration: raw.maxDuration || raw.duration || 5,
            };
            targetScene.extractedAudios.splice(insertIndex, 0, cloned);
            this.setActiveItem(cloned);
            this.updateTimelineTotalWidth();
            this.updateRulerTicks();
            this.saveData(true);
            this.cd.detectChanges();
            this.toastr.success(
                'Đã thêm Audio xuống timeline tiếp tục kế bên!',
            );
        } else if (item.type === 'subtitle') {
            if (!targetScene.subtitles) targetScene.subtitles = [];
            let maxEnd = 0;
            targetScene.subtitles.forEach((s: any) => {
                const end = (s.startTime || 0) + (s.duration || 3);
                if (end > maxEnd) maxEnd = end;
            });
            const subIdx =
                item.subIdx !== undefined && item.subIdx >= 0
                    ? item.subIdx
                    : targetScene.subtitles.length - 1;
            const insertIndex =
                subIdx >= 0 ? subIdx + 1 : targetScene.subtitles.length;

            const cloned: any = {
                ...raw,
                id: Date.now(),
                startTime: maxEnd,
                duration: raw.duration || 3,
            };
            targetScene.subtitles.splice(insertIndex, 0, cloned);
            this.setActiveItem(cloned);
            this.updateTimelineTotalWidth();
            this.updateRulerTicks();
            this.updateActiveSubtitleInfo();
            this.saveData();
            this.cd.detectChanges();
            this.toastr.success(
                'Đã thêm Phụ đề xuống timeline tiếp tục kế bên!',
            );
        } else if (item.type === 'customText') {
            if (!targetScene.texts) targetScene.texts = [];
            let maxEnd = 0;
            targetScene.texts.forEach((t: any) => {
                const end = (t.startTime || 0) + (t.duration || 3);
                if (end > maxEnd) maxEnd = end;
            });
            const textIdx =
                item.textIdx !== undefined && item.textIdx >= 0
                    ? item.textIdx
                    : targetScene.texts.length - 1;
            const insertIndex =
                textIdx >= 0 ? textIdx + 1 : targetScene.texts.length;

            const cloned: any = {
                ...raw,
                id: Date.now(),
                startTime: maxEnd,
                duration: raw.duration || 3,
            };
            targetScene.texts.splice(insertIndex, 0, cloned);
            this.setActiveItem(cloned);
            this.updateTimelineTotalWidth();
            this.updateRulerTicks();
            this.saveData();
            this.cd.detectChanges();
            this.toastr.success('Đã thêm Text xuống timeline tiếp tục kế bên!');
        }
    }

    async importAudioFile() {
        if (!this.projectData) this.projectData = { scenes: [] };
        if (!this.projectData.scenes || this.projectData.scenes.length === 0) {
            this.projectData.scenes.push({
                id: `scene_${Date.now()}`,
                subtitles: [],
                texts: [],
                videos: [],
                images: [],
                extractedAudios: [],
                prompt: '',
            });
        }

        const electronApi = (window as any).electron;
        if (
            electronApi &&
            electronApi.getPathForFile &&
            electronApi.selectLocalFile
        ) {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'audio/*';
            input.onchange = async (e: any) => {
                const file = e.target.files[0];
                if (!file) return;

                let originalPath = '';
                if (electronApi.getPathForFile) {
                    try { originalPath = electronApi.getPathForFile(file) || ''; } catch (err) {}
                }
                if (!originalPath && (file as any).path) {
                    originalPath = (file as any).path;
                }

                this.toastr.info('Đang xử lý file âm thanh, vui lòng đợi...');
                const uuid = this.projectData?.uuid || this.data?.uuid;
                const customDir = uuid ? `tts/admin/${uuid}` : undefined;
                let finalPath = '';

                if (originalPath && electronApi.selectLocalFile) {
                    const localFilePath = await electronApi.selectLocalFile(
                        originalPath,
                        customDir,
                    );
                    finalPath = localFilePath.startsWith('file://')
                        ? localFilePath
                        : `file://${localFilePath.replace(/\\/g, '/')}`;
                } else if (originalPath) {
                    finalPath = `file://${originalPath.replace(/\\/g, '/')}`;
                } else {
                    finalPath = URL.createObjectURL(file);
                }

                let realDur = 5;
                if (electronApi.getMediaDuration && finalPath.startsWith('file://')) {
                    try {
                        const durRes =
                            await electronApi.getMediaDuration(finalPath);
                        if (durRes && durRes.success && durRes.duration > 0) {
                            realDur = Math.round(durRes.duration * 10) / 10;
                        }
                    } catch (err) {}
                }

                // Tìm scene phù hợp theo playhead hiện tại
                let targetScene = this.projectData.scenes[0];
                for (const sc of this.projectData.scenes) {
                    const scStart = Number(sc.startTime) || 0;
                    const scEnd = scStart + (Number(sc.duration) || 5);
                    if (
                        this.currentTimelineTime >= scStart &&
                        this.currentTimelineTime < scEnd
                    ) {
                        targetScene = sc;
                        break;
                    }
                }
                if (!targetScene.extractedAudios)
                    targetScene.extractedAudios = [];

                const startTime = this.currentTimelineTime || 0;
                const newAudio: any = {
                    id: `audio_${Date.now()}`,
                    audioUrl: finalPath,
                    text: file.name || 'Âm thanh tải lên',
                    startTime: startTime,
                    duration: realDur,
                    maxDuration: realDur,
                    sourceType: 'upload',
                    isIndependentAudio: true,
                };

                targetScene.extractedAudios.push(newAudio);
                this.setActiveItem(newAudio);
                this.updateTimelineTotalWidth();
                this.updateRulerTicks();
                this.saveData(true);
                this.cd.detectChanges();
                setTimeout(() => {
                    this.initWaveSurfers();
                    this.updateLines();
                }, 200);
                this.toastr.success(
                    'Đã thêm file âm thanh vào track âm thanh!',
                );
            };
            input.click();
            return;
        }

        const audioUrl = prompt(
            'Nhập đường dẫn File âm thanh (URL hoặc file):',
        );
        if (!audioUrl || !audioUrl.trim()) return;

        let targetScene = this.projectData.scenes[0];
        for (const sc of this.projectData.scenes) {
            const scStart = Number(sc.startTime) || 0;
            const scEnd = scStart + (Number(sc.duration) || 5);
            if (
                this.currentTimelineTime >= scStart &&
                this.currentTimelineTime < scEnd
            ) {
                targetScene = sc;
                break;
            }
        }
        if (!targetScene.extractedAudios) targetScene.extractedAudios = [];

        const startTime = this.currentTimelineTime || 0;
        const newAudio: any = {
            id: `audio_${Date.now()}`,
            audioUrl: audioUrl.trim(),
            text: 'Âm thanh tải lên',
            startTime: startTime,
            duration: 5,
            maxDuration: 5,
            sourceType: 'upload',
            isIndependentAudio: true,
        };

        targetScene.extractedAudios.push(newAudio);
        this.setActiveItem(newAudio);
        this.updateTimelineTotalWidth();
        this.updateRulerTicks();
        this.saveData(true);
        this.cd.detectChanges();
        this.toastr.success('Đã thêm file âm thanh vào track âm thanh!');
    }

    openTtsVoiceDialog() {
        const dialogRef = this.dialog.open(AudioGenerationComponent, {
            width: '420px',
            maxWidth: '100vw',
            data: {
                ...this.projectData,
                uuid: this.projectData?.uuid || this.data?.uuid,
                username: this.projectData?.username || this.data?.username,
                standaloneTTSNode: {
                    data: {
                        text: '',
                        audioUrl: null,
                    },
                },
                onGenerate: async (config: any, text: string, updateStatus?: (msg: string) => void) => {
                    return await this.generateVoiceAndInsertToTimeline(text, config, updateStatus);
                },
            },
        });

        dialogRef.afterClosed().subscribe(async (res) => {
            if (!res) return;
            // Nếu caller cũ vẫn trả về start
            if (res.action === 'start') {
                const textToSpeak =
                    dialogRef.componentInstance?.data?.standaloneTTSNode?.data
                        ?.text;
                if (!textToSpeak || !textToSpeak.trim()) {
                    this.toastr.warning(
                        'Vui lòng nhập nội dung văn bản để tạo giọng đọc.',
                    );
                    return;
                }

                await this.generateVoiceAndInsertToTimeline(
                    textToSpeak.trim(),
                    res,
                );
            }
        });
    }

    async generateVoiceAndInsertToTimeline(
        text: string,
        config: any,
        updateStatus?: (msg: string) => void,
    ): Promise<boolean> {
        const electronApi = (window as any).electron;
        if (!electronApi || !electronApi.invoke) {
            this.toastr.error(
                'Cần chạy trên App Desktop (Electron) để tạo giọng nói.',
            );
            return false;
        }

        if (updateStatus) {
            updateStatus('Đang gọi AI TTS để tạo file âm thanh...');
        }
        this.toastr.info('Đang tạo giọng đọc AI TTS...', 'Hệ thống');

        const username =
            this.projectData?.username || this.data?.username || 'anonymous';
        const uuid = this.projectData?.uuid || this.data?.uuid || 'default';
        const subPath = `${username}/${uuid}`;
        const prefix = Date.now().toString().slice(-4);
        const slug = (text.substring(0, 40) || 'voice')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '-')
            .replace(/-+/g, '-');

        const edgeVoices = ['vi-VN-NamMinhNeural', 'vi-VN-HoaiMyNeural'];
        const isEdgeVoice = edgeVoices.includes(config.selectedVoice);
        let res: any;

        try {
            if (isEdgeVoice) {
                const niceFilename = `${prefix}_${slug}`;
                const payload = {
                    text: text,
                    voice: config.selectedVoice,
                    rate: config.selectedRate || 1.0,
                    pitch: config.selectedPitch || 0,
                    filename: niceFilename,
                    username: subPath,
                };
                res = await electronApi.invoke('tts-generate', payload);
            } else {
                const isTTSTypeVoice =
                    config.selectedVoice?.endsWith('tts.type.vn');
                const isAusyncVoice =
                    config.selectedVoice?.endsWith('ausynclab.io');

                if (isTTSTypeVoice) {
                    const voice_id = config.selectedVoice.replace(
                        '-tts.type.vn',
                        '',
                    );
                    const niceFilename = `${prefix}_${slug}`;
                    const voice = (config.myvoices || []).find(
                        (v: any) => String(v.id) === String(voice_id),
                    );
                    let safeText = text;
                    if (safeText.length < 150) {
                        safeText = safeText
                            .replace(/[.!?\n]+/g, ', ')
                            .replace(/,\s*$/, '')
                            .trim();
                    }
                    const payload = {
                        text: safeText,
                        voice_id: voice ? voice.id : voice_id,
                        key: voice ? voice.api_key : '',
                        ref_audio_name: voice ? voice.ref_audio_name : '',
                        ref_text: voice ? voice.ref_text : '',
                        speed: voice?.speed || config.selectedRate || 1.0,
                        num_step: voice?.num_step || 16,
                        filename: niceFilename,
                        username: subPath,
                    };
                    res = await electronApi.invoke(
                        'tts-type-generate',
                        payload,
                    );
                } else if (isAusyncVoice) {
                    const voice_id = config.selectedVoice.replace(
                        '-ausynclab.io',
                        '',
                    );
                    const niceFilename = `${prefix}_${slug}_ausync`;
                    const voice = (config.myvoices || []).find(
                        (v: any) => String(v.id) === String(voice_id),
                    );
                    const payload = {
                        text: text,
                        voice_id: voice_id,
                        key: voice ? voice.api_key : '',
                        speed: voice?.speed || config.selectedRate || 1.0,
                        filename: niceFilename,
                        username: subPath,
                    };
                    res = await electronApi.invoke(
                        'tts-ausync-generate',
                        payload,
                    );
                } else if (config.selectedVoice?.startsWith('omnivoice-') || config.selectedVoice === 'omnivoice') {
                    const targetVoiceName = config.selectedVoice.replace('omnivoice-', '');
                    const refAudioName = targetVoiceName.endsWith('.wav') || targetVoiceName.endsWith('.mp3')
                        ? targetVoiceName
                        : `${targetVoiceName}.wav`;
                    const niceFilename = `${prefix}_${slug}`;

                    let settings = getSettings() || {};
                    try {
                        
                    } catch (e) {}
                    const sstUrl = (settings.sst || '').trim().replace(/\/+$/, '');

                    const payload = {
                        text: text,
                        voice_id: targetVoiceName,
                        ref_audio_name: refAudioName,
                        ref_text: '',
                        speed: config.selectedRate || 1.0,
                        num_step: 16,
                        filename: niceFilename,
                        username: subPath,
                        sst_url: sstUrl,
                    };
                    res = await electronApi.invoke(
                        'tts-type-generate',
                        payload,
                    );
                } else {
                    // Mặc định fallback Edge TTS nếu không khớp
                    const niceFilename = `${prefix}_${slug}`;
                    res = await electronApi.invoke('tts-generate', {
                        text: text,
                        voice: 'vi-VN-HoaiMyNeural',
                        rate: 1.0,
                        pitch: 0,
                        filename: niceFilename,
                        username: subPath,
                    });
                }
            }

            if (res && res.success !== false && !res.error) {
                const rawPath = res.filePath || res.url || res.result;
                if (!rawPath) {
                    this.toastr.error(
                        'Tạo audio thành công nhưng không tìm thấy file kết quả.',
                    );
                    return;
                }

                let finalAudioUrl = rawPath;
                if (
                    !rawPath.startsWith('http://') &&
                    !rawPath.startsWith('https://') &&
                    !rawPath.startsWith('file://') &&
                    !rawPath.startsWith('media://')
                ) {
                    finalAudioUrl = `file://${rawPath}`;
                }

                // Lấy độ dài audio thật
                let realDur = 5;
                if (electronApi.getMediaDuration) {
                    try {
                        const durRes =
                            await electronApi.getMediaDuration(finalAudioUrl);
                        if (durRes && durRes.success && durRes.duration > 0) {
                            realDur = Math.round(durRes.duration * 10) / 10;
                        }
                    } catch (e) {}
                }

                if (!this.projectData) this.projectData = { scenes: [] };
                if (
                    !this.projectData.scenes ||
                    this.projectData.scenes.length === 0
                ) {
                    this.projectData.scenes.push({
                        id: `scene_${Date.now()}`,
                        subtitles: [],
                        texts: [],
                        videos: [],
                        images: [],
                        extractedAudios: [],
                        prompt: '',
                    });
                }

                // Tìm scene tương ứng với playhead hiện tại
                let targetScene = this.projectData.scenes[0];
                for (const sc of this.projectData.scenes) {
                    const scStart = Number(sc.startTime) || 0;
                    const scEnd = scStart + (Number(sc.duration) || 5);
                    if (
                        this.currentTimelineTime >= scStart &&
                        this.currentTimelineTime < scEnd
                    ) {
                        targetScene = sc;
                        break;
                    }
                }
                if (!targetScene.extractedAudios)
                    targetScene.extractedAudios = [];

                const startTime = this.currentTimelineTime || 0;
                const newAudio: any = {
                    id: `audio_${Date.now()}`,
                    audioUrl: finalAudioUrl,
                    text:
                        text.length > 30 ? text.substring(0, 30) + '...' : text,
                    startTime: startTime,
                    duration: realDur,
                    maxDuration: realDur,
                    sourceType: 'tts',
                    isIndependentAudio: true,
                };

                targetScene.extractedAudios.push(newAudio);
                this.setActiveItem(newAudio);
                this.updateTimelineTotalWidth();
                this.updateRulerTicks();
                this.updateTimelineSync(true);
                this.saveData(true);
                this.cd.detectChanges();
                setTimeout(() => {
                    this.initWaveSurfers();
                    this.updateLines();
                }, 200);
                this.toastr.success(
                    'Đã tạo giọng đọc và chèn vào Track Âm thanh thành công!',
                );
                return true;
            } else {
                this.toastr.error(
                    'Lỗi khi tạo giọng nói: ' +
                        (res?.error || 'Không thành công'),
                );
                return false;
            }
        } catch (err: any) {
            console.error('Lỗi tạo giọng nói TTS:', err);
            this.toastr.error('Lỗi tạo giọng nói: ' + (err?.message || err));
            return false;
        }
    }

    deleteMediaItemFromTab(item: any, event?: MouseEvent) {
        if (event) {
            event.stopPropagation();
            event.preventDefault();
        }
        if (!item) return;

        this.ensureMediaLibraryPool();
        if (!this.projectData.mediaLibraryPool.deletedKeys) {
            this.projectData.mediaLibraryPool.deletedKeys = [];
        }

        const pool = this.projectData.mediaLibraryPool;
        const targetId = item.id;
        const targetKey = (
            item.videoUrl ||
            item.imageUrl ||
            item.controlImageUrl ||
            item.audioUrl ||
            item.url ||
            item.src ||
            item.text ||
            item.id ||
            ''
        ).trim();

        if (targetKey) {
            pool.deletedKeys.push(targetKey);
        }
        if (targetId) {
            pool.deletedKeys.push(String(targetId));
        }

        if (item.type === 'video') {
            pool.videos = (pool.videos || []).filter(
                (v: any) =>
                    v.id !== targetId && (v.videoUrl || v.id) !== targetKey,
            );
        } else if (item.type === 'image') {
            pool.images = (pool.images || []).filter(
                (img: any) =>
                    img.id !== targetId &&
                    (img.imageUrl || img.id) !== targetKey,
            );
        } else if (item.type === 'audio' || item.type === 'extractedAudio') {
            pool.audios = (pool.audios || []).filter(
                (a: any) =>
                    a.id !== targetId && (a.audioUrl || a.id) !== targetKey,
            );
        } else if (item.type === 'subtitle') {
            pool.subtitles = (pool.subtitles || []).filter(
                (s: any) => s.id !== targetId && (s.text || s.id) !== targetKey,
            );
        } else if (item.type === 'customText') {
            pool.texts = (pool.texts || []).filter(
                (t: any) => t.id !== targetId && (t.text || t.id) !== targetKey,
            );
        }

        this.saveData(true);
        this.updateFilteredMediaItems();
        this.cd.detectChanges();
        this.toastr.success('Đã xóa mục khỏi tab media!');
    }

    wavesurfers: { [key: string]: WaveSurfer } = {};

    playPreview(video: any) {
        this.clearPreview();
        this.pauseTimeline(); // Dừng timeline nếu đang phát
        if (video.videoUrl) {
            this.previewVideoUrl = video.videoUrl;
        } else if (video.imageUrl) {
            this.previewImageUrl = video.imageUrl;
        }
    }

    // ===== TIMELINE PLAYER LOGIC =====
    toggleTimelinePlay() {
        if (this.isPlayingTimeline) {
            this.pauseTimeline();
        } else {
            this.playTimeline();
        }
    }

    onReferenceImageSelectedOut(
        event: any,
        video: any,
        sceneIdx: number,
        tIdx: number,
    ) {
        const file = event.target.files[0];
        if (file) {
            video.aiReferenceImageLocalUrl = URL.createObjectURL(file);
            this.autoGenerateStoryboard(video, sceneIdx, tIdx);
        }
        event.target.value = '';
    }

    togglePreviewPlay() {
        this.toggleTimelinePlay();
    }

    onVideoPlayEvent() {
        if (!this.isPlayingTimeline) {
            this.playTimeline();
        }
    }

    onVideoPauseEvent() {
        // Chỉ pause nếu không phải đang trong quá trình chuyển tiếp clip của timeline
    }

    onVideoEnded() {
        if (this.isPlayingTimeline) {
            const maxTime = this.getMaxTimelineTime();
            if (this.currentTimelineTime >= maxTime - 0.3) {
                this.currentTimelineTime = maxTime;
                this.pauseTimeline();
                this.cd.detectChanges();
            } else {
                // Video đơn lẻ kết thúc nhưng timeline vẫn chưa hết -> đồng bộ tiếp tục cho các clip/track tiếp theo
                this.updateTimelineSync(true);
            }
        }
    }

    getMaxTimelineTime(): number {
        if (!this.projectData || !this.projectData.scenes) return 0;
        let maxTime = 0;
        for (const scene of this.projectData.scenes) {
            if (scene.videos) {
                for (const v of scene.videos) {
                    const end =
                        (Number(v.startTime) || 0) + (Number(v.duration) || 5);
                    if (end > maxTime) maxTime = end;
                }
            }
            if (scene.images) {
                for (const img of scene.images) {
                    const end =
                        (Number(img.startTime) || 0) +
                        (Number(img.duration) || 5);
                    if (end > maxTime) maxTime = end;
                }
            }
            if (scene.subtitles) {
                for (const s of scene.subtitles) {
                    const end =
                        (Number(s.startTime) || 0) + (Number(s.duration) || 5);
                    if (end > maxTime) maxTime = end;
                }
            }
            if (scene.texts) {
                for (const t of scene.texts) {
                    const end =
                        (Number(t.startTime) || 0) + (Number(t.duration) || 5);
                    if (end > maxTime) maxTime = end;
                }
            }
            if (scene.extractedAudios) {
                for (const a of scene.extractedAudios) {
                    const end =
                        (Number(a.startTime) || 0) + (Number(a.duration) || 5);
                    if (end > maxTime) maxTime = end;
                }
            }
        }
        return maxTime;
    }

    playTimeline() {
        if (!this.projectData || !this.projectData.scenes) return;

        // Tính toán độ dài tối đa của timeline
        let maxTime = this.getMaxTimelineTime();

        if (maxTime === 0) return;

        // Nếu đã chạy tới cuối (hoặc gần cuối), phát lại từ đầu
        if (this.currentTimelineTime >= maxTime - 0.1) {
            this.currentTimelineTime = 0;
            if (this.playheadNeedle?.nativeElement) {
                this.playheadNeedle.nativeElement.style.transform = `translateX(0px)`;
            }
        }

        this.isPlayingTimeline = true;
        this.isPreviewPlaying = true;

        let lastTimestamp = performance.now();
        let lastCdTimestamp = 0;

        // Đồng bộ video/audio trước khi bắt đầu tick (forceSeek = true để chắc chắn seek về đúng giây)
        this.updateTimelineSync(true);

        const tick = (timestamp: number) => {
            if (!this.isPlayingTimeline) return;

            const deltaSeconds = (timestamp - lastTimestamp) / 1000;
            lastTimestamp = timestamp;

            // Đồng hồ timeline chạy liên tục theo thời gian thực (wall-clock time)
            this.currentTimelineTime += deltaSeconds;

            if (this.currentTimelineTime >= maxTime) {
                this.currentTimelineTime = maxTime;
                this.pauseTimeline();
                this.cd.detectChanges();
                return;
            }

            // Cập nhật vị trí kim playhead trực tiếp trên DOM
            if (this.playheadNeedle?.nativeElement) {
                this.playheadNeedle.nativeElement.style.transform = `translateX(${this.currentTimelineTime * this.pixelsPerSecond}px)`;
            }

            // Kiểm tra và phát hiện chuyển cảnh / chuyển đổi giữa Video hoặc Hình ảnh
            let sceneChanged = false;
            let currentPlayingVideo = null;
            let currentPlayingOverlayVideo = null;
            let currentPlayingImage = null;

            if (this.projectData?.scenes) {
                for (const sc of this.projectData.scenes) {
                    if (sc.videos) {
                        for (const v of sc.videos) {
                            if (v.disabled) continue;
                            const s = Number(v.startTime) || 0;
                            const e = s + (Number(v.duration) || 5);
                            if (
                                this.currentTimelineTime >= s &&
                                this.currentTimelineTime < e
                            ) {
                                const tIdx = Number(v.trackIndex) || 0;
                                if (tIdx === 0) {
                                    if (!currentPlayingVideo)
                                        currentPlayingVideo = v;
                                } else {
                                    if (
                                        !currentPlayingOverlayVideo ||
                                        tIdx >=
                                            (Number(
                                                currentPlayingOverlayVideo.trackIndex,
                                            ) || 0)
                                    ) {
                                        currentPlayingOverlayVideo = v;
                                    }
                                }
                            }
                        }
                    }
                    if (sc.images && !currentPlayingImage) {
                        for (const img of sc.images) {
                            if (img.disabled) continue;
                            const s = Number(img.startTime) || 0;
                            const e = s + (Number(img.duration) || 5);
                            if (
                                this.currentTimelineTime >= s &&
                                this.currentTimelineTime < e
                            ) {
                                currentPlayingImage = img;
                                break;
                            }
                        }
                    }
                }
            }

            // Video Track 0 là video nền nằm trong màn hình Frame/Base player, Video Track 1+ là Overlay nằm đè lên trên frame
            const activeOverlayUrl = currentPlayingImage
                ? currentPlayingImage.imageUrl ||
                  currentPlayingImage.url ||
                  currentPlayingImage.src ||
                  currentPlayingImage.controlImageUrl ||
                  currentPlayingImage.imagePath ||
                  currentPlayingImage.path ||
                  currentPlayingImage.dataUrl ||
                  currentPlayingImage._raw?.imageUrl ||
                  currentPlayingImage._raw?.url ||
                  null
                : null;
            const activeOverlayVidUrl = currentPlayingOverlayVideo
                ? currentPlayingOverlayVideo.videoUrl ||
                  currentPlayingOverlayVideo.url ||
                  currentPlayingOverlayVideo.src ||
                  currentPlayingOverlayVideo.path ||
                  currentPlayingOverlayVideo.dataUrl ||
                  currentPlayingOverlayVideo._raw?.videoUrl ||
                  currentPlayingOverlayVideo._raw?.url ||
                  null
                : null;
            const activeMainVidUrl = currentPlayingVideo
                ? currentPlayingVideo.videoUrl ||
                  currentPlayingVideo.url ||
                  currentPlayingVideo.src ||
                  currentPlayingVideo.path ||
                  currentPlayingVideo.dataUrl ||
                  currentPlayingVideo._raw?.videoUrl ||
                  currentPlayingVideo._raw?.url ||
                  null
                : null;

            if (
                currentPlayingVideo !== this.activeVideo ||
                currentPlayingOverlayVideo !== this.activeOverlayVideo ||
                this.previewVideoUrl !== activeMainVidUrl ||
                this.previewOverlayImageUrl !== activeOverlayUrl ||
                this.previewOverlayVideoUrl !== activeOverlayVidUrl
            ) {
                const overlayClipChanged =
                    currentPlayingOverlayVideo !== this.activeOverlayVideo ||
                    this.previewOverlayVideoUrl !== activeOverlayVidUrl;
                const mainClipChanged =
                    currentPlayingVideo !== this.activeVideo ||
                    this.previewVideoUrl !== activeMainVidUrl;
                this.updateTimelineSync(overlayClipChanged || mainClipChanged);
                sceneChanged = true;
            } else {
                // Giữ video chính luôn đồng bộ thời gian với timeline
                if (this.mainVideoPlayer?.nativeElement && this.activeVideo) {
                    const vidEl = this.mainVideoPlayer.nativeElement;
                    const expectedTime = Math.max(
                        0,
                        this.currentTimelineTime -
                            (Number(this.activeVideo.startTime) || 0) +
                            (Number(this.activeVideo.trimStart) || 0),
                    );
                    if (
                        (vidEl.ended ||
                            Math.abs(vidEl.currentTime - expectedTime) >
                                0.35) &&
                        vidEl.readyState >= 1
                    ) {
                        if (!vidEl.seeking) {
                            vidEl.currentTime = expectedTime;
                        }
                    }
                    if (
                        this.isPlayingTimeline &&
                        (vidEl.paused || vidEl.ended)
                    ) {
                        vidEl.play().catch(() => {});
                    }
                }

                // Đồng bộ playback của overlay video player
                if (
                    this.overlayVideoPlayer?.nativeElement &&
                    this.activeOverlayVideo &&
                    this.previewOverlayVideoUrl
                ) {
                    const oVidEl = this.overlayVideoPlayer.nativeElement;
                    const expectedOverlayTime = Math.max(
                        0,
                        this.currentTimelineTime -
                            (Number(this.activeOverlayVideo.startTime) || 0) +
                            (Number(this.activeOverlayVideo.trimStart) || 0),
                    );
                    if (
                        (oVidEl.ended ||
                            Math.abs(oVidEl.currentTime - expectedOverlayTime) >
                                0.35) &&
                        oVidEl.readyState >= 1
                    ) {
                        if (!oVidEl.seeking) {
                            oVidEl.currentTime = expectedOverlayTime;
                        }
                    }
                    if (
                        this.isPlayingTimeline &&
                        (oVidEl.paused || oVidEl.ended)
                    ) {
                        oVidEl.play().catch(() => {});
                    } else if (!this.isPlayingTimeline && !oVidEl.paused) {
                        oVidEl.pause();
                    }
                }
            }

            // Đồng bộ âm thanh (WaveSurfers) theo từng mili-giây của timeline
            this.syncAudioWithTimeline();

            // Chạy change detection 10 lần/giây thay vì 60 lần/giây để tiết kiệm 95% CPU
            if (sceneChanged || timestamp - lastCdTimestamp > 100) {
                lastCdTimestamp = timestamp;
                this.updateActiveSubtitleInfo();
                this.cd.detectChanges();
            }

            if (this.isPlayingTimeline) {
                this.timelineTimer = requestAnimationFrame(tick);
            }
        };

        this.timelineTimer = requestAnimationFrame(tick);
    }

    pauseTimeline() {
        this.isPlayingTimeline = false;
        this.isPreviewPlaying = false;
        if (this.timelineTimer) {
            cancelAnimationFrame(this.timelineTimer);
            this.timelineTimer = null;
        }

        if (this.mainVideoPlayer && this.mainVideoPlayer.nativeElement) {
            this.mainVideoPlayer.nativeElement.pause();
        }
        if (this.overlayVideoPlayer && this.overlayVideoPlayer.nativeElement) {
            this.overlayVideoPlayer.nativeElement.pause();
        }
        if (this.mainAudioPlayer && this.mainAudioPlayer.nativeElement) {
            this.mainAudioPlayer.nativeElement.pause();
        }
        for (const key in this.wavesurfers) {
            if (this.wavesurfers[key].isPlaying()) {
                this.wavesurfers[key].pause();
            }
        }
    }

    syncAudioWithTimeline() {
        if (!this.projectData || !this.projectData.scenes) return;

        for (
            let sceneIdx = 0;
            sceneIdx < this.projectData.scenes.length;
            sceneIdx++
        ) {
            const scene = this.projectData.scenes[sceneIdx];

            // 1. Đồng bộ Track Subtitles
            if (scene.subtitles) {
                for (let sIdx = 0; sIdx < scene.subtitles.length; sIdx++) {
                    const sub = scene.subtitles[sIdx];
                    const ws =
                        this.wavesurfers[`waveform-sub-${sceneIdx}-${sIdx}`];
                    if (ws) {
                        const start = sub.startTime || 0;
                        const end = start + (sub.duration || 5);
                        const isPlayingNow =
                            !sub.disabled &&
                            this.currentTimelineTime >= start &&
                            this.currentTimelineTime < end;

                        if (isPlayingNow) {
                            const expectedTime = Math.max(
                                0,
                                this.currentTimelineTime - start,
                            );
                            if (this.isPlayingTimeline) {
                                if (!ws.isPlaying()) {
                                    ws.setTime(expectedTime);
                                    ws.play().catch(() => {});
                                } else if (
                                    Math.abs(
                                        ws.getCurrentTime() - expectedTime,
                                    ) > 0.4
                                ) {
                                    ws.setTime(expectedTime);
                                }
                            } else {
                                if (ws.isPlaying()) ws.pause();
                                ws.setTime(expectedTime);
                            }
                        } else {
                            if (ws.isPlaying()) ws.pause();
                        }
                    }
                }
            }

            // 2. Đồng bộ Track Extracted Audios (Âm thanh bóc tách / Audio segments)
            if (scene.extractedAudios) {
                for (
                    let aIdx = 0;
                    aIdx < scene.extractedAudios.length;
                    aIdx++
                ) {
                    const audio = scene.extractedAudios[aIdx];
                    const ws = this.wavesurfers[`waveform-${sceneIdx}-${aIdx}`];
                    if (ws) {
                        const start = audio.startTime || 0;
                        const end = start + (audio.duration || 5);
                        const isMuted = this.isAudioMuted(audio, scene);
                        const isPlayingNow =
                            !isMuted &&
                            this.currentTimelineTime >= start &&
                            this.currentTimelineTime < end;

                        if (isPlayingNow) {
                            const expectedTime = Math.max(
                                0,
                                this.currentTimelineTime - start + (Number(audio.trimStart) || 0),
                            );
                            const vol =
                                audio.volume !== undefined
                                    ? Math.max(0, audio.volume / 100)
                                    : 1;
                            try {
                                ws.setVolume(vol);
                            } catch (e) {}
                            if (this.isPlayingTimeline) {
                                if (!ws.isPlaying()) {
                                    ws.setTime(expectedTime);
                                    ws.play().catch(() => {});
                                } else if (
                                    Math.abs(
                                        ws.getCurrentTime() - expectedTime,
                                    ) > 0.4
                                ) {
                                    ws.setTime(expectedTime);
                                }
                            } else {
                                if (ws.isPlaying()) ws.pause();
                                ws.setTime(expectedTime);
                            }
                        } else {
                            if (ws.isPlaying()) ws.pause();
                        }
                    }
                }
            }
        }
    }

    private _isSyncingTimeline: boolean = false;

    updateTimelineSync(forceSeek: boolean = false) {
        if (!this.projectData || !this.projectData.scenes) return;
        if (this._isSyncingTimeline) return;
        this._isSyncingTimeline = true;
        try {
        if (this.playheadNeedle?.nativeElement) {
            this.playheadNeedle.nativeElement.style.transform = `translateX(${this.currentTimelineTime * this.pixelsPerSecond}px)`;
        }

        let foundVideo = null;
        let foundOverlayVideo = null;
        let foundScene = null;
        let foundOverlayScene = null;
        let foundImage = null;

        for (const scene of this.projectData.scenes) {
            // Find active videos (Tách biệt Track 0 làm background, Track 1+ làm Overlay Video)
            if (scene.videos) {
                for (const v of scene.videos) {
                    if (v.disabled) continue;
                    const start = Number(v.startTime) || 0;
                    const end = start + (Number(v.duration) || 5);
                    if (
                        this.currentTimelineTime >= start &&
                        this.currentTimelineTime < end
                    ) {
                        const tIdx = Number(v.trackIndex) || 0;
                        if (tIdx === 0) {
                            if (!foundVideo) {
                                foundVideo = v;
                                foundScene = scene;
                            }
                        } else {
                            if (
                                !foundOverlayVideo ||
                                tIdx >=
                                    (Number(foundOverlayVideo.trackIndex) || 0)
                            ) {
                                foundOverlayVideo = v;
                                foundOverlayScene = scene;
                            }
                        }
                    }
                }
            }
            // Find active overlay image (Track Images)
            if (scene.images && !foundImage) {
                for (const img of scene.images) {
                    if (img.disabled) continue;
                    const start = Number(img.startTime) || 0;
                    const end = start + (Number(img.duration) || 5);
                    if (
                        this.currentTimelineTime >= start &&
                        this.currentTimelineTime < end
                    ) {
                        foundImage = img;
                        break;
                    }
                }
            }
        }

        // Cập nhật URL ảnh Overlay từ Track Images
        const targetOverlayImageUrl = foundImage
            ? foundImage.imageUrl ||
              foundImage.url ||
              foundImage.src ||
              foundImage.controlImageUrl ||
              foundImage.imagePath ||
              foundImage.path ||
              foundImage.dataUrl ||
              foundImage._raw?.imageUrl ||
              foundImage._raw?.url ||
              null
            : null;
        this.previewOverlayImageUrl = targetOverlayImageUrl;
        this.activeImage = foundImage;

        // Cập nhật Video Overlay từ Track Video 1+ (Hỗ trợ Transparent Video WebM/Alpha) - Luôn nằm đè lên trên frame
        const targetOverlayVideoUrl = foundOverlayVideo
            ? foundOverlayVideo.videoUrl ||
              foundOverlayVideo.url ||
              foundOverlayVideo.src ||
              foundOverlayVideo.path ||
              foundOverlayVideo.dataUrl ||
              foundOverlayVideo._raw?.videoUrl ||
              foundOverlayVideo._raw?.url ||
              null
            : null;
        const prevOverlayVideo = this.activeOverlayVideo;
        const isOverlayVideoChanged =
            this.previewOverlayVideoUrl !== targetOverlayVideoUrl ||
            this.activeOverlayVideo !== foundOverlayVideo;
        this.activeOverlayVideo = foundOverlayVideo;
        this.previewOverlayVideoUrl = targetOverlayVideoUrl;

        // Kiểm tra xem clip video này đã có phân đoạn âm thanh rời (extracted audio) chưa
        const isVideoCoveredByExtractedAudio =
            foundVideo &&
            foundScene &&
            this.hasExtractedAudio(foundScene, foundVideo);
        const shouldMuteVideoEl = foundVideo
            ? foundVideo.muted || isVideoCoveredByExtractedAudio
            : true;

        // Handle Main Video
        const targetVideoUrl = foundVideo
            ? foundVideo.videoUrl ||
              foundVideo.url ||
              foundVideo.src ||
              foundVideo.path ||
              foundVideo.dataUrl ||
              foundVideo._raw?.videoUrl ||
              foundVideo._raw?.url ||
              null
            : null;
        const targetImageUrl = foundVideo
            ? foundVideo.imageUrl ||
              foundVideo.url ||
              foundVideo.src ||
              foundVideo._raw?.imageUrl ||
              null
            : null;

        if (
            this.previewVideoUrl !== targetVideoUrl ||
            this.previewImageUrl !==
                (targetImageUrl ||
                    (targetVideoUrl ? null : targetOverlayImageUrl)) ||
            foundVideo !== this.activeVideo
        ) {
            this.activeVideo = foundVideo;
            this.previewVideoUrl = targetVideoUrl;
            this.previewImageUrl =
                targetImageUrl ||
                (targetVideoUrl ? null : targetOverlayImageUrl);
            this.selectedFrame = foundVideo?.frame || null;
            if (this.selectedFrame && !this.selectedFrame.bgDataUrl) {
                this.loadFrameAssets();
            }

            if (!foundVideo && this.mainVideoPlayer?.nativeElement) {
                try {
                    this.mainVideoPlayer.nativeElement.pause();
                } catch (_) {}
            }
            if (foundVideo && targetVideoUrl) {
                setTimeout(() => {
                    if (
                        this.mainVideoPlayer &&
                        this.mainVideoPlayer.nativeElement &&
                        this.previewVideoUrl
                    ) {
                        const vidEl = this.mainVideoPlayer.nativeElement;
                        if (vidEl.readyState >= 1) {
                            vidEl.currentTime = Math.max(
                                0,
                                this.currentTimelineTime -
                                    (Number(foundVideo.startTime) || 0) +
                                    (Number(foundVideo.trimStart) || 0),
                            );
                        }
                        vidEl.muted = shouldMuteVideoEl;
                        if (this.isPlayingTimeline) {
                            vidEl
                                .play()
                                .catch((e) =>
                                    console.error('Error playing video:', e),
                                );
                        } else {
                            vidEl.pause();
                        }
                    }
                }, 0);
            }
        } else if (this.activeVideo && targetVideoUrl) {
            if (this.mainVideoPlayer && this.mainVideoPlayer.nativeElement) {
                const vidEl = this.mainVideoPlayer.nativeElement;
                vidEl.muted = shouldMuteVideoEl;

                const expectedTime = Math.max(
                    0,
                    this.currentTimelineTime -
                        (Number(this.activeVideo.startTime) || 0) +
                        (Number(this.activeVideo.trimStart) || 0),
                );

                if (
                    (forceSeek ||
                        vidEl.ended ||
                        Math.abs(vidEl.currentTime - expectedTime) > 0.3) &&
                    vidEl.readyState >= 1
                ) {
                    if (!vidEl.seeking) {
                        vidEl.currentTime = expectedTime;
                    }
                }

                if (this.isPlayingTimeline && (vidEl.paused || vidEl.ended)) {
                    vidEl
                        .play()
                        .catch((e) => console.error('Error playing video:', e));
                } else if (!this.isPlayingTimeline && !vidEl.paused) {
                    vidEl.pause();
                }
            }
        }

        // Handle Overlay Video Player Sync
        if (this.activeOverlayVideo && this.previewOverlayVideoUrl) {
            setTimeout(() => {
                if (
                    this.overlayVideoPlayer &&
                    this.overlayVideoPlayer.nativeElement &&
                    this.previewOverlayVideoUrl
                ) {
                    const oVidEl = this.overlayVideoPlayer.nativeElement;
                    const expectedOverlayTime = Math.max(
                        0,
                        this.currentTimelineTime -
                            (Number(this.activeOverlayVideo.startTime) || 0) +
                            (Number(this.activeOverlayVideo.trimStart) || 0),
                    );
                    if (
                        (forceSeek ||
                            isOverlayVideoChanged ||
                            oVidEl.ended ||
                            Math.abs(oVidEl.currentTime - expectedOverlayTime) >
                                0.3) &&
                        oVidEl.readyState >= 1
                    ) {
                        if (!oVidEl.seeking) {
                            oVidEl.currentTime = expectedOverlayTime;
                        }
                    }
                    oVidEl.muted = this.activeOverlayVideo.muted ?? true;
                    if (
                        this.isPlayingTimeline &&
                        (oVidEl.paused || oVidEl.ended)
                    ) {
                        oVidEl
                            .play()
                            .catch((e) =>
                                console.error(
                                    'Error playing overlay video:',
                                    e,
                                ),
                            );
                    } else if (!this.isPlayingTimeline && !oVidEl.paused) {
                        oVidEl.pause();
                    }
                }
            }, 0);
        } else if (
            this.overlayVideoPlayer &&
            this.overlayVideoPlayer.nativeElement
        ) {
            this.overlayVideoPlayer.nativeElement.pause();
        }

        // Handle Subtitles & Extracted Audios
        this.syncAudioWithTimeline();
        this.updateActiveSubtitleInfo();
        } finally {
            this._isSyncingTimeline = false;
        }
    }

    playWaveform(
        type: 'sub' | 'extracted',
        sceneIdx: number,
        idx: number,
        item?: any,
    ) {
        // Pause all wavesurfers first
        for (const key in this.wavesurfers) {
            if (this.wavesurfers[key].isPlaying()) {
                this.wavesurfers[key].pause();
            }
        }

        // Play the selected one
        const prefix = type === 'sub' ? 'waveform-sub' : 'waveform';
        const ws = this.wavesurfers[`${prefix}-${sceneIdx}-${idx}`];
        if (ws) {
            try {
                ws.setTime(0);
                ws.play();
                return;
            } catch (e) {
                console.warn(
                    'WaveSurfer play error, falling back to direct Audio:',
                    e,
                );
            }
        }

        // Direct audio playback fallback
        const audioUrl =
            item?.audioUrl ||
            (type === 'extracted'
                ? this.projectData?.scenes?.[sceneIdx]?.extractedAudios?.[idx]
                      ?.audioUrl
                : this.projectData?.scenes?.[sceneIdx]?.subtitles?.[idx]
                      ?.audioUrl);
        if (audioUrl) {
            this.playDirectAudio(audioUrl);
        }
    }

    async playDirectAudio(audioUrl: string) {
        if (!audioUrl) return;
        if (this.previewSnippetAudio) {
            try {
                this.previewSnippetAudio.pause();
            } catch (e) {}
            this.previewSnippetAudio = null;
        }
        try {
            const rawUrl = this.getRawMediaUrl(audioUrl) as string;
            this.previewSnippetAudio = new Audio(rawUrl);
            await this.previewSnippetAudio.play();
        } catch (e) {
            console.warn(
                'Direct audio play error with raw URL, trying fallback:',
                e,
            );
            const playUrl = this.getAudioPlayUrl(audioUrl);
            this.previewSnippetAudio = new Audio(playUrl);
            this.previewSnippetAudio
                .play()
                .catch((e2) => console.error('Fallback Audio failed:', e2));
        }
    }

    clearPreview() {
        this.previewVideoUrl = null;
        this.previewImageUrl = null;
        this.previewAudioUrl = null;
        this.previewOverlayImageUrl = null;
        this.previewOverlayVideoUrl = null;
        this.activeOverlayVideo = null;
        this.currentSubtitleInfo = null;
    }

    // --- Scrubber Drag Logic ---
    isDraggingScrubber: boolean = false;

    wasPlayingBeforeDrag: boolean = false;

    onScrubberMouseDown(e: MouseEvent) {
        e.preventDefault();
        e.stopPropagation();
        this.wasPlayingBeforeDrag = this.isPlayingTimeline;
        this.pauseTimeline();
        this.setActiveItem(null); // Clear active item so timeline takes priority
        this.isDraggingScrubber = true;
        document.addEventListener('mousemove', this.onScrubberMouseMove);
        document.addEventListener('mouseup', this.onScrubberMouseUp);
    }

    onTimelineScroll(event: WheelEvent) {
        if (event.ctrlKey || event.metaKey) {
            event.preventDefault();
            const container = document.getElementById(
                'timeline-scroll-container',
            );
            if (!container) {
                return;
            }

            const rect = container.getBoundingClientRect();
            const cursorX = event.clientX - rect.left;

            // Mốc thời gian đang nằm dưới con trỏ chuột (giữ nguyên sau khi zoom)
            const timeAtCursor =
                (cursorX + container.scrollLeft) / this.pixelsPerSecond;

            if (event.deltaY < 0) {
                this.zoomInTimeline();
            } else if (event.deltaY > 0) {
                this.zoomOutTimeline();
            } else {
                return;
            }

            // Căn lại vị trí cuộn ngang để điểm thời gian dưới con trỏ đứng yên
            setTimeout(() => {
                container.scrollLeft = Math.max(
                    0,
                    timeAtCursor * this.pixelsPerSecond - cursorX,
                );
            }, 0);
            return;
        }
        if (event.deltaY !== 0) {
            const container = document.getElementById(
                'timeline-scroll-container',
            );
            if (container) {
                container.scrollLeft += event.deltaY;
                event.preventDefault();
            }
        }
    }

    onTimeRulerMouseDown(e: MouseEvent) {
        e.preventDefault();
        this.wasPlayingBeforeDrag = this.isPlayingTimeline;
        this.pauseTimeline(); // Pause while dragging
        this.setActiveItem(null); // Clear active item so timeline takes priority
        this.isDraggingScrubber = true;
        this.seekTimelineToMouse(e);
        document.addEventListener('mousemove', this.onScrubberMouseMove);
        document.addEventListener('mouseup', this.onScrubberMouseUp);
    }

    onScrubberMouseMove = (e: MouseEvent) => {
        if (!this.isDraggingScrubber) return;
        this.seekTimelineToMouse(e);
    };

    onScrubberMouseUp = (e: MouseEvent) => {
        if (!this.isDraggingScrubber) return;
        this.isDraggingScrubber = false;
        document.removeEventListener('mousemove', this.onScrubberMouseMove);
        document.removeEventListener('mouseup', this.onScrubberMouseUp);
        if (this.wasPlayingBeforeDrag) {
            this.playTimeline(); // Resume playing if it was playing before
        }
    };

    seekTimelineToMouse(e: MouseEvent) {
        const contentContainer = document.getElementById(
            'timeline-content-inner',
        );
        if (!contentContainer) return;

        const rect = contentContainer.getBoundingClientRect();
        let x = e.clientX - rect.left;
        if (x < 0) x = 0;

        const newTime = x / this.pixelsPerSecond;
        let maxTime = this.getMaxTimelineTime();
        if (maxTime === 0) maxTime = 100; // Default max if empty

        this.currentTimelineTime = Math.min(newTime, maxTime);
        this.updateTimelineSync();
        this.cd.detectChanges();
    }

    // Tính toán số Track hiển thị (Track 1, Track 2,...)
    get trackCount(): number {
        return Math.max(
            1,
            this.projectData?.trackCount || this.customTrackCount || 1,
        );
    }

    customTrackCount: number = 1;

    toggleExpandTracks() {
        if (this.trackCount <= 1) {
            this.setTrackCount(2);
            this.toastr.success('Đã mở rộng thêm Track 2 (Multi-track Video)!');
        } else {
            this.setTrackCount(1);
            this.toastr.info('Đã thu gọn về 1 Track Video.');
        }
    }

    addVideoTrack() {
        const next = this.trackCount + 1;
        this.setTrackCount(next);
        this.toastr.success(`Đã thêm Track ${next}!`);
    }

    removeVideoTrack(trackIdx: number) {
        if (this.trackCount <= 1) return;
        // Chuyển video từ track bị xóa về track trước đó
        if (this.projectData?.scenes) {
            for (const scene of this.projectData.scenes) {
                if (scene.videos) {
                    for (const v of scene.videos) {
                        if (v.trackIndex === trackIdx) {
                            v.trackIndex = Math.max(0, trackIdx - 1);
                        } else if (v.trackIndex > trackIdx) {
                            v.trackIndex = v.trackIndex - 1;
                        }
                    }
                }
            }
        }
        const next = Math.max(1, this.trackCount - 1);
        this.setTrackCount(next);
        this.toastr.warning(`Đã xóa Track ${trackIdx + 1}!`);
    }

    moveVideoToTrack(video: any, targetTrackIdx: number) {
        if (!video) return;
        const targetIdx = Number(targetTrackIdx) || 0;

        // Thu thập tất cả các video hiện đang có trên track đích (không tính video đang thao tác)
        const targetTrackVideos: any[] = [];
        if (this.projectData?.scenes) {
            for (const scene of this.projectData.scenes) {
                if (scene.videos && Array.isArray(scene.videos)) {
                    for (const v of scene.videos) {
                        if (
                            v !== video &&
                            (Number(v.trackIndex) || 0) === targetIdx
                        ) {
                            targetTrackVideos.push(v);
                        }
                    }
                }
            }
        }

        // Tính thời điểm kết thúc lớn nhất của các video trên track đích
        let maxTargetEnd = 0;
        targetTrackVideos.forEach((v) => {
            const end = (Number(v.startTime) || 0) + (Number(v.duration) || 5);
            if (end > maxTargetEnd) maxTargetEnd = end;
        });

        // Cập nhật trackIndex mới cho video
        video.trackIndex = targetIdx;

        // Nếu track đích đã có video, video chuyển sang sẽ nằm nối tiếp ngay sau
        if (targetTrackVideos.length > 0) {
            video.startTime = maxTargetEnd;
        } else {
            // Nếu track đích chưa có video nào, giữ nguyên startTime hoặc gán 0 nếu startTime không hợp lệ
            if (
                video.startTime === undefined ||
                video.startTime === null ||
                isNaN(Number(video.startTime))
            ) {
                video.startTime = 0;
            } else {
                video.startTime = Number(video.startTime);
            }
        }

        if (targetIdx >= this.trackCount) {
            this.setTrackCount(targetIdx + 1);
        }

        this.setActiveItem(video);
        this.updateTimelineTotalWidth();
        this.updateRulerTicks();
        this.updateFilteredMediaItems();
        this.saveData(true);
        this.cd.detectChanges();
        this.toastr.success(
            `Đã chuyển video sang Track ${targetIdx + 1} thành công!`,
        );
    }

    selectedTargetTrackIdx: number = 0;

    openAddVideoMenuForTrack(trackIdx: number) {
        this.selectedTargetTrackIdx = trackIdx;
    }

    setTrackCount(count: number) {
        this.customTrackCount = Math.max(1, count);
        if (!this.projectData) this.projectData = { scenes: [] };
        this.projectData.trackCount = this.customTrackCount;
        this.updateRulerTicks();
        this.saveData(true);
        this.cd.detectChanges();
    }

    packTimeline(save: boolean = true) {
        if (!this.projectData || !this.projectData.scenes) return;

        let currentTime = 0;
        for (const scene of this.projectData.scenes) {
            const oldSceneStart =
                scene.videos && scene.videos.length > 0
                    ? scene.videos[0].startTime || 0
                    : currentTime;
            const sceneDelta = currentTime - oldSceneStart;

            if (scene.videos && scene.videos.length > 0) {
                for (let i = 0; i < scene.videos.length; i++) {
                    const v = scene.videos[i];
                    if (v) {
                        v.startTime =
                            v.startTime !== undefined && v.startTime !== null
                                ? v.startTime + sceneDelta
                                : currentTime;
                        currentTime = Math.max(
                            currentTime,
                            (v.startTime || 0) + (v.duration || 5),
                        );
                    }
                }
            } else {
                currentTime += scene.forcedDuration || 5;
            }

            if (scene.images) {
                for (const img of scene.images) {
                    if (img.startTime !== undefined && img.startTime !== null) {
                        img.startTime = Math.max(0, img.startTime + sceneDelta);
                    }
                }
            }

            if (scene.subtitles) {
                for (const sub of scene.subtitles) {
                    if (sub.startTime !== undefined && sub.startTime !== null) {
                        sub.startTime = Math.max(0, sub.startTime + sceneDelta);
                    }
                }
            }

            if (scene.texts) {
                for (const txt of scene.texts) {
                    if (txt.startTime !== undefined && txt.startTime !== null) {
                        txt.startTime = Math.max(0, txt.startTime + sceneDelta);
                    }
                }
            }

            if (scene.extractedAudios) {
                for (const ext of scene.extractedAudios) {
                    if (ext.startTime !== undefined && ext.startTime !== null) {
                        ext.startTime = Math.max(0, ext.startTime + sceneDelta);
                    }
                }
            }
        }

        if (save) {
            this.saveData();
            this.cd.detectChanges();
            setTimeout(() => this.updateLines(), 100);
        }
    }

    normalizeData() {
        if (!this.projectData || !this.projectData.scenes) return;

        let currentTime = 0;
        let currentAudioTime = 0;
        for (const scene of this.projectData.scenes) {
            // Dọn dẹp các [Âm thanh gốc] cũ vô tình bị lưu vào subtitles
            if (scene.subtitles) {
                const legacyExtracted = scene.subtitles.filter(
                    (sub: any) => sub.text === '[Âm thanh gốc]',
                );
                if (legacyExtracted.length > 0) {
                    if (!scene.extractedAudios) scene.extractedAudios = [];
                    // Di chuyển chúng sang mảng extractedAudios
                    scene.extractedAudios.push(...legacyExtracted);
                    // Loại bỏ khỏi subtitles
                    scene.subtitles = scene.subtitles.filter(
                        (sub: any) => sub.text !== '[Âm thanh gốc]',
                    );
                }
            }
        }

        // Tự động khử trùng lặp và khử đè/chồng chéo các phụ đề và audio trên dòng thời gian
        for (const scene of this.projectData.scenes) {
            if (scene.subtitles && Array.isArray(scene.subtitles)) {
                // Sắp xếp tăng dần theo mốc thời gian
                const sortedSubs = [...scene.subtitles].sort(
                    (a: any, b: any) =>
                        (Number(a.startTime) || 0) - (Number(b.startTime) || 0),
                );
                const validSubs: any[] = [];
                let lastSubEnd = 0;

                for (const sub of sortedSubs) {
                    let sStart = Math.max(
                        0,
                        Math.round((Number(sub.startTime) || 0) * 100) / 100,
                    );
                    let sDur = Math.max(
                        0.2,
                        Math.round((Number(sub.duration) || 2) * 100) / 100,
                    );

                    // Nếu start nằm trước lastSubEnd (bị lấn/đè bởi block trước)
                    if (sStart < lastSubEnd) {
                        // Nếu block này bị bao phủ hoàn toàn bởi block trước -> Bỏ qua
                        if (sStart + sDur <= lastSubEnd + 0.1) {
                            continue;
                        }
                        // Điều chỉnh start và duration để tiếp giáp ngay sau block trước
                        sDur =
                            Math.round((sStart + sDur - lastSubEnd) * 100) /
                            100;
                        sStart = lastSubEnd;
                        if (sDur < 0.2) continue;
                    }

                    sub.startTime = sStart;
                    sub.duration = sDur;
                    lastSubEnd = Math.round((sStart + sDur) * 100) / 100;
                    validSubs.push(sub);
                }
                scene.subtitles = validSubs;
            }

            if (scene.extractedAudios && Array.isArray(scene.extractedAudios)) {
                // Sắp xếp tăng dần theo mốc thời gian
                const sortedAudios = [...scene.extractedAudios].sort(
                    (a: any, b: any) =>
                        (Number(a.startTime) || 0) - (Number(b.startTime) || 0),
                );
                const validAudios: any[] = [];
                let lastAudEnd = 0;

                for (const aud of sortedAudios) {
                    let aStart = Math.max(
                        0,
                        Math.round((Number(aud.startTime) || 0) * 100) / 100,
                    );
                    let aDur = Math.max(
                        0.2,
                        Math.round((Number(aud.duration) || 2) * 100) / 100,
                    );

                    if (aStart < lastAudEnd) {
                        if (aStart + aDur <= lastAudEnd + 0.1) {
                            continue;
                        }
                        aDur =
                            Math.round((aStart + aDur - lastAudEnd) * 100) /
                            100;
                        aStart = lastAudEnd;
                        if (aDur < 0.2) continue;
                    }

                    aud.startTime = aStart;
                    aud.duration = aDur;
                    lastAudEnd = Math.round((aStart + aDur) * 100) / 100;
                    validAudios.push(aud);
                }
                scene.extractedAudios = validAudios;
            }
        }

        // Tự động đồng bộ câu thoại gốc (originalText) và tiếng Việt (vietnameseText) giữa audio và subtitles
        this.syncSubtitlesWithExtractedAudios();

        for (const scene of this.projectData.scenes) {
            if (!scene.videos || !Array.isArray(scene.videos)) {
                scene.videos = [];
            }

            // Clean up any null/undefined videos
            scene.videos = scene.videos.filter((v: any) => v);

            for (const video of scene.videos) {
                // Ensure duration is a valid number
                let dur =
                    typeof video.duration === 'number'
                        ? video.duration
                        : parseFloat(String(video.duration).replace('s', ''));
                if (isNaN(dur) || dur <= 0) {
                    dur = 5;
                }
                video.duration = dur;
                if (
                    video.maxDuration === undefined &&
                    (video.videoUrl || video.audioUrl)
                ) {
                    video.maxDuration = video.duration;
                }

                // Ensure startTime is a valid number
                if (
                    video.startTime === undefined ||
                    isNaN(video.startTime) ||
                    video.startTime === null
                ) {
                    video.startTime = currentTime;
                } else {
                    // Try parsing if it's a string somehow
                    let start = parseFloat(String(video.startTime));
                    if (isNaN(start) || start > 100000 || !isFinite(start))
                        start = currentTime;
                    if (start < 0) start = 0; // Prevent negative start
                    video.startTime = start;
                }

                if (!isFinite(video.duration) || video.duration > 100000)
                    video.duration = 5;

                currentTime = Math.max(
                    currentTime,
                    video.startTime + video.duration,
                );
            }

            // Gán startTime cho các phần tử audio/subtitle/text độc lập với video nếu chưa có
            if (scene.subtitles) {
                const sceneVideoStart =
                    scene.videos &&
                    scene.videos.length > 0 &&
                    scene.videos[0].startTime !== undefined
                        ? Number(scene.videos[0].startTime)
                        : currentTime;
                let sceneSubTime = sceneVideoStart;

                for (const sub of scene.subtitles) {
                    let subDur = sub.duration;
                    if (!subDur || isNaN(subDur) || subDur <= 0) {
                        subDur = Math.max(
                            1,
                            sub.text
                                ? sub.text.trim().split(/\s+/).length / 4
                                : 2,
                        );
                        sub.duration = subDur;
                    }
                    if (sub.maxDuration === undefined && sub.audioUrl) {
                        sub.maxDuration = sub.duration;
                    }

                    if (
                        sub.startTime === undefined ||
                        isNaN(sub.startTime) ||
                        sub.startTime === null
                    ) {
                        sub.startTime = sceneSubTime;
                    } else {
                        let start = parseFloat(String(sub.startTime));
                        if (isNaN(start) || start > 100000 || !isFinite(start))
                            start = sceneSubTime;
                        if (start < 0) start = 0;
                        sub.startTime = start;
                    }

                    sceneSubTime = sub.startTime + subDur;
                }
            }

            if (scene.images) {
                const sceneVideoStart =
                    scene.videos &&
                    scene.videos.length > 0 &&
                    scene.videos[0].startTime !== undefined
                        ? Number(scene.videos[0].startTime)
                        : currentTime;
                let sceneImgTime = sceneVideoStart;

                for (const img of scene.images) {
                    let imgDur = img.duration;
                    if (!imgDur || isNaN(imgDur) || imgDur <= 0) {
                        imgDur = 5;
                        img.duration = imgDur;
                    }
                    if (
                        img.startTime === undefined ||
                        isNaN(img.startTime) ||
                        img.startTime === null
                    ) {
                        img.startTime = sceneImgTime;
                    } else {
                        let start = parseFloat(String(img.startTime));
                        if (isNaN(start) || start > 100000 || !isFinite(start))
                            start = sceneImgTime;
                        if (start < 0) start = 0;
                        img.startTime = start;
                    }
                    sceneImgTime = img.startTime + imgDur;
                }
            }

            if (scene.texts) {
                const sceneVideoStart =
                    scene.videos &&
                    scene.videos.length > 0 &&
                    scene.videos[0].startTime !== undefined
                        ? Number(scene.videos[0].startTime)
                        : currentTime;
                let sceneTxtTime = sceneVideoStart;

                for (const txt of scene.texts) {
                    let txtDur = txt.duration;
                    if (!txtDur || isNaN(txtDur) || txtDur <= 0) {
                        txtDur = Math.max(
                            1,
                            txt.text
                                ? txt.text.trim().split(/\s+/).length / 4
                                : 3,
                        );
                        txt.duration = txtDur;
                    }
                    if (
                        txt.startTime === undefined ||
                        isNaN(txt.startTime) ||
                        txt.startTime === null
                    ) {
                        txt.startTime = sceneTxtTime;
                    } else {
                        let start = parseFloat(String(txt.startTime));
                        if (isNaN(start) || start > 100000 || !isFinite(start))
                            start = sceneTxtTime;
                        if (start < 0) start = 0;
                        txt.startTime = start;
                    }
                    sceneTxtTime = txt.startTime + txtDur;
                }
            }
        }
        this.updateTimelineTotalWidth();
        this.updateFilteredMediaItems();
        this.updateActiveSubtitleInfo();
        this.saveData();

        if (this.hasAnyExtractedAudio) {
            setTimeout(() => this.initWaveSurfers(), 300);
        }
    }

    cleanupOrphanedWaveSurfers() {
        for (const key in this.wavesurfers) {
            const container = document.getElementById(key);
            if (!container) {
                try {
                    this.wavesurfers[key].destroy();
                } catch (e) {}
                delete this.wavesurfers[key];
            }
        }
    }

    getAudioPlayUrl(playUrl: string): string {
        if (!playUrl) return '';
        if (playUrl.startsWith('file://')) {
            const mediaDir =
                this.projectData?.mediaDir || this.data?.mediaDir || '';
            let projectUuid = this.projectData?.uuid || this.data?.uuid;
            if (!projectUuid) {
                const parts = window.location.href.split('/');
                projectUuid = parts[parts.length - 1];
            }
            let originalPath = playUrl.replace(/^file:\/\//i, '').split('?')[0];
            if (
                !/^[a-zA-Z]:/.test(originalPath) &&
                !originalPath.startsWith('/')
            ) {
                originalPath = '/' + originalPath;
            }
            return `mediacors://SMART_FIND/?path=${encodeURIComponent(originalPath)}&dir=${encodeURIComponent(mediaDir)}&uuid=${encodeURIComponent(projectUuid || 'default')}`;
        } else if (playUrl.startsWith('media://')) {
            return playUrl.replace(/^media:\/+/i, 'mediacors:///');
        } else {
            return playUrl.replace(/^mediacors:\/+/i, 'mediacors:///');
        }
    }

    async getSafeBlobUrl(rawPath: string): Promise<string> {
        if (!rawPath) return '';
        return (this.getRawMediaUrl(rawPath) as string) || rawPath;
    }

    async loadAudioToWaveSurfer(
        ws: WaveSurfer,
        audioUrl: string,
    ): Promise<boolean> {
        if (!ws || !audioUrl) return false;
        const clean = audioUrl.toLowerCase().split('?')[0].split('#')[0];
        // Tuyệt đối không nạp file video lớn (mp4, mkv, avi, webm, ...) vào WebAudio decode của WaveSurfer
        if (
            clean.endsWith('.mp4') ||
            clean.endsWith('.mkv') ||
            clean.endsWith('.avi') ||
            clean.endsWith('.mov') ||
            clean.endsWith('.webm') ||
            clean.endsWith('.flv')
        ) {
            return false;
        }
        try {
            const rawUrl = this.getRawMediaUrl(audioUrl) as string;
            await ws.load(rawUrl);
            return true;
        } catch (err) {
            try {
                const playUrl = this.getAudioPlayUrl(audioUrl);
                await ws.load(playUrl);
                return true;
            } catch (e2) {
                return false;
            }
        }
    }

    private _waveSurferRetryCount: number = 0;
    private _isRetryingWaveSurfers: boolean = false;

    initWaveSurfers() {
        if (!this.projectData || !this.projectData.scenes) return;
        if (!this.hasAnyExtractedAudio && !this.hasAnySubtitle) return;

        // Cleanup orphaned WaveSurfers without destroying existing ones
        this.cleanupOrphanedWaveSurfers();

        let pendingCount = 0;

        // Create new ones for extractedAudios (only if missing)
        for (
            let sceneIdx = 0;
            sceneIdx < this.projectData.scenes.length;
            sceneIdx++
        ) {
            const scene = this.projectData.scenes[sceneIdx];
            if (scene.extractedAudios) {
                for (
                    let aIdx = 0;
                    aIdx < scene.extractedAudios.length;
                    aIdx++
                ) {
                    const audio = scene.extractedAudios[aIdx];
                    const containerId = `waveform-${sceneIdx}-${aIdx}`;
                    if (this.wavesurfers[containerId]) continue; // Đã khởi tạo rồi, giữ nguyên không phá huỷ

                    const container = document.getElementById(containerId);
                    if (container && audio.audioUrl) {
                        try {
                            container.innerHTML = '';
                            const ws = WaveSurfer.create({
                                container: container,
                                waveColor: '#4f46e5',
                                progressColor: '#818cf8',
                                height: 40,
                                barWidth: 2,
                                interact: false,
                            });

                            this.loadAudioToWaveSurfer(ws, audio.audioUrl);
                            this.wavesurfers[containerId] = ws;
                        } catch (e) {
                            console.error(
                                '[WaveSurfer] Error initializing',
                                containerId,
                                e,
                            );
                        }
                    } else if (audio.audioUrl) {
                        pendingCount++;
                    }
                }
            }

            // Create new ones for subtitles (only if missing)
            if (scene.subtitles) {
                for (let sIdx = 0; sIdx < scene.subtitles.length; sIdx++) {
                    const sub = scene.subtitles[sIdx];
                    const containerId = `waveform-sub-${sceneIdx}-${sIdx}`;
                    if (this.wavesurfers[containerId]) continue; // Đã khởi tạo rồi, giữ nguyên

                    const container = document.getElementById(containerId);
                    if (container && sub.audioUrl) {
                        try {
                            container.innerHTML = '';
                            const ws = WaveSurfer.create({
                                container: container,
                                waveColor: '#4f46e5',
                                progressColor: '#818cf8',
                                height: 40,
                                barWidth: 2,
                                interact: false,
                            });

                            this.loadAudioToWaveSurfer(ws, sub.audioUrl);
                            this.wavesurfers[containerId] = ws;
                        } catch (e) {
                            console.error(
                                '[WaveSurfer Sub] Error initializing',
                                containerId,
                                e,
                            );
                        }
                    } else if (sub.audioUrl) {
                        pendingCount++;
                    }
                }
            }
        }

        // Nếu container chưa render xong trong DOM, thử lại tối đa 3 lần
        if (
            pendingCount > 0 &&
            !this._isRetryingWaveSurfers &&
            this._waveSurferRetryCount < 3
        ) {
            this._isRetryingWaveSurfers = true;
            this._waveSurferRetryCount++;
            setTimeout(() => {
                this._isRetryingWaveSurfers = false;
                this.initWaveSurfers();
            }, 300);
        } else if (pendingCount === 0) {
            this._waveSurferRetryCount = 0;
        }
    }

    dragInitialStarts: Map<any, number> = new Map();
    dragSceneIdx: number = -1;
    dragVideoIdx: number = -1;

    onDragBlockStart(e: MouseEvent, video: any, sceneIdx: number) {
        if (e.button !== 0) return; // Only left click
        e.stopPropagation();
        this.draggingVideo = video;
        this.setActiveItem(video); // Activate & show preview
        this.dragType = 'move';
        this.dragStartX = e.clientX;
        this.dragStartLeft = video.startTime || 0;
        this.dragSceneIdx = sceneIdx;

        this.dragVideoIdx = -1;
        const scene = this.projectData?.scenes?.[sceneIdx];
        if (scene && scene.videos) {
            this.dragVideoIdx = scene.videos.indexOf(video);
        }

        this.dragInitialStarts.clear();
        if (this.projectData?.scenes) {
            for (const s of this.projectData.scenes) {
                if (s.images)
                    s.images.forEach((img: any) =>
                        this.dragInitialStarts.set(img, img.startTime || 0),
                    );
                if (s.videos)
                    s.videos.forEach((v: any) =>
                        this.dragInitialStarts.set(v, v.startTime || 0),
                    );
                if (s.subtitles)
                    s.subtitles.forEach((sub: any) =>
                        this.dragInitialStarts.set(sub, sub.startTime || 0),
                    );
                if (s.texts)
                    s.texts.forEach((txt: any) =>
                        this.dragInitialStarts.set(txt, txt.startTime || 0),
                    );
                if (s.extractedAudios)
                    s.extractedAudios.forEach((ext: any) =>
                        this.dragInitialStarts.set(ext, ext.startTime || 0),
                    );
            }
        }

        document.addEventListener('mousemove', this.onTimelineMouseMove);
        document.addEventListener('mouseup', this.onTimelineMouseUp);
    }

    dragStartTrim: number = 0;

    onResizeStart(e: MouseEvent, video: any, type: 'left' | 'right') {
        if (e.button !== 0) return;
        e.stopPropagation();
        this.draggingVideo = video;
        this.setActiveItem(video); // Activate & show preview
        this.dragType = type;
        this.dragStartX = e.clientX;
        this.dragStartLeft = video.startTime || 0;
        this.dragStartWidth = video.duration || 5;
        this.dragStartTrim = video.trimStart || 0;

        document.addEventListener('mousemove', this.onTimelineMouseMove);
        document.addEventListener('mouseup', this.onTimelineMouseUp);
    }

    onTimelineMouseMove = (e: MouseEvent) => {
        if (!this.draggingVideo) return;
        const deltaX = e.clientX - this.dragStartX;
        const deltaSeconds = deltaX / this.pixelsPerSecond;
        const snapThreshold = 15 / this.pixelsPerSecond; // Khoảng cách hút dính (15 pixels)

        // Thu thập tất cả các điểm snap (bỏ qua item đang kéo và các video/subtitles bị kéo theo)
        const snapPoints: number[] = [0];

        // Điểm snap quan trọng: Đầu đọc Playhead
        if (
            this.currentTimelineTime !== undefined &&
            this.currentTimelineTime !== null &&
            this.currentTimelineTime >= 0
        ) {
            snapPoints.push(this.currentTimelineTime);
        }

        if (this.projectData?.scenes) {
            for (let sIdx = 0; sIdx < this.projectData.scenes.length; sIdx++) {
                const scene = this.projectData.scenes[sIdx];
                if (scene.videos) {
                    for (let vIdx = 0; vIdx < scene.videos.length; vIdx++) {
                        const v = scene.videos[vIdx];
                        if (v === this.draggingVideo) continue;
                        if (
                            vIdx === this.dragVideoIdx &&
                            sIdx > this.dragSceneIdx &&
                            this.dragType === 'move'
                        )
                            continue;

                        if (v.startTime !== undefined) {
                            snapPoints.push(v.startTime);
                            snapPoints.push(v.startTime + (v.duration || 0));
                        }
                    }
                }
                if (scene.images) {
                    for (const img of scene.images) {
                        if (img === this.draggingVideo) continue;
                        if (img.startTime !== undefined) {
                            snapPoints.push(img.startTime);
                            snapPoints.push(
                                img.startTime + (img.duration || 0),
                            );
                        }
                    }
                }
                if (scene.subtitles) {
                    for (const sub of scene.subtitles) {
                        if (sub === this.draggingVideo) continue;
                        if (sub.startTime !== undefined) {
                            snapPoints.push(sub.startTime);
                            snapPoints.push(
                                sub.startTime + (sub.duration || 0),
                            );
                        }
                    }
                }
                if (scene.texts) {
                    for (const txt of scene.texts) {
                        if (txt === this.draggingVideo) continue;
                        if (txt.startTime !== undefined) {
                            snapPoints.push(txt.startTime);
                            snapPoints.push(
                                txt.startTime + (txt.duration || 0),
                            );
                        }
                    }
                }
                if (scene.extractedAudios) {
                    for (const ext of scene.extractedAudios) {
                        if (ext === this.draggingVideo) continue;
                        if (ext.startTime !== undefined) {
                            snapPoints.push(ext.startTime);
                            snapPoints.push(
                                ext.startTime + (ext.duration || 0),
                            );
                        }
                    }
                }
            }
        }

        let currentActiveSnap: number | null = null;

        if (this.dragType === 'move') {
            let newStart = this.dragStartLeft + deltaSeconds;

            // Tìm điểm snap gần nhất (snap cả điểm đầu và điểm đuôi của block)
            let bestSnap = newStart;
            let minDiff = snapThreshold;
            for (const point of snapPoints) {
                if (Math.abs(newStart - point) < minDiff) {
                    minDiff = Math.abs(newStart - point);
                    bestSnap = point;
                    currentActiveSnap = point;
                }
                const endPos = newStart + (this.draggingVideo.duration || 0);
                if (Math.abs(endPos - point) < minDiff) {
                    minDiff = Math.abs(endPos - point);
                    bestSnap = point - (this.draggingVideo.duration || 0);
                    currentActiveSnap = point;
                }
            }

            const targetVisualStart = Math.max(0, bestSnap);
            this.draggingVideo.startTime = targetVisualStart;
            const totalDelta = targetVisualStart - this.dragStartLeft;

            // Đồng bộ subtitle và audio nếu đây là video chính (track 0)
            if (this.dragVideoIdx === 0 && this.projectData?.scenes) {
                const scene = this.projectData.scenes[this.dragSceneIdx];
                if (scene) {
                    if (scene.subtitles) {
                        scene.subtitles.forEach((sub: any) => {
                            sub.startTime =
                                (this.dragInitialStarts.get(sub) || 0) +
                                totalDelta;
                        });
                    }
                    if (scene.extractedAudios) {
                        scene.extractedAudios.forEach((ext: any) => {
                            ext.startTime =
                                (this.dragInitialStarts.get(ext) || 0) +
                                totalDelta;
                        });
                    }
                }

                // Chỉ sort và packTimeline khi đang kéo video track 0 của scene chính
                this.projectData.scenes.sort((a, b) => {
                    const startA =
                        a.videos && a.videos.length > 0
                            ? a.videos[0].startTime || 0
                            : 0;
                    const startB =
                        b.videos && b.videos.length > 0
                            ? b.videos[0].startTime || 0
                            : 0;
                    return startA - startB;
                });

                const newIdx = this.projectData.scenes.findIndex(
                    (s) => s.videos && s.videos[0] === this.draggingVideo,
                );
                if (newIdx >= 0) this.dragSceneIdx = newIdx;

                this.packTimeline(false);

                const sceneAfter = this.projectData.scenes[this.dragSceneIdx];
                if (
                    sceneAfter &&
                    sceneAfter.videos &&
                    sceneAfter.videos.length > 0
                ) {
                    const packedStart = sceneAfter.videos[0].startTime || 0;
                    const restoreDelta = targetVisualStart - packedStart;

                    sceneAfter.videos[0].startTime = targetVisualStart;
                    for (let i = 1; i < sceneAfter.videos.length; i++) {
                        sceneAfter.videos[i].startTime =
                            (sceneAfter.videos[i].startTime || 0) +
                            restoreDelta;
                    }
                    if (sceneAfter.subtitles) {
                        sceneAfter.subtitles.forEach(
                            (sub: any) =>
                                (sub.startTime =
                                    (sub.startTime || 0) + restoreDelta),
                        );
                    }
                    if (sceneAfter.extractedAudios) {
                        sceneAfter.extractedAudios.forEach(
                            (ext: any) =>
                                (ext.startTime =
                                    (ext.startTime || 0) + restoreDelta),
                        );
                    }
                }
            } else {
                // Với image, text, audio hoặc video track 1+, giữ nguyên vị trí tự do đã snap
                this.draggingVideo.startTime = targetVisualStart;
            }
        } else if (this.dragType === 'left') {
            let newStart = this.dragStartLeft + deltaSeconds;
            let newDuration = this.dragStartWidth - deltaSeconds;

            // Tìm điểm snap gần nhất cho đầu video / image / text
            let bestSnapStart = newStart;
            let minDiff = snapThreshold;
            for (const point of snapPoints) {
                if (Math.abs(newStart - point) < minDiff) {
                    minDiff = Math.abs(newStart - point);
                    bestSnapStart = point;
                    currentActiveSnap = point;
                }
            }

            if (bestSnapStart !== newStart) {
                newDuration =
                    this.dragStartLeft + this.dragStartWidth - bestSnapStart;
                newStart = bestSnapStart;
            }

            const minDuration = 0.2;
            if (newDuration < minDuration) {
                newDuration = minDuration;
                newStart =
                    this.dragStartLeft + this.dragStartWidth - minDuration;
            }

            // Cap at maxDuration if media
            let maxAllowable = this.draggingVideo.maxDuration;
            if (!this.draggingVideo.videoUrl && !this.draggingVideo.audioUrl) {
                maxAllowable = Infinity;
            } else if (!maxAllowable) {
                maxAllowable = this.dragStartWidth;
            } else {
                maxAllowable =
                    maxAllowable - (this.draggingVideo.trimStart || 0);
            }

            // Limit how far left we can drag (can't go below trimStart = 0 if media)
            if (this.draggingVideo.videoUrl || this.draggingVideo.audioUrl) {
                let appliedDelta = newStart - this.dragStartLeft;
                let newTrimStart = this.dragStartTrim + appliedDelta;

                if (newTrimStart < 0) {
                    newTrimStart = 0;
                    newStart = this.dragStartLeft - this.dragStartTrim;
                    newDuration = this.dragStartWidth + this.dragStartTrim;
                }

                if (newDuration < minDuration) {
                    newDuration = minDuration;
                    newStart =
                        this.dragStartLeft + this.dragStartWidth - minDuration;
                    newTrimStart =
                        this.dragStartTrim +
                        (this.dragStartWidth - minDuration);
                }

                if (newStart < 0) {
                    newStart = 0;
                    newDuration = this.dragStartWidth + this.dragStartLeft;
                    newTrimStart = this.dragStartTrim - this.dragStartLeft;
                    if (newTrimStart < 0) newTrimStart = 0;
                }
                this.draggingVideo.trimStart = newTrimStart;
            } else {
                if (newStart < 0) {
                    newStart = 0;
                    newDuration = this.dragStartLeft + this.dragStartWidth;
                }
            }

            this.draggingVideo.startTime = Math.max(0, newStart);
            this.draggingVideo.duration = Math.max(minDuration, newDuration);
        } else if (this.dragType === 'right') {
            let newDuration = this.dragStartWidth + deltaSeconds;
            let newEnd = this.dragStartLeft + newDuration;

            // Tìm điểm snap gần nhất cho đuôi video / image / text
            let bestSnapEnd = newEnd;
            let minDiff = snapThreshold;
            for (const point of snapPoints) {
                if (Math.abs(newEnd - point) < minDiff) {
                    minDiff = Math.abs(newEnd - point);
                    bestSnapEnd = point;
                    currentActiveSnap = point;
                }
            }

            if (bestSnapEnd !== newEnd) {
                newDuration = bestSnapEnd - this.dragStartLeft;
            }

            const minDuration = 0.2;
            if (newDuration < minDuration) newDuration = minDuration;

            // Cap at maxDuration if media
            let maxAllowable = this.draggingVideo.maxDuration;
            if (!this.draggingVideo.videoUrl && !this.draggingVideo.audioUrl) {
                maxAllowable = Infinity;
            } else if (!maxAllowable) {
                maxAllowable = this.dragStartWidth;
            } else {
                maxAllowable =
                    maxAllowable - (this.draggingVideo.trimStart || 0);
            }
            if (newDuration > maxAllowable) {
                newDuration = maxAllowable;
            }

            this.draggingVideo.duration = Math.max(minDuration, newDuration);
        }

        this.activeSnapTime = currentActiveSnap;

        // Logic cập nhật audio theo dragType left/right (nếu là video chính track 0)
        if (
            this.dragType !== 'move' &&
            this.dragVideoIdx === 0 &&
            this.projectData?.scenes
        ) {
            for (const scene of this.projectData.scenes) {
                if (scene.videos && scene.videos[0] === this.draggingVideo) {
                    let subTime = this.draggingVideo.startTime || 0;
                    if (scene.subtitles) {
                        for (const sub of scene.subtitles) {
                            sub.startTime = subTime;
                            subTime += sub.duration || 0;
                        }
                    }
                    let extTime = this.draggingVideo.startTime || 0;
                    if (scene.extractedAudios) {
                        for (const ext of scene.extractedAudios) {
                            ext.startTime = extTime;
                            extTime += ext.duration || 0;
                        }
                    }
                    break;
                }
            }
        }

        this.updateLines();
        this.cd.detectChanges();
    };

    onTimelineMouseUp = () => {
        if (this.draggingVideo) {
            if (
                this.dragType === 'move' &&
                this.dragVideoIdx === 0 &&
                this.projectData &&
                this.projectData.scenes
            ) {
                // Chỉ sắp xếp lại mảng scenes và packTimeline khi di chuyển video chính track 0
                this.projectData.scenes.sort((a, b) => {
                    const startA =
                        a.videos && a.videos.length > 0
                            ? a.videos[0].startTime || 0
                            : 0;
                    const startB =
                        b.videos && b.videos.length > 0
                            ? b.videos[0].startTime || 0
                            : 0;
                    return startA - startB;
                });
                this.packTimeline();
            }
            this.saveData();
        }
        this.draggingVideo = null;
        this.dragType = null;
        this.activeSnapTime = null;
        document.removeEventListener('mousemove', this.onTimelineMouseMove);
        document.removeEventListener('mouseup', this.onTimelineMouseUp);
    };
    // ----------------------------

    linkingSourceVideo: any = null;
    linkingSourceSceneIndex: number = -1;
    linkingSourceVideoIndex: number = -1;

    // --- Drag to Link logic ---
    isDraggingLink: boolean = false;
    currentMouseX: number = 0;
    currentMouseY: number = 0;

    onDragLinkStart(
        e: MouseEvent,
        video: any,
        sceneIdx: number,
        vIdx: number,
    ) {}
    onDragLinkMove = (e: MouseEvent) => {};
    onDragLinkEnd = (e: MouseEvent) => {};
    cancelLinking() {}

    private getGeminiKey(): string | null {
        const settings = getSettings();
        let secretKey;
        try {
            secretKey = settings.secretKey
                ? settings.secretKey.split(';')
                : undefined;
        } catch {}

        const keys = secretKey
            .map((k: string) => k.trim())
            .filter((k: string) => k);
        if (keys.length === 0) return null;

        return keys[Math.floor(Math.random() * keys.length)];
    }

    private getBase64FromImageUrl(url: string): Promise<string> {
        return new Promise(async (resolve, reject) => {
            if (!url) {
                reject('Empty URL');
                return;
            }

            // 1. Nếu đã là Data URI base64
            if (
                url.startsWith('data:image/') ||
                url.startsWith('data:video/')
            ) {
                const parts = url.split(',');
                if (parts.length > 1) {
                    resolve(parts[1]);
                    return;
                }
            }

            // 2. Thử đọc file trực tiếp qua Electron Bridge (Ưu tiên số 1 cho Desktop App)
            const electron = (window as any).electron;
            if (electron) {
                try {
                    let pathCandidate = url
                        .replace(/^file:\/\//i, '')
                        .replace(/^unsafe:/i, '');
                    if (pathCandidate.startsWith('media://SMART_FIND/')) {
                        const urlObj = new URL(pathCandidate);
                        pathCandidate =
                            urlObj.searchParams.get('path') || pathCandidate;
                    }
                    if (electron.readFileBase64) {
                        const fileRes =
                            await electron.readFileBase64(pathCandidate);
                        if (fileRes && fileRes.success && fileRes.base64) {
                            resolve(fileRes.base64);
                            return;
                        }
                    } else if (electron.invoke) {
                        const fileRes = await electron.invoke(
                            'read-file-base64',
                            { filePath: pathCandidate },
                        );
                        if (fileRes && fileRes.success && fileRes.base64) {
                            resolve(fileRes.base64);
                            return;
                        }
                    }
                } catch (electronErr) {
                    console.warn(
                        '[getBase64FromImageUrl] Thử đọc qua Electron IPC thất bại, thử các cách tiếp theo...',
                        electronErr,
                    );
                }
            }

            let finalUrl = url;

            // Xử lý các đường dẫn asset nội bộ (src/assets/... hoặc assets/...)
            if (finalUrl.includes('assets/')) {
                const assetIdx = finalUrl.indexOf('assets/');
                finalUrl = finalUrl.substring(assetIdx); // lấy từ assets/...
            } else if (
                !finalUrl.startsWith('http') &&
                !finalUrl.startsWith('data:') &&
                !finalUrl.startsWith('blob:') &&
                !finalUrl.startsWith('media://')
            ) {
                finalUrl = finalUrl.replace(/^unsafe:/, '');
                let originalPath = finalUrl.split('?')[0];
                originalPath = originalPath.replace(/^file:\/\//i, '');
                if (
                    !/^[a-zA-Z]:/.test(originalPath) &&
                    !originalPath.startsWith('/')
                ) {
                    originalPath = '/' + originalPath;
                }
                const mediaDir = '';
                finalUrl = `media://SMART_FIND/?path=${encodeURIComponent(originalPath)}&dir=${encodeURIComponent(mediaDir)}&uuid=default`;
            }

            try {
                if (
                    finalUrl.startsWith('media://') ||
                    finalUrl.startsWith('blob:') ||
                    finalUrl.startsWith('data:video/') ||
                    finalUrl.startsWith('assets/') ||
                    finalUrl.startsWith('http')
                ) {
                    const res = await fetch(finalUrl);
                    if (res.ok) {
                        const blob = await res.blob();
                        const reader = new FileReader();
                        reader.onloadend = () => {
                            const result = reader.result as string;
                            resolve(result.split(',')[1]);
                        };
                        reader.onerror = reject;
                        reader.readAsDataURL(blob);
                        return;
                    }
                }
            } catch (e) {
                console.warn(
                    'Fetch fallback failed, trying Image element...',
                    e,
                );
            }

            const img = new Image();
            img.crossOrigin = 'Anonymous';
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let targetW = img.width;
                let targetH = img.height;

                if (targetW < 512 || targetH < 512) {
                    const scale = Math.max(512 / targetW, 512 / targetH);
                    targetW = Math.round(targetW * scale);
                    targetH = Math.round(targetH * scale);
                }

                if (targetW > 1536 || targetH > 1536) {
                    const scale = Math.min(1536 / targetW, 1536 / targetH);
                    targetW = Math.round(targetW * scale);
                    targetH = Math.round(targetH * scale);
                }

                // Kiểm tra tỷ lệ khung hình (Kling giới hạn 1:2.5 đến 2.5:1)
                // Ta sẽ pad (thêm viền) nếu tỷ lệ vượt quá 1:2 hoặc 2:1 để an toàn
                let finalW = targetW;
                let finalH = targetH;
                const ratio = targetW / targetH;

                if (ratio > 2) {
                    // Quá rộng -> thêm viền trên dưới
                    finalH = Math.round(targetW / 2);
                } else if (ratio < 0.5) {
                    // Quá cao -> thêm viền 2 bên
                    finalW = Math.round(targetH / 2);
                }

                canvas.width = finalW;
                canvas.height = finalH;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    // Lót nền trắng để tránh bị đen do ảnh PNG trong suốt chuyển sang JPEG
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, finalW, finalH);

                    // Vẽ ảnh vào giữa canvas
                    const offsetX = (finalW - targetW) / 2;
                    const offsetY = (finalH - targetH) / 2;
                    ctx.drawImage(img, offsetX, offsetY, targetW, targetH);
                }

                const dataURL = canvas.toDataURL('image/jpeg', 0.85);
                resolve(
                    dataURL.replace(/^data:image\/(png|jpg|jpeg);base64,/, ''),
                );
            };
            img.onerror = (error) => reject(error);
            img.src = finalUrl;
        });
    }

    async autoGenerateStoryboard(video: any, sceneIdx: number, vIdx: number) {
        if (!video.prompt) return;

        const electron = (window as any).electron;

        const apiKey = this.getGeminiKey();
        if (!apiKey) return;

        video.isGeneratingImage = true;
        this.cd.detectChanges();

        try {
            this.toastr.info(
                `Đang tự động vẽ Storyboard cho Scene ${sceneIdx + 1} - Phần ${vIdx + 1}...`,
                'Hệ thống',
            );

            let promptText = video.imagePrompt || video.prompt || '';
            promptText = promptText
                .replace(/\[Character '[^']+': [^\]]+\]/g, '')
                .trim();

            const master = this.projectData?.masterPrompt
                ? this.projectData.masterPrompt.trim()
                : '';
            if (master) {
                promptText = master + '\n\n' + promptText;
            }
            const noSplitScreenConstraint =
                '\n\n[MANDATORY: Generate exactly ONE single, unified frame. Do NOT generate multiple panels, split screens, storyboards, comic strips, collages, or grids. This must be a single cohesive image.]';

            let requestParts: any[] = [
                { text: promptText + noSplitScreenConstraint },
            ];

            // Gắn thêm ảnh tham khảo do người dùng tải lên (nếu có từ nút Tải ảnh mẫu)
            if (video.aiReferenceImageLocalUrl) {
                try {
                    const base64Data = await this.getBase64FromImageUrl(
                        video.aiReferenceImageLocalUrl,
                    );
                    requestParts.push({
                        inlineData: {
                            data: base64Data,
                            mimeType: 'image/png',
                        },
                    });
                    video.aiReferenceImageLocalUrl = null; // consume it
                } catch (e) {
                    console.error('Không thể đọc ảnh reference upload', e);
                }
            }

            // Gắn thêm ảnh reference của nhân vật được tick nếu có
            // Tìm các nhân vật có tên xuất hiện trong prompt
            if (this.projectData?.characters) {
                for (const char of this.projectData.characters) {
                    const charName = char.name || char.role;
                    if (
                        charName &&
                        video.prompt.includes(`[Character '${charName}'`)
                    ) {
                        const imgUrl =
                            char.avatarUrl ||
                            (char.avatarUrls && char.avatarUrls.length > 0
                                ? char.avatarUrls[0]
                                : null);
                        if (imgUrl) {
                            try {
                                const base64Data =
                                    await this.getBase64FromImageUrl(imgUrl);
                                requestParts.push({
                                    inlineData: {
                                        data: base64Data,
                                        mimeType: 'image/png',
                                    },
                                });
                            } catch (e) {
                                console.error(
                                    'Không thể đọc ảnh reference cho',
                                    char.name,
                                    e,
                                );
                            }
                        }
                    }
                }
            }

            const response = await this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: requestParts }],
                config: {
                    aspectRatio: this.projectData?.aspectRatio || '16:9',
                    responseModalities: ['IMAGE'],
                } as any,
            });

            let base64Data = null;
            if (response.candidates && response.candidates.length > 0) {
                for (const part of response.candidates[0].content.parts) {
                    if (part.inlineData) {
                        base64Data = part.inlineData.data;
                        break;
                    }
                }
            }

            if (base64Data) {
                const fileName = `scene_auto_${Date.now()}_${sceneIdx}_${vIdx}.png`;
                let finalPath = '';
                if (electron && electron.saveBase64) {
                    const result = await electron.saveBase64({
                        base64: base64Data,
                        fileName: fileName,
                        customDir: `tts/${this.data?.username || 'anonymous'}/${this.data?.uuid || 'default'}`,
                    });

                    if (result && result.success) {
                        finalPath = `file://${result.path.replace(/\\/g, '/')}`;
                    }
                } else {
                    // Fallback iPad / Web: upload CDN hoặc gán Data URL
                    try {
                        const cdnUrl = await this._genaiService.uploadBase64ToCdn(base64Data, fileName, 'scenes');
                        if (cdnUrl) {
                            finalPath = cdnUrl;
                        } else {
                            finalPath = `data:image/png;base64,${base64Data}`;
                        }
                    } catch (e) {
                        finalPath = `data:image/png;base64,${base64Data}`;
                    }
                }

                if (finalPath) {
                    video.imageUrl = finalPath;
                    this.saveData();
                    this.cd.detectChanges();
                    this.toastr.success(
                        `Đã tự động tạo ảnh Storyboard cho Scene ${sceneIdx + 1} - Phần ${vIdx + 1}!`,
                    );
                }
            }
        } catch (error) {
            console.error('Lỗi tự động tạo Storyboard:', error);
        } finally {
            video.isGeneratingImage = false;
            this.cd.detectChanges();
        }
    }

    triggerUploadVideo(video: any) {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'video/*';
        input.onchange = (e: any) => this.onUploadVideoFromPC(e, video);
        input.click();
    }

    async onUploadVideoFromPC(event: any, video: any) {
        const file = event.target.files[0];
        if (file) {
            const electron = (window as any).electron;
            if (!electron || !electron.getPathForFile) {
                this.toastr.error(
                    'Tính năng này yêu cầu môi trường Desktop (Electron) để thao tác.',
                );
                return;
            }
            try {
                let originalPath = '';
                if (electron && electron.getPathForFile) {
                    try { originalPath = electron.getPathForFile(file) || ''; } catch (err) {}
                }
                if (!originalPath && (file as any).path) {
                    originalPath = (file as any).path;
                }

                const uuid = this.projectData?.uuid || this.data?.uuid;
                const customDir = uuid ? `tts/admin/${uuid}` : undefined;
                let finalPath = '';

                if (originalPath && electron && electron.selectLocalFile) {
                    const localFilePath = await electron.selectLocalFile(
                        originalPath,
                        customDir,
                    );
                    finalPath = localFilePath.startsWith('file://')
                        ? localFilePath
                        : `file://${localFilePath.replace(/\\/g, '/')}`;
                } else if (originalPath) {
                    finalPath = `file://${originalPath.replace(/\\/g, '/')}`;
                } else {
                    finalPath = URL.createObjectURL(file);
                }

                video.videoUrl = finalPath;
                video.imageUrl = null;

                const videoObj = document.createElement('video');
                videoObj.src = this.getRawMediaUrl(video.videoUrl) as string;
                videoObj.addEventListener('loadedmetadata', () => {
                    if (videoObj.duration && !isNaN(videoObj.duration)) {
                        video.duration = parseFloat(
                            videoObj.duration.toFixed(1),
                        );
                        video.maxDuration = video.duration;
                        this.saveData();
                        this.cd.detectChanges();
                    }
                });

                this.saveData();
                this.toastr.success('Đã tải lên video thành công!');
                this.cd.detectChanges();
            } catch (error: any) {
                console.error('Error uploading video:', error);
                this.toastr.error('Lỗi khi tải video: ' + error.message);
            }
        }
    }

    async autoGenerateVideo(
        scene: any,
        video: any,
        sceneIdx: number,
        vIdx: number,
        isMagic: boolean = false,
    ) {
        if (!video.prompt) {
            this.toastr.warning(
                'Vui lòng nhập prompt phân cảnh trước khi tạo video!',
            );
            return;
        }

        if (isMagic && video.duration > 10) {
            video.duration = 10;
        }

        const electron = (window as any).electron;
        if (!electron || !electron.saveBase64) {
            this.toastr.error('Lỗi cấu hình. Yêu cầu App Desktop (Electron).');
            return;
        }

        video.isGeneratingVideo = true;
        this.cd.detectChanges();

        try {
            this.toastr.info(
                `Đang tự động tạo Video cho Scene ${sceneIdx + 1} - Phần ${vIdx + 1}...`,
                'Hệ thống',
                { timeOut: 5000 },
            );
            let base64 = '';

            const isProxy = this._genaiService.isUModelverseEnabled();

            let referenceImages: any[] = [];
            // Gắn thêm ảnh tham chiếu Frame / Storyboard làm reference
            const refImg = video.aiReferenceImageLocalUrl || video.imageUrl;
            if (refImg) {
                try {
                    const base64Data = await this.getBase64FromImageUrl(refImg);
                    referenceImages.push({
                        image: {
                            imageBytes: base64Data,
                            mimeType: 'image/jpeg',
                        },
                        referenceType: 'START_FRAME',
                    });
                } catch (e) {
                    console.error(
                        'Không thể đọc ảnh Storyboard/Frame làm reference cho video:',
                        e,
                    );
                }
            }

            // [NEW] Gắn thêm ảnh cuối từ video liên kết (nếu có)
            if (video.linkedTo) {
                const targetScene =
                    this.projectData?.scenes?.[video.linkedTo.sceneIndex];
                const targetVideo =
                    targetScene?.videos?.[video.linkedTo.videoIndex];
                if (targetVideo && targetVideo.imageUrl) {
                    try {
                        const base64DataEnd = await this.getBase64FromImageUrl(
                            targetVideo.imageUrl,
                        );
                        referenceImages.push({
                            image: {
                                imageBytes: base64DataEnd,
                                mimeType: 'image/jpeg',
                            },
                            referenceType: 'END_FRAME',
                        });
                    } catch (e) {
                        console.error(
                            'Không thể đọc ảnh đích làm reference cho video:',
                            e,
                        );
                    }
                }
            }

            // Gắn thêm ảnh Khung xương/Bố cục (ControlNet / Pose reference)
            let controlImg =
                video.controlImageUrl ||
                this.projectData?.masterControlImageUrl;
            if (controlImg) {
                try {
                    const base64DataControl =
                        await this.getBase64FromImageUrl(controlImg);
                    referenceImages.push({
                        image: {
                            imageBytes: base64DataControl,
                            mimeType: 'image/jpeg',
                        },
                        referenceType: 'CONTROL_IMAGE',
                    });
                } catch (e) {
                    console.error(
                        'Không thể đọc ảnh Khung xương/Bố cục làm reference cho video:',
                        e,
                    );
                }
            }

            // Gắn thêm video hiện tại làm tham chiếu chuyển động (Motion Control)
            if (isMagic && video.videoUrl) {
                try {
                    let finalVideoUrl = video.videoUrl;

                    // Kling v3 Motion Control chỉ hỗ trợ tối đa 10s, cắt nếu vượt quá
                    const originalDuration =
                        parseFloat(video.maxDuration) || 999;
                    let targetDuration = parseFloat(video.duration);
                    if (isNaN(targetDuration) || targetDuration > 10)
                        targetDuration = 10;

                    let needsTrim = false;
                    if (
                        (video.trimStart && video.trimStart > 0) ||
                        originalDuration > 10
                    ) {
                        needsTrim = true;
                    } else if (originalDuration > targetDuration + 0.1) {
                        needsTrim = true;
                    }

                    if (needsTrim) {
                        const electron = (window as any).electron;
                        if (electron && electron.invoke) {
                            try {
                                this.toastr.info(
                                    `Đang tự động cắt video tham chiếu xuống ${targetDuration}s...`,
                                );
                                const trimRes = await electron.invoke(
                                    'trim-video',
                                    {
                                        videoUrl: video.videoUrl,
                                        trimStart: video.trimStart || 0,
                                        duration: targetDuration,
                                    },
                                );
                                if (trimRes && trimRes.success) {
                                    finalVideoUrl = trimRes.path.replace(
                                        /\\/g,
                                        '/',
                                    );
                                } else {
                                    console.warn(
                                        'Lỗi cắt video:',
                                        trimRes?.error,
                                    );
                                    this.toastr.error(
                                        'Lỗi khi cắt video: ' + trimRes?.error,
                                    );
                                    throw new Error(
                                        'Không thể cắt video tham chiếu xuống dưới 10s.',
                                    );
                                }
                            } catch (e) {
                                console.error('Lỗi gọi cắt video:', e);
                                this.toastr.error(
                                    'Ứng dụng Electron không phản hồi khi gọi lệnh cắt video.',
                                );
                                throw new Error(
                                    'Không thể gọi lệnh cắt video qua Electron.',
                                );
                            }
                        }
                    }

                    // Luôn luôn upload lên CDN nếu file là local
                    if (!finalVideoUrl.startsWith('http')) {
                        try {
                            this.toastr.info(
                                `Đang tải video lên hệ thống CDN...`,
                            );
                            const base64Video =
                                await this.getBase64FromImageUrl(finalVideoUrl);
                            const cdnUrl =
                                await this._genaiService.uploadBase64ToCdn(
                                    `data:video/mp4;base64,${base64Video}`,
                                    `reference_video_${Date.now()}.mp4`,
                                );
                            if (cdnUrl) {
                                video.videoUrl = cdnUrl; // Cập nhật lại UI luôn
                                finalVideoUrl = cdnUrl;
                            }
                        } catch (uploadErr) {
                            console.error('Lỗi upload video:', uploadErr);
                            this.toastr.warning(
                                'Không thể upload video, sẽ dùng file local.',
                            );
                        }
                    }

                    // Nếu là URL local hoặc có file, ta có thể phải tải về để lấy base64.
                    // Tạm thời nếu là URL http thì có thể truyền trực tiếp hoặc phải getBase64.
                    if (finalVideoUrl.startsWith('http')) {
                        referenceImages.push({
                            image: {
                                imageBytes: finalVideoUrl,
                                mimeType: 'video/mp4',
                            },
                            referenceType: 'REFERENCE_VIDEO',
                        });
                    } else {
                        const base64Video =
                            await this.getBase64FromImageUrl(finalVideoUrl);
                        referenceImages.push({
                            image: {
                                imageBytes: base64Video,
                                mimeType: 'video/mp4',
                            },
                            referenceType: 'REFERENCE_VIDEO',
                        });
                    }
                } catch (e) {
                    console.error(
                        'Không thể đọc video hiện tại làm reference cho Kling:',
                        e,
                    );
                    this.toastr.warning(
                        'Lỗi khi nạp video tham chiếu. Sẽ tiếp tục không có video.',
                    );
                }
            }

            // Gắn ảnh avatar nhân vật để giữ nhất quán nhân vật giữa các video
            let hasCharacterRef = false;
            if (this.projectData?.characters) {
                for (const char of this.projectData.characters) {
                    const charName = char.name || char.role;
                    if (
                        charName &&
                        video.prompt.includes(`[Character '${charName}'`)
                    ) {
                        const imgUrl =
                            char.avatarUrl ||
                            (char.avatarUrls && char.avatarUrls.length > 0
                                ? char.avatarUrls[0]
                                : null);
                        if (imgUrl) {
                            try {
                                const base64Data =
                                    await this.getBase64FromImageUrl(imgUrl);
                                referenceImages.push({
                                    image: {
                                        imageBytes: base64Data,
                                        mimeType: 'image/jpeg',
                                    },
                                    referenceType: 'CHARACTER_REFERENCE',
                                    characterName: charName,
                                });
                                hasCharacterRef = true;
                            } catch (e) {
                                console.error(
                                    'Không thể đọc ảnh reference cho video:',
                                    char.name,
                                    e,
                                );
                            }
                        }
                    }
                }
            }

            let promptText = video.prompt || '';
            const master = this.projectData?.masterPrompt
                ? this.projectData.masterPrompt.trim()
                : '';
            let basePrompt = master ? `${master}\n\n${promptText}` : promptText;

            let mandatoryTags = '';
            if (video.duration) {
                mandatoryTags += `\n[MANDATORY: Generate video with exact duration of ${video.duration} seconds]`;
            }

            if (referenceImages && referenceImages.length > 0) {
                mandatoryTags += `\n[MANDATORY: Strictly follow layout, skeleton & character references 100%. No hallucinations or extra details.]`;
                const hasControlImage = referenceImages.some(
                    (img) => img.referenceType === 'CONTROL_IMAGE',
                );
                if (hasControlImage) {
                    mandatoryTags += `\n[CRITICAL INSTRUCTION: The attached reference image is a SKETCH/StoryBoard layout. DO NOT render the video in a sketch, drawing, or wireframe style. Use the image ONLY for pose, composition, and framing. The final video MUST be highly photorealistic and cinematic according to the prompt.]`;
                }
            }

            let finalPrompt = basePrompt + mandatoryTags;
            let byteLength = new TextEncoder().encode(finalPrompt).length;

            if (byteLength > 2500 && isProxy) {
                this.toastr.warning(
                    `Đoạn video có tổng độ dài prompt (${byteLength} bytes) vượt quá 2500 của hệ thống. Đã bỏ qua đoạn này.`,
                );
                return;
            }
            const effectiveAspectRatio =
                video.aspectRatio ||
                (this.selectedFrame && this.selectedFrame.id !== 'none'
                    ? this.selectedFrame.aspectRatio
                    : null) ||
                this.projectData?.aspectRatio ||
                '16:9';
            const effectiveResolution =
                video.resolution ||
                this.projectData?.resolution ||
                '720p';
            if (isProxy || isMagic) {
                let modelName = isMagic
                    ? 'kling-v3-motion-control'
                    : this._genaiService.umodelverseVideoModel || undefined;
                const timelineVideoMeta: {
                    url?: string | null;
                    duration?: number;
                    avatarDialogueText?: string;
                } = {};
                let avatarOwnerScene: any = null;
                if (!isMagic && video?.aiAvatarMode) {
                    avatarOwnerScene = this.projectData?.scenes?.find(
                        (s: any) =>
                            Array.isArray(s?.videos) &&
                            s.videos.includes(video),
                    );
                    const avatarAudios: string[] = [];
                    if (video.avatarAudioUrl) {
                        avatarAudios.push(video.avatarAudioUrl);
                    } else if (avatarOwnerScene?.subtitles?.length) {
                        for (const sub of avatarOwnerScene.subtitles) {
                            if (sub?.audioUrl) {
                                avatarAudios.push(sub.audioUrl);
                            }
                        }
                    }
                    if (avatarOwnerScene?.subtitles?.length) {
                        timelineVideoMeta.avatarDialogueText =
                            avatarOwnerScene.subtitles
                                .map((sub: any) => String(sub?.text || '').trim())
                                .filter(Boolean)
                                .join(' ');
                    } else if (avatarOwnerScene?.script) {
                        timelineVideoMeta.avatarDialogueText = String(
                            avatarOwnerScene.script,
                        ).trim();
                    }
                    for (const aUrl of avatarAudios) {
                        referenceImages.push({
                            referenceType: 'REFERENCE_AUDIO',
                            audioUrl: aUrl,
                        });
                    }
                    if (
                        avatarAudios.length > 0 &&
                        !String(modelName || '').toLowerCase().includes('seedance-2') &&
                        !String(modelName || '').toLowerCase().includes('magi-2') &&
                        !String(modelName || '').toLowerCase().includes('magi2')
                    ) {
                        modelName = 'doubao-seedance-2-5-260628-global';
                    }
                }
                base64 = await this._genaiService.generateVideoUModelverse(
                    finalPrompt,
                    effectiveAspectRatio,
                    referenceImages,
                    video.duration,
                    undefined,
                    modelName,
                    effectiveResolution,
                    timelineVideoMeta,
                );
                if (
                    timelineVideoMeta.duration &&
                    timelineVideoMeta.duration > 0
                ) {
                    video.duration = parseFloat(
                        timelineVideoMeta.duration.toFixed(2),
                    );
                    if (avatarOwnerScene) {
                        avatarOwnerScene.forcedDuration = video.duration;
                    }
                }
            } else {
                const apiKey = this.getGeminiKey();
                if (!apiKey) {
                    this.toastr.error(
                        'Thiếu API Key cho AI (Gemini). Vui lòng cấu hình trong Cài đặt.',
                    );
                    return;
                }

                const ai =
                    this._genaiService.googleAi ||
                    new GoogleGenAI({ apiKey: apiKey });
                let operation: any;
                const videoConfig: any = {};
                if (this.projectData?.aspectRatio) {
                    videoConfig.aspectRatio = this.projectData.aspectRatio;
                }
                if (referenceImages.length > 0) {
                    // Không cắt giảm danh sách: mỗi nhân vật trong prompt cần được gửi kèm ảnh tham chiếu riêng
                    videoConfig.referenceImages = referenceImages;
                }

                operation = await ai.models.generateVideos({
                    model: 'veo-3.1-generate-preview',
                    prompt: finalPrompt,
                    config: videoConfig,
                });

                let pollCount = 0;
                const MAX_POLLS = 60;

                while (!operation.done) {
                    if (pollCount >= MAX_POLLS)
                        throw new Error(
                            'Quá thời gian chờ tạo video (10 phút).',
                        );
                    await new Promise((resolve) => setTimeout(resolve, 10000));
                    operation = await ai.operations.getVideosOperation({
                        operation: operation,
                    });
                    pollCount++;
                }

                if (
                    !operation.response ||
                    !operation.response.generatedVideos ||
                    operation.response.generatedVideos.length === 0
                ) {
                    throw new Error('Không nhận được video từ AI.');
                }

                const videoUri =
                    operation.response.generatedVideos[0].video.uri;
                if (!videoUri) throw new Error('Không tìm thấy URI tải video.');

                this.toastr.info('Đang tải video về máy...', 'Hệ thống');
                const res = await fetch(videoUri, {
                    headers: { 'x-goog-api-key': apiKey },
                });
                if (!res.ok)
                    throw new Error('Không thể tải file video từ Google.');

                const buffer = await res.arrayBuffer();
                const bytes = new Uint8Array(buffer);
                const len = bytes.byteLength;
                const chunkSize = 8192;
                for (let i = 0; i < len; i += chunkSize) {
                    base64 += String.fromCharCode.apply(
                        null,
                        Array.from(bytes.subarray(i, i + chunkSize)),
                    );
                }
                base64 = btoa(base64);
            }

            const fileName = `scene_video_${Date.now()}_${sceneIdx}_${vIdx}.mp4`;
            const result = await electron.saveBase64({
                base64: base64,
                fileName: fileName,
                customDir: `tts/${this.data?.username || 'anonymous'}/${this.data?.uuid || 'default'}`,
            });

            if (result && result.success) {
                const finalPath = `file://${result.path.replace(/\\/g, '/')}`;
                video.videoUrl = finalPath;
                this.saveData();
                this.cd.detectChanges();
                this.toastr.success(
                    `Đã tự động tạo Video cho Scene ${sceneIdx + 1} - Phần ${vIdx + 1}!`,
                );
            } else {
                throw new Error(result.error || 'Lỗi lưu file video.');
            }
        } catch (error: any) {
            console.error('Lỗi tự động tạo Video:', error);
            const errorMsg = this.formatGeminiError(error);
            this.toastr.error('Lỗi tạo video AI: ' + errorMsg);
        } finally {
            video.isGeneratingVideo = false;
            this.cd.detectChanges();
        }
    }

    private formatGeminiError(error: any): string {
        let msg = error.message || error.toString() || 'Lỗi không xác định';

        try {
            const match = msg.match(/\{"error":[\s\S]*?\}/);
            if (match) {
                const parsed = JSON.parse(match[0]);
                if (parsed.error && parsed.error.message) {
                    msg = parsed.error.message;
                }
            }
        } catch {}

        if (
            msg.includes('trace_id') ||
            msg.toLowerCase().includes('model') ||
            msg.toLowerCase().includes('umodelverse') ||
            msg.toLowerCase().includes('support')
        ) {
            return msg;
        }

        if (
            msg.includes('429') ||
            msg.toLowerCase().includes('quota') ||
            msg.includes('RESOURCE_EXHAUSTED')
        ) {
            return 'Tài khoản API Key đã hết hạn mức (Quota Exceeded) hoặc bị giới hạn tốc độ. Vui lòng thiết lập thẻ thanh toán trên Google AI Studio hoặc thử lại sau.';
        }
        if (msg.includes('400') || msg.includes('INVALID_ARGUMENT')) {
            return 'Lỗi cấu hình (400): Prompt không hợp lệ hoặc chứa nội dung bị cấm.';
        }
        if (msg.includes('500') || msg.includes('INTERNAL')) {
            return 'Lỗi máy chủ Google (500). Hệ thống AI đang gặp sự cố, vui lòng thử lại sau.';
        }
        if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
            return 'Lỗi mạng, không thể kết nối tới Google AI.';
        }

        return msg;
    }

    completeLinking(
        targetVideo: any,
        targetSceneIdx: number,
        targetVIdx: number,
    ) {}
    removeLink(video: any) {}
    scrollToLinkedVideo(linkedTo: any) {}
    hasIncomingLink(sceneIdx: number, vIdx: number): boolean {
        return false;
    }

    @HostListener('document:keydown', ['$event'])
    onKeydownHandler(event: KeyboardEvent) {
        const target = event.target as HTMLElement;
        const isEditingInput =
            target &&
            (target.tagName === 'INPUT' ||
                target.tagName === 'TEXTAREA' ||
                target.isContentEditable);

        if (event.key === 'Escape') {
            if (this.linkingSourceVideo) {
                this.cancelLinking();
                this.toastr.info('Đã hủy tạo liên kết.');
            }
        } else if (
            (event.ctrlKey || event.metaKey) &&
            (event.key === 'a' || event.key === 'A')
        ) {
            if (isEditingInput) return;
            event.preventDefault();
            this.selectAllItems();
        } else if (
            (event.ctrlKey || event.metaKey) &&
            (event.key === 's' || event.key === 'S')
        ) {
            event.preventDefault();
            this.userManualSave();
        } else if (
            (event.ctrlKey || event.metaKey) &&
            (event.key === 'b' || event.key === 'B' || event.code === 'KeyB')
        ) {
            if (isEditingInput) return;
            event.preventDefault();
            this.splitVideoAtPlayhead();
        } else if (event.code === 'Space') {
            if (isEditingInput) return;
            event.preventDefault();
            this.toggleTimelinePlay();
        } else if (event.key === 'Delete' || event.key === 'Backspace') {
            if (isEditingInput) return;
            event.preventDefault();
            this.deleteSelectedItems();
        } else if (
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            !isEditingInput
        ) {
            if (event.key === 'c' || event.key === 'C') {
                event.preventDefault();
                this.splitVideoAtPlayhead();
            } else if (event.key === 'ArrowLeft') {
                event.preventDefault();
                const step = event.shiftKey ? 1.0 : 0.2;
                this.seekTimelineTo(
                    Math.max(0, this.currentTimelineTime - step),
                );
            } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                const step = event.shiftKey ? 1.0 : 0.2;
                this.seekTimelineTo(
                    Math.min(
                        this.getMaxTimelineTime(),
                        this.currentTimelineTime + step,
                    ),
                );
            }
        }
    }

    splitVideoAtPlayhead(
        targetVideo?: any,
        targetSceneIdx?: number,
        targetVIdx?: number,
    ) {
        const time = this.currentTimelineTime;
        let vidToSplit =
            targetVideo ||
            (this.activeItem &&
            (this.activeItem.videoUrl || this.activeItem.videoId)
                ? this.activeItem
                : null);

        // Nếu chưa chọn video cụ thể, tìm video đang nằm trực tiếp dưới kim phát Playhead
        if (!vidToSplit && this.projectData?.scenes) {
            for (const scene of this.projectData.scenes) {
                if (scene.videos) {
                    for (const v of scene.videos) {
                        const start = v.startTime || 0;
                        const end = start + (v.duration || 0);
                        if (time >= start && time <= end) {
                            vidToSplit = v;
                            break;
                        }
                    }
                }
                if (vidToSplit) break;
            }
        }

        for (
            let sceneIdx = 0;
            sceneIdx < this.projectData.scenes.length;
            sceneIdx++
        ) {
            const scene = this.projectData.scenes[sceneIdx];
            if (!scene.videos) continue;

            for (let vIdx = 0; vIdx < scene.videos.length; vIdx++) {
                const video = scene.videos[vIdx];
                if (
                    vidToSplit &&
                    video !== vidToSplit &&
                    video.id !== vidToSplit.id
                )
                    continue;

                const start = video.startTime || 0;
                const duration = video.duration || 0;
                const end = start + duration;

                let splitPointInSecs = time - start;
                if (
                    splitPointInSecs <= 0.2 ||
                    splitPointInSecs >= duration - 0.2
                ) {
                    splitPointInSecs = duration / 2;
                }

                if (duration > 0.4) {
                    const firstDur = Math.max(
                        0.2,
                        Math.round(splitPointInSecs * 100) / 100,
                    );
                    const secondDur = Math.max(
                        0.2,
                        Math.round((duration - splitPointInSecs) * 100) / 100,
                    );

                    // Clone video
                    const newVideo = JSON.parse(JSON.stringify(video));

                    // Modify old
                    video.duration = firstDur;

                    // Modify new
                    newVideo.id = Date.now() + Math.random();
                    newVideo.videoId =
                        'vid_' + Math.random().toString(36).substr(2, 9);
                    newVideo.trimStart =
                        Math.round(
                            ((newVideo.trimStart || 0) + firstDur) * 100,
                        ) / 100;
                    newVideo.duration = secondDur;
                    newVideo.startTime =
                        Math.round((start + firstDur) * 100) / 100;
                    newVideo.imageUrl = null;
                    newVideo.controlImageUrl = null;

                    // Insert
                    scene.videos.splice(vIdx + 1, 0, newVideo);

                    this.normalizeData();
                    this.saveData(true);
                    this.updateTimelineTotalWidth();
                    this.updateFilteredMediaItems();
                    this.toastr.success(
                        'Đã tách đoạn video (Ctrl + B) thành công.',
                    );

                    // Focus new video
                    setTimeout(() => {
                        this.setActiveItem(newVideo);
                        this.cd.detectChanges();
                        this.updateLines();
                    });

                    return; // Done
                }
            }
        }

        this.toastr.warning('Không tìm thấy đoạn video nào phù hợp để tách.');
    }

    splitAudioItem(audio: any, sceneIdx: number, aIdx: number) {
        if (!audio) return;
        const scene = this.projectData?.scenes?.[sceneIdx];
        if (!scene || !scene.extractedAudios) return;

        const start = Number(audio.startTime) || 0;
        const duration = Number(audio.duration) || 3;
        const end = start + duration;

        let cutTime = this.currentTimelineTime;
        if (cutTime <= start + 0.3 || cutTime >= end - 0.3) {
            cutTime = start + duration / 2;
        }

        const firstDuration = Math.max(
            0.2,
            Math.round((cutTime - start) * 100) / 100,
        );
        const secondDuration = Math.max(
            0.2,
            Math.round((end - cutTime) * 100) / 100,
        );

        audio.duration = firstDuration;

        const newAudio = {
            ...audio,
            id: Date.now() + Math.random(),
            startTime: Math.round(cutTime * 100) / 100,
            duration: secondDuration,
        };

        const targetIdx =
            aIdx !== undefined && aIdx >= 0
                ? aIdx + 1
                : scene.extractedAudios.indexOf(audio) + 1;
        scene.extractedAudios.splice(targetIdx, 0, newAudio);

        this.normalizeData();
        this.saveData(true);
        this.cd.detectChanges();
        setTimeout(() => {
            this.initWaveSurfers();
            this.updateLines();
        }, 200);
        this.toastr.success('Đã tách phân đoạn âm thanh thành công!');
    }

    @HostListener('window:resize')
    onWindowResize() {
        this.updateLines();
    }

    svgLines: { path: string; color: string }[] = [];
    private lastLinesStr = '';
    private animationFrameId: any;
    isSvgReady = false;

    updateLines() {}

    @ViewChild('svgLayer') svgLayer!: ElementRef;

    // Fallback cho scroll (đã loại bỏ CdkVirtualScroll)
    get scrollContainer() {
        return {
            elementRef: {
                nativeElement: document.getElementById(
                    'timeline-scroll-container',
                ),
            },
        };
    }

    openConfigDialog() {
        const dialogRef = this.dialog.open(VideoProjectConfigDialogComponent, {
            width: '800px',
            maxWidth: '95vw',
            autoFocus: false,
            data: {
                projectData: this.projectData,
                uuid: this.data?.uuid,
                username: this.data?.username || 'anonymous',
                onSave: (newData: any) => {
                    this.projectData = newData;
                    this.saveData();
                },
            },
        });
        dialogRef.afterClosed().subscribe((result) => {
            if (result) {
                this.projectData = result;
                this.saveData();
                this.cd.detectChanges();
            }
        });
    }

    projectData: any;

    editingScenePrompt: any = null;
    editingSceneIndex: number = -1;

    @ViewChild('characterDialogTemplate') characterDialogTemplate!: any;
    editingChar: any = {};
    editingCharIndex: number = -1;
    private characterDialogRef: any = null;
    private editSceneDialogRef: any = null;

    // Pan (Kéo Timeline)
    private isMouseDown = false;
    private startX = 0;
    private scrollLeftStart = 0;

    onWheelScroll(event: WheelEvent) {
        // Có thể để trống hoặc thêm logic scroll timeline
    }

    onSceneWheel(event: WheelEvent) {
        // Đã không còn Scene Columns dọc
    }

    startDragging(e: MouseEvent) {
        if ((e.target as HTMLElement).closest('.cdk-drag-handle')) return;
        this.isMouseDown = true;
        this.startX =
            e.pageX - this.scrollContainer.elementRef.nativeElement.offsetLeft;
        this.scrollLeftStart =
            this.scrollContainer.elementRef.nativeElement.scrollLeft;
    }

    stopDragging() {
        this.isMouseDown = false;
    }

    getGlobalIndex(sceneIdx: number, subIdx: number): number {
        if (!this.projectData || !this.projectData.scenes) return 0;
        let total = 0;
        for (let i = 0; i < sceneIdx; i++) {
            total += this.projectData.scenes[i].subtitles?.length || 0;
        }
        return total + subIdx + 1;
    }

    async onAudioFileSelected(event: any, sub: any) {
        const file = event.target.files[0];
        if (!file) return;
        try {
            const electron = (window as any).electron;
            let originalPath = '';
            if (electron && electron.getPathForFile) {
                try { originalPath = electron.getPathForFile(file) || ''; } catch (err) {}
            }
            if (!originalPath && (file as any).path) {
                originalPath = (file as any).path;
            }

            if (originalPath && electron && electron.selectLocalFile) {
                const uuid = this.projectData?.uuid || this.data?.uuid;
                const customDir = uuid ? `tts/admin/${uuid}` : undefined;
                const localPath = await electron.selectLocalFile(originalPath, customDir);
                sub.audioUrl = localPath.startsWith('file://')
                    ? localPath
                    : `file://${localPath}`;
            } else if (originalPath) {
                sub.audioUrl = `file://${originalPath.replace(/\\/g, '/')}`;
            } else {
                sub.audioUrl = URL.createObjectURL(file);
            }

            const audioObj = new Audio(
                this.getRawMediaUrl(sub.audioUrl) as string,
            );
            audioObj.addEventListener('loadedmetadata', () => {
                sub.duration = audioObj.duration;
                sub.maxDuration = sub.duration;
                this.saveData();
                this.cd.detectChanges();
            });

            this.saveData();
            this.toastr.success('Đã cập nhật Audio!');
        } catch (e) {
            this.toastr.error('Lỗi: ' + e);
        }
    }

    removeAudio(sub: any) {
        if (sub.audioUrl) {
            delete sub.audioUrl;
            delete sub.duration;
            delete sub.maxDuration;

            this.saveData();
            this.toastr.info('Đã xóa liên kết âm thanh câu thoại.');
        }
    }

    // --- Logic Sửa Subtitle Inline ---
    enableEditSub(sub: any) {
        sub.isEditing = true;
        sub.tempText = sub.text;
    }

    saveEditSub(scene: any, sub: any) {
        const newText = sub.tempText ? sub.tempText.trim() : '';

        // NẾU NGƯỜI DÙNG ĐỂ TRỐNG: Xóa subtitle này khỏi scene
        if (newText === '') {
            const index = scene.subtitles.indexOf(sub);
            if (index !== -1) {
                scene.subtitles.splice(index, 1);
                this.toastr.warning(
                    'Đã xóa câu thoại do nội dung bị bỏ trống.',
                );
                this.saveData();
            }
            return;
        }

        // NẾU CÓ NỘI DUNG: Lưu bình thường
        sub.text = newText;
        sub.isEditing = false;

        if (sub.audioUrl && sub.text !== sub.tempText) {
            this.toastr.info(
                'Bạn vừa sửa lời thoại. Hãy cẩn thận vì file âm thanh cũ có thể không còn khớp nữa nhé!',
                'Lưu ý',
            );
        } else {
            this.toastr.success('Đã cập nhật câu thoại!');
        }

        this.saveData();
    }

    cancelEditSub(sub: any) {
        sub.isEditing = false;
        delete sub.tempText;
    }
    // ---------------------------------

    async generateImage(scene: any, video: any, index: number) {
        // Lấy Master Prompt từ dữ liệu tổng của Project
        const master = this.projectData?.masterPrompt
            ? this.projectData.masterPrompt.trim()
            : '';

        // Tự động nối Master Prompt vào Scene Prompt để copy
        const scenePrompt = video.prompt || scene.prompt;
        const finalPrompt = master
            ? `${master}\n\n${scenePrompt}`
            : scenePrompt;

        // Copy vào Clipboard
        this.clipboard.copy(finalPrompt);
        this.toastr.info(
            `Đã copy Master Prompt + Scene #${index + 1} vào khay nhớ tạm!`,
            'Thành công',
        );

        // 4. Lưu lại scene để nếu có ảnh download về thì tự động gán vào
        this.activeDownloadScene = video;
    }

    copyCharacterPrompt(char: any) {
        if (!char.prompt) {
            this.toastr.warning('Nhân vật này chưa có câu prompt tạo hình.');
            return;
        }

        // Nối Master Prompt vào để nhân vật cũng giữ đúng phong cách (VD: hoạt hình 3D)
        const master = this.projectData?.masterPrompt
            ? this.projectData.masterPrompt.trim()
            : '';
        const finalPrompt = master
            ? `${master}\n\n${char.prompt}`
            : char.prompt;

        this.clipboard.copy(finalPrompt);
        this.toastr.success(
            `Đã copy Master Prompt + Nhân vật: ${char.name || char.role}`,
            'Thành công',
        );
    }

    addCharacterToMasterPrompt(char: any) {
        if (!char.prompt) {
            this.toastr.warning('Nhân vật này chưa có câu prompt tạo hình.');
            return;
        }

        if (!this.projectData) this.projectData = {};
        const currentPrompt = this.projectData.masterPrompt
            ? this.projectData.masterPrompt.trim()
            : '';

        if (currentPrompt) {
            if (currentPrompt.includes(char.prompt)) {
                this.toastr.info('Nhân vật này đã có trong Master Prompt rồi.');
                return;
            }
            this.projectData.masterPrompt =
                currentPrompt +
                (currentPrompt.endsWith(',') || currentPrompt.endsWith('.')
                    ? ' '
                    : '. ') +
                char.prompt;
        } else {
            this.projectData.masterPrompt = char.prompt;
        }

        this.saveData();
        this.toastr.success(
            `Đã thêm tạo hình "${char.name || char.role}" vào Master Prompt!`,
        );
    }

    async selectVideoForFrameEdit(
        scene: any,
        video: any,
        index: number,
        vIdx: number = -1,
    ): Promise<void> {
        if (!video) {
            this.toastr.warning('Không tìm thấy thông tin video cần xử lý!');
            return;
        }

        // 1. Cập nhật tỷ lệ khung hình và ảnh nền frame vào video tham chiếu
        if (this.selectedFrame && this.selectedFrame.id !== 'none') {
            if (this.selectedFrame.aspectRatio) {
                video.aspectRatio = this.selectedFrame.aspectRatio;
            }
            if (!this.selectedFrame.bgDataUrl) {
                await this.loadFrameAssets();
            }
            const bgImage =
                this.selectedFrame.bgDataUrl || this.selectedFrame.bgPath;
            if (bgImage) {
                video.aiReferenceImageLocalUrl = bgImage;
            }
        }

        // 2. Kích hoạt video sang cột Inspector bên phải
        this.selectedContextData = {
            scene,
            video,
            sceneIdx: index,
            vIdx,
            type: 'video',
        };
        this.setActiveItem(video);

        // Lưu trạng thái dữ liệu
        this.saveData();
        this.cd.detectChanges();

        this.toastr.success(
            'Đã chọn video và gắn ảnh nền Frame! Bạn có thể chỉnh sửa prompt và bấm Tạo Video AI bên phải.',
        );
    }

    async replaceFrameBackgroundWithVideo(
        scene: any,
        video: any,
        index: number,
        vIdx: number = -1,
    ): Promise<void> {
        if (!this.selectedFrame || this.selectedFrame.id === 'none') {
            this.toastr.warning(
                'Vui lòng chọn một Frame trước khi thay nền bằng video!',
            );
            return;
        }

        const electronApi = (window as any).electron;
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'video/mp4,video/webm,video/quicktime,video/*';
        input.onchange = async (e: any) => {
            const file = e.target.files?.[0];
            if (!file) return;

            try {
                this.toastr.info(
                    'Đang nạp video làm nền cho khung...',
                    'Hệ thống',
                );
                let finalVideoPath = '';

                if (
                    electronApi &&
                    electronApi.getPathForFile &&
                    electronApi.selectLocalFile
                ) {
                    const originalPath = electronApi.getPathForFile(file);
                    if (originalPath) {
                        const uuid = this.projectData?.uuid || this.data?.uuid;
                        const customDir = uuid
                            ? `tts/admin/${uuid}`
                            : undefined;
                        const localFilePath = await electronApi.selectLocalFile(
                            originalPath,
                            customDir,
                        );
                        finalVideoPath = localFilePath.startsWith('file://')
                            ? localFilePath
                            : `file://${localFilePath.replace(/\\/g, '/')}`;
                    }
                }

                if (!finalVideoPath) {
                    finalVideoPath = URL.createObjectURL(file);
                }

                this.selectedFrame.bgVideoUrl = finalVideoPath;
                this.saveData();
                this.cd.detectChanges();
                this.toastr.success(
                    'Đã thay thế ảnh nền khung bằng video thành công!',
                    'Thành công',
                );
            } catch (err) {
                console.error(
                    '[replaceFrameBackgroundWithVideo] Lỗi nạp video nền:',
                    err,
                );
                this.toastr.error(
                    'Không thể thay video nền khung: ' + (err as any)?.message,
                );
            }
        };
        input.click();
    }

    async addOverlayMediaFromContextMenu(
        scene: any,
        video: any,
        sceneIdx: number,
        vIdx: number = -1,
    ): Promise<void> {
        const electronApi = (window as any).electron;
        if (!electronApi || !electronApi.getPathForFile) {
            this.toastr.error(
                'Lỗi cấu hình. Tính năng này chỉ dùng trên App Desktop.',
            );
            return;
        }
        if (!scene) {
            this.toastr.warning('Không tìm thấy Scene chứa video này!');
            return;
        }

        const input = document.createElement('input');
        input.type = 'file';
        input.accept =
            'image/*,video/mp4,video/webm,video/quicktime,video/*';
        input.onchange = async (e: any) => {
            const file = e.target.files?.[0];
            if (!file) return;

            try {
                const isImage = file.type && file.type.startsWith('image/');
                const isVideo = file.type && file.type.startsWith('video/');
                if (!isImage && !isVideo) {
                    this.toastr.error('Chỉ hỗ trợ file ảnh hoặc video!');
                    return;
                }

                this.toastr.info('Đang nạp lớp chồng mới...', 'Hệ thống');

                let originalPath = '';
                if (electronApi.getPathForFile) {
                    try {
                        originalPath = electronApi.getPathForFile(file) || '';
                    } catch (err) {}
                }
                if (!originalPath && (file as any).path) {
                    originalPath = (file as any).path;
                }

                const uuid = this.projectData?.uuid || this.data?.uuid;
                const customDir = uuid ? `tts/admin/${uuid}` : undefined;
                let finalPath = '';
                if (originalPath && electronApi.selectLocalFile) {
                    const localFilePath = await electronApi.selectLocalFile(
                        originalPath,
                        customDir,
                    );
                    finalPath = localFilePath.startsWith('file://')
                        ? localFilePath
                        : `file://${localFilePath.replace(/\\/g, '/')}`;
                } else if (originalPath) {
                    finalPath = `file://${originalPath.replace(/\\/g, '/')}`;
                } else {
                    finalPath = URL.createObjectURL(file);
                }
                this.unmarkDeletedKey(finalPath);
                if (originalPath) this.unmarkDeletedKey(originalPath);

                // Lớp chồng bắt đầu tại thời điểm video đang thao tác
                const baseStart = Number(video?.startTime) || 0;
                const baseDuration = Number(video?.duration) || 5;

                if (isImage) {
                    // Ảnh -> Track Images (lớp đè lên trên cùng, pipeline có sẵn)
                    if (!scene.images) scene.images = [];
                    const newImage: any = {
                        id: `img_${Date.now()}`,
                        imageUrl: finalPath,
                        title:
                            file.name ||
                            'Lớp chồng ' + (scene.images.length + 1),
                        startTime: baseStart,
                        duration: baseDuration,
                        type: 'image',
                    };
                    scene.images.push(newImage);
                    this.setActiveItem(newImage);
                } else {
                    // Video -> Track 2+ (overlay video trong suốt, pipeline có sẵn)
                    if (!scene.videos) scene.videos = [];
                    let realDur = baseDuration;
                    if (electronApi.getMediaDuration) {
                        try {
                            const durRes =
                                await electronApi.getMediaDuration(finalPath);
                            if (
                                durRes &&
                                durRes.success &&
                                durRes.duration > 0
                            ) {
                                realDur =
                                    Math.round(durRes.duration * 10) / 10;
                            }
                        } catch (durErr) {}
                    }
                    const newVideo: any = {
                        id: `video_${Date.now()}`,
                        prompt: '',
                        startTime: baseStart,
                        duration: realDur,
                        maxDuration: realDur,
                        videoUrl: finalPath,
                        trackIndex: 1,
                        isCompleted: true,
                        title: file.name || 'Lớp chồng video',
                    };
                    scene.videos.push(newVideo);
                    this.setActiveItem(newVideo);
                    // Tự mở rộng Track 2 trên timeline nếu đang thu gọn
                    if (this.trackCount < 2) {
                        this.setTrackCount(2);
                    }
                }

                this.normalizeData();
                this.updateTimelineTotalWidth();
                this.updateRulerTicks();
                this.updateFilteredMediaItems();
                this.saveData(true);
                this.cd.detectChanges();
                setTimeout(() => {
                    this.autoScanAndLoadCompanionAssets();
                    this.updateLines();
                }, 100);
                this.toastr.success(
                    isImage
                        ? 'Đã thêm lớp ảnh chồng lên video!'
                        : 'Đã thêm lớp video chồng lên track overlay!',
                    'Thành công',
                );
            } catch (err: any) {
                console.error(
                    '[addOverlayMediaFromContextMenu] Lỗi nạp lớp chồng:',
                    err,
                );
                this.toastr.error(
                    'Không thể thêm lớp chồng: ' + (err?.message || err),
                );
            }
        };
        input.click();
    }

    generateVideoFromInspector(videoItem: any): void {
        if (!videoItem) return;
        const ctx = this.findVideoContext(videoItem);
        if (!ctx) {
            this.toastr.warning('Không xác định được phân cảnh của video!');
            return;
        }
        this.autoGenerateVideo(ctx.scene, videoItem, ctx.sceneIdx, ctx.vIdx);
    }

    removeAttachedImageFromVideo(videoItem: any): void {
        if (!videoItem) return;
        videoItem.imageUrl = null;
        videoItem.aiReferenceImageLocalUrl = null;
        this.saveData();
        this.cd.detectChanges();
        this.toastr.info('Đã gỡ ảnh tham chiếu khỏi video.');
    }

    onInspectorVideoImageSelected(event: any, videoItem: any): void {
        const file = event.target.files?.[0];
        if (file && videoItem) {
            const url = URL.createObjectURL(file);
            videoItem.imageUrl = url;
            videoItem.aiReferenceImageLocalUrl = url;
            this.saveData();
            this.cd.detectChanges();
            this.toastr.success('Đã tải ảnh tham chiếu lên cho video.');
        }
        event.target.value = '';
    }

    openEditScenePromptDialog(
        scene: any,
        video: any,
        index: number,
        vIdx: number = -1,
    ) {
        this.pauseTimeline(); // Dừng timeline để tập trung edit prompt

        let previousVideoUrl: string | null = null;
        if (vIdx > 0 && scene.videos && scene.videos[vIdx - 1]) {
            previousVideoUrl = scene.videos[vIdx - 1].videoUrl || null;
        } else if (index > 0 && this.projectData?.scenes?.[index - 1]) {
            const prevScene = this.projectData.scenes[index - 1];
            if (prevScene.videos && prevScene.videos.length > 0) {
                previousVideoUrl =
                    prevScene.videos[prevScene.videos.length - 1].videoUrl ||
                    null;
            } else if (prevScene.videoUrl) {
                previousVideoUrl = prevScene.videoUrl;
            }
        }

        const dialogRef = this.dialog.open(EditScenePromptDialogComponent, {
            data: {
                scene,
                video,
                index,
                vIdx,
                previousVideoUrl,
                characters: this.projectData?.characters || [],
                projectAspectRatio: this.projectData?.aspectRatio || '16:9',
                projectResolution: this.projectData?.resolution || '720p',
                masterPrompt: this.projectData?.masterPrompt || '',
                masterControlImageUrl:
                    this.projectData?.masterControlImageUrl || '',
                globalContext: this.projectData?.globalContext || null,
                mediaDir: this.projectData?.mediaDir || '',
                uuid: this.projectData?.uuid || this.data?.uuid,
                username: this.projectData?.username || this.data?.username,
                frame:
                    this.selectedFrame && this.selectedFrame.id !== 'none'
                        ? { ...this.selectedFrame }
                        : null,
            },
            width: '75vw',
            maxWidth: '90vw',
            maxHeight: '90vh',
            disableClose: true,
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result) {
                if (!this.projectData || !this.projectData.scenes) return;
                if (index >= 0 && index < this.projectData.scenes.length) {
                    video.prompt = result.prompt;
                    video.imageUrl = result.imageUrl;
                    if (result.imagePrompt !== undefined)
                        video.imagePrompt = result.imagePrompt;
                    if (result.videoUrl !== undefined)
                        video.videoUrl = result.videoUrl;
                    if (result.aspectRatio !== undefined)
                        video.aspectRatio = result.aspectRatio;
                    if (result.resolution !== undefined)
                        video.resolution = result.resolution;
                    if (result.duration !== undefined) {
                        video.duration = result.duration;
                        video.maxDuration = result.duration;
                    }
                    if (result.usePreviousSceneFrame !== undefined)
                        video.usePreviousSceneFrame =
                            result.usePreviousSceneFrame;
                    if (result.controlImageUrl !== undefined)
                        video.controlImageUrl = result.controlImageUrl;
                    if (result.trimStart !== undefined)
                        video.trimStart = result.trimStart;
                    this.saveData();
                    this.cd.detectChanges();
                    this.toastr.success('Đã lưu Prompt phân cảnh!');
                }
            }
        });
    }

    openCropVideoDialog(
        video: any,
        scene: any,
        sceneIdx: number,
        vIdx: number = -1,
    ): void {
        if (!video || !video.videoUrl) {
            this.toastr.warning(
                'Vui lòng chọn video có file phát để cắt khung hình!',
            );
            return;
        }

        const dialogRef = this.dialog.open(CropVideoDialogComponent, {
            data: {
                video,
                scene,
                sceneIdx,
                vIdx,
            },
            width: '85vw',
            maxWidth: '1200px',
            maxHeight: '90vh',
            panelClass: 'dark-theme-dialog',
            disableClose: true,
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result && result.videoUrl) {
                video.videoUrl = result.videoUrl;
                if (result.imageUrl) {
                    video.imageUrl = result.imageUrl;
                }
                if (result.aspectRatio) {
                    video.aspectRatio = result.aspectRatio;
                }
                this.saveData();
                this.cd.detectChanges();
                this.toastr.success('Đã cập nhật video sau khi Crop!');
            }
        });
    }

    toggleVideoCompleted(video: any) {
        video.isCompleted = !video.isCompleted;
        this.saveData();
    }

    openBroadcastPreviewModal(): void {
        this.saveData();

        // 1. Thu thập toàn bộ phụ đề từ các Scene
        const allSubtitles: any[] = [];
        if (this.projectData && this.projectData.scenes) {
            for (const scene of this.projectData.scenes) {
                if (scene.subtitles) {
                    for (const sub of scene.subtitles) {
                        if (
                            !sub.disabled &&
                            (sub.text || sub.originalText || sub.vietnameseText)
                        ) {
                            allSubtitles.push({
                                id: sub.id,
                                text: (
                                    sub.text ||
                                    sub.originalText ||
                                    sub.vietnameseText ||
                                    ''
                                ).trim(),
                                originalText:
                                    sub.originalText ||
                                    (sub.translations &&
                                        (sub.translations['original'] ||
                                            sub.translations['en'])) ||
                                    '',
                                vietnameseText:
                                    sub.vietnameseText ||
                                    (sub.translations &&
                                        sub.translations['vi']) ||
                                    '',
                                translations: sub.translations || {},
                                startTime: sub.startTime || 0,
                                duration: sub.duration || 3,
                            });
                        }
                    }
                }
            }
        }
        allSubtitles.sort((a, b) => (a.startTime || 0) - (b.startTime || 0));

        // 2. Tìm video URL và Online Source URL
        let videoUrl: string | null = null;
        let sourceUrl: string | null = null;

        if (this.projectData) {
            sourceUrl =
                this.projectData.sourceUrl ||
                this.projectData.originalUrl ||
                this.projectData.url ||
                null;
            if (this.projectData.scenes) {
                for (const scene of this.projectData.scenes) {
                    if (scene.videos && scene.videos.length > 0) {
                        const firstVid = scene.videos.find(
                            (v: any) => v.videoUrl || v.sourceUrl,
                        );
                        if (firstVid) {
                            videoUrl = firstVid.videoUrl || null;
                            if (firstVid.sourceUrl)
                                sourceUrl = firstVid.sourceUrl;
                            if (firstVid.originalUrl)
                                sourceUrl = firstVid.originalUrl;
                            break;
                        }
                    }
                }
            }
        }

        if (!videoUrl && this.previewVideoUrl) {
            videoUrl = this.previewVideoUrl;
        }

        // 3. Tra cứu ngược từ downloadCache hoặc uuidMap để tìm URL Facebook / YouTube gốc
        if (!sourceUrl || !sourceUrl.startsWith('http')) {
            const downloadCache =
                this.multiAccountService.getItem(
                    'ai_type_video_download_cache',
                ) || {};
            for (const [origUrl, cachedPath] of Object.entries(downloadCache)) {
                if (
                    origUrl.startsWith('http') &&
                    typeof cachedPath === 'string'
                ) {
                    if (
                        videoUrl &&
                        (cachedPath === videoUrl ||
                            videoUrl.includes(
                                cachedPath.replace(/^file:\/\//, ''),
                            ) ||
                            (cachedPath.includes('video_') &&
                                videoUrl.includes(
                                    cachedPath.substring(
                                        cachedPath.indexOf('video_'),
                                    ),
                                )))
                    ) {
                        sourceUrl = origUrl;
                        break;
                    }
                }
            }
        }

        if (!sourceUrl || !sourceUrl.startsWith('http')) {
            const currentUuid = this.projectData?.uuid || this.data?.uuid;
            if (currentUuid) {
                try {
                    const allKeys = Object.keys(localStorage || {});
                    for (const k of allKeys) {
                        if (k.startsWith('ai_type_video_uuid_map')) {
                            const uMap =
                                this.multiAccountService.getItem(k) || {};
                            for (const [origUrl, uId] of Object.entries(uMap)) {
                                if (
                                    uId === currentUuid &&
                                    origUrl.startsWith('http')
                                ) {
                                    sourceUrl = origUrl;
                                    break;
                                }
                            }
                        }
                    }
                } catch (e) {}
            }
        }

        if (
            videoUrl &&
            (videoUrl.startsWith('http://') ||
                videoUrl.startsWith('https://')) &&
            !videoUrl.includes('localhost') &&
            !videoUrl.includes('127.0.0.1')
        ) {
            sourceUrl = videoUrl;
        }

        this.dialog.open(BroadcastPreviewDialogComponent, {
            width: '96vw',
            maxWidth: '1240px',
            height: '88vh',
            maxHeight: '820px',
            panelClass: ['dark-broadcast-dialog', 'dialog-no-padding'],
            data: {
                title:
                    this.projectData?.title ||
                    this.projectData?.extraPrompt ||
                    'Phát sóng video',
                videoUrl: videoUrl || undefined,
                sourceUrl: sourceUrl || undefined,
                subtitles: allSubtitles,
                projectData: this.projectData,
            },
        });
    }

    generateAllImages(): void {
        this.saveData();

        if (
            !this.projectData ||
            !this.projectData.scenes ||
            this.projectData.scenes.length === 0
        ) {
            this.toastr.warning('Không có cảnh nào để tạo audio!');
            return;
        }

        this.projectData['username'] = this.data.username || 'anonymous';

        this.alert({
            title: 'Khởi tạo Audio thành công!',
            message: `Hệ thống đã hoàn tất tạo âm thanh cho toàn bộ Video Timeline. <span class="font-medium text-blue-600">Bạn có muốn tiếp tục render Video không?</span>`,
            confirm: 'Tiếp tục Production',
            cb: () => {
                this.goBack();
                this.router.navigate([
                    '/livestream',
                    this.projectData.uuid || 'unknown_project',
                ]);
            },
            cc: () => {
                this.toastr.info('Hủy tiến trình tạo Audio.');
            },
        });
    }

    async prepareForVideoGeneration(silent: boolean = false) {
        if (!this.projectData || !this.projectData.scenes) {
            if (!silent) this.toastr.warning('Không có dữ liệu để rà soát!');
            return;
        }

        if (!silent)
            this.toastr.info(
                'Đang rà soát và cập nhật thời lượng các file audio...',
                'Hệ thống',
            );

        if (!(window as any).electron) {
            this.toastr.warning(
                'Tính năng scan file chỉ hoạt động trên App Desktop.',
            );
        }

        const projectSubPath = `${this.data.username || 'anonymous'}/${this.data.uuid || 'default'}`;
        const promises: Promise<void>[] = [];
        let updatedCount = 0;

        for (
            let sceneIdx = 0;
            sceneIdx < this.projectData.scenes.length;
            sceneIdx++
        ) {
            const scene = this.projectData.scenes[sceneIdx];
            if (!scene.subtitles) continue;

            for (let subIdx = 0; subIdx < scene.subtitles.length; subIdx++) {
                const sub = scene.subtitles[subIdx];

                // Nếu chưa có audioUrl, thử tìm kiếm dưới local
                if (
                    !sub.audioUrl &&
                    sub.text &&
                    sub.text.trim() !== '' &&
                    (window as any).electron
                ) {
                    const globalIndex = this.getGlobalIndex(sceneIdx, subIdx);
                    const prefix = globalIndex.toString().padStart(3, '0');
                    const shortText = sub.text.substring(0, 50);
                    const slug = this.toSlug(shortText);

                    const possibleFilenames = [
                        `${prefix}_${slug}.mp3`,
                        `${prefix}_${slug}.wav`,
                        `${prefix}_${slug}_ausync.mp3`,
                        `${prefix}_${slug}_ausync.wav`,
                    ];

                    for (const fname of possibleFilenames) {
                        try {
                            const payload = {
                                username: projectSubPath,
                                filename: fname,
                            };
                            const result = await (
                                window as any
                            ).electron.invoke(
                                'check-local-file-exists',
                                payload,
                            );

                            if (result && result.exists) {
                                sub.audioUrl = result.path.startsWith('file://')
                                    ? result.path
                                    : `file://${result.path}`;
                                break;
                            }
                        } catch (e) {}
                    }
                }

                if (sub.audioUrl) {
                    const p = new Promise<void>((resolve) => {
                        const rawUrl = this.getRawMediaUrl(sub.audioUrl) as string;
                        const audioObj = new Audio(rawUrl);
                        audioObj.addEventListener('loadedmetadata', () => {
                            sub.duration = audioObj.duration;
                            sub.maxDuration = sub.duration;
                            updatedCount++;
                            resolve();
                        });
                        audioObj.addEventListener('error', () => {
                            const fallbackUrl = this.getAudioPlayUrl(sub.audioUrl);
                            if (fallbackUrl && fallbackUrl !== rawUrl) {
                                const fbAudio = new Audio(fallbackUrl);
                                fbAudio.addEventListener('loadedmetadata', () => {
                                    sub.duration = fbAudio.duration;
                                    sub.maxDuration = sub.duration;
                                    updatedCount++;
                                    resolve();
                                });
                                fbAudio.addEventListener('error', () => {
                                    console.error(
                                        'Không thể load audio:',
                                        sub.audioUrl,
                                    );
                                    resolve();
                                });
                            } else {
                                console.error(
                                    'Không thể load audio:',
                                    sub.audioUrl,
                                );
                                resolve();
                            }
                        });
                    });
                    promises.push(p);
                }
            }
        }

        if (promises.length > 0) {
            await Promise.all(promises);
            this.saveData();
            if (!silent)
                this.toastr.success(
                    `Đã quét và cập nhật thời lượng cho ${updatedCount} file audio thành công!`,
                );
        } else {
            if (!silent)
                this.toastr.warning(
                    'Không tìm thấy file audio nào để rà soát.',
                );
            this.saveData();
        }
    }

    toSlug(str: string): string {
        str = str || '';
        str = str.toLowerCase();
        str = str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        str = str.replace(/[đĐ]/g, 'd');
        str = str.replace(/(\s+)/g, '-');
        str = str.replace(/^-+|-+$/g, '');
        return str;
    }

    hasUnsavedChanges: boolean = false;

    isSaving: boolean = false;

    markDirty() {
        this.hasUnsavedChanges = true;
        this.updateActiveSubtitleInfo();
        this.cd.detectChanges();
    }

    // Mọi thao tác chỉnh sửa đánh dấu markDirty() và đồng bộ ngay khung preview mà không phải đợi bấm Play.
    saveData(force: boolean = false, skipSync: boolean = false) {
        this.hasUnsavedChanges = true;
        if (!skipSync && !this.isPlayingTimeline) {
            this.updateTimelineSync(true);
        } else {
            this.updateActiveSubtitleInfo();
        }
        this.cd.detectChanges();
    }

    // Hàm lưu thực sự do người dùng chủ động kích hoạt (Bấm nút Lưu trên header hoặc nhấn CTRL+S)
    async userManualSave() {
        if (this.isSaving) return;
        this.isSaving = true;
        this.cd.detectChanges();

        try {
            // Lưu cấu trúc timeline xuống đĩa qua project-store (không nhét vào session IndexedDB)
            await this.projectStore.save(
                this.data?.username || null,
                this.data.uuid,
                { timeline: this.projectData },
            );
            this.multiAccountService.removeItem(
                `ai_type_video_ready_data_${this.data.uuid}`,
            );
            this.hasUnsavedChanges = false;
            this.cd.detectChanges();
            this.toastr.success('Đã lưu thành công!');
        } catch (err: any) {
            console.error('[SaveData] Lỗi lưu:', err);
            this.toastr.error('Lỗi khi lưu dữ liệu: ' + (err?.message || err));
        } finally {
            setTimeout(() => {
                this.isSaving = false;
                this.cd.detectChanges();
            }, 300);
        }
    }

    close() {
        this.goBack();
    }

    trackByScene(index: number, scene: any): any {
        return scene;
    }

    async onFileSelected(event: any, scene: any, video: any) {
        const fileInput = event.target as HTMLInputElement;
        if (fileInput.files && fileInput.files.length > 0) {
            const file = fileInput.files[0];

            try {
                const electron = (window as any).electron;

                if (!electron || !electron.getPathForFile) {
                    this.toastr.error('Lỗi cấu hình.');
                    return;
                }

                const originalPath = electron.getPathForFile(file);

                if (!originalPath) {
                    this.toastr.error(
                        'Không thể xác nhận đường dẫn file tải về.',
                    );
                    return;
                }

                const uuid = this.projectData?.uuid || this.data?.uuid;
                const customDir = uuid ? `tts/admin/${uuid}` : undefined;
                const localFilePath = await electron.selectLocalFile(
                    originalPath,
                    customDir,
                );
                const finalPath = localFilePath.startsWith('file://')
                    ? localFilePath
                    : `file://${localFilePath.replace(/\\/g, '/')}`;

                if (
                    file.type.startsWith('video/') ||
                    file.name.match(/\.(mp4|webm|avi|mov)$/i)
                ) {
                    video.videoUrl = finalPath;
                    const videoObj = document.createElement('video');
                    videoObj.src = this.getRawMediaUrl(
                        video.videoUrl,
                    ) as string;
                    videoObj.addEventListener('loadedmetadata', () => {
                        if (videoObj.duration && !isNaN(videoObj.duration)) {
                            video.duration = parseFloat(
                                videoObj.duration.toFixed(1),
                            );
                            video.maxDuration = video.duration;
                        }
                    });
                } else {
                    video.imageUrl = finalPath;
                }

                video.isCompleted = true;
                this.saveData();
                this.cd.detectChanges();
                setTimeout(() => this.updateLines(), 150);
                this.toastr.success('Đã tải file thành công!');
            } catch (error) {
                console.error('Process error:', error);
                this.toastr.error('Có lỗi xảy ra: ' + error);
            }
        }
    }

    async addNewMediaBlock(type: 'video' | 'image' | 'audio') {
        const electronApi = (window as any).electron;
        if (!electronApi || !electronApi.getPathForFile) {
            this.toastr.error(
                'Lỗi cấu hình. Tính năng này chỉ dùng trên App Desktop.',
            );
            return;
        }

        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        if (type === 'video') {
            input.accept = 'video/*';
        } else if (type === 'image') {
            input.accept = 'image/*';
        } else {
            input.accept = 'audio/*';
        }

        input.onchange = async (e: any) => {
            const files: File[] = Array.from(e.target.files || []);
            if (files.length === 0) return;

            this.toastr.info(
                files.length > 1
                    ? `Đang xử lý ${files.length} file, vui lòng đợi...`
                    : 'Đang xử lý file, vui lòng đợi...',
            );

            if (!this.projectData) this.projectData = { scenes: [] };
            if (
                !this.projectData.scenes ||
                this.projectData.scenes.length === 0
            ) {
                this.projectData.scenes.push({
                    id: `scene_${Date.now()}`,
                    subtitles: [],
                    videos: [],
                    prompt: '',
                });
            }

            // Mặc định ném vào scene cuối cùng
            const scene =
                this.projectData.scenes[this.projectData.scenes.length - 1];
            const targetTrackIdx = this.selectedTargetTrackIdx || 0;
            const uuid = this.projectData?.uuid || this.data?.uuid;
            const customDir = uuid ? `tts/admin/${uuid}` : undefined;
            let addedCount = 0;

            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                if (!file) continue;

                let originalPath = '';
                if (electronApi.getPathForFile) {
                    try {
                        originalPath = electronApi.getPathForFile(file) || '';
                    } catch (err) {}
                }
                if (!originalPath && (file as any).path) {
                    originalPath = (file as any).path;
                }

                let finalPath = '';
                if (originalPath && electronApi.selectLocalFile) {
                    const localFilePath = await electronApi.selectLocalFile(
                        originalPath,
                        customDir,
                    );
                    finalPath = localFilePath.startsWith('file://')
                        ? localFilePath
                        : `file://${localFilePath.replace(/\\/g, '/')}`;
                } else if (originalPath) {
                    finalPath = `file://${originalPath.replace(/\\/g, '/')}`;
                } else {
                    finalPath = URL.createObjectURL(file);
                }
                this.unmarkDeletedKey(finalPath);
                if (originalPath) this.unmarkDeletedKey(originalPath);

                if (type === 'image') {
                    if (!scene.images) scene.images = [];
                    let maxStart = 0;
                    scene.images.forEach((img: any) => {
                        const end = (img.startTime || 0) + (img.duration || 5);
                        if (end > maxStart) maxStart = end;
                    });

                    const newImage: any = {
                        id: Date.now() + i,
                        imageUrl: finalPath,
                        title:
                            file.name ||
                            'Hình ảnh ' + (scene.images.length + 1),
                        startTime: maxStart,
                        duration: 5,
                        type: 'image',
                    };

                    scene.images.push(newImage);
                    this.setActiveItem(newImage);
                    this.previewImageUrl = finalPath;
                    this.previewVideoUrl = null;
                } else if (type === 'video') {
                    if (!scene.videos) scene.videos = [];
                    let maxStart = 0;
                    scene.videos.forEach((v: any) => {
                        if ((Number(v?.trackIndex) || 0) !== targetTrackIdx) {
                            return;
                        }
                        const end = (v.startTime || 0) + (v.duration || 0);
                        if (end > maxStart) maxStart = end;
                    });

                    let realDur = 5;
                    if (electronApi.getMediaDuration) {
                        try {
                            const durRes =
                                await electronApi.getMediaDuration(finalPath);
                            if (
                                durRes &&
                                durRes.success &&
                                durRes.duration > 0
                            ) {
                                realDur = Math.round(durRes.duration * 10) / 10;
                            }
                        } catch (err) {}
                    }

                    const newVideo: any = {
                        id: `video_${Date.now()}_${i}`,
                        prompt: '',
                        startTime: Math.round(maxStart * 100) / 100,
                        duration: realDur,
                        maxDuration: realDur,
                        videoUrl: finalPath,
                        trackIndex: targetTrackIdx,
                        isCompleted: true,
                    };

                    scene.videos.push(newVideo);
                    this.setActiveItem(newVideo);
                    this.previewVideoUrl = newVideo.videoUrl || null;
                    this.previewImageUrl = null;
                } else {
                    if (!scene.subtitles) scene.subtitles = [];
                    let maxStart = 0;
                    scene.subtitles.forEach((s: any) => {
                        const end = (s.startTime || 0) + (s.duration || 0);
                        if (end > maxStart) maxStart = end;
                    });

                    const newSub: any = {
                        id: `sub_${Date.now()}_${i}`,
                        text: 'Audio tùy chỉnh',
                        startTime: maxStart,
                        duration: 5,
                        maxDuration: 5,
                        audioUrl: finalPath,
                    };

                    const audioObj = document.createElement('audio');
                    audioObj.src = this.getRawMediaUrl(finalPath) as string;
                    audioObj.addEventListener('loadedmetadata', () => {
                        if (audioObj.duration && !isNaN(audioObj.duration)) {
                            newSub.duration = parseFloat(
                                audioObj.duration.toFixed(1),
                            );
                            newSub.maxDuration = newSub.duration;
                            this.saveData(true);
                            this.cd.detectChanges();
                        }
                    });

                    scene.subtitles.push(newSub);
                }

                addedCount++;
            }

            if (type === 'image') {
                this.updateTimelineTotalWidth();
                this.updateRulerTicks();
            }
            this.normalizeData();
            this.saveData(true);
            this.cd.detectChanges();
            setTimeout(() => {
                if (type === 'video' || type === 'image') {
                    this.autoScanAndLoadCompanionAssets();
                }
                this.initWaveSurfers();
                this.updateLines();
            }, 150);
            this.toastr.success(
                addedCount > 1
                    ? `Đã thêm ${addedCount} file thành công!`
                    : 'Đã thêm file thành công!',
            );
        };

        input.click();
    }

    async addOnlineVideoBlock() {
        const url = prompt(
            'Nhập link video Online (Facebook Reel/Video, YouTube, TikTok...):',
        );
        if (!url || !url.trim()) return;

        const electronApi = (window as any).electron;
        if (!electronApi) {
            this.toastr.error(
                'Tính năng lấy luồng Online yêu cầu chạy trên ứng dụng Desktop.',
            );
            return;
        }

        this.toastr.info(
            'Đang phân tích link và trích xuất luồng video trực tiếp...',
            'Vui lòng đợi',
            { timeOut: 10000 },
        );

        try {
            const res = electronApi.extractOnlineVideoStream
                ? await electronApi.extractOnlineVideoStream(url.trim())
                : await electronApi.invoke(
                      'extract-online-video-stream',
                      url.trim(),
                  );

            if (!res || !res.success || !res.streamUrl) {
                this.toastr.error(
                    res?.error ||
                        'Không thể trích xuất luồng video từ link này.',
                );
                return;
            }

            if (!this.projectData) this.projectData = { scenes: [] };
            if (
                !this.projectData.scenes ||
                this.projectData.scenes.length === 0
            ) {
                this.projectData.scenes.push({
                    id: `scene_${Date.now()}`,
                    subtitles: [],
                    videos: [],
                    prompt: '',
                });
            }

            const scene =
                this.projectData.scenes[this.projectData.scenes.length - 1];
            if (!scene.videos) scene.videos = [];

            let maxStart = 0;
            scene.videos.forEach((v: any) => {
                const end = (v.startTime || 0) + (v.duration || 0);
                if (end > maxStart) maxStart = end;
            });

            const newVideo: any = {
                id: `video_${Date.now()}`,
                prompt: res.title || 'Online Video',
                startTime: maxStart,
                duration: res.duration || 10,
                maxDuration: res.duration || 10,
                videoUrl: res.streamUrl,
                sourceUrl: url.trim(),
                trackIndex: this.selectedTargetTrackIdx || 0,
                isOnlineStream: true,
                isCompleted: true,
            };

            this.unmarkDeletedKey(res.streamUrl);
            this.unmarkDeletedKey(url.trim());
            if (!scene.videos) scene.videos = [];
            scene.videos.push(newVideo);
            this.activeItem = newVideo;
            this.previewVideoUrl = res.streamUrl;
            this.previewImageUrl = null;

            this.saveData(true);
            this.cd.detectChanges();
            this.updateLines();

            this.toastr.success(
                `Đã kết nối video Online: "${res.title || 'Video'}" (${res.duration}s)!`,
                'Thành công',
            );
        } catch (e: any) {
            this.toastr.error('Lỗi: ' + (e.message || e));
        }
    }

    parseSrtContent(
        srtText: string,
    ): Array<{ text: string; startTime: number; duration: number }> {
        const results: Array<{
            text: string;
            startTime: number;
            duration: number;
        }> = [];
        if (!srtText) return results;

        const normalized = srtText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        const blocks = normalized.split(/\n\s*\n/);

        const parseTimestampToSeconds = (timeStr: string): number => {
            const parts = timeStr.trim().split(':');
            if (parts.length < 3) return 0;
            const hours = parseFloat(parts[0]) || 0;
            const minutes = parseFloat(parts[1]) || 0;
            const secParts = parts[2].split(/[,\.]/);
            const seconds = parseFloat(secParts[0]) || 0;
            const ms = parseFloat(secParts[1] || '0') || 0;
            return hours * 3600 + minutes * 60 + seconds + ms / 1000;
        };

        for (const block of blocks) {
            const lines = block
                .trim()
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean);
            if (lines.length < 2) continue;

            let timeLineIndex = -1;
            for (let i = 0; i < lines.length; i++) {
                if (lines[i].includes('-->')) {
                    timeLineIndex = i;
                    break;
                }
            }

            if (timeLineIndex === -1) continue;

            const timeLine = lines[timeLineIndex];
            const [startStr, endStr] = timeLine.split('-->');
            if (!startStr || !endStr) continue;

            const startSec = parseTimestampToSeconds(startStr);
            const endSec = parseTimestampToSeconds(endStr);
            const duration = Math.max(
                0.1,
                parseFloat((endSec - startSec).toFixed(2)),
            );

            const textLines = lines.slice(timeLineIndex + 1);
            const text = textLines
                .join(' ')
                .replace(/<[^>]*>/g, '')
                .trim();

            if (text) {
                results.push({
                    text,
                    startTime: parseFloat(startSec.toFixed(2)),
                    duration,
                });
            }
        }
        return results;
    }

    importSrtFile() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.srt,.vtt,.txt';

        input.onchange = async (e: any) => {
            const file = e.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = (event: any) => {
                const content = event.target.result;
                const parsedSubs = this.parseSrtContent(content);
                if (!parsedSubs || parsedSubs.length === 0) {
                    this.toastr.error(
                        'Không tìm thấy nội dung phụ đề hợp lệ trong file SRT.',
                    );
                    return;
                }

                if (!this.projectData) this.projectData = { scenes: [] };
                if (
                    !this.projectData.scenes ||
                    this.projectData.scenes.length === 0
                ) {
                    this.projectData.scenes.push({
                        id: `scene_${Date.now()}`,
                        subtitles: [],
                        videos: [],
                        prompt: '',
                    });
                }

                const scene = this.projectData.scenes[0];
                if (!scene.subtitles) scene.subtitles = [];

                const newItems = parsedSubs.map((sub, idx) => ({
                    id: Date.now() + idx,
                    text: sub.text,
                    startTime: sub.startTime,
                    duration: sub.duration,
                    maxDuration: sub.duration,
                }));

                scene.subtitles = newItems;
                this.saveData(true);
                this.cd.detectChanges();
                this.updateLines();
                this.toastr.success(
                    `Đã nạp thành công ${newItems.length} câu phụ đề từ file SRT!`,
                    'Thành công',
                );
            };
            reader.readAsText(file, 'utf-8');
        };
        input.click();
    }

    clearVideoMedia(video: any) {
        video.imageUrl = null;
        video.videoUrl = null;
        video.isCompleted = false;
        video.maxDuration = undefined;
        this.saveData();
        this.cd.detectChanges();
    }

    async splitVideoScenesAI(
        video: any,
        scene: any,
        sceneIdx: number,
        vIdx: number,
    ) {
        if (!video || !video.videoUrl) {
            this.toastr.warning(
                'Không tìm thấy đường dẫn video để phân tích phân cảnh.',
            );
            return;
        }

        const electron = (window as any).electron;
        if (!electron || !electron.invoke) {
            this.toastr.error('Tính năng yêu cầu môi trường Desktop Electron.');
            return;
        }

        const targetTrackIndex = Number(video.trackIndex) || 0;
        const sceneVideos: any[] = Array.isArray(scene?.videos)
            ? scene.videos
            : [video];
        const trackClips = sceneVideos
            .filter(
                (v: any) =>
                    v &&
                    v.videoUrl &&
                    (Number(v.trackIndex) || 0) === targetTrackIndex,
            )
            .sort(
                (a: any, b: any) =>
                    (Number(a.startTime) || 0) - (Number(b.startTime) || 0),
            );
        const selectedTrackClips = sceneVideos
            .filter((v: any) => v && v.videoUrl && this.selectedItems.has(v))
            .sort(
                (a: any, b: any) =>
                    (Number(a.startTime) || 0) - (Number(b.startTime) || 0),
            );
        const isMultiSelected = selectedTrackClips.length > 1;
        const defaultGroupClips = isMultiSelected
            ? selectedTrackClips
            : trackClips.length > 1
              ? trackClips
              : [video];
        const effectiveTrackIndex = isMultiSelected
            ? Number(selectedTrackClips[0]?.trackIndex) || 0
            : targetTrackIndex;
        const singleDuration = Number(video.duration) || 10;
        const groupDuration = defaultGroupClips.reduce(
            (sum: number, v: any) => sum + (Number(v.duration) || 0),
            0,
        );

        const dialogRef = this.dialog.open(
            SplitVideoScenesPromptDialogComponent,
            {
                width: '680px',
                maxWidth: '94vw',
                panelClass: 'custom-dialog-bulk',
                disableClose: false,
                data: {
                    duration: groupDuration || singleDuration,
                    singleDuration: singleDuration,
                    clipCount: defaultGroupClips.length,
                    trackLabel: `Track ${effectiveTrackIndex + 1}`,
                    multiSelected: isMultiSelected,
                    prompt: '',
                },
            },
        );
        const dialogResult = await dialogRef.afterClosed().toPromise();
        if (!dialogResult) {
            return;
        }

        const customPrompt = String(dialogResult.prompt || '').trim();
        const hasCustomPrompt = customPrompt.length > 0;
        const useGroupScope =
            defaultGroupClips.length > 1 && dialogResult.scope !== 'single';
        const targetClips: any[] = useGroupScope
            ? [...defaultGroupClips]
            : [video];
        const finalTrackIndex = useGroupScope
            ? effectiveTrackIndex
            : targetTrackIndex;
        const isMultiVideo = targetClips.length > 1;

        const cleanLocalPath = (url: string): string => {
            let p = String(url || '');
            if (p.startsWith('media://')) {
                p = decodeURIComponent(p.substring(8));
            } else if (p.startsWith('file://')) {
                p = decodeURIComponent(p.substring(7));
            }
            if (p.match(/^\/[a-zA-Z]:[\\/]/)) {
                p = p.substring(1);
            }
            return p;
        };

        const groupTotalDuration = targetClips.reduce(
            (sum: number, v: any) => sum + (Number(v.duration) || 10),
            0,
        );
        const groupStartTime = targetClips.reduce(
            (minT: number, v: any) => {
                const st =
                    v.startTime !== undefined &&
                    v.startTime !== null &&
                    !isNaN(v.startTime)
                        ? Number(v.startTime)
                        : 0;
                return Math.min(minT, st);
            },
            Number.isFinite(Number(targetClips[0]?.startTime))
                ? Number(targetClips[0].startTime)
                : 0,
        );
        const oldGroupEnd = targetClips.reduce((maxE: number, v: any) => {
            const st = Number(v.startTime) || 0;
            const d = Number(v.duration) || 0;
            return Math.max(maxE, st + d);
        }, groupStartTime);

        for (const clip of targetClips) {
            clip.isAnalyzingScenes = true;
        }
        this.isProcessing = true;
        this.processingStatusTitle = isMultiVideo
            ? `Đang phân tích & trộn ${targetClips.length} video trên Track ${finalTrackIndex + 1}...`
            : hasCustomPrompt
              ? 'Đang tách và sắp xếp cảnh theo prompt...'
              : 'Đang phân tích phân cảnh video bằng AI...';
        this.processingStatusMessage = isMultiVideo
            ? `Hệ thống đang trích xuất khung hình từ ${targetClips.length} video nguồn...`
            : 'Hệ thống đang trích xuất khung hình và gửi cho AI phân tích phân cảnh...';
        this.setActiveItem(targetClips[0]);
        this.startAiSwarm(
            sceneIdx,
            vIdx,
            finalTrackIndex,
            hasCustomPrompt,
            Number(targetClips[0]?.trimStart) || 0,
            isMultiVideo
                ? groupTotalDuration
                : Number(targetClips[0]?.duration) || 10,
            groupStartTime,
            isMultiVideo,
        );
        this.cd.detectChanges();
        this.toastr.info(
            isMultiVideo
                ? `Đang quét ${targetClips.length} video trên Track ${finalTrackIndex + 1} để AI băm và trộn chéo...`
                : hasCustomPrompt
                  ? 'Đang trích xuất khung hình để AI tách và sắp xếp lại theo yêu cầu...'
                  : 'Đang trích xuất khung hình video để AI phân tích phân cảnh...',
            'AI đang xử lý',
            { timeOut: 8000 },
        );

        let splitCompleted = false;
        try {
            // 1. Trích xuất frames & chuyển cảnh tự nhiên cho từng video nguồn
            interface SourceVideoMeta {
                sourceVideoIndex: number;
                video: any;
                cleanPath: string;
                clipTrimStart: number;
                clipDuration: number;
                actualDuration: number;
                originalMaxDuration: number;
                frames: any[];
                naturalScenes: Array<{
                    localIndex: number;
                    globalIndex: number;
                    sourceVideoIndex: number;
                    startTime: number;
                    endTime: number;
                    duration: number;
                }>;
            }

            const sources: SourceVideoMeta[] = [];
            const allNaturalScenes: Array<{
                globalIndex: number;
                sourceVideoIndex: number;
                startTime: number;
                endTime: number;
                duration: number;
                frame: any;
            }> = [];
            const allFrames: any[] = [];
            let timelineCursorRef = 0;
            const cumulativeScenesForSwarm: Array<{
                startTime: number;
                endTime: number;
                sourceVideoIndex: number;
            }> = [];

            for (let sIdx = 0; sIdx < targetClips.length; sIdx++) {
                const srcVideo = targetClips[sIdx];
                const cleanPath = cleanLocalPath(srcVideo.videoUrl);
                const clipTrimStart = Number(srcVideo.trimStart) || 0;
                const clipDuration = Number(srcVideo.duration) || 10;
                const originalMaxDuration =
                    Number(srcVideo.maxDuration) || clipDuration;

                const extractRes = await electron.invoke(
                    'detect-video-scenes-and-frames',
                    {
                        videoPath: cleanPath,
                        startTime: clipTrimStart,
                        duration: clipDuration,
                    },
                );

                if (
                    !extractRes ||
                    !extractRes.success ||
                    !extractRes.frames ||
                    extractRes.frames.length === 0
                ) {
                    if (isMultiVideo) {
                        console.warn(
                            `[SplitVideoScenesAI] Bỏ qua video #${sIdx + 1} do không trích xuất được frame`,
                        );
                        continue;
                    }
                    throw new Error(
                        'Không trích xuất được khung hình từ video',
                    );
                }

                const srcFrames: any[] = extractRes.frames || [];
                const actualDuration =
                    Number(extractRes.totalDuration) || clipDuration;
                const rawNaturalScenes: any[] = extractRes.scenes || [];

                const localScenes: SourceVideoMeta['naturalScenes'] =
                    rawNaturalScenes.map((sc: any, i: number) => {
                        const relStart = Math.max(
                            0,
                            Math.min(
                                actualDuration,
                                (Number(sc.startTime) || 0) - clipTrimStart,
                            ),
                        );
                        const relEnd = Math.max(
                            Math.min(actualDuration, relStart + 0.1),
                            Math.min(
                                actualDuration,
                                (Number(sc.endTime) || 0) - clipTrimStart,
                            ),
                        );
                        return {
                            localIndex: i,
                            globalIndex: 0,
                            sourceVideoIndex: sIdx,
                            startTime: Math.round(relStart * 100) / 100,
                            endTime: Math.round(relEnd * 100) / 100,
                            duration:
                                Math.round((relEnd - relStart) * 100) / 100,
                        };
                    });

                if (localScenes.length > 0) {
                    localScenes[0].startTime = 0;
                    localScenes[localScenes.length - 1].endTime =
                        Math.round(actualDuration * 100) / 100;
                    for (let i = 0; i < localScenes.length - 1; i++) {
                        localScenes[i + 1].startTime = localScenes[i].endTime;
                        localScenes[i].duration =
                            Math.round(
                                (localScenes[i].endTime -
                                    localScenes[i].startTime) *
                                    100,
                            ) / 100;
                    }
                    const lastSc = localScenes[localScenes.length - 1];
                    lastSc.duration =
                        Math.round((lastSc.endTime - lastSc.startTime) * 100) /
                        100;
                } else {
                    localScenes.push({
                        localIndex: 0,
                        globalIndex: 0,
                        sourceVideoIndex: sIdx,
                        startTime: 0,
                        endTime: Math.round(actualDuration * 100) / 100,
                        duration: Math.round(actualDuration * 100) / 100,
                    });
                }

                for (let i = 0; i < localScenes.length; i++) {
                    const ls = localScenes[i];
                    const gIdx = allNaturalScenes.length;
                    ls.globalIndex = gIdx;
                    const frameObj =
                        srcFrames[i] || srcFrames[srcFrames.length - 1] || null;
                    allNaturalScenes.push({
                        globalIndex: gIdx,
                        sourceVideoIndex: sIdx,
                        startTime: ls.startTime,
                        endTime: ls.endTime,
                        duration: ls.duration,
                        frame: frameObj,
                    });
                    allFrames.push(frameObj);
                    cumulativeScenesForSwarm.push({
                        startTime:
                            Math.round((timelineCursorRef + ls.startTime) * 100) /
                            100,
                        endTime:
                            Math.round((timelineCursorRef + ls.endTime) * 100) /
                            100,
                        sourceVideoIndex: sIdx,
                    });
                }

                sources.push({
                    sourceVideoIndex: sIdx,
                    video: srcVideo,
                    cleanPath,
                    clipTrimStart,
                    clipDuration,
                    actualDuration,
                    originalMaxDuration,
                    frames: srcFrames,
                    naturalScenes: localScenes,
                });
                timelineCursorRef += actualDuration;
            }

            if (sources.length === 0) {
                throw new Error('Không trích xuất được khung hình từ video');
            }

            const totalCombinedDuration = Math.max(
                0.5,
                Math.round(timelineCursorRef * 100) / 100,
            );
            const activeSourceCount = sources.length;

            this.updateAiSwarmPhase('analyze', {
                sceneCount: allNaturalScenes.length,
                statusText: isMultiVideo
                    ? `Phát hiện ${allNaturalScenes.length} cảnh từ ${activeSourceCount} video · AI đang lập kế hoạch trộn chéo`
                    : hasCustomPrompt
                      ? `Phát hiện ${allNaturalScenes.length} cảnh gốc · AI đang xem video & lập kế hoạch`
                      : `Phát hiện ${allNaturalScenes.length} phân cảnh · AI đang đọc nội dung`,
                relativeScenes: cumulativeScenesForSwarm,
                frames: allFrames,
                totalDuration: totalCombinedDuration,
            });
            this.toastr.info(
                isMultiVideo
                    ? `Đã quét ${allNaturalScenes.length} cảnh từ ${activeSourceCount} video. Gemini AI đang chọn và trộn chéo theo prompt...`
                    : hasCustomPrompt
                      ? `Đã phát hiện ${allNaturalScenes.length} cảnh gốc. Gemini AI đang tách và sắp xếp lại theo prompt...`
                      : `Đã phát hiện ${allNaturalScenes.length} phân cảnh tự nhiên. Đang gửi cho Gemini AI phân tích nội dung và góc quay...`,
                'AI Vision',
                { timeOut: 10000 },
            );

            // 2. Chọn tối đa 30 khung hình đại diện rải đều (ưu tiên mỗi video nguồn có ít nhất 1 khung hình)
            const maxFramesToSend = Math.min(30, allNaturalScenes.length);
            const selectedGlobalIndices: number[] = [];
            const chosenSet = new Set<number>();
            if (isMultiVideo) {
                for (const src of sources) {
                    if (selectedGlobalIndices.length >= maxFramesToSend) break;
                    if (src.naturalScenes.length > 0) {
                        const mid =
                            src.naturalScenes[
                                Math.floor(src.naturalScenes.length / 2)
                            ];
                        if (!chosenSet.has(mid.globalIndex)) {
                            chosenSet.add(mid.globalIndex);
                            selectedGlobalIndices.push(mid.globalIndex);
                        }
                    }
                }
            }
            if (allNaturalScenes.length === 1) {
                if (!chosenSet.has(0)) {
                    chosenSet.add(0);
                    selectedGlobalIndices.push(0);
                }
            } else {
                for (
                    let k = 0;
                    k < maxFramesToSend &&
                    selectedGlobalIndices.length < maxFramesToSend;
                    k++
                ) {
                    const idx = Math.round(
                        (k * (allNaturalScenes.length - 1)) /
                            Math.max(1, maxFramesToSend - 1),
                    );
                    if (chosenSet.has(idx)) continue;
                    chosenSet.add(idx);
                    selectedGlobalIndices.push(idx);
                }
            }
            selectedGlobalIndices.sort((a, b) => a - b);

            const selectedFrameEntries = selectedGlobalIndices.map((gIdx) => {
                const ns = allNaturalScenes[gIdx];
                return {
                    globalIndex: gIdx,
                    sourceVideoIndex: ns.sourceVideoIndex,
                    relStart: ns.startTime,
                    relEnd: ns.endTime,
                    frame: ns.frame,
                };
            });

            const sourcesSummary = sources
                .map(
                    (s) =>
                        `- Video #${s.sourceVideoIndex}: thời lượng cục bộ 0.00s đến ${s.actualDuration.toFixed(2)}s (${s.naturalScenes.length} cảnh tự nhiên)${s.video.prompt ? ` | Mô tả: ${String(s.video.prompt).slice(0, 100)}` : ''}`,
                )
                .join('\n');

            const allScenesSummary = allNaturalScenes
                .map(
                    (sc) =>
                        `- Cảnh #${sc.globalIndex} (Video #${sc.sourceVideoIndex}): ${sc.startTime.toFixed(2)}s - ${sc.endTime.toFixed(2)}s (dài ${sc.duration.toFixed(2)}s)`,
                )
                .join('\n');

            const attachedImagesSummary = selectedFrameEntries
                .map(
                    (entry, idx) =>
                        `- Ảnh ${idx + 1}: tương ứng Cảnh #${entry.globalIndex} (Video #${entry.sourceVideoIndex}, đoạn ${entry.relStart.toFixed(2)}s - ${entry.relEnd.toFixed(2)}s)`,
                )
                .join('\n');

            const prompt = hasCustomPrompt
                ? `Bạn là đạo diễn dựng phim AI chuyên nghiệp.
${
    isMultiVideo
        ? `Người dùng có ${activeSourceCount} VIDEO NGUỒN cần băm nhỏ và TRỘN CHÉO thành 1 video mới thống nhất trên ${`Track ${finalTrackIndex + 1}`}.`
        : `Tổng thời lượng video gốc (hệ thời gian tương đối): 0.00s đến ${sources[0].actualDuration.toFixed(2)}s.`
}

DANH SÁCH VIDEO NGUỒN (mỗi video có hệ thời gian tương đối riêng từ 0.00s):
${sourcesSummary}

DANH SÁCH TOÀN BỘ PHÂN CẢNH TỰ NHIÊN TỪ FFMPEG:
${allScenesSummary}

CÁC KHUNG HÌNH ĐẠI DIỆN ĐÍNH KÈM (theo đúng thứ tự ảnh):
${attachedImagesSummary}

YÊU CẦU TỪ NGƯỜI DÙNG (CUSTOM PROMPT):
"${customPrompt}"

NHIỆM VỤ:
Bạn là tổng đạo diễn dựng phim tự vận hành. Hãy tự suy nghĩ ra chiến lược biên tập phù hợp nhất với yêu cầu người dùng, dựa vào hình ảnh và danh sách cảnh từ ${isMultiVideo ? 'TẤT CẢ các video nguồn' : 'video gốc'}:
1. Lập kế hoạch ngắn gọn gồm "strategy" (1 câu chiến lược tổng thể) và "steps" (3-5 công việc cụ thể bạn sẽ tự thực hiện).
2. Chọn và băm các đoạn nhỏ phù hợp; mỗi đoạn phải chỉ rõ "sourceVideoIndex" (0 đến ${sources.length - 1}) và cặp [startTime, endTime] nằm trong thời lượng cục bộ của ĐÚNG video nguồn đó.
3. SẮP XẾP LẠI (và trộn chéo giữa các video nguồn nếu có nhiều video) theo đúng thứ tự phát cuối cùng trong mảng "segments" (được phép đưa cao trào lên đầu làm Hook, đảo thứ tự hoặc bỏ đoạn dư).
4. Tự quyết định tinh chỉnh thật cho từng đoạn khi cần:
   - "scale": mức zoom nhẹ (1.0 mặc định, hoặc 1.08 đến 1.25 để nhấn cận cảnh Hook/cao trào).
   - "muted": true nếu prompt yêu cầu tắt tiếng gốc/chỉ làm hình nền, ngược lại false.
   - "role": vai trò ngắn gọn (vd: "Hook", "Cao trào", "Chuyển cảnh", "Bối cảnh", "Kết").
   - "editAction": ghi chú ngắn 1 câu việc bạn tự chỉnh cho đoạn đó.
5. Mỗi đoạn dài tối thiểu 0.5s.

TRẢ VỀ DUY NHẤT JSON OBJECT THEO ĐÚNG CẤU TRÚC:
{
  "strategy": "Trộn chéo các pha cao trào từ các video nguồn, mở màn bằng Hook kịch tính và dựng nhịp nhanh.",
  "steps": [
    "Lọc bỏ đoạn mở đầu dài dòng trên các video nguồn",
    "Lấy pha đắt nhất làm Hook mở màn ở 00:00",
    "Zoom cận 112% cho các đoạn cao trào",
    "Lắp ráp nối liền mạch thành 1 video thống nhất"
  ],
  "segments": [
    {
      "sourceVideoIndex": 0,
      "sourceIndex": 2,
      "startTime": 12.5,
      "endTime": 18.0,
      "role": "Hook",
      "editAction": "Đưa lên mở màn, zoom cận 112%",
      "scale": 1.12,
      "muted": false,
      "prompt": "Mô tả điện ảnh ngắn gọn bằng tiếng Việt kèm prompt tiếng Anh ngắn",
      "cameraMovement": "Close-up punch-in"
    }
  ]
}`
                : `Bạn là chuyên gia phân tích thị giác và đạo diễn điện ảnh AI.
Dưới đây là các khung hình đại diện cho các phân cảnh tự nhiên vừa được bóc tách từ ${isMultiVideo ? `${activeSourceCount} video nguồn` : 'video'}:
${attachedImagesSummary}

NHIỆM VỤ:
Với mỗi khung hình gửi kèm, hãy quan sát bối cảnh, nhân vật, hành động, ánh sáng để viết mô tả điện ảnh:
1. "index": giữ đúng chỉ số Cảnh #globalIndex của ảnh đó.
2. "prompt": Mô tả chi tiết phân cảnh bằng tiếng Việt điện ảnh sống động kèm prompt tiếng Anh ngắn gọn.
3. "cameraMovement": Góc quay / Chuyển động máy (ví dụ: "Toàn cảnh góc rộng", "Cận cảnh nhân vật", "Lia máy", "Camera tĩnh").

TRẢ VỀ DUY NHẤT MẢNG JSON CÓ CẤU TRÚC:
[
  {
    "index": 0,
    "prompt": "Cận cảnh nhân vật kiếm sĩ bí ẩn với mái tóc buông xõa trong màn đêm sương mù. (Cinematic close-up of mysterious lone swordsman in misty night)",
    "cameraMovement": "Close-up, slow pan"
  }
]`;

            const parts: any[] = [{ text: prompt }];
            for (const entry of selectedFrameEntries) {
                if (entry.frame?.base64) {
                    parts.push({
                        inlineData: {
                            mimeType: 'image/jpeg',
                            data: entry.frame.base64,
                        },
                    });
                }
            }

            let aiDescriptions: any[] = [];
            let aiStrategy = '';
            let aiSteps: string[] = [];

            try {
                const response: any = await this._genaiService.generateContent({
                    model: 'gemini-3.8-flash',
                    contents: [{ role: 'user', parts: parts }],
                    config: {
                        maxOutputTokens: 8192,
                        temperature: 0.2,
                        responseMimeType: 'application/json',
                        skipTTS: true,
                        maxTurns: 1,
                        systemInstruction: hasCustomPrompt
                            ? 'Bạn là tổng đạo diễn dựng phim AI tự vận hành. Trả về JSON { strategy, steps, segments } với sourceVideoIndex và [startTime, endTime] hợp lệ theo đúng thứ tự phát cuối cùng.'
                            : 'Bạn là chuyên gia phân tích thị giác video. Hãy mô tả điện ảnh cho từng khung hình phân cảnh được cung cấp.',
                    } as any,
                });

                let rawText = '';
                if (typeof response === 'string') rawText = response;
                else if ((response as any)?.text)
                    rawText =
                        typeof (response as any).text === 'function'
                            ? (response as any).text()
                            : (response as any).text;
                else if (
                    (response as any)?.candidates?.[0]?.content?.parts?.[0]
                        ?.text
                ) {
                    rawText = (response as any).candidates[0].content.parts[0]
                        .text;
                }

                console.log('[SplitVideoScenesAI] Phản hồi AI:', rawText);
                const cleanText = (rawText || '')
                    .replace(/```json/gi, '')
                    .replace(/```/g, '')
                    .trim();
                let parsed: any = null;
                try {
                    parsed = JSON.parse(cleanText);
                } catch (e) {
                    const sObj = cleanText.indexOf('{');
                    const eObj = cleanText.lastIndexOf('}');
                    const sArr = cleanText.indexOf('[');
                    const eArr = cleanText.lastIndexOf(']');
                    if (sObj >= 0 && eObj > sObj && (sArr < 0 || sObj < sArr)) {
                        try {
                            parsed = JSON.parse(
                                cleanText.substring(sObj, eObj + 1),
                            );
                        } catch (e2) {}
                    }
                    if (!parsed && sArr >= 0 && eArr > sArr) {
                        try {
                            parsed = JSON.parse(
                                cleanText.substring(sArr, eArr + 1),
                            );
                        } catch (e3) {}
                    }
                }
                if (Array.isArray(parsed)) {
                    aiDescriptions = parsed;
                } else if (parsed && typeof parsed === 'object') {
                    if (typeof parsed.strategy === 'string') {
                        aiStrategy = parsed.strategy.trim();
                    }
                    if (Array.isArray(parsed.steps)) {
                        aiSteps = parsed.steps
                            .map((s: any) => String(s || '').trim())
                            .filter(Boolean)
                            .slice(0, 6);
                    }
                    if (Array.isArray(parsed.segments)) {
                        aiDescriptions = parsed.segments;
                    } else if (Array.isArray(parsed.scenes)) {
                        aiDescriptions = parsed.scenes;
                    }
                }
            } catch (aiErr) {
                console.error('[SplitVideoScenesAI] Lỗi gọi AI vision:', aiErr);
            }

            const findSourceMeta = (sIdx: number): SourceVideoMeta => {
                const exact = sources.find((s) => s.sourceVideoIndex === sIdx);
                return exact || sources[0];
            };

            const findNearestFrame = (
                src: SourceVideoMeta,
                relTime: number,
            ): any => {
                const exact = src.naturalScenes.find(
                    (s) => relTime >= s.startTime && relTime <= s.endTime,
                );
                if (exact && src.frames[exact.localIndex]) {
                    return src.frames[exact.localIndex];
                }
                let bestIdx = 0;
                let bestDist = Infinity;
                for (const s of src.naturalScenes) {
                    const d = Math.abs(s.startTime - relTime);
                    if (d < bestDist) {
                        bestDist = d;
                        bestIdx = s.localIndex;
                    }
                }
                return src.frames[bestIdx] || src.frames[0] || null;
            };

            let selectedScenes: Array<{
                sourceVideoIndex: number;
                startTime: number;
                endTime: number;
                prompt: string;
                cameraMovement?: string;
                keyframeIndex?: number;
                role?: string;
                editAction?: string;
                scale?: number;
                muted?: boolean;
            }> = [];
            let usedCustomOrder = false;

            if (hasCustomPrompt && aiDescriptions.length > 0) {
                const orderedSegments: typeof selectedScenes = [];
                for (let i = 0; i < aiDescriptions.length; i++) {
                    const item = aiDescriptions[i];
                    if (!item || typeof item !== 'object') continue;
                    const refGlobalIdx = Number.isFinite(
                        Number(item.sourceIndex),
                    )
                        ? Number(item.sourceIndex)
                        : Number.isFinite(Number(item.index))
                          ? Number(item.index)
                          : -1;
                    const refGlobalScene =
                        refGlobalIdx >= 0 &&
                        refGlobalIdx < allNaturalScenes.length
                            ? allNaturalScenes[refGlobalIdx]
                            : null;

                    const rawSrcVidIdx = Number(item.sourceVideoIndex);
                    const resolvedSrcVidIdx = Number.isFinite(rawSrcVidIdx)
                        ? rawSrcVidIdx
                        : refGlobalScene
                          ? refGlobalScene.sourceVideoIndex
                          : sources[0].sourceVideoIndex;
                    const srcMeta = findSourceMeta(resolvedSrcVidIdx);
                    const srcDur = srcMeta.actualDuration;

                    const rawStart = Number(item.startTime);
                    const rawEnd = Number(item.endTime);
                    const sameSourceAsRef =
                        refGlobalScene &&
                        refGlobalScene.sourceVideoIndex ===
                            srcMeta.sourceVideoIndex;
                    let relStart = Number.isFinite(rawStart)
                        ? rawStart
                        : sameSourceAsRef
                          ? refGlobalScene.startTime
                          : NaN;
                    let relEnd = Number.isFinite(rawEnd)
                        ? rawEnd
                        : sameSourceAsRef
                          ? refGlobalScene.endTime
                          : NaN;

                    if (!Number.isFinite(relStart) || !Number.isFinite(relEnd)) {
                        continue;
                    }

                    relStart = Math.max(0, Math.min(srcDur - 0.3, relStart));
                    relEnd = Math.max(
                        relStart + 0.3,
                        Math.min(srcDur, relEnd),
                    );
                    relStart = Math.round(relStart * 100) / 100;
                    relEnd = Math.round(relEnd * 100) / 100;
                    if (relEnd - relStart < 0.3) continue;

                    const keyframeIdx =
                        refGlobalIdx >= 0 && refGlobalIdx < allFrames.length
                            ? refGlobalIdx
                            : refGlobalScene
                              ? refGlobalScene.globalIndex
                              : 0;

                    const rawScale = Number(item.scale);
                    const safeScale =
                        Number.isFinite(rawScale) && rawScale > 0
                            ? Math.round(
                                  Math.max(1.0, Math.min(1.35, rawScale)) * 100,
                              ) / 100
                            : 1;
                    const safeMuted =
                        typeof item.muted === 'boolean'
                            ? item.muted
                            : Boolean(srcMeta.video.muted);

                    const baseRole = item.role
                        ? String(item.role).trim()
                        : '';
                    const labeledRole = isMultiVideo
                        ? baseRole
                            ? `V${srcMeta.sourceVideoIndex + 1} · ${baseRole}`
                            : `V${srcMeta.sourceVideoIndex + 1} · #${i + 1}`
                        : baseRole;

                    orderedSegments.push({
                        sourceVideoIndex: srcMeta.sourceVideoIndex,
                        startTime: relStart,
                        endTime: relEnd,
                        prompt: item.prompt
                            ? String(item.prompt).trim()
                            : `Cảnh ${i + 1} (${relStart}s - ${relEnd}s)`,
                        cameraMovement: item.cameraMovement
                            ? String(item.cameraMovement).trim()
                            : 'Cinematic shot',
                        keyframeIndex: keyframeIdx,
                        role: labeledRole,
                        editAction: item.editAction
                            ? String(item.editAction).trim()
                            : '',
                        scale: safeScale,
                        muted: safeMuted,
                    });
                }

                if (orderedSegments.length > 0) {
                    // Giữ nguyên thứ tự trộn chéo AI trả về, tuyệt đối không sort lại theo startTime
                    selectedScenes = orderedSegments;
                    usedCustomOrder = true;
                } else {
                    this.toastr.warning(
                        'AI không trả về đoạn hợp lệ theo prompt, hệ thống chuyển sang tách theo chuyển cảnh tự nhiên.',
                    );
                }
            } else if (hasCustomPrompt) {
                this.toastr.warning(
                    'Không phân tích được kết quả theo prompt, hệ thống chuyển sang tách theo chuyển cảnh tự nhiên.',
                );
            }

            if (selectedScenes.length === 0) {
                selectedScenes = allNaturalScenes.map((sc, i) => {
                    const srcMeta = findSourceMeta(sc.sourceVideoIndex);
                    const desc =
                        aiDescriptions.find(
                            (d) => Number(d?.index) === sc.globalIndex,
                        ) ||
                        aiDescriptions[
                            Math.min(
                                Math.max(0, aiDescriptions.length - 1),
                                Math.floor(
                                    (i / Math.max(1, allNaturalScenes.length)) *
                                        aiDescriptions.length,
                                ),
                            )
                        ];
                    return {
                        sourceVideoIndex: sc.sourceVideoIndex,
                        startTime: sc.startTime,
                        endTime: sc.endTime,
                        prompt: desc?.prompt
                            ? String(desc.prompt).trim()
                            : `Phân cảnh ${i + 1}: ${srcMeta.video.prompt || 'Đoạn video gốc'} (${sc.startTime}s - ${sc.endTime}s)`,
                        cameraMovement: desc?.cameraMovement
                            ? String(desc.cameraMovement).trim()
                            : 'Cinematic shot',
                        keyframeIndex: sc.globalIndex,
                        role: isMultiVideo
                            ? `V${sc.sourceVideoIndex + 1} · #${i + 1}`
                            : '',
                        scale: 1,
                        muted: Boolean(srcMeta.video.muted),
                    };
                });
            }

            this.processingStatusMessage = usedCustomOrder
                ? `AI đã lập kế hoạch và chọn ${selectedScenes.length} đoạn${isMultiVideo ? ` từ ${activeSourceCount} video` : ''}. Đang băm thành từng mảnh...`
                : 'AI đã phân tích xong. FFmpeg đang băm video thành các clip phân cảnh kèm âm thanh...';
            this.updateAiSwarmPhase('cut', {
                selectedCount: selectedScenes.length,
                plannedScenes: selectedScenes,
                frames: allFrames,
                strategy:
                    aiStrategy ||
                    (usedCustomOrder
                        ? `Băm ${selectedScenes.length} mảnh${isMultiVideo ? ` từ ${activeSourceCount} video nguồn` : ''}, trộn chéo và tinh chỉnh theo prompt.`
                        : `Tách tự động ${selectedScenes.length} phân cảnh tự nhiên và gắn mô tả điện ảnh.`),
                steps:
                    aiSteps.length > 0
                        ? aiSteps
                        : usedCustomOrder
                          ? [
                                isMultiVideo
                                    ? `Băm mảnh từ ${activeSourceCount} video trên Track ${finalTrackIndex + 1}`
                                    : 'Băm video gốc thành nhiều mảnh nhỏ',
                                'Đưa các mảnh lên bàn phân loại',
                                'Bê lắp ráp chéo theo thứ tự AI đề xuất',
                                'Chọn từng đoạn và tinh chỉnh thông số',
                            ]
                          : [
                                'Băm theo mốc chuyển cảnh FFmpeg',
                                'Tạo ảnh đại diện từng mảnh',
                                'Lắp ráp nối liền mạch trên track',
                                'Gắn prompt mô tả cho từng cảnh',
                            ],
                statusText: usedCustomOrder
                    ? `Đang băm ${selectedScenes.length} mảnh${isMultiVideo ? ` từ ${activeSourceCount} video` : ''} theo kế hoạch AI`
                    : `Đang băm thành ${selectedScenes.length} phân cảnh tự nhiên`,
                totalDuration: totalCombinedDuration,
            });
            this.cd.detectChanges();

            // 3. Cắt FFmpeg theo từng video nguồn và ánh xạ về đúng thứ tự trộn chéo cuối cùng
            const cutClips: any[] = new Array(selectedScenes.length).fill(null);
            const groupedBySource = new Map<
                number,
                Array<{ outputIndex: number; sc: (typeof selectedScenes)[number] }>
            >();
            selectedScenes.forEach((sc, outputIndex) => {
                const list = groupedBySource.get(sc.sourceVideoIndex) || [];
                list.push({ outputIndex, sc });
                groupedBySource.set(sc.sourceVideoIndex, list);
            });

            for (const [srcIdx, items] of groupedBySource.entries()) {
                const srcMeta = findSourceMeta(srcIdx);
                const scenesForFfmpeg = items.map(({ sc }) => ({
                    startTime:
                        Math.round((srcMeta.clipTrimStart + sc.startTime) * 100) /
                        100,
                    endTime:
                        Math.round((srcMeta.clipTrimStart + sc.endTime) * 100) /
                        100,
                    prompt: sc.prompt,
                }));
                try {
                    const splitRes = await electron.invoke(
                        'split-video-clips-ffmpeg',
                        {
                            videoPath: srcMeta.cleanPath,
                            scenes: scenesForFfmpeg,
                        },
                    );
                    items.forEach(({ outputIndex }, localIdx) => {
                        cutClips[outputIndex] =
                            splitRes?.clips?.[localIdx] || null;
                    });
                } catch (cutErr) {
                    console.warn(
                        `[SplitVideoScenesAI] Cắt video #${srcIdx + 1} bằng FFmpeg thất bại, dùng clip tham chiếu:`,
                        cutErr,
                    );
                }
            }

            // 4. Tạo các khối video blocks nối tiếp nhau theo đúng thứ tự trộn chéo và giữ nguyên trackIndex
            const newVideoBlocks: any[] = [];
            let cursor = groupStartTime;
            for (let i = 0; i < selectedScenes.length; i++) {
                const sc = selectedScenes[i];
                const srcMeta = findSourceMeta(sc.sourceVideoIndex);
                const scDur = Math.max(
                    0.3,
                    Math.round((sc.endTime - sc.startTime) * 100) / 100,
                );
                const clipObj = cutClips[i];
                const blockDur = clipObj
                    ? Number(clipObj.duration) || scDur
                    : scDur;
                const blockStart = Math.round(cursor * 100) / 100;
                cursor += blockDur;

                let chosenThumbUrl =
                    clipObj?.imageUrl || srcMeta.video.imageUrl || null;
                if (!chosenThumbUrl) {
                    const targetFrame =
                        allFrames[sc.keyframeIndex ?? 0] ||
                        findNearestFrame(srcMeta, sc.startTime);
                    if (targetFrame && targetFrame.url) {
                        chosenThumbUrl = targetFrame.url;
                    }
                }

                newVideoBlocks.push({
                    id: Date.now() + i,
                    trackIndex: finalTrackIndex,
                    videoUrl: clipObj?.videoUrl || srcMeta.video.videoUrl,
                    imageUrl: chosenThumbUrl,
                    prompt: sc.prompt || `Phân cảnh ${i + 1}`,
                    cameraMovement: sc.cameraMovement || '',
                    startTime: blockStart,
                    duration: blockDur,
                    maxDuration: clipObj
                        ? blockDur
                        : srcMeta.originalMaxDuration,
                    trimStart: clipObj
                        ? 0
                        : Math.round(
                              (srcMeta.clipTrimStart + sc.startTime) * 100,
                          ) / 100,
                    trimEnd: clipObj
                        ? blockDur
                        : Math.round(
                              (srcMeta.clipTrimStart + sc.endTime) * 100,
                          ) / 100,
                    muted: Boolean(srcMeta.video.muted),
                    scale: 1,
                    isAiSplitScene: true,
                    sceneIndex: i + 1,
                    _aiAssembling: true,
                });
            }

            // 5. Loại bỏ toàn bộ các video nguồn trong phạm vi đã chọn, chèn slot mới nối tiếp và dồn khít các clip phía sau cùng track (nếu còn)
            let targetStartIdx = 0;
            if (scene && scene.videos && Array.isArray(scene.videos)) {
                const targetSet = new Set(targetClips);
                const firstOrigIdx = scene.videos.findIndex((v: any) =>
                    targetSet.has(v),
                );
                const remaining = scene.videos.filter(
                    (v: any) => !targetSet.has(v),
                );
                if (firstOrigIdx >= 0) {
                    targetStartIdx = scene.videos
                        .slice(0, firstOrigIdx)
                        .filter((v: any) => !targetSet.has(v)).length;
                } else {
                    targetStartIdx = 0;
                }

                const delta = Math.round((cursor - oldGroupEnd) * 100) / 100;
                if (Math.abs(delta) > 0.01) {
                    for (const rem of remaining) {
                        if (
                            (Number(rem?.trackIndex) || 0) === finalTrackIndex &&
                            (Number(rem?.startTime) || 0) >= oldGroupEnd - 0.05
                        ) {
                            rem.startTime = Math.max(
                                cursor,
                                Math.round(
                                    ((Number(rem.startTime) || 0) + delta) *
                                        100,
                                ) / 100,
                            );
                        }
                    }
                }

                remaining.splice(targetStartIdx, 0, ...newVideoBlocks);
                scene.videos = remaining;
            }

            this.cd.markForCheck();
            this.cd.detectChanges();

            // 6. Diễn hoạt thật: AI bê từng mảnh lắp vào slot -> tự tìm tới từng đoạn để select & chỉnh sửa
            const swarmToken = this.aiSwarmAbortToken;
            try {
                await this.runAiAssembleChoreography(
                    sceneIdx,
                    targetStartIdx,
                    newVideoBlocks,
                    selectedScenes,
                    swarmToken,
                );
                await this.runAiSelectAndEditChoreography(
                    sceneIdx,
                    targetStartIdx,
                    newVideoBlocks,
                    selectedScenes,
                    Boolean(targetClips[0]?.muted),
                    swarmToken,
                );
            } finally {
                for (let i = 0; i < newVideoBlocks.length; i++) {
                    const blk = newVideoBlocks[i];
                    const sc = selectedScenes[i];
                    delete blk._aiAssembling;
                    if (sc) {
                        if (typeof sc.scale === 'number' && sc.scale > 0) {
                            blk.scale = sc.scale;
                        }
                        if (typeof sc.muted === 'boolean') {
                            blk.muted = sc.muted;
                        }
                    }
                }
            }

            // 7. Cập nhật dữ liệu & Timeline chính thức
            this.normalizeData();
            this.saveData(true);
            this.cd.markForCheck();
            this.cd.detectChanges();
            setTimeout(() => {
                this.updateLines();
                this.initWaveSurfers();
                this.cd.detectChanges();
            }, 200);

            splitCompleted = true;
            this.completeAiSwarm(
                newVideoBlocks.length,
                usedCustomOrder
                    ? `Hoàn tất! Đã trộn & lắp ráp ${newVideoBlocks.length} đoạn${isMultiVideo ? ` từ ${activeSourceCount} video` : ''}`
                    : `Hoàn tất! Đã băm & lắp ráp ${newVideoBlocks.length} phân cảnh`,
            );

            this.toastr.success(
                isMultiVideo && usedCustomOrder
                    ? `AI đã băm và trộn chéo ${activeSourceCount} video thành ${newVideoBlocks.length} đoạn trên Track ${finalTrackIndex + 1}!`
                    : usedCustomOrder
                      ? `AI đã tách và sắp xếp lại thành ${newVideoBlocks.length} đoạn theo yêu cầu prompt!`
                      : `AI đã phân tích và chia thành ${newVideoBlocks.length} phân cảnh chi tiết!`,
                usedCustomOrder
                    ? 'Tách cảnh & sắp xếp thành công'
                    : 'Bóc tách phân cảnh thành công',
                { timeOut: 7000 },
            );
        } catch (err: any) {
            console.error('[SplitVideoScenesAI] Lỗi:', err);
            this.toastr.error(
                'Lỗi khi bóc tách phân cảnh video: ' + (err?.message || err),
            );
        } finally {
            if (!splitCompleted) {
                this.stopAiSwarm(true);
            }
            for (const clip of targetClips) {
                clip.isAnalyzingScenes = false;
            }
            this.isProcessing = false;
            this.processingStatusTitle = '';
            this.processingStatusMessage = '';
            this.cd.detectChanges();
        }
    }

    private formatAiSwarmTime(sec: number): string {
        const s = Math.max(0, Math.floor(sec || 0));
        const m = Math.floor(s / 60);
        const r = s % 60;
        return `${m.toString().padStart(2, '0')}:${r.toString().padStart(2, '0')}`;
    }

    private measureAiSwarmRegions() {
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 720;

        let previewRect = {
            left: Math.round(vw * 0.16),
            top: Math.round(vh * 0.12),
            width: Math.round(vw * 0.66),
            height: Math.round(vh * 0.58),
        };
        const previewEl = this.mainVideoPlayer?.nativeElement;
        if (previewEl) {
            const r = previewEl.getBoundingClientRect();
            if (r.width > 120 && r.height > 80) {
                let left = r.left;
                let top = r.top;
                let width = r.width;
                let height = r.height;
                const vwNat = previewEl.videoWidth || 0;
                const vhNat = previewEl.videoHeight || 0;
                if (vwNat > 0 && vhNat > 0) {
                    const boxAspect = r.width / r.height;
                    const vidAspect = vwNat / vhNat;
                    if (vidAspect > boxAspect) {
                        height = r.width / vidAspect;
                        top = r.top + (r.height - height) / 2;
                    } else {
                        width = r.height * vidAspect;
                        left = r.left + (r.width - width) / 2;
                    }
                }
                previewRect = {
                    left: Math.round(left),
                    top: Math.round(top),
                    width: Math.round(width),
                    height: Math.round(height),
                };
            }
        }

        const scrollEl = document.getElementById('timeline-scroll-container');
        const scrollRect = scrollEl ? scrollEl.getBoundingClientRect() : null;
        let trackRect = {
            left: Math.round(vw * 0.08),
            top: Math.round(vh * 0.8),
            width: Math.round(vw * 0.88),
            height: 76,
        };
        const blockEl = this.aiSwarmBlockId
            ? document.getElementById(this.aiSwarmBlockId)
            : null;
        const trackEl = document.getElementById(
            `timeline-track-video-${this.aiSwarmTrackIndex}`,
        );
        const rawTrackRect =
            blockEl && blockEl.getBoundingClientRect().width > 40
                ? blockEl.getBoundingClientRect()
                : trackEl
                  ? trackEl.getBoundingClientRect()
                  : null;
        if (rawTrackRect && rawTrackRect.height > 20) {
            const minL = scrollRect ? scrollRect.left + 4 : 8;
            const maxR = scrollRect ? scrollRect.right - 8 : vw - 16;
            const clampedL = Math.max(minL, Math.round(rawTrackRect.left));
            const clampedR = Math.min(maxR, Math.round(rawTrackRect.right));
            const safeWidth =
                clampedR - clampedL > 60
                    ? clampedR - clampedL
                    : Math.max(120, Math.round(maxR - minL));
            trackRect = {
                left: clampedR - clampedL > 60 ? clampedL : Math.round(minL),
                top: Math.round(rawTrackRect.top + 4),
                width: safeWidth,
                height: Math.max(54, Math.round(rawTrackRect.height - 8)),
            };
        }

        const mediaRect = {
            left: 16,
            top: Math.max(108, previewRect.top),
            width: Math.min(200, Math.max(120, Math.round(vw * 0.14))),
            height: Math.max(160, Math.round(previewRect.height * 0.92)),
        };

        this.aiSwarmPreviewRect = previewRect;
        this.aiSwarmTrackRect = trackRect;
        return { vw, vh, previewRect, trackRect, mediaRect };
    }

    private clampPointInRect(
        rect: { left: number; top: number; width: number; height: number },
        x: number,
        y: number,
        padRight = 180,
        padBottom = 36,
    ): { x: number; y: number } {
        const minX = rect.left + 12;
        const maxX = Math.max(minX, rect.left + rect.width - padRight);
        const minY = rect.top + 12;
        const maxY = Math.max(minY, rect.top + rect.height - padBottom);
        return {
            x: Math.round(Math.max(minX, Math.min(maxX, x))),
            y: Math.round(Math.max(minY, Math.min(maxY, y))),
        };
    }

    private blockAiUserInteraction(event: Event) {
        event.preventDefault();
        event.stopPropagation();
    }

    private seekAiPreviewVideo(relTime: number) {
        const clampedRel = Math.max(
            0,
            Math.min(Math.max(0.1, this.aiSwarmClipDuration), relTime),
        );
        this.currentTimelineTime =
            Math.round((this.aiSwarmVideoStart + clampedRel) * 100) / 100;
        const vidEl = this.mainVideoPlayer?.nativeElement;
        if (vidEl) {
            try {
                vidEl.pause();
                vidEl.currentTime = Math.max(
                    0,
                    this.aiSwarmClipTrimStart + clampedRel,
                );
            } catch (e) {}
        }
    }

    private startAiSwarm(
        sceneIdx: number,
        vIdx: number,
        trackIndex: number,
        hasCustomPrompt: boolean,
        clipTrimStart: number = 0,
        clipDuration: number = 10,
        videoStart: number = 0,
        isMultiVideo: boolean = false,
    ) {
        this.stopAiSwarm(true);
        this.aiSwarmTrackIndex = trackIndex;
        this.aiSwarmBlockId = isMultiVideo ? '' : `video_${sceneIdx}_${vIdx}`;
        this.aiSwarmClipTrimStart = clipTrimStart;
        this.aiSwarmClipDuration = Math.max(0.1, clipDuration);
        this.aiSwarmVideoStart = videoStart;
        this.aiSwarmFrames = [];
        this.aiSwarmNaturalScenes = [];
        this.aiSwarmLiveFrame = null;
        this.aiSwarmHasCustomPrompt = hasCustomPrompt;
        this.aiSwarmSceneCount = 0;
        this.aiSwarmSelectedCount = 0;
        this.aiSwarmPlannedScenes = [];
        this.aiSwarmSlices = [];
        this.aiSwarmGhostCards = [];
        this.aiSwarmTick = 0;
        this.aiSwarmFading = false;
        this.aiSwarmPhase = 'detect';
        this.aiSwarmStatusText = hasCustomPrompt
            ? 'Đang xem video & quét khung hình để chuẩn bị lập kế hoạch...'
            : 'Đang xem video & quét chuyển cảnh tự nhiên...';
        this.aiSwarmActive = true;
        this.seekAiPreviewVideo(0);

        const { previewRect, trackRect } = this.measureAiSwarmRegions();
        const visionInit = this.clampPointInRect(
            previewRect,
            previewRect.left + previewRect.width * 0.28,
            previewRect.top + previewRect.height * 0.35,
            190,
            40,
        );
        const directorInit = this.clampPointInRect(
            previewRect,
            previewRect.left + previewRect.width * 0.56,
            previewRect.top + previewRect.height * 0.56,
            210,
            40,
        );
        const cutterInit = this.clampPointInRect(
            trackRect,
            trackRect.left + trackRect.width * 0.14,
            trackRect.top + trackRect.height * 0.5,
            175,
            30,
        );
        const arrangerInit = this.clampPointInRect(
            trackRect,
            trackRect.left + trackRect.width * 0.72,
            trackRect.top + trackRect.height * 0.42,
            210,
            30,
        );
        this.aiSwarmCursors = [
            {
                id: 'vision',
                name: 'Quét khung',
                color: '#38bdf8',
                x: visionInit.x,
                y: visionInit.y,
                action: 'Quét chuyển cảnh...',
                clicking: false,
                visible: true,
            },
            {
                id: 'director',
                name: 'Đạo diễn AI',
                color: '#a855f7',
                x: directorInit.x,
                y: directorInit.y,
                action: hasCustomPrompt
                    ? 'Đang nghĩ chiến lược...'
                    : 'Chuẩn bị phân tích',
                clicking: false,
                visible: true,
            },
            {
                id: 'cutter',
                name: 'Cắt & Băm',
                color: '#10b981',
                x: cutterInit.x,
                y: cutterInit.y,
                action: 'Dò mốc băm clip...',
                clicking: false,
                visible: true,
            },
            {
                id: 'arranger',
                name: 'Lắp ráp & Sửa',
                color: '#f59e0b',
                x: arrangerInit.x,
                y: arrangerInit.y,
                action: 'Chuẩn bị bàn phân loại',
                clicking: false,
                visible: true,
            },
        ];
        this.aiSwarmStrategy = '';
        this.aiSwarmPlanSteps = [];
        this.aiSwarmActiveStepIndex = 0;
        this.aiSwarmTrayRect = null;
        this.aiSwarmHighlightRect = null;

        this.aiSwarmTimer = setInterval(() => this.stepAiSwarm(), 620);
    }

    private sleepAi(ms: number, token: number): Promise<boolean> {
        return new Promise((resolve) => {
            if (!this.aiSwarmActive || token !== this.aiSwarmAbortToken) {
                resolve(false);
                return;
            }
            const timer = setTimeout(() => {
                resolve(
                    this.aiSwarmActive && token === this.aiSwarmAbortToken,
                );
            }, ms);
            // Keep reference in case immediate stop runs before timeout
            if (!this.aiSwarmActive) {
                clearTimeout(timer);
                resolve(false);
            }
        });
    }

    private setAiCursor(
        id: string,
        x: number,
        y: number,
        action: string,
        clicking = false,
    ) {
        const c = this.aiSwarmCursors.find((item) => item.id === id);
        if (!c) return;
        c.x = Math.round(x);
        c.y = Math.round(y);
        c.action = action;
        c.clicking = clicking;
    }

    private updateAiSwarmPhase(
        phase: 'detect' | 'analyze' | 'cut' | 'assemble' | 'edit' | 'done',
        opts: {
            statusText?: string;
            sceneCount?: number;
            selectedCount?: number;
            strategy?: string;
            steps?: string[];
            frames?: any[];
            relativeScenes?: Array<{
                startTime: number;
                endTime: number;
                sourceVideoIndex?: number;
            }>;
            plannedScenes?: Array<{
                startTime: number;
                endTime: number;
                prompt?: string;
                keyframeIndex?: number;
                role?: string;
                editAction?: string;
                scale?: number;
                muted?: boolean;
            }>;
            totalDuration?: number;
        },
    ) {
        if (!this.aiSwarmActive) return;
        this.aiSwarmPhase = phase;
        if (opts.statusText) this.aiSwarmStatusText = opts.statusText;
        if (opts.strategy) this.aiSwarmStrategy = opts.strategy;
        if (opts.steps?.length) {
            this.aiSwarmPlanSteps = opts.steps;
            this.aiSwarmActiveStepIndex = 0;
        }
        if (typeof opts.sceneCount === 'number') {
            this.aiSwarmSceneCount = opts.sceneCount;
        }
        if (typeof opts.selectedCount === 'number') {
            this.aiSwarmSelectedCount = opts.selectedCount;
        }
        if (opts.plannedScenes) {
            this.aiSwarmPlannedScenes = opts.plannedScenes;
        }

        const { trackRect } = this.measureAiSwarmRegions();
        const totalDur = Math.max(0.1, Number(opts.totalDuration) || 1);

        if (phase === 'analyze' && opts.relativeScenes?.length) {
            const src = opts.relativeScenes;
            this.aiSwarmNaturalScenes = src;
            this.aiSwarmFrames = opts.frames || [];
            this.aiSwarmClipDuration = totalDur;
            const maxSlices = Math.min(28, src.length);
            const slices: typeof this.aiSwarmSlices = [];
            for (let i = 0; i < maxSlices; i++) {
                const sc = src[Math.floor((i / maxSlices) * src.length)];
                const ratio = Math.max(0, Math.min(1, sc.startTime / totalDur));
                slices.push({
                    leftPx: Math.round(ratio * trackRect.width),
                    active: i % 3 === 0,
                    color: i % 2 === 0 ? 'rgba(192,132,252,0.75)' : 'rgba(56,189,248,0.7)',
                });
            }
            this.aiSwarmSlices = slices;
        }

        if (phase === 'cut' && opts.plannedScenes?.length) {
            this.aiSwarmLiveFrame = null;
            const src = opts.plannedScenes;
            const frames = opts.frames || [];
            const maxSlices = Math.min(28, src.length);
            this.aiSwarmSlices = Array.from({ length: maxSlices }, (_, i) => {
                const ratio = (i + 0.5) / maxSlices;
                return {
                    leftPx: Math.round(ratio * trackRect.width),
                    active: true,
                    color: i % 2 === 0 ? 'rgba(52,211,153,0.72)' : 'rgba(251,191,36,0.68)',
                };
            });

            // Thiết lập khay bàn phân loại mảnh ngay phía trên timeline
            const trayWidth = Math.min(
                Math.max(380, trackRect.width),
                window.innerWidth - 32,
            );
            const trayLeft = Math.max(
                16,
                Math.min(
                    window.innerWidth - trayWidth - 16,
                    Math.round(trackRect.left),
                ),
            );
            const trayTop = Math.max(120, trackRect.top - 106);
            this.aiSwarmTrayRect = {
                left: trayLeft,
                top: trayTop,
                width: trayWidth,
            };

            const palette = ['#38bdf8', '#a855f7', '#10b981', '#f59e0b'];
            const cardCount = Math.min(8, src.length);
            this.aiSwarmGhostCards = Array.from({ length: cardCount }, (_, i) => {
                const sc = src[i];
                const kf = frames[sc.keyframeIndex ?? 0];
                const tag =
                    sc.role ||
                    (this.aiSwarmHasCustomPrompt && i === 0
                        ? 'Hook'
                        : `Mảnh #${i + 1}`);
                const startX = Math.round(
                    trackRect.left +
                        (trackRect.width * (i + 0.5)) / Math.max(1, cardCount) -
                        58,
                );
                return {
                    id: i,
                    label: tag,
                    range: `${this.formatAiSwarmTime(sc.startTime)}-${this.formatAiSwarmTime(sc.endTime)}`,
                    thumbUrl: kf?.url || null,
                    role: sc.role || '',
                    x: startX,
                    y: Math.round(trackRect.top + 8),
                    color: palette[i % palette.length],
                    opacity: 0.98,
                    scale: 0.85,
                    rotate: i % 2 === 0 ? -3 : 3,
                    carrying: false,
                    carriedBy: null,
                };
            });
        }

        this.stepAiSwarm();
    }

    private stepAiSwarm() {
        if (!this.aiSwarmActive) return;
        this.aiSwarmTick++;
        const t = this.aiSwarmTick;
        const { previewRect, trackRect } = this.measureAiSwarmRegions();

        if (this.aiSwarmPhase === 'detect') {
            const scanRatio = (t * 0.14) % 0.96;
            const relTime = scanRatio * this.aiSwarmClipDuration;
            this.seekAiPreviewVideo(relTime);
            const vp = this.clampPointInRect(
                previewRect,
                previewRect.left + previewRect.width * (0.12 + ((t * 0.23) % 0.58)),
                previewRect.top + previewRect.height * (0.16 + ((t * 0.29) % 0.58)),
                190,
                40,
            );
            const dp = this.clampPointInRect(
                previewRect,
                previewRect.left + previewRect.width * (0.24 + ((t * 0.19) % 0.52)),
                previewRect.top + previewRect.height * (0.22 + ((t * 0.31) % 0.54)),
                220,
                40,
            );
            const cp = this.clampPointInRect(
                trackRect,
                trackRect.left + trackRect.width * scanRatio,
                trackRect.top + trackRect.height * 0.52,
                175,
                30,
            );
            const ap = this.clampPointInRect(
                trackRect,
                trackRect.left + trackRect.width * (0.45 + ((t * 0.13) % 0.4)),
                trackRect.top + trackRect.height * 0.36,
                220,
                30,
            );
            this.setAiCursor(
                'vision',
                vp.x,
                vp.y,
                `Đang xem ${this.formatAiSwarmTime(relTime)}`,
                t % 2 === 0,
            );
            this.setAiCursor(
                'director',
                dp.x,
                dp.y,
                this.aiSwarmHasCustomPrompt
                    ? 'Phân tích yêu cầu prompt'
                    : 'Nhận diện bố cục cảnh',
                t % 3 === 0,
            );
            this.setAiCursor(
                'cutter',
                cp.x,
                cp.y,
                `Dò mốc ${this.formatAiSwarmTime(relTime)}`,
                t % 2 === 1,
            );
            this.setAiCursor(
                'arranger',
                ap.x,
                ap.y,
                'Chờ dữ liệu khung hình',
                false,
            );
        } else if (this.aiSwarmPhase === 'analyze') {
            const total = Math.max(1, this.aiSwarmSceneCount);
            const sceneIdxCur = t % total;
            const idx = sceneIdxCur + 1;
            const curSc = this.aiSwarmNaturalScenes[sceneIdxCur];
            const curFrame = this.aiSwarmFrames[sceneIdxCur];
            if (curSc) {
                this.seekAiPreviewVideo(curSc.startTime);
            }
            if (curFrame?.url) {
                const srcPrefix =
                    typeof curSc?.sourceVideoIndex === 'number' &&
                    this.aiSwarmBlockId === ''
                        ? `V${curSc.sourceVideoIndex + 1} · `
                        : '';
                this.aiSwarmLiveFrame = {
                    url: curFrame.url,
                    label: `AI đang xem ${srcPrefix}cảnh #${idx}/${total}`,
                    time: this.formatAiSwarmTime(curSc?.startTime || 0),
                };
            }
            const ratio = curSc
                ? Math.max(
                      0.03,
                      Math.min(
                          0.94,
                          curSc.startTime /
                              Math.max(0.1, this.aiSwarmClipDuration),
                      ),
                  )
                : ((t * 0.17) % 0.88) + 0.04;
            const vp = this.clampPointInRect(
                previewRect,
                previewRect.left + previewRect.width * (0.1 + ((t * 0.25) % 0.6)),
                previewRect.top + previewRect.height * (0.16 + ((t * 0.27) % 0.56)),
                220,
                44,
            );
            const dp = this.clampPointInRect(
                previewRect,
                previewRect.left + previewRect.width * (0.2 + ((t * 0.18) % 0.52)),
                previewRect.top + previewRect.height * (0.26 + ((t * 0.23) % 0.48)),
                220,
                44,
            );
            const cp = this.clampPointInRect(
                trackRect,
                trackRect.left + trackRect.width * ratio,
                trackRect.top + trackRect.height * 0.5,
                215,
                30,
            );
            const ap = this.clampPointInRect(
                trackRect,
                trackRect.left + trackRect.width * ((ratio + 0.22) % 0.85),
                trackRect.top + trackRect.height * 0.28,
                210,
                30,
            );
            this.setAiCursor(
                'vision',
                vp.x,
                vp.y,
                `Xem cảnh #${idx}/${total} (${this.formatAiSwarmTime(curSc?.startTime || 0)})`,
                true,
            );
            this.setAiCursor(
                'director',
                dp.x,
                dp.y,
                this.aiSwarmHasCustomPrompt
                    ? t % 3 === 0
                        ? 'Tự nghĩ cấu trúc Hook'
                        : t % 3 === 1
                          ? 'Lọc bỏ cảnh dư'
                          : 'Lập kế hoạch chỉnh sửa'
                    : `Viết mô tả góc quay #${idx}`,
                t % 2 === 0,
            );
            this.setAiCursor(
                'cutter',
                cp.x,
                cp.y,
                `Đánh dấu ${this.aiSwarmSlices.length} đường băm`,
                t % 3 === 0,
            );
            this.setAiCursor(
                'arranger',
                ap.x,
                ap.y,
                'Chuẩn bị thứ tự mới',
                false,
            );
            this.aiSwarmSlices = this.aiSwarmSlices.map((sl, i) => ({
                ...sl,
                active: (i + t) % 4 === 0,
            }));
        } else if (this.aiSwarmPhase === 'cut') {
            const total = Math.max(
                1,
                this.aiSwarmSelectedCount || this.aiSwarmPlannedScenes.length,
            );
            const clipNum = (t % total) + 1;
            const slotRatio = ((t % Math.max(1, total)) + 0.5) / Math.max(1, total);
            const tray = this.aiSwarmTrayRect || {
                left: trackRect.left,
                top: Math.max(120, trackRect.top - 106),
                width: Math.max(380, trackRect.width),
            };
            const trayBox = { ...tray, height: 96 };

            if (this.aiSwarmPlanSteps.length > 0) {
                this.aiSwarmActiveStepIndex = t % this.aiSwarmPlanSteps.length;
            }

            const cp = this.clampPointInRect(
                trackRect,
                trackRect.left + trackRect.width * slotRatio,
                trackRect.top + trackRect.height * 0.48,
                190,
                30,
            );
            const ap = this.clampPointInRect(
                trayBox,
                tray.left + tray.width * (0.08 + ((t * 0.17) % 0.72)),
                tray.top + 48,
                225,
                30,
            );
            const vp = this.clampPointInRect(
                previewRect,
                previewRect.left + previewRect.width * (0.14 + ((t * 0.21) % 0.54)),
                previewRect.top + previewRect.height * (0.18 + ((t * 0.23) % 0.56)),
                195,
                40,
            );
            const dp = this.clampPointInRect(
                previewRect,
                previewRect.left + previewRect.width * (0.28 + ((t * 0.18) % 0.46)),
                previewRect.top + previewRect.height * (0.3 + ((t * 0.19) % 0.44)),
                190,
                40,
            );

            this.setAiCursor(
                'cutter',
                cp.x,
                cp.y,
                `Băm mảnh #${clipNum}/${total}`,
                true,
            );
            this.setAiCursor(
                'arranger',
                ap.x,
                ap.y,
                'Xếp mảnh lên bàn phân loại',
                t % 2 === 0,
            );
            this.setAiCursor(
                'vision',
                vp.x,
                vp.y,
                `Chụp thumbnail #${clipNum}`,
                t % 3 === 0,
            );
            this.setAiCursor(
                'director',
                dp.x,
                dp.y,
                this.aiSwarmHasCustomPrompt
                    ? `Rà soát mảnh #${clipNum}`
                    : 'Kiểm tra nối cảnh',
                false,
            );

            // Bật từng mảnh video văng từ timeline lên khay bàn phân loại phía trên
            const cardCount = this.aiSwarmGhostCards.length;
            if (cardCount > 0) {
                const perRow = Math.max(1, Math.min(cardCount, Math.floor(tray.width / 138)));
                const spacingX = tray.width / Math.max(1, perRow);
                this.aiSwarmGhostCards = this.aiSwarmGhostCards.map((card, i) => {
                    const lifted = (t + i) % (cardCount + 2) >= 1;
                    if (!lifted) return card;
                    const col = i % perRow;
                    const row = Math.floor(i / perRow);
                    return {
                        ...card,
                        x: Math.round(tray.left + col * spacingX + 8),
                        y: Math.round(tray.top + 28 + row * 46),
                        scale: 0.96,
                        rotate: ((i % 3) - 1) * 2,
                        opacity: 0.98,
                    };
                });
            }

            this.aiSwarmSlices = this.aiSwarmSlices.map((sl, i) => ({
                ...sl,
                active: i <= Math.floor(((t % 7) / 6) * this.aiSwarmSlices.length),
            }));
        }

        try {
            this.cd.detectChanges();
        } catch (e) {}
    }

    private getSlotRectForIndex(
        sceneIdx: number,
        slotIdx: number,
        total: number,
        positionIdx: number,
    ): { left: number; top: number; width: number; height: number } {
        const scrollEl = document.getElementById('timeline-scroll-container');
        const scrollRect = scrollEl ? scrollEl.getBoundingClientRect() : null;
        const el = document.getElementById(`video_${sceneIdx}_${slotIdx}`);
        if (el) {
            const r = el.getBoundingClientRect();
            const minL = scrollRect ? scrollRect.left + 8 : 16;
            const maxR = scrollRect ? scrollRect.right - 20 : window.innerWidth - 24;
            if (r.width > 6 && r.height > 12) {
                const clampedL = Math.max(minL, Math.min(maxR - 24, r.left));
                const clampedW = Math.max(
                    24,
                    Math.min(maxR - clampedL, r.width),
                );
                return {
                    left: Math.round(clampedL),
                    top: Math.round(r.top),
                    width: Math.round(clampedW),
                    height: Math.round(r.height),
                };
            }
        }
        const { trackRect } = this.measureAiSwarmRegions();
        const w = Math.max(36, Math.round(trackRect.width / Math.max(1, total)));
        return {
            left: Math.round(
                trackRect.left +
                    Math.min(
                        trackRect.width - w,
                        Math.max(0, positionIdx * w),
                    ),
            ),
            top: Math.round(trackRect.top),
            width: w,
            height: Math.round(trackRect.height),
        };
    }

    private async runAiAssembleChoreography(
        sceneIdx: number,
        targetStartIdx: number,
        newVideoBlocks: any[],
        selectedScenes: Array<{
            startTime: number;
            endTime: number;
            role?: string;
            editAction?: string;
        }>,
        token: number,
    ) {
        if (!this.aiSwarmActive || token !== this.aiSwarmAbortToken) return;
        if (this.aiSwarmTimer) {
            clearInterval(this.aiSwarmTimer);
            this.aiSwarmTimer = null;
        }

        this.aiSwarmPhase = 'assemble';
        this.aiSwarmActiveStepIndex = Math.min(
            Math.max(0, this.aiSwarmPlanSteps.length - 2),
            2,
        );
        this.aiSwarmStatusText = `AI đang bê từng mảnh lắp ráp thành video mới (${newVideoBlocks.length} đoạn)...`;

        const { trackRect } = this.measureAiSwarmRegions();
        const trayWidth = Math.min(
            Math.max(380, trackRect.width),
            window.innerWidth - 32,
        );
        const trayLeft = Math.max(
            16,
            Math.min(
                window.innerWidth - trayWidth - 16,
                Math.round(trackRect.left),
            ),
        );
        const trayTop = Math.max(120, trackRect.top - 108);
        this.aiSwarmTrayRect = {
            left: trayLeft,
            top: trayTop,
            width: trayWidth,
        };

        const total = newVideoBlocks.length;
        const palette = ['#f59e0b', '#a855f7', '#10b981', '#38bdf8'];
        const carriers = ['arranger', 'director', 'cutter'];

        // Tạo danh sách các mảnh chờ bê lên bàn phân loại (xáo nhẹ để thể hiện AI chọn & lắp lại theo thứ tự mới)
        const cardCount = Math.min(total, 12);
        const perRow = Math.max(1, Math.min(cardCount, Math.floor(trayWidth / 140)));
        const spacingX = trayWidth / Math.max(1, perRow);
        this.aiSwarmGhostCards = Array.from({ length: cardCount }, (_, i) => {
            const visualIdx = (i * 3 + 1) % cardCount;
            const col = visualIdx % perRow;
            const row = Math.floor(visualIdx / perRow);
            const blk = newVideoBlocks[i];
            const sc = selectedScenes[i];
            return {
                id: i,
                label: sc?.role || `#${i + 1}`,
                range: `${this.formatAiSwarmTime(sc?.startTime || 0)}-${this.formatAiSwarmTime(sc?.endTime || 0)}`,
                thumbUrl: blk?.imageUrl || null,
                role: sc?.role || '',
                x: Math.round(trayLeft + col * spacingX + 8),
                y: Math.round(trayTop + 28 + row * 48),
                color: palette[i % palette.length],
                opacity: 0.98,
                scale: 0.95,
                rotate: ((visualIdx % 3) - 1) * 2,
                carrying: false,
                carriedBy: null,
            };
        });
        this.cd.detectChanges();
        if (!(await this.sleepAi(360, token))) return;

        // Xác định batch size để nhiều con trỏ cùng bê mảnh đồng thời, vừa nhanh vừa ảo diệu
        const batchSize = total > 12 ? 3 : total > 5 ? 2 : 1;
        for (let b = 0; b < total; b += batchSize) {
            const batchIndices: number[] = [];
            for (let k = 0; k < batchSize && b + k < total; k++) {
                batchIndices.push(b + k);
            }

            // Bước A: các con trỏ bay tới mảnh trên bàn phân loại và nhấc lên
            batchIndices.forEach((idx, j) => {
                const cid = carriers[j % carriers.length];
                const card = this.aiSwarmGhostCards[idx % cardCount];
                const blk = newVideoBlocks[idx];
                const sc = selectedScenes[idx];
                if (card) {
                    if (idx >= cardCount) {
                        const visualIdx = (idx * 3 + 1) % cardCount;
                        const col = visualIdx % perRow;
                        const row = Math.floor(visualIdx / perRow);
                        card.x = Math.round(trayLeft + col * spacingX + 8);
                        card.y = Math.round(trayTop + 28 + row * 48);
                        card.thumbUrl = blk?.imageUrl || null;
                        card.range = `${this.formatAiSwarmTime(sc?.startTime || 0)}-${this.formatAiSwarmTime(sc?.endTime || 0)}`;
                        card.label = sc?.role || `#${idx + 1}`;
                        card.role = sc?.role || '';
                    }
                    card.opacity = 0.98;
                    card.carrying = true;
                    card.carriedBy = cid;
                    card.scale = 1.07;
                    card.rotate = j % 2 === 0 ? -3 : 3;
                    this.setAiCursor(
                        cid,
                        card.x + 28,
                        card.y + 16,
                        `Nhấc ${sc?.role || 'mảnh #' + (idx + 1)}`,
                        true,
                    );
                }
            });
            this.setAiCursor(
                'vision',
                trayLeft + trayWidth * 0.85,
                trayTop + 20,
                `Còn ${Math.max(0, total - b)} mảnh chưa lắp`,
                false,
            );
            this.cd.detectChanges();
            if (!(await this.sleepAi(280, token))) return;

            // Bước B: bê mảnh bay thẳng xuống đúng slot thực tế trên Track 1
            const slotRects: Record<number, { left: number; top: number; width: number; height: number }> = {};
            batchIndices.forEach((idx, j) => {
                const cid = carriers[j % carriers.length];
                const targetSlot = this.getSlotRectForIndex(
                    sceneIdx,
                    targetStartIdx + idx,
                    total,
                    idx,
                );
                slotRects[idx] = targetSlot;
                const card = this.aiSwarmGhostCards[idx % cardCount];
                const sc = selectedScenes[idx];
                if (card) {
                    card.x = Math.round(targetSlot.left);
                    card.y = Math.round(targetSlot.top + 6);
                    card.scale = 0.94;
                    card.rotate = 0;
                    card.label = `#${idx + 1} ${sc?.role || ''}`.trim();
                }
                this.setAiCursor(
                    cid,
                    targetSlot.left + targetSlot.width / 2,
                    targetSlot.top + targetSlot.height / 2,
                    `Lắp -> vị trí #${idx + 1}`,
                    false,
                );
            });
            this.cd.detectChanges();
            if (!(await this.sleepAi(420, token))) return;

            // Bước C: thả mảnh, click ripple & bật hiển thị clip thật trên Track 1
            batchIndices.forEach((idx, j) => {
                const cid = carriers[j % carriers.length];
                const targetSlot = slotRects[idx];
                newVideoBlocks[idx]._aiAssembling = false;
                const card = this.aiSwarmGhostCards[idx % cardCount];
                if (card && idx < cardCount) {
                    card.opacity = 0;
                    card.carrying = false;
                    card.carriedBy = null;
                }
                this.setAiCursor(
                    cid,
                    targetSlot.left + targetSlot.width / 2,
                    targetSlot.top + targetSlot.height / 2,
                    `Đã chốt mảnh #${idx + 1}`,
                    true,
                );
            });
            this.aiSwarmStatusText = `Đang lắp ráp video mới: ${Math.min(total, b + batchIndices.length)}/${total} mảnh`;
            this.cd.detectChanges();
            if (!(await this.sleepAi(200, token))) return;
        }

        // Bật sạch mọi block đề phòng index vượt quá cardCount
        for (const blk of newVideoBlocks) {
            blk._aiAssembling = false;
        }
        this.aiSwarmGhostCards = [];
        this.aiSwarmTrayRect = null;
        this.cd.detectChanges();
    }

    private async runAiSelectAndEditChoreography(
        sceneIdx: number,
        targetStartIdx: number,
        newVideoBlocks: any[],
        selectedScenes: Array<{
            startTime: number;
            endTime: number;
            role?: string;
            editAction?: string;
            scale?: number;
            muted?: boolean;
        }>,
        baseMuted: boolean,
        token: number,
    ) {
        if (!this.aiSwarmActive || token !== this.aiSwarmAbortToken) return;
        if (newVideoBlocks.length === 0) return;

        this.aiSwarmPhase = 'edit';
        this.aiSwarmActiveStepIndex = Math.max(
            0,
            this.aiSwarmPlanSteps.length - 1,
        );
        this.aiSwarmStatusText =
            'AI đang tự tìm tới từng đoạn để select và chỉnh sửa trực tiếp...';

        // Chọn tối đa 5 đoạn tiêu biểu có chỉnh sửa thật (scale/muted/Hook/Cao trào) để diễn hoạt trực tiếp trên Inspector
        const scoredIndices = newVideoBlocks
            .map((_, i) => {
                const sc = selectedScenes[i] || ({} as any);
                let score = 0;
                if (typeof sc.scale === 'number' && sc.scale > 1.01) score += 4;
                if (typeof sc.muted === 'boolean' && sc.muted !== baseMuted)
                    score += 3;
                if (/hook|cao trào|climax|mở màn/i.test(sc.role || ''))
                    score += 3;
                if (i === 0) score += 2;
                if (i === newVideoBlocks.length - 1) score += 1;
                return { idx: i, score };
            })
            .sort((a, b) => b.score - a.score)
            .slice(0, Math.min(5, newVideoBlocks.length))
            .map((x) => x.idx)
            .sort((a, b) => a - b);

        // Áp dụng trước cho các đoạn không được spotlight
        const spotlightSet = new Set(scoredIndices);
        newVideoBlocks.forEach((blk, i) => {
            if (!spotlightSet.has(i)) {
                const sc = selectedScenes[i];
                if (sc) {
                    if (typeof sc.scale === 'number' && sc.scale > 0) {
                        blk.scale = sc.scale;
                    }
                    if (typeof sc.muted === 'boolean') {
                        blk.muted = sc.muted;
                    }
                }
            }
        });

        for (let step = 0; step < scoredIndices.length; step++) {
            const idx = scoredIndices[step];
            const blk = newVideoBlocks[idx];
            const sc = selectedScenes[idx] || ({} as any);
            const slotRect = this.getSlotRectForIndex(
                sceneIdx,
                targetStartIdx + idx,
                newVideoBlocks.length,
                idx,
            );

            // Bước 1: con trỏ tự tìm tới đoạn video trên Timeline và CLICK SELECT thật
            this.aiSwarmHighlightRect = {
                left: slotRect.left - 2,
                top: slotRect.top - 2,
                width: slotRect.width + 4,
                height: slotRect.height + 4,
                color: '#38bdf8',
                label: `Select #${idx + 1}`,
            };
            this.setAiCursor(
                'director',
                slotRect.left + slotRect.width / 2,
                slotRect.top + slotRect.height / 2,
                `Chọn đoạn #${idx + 1}${sc.role ? ' (' + sc.role + ')' : ''}`,
                true,
            );
            this.setActiveItem(blk);
            this.aiSwarmStatusText =
                sc.editAction ||
                `AI đang kiểm tra & tinh chỉnh đoạn #${idx + 1}/${newVideoBlocks.length}...`;
            this.cd.detectChanges();
            if (!(await this.sleepAi(360, token))) return;

            // Bước 2: con trỏ bay sang bảng Inspector bên phải để chỉnh thông số thật
            const willZoom = typeof sc.scale === 'number' && sc.scale > 1.01;
            const willMuteChange =
                typeof sc.muted === 'boolean' && sc.muted !== baseMuted;
            const selector = willZoom
                ? '[data-ai-inspector="transform"]'
                : '[data-ai-inspector="prompt"]';
            const inspectorEl = document.querySelector(selector) as HTMLElement | null;
            const inspRect = inspectorEl
                ? inspectorEl.getBoundingClientRect()
                : {
                      left: window.innerWidth - 270,
                      top: willZoom ? 330 : 190,
                      width: 240,
                      height: willZoom ? 96 : 82,
                  };

            if (willZoom) {
                blk.scale = sc.scale;
            }
            if (willMuteChange) {
                blk.muted = sc.muted;
            }

            const editLabel = willZoom
                ? `Scale 100% -> ${Math.round((sc.scale || 1) * 100)}%`
                : willMuteChange
                  ? sc.muted
                      ? 'Tắt tiếng gốc'
                      : 'Bật lại âm thanh'
                  : 'Cập nhật prompt & góc quay';

            this.aiSwarmHighlightRect = {
                left: Math.round(inspRect.left) - 2,
                top: Math.round(inspRect.top) - 2,
                width: Math.round(inspRect.width) + 4,
                height: Math.round(inspRect.height) + 4,
                color: '#10b981',
                label: editLabel,
            };
            this.setAiCursor(
                'arranger',
                inspRect.left + inspRect.width * 0.55,
                inspRect.top + inspRect.height * 0.45,
                editLabel,
                true,
            );
            this.setAiCursor(
                'vision',
                (this.aiSwarmPreviewRect?.left || 240) +
                    (this.aiSwarmPreviewRect?.width || 600) * 0.5,
                (this.aiSwarmPreviewRect?.top || 140) +
                    (this.aiSwarmPreviewRect?.height || 360) * 0.5,
                willZoom ? 'Kiểm tra khung zoom' : 'Duyệt khung hình',
                false,
            );
            this.cd.detectChanges();
            if (!(await this.sleepAi(460, token))) return;
        }

        this.aiSwarmHighlightRect = null;
        this.cd.detectChanges();
    }

    private completeAiSwarm(count: number, statusText: string) {
        if (!this.aiSwarmActive) return;
        if (this.aiSwarmTimer) {
            clearInterval(this.aiSwarmTimer);
            this.aiSwarmTimer = null;
        }
        this.aiSwarmPhase = 'done';
        this.aiSwarmStatusText = statusText;
        this.aiSwarmSelectedCount = count;
        this.aiSwarmGhostCards = [];
        this.aiSwarmTrayRect = null;
        this.aiSwarmHighlightRect = null;
        this.aiSwarmLiveFrame = null;

        const { trackRect } = this.measureAiSwarmRegions();
        this.aiSwarmCursors = this.aiSwarmCursors.map((c, i) => ({
            ...c,
            x: Math.round(
                trackRect.left +
                    trackRect.width * Math.min(0.92, 0.15 + i * 0.22),
            ),
            y: Math.round(trackRect.top + trackRect.height * 0.45),
            clicking: i === 1 || i === 3,
            action:
                i === 0
                    ? 'Đã duyệt khung'
                    : i === 1
                      ? `Chốt ${count} đoạn`
                      : i === 2
                        ? 'Đã băm xong'
                        : 'Hoàn tất biên tập',
        }));

        try {
            this.cd.detectChanges();
        } catch (e) {}

        this.aiSwarmHideTimer = setTimeout(() => {
            this.aiSwarmFading = true;
            try {
                this.cd.detectChanges();
            } catch (e) {}
            this.aiSwarmHideTimer = setTimeout(() => {
                this.stopAiSwarm(true);
                try {
                    this.cd.detectChanges();
                } catch (e) {}
            }, 380);
        }, 1100);
    }

    private stopAiSwarm(immediate = false) {
        this.aiSwarmAbortToken++;
        if (this.aiSwarmTimer) {
            clearInterval(this.aiSwarmTimer);
            this.aiSwarmTimer = null;
        }
        if (this.aiSwarmHideTimer) {
            clearTimeout(this.aiSwarmHideTimer);
            this.aiSwarmHideTimer = null;
        }
        if (immediate) {
            this.aiSwarmActive = false;
            this.aiSwarmFading = false;
            this.aiSwarmCursors = [];
            this.aiSwarmSlices = [];
            this.aiSwarmGhostCards = [];
            this.aiSwarmPreviewRect = null;
            this.aiSwarmTrackRect = null;
            this.aiSwarmTrayRect = null;
            this.aiSwarmHighlightRect = null;
            this.aiSwarmLiveFrame = null;
            this.aiSwarmFrames = [];
            this.aiSwarmNaturalScenes = [];
            this.aiSwarmStrategy = '';
            this.aiSwarmPlanSteps = [];
            this.aiSwarmActiveStepIndex = 0;
        }
    }

    magicKlingV3(video: any, scene: any, sceneIdx: number, vIdx: number) {
        const dialogRef = this.dialog.open(MagicKlingPromptDialogComponent, {
            width: '680px',
            data: {
                prompt: video.prompt || '',
                attachmentUrl: video.aiReferenceImageLocalUrl || null,
            },
        });

        dialogRef.afterClosed().subscribe(async (result) => {
            if (!result || result.prompt === undefined) return; // User cancelled

            // Update the prompt
            video.prompt = result.prompt.trim();
            if (result.attachmentUrl) {
                video.aiReferenceImageLocalUrl = result.attachmentUrl;
            } else {
                video.aiReferenceImageLocalUrl = null;
            }

            // Mock AI processing
            await this.processMagicKlingV3(video, scene, sceneIdx, vIdx);
        });
    }

    async processMagicKlingV3(
        video: any,
        scene: any,
        sceneIdx: number,
        vIdx: number,
    ) {
        const electronApi = (window as any).electron;
        if (!electronApi || !video.videoUrl) return;

        this.toastr.info(
            'Hệ thống đang trích xuất frame để gửi cho AI...',
            'Đang xử lý',
        );

        try {
            const extractPayload = {
                videoPath: video.videoUrl,
                startTime: video.trimStart || 0,
                duration: video.duration,
            };
            const extractResult = await electronApi.invoke(
                'extract-video-frames',
                extractPayload,
            );

            if (
                extractResult &&
                extractResult.success &&
                extractResult.paths.length > 0
            ) {
                const fps = extractResult.fps || 1;
                const firstFramePath = extractResult.paths[0].replace(
                    'file://',
                    '',
                );
                const dirPath = firstFramePath.substring(
                    0,
                    Math.max(
                        firstFramePath.lastIndexOf('/'),
                        firstFramePath.lastIndexOf('\\'),
                    ),
                );

                this.toastr.info(
                    `Đã trích xuất ${extractResult.paths.length} frame. Đang gửi cho Hệ thống AI (3 Tầng) xử lý từng frame một...`,
                    'Đang xử lý',
                    { timeOut: 5000 },
                );

                // Chuẩn bị ảnh tham khảo (Reference Image)
                let referenceBase64 = null;
                if (video.aiReferenceImageLocalUrl) {
                    try {
                        referenceBase64 = await this.getBase64FromImageUrl(
                            video.aiReferenceImageLocalUrl,
                        );
                    } catch (e) {
                        console.error('Lỗi đọc ảnh reference:', e);
                    }
                }

                const prompt =
                    video.prompt ||
                    'Thực hiện face swap hoặc thay đổi chi tiết như yêu cầu.';
                let successCount = 0;

                // Xử lý từng frame bằng AI 3 Tầng thông qua GenaiService
                if (this._genaiService) {
                    for (let i = 0; i < extractResult.paths.length; i++) {
                        try {
                            const pathStr = extractResult.paths[i];
                            const frameBase64 =
                                await this.getBase64FromImageUrl(
                                    pathStr.startsWith('file://')
                                        ? pathStr
                                        : 'file://' + pathStr,
                                );

                            const parts: any[] = [{ text: prompt }];

                            // 1. Ảnh frame gốc cần sửa (LUÔN ĐỨNG TRƯỚC ĐỂ LÀM BASE IMAGE TRONG IMAGE-TO-IMAGE)
                            parts.push({
                                inlineData: {
                                    mimeType: 'image/jpeg',
                                    data: frameBase64,
                                },
                            });

                            // 2. Ảnh tham khảo (Control Image / Face)
                            if (referenceBase64) {
                                parts.push({
                                    inlineData: {
                                        mimeType: 'image/png',
                                        data: referenceBase64,
                                    },
                                });
                            }

                            // Gọi Tầng AI cao nhất đang được cấu hình
                            const response =
                                await this._genaiService.generateContent({
                                    model: 'gemini-3.8-flash', // Tự động fallback trong service
                                    contents: [{ role: 'user', parts: parts }],
                                    config: {
                                        responseModalities: ['IMAGE'],
                                    } as any,
                                });

                            let editedBase64 = null;
                            if (
                                response.candidates &&
                                response.candidates.length > 0
                            ) {
                                for (const part of response.candidates[0]
                                    .content.parts) {
                                    if (part.inlineData) {
                                        editedBase64 = part.inlineData.data;
                                        break;
                                    }
                                }
                            }

                            if (editedBase64) {
                                await electronApi.invoke(
                                    'overwrite-file-base64',
                                    {
                                        filePath: pathStr,
                                        base64: editedBase64,
                                    },
                                );
                                successCount++;
                                if (i % 5 === 0) {
                                    this.toastr.info(
                                        `Đã AI hóa xong frame ${i + 1}/${extractResult.paths.length}...`,
                                    );
                                }
                            } else {
                                console.warn(
                                    `AI không trả về ảnh cho frame ${i + 1}`,
                                );
                            }
                        } catch (frameErr: any) {
                            console.error(
                                `Lỗi xử lý frame ${i + 1}:`,
                                frameErr,
                            );
                        }
                    }
                } else {
                    this.toastr.warning(
                        'Hệ thống AI không khả dụng. Bỏ qua chỉnh sửa.',
                    );
                }

                this.toastr.info(
                    `Đã AI hóa thành công ${successCount}/${extractResult.paths.length} frames. Đang gộp lại thành video...`,
                );

                const mergePayload = { dirPath, fps };
                const mergeResult = await electronApi.invoke(
                    'merge-frames-to-video',
                    mergePayload,
                );

                if (mergeResult && mergeResult.success) {
                    let finalUrl = mergeResult.videoPath;
                    if (!finalUrl.startsWith('file://')) {
                        finalUrl = `file://${finalUrl.replace(/\\/g, '/')}`;
                    }

                    // Cập nhật video block
                    video.videoUrl = finalUrl;
                    video.magicKlingApplied = true;
                    video.trimStart = 0;
                    video.trimEnd = undefined;
                    video.maxDuration = undefined;

                    this.normalizeData();
                    this.saveData(true);
                    this.cd.detectChanges();
                    setTimeout(() => this.updateLines(), 200);

                    this.toastr.success(
                        'Hoàn tất! Video đã được AI (3 Tầng) tái tạo xong!',
                    );
                }
            } else {
                console.error('extractResult:', extractResult);
                this.toastr.error(
                    'Không thể trích xuất khung hình. Chi tiết: ' +
                        JSON.stringify(extractResult),
                );
            }
        } catch (err: any) {
            console.error('Lỗi quy trình Magic Kling:', err);
            this.toastr.error('Có lỗi xảy ra: ' + (err.message || String(err)));
        }
    }

    isImageType(url: string): boolean {
        const imageExtensions = [
            'jpg',
            'jpeg',
            'png',
            'gif',
            'bmp',
            'webp',
            'svg',
        ];
        let cleanUrl = url.replace('file://', '').replace('media://', '');
        const fileExtension = cleanUrl.split('.').pop()?.toLowerCase();
        return fileExtension ? imageExtensions.includes(fileExtension) : true;
    }

    selectedSceneIndex: number = -1;

    addNode(insertAfterIndex: number, type: string) {
        if (!this.projectData) this.projectData = { scenes: [] };
        if (!this.projectData.scenes) this.projectData.scenes = [];

        const newScene = {
            id: `manual_${Date.now()}`,
            subtitles: [],
            prompt: '',
            imageUrl: null,
            type: type,
            videos: [
                {
                    id: 1,
                    prompt: '',
                    imageUrl: null,
                    duration: 5,
                    maxDuration: 5,
                    referenceType:
                        type === 'first_frame'
                            ? 'START_FRAME'
                            : type === 'last_frame'
                              ? 'END_FRAME'
                              : undefined,
                },
            ],
        };

        if (insertAfterIndex !== undefined && insertAfterIndex >= 0) {
            this.projectData.scenes.splice(insertAfterIndex + 1, 0, newScene);
        } else {
            this.projectData.scenes.push(newScene);
        }

        this.saveData();
        this.cd.detectChanges();
    }

    addNewScene(insertAfterIndex?: number) {
        const dialogRef = this.dialog.open(AddSceneComponent, {
            width: '650px',
            maxWidth: '95vw',
            maxHeight: '90vh',
            disableClose: true,
            data: {
                selectedClip: null,
                prompt: '',
                characters: this.projectData?.characters || [],
                masterPrompt: this.projectData?.masterPrompt || '',
                availableClips: this.allClips,
            },
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result && result.selectedClip && result.prompt) {
                const clip = result.selectedClip;
                const formattedSubtitles = [
                    {
                        id: clip.id,
                        text: clip.description,
                        duration: clip.duration || 0,
                        maxDuration: clip.duration || 0,
                        audioUrl: clip.localFilePath
                            ? `file://${clip.localFilePath.replace(/\\/g, '/')}`
                            : null,
                    },
                ];

                const totalDuration = clip.duration || 8;

                const newScene = {
                    id: `manual_${Date.now()}`,
                    subtitles: formattedSubtitles,
                    prompt: result.prompt.trim(),
                    imageUrl: null,
                    videos: [
                        {
                            id: 1,
                            prompt: result.prompt.trim(),
                            imageUrl: null,
                            duration: totalDuration,
                            maxDuration: totalDuration,
                        },
                    ],
                };

                if (!this.projectData) this.projectData = { scenes: [] };
                if (!this.projectData.scenes) this.projectData.scenes = [];

                let targetIndex = this.projectData.scenes.length;

                if (
                    insertAfterIndex !== undefined &&
                    insertAfterIndex !== null
                ) {
                    targetIndex = insertAfterIndex + 1;
                } else if (this.activeItem) {
                    // activeItem is the raw video/audio object, find its scene index
                    for (
                        let sIdx = 0;
                        sIdx < this.projectData.scenes.length;
                        sIdx++
                    ) {
                        const s = this.projectData.scenes[sIdx];
                        if (
                            (s.videos && s.videos.includes(this.activeItem)) ||
                            (s.subtitles &&
                                s.subtitles.includes(this.activeItem)) ||
                            (s.extractedAudios &&
                                s.extractedAudios.includes(this.activeItem))
                        ) {
                            targetIndex = sIdx + 1; // Insert AFTER the scene containing the active item
                            break;
                        }
                    }
                }

                if (targetIndex < this.projectData.scenes.length) {
                    this.projectData.scenes.splice(targetIndex, 0, newScene);
                } else {
                    this.projectData.scenes.push(newScene);
                }

                // Cập nhật lại thời gian cho các cảnh do đã chèn vào giữa
                this.normalizeData();
                this.saveData();

                // Tự động focus vào video mới tạo
                setTimeout(() => {
                    this.setActiveItem(newScene.videos[0]);
                    this.currentTimelineTime =
                        (newScene.videos[0] as any).startTime || 0;
                    this.updateTimelineSync();
                    this.cd.detectChanges();
                }, 100);
                this.toastr.success('Đã thêm Scene mới thành công!');

                setTimeout(() => {
                    const el = this.scrollContainer.elementRef.nativeElement;
                    const startX =
                        ((newScene.videos[0] as any).startTime || 0) *
                        this.pixelsPerSecond;
                    // Chỉ scroll nếu điểm bắt đầu nằm ngoài màn hình
                    if (
                        startX < el.scrollLeft ||
                        startX > el.scrollLeft + el.clientWidth
                    ) {
                        el.scrollLeft = Math.max(0, startX - 100); // 100px padding
                    }
                    this.updateLines();
                }, 100);
            }
        });
    }

    isAudioMuted(audio: any, scene?: any): boolean {
        if (!audio) return false;
        if (audio.muted || audio.disabled) return true;
        // Giọng đọc TTS hoặc file âm thanh tải lên độc lập KHÔNG bị tắt tiếng theo nút mute của video
        if (!this.isExtractedFromVideoAudio(audio)) return false;
        const parentScene =
            scene ||
            (this.projectData?.scenes
                ? this.projectData.scenes.find(
                      (s: any) =>
                          s.extractedAudios &&
                          s.extractedAudios.includes(audio),
                  )
                : null);
        if (parentScene && parentScene.videos) {
            const start = audio.startTime || 0;
            const end = start + (audio.duration || 5);
            const cov = parentScene.videos.find((v: any) => {
                const vStart = v.startTime || 0;
                const vEnd = vStart + (v.duration || 5);
                return (
                    (start >= vStart - 0.05 && start < vEnd) ||
                    (end > vStart && end <= vEnd + 0.05)
                );
            });
            if (cov && (cov.muted || cov.disabled)) return true;
        }
        return false;
    }

    toggleMute(video: any) {
        if (!video) return;
        video.muted = !video.muted;

        const vStart = video.startTime || 0;
        const vEnd = vStart + (video.duration || 5);

        if (this.projectData?.scenes) {
            for (let sIdx = 0; sIdx < this.projectData.scenes.length; sIdx++) {
                const scene = this.projectData.scenes[sIdx];
                if (
                    scene.videos &&
                    scene.videos.includes(video) &&
                    scene.extractedAudios
                ) {
                    for (let aIdx = 0; aIdx < scene.extractedAudios.length; aIdx++) {
                        const audio = scene.extractedAudios[aIdx];
                        if (!this.isExtractedFromVideoAudio(audio)) continue;
                        const aStart = audio.startTime || 0;
                        const aEnd = aStart + (audio.duration || 5);
                        if (
                            (aStart >= vStart - 0.05 && aStart < vEnd) ||
                            (aEnd > vStart && aEnd <= vEnd + 0.05)
                        ) {
                            audio.muted = video.muted;
                            if (video.muted) {
                                const ws = this.wavesurfers[`waveform-${sIdx}-${aIdx}`];
                                if (ws && ws.isPlaying()) ws.pause();
                            }
                        }
                    }
                }
            }
        }

        this.updateTimelineSync(true);
        this.saveData();
        this.cd.detectChanges();
        this.toastr.info(
            video.muted
                ? 'Đã tắt âm thanh video.'
                : 'Đã bật lại âm thanh video.',
        );
    }

    toggleVideoDisabled(video: any) {
        if (!video) return;
        video.disabled = !video.disabled;

        const vStart = video.startTime || 0;
        const vEnd = vStart + (video.duration || 5);

        if (this.projectData?.scenes) {
            for (let sIdx = 0; sIdx < this.projectData.scenes.length; sIdx++) {
                const scene = this.projectData.scenes[sIdx];
                if (
                    scene.videos &&
                    scene.videos.includes(video) &&
                    scene.extractedAudios
                ) {
                    for (let aIdx = 0; aIdx < scene.extractedAudios.length; aIdx++) {
                        const audio = scene.extractedAudios[aIdx];
                        if (!this.isExtractedFromVideoAudio(audio)) continue;
                        const aStart = audio.startTime || 0;
                        const aEnd = aStart + (audio.duration || 5);
                        if (
                            (aStart >= vStart - 0.05 && aStart < vEnd) ||
                            (aEnd > vStart && aEnd <= vEnd + 0.05)
                        ) {
                            audio.disabled = video.disabled;
                            if (video.disabled) {
                                const ws = this.wavesurfers[`waveform-${sIdx}-${aIdx}`];
                                if (ws && ws.isPlaying()) ws.pause();
                            }
                        }
                    }
                }
            }
        }

        this.updateTimelineSync(true);
        this.saveData();
        this.cd.detectChanges();
        this.toastr.info(
            video.disabled
                ? 'Đã tạm tắt video và âm thanh gốc.'
                : 'Đã bật lại video và âm thanh gốc.',
        );
    }

    async extractAudio(video?: any, sceneIdx?: number) {
        const targetVideo =
            video ||
            this.selectedContextData?.video ||
            this.currentSelectedVideo;
        if (!targetVideo) {
            this.toastr.warning(
                'Vui lòng chọn 1 video trên Timeline để tạo phụ đề.',
            );
            return;
        }
        if (!targetVideo.videoUrl) {
            this.toastr.warning('Video được chọn không có đường dẫn hợp lệ.');
            return;
        }

        let targetSceneIdx = sceneIdx;
        let scene =
            targetSceneIdx !== undefined && targetSceneIdx !== null
                ? this.projectData?.scenes?.[targetSceneIdx]
                : null;
        if (!scene) {
            const ctx = this.findVideoContext(targetVideo);
            if (ctx) {
                scene = ctx.scene;
                targetSceneIdx = ctx.sceneIdx;
            }
        }
        if (!scene) {
            this.toastr.warning('Không tìm thấy scene chứa video đã chọn.');
            return;
        }
        const videoItem = targetVideo;
        video = videoItem;

        const electron = (window as any).electron;
        if (!electron || !electron.extractAudio || !electron.getPathForFile) {
            this.toastr.error(
                'Tính năng tách audio không khả dụng (Electron error).',
            );
            return;
        }

        videoItem.isExtractingAudio = true;
        this.isExtractingAudio = true;
        this.processingStatusTitle = 'Đang bóc tách âm thanh AI...';
        this.processingStatusMessage =
            'AI đang lắng nghe và nhận diện câu thoại khớp theo thời lượng video...';
        this.cd.detectChanges();

        try {
            this.toastr.info(
                'Đang trích xuất âm thanh gốc từ video...',
                'Đang xử lý',
            );
            let originalPath = videoItem.videoUrl;
            if (originalPath.startsWith('media://')) {
                originalPath = decodeURIComponent(originalPath.substring(8));
            } else if (originalPath.startsWith('file://')) {
                originalPath = decodeURIComponent(originalPath.substring(7));
            }
            if (originalPath.match(/^\/[a-zA-Z]:[\\/]/)) {
                originalPath = originalPath.substring(1);
            }

            // 1. Tách audio tổng khớp chính xác thời lượng và trim của video clip
            const clipDuration = Number(video.duration) || 5;
            const clipTrimStart = Number(video.trimStart) || 0;
            const extractRes = await electron.extractAudio({
                videoPath: originalPath,
                startTime: clipTrimStart,
                duration: clipDuration,
            });

            const extractedAudioPath =
                typeof extractRes === 'string'
                    ? extractRes
                    : extractRes.audioPath;
            const exactAudioDur =
                typeof extractRes === 'object' && extractRes.duration > 0
                    ? Number(extractRes.duration)
                    : clipDuration;
            const actualDuration =
                exactAudioDur > 0
                    ? Math.round(exactAudioDur * 100) / 100
                    : clipDuration;
            video.duration = actualDuration;
            if (
                video.maxDuration === undefined ||
                video.maxDuration < actualDuration
            ) {
                video.maxDuration = actualDuration;
            }

            this.toastr.info(
                'Đang gửi âm thanh cho AI để nhận diện lời thoại & ngắt câu...',
                'AI đang xử lý',
                { timeOut: 10000 },
            );

            let segments: Array<{
                text: string;
                vietnameseText?: string;
                startTime: number;
                endTime?: number;
                duration?: number;
            }> = [];

            try {
                const base64Res = await electron.invoke('read-file-base64', {
                    filePath: extractedAudioPath,
                });
                if (!base64Res || !base64Res.success || !base64Res.base64) {
                    throw new Error(
                        'Không đọc được file âm thanh: ' +
                            (base64Res?.error || 'Lỗi đọc file'),
                    );
                }

                const prompt = `Bạn là chuyên gia phân tích âm thanh, nhận diện giọng nói và bóc tách phụ đề đa ngôn ngữ hàng đầu thế giới.
Tổng thời lượng file âm thanh: ${actualDuration.toFixed(2)} giây.

NHIỆM VỤ QUAN TRỌNG:
1. BÓC TÁCH LIỀN MẠCH, BAO PHỦ 100% DÒNG THỜI GIAN (TUYỆT ĐỐI KHÔNG BỎ SÓT BẤT KỲ ĐOẠN NÀO):
   - Phân đoạn đầu tiên BẮT BUỘC bắt đầu từ 0.00s.
   - Phân đoạn cuối cùng BẮT BUỘC kết thúc đúng tại ${actualDuration.toFixed(2)}s.
   - Các phân đoạn phải nối tiếp nhau liên tục từ 0.00s đến ${actualDuration.toFixed(2)}s sao cho toàn bộ dải âm thanh được bao phủ trọn vẹn 100%.

2. QUY TẮC NGẮT CÂU & PHÂN ĐOẠN PHỤ ĐỀ BẮT BUỘC (CỰC KỲ QUAN TRỌNG - BẮT BUỘC TUÂN THỦ):
   - TUYỆT ĐỐI KHÔNG TẠO CÂU PHỤ ĐỀ DÀI HOẶC GỘP NHIỀU CÂU/VẾ CÂU VÀO MỘT PHÂN ĐOẠN.
   - CỨ CÓ DẤU CÂU (dấu chấm '.', dấu hỏi '?', dấu than '!', dấu phẩy ',', ';', ':', hoặc xuống dòng '\n') LÀ BẮT BUỘC PHẢI NGẮT THÀNH MỘT PHÂN ĐOẠN MỚI RIÊNG BIỆT.
   - Mỗi phân đoạn câu thoại chỉ dài từ 3 đến 8 từ (tối đa 40 ký tự), thời lượng chuẩn từ 1.0s đến 3.0s để người xem kịp đọc.
   - Ví dụ:
     * Thay vì gộp 1 câu dài: "Hello everyone. I'm Donnie Yen, creative consultant for Phantom Blade Zero and the actor behind."
     * BẮT BUỘC PHẢI TÁCH THÀNH 3 PHÂN ĐOẠN RIÊNG BIỆT:
       1) "text": "Hello everyone.", "vietnameseText": "Chào mọi người.", "startTime": 54.70, "endTime": 56.00
       2) "text": "I'm Donnie Yen, creative consultant for Phantom Blade Zero", "vietnameseText": "Tôi là Chân Tử Đan, cố vấn sáng tạo cho Phantom Blade Zero", "startTime": 56.00, "endTime": 59.10
       3) "text": "and the actor behind.", "vietnameseText": "và là diễn viên đứng sau.", "startTime": 59.10, "endTime": 60.30
   - Đoạn không có lời thoại (nhạc nền mở đầu, tiếng nổ, tiếng bước chân, nhạc kịch tính, khoảng lặng, nhạc kết thúc): ghi nhãn mô tả trong ngoặc vuông (ví dụ: "[Nhạc nền mở đầu]", "[Tiếng nổ]", "[Nhạc kịch tính]", "[Nhạc kết thúc]").

3. DỊCH VÀ XUẤT ĐẦY ĐỦ 2 NGÔN NGỮ (NGÔN NGỮ GỐC & TIẾNG VIỆT) CHO TẤT CẢ PHÂN ĐOẠN:
   - "text": Câu thoại gốc đúng từng từ theo ngôn ngữ gốc nhân vật nói (tiếng Anh, tiếng Trung, tiếng Nhật, tiếng Hàn, tiếng Pháp, tiếng Việt...) hoặc nhãn âm thanh gốc.
   - "vietnameseText": BẮT BUỘC dịch chuẩn xác, tự nhiên, sát nghĩa sang Tiếng Việt chuẩn điện ảnh (nếu câu thoại gốc đã là tiếng Việt thì giữ nguyên).

4. ĐỘ CHÍNH XÁC MỐC THỜI GIAN (TIMESTAMP):
   - "startTime": Mốc thời gian bắt đầu (giây, chính xác 2 chữ số thập phân, vd: 0.00, 1.80, 4.20).
   - "endTime": Mốc thời gian kết thúc (giây, chính xác 2 chữ số thập phân, vd: 1.80, 4.20, ${actualDuration.toFixed(2)}).

TRẢ VỀ DUY NHẤT MẢNG JSON THEO CẤU TRÚC:
[
  {
    "text": "[Nhạc nền mở đầu]",
    "vietnameseText": "[Nhạc nền mở đầu]",
    "startTime": 0.00,
    "endTime": 1.80
  },
  {
    "text": "Hello everyone.",
    "vietnameseText": "Chào mọi người.",
    "startTime": 1.80,
    "endTime": 3.10
  },
  {
    "text": "We're survivors.",
    "vietnameseText": "Chúng ta là những người sống sót.",
    "startTime": 3.10,
    "endTime": 4.90
  },
  {
    "text": "[Nhạc kịch tính kết thúc]",
    "vietnameseText": "[Nhạc kịch tính kết thúc]",
    "startTime": 4.90,
    "endTime": ${actualDuration.toFixed(2)}
  }
]`;

                const response: any = await this._genaiService.generateContent({
                    model: 'gemini-3.8-flash',
                    contents: [
                        {
                            role: 'user',
                            parts: [
                                { text: prompt },
                                {
                                    inlineData: {
                                        mimeType: 'audio/mp3',
                                        data: base64Res.base64,
                                    },
                                },
                            ],
                        },
                    ],
                    config: {
                        maxOutputTokens: 8192,
                        temperature: 0.1,
                        responseMimeType: 'application/json',
                        skipTTS: true,
                        maxTurns: 1,
                        systemInstruction:
                            'Bạn là chuyên gia nhận diện âm thanh và bóc tách phụ đề video. Hãy phân tích audio và trả về DUY NHẤT mảng JSON theo format yêu cầu.',
                    } as any,
                });

                let rawText = '';
                if (typeof response === 'string') {
                    rawText = response;
                } else if ((response as any)?.text) {
                    rawText =
                        typeof (response as any).text === 'function'
                            ? (response as any).text()
                            : (response as any).text;
                } else if (
                    (response as any)?.candidates?.[0]?.content?.parts?.[0]
                        ?.text
                ) {
                    rawText = (response as any).candidates[0].content.parts[0]
                        .text;
                } else if ((response as any)?.choices?.[0]?.message?.content) {
                    rawText = (response as any).choices[0].message.content;
                }

                console.log('[ExtractAudio] Phản hồi thô từ AI:', rawText);
                const cleanText = (rawText || '')
                    .replace(/```json\s*/gi, '')
                    .replace(/```\s*/g, '')
                    .trim();

                const cleanSegmentText = (txt: string): string => {
                    let t = String(txt || '').trim();
                    if (
                        /^"?(?:text|content|sentence|subtitle|dialogue|vietnameseText|viText|translation)"?\s*:\s*/i.test(
                            t,
                        )
                    ) {
                        t = t.replace(
                            /^"?(?:text|content|sentence|subtitle|dialogue|vietnameseText|viText|translation)"?\s*:\s*/i,
                            '',
                        );
                    }
                    t = t.replace(/^["'\s]+|["',\s]+$/g, '').trim();
                    return t;
                };

                // 1. Thử parse JSON tổng
                let parsed: any = null;
                try {
                    parsed = JSON.parse(cleanText);
                } catch (e) {
                    const startArr = cleanText.indexOf('[');
                    const endArr = cleanText.lastIndexOf(']');
                    if (startArr >= 0 && endArr > startArr) {
                        try {
                            parsed = JSON.parse(
                                cleanText.substring(startArr, endArr + 1),
                            );
                        } catch (e2) {}
                    }
                    if (!parsed) {
                        const startObj = cleanText.indexOf('{');
                        const endObj = cleanText.lastIndexOf('}');
                        if (startObj >= 0 && endObj > startObj) {
                            try {
                                parsed = JSON.parse(
                                    cleanText.substring(startObj, endObj + 1),
                                );
                            } catch (e3) {}
                        }
                    }
                }

                if (parsed) {
                    let list: any[] = [];
                    if (Array.isArray(parsed)) {
                        list = parsed;
                    } else if (typeof parsed === 'object') {
                        for (const key of [
                            'segments',
                            'subtitles',
                            'data',
                            'result',
                            'results',
                            'items',
                            'dialogues',
                            'lines',
                        ]) {
                            if (Array.isArray(parsed[key])) {
                                list = parsed[key];
                                break;
                            }
                        }
                        if (list.length === 0) {
                            for (const k in parsed) {
                                if (Array.isArray(parsed[k])) {
                                    list = parsed[k];
                                    break;
                                }
                            }
                        }
                    }

                    if (list.length > 0) {
                        segments = list
                            .map((item: any) => {
                                let text = cleanSegmentText(
                                    item.text ||
                                        item.content ||
                                        item.sentence ||
                                        item.subtitle ||
                                        item.transcript ||
                                        item.dialogue ||
                                        '',
                                );
                                let viText = cleanSegmentText(
                                    item.vietnameseText ||
                                        item.viText ||
                                        item.translation ||
                                        item.vietnamese ||
                                        item.vi ||
                                        text,
                                );
                                if (!viText) viText = text;
                                if (!text || text.length <= 1) {
                                    return null;
                                }
                                const start = Math.max(
                                    0,
                                    Math.min(
                                        actualDuration - 0.2,
                                        Number(
                                            item.startTime ??
                                                item.start ??
                                                item.start_time ??
                                                item.from,
                                        ) || 0,
                                    ),
                                );
                                let end = Number(
                                    item.endTime ??
                                        item.end ??
                                        item.end_time ??
                                        item.to,
                                );
                                if (isNaN(end) || end <= start) {
                                    const wordCount = text
                                        .split(/\s+/)
                                        .filter((w) => w.length > 0).length;
                                    end = Math.min(
                                        actualDuration,
                                        start + Math.max(1.2, wordCount * 0.45),
                                    );
                                }
                                end = Math.min(
                                    actualDuration,
                                    Math.max(start + 0.3, end),
                                );

                                return {
                                    text: text,
                                    vietnameseText: viText,
                                    startTime: Math.round(start * 100) / 100,
                                    endTime: Math.round(end * 100) / 100,
                                    duration:
                                        Math.round((end - start) * 100) / 100,
                                };
                            })
                            .filter(
                                (s: any) =>
                                    s !== null &&
                                    s.text.length > 1 &&
                                    s.startTime < actualDuration,
                            );
                    }
                }

                // 1.5. Trích xuất từng object JSON { ... } bằng Regex nếu JSON tổng bị lỗi
                if (
                    (!segments || segments.length === 0) &&
                    cleanText.length > 0
                ) {
                    const objPattern =
                        /\{[^{}]*"(?:text|content|sentence|subtitle|dialogue)"\s*:[^{}]*\}/g;
                    const matches = cleanText.match(objPattern);
                    if (matches && matches.length > 0) {
                        const parsedItems: any[] = [];
                        for (const m of matches) {
                            try {
                                parsedItems.push(JSON.parse(m));
                            } catch (e) {
                                const tMatch = m.match(
                                    /"(?:text|content|sentence|subtitle|dialogue)"\s*:\s*"([^"]+)"/i,
                                );
                                const viMatch = m.match(
                                    /"(?:vietnameseText|viText|translation|vietnamese)"\s*:\s*"([^"]+)"/i,
                                );
                                const sMatch = m.match(
                                    /"(?:startTime|start|start_time|from)"\s*:\s*([\d.]+)/i,
                                );
                                const eMatch = m.match(
                                    /"(?:endTime|end|end_time|to)"\s*:\s*([\d.]+)/i,
                                );
                                if (tMatch && sMatch) {
                                    parsedItems.push({
                                        text: tMatch[1],
                                        vietnameseText: viMatch
                                            ? viMatch[1]
                                            : tMatch[1],
                                        startTime: parseFloat(sMatch[1]),
                                        endTime: eMatch
                                            ? parseFloat(eMatch[1])
                                            : undefined,
                                    });
                                }
                            }
                        }
                        if (parsedItems.length > 0) {
                            segments = parsedItems
                                .map((item: any) => {
                                    let text = cleanSegmentText(
                                        item.text ||
                                            item.content ||
                                            item.sentence ||
                                            item.subtitle ||
                                            item.transcript ||
                                            item.dialogue ||
                                            '',
                                    );
                                    let viText = cleanSegmentText(
                                        item.vietnameseText ||
                                            item.viText ||
                                            item.translation ||
                                            item.vietnamese ||
                                            item.vi ||
                                            text,
                                    );
                                    if (!viText) viText = text;
                                    if (!text || text.length <= 1) return null;
                                    const start = Math.max(
                                        0,
                                        Math.min(
                                            actualDuration - 0.2,
                                            Number(
                                                item.startTime ??
                                                    item.start ??
                                                    item.start_time ??
                                                    item.from,
                                            ) || 0,
                                        ),
                                    );
                                    let end = Number(
                                        item.endTime ??
                                            item.end ??
                                            item.end_time ??
                                            item.to,
                                    );
                                    if (isNaN(end) || end <= start) {
                                        const wordCount = text
                                            .split(/\s+/)
                                            .filter((w) => w.length > 0).length;
                                        end = Math.min(
                                            actualDuration,
                                            start +
                                                Math.max(1.2, wordCount * 0.45),
                                        );
                                    }
                                    end = Math.min(
                                        actualDuration,
                                        Math.max(start + 0.3, end),
                                    );
                                    return {
                                        text: text,
                                        vietnameseText: viText,
                                        startTime:
                                            Math.round(start * 100) / 100,
                                        endTime: Math.round(end * 100) / 100,
                                        duration:
                                            Math.round((end - start) * 100) /
                                            100,
                                    };
                                })
                                .filter(
                                    (s: any) =>
                                        s !== null &&
                                        s.text.length > 1 &&
                                        s.startTime < actualDuration,
                                );
                        }
                    }
                }

                // 2. Fallback: Parse theo dòng timestamp / SRT / regex
                if (
                    (!segments || segments.length === 0) &&
                    cleanText.length > 0
                ) {
                    const lines = cleanText
                        .split('\n')
                        .map((l) => l.trim())
                        .filter((l) => l.length > 0);
                    const timeRegex =
                        /(?:(\d{1,2}):)?(\d{1,2}):(\d{2}(?:\.\d+)?)\s*(?:-->|-|đến|to)\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2}(?:\.\d+)?)/i;
                    const secRegex =
                        /(?:\[|\()?\s*(\d+(?:\.\d+)?)\s*s?\s*(?:-->|-|đến|to)\s*(\d+(?:\.\d+)?)\s*s?\s*(?:\]|\))?/i;
                    const parseToSec = (
                        h: string,
                        m: string,
                        s: string,
                    ): number =>
                        Number(h || 0) * 3600 +
                        Number(m || 0) * 60 +
                        Number(s || 0);

                    for (let i = 0; i < lines.length; i++) {
                        const line = lines[i];
                        if (
                            line.includes('"startTime"') ||
                            line.includes('"endTime"') ||
                            line.startsWith('{') ||
                            line.startsWith('}') ||
                            line.startsWith('[') ||
                            line.startsWith(']')
                        ) {
                            continue;
                        }
                        let startSec: number | null = null;
                        let endSec: number | null = null;
                        let lineText = '';

                        const matchTime = line.match(timeRegex);
                        if (matchTime) {
                            startSec = parseToSec(
                                matchTime[1],
                                matchTime[2],
                                matchTime[3],
                            );
                            endSec = parseToSec(
                                matchTime[4],
                                matchTime[5],
                                matchTime[6],
                            );
                            lineText = line
                                .replace(timeRegex, '')
                                .replace(/^[:\-\s]+/, '')
                                .trim();
                            if (
                                !lineText &&
                                i + 1 < lines.length &&
                                !lines[i + 1].match(timeRegex)
                            ) {
                                lineText = lines[++i];
                            }
                        } else {
                            const matchSec = line.match(secRegex);
                            if (matchSec) {
                                startSec = Number(matchSec[1]);
                                endSec = Number(matchSec[2]);
                                lineText = line
                                    .replace(secRegex, '')
                                    .replace(/^[:\-\s]+/, '')
                                    .trim();
                            }
                        }

                        lineText = cleanSegmentText(lineText);
                        if (
                            startSec !== null &&
                            endSec !== null &&
                            lineText &&
                            lineText.length > 1
                        ) {
                            startSec = Math.max(
                                0,
                                Math.min(actualDuration - 0.2, startSec),
                            );
                            if (endSec <= startSec) {
                                const wordCount = lineText
                                    .split(/\s+/)
                                    .filter((w) => w.length > 0).length;
                                endSec = Math.min(
                                    actualDuration,
                                    startSec + Math.max(1.2, wordCount * 0.45),
                                );
                            }
                            endSec = Math.min(
                                actualDuration,
                                Math.max(startSec + 0.3, endSec),
                            );
                            segments.push({
                                text: lineText,
                                vietnameseText: lineText,
                                startTime: Math.round(startSec * 100) / 100,
                                endTime: Math.round(endSec * 100) / 100,
                                duration:
                                    Math.round((endSec - startSec) * 100) / 100,
                            });
                        }
                    }
                }

                // 3. Fallback: Parse theo câu văn bản thông thường nếu AI trả về văn bản tự do
                if (
                    (!segments || segments.length === 0) &&
                    cleanText.length > 5
                ) {
                    const sentences = cleanText
                        .split(/(?<=[.?!…\n])\s+/)
                        .map((s) => cleanSegmentText(s))
                        .filter(
                            (s) =>
                                s.length > 1 &&
                                !s.startsWith('{') &&
                                !s.startsWith('[') &&
                                !s.includes('"startTime"') &&
                                !s.includes('"endTime"'),
                        );

                    if (sentences.length > 0) {
                        const totalChars =
                            sentences.reduce((acc, s) => acc + s.length, 0) ||
                            1;
                        let curTime = 0;
                        for (const sent of sentences) {
                            const sentDur = Math.max(
                                1.5,
                                Math.min(
                                    6.0,
                                    (sent.length / totalChars) * actualDuration,
                                ),
                            );
                            const end = Math.min(
                                actualDuration,
                                curTime + sentDur,
                            );
                            segments.push({
                                text: sent,
                                vietnameseText: sent,
                                startTime: Math.round(curTime * 100) / 100,
                                endTime: Math.round(end * 100) / 100,
                                duration:
                                    Math.round((end - curTime) * 100) / 100,
                            });
                            curTime = end;
                            if (curTime >= actualDuration) break;
                        }
                    }
                }
            } catch (aiErr: any) {
                console.error('Lỗi khi gọi AI nhận diện âm thanh:', aiErr);
                this.toastr.warning(
                    `Lỗi AI nhận diện âm thanh: ${aiErr?.message || aiErr}. Hệ thống sẽ sử dụng toàn bộ dải âm thanh gốc.`,
                    'Dùng âm thanh gốc',
                    { timeOut: 8000 },
                );
                segments = [];
            }

            if (!segments || segments.length === 0) {
                console.warn(
                    '[ExtractAudio] Không có segments chi tiết, chuyển sang fallback âm thanh tổng.',
                );
            }

            // Chuẩn hoá và Lấp đầy 100% dòng thời gian để bảo toàn toàn bộ âm thanh của video (Track 3)
            const fullCoverageSegments: Array<{
                text: string;
                vietnameseText?: string;
                startTime: number;
                endTime?: number;
                duration: number;
            }> = [];
            if (segments && segments.length > 0) {
                const splitRawSegmentsByPunctuation = (
                    rawList: any[],
                ): any[] => {
                    const output: any[] = [];
                    for (const seg of rawList) {
                        const text = String(seg.text || '').trim();
                        const viText = String(
                            seg.vietnameseText || seg.viText || text,
                        ).trim();
                        const start = Math.max(0, Number(seg.startTime) || 0);
                        const end = Math.max(
                            start + 0.3,
                            Number(seg.endTime) ||
                                start + (Number(seg.duration) || 2),
                        );
                        const totalDur = end - start;

                        // Nếu là nhãn âm thanh hệ thống (ví dụ: [Nhạc nền], [Tiếng nổ]), không ngắt
                        if (/^\[.+\]$/.test(text) || totalDur < 0.8) {
                            output.push({
                                text: text,
                                vietnameseText: viText,
                                startTime: Math.round(start * 100) / 100,
                                endTime: Math.round(end * 100) / 100,
                                duration: Math.round(totalDur * 100) / 100,
                            });
                            continue;
                        }

                        // 1. Tách theo dấu kết câu trước: chấm (.), hỏi (?), than (!), ba chấm (…), xuống dòng (\n)
                        let parts = text
                            .split(/(?<=[.?!…\n])\s+/)
                            .map((p) => p.trim())
                            .filter((p) => p.length > 0);

                        // 2. Nếu một phần vẫn còn dài (> 32 ký tự hoặc > 6 từ) và có dấu phẩy/chấm phẩy/hai chấm/gạch ngang -> tách tiếp theo vế câu
                        const refinedParts: string[] = [];
                        for (const p of parts) {
                            const pWords = p
                                .split(/\s+/)
                                .filter((w) => w.length > 0);
                            if (
                                (p.length > 32 || pWords.length > 6) &&
                                /[,;:—–]/.test(p)
                            ) {
                                const subParts = p
                                    .split(/(?<=[,;:—–])\s+/)
                                    .map((sp) => sp.trim())
                                    .filter((sp) => sp.length > 0);
                                refinedParts.push(...subParts);
                            } else {
                                refinedParts.push(p);
                            }
                        }
                        parts = refinedParts;

                        if (parts.length <= 1) {
                            output.push({
                                text: text,
                                vietnameseText: viText,
                                startTime: Math.round(start * 100) / 100,
                                endTime: Math.round(end * 100) / 100,
                                duration: Math.round(totalDur * 100) / 100,
                            });
                            continue;
                        }

                        // Tách câu tiếng Việt tương ứng
                        let viParts: string[] = [];
                        if (viText && viText !== text) {
                            viParts = viText
                                .split(/(?<=[.?!…\n])\s+/)
                                .map((p) => p.trim())
                                .filter((p) => p.length > 0);
                            const refinedVi: string[] = [];
                            for (const vp of viParts) {
                                const vpWords = vp
                                    .split(/\s+/)
                                    .filter((w) => w.length > 0);
                                if (
                                    (vp.length > 32 || vpWords.length > 6) &&
                                    /[,;:—–]/.test(vp)
                                ) {
                                    refinedVi.push(
                                        ...vp
                                            .split(/(?<=[,;:—–])\s+/)
                                            .map((sp) => sp.trim())
                                            .filter((sp) => sp.length > 0),
                                    );
                                } else {
                                    refinedVi.push(vp);
                                }
                            }
                            viParts = refinedVi;

                            if (viParts.length !== parts.length) {
                                const viWords = viText
                                    .split(/\s+/)
                                    .filter((w) => w.length > 0);
                                const totalWords = viWords.length;
                                viParts = [];
                                let viWordCursor = 0;
                                const totalChars =
                                    parts.reduce(
                                        (acc, p) => acc + p.length,
                                        0,
                                    ) || 1;
                                for (let i = 0; i < parts.length; i++) {
                                    if (i === parts.length - 1) {
                                        viParts.push(
                                            viWords
                                                .slice(viWordCursor)
                                                .join(' '),
                                        );
                                    } else {
                                        const chunkCount = Math.max(
                                            1,
                                            Math.round(
                                                totalWords *
                                                    (parts[i].length /
                                                        totalChars),
                                            ),
                                        );
                                        viParts.push(
                                            viWords
                                                .slice(
                                                    viWordCursor,
                                                    viWordCursor + chunkCount,
                                                )
                                                .join(' '),
                                        );
                                        viWordCursor += chunkCount;
                                    }
                                }
                            }
                        }

                        const totalChars =
                            parts.reduce((acc, p) => acc + p.length, 0) || 1;
                        let curTime = start;

                        for (let i = 0; i < parts.length; i++) {
                            const pText = parts[i];
                            const pVi =
                                viParts[i] ||
                                (this.isLikelyVietnamese(pText) ? pText : '');
                            const pDur =
                                i === parts.length - 1
                                    ? Math.max(
                                          0.3,
                                          Math.round((end - curTime) * 100) /
                                              100,
                                      )
                                    : Math.max(
                                          0.3,
                                          Math.round(
                                              totalDur *
                                                  (pText.length / totalChars) *
                                                  100,
                                          ) / 100,
                                      );
                            const pEnd = Math.min(
                                end,
                                Math.round((curTime + pDur) * 100) / 100,
                            );

                            output.push({
                                text: pText,
                                vietnameseText: pVi,
                                startTime: Math.round(curTime * 100) / 100,
                                endTime: pEnd,
                                duration:
                                    Math.round((pEnd - curTime) * 100) / 100,
                            });

                            curTime = pEnd;
                        }
                    }
                    return output;
                };

                const validRaw = splitRawSegmentsByPunctuation(segments)
                    .map((seg) => {
                        const sStart = Math.max(
                            0,
                            Math.min(
                                actualDuration,
                                Number(seg.startTime) || 0,
                            ),
                        );
                        const sEnd = Math.max(
                            sStart + 0.3,
                            Math.min(
                                actualDuration,
                                Number(seg.endTime) || sStart + 2,
                            ),
                        );
                        return {
                            text: String(seg.text || '').trim(),
                            vietnameseText: String(
                                (seg as any).vietnameseText || seg.text || '',
                            ).trim(),
                            startTime: Math.round(sStart * 100) / 100,
                            endTime: Math.round(sEnd * 100) / 100,
                            duration: Math.round((sEnd - sStart) * 100) / 100,
                        };
                    })
                    .filter(
                        (seg) =>
                            seg.text &&
                            seg.text.length > 0 &&
                            seg.duration > 0.2,
                    )
                    .sort((a, b) => a.startTime - b.startTime);

                let currentCursor = 0;
                for (const seg of validRaw) {
                    // Nếu có khoảng trống phía trước (> 0.15s), tự động chèn phân đoạn âm thanh [Nhạc nền] để không bị mất tiếng
                    if (seg.startTime - currentCursor > 0.15) {
                        const gapDur =
                            Math.round((seg.startTime - currentCursor) * 100) /
                            100;
                        fullCoverageSegments.push({
                            text: '[Nhạc nền]',
                            vietnameseText: '[Nhạc nền]',
                            startTime: Math.round(currentCursor * 100) / 100,
                            endTime: Math.round(seg.startTime * 100) / 100,
                            duration: gapDur,
                        });
                    }

                    fullCoverageSegments.push(seg);
                    currentCursor = Math.max(currentCursor, seg.endTime);
                }

                // Nếu còn khoảng trống ở cuối đến hết video (> 0.15s)
                if (actualDuration - currentCursor > 0.15) {
                    const gapDur =
                        Math.round((actualDuration - currentCursor) * 100) /
                        100;
                    fullCoverageSegments.push({
                        text: '[Nhạc nền]',
                        vietnameseText: '[Nhạc nền]',
                        startTime: Math.round(currentCursor * 100) / 100,
                        endTime: Math.round(actualDuration * 100) / 100,
                        duration: gapDur,
                    });
                }
                segments = fullCoverageSegments;
            }

            // 3. Cắt audio thành từng file audio segment bằng FFmpeg & sinh file .SRT (gốc + tiếng Việt)
            this.toastr.info(
                'Đang cắt từng đoạn audio câu thoại & sinh file phụ đề SRT...',
                'Đang xử lý',
            );
            const splitResults = await electron.splitAudioSegments({
                audioPath: extractedAudioPath,
                segments: segments,
            });

            // 4. Cắt tỉa và thay thế chính xác các audio / subtitles cũ trong phạm vi [videoStart, videoEnd], bảo toàn toàn bộ âm thanh của các clip khác
            const videoStart =
                video.startTime !== undefined &&
                video.startTime !== null &&
                !isNaN(video.startTime)
                    ? Number(video.startTime)
                    : 0;
            const videoEnd =
                videoStart +
                Math.max(actualDuration, Number(video.duration) || 0);

            const sliceTrackItems = (items: any[]) => {
                const newItems: any[] = [];
                for (const item of items) {
                    const iStart = Number(item.startTime) || 0;
                    const iDur = Number(item.duration) || 0;
                    const iEnd = iStart + iDur;

                    // Không dính đến khoảng [videoStart, videoEnd] -> Giữ nguyên
                    if (
                        iEnd <= videoStart + 0.05 ||
                        iStart >= videoEnd - 0.05
                    ) {
                        newItems.push(item);
                    } else if (iStart < videoStart && iEnd > videoEnd) {
                        // Trùm qua toàn bộ clip -> Tách thành 2 mảnh (trước và sau)
                        const pieceBefore = {
                            ...item,
                            duration: Math.max(
                                0.2,
                                Math.round((videoStart - iStart) * 100) / 100,
                            ),
                        };
                        const pieceAfter = {
                            ...item,
                            id: Date.now() + Math.random(),
                            startTime: Math.round(videoEnd * 100) / 100,
                            duration: Math.max(
                                0.2,
                                Math.round((iEnd - videoEnd) * 100) / 100,
                            ),
                        };
                        newItems.push(pieceBefore, pieceAfter);
                    } else if (iStart < videoStart && iEnd > videoStart) {
                        // Cắt phần đuôi bị lấn sang clip này
                        item.duration = Math.max(
                            0.2,
                            Math.round((videoStart - iStart) * 100) / 100,
                        );
                        newItems.push(item);
                    } else if (iStart < videoEnd && iEnd > videoEnd) {
                        // Cắt phần đầu bị lấn trong clip này
                        item.startTime = Math.round(videoEnd * 100) / 100;
                        item.duration = Math.max(
                            0.2,
                            Math.round((iEnd - videoEnd) * 100) / 100,
                        );
                        newItems.push(item);
                    }
                }
                return newItems;
            };

            if (this.projectData?.scenes) {
                for (const sc of this.projectData.scenes) {
                    if (sc.extractedAudios) {
                        sc.extractedAudios = sliceTrackItems(
                            sc.extractedAudios,
                        );
                    }
                    if (sc.subtitles) {
                        sc.subtitles = sliceTrackItems(sc.subtitles);
                    }
                }
            }

            // Huỷ toàn bộ các WaveSurfer cũ để giải phóng RAM và làm mới hoàn toàn
            for (const key in this.wavesurfers) {
                try {
                    this.wavesurfers[key]?.destroy();
                } catch (e) {}
            }
            this.wavesurfers = {};

            // Đảm bảo các mảng dữ liệu luôn tồn tại
            if (!scene.extractedAudios) {
                scene.extractedAudios = [];
            }
            if (!scene.subtitles) {
                scene.subtitles = [];
            }

            if (splitResults && splitResults.length > 0) {
                splitResults.forEach((res: any, idx: number) => {
                    const segUrl = `media://${res.audioPath.replace(/\\/g, '/')}`;
                    const segStart =
                        Math.round((videoStart + Number(res.startTime)) * 100) /
                        100;
                    const segDur = Math.max(
                        0.3,
                        Math.round(
                            (Number(res.duration) ||
                                Number(res.endTime) - Number(res.startTime) ||
                                2) * 100,
                        ) / 100,
                    );
                    const segOrigText =
                        String(
                            res.originalText ||
                                (segments[idx] as any)?.originalText ||
                                res.text ||
                                (segments[idx] as any)?.text ||
                                '',
                        ).trim() || `Phần ${idx + 1}`;
                    const segViText = String(
                        res.vietnameseText ||
                            (segments[idx] as any)?.vietnameseText ||
                            segOrigText,
                    ).trim();

                    if (segStart < videoEnd + 0.05 && segDur > 0.2) {
                        const itemCommonId = Date.now() + idx;
                        // 1. Thêm vào Track Extracted Audio (Bảo toàn 100% âm thanh toàn bộ video)
                        scene.extractedAudios.push({
                            id: itemCommonId,
                            text: segOrigText,
                            originalText: segOrigText,
                            vietnameseText: segViText,
                            audioUrl: segUrl,
                            startTime: segStart,
                            duration: segDur,
                            maxDuration: segDur,
                            sourceType: 'extracted',
                            isExtractedFromVideo: true,
                        });

                        // 2. Thêm vào Track Subtitles (Bảo đảm đầy đủ 1-1 tất cả các phân đoạn như audio)
                        const subText =
                            this.currentSubtitleLang === 'vi'
                                ? segViText || segOrigText
                                : segOrigText || segViText;
                        scene.subtitles.push({
                            id: itemCommonId + 100000,
                            audioId: itemCommonId,
                            text: subText,
                            originalText: segOrigText,
                            vietnameseText: segViText,
                            translations: {
                                vi: segViText,
                                original: segOrigText,
                                en: segOrigText,
                            },
                            startTime: segStart,
                            duration: segDur,
                        });
                    }
                });
            } else {
                // Fallback nếu không cắt được
                const audioUrl = `media://${extractedAudioPath.replace(/\\/g, '/')}`;
                scene.extractedAudios.push({
                    text: '[Âm thanh gốc]',
                    audioUrl: audioUrl,
                    startTime: videoStart,
                    duration: clipDuration,
                    maxDuration: clipDuration,
                    sourceType: 'extracted',
                    isExtractedFromVideo: true,
                });
            }

            // Tự động chuẩn hoá dòng thời gian, chống đè chập và khử trùng lặp
            this.normalizeData();

            // Đồng bộ hoá danh sách media bên trái, subtitle preview và dọn dẹp WaveSurfers
            this.syncSubtitlesWithExtractedAudios();
            this.updateFilteredMediaItems();
            this.updateActiveSubtitleInfo();
            this.updateTimelineSync(true);
            this.cleanupOrphanedWaveSurfers();

            this.toastr.success(
                `Đã trích xuất âm thanh AI & tự động tạo mới phụ đề Tiếng Việt (.srt) thành công!`,
                'Hoàn tất',
                { timeOut: 6000 },
            );
            this.saveData(true);
            this.cd.detectChanges();
            setTimeout(() => {
                this.initWaveSurfers();
                this.updateLines();
                this.updateFilteredMediaItems();
                this.updateActiveSubtitleInfo();
                this.cd.detectChanges();
            }, 300);
        } catch (err: any) {
            console.error('Extract audio error', err);
            this.toastr.error(`Lỗi khi tách âm thanh: ${err?.message || err}`);
        } finally {
            video.isExtractingAudio = false;
            this.isExtractingAudio = false;
            this.processingStatusTitle = '';
            this.processingStatusMessage = '';
            this.cd.detectChanges();
        }
    }

    /**
     * Phân biệt audio thực sự được bóc tách từ chính video gốc (cần mute track video để tránh vọng/nhân đôi tiếng)
     * với giọng đọc TTS / nhạc nền / file âm thanh độc lập chèn thêm vào Track Âm thanh (KHÔNG được mute video gốc).
     */
    isExtractedFromVideoAudio(audio: any): boolean {
        if (!audio) return false;
        if (audio.isExtractedFromVideo === true || audio.sourceType === 'extracted') {
            return true;
        }
        if (
            audio.isIndependentAudio === true ||
            audio.sourceType === 'tts' ||
            audio.sourceType === 'upload'
        ) {
            return false;
        }
        // Tương thích ngược cho các dự án đã lưu trước đây:
        // Giọng đọc TTS và file âm thanh chèn rời luôn có id dạng "audio_<timestamp>"
        if (typeof audio.id === 'string' && audio.id.startsWith('audio_')) {
            return false;
        }
        const urlLower = String(audio.audioUrl || audio.path || audio.url || '').toLowerCase();
        if (/(?:^|[\\/])(tts_|voice_|standalone_tts)/i.test(urlLower)) {
            return false;
        }
        return Boolean(
            audio.originalText ||
            audio.vietnameseText ||
            audio.text === '[Âm thanh gốc]' ||
            /extracted|audio_seg|segment_/i.test(urlLower),
        );
    }

    hasExtractedAudio(scene: any, video: any): boolean {
        if (!scene || !scene.extractedAudios || !video) return false;
        return scene.extractedAudios.some(
            (a: any) =>
                this.isExtractedFromVideoAudio(a) &&
                a.startTime >= (video.startTime || 0) &&
                a.startTime < (video.startTime || 0) + (video.duration || 5),
        );
    }

    findSubtitleSceneAndIndex(
        sub: any,
    ): { scene: any; sceneIdx: number; subIdx: number } | null {
        if (!sub || !this.projectData?.scenes) return null;
        const target = sub._raw || sub;
        for (let sIdx = 0; sIdx < this.projectData.scenes.length; sIdx++) {
            const scene = this.projectData.scenes[sIdx];
            if (scene.subtitles && Array.isArray(scene.subtitles)) {
                const idx = scene.subtitles.findIndex(
                    (s: any) =>
                        s === target || (target.id && s.id === target.id),
                );
                if (idx !== -1) {
                    return { scene, sceneIdx: sIdx, subIdx: idx };
                }
            }
        }
        return null;
    }

    splitTextAndTranslations(
        sub: any,
        splitRatio: number,
        customPart1Text?: string,
        customPart2Text?: string,
    ) {
        const text = String(sub.text || '').trim();
        let part1Text = customPart1Text;
        let part2Text = customPart2Text;

        if (part1Text === undefined || part2Text === undefined) {
            const words = text.split(/\s+/).filter((w) => w.length > 0);
            if (words.length > 1) {
                const midIndex = Math.max(
                    1,
                    Math.min(
                        words.length - 1,
                        Math.round(words.length * splitRatio),
                    ),
                );
                part1Text = words.slice(0, midIndex).join(' ');
                part2Text = words.slice(midIndex).join(' ');
            } else {
                const midChar = Math.max(
                    1,
                    Math.round(text.length * splitRatio),
                );
                part1Text = text.substring(0, midChar);
                part2Text = text.substring(midChar);
            }
        }

        const splitSecondary = (
            secText: string,
        ): { part1: string; part2: string } => {
            const clean = String(secText || '').trim();
            if (!clean) return { part1: '', part2: '' };
            if (clean === text) return { part1: part1Text!, part2: part2Text! };

            const endsWithPunct = /[.?!;:\n]$/.test(part1Text!.trim());
            if (endsWithPunct) {
                const punctMatch = clean.match(
                    /^([\s\S]+?[.?!;:\n])\s+([\s\S]+)$/,
                );
                if (punctMatch && punctMatch[1] && punctMatch[2]) {
                    return {
                        part1: punctMatch[1].trim(),
                        part2: punctMatch[2].trim(),
                    };
                }
            }

            const secWords = clean.split(/\s+/).filter((w) => w.length > 0);
            if (secWords.length > 1) {
                const midSec = Math.max(
                    1,
                    Math.min(
                        secWords.length - 1,
                        Math.round(secWords.length * splitRatio),
                    ),
                );
                return {
                    part1: secWords.slice(0, midSec).join(' '),
                    part2: secWords.slice(midSec).join(' '),
                };
            }
            return { part1: clean, part2: '' };
        };

        const viSplit = splitSecondary(sub.vietnameseText);
        const origSplit = splitSecondary(sub.originalText);

        const trans1: any = {};
        const trans2: any = {};
        if (sub.translations && typeof sub.translations === 'object') {
            for (const k in sub.translations) {
                const s = splitSecondary(sub.translations[k]);
                trans1[k] = s.part1;
                trans2[k] = s.part2;
            }
        }

        return {
            part1Text: (part1Text || '').trim(),
            part2Text: (part2Text || '').trim(),
            viPart1:
                viSplit.part1 ||
                (this.isLikelyVietnamese(part1Text || '')
                    ? (part1Text || '').trim()
                    : ''),
            viPart2:
                viSplit.part2 ||
                (this.isLikelyVietnamese(part2Text || '')
                    ? (part2Text || '').trim()
                    : ''),
            origPart1:
                origSplit.part1 ||
                (!this.isLikelyVietnamese(part1Text || '')
                    ? (part1Text || '').trim()
                    : ''),
            origPart2:
                origSplit.part2 ||
                (!this.isLikelyVietnamese(part2Text || '')
                    ? (part2Text || '').trim()
                    : ''),
            trans1,
            trans2,
        };
    }

    splitSubtitleItem(
        sub: any,
        sceneIdx?: number,
        sIdx?: number,
        customCutTime?: number,
    ) {
        if (!sub) sub = this.activeItem;
        if (!sub) return;

        const loc = this.findSubtitleSceneAndIndex(sub);
        if (!loc) return;
        const scene = loc.scene;
        const targetIdx = loc.subIdx;
        const targetSub = scene.subtitles[targetIdx];

        const start = Number(targetSub.startTime) || 0;
        const duration = Number(targetSub.duration) || 3;
        const end = start + duration;

        let cutTime =
            customCutTime !== undefined
                ? customCutTime
                : this.currentTimelineTime;
        if (cutTime <= start + 0.2 || cutTime >= end - 0.2) {
            cutTime = start + duration / 2;
        }

        const firstDuration = Math.max(
            0.2,
            Math.round((cutTime - start) * 100) / 100,
        );
        const secondDuration = Math.max(
            0.2,
            Math.round((end - cutTime) * 100) / 100,
        );
        const ratio = Math.max(0.1, Math.min(0.9, firstDuration / duration));

        const splitData = this.splitTextAndTranslations(targetSub, ratio);

        targetSub.duration = firstDuration;
        targetSub.text = splitData.part1Text;
        targetSub.vietnameseText = splitData.viPart1;
        targetSub.originalText = splitData.origPart1;
        targetSub.translations = splitData.trans1;

        const newSub = {
            ...targetSub,
            id: Date.now() + Math.random(),
            startTime: Math.round(cutTime * 100) / 100,
            duration: secondDuration,
            text: splitData.part2Text,
            vietnameseText: splitData.viPart2,
            originalText: splitData.origPart2,
            translations: splitData.trans2,
        };

        scene.subtitles.splice(targetIdx + 1, 0, newSub);

        this.normalizeData();
        this.saveData(true);
        this.updateActiveSubtitleInfo();
        this.updateFilteredMediaItems();
        this.cd.detectChanges();
        this.toastr.success('Đã tách phân đoạn phụ đề thành công!');
    }

    splitActiveSubtitleAtCursor(textarea?: any) {
        const sub = this.activeItem;
        if (!sub) {
            this.toastr.warning('Vui lòng chọn một phân đoạn phụ đề để tách.');
            return;
        }

        const loc = this.findSubtitleSceneAndIndex(sub);
        if (!loc) return;
        const targetSub = loc.scene.subtitles[loc.subIdx];
        const text = String(targetSub.text || '');

        let cursorPos = -1;
        if (textarea && typeof textarea.selectionStart === 'number') {
            cursorPos = textarea.selectionStart;
        }

        if (cursorPos <= 0 || cursorPos >= text.length) {
            const punctIdx = text.search(/[.?!…\n]/);
            if (punctIdx > 0 && punctIdx < text.length - 1) {
                cursorPos = punctIdx + 1;
            } else {
                const words = text.split(/\s+/).filter((w) => w.length > 0);
                if (words.length > 1) {
                    const mid = Math.ceil(words.length / 2);
                    const p1 = words.slice(0, mid).join(' ');
                    cursorPos = p1.length;
                } else {
                    cursorPos = Math.floor(text.length / 2);
                }
            }
        }

        const p1 = text.substring(0, cursorPos).trim();
        const p2 = text.substring(cursorPos).trim();

        if (!p1 || !p2) {
            this.toastr.warning(
                'Vui lòng đặt con trỏ vào giữa ô văn bản để tách.',
            );
            return;
        }

        const totalLen = Math.max(1, text.length);
        const ratio = Math.max(0.1, Math.min(0.9, p1.length / totalLen));

        const totalDur = Number(targetSub.duration) || 3;
        const d1 = Math.max(0.3, Math.round(totalDur * ratio * 10) / 10);
        const d2 = Math.max(0.3, Math.round((totalDur - d1) * 10) / 10);
        const start = Number(targetSub.startTime) || 0;
        const cutTime = Math.round((start + d1) * 100) / 100;

        const splitData = this.splitTextAndTranslations(
            targetSub,
            ratio,
            p1,
            p2,
        );

        targetSub.duration = d1;
        targetSub.text = splitData.part1Text;
        targetSub.vietnameseText = splitData.viPart1;
        targetSub.originalText = splitData.origPart1;
        targetSub.translations = splitData.trans1;

        const newSub = {
            ...targetSub,
            id: Date.now() + Math.random(),
            startTime: cutTime,
            duration: d2,
            text: splitData.part2Text,
            vietnameseText: splitData.viPart2,
            originalText: splitData.origPart2,
            translations: splitData.trans2,
        };

        loc.scene.subtitles.splice(loc.subIdx + 1, 0, newSub);

        this.normalizeData();
        this.saveData(true);
        this.updateActiveSubtitleInfo();
        this.updateFilteredMediaItems();
        this.cd.detectChanges();
        this.toastr.success(
            `Đã tách phụ đề thành 2 đoạn: "${p1.length > 20 ? p1.substring(0, 20) + '...' : p1}" (${d1}s) và "${p2.length > 20 ? p2.substring(0, 20) + '...' : p2}" (${d2}s)!`,
        );
    }

    splitActiveSubtitleAtPlayhead() {
        if (!this.activeItem) return;
        const loc = this.findSubtitleSceneAndIndex(this.activeItem);
        if (!loc) return;
        this.splitSubtitleItem(
            this.activeItem,
            loc.sceneIdx,
            loc.subIdx,
            this.currentTimelineTime,
        );
    }

    splitActiveSubtitleInHalf(targetSub?: any) {
        const sub = targetSub || this.activeItem;
        if (!sub) return;
        const loc = this.findSubtitleSceneAndIndex(sub);
        if (!loc) return;
        const target = loc.scene.subtitles[loc.subIdx];
        const cutTime =
            (Number(target.startTime) || 0) +
            (Number(target.duration) || 3) / 2;
        this.splitSubtitleItem(target, loc.sceneIdx, loc.subIdx, cutTime);
    }

    smartAutoSplitSubtitle(targetSub?: any) {
        const sub = targetSub || this.activeItem;
        if (!sub) return;

        const loc = this.findSubtitleSceneAndIndex(sub);
        if (!loc) return;
        const target = loc.scene.subtitles[loc.subIdx];
        const text = String(target.text || '').trim();
        const duration = Number(target.duration) || 3;
        const startTime = Number(target.startTime) || 0;

        let parts = text
            .split(/(?<=[.?!…\n])\s+/)
            .map((p) => p.trim())
            .filter((p) => p.length > 0);
        if (parts.length <= 1) {
            parts = text
                .split(/(?<=[,;:—–])\s+/)
                .map((p) => p.trim())
                .filter((p) => p.length > 0);
        }
        if (parts.length <= 1) {
            const words = text.split(/\s+/).filter((w) => w.length > 0);
            if (words.length >= 6) {
                const mid = Math.ceil(words.length / 2);
                parts = [
                    words.slice(0, mid).join(' '),
                    words.slice(mid).join(' '),
                ];
            }
        }

        if (parts.length <= 1) {
            this.toastr.info('Phụ đề này đã đủ ngắn gọn, không cần tách thêm.');
            return;
        }

        let viParts: string[] = [];
        if (target.vietnameseText && target.vietnameseText.trim() !== text) {
            const viText = target.vietnameseText.trim();
            viParts = viText
                .split(/(?<=[.?!…\n])\s+/)
                .map((p) => p.trim())
                .filter((p) => p.length > 0);
            if (viParts.length !== parts.length) {
                viParts = viText
                    .split(/(?<=[,;:—–])\s+/)
                    .map((p) => p.trim())
                    .filter((p) => p.length > 0);
            }
            if (viParts.length !== parts.length) {
                const viWords = viText.split(/\s+/).filter((w) => w.length > 0);
                const totalWords = viWords.length;
                viParts = [];
                let viWordCursor = 0;
                const totalChars =
                    parts.reduce((acc, p) => acc + p.length, 0) || 1;
                for (let i = 0; i < parts.length; i++) {
                    if (i === parts.length - 1) {
                        viParts.push(viWords.slice(viWordCursor).join(' '));
                    } else {
                        const chunkCount = Math.max(
                            1,
                            Math.round(
                                totalWords * (parts[i].length / totalChars),
                            ),
                        );
                        viParts.push(
                            viWords
                                .slice(viWordCursor, viWordCursor + chunkCount)
                                .join(' '),
                        );
                        viWordCursor += chunkCount;
                    }
                }
            }
        }

        const totalChars = parts.reduce((acc, p) => acc + p.length, 0) || 1;
        const newSubs: any[] = [];
        let curTime = startTime;

        for (let i = 0; i < parts.length; i++) {
            const pText = parts[i];
            const pViText =
                viParts[i] || (this.isLikelyVietnamese(pText) ? pText : '');
            const pDur =
                i === parts.length - 1
                    ? Math.max(
                          0.3,
                          Math.round((startTime + duration - curTime) * 100) /
                              100,
                      )
                    : Math.max(
                          0.3,
                          Math.round(
                              duration * (pText.length / totalChars) * 100,
                          ) / 100,
                      );

            newSubs.push({
                ...target,
                id: Date.now() + i + Math.random(),
                startTime: Math.round(curTime * 100) / 100,
                duration: pDur,
                text: pText,
                vietnameseText: pViText,
                originalText: !this.isLikelyVietnamese(pText) ? pText : '',
                translations: {
                    vi: pViText,
                    original: !this.isLikelyVietnamese(pText) ? pText : pText,
                    en: !this.isLikelyVietnamese(pText) ? pText : '',
                },
            });

            curTime += pDur;
        }

        loc.scene.subtitles.splice(loc.subIdx, 1, ...newSubs);

        this.activeItem = newSubs[0];
        this.normalizeData();
        this.saveData(true);
        this.updateActiveSubtitleInfo();
        this.updateFilteredMediaItems();
        this.cd.detectChanges();
        this.toastr.success(
            `Đã tự động tách phụ đề thành ${newSubs.length} phân đoạn ngắn gọn!`,
        );
    }

    autoSplitAllLongSubtitles(scope: 'all' | 'selected' = 'all') {
        if (!this.projectData?.scenes) return;

        let splitCount = 0;
        for (let sIdx = 0; sIdx < this.projectData.scenes.length; sIdx++) {
            const scene = this.projectData.scenes[sIdx];
            if (!scene.subtitles || !Array.isArray(scene.subtitles)) continue;

            const newSubList: any[] = [];
            for (let subIdx = 0; subIdx < scene.subtitles.length; subIdx++) {
                const sub = scene.subtitles[subIdx];
                if (
                    scope === 'selected' &&
                    !this.selectedItems.has(sub) &&
                    this.activeItem !== sub
                ) {
                    newSubList.push(sub);
                    continue;
                }

                const text = String(sub.text || '').trim();
                const words = text.split(/\s+/).filter((w) => w.length > 0);
                const hasMultipleSentences = /(?<=[.?!…\n])\s+/.test(text);
                const isLong =
                    text.length > 35 ||
                    words.length > 8 ||
                    hasMultipleSentences;

                if (isLong && (Number(sub.duration) || 0) >= 1.5) {
                    let parts = text
                        .split(/(?<=[.?!…\n])\s+/)
                        .map((p) => p.trim())
                        .filter((p) => p.length > 0);
                    if (parts.length <= 1) {
                        parts = text
                            .split(/(?<=[,;:—–])\s+/)
                            .map((p) => p.trim())
                            .filter((p) => p.length > 0);
                    }
                    if (parts.length <= 1 && words.length >= 8) {
                        const mid = Math.ceil(words.length / 2);
                        parts = [
                            words.slice(0, mid).join(' '),
                            words.slice(mid).join(' '),
                        ];
                    }

                    if (parts.length > 1) {
                        splitCount++;
                        const duration = Number(sub.duration) || 3;
                        const startTime = Number(sub.startTime) || 0;
                        const totalChars =
                            parts.reduce((acc, p) => acc + p.length, 0) || 1;

                        let viParts: string[] = [];
                        if (
                            sub.vietnameseText &&
                            sub.vietnameseText.trim() !== text
                        ) {
                            const viText = sub.vietnameseText.trim();
                            viParts = viText
                                .split(/(?<=[.?!…\n])\s+/)
                                .map((p) => p.trim())
                                .filter((p) => p.length > 0);
                            if (viParts.length !== parts.length) {
                                viParts = viText
                                    .split(/(?<=[,;:—–])\s+/)
                                    .map((p) => p.trim())
                                    .filter((p) => p.length > 0);
                            }
                            if (viParts.length !== parts.length) {
                                const viWords = viText
                                    .split(/\s+/)
                                    .filter((w) => w.length > 0);
                                const totalWords = viWords.length;
                                viParts = [];
                                let viWordCursor = 0;
                                for (let i = 0; i < parts.length; i++) {
                                    if (i === parts.length - 1) {
                                        viParts.push(
                                            viWords
                                                .slice(viWordCursor)
                                                .join(' '),
                                        );
                                    } else {
                                        const chunkCount = Math.max(
                                            1,
                                            Math.round(
                                                totalWords *
                                                    (parts[i].length /
                                                        totalChars),
                                            ),
                                        );
                                        viParts.push(
                                            viWords
                                                .slice(
                                                    viWordCursor,
                                                    viWordCursor + chunkCount,
                                                )
                                                .join(' '),
                                        );
                                        viWordCursor += chunkCount;
                                    }
                                }
                            }
                        }

                        let curTime = startTime;
                        for (let i = 0; i < parts.length; i++) {
                            const pText = parts[i];
                            const pViText =
                                viParts[i] ||
                                (this.isLikelyVietnamese(pText) ? pText : '');
                            const pDur =
                                i === parts.length - 1
                                    ? Math.max(
                                          0.3,
                                          Math.round(
                                              (startTime + duration - curTime) *
                                                  100,
                                          ) / 100,
                                      )
                                    : Math.max(
                                          0.3,
                                          Math.round(
                                              duration *
                                                  (pText.length / totalChars) *
                                                  100,
                                          ) / 100,
                                      );

                            newSubList.push({
                                ...sub,
                                id: Date.now() + i + Math.random(),
                                startTime: Math.round(curTime * 100) / 100,
                                duration: pDur,
                                text: pText,
                                vietnameseText: pViText,
                                originalText: !this.isLikelyVietnamese(pText)
                                    ? pText
                                    : '',
                                translations: {
                                    vi: pViText,
                                    original: !this.isLikelyVietnamese(pText)
                                        ? pText
                                        : pText,
                                    en: !this.isLikelyVietnamese(pText)
                                        ? pText
                                        : '',
                                },
                            });
                            curTime += pDur;
                        }
                        continue;
                    }
                }
                newSubList.push(sub);
            }
            scene.subtitles = newSubList;
        }

        if (splitCount > 0) {
            this.normalizeData();
            this.saveData(true);
            this.updateActiveSubtitleInfo();
            this.updateFilteredMediaItems();
            this.cd.detectChanges();
            this.toastr.success(
                `Đã tự động tách ${splitCount} câu phụ đề dài thành các phân đoạn ngắn!`,
            );
        } else {
            this.toastr.info('Không có phân đoạn phụ đề nào quá dài cần tách.');
        }
    }

    async exportCurrentSubtitles() {
        const electron = (window as any).electron;
        if (!electron || !electron.exportSubtitles) {
            this.toastr.warning('Tính năng chỉ hỗ trợ trên Desktop.');
            return;
        }

        const allSubs: any[] = [];
        if (this.projectData?.scenes) {
            for (const scene of this.projectData.scenes) {
                if (scene.subtitles) {
                    for (const sub of scene.subtitles) {
                        if (!sub.disabled && sub.text && sub.text.trim()) {
                            allSubs.push({
                                text: sub.text.trim(),
                                startTime: Number(sub.startTime) || 0,
                                duration: Number(sub.duration) || 2,
                            });
                        }
                    }
                }
            }
        }

        if (allSubs.length === 0) {
            this.toastr.warning('Chưa có nội dung phụ đề nào để xuất.');
            return;
        }

        const videoPath =
            this.activeVideo?.videoUrl ||
            this.projectData?.scenes?.[0]?.videos?.[0]?.videoUrl ||
            'project_subtitles';
        const result = await electron.exportSubtitles({
            videoPath: videoPath,
            subtitles: allSubs,
            filename: `subtitles_${this.data.uuid || Date.now()}`,
        });

        if (result && result.success) {
            this.toastr.success(
                `Đã xuất phụ đề: ${result.srtPath}`,
                'Thành công',
                { timeOut: 6000 },
            );
        } else {
            this.toastr.error(
                'Lỗi khi xuất file phụ đề: ' + (result?.error || ''),
            );
        }
    }

    activeItem: any = null;

    setActiveItem(item: any, event?: MouseEvent) {
        if (event) event.stopPropagation();

        if (event && (event.shiftKey || event.ctrlKey || event.metaKey)) {
            if (item) {
                if (this.selectedItems.has(item)) {
                    this.selectedItems.delete(item);
                    if (this.activeItem === item) {
                        this.activeItem =
                            this.selectedItems.size > 0
                                ? Array.from(this.selectedItems)[0]
                                : null;
                    }
                } else {
                    this.selectedItems.add(item);
                    this.activeItem = item;
                }
            }
        } else {
            this.activeItem = item;
            if (item) {
                if (!this.selectedItems.has(item)) {
                    this.selectedItems.clear();
                    this.selectedItems.add(item);
                }
            } else {
                this.selectedItems.clear();
            }
        }

        if (this.activeItem && this.activeItem.audioUrl) {
            this.initInspectorWaveSurfer(this.activeItem.audioUrl);
        } else {
            this.destroyInspectorWaveSurfer();
        }

        if (item && item.videoUrl) {
            if (item.disabled) {
                this.updateTimelineSync(true);
            } else if ((Number(item.trackIndex) || 0) > 0) {
                this.previewOverlayVideoUrl = item.videoUrl;
                this.activeOverlayVideo = item;
            } else {
                this.previewVideoUrl = item.videoUrl;
                this.previewImageUrl = item.imageUrl || null;
                this.activeVideo = item;
                this.selectedFrame = item.frame || null;
                if (this.selectedFrame && !this.selectedFrame.bgDataUrl) {
                    this.loadFrameAssets();
                }
            }
        } else if (item && item.imageUrl && !item.videoUrl) {
            if (item.disabled) {
                this.updateTimelineSync(true);
            } else {
                this.previewOverlayImageUrl = item.imageUrl;
                this.previewImageUrl = item.imageUrl;
                this.activeImage = item;
            }
        }

        // Tự động đồng bộ context data khi chọn item
        if (item) {
            const itemType = this.getItemType(item);
            if (itemType === 'video') {
                const ctx = this.findVideoContext(item);
                if (ctx) {
                    this.selectedContextData = {
                        video: item,
                        scene: ctx.scene,
                        sceneIdx: ctx.sceneIdx,
                        vIdx: ctx.vIdx,
                        type: 'video',
                    };
                }
                if (item.frame !== undefined) {
                    this.selectedFrame = item.frame || null;
                    if (this.selectedFrame && !this.selectedFrame.bgDataUrl) {
                        this.loadFrameAssets();
                    }
                }
            }
        }

        if (!item) {
            this.updateTimelineSync();
        } else {
            this.updateActiveSubtitleInfo();
        }
        this.cd.detectChanges();
    }

    findVideoContext(
        videoItem: any,
    ): { scene: any; sceneIdx: number; vIdx: number } | null {
        if (!videoItem || !this.projectData?.scenes) return null;
        for (let sIdx = 0; sIdx < this.projectData.scenes.length; sIdx++) {
            const scene = this.projectData.scenes[sIdx];
            if (scene.videos) {
                const vIdx = scene.videos.indexOf(videoItem);
                if (vIdx !== -1) {
                    return { scene, sceneIdx: sIdx, vIdx };
                }
            }
        }
        return null;
    }

    findPreviousVideoUrl(videoItem: any): string | null {
        const ctx = this.findVideoContext(videoItem);
        if (!ctx) return null;
        const { scene, sceneIdx, vIdx } = ctx;
        if (vIdx > 0 && scene.videos && scene.videos[vIdx - 1]) {
            return scene.videos[vIdx - 1].videoUrl || null;
        } else if (sceneIdx > 0 && this.projectData?.scenes?.[sceneIdx - 1]) {
            const prevScene = this.projectData.scenes[sceneIdx - 1];
            if (prevScene.videos && prevScene.videos.length > 0) {
                return (
                    prevScene.videos[prevScene.videos.length - 1].videoUrl ||
                    null
                );
            } else if (prevScene.videoUrl) {
                return prevScene.videoUrl;
            }
        }
        return null;
    }

    isReferenceCharSelectedForVideo(videoItem: any, char: any): boolean {
        if (!videoItem || !char) return false;
        const charName = char.name || char.role || '';
        if (!charName) return false;
        const prompt =
            (videoItem.prompt || '') + ' ' + (videoItem.imagePrompt || '');
        return (
            prompt.includes(`[Character '${charName}'`) ||
            prompt.includes(`[Character '${charName}':`)
        );
    }

    toggleReferenceCharForVideo(videoItem: any, char: any) {
        if (!videoItem || !char) return;
        const charName = char.name || char.role || '';
        if (!charName) return;

        const charToken = `[Character '${charName}'`;
        const charDesc = char.prompt || char.appearance || '';
        const fullCharTag = `[Character '${charName}': ${charDesc}]`;

        let p = videoItem.prompt || '';
        if (p.includes(charToken)) {
            const escapedName = charName.replace(
                /[-\/\\^$*+?.()|[\]{}]/g,
                '\\$&',
            );
            const regex = new RegExp(
                `\\s*\\[Character '${escapedName}'[\\s\\S]*?\\]`,
                'g',
            );
            videoItem.prompt = p.replace(regex, '').trim();
            this.toastr.info(`Đã gỡ nhân vật ${charName} khỏi prompt video.`);
        } else {
            videoItem.prompt = p ? `${fullCharTag}\n\n${p}` : fullCharTag;
            this.toastr.success(
                `Đã thêm nhân vật ${charName} vào prompt video.`,
            );
        }
        this.markDirty();
        this.cd.detectChanges();
    }

    getDialogueForVideo(videoItem: any): string {
        const ctx = this.findVideoContext(videoItem);
        if (!ctx) return '';
        const { scene, vIdx } = ctx;
        if (!scene || !scene.subtitles || !scene.videos) return '';

        let partStartTime = 0;
        if (vIdx >= 0) {
            for (let i = 0; i < vIdx; i++) {
                partStartTime += scene.videos[i].duration || 0;
            }
        }

        const dur = videoItem.duration || 0;
        let partEndTime = dur > 0 ? partStartTime + dur : 99999;

        let dialogueWords: string[] = [];
        let currentSubTime = 0;

        for (const sub of scene.subtitles) {
            let subDuration = 0;
            if (sub.duration) {
                subDuration = sub.duration;
            } else if (sub.text) {
                subDuration = Math.max(
                    1,
                    sub.text.trim().split(/\s+/).length / 4,
                );
            }

            const subStartTime = currentSubTime;
            const subEndTime = currentSubTime + subDuration;

            if (subStartTime < partEndTime && subEndTime > partStartTime) {
                if (sub.text) {
                    const textStr = sub.text.trim();
                    const words = textStr.split(/\s+/);
                    if (
                        subStartTime >= partStartTime &&
                        subEndTime <= partEndTime
                    ) {
                        dialogueWords.push(...words);
                    } else {
                        const overlapStart = Math.max(
                            0,
                            partStartTime - subStartTime,
                        );
                        const overlapEnd = Math.min(
                            subDuration,
                            partEndTime - subStartTime,
                        );
                        const startRatio = overlapStart / subDuration;
                        const endRatio = overlapEnd / subDuration;
                        let startIndex = Math.round(startRatio * words.length);
                        let endIndex = Math.round(endRatio * words.length);
                        dialogueWords.push(
                            ...words.slice(startIndex, endIndex),
                        );
                    }
                }
            }
            currentSubTime = subEndTime;
        }

        return dialogueWords.join(' ').trim();
    }

    addDialogueToVideoPrompt(videoItem: any) {
        if (!videoItem) return;
        let dialogue = this.getDialogueForVideo(videoItem);
        if (!dialogue) {
            dialogue = 'Nhập lời thoại của bạn vào đây...';
            this.toastr.info(
                'Không tìm thấy lời thoại trong cảnh, đã chèn mẫu lời thoại.',
            );
        }

        const dialogText = `[Speaker says: "${dialogue}"]`;
        if (videoItem.prompt) {
            if (videoItem.prompt.includes(dialogText)) {
                this.toastr.info('Lời thoại đã tồn tại trong prompt.');
                return;
            }
            videoItem.prompt += '\n\n' + dialogText;
        } else {
            videoItem.prompt = dialogText;
        }
        this.markDirty();
        this.cd.detectChanges();
        this.toastr.success('Đã thêm lời thoại vào prompt video!');
    }

    openDirectorModeForVideo(videoItem: any) {
        if (!videoItem) return;
        const dialogRef = this.dialog.open(DirectorModeComponent, {
            width: '650px',
            maxWidth: '95vw',
            panelClass: 'dark-theme-dialog',
            data: {
                prompt: videoItem.prompt || '',
                videoPrompt: videoItem.videoPrompt || '',
                targetName: 'Apply to Scene Prompt',
                controlImageUrl: videoItem.controlImageUrl || null,
                aspectRatio: this.projectData?.aspectRatio || '16:9',
            },
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result) {
                let promptResult =
                    typeof result === 'string' ? result : result.prompt;
                if (
                    typeof result !== 'string' &&
                    result.controlImageUrl !== undefined
                ) {
                    videoItem.controlImageUrl = result.controlImageUrl;
                }

                let currentPrompt = videoItem.prompt
                    ? videoItem.prompt.trim()
                    : '';
                currentPrompt = currentPrompt
                    .replace(/\[(?:Director|Cinematography):.*?\]/g, '')
                    .replace(/\n{3,}/g, '\n\n')
                    .trim();

                if (currentPrompt) {
                    videoItem.prompt =
                        '[Cinematography: ' +
                        promptResult +
                        ']\n\n' +
                        currentPrompt;
                } else {
                    videoItem.prompt = '[Cinematography: ' + promptResult + ']';
                }

                if (videoItem.imagePrompt !== undefined) {
                    let curImgPrompt = videoItem.imagePrompt
                        ? videoItem.imagePrompt.trim()
                        : '';
                    curImgPrompt = curImgPrompt
                        .replace(/\[(?:Director|Cinematography):.*?\]/g, '')
                        .replace(/\n{3,}/g, '\n\n')
                        .trim();
                    videoItem.imagePrompt = curImgPrompt
                        ? '[Cinematography: ' +
                          promptResult +
                          ']\n\n' +
                          curImgPrompt
                        : '[Cinematography: ' + promptResult + ']';
                }

                this.markDirty();
                this.saveData();
                this.cd.detectChanges();
                this.toastr.success(
                    'Đã áp dụng thông số Director Mode cho Video!',
                );
            }
        });
    }

    async onVideoImageUpload(event: any, videoItem: any) {
        const file = event.target.files?.[0];
        if (!file || !videoItem) return;

        const electron = (window as any).electron;
        if (electron && electron.saveFile) {
            try {
                const reader = new FileReader();
                reader.onload = async (e: any) => {
                    const base64 = e.target.result;
                    const cleanBase64 = base64.replace(
                        /^data:image\/\w+;base64,/,
                        '',
                    );
                    const saveRes = await electron.saveBase64({
                        base64Data: cleanBase64,
                        filename: `video_thumb_${Date.now()}.png`,
                        subDir: this.projectData?.mediaDir || 'video_assets',
                    });
                    if (saveRes && saveRes.success) {
                        videoItem.imageUrl = 'file://' + saveRes.path;
                        this.previewImageUrl = videoItem.imageUrl;
                        this.markDirty();
                        this.saveData();
                        this.cd.detectChanges();
                        this.toastr.success('Đã tải ảnh lên cho Video!');
                    }
                };
                reader.readAsDataURL(file);
            } catch (err: any) {
                this.toastr.error('Lỗi khi lưu ảnh: ' + err.message);
            }
        } else {
            const url = URL.createObjectURL(file);
            videoItem.imageUrl = url;
            this.previewImageUrl = url;
            this.markDirty();
            this.cd.detectChanges();
            this.toastr.success('Đã tải ảnh preview lên!');
        }
        event.target.value = '';
    }

    removeVideoImage(videoItem: any) {
        if (!videoItem) return;
        videoItem.imageUrl = null;
        videoItem.controlImageUrl = null;
        this.previewImageUrl = null;
        this.markDirty();
        this.saveData();
        this.cd.detectChanges();
        this.toastr.info('Đã gỡ ảnh khỏi video.');
    }

    inspectorWaveSurfer: WaveSurfer | null = null;
    isInspectorAudioPlaying: boolean = false;

    destroyInspectorWaveSurfer() {
        if (this.inspectorWaveSurfer) {
            try {
                this.inspectorWaveSurfer.destroy();
            } catch (e) {}
            this.inspectorWaveSurfer = null;
            this.isInspectorAudioPlaying = false;
        }
    }

    initInspectorWaveSurfer(audioUrl: string) {
        this.destroyInspectorWaveSurfer();
        if (!audioUrl) return;

        setTimeout(() => {
            const container =
                document.getElementById('inspector-waveform-audio-container') ||
                document.getElementById('inspector-waveform-sub-container') ||
                document.getElementById('inspector-waveform-container');
            if (!container) return;

            try {
                container.innerHTML = '';
                const ws = WaveSurfer.create({
                    container: container,
                    waveColor: '#818cf8',
                    progressColor: '#c084fc',
                    cursorColor: '#f43f5e',
                    height: 44,
                    barWidth: 2,
                    barGap: 2,
                    barRadius: 2,
                    interact: true,
                });

                this.loadAudioToWaveSurfer(ws, audioUrl);

                ws.on('play', () => {
                    this.isInspectorAudioPlaying = true;
                    this.cd.detectChanges();
                });

                ws.on('pause', () => {
                    this.isInspectorAudioPlaying = false;
                    this.cd.detectChanges();
                });

                ws.on('finish', () => {
                    this.isInspectorAudioPlaying = false;
                    this.cd.detectChanges();
                });

                this.inspectorWaveSurfer = ws;
            } catch (err) {
                console.error('Error creating inspector WaveSurfer:', err);
            }
        }, 120);
    }

    toggleInspectorWaveSurfer() {
        if (this.inspectorWaveSurfer) {
            try {
                if (this.inspectorWaveSurfer.isPlaying()) {
                    this.inspectorWaveSurfer.pause();
                } else {
                    this.inspectorWaveSurfer.play();
                }
                return;
            } catch (e) {
                console.warn('Inspector WaveSurfer play error:', e);
            }
        }
        if (this.activeItem && this.activeItem.audioUrl) {
            this.playDirectAudio(this.activeItem.audioUrl);
        }
    }

    mediaFilterTab: 'image' | 'video' | 'audio' | 'text' = 'video';
    mediaSearchText: string = '';
    previewSnippetAudio: HTMLAudioElement | null = null;
    playingAudioSnippetUrl: string | null = null;

    seekTimelineTo(seconds: number) {
        this.currentTimelineTime = Math.max(0, seconds || 0);
        this.updateTimelineSync(true);
        this.cd.detectChanges();
    }

    seekTimelineToStart() {
        this.seekTimelineTo(0);
    }

    formatTimelineTime(seconds: number): string {
        if (!seconds || isNaN(seconds) || seconds < 0) return '00:00';
        const totalSecs = Math.floor(seconds);
        const hours = Math.floor(totalSecs / 3600);
        const mins = Math.floor((totalSecs % 3600) / 60);
        const secs = totalSecs % 60;
        if (hours > 0) {
            return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
        }
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }

    ensureMediaLibraryPool() {
        if (!this.projectData) this.projectData = { scenes: [] };
        if (!this.projectData.mediaLibraryPool) {
            this.projectData.mediaLibraryPool = {
                videos: [],
                images: [],
                audios: [],
                subtitles: [],
                texts: [],
                deletedKeys: [],
            };
        }
        if (!this.projectData.mediaLibraryPool.videos)
            this.projectData.mediaLibraryPool.videos = [];
        if (!this.projectData.mediaLibraryPool.images)
            this.projectData.mediaLibraryPool.images = [];
        if (!this.projectData.mediaLibraryPool.audios)
            this.projectData.mediaLibraryPool.audios = [];
        if (!this.projectData.mediaLibraryPool.subtitles)
            this.projectData.mediaLibraryPool.subtitles = [];
        if (!this.projectData.mediaLibraryPool.texts)
            this.projectData.mediaLibraryPool.texts = [];
        if (!this.projectData.mediaLibraryPool.deletedKeys)
            this.projectData.mediaLibraryPool.deletedKeys = [];
    }

    unmarkDeletedKey(keyOrIdOrUrl: string | any) {
        if (!keyOrIdOrUrl) return;
        this.ensureMediaLibraryPool();
        const delList = this.projectData.mediaLibraryPool.deletedKeys || [];
        if (!delList || delList.length === 0) return;

        let searchKeys: string[] = [];
        if (typeof keyOrIdOrUrl === 'string') {
            searchKeys.push(keyOrIdOrUrl.trim());
            searchKeys.push(
                keyOrIdOrUrl
                    .replace(/^file:\/\//i, '')
                    .replace(/^media:\/\//i, '')
                    .trim(),
            );
        } else if (typeof keyOrIdOrUrl === 'object') {
            const id = keyOrIdOrUrl.id;
            const url =
                keyOrIdOrUrl.videoUrl ||
                keyOrIdOrUrl.imageUrl ||
                keyOrIdOrUrl.controlImageUrl ||
                keyOrIdOrUrl.audioUrl ||
                keyOrIdOrUrl.url ||
                keyOrIdOrUrl.src;
            if (id) {
                searchKeys.push(String(id).trim());
                searchKeys.push(`id_${id}`.trim());
            }
            if (url) {
                searchKeys.push(String(url).trim());
                searchKeys.push(
                    String(url)
                        .replace(/^file:\/\//i, '')
                        .replace(/^media:\/\//i, '')
                        .trim(),
                );
            }
        }

        this.projectData.mediaLibraryPool.deletedKeys = delList.filter(
            (k: string) => {
                if (!k) return false;
                const cleanK = String(k).trim();
                return !searchKeys.some(
                    (sk) =>
                        sk &&
                        (sk === cleanK ||
                            sk.endsWith(cleanK) ||
                            cleanK.endsWith(sk)),
                );
            },
        );
    }

    addMediaItemToPool(type: 'video' | 'image' | 'audio', item: any) {
        if (!item) return;
        this.ensureMediaLibraryPool();
        const pool = this.projectData.mediaLibraryPool;
        if (type === 'video') {
            if (!pool.videos) pool.videos = [];
            const vUrl =
                item.videoUrl ||
                item.url ||
                item.src ||
                item.path ||
                item.videoPath ||
                item.file ||
                item.sourceUrl;
            const vImg =
                item.imageUrl ||
                item.controlImageUrl ||
                item.thumbUrl ||
                item.poster;
            const key = (item.id ? `id_${item.id}` : vUrl || vImg || '').trim();
            const exists = pool.videos.some((v: any) => {
                const existingUrl =
                    v.videoUrl ||
                    v.url ||
                    v.src ||
                    v.path ||
                    v.videoPath ||
                    v.file ||
                    v.sourceUrl;
                const existingKey = (
                    v.id ? `id_${v.id}` : existingUrl || ''
                ).trim();
                return (
                    (v.id && item.id && v.id === item.id) ||
                    (vUrl && existingUrl && vUrl === existingUrl) ||
                    (key && existingKey && key === existingKey)
                );
            });
            if (!exists && (vUrl || vImg || item.id)) {
                pool.videos.push({
                    id:
                        item.id ||
                        `pool_v_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                    prompt: item.prompt || '',
                    videoUrl: vUrl || null,
                    imageUrl: vImg || null,
                    controlImageUrl: item.controlImageUrl || null,
                    duration:
                        Number(item.duration) || Number(item.maxDuration) || 5,
                    maxDuration:
                        Number(item.maxDuration) || Number(item.duration) || 5,
                    type: 'video',
                });
            }
        } else if (type === 'image') {
            if (!pool.images) pool.images = [];
            const imgUrl =
                item.imageUrl ||
                item.controlImageUrl ||
                item.url ||
                item.src ||
                item.path ||
                item.imagePath;
            const key = (item.id ? `id_${item.id}` : imgUrl || '').trim();
            const exists = pool.images.some((img: any) => {
                const existingUrl =
                    img.imageUrl ||
                    img.controlImageUrl ||
                    img.url ||
                    img.src ||
                    img.path ||
                    img.imagePath;
                const existingKey = (
                    img.id ? `id_${img.id}` : existingUrl || ''
                ).trim();
                return (
                    (img.id && item.id && img.id === item.id) ||
                    (imgUrl && existingUrl && imgUrl === existingUrl) ||
                    (key && existingKey && key === existingKey)
                );
            });
            if (!exists && (imgUrl || item.id)) {
                pool.images.push({
                    id:
                        item.id ||
                        `pool_img_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                    title: item.title || item.prompt || 'Hình ảnh',
                    prompt: item.prompt || item.title || '',
                    imageUrl: imgUrl || null,
                    controlImageUrl: item.controlImageUrl || null,
                    duration: Number(item.duration) || 5,
                    maxDuration: Number(item.maxDuration) || 5,
                    type: 'image',
                });
            }
        } else if (type === 'audio') {
            if (!pool.audios) pool.audios = [];
            const audUrl = item.audioUrl || item.url || item.src;
            const key = (item.id ? `id_${item.id}` : audUrl || '').trim();
            const exists = pool.audios.some((a: any) => {
                const existingUrl = a.audioUrl || a.url || a.src;
                const existingKey = (
                    a.id ? `id_${a.id}` : existingUrl || ''
                ).trim();
                return (
                    (a.id && item.id && a.id === item.id) ||
                    (audUrl && existingUrl && audUrl === existingUrl) ||
                    (key && existingKey && key === existingKey)
                );
            });
            if (!exists && (audUrl || item.id)) {
                pool.audios.push({
                    id:
                        item.id ||
                        `pool_aud_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                    text: item.text || item.title || 'Âm thanh',
                    audioUrl: audUrl || null,
                    duration: Number(item.duration) || 5,
                    maxDuration: Number(item.maxDuration) || 5,
                    type: item.type || 'extractedAudio',
                });
            }
        }
    }

    getAllProjectVideos(): any[] {
        this.ensureMediaLibraryPool();
        const list: any[] = [];
        const seenKeys = new Set<string>();
        const deletedKeys = new Set<string>(
            this.projectData.mediaLibraryPool?.deletedKeys || [],
        );

        // 1. Quét trực tiếp từ tất cả các Scene trên Timeline (nếu đang ở trên timeline thì ưu tiên hiển thị)
        if (this.projectData?.scenes) {
            for (let sIdx = 0; sIdx < this.projectData.scenes.length; sIdx++) {
                const scene = this.projectData.scenes[sIdx];
                if (scene.videos && Array.isArray(scene.videos)) {
                    for (let vIdx = 0; vIdx < scene.videos.length; vIdx++) {
                        const v = scene.videos[vIdx];
                        const vUrl =
                            v.videoUrl ||
                            v.url ||
                            v.src ||
                            v.path ||
                            v.videoPath ||
                            v.file ||
                            v.sourceUrl;
                        const vImg =
                            v.imageUrl ||
                            v.controlImageUrl ||
                            v.thumbUrl ||
                            v.poster;
                        const vTrim = Number(v.trimStart) || 0;
                        const vDur =
                            Number(v.duration) || Number(v.maxDuration) || 5;
                        const key = (
                            v.id
                                ? `id_${v.id}`
                                : `${vUrl}_trim_${vTrim}_dur_${vDur}_${sIdx}_${vIdx}`
                        ).trim();
                        if (!seenKeys.has(key)) {
                            seenKeys.add(key);
                            list.push({
                                id: v.id || `video_tl_${sIdx}_${vIdx}`,
                                prompt: v.prompt || '',
                                videoUrl: vUrl || null,
                                imageUrl: vImg || null,
                                controlImageUrl: v.controlImageUrl || null,
                                duration: vDur,
                                maxDuration: Number(v.maxDuration) || vDur,
                                trimStart: vTrim,
                                startTime:
                                    v.startTime !== undefined
                                        ? Number(v.startTime)
                                        : 0,
                                trackIndex: v.trackIndex || 0,
                                sceneIdx: sIdx,
                                vIdx: vIdx,
                                _raw: v,
                                type: 'video',
                            });
                        }
                    }
                }
            }
        }

        // 2. Quét thêm từ mediaLibraryPool đã lưu (chỉ lọc deletedKeys cho các item lưu trong kho pool)
        if (this.projectData?.mediaLibraryPool?.videos) {
            for (const v of this.projectData.mediaLibraryPool.videos) {
                const vUrl =
                    v.videoUrl ||
                    v.url ||
                    v.src ||
                    v.path ||
                    v.videoPath ||
                    v.file ||
                    v.sourceUrl;
                const vImg =
                    v.imageUrl || v.controlImageUrl || v.thumbUrl || v.poster;
                const key = (v.id ? `id_${v.id}` : vUrl || vImg || '').trim();
                if (
                    !key ||
                    seenKeys.has(key) ||
                    (vUrl && seenKeys.has(String(vUrl).trim())) ||
                    deletedKeys.has(key) ||
                    (v.id && deletedKeys.has(String(v.id))) ||
                    (vUrl && deletedKeys.has(String(vUrl).trim()))
                )
                    continue;
                seenKeys.add(key);
                list.push({
                    ...v,
                    videoUrl: vUrl || null,
                    imageUrl: vImg || null,
                    duration: Number(v.duration) || Number(v.maxDuration) || 5,
                    maxDuration:
                        Number(v.maxDuration) || Number(v.duration) || 5,
                    startTime:
                        v.startTime !== undefined ? Number(v.startTime) : 0,
                    _raw: v,
                    type: 'video',
                });
            }
        }

        return list;
    }

    getAllProjectImages(): any[] {
        this.ensureMediaLibraryPool();
        const list: any[] = [];
        const seenKeys = new Set<string>();
        const deletedKeys = new Set<string>(
            this.projectData.mediaLibraryPool?.deletedKeys || [],
        );

        // 1. Quét trực tiếp từ tất cả các Scene trên Timeline
        if (this.projectData?.scenes) {
            for (let sIdx = 0; sIdx < this.projectData.scenes.length; sIdx++) {
                const scene = this.projectData.scenes[sIdx];
                if (scene.images && Array.isArray(scene.images)) {
                    for (
                        let imgIdx = 0;
                        imgIdx < scene.images.length;
                        imgIdx++
                    ) {
                        const img = scene.images[imgIdx];
                        const imgUrl =
                            img.imageUrl ||
                            img.controlImageUrl ||
                            img.url ||
                            img.src ||
                            img.path ||
                            img.imagePath;
                        const key = (
                            img.id
                                ? `id_${img.id}`
                                : imgUrl || `scene_${sIdx}_image_${imgIdx}`
                        ).trim();
                        if (!seenKeys.has(key)) {
                            seenKeys.add(key);
                            if (imgUrl) seenKeys.add(String(imgUrl).trim());
                            list.push({
                                id: img.id || `image_tl_${sIdx}_${imgIdx}`,
                                title:
                                    img.title ||
                                    img.prompt ||
                                    'Hình ảnh ' + (imgIdx + 1),
                                prompt: img.prompt || img.title || '',
                                imageUrl: imgUrl || null,
                                controlImageUrl: img.controlImageUrl || null,
                                duration: Number(img.duration) || 5,
                                maxDuration: Number(img.maxDuration) || 5,
                                startTime:
                                    img.startTime !== undefined
                                        ? Number(img.startTime)
                                        : 0,
                                sceneIdx: sIdx,
                                imgIdx: imgIdx,
                                _raw: img,
                                type: 'image',
                            });
                        }
                    }
                }
            }
        }

        // 2. Quét thêm từ mediaLibraryPool đã lưu
        if (this.projectData?.mediaLibraryPool?.images) {
            for (const img of this.projectData.mediaLibraryPool.images) {
                const imgUrl =
                    img.imageUrl ||
                    img.controlImageUrl ||
                    img.url ||
                    img.src ||
                    img.path ||
                    img.imagePath;
                const key = (img.id ? `id_${img.id}` : imgUrl || '').trim();
                if (
                    !key ||
                    seenKeys.has(key) ||
                    (imgUrl && seenKeys.has(String(imgUrl).trim())) ||
                    deletedKeys.has(key) ||
                    (img.id && deletedKeys.has(String(img.id))) ||
                    (imgUrl && deletedKeys.has(String(imgUrl).trim()))
                )
                    continue;
                seenKeys.add(key);
                list.push({
                    ...img,
                    imageUrl: imgUrl || null,
                    duration: Number(img.duration) || 5,
                    maxDuration: Number(img.maxDuration) || 5,
                    _raw: img,
                    type: 'image',
                    title: img.title || img.prompt || 'Hình ảnh',
                });
            }
        }

        return list;
    }

    getAllProjectAudios(): any[] {
        this.ensureMediaLibraryPool();
        const list: any[] = [];
        const seenKeys = new Set<string>();
        const deletedKeys = new Set<string>(
            this.projectData.mediaLibraryPool.deletedKeys || [],
        );

        // 1. Quét từ timeline trước (các item đang hiện diện trên timeline luôn được hiển thị)
        if (this.projectData.scenes) {
            for (let sIdx = 0; sIdx < this.projectData.scenes.length; sIdx++) {
                const scene = this.projectData.scenes[sIdx];
                if (scene.extractedAudios) {
                    for (
                        let aIdx = 0;
                        aIdx < scene.extractedAudios.length;
                        aIdx++
                    ) {
                        const aud = scene.extractedAudios[aIdx];
                        const key = (
                            aud.audioUrl ||
                            aud.url ||
                            aud.id ||
                            `ext_${sIdx}_${aIdx}`
                        ).trim();
                        if (!key) continue;
                        if (!seenKeys.has(key)) {
                            seenKeys.add(key);
                            if (aud.audioUrl)
                                seenKeys.add(String(aud.audioUrl).trim());
                            const poolItem = {
                                id:
                                    aud.id ||
                                    `audio_pool_${Date.now()}_${aIdx}`,
                                audioUrl: aud.audioUrl || aud.url || null,
                                text: aud.text || 'Âm thanh #' + (aIdx + 1),
                                duration: aud.duration || 5,
                                maxDuration: aud.maxDuration || 5,
                                sceneIdx: sIdx,
                                aIdx: aIdx,
                                type: 'extractedAudio',
                                title: aud.text || 'Âm thanh #' + (aIdx + 1),
                            };
                            list.push({
                                ...poolItem,
                                _raw: aud,
                                type: 'extractedAudio',
                            });
                        }
                    }
                }
                if (scene.subtitles) {
                    for (
                        let subIdx = 0;
                        subIdx < scene.subtitles.length;
                        subIdx++
                    ) {
                        const sub = scene.subtitles[subIdx];
                        if (sub.audioUrl) {
                            const key = (
                                sub.audioUrl ||
                                sub.id ||
                                `sub_${sIdx}_${subIdx}`
                            ).trim();
                            if (!key) continue;
                            if (!seenKeys.has(key)) {
                                seenKeys.add(key);
                                if (sub.audioUrl)
                                    seenKeys.add(String(sub.audioUrl).trim());
                                const poolItem = {
                                    id:
                                        sub.id ||
                                        `audio_sub_${Date.now()}_${subIdx}`,
                                    audioUrl: sub.audioUrl,
                                    text: sub.text || 'Audio #' + (subIdx + 1),
                                    duration: sub.duration || 5,
                                    maxDuration: sub.maxDuration || 5,
                                    sceneIdx: sIdx,
                                    subIdx: subIdx,
                                    type: 'audio',
                                    title: sub.text
                                        ? sub.text.length > 25
                                            ? sub.text.substring(0, 25) + '...'
                                            : sub.text
                                        : 'Audio #' + (subIdx + 1),
                                };
                                list.push({
                                    ...poolItem,
                                    _raw: sub,
                                    type: 'audio',
                                });
                            }
                        }
                    }
                }
            }
        }

        // 2. Quét từ pool đã lưu (chỉ lọc deletedKeys cho các item lưu trong pool)
        for (const aud of this.projectData.mediaLibraryPool.audios) {
            const key = (aud.audioUrl || aud.url || aud.id || '').trim();
            if (
                !key ||
                seenKeys.has(key) ||
                (aud.audioUrl && seenKeys.has(String(aud.audioUrl).trim())) ||
                deletedKeys.has(key) ||
                (aud.id && deletedKeys.has(String(aud.id)))
            )
                continue;
            seenKeys.add(key);
            list.push({
                ...aud,
                _raw: aud,
                type: aud.type || 'extractedAudio',
                title: aud.text || aud.title || 'Âm thanh',
            });
        }

        return list;
    }

    getAllProjectSubtitles(): any[] {
        this.ensureMediaLibraryPool();
        const list: any[] = [];
        const seenKeys = new Set<string>();
        const deletedKeys = new Set<string>(
            this.projectData.mediaLibraryPool?.deletedKeys || [],
        );

        // 1. Quét từ timeline trước (hiển thị trực tiếp các phụ đề đang có trên timeline)
        if (this.projectData?.scenes) {
            for (let sIdx = 0; sIdx < this.projectData.scenes.length; sIdx++) {
                const scene = this.projectData.scenes[sIdx];
                if (scene.subtitles) {
                    for (
                        let subIdx = 0;
                        subIdx < scene.subtitles.length;
                        subIdx++
                    ) {
                        const sub = scene.subtitles[subIdx];
                        const key = (
                            sub.id ? `id_${sub.id}` : `sub_tl_${sIdx}_${subIdx}`
                        ).trim();
                        if (!seenKeys.has(key)) {
                            seenKeys.add(key);
                            list.push({
                                id: sub.id || `sub_tl_${sIdx}_${subIdx}`,
                                text: sub.text || '',
                                vietnameseText: sub.vietnameseText || '',
                                originalText: sub.originalText || '',
                                duration: Number(sub.duration) || 3,
                                maxDuration:
                                    Number(sub.maxDuration) ||
                                    Number(sub.duration) ||
                                    3,
                                startTime:
                                    sub.startTime !== undefined
                                        ? Number(sub.startTime)
                                        : 0,
                                sceneIdx: sIdx,
                                subIdx: subIdx,
                                _raw: sub,
                                type: 'subtitle',
                            });
                        }
                    }
                }
            }
        }

        // 2. Quét từ pool đã lưu (chỉ lấy những item chưa có trên timeline và không bị xóa)
        if (this.projectData?.mediaLibraryPool?.subtitles) {
            for (const sub of this.projectData.mediaLibraryPool.subtitles) {
                const key = (sub.id ? `id_${sub.id}` : sub.text || '').trim();
                if (
                    !key ||
                    seenKeys.has(key) ||
                    deletedKeys.has(key) ||
                    (sub.id && deletedKeys.has(String(sub.id)))
                )
                    continue;
                seenKeys.add(key);
                list.push({
                    ...sub,
                    _raw: sub,
                    type: 'subtitle',
                });
            }
        }
        return list;
    }

    getAllProjectTexts(): any[] {
        this.ensureMediaLibraryPool();
        const list: any[] = [];
        const seenKeys = new Set<string>();
        const deletedKeys = new Set<string>(
            this.projectData.mediaLibraryPool?.deletedKeys || [],
        );

        // 1. Quét từ timeline trước (hiển thị trực tiếp các text đang có trên timeline)
        if (this.projectData?.scenes) {
            for (let sIdx = 0; sIdx < this.projectData.scenes.length; sIdx++) {
                const scene = this.projectData.scenes[sIdx];
                if (scene.texts) {
                    for (
                        let textIdx = 0;
                        textIdx < scene.texts.length;
                        textIdx++
                    ) {
                        const txt = scene.texts[textIdx];
                        const key = (
                            txt.id
                                ? `id_${txt.id}`
                                : `text_tl_${sIdx}_${textIdx}`
                        ).trim();
                        if (!seenKeys.has(key)) {
                            seenKeys.add(key);
                            list.push({
                                id: txt.id || `text_tl_${sIdx}_${textIdx}`,
                                text: txt.text || '',
                                duration: Number(txt.duration) || 3,
                                maxDuration:
                                    Number(txt.maxDuration) ||
                                    Number(txt.duration) ||
                                    3,
                                startTime:
                                    txt.startTime !== undefined
                                        ? Number(txt.startTime)
                                        : 0,
                                sceneIdx: sIdx,
                                textIdx: textIdx,
                                _raw: txt,
                                type: 'customText',
                            });
                        }
                    }
                }
            }
        }

        // 2. Quét từ pool đã lưu (chỉ lấy những item chưa có trên timeline và không bị xóa)
        if (this.projectData?.mediaLibraryPool?.texts) {
            for (const txt of this.projectData.mediaLibraryPool.texts) {
                const key = (txt.id ? `id_${txt.id}` : txt.text || '').trim();
                if (
                    !key ||
                    seenKeys.has(key) ||
                    deletedKeys.has(key) ||
                    (txt.id && deletedKeys.has(String(txt.id)))
                )
                    continue;
                seenKeys.add(key);
                list.push({
                    ...txt,
                    _raw: txt,
                    type: 'customText',
                });
            }
        }
        return list;
    }

    currentSubtitleLang: string = 'original';
    isTranslatingSubtitles: boolean = false;

    readonly SUBTITLE_LANGUAGES: Array<{
        code: string;
        label: string;
        icon: string;
    }> = [
        { code: 'original', label: 'Ngôn ngữ gốc (Transcript)', icon: '🌐' },
        { code: 'vi', label: 'Tiếng Việt', icon: '🇻🇳' },
        { code: 'en', label: 'Tiếng Anh (English)', icon: '🇬🇧' },
        { code: 'zh', label: 'Tiếng Trung (中文)', icon: '🇨🇳' },
        { code: 'ja', label: 'Tiếng Nhật (日本語)', icon: '🇯🇵' },
        { code: 'ko', label: 'Tiếng Hàn (한국어)', icon: '🇰🇷' },
        { code: 'fr', label: 'Tiếng Pháp (Français)', icon: '🇫🇷' },
        { code: 'es', label: 'Tiếng Tây Ban Nha (Español)', icon: '🇪🇸' },
        { code: 'de', label: 'Tiếng Đức (Deutsch)', icon: '🇩🇪' },
        { code: 'th', label: 'Tiếng Thái (ไทย)', icon: '🇹🇭' },
    ];

    trackByLangCode(index: number, item: any): string {
        return item?.code || index.toString();
    }

    getSubtitleLangBadge(): string {
        if (
            !this.currentSubtitleLang ||
            this.currentSubtitleLang === 'original'
        )
            return 'OG';
        return this.currentSubtitleLang.substring(0, 2).toUpperCase();
    }

    isLikelyVietnamese(text: string): boolean {
        if (!text) return false;
        return /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(
            text,
        );
    }

    getAvailableSubtitleLanguages(): Array<{
        code: string;
        label: string;
        count: number;
        isCurrent: boolean;
        icon: string;
    }> {
        const list: Array<{
            code: string;
            label: string;
            count: number;
            isCurrent: boolean;
            icon: string;
        }> = [];
        const allSubs = this.getAllProjectSubtitles();
        const totalCount = allSubs.length;

        for (const lang of this.SUBTITLE_LANGUAGES) {
            list.push({
                code: lang.code,
                label: lang.label,
                count: totalCount,
                isCurrent: this.currentSubtitleLang === lang.code,
                icon: lang.icon,
            });
        }

        return list;
    }

    async readSrtFileDirect(filePath: string): Promise<string | null> {
        const electron = (window as any).electron;
        if (!electron || !electron.invoke) return null;
        try {
            const res = await electron.invoke('read-file-base64', { filePath });
            if (res && res.success && res.base64) {
                const binString = atob(res.base64);
                const bytes = Uint8Array.from(
                    binString,
                    (m) => m.codePointAt(0)!,
                );
                return new TextDecoder().decode(bytes);
            }
        } catch (e) {
            console.warn('[readSrtFileDirect] Lỗi đọc file:', filePath, e);
        }
        return null;
    }

    async loadSubtitlesFromDiskFiles(): Promise<boolean> {
        console.log(
            '[loadSubtitlesFromDiskFiles] Bắt đầu tìm kiếm file audio & phụ đề từ đĩa...',
        );
        const electron = (window as any).electron;
        if (!electron || !electron.invoke) return false;

        const candidateDirs = new Set<string>();

        const extractDirFromUrl = (rawUrl: string) => {
            if (!rawUrl) return;
            let clean = rawUrl;
            if (clean.startsWith('media://'))
                clean = decodeURIComponent(clean.substring(8));
            else if (clean.startsWith('file://'))
                clean = decodeURIComponent(clean.substring(7));
            else if (clean.startsWith('mediacors://'))
                clean = decodeURIComponent(clean.substring(12));
            if (clean.match(/^\/[a-zA-Z]:[\\/]/)) clean = clean.substring(1);

            const lastSlash = Math.max(
                clean.lastIndexOf('/'),
                clean.lastIndexOf('\\'),
            );
            if (lastSlash >= 0) {
                candidateDirs.add(clean.substring(0, lastSlash));
            }
        };

        if (this.projectData?.mediaDir) {
            candidateDirs.add(this.projectData.mediaDir);
        }
        if (this.data?.mediaDir) {
            candidateDirs.add(this.data.mediaDir);
        }

        if (this.projectData?.scenes) {
            for (const scene of this.projectData.scenes) {
                if (scene.videos) {
                    for (const v of scene.videos) {
                        if (v.videoUrl) extractDirFromUrl(v.videoUrl);
                    }
                }
            }
        }

        const projectUuid = this.projectData?.uuid || this.data?.uuid;
        if (projectUuid) {
            candidateDirs.add(`/home/yenai/Downloads/AI.TYPING/${projectUuid}`);
            candidateDirs.add(
                `/home/yenai/Downloads/AI.TYPING/video_${projectUuid}`,
            );
        }

        console.log(
            '[loadSubtitlesFromDiskFiles] Candidate directories:',
            Array.from(candidateDirs),
        );

        let scanResult: any = null;
        for (const dir of candidateDirs) {
            try {
                const res = await electron.invoke('scan-subtitles-in-project', {
                    dir,
                });
                if (
                    res &&
                    res.success &&
                    (res.originalContent ||
                        (res.audioSegments && res.audioSegments.length > 0))
                ) {
                    scanResult = res;
                    console.log(
                        '[loadSubtitlesFromDiskFiles] TÌM THẤY DỮ LIỆU TẠI THƯ MỤC:',
                        dir,
                        res,
                    );
                    break;
                }
            } catch (e) {}
        }

        if (!scanResult) {
            console.log(
                '[loadSubtitlesFromDiskFiles] Không tìm thấy dữ liệu trên đĩa.',
            );
            return false;
        }

        const origSubs = scanResult.originalContent
            ? this.parseSrtContent(scanResult.originalContent)
            : [];
        const viSubs = scanResult.viContent
            ? this.parseSrtContent(scanResult.viContent)
            : [];
        const audioSegs: any[] = scanResult.audioSegments || [];
        const mainAudio = scanResult.mainAudio;

        console.log(
            `[loadSubtitlesFromDiskFiles] Đọc được: ${origSubs.length} câu SRT gốc, ${viSubs.length} câu tiếng Việt, ${audioSegs.length} file audio mp3`,
        );

        if (this.projectData?.scenes && this.projectData.scenes.length > 0) {
            const firstScene = this.projectData.scenes[0];

            // Nếu scene.extractedAudios bị rỗng hoặc thiếu files, tái tạo lại toàn bộ từ các file đã cắt trên đĩa
            if (
                !firstScene.extractedAudios ||
                firstScene.extractedAudios.length === 0 ||
                firstScene.extractedAudios.length < audioSegs.length
            ) {
                const restoredAudios: any[] = [];
                const restoredSubs: any[] = [];

                const count = Math.max(origSubs.length, audioSegs.length);
                for (let i = 0; i < count; i++) {
                    const srt: any = origSubs[i] || {};
                    const viSrt: any = viSubs[i] || {};
                    const segFile =
                        audioSegs[i] ||
                        audioSegs.find((a: any) => a.index === i) ||
                        (mainAudio ? mainAudio : null);
                    const segUrl = segFile ? segFile.url : null;
                    const segStart =
                        srt.startTime !== undefined ? srt.startTime : i * 2;
                    const segDur =
                        srt.duration !== undefined ? srt.duration : 2;
                    const segOrigText = srt.text || `Phần ${i + 1}`;
                    const segViText = viSrt.text || segOrigText;

                    if (segUrl) {
                        restoredAudios.push({
                            id: Date.now() + i,
                            text: segOrigText,
                            originalText: segOrigText,
                            vietnameseText: segViText,
                            audioUrl: segUrl,
                            startTime: segStart,
                            duration: segDur,
                            maxDuration: segDur,
                            sourceType: 'extracted',
                            isExtractedFromVideo: true,
                        });
                    }

                    restoredSubs.push({
                        id: Date.now() + 1000 + i,
                        text:
                            this.currentSubtitleLang === 'original' ||
                            this.currentSubtitleLang === 'en'
                                ? segOrigText
                                : segViText,
                        originalText: segOrigText,
                        vietnameseText: segViText,
                        translations: {
                            vi: segViText,
                            original: segOrigText,
                            en: segOrigText,
                        },
                        startTime: segStart,
                        duration: segDur,
                    });
                }

                if (restoredAudios.length > 0) {
                    firstScene.extractedAudios = restoredAudios;
                }
                if (restoredSubs.length > 0) {
                    firstScene.subtitles = restoredSubs;
                }
                if (firstScene.videos) {
                    firstScene.videos.forEach((v: any) => (v.muted = true));
                }
            } else {
                // Đã có extractedAudios, chỉ cần đồng bộ lại đường dẫn audioUrl và text
                for (let i = 0; i < firstScene.extractedAudios.length; i++) {
                    const a = firstScene.extractedAudios[i];
                    const segFile =
                        audioSegs[i] ||
                        audioSegs.find((s: any) => s.index === i);
                    if (segFile && segFile.url) {
                        a.audioUrl = segFile.url;
                    }
                    if (origSubs[i] && origSubs[i].text) {
                        a.originalText = origSubs[i].text;
                        a.text = origSubs[i].text;
                    }
                    if (viSubs[i] && viSubs[i].text) {
                        a.vietnameseText = viSubs[i].text;
                    }
                }

                if (firstScene.subtitles) {
                    for (let i = 0; i < firstScene.subtitles.length; i++) {
                        const sub = firstScene.subtitles[i];
                        if (!sub.translations) sub.translations = {};
                        if (origSubs[i] && origSubs[i].text) {
                            sub.originalText = origSubs[i].text;
                            sub.translations['original'] = origSubs[i].text;
                            sub.translations['en'] = origSubs[i].text;
                        }
                        if (viSubs[i] && viSubs[i].text) {
                            sub.vietnameseText = viSubs[i].text;
                            sub.translations['vi'] = viSubs[i].text;
                        }
                    }
                }
            }

            this.applySubtitleLanguage(this.currentSubtitleLang);
            this.normalizeData();
            this.saveData();
            this.cd.markForCheck();
            this.cd.detectChanges();
            setTimeout(() => {
                this.initWaveSurfers();
                this.updateLines();
            }, 300);
        }

        return true;
    }

    syncSubtitlesWithExtractedAudios() {
        if (!this.projectData?.scenes) return;

        for (const scene of this.projectData.scenes) {
            if (!scene.extractedAudios || scene.extractedAudios.length === 0)
                continue;
            if (!scene.subtitles) scene.subtitles = [];

            // 1. Tự động bổ sung các phân đoạn subtitle còn thiếu nếu extractedAudios có mà subtitles chưa có (đầy đủ 100% như audio)
            for (const aud of scene.extractedAudios) {
                const aStart = Number(aud.startTime) || 0;
                const aDur = Number(aud.duration) || 2;
                const aOrig = String(aud.originalText || aud.text || '').trim();
                const aVi = String(aud.vietnameseText || aud.text || '').trim();

                const existingSub = scene.subtitles.find(
                    (s: any) =>
                        (s.audioId && aud.id && s.audioId === aud.id) ||
                        (s.id &&
                            aud.id &&
                            (s.id === aud.id ||
                                s.id === aud.id + 100000 ||
                                s.id === aud.id + 1000)) ||
                        Math.abs((Number(s.startTime) || 0) - aStart) < 0.25,
                );

                if (!existingSub && (aOrig || aVi)) {
                    const subText =
                        this.currentSubtitleLang === 'vi'
                            ? aVi || aOrig
                            : aOrig || aVi;
                    scene.subtitles.push({
                        id: aud.id
                            ? aud.id + 100000
                            : Date.now() + Math.random(),
                        audioId: aud.id,
                        text: subText,
                        originalText: aOrig,
                        vietnameseText: aVi,
                        translations: {
                            vi: aVi,
                            original: aOrig,
                            en: aOrig,
                        },
                        startTime: aStart,
                        duration: aDur,
                    });
                }
            }

            // Sắp xếp lại subtitles theo timeline
            scene.subtitles.sort(
                (a: any, b: any) =>
                    (Number(a.startTime) || 0) - (Number(b.startTime) || 0),
            );

            // 2. Đồng bộ hoá chính xác từng subtitle với audio tương ứng (KHÔNG dùng index mảng bừa bãi)
            for (let i = 0; i < scene.subtitles.length; i++) {
                const sub = scene.subtitles[i];
                const subStart = Number(sub.startTime) || 0;
                const matchingAudio = scene.extractedAudios.find(
                    (a: any) =>
                        (sub.audioId && a.id && sub.audioId === a.id) ||
                        (sub.id &&
                            a.id &&
                            (a.id === sub.id ||
                                a.id === sub.id - 100000 ||
                                a.id === sub.id - 1000)) ||
                        Math.abs((Number(a.startTime) || 0) - subStart) <
                            0.25 ||
                        (subStart >= (Number(a.startTime) || 0) - 0.05 &&
                            subStart <
                                (Number(a.startTime) || 0) +
                                    (Number(a.duration) || 0)),
                );

                if (matchingAudio) {
                    // Khong ghi de text cua phu de da duoc nguoi dung sua tay
                    if (!sub.textEdited) {
                        if (
                            matchingAudio.originalText &&
                            matchingAudio.originalText !== '[Âm thanh gốc]'
                        ) {
                            sub.originalText = matchingAudio.originalText;
                        } else if (
                            matchingAudio.text &&
                            matchingAudio.text !== '[Âm thanh gốc]' &&
                            !this.isLikelyVietnamese(matchingAudio.text)
                        ) {
                            sub.originalText = matchingAudio.text;
                        }

                        if (
                            matchingAudio.vietnameseText &&
                            matchingAudio.vietnameseText !== '[Âm thanh gốc]'
                        ) {
                            sub.vietnameseText = matchingAudio.vietnameseText;
                        }
                    }
                }

                if (
                    !sub.vietnameseText &&
                    sub.text &&
                    this.isLikelyVietnamese(sub.text)
                ) {
                    sub.vietnameseText = sub.text;
                }

                if (!sub.translations) sub.translations = {};
                if (sub.vietnameseText)
                    sub.translations['vi'] = sub.vietnameseText;
                if (sub.originalText) {
                    sub.translations['original'] = sub.originalText;
                    if (!this.isLikelyVietnamese(sub.originalText)) {
                        sub.translations['en'] = sub.originalText;
                    }
                }
            }
        }
    }

    applySubtitleLanguage(langCode: string) {
        if (!this.projectData || !this.projectData.scenes) return;

        this.currentSubtitleLang = langCode;
        this.syncSubtitlesWithExtractedAudios();

        for (let sIdx = 0; sIdx < this.projectData.scenes.length; sIdx++) {
            const scene = this.projectData.scenes[sIdx];
            if (scene.subtitles) {
                for (
                    let subIdx = 0;
                    subIdx < scene.subtitles.length;
                    subIdx++
                ) {
                    const sub = scene.subtitles[subIdx];

                    if (langCode === 'vi') {
                        const vi =
                            sub.vietnameseText ||
                            (sub.translations && sub.translations['vi']);
                        if (vi) sub.text = vi;
                    } else if (
                        langCode === 'original' ||
                        langCode === 'en' ||
                        langCode === 'zh'
                    ) {
                        const orig =
                            sub.originalText ||
                            (sub.translations &&
                                (sub.translations['original'] ||
                                    sub.translations['zh'] ||
                                    sub.translations['en']));
                        if (orig) sub.text = orig;
                    } else if (sub.translations && sub.translations[langCode]) {
                        sub.text = sub.translations[langCode];
                    }
                }
            }
        }

        this.updateFilteredMediaItems();
        this.markDirty();
        this.saveData();
        this.cd.markForCheck();
        this.cd.detectChanges();
        setTimeout(() => this.updateLines(), 50);
    }

    async switchSubtitleLanguage(langCode: string) {
        console.log('[switchSubtitleLanguage] CLICKED CHUYỂN SANG:', langCode);
        if (!this.projectData || !this.projectData.scenes) return;
        this.currentSubtitleLang = langCode;

        // 1. Quét và nạp trực tiếp file SRT từ đĩa
        await this.loadSubtitlesFromDiskFiles();

        // 2. Đồng bộ câu thoại
        this.syncSubtitlesWithExtractedAudios();

        // 3. Áp dụng ngôn ngữ hiển thị
        this.applySubtitleLanguage(langCode);

        const targetLangObj = this.SUBTITLE_LANGUAGES.find(
            (l) => l.code === langCode,
        );
        const targetLangName = targetLangObj ? targetLangObj.label : langCode;

        // 4. Nếu là ngôn ngữ khác chưa dịch -> Dùng AI dịch
        if (langCode !== 'vi' && langCode !== 'original' && langCode !== 'en') {
            const allSubs: any[] = [];
            for (const scene of this.projectData.scenes) {
                if (scene.subtitles) {
                    for (const sub of scene.subtitles) {
                        allSubs.push(sub);
                    }
                }
            }

            const alreadyTranslated = allSubs.every(
                (s) =>
                    s.translations &&
                    s.translations[langCode] &&
                    s.translations[langCode].trim().length > 0,
            );
            if (!alreadyTranslated) {
                try {
                    this.isTranslatingSubtitles = true;
                    this.cd.detectChanges();
                    this.toastr.info(
                        `AI đang dịch ${allSubs.length} đoạn phụ đề sang ${targetLangName}...`,
                        'Đang dịch AI',
                    );

                    const subsToTranslate = allSubs.map((s, idx) => ({
                        index: idx,
                        text:
                            s.vietnameseText || s.originalText || s.text || '',
                    }));

                    const prompt = `Translate the following list of video subtitles to ${targetLangName} (${langCode}).
Rules:
1. Translate all dialogue naturally into ${targetLangName}.
2. For audio bracket tags like [Nhạc nền], [Tiếng nổ], [Á!]: translate them (e.g. into English: [Background music], [Explosion], [Ah!]).
3. Return ONLY a JSON array in format: [{"index": 0, "translatedText": "..."}]

Subtitles list:
${JSON.stringify(subsToTranslate, null, 2)}`;

                    const response: any =
                        await this._genaiService.generateContent({
                            model: 'gemini-3.8-flash',
                            contents: [
                                { role: 'user', parts: [{ text: prompt }] },
                            ],
                            config: {
                                temperature: 0.1,
                                responseMimeType: 'application/json',
                                skipTTS: true,
                                bypassAiAgent: true,
                                bypassModelOverride: true,
                            } as any,
                        });

                    let rawText = '';
                    if (typeof response === 'string') rawText = response;
                    else if ((response as any)?.text)
                        rawText =
                            typeof (response as any).text === 'function'
                                ? (response as any).text()
                                : (response as any).text;
                    else if (
                        (response as any)?.candidates?.[0]?.content?.parts?.[0]
                            ?.text
                    ) {
                        rawText = (response as any).candidates[0].content
                            .parts[0].text;
                    }

                    const cleanText = (rawText || '')
                        .replace(/```json/gi, '')
                        .replace(/```/g, '')
                        .trim();
                    let parsedItems: any[] = [];
                    try {
                        const parsed = JSON.parse(cleanText);
                        if (Array.isArray(parsed)) parsedItems = parsed;
                        else if (parsed && typeof parsed === 'object') {
                            for (const key of [
                                'translations',
                                'subtitles',
                                'data',
                                'result',
                                'results',
                                'items',
                                'list',
                            ]) {
                                if (Array.isArray(parsed[key])) {
                                    parsedItems = parsed[key];
                                    break;
                                }
                            }
                        }
                    } catch (e) {}

                    if (parsedItems.length > 0) {
                        for (let i = 0; i < parsedItems.length; i++) {
                            const item = parsedItems[i];
                            const idx =
                                item.index !== undefined
                                    ? Number(item.index)
                                    : i;
                            const transText = String(
                                item.translatedText ||
                                    item.translation ||
                                    item.text ||
                                    item.content ||
                                    '',
                            ).trim();
                            if (allSubs[idx] && transText) {
                                const targetSub = allSubs[idx];
                                if (!targetSub.translations)
                                    targetSub.translations = {};
                                targetSub.translations[langCode] = transText;
                                targetSub.text = transText;
                            }
                        }
                    }

                    this.applySubtitleLanguage(langCode);
                    this.toastr.success(
                        `Đã dịch và chuyển phụ đề sang: ${targetLangName}!`,
                    );
                } catch (err: any) {
                    console.error(
                        '[SwitchSubtitleLanguage] Lỗi dịch phụ đề AI:',
                        err,
                    );
                    this.applySubtitleLanguage(langCode);
                } finally {
                    this.isTranslatingSubtitles = false;
                    this.cd.detectChanges();
                }
                return;
            }
        }

        this.toastr.success(
            `Đã chuyển hiển thị phụ đề sang: ${targetLangName}`,
        );
    }

    setMediaFilterTab(tab: 'image' | 'video' | 'audio' | 'text') {
        this.mediaFilterTab = tab;
        if (tab === 'video') {
            this.syncVideoDurationsWithDisk();
        }
        this.updateFilteredMediaItems();
        this.cd.detectChanges();
    }

    updateFilteredMediaItems() {
        let items: any[] = [];
        if (this.mediaFilterTab === 'video') {
            items = this.getAllProjectVideos();
        } else if (this.mediaFilterTab === 'image') {
            items = this.getAllProjectImages();
        } else if (this.mediaFilterTab === 'audio') {
            items = this.getAllProjectAudios();
        } else if (this.mediaFilterTab === 'text') {
            items = this.getAllProjectSubtitles().concat(
                this.getAllProjectTexts(),
            );
        }

        if (this.mediaSearchText && this.mediaSearchText.trim()) {
            const q = this.mediaSearchText.trim().toLowerCase();
            items = items.filter((it) => {
                const textMatch =
                    it.text && String(it.text).toLowerCase().includes(q);
                const promptMatch =
                    it.prompt && String(it.prompt).toLowerCase().includes(q);
                const titleMatch =
                    it.title && String(it.title).toLowerCase().includes(q);
                const fileMatch = this.getMediaFileName(it)
                    .toLowerCase()
                    .includes(q);
                return textMatch || promptMatch || titleMatch || fileMatch;
            });
        }
        this.filteredMediaItems = items;
    }

    getFilteredMediaItems(): any[] {
        this.updateFilteredMediaItems();
        return this.filteredMediaItems || [];
    }

    trackByMediaItem(index: number, item: any): string {
        if (!item) return String(index);
        const raw = item._raw || item;
        const id =
            raw.id ||
            `${item.type}_${item.sceneIdx ?? 0}_${item.vIdx ?? item.subIdx ?? item.textIdx ?? item.aIdx ?? index}`;
        return `${item.type}_${id}`;
    }

    onAddMediaHeaderClick() {
        if (this.mediaFilterTab === 'text') {
            this.addNewCustomTextItem();
        } else if (this.mediaFilterTab === 'image') {
            this.addNewMediaBlock('image');
        } else if (this.mediaFilterTab === 'audio') {
            this.addNewMediaBlock('audio');
        }
    }

    playSnippetAudio(url: string, event?: MouseEvent) {
        if (event) event.stopPropagation();
        if (!url) return;

        if (this.playingAudioSnippetUrl === url && this.previewSnippetAudio) {
            this.previewSnippetAudio.pause();
            this.previewSnippetAudio = null;
            this.playingAudioSnippetUrl = null;
            return;
        }

        if (this.previewSnippetAudio) {
            this.previewSnippetAudio.pause();
            this.previewSnippetAudio = null;
        }

        const rawUrl = this.getRawMediaUrl(url);
        if (!rawUrl) return;

        this.previewSnippetAudio = new Audio(rawUrl as string);
        this.playingAudioSnippetUrl = url;
        this.previewSnippetAudio.play().catch(() => {});
        this.previewSnippetAudio.onended = () => {
            this.playingAudioSnippetUrl = null;
            this.previewSnippetAudio = null;
            this.cd.detectChanges();
        };
    }

    getSelectedAudios(): any[] {
        const audios: any[] = [];
        if (this.selectedItems && this.selectedItems.size > 0) {
            for (const item of this.selectedItems) {
                if (this.getItemType(item) === 'audio') {
                    audios.push(item);
                }
            }
        }
        if (
            audios.length === 0 &&
            this.activeItem &&
            this.getItemType(this.activeItem) === 'audio'
        ) {
            audios.push(this.activeItem);
        }
        return audios;
    }

    get hasAudioSelection(): boolean {
        return this.getSelectedAudios().length > 0;
    }

    get isMultiAudioSelected(): boolean {
        return this.getSelectedAudios().length > 1;
    }

    get selectedAudioCount(): number {
        return this.getSelectedAudios().length;
    }

    getSelectedSubtitles(): any[] {
        const subs: any[] = [];
        if (this.selectedItems && this.selectedItems.size > 0) {
            for (const item of this.selectedItems) {
                if (this.getItemType(item) === 'text') {
                    subs.push(item);
                }
            }
        }
        if (
            subs.length === 0 &&
            this.activeItem &&
            this.getItemType(this.activeItem) === 'text'
        ) {
            subs.push(this.activeItem);
        }
        return subs;
    }

    get hasTextSelection(): boolean {
        return this.getSelectedSubtitles().length > 0;
    }

    get isMultiTextSelected(): boolean {
        return this.getSelectedSubtitles().length > 1;
    }

    get selectedTextCount(): number {
        return this.getSelectedSubtitles().length;
    }

    getSelectedVideos(): any[] {
        const vids: any[] = [];
        if (this.selectedItems && this.selectedItems.size > 0) {
            for (const item of this.selectedItems) {
                if (this.getItemType(item) === 'video') {
                    vids.push(item);
                }
            }
        }
        if (
            vids.length === 0 &&
            this.activeItem &&
            this.getItemType(this.activeItem) === 'video'
        ) {
            vids.push(this.activeItem);
        }
        return vids;
    }

    get hasVideoSelection(): boolean {
        return this.getSelectedVideos().length > 0;
    }

    get isMultiVideoSelected(): boolean {
        return this.getSelectedVideos().length > 1;
    }

    get selectedVideoCount(): number {
        return this.getSelectedVideos().length;
    }

    get currentInspectorType(): 'audio' | 'text' | 'video' | 'empty' {
        if (this.activeItem) {
            const t = this.getItemType(this.activeItem);
            if (t === 'audio' && this.hasAudioSelection) return 'audio';
            if (t === 'text' && this.hasTextSelection) return 'text';
            if (t === 'video' && this.hasVideoSelection) return 'video';
        }
        if (this.hasAudioSelection) return 'audio';
        if (this.hasTextSelection) return 'text';
        if (this.hasVideoSelection) return 'video';
        return 'empty';
    }

    DEFAULT_FONTS = [
        { label: 'Mặc định (Sans-Serif)', value: 'sans-serif' },
        { label: 'Be Vietnam Pro', value: 'Be Vietnam Pro' },
        { label: 'Montserrat', value: 'Montserrat' },
        { label: 'Roboto', value: 'Roboto' },
        { label: 'Inter', value: 'Inter' },
        { label: 'Oswald (Đậm cá tính)', value: 'Oswald' },
        {
            label: 'Playfair Display (Serif sang trọng)',
            value: 'Playfair Display',
        },
        { label: 'DejaVu Sans (Chuẩn Video/ASS)', value: 'DejaVu Sans' },
        { label: 'Arial', value: 'Arial' },
        { label: 'Courier New (Monospace)', value: 'Courier New' },
    ];

    systemFontList: { label: string; value: string; folderName?: string }[] =
        [];

    async loadSystemFonts(): Promise<void> {
        try {
            let groups: any[] = [];
            if ((window as any).electron && (window as any).electron.invoke) {
                const res = await (window as any).electron.invoke('fonts:list');
                if (res && res.success && res.groups) {
                    groups = res.groups;
                }
            } else {
                const saved = localStorage.getItem('ai_type_web_font_groups');
                if (saved) {
                    groups = JSON.parse(saved);
                }
            }

            const sysFonts: {
                label: string;
                value: string;
                folderName?: string;
            }[] = [];
            for (const group of groups) {
                if (!group.fonts) continue;
                for (const item of group.fonts) {
                    if (!item.fontName) continue;
                    sysFonts.push({
                        label: item.fontName,
                        value: item.fontName,
                        folderName: group.folderName,
                    });

                    // Đăng ký @font-face vào document head để hiển thị trực tiếp
                    if (item.dataUrl) {
                        const styleId = `font-face-timeline-${item.fontName.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
                        if (!document.getElementById(styleId)) {
                            const styleEl = document.createElement('style');
                            styleEl.id = styleId;
                            let format = 'truetype';
                            if (item.extension === '.otf') format = 'opentype';
                            else if (item.extension === '.woff')
                                format = 'woff';
                            else if (item.extension === '.woff2')
                                format = 'woff2';

                            const cleanName = item.fontName.replace(/['"]/g, '');
                            styleEl.appendChild(
                                document.createTextNode(`
                                @font-face {
                                    font-family: '${cleanName}';
                                    src: url('${item.dataUrl}') format('${format}');
                                    font-weight: 100 900;
                                    font-style: normal;
                                    font-display: swap;
                                }
                                @font-face {
                                    font-family: '${cleanName}';
                                    src: url('${item.dataUrl}') format('${format}');
                                    font-weight: normal;
                                    font-style: normal;
                                    font-display: swap;
                                }
                                @font-face {
                                    font-family: '${cleanName}';
                                    src: url('${item.dataUrl}') format('${format}');
                                    font-weight: bold;
                                    font-style: normal;
                                    font-display: swap;
                                }
                                @font-face {
                                    font-family: '${cleanName}';
                                    src: url('${item.dataUrl}') format('${format}');
                                    font-weight: 700;
                                    font-style: normal;
                                    font-display: swap;
                                }
                                @font-face {
                                    font-family: '${cleanName}';
                                    src: url('${item.dataUrl}') format('${format}');
                                    font-weight: 400;
                                    font-style: normal;
                                    font-display: swap;
                                }
                            `),
                            );
                            document.head.appendChild(styleEl);
                        }
                    }
                }
            }
            this.systemFontList = sysFonts;
            this.cd.detectChanges();
        } catch (e) {
            console.warn('Lỗi nạp font hệ thống cho Video Timeline:', e);
        }
    }

    get currentSubtitleFont(): string {
        if (this.projectData && this.projectData.subtitleFontFamily)
            return this.projectData.subtitleFontFamily;
        const subs = this.getSelectedSubtitles();
        if (subs.length > 0 && subs[0].fontFamily) return subs[0].fontFamily;
        return 'sans-serif';
    }

    formatSubtitleFont(fontName?: string): string {
        const font = (fontName || this.currentSubtitleFont || 'sans-serif').trim();
        if (!font || font.toLowerCase() === 'sans-serif') return 'sans-serif';
        const clean = font.replace(/['"]/g, '');
        return `"${clean}", sans-serif`;
    }

    setSubtitleFont(font: string) {
        if (!font) return;
        if (this.projectData) {
            this.projectData.subtitleFontFamily = font;
            if (this.projectData.scenes) {
                for (const scene of this.projectData.scenes) {
                    if (scene.subtitles) {
                        for (const sub of scene.subtitles) {
                            sub.fontFamily = font;
                        }
                    }
                    if (scene.texts) {
                        for (const txt of scene.texts) {
                            txt.fontFamily = font;
                        }
                    }
                }
            }
        }
        const selected = this.getSelectedSubtitles();
        if (selected && selected.length > 0) {
            for (const item of selected) {
                item.fontFamily = font;
            }
        }
        if (this.activeItem && this.getItemType(this.activeItem) === 'text') {
            this.activeItem.fontFamily = font;
        }
        if (this.currentSubtitleInfo) {
            this.currentSubtitleInfo = {
                ...this.currentSubtitleInfo,
                fontFamily: font,
            };
        } else {
            this.updateActiveSubtitleInfo();
            if (this.currentSubtitleInfo) {
                this.currentSubtitleInfo = {
                    ...this.currentSubtitleInfo,
                    fontFamily: font,
                };
            }
        }
        if (
            document.activeElement &&
            (document.activeElement.tagName === 'SELECT' ||
                document.activeElement.tagName === 'INPUT')
        ) {
            (document.activeElement as HTMLElement).blur();
        }
        this.markDirty();
        this.cd.detectChanges();
    }

    get currentSubtitleFontSize(): number {
        if (this.projectData && this.projectData.subtitleFontSize)
            return this.projectData.subtitleFontSize;
        const subs = this.getSelectedSubtitles();
        if (subs.length > 0 && subs[0].fontSize) return subs[0].fontSize;
        return 24;
    }

    setSubtitleFontSize(size: number | string, isFinal = true) {
        if (size === '' || size === null || size === undefined) return;
        const num = Number(size);
        if (isNaN(num)) return;

        let numSize = num;
        if (isFinal) {
            numSize = Math.max(12, Math.min(72, num));
        } else {
            if (num < 1 || num > 150) return;
        }

        if (this.projectData) {
            this.projectData.subtitleFontSize = numSize;
            if (this.projectData.scenes) {
                for (const scene of this.projectData.scenes) {
                    if (scene.subtitles) {
                        for (const sub of scene.subtitles) {
                            sub.fontSize = numSize;
                        }
                    }
                    if (scene.texts) {
                        for (const txt of scene.texts) {
                            txt.fontSize = numSize;
                        }
                    }
                }
            }
        }
        const selected = this.getSelectedSubtitles();
        if (selected && selected.length > 0) {
            for (const item of selected) {
                item.fontSize = numSize;
            }
        }
        if (this.activeItem && this.getItemType(this.activeItem) === 'text') {
            this.activeItem.fontSize = numSize;
        }
        if (this.currentSubtitleInfo) {
            this.currentSubtitleInfo.fontSize = numSize;
        }
        this.markDirty();
        this.cd.detectChanges();
    }

    onSubtitleFontSizeBlur(event: any) {
        const val = event.target.value;
        const num = Number(val);
        const clamped =
            isNaN(num) || !val
                ? this.currentSubtitleFontSize || 24
                : Math.max(12, Math.min(72, num));
        event.target.value = clamped;
        this.setSubtitleFontSize(clamped, true);
    }

    get currentSubtitleBottom(): number {
        if (
            this.projectData &&
            this.projectData.subtitleBottom !== undefined &&
            this.projectData.subtitleBottom !== null
        ) {
            return this.projectData.subtitleBottom;
        }
        const subs = this.getSelectedSubtitles();
        if (subs.length > 0 && subs[0].bottom !== undefined)
            return subs[0].bottom;
        return 20;
    }

    setSubtitleBottom(bottom: number | string, isFinal = true) {
        if (bottom === '' || bottom === null || bottom === undefined) return;
        const num = Number(bottom);
        if (isNaN(num)) return;

        let numBottom = num;
        if (isFinal) {
            numBottom = Math.max(0, Math.min(1000, num));
        } else {
            if (num < 0 || num > 1200) return;
        }

        if (this.projectData) {
            this.projectData.subtitleBottom = numBottom;
            if (this.projectData.scenes) {
                for (const scene of this.projectData.scenes) {
                    if (scene.subtitles) {
                        for (const sub of scene.subtitles) {
                            sub.bottom = numBottom;
                        }
                    }
                    if (scene.texts) {
                        for (const txt of scene.texts) {
                            txt.bottom = numBottom;
                        }
                    }
                }
            }
        }
        const selected = this.getSelectedSubtitles();
        if (selected && selected.length > 0) {
            for (const item of selected) {
                item.bottom = numBottom;
            }
        }
        if (this.activeItem && this.getItemType(this.activeItem) === 'text') {
            this.activeItem.bottom = numBottom;
        }
        if (this.currentSubtitleInfo) {
            this.currentSubtitleInfo.bottom = numBottom;
        }
        this.markDirty();
        this.cd.detectChanges();
    }

    onSubtitleBottomBlur(event: any) {
        const val = event.target.value;
        const num = Number(val);
        const clamped =
            isNaN(num) || !val
                ? this.currentSubtitleBottom || 20
                : Math.max(0, Math.min(1000, num));
        event.target.value = clamped;
        this.setSubtitleBottom(clamped, true);
    }

    onIndividualSubFontSizeInput(sub: any, val: string) {
        if (!val || val.trim() === '') return;
        const num = Number(val);
        if (!isNaN(num) && num >= 1 && num <= 150) {
            sub.fontSize = num;
            this.markDirty();
        }
    }

    onIndividualSubFontSizeBlur(sub: any, event: any) {
        const val = event.target.value;
        const num = Number(val);
        const clamped =
            isNaN(num) || !val
                ? this.currentSubtitleFontSize || 24
                : Math.max(12, Math.min(72, num));
        sub.fontSize = clamped;
        event.target.value = clamped;
        this.markDirty();
        this.cd.detectChanges();
    }

    applySubtitleStyleToAll() {
        if (!this.projectData || !this.projectData.scenes) return;
        const font = this.currentSubtitleFont;
        const size = this.currentSubtitleFontSize;
        let count = 0;
        for (const scene of this.projectData.scenes) {
            if (scene.subtitles) {
                for (const sub of scene.subtitles) {
                    sub.fontFamily = font;
                    sub.fontSize = size;
                    count++;
                }
            }
        }
        this.markDirty();
        this.toastr.success(
            `Đã áp dụng Font và Cỡ chữ cho toàn bộ ${count} phụ đề trong dự án!`,
        );
        this.cd.detectChanges();
    }

    get audioVolumeValue(): number {
        const audios = this.getSelectedAudios();
        if (audios.length > 0) {
            return audios[0].volume !== undefined ? audios[0].volume : 100;
        }
        return 100;
    }

    setAudioVolume(val: number | string, isFinal = true) {
        if (val === '' || val === null || val === undefined) return;
        const num = Number(val);
        if (isNaN(num)) return;

        let numVal = num;
        if (isFinal) {
            numVal = Math.max(0, Math.min(200, num));
        } else {
            if (num < 0 || num > 300) return;
        }

        const audios = this.getSelectedAudios();
        for (const audio of audios) {
            audio.volume = numVal;
        }

        // Cập nhật real-time âm lượng cho các Wavesurfer đang phát
        if (this.projectData && this.projectData.scenes) {
            for (
                let sceneIdx = 0;
                sceneIdx < this.projectData.scenes.length;
                sceneIdx++
            ) {
                const scene = this.projectData.scenes[sceneIdx];
                if (scene.extractedAudios) {
                    for (
                        let aIdx = 0;
                        aIdx < scene.extractedAudios.length;
                        aIdx++
                    ) {
                        const audio = scene.extractedAudios[aIdx];
                        if (audios.includes(audio)) {
                            const ws =
                                this.wavesurfers[
                                    `waveform-${sceneIdx}-${aIdx}`
                                ];
                            if (ws) {
                                try {
                                    ws.setVolume(numVal / 100);
                                } catch (e) {}
                            }
                        }
                    }
                }
            }
        }

        if (this.inspectorWaveSurfer) {
            try {
                this.inspectorWaveSurfer.setVolume(numVal / 100);
            } catch (e) {}
        }

        this.markDirty();
        this.cd.detectChanges();
    }

    onAudioVolumeBlur(event: any) {
        const val = event.target.value;
        const num = Number(val);
        const clamped =
            isNaN(num) || !val ? 100 : Math.max(0, Math.min(200, num));
        event.target.value = clamped;
        this.setAudioVolume(clamped, true);
    }

    getItemType(item: any): 'text' | 'audio' | 'video' | 'image' | 'unknown' {
        if (!item) return 'unknown';

        // 1. Explicit type tag
        if (item.type === 'extractedAudio' || item.type === 'audio')
            return 'audio';
        if (item.type === 'video') return 'video';
        if (item.type === 'image') return 'image';
        if (
            item.type === 'subtitle' ||
            item.type === 'text' ||
            item.type === 'customText'
        )
            return 'text';

        // 2. Direct membership in projectData scenes
        if (this.projectData && this.projectData.scenes) {
            for (const scene of this.projectData.scenes) {
                if (scene.images && scene.images.includes(item)) {
                    return 'image';
                }
                if (
                    scene.extractedAudios &&
                    scene.extractedAudios.includes(item)
                ) {
                    return 'audio';
                }
                if (scene.videos && scene.videos.includes(item)) {
                    return 'video';
                }
                if (scene.subtitles && scene.subtitles.includes(item)) {
                    return 'text';
                }
                if (scene.texts && scene.texts.includes(item)) {
                    return 'text';
                }
            }
        }

        // 3. Extracted Audio markers
        if (item.isExtractedAudio || item.text === '[Âm thanh gốc]')
            return 'audio';

        // 4. Video & Image markers
        if (item.imageUrl && !item.videoUrl) return 'image';
        if (item.videoUrl || (item.prompt !== undefined && !item.audioUrl))
            return 'video';

        // 5. Audio vs Subtitle
        if (
            item.audioUrl &&
            (item.text === undefined ||
                item.text === '[Âm thanh gốc]' ||
                !item.text)
        )
            return 'audio';
        if (item.text !== undefined) return 'text';
        if (item.audioUrl) return 'audio';

        return 'unknown';
    }

    deleteActiveItem() {
        if (this.selectedItems && this.selectedItems.size > 1) {
            this.deleteSelectedItems();
            return;
        }
        if (!this.activeItem && this.selectedItems.size > 0) {
            this.deleteSelectedItems();
            return;
        }
        if (!this.activeItem) return;
        const item = this.activeItem;
        const type = this.getItemType(item);

        let typeTitle = 'mục đang chọn';
        let typeLabel = 'mục này';
        if (type === 'text') {
            typeTitle = 'Phụ đề';
            typeLabel = 'đoạn phụ đề này';
        } else if (type === 'audio') {
            typeTitle = 'Audio';
            typeLabel = 'đoạn âm thanh này';
        } else if (type === 'video') {
            typeTitle = 'Video';
            typeLabel = 'đoạn video này';
        }

        const dialogRef = this._fuseConfirmationService.open({
            title: `Xoá ${typeTitle}?`,
            message: `Bạn có chắc chắn muốn xoá ${typeLabel} khỏi dự án không? Thao tác này không thể hoàn tác.`,
            icon: {
                show: true,
                name: 'heroicons_outline:trash',
                color: 'warn',
            },
            actions: {
                confirm: { show: true, label: 'Xoá ngay', color: 'warn' },
                cancel: { show: true, label: 'Huỷ bỏ' },
            },
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result !== 'confirmed') return;

            if (this.projectData && this.projectData.scenes) {
                for (
                    let sIdx = 0;
                    sIdx < this.projectData.scenes.length;
                    sIdx++
                ) {
                    const scene = this.projectData.scenes[sIdx];
                    if (type === 'text' && scene.subtitles) {
                        const idx = scene.subtitles.indexOf(item);
                        if (idx !== -1) {
                            scene.subtitles.splice(idx, 1);
                            this.activeItem = null;
                            this.destroyInspectorWaveSurfer();
                            this.updateActiveSubtitleInfo();
                            this.updateTimelineSync(true);
                            this.saveData();
                            this.toastr.warning(`Đã xoá phụ đề!`);
                            setTimeout(() => this.initWaveSurfers(), 300);
                            return;
                        }
                    }
                    if (type === 'audio' && scene.extractedAudios) {
                        const idx = scene.extractedAudios.indexOf(item);
                        if (idx !== -1) {
                            const audio = scene.extractedAudios[idx];
                            this.addMediaItemToPool('audio', audio);
                            if (scene.videos) {
                                const video = scene.videos.find(
                                    (v: any) => v.startTime === audio.startTime,
                                );
                                if (video) video.muted = false;
                            }
                            scene.extractedAudios.splice(idx, 1);
                            this.activeItem = null;
                            this.destroyInspectorWaveSurfer();
                            this.updateActiveSubtitleInfo();
                            this.updateTimelineSync(true);
                            this.saveData();
                            this.toastr.warning(`Đã xoá âm thanh!`);
                            setTimeout(() => this.initWaveSurfers(), 300);
                            return;
                        }
                    }
                    if (type === 'video' && scene.videos) {
                        const idx = scene.videos.indexOf(item);
                        if (idx !== -1) {
                            const deletedVideo = scene.videos[idx];
                            this.addMediaItemToPool('video', deletedVideo);
                            const shiftAmount = deletedVideo.duration || 0;

                            let passedDeleted = false;
                            for (
                                let s = 0;
                                s < this.projectData.scenes.length;
                                s++
                            ) {
                                const currentScene = this.projectData.scenes[s];
                                if (!currentScene.videos) continue;
                                if (s > sIdx) passedDeleted = true;
                                for (
                                    let v = 0;
                                    v < currentScene.videos.length;
                                    v++
                                ) {
                                    const vid = currentScene.videos[v];
                                    if (s === sIdx && v > idx)
                                        passedDeleted = true;
                                    if (passedDeleted) {
                                        vid.startTime = Math.max(
                                            0,
                                            (vid.startTime || 0) - shiftAmount,
                                        );
                                    }
                                }
                            }
                            scene.videos.splice(idx, 1);
                            this.activeItem = null;
                            this.activeVideo = null;
                            const hasRemainingMedia =
                                this.projectData?.scenes?.some(
                                    (s: any) =>
                                        (s.videos && s.videos.length > 0) ||
                                        (s.images && s.images.length > 0),
                                );
                            if (!hasRemainingMedia) {
                                this.selectedFrame = null;
                            }
                            this.destroyInspectorWaveSurfer();
                            this.updateActiveSubtitleInfo();
                            this.updateTimelineSync(true);
                            this.saveData();
                            this.toastr.warning(`Đã xoá video!`);
                            this.cd.detectChanges();
                            return;
                        }
                    }
                }
            }
        });
    }

    removeSubtitle(sceneIdx: number, subIdx: number) {
        const scene = this.projectData.scenes[sceneIdx];
        if (!scene || !scene.subtitles) return;

        this.alert({
            title: 'Xóa Track Audio',
            message: `Bạn có chắc chắn muốn xóa đoạn audio này không?`,
            confirm: 'Xóa',
            cb: () => {
                scene.subtitles.splice(subIdx, 1);
                this.activeItem = null;
                this.updateActiveSubtitleInfo();
                this.updateTimelineSync(true);
                this.saveData();
                this.toastr.warning(`Đã xóa audio!`);
                setTimeout(() => this.initWaveSurfers(), 500);
            },
        });
    }

    removeExtractedAudio(sceneIdx: number, aIdx: number) {
        const scene = this.projectData.scenes[sceneIdx];
        if (!scene || !scene.extractedAudios) return;

        this.alert({
            title: 'Xóa Âm thanh',
            message: `Bạn có chắc chắn muốn xóa đoạn âm thanh này không?`,
            confirm: 'Xóa',
            cb: () => {
                const audio = scene.extractedAudios[aIdx];
                this.addMediaItemToPool('audio', audio);
                if (scene.videos) {
                    const video = scene.videos.find(
                        (v: any) => v.startTime === audio.startTime,
                    );
                    if (video) video.muted = false;
                }
                scene.extractedAudios.splice(aIdx, 1);
                this.activeItem = null;
                this.updateActiveSubtitleInfo();
                this.updateTimelineSync(true);
                this.saveData();
                this.toastr.warning(`Đã xóa âm thanh!`);
                setTimeout(() => this.initWaveSurfers(), 500);
            },
        });
    }

    async trimVideo(video: any, event: Event) {
        event.stopPropagation();

        const duration = video.duration || 5;
        const trimStart = video.trimStart || 0;
        const maxDur = video.maxDuration || duration;

        // If not really trimmed
        if (trimStart === 0 && duration >= maxDur) {
            this.toastr.info('Video này chưa bị cắt.');
            return;
        }

        this.alert({
            title: 'Cắt Video',
            message: `Hệ thống sẽ dùng FFmpeg để cắt file gốc. Bạn muốn xuất file mới hay lưu đè đoạn đã cắt vào Timeline?`,
            confirm: 'Lưu vào Timeline',
            cancel: 'Chỉ xuất File',
            cb: async () => {
                // Thay thế vào timeline
                await this.executeTrim(video, true);
            },
            cc: async () => {
                // Chỉ xuất file
                await this.executeTrim(video, false);
            },
        });
    }

    async executeTrim(video: any, replaceTimeline: boolean) {
        if (!video.videoUrl) return;

        video.isGeneratingVideo = true;
        this.cd.detectChanges();

        try {
            const electron = (window as any).electron;
            const payload = {
                videoUrl: video.videoUrl,
                trimStart: video.trimStart || 0,
                duration: video.duration || 5,
            };

            const result = await electron.invoke('trim-video', payload);
            if (result && result.success) {
                if (replaceTimeline) {
                    video.videoUrl = 'file://' + result.path;
                    video.trimStart = 0;
                    video.maxDuration = video.duration;
                    this.saveData();
                    this.toastr.success('Đã lưu đoạn cắt đè lên Timeline.');
                } else {
                    this.toastr.success('Cắt video thành công!');
                    electron.invoke('open-external', result.path); // Open the folder/file
                }
            } else {
                this.toastr.error('Cắt video thất bại!');
                console.error(result?.error);
            }
        } catch (e) {
            console.error(e);
            this.toastr.error('Có lỗi xảy ra khi cắt video.');
        } finally {
            video.isGeneratingVideo = false;
            this.cd.detectChanges();
        }
    }

    isTrimmed(video: any): boolean {
        if (!video || !video.videoUrl) return false;
        const trimStart = video.trimStart || 0;
        const duration = video.duration || 0;
        const maxDuration = video.maxDuration || duration;

        return trimStart > 0 || duration < maxDuration;
    }

    removeVideo(sceneIdx: number, vIdx: number) {
        const scene = this.projectData.scenes[sceneIdx];
        if (!scene || !scene.videos || !scene.videos[vIdx]) return;

        this.alert({
            title: 'Xóa Video',
            message: `Bạn có chắc chắn muốn xóa video này không? Các video phía sau sẽ tự động dồn lên.`,
            confirm: 'Xóa liền',
            cb: () => {
                const deletedVideo = scene.videos[vIdx];
                this.addMediaItemToPool('video', deletedVideo);
                const shiftAmount = deletedVideo.duration || 0;

                // 1. Dịch chuyển các video phía sau sang trái TRƯỚC KHI xoá phần tử trong mảng
                let passedDeleted = false;
                for (let s = 0; s < this.projectData.scenes.length; s++) {
                    const currentScene = this.projectData.scenes[s];
                    if (!currentScene.videos) continue;

                    if (s > sceneIdx) passedDeleted = true;

                    for (let v = 0; v < currentScene.videos.length; v++) {
                        const vid = currentScene.videos[v];
                        if (s === sceneIdx && v > vIdx) {
                            passedDeleted = true;
                        }

                        if (passedDeleted && vid.startTime !== undefined) {
                            vid.startTime = Math.max(
                                0,
                                vid.startTime - shiftAmount,
                            );
                        }
                    }
                }

                // 2. Xoá video khỏi danh sách
                scene.videos.splice(vIdx, 1);

                // 3. Nếu scene trống thì xoá luôn scene
                if (scene.videos.length === 0) {
                    this.projectData.scenes.splice(sceneIdx, 1);
                }

                this.activeItem = null;
                this.activeVideo = null;
                const hasRemainingMedia = this.projectData?.scenes?.some(
                    (s: any) =>
                        (s.videos && s.videos.length > 0) ||
                        (s.images && s.images.length > 0),
                );
                if (!hasRemainingMedia) {
                    this.selectedFrame = null;
                }
                this.updateActiveSubtitleInfo();
                this.updateTimelineSync(true);
                this.saveData();
                this.toastr.warning(`Đã xóa video và dồn timeline!`);
                setTimeout(() => this.updateLines(), 100);
            },
        });
    }

    openDirectorMode() {
        const dialogRef = this.dialog.open(DirectorModeComponent, {
            width: '650px',
            maxWidth: '95vw',
            maxHeight: '90vh',
            panelClass: 'dark-theme-dialog',
            data: {
                prompt: this.projectData?.masterPrompt || '',
                targetName: 'Apply to Master Prompt',
                globalContext: this.projectData?.globalContext || null,
                aspectRatio: this.projectData?.aspectRatio || '16:9',
            },
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result) {
                let promptResult =
                    typeof result === 'string' ? result : result.prompt;

                if (!this.projectData) this.projectData = {};
                let currentPrompt = this.projectData.masterPrompt
                    ? this.projectData.masterPrompt.trim()
                    : '';
                currentPrompt = currentPrompt
                    .replace(/\[(?:Director|Cinematography):.*?\]/g, '')
                    .replace(/\n{3,}/g, '\n\n')
                    .trim();

                if (currentPrompt) {
                    this.projectData.masterPrompt =
                        '[Cinematography: ' +
                        promptResult +
                        ']\n\n' +
                        currentPrompt;
                } else {
                    this.projectData.masterPrompt =
                        '[Cinematography: ' + promptResult + ']';
                }

                if (typeof result !== 'string' && result.controlImageUrl) {
                    this.projectData.masterControlImageUrl =
                        result.controlImageUrl;
                }

                if (typeof result !== 'string' && result.globalContext) {
                    this.projectData.globalContext = {
                        ...result.globalContext,
                    };
                }

                this.saveData();
                this.toastr.success(
                    'Đã áp dụng các thông số Director Mode vào Master Prompt!',
                );
            }
        });
    }

    // Thêm hàm này vào trong class VideoTimelineDialogComponent
    getSceneDuration(scene: any): string {
        if (scene.forcedDuration) {
            return `${scene.forcedDuration}s`;
        }

        if (!scene || !scene.subtitles || scene.subtitles.length === 0)
            return '0s';

        let totalSeconds = 0;

        for (const sub of scene.subtitles) {
            if (sub.duration) {
                // Nếu đã có sẵn thời lượng thực tế của file audio
                totalSeconds += sub.duration;
            } else if (sub.text) {
                // Ước lượng nếu chưa có file audio (trung bình ~4 từ/giây)
                const words = sub.text.trim().split(/\s+/).length;
                totalSeconds += Math.max(1, words / 4); // Ít nhất là 1 giây
            }
        }

        const total = Math.round(totalSeconds);

        // Format hiển thị (VD: 45s hoặc 1m15s)
        if (total < 60) return `${total}s`;

        const minutes = Math.floor(total / 60);
        const seconds = total % 60;
        return `${minutes}m${seconds}s`;
    }

    public data: any = {};
    constructor(
        private route: ActivatedRoute,
        private clipboard: Clipboard,
        private multiAccountService: MultiAccountService,
        private projectStore: ProjectStoreService,
        private toastr: ToastrService,
        private _fuseConfirmationService: FuseConfirmationService,
        private router: Router,
        private dialog: MatDialog,
        private cd: ChangeDetectorRef,
        private ngZone: NgZone,
        private _genaiService: GenaiService,
        private sanitizer: DomSanitizer,
        @Optional() @Inject(MAT_DIALOG_DATA) public dialogData: any,
    ) {
        this.data = this.dialogData || {};
        if (!this.data.uuid) {
            this.data.uuid = this.route.snapshot.paramMap.get('uuid');
        }
        if (!this.data.username) {
            this.data.username = this.route.snapshot.paramMap.get('name');
        }
    }

    private safeUrlCache: { [url: string]: SafeResourceUrl | SafeUrl } = {};
    getRawMediaUrl(url: string | null): string | null {
        if (!url) return url;
        if (typeof url !== 'string') return url;
        let cleanUrl = url;

        let hash = '';
        const hashIndex = cleanUrl.indexOf('#');
        if (hashIndex !== -1) {
            hash = cleanUrl.substring(hashIndex);
            cleanUrl = cleanUrl.substring(0, hashIndex);
        }

        if (
            cleanUrl.startsWith('http://') ||
            cleanUrl.startsWith('https://') ||
            cleanUrl.startsWith('data:') ||
            cleanUrl.startsWith('blob:') ||
            cleanUrl.startsWith('assets/')
        ) {
            cleanUrl = cleanUrl + hash;
        } else if (cleanUrl.startsWith('media://')) {
            cleanUrl = cleanUrl + hash;
        } else if (cleanUrl.startsWith('mediacors://')) {
            cleanUrl = cleanUrl.replace(/^mediacors:\/+/i, 'media:///') + hash;
        } else if (cleanUrl.startsWith('src/assets/')) {
            cleanUrl = cleanUrl.substring(4) + hash;
        } else {
            cleanUrl = cleanUrl.replace(/^unsafe:/, '');
            let originalPath = cleanUrl.split('?')[0];
            originalPath = originalPath.replace(/^file:\/{2,3}/i, '');

            // Fix for Linux/Mac: if it doesn't look like a Windows drive letter, ensure it starts with /
            if (
                !/^[a-zA-Z]:/.test(originalPath) &&
                !originalPath.startsWith('/')
            ) {
                originalPath = '/' + originalPath;
            }

            cleanUrl = originalPath.startsWith('/')
                ? `media://${originalPath.replace(/\\/g, '/')}${hash}`
                : `media:///${originalPath.replace(/\\/g, '/')}${hash}`;
        }
        return cleanUrl;
    }

    getSafeUrl(url: string | null): SafeResourceUrl | SafeUrl | string | null {
        if (!url) return url;
        if (typeof url !== 'string') return url;

        if (this.safeUrlCache[url]) {
            return this.safeUrlCache[url];
        }

        const rawUrl = this.getRawMediaUrl(url);
        if (!rawUrl) return url;

        const safeUrl = this.sanitizer.bypassSecurityTrustResourceUrl(rawUrl);
        this.safeUrlCache[url] = safeUrl;
        return safeUrl;
    }

    getVideoThumbnailUrl(item: any): SafeUrl | string | null {
        if (!item) return null;
        const vUrl = item.videoUrl || item.url || item.src;
        if (!vUrl) return null;

        const trim = Number(item.trimStart) || 0;
        const seekTime = Math.max(0.1, trim + 0.1);
        const urlWithTime = `${vUrl}#t=${seekTime.toFixed(2)}`;
        return this.getSafeUrl(urlWithTime);
    }

    ngAfterViewInit() {
        const el = document.getElementById('timeline-scroll-container');
        if (el) {
            el.addEventListener('scroll', () => {
                this.updateLines();
            });
        }
        if (this.hasAnyExtractedAudio || this.hasAnySubtitle) {
            setTimeout(() => this.initWaveSurfers(), 300);
        }
    }

    goBack() {
        this.router.navigate(['../'], { relativeTo: this.route });
    }

    async captureVideoThumbnail(
        videoUrl: string,
        seekTime = 0.5,
    ): Promise<string> {
        return new Promise((resolve) => {
            try {
                const rawUrl = this.getRawMediaUrl(videoUrl);
                if (!rawUrl) {
                    resolve('');
                    return;
                }
                const video = document.createElement('video');
                video.crossOrigin = 'anonymous';
                video.src = rawUrl as string;
                video.muted = true;
                video.preload = 'auto';

                let resolved = false;
                const finish = (result: string) => {
                    if (resolved) return;
                    resolved = true;
                    clearTimeout(timeout);
                    try {
                        video.removeAttribute('src');
                        video.load();
                        video.remove();
                    } catch (e) {}
                    resolve(result);
                };

                const timeout = setTimeout(() => {
                    finish('');
                }, 4000);

                video.onloadeddata = () => {
                    video.currentTime = Math.min(
                        seekTime,
                        video.duration && video.duration > 1 ? seekTime : 0.1,
                    );
                };

                video.onseeked = () => {
                    try {
                        const canvas = document.createElement('canvas');
                        canvas.width = Math.min(video.videoWidth || 640, 640);
                        canvas.height =
                            Math.round(
                                (canvas.width * (video.videoHeight || 360)) /
                                    (video.videoWidth || 640),
                            ) || 360;
                        const ctx = canvas.getContext('2d');
                        if (ctx) {
                            ctx.drawImage(
                                video,
                                0,
                                0,
                                canvas.width,
                                canvas.height,
                            );
                            const dataUrl = canvas.toDataURL(
                                'image/jpeg',
                                0.85,
                            );
                            finish(dataUrl);
                            return;
                        }
                    } catch (e) {
                        console.warn(
                            '[captureVideoThumbnail] Canvas error:',
                            e,
                        );
                    }
                    finish('');
                };

                video.onerror = () => {
                    finish('');
                };
            } catch (err) {
                resolve('');
            }
        });
    }

    async autoGenerateMissingVideoThumbnails() {
        if (!this.projectData || !this.projectData.scenes) return;
        let anyGenerated = false;

        for (const scene of this.projectData.scenes) {
            if (scene.videos) {
                for (const video of scene.videos) {
                    if (
                        video.videoUrl &&
                        !video.imageUrl &&
                        !video.controlImageUrl
                    ) {
                        const thumb = await this.captureVideoThumbnail(
                            video.videoUrl,
                        );
                        if (thumb) {
                            video.imageUrl = thumb;
                            anyGenerated = true;
                        }
                    }
                }
            }
        }

        if (anyGenerated) {
            this.saveData(true);
            this.updateFilteredMediaItems();
            this.cd.detectChanges();
        }
    }

    async getMediaDurationAsync(videoUrl: string): Promise<number> {
        if (!videoUrl) return 0;
        const electron = (window as any).electron;
        if (electron && electron.getMediaDuration) {
            try {
                const res = await electron.getMediaDuration(videoUrl);
                if (res && res.success && res.duration > 0) {
                    return Math.round(res.duration * 10) / 10;
                }
            } catch (e) {}
        }
        // Fallback qua HTML5 Video
        return new Promise<number>((resolve) => {
            try {
                const rawUrl = this.getRawMediaUrl(videoUrl);
                if (!rawUrl) return resolve(0);
                const vid = document.createElement('video');
                vid.preload = 'metadata';
                vid.src = rawUrl as string;
                let finished = false;
                const done = (dur: number) => {
                    if (finished) return;
                    finished = true;
                    try {
                        vid.removeAttribute('src');
                        vid.load();
                        vid.remove();
                    } catch (e) {}
                    resolve(dur);
                };
                const timer = setTimeout(() => done(0), 3000);
                vid.onloadedmetadata = () => {
                    clearTimeout(timer);
                    if (
                        vid.duration &&
                        !isNaN(vid.duration) &&
                        vid.duration > 0
                    ) {
                        done(Math.round(vid.duration * 10) / 10);
                    } else {
                        done(0);
                    }
                };
                vid.onerror = () => {
                    clearTimeout(timer);
                    done(0);
                };
            } catch (err) {
                resolve(0);
            }
        });
    }

    async syncVideoDurationsWithDisk() {
        if (!this.projectData) return;

        let changed = false;
        if (this.projectData.scenes) {
            for (const scene of this.projectData.scenes) {
                if (scene.videos) {
                    for (const vid of scene.videos) {
                        if (vid.videoUrl) {
                            try {
                                const realDur =
                                    await this.getMediaDurationAsync(
                                        vid.videoUrl,
                                    );
                                if (realDur > 0) {
                                    if (
                                        Math.abs(
                                            (vid.maxDuration || 0) - realDur,
                                        ) > 0.05
                                    ) {
                                        vid.maxDuration = realDur;
                                        changed = true;
                                    }
                                    // Chỉ cập nhật duration nếu video này CHƯA từng bị cắt (trimStart === 0 và duration bằng maxDuration ban đầu)
                                    const isTrimmed =
                                        (vid.trimStart && vid.trimStart > 0) ||
                                        (vid.duration &&
                                            vid.maxDuration &&
                                            vid.duration <
                                                vid.maxDuration - 0.2);
                                    if (
                                        !isTrimmed &&
                                        Math.abs(
                                            (vid.duration || 0) - realDur,
                                        ) > 0.05
                                    ) {
                                        vid.duration = realDur;
                                        changed = true;
                                    }
                                }
                            } catch (e) {}
                        }
                    }
                }
            }
        }

        if (this.projectData.mediaLibraryPool?.videos) {
            for (const vid of this.projectData.mediaLibraryPool.videos) {
                if (vid.videoUrl) {
                    try {
                        const realDur = await this.getMediaDurationAsync(
                            vid.videoUrl,
                        );
                        if (realDur > 0) {
                            if (
                                Math.abs((vid.maxDuration || 0) - realDur) >
                                0.05
                            ) {
                                vid.maxDuration = realDur;
                                changed = true;
                            }
                            const isTrimmed =
                                (vid.trimStart && vid.trimStart > 0) ||
                                (vid.duration &&
                                    vid.maxDuration &&
                                    vid.duration < vid.maxDuration - 0.2);
                            if (
                                !isTrimmed &&
                                Math.abs((vid.duration || 0) - realDur) > 0.05
                            ) {
                                vid.duration = realDur;
                                changed = true;
                            }
                        }
                    } catch (e) {}
                }
            }
        }

        if (changed) {
            this.normalizeData();
            this.updateTimelineTotalWidth();
            this.updateFilteredMediaItems();
            this.cd.detectChanges();
        }
    }

    async autoScanAndLoadCompanionAssets(force = false) {
        const electron = (window as any).electron;
        if (!electron || !electron.invoke) return;
        if (!this.projectData?.scenes) return;

        let anyLoaded = false;

        for (let sIdx = 0; sIdx < this.projectData.scenes.length; sIdx++) {
            const scene = this.projectData.scenes[sIdx];
            if (!scene.videos || scene.videos.length === 0) continue;

            const video = scene.videos[0];
            if (!video.videoUrl) continue;

            // Nếu scene đã có phụ đề và audio rồi và không force -> bỏ qua
            const hasSubs = scene.subtitles && scene.subtitles.length > 0;
            const hasAudio =
                scene.extractedAudios && scene.extractedAudios.length > 0;
            if (!force && (hasSubs || hasAudio)) continue;

            let originalPath = video.videoUrl;
            if (originalPath.startsWith('media://')) {
                originalPath = decodeURIComponent(originalPath.substring(8));
            } else if (originalPath.startsWith('file://')) {
                originalPath = decodeURIComponent(originalPath.substring(7));
            }
            if (originalPath.match(/^\/[a-zA-Z]:[\\/]/)) {
                originalPath = originalPath.substring(1);
            }

            try {
                const res = await electron.invoke(
                    'scan-companion-video-assets',
                    { videoPath: originalPath },
                );
                if (res && res.success && res.hasCompanion) {
                    if (!scene.subtitles) scene.subtitles = [];
                    if (!scene.extractedAudios) scene.extractedAudios = [];

                    let parsedViSubs: any[] = [];
                    let parsedOrigSubs: any[] = [];

                    const rawVi = res.viContent || res.viSrtContent;
                    const rawOrig = res.originalContent || res.origSrtContent;

                    if (rawVi) {
                        parsedViSubs = this.parseSrtContent(rawVi);
                    }
                    if (rawOrig) {
                        parsedOrigSubs = this.parseSrtContent(rawOrig);
                    }

                    if (
                        parsedViSubs.length === 0 &&
                        parsedOrigSubs.length === 0 &&
                        res.srtContent
                    ) {
                        const parsed = this.parseSrtContent(res.srtContent);
                        if (parsed.length > 0) {
                            if (this.isLikelyVietnamese(parsed[0].text)) {
                                parsedViSubs = parsed;
                            } else {
                                parsedOrigSubs = parsed;
                            }
                        }
                    }

                    const count = Math.max(
                        parsedViSubs.length,
                        parsedOrigSubs.length,
                    );
                    const videoStart = Number(video.startTime) || 0;
                    const audioSegs = res.audioSegments || [];

                    if (count > 0) {
                        const newSubs: any[] = [];
                        const newAudios: any[] = [];

                        for (let idx = 0; idx < count; idx++) {
                            const origSub = parsedOrigSubs[idx];
                            const viSub = parsedViSubs[idx];
                            const baseSeg = origSub || viSub;

                            const origText =
                                origSub?.text ||
                                (baseSeg &&
                                !this.isLikelyVietnamese(baseSeg.text)
                                    ? baseSeg.text
                                    : '');
                            const viText =
                                viSub?.text ||
                                (baseSeg &&
                                this.isLikelyVietnamese(baseSeg.text)
                                    ? baseSeg.text
                                    : '');
                            const segStart =
                                Math.round(
                                    (videoStart + Number(baseSeg.startTime)) *
                                        100,
                                ) / 100;
                            const segDur = Math.max(
                                0.3,
                                Math.round(Number(baseSeg.duration) * 100) /
                                    100,
                            );

                            // Match audio segment
                            const matchingAudio =
                                audioSegs.find((a: any) => a.index === idx) ||
                                audioSegs[idx];
                            const audioUrl = matchingAudio
                                ? matchingAudio.audioUrl
                                : res.fullAudioUrl || null;

                            if (audioUrl) {
                                newAudios.push({
                                    id: Date.now() + idx,
                                    text: origText || viText,
                                    originalText: origText || viText,
                                    vietnameseText: viText || origText,
                                    audioUrl: audioUrl,
                                    startTime: segStart,
                                    duration: segDur,
                                    maxDuration: segDur,
                                });
                            }

                            const currentText =
                                this.currentSubtitleLang === 'vi'
                                    ? viText || origText
                                    : origText || viText;
                            newSubs.push({
                                id: Date.now() + 100000 + idx,
                                audioId: Date.now() + idx,
                                text: currentText,
                                originalText: origText || viText,
                                vietnameseText: viText || origText,
                                translations: {
                                    vi: viText || origText,
                                    original: origText || viText,
                                    en: origText || viText,
                                },
                                startTime: segStart,
                                duration: segDur,
                            });
                        }

                        if (newSubs.length > 0 || newAudios.length > 0) {
                            if (!hasSubs || force) scene.subtitles = newSubs;
                            if (!hasAudio || force)
                                scene.extractedAudios = newAudios;
                            anyLoaded = true;
                        }
                    } else if (res.fullAudioUrl && (!hasAudio || force)) {
                        scene.extractedAudios = [
                            {
                                id: Date.now(),
                                text: '[Âm thanh gốc]',
                                audioUrl: res.fullAudioUrl,
                                startTime: videoStart,
                                duration: Number(video.duration) || 5,
                                maxDuration: Number(video.duration) || 5,
                            },
                        ];
                        anyLoaded = true;
                    }
                }
            } catch (err) {
                console.error(
                    '[AutoScanCompanionAssets] Error scanning assets:',
                    err,
                );
            }
        }

        if (anyLoaded) {
            this.normalizeData();
            this.saveData(true);
            this.updateTimelineTotalWidth();
            this.updateFilteredMediaItems();
            this.cd.detectChanges();
            setTimeout(() => {
                this.initWaveSurfers();
                this.updateLines();
            }, 300);
            this.toastr.success(
                'Đã tự động quét và nạp phụ đề & âm thanh có sẵn từ thư mục video!',
                'Tự động đồng bộ',
                { timeOut: 5000 },
            );
        }
    }

    onVideoLoadedMetadata(event: Event) {
        const vidEl = event.target as HTMLVideoElement;
        if (
            !vidEl ||
            !vidEl.duration ||
            !isFinite(vidEl.duration) ||
            vidEl.duration <= 0
        )
            return;
        const realDuration = Math.round(vidEl.duration * 10) / 10;

        let changed = false;
        if (this.activeVideo) {
            if (
                this.activeVideo.duration !== realDuration &&
                (this.activeVideo.duration === 5 ||
                    !this.activeVideo.maxDuration ||
                    this.activeVideo.duration <= 0)
            ) {
                this.activeVideo.duration = realDuration;
                this.activeVideo.maxDuration = realDuration;
                changed = true;
            }
        }
        if (this.projectData?.scenes) {
            for (const scene of this.projectData.scenes) {
                if (scene.videos) {
                    for (const vid of scene.videos) {
                        if (
                            vid.videoUrl === this.previewVideoUrl ||
                            (scene.videos.length === 1 &&
                                this.projectData.scenes.length === 1)
                        ) {
                            if (
                                vid.duration !== realDuration &&
                                (vid.duration === 5 ||
                                    !vid.maxDuration ||
                                    vid.duration <= 0)
                            ) {
                                vid.duration = realDuration;
                                vid.maxDuration = realDuration;
                                changed = true;
                            }
                        }
                    }
                }
            }
        }
        if (changed) {
            this.normalizeData();
            this.updateTimelineTotalWidth();
            this.cd.detectChanges();
        }
    }

    onOverlayVideoLoadedMetadata(event: Event) {
        const vidEl = event.target as HTMLVideoElement;
        if (
            !vidEl ||
            !vidEl.duration ||
            !isFinite(vidEl.duration) ||
            vidEl.duration <= 0
        )
            return;
        const realDuration = Math.round(vidEl.duration * 10) / 10;

        let changed = false;
        if (this.activeOverlayVideo) {
            if (
                this.activeOverlayVideo.duration !== realDuration &&
                (this.activeOverlayVideo.duration === 5 ||
                    !this.activeOverlayVideo.maxDuration ||
                    this.activeOverlayVideo.duration <= 0)
            ) {
                this.activeOverlayVideo.duration = realDuration;
                this.activeOverlayVideo.maxDuration = realDuration;
                changed = true;
            }
        }
        if (this.projectData?.scenes) {
            for (const scene of this.projectData.scenes) {
                if (scene.videos) {
                    for (const vid of scene.videos) {
                        if (vid.videoUrl === this.previewOverlayVideoUrl) {
                            if (
                                vid.duration !== realDuration &&
                                (vid.duration === 5 ||
                                    !vid.maxDuration ||
                                    vid.duration <= 0)
                            ) {
                                vid.duration = realDuration;
                                vid.maxDuration = realDuration;
                                changed = true;
                            }
                        }
                    }
                }
            }
        }

        // Seek ngay về đúng vị trí thời gian của overlay video
        if (this.activeOverlayVideo) {
            const expectedOverlayTime = Math.max(
                0,
                this.currentTimelineTime -
                    (Number(this.activeOverlayVideo.startTime) || 0) +
                    (Number(this.activeOverlayVideo.trimStart) || 0),
            );
            vidEl.currentTime = expectedOverlayTime;
            vidEl.muted = this.activeOverlayVideo.muted ?? true;
            if (this.isPlayingTimeline) {
                vidEl
                    .play()
                    .catch((e) =>
                        console.error(
                            'Error playing overlay video on metadata loaded:',
                            e,
                        ),
                    );
            } else {
                vidEl.pause();
            }
        }

        if (changed) {
            this.normalizeData();
            this.updateTimelineTotalWidth();
            this.cd.detectChanges();
        }
    }

    ngOnInit() {
        if (!this.data.uuid) {
            this.data.uuid = this.route.snapshot.paramMap.get('uuid');
        }
        if (!this.data.username) {
            this.data.username = this.route.snapshot.paramMap.get('name');
        }
        if (!this.data.uuid) {
            this.goBack();
            return;
        }

        this.loadFrameAssets();
        this.loadCustomFrames();
        this.loadSystemFonts();
        this.isSvgReady = false;

        // Nạp dữ liệu cấu trúc: ưu tiên data truyền vào, sau đó session, cuối cùng là đĩa (project-store)
        const bootProject = (parts: any | null) => {
            const storageKey = `${this.STORAGE_CLIPS_KEY}_${this.data.uuid}`;
            const readyKey = `ai_type_video_ready_data_${this.data.uuid}`;
            this.projectData =
                this.data?.projectData ||
                this.multiAccountService.getItem(readyKey) ||
                this.multiAccountService.getItem(storageKey) ||
                parts?.timeline ||
                null;

            const audioStorageKey = `ai_type_audio_merger_data_${this.data.uuid}`;
            const audioData =
                this.multiAccountService.getItem(audioStorageKey) ||
                parts?.meta ||
                null;
            this.allClips = audioData && audioData.clips ? audioData.clips : [];
            this.bootFromDiskData(parts);
            this.afterProjectDataLoaded();
        };

        if (this.data?.projectData) {
            bootProject(null);
        } else {
            this.projectStore
                .load(this.data?.username || null, this.data.uuid)
                .then((parts) => this.ngZone.run(() => bootProject(parts)))
                .catch(() => this.ngZone.run(() => bootProject(null)));
        }

        // Đảm bảo dự án có mặt trong registry (phục vụ các kiểm tra hasVideoProject)
        this.projectStore.ensureRegistered(
            this.data?.username || null,
            this.data.uuid,
        );

        // Lắng nghe sự kiện tải ảnh từ webview (Gemini/Labs)
        const electron = (window as any).electron;
        if (electron && electron.onWebviewDownloadComplete) {
            electron.onWebviewDownloadComplete((res: any) => {
                this.ngZone.run(() => {
                    if (this.activeDownloadScene && res && res.file) {
                        const localPath = res.file;
                        // Gắn URL hình ảnh
                        this.activeDownloadScene.imageUrl = localPath.startsWith(
                            'file://',
                        )
                            ? localPath
                            : `file://${localPath}`;

                        // Lưu lại và báo thành công
                        this.saveData();
                        this.toastr.success(
                            `Đã gán ảnh vừa tải ảnh vào Phân cảnh!`,
                            'Tải ảnh thành công!',
                        );

                        // Xóa scene đang được chọn để tránh gắn nhầm cho các lần tải sau
                        // và ngăn chặn lỗi hiển thị nhiều thông báo do event listener bị trùng lặp
                        this.activeDownloadScene = null;
                    }
                });
            });
        }

        setTimeout(() => {
            this.updateLines();
            this.isSvgReady = true;
            this.cd.detectChanges();
        }, 150);
    }

    /** Cờ báo dữ liệu đã boot xong (dùng cho afterProjectDataLoaded) */
    private bootedFromDisk: boolean = false;

    private bootFromDiskData(parts: any | null): void {
        this.bootedFromDisk = true;
        if (parts?.timeline && !this.multiAccountService.getItem(`ai_type_video_ready_data_${this.data.uuid}`)) {
            // Giữ tương thích: đổ vào session nếu session thiếu (sẽ được dọn khi lưu qua projectStore)
            this.multiAccountService.setItem(
                `ai_type_video_ready_data_${this.data.uuid}`,
                parts.timeline,
            );
        }
    }

    /** Toàn bộ khởi tạo phụ thuộc projectData được gom về đây, chạy sau khi dữ liệu đã nạp xong */
    private afterProjectDataLoaded(): void {
        // Backward compatibility: Convert old scenes to grouped videos format
        if (this.projectData && this.projectData.scenes) {
            this.projectData.scenes.forEach((scene: any) => {
                if (scene.videos) {
                    scene.videos.forEach((video: any) => {
                        video.isGeneratingImage = false;
                        video.isGeneratingVideo = false;
                        video.isExtractingAudio = false;
                        video.isAnalyzingScenes = false;
                        video.isSplittingScenes = false;
                    });
                }
                if (
                    !scene.videos &&
                    (scene.prompt || scene.imageUrl || scene.videoUrl)
                ) {
                    let defaultDuration = scene.forcedDuration || 5;
                    if (!scene.forcedDuration && scene.subtitles) {
                        let totalSecs = 0;
                        for (const sub of scene.subtitles) {
                            if (sub.duration) totalSecs += sub.duration;
                            else if (sub.text)
                                totalSecs += Math.max(1, sub.text.trim().split(/\s+/).length / 4);
                        }
                        if (totalSecs > 0) defaultDuration = Math.round(totalSecs);
                    }
                    scene.videos = [
                        {
                            id: 1,
                            prompt: scene.prompt || '',
                            imageUrl: scene.imageUrl || null,
                            videoUrl: scene.videoUrl || null,
                            duration: defaultDuration,
                        },
                    ];
                } else if (!scene.videos) {
                    scene.videos = [];
                }
            });
        }

        this.normalizeData();
        this.syncVideoDurationsWithDisk();
        this.autoScanAndLoadCompanionAssets();
        this.autoGenerateMissingVideoThumbnails();
        this.syncSubtitlesWithExtractedAudios();
        const allSubs = this.getAllProjectSubtitles();
        if (allSubs.length > 0) {
            const viCount = allSubs.filter((s: any) =>
                this.isLikelyVietnamese(s.text),
            ).length;
            this.currentSubtitleLang =
                viCount > allSubs.length / 2 ? 'vi' : 'original';
        }
        this.updateFilteredMediaItems();

        if (
            this.projectData &&
            this.projectData.scenes &&
            this.projectData.scenes.length > 0
        ) {
            const firstScene = this.projectData.scenes[0];
            if (firstScene.videos && firstScene.videos.length > 0) {
                const firstVideo = firstScene.videos[0];
                this.setActiveItem(firstVideo);
                this.currentTimelineTime = firstVideo.startTime || 0;
            } else {
                this.currentTimelineTime = 0;
            }
            this.updateTimelineSync(true);
            this.cd.detectChanges();
        }
    }

    ngOnDestroy() {
        this.stopAiSwarm(true);
        this.pauseTimeline();

        // Huỷ toàn bộ WaveSurfer
        this.destroyInspectorWaveSurfer();
        for (const key in this.wavesurfers) {
            try {
                this.wavesurfers[key]?.destroy();
            } catch (e) {}
        }
        this.wavesurfers = {};

        // Dừng tất cả phần tử HTML Video / Audio
        if (this.mainVideoPlayer?.nativeElement) {
            try {
                this.mainVideoPlayer.nativeElement.pause();
                this.mainVideoPlayer.nativeElement.src = '';
                this.mainVideoPlayer.nativeElement.load();
            } catch (e) {}
        }
        if (this.mainAudioPlayer?.nativeElement) {
            try {
                this.mainAudioPlayer.nativeElement.pause();
                this.mainAudioPlayer.nativeElement.src = '';
                this.mainAudioPlayer.nativeElement.load();
            } catch (e) {}
        }

        // Dừng bất kỳ thẻ audio/video nào khác nếu có trong dialog
        try {
            const allMedia = document.querySelectorAll('video, audio');
            allMedia.forEach((el: any) => {
                if (el.closest('mat-dialog-container')) {
                    el.pause();
                    el.src = '';
                }
            });
        } catch (e) {}

        // Hủy listeners toàn cục
        document.removeEventListener('mousemove', this.onScrubberMouseMove);
        document.removeEventListener('mouseup', this.onScrubberMouseUp);
        document.removeEventListener('mousemove', this.onTimelineMouseMove);
        document.removeEventListener('mouseup', this.onTimelineMouseUp);
    }

    alert(alert?: any) {
        const dialogRef = this._fuseConfirmationService.open({
            title: alert ? alert.title : 'Xác nhận',
            message: alert
                ? alert.message
                : 'Bạn có chắc chắn muốn thực hiện thao tác này?',
            icon: {
                show: true,
                name: alert?.icon || 'heroicons_outline:exclamation-triangle',
                color: alert?.color || 'warn',
            },
            actions: {
                confirm: {
                    show: true,
                    label: alert ? alert.confirm : 'Xác nhận',
                    color: alert?.color || 'warn',
                },
                cancel: { show: true, label: alert ? alert.cancel : 'Huỷ bỏ' },
            },
            dismissible: true,
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result === 'confirmed') {
                if (alert && alert.cb) alert.cb();
            } else {
                if (alert && alert.cc) alert.cc();
            }
        });
    }

    resetVideoDuration(e: MouseEvent, video: any) {
        e.preventDefault();
        e.stopPropagation();
        if (video && video.maxDuration !== undefined) {
            video.duration = video.maxDuration;
            this.saveData();
            this.cd.detectChanges();
        }
    }

    // =========================================================================
    // TƯƠNG TÁC KÉO THAY ĐỔI KÍCH THƯỚC & VỊ TRÍ (LAYER TRANSFORM & RESIZE)
    // =========================================================================
    getTransformableItem(): any {
        if (!this.activeItem || this.activeItem.disabled) return null;
        const type = this.getItemType(this.activeItem);
        if (type === 'video' || type === 'image' || type === 'text') {
            return this.activeItem;
        }
        return null;
    }

    getCurrentVisibleVideo(): any {
        if (
            this.activeItem &&
            !this.activeItem.disabled &&
            (this.activeItem.videoUrl ||
                this.getItemType(this.activeItem) === 'video')
        ) {
            return this.activeItem;
        }
        return this.activeVideo;
    }

    getCurrentVisibleImage(): any {
        if (
            this.activeItem &&
            !this.activeItem.disabled &&
            (this.activeItem.imageUrl ||
                this.getItemType(this.activeItem) === 'image')
        ) {
            return this.activeItem;
        }
        return this.activeImage;
    }

    getActiveItemRenderBounds(containerEl?: HTMLElement): any {
        const item = this.getTransformableItem();
        if (!item || !containerEl)
            return { left: '0px', top: '0px', width: '100%', height: '100%' };

        const contW = containerEl.clientWidth || 400;
        const contH = containerEl.clientHeight || 300;

        let aspect = 16 / 9;
        const vEl = this.mainVideoPlayer?.nativeElement;
        const oVEl = this.overlayVideoPlayer?.nativeElement;
        const iEl = this.mainImagePlayer?.nativeElement;
        const oIEl = this.overlayImagePlayer?.nativeElement;

        if (this.getItemType(item) === 'video') {
            if (
                oVEl &&
                oVEl.videoWidth > 0 &&
                oVEl.videoHeight > 0 &&
                this.activeOverlayVideo === item
            ) {
                aspect = oVEl.videoWidth / oVEl.videoHeight;
            } else if (vEl && vEl.videoWidth > 0 && vEl.videoHeight > 0) {
                aspect = vEl.videoWidth / vEl.videoHeight;
            } else if (item.width && item.height && item.height > 0) {
                aspect = Number(item.width) / Number(item.height);
            }
        } else if (this.getItemType(item) === 'image') {
            if (oIEl && oIEl.naturalWidth > 0 && oIEl.naturalHeight > 0) {
                aspect = oIEl.naturalWidth / oIEl.naturalHeight;
            } else if (iEl && iEl.naturalWidth > 0 && iEl.naturalHeight > 0) {
                aspect = iEl.naturalWidth / iEl.naturalHeight;
            } else if (item.width && item.height && item.height > 0) {
                aspect = Number(item.width) / Number(item.height);
            }
        } else if (item.width && item.height && item.height > 0) {
            aspect = Number(item.width) / Number(item.height);
        } else {
            aspect =
                this.getEffectiveAspectRatio() === '9:16' ? 9 / 16 : 16 / 9;
        }

        const contAspect = contW / contH;
        let renderW = contW;
        let renderH = contH;
        let offsetLeft = 0;
        let offsetTop = 0;

        if (aspect > contAspect) {
            // Letterbox (dải đen trên dưới)
            renderW = contW;
            renderH = contW / aspect;
            offsetLeft = 0;
            offsetTop = Math.round((contH - renderH) / 2);
        } else {
            // Pillarbox (dải đen hai bên)
            renderH = contH;
            renderW = contH * aspect;
            offsetLeft = Math.round((contW - renderW) / 2);
            offsetTop = 0;
        }

        const scale =
            item.scale !== undefined && item.scale !== null
                ? Number(item.scale)
                : 1;
        const x = item.x !== undefined && item.x !== null ? Number(item.x) : 0;
        const y = item.y !== undefined && item.y !== null ? Number(item.y) : 0;

        return {
            left: `${offsetLeft}px`,
            top: `${offsetTop}px`,
            width: `${Math.round(renderW)}px`,
            height: `${Math.round(renderH)}px`,
            transform: `translate(${x}px, ${y}px) scale(${scale})`,
            transformOrigin: 'center center',
        };
    }

    getTransformStyle(item: any): any {
        if (!item) return {};
        const scale =
            item.scale !== undefined && item.scale !== null
                ? Number(item.scale)
                : 1;
        const x = item.x !== undefined && item.x !== null ? Number(item.x) : 0;
        const y = item.y !== undefined && item.y !== null ? Number(item.y) : 0;
        const opacity =
            item.opacity !== undefined && item.opacity !== null
                ? Number(item.opacity)
                : 1;
        return {
            transform: `translate(${x}px, ${y}px) scale(${scale})`,
            transformOrigin: 'center center',
            opacity: opacity,
        };
    }

    onTransformHandleStart(
        e: MouseEvent,
        target: 'tl' | 'tr' | 'bl' | 'br' | 't' | 'b' | 'l' | 'r' | 'box',
        containerEl: HTMLElement,
    ): void {
        e.preventDefault();
        e.stopPropagation();

        const item = this.getTransformableItem();
        if (!item) return;

        this.isTransformDragging = true;
        this.transformDragTarget = target;
        this.transformStartMouse = { x: e.clientX, y: e.clientY };

        const curScale =
            item.scale !== undefined && item.scale !== null
                ? Number(item.scale)
                : 1;
        const curX =
            item.x !== undefined && item.x !== null ? Number(item.x) : 0;
        const curY =
            item.y !== undefined && item.y !== null ? Number(item.y) : 0;
        const curBottom =
            item.bottom !== undefined && item.bottom !== null
                ? Number(item.bottom)
                : this.currentSubtitleBottom;
        const curFontSize =
            item.fontSize !== undefined && item.fontSize !== null
                ? Number(item.fontSize)
                : this.currentSubtitleFontSize;

        this.transformContainerRect = containerEl
            ? containerEl.getBoundingClientRect()
            : null;
        const boxW = this.transformContainerRect
            ? this.transformContainerRect.width
            : 400;
        const boxH = this.transformContainerRect
            ? this.transformContainerRect.height
            : 300;

        this.transformStartBounds = {
            x: curX,
            y: curY,
            width: boxW,
            height: boxH,
            scale: curScale,
            textBottom: curBottom,
            fontSize: curFontSize,
        };
    }

    onTransformDragMove(e: MouseEvent): void {
        if (!this.isTransformDragging || !this.transformDragTarget) return;

        const item = this.getTransformableItem();
        if (!item) return;

        const dx = e.clientX - this.transformStartMouse.x;
        const dy = e.clientY - this.transformStartMouse.y;
        const itemType = this.getItemType(item);

        if (this.transformDragTarget === 'box') {
            // Nắm giữa hộp để di chuyển vị trí tự do (Pan / Move 2D: trái/phải/lên/xuống)
            item.x = Math.round(this.transformStartBounds.x + dx);
            item.y = Math.round(this.transformStartBounds.y + dy);
        } else {
            // Kéo các điểm neo (Resize / Scale)
            const contW = this.transformStartBounds.width || 400;
            const contH = this.transformStartBounds.height || 300;

            let deltaFactor = 0;
            if (this.transformDragTarget === 'br') {
                deltaFactor = dx / contW + dy / contH;
            } else if (this.transformDragTarget === 'tl') {
                deltaFactor = -dx / contW - dy / contH;
            } else if (this.transformDragTarget === 'tr') {
                deltaFactor = dx / contW - dy / contH;
            } else if (this.transformDragTarget === 'bl') {
                deltaFactor = -dx / contW + dy / contH;
            } else if (
                this.transformDragTarget === 'r' ||
                this.transformDragTarget === 'b'
            ) {
                deltaFactor =
                    (this.transformDragTarget === 'r'
                        ? dx / contW
                        : dy / contH) * 2;
            } else if (
                this.transformDragTarget === 'l' ||
                this.transformDragTarget === 't'
            ) {
                deltaFactor =
                    (this.transformDragTarget === 'l'
                        ? -dx / contW
                        : -dy / contH) * 2;
            }

            if (itemType === 'text') {
                // Thay đổi cỡ chữ cho text / phụ đề
                const newSize = Math.max(
                    12,
                    Math.min(
                        72,
                        Math.round(
                            this.transformStartBounds.fontSize *
                                (1 + deltaFactor),
                        ),
                    ),
                );
                item.fontSize = newSize;
                this.setSubtitleFontSize(newSize, false);
            } else {
                // Thay đổi tỷ lệ phóng to thu nhỏ (Scale)
                const newScale = Math.max(
                    0.1,
                    Math.min(
                        4.0,
                        Number(
                            (
                                this.transformStartBounds.scale *
                                (1 + deltaFactor)
                            ).toFixed(2),
                        ),
                    ),
                );
                item.scale = newScale;
            }
        }

        this.markDirty();
        this.cd.detectChanges();
    }

    onTransformDragEnd(): void {
        if (!this.isTransformDragging) return;
        this.isTransformDragging = false;
        this.transformDragTarget = null;
        this.saveData();
        this.cd.detectChanges();
    }

    resetItemTransform(item: any, e?: MouseEvent): void {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        if (!item) return;
        item.scale = 1;
        item.x = 0;
        item.y = 0;
        if (this.getItemType(item) === 'text') {
            item.bottom = 20;
            item.fontSize = 24;
            this.setSubtitleBottom(20, true);
            this.setSubtitleFontSize(24, true);
        }
        this.saveData();
        this.markDirty();
        this.cd.detectChanges();
        this.toastr.info('Đã đặt lại kích thước và vị trí mặc định.');
    }
}

@Component({
    selector: 'app-magic-kling-prompt-dialog',
    imports: [
        MatDialogModule,
        MatFormFieldModule,
        MatInputModule,
        MatButtonModule,
        FormsModule,
        MatIconModule,
        MatTooltipModule,
    ],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
        <div class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]">
            <!-- Header -->
            <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0">
                        <mat-icon class="icon-size-5 text-primary-600 dark:text-primary-400" [svgIcon]="'feather:scissors'"></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2 class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate">
                            Tách cảnh và chỉnh sửa
                        </h2>
                    </div>
                </div>
                <button mat-icon-button (click)="dialogRef.close()" type="button" matTooltip="Đóng">
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div class="flex-1 overflow-y-auto p-6 flex flex-col gap-4 min-h-0">
                <mat-form-field
                    class="w-full custom-textarea fuse-mat-dense fuse-mat-emphasized-affix"
                    [subscriptSizing]="'dynamic'"
                >
                    <textarea
                        class="px-2"
                        [(ngModel)]="prompt"
                        rows="4"
                        [placeholder]="'Nhập prompt yêu cầu chỉnh sửa cho đoạn video này (VD: cinematic lighting, snow...)'"
                        type="text"
                        required
                        matInput
                        cdkTextareaAutosize
                    ></textarea>
                </mat-form-field>

                <div class="flex flex-col gap-3">
                    <div class="flex items-center justify-between">
                        <span class="text-[14px] font-semibold text-gray-700 dark:text-gray-200"
                            >File đính kèm (Ảnh / Video tham khảo)</span
                        >
                        <button
                            type="button"
                            mat-icon-button
                            color="primary"
                            matTooltip="Tải lên"
                            (click)="fileInput.click()"
                        >
                            <mat-icon
                                [svgIcon]="'heroicons_outline:paper-clip'"
                            ></mat-icon>
                        </button>
                        <input
                            type="file"
                            #fileInput
                            class="hidden"
                            accept="image/*,video/*"
                            (change)="onFileSelected($event)"
                        />
                    </div>

                    @if (attachedFileUrl) {
                        <div
                            class="relative flex items-center justify-center w-full h-48 border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden bg-gray-50 dark:bg-gray-900 group transition-all"
                        >
                            @if (isImage) {
                                <img
                                    [src]="attachedFileUrl"
                                    class="h-full w-full object-contain"
                                />
                            }
                            @if (!isImage) {
                                <video
                                    [src]="attachedFileUrl"
                                    class="h-full w-full object-contain"
                                    controls
                                ></video>
                            }
                            <div
                                class="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none"
                            >
                                <button
                                    type="button"
                                    mat-mini-fab
                                    color="warn"
                                    class="pointer-events-auto shadow-lg"
                                    (click)="removeAttachment()"
                                    matTooltip="Xóa file này"
                                >
                                    <mat-icon>delete</mat-icon>
                                </button>
                            </div>
                        </div>
                    }
                </div>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                <button type="button" mat-button (click)="dialogRef.close()">Hủy</button>
                <button type="button" mat-flat-button [color]="'primary'" (click)="submit()">
                    <mat-icon class="icon-size-4 !text-white" [svgIcon]="'feather:check'"></mat-icon>
                    <span class="ml-2">Xác nhận</span>
                </button>
            </div>
        </div>
    `,
})
export class MagicKlingPromptDialogComponent {
    prompt: string = '';
    attachedFileUrl: any = null;
    attachedFilePath: string | null = null;
    isImage: boolean = true;

    constructor(
        public dialogRef: MatDialogRef<MagicKlingPromptDialogComponent>,
        @Inject(MAT_DIALOG_DATA)
        public data: { prompt: string; attachmentUrl?: string },
        private sanitizer: DomSanitizer,
        private toastr: ToastrService,
    ) {
        this.prompt = data.prompt || '';
        if (data.attachmentUrl) {
            this.attachedFilePath = data.attachmentUrl;
            this.isImage =
                !!data.attachmentUrl.match(/\.(jpg|jpeg|png|gif|webp)$/i) ||
                !data.attachmentUrl.match(/\.(mp4|webm|avi|mov)$/i);
            this.attachedFileUrl = this.sanitizer.bypassSecurityTrustUrl(
                data.attachmentUrl,
            );
        }
    }

    async onFileSelected(event: any) {
        const file = event.target.files[0];
        if (!file) return;

        const electronApi = (window as any).electron;
        if (electronApi && electronApi.getPathForFile) {
            const originalPath = electronApi.getPathForFile(file);
            if (originalPath) {
                try {
                    const localFilePath = await electronApi.selectLocalFile(
                        originalPath,
                        'tts/admin/attachments',
                    );
                    const finalPath = localFilePath.startsWith('file://')
                        ? localFilePath
                        : `file://${localFilePath.replace(/\\/g, '/')}`;
                    this.attachedFilePath = finalPath;
                    this.isImage = !!(
                        file.type.startsWith('image/') ||
                        file.name.match(/\.(jpg|jpeg|png|gif|webp)$/i)
                    );
                    this.attachedFileUrl =
                        this.sanitizer.bypassSecurityTrustUrl(finalPath);
                } catch (e: any) {
                    this.toastr.error('Lỗi khi đính kèm file: ' + e.message);
                }
            }
        } else {
            const url = URL.createObjectURL(file);
            this.attachedFilePath = url;
            this.isImage = file.type.startsWith('image/');
            this.attachedFileUrl = this.sanitizer.bypassSecurityTrustUrl(url);
        }
        event.target.value = '';
    }

    removeAttachment() {
        this.attachedFilePath = null;
        this.attachedFileUrl = null;
    }

    submit() {
        this.dialogRef.close({
            prompt: this.prompt,
            attachmentUrl: this.attachedFilePath,
        });
    }
}

@Component({
    selector: 'app-split-video-scenes-prompt-dialog',
    imports: [
        CommonModule,
        MatDialogModule,
        MatButtonModule,
        FormsModule,
        MatIconModule,
        MatTooltipModule,
    ],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
        <div
            class="flex flex-col bg-card rounded-xl overflow-hidden w-full max-h-[90vh]"
        >
            <!-- Header -->
            <div
                class="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0"
            >
                <div class="flex items-center gap-3 min-w-0">
                    <div
                        class="w-9 h-9 rounded-lg bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center shrink-0"
                    >
                        <mat-icon
                            class="icon-size-5 text-primary-600 dark:text-primary-400"
                            [svgIcon]="'feather:scissors'"
                        ></mat-icon>
                    </div>
                    <div class="min-w-0">
                        <h2
                            class="text-[18px] font-bold text-gray-900 dark:text-gray-100 m-0 leading-tight truncate"
                        >
                            Tách cảnh và chỉnh sửa
                        </h2>
                        <div
                            class="text-[13px] text-gray-500 dark:text-gray-400 truncate mt-0.5"
                        >
                            Động cơ: Gemini AI · {{ activeLabel }}
                        </div>
                    </div>
                </div>
                <button
                    type="button"
                    mat-icon-button
                    (click)="dialogRef.close()"
                    matTooltip="Đóng"
                >
                    <mat-icon [svgIcon]="'feather:x'"></mat-icon>
                </button>
            </div>

            <!-- Body -->
            <div
                class="flex-1 overflow-y-auto p-6 flex flex-col gap-4 min-h-0"
            >
                @if ((data.clipCount || 1) > 1) {
                    <div class="flex flex-col gap-1.5">
                        <span
                            class="text-[14px] font-semibold text-gray-700 dark:text-gray-200"
                        >
                            Phạm vi xử lý
                        </span>
                        <div
                            class="grid grid-cols-2 gap-1 p-1 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700"
                        >
                            <button
                                type="button"
                                (click)="scope = 'group'"
                                class="py-2 px-2 rounded-md text-[13px] text-center transition-colors cursor-pointer select-none border truncate"
                                [ngClass]="
                                    scope === 'group'
                                        ? 'bg-white dark:bg-gray-700 text-emerald-700 dark:text-emerald-300 border-emerald-400 dark:border-emerald-500 font-semibold'
                                        : 'bg-transparent border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 font-medium'
                                "
                            >
                                {{
                                    data.multiSelected
                                        ? data.clipCount + ' video đã chọn'
                                        : 'Toàn bộ ' +
                                          (data.trackLabel || 'Track 1') +
                                          ' (' +
                                          data.clipCount +
                                          ' video)'
                                }}
                            </button>
                            <button
                                type="button"
                                (click)="scope = 'single'"
                                class="py-2 px-2 rounded-md text-[13px] text-center transition-colors cursor-pointer select-none border truncate"
                                [ngClass]="
                                    scope === 'single'
                                        ? 'bg-white dark:bg-gray-700 text-emerald-700 dark:text-emerald-300 border-emerald-400 dark:border-emerald-500 font-semibold'
                                        : 'bg-transparent border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 font-medium'
                                "
                            >
                                Chỉ video đang bấm
                            </button>
                        </div>
                    </div>
                }

                <div class="flex flex-col gap-1.5">
                    <span
                        class="text-[14px] font-semibold text-gray-700 dark:text-gray-200"
                    >
                        Prompt tách cảnh & sắp xếp
                    </span>
                    <textarea
                        [(ngModel)]="prompt"
                        rows="4"
                        placeholder="VD: Bỏ đoạn mở đầu nói chuyện, tách các cảnh hành động 4-6s, đưa cảnh cao trào nhất lên đầu làm hook rồi trộn và sắp xếp theo nhịp tăng dần... (để trống nếu muốn tách tự động theo chuyển cảnh gốc)"
                        class="w-full px-3.5 py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-[14px] leading-relaxed text-gray-800 dark:text-gray-100 placeholder:text-gray-400 focus:outline-none focus:border-emerald-500 resize-y"
                    ></textarea>
                </div>
            </div>

            <!-- Footer -->
            <div
                class="flex items-center justify-between gap-3 px-6 py-5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0"
            >
                <div
                    class="text-[13px] text-gray-500 dark:text-gray-400 truncate"
                >
                    {{ activeLabel }} · {{ prompt.trim() ? 'Theo prompt · Tự sắp xếp' : 'Chuyển cảnh tự nhiên' }}
                </div>

                <div class="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        mat-button
                        (click)="dialogRef.close()"
                    >
                        Hủy
                    </button>
                    <button
                        type="button"
                        mat-flat-button
                        [color]="'primary'"
                        (click)="submit()"
                    >
                        <mat-icon
                            class="icon-size-4 !text-white"
                            [svgIcon]="'feather:scissors'"
                        ></mat-icon>
                        <span class="ml-2">Phân tích & tách cảnh</span>
                    </button>
                </div>
            </div>
        </div>
    `,
})
export class SplitVideoScenesPromptDialogComponent {
    prompt: string = '';
    scope: 'group' | 'single' = 'group';

    get activeLabel(): string {
        if ((this.data.clipCount || 1) > 1 && this.scope === 'group') {
            return `${this.data.clipCount} video (${this.data.duration.toFixed(1)}s)`;
        }
        const singleDur = this.data.singleDuration ?? this.data.duration;
        return `Clip ${singleDur.toFixed(1)}s`;
    }

    constructor(
        public dialogRef: MatDialogRef<SplitVideoScenesPromptDialogComponent>,
        @Inject(MAT_DIALOG_DATA)
        public data: {
            duration: number;
            singleDuration?: number;
            clipCount?: number;
            trackLabel?: string;
            multiSelected?: boolean;
            prompt?: string;
        },
    ) {
        this.prompt = data?.prompt || '';
        this.scope = (data?.clipCount || 1) > 1 ? 'group' : 'single';
    }

    submit() {
        this.dialogRef.close({
            prompt: this.prompt.trim(),
            scope: this.scope,
        });
    }
}

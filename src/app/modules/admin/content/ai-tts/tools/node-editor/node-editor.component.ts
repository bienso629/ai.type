import { TranslocoModule } from '@jsverse/transloco';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import {
    Component,
    OnInit,
    ViewChild,
    ElementRef,
    HostListener,
    AfterViewChecked,
    ChangeDetectorRef,
    NgZone,
    OnDestroy,
    ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { ProjectStoreService } from 'app/_services/project-store.service';
import { TextFieldModule } from '@angular/cdk/text-field';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { AddSceneComponent } from '../add-scene.component';
import { DirectorModeComponent } from '../director-mode.component';
import { CharacterDialogComponent } from '../character-dialog.component';
import { AudioGenerationComponent } from '../audio-generation.component';
import { MagicPromptDialogComponent } from './magic-prompt-dialog.component';
import { DomSanitizer, SafeUrl, SafeResourceUrl } from '@angular/platform-browser';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { GenaiService } from 'app/genai.service';
import {
    FlowCharacterRegistrationInput,
    FlowReferenceImageInput,
    GoogleFlowWebToolsService,
} from 'app/_services/google-flow-webtools.service';
import { ToastrService } from 'ngx-toastr';
import { FuseConfirmationService } from '@fuse/services/confirmation';
import { MODEL_HINTS } from './model-hints.constant';
import { UserClientService } from 'app/_services/user';
import { Subject, takeUntil } from 'rxjs';
import {
    hasNativeElectronRuntime,
    loadRemoteBridgeConfig,
} from 'app/core/services/remote-bridge.client';

interface NodeItem {
    id: string;
    type: 'image' | 'video' | 'tts' | 'composition' | 'storyboard';
    title: string;
    subtitle: string;
    x: number;
    y: number;
    inputs: string[];
    outputs: string[];
    data: any;
    baseX?: number;
    baseY?: number;
}

interface NodeConnection {
    id: string;
    fromNode: string;
    fromPort: string;
    toNode: string;
    toPort: string;
    path?: string;
    color?: string;
}

import { getSettings, isGoogleFlowEnabled, UserSettingsService } from 'app/_services/user-settings.service';
import { isRemoteBridgeEnabled, resolveRemoteMediaUrl } from 'app/core/services/remote-bridge.client';

@Component({
    selector: 'app-node-editor',
    providers: [UserClientService],
    imports: [
        MatTooltipModule,
        TranslocoModule,
        CommonModule,
        MatIconModule,
        RouterModule,
        TextFieldModule,
        FormsModule,
        MatButtonModule,
        MatDialogModule,
        MatMenuModule,
        MatAutocompleteModule,
    ],
    templateUrl: './node-editor.component.html',
    styleUrls: ['./node-editor.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    host: {
        class: '!absolute inset-0 flex flex-col w-full h-full min-h-0 overflow-hidden',
    },
})
export class NodeEditorComponent
    implements OnInit, AfterViewChecked, OnDestroy
{
    isAiAgentEnabled: boolean = false;
    @ViewChild('workspace', { static: true }) workspace!: ElementRef;
    @ViewChild('contextMenuTrigger') contextMenuTrigger!: MatMenuTrigger;
    @ViewChild('avatarFileInput')
    avatarFileInput!: ElementRef<HTMLInputElement>;
    targetAvatarChar: any = null;

    nodes: NodeItem[] = [];
    connections: NodeConnection[] = [];

    scale = 1;
    isPanning = false;
    selectedNode: NodeItem | null = null;
    startX = 0;
    startY = 0;
    startScrollLeft = 0;
    startScrollTop = 0;

    draggedNode: NodeItem | null = null;
    nodeStartX = 0;
    nodeStartY = 0;

    draggedConnection: {
        fromNode: string;
        fromPort: string;
        toX: number;
        toY: number;
        path?: string;
        color?: string;
    } | null = null;
    hoveredNode: NodeItem | null = null;
    hoveredInput: { node: NodeItem; port: string } | null = null;

    activeDurationNode: NodeItem | null = null;
    isExportingCapCut: boolean = false;
    private activeDurationMenuTrigger: MatMenuTrigger | null = null;
    sceneDurationInput: number = 5;
    private sceneDurationDirty: boolean = false;
    readonly sceneDurationPresets: number[] = [3, 5, 8, 10, 15];
    readonly flowFemaleVoices: { name: string; desc: string }[] = [
        { name: 'Achernar', desc: 'Soft, high pitch' },
        { name: 'Aoede', desc: 'Breezy, mid pitch' },
        { name: 'Autonoe', desc: 'Bright, mid pitch' },
        { name: 'Callirrhoe', desc: 'Easy-going, mid pitch' },
        { name: 'Despina', desc: 'Smooth, mid pitch' },
        { name: 'Erinome', desc: 'Clear' },
        { name: 'Gacrux', desc: 'Mature' },
        { name: 'Kore', desc: 'Firm' },
        { name: 'Laomedeia', desc: 'Upbeat' },
        { name: 'Leda', desc: 'Youthful' },
        { name: 'Pulcherrima', desc: 'Forward' },
        { name: 'Sulafat', desc: 'Warm' },
        { name: 'Vindemiatrix', desc: 'Gentle' },
        { name: 'Zephyr', desc: 'Bright' },
    ];
    readonly flowMaleVoices: { name: string; desc: string }[] = [
        { name: 'Achird', desc: 'Friendly, mid pitch' },
        { name: 'Algenib', desc: 'Gravelly, low pitch' },
        { name: 'Algieba', desc: 'Easy-going, mid-low' },
        { name: 'Alnilam', desc: 'Firm, mid-low pitch' },
        { name: 'Charon', desc: 'Informative, lower pitch' },
        { name: 'Enceladus', desc: 'Breathy, lower pitch' },
        { name: 'Fenrir', desc: 'Excitable' },
        { name: 'Iapetus', desc: 'Clear' },
        { name: 'Orus', desc: 'Firm' },
        { name: 'Puck', desc: 'Upbeat' },
        { name: 'Rasalgethi', desc: 'Informative' },
        { name: 'Sadachbia', desc: 'Lively' },
        { name: 'Sadaltager', desc: 'Knowledgeable' },
        { name: 'Schedar', desc: 'Even' },
        { name: 'Umbriel', desc: 'Easy-going' },
        { name: 'Zubenelgenubi', desc: 'Casual' },
    ];

    private mouseMoveListener: any;
    private mouseUpListener: any;

    contextMenuVisible = false;
    contextMenuPosition = { x: 0, y: 0 };
    contextMenuCanvasPosition = { x: 0, y: 0 };

    uuid: string | null = null;

    name: string | null = null;
    projectData: any = null;

    activeCharacters: any[] = [];

    expandedCharIndex: number | null = null;

    canvasWidth = 2000;
    canvasHeight = 1000;

    nodeHeights: { [id: string]: number } = {};

    availableModels: string[] = ['3.1 Pro'];
    readonly GOOGLE_FLOW_MODEL = 'Google Flow';
    imageModels: string[] = [];
    videoModels: string[] = [];
    filteredModels: string[] = [];
    filteredModelGroups: { name: string; models: string[] }[] = [];
    selectedModel: string = '3.1 Pro';
    selectedVideoModel: string = '';
    private destroy$ = new Subject<void>();
    private _lastMitomEnabled: boolean | null = null;
    globalActiveModality: 'IMAGE' | 'VIDEO' = 'IMAGE';
    isModelInputFocused: boolean = false;
    modelSearchValue: string = '';
    modelInputValue: string = '';

    globalPromptText: string = '';
    promptInputHeight: number = (() => {
        try {
            const saved = Number(localStorage.getItem('ai_type_node_prompt_height_v2'));
            return Number.isFinite(saved) && saved >= 60 && saved <= 540 ? saved : 120;
        } catch (_) {
            return 120;
        }
    })();
    private promptResizeMoveListener: ((e: PointerEvent) => void) | null = null;
    private promptResizeUpListener: (() => void) | null = null;
    editingType: 'scene' | 'character' | 'master' | 'none' = 'none';
    editingCharacter: any = null;
    isBatchGeneratingCharacters: boolean = false;
    batchCharacterProgress: { done: number; total: number } = {
        done: 0,
        total: 0,
    };
    isGeneratingPrompt: boolean = false;

    get missingCharacterAvatarCount(): number {
        const chars = this.projectData?.characters;
        if (!Array.isArray(chars)) return 0;
        return chars.filter((c: any) => c && !c.avatarUrl).length;
    }
    private activePromptJobs: number = 0;

    private beginPromptJob(): void {
        this.activePromptJobs++;
        this.isGeneratingPrompt = true;
    }

    private endPromptJob(): void {
        this.activePromptJobs = Math.max(0, this.activePromptJobs - 1);
        this.isGeneratingPrompt = this.activePromptJobs > 0;
    }

    playingAudioNodeId: string | null = null;
    private currentAudioInstance: HTMLAudioElement | null = null;

    constructor(
        private route: ActivatedRoute,
        private router: Router,
        private multiAccountService: MultiAccountService,
        private projectStore: ProjectStoreService,
        private dialog: MatDialog,
        private cdr: ChangeDetectorRef,
        private genaiService: GenaiService,
        private googleFlowService: GoogleFlowWebToolsService,
        private userSettingsService: UserSettingsService,
        private ngZone: NgZone,
        private _fuseConfirmationService: FuseConfirmationService,
        private sanitizer: DomSanitizer,
        private toastr: ToastrService,
        private _userClientService: UserClientService,
    ) {}

    get isElectronEnv(): boolean {
        return !!(window as any).electron?.invoke;
    }

    get isMitomAiEnabled(): boolean {
        return this.genaiService.isUModelverseEnabled();
    }

    isGoogleFlowModel(model?: string): boolean {
        return String(model || '').trim().toLowerCase() === 'google flow';
    }

    private resolveFlowImageAspectRatio(
        raw?: string,
    ): '9:16' | '16:9' | '1:1' | '4:3' | '3:4' {
        const r = String(raw || '').trim();
        if (r === '9:16' || r === '16:9' || r === '1:1' || r === '4:3' || r === '3:4') {
            return r;
        }
        return '16:9';
    }

    private resolveFlowVideoAspectRatio(raw?: string): '9:16' | '16:9' {
        const r = String(raw || '').trim();
        if (r === '9:16' || r === '3:4') return '9:16';
        return '16:9';
    }

    private getFlowProjectMeta(): { projectKey: string; projectName: string } {
        const rawTitle = String(
            this.projectData?.title ||
                this.projectData?.name ||
                this.name ||
                'AI.Type Video',
        ).trim();
        const projectName = rawTitle || 'AI.Type Video';
        const keyBase = String(
            this.uuid || this.projectData?.uuid || projectName,
        ).trim();
        return {
            projectKey: `ai_video:${keyBase}`,
            projectName,
        };
    }

    private async readFlowVideoBase64(
        localPath?: string,
        fallbackUrl?: string,
    ): Promise<string> {
        const electron = (window as any).electron;
        if (localPath && electron?.invoke) {
            const readRes = await electron.invoke('read-file-base64', {
                filePath: localPath,
            });
            if (typeof readRes === 'string' && readRes.trim()) {
                return readRes.trim();
            }
            if (readRes?.base64) return String(readRes.base64).trim();
            if (readRes?.data) return String(readRes.data).trim();
        }
        if (fallbackUrl && /^https?:\/\//i.test(fallbackUrl)) {
            return await this.genaiService.downloadVideoAsBase64(fallbackUrl);
        }
        return '';
    }

    private extractCleanBase64(raw?: string): string {
        const s = String(raw || '').trim();
        if (!s) return '';
        const comma = s.indexOf(',');
        return s.startsWith('data:') && comma >= 0 ? s.slice(comma + 1) : s;
    }

    openVideoEditorDialog() {
        const username = this.projectData?.username || 'anonymous';
        const uuid = this.uuid || '';
        if (uuid) {
            this.router.navigate(['/voice2video', username, uuid], {
                queryParams: { action: 'edit-script' },
            });
        } else {
            this.toastr.warning('Lỗi không xác định được dự án.');
        }
    }

    @HostListener('window:keydown', ['$event'])
    onKeyDown(event: KeyboardEvent) {
        if (
            (event.ctrlKey || event.metaKey) &&
            event.key.toLowerCase() === 's'
        ) {
            event.preventDefault();

            // Cập nhật lại prompt cuối cùng trước khi lưu nếu user đang gõ
            this.saveEditorState(); // Cập nhật vị trí các khối

            // Tiến hành lưu
            this.saveProject(true);
            this.toastr.success('Đã lưu dữ liệu!');
        }
    }

    ngAfterViewChecked() {
        let changed = false;
        const newHeights: { [id: string]: number } = {};
        for (const node of this.nodes) {
            const el = document.getElementById(node.id);
            if (el) {
                const h = el.offsetHeight;
                if (this.nodeHeights[node.id] !== h) {
                    newHeights[node.id] = h;
                    changed = true;
                }
            }
        }
        if (changed) {
            setTimeout(() => {
                this.nodeHeights = { ...this.nodeHeights, ...newHeights };
                this.updateConnectionPaths();
                this.cdr.detectChanges();
            }, 0);
        }
    }

    /**
     * Xác định URL proxy TTS theo server mà tài khoản đang dùng (nguyên tắc:
     * tài khoản dùng server nào thì gọi server đó). Fallback cuối cùng 'vn.s3'
     * (domain công khai) thay cho hard-code apiv1 cũ.
     */
    private resolveTtsProxyUrl(): string {
        const apiMap = this._userClientService.config?.settings?.api || {};
        const sessionUser: any = this.multiAccountService.getItem('user') || this._userClientService.user;
        const candidate =
            (sessionUser?.server && apiMap[sessionUser.server])
                ? sessionUser.server
                : ((this._userClientService.user?.server && apiMap[this._userClientService.user.server])
                    ? this._userClientService.user.server
                    : 'vn.s3');
        return `${apiMap[candidate] || apiMap['vn.s3'] || 'https://apiv3.type.vn/v1'}/tts/generate`;
    }

    ngOnInit(): void {
        this.multiAccountService.activeAccount$.subscribe(
            async (sessionData) => {
                let isAiAgentActive = false;
                // [Refactor 2026-11-11] enableAiAgent doc tu settings tren server
                const srvSettings = getSettings();
                if (srvSettings && srvSettings.enableAiAgent !== undefined) {
                    isAiAgentActive =
                        srvSettings.enableAiAgent === true;
                }

                if (
                    (window as any).electronAPI &&
                    (window as any).electronAPI.getPluginsStatus
                ) {
                    try {
                        const list = await (
                            window as any
                        ).electronAPI.getPluginsStatus();
                        const aiAgent = list?.find(
                            (p: any) => p.id === 'ai_agent',
                        );
                        if (aiAgent && aiAgent.enabled !== null && aiAgent.enabled !== undefined) {
                            isAiAgentActive = aiAgent.enabled === true;
                        } else if (aiAgent && aiAgent.enabled === null && srvSettings && srvSettings.enableAiAgent !== undefined) {
                            // Máy chưa có config: dùng trạng thái server
                            isAiAgentActive = srvSettings.enableAiAgent === true;
                        }
                    } catch (e) {}
                }

                this.isAiAgentEnabled = isAiAgentActive;
                this.loadModels();
                this.cdr.detectChanges();
            },
        );

        this.mouseMoveListener = this.onMouseMoveOutside.bind(this);
        this.mouseUpListener = this.onMouseUpOutside.bind(this);
        this.ngZone.runOutsideAngular(() => {
            window.addEventListener('mousemove', this.mouseMoveListener, {
                passive: true,
            });
            window.addEventListener('mouseup', this.mouseUpListener);
        });

        this.uuid = this.route.snapshot.paramMap.get('uuid');
        this.name = this.route.snapshot.paramMap.get('name');
        if (!this.uuid) {
            this.router.navigate(['../'], { relativeTo: this.route });
            return;
        }

        // Ưu tiên session, fallback đĩa qua project-store
        const storageKey = `ai_type_video_ready_data_${this.uuid}`;
        this.projectData = this.multiAccountService.getItem(storageKey) || null;
        if (!this.projectData) {
            this.projectStore
                .load(this.name || null, this.uuid)
                .then((parts) => {
                    if (parts?.timeline && !this.projectData) {
                        this.projectData = parts.timeline;
                        if (
                            (!Array.isArray(this.projectData.styleReferences) ||
                                this.projectData.styleReferences.length === 0) &&
                            Array.isArray(parts?.meta?.styleReferences) &&
                            parts.meta.styleReferences.length > 0
                        ) {
                            this.projectData.styleReferences = parts.meta.styleReferences;
                        }
                        this.buildGraphFromData(this.projectData);
                    }
                })
                .catch(() => {});
        }

        if (
            this.projectData &&
            this.projectData.scenes &&
            this.projectData.scenes.length > 0
        ) {
            this.buildGraphFromData(this.projectData);
        } else {
            this.buildFakeGraph();
        }

        this.loadModels();

        this.userSettingsService.settings$
            .pipe(takeUntil(this.destroy$))
            .subscribe(() => {
                const mitomOn = this.isMitomAiEnabled;
                if (this._lastMitomEnabled === null) {
                    this._lastMitomEnabled = mitomOn;
                    if (this.isElectronEnv && !mitomOn) {
                        if (this.selectedModel !== 'Local ComfyUI') {
                            this.selectedModel = this.GOOGLE_FLOW_MODEL;
                        }
                        this.selectedVideoModel = this.GOOGLE_FLOW_MODEL;
                        this.cdr.detectChanges();
                    }
                    return;
                }
                if (mitomOn !== this._lastMitomEnabled) {
                    this._lastMitomEnabled = mitomOn;
                    if (this.isElectronEnv && !mitomOn) {
                        if (this.selectedModel !== 'Local ComfyUI') {
                            this.selectedModel = this.GOOGLE_FLOW_MODEL;
                        }
                        this.selectedVideoModel = this.GOOGLE_FLOW_MODEL;
                        this.filterModels(this.modelSearchValue || '');
                        this.cdr.detectChanges();
                    } else {
                        this.loadModels();
                    }
                }
            });
    }

    ngOnDestroy(): void {
        this.destroy$.next();
        this.destroy$.complete();
        if (this.currentAudioInstance) {
            this.currentAudioInstance.pause();
            this.currentAudioInstance = null;
        }
        this.playingAudioNodeId = null;

        if (this.mouseMoveListener)
            window.removeEventListener('mousemove', this.mouseMoveListener);
        this.cleanupPromptResizeListeners();
        if (this.mouseUpListener)
            window.removeEventListener('mouseup', this.mouseUpListener);
    }

    get modelHint(): string {
        const activeModel =
            this.globalActiveModality === 'VIDEO'
                ? this.selectedVideoModel || this.selectedModel
                : this.selectedModel;
        if (!activeModel) return '';
        const m = activeModel.toLowerCase();

        if (m === 'google flow') {
            return this.globalActiveModality === 'VIDEO'
                ? 'Google Flow (Web Tools): mặc định khi chưa bật AI Proxy — tự tạo/mở dự án theo tên video, dùng Start Frame hoặc tối đa 3 ảnh nhân vật để dựng video.'
                : 'Google Flow (Web Tools): mặc định khi chưa bật AI Proxy — tự tạo/mở dự án theo tên video, hỗ trợ tạo hình nhân vật & ảnh phân cảnh kèm tối đa 6 ảnh tham chiếu.';
        }

        let info = MODEL_HINTS[activeModel];
        if (!info) {
            for (const key of Object.keys(MODEL_HINTS)) {
                if (
                    m.includes(key.toLowerCase()) ||
                    key.toLowerCase().includes(m)
                ) {
                    info = MODEL_HINTS[key];
                    break;
                }
            }
        }

        let defaultHint =
            'Gõ nội dung, kịch bản hoặc ý tưởng bạn muốn AI thực hiện...';
        if (
            m.includes('image') ||
            m.includes('dall-e') ||
            m.includes('midjourney') ||
            m.includes('flux') ||
            m.includes('seedream')
        ) {
            defaultHint =
                'Mô tả chi tiết bằng tiếng Anh (ánh sáng, phong cách, camera...).';
        } else if (
            m.includes('video') ||
            m.includes('magi-2') ||
            m.includes('magi2') ||
            m.includes('seedance') ||
            m.includes('sora') ||
            m.includes('runway') ||
            m.includes('kling') ||
            m.includes('hailuo') ||
            m.includes('wan') ||
            m.includes('vidu') ||
            m.includes('veo') ||
            m.includes('luma') ||
            m.includes('pixverse')
        ) {
            defaultHint =
                'Tả rõ hành động, sự kiện và góc máy (pan, zoom, tilt) để video mượt mà hơn.';
        } else if (
            m.includes('tts') ||
            m.includes('voice') ||
            m.includes('elevenlabs') ||
            m.includes('kokoro') ||
            m.includes('audio')
        ) {
            defaultHint =
                'Viết nội dung cần đọc. Dùng dấu câu hợp lý để AI ngắt nghỉ đúng nhịp, tự nhiên hơn.';
        } else if (
            m.includes('gpt') ||
            m.includes('claude') ||
            m.includes('gemini') ||
            m.includes('pro') ||
            m.includes('doubao') ||
            m.includes('qwen') ||
            m.includes('deepseek')
        ) {
            defaultHint =
                'Bạn có thể yêu cầu AI viết kịch bản, lên ý tưởng hoặc tóm tắt nội dung.';
        }

        if (info) {
            const supports = [];
            if (info.text) supports.push('văn bản');
            if (info.max_images > 0)
                supports.push(`tối đa ${info.max_images} hình ảnh`);
            if (info.max_videos > 0)
                supports.push(`tối đa ${info.max_videos} video`);
            if (info.max_audios && info.max_audios > 0)
                supports.push('giọng đọc AI Avatar (.mp3/.wav)');

            const limitsText =
                supports.length > 0
                    ? `Hỗ trợ đầu vào: ${supports.join(', ')}.`
                    : '';
            return limitsText + ' ' + defaultHint;
        }

        return defaultHint;
    }

    async loadModels() {
        try {
            const settings = getSettings() || {};
            let mitomModels: string[] = [];
            let imageList: string[] = ['Local ComfyUI'];
            let videoList: string[] = [];

            // Ưu tiên endpoint URL mà người dùng cấu hình trong cài đặt AI Proxy
            let modelsApiUrl = 'https://api.openai.com/v1/models';
            if (settings.umodelverseUrl && typeof settings.umodelverseUrl === 'string') {
                modelsApiUrl = `${GenaiService.resolveApiBase(settings.umodelverseUrl).versioned}/models`;
            }

            try {
                const headers: Record<string, string> = settings.umodelverseKey
                    ? GenaiService.buildUModelverseHeaders(settings.umodelverseUrl || modelsApiUrl, settings.umodelverseKey, false)
                    : {};
                const res = await fetch(modelsApiUrl, {
                    method: 'GET',
                    headers: Object.keys(headers).length > 0 ? headers : undefined,
                });
                if (res.ok) {
                    const data = await res.json();
                    if (data && Array.isArray(data.data)) {
                        for (const item of data.data) {
                            const mid = item.id;
                            if (!mid) continue;

                            const chargeItems = new Set<string>();
                            if (Array.isArray(item.pricing)) {
                                for (const p of item.pricing) {
                                    if (Array.isArray(p.Rates)) {
                                        for (const r of p.Rates) {
                                            if (r.ChargeItem) {
                                                chargeItems.add(r.ChargeItem);
                                            }
                                        }
                                    }
                                }
                            }

                            const lower = mid.toLowerCase();
                            const isVideo =
                                chargeItems.has('video_duration') ||
                                chargeItems.has('input_video_duration') ||
                                lower.includes('video') ||
                                lower.includes('i2v') ||
                                lower.includes('t2v') ||
                                lower.includes('r2v') ||
                                lower.includes('kling') ||
                                lower.includes('vidu') ||
                                lower.includes('hailuo') ||
                                lower.includes('happyhorse') ||
                                lower.includes('seedance') ||
                                lower.includes('magi-2') ||
                                lower.includes('magi2') ||
                                lower.includes('wan2') ||
                                lower.includes('wan3');

                            const isImage =
                                chargeItems.has('image_count') ||
                                chargeItems.has('input_image_count') ||
                                lower.includes('image') ||
                                lower.includes('flux') ||
                                lower.includes('seedream') ||
                                lower.includes('midjourney') ||
                                lower.includes('dall-e') ||
                                lower.includes('sdxl') ||
                                lower.includes('stable-diffusion');

                            if (isVideo && !lower.includes('image-pro') && !lower.includes('image-edit')) {
                                videoList.push(mid);
                            } else if (isImage) {
                                imageList.push(mid);
                            }
                            mitomModels.push(mid);
                        }
                    }
                }
            } catch (err) {
                console.error(`Lỗi tải danh sách models từ ${modelsApiUrl}:`, err);
            }

            // Fallback sang umodelverse nếu mitom không lấy được
            if (mitomModels.length === 0) {
                const fallbackModels = await this.genaiService.getUModelverseModels();
                if (fallbackModels && fallbackModels.length > 0) {
                    mitomModels = fallbackModels;
                    for (const m of fallbackModels) {
                        const lower = m.toLowerCase();
                        if (
                            lower.includes('video') ||
                            lower.includes('kling') ||
                            lower.includes('wan') ||
                            lower.includes('sora') ||
                            lower.includes('pika') ||
                            lower.includes('seedance') ||
                            lower.includes('magi-2') ||
                            lower.includes('magi2') ||
                            lower.includes('luma')
                        ) {
                            videoList.push(m);
                        } else if (
                            lower.includes('image') ||
                            lower.includes('flux') ||
                            lower.includes('dall-e') ||
                            lower.includes('midjourney')
                        ) {
                            imageList.push(m);
                        }
                    }
                }
            }

            // Đảm bảo các model người dùng đã cấu hình trong AI Proxy luôn có mặt trong danh sách
            const configImageModel = settings.umodelverseImageModel?.trim();
            const configVideoModel = settings.umodelverseVideoModel?.trim();

            if (configImageModel && !imageList.includes(configImageModel)) {
                imageList.unshift(configImageModel);
            }
            if (configVideoModel && !videoList.includes(configVideoModel)) {
                videoList.unshift(configVideoModel);
            }

            this.imageModels = Array.from(
                new Set([
                    ...(this.isElectronEnv ? [this.GOOGLE_FLOW_MODEL] : []),
                    ...imageList,
                ]),
            );
            this.videoModels = Array.from(
                new Set([
                    ...(this.isElectronEnv ? [this.GOOGLE_FLOW_MODEL] : []),
                    ...videoList,
                ]),
            );
            this.availableModels = Array.from(
                new Set([
                    ...(this.isElectronEnv ? [this.GOOGLE_FLOW_MODEL] : []),
                    'Local ComfyUI',
                    ...(configImageModel ? [configImageModel] : []),
                    ...(configVideoModel ? [configVideoModel] : []),
                    ...this.imageModels,
                    ...this.videoModels,
                    ...mitomModels,
                ]),
            );

            const preferGoogleFlowDefault =
                this.isElectronEnv && !this.isMitomAiEnabled;
            this._lastMitomEnabled = this.isMitomAiEnabled;

            // Nếu chưa bật AI Proxy trên Desktop -> ưu tiên mặc định Google Flow cho cả ảnh nhân vật/cảnh và video
            if (preferGoogleFlowDefault) {
                this.selectedModel = this.GOOGLE_FLOW_MODEL;
                this.selectedVideoModel = this.GOOGLE_FLOW_MODEL;
            } else {
                // Ưu tiên cao nhất model cấu hình từ AI Proxy (Tầng 1 theo docs/thu_tu_su_dung_ai_agent_2026.md)
                if (configImageModel) {
                    this.selectedModel = configImageModel;
                } else {
                    const savedModel =
                        settings.ai_type_selected_model ||
                        localStorage.getItem('ai_type_selected_model');
                    if (
                        savedModel &&
                        (this.imageModels.includes(savedModel) ||
                            this.availableModels.includes(savedModel) ||
                            Object.keys(MODEL_HINTS).some(
                                (k) => k.toLowerCase() === savedModel.toLowerCase(),
                            ))
                    ) {
                        this.selectedModel = savedModel;
                    } else if (this.imageModels.length > 0) {
                        this.selectedModel =
                            this.imageModels.find(
                                (m) =>
                                    m !== 'Local ComfyUI' &&
                                    m !== this.GOOGLE_FLOW_MODEL,
                            ) || this.imageModels[0];
                    } else {
                        this.selectedModel =
                            this.availableModels[0] || 'Local ComfyUI';
                    }
                }

                if (configVideoModel) {
                    this.selectedVideoModel = configVideoModel;
                } else {
                    const savedVideoModel =
                        settings.ai_type_selected_video_model ||
                        localStorage.getItem('ai_type_selected_video_model');
                    if (
                        savedVideoModel &&
                        (this.videoModels.includes(savedVideoModel) ||
                            this.availableModels.includes(savedVideoModel) ||
                            Object.keys(MODEL_HINTS).some(
                                (k) =>
                                    k.toLowerCase() ===
                                    savedVideoModel.toLowerCase(),
                            ))
                    ) {
                        this.selectedVideoModel = savedVideoModel;
                    } else if (this.videoModels.length > 0) {
                        const defaultVideoModel = this.videoModels.find(
                            (m) =>
                                m.toLowerCase().includes('wan') ||
                                m.toLowerCase().includes('kling') ||
                                m.toLowerCase().includes('seedance') ||
                                m.toLowerCase().includes('vidu'),
                        );
                        this.selectedVideoModel =
                            defaultVideoModel || this.videoModels[0];
                    } else {
                        this.selectedVideoModel = this.availableModels[0] || '';
                    }
                }
            }

            // Lọc danh sách theo chế độ đang mở
            this.filterModels(this.modelSearchValue || '');

            this.cdr.detectChanges();
        } catch (e) {
            console.error('Failed to load models', e);
        }
    }

    buildGraphFromData(data: any) {
        if (!data) return;

        if (
            data.editorLayout &&
            data.editorLayout.nodes &&
            data.editorLayout.connections
        ) {
            this.nodes = data.editorLayout.nodes;
            this.nodes.forEach((node) => {
                if (node.data) {
                    node.data.isGenerating = false;
                    node.data.isGeneratingAudio = false;
                }
            });
            this.connections = data.editorLayout.connections;

            // Sync backend data back into nodes
            if (data.scenes) {
                this.nodes.forEach((node) => {
                    if (node.data && node.data.sceneIndex !== undefined) {
                        const scene = data.scenes[node.data.sceneIndex];
                        if (scene) {
                            if (node.type === 'video') {
                                let imageUrl = scene.imageUrl;
                                let videoUrl = null;
                                if (scene.videos && scene.videos.length > 0) {
                                    imageUrl =
                                        scene.videos[0].imageUrl ||
                                        scene.videos[0].controlImageUrl ||
                                        imageUrl;
                                    videoUrl = scene.videos[0].videoUrl || null;
                                }
                                node.data.imageUrl =
                                    imageUrl || node.data.imageUrl;
                                node.data.videoUrl =
                                    videoUrl || node.data.videoUrl;
                                node.data.isVideo = !!node.data.videoUrl;
                                node.data.text = scene.script;
                                node.data.sceneData = scene;
                            } else if (node.type === 'tts') {
                                if (
                                    scene.subtitles &&
                                    scene.subtitles.length > 0
                                ) {
                                    node.data.audioUrl =
                                        scene.subtitles[0].audioUrl ||
                                        node.data.audioUrl;
                                    node.data.text = scene.subtitles[0].text;
                                    node.title =
                                        scene.subtitles[0].text ||
                                        'Text to Speech';
                                    node.data.sceneData = scene;
                                }
                                node.inputs = []; // Ensure TTS nodes don't have input ports
                            } else if (node.type === 'storyboard') {
                                node.data.sceneData = scene;
                            }
                        }
                    }
                });
            }

            // Đồng bộ cache node.data.prompt từ sceneData để tránh gửi prompt cũ
            this.nodes.forEach((node) => {
                if (
                    (node.type === 'video' || node.type === 'storyboard') &&
                    node.data?.sceneData
                ) {
                    const syncedPrompt =
                        node.data.sceneData.prompt ||
                        node.data.sceneData.visualPrompt ||
                        node.data.sceneData.imagePrompt;
                    if (syncedPrompt) {
                        node.data.prompt = syncedPrompt;
                    }
                }
            });

            // Auto-fix overlapping TTS nodes and missing video input port for backward compatibility
            this.nodes.forEach((node) => {
                if (node.type === 'video' && node.id !== 'vid_0') {
                    if (!Array.isArray(node.inputs)) node.inputs = [];
                    const hasVideoIn = node.inputs.some(
                        (p) =>
                            !p.startsWith('tts_in') &&
                            !p.startsWith('storyboard'),
                    );
                    if (!hasVideoIn) {
                        node.inputs = ['prev_scene_in', ...node.inputs];
                    }
                }
                if (node.type === 'tts') {
                    const conn = this.connections.find(
                        (c) => c.fromNode === node.id && c.toPort === 'tts_in',
                    );
                    if (conn) {
                        const vidNode = this.nodes.find(
                            (n) => n.id === conn.toNode,
                        );
                        const vidHeight = this.getNodeHeight(vidNode);
                        if (node.y < vidNode.y + vidHeight) {
                            node.y = vidNode.y + vidHeight + 25;
                            node.baseY = node.y;
                        }
                    }
                }
            });

            const compNode = this.nodes.find((n) => n.id === 'comp_final');
            if (compNode) {
                compNode.data.videoUrl = data.finalVideoUrl || null;
            }

            this.calculateCanvasSize();

            if (
                data.editorLayout.scrollLeft !== undefined &&
                data.editorLayout.scrollTop !== undefined
            ) {
                setTimeout(() => {
                    if (this.workspace && this.workspace.nativeElement) {
                        this.workspace.nativeElement.scrollLeft =
                            data.editorLayout.scrollLeft;
                        this.workspace.nativeElement.scrollTop =
                            data.editorLayout.scrollTop;
                    }
                }, 100);
            }

            return;
        }

        this.nodes = [];
        this.connections = [];
        let startX = 150;

        const compNode: NodeItem = {
            id: 'comp1',
            type: 'composition',
            title: 'Composition',
            subtitle: 'Final Output',
            x: data.scenes.length * 450 + 150,
            y: 300,
            inputs: [],
            outputs: [],
            data: { imageUrl: '' },
            baseX: data.scenes.length * 450 + 150,
            baseY: 300,
        };

        let maxNodeY = 600;
        data.scenes.forEach((scene: any, index: number) => {
            const sceneX = startX + index * 450;
            const yOffset = Math.floor(Math.random() * 300) - 150;

            const ttsNodeId = `tts_${index}`;
            const vidNodeId = `vid_${index}`;

            let hasTts = false;

            let imageUrl = scene.imageUrl;
            let videoUrl = null;
            let duration = scene.forcedDuration || 5;
            let aspectRatio =
                data.ratio ||
                data.aspectRatio ||
                scene.ratio ||
                scene.aspectRatio ||
                '16:9';

            if (scene.videos && scene.videos.length > 0) {
                imageUrl =
                    scene.videos[0].imageUrl ||
                    scene.videos[0].controlImageUrl ||
                    imageUrl;
                videoUrl = scene.videos[0].videoUrl || null;
            }

            let ttsDuration = 0;
            let usedClipIds = new Set<string>();

            let ttsY = 450;
            if (aspectRatio === '21:9') ttsY = 410;
            else if (aspectRatio === '9:16') ttsY = 700;
            else if (
                aspectRatio === '1:1' ||
                aspectRatio === '3:4' ||
                aspectRatio === '4:3'
            )
                ttsY = 550;

            if (scene.subtitles && scene.subtitles.length > 0) {
                scene.subtitles.forEach((s: any) => usedClipIds.add(s.id));
                const sub = scene.subtitles[0];
                ttsDuration = sub.duration ? Math.round(sub.duration) : 5;
                this.nodes.push({
                    id: ttsNodeId,
                    type: 'tts',
                    title: sub.text || 'Text to Speech',
                    subtitle: `${ttsDuration}s`,
                    x: sceneX,
                    y: ttsY + yOffset,
                    inputs: [],
                    outputs: ['out'],
                    data: {
                        text: sub.text,
                        duration: `00:${ttsDuration.toString().padStart(2, '0')}`,
                        audioUrl: sub.audioUrl,
                        sceneData: scene,
                        sceneIndex: index,
                        showOnCanvas: true,
                    },
                    baseX: sceneX,
                    baseY: ttsY + yOffset,
                });
                hasTts = true;
                maxNodeY = Math.max(maxNodeY, ttsY + yOffset + 150);
            } else {
                maxNodeY = Math.max(
                    maxNodeY,
                    150 + yOffset + (aspectRatio === '9:16' ? 530 : 380),
                );
            }

            const visualUrl = videoUrl || imageUrl || null;

            const estimatedDuration = duration;
            const vidSubtitle = videoUrl
                ? `${estimatedDuration}s`
                : `~${estimatedDuration}s`;
            const vidNode: NodeItem = {
                id: vidNodeId,
                type: 'video',
                title: `Scene Visuals ${index + 1}`,
                subtitle: vidSubtitle,
                x: sceneX,
                y: 150 + yOffset,
                inputs: [],
                outputs: ['out'],
                data: {
                    imageUrl: imageUrl,
                    videoUrl: videoUrl,
                    text: scene.script,
                    isVideo: !!videoUrl,
                    aspectRatio: aspectRatio,
                    resolution:
                        scene.resolution ||
                        data.resolution ||
                        data.settings?.resolution ||
                        '720p',
                    sceneData: scene,
                    projectCharacters: data.characters,
                    sceneIndex: index,
                },
                baseX: sceneX,
                baseY: 150 + yOffset,
            };

            if (hasTts) {
                vidNode.inputs.push('tts_in');
                this.connections.push({
                    id: `c_tts_${index}`,
                    fromNode: ttsNodeId,
                    fromPort: 'out',
                    toNode: vidNodeId,
                    toPort: 'tts_in',
                });
            }

            if (index > 0) {
                const prevVidNodeId = `vid_${index - 1}`;
                vidNode.inputs.push('prev_scene_in');
                this.connections.push({
                    id: `c_seq_${index}`,
                    fromNode: prevVidNodeId,
                    fromPort: 'out',
                    toNode: vidNodeId,
                    toPort: 'prev_scene_in',
                });
            }

            this.nodes.push(vidNode);
        });

        if (data.scenes.length > 0) {
            const lastVidNodeId = `vid_${data.scenes.length - 1}`;
            compNode.inputs.push(lastVidNodeId);
            this.connections.push({
                id: `c_comp`,
                fromNode: lastVidNodeId,
                fromPort: 'out',
                toNode: compNode.id,
                toPort: lastVidNodeId,
            });
        }

        if (data.originalClips && data.originalClips.length > 0) {
            let floatingX = 150;
            let floatingY = maxNodeY + 50;
            data.originalClips.forEach((clip: any) => {
                // Xử lý id (vì trong AI trả về có thể là số, nhưng clip.id có thể là string/số)
                if (
                    !this.nodes.find(
                        (n) =>
                            n.type === 'tts' &&
                            n.data?.text === clip.description,
                    )
                ) {
                    let safeAudioUrl = null;
                    if (clip.localFilePath) {
                        const safePath = clip.localFilePath.replace(/\\/g, '/');
                        safeAudioUrl = safePath.startsWith('/')
                            ? `file://${safePath}`
                            : `file:///${safePath}`;
                    }
                    const ttsDuration = clip.duration
                        ? Math.round(clip.duration)
                        : 5;
                    this.nodes.push({
                        id: `tts_floating_${clip.id}`,
                        type: 'tts',
                        title: clip.description || 'Text to Speech',
                        subtitle: `${ttsDuration}s`,
                        x: floatingX,
                        y: floatingY,
                        inputs: [],
                        outputs: ['out'],
                        data: {
                            text: clip.description,
                            duration: `00:${ttsDuration.toString().padStart(2, '0')}`,
                            audioUrl: safeAudioUrl,
                        },
                        baseX: floatingX,
                        baseY: floatingY,
                    });
                    floatingX += 300;
                    if (floatingX > 1500) {
                        floatingX = 150;
                        floatingY += 150;
                    }
                }
            });
        }

        if (compNode.inputs.length > 0) {
            this.nodes.push(compNode);
        }

        this.nodes.forEach((n) => {
            if (n.inputs && n.inputs.length > 1) {
                n.inputs.sort((a, b) => {
                    const aIsTts = a.startsWith('tts_in');
                    const bIsTts = b.startsWith('tts_in');
                    if (aIsTts && !bIsTts) return 1;
                    if (!aIsTts && bIsTts) return -1;
                    return a.localeCompare(b);
                });
            }
        });

        this.calculateCanvasSize();
        this.saveEditorState();
    }

    buildFakeGraph() {
        this.nodes = [
            {
                id: 'img1',
                type: 'image',
                title: 'Image',
                subtitle: 'Nano Banana Pro',
                x: 150,
                y: 150,
                inputs: [],
                outputs: ['out'],
                data: {
                    imageUrl: '',
                    text: 'A speed boat on the coast line during the summer, cinematic, moody and colorful',
                },
                baseX: 150,
                baseY: 150,
            },
            {
                id: 'vid1',
                type: 'video',
                title: 'Video',
                subtitle: '5s',
                x: 550,
                y: 100,
                inputs: ['in1'],
                outputs: ['out'],
                data: {
                    imageUrl: '',
                    text: 'Camera moves from start frame to end frame',
                    aspectRatio: '16:9',
                    sceneData: {
                        visualPrompt:
                            'Cinematic lighting, 8k resolution, highly detailed',
                    },
                    projectCharacters: [
                        { name: 'Nano Banana' },
                        { name: 'Captain' },
                    ],
                },
                baseX: 550,
                baseY: 100,
            },
            {
                id: 'tts1',
                type: 'tts',
                title: 'Text to Speech',
                subtitle: '5s',
                x: 550,
                y: 400,
                inputs: [],
                outputs: ['out'],
                data: {
                    text: 'Every sunset looks better from the water.',
                    duration: '00:05',
                },
                baseX: 550,
                baseY: 400,
            },
            {
                id: 'comp1',
                type: 'composition',
                title: 'Composition',
                subtitle: '',
                x: 950,
                y: 200,
                inputs: ['vid_in', 'audio_in'],
                outputs: [],
                data: { imageUrl: '' },
                baseX: 950,
                baseY: 200,
            },
        ];

        this.connections = [
            {
                id: 'c1',
                fromNode: 'img1',
                fromPort: 'out',
                toNode: 'vid1',
                toPort: 'in1',
            },
            {
                id: 'c2',
                fromNode: 'vid1',
                fromPort: 'out',
                toNode: 'comp1',
                toPort: 'vid_in',
            },
            {
                id: 'c3',
                fromNode: 'tts1',
                fromPort: 'out',
                toNode: 'comp1',
                toPort: 'audio_in',
            },
        ];

        this.calculateCanvasSize();
        this.saveEditorState();
    }

    getCurrentProjectAspectRatio(): string {
        const existingNode = this.nodes?.find(
            (n) =>
                (n.type === 'video' ||
                    n.type === 'storyboard' ||
                    n.type === 'composition') &&
                (n.data?.aspectRatio ||
                    n.data?.sceneData?.aspectRatio ||
                    n.data?.sceneData?.ratio ||
                    n.data?.ratio),
        );
        if (existingNode) {
            return this.getNodeAspectRatio(existingNode);
        }
        if (this.projectData?.aspectRatio) return this.projectData.aspectRatio;
        if (this.projectData?.ratio) return this.projectData.ratio;
        if (this.projectData?.settings?.aspectRatio)
            return this.projectData.settings.aspectRatio;
        if (this.projectData?.settings?.ratio)
            return this.projectData.settings.ratio;
        return '16:9';
    }

    getNodeAspectRatio(node: any): string {
        if (!node) return this.getCurrentProjectAspectRatio();
        return (
            node.data?.aspectRatio ||
            node.data?.sceneData?.aspectRatio ||
            node.data?.sceneData?.ratio ||
            node.data?.ratio ||
            this.getCurrentProjectAspectRatio()
        );
    }

    getNodeWidth(n: any): number {
        if (!n) return 280;
        if (n.type === 'composition') {
            const ratio = this.getNodeAspectRatio(n);
            if (ratio === '21:9') return 540;
            if (ratio === '9:16' || ratio === '3:4') return 280;
            if (ratio === '1:1') return 340;
            return 480;
        }
        if (n.type === 'video' || n.type === 'storyboard') {
            const ratio = this.getNodeAspectRatio(n);
            if (ratio === '21:9') return 400;
            if (ratio === '9:16') return 240;
            if (ratio === '3:4') return 280;
            return 360;
        }
        return 280;
    }

    getNodeHeight(n: any): number {
        if (!n) return 340;
        if (n.type === 'composition') {
            const ratio = this.getNodeAspectRatio(n);
            if (ratio === '21:9') return 310;
            if (ratio === '9:16') return 520;
            if (ratio === '3:4') return 420;
            if (ratio === '1:1') return 380;
            return 340;
        }
        if (n.type === 'tts') return 120;
        if (
            n.type === 'video' ||
            n.type === 'storyboard' ||
            n.type === 'image'
        ) {
            const ratio = this.getNodeAspectRatio(n);
            if (ratio === '21:9') return 295;
            if (ratio === '9:16') return 550;
            if (ratio === '3:4') return 490;
            if (ratio === '1:1') return 400;
            if (ratio === '4:3') return 370;
            return 340;
        }
        return 340;
    }

    getAspectRatioCss(ratio?: string): string {
        if (!ratio) return '16/9';
        return ratio.replace(':', '/');
    }

    calculateCanvasSize() {
        let maxRight = 0;
        let maxBottom = 0;
        this.nodes.forEach((n) => {
            const nodeWidth = this.getNodeWidth(n);
            if (n.x + nodeWidth > maxRight) maxRight = n.x + nodeWidth;
            if (n.y + 300 > maxBottom) maxBottom = n.y + 300;
        });
        this.canvasWidth = Math.max(1200, maxRight + 300);
        this.canvasHeight = Math.max(800, maxBottom + 300);
        this.updateConnectionPaths();
    }

    cleanupUnusedPorts() {
        this.nodes.forEach((node) => {
            if (node.type !== 'video' && node.type !== 'composition') return;
            node.inputs = node.inputs.filter((port) => {
                if (!port.startsWith('tts_in')) return true;
                return this.connections.some(
                    (c) => c.toNode === node.id && c.toPort === port,
                );
            });
        });
    }

    updateConnectionPaths() {
        this.cleanupUnusedPorts();
        this.connections.forEach((conn) => {
            conn.path = this.getConnectionPath(conn);
            const fromObj = this.nodes.find((n) => n.id === conn.fromNode);
            conn.color =
                fromObj?.type === 'storyboard'
                    ? '#eab308'
                    : fromObj?.type === 'tts'
                      ? '#d97706'
                      : '#5eead4';
        });
    }

    getConnectionPath(conn: NodeConnection): string {
        const from = this.nodes.find((n) => n.id === conn.fromNode);
        const to = this.nodes.find((n) => n.id === conn.toNode);
        if (!from || !to) return '';

        let fromHeight =
            this.nodeHeights[from.id] ||
            (from.type === 'tts'
                ? 100
                : from.type === 'storyboard'
                  ? 140
                  : 250);
        let fromWidth = this.getNodeWidth(from);
        let toHeight =
            this.nodeHeights[to.id] ||
            (to.type === 'tts' ? 100 : to.type === 'storyboard' ? 140 : 250);

        const fromX = from.x + fromWidth;
        const fromY =
            from.type === 'tts' ? from.y + 66 : from.y + fromHeight / 2;

        const toX = to.x;
        let toY = to.type === 'tts' ? to.y + 66 : to.y + toHeight / 2;

        const numPorts = to.inputs.length;
        const portIndex = to.inputs.indexOf(conn.toPort);
        if (numPorts > 1 && portIndex >= 0) {
            const totalPortHeight = numPorts * 24 + (numPorts - 1) * 8;
            const startY = toY - totalPortHeight / 2;
            toY = startY + portIndex * 32 + 12;
        }

        let dx = Math.abs(toX - fromX) * 0.4;
        dx = Math.min(Math.max(dx, 50), 120);

        return `M ${fromX} ${fromY} C ${fromX + dx} ${fromY}, ${toX - dx} ${toY}, ${toX} ${toY}`;
    }

    getDraggedConnectionPath(): string {
        if (!this.draggedConnection) return '';
        const from = this.nodes.find(
            (n) => n.id === this.draggedConnection!.fromNode,
        );
        if (!from) return '';

        let fromHeight =
            this.nodeHeights[from.id] ||
            (from.type === 'tts'
                ? 100
                : from.type === 'storyboard'
                  ? 140
                  : 250);
        let fromWidth = this.getNodeWidth(from);

        const fromX = from.x + fromWidth;
        const fromY =
            from.type === 'tts' ? from.y + 66 : from.y + fromHeight / 2;

        const toX = this.draggedConnection.toX;
        const toY = this.draggedConnection.toY;

        let dx = Math.abs(toX - fromX) * 0.4;
        dx = Math.min(Math.max(dx, 50), 120);

        return `M ${fromX} ${fromY} C ${fromX + dx} ${fromY}, ${toX - dx} ${toY}, ${toX} ${toY}`;
    }

    onInputPortMouseDown(event: MouseEvent, node: NodeItem, port: string) {
        event.stopPropagation();
        const existingConnIndex = this.connections.findIndex(
            (c) => c.toNode === node.id && c.toPort === port,
        );
        if (existingConnIndex >= 0) {
            const conn = this.connections[existingConnIndex];
            this.connections.splice(existingConnIndex, 1);

            this.updateConnectionPaths();

            const rect = this.workspace.nativeElement.getBoundingClientRect();
            const mouseX =
                (event.clientX -
                    rect.left +
                    this.workspace.nativeElement.scrollLeft) /
                this.scale;
            const mouseY =
                (event.clientY -
                    rect.top +
                    this.workspace.nativeElement.scrollTop) /
                this.scale;

            this.draggedConnection = {
                fromNode: conn.fromNode,
                fromPort: conn.fromPort,
                toX: mouseX,
                toY: mouseY,
                color: '#818cf8',
            };
        }
    }

    onOutputPortMouseDown(event: MouseEvent, node: NodeItem, port: string) {
        event.stopPropagation();

        if (!node.data) node.data = {};
        node.data.showOnCanvas = true;

        if (node.type === 'tts') {
            const existingConnIndex = this.connections.findIndex(
                (c) => c.fromNode === node.id && c.fromPort === port,
            );
            if (existingConnIndex >= 0) {
                const conn = this.connections[existingConnIndex];
                this.connections.splice(existingConnIndex, 1);

                // Xóa input port tts_in_x bên target node nếu có
                const toObj = this.nodes.find((n) => n.id === conn.toNode);
                if (toObj) {
                    toObj.inputs = toObj.inputs.filter(
                        (p) => p !== conn.toPort,
                    );
                }
                this.updateConnectionPaths();
            }
        }

        const rect = this.workspace.nativeElement.getBoundingClientRect();
        const mouseX =
            (event.clientX -
                rect.left +
                this.workspace.nativeElement.scrollLeft) /
            this.scale;
        const mouseY =
            (event.clientY -
                rect.top +
                this.workspace.nativeElement.scrollTop) /
            this.scale;

        this.draggedConnection = {
            fromNode: node.id,
            fromPort: port,
            toX: mouseX,
            toY: mouseY,
            color: '#818cf8',
        };
    }

    createConnection(
        fromNode: string,
        fromPort: string,
        toNode: string,
        toPort: string,
    ) {
        if (fromNode === toNode) return;

        const fromObj = this.nodes.find((n) => n.id === fromNode);
        const toObj = this.nodes.find((n) => n.id === toNode);

        if (fromObj && toObj) {
            if (fromObj.type === 'tts') {
                if (!toPort.startsWith('tts_in')) {
                    const usedPorts = this.connections
                        .filter((c) => c.toNode === toNode)
                        .map((c) => c.toPort);
                    let freePort = toObj.inputs.find(
                        (p) => p.startsWith('tts_in') && !usedPorts.includes(p),
                    );
                    if (!freePort) {
                        let i = 1;
                        while (toObj.inputs.includes(`tts_in_${i}`)) i++;
                        freePort = `tts_in_${i}`;
                        toObj.inputs.push(freePort);
                    }
                    toPort = freePort;
                } else {
                    const isOccupied = this.connections.some(
                        (c) => c.toNode === toNode && c.toPort === toPort,
                    );
                    if (isOccupied) {
                        let i = 1;
                        while (toObj.inputs.includes(`tts_in_${i}`)) i++;
                        const newPort = `tts_in_${i}`;
                        toObj.inputs.push(newPort);
                        toPort = newPort;
                    }
                }
            } else if (fromObj.type === 'video' || fromObj.type === 'image') {
                if (
                    toObj.type !== 'composition' &&
                    toPort !== 'prev_scene_in' &&
                    toPort !== 'in1' &&
                    !toPort.startsWith('storyboard_in')
                )
                    return;
            } else if (fromObj.type === 'storyboard') {
                if (toObj.type !== 'video' && toObj.type !== 'image') return;
                if (!toPort.startsWith('storyboard_in')) {
                    const usedPorts = this.connections
                        .filter((c) => c.toNode === toNode)
                        .map((c) => c.toPort);
                    let freePort = toObj.inputs.find(
                        (p) =>
                            p.startsWith('storyboard_in') &&
                            !usedPorts.includes(p),
                    );
                    if (!freePort) {
                        let i = 1;
                        while (toObj.inputs.includes(`storyboard_in_${i}`)) i++;
                        freePort = `storyboard_in_${i}`;
                        toObj.inputs.push(freePort);
                    }
                    toPort = freePort;
                }
            }
        }

        this.connections = this.connections.filter(
            (c) => !(c.toNode === toNode && c.toPort === toPort),
        );

        if (toObj && !toObj.inputs.includes(toPort)) {
            toObj.inputs.push(toPort);
        }

        this.connections.push({
            id: `c_${Date.now()}`,
            fromNode,
            fromPort,
            toNode,
            toPort,
        });

        if (toObj) {
            toObj.inputs.sort((a, b) => {
                const aIsTts = a.startsWith('tts_in');
                const bIsTts = b.startsWith('tts_in');
                if (aIsTts && !bIsTts) return 1;
                if (!aIsTts && bIsTts) return -1;
                return a.localeCompare(b);
            });
        }

        this.updateConnectionPaths();
        this.saveEditorState();
    }

    onWorkspaceMouseDown(event: MouseEvent) {
        if (this.contextMenuVisible) {
            this.closeContextMenu();
        }
        const target = event.target as HTMLElement;
        if (
            target.closest('.cursor-move') ||
            target.closest('.fixed.bottom-12')
        ) {
            return;
        }
        this.isPanning = true;
        this.selectedNode = null;
        this.editingType = 'none';
        this.editingCharacter = null;
        this.globalPromptText = '';
        this.activeCharacters = [];
        this.attachedFiles = [];
        this.startX = event.clientX;
        this.startY = event.clientY;
        this.startScrollLeft = this.workspace.nativeElement.scrollLeft;
        this.startScrollTop = this.workspace.nativeElement.scrollTop;
    }

    onWorkspaceContextMenu(event: MouseEvent) {
        const target = event.target as HTMLElement;
        if (
            target.closest('.cursor-move') ||
            target.closest('.fixed.bottom-12')
        ) {
            return;
        }

        event.preventDefault();
        this.contextMenuPosition = { x: event.clientX, y: event.clientY };

        const rect = this.workspace.nativeElement.getBoundingClientRect();
        const x =
            (event.clientX -
                rect.left +
                this.workspace.nativeElement.scrollLeft) /
            this.scale;
        const y =
            (event.clientY -
                rect.top +
                this.workspace.nativeElement.scrollTop) /
            this.scale;
        this.contextMenuCanvasPosition = { x, y };

        if (this.contextMenuTrigger) {
            this.contextMenuTrigger.openMenu();
        }
    }

    autoArrangeAllNodes() {
        this.autoStashDisconnectedNodes(true);

        const isPrimary = (type: string) =>
            type === 'video' || type === 'image';
        const isComp = (type: string) =>
            type === 'composition' || type === 'comp';

        const primaryNodes = this.nodes.filter((n) => isPrimary(n.type));
        const compNodes = this.nodes.filter((n) => isComp(n.type));
        const storyboardNodes = this.nodes.filter(
            (n) => n.type === 'storyboard',
        );
        const secondaryNodes = this.nodes.filter(
            (n) =>
                !isPrimary(n.type) &&
                !isComp(n.type) &&
                n.type !== 'storyboard',
        );

        const colMap = new Map<string, number>();
        primaryNodes.forEach((n) => colMap.set(n.id, 0));

        let changed = true;
        let iterations = 0;
        while (changed && iterations < 100) {
            changed = false;
            iterations++;
            this.connections.forEach((c) => {
                const fromNode = this.nodes.find((n) => n.id === c.fromNode);
                const toNode = this.nodes.find((n) => n.id === c.toNode);

                if (
                    fromNode &&
                    toNode &&
                    isPrimary(fromNode.type) &&
                    isPrimary(toNode.type)
                ) {
                    const fromCol = colMap.get(fromNode.id) || 0;
                    const toCol = colMap.get(toNode.id) || 0;
                    if (fromCol + 1 > toCol) {
                        colMap.set(toNode.id, fromCol + 1);
                        changed = true;
                    }
                }
            });
        }

        const sortedByScene = [...primaryNodes].sort(
            (a, b) => (a.data?.sceneIndex || 0) - (b.data?.sceneIndex || 0),
        );
        for (let i = 1; i < sortedByScene.length; i++) {
            const curr = sortedByScene[i];
            const prev = sortedByScene[i - 1];
            const hasIncoming = this.connections.some(
                (c) =>
                    c.toNode === curr.id &&
                    isPrimary(
                        this.nodes.find((n) => n.id === c.fromNode)?.type || '',
                    ),
            );
            if (!hasIncoming) {
                const expectedCol = (colMap.get(prev.id) || 0) + 1;
                if ((colMap.get(curr.id) || 0) < expectedCol) {
                    colMap.set(curr.id, expectedCol);
                }
            }
        }

        changed = true;
        iterations = 0;
        while (changed && iterations < 100) {
            changed = false;
            iterations++;
            this.connections.forEach((c) => {
                const fromNode = this.nodes.find((n) => n.id === c.fromNode);
                const toNode = this.nodes.find((n) => n.id === c.toNode);

                if (
                    fromNode &&
                    toNode &&
                    isPrimary(fromNode.type) &&
                    isPrimary(toNode.type)
                ) {
                    const fromCol = colMap.get(fromNode.id) || 0;
                    const toCol = colMap.get(toNode.id) || 0;
                    if (fromCol + 1 > toCol) {
                        colMap.set(toNode.id, fromCol + 1);
                        changed = true;
                    }
                }
            });
        }

        const secondaryToPrimary = new Map<string, string>();
        const primaryToSecondaries = new Map<string, NodeItem[]>();
        this.connections.forEach((c) => {
            const fromNode = this.nodes.find((n) => n.id === c.fromNode);
            const toNode = this.nodes.find((n) => n.id === c.toNode);
            if (
                fromNode &&
                toNode &&
                !isPrimary(fromNode.type) &&
                isPrimary(toNode.type)
            ) {
                secondaryToPrimary.set(fromNode.id, toNode.id);
                if (!primaryToSecondaries.has(toNode.id))
                    primaryToSecondaries.set(toNode.id, []);
                primaryToSecondaries.get(toNode.id)!.push(fromNode);
            }
        });

        const cols = new Map<number, NodeItem[]>();
        primaryNodes.forEach((n) => {
            const col = colMap.get(n.id) || 0;
            if (!cols.has(col)) cols.set(col, []);
            cols.get(col)!.push(n);
        });

        const sortedCols = Array.from(cols.keys()).sort((a, b) => a - b);

        const blockPositions = new Map<
            string,
            { x: number; currentY: number }
        >();
        let maxPrimaryX = 150;

        sortedCols.forEach((colIndex, cIdx) => {
            const colNodes = cols.get(colIndex)!;
            colNodes.sort(
                (a, b) => (a.data?.sceneIndex || 0) - (b.data?.sceneIndex || 0),
            );

            let totalColHeight = 0;
            const nodeHeights = colNodes.map((pNode) => {
                const secondaries = primaryToSecondaries.get(pNode.id) || [];
                const pHeight = this.getNodeHeight(pNode);
                const h = pHeight + secondaries.length * 140;
                totalColHeight += h;
                return h;
            });
            totalColHeight += Math.max(0, colNodes.length - 1) * 50;

            let currentY = 150;
            if (colNodes.length > 1) {
                currentY = Math.max(50, 300 - totalColHeight / 2);
            } else {
                currentY = 150;
            }

            colNodes.forEach((pNode, rIdx) => {
                pNode.x = 150 + cIdx * 450;
                pNode.baseX = pNode.x;
                maxPrimaryX = Math.max(maxPrimaryX, pNode.x);

                pNode.y = currentY;
                pNode.baseY = pNode.y;

                const pHeight = this.getNodeHeight(pNode);
                blockPositions.set(pNode.id, {
                    x: pNode.x,
                    currentY: pNode.y + pHeight + 30,
                });

                if (colNodes.length > 1) {
                    currentY += nodeHeights[rIdx] + 50;
                }
            });
        });

        compNodes.forEach((cNode, index) => {
            cNode.x = maxPrimaryX + 450 + index * 450;
            cNode.baseX = cNode.x;
            cNode.y = 300;
            cNode.baseY = cNode.y;
        });

        if (primaryNodes.length > 0) {
            const minX = Math.min(...primaryNodes.map((n) => n.x));
            const maxX = Math.max(...primaryNodes.map((n) => n.x));
            const centerX = (minX + maxX) / 2;

            storyboardNodes.forEach((sNode, index) => {
                sNode.x = centerX;
                sNode.baseX = sNode.x;
                sNode.y = 550 + index * 200;
                sNode.baseY = sNode.y;
            });
        }

        let unconnectedX = 150 + sortedCols.length * 450;

        secondaryNodes.forEach((sNode, sIdx) => {
            let targetId = secondaryToPrimary.get(sNode.id);
            if (!targetId && sNode.data?.sceneIndex !== undefined) {
                const matchedPrimary = primaryNodes.find(
                    (p) => p.data?.sceneIndex === sNode.data.sceneIndex,
                );
                if (matchedPrimary) targetId = matchedPrimary.id;
            }
            if (!targetId && primaryNodes[sIdx]) {
                targetId = primaryNodes[sIdx].id;
            }

            if (targetId && blockPositions.has(targetId)) {
                const pos = blockPositions.get(targetId)!;
                sNode.x = pos.x;
                sNode.baseX = sNode.x;
                sNode.y = pos.currentY;
                sNode.baseY = sNode.y;
                pos.currentY += 140;
            } else {
                sNode.x = unconnectedX;
                sNode.baseX = sNode.x;
                sNode.y = 730;
                sNode.baseY = sNode.y;
                unconnectedX += 450;
            }
        });

        this.updateConnectionPaths();
        this.calculateCanvasSize();
        this.saveEditorState();
        this.cdr.detectChanges();
    }

    closeContextMenu() {
        this.contextMenuVisible = false;
    }

    deleteNode(nodeId: string) {
        const dialogRef = this._fuseConfirmationService.open({
            title: 'Thông báo!',
            message:
                'Bạn có chắc chắn muốn xóa khối này không? Toàn bộ dây kết nối liên quan cũng sẽ bị xóa.',
            icon: {
                show: true,
                name: 'feather:alert-triangle',
                color: 'error',
            },
            actions: {
                confirm: {
                    show: true,
                    label: 'Đồng ý',
                    color: 'warn',
                },
                cancel: {
                    show: true,
                    label: 'Hủy',
                },
            },
            dismissible: true,
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result === 'confirmed') {
                // Remove all connections associated with this node
                this.connections = this.connections.filter(
                    (c) => c.fromNode !== nodeId && c.toNode !== nodeId,
                );
                // Remove the node itself
                this.nodes = this.nodes.filter((n) => n.id !== nodeId);

                this.updateConnectionPaths();
                this.calculateCanvasSize();
                this.autoStashDisconnectedNodes(true);
                this.saveEditorState();
                this.cdr.detectChanges();
            }
        });
    }

    addNewSceneNode() {
        const id = `scene_${Date.now()}`;
        const x = this.contextMenuCanvasPosition.x
            ? Math.round(this.contextMenuCanvasPosition.x)
            : 150;
        const y = this.contextMenuCanvasPosition.y
            ? Math.round(this.contextMenuCanvasPosition.y)
            : 150;
        const currentRatio = this.getCurrentProjectAspectRatio();

        const newScene: NodeItem = {
            id,
            type: 'video',
            title: `Scene Visuals ${this.nodes.filter((n) => n.type === 'video' || n.type === 'composition').length + 1}`,
            subtitle: '~5s',
            x,
            y,
            baseX: x,
            baseY: y,
            inputs: ['in1'],
            outputs: ['out'],
            data: {
                imageUrl: '',
                videoUrl: '',
                text: '',
                isVideo: false,
                showOnCanvas: true,
                aspectRatio: currentRatio,
                sceneData: {
                    visualPrompt: '',
                    aspectRatio: currentRatio,
                    ratio: currentRatio,
                },
                projectCharacters: [],
            },
        };
        this.nodes = [...this.nodes, newScene];
        this.selectNode(newScene);
        this.calculateCanvasSize();
        this.closeContextMenu();
        this.saveEditorState();

        setTimeout(() => this.cdr.detectChanges(), 0);
    }

    addNewAudioNode() {
        const id = `tts_${Date.now()}`;
        const x = this.contextMenuCanvasPosition.x
            ? Math.round(this.contextMenuCanvasPosition.x)
            : 150;
        const y = this.contextMenuCanvasPosition.y
            ? Math.round(this.contextMenuCanvasPosition.y)
            : 150;

        const newAudio: NodeItem = {
            id,
            type: 'tts',
            title: 'Text to Speech',
            subtitle: '0s',
            x,
            y,
            baseX: x,
            baseY: y,
            inputs: [],
            outputs: ['out'],
            data: {
                text: '',
                duration: '0s',
                audioUrl: '',
                isGeneratingAudio: false,
                sceneData: {},
                showOnCanvas: true,
            },
        };
        this.nodes = [...this.nodes, newAudio];
        this.attachCompanionSceneForAudio(newAudio);
        this.selectNode(newAudio);
        this.updateConnectionPaths();
        this.calculateCanvasSize();
        this.closeContextMenu();
        this.saveEditorState();
        this.saveProject(true);

        setTimeout(() => this.cdr.detectChanges(), 0);
    }

    hasConnectedScene(audioNode: NodeItem): boolean {
        if (!audioNode || audioNode.type !== 'tts') return true;
        return this.connections.some((c) => {
            if (c.fromNode !== audioNode.id || c.toPort !== 'tts_in') {
                return false;
            }
            const target = this.nodes.find((n) => n.id === c.toNode);
            return (
                !!target &&
                target.type === 'video' &&
                target.data?.showOnCanvas !== false
            );
        });
    }

    createSceneForExistingAudio(audioNode: NodeItem): void {
        if (!audioNode || audioNode.type !== 'tts') return;
        const scene = this.attachCompanionSceneForAudio(audioNode);
        this.selectNode(scene);
        this.updateConnectionPaths();
        this.calculateCanvasSize();
        this.saveEditorState();
        this.saveProject(true);
        this.cdr.detectChanges();
        this.toastr.success(`Đã bổ sung ${scene.title} cho audio.`);
    }

    private findMatchedVisualPromptForAudio(audioText: string): {
        visualPrompt: string;
        constraints: string;
    } {
        const norm = (s: any) =>
            String(s || '')
                .replace(/\s+/g, ' ')
                .trim()
                .toLowerCase();
        const targetText = norm(audioText);
        if (!targetText || !Array.isArray(this.projectData?.scenes)) {
            return { visualPrompt: '', constraints: '' };
        }

        for (const scene of this.projectData.scenes) {
            const subs = Array.isArray(scene?.subtitles) ? scene.subtitles : [];
            const subIdx = subs.findIndex(
                (sub: any) => norm(sub?.text) === targetText,
            );
            if (subIdx === -1) continue;

            const rawPrompt = String(
                scene?.prompt || scene?.visualPrompt || '',
            );
            const constraintsMatch = rawPrompt.match(/\(Constraints:[^\n]*\)/i);
            const constraints = constraintsMatch ? constraintsMatch[0].trim() : '';
            const cleaned = rawPrompt
                .replace(/\n*\[Voice:\s*(?:"(?:\\.|[^"\\])*"|[^\]"])*\]/gi, '')
                .replace(/\(Constraints:[^\n]*\)/gi, '')
                .trim();
            const paragraphs = cleaned
                .split(/\n{2,}/)
                .map((p) => p.trim())
                .filter(Boolean);
            if (paragraphs.length === 0) {
                return { visualPrompt: '', constraints };
            }
            const chosen =
                subIdx < paragraphs.length
                    ? paragraphs[subIdx]
                    : paragraphs[paragraphs.length - 1];
            return { visualPrompt: chosen, constraints };
        }
        return { visualPrompt: '', constraints: '' };
    }

    private attachCompanionSceneForAudio(audioNode: NodeItem): NodeItem {
        const existingConn = this.connections.find(
            (c) => c.fromNode === audioNode.id && c.toPort === 'tts_in',
        );
        if (existingConn) {
            const existingTarget = this.nodes.find(
                (n) => n.id === existingConn.toNode && n.type === 'video',
            );
            if (existingTarget) {
                if (!existingTarget.data) existingTarget.data = {};
                existingTarget.data.showOnCanvas = true;
                return existingTarget;
            }
        }

        const currentRatio = this.getCurrentProjectAspectRatio();
        const audioSceneIdx = audioNode.data?.sceneIndex;
        let sceneNode =
            audioSceneIdx !== undefined && audioSceneIdx !== null
                ? this.nodes.find(
                      (n) =>
                          n.type === 'video' &&
                          !n.data?.showOnCanvas &&
                          n.data?.sceneIndex === audioSceneIdx,
                  )
                : undefined;

        const audioText = String(audioNode.data?.text || '').trim();
        const rawDur = parseFloat(
            String(audioNode.subtitle || audioNode.data?.duration || '').replace(
                /[^0-9.]/g,
                '',
            ),
        );
        const estSec =
            Number.isFinite(rawDur) && rawDur >= 1
                ? Math.max(1, Math.min(30, Math.round(rawDur)))
                : 5;

        const targetHeight = this.getNodeHeight(
            sceneNode || { type: 'video', data: { aspectRatio: currentRatio } },
        );
        const sceneX = audioNode.x;
        const sceneY = Math.max(80, audioNode.y - targetHeight - 25);
        if (audioNode.y < sceneY + targetHeight + 25) {
            audioNode.y = sceneY + targetHeight + 25;
            audioNode.baseY = audioNode.y;
        }

        if (sceneNode) {
            if (!sceneNode.data) sceneNode.data = {};
            sceneNode.data.showOnCanvas = true;
            sceneNode.x = sceneX;
            sceneNode.y = sceneY;
            sceneNode.baseX = sceneX;
            sceneNode.baseY = sceneY;
            if (!Array.isArray(sceneNode.inputs)) sceneNode.inputs = [];
            const hasVideoIn = sceneNode.inputs.some(
                (p) => !p.startsWith('tts_in') && !p.startsWith('storyboard'),
            );
            if (!hasVideoIn) {
                sceneNode.inputs.unshift('prev_scene_in');
            }
            if (!sceneNode.inputs.includes('tts_in')) {
                sceneNode.inputs.push('tts_in');
            }
        } else {
            const stamp = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
            const sceneCount = this.nodes.filter((n) => n.type === 'video').length;
            const defaultVoice = String(
                this.projectData?.defaultFlowVoice || '',
            ).trim();
            const matched = this.findMatchedVisualPromptForAudio(audioText);
            const promptParts: string[] = [];
            if (matched.visualPrompt) promptParts.push(matched.visualPrompt);
            if (matched.constraints) promptParts.push(matched.constraints);
            let combinedPrompt = promptParts.join('\n\n');
            if (defaultVoice) {
                combinedPrompt = this.upsertVoiceTagInText(
                    combinedPrompt,
                    defaultVoice,
                    audioText,
                );
            }
            const sceneData: any = {
                prompt: combinedPrompt,
                visualPrompt: matched.visualPrompt || '',
                aspectRatio: currentRatio,
                ratio: currentRatio,
                forcedDuration: estSec,
                subtitles: audioText
                    ? [{ text: audioText, duration: estSec }]
                    : [],
            };
            sceneNode = {
                id: `scene_${stamp}`,
                type: 'video',
                title: `Scene Visuals ${sceneCount + 1}`,
                subtitle: `~${estSec}s`,
                x: sceneX,
                y: sceneY,
                baseX: sceneX,
                baseY: sceneY,
                inputs: ['prev_scene_in', 'tts_in'],
                outputs: ['out'],
                data: {
                    imageUrl: '',
                    videoUrl: '',
                    prompt: combinedPrompt,
                    text: audioText,
                    isVideo: false,
                    showOnCanvas: true,
                    aspectRatio: currentRatio,
                    sceneData,
                    projectCharacters: this.projectData?.characters || [],
                },
            };
            this.nodes = [...this.nodes, sceneNode];
        }

        const alreadyLinked = this.connections.some(
            (c) =>
                c.fromNode === audioNode.id &&
                c.toNode === sceneNode!.id &&
                c.toPort === 'tts_in',
        );
        if (!alreadyLinked) {
            this.connections = [
                ...this.connections,
                {
                    id: `c_tts_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                    fromNode: audioNode.id,
                    fromPort: 'out',
                    toNode: sceneNode.id,
                    toPort: 'tts_in',
                },
            ];
        }

        return sceneNode;
    }

    autoStashDisconnectedNodes(silent: boolean = false) {
        let stashedCount = 0;
        this.nodes.forEach((n) => {
            if (n.type !== 'composition') {
                const hasConnection = this.connections.some(
                    (c) => c.fromNode === n.id || c.toNode === n.id,
                );
                if (!hasConnection && n.data?.showOnCanvas) {
                    n.data.showOnCanvas = false;
                    stashedCount++;
                }
            }
        });
        if (stashedCount > 0) {
            if (!silent)
                this.toastr.success(
                    `Đã cất ${stashedCount} khối chưa kết nối vào kho!`,
                );
            this.saveEditorState();
            this.calculateCanvasSize();
            this.cdr.detectChanges();
        } else if (!silent) {
            this.toastr.info('Không có khối nào cần cất!');
        }
        this.closeContextMenu();
    }

    stashNode(node: NodeItem) {
        if (node.type === 'composition') return;
        if (!node.data) node.data = {};
        node.data.showOnCanvas = false;

        this.connections = this.connections.filter(
            (c) => c.fromNode !== node.id && c.toNode !== node.id,
        );

        this.updateConnectionPaths();
        this.saveEditorState();
        this.toastr.success(`Đã cất ${node.title} vào kho!`);
        this.cdr.detectChanges();
    }

    get unusedAudioNodes(): NodeItem[] {
        return this.nodes.filter(
            (n) =>
                n.type === 'tts' &&
                !this.connections.some(
                    (c) => c.fromNode === n.id || c.toNode === n.id,
                ) &&
                !n.data?.showOnCanvas,
        );
    }

    get unusedVisualNodes(): NodeItem[] {
        return this.nodes.filter(
            (n) =>
                (n.type === 'video' ||
                    n.type === 'image' ||
                    n.type === 'storyboard') &&
                !this.connections.some(
                    (c) => c.fromNode === n.id || c.toNode === n.id,
                ) &&
                !n.data?.showOnCanvas,
        );
    }

    isNodeVisible(node: NodeItem): boolean {
        if (node.type !== 'composition') {
            if (node.data?.showOnCanvas) return true;
            return this.connections.some(
                (c) => c.fromNode === node.id || c.toNode === node.id,
            );
        }
        return true;
    }

    addUnusedAudioToCanvas(node: NodeItem) {
        if (!node.data) node.data = {};
        node.data.showOnCanvas = true;

        const x = this.contextMenuCanvasPosition.x
            ? Math.round(this.contextMenuCanvasPosition.x)
            : 150;
        const y = this.contextMenuCanvasPosition.y
            ? Math.round(this.contextMenuCanvasPosition.y)
            : 150;

        node.x = x;
        node.y = y;
        node.baseX = x;
        node.baseY = y;

        const companionScene = this.attachCompanionSceneForAudio(node);
        this.selectNode(companionScene || node);
        this.updateConnectionPaths();
        this.calculateCanvasSize();
        this.closeContextMenu();
        this.saveEditorState();
        this.saveProject(true);
        setTimeout(() => this.cdr.detectChanges(), 0);
    }

    addUnusedVisualToCanvas(node: NodeItem) {
        if (!node.data) node.data = {};
        node.data.showOnCanvas = true;

        const x = this.contextMenuCanvasPosition.x
            ? Math.round(this.contextMenuCanvasPosition.x)
            : 150;
        const y = this.contextMenuCanvasPosition.y
            ? Math.round(this.contextMenuCanvasPosition.y)
            : 150;

        node.x = x;
        node.y = y;
        node.baseX = x;
        node.baseY = y;

        this.selectNode(node);
        this.closeContextMenu();
        this.saveEditorState();
        setTimeout(() => this.cdr.detectChanges(), 0);
    }

    addStoryboardNode() {
        const id = `storyboard_${Date.now()}`;

        // Auto center below scenes
        const primaryNodes = this.nodes.filter(
            (n) => n.type === 'video' || n.type === 'image',
        );
        let x = 150;
        let y = 750;
        if (primaryNodes.length > 0) {
            const minX = Math.min(...primaryNodes.map((n) => n.x));
            const maxX = Math.max(...primaryNodes.map((n) => n.x));
            x = (minX + maxX) / 2;
            const maxY = Math.max(
                ...primaryNodes.map(
                    (n) => n.y + (this.nodeHeights[n.id] || 250),
                ),
            );
            y = maxY + 150;
        } else {
            x = this.contextMenuCanvasPosition.x
                ? Math.round(this.contextMenuCanvasPosition.x)
                : 150;
            y = this.contextMenuCanvasPosition.y
                ? Math.round(this.contextMenuCanvasPosition.y)
                : 150;
        }

        const newStoryboard: NodeItem = {
            id,
            type: 'storyboard',
            title: 'Bản vẽ',
            subtitle: '',
            x,
            y,
            baseX: x,
            baseY: y,
            inputs: [],
            outputs: ['out'],
            data: {
                prompt: '',
            },
        };
        this.nodes = [...this.nodes, newStoryboard];

        // Connect to all existing video nodes
        this.nodes.forEach((n) => {
            if (n.type === 'video' || n.type === 'image') {
                let freePort = n.inputs.find(
                    (p) =>
                        p.startsWith('storyboard_in') &&
                        !this.connections.some(
                            (c) => c.toNode === n.id && c.toPort === p,
                        ),
                );
                if (!freePort) {
                    let i = 1;
                    while (n.inputs.includes(`storyboard_in_${i}`)) i++;
                    freePort = `storyboard_in_${i}`;
                    n.inputs.push(freePort);
                }
                this.connections.push({
                    id: `c_${Date.now()}_${Math.random()}`,
                    fromNode: newStoryboard.id,
                    fromPort: 'out',
                    toNode: n.id,
                    toPort: freePort,
                });
            }
        });

        this.selectNode(newStoryboard);
        this.calculateCanvasSize();
        this.closeContextMenu();
        this.saveEditorState();
        setTimeout(() => this.cdr.detectChanges(), 0);
    }

    private saveProjectTimeout: any;

    private cleanupPromptResizeListeners(): void {
        if (this.promptResizeMoveListener) {
            window.removeEventListener('pointermove', this.promptResizeMoveListener);
            this.promptResizeMoveListener = null;
        }
        if (this.promptResizeUpListener) {
            window.removeEventListener('pointerup', this.promptResizeUpListener);
            window.removeEventListener('pointercancel', this.promptResizeUpListener);
            this.promptResizeUpListener = null;
        }
    }

    onPromptResizeStart(event: PointerEvent): void {
        event.preventDefault();
        event.stopPropagation();
        this.cleanupPromptResizeListeners();

        const startY = event.clientY;
        const startHeight = this.promptInputHeight;
        const maxHeight = Math.max(180, Math.round(window.innerHeight * 0.55));

        this.promptResizeMoveListener = (moveEvent: PointerEvent) => {
            const deltaY = startY - moveEvent.clientY;
            const next = Math.max(40, Math.min(maxHeight, Math.round(startHeight + deltaY)));
            this.promptInputHeight = next;
            this.cdr.markForCheck();
        };

        this.promptResizeUpListener = () => {
            try {
                localStorage.setItem('ai_type_node_prompt_height_v2', String(this.promptInputHeight));
            } catch (_) {}
            this.cleanupPromptResizeListeners();
        };

        window.addEventListener('pointermove', this.promptResizeMoveListener);
        window.addEventListener('pointerup', this.promptResizeUpListener);
        window.addEventListener('pointercancel', this.promptResizeUpListener);
    }

    manualSave() {
        this.saveEditorState();
        this.saveProject(true);
        this.toastr.success('Đã lưu dữ liệu!');
    }

    async openProjectFolder() {
        const res = await this.projectStore.openProjectFolder(this.name || null, this.uuid);
        if (!res?.success) {
            this.toastr.warning(res?.error || 'Không thể mở thư mục gốc dự án.');
        }
    }

    get canExportCapCut(): boolean {
        return hasNativeElectronRuntime();
    }

    private _parseDurationSeconds(raw: any, fallback = 5): number {
        if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
        const s = String(raw || '').trim();
        if (!s) return fallback;
        const mmss = s.match(/^(\d{1,2}):(\d{2})(?:\.(\d+))?$/);
        if (mmss) {
            const total = Number(mmss[1]) * 60 + Number(mmss[2]) + (mmss[3] ? Number(`0.${mmss[3]}`) : 0);
            return total > 0 ? total : fallback;
        }
        const secMatch = s.match(/(\d+(?:\.\d+)?)/);
        if (secMatch) {
            const val = Number(secMatch[1]);
            if (Number.isFinite(val) && val > 0) return val;
        }
        return fallback;
    }

    private _getOrderedSceneVideoNodes(): NodeItem[] {
        const videoNodes = (this.nodes || []).filter((n) => n && n.type === 'video');
        if (videoNodes.length <= 1) return videoNodes;

        const byId = new Map<string, NodeItem>(videoNodes.map((n) => [n.id, n]));
        const nextMap = new Map<string, string>();
        const hasPrev = new Set<string>();

        for (const c of this.connections || []) {
            if (!c || !byId.has(c.fromNode) || !byId.has(c.toNode)) continue;
            if (!nextMap.has(c.fromNode)) nextMap.set(c.fromNode, c.toNode);
            hasPrev.add(c.toNode);
        }

        const ordered: NodeItem[] = [];
        const visited = new Set<string>();
        const sortFallback = (a: NodeItem, b: NodeItem) => {
            const ai = a.data?.sceneIndex ?? Number.MAX_SAFE_INTEGER;
            const bi = b.data?.sceneIndex ?? Number.MAX_SAFE_INTEGER;
            if (ai !== bi) return ai - bi;
            return (a.x || 0) - (b.x || 0);
        };

        const roots = videoNodes.filter((n) => !hasPrev.has(n.id)).sort(sortFallback);
        const walk = (start: NodeItem) => {
            let cur: NodeItem | undefined = start;
            while (cur && !visited.has(cur.id)) {
                visited.add(cur.id);
                ordered.push(cur);
                const nextId = nextMap.get(cur.id);
                cur = nextId ? byId.get(nextId) : undefined;
            }
        };

        roots.forEach(walk);
        videoNodes.filter((n) => !visited.has(n.id)).sort(sortFallback).forEach(walk);
        return ordered;
    }

    async exportToCapCut(): Promise<void> {
        if (this.isExportingCapCut) return;
        const w = window as any;
        const nativeElectron =
            w.__aiTypeNativeElectron || (!w.__aiTypeRemoteShim ? w.electron : null);
        if (!nativeElectron?.exportToCapCut) {
            this.toastr.error('Cần cập nhật và chạy ứng dụng Desktop AI.Type để xuất sang CapCut Pro.');
            return;
        }

        const projectMeta = this.getFlowProjectMeta();
        const projectName =
            String(
                this.projectData?.title ||
                    this.projectData?.projectName ||
                    projectMeta.projectName ||
                    'AI.Type Video',
            ).trim() || 'AI.Type Video';
        const aspectRatio =
            this.projectData?.ratio ||
            this.projectData?.aspectRatio ||
            this.projectData?.settings?.aspectRatio ||
            this.nodes.find((n) => n.type === 'video' && n.data?.aspectRatio)?.data?.aspectRatio ||
            '16:9';

        const orderedScenes = this._getOrderedSceneVideoNodes();
        const ttsNodes = (this.nodes || []).filter((n) => n && n.type === 'tts');
        const usedTtsIds = new Set<string>();
        const seenImageUrls = new Set<string>();

        const scenesPayload: any[] = [];
        const audiosPayload: any[] = [];
        const textsPayload: any[] = [];
        const imagesPayload: any[] = [];

        const addExtraImage = (url: any, label: string) => {
            const clean = String(url || '').trim();
            if (!clean || seenImageUrls.has(clean)) return;
            seenImageUrls.add(clean);
            imagesPayload.push({ url: clean, label });
        };

        // Anh tham chieu phong cach / nhan vat / storyboard -> dua vao Media Pool CapCut
        if (Array.isArray(this.projectData?.styleReferenceImages)) {
            this.projectData.styleReferenceImages.forEach((img: any, idx: number) => {
                addExtraImage(typeof img === 'string' ? img : img?.url || img?.imageUrl, `style_${idx + 1}`);
            });
        }
        if (Array.isArray(this.projectData?.characters)) {
            this.projectData.characters.forEach((ch: any, idx: number) => {
                addExtraImage(ch?.imageUrl || ch?.avatar || ch?.refImage, ch?.name || `char_${idx + 1}`);
            });
        }
        (this.nodes || [])
            .filter((n) => n && n.type === 'storyboard')
            .forEach((n, idx) => {
                addExtraImage(n.data?.imageUrl || n.data?.sceneData?.imageUrl, n.title || `storyboard_${idx + 1}`);
            });

        let cursorSec = 0;
        let lastAudioEndSec = 0;

        orderedScenes.forEach((node, idx) => {
            const scData = node.data?.sceneData || {};
            const connectedTts = (this.connections || [])
                .filter((c) => c && c.toNode === node.id && String(c.toPort || '').startsWith('tts_in'))
                .map((c) => ttsNodes.find((t) => t.id === c.fromNode))
                .filter((t): t is NodeItem => !!t);

            const videoUrl = String(node.data?.videoUrl || scData?.videos?.[0]?.videoUrl || '').trim();
            const imageUrl = String(
                node.data?.imageUrl ||
                    scData?.imageUrl ||
                    scData?.videos?.[0]?.imageUrl ||
                    scData?.videos?.[0]?.controlImageUrl ||
                    '',
            ).trim();
            const ctrlImg = String(scData?.videos?.[0]?.controlImageUrl || '').trim();
            if (videoUrl && imageUrl) {
                addExtraImage(imageUrl, `scene_${idx + 1}_thumb`);
            }
            if (ctrlImg && ctrlImg !== imageUrl) {
                addExtraImage(ctrlImg, `scene_${idx + 1}_ref`);
            }

            let ttsTotalDur = 0;
            connectedTts.forEach((t) => {
                usedTtsIds.add(t.id);
                const d = this._parseDurationSeconds(
                    t.data?.sceneData?.subtitles?.[0]?.duration || t.data?.duration || t.subtitle,
                    5,
                );
                const auUrl = String(t.data?.audioUrl || t.data?.sceneData?.subtitles?.[0]?.audioUrl || '').trim();
                const auStart = cursorSec + ttsTotalDur;
                if (auUrl) {
                    audiosPayload.push({
                        url: auUrl,
                        label: `scene_${idx + 1}`,
                        startSec: auStart,
                        durationSec: d,
                    });
                    lastAudioEndSec = Math.max(lastAudioEndSec, auStart + d);
                }
                const tx = String(t.data?.text || t.data?.sceneData?.subtitles?.[0]?.text || '').trim();
                if (tx) {
                    textsPayload.push({
                        text: tx,
                        startSec: auStart,
                        durationSec: d,
                    });
                }
                ttsTotalDur += d;
            });

            const sceneDur = this._parseDurationSeconds(
                scData?.forcedDuration || scData?.duration || node.subtitle,
                ttsTotalDur > 0 ? ttsTotalDur : 5,
            );
            const effectiveDur = Math.max(sceneDur, ttsTotalDur || 0);

            if (connectedTts.length === 0) {
                const fallbackText = String(scData?.subtitles?.[0]?.text || node.data?.text || scData?.script || '').trim();
                if (fallbackText) {
                    textsPayload.push({
                        text: fallbackText,
                        startSec: cursorSec,
                        durationSec: effectiveDur,
                    });
                }
            }

            if (videoUrl || imageUrl) {
                scenesPayload.push({
                    title: node.title || `Scene_${idx + 1}`,
                    videoUrl,
                    imageUrl,
                    startSec: cursorSec,
                    durationSec: effectiveDur,
                });
            }
            cursorSec += effectiveDur;
        });

        // Cac node audio (tts) chua noi vao scene nao -> xep tiep noi tren track audio & text
        let floatingCursor = lastAudioEndSec;
        ttsNodes
            .filter((t) => !usedTtsIds.has(t.id))
            .sort((a, b) => (a.x || 0) - (b.x || 0))
            .forEach((t, idx) => {
                const d = this._parseDurationSeconds(t.data?.duration || t.subtitle, 5);
                const auUrl = String(t.data?.audioUrl || '').trim();
                if (auUrl) {
                    audiosPayload.push({
                        url: auUrl,
                        label: `voice_${idx + 1}`,
                        startSec: floatingCursor,
                        durationSec: d,
                    });
                }
                const tx = String(t.data?.text || t.title || '').trim();
                if (tx && tx !== 'Text to Speech') {
                    textsPayload.push({
                        text: tx,
                        startSec: floatingCursor,
                        durationSec: d,
                    });
                }
                floatingCursor += d;
            });

        if (
            scenesPayload.length === 0 &&
            audiosPayload.length === 0 &&
            imagesPayload.length === 0 &&
            textsPayload.length === 0
        ) {
            this.toastr.warning('Chưa có video, audio, ảnh hoặc thoại nào để xuất sang CapCut Pro.');
            return;
        }

        const bridgeCfg = loadRemoteBridgeConfig();
        const remoteEnabled = !!(bridgeCfg && bridgeCfg.enabled && bridgeCfg.url && bridgeCfg.token);

        this.isExportingCapCut = true;
        this.cdr.markForCheck();
        try {
            const res = await nativeElectron.exportToCapCut({
                projectName,
                aspectRatio,
                fps: 30,
                scenes: scenesPayload,
                audios: audiosPayload,
                texts: textsPayload,
                images: imagesPayload,
                bridgeUrl: remoteEnabled ? bridgeCfg.url : '',
                bridgeToken: remoteEnabled ? bridgeCfg.token : '',
                openCapCut: true,
                openFolderFallback: true,
            });
            if (!res?.success) {
                this.toastr.error(res?.error || 'Xuất dự án CapCut Pro thất bại.');
                return;
            }
            const c = res.counts || {};
            const summary = `${c.videos || 0} video, ${c.images || 0} ảnh, ${c.audios || 0} audio, ${c.texts || 0} text`;
            const where = res.isCapCutInstalledRoot
                ? (res.capcutLaunched ? 'đã mở CapCut Pro' : `đã ghi tại ${res.draftDir}`)
                : `đã lưu tại ${res.draftDir}`;
            if (res.capcutAlreadyRunning) {
                this.toastr.warning(
                    `Đã tạo project (${summary}) tại ${res.draftDir}. CapCut đang mở sẵn — hãy đóng hẳn CapCut rồi mở lại để thấy project mới.`,
                );
            } else if (res.existingDraftEncrypted) {
                this.toastr.warning(
                    `Đã xuất gói media + SRT (${summary}) tại ${res.draftDir}. Bản CapCut trên máy đang mã hóa file draft nên có thể cần kéo thả tệp từ thư mục assets/.`,
                );
            } else if (Array.isArray(res.warnings) && res.warnings.length > 0) {
                this.toastr.warning(
                    `Đã xuất sang CapCut (${summary}, lỗi ${c.failed || res.warnings.length} tệp) — ${where}.`,
                );
            } else {
                this.toastr.success(`Đã xuất sang CapCut Pro (${summary}) — ${where}.`);
            }
        } catch (err: any) {
            this.toastr.error(err?.message || 'Xuất dự án CapCut Pro thất bại.');
        } finally {
            this.isExportingCapCut = false;
            this.cdr.markForCheck();
        }
    }

    saveProject(immediate: boolean = false) {
        if (!this.uuid || !this.projectData) return;

        // Nếu gọi saveProject() mà không có immediate=true, ta bỏ qua (không tự động lưu nữa)
        // Người dùng sẽ chủ động bấm Ctrl+S để lưu.
        if (immediate) {
            // Lưu timeline xuống đĩa qua project-store
            this.projectStore.save(this.name || null, this.uuid, {
                timeline: this.projectData,
            });
        }
    }

    saveEditorState() {
        if (this.projectData) {
            const strippedNodes = this.nodes.map((n) => {
                const nCopy = JSON.parse(JSON.stringify(n));
                if (nCopy.data) {
                    delete nCopy.data.projectCharacters;
                    delete nCopy.data.isGenerating;
                    delete nCopy.data.isGeneratingAudio;
                    // Chỉ strip media URLs nếu node có liên kết với scene
                    if (
                        nCopy.data.sceneIndex !== undefined &&
                        nCopy.data.sceneIndex !== null
                    ) {
                        delete nCopy.data.sceneData;
                    }
                }
                return nCopy;
            });

            this.projectData.editorLayout = {
                nodes: strippedNodes,
                connections: JSON.parse(JSON.stringify(this.connections)),
                scrollLeft: this.workspace?.nativeElement?.scrollLeft || 0,
                scrollTop: this.workspace?.nativeElement?.scrollTop || 0,
            };
            this.saveProject();
        }
    }

    onWorkspaceScroll(event: Event) {
        if (this.projectData && this.projectData.editorLayout) {
            this.projectData.editorLayout.scrollLeft =
                this.workspace.nativeElement.scrollLeft;
            this.projectData.editorLayout.scrollTop =
                this.workspace.nativeElement.scrollTop;
            this.saveProject();
        }
    }

    selectNode(node: NodeItem) {
        if (this.selectedNode && this.selectedNode.id !== node?.id) {
            this.attachedFiles = this.attachedFiles.filter(
                (f) =>
                    f.referenceType !== 'REFERENCE_AUDIO' &&
                    !String(f.mimeType || '').startsWith('audio/'),
            );
        }
        this.selectedNode = node;
        this.editingType = 'scene';
        this.editingCharacter = null;

        if (node.type === 'tts') {
            this.globalPromptText = node.data?.text || '';
            return;
        }

        let text =
            node.data?.sceneData?.prompt ||
            node.data?.sceneData?.visualPrompt ||
            node.data?.sceneData?.imagePrompt ||
            node.data?.text ||
            '';

        if (node.data?.sceneData) {
            let parts = [];
            if (this.projectData?.masterPrompt)
                parts.push(`Master Prompt: ${this.projectData.masterPrompt}`);
            if (node.data.sceneData.setting)
                parts.push(`Setting: ${node.data.sceneData.setting}`);
            if (node.data.sceneData.time)
                parts.push(`Time: ${node.data.sceneData.time}`);

            let charsDesc = '';
            if (
                this.projectData?.characters &&
                this.projectData.characters.length > 0
            ) {
                const fullSceneText = `${text} ${node.data.sceneData.script || ''} ${node.data.sceneData.setting || ''}`;
                const sceneChars = [];
                let sceneTextCopy = fullSceneText;
                const sortedChars = [...this.projectData.characters].sort(
                    (a, b) => (b.name || '').length - (a.name || '').length,
                );
                const escapeRegExp = (string: string) =>
                    string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                for (const char of sortedChars) {
                    if (char.name) {
                        const nameRegex = new RegExp(
                            `(?<=^|[^\\p{L}\\p{N}_])${escapeRegExp(char.name)}(?=[^\\p{L}\\p{N}_]|$)`,
                            'giu',
                        );
                        if (nameRegex.test(sceneTextCopy)) {
                            sceneChars.push(char);
                            sceneTextCopy = sceneTextCopy.replace(
                                nameRegex,
                                ' '.repeat(char.name.length),
                            );
                        }
                    }
                }
                if (sceneChars.length > 0) {
                    charsDesc = sceneChars
                        .map((c: any) => {
                            let cParts = [];
                            if (c.name) cParts.push(`Name: ${c.name}`);
                            if (c.variant) cParts.push(`Variant: ${c.variant}`);
                            if (c.role) cParts.push(`Role: ${c.role}`);
                            if (c.appearance)
                                cParts.push(`Appearance: ${c.appearance}`);
                            if (c.personality)
                                cParts.push(`Personality: ${c.personality}`);
                            if (c.prompt) cParts.push(`Prompt: ${c.prompt}`);
                            return `- ${cParts.join(', ')}`;
                        })
                        .join('\n');
                    parts.push(`Characters:\n${charsDesc}`);
                }
            }

            if (node.data.sceneData.script)
                parts.push(`Dialogue: ${node.data.sceneData.script}`);

            parts.push(`Action/Visuals: ${text}`);
            text = parts.join('\n\n');
        }
        this.globalPromptText = text;

        this.activeCharacters = [];
        if (this.projectData?.characters?.length && text) {
            let textCopy = text
                .replace(
                    /Characters:\n[\s\S]*?(?=\n\nDialogue:|\n\nAction\/Visuals:|$)/is,
                    '',
                )
                .replace(
                    /Master Prompt:\s*[\s\S]*?(?=\n\nCharacters:|\n\nDialogue:|\n\nAction\/Visuals:|$)/is,
                    '',
                );
            const sortedChars = [...this.projectData.characters].sort(
                (a, b) => (b.name || '').length - (a.name || '').length,
            );
            const escapeRegExp = (string: string) =>
                string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            for (const char of sortedChars) {
                if (char.name) {
                    const nameRegex = new RegExp(
                        `(?<=^|[^\\p{L}\\p{N}_])${escapeRegExp(char.name)}(?=[^\\p{L}\\p{N}_]|$)`,
                        'giu',
                    );
                    if (nameRegex.test(textCopy)) {
                        this.activeCharacters.push(char);
                        textCopy = textCopy.replace(
                            nameRegex,
                            ' '.repeat(char.name.length),
                        );
                    }
                }
            }
        }

        if (node.id === 'master') {
            this.selectedNode = null;
            this.editingType = 'master';
            this.globalPromptText = this.projectData?.masterPrompt || '';
        }

        this.cdr.detectChanges();
    }

    private async extractBase64FromResponse(
        response: any,
    ): Promise<string | null> {
        if (!response) return null;
        if (response.image?.base64) return response.image.base64;
        if (typeof response.image === 'string' && response.image.length > 50) {
            return response.image.replace(
                /^data:image\/(png|jpg|jpeg|webp);base64,/,
                '',
            );
        }

        const parts =
            response.candidates?.[0]?.content?.parts || response.parts || [];
        if (!Array.isArray(parts)) return null;

        const electron = (window as any).electron;

        for (const part of parts) {
            if (!part) continue;
            if (part.inlineData?.data) {
                return part.inlineData.data;
            }
            if (part.imageUrl && typeof part.imageUrl === 'string') {
                if (part.imageUrl.startsWith('data:image/')) {
                    return part.imageUrl.replace(
                        /^data:image\/(png|jpg|jpeg|webp);base64,/,
                        '',
                    );
                }
                if (
                    (part.imageUrl.startsWith('file://') ||
                        part.imageUrl.startsWith('/')) &&
                    electron?.readFileBase64
                ) {
                    try {
                        const filePath = part.imageUrl.replace('file://', '');
                        const b64 = await electron.readFileBase64(filePath);
                        if (b64) return b64;
                    } catch (e) {}
                }
            }
            if (part.image && typeof part.image === 'string') {
                return part.image.replace(
                    /^data:image\/(png|jpg|jpeg|webp);base64,/,
                    '',
                );
            }
            if (part.text && typeof part.text === 'string') {
                const dataUrlMatch = part.text.match(
                    /data:image\/(?:png|jpg|jpeg|webp);base64,([A-Za-z0-9+/=]+)/,
                );
                if (dataUrlMatch && dataUrlMatch[1]) {
                    return dataUrlMatch[1];
                }
                const localMatch =
                    part.text.match(/\[LOCAL_IMAGE:\s*(.+?)\]/) ||
                    part.text.match(/!\[.*?\]\((file:\/\/.+?|\/.+?)\)/);
                if (localMatch && localMatch[1]) {
                    const filePath = localMatch[1]
                        .replace('file://', '')
                        .trim();
                    if (electron?.readFileBase64) {
                        try {
                            const b64 = await electron.readFileBase64(filePath);
                            if (b64) return b64;
                        } catch (e) {}
                    }
                }
            }
        }
        return null;
    }

    async submitPrompt(
        generateAll: boolean = false,
        forceModality?: 'IMAGE' | 'VIDEO' | 'AUDIO',
    ) {
        if (this.editingType === 'character' && this.editingCharacter) {
            const targetCharacter = this.editingCharacter;
            if (!this.globalPromptText) {
                this.toastr.warning('Vui lòng nhập prompt cho nhân vật!');
                return;
            }

            const electron = (window as any).electron;

            const useGoogleFlowChar =
                this.isElectronEnv &&
                isGoogleFlowEnabled() &&
                (this.isGoogleFlowModel(this.selectedModel) ||
                    (!this.isMitomAiEnabled &&
                        this.selectedModel !== 'Local ComfyUI'));

            this.toastr.info(
                useGoogleFlowChar
                    ? 'Đang tạo hình ảnh nhân vật bằng Google Flow (Web Tools)...'
                    : 'Đang gửi yêu cầu tạo hình nhân vật...',
            );

            this.beginPromptJob();
            this.cdr.detectChanges();

            try {
                const master = this.projectData?.masterPrompt
                    ? this.projectData.masterPrompt.trim()
                    : '';
                let finalPrompt = master
                    ? `${master}\n\n${this.globalPromptText}`
                    : this.globalPromptText;

                if (
                    this.editingType === 'character' &&
                    !finalPrompt.includes('--ar')
                ) {
                    finalPrompt += ' --ar 1:1';
                }

                const charParts: any[] = [{ text: finalPrompt }];
                const projectStyleParts = await this.resolveProjectStyleRefParts();
                if (projectStyleParts.length > 0) {
                    const cleanedCharPrompt = this.stripConflictingLiveActionTokens(
                        charParts[0].text,
                    );
                    charParts[0].text =
                        `[GLOBAL STYLE AUTHORITY: Strictly match the exact visual art style, rendering medium, linework/brushwork, color palette, shading, texture, and lighting mood of the attached style reference image(s). Keep the character identity, pose, and design consistent with this style.]\n\n${cleanedCharPrompt}`;
                    for (const sp of projectStyleParts) {
                        charParts.push(sp);
                    }
                }
                const charAttachedImages = (this.attachedFiles || []).filter(
                    (f) =>
                        f?.base64 &&
                        String(f?.mimeType || '').startsWith('image/'),
                );
                if (charAttachedImages.length > 0) {
                    charParts[0].text +=
                        '\n[Yêu cầu bắt buộc: Dựa sát vào tệp ảnh tham chiếu đính kèm để giữ chính xác gương mặt, đường nét, kiểu tóc và đặc điểm nhận diện của nhân vật đồng nhất trên mọi góc nhìn.]';
                    for (const attachedFile of charAttachedImages) {
                        charParts.push({
                            inlineData: {
                                data: attachedFile.base64,
                                mimeType: attachedFile.mimeType,
                            },
                            fileName: attachedFile.file?.name,
                            referenceType:
                                attachedFile.referenceType || 'CHARACTER',
                        });
                    }
                }

                let base64Data: string | null = null;
                if (useGoogleFlowChar) {
                    const { projectKey, projectName } = this.getFlowProjectMeta();
                    const savedProj = this.googleFlowService.getSavedProjectInfo(
                        projectKey,
                        projectName,
                    );
                    const flowRefs: FlowReferenceImageInput[] = [
                        ...projectStyleParts.map((sp, idx) => ({
                            base64: this.extractCleanBase64(sp.inlineData.data),
                            mimeType: sp.inlineData.mimeType || 'image/png',
                            fileName: sp.fileName || `style_ref_${idx + 1}.png`,
                            role: 'style' as const,
                            label: sp.fileName || 'Style',
                        })),
                        ...charAttachedImages.map((af, idx) => ({
                            base64: this.extractCleanBase64(af.base64),
                            mimeType: af.mimeType || 'image/png',
                            fileName: af.file?.name || `char_ref_${idx + 1}.png`,
                            role: 'character' as const,
                            label: targetCharacter?.name || af.file?.name || `Character ${idx + 1}`,
                        })),
                    ]
                        .filter((r) => !!r.base64)
                        .slice(0, 6);
                    const flowRes = await this.googleFlowService.generateImage({
                        prompt: String(charParts[0].text || finalPrompt)
                            .replace(/\s*--ar\s+\S+/gi, '')
                            .trim(),
                        aspectRatio: '1:1',
                        referenceImages: flowRefs,
                        projectKey,
                        projectName,
                        savedProjectUrl:
                            this.projectData?.flowProjectUrl ||
                            savedProj?.url ||
                            undefined,
                    });
                    if (flowRes?.projectUrl && this.projectData) {
                        this.projectData.flowProjectUrl = flowRes.projectUrl;
                    }
                    base64Data =
                        flowRes?.base64 ||
                        this.extractCleanBase64(flowRes?.dataUrl);
                } else {
                    const response = await this.genaiService.generateContent({
                        model: this.selectedModel || 'gemini-3.8-flash',
                        contents: [{ role: 'user', parts: charParts }],
                        config: {
                            aspectRatio: '1:1',
                            responseModalities: ['IMAGE'],
                        } as any,
                    });

                    base64Data = await this.extractBase64FromResponse(response);
                }

                if (base64Data) {
                    const username = this.projectData?.username || 'anonymous';
                    const projectUuid =
                        this.uuid || this.projectData?.uuid || 'default';
                    let finalAvatarUrl = '';

                    if (electron && electron.saveBase64) {
                        const result = await electron.saveBase64({
                            base64: base64Data,
                            fileName: `char_${Date.now()}.png`,
                            folder: 'characters',
                            username: username,
                            customDir: `tts/${username}/${projectUuid}`,
                        });

                        if (result && result.success) {
                            finalAvatarUrl = `file://${result.path.replace(/\\/g, '/')}`;
                        } else {
                            this.toastr.error('Lỗi khi lưu ảnh xuống đĩa');
                        }
                    } else {
                        // Fallback iPad / Web
                        try {
                            const cdnUrl = await this.genaiService.uploadBase64ToCdn(
                                base64Data,
                                `char_${Date.now()}.png`,
                                'characters'
                            );
                            finalAvatarUrl = cdnUrl || `data:image/png;base64,${base64Data}`;
                        } catch (e) {
                            finalAvatarUrl = `data:image/png;base64,${base64Data}`;
                        }
                    }

                    if (finalAvatarUrl) {
                        targetCharacter.avatarUrl = finalAvatarUrl;
                        this.toastr.success('Đã tạo hình nhân vật thành công!');
                        this.saveProject();
                    }
                } else {
                    this.toastr.error('Không nhận được ảnh từ AI');
                }
            } catch (error) {
                console.error(error);
                this.toastr.error('Lỗi khi tạo ảnh nhân vật: ' + error);
            } finally {
                this.endPromptJob();
                this.cdr.detectChanges();
            }
        } else if (
            this.editingType === 'scene' ||
            this.editingType === 'master'
        ) {
            const electron = (window as any).electron;

            let targetModality: 'IMAGE' | 'VIDEO' | 'AUDIO' = forceModality || this.globalActiveModality || 'IMAGE';
            if (forceModality) {
                this.globalActiveModality = forceModality === 'AUDIO' ? 'IMAGE' : forceModality;
            } else {
                const lowerModel = (this.selectedModel || '').toLowerCase();
                if (this.selectedNode?.type === 'tts') {
                    targetModality = 'AUDIO';
                } else if (
                    lowerModel.includes('audio') ||
                    lowerModel.includes('tts') ||
                    lowerModel.includes('speech')
                ) {
                    targetModality = 'AUDIO';
                } else if (
                    lowerModel.includes('video') ||
                    lowerModel.includes('kling') ||
                    lowerModel.includes('luma') ||
                    lowerModel.includes('runway') ||
                    lowerModel.includes('sora') ||
                    lowerModel.includes('haiper') ||
                    lowerModel.includes('wan') ||
                    lowerModel.includes('minimax') ||
                    lowerModel.includes('veo') ||
                    lowerModel.includes('hunyuan') ||
                    lowerModel.includes('doubao') ||
                    lowerModel.includes('seedance') ||
                    lowerModel.includes('magi-2') ||
                    lowerModel.includes('magi2')
                ) {
                    targetModality = 'VIDEO';
                } else if (
                    lowerModel.includes('image') ||
                    lowerModel.includes('dall-e')
                ) {
                    targetModality = 'IMAGE';
                } else {
                    targetModality = this.globalActiveModality || 'IMAGE';
                }
            }

            // Lấy các node scene
            let sceneNodes = [];
            if (
                !generateAll &&
                this.selectedNode &&
                (this.selectedNode.type === 'video' ||
                    this.selectedNode.type === 'storyboard' ||
                    this.selectedNode.type === 'tts')
            ) {
                sceneNodes = [this.selectedNode];
            } else if (generateAll) {
                sceneNodes = this.nodes.filter((n) => {
                    if (n.type !== 'video' && n.type !== 'storyboard')
                        return false;
                    if (n.data?.isGenerating)
                        return false;
                    if (targetModality === 'IMAGE' && n.data?.imageUrl)
                        return false;
                    return true;
                });
            }

            if (sceneNodes.length === 0) {
                const anyGenerating =
                    generateAll &&
                    this.nodes.some(
                        (n) =>
                            (n.type === 'video' || n.type === 'storyboard') &&
                            n.data?.isGenerating,
                    );
                if (anyGenerating) {
                    this.toastr.info(
                        'Các phân cảnh đang được tạo đồng loạt, vui lòng chờ hoàn tất!',
                    );
                } else {
                    this.toastr.warning(
                        generateAll
                            ? targetModality === 'IMAGE'
                                ? 'Tất cả các scene đều đã có hình ảnh, không có gì mới để tạo!'
                                : 'Không có scene nào sẵn sàng để tạo video!'
                            : 'Vui lòng chọn một scene cụ thể để tạo!',
                    );
                }
                return;
            }

            const prompts: string[] = [];
            const nodesMapping: any[] = [];
            const refImagesUrls: string[][] = [];
            const refImagesNames: (string | undefined)[][] = [];
            const sceneCharactersMeta: any[][] = [];
            const hasSceneBaseFrameAtZero: boolean[] = [];
            const userHasAttachedStartOrImage =
                !generateAll &&
                Array.isArray(this.attachedFiles) &&
                this.attachedFiles.some(
                    (f: any) =>
                        String(f?.mimeType || '').startsWith('image/') &&
                        f.referenceType !== 'END_FRAME' &&
                        f.referenceType !== 'CHARACTER',
                );
            const currentStyleSig = this.getProjectStyleSignature();
            const hasProjectStyleRefs = !!currentStyleSig;
            if (hasProjectStyleRefs) {
                const preStyleParts = await this.resolveProjectStyleRefParts();
                if (preStyleParts.length > 0) {
                    await this.ensureProjectStyleDescription(preStyleParts);
                }
            }
            const master = this.projectData?.masterPrompt
                ? this.projectData.masterPrompt.trim()
                : '';

            for (const n of sceneNodes) {
                let finalPrompt = '';

                let promptTextRaw =
                    n.data?.sceneData?.prompt ||
                    n.data?.sceneData?.visualPrompt ||
                    n.data?.sceneData?.imagePrompt ||
                    n.data?.prompt ||
                    n.data?.text ||
                    n.title ||
                    '';
                const fullSceneText = (
                    promptTextRaw +
                    ' ' +
                    (n.data?.text || '') +
                    ' ' +
                    (n.data?.sceneData?.script || '')
                ).toLowerCase();
                const autoMatchedChars = this.projectData?.characters
                    ? this.projectData.characters.filter(
                          (c: any) =>
                              c.name &&
                              fullSceneText.includes(c.name.toLowerCase()),
                      )
                    : [];
                const sceneChars: any[] = [];
                const seenCharKeys = new Set<string>();
                const pushUniqueChar = (c: any) => {
                    if (!c) return;
                    const key = String(c.name || c.avatarUrl || '').trim().toLowerCase();
                    if (!key || seenCharKeys.has(key)) return;
                    seenCharKeys.add(key);
                    sceneChars.push(c);
                };
                if (!generateAll || n === this.selectedNode) {
                    for (const ac of this.activeCharacters || []) {
                        pushUniqueChar(ac);
                    }
                }
                for (const mc of autoMatchedChars) {
                    pushUniqueChar(mc);
                }
                let sceneAvatars: string[] = [];
                let sceneAvatarNames: (string | undefined)[] = [];
                for (const c of sceneChars) {
                    const url =
                        c.avatarUrl ||
                        (c.avatarUrls && c.avatarUrls.length > 0
                            ? c.avatarUrls[0]
                            : null);
                    if (url) {
                        sceneAvatars.push(url);
                        sceneAvatarNames.push(c.name || undefined);
                    }
                }

                let pushedBaseFrame = false;
                const explicitUsePrevFrame =
                    !!n.data?.sceneData?.videos?.[0]?.usePreviousSceneFrame;
                const hasStaleUnstyledBaseFrame =
                    hasProjectStyleRefs &&
                    !explicitUsePrevFrame &&
                    n.data?.styleAppliedSig !== currentStyleSig;
                if (
                    targetModality === 'VIDEO' &&
                    !(userHasAttachedStartOrImage && n === sceneNodes[0]) &&
                    !hasStaleUnstyledBaseFrame
                ) {
                    const sceneImg =
                        n.data?.startFrameUrl ||
                        n.data?.originalSceneImageUrl ||
                        (!n.data?.isVideo
                            ? n.data?.imageUrl
                            : n.data?.sceneData?.originalImageUrl ||
                              n.data?.imageUrl) ||
                        n.data?.sceneData?.imageUrl ||
                        n.data?.thumbnailUrl;
                    if (sceneImg) {
                        sceneAvatars.unshift(sceneImg);
                        sceneAvatarNames.unshift(undefined);
                        pushedBaseFrame = true;
                    }
                }

                refImagesUrls.push(sceneAvatars);
                refImagesNames.push(sceneAvatarNames);
                sceneCharactersMeta.push(sceneChars);
                hasSceneBaseFrameAtZero.push(pushedBaseFrame);

                let promptText =
                    n.data?.sceneData?.prompt ||
                    n.data?.sceneData?.visualPrompt ||
                    n.data?.sceneData?.imagePrompt ||
                    n.data?.prompt ||
                    n.data?.text ||
                    n.title ||
                    '';
                // Loại bỏ các chữ rác nếu lỡ dính vào
                promptText = promptText
                    .replace(/Style:/g, '')
                    .replace(/Scene details:/g, '')
                    .trim();
                if (master && promptText.includes(master)) {
                    promptText = promptText.replace(master, '').trim();
                }

                // Xử lý xung đột prompt: Khi đã gắn ảnh phong cách HOẶC master prompt là hoạt hình,
                // loại bỏ các từ khóa người thật/live-action trong cả master lẫn prompt cảnh để tránh ghi đè ảnh mẫu.
                const lowerMaster = master.toLowerCase();
                let effectiveMaster = master;
                if (
                    hasProjectStyleRefs ||
                    lowerMaster.includes('3d') ||
                    lowerMaster.includes('hoạt hình') ||
                    lowerMaster.includes('anime') ||
                    lowerMaster.includes('comic') ||
                    lowerMaster.includes('illustration')
                ) {
                    promptText = this.stripConflictingLiveActionTokens(promptText);
                    if (hasProjectStyleRefs) {
                        effectiveMaster = this.stripConflictingLiveActionTokens(effectiveMaster);
                    }
                }

                let characterContext = '';
                if (sceneChars.length > 0) {
                    characterContext =
                        'Character reference: ' +
                        sceneChars
                            .map(
                                (c: any) =>
                                    c.name +
                                    (c.appearance
                                        ? ' (' + c.appearance + ')'
                                        : ''),
                            )
                            .join(', ') +
                        '. Keep exact body build, height, shoulder/torso width, limb thickness, face shape, and apparent age identical across all scenes.\n';
                }
                const anatomyLock = this.buildAsymmetricAnatomyLock(
                    `${characterContext} ${promptText}`,
                );

                finalPrompt = `${anatomyLock ? anatomyLock + '\n' : ''}${effectiveMaster ? (hasProjectStyleRefs ? 'Setting & mood (render strictly in the visual medium of the attached reference image): ' : 'Master Style: ') + effectiveMaster + '\n' : ''}${characterContext}Scene details: ${promptText}`;

                prompts.push(finalPrompt);
                nodesMapping.push(n);
            }

            let finalPrompts = prompts;
            const currentModelPreview =
                targetModality === 'VIDEO'
                    ? this.selectedVideoModel || this.selectedModel
                    : this.selectedModel;
            const useGoogleFlowForScene =
                this.isElectronEnv &&
                isGoogleFlowEnabled() &&
                targetModality !== 'AUDIO' &&
                (this.isGoogleFlowModel(currentModelPreview) ||
                    (!this.isMitomAiEnabled &&
                        currentModelPreview !== 'Local ComfyUI'));
            // Google Flow dùng chung 1 WebView nên chạy tuần tự từng cảnh thay vì đồng loạt
            const isConcurrentBatchVideo =
                generateAll &&
                targetModality === 'VIDEO' &&
                !useGoogleFlowForScene;
            this.beginPromptJob();

            if (isConcurrentBatchVideo) {
                for (const targetNode of nodesMapping) {
                    if (!targetNode.data) targetNode.data = {};
                    targetNode.data.isGenerating = true;
                }
            }
            this.cdr.detectChanges();

            this.toastr.info(
                useGoogleFlowForScene
                    ? targetModality === 'VIDEO'
                        ? `Đang dựng video bằng Google Flow cho ${finalPrompts.length} phân cảnh...`
                        : `Đang tạo hình ảnh bằng Google Flow cho ${finalPrompts.length} phân cảnh...`
                    : isConcurrentBatchVideo
                      ? `Đang đồng loạt tạo video cho ${finalPrompts.length} phân cảnh cùng lúc...`
                      : `Đang gửi ${finalPrompts.length} prompts lên server vẽ...`,
            );
            try {
                const ratio = this.projectData?.aspectRatio || '16:9';
                const currentModel = currentModelPreview;
                if (
                    useGoogleFlowForScene ||
                    (currentModel && currentModel !== 'Local ComfyUI')
                ) {
                    let completedScenesCount = 0;
                    const processSingleScene = async (
                        i: number,
                    ): Promise<void> => {
                        try {
                            if (!nodesMapping[i].data) {
                                nodesMapping[i].data = {};
                            }
                            let requestParts: any[] = [
                                { text: finalPrompts[i] },
                            ];
                            if (
                                refImagesUrls[i] &&
                                refImagesUrls[i].length > 0
                            ) {
                                for (
                                    let imgIdx = 0;
                                    imgIdx < refImagesUrls[i].length;
                                    imgIdx++
                                ) {
                                    const url = refImagesUrls[i][imgIdx];
                                    try {
                                        const base64Data =
                                            await this.getBase64FromImageUrl(
                                                url,
                                            );
                                        let rType = 'CHARACTER_REFERENCE';
                                        if (
                                            targetModality === 'VIDEO' &&
                                            imgIdx === 0 &&
                                            hasSceneBaseFrameAtZero[i]
                                        ) {
                                            rType = 'START_FRAME';
                                        }
                                        requestParts.push({
                                            inlineData: {
                                                data: base64Data,
                                                mimeType: 'image/png',
                                            },
                                            referenceType: rType,
                                            characterName:
                                                refImagesNames[i]?.[imgIdx],
                                        } as any);
                                    } catch (e) {
                                        console.error(
                                            'Không thể load ảnh nhân vật reference:',
                                            e,
                                        );
                                    }
                                }
                            }

                            // Nếu bật kế thừa khung hình cảnh trước, thêm ảnh đó vào prompt cho Gemini (Image-to-Image / Context)
                            if (
                                nodesMapping[i].data?.sceneData?.videos?.[0]
                                    ?.usePreviousSceneFrame
                            ) {
                                try {
                                    let prevNode = null;
                                    const incomingConnection =
                                        this.connections.find(
                                            (c) =>
                                                c.toNode === nodesMapping[i].id,
                                        );
                                    if (incomingConnection) {
                                        prevNode = this.nodes.find(
                                            (n) =>
                                                n.id ===
                                                incomingConnection.fromNode,
                                        );
                                    }
                                    if (
                                        !prevNode ||
                                        prevNode.type !== 'video'
                                    ) {
                                        prevNode = this.nodes.find(
                                            (x) =>
                                                x.type === 'video' &&
                                                x.data?.sceneIndex ===
                                                    nodesMapping[i].data
                                                        .sceneIndex -
                                                        1,
                                        );
                                    }
                                    let previousUrl =
                                        prevNode?.data?.imageUrl ||
                                        prevNode?.data?.thumbnailUrl;

                                    // Nếu cảnh trước là video, ưu tiên gọi extractLastFrameFromVideoUrl
                                    let previousVideoUrl =
                                        prevNode?.data?.videoUrl ||
                                        prevNode?.data?.sceneData?.videos?.[0]
                                            ?.videoUrl;
                                    if (previousVideoUrl) {
                                        try {
                                            const extracted =
                                                await this.extractLastFrameFromVideoUrl(
                                                    previousVideoUrl,
                                                    prevNode?.id,
                                                );
                                            if (extracted) {
                                                previousUrl = extracted;
                                            }
                                        } catch (extractErr) {
                                            console.warn(
                                                '[submitPrompt] Không thể trích xuất last frame từ video trước, dùng fallback ảnh:',
                                                extractErr,
                                            );
                                        }
                                    }

                                    if (previousUrl) {
                                        const base64Data =
                                            await this.getBase64FromImageUrl(
                                                previousUrl,
                                            );
                                        // Loại bỏ START_FRAME cũ (nếu có) để frame cuối cảnh trước luôn được ưu tiên tuyệt đối
                                        requestParts = requestParts.filter(
                                            (p: any) =>
                                                p?.referenceType !== 'START_FRAME',
                                        );
                                        requestParts.push({
                                            inlineData: {
                                                data: base64Data,
                                                mimeType: 'image/png',
                                            },
                                            referenceType: 'START_FRAME',
                                        } as any);

                                        // Ensure the constraint is in the text prompt
                                        if (
                                            !requestParts[0].text.includes(
                                                'Seamless continuous motion from previous frame',
                                            )
                                        ) {
                                            requestParts[0].text +=
                                                '\n\n[MANDATORY: Seamless continuous motion from previous frame. NO teleportation. NO cuts.]';
                                        }
                                    }
                                } catch (e) {
                                    console.error(
                                        'Không thể load ảnh kế thừa frame cuối:',
                                        e,
                                    );
                                }
                            }

                            let attachedAudioFileName = '';
                            let attachedAudioDurationSec = 0;
                            if (
                                !generateAll &&
                                i === 0 &&
                                this.attachedFiles &&
                                this.attachedFiles.length > 0
                            ) {
                                let hasPromotedStartFrame = requestParts.some(
                                    (p: any) =>
                                        p?.referenceType === 'START_FRAME',
                                );
                                for (const attachedFile of this.attachedFiles) {
                                    if (
                                        attachedFile.base64 &&
                                        attachedFile.mimeType
                                    ) {
                                        const isAudioAtt =
                                            attachedFile.referenceType ===
                                                'REFERENCE_AUDIO' ||
                                            attachedFile.mimeType.startsWith(
                                                'audio/',
                                            );
                                        const isVideoAtt =
                                            attachedFile.mimeType.startsWith(
                                                'video/',
                                            );
                                        const isImageAtt =
                                            attachedFile.mimeType.startsWith(
                                                'image/',
                                            );

                                        if (isAudioAtt) {
                                            attachedAudioFileName =
                                                attachedFile.file?.name || '';
                                            attachedAudioDurationSec =
                                                Number(
                                                    attachedFile.durationSec,
                                                ) || 0;
                                        }

                                        let resolvedAttRefType =
                                            attachedFile.referenceType;
                                        if (isAudioAtt) {
                                            resolvedAttRefType =
                                                'REFERENCE_AUDIO';
                                        } else if (isVideoAtt) {
                                            resolvedAttRefType =
                                                resolvedAttRefType ||
                                                'REFERENCE_VIDEO';
                                        } else if (
                                            isImageAtt &&
                                            targetModality === 'VIDEO' &&
                                            (resolvedAttRefType ===
                                                'START_FRAME' ||
                                                ((!resolvedAttRefType ||
                                                    resolvedAttRefType ===
                                                        'image') &&
                                                    !hasPromotedStartFrame))
                                        ) {
                                            resolvedAttRefType = 'START_FRAME';
                                            hasPromotedStartFrame = true;
                                            // Lưu luôn ảnh Frame đầu vào node để lần tạo lại kế tiếp vẫn giữ đúng Frame 0
                                            await this.persistStartFrameForScene(
                                                nodesMapping[i],
                                                attachedFile.url,
                                                attachedFile.base64,
                                                attachedFile.mimeType,
                                            );
                                        }

                                        requestParts.push({
                                            inlineData: {
                                                data: attachedFile.base64,
                                                mimeType: attachedFile.mimeType,
                                            },
                                            referenceType: resolvedAttRefType,
                                        } as any);
                                    }
                                }
                            }

                            const sceneStyleParts = await this.resolveProjectStyleRefParts();
                            if (sceneStyleParts.length > 0) {
                                if (
                                    !requestParts[0].text.includes(
                                        'GLOBAL STYLE AUTHORITY',
                                    )
                                ) {
                                    requestParts[0].text =
                                        `[GLOBAL STYLE AUTHORITY: Strictly match the exact visual art style, rendering medium, linework/brushwork, color palette, shading, texture, and lighting mood of the attached STYLE reference image(s) across the entire video. Do NOT copy unrelated subjects from the style image — apply its visual style to this scene and its characters.]\n\n${requestParts[0].text}`;
                                }
                                for (const sp of sceneStyleParts) {
                                    requestParts.push(sp as any);
                                }
                            }

                            const hasInlineAudioPart = requestParts.some(
                                (p: any) =>
                                    p?.referenceType === 'REFERENCE_AUDIO' ||
                                    String(p?.inlineData?.mimeType || '')
                                        .toLowerCase()
                                        .startsWith('audio/'),
                            );
                            const isSceneAvatarActive =
                                targetModality === 'VIDEO' &&
                                (this.isAiAvatarEnabled(nodesMapping[i]) ||
                                    hasInlineAudioPart);
                            const sceneAudioInfo = isSceneAvatarActive
                                ? this.getConnectedSceneAudioSources(
                                      nodesMapping[i],
                                  )
                                : {
                                      urls: [],
                                      label: '',
                                      durationSec: 0,
                                      fromSceneSubtitles: false,
                                  };

                            const effectiveAvatarAudioDur =
                                attachedAudioDurationSec > 0
                                    ? attachedAudioDurationSec
                                    : sceneAudioInfo.durationSec;
                            const avatarDialogueText = isSceneAvatarActive
                                ? this.resolveAvatarDialogueText(
                                      nodesMapping[i],
                                      attachedAudioFileName ||
                                          nodesMapping[i]?.data
                                              ?.avatarAudioName ||
                                          '',
                                  )
                                : '';

                            if (isSceneAvatarActive) {
                                if (
                                    !hasInlineAudioPart &&
                                    sceneAudioInfo.urls.length > 0
                                ) {
                                    for (const aUrl of sceneAudioInfo.urls) {
                                        requestParts.push({
                                            audioUrl: aUrl,
                                            referenceType: 'REFERENCE_AUDIO',
                                        } as any);
                                    }
                                }

                                const hasAnyAudioForAvatar =
                                    hasInlineAudioPart ||
                                    sceneAudioInfo.urls.length > 0;
                                if (!hasAnyAudioForAvatar) {
                                    throw new Error(
                                        'Chưa có tệp giọng đọc (.mp3 / .wav) hoặc node thoại nối vào cảnh để chạy chế độ AI Avatar.',
                                    );
                                }

                                const hasAnyCharacterOrFrameImg =
                                    requestParts.some(
                                        (p: any) =>
                                            p?.inlineData?.data &&
                                            !String(
                                                p.inlineData.mimeType || '',
                                            )
                                                .toLowerCase()
                                                .startsWith('audio/') &&
                                            !String(
                                                p.inlineData.mimeType || '',
                                            )
                                                .toLowerCase()
                                                .startsWith('video/'),
                                    );
                                if (!hasAnyCharacterOrFrameImg) {
                                    throw new Error(
                                        'Cần có ít nhất 1 hình ảnh nhân vật (chọn Nhân vật hoặc gắn Frame đầu / Hình ảnh) để tạo AI Avatar.',
                                    );
                                }
                            }

                            if (requestParts.length > 1) {
                                const textPart = requestParts[0];
                                const mediaParts = requestParts.slice(1);
                                mediaParts.sort((a, b) => {
                                    const rank = (type: string) => {
                                        if (type === 'START_FRAME') return 1;
                                        if (type === 'END_FRAME') return 2;
                                        if (type === 'STORYBOARD') return 3;
                                        if (type === 'REFERENCE_AUDIO')
                                            return 5;
                                        return 4; // CHARACTER and others
                                    };
                                    return (
                                        rank(a.referenceType) -
                                        rank(b.referenceType)
                                    );
                                });
                                requestParts = [textPart, ...mediaParts];
                            }

                            nodesMapping[i].data.isGenerating = true;
                            this.cdr.detectChanges();

                            let nodeDuration =
                                Number(
                                    nodesMapping[i].data?.sceneData
                                        ?.forcedDuration,
                                ) ||
                                Number(
                                    nodesMapping[i].data?.sceneData?.videos?.[0]
                                        ?.duration,
                                ) ||
                                5;
                            if (
                                isSceneAvatarActive &&
                                effectiveAvatarAudioDur > 0
                            ) {
                                nodeDuration = Math.max(
                                    4,
                                    Math.ceil(effectiveAvatarAudioDur),
                                );
                            }
                            const effectiveSceneModel =
                                isSceneAvatarActive &&
                                !currentModel.toLowerCase().includes('seedance-2') &&
                                !currentModel.toLowerCase().includes('magi-2') &&
                                !currentModel.toLowerCase().includes('magi2')
                                    ? 'doubao-seedance-2-5-260628-global'
                                    : currentModel;
                            const nodeRatio =
                                nodesMapping[i]?.data?.aspectRatio ||
                                nodesMapping[i]?.data?.sceneData?.aspectRatio ||
                                this.projectData?.aspectRatio ||
                                '16:9';
                            const nodeResolution =
                                nodesMapping[i]?.data?.resolution ||
                                nodesMapping[i]?.data?.sceneData?.videos?.[0]
                                    ?.resolution ||
                                nodesMapping[i]?.data?.sceneData?.resolution ||
                                this.projectData?.resolution ||
                                this.projectData?.settings?.resolution ||
                                '720p';

                            let response: any;
                            if (useGoogleFlowForScene) {
                                const { projectKey, projectName } =
                                    this.getFlowProjectMeta();
                                const savedProj =
                                    this.googleFlowService.getSavedProjectInfo(
                                        projectKey,
                                        projectName,
                                    );
                                const scenePromptText = String(
                                    requestParts[0]?.text || finalPrompts[i] || '',
                                )
                                    .replace(/\s*--ar\s+\S+/gi, '')
                                    .trim();
                                const startFrameParts = requestParts.filter(
                                    (p: any) =>
                                        p?.referenceType === 'START_FRAME' &&
                                        p?.inlineData?.data &&
                                        String(p.inlineData.mimeType || '').startsWith(
                                            'image/',
                                        ),
                                );
                                const styleRefParts = requestParts.filter(
                                    (p: any) =>
                                        p?.referenceType === 'STYLE' &&
                                        p?.inlineData?.data &&
                                        String(p.inlineData.mimeType || '').startsWith(
                                            'image/',
                                        ),
                                );
                                const otherImageParts = requestParts.filter(
                                    (p: any) =>
                                        p?.referenceType !== 'START_FRAME' &&
                                        p?.referenceType !== 'STYLE' &&
                                        p?.inlineData?.data &&
                                        String(p.inlineData.mimeType || '').startsWith(
                                            'image/',
                                        ),
                                );

                                const mapFlowRefPart = (p: any, idx: number): FlowReferenceImageInput => {
                                    const rType = String(p.referenceType || '').toUpperCase();
                                    const role: FlowReferenceImageInput['role'] =
                                        rType === 'STYLE'
                                            ? 'style'
                                            : rType === 'CONTINUITY'
                                              ? 'continuity'
                                              : rType === 'START_FRAME'
                                                ? 'start_frame'
                                                : rType === 'CHARACTER_REFERENCE' || rType === 'CHARACTER' || !!p.characterName
                                                  ? 'character'
                                                  : 'reference';
                                    return {
                                        base64: this.extractCleanBase64(p.inlineData.data),
                                        mimeType: p.inlineData.mimeType || 'image/png',
                                        fileName: p.fileName || p.characterName || `scene_ref_${idx + 1}.png`,
                                        role,
                                        label: p.characterName || p.fileName || undefined,
                                    };
                                };
                                const continuityAnchorRef = await this.buildProjectContinuityAnchorRef(
                                    nodesMapping[i],
                                    currentStyleSig,
                                );
                                const projectStyleDescription =
                                    styleRefParts.length > 0
                                        ? await this.ensureProjectStyleDescription(
                                              styleRefParts,
                                          )
                                        : '';

                                if (targetModality === 'IMAGE') {
                                    const flowImgRefs: FlowReferenceImageInput[] = [
                                        ...startFrameParts.map(mapFlowRefPart),
                                        ...styleRefParts.slice(0, 2).map(mapFlowRefPart),
                                        ...(continuityAnchorRef ? [continuityAnchorRef] : []),
                                        ...otherImageParts.map(mapFlowRefPart),
                                    ]
                                        .slice(0, 6)
                                        .filter((r) => !!r.base64);

                                    const flowChars = this.buildFlowCharacterProfiles(
                                        sceneCharactersMeta[i] || [],
                                        otherImageParts,
                                    );
                                    const flowImg =
                                        await this.googleFlowService.generateImage({
                                            prompt: scenePromptText,
                                            aspectRatio:
                                                this.resolveFlowImageAspectRatio(
                                                    nodeRatio,
                                                ),
                                            referenceImages: flowImgRefs,
                                            characters: flowChars,
                                            styleDescription: projectStyleDescription,
                                            projectKey,
                                            projectName,
                                            savedProjectUrl:
                                                this.projectData?.flowProjectUrl ||
                                                savedProj?.url ||
                                                undefined,
                                        });
                                    if (flowImg?.projectUrl && this.projectData) {
                                        this.projectData.flowProjectUrl =
                                            flowImg.projectUrl;
                                    }
                                    const imgB64 =
                                        flowImg?.base64 ||
                                        this.extractCleanBase64(
                                            flowImg?.dataUrl,
                                        );
                                    response = {
                                        candidates: [
                                            {
                                                content: {
                                                    parts: imgB64
                                                        ? [
                                                              {
                                                                  inlineData: {
                                                                      data: imgB64,
                                                                      mimeType:
                                                                          flowImg?.mimeType ||
                                                                          'image/png',
                                                                  },
                                                              },
                                                          ]
                                                        : [],
                                                },
                                            },
                                        ],
                                    };
                                } else {
                                    let videoSubMode: 'frames' | 'ingredients' =
                                        'frames';
                                    let flowVidRefs: FlowReferenceImageInput[] = [];
                                    const flowChars = this.buildFlowCharacterProfiles(
                                        sceneCharactersMeta[i] || [],
                                        otherImageParts,
                                    );
                                    const explicitUsePrevFrameForNode =
                                        !!nodesMapping[i].data?.sceneData?.videos?.[0]?.usePreviousSceneFrame;
                                    const hasConsistentStartFrame =
                                        startFrameParts.length > 0 &&
                                        (explicitUsePrevFrameForNode ||
                                            !hasProjectStyleRefs ||
                                            nodesMapping[i].data?.styleAppliedSig === currentStyleSig);
                                    const shouldGenerateLockedKeyframeFirst =
                                        !isSceneAvatarActive &&
                                        !hasConsistentStartFrame &&
                                        !explicitUsePrevFrameForNode &&
                                        (styleRefParts.length > 0 || otherImageParts.length > 0);

                                    if (hasConsistentStartFrame) {
                                        videoSubMode = 'frames';
                                        const sf = startFrameParts[0];
                                        const sfB64 = this.extractCleanBase64(
                                            sf.inlineData.data,
                                        );
                                        if (sfB64) {
                                            flowVidRefs = [
                                                {
                                                    base64: sfB64,
                                                    mimeType:
                                                        sf.inlineData.mimeType ||
                                                        'image/png',
                                                    fileName: 'start_frame.png',
                                                    role: 'start_frame',
                                                    label: 'Start Frame',
                                                },
                                            ];
                                        }
                                    } else if (shouldGenerateLockedKeyframeFirst) {
                                        const sceneLabel =
                                            nodesMapping[i]?.title || `cảnh ${i + 1}`;
                                        try {
                                            this.toastr.info(
                                                `Bước 1/2: Đang khóa ảnh khung hình chuẩn (phong cách & tỷ lệ nhân vật) cho ${sceneLabel}...`,
                                            );
                                            const keyframeRefs: FlowReferenceImageInput[] = [
                                                ...styleRefParts.slice(0, 2).map(mapFlowRefPart),
                                                ...(continuityAnchorRef ? [continuityAnchorRef] : []),
                                                ...otherImageParts.map(mapFlowRefPart),
                                            ]
                                                .slice(0, 6)
                                                .filter((r) => !!r.base64);
                                            const keyframeImg =
                                                await this.googleFlowService.generateImage({
                                                    prompt: scenePromptText,
                                                    aspectRatio:
                                                        this.resolveFlowVideoAspectRatio(
                                                            nodeRatio,
                                                        ),
                                                    referenceImages: keyframeRefs,
                                                    characters: flowChars,
                                                    styleDescription: projectStyleDescription,
                                                    projectKey,
                                                    projectName,
                                                    savedProjectUrl:
                                                        this.projectData?.flowProjectUrl ||
                                                        savedProj?.url ||
                                                        undefined,
                                                });
                                            if (keyframeImg?.projectUrl && this.projectData) {
                                                this.projectData.flowProjectUrl =
                                                    keyframeImg.projectUrl;
                                            }
                                            const kfB64 =
                                                keyframeImg?.base64 ||
                                                this.extractCleanBase64(keyframeImg?.dataUrl);
                                            if (!kfB64) {
                                                throw new Error('Google Flow không trả về ảnh khung hình khóa.');
                                            }
                                            const kfMime = keyframeImg?.mimeType || 'image/png';
                                            await this.persistStartFrameForScene(
                                                nodesMapping[i],
                                                keyframeImg?.dataUrl || `data:${kfMime};base64,${kfB64}`,
                                                kfB64,
                                                kfMime,
                                            );
                                            nodesMapping[i].data.styleAppliedSig = currentStyleSig;
                                            this.saveProject(true);
                                            videoSubMode = 'frames';
                                            flowVidRefs = [
                                                {
                                                    base64: kfB64,
                                                    mimeType: kfMime,
                                                    fileName: 'start_frame.png',
                                                    role: 'start_frame',
                                                    label: 'Start Frame',
                                                },
                                            ];
                                            this.toastr.info(
                                                `Bước 2/2: Đang dựng video từ ảnh khung hình đã khóa cho ${sceneLabel}...`,
                                            );
                                        } catch (kfErr: any) {
                                            const kfMsg = String(kfErr?.message || kfErr || '');
                                            if (
                                                /đã hủy|chưa đăng nhập|hết hạn|http 401|recaptcha|xác minh/i.test(
                                                    kfMsg,
                                                )
                                            ) {
                                                throw kfErr;
                                            }
                                            console.warn(
                                                '[NodeEditor] Không tạo được keyframe khóa trước video, fallback sang ingredients kèm continuity anchor:',
                                                kfErr,
                                            );
                                            this.toastr.warning(
                                                `Không tạo được ảnh khung hình khóa trước cho ${sceneLabel}, chuyển sang dựng trực tiếp kèm neo đồng nhất.`,
                                            );
                                            videoSubMode = 'ingredients';
                                            flowVidRefs = [
                                                ...styleRefParts.slice(0, 1).map(mapFlowRefPart),
                                                ...(continuityAnchorRef ? [continuityAnchorRef] : []),
                                                ...otherImageParts.map(mapFlowRefPart),
                                            ]
                                                .slice(0, 3)
                                                .filter((r) => !!r.base64);
                                        }
                                    } else if (styleRefParts.length > 0 || otherImageParts.length > 0) {
                                        videoSubMode = 'ingredients';
                                        flowVidRefs = [
                                            ...styleRefParts.slice(0, 1).map(mapFlowRefPart),
                                            ...(continuityAnchorRef ? [continuityAnchorRef] : []),
                                            ...otherImageParts.map(mapFlowRefPart),
                                        ]
                                            .slice(0, 3)
                                            .filter((r) => !!r.base64);
                                    }

                                    const effectiveVideoPromptText =
                                        videoSubMode === 'frames'
                                            ? this.stripMasterStyleForLockedFrame(
                                                  scenePromptText,
                                                  hasProjectStyleRefs,
                                              )
                                            : hasProjectStyleRefs
                                              ? this.stripConflictingLiveActionTokens(
                                                    scenePromptText,
                                                )
                                              : scenePromptText;
                                    const flowVid =
                                        await this.googleFlowService.generateVideo({
                                            prompt: effectiveVideoPromptText,
                                            aspectRatio:
                                                this.resolveFlowVideoAspectRatio(
                                                    nodeRatio,
                                                ),
                                            durationSec: nodeDuration,
                                            voiceName:
                                                this.resolveActiveFlowVoiceForScene(
                                                    effectiveVideoPromptText,
                                                ),
                                            referenceImages: flowVidRefs,
                                            characters: flowChars,
                                            styleDescription: projectStyleDescription,
                                            videoSubMode,
                                            projectKey,
                                            projectName,
                                            savedProjectUrl:
                                                this.projectData?.flowProjectUrl ||
                                                savedProj?.url ||
                                                undefined,
                                        });
                                    if (flowVid?.projectUrl && this.projectData) {
                                        this.projectData.flowProjectUrl =
                                            flowVid.projectUrl;
                                    }
                                    if (flowVid?.voiceMessage) {
                                        this.toastr.warning(flowVid.voiceMessage);
                                    }
                                    if (
                                        flowVid?.durationSec &&
                                        nodeDuration > 0 &&
                                        Math.abs(
                                            Number(flowVid.durationSec) -
                                                nodeDuration,
                                        ) > 0.5 &&
                                        Number(flowVid.durationSec) <
                                            nodeDuration
                                    ) {
                                        this.toastr.warning(
                                            flowVid.durationMessage ||
                                                `Google Flow trả về ${this.formatSceneDurationValue(flowVid.durationSec)}s thay vì ${this.formatSceneDurationValue(nodeDuration)}s (có thể vượt giới hạn của tài khoản/model hiện tại trên Flow).`,
                                        );
                                    }
                                    const vidB64 = await this.readFlowVideoBase64(
                                        flowVid?.localPath,
                                        flowVid?.videoUrl,
                                    );
                                    if (!vidB64) {
                                        throw new Error(
                                            'Google Flow không trả về dữ liệu video hợp lệ.',
                                        );
                                    }
                                    response = {
                                        video: {
                                            base64: vidB64,
                                            url: flowVid?.videoUrl || '',
                                            duration: Number(
                                                flowVid?.durationSec || 0,
                                            ),
                                        },
                                    };
                                }
                            } else {
                                response =
                                    await this.genaiService.generateContent({
                                        model: effectiveSceneModel,
                                        contents: [
                                            { role: 'user', parts: requestParts },
                                        ],
                                        config: {
                                            aspectRatio: nodeRatio,
                                            duration: nodeDuration,
                                            resolution: nodeResolution,
                                            avatarDialogueText:
                                                avatarDialogueText || undefined,
                                            responseModalities: [targetModality],
                                            bypassModelOverride: true,
                                        } as any,
                                    });
                            }

                            const username =
                                this.projectData?.username || 'anonymous';
                            const projectUuid =
                                this.uuid ||
                                this.projectData?.uuid ||
                                'default';

                            if (targetModality === 'IMAGE') {
                                const base64Data =
                                    await this.extractBase64FromResponse(
                                        response,
                                    );

                                if (base64Data) {
                                    let localPath = '';
                                    const fileName = `scene_${nodesMapping[i].id}_${Date.now()}.png`;

                                    if (Capacitor.isNativePlatform()) {
                                        try {
                                            let pureImgB64 = base64Data;
                                            if (pureImgB64.startsWith('data:')) {
                                                pureImgB64 = pureImgB64.split(',')[1] || pureImgB64;
                                            }
                                            const writeRes = await Filesystem.writeFile({
                                                path: fileName,
                                                data: pureImgB64,
                                                directory: Directory.Data,
                                                recursive: true,
                                            });
                                            if (writeRes && writeRes.uri) {
                                                localPath = Capacitor.convertFileSrc(writeRes.uri);
                                            }
                                        } catch (capErr) {
                                            console.warn('[NodeEditor] Lưu ảnh vào Capacitor Filesystem thất bại:', capErr);
                                        }
                                    }

                                    if (!localPath && electron && electron.saveBase64) {
                                        const saveResult =
                                            await electron.saveBase64({
                                                base64: base64Data,
                                                fileName: fileName,
                                                folder: 'storyboards',
                                                username: username,
                                                customDir: `tts/${username}/${projectUuid}`,
                                            });

                                        if (saveResult && saveResult.success) {
                                            localPath = `file://${saveResult.path.replace(/\\/g, '/')}`;
                                        }
                                    }
                                    if (!localPath) {
                                        try {
                                            const cdnUrl = await this.genaiService.uploadBase64ToCdn(
                                                base64Data,
                                                fileName,
                                                'storyboards'
                                            );
                                            localPath = cdnUrl || `data:image/png;base64,${base64Data}`;
                                        } catch (e) {
                                            localPath = `data:image/png;base64,${base64Data}`;
                                        }
                                    }

                                    if (localPath) {
                                        nodesMapping[i].data.imageUrl =
                                            localPath;
                                        nodesMapping[
                                            i
                                        ].data.originalSceneImageUrl =
                                            localPath;
                                        nodesMapping[i].data.startFrameUrl =
                                            localPath;
                                        nodesMapping[i].data.isVideo = false;
                                        nodesMapping[i].data.videoUrl = null;
                                        nodesMapping[i].data.styleAppliedSig =
                                            currentStyleSig;

                                        if (nodesMapping[i].data.sceneData) {
                                            nodesMapping[
                                                i
                                            ].data.sceneData.imageUrl =
                                                localPath;
                                            nodesMapping[
                                                i
                                            ].data.sceneData.originalImageUrl =
                                                localPath;
                                            if (
                                                nodesMapping[i].data.sceneData
                                                    .videos
                                            ) {
                                                nodesMapping[
                                                    i
                                                ].data.sceneData.videos[0].videoUrl =
                                                    null;
                                                nodesMapping[
                                                    i
                                                ].data.sceneData.videos[0].imageUrl =
                                                    localPath;
                                            }
                                        }

                                        const sIdx = nodesMapping[i].data?.sceneIndex;
                                        if (sIdx !== undefined && sIdx !== null && this.projectData?.scenes?.[sIdx]) {
                                            this.projectData.scenes[sIdx].imageUrl = localPath;
                                            if (this.projectData.scenes[sIdx].videos && this.projectData.scenes[sIdx].videos.length > 0) {
                                                this.projectData.scenes[sIdx].videos[0].videoUrl = null;
                                                this.projectData.scenes[sIdx].videos[0].imageUrl = localPath;
                                            }
                                        }

                                        if (electron && electron.createThumbnail && localPath.startsWith('file://')) {
                                            try {
                                                const sourcePath = localPath.replace('file://', '');
                                                const thumbPath =
                                                    sourcePath.replace(
                                                        '.png',
                                                        '_thumb.jpg',
                                                    );
                                                await electron.createThumbnail({
                                                    source: sourcePath,
                                                    target: thumbPath,
                                                    width: 200,
                                                });
                                                nodesMapping[
                                                    i
                                                ].data.thumbnailUrl =
                                                    `file://${thumbPath.replace(/\\/g, '/')}`;
                                            } catch (e) {
                                                console.error(
                                                    'Thumbnail error',
                                                    e,
                                                );
                                            }
                                        }
                                    }
                                }
                            } else if (targetModality === 'VIDEO') {
                                let videoUrl =
                                    (response as any)?.video?.url ||
                                    (response as any)?.candidates?.[0]?.content
                                        ?.parts?.[0]?.videoUrl;
                                let videoBase64 = (response as any)?.video
                                    ?.base64;

                                let finalVideoUrl = null;
                                const videoFileName = `scene_${nodesMapping[i].id}_${Date.now()}.mp4`;

                                if (videoBase64) {
                                    let pureBase64 = videoBase64;
                                    if (pureBase64.startsWith('data:')) {
                                        pureBase64 = pureBase64.split(',')[1] || pureBase64;
                                    }

                                    // 1. Nếu đang chạy trong Capacitor (iOS/iPadOS), ghi vào Filesystem bộ nhớ Data
                                    if (Capacitor.isNativePlatform()) {
                                        try {
                                            const writeRes = await Filesystem.writeFile({
                                                path: videoFileName,
                                                data: pureBase64,
                                                directory: Directory.Data,
                                                recursive: true,
                                            });
                                            if (writeRes && writeRes.uri) {
                                                finalVideoUrl = Capacitor.convertFileSrc(writeRes.uri);
                                            }
                                        } catch (capErr) {
                                            console.warn('[NodeEditor] Lưu video vào Capacitor Filesystem thất bại:', capErr);
                                        }
                                    }

                                    // 2. Nếu đang chạy trong Electron Desktop
                                    if (!finalVideoUrl && electron && electron.saveBase64) {
                                        const saveResult =
                                            await electron.saveBase64({
                                                base64: videoBase64,
                                                fileName: videoFileName,
                                                folder: 'videos',
                                                username: username,
                                                customDir: `tts/${username}/${projectUuid}`,
                                            });
                                        if (saveResult && saveResult.success) {
                                            finalVideoUrl = `file://${saveResult.path.replace(/\\/g, '/')}`;
                                        }
                                    }

                                    // 3. Fallback CDN / URL
                                    if (!finalVideoUrl && videoUrl) {
                                        finalVideoUrl = videoUrl;
                                    }
                                    if (!finalVideoUrl) {
                                        try {
                                            const cdnUrl = await this.genaiService.uploadBase64ToCdn(
                                                videoBase64,
                                                videoFileName,
                                                'videos'
                                            );
                                            finalVideoUrl = cdnUrl || `data:video/mp4;base64,${videoBase64}`;
                                        } catch (e) {
                                            finalVideoUrl = `data:video/mp4;base64,${videoBase64}`;
                                        }
                                    }
                                } else if (videoUrl) {
                                    // Trường hợp AI trả về trực tiếp videoUrl (không có base64) trên iOS/iPad
                                    if (Capacitor.isNativePlatform()) {
                                        try {
                                            const fetchRes = await fetch(videoUrl);
                                            if (fetchRes.ok) {
                                                const blob = await fetchRes.blob();
                                                const reader = new FileReader();
                                                const b64Data = await new Promise<string>((res, rej) => {
                                                    reader.onloadend = () => {
                                                        const resultStr = reader.result as string;
                                                        res(resultStr.includes(',') ? resultStr.split(',')[1] : resultStr);
                                                    };
                                                    reader.onerror = rej;
                                                    reader.readAsDataURL(blob);
                                                });
                                                if (b64Data) {
                                                    const writeRes = await Filesystem.writeFile({
                                                        path: videoFileName,
                                                        data: b64Data,
                                                        directory: Directory.Data,
                                                        recursive: true,
                                                    });
                                                    if (writeRes && writeRes.uri) {
                                                        finalVideoUrl = Capacitor.convertFileSrc(writeRes.uri);
                                                    }
                                                }
                                            }
                                        } catch (dlErr) {
                                            console.warn('[NodeEditor] Tải và lưu videoUrl vào Filesystem thất bại:', dlErr);
                                        }
                                    }
                                    if (!finalVideoUrl) {
                                        finalVideoUrl = videoUrl;
                                    }
                                }

                                if (finalVideoUrl) {
                                    // Bảo lưu ảnh gốc của phân cảnh trước khi ghi đè thumbnail trích từ video
                                    if (
                                        !nodesMapping[i].data
                                            .originalSceneImageUrl &&
                                        nodesMapping[i].data.imageUrl &&
                                        !nodesMapping[i].data.isVideo
                                    ) {
                                        nodesMapping[
                                            i
                                        ].data.originalSceneImageUrl =
                                            nodesMapping[i].data.imageUrl;
                                    }

                                    const generatedVideoDur = Number(
                                        (response as any)?.video?.duration || 0,
                                    );
                                    nodesMapping[i].data.videoUrl =
                                        finalVideoUrl;
                                    nodesMapping[i].data.isVideo = true;
                                    nodesMapping[i].data.videoStart = 0;
                                    if (
                                        hasProjectStyleRefs ||
                                        nodesMapping[i].data.styleAppliedSig === undefined
                                    ) {
                                        nodesMapping[i].data.styleAppliedSig =
                                            currentStyleSig;
                                    }
                                    if (generatedVideoDur > 0) {
                                        nodesMapping[i].data.videoEnd =
                                            generatedVideoDur;
                                        nodesMapping[i].data.totalDuration =
                                            generatedVideoDur;
                                        nodesMapping[i].data._lastLoadedVideoUrl =
                                            finalVideoUrl;
                                        nodesMapping[i].subtitle =
                                            Number.isInteger(generatedVideoDur)
                                                ? `${generatedVideoDur}s`
                                                : `${generatedVideoDur.toFixed(1)}s`;
                                    } else {
                                        // Chưa đọc được duration từ Flow -> để onVideoLoadedMetadata đọc độ dài thật từ file MP4
                                        delete nodesMapping[i].data.videoEnd;
                                        delete nodesMapping[i].data.totalDuration;
                                        delete nodesMapping[i].data._lastLoadedVideoUrl;
                                    }

                                    if (electron && electron.extractLastFrame) {
                                        const thumbPath = finalVideoUrl.replace(
                                            'file://',
                                            '',
                                        );
                                        const thumbRes =
                                            await electron.extractLastFrame(
                                                thumbPath,
                                            );
                                        if (thumbRes && thumbRes.success) {
                                            if (thumbRes.path) {
                                                nodesMapping[i].data.imageUrl =
                                                    `file://${thumbRes.path.replace(/\\/g, '/')}`;
                                            } else if (thumbRes.base64) {
                                                nodesMapping[i].data.imageUrl =
                                                    `data:image/png;base64,${thumbRes.base64}`;
                                            }
                                        }
                                    } else {
                                        // Trên iPad / Web: Trích xuất frame cuối video làm thumbnail
                                        try {
                                            const extractedThumb = await this.extractLastFrameFromVideoUrl(finalVideoUrl, nodesMapping[i].id);
                                            if (extractedThumb) {
                                                nodesMapping[i].data.imageUrl = extractedThumb;
                                                nodesMapping[i].data.thumbnailUrl = extractedThumb;
                                            }
                                        } catch (thumbErr) {
                                            console.warn('[NodeEditor] Trích xuất thumbnail video thất bại:', thumbErr);
                                        }
                                    }

                                    // Cập nhật cả sceneData và projectData.scenes để đồng bộ dữ liệu vĩnh viễn
                                    if (
                                        nodesMapping[i].data.sceneData
                                    ) {
                                        if (
                                            !nodesMapping[i].data.sceneData.videos ||
                                            nodesMapping[i].data.sceneData.videos.length === 0
                                        ) {
                                            nodesMapping[i].data.sceneData.videos = [{}];
                                        }
                                        nodesMapping[
                                            i
                                        ].data.sceneData.videos[0].videoUrl =
                                            finalVideoUrl;
                                        nodesMapping[
                                            i
                                        ].data.sceneData.videos[0].imageUrl =
                                            nodesMapping[i].data.imageUrl;
                                        if (generatedVideoDur > 0) {
                                            nodesMapping[
                                                i
                                            ].data.sceneData.forcedDuration =
                                                parseFloat(
                                                    generatedVideoDur.toFixed(
                                                        2,
                                                    ),
                                                );
                                            nodesMapping[
                                                i
                                            ].data.sceneData.videos[0].duration =
                                                parseFloat(
                                                    generatedVideoDur.toFixed(
                                                        2,
                                                    ),
                                                );
                                        }
                                        if (isSceneAvatarActive) {
                                            nodesMapping[
                                                i
                                            ].data.sceneData.videos[0].aiAvatarMode =
                                                true;
                                            if (
                                                sceneAudioInfo.fromSceneSubtitles
                                            ) {
                                                // Tắt tiếng trên track video khi xuất Timeline vì track thoại đã phát cùng tệp gốc
                                                nodesMapping[
                                                    i
                                                ].data.sceneData.videos[0].muted =
                                                    true;
                                            }
                                        }
                                    }

                                    const sIdx = nodesMapping[i].data?.sceneIndex;
                                    if (sIdx !== undefined && sIdx !== null && this.projectData?.scenes?.[sIdx]) {
                                        if (!this.projectData.scenes[sIdx].videos || this.projectData.scenes[sIdx].videos.length === 0) {
                                            this.projectData.scenes[sIdx].videos = [{}];
                                        }
                                        this.projectData.scenes[sIdx].videos[0].videoUrl = finalVideoUrl;
                                        this.projectData.scenes[sIdx].videos[0].imageUrl = nodesMapping[i].data.imageUrl;
                                        if (generatedVideoDur > 0) {
                                            this.projectData.scenes[
                                                sIdx
                                            ].forcedDuration = parseFloat(
                                                generatedVideoDur.toFixed(2),
                                            );
                                            this.projectData.scenes[
                                                sIdx
                                            ].videos[0].duration = parseFloat(
                                                generatedVideoDur.toFixed(2),
                                            );
                                        }
                                        if (isSceneAvatarActive) {
                                            this.projectData.scenes[sIdx].videos[0].aiAvatarMode = true;
                                            if (sceneAudioInfo.fromSceneSubtitles) {
                                                this.projectData.scenes[sIdx].videos[0].muted = true;
                                            }
                                        }
                                    }
                                }
                            } else if (targetModality === 'AUDIO') {
                                let audioUrl =
                                    (response as any)?.audio?.url ||
                                    (response as any)?.candidates?.[0]?.content
                                        ?.parts?.[0]?.audioUrl;
                                let audioBase64 = (response as any)?.audio
                                    ?.base64;

                                if (audioBase64) {
                                    let saved = false;
                                    if (electron && electron.saveBase64) {
                                        const saveResult =
                                            await electron.saveBase64({
                                                base64: audioBase64,
                                                fileName: `scene_${nodesMapping[i].id}_${Date.now()}.mp3`,
                                                folder: 'audio',
                                                username: username,
                                                customDir: `tts/${username}/${projectUuid}`,
                                            });
                                        if (saveResult && saveResult.success) {
                                            nodesMapping[i].data.audioUrl =
                                                `file://${saveResult.path.replace(/\\/g, '/')}`;
                                            saved = true;
                                        }
                                    }
                                    if (!saved) {
                                        nodesMapping[i].data.audioUrl =
                                            audioUrl || `data:audio/mp3;base64,${audioBase64}`;
                                    }
                                } else if (audioUrl) {
                                    nodesMapping[i].data.audioUrl = audioUrl;
                                }
                            }

                            nodesMapping[i].data.isGenerating = false;
                            completedScenesCount++;
                            this.saveEditorState();
                            this.saveProject(true);
                            this.cdr.detectChanges();
                            const sceneLabel =
                                nodesMapping[i].title ||
                                `Scene ${(nodesMapping[i].data?.sceneIndex ?? i) + 1}`;
                            this.toastr.success(
                                isConcurrentBatchVideo
                                    ? `Đã hoàn thành video ${sceneLabel} (${completedScenesCount}/${finalPrompts.length})!`
                                    : `Đã hoàn thành ${completedScenesCount}/${finalPrompts.length} cảnh!`,
                            );
                        } catch (e) {
                            nodesMapping[i].data.isGenerating = false;
                            this.cdr.detectChanges();
                            console.error('Lỗi khi vẽ cảnh', i, e);
                            const sceneLabel =
                                nodesMapping[i]?.title || `cảnh ${i + 1}`;
                            const errMsg = (e as any)?.message || e;
                            this.toastr.error(`Lỗi tạo ${sceneLabel}: ${errMsg}`);
                        }

                        this.cdr.detectChanges();
                    };

                    if (isConcurrentBatchVideo) {
                        await Promise.allSettled(
                            finalPrompts.map((_, idx) =>
                                processSingleScene(idx),
                            ),
                        );
                    } else {
                        for (let i = 0; i < finalPrompts.length; i++) {
                            await processSingleScene(i);
                        }
                    }

                    this.saveEditorState();
                    this.saveProject(true);
                    return;
                }

                let width = 1024;
                let height = 576;
                if (ratio === '21:9') {
                    width = 1344;
                    height = 576;
                } else if (ratio === '9:16') {
                    width = 576;
                    height = 1024;
                } else if (ratio === '1:1') {
                    width = 1024;
                    height = 1024;
                } else if (ratio === '4:3') {
                    width = 1024;
                    height = 768;
                } else if (ratio === '3:4') {
                    width = 768;
                    height = 1024;
                }

                const apiRes = await fetch(
                    'https://pangolin-innocent-especially.ngrok-free.app/api/storyboard',
                    {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'ngrok-skip-browser-warning': 'true',
                        },
                        body: JSON.stringify({
                            prompts: finalPrompts,
                            aspect_ratio: ratio,
                            aspectRatio: ratio,
                            width: width,
                            height: height,
                        }),
                    },
                );

                if (!apiRes.ok) {
                    if (apiRes.status === 503 || apiRes.status === 502) {
                        throw new Error(
                            'ComfyUI chưa khởi động xong hoặc bị lỗi! Vui lòng kiểm tra lại log bên Kaggle.',
                        );
                    }
                    throw new Error(`Lỗi kết nối API: ${apiRes.status}`);
                }

                const data = await apiRes.json();
                if (!data.job_id)
                    throw new Error('Không nhận được job_id từ ComfyUI');

                const jobId = data.job_id;
                this.toastr.info('Đã đưa vào hàng đợi, đang xử lý...');

                // Polling và xử lý từng phần
                let completed = false;
                let processedCount = 0;
                const username = this.projectData?.username || 'anonymous';
                const projectUuid =
                    this.uuid || this.projectData?.uuid || 'default';

                while (!completed) {
                    await new Promise((r) => setTimeout(r, 3000));
                    const statusRes = await fetch(
                        `https://pangolin-innocent-especially.ngrok-free.app/api/storyboard/${jobId}`,
                        {
                            headers: { 'ngrok-skip-browser-warning': 'true' },
                        },
                    );

                    if (!statusRes.ok) {
                        if (
                            statusRes.status === 503 ||
                            statusRes.status === 502
                        ) {
                            throw new Error(
                                'ComfyUI chưa khởi động xong hoặc bị lỗi! Vui lòng kiểm tra lại log bên Kaggle.',
                            );
                        }
                        throw new Error(`Lỗi kết nối API: ${statusRes.status}`);
                    }

                    const statusData = await statusRes.json();

                    if (statusData.error) {
                        throw new Error(statusData.error);
                    }

                    const results = statusData.results || [];

                    // Xử lý các ảnh mới hoàn thành
                    if (results.length > processedCount) {
                        for (let i = processedCount; i < results.length; i++) {
                            if (results[i] && nodesMapping[i]) {
                                const imgUrl =
                                    'https://pangolin-innocent-especially.ngrok-free.app' +
                                    results[i];
                                try {
                                    const imgRes = await fetch(imgUrl, {
                                        headers: {
                                            'ngrok-skip-browser-warning':
                                                'true',
                                        },
                                    });
                                    const blob = await imgRes.blob();

                                    // Convert blob to base64
                                    const base64Data =
                                        await new Promise<string>(
                                            (resolve, reject) => {
                                                const reader = new FileReader();
                                                reader.onloadend = () => {
                                                    const b64 = (
                                                        reader.result as string
                                                    ).split(',')[1];
                                                    resolve(b64);
                                                };
                                                reader.onerror = reject;
                                                reader.readAsDataURL(blob);
                                            },
                                        );

                                    let localPath = '';
                                    const fileName = `scene_${nodesMapping[i].id}_${Date.now()}.png`;

                                    if (electron && electron.saveBase64) {
                                        const saveResult =
                                            await electron.saveBase64({
                                                base64: base64Data,
                                                fileName: fileName,
                                                folder: 'storyboards',
                                                username: username,
                                                customDir: `tts/${username}/${projectUuid}`,
                                            });

                                        if (saveResult && saveResult.success) {
                                            localPath = `file://${saveResult.path.replace(/\\/g, '/')}`;
                                        }
                                    } else {
                                        try {
                                            const cdnUrl = await this.genaiService.uploadBase64ToCdn(
                                                base64Data,
                                                fileName,
                                                'storyboards'
                                            );
                                            localPath = cdnUrl || `data:image/png;base64,${base64Data}`;
                                        } catch (e) {
                                            localPath = `data:image/png;base64,${base64Data}`;
                                        }
                                    }

                                    if (localPath) {
                                        nodesMapping[i].data.imageUrl =
                                            localPath;
                                        nodesMapping[
                                            i
                                        ].data.originalSceneImageUrl =
                                            localPath;
                                        nodesMapping[i].data.startFrameUrl =
                                            localPath;
                                        nodesMapping[i].data.isVideo = false;
                                        nodesMapping[i].data.videoUrl = null;
                                        nodesMapping[i].data.styleAppliedSig =
                                            currentStyleSig;

                                        if (nodesMapping[i].data.sceneData) {
                                            nodesMapping[
                                                i
                                            ].data.sceneData.imageUrl =
                                                localPath;
                                            nodesMapping[
                                                i
                                            ].data.sceneData.originalImageUrl =
                                                localPath;
                                            if (
                                                nodesMapping[i].data.sceneData
                                                    .videos
                                            ) {
                                                nodesMapping[
                                                    i
                                                ].data.sceneData.videos[0].videoUrl =
                                                    null;
                                                nodesMapping[
                                                    i
                                                ].data.sceneData.videos[0].imageUrl =
                                                    localPath;
                                            }
                                        }

                                        // Tạo thumbnail file
                                        if (electron && electron.createThumbnail && localPath.startsWith('file://')) {
                                            try {
                                                const sourcePath = localPath.replace('file://', '');
                                                const thumbPath =
                                                    sourcePath.replace(
                                                        '.png',
                                                        '_thumb.jpg',
                                                    );
                                                await electron.createThumbnail({
                                                    source: sourcePath,
                                                    target: thumbPath,
                                                    width: 200,
                                                });
                                                nodesMapping[
                                                    i
                                                ].data.thumbnailUrl =
                                                    `file://${thumbPath.replace(/\\/g, '/')}`;
                                            } catch (e) {
                                                console.error(
                                                    'Thumbnail error',
                                                    e,
                                                );
                                            }
                                        }
                                    }
                                } catch (err) {
                                    console.error(
                                        `Lỗi khi tải ảnh cho scene ${i}:`,
                                        err,
                                    );
                                }

                                // Cập nhật giao diện ngay lập tức
                                this.cdr.detectChanges();
                                this.toastr.success(
                                    `Đã hoàn thành ${i + 1}/${statusData.total} bản vẽ!`,
                                );
                            }
                        }
                        processedCount = results.length;
                        this.saveProject(); // Lưu project sau mỗi lần có ảnh mới
                    }

                    if (statusData.status === 'completed') {
                        completed = true;
                    } else {
                        console.log(
                            `Tiến độ: ${statusData.completed}/${statusData.total}`,
                        );
                    }
                }

                this.toastr.success('Hoàn tất tạo bản vẽ cho tất cả scenes!');
                this.saveProject();
            } catch (error) {
                console.error(error);
                this.toastr.error('Lỗi khi tạo bản vẽ: ' + error);
            } finally {
                if (isConcurrentBatchVideo) {
                    for (const targetNode of nodesMapping) {
                        if (targetNode?.data?.isGenerating) {
                            targetNode.data.isGenerating = false;
                        }
                    }
                }
                this.endPromptJob();
                this.cdr.detectChanges();
            }
        }
    }

    updatePrompt(text: string) {
        this.globalPromptText = text;

        this.activeCharacters = [];
        if (this.projectData?.characters?.length && text) {
            let textCopy = text
                .replace(
                    /Characters:\n[\s\S]*?(?=\n\nDialogue:|\n\nAction\/Visuals:|$)/is,
                    '',
                )
                .replace(
                    /Master Prompt:\s*[\s\S]*?(?=\n\nCharacters:|\n\nDialogue:|\n\nAction\/Visuals:|$)/is,
                    '',
                );
            const sortedChars = [...this.projectData.characters].sort(
                (a, b) => (b.name || '').length - (a.name || '').length,
            );
            const escapeRegExp = (string: string) =>
                string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            for (const char of sortedChars) {
                if (char.name) {
                    const nameRegex = new RegExp(
                        `(?<=^|[^\\p{L}\\p{N}_])${escapeRegExp(char.name)}(?=[^\\p{L}\\p{N}_]|$)`,
                        'giu',
                    );
                    if (nameRegex.test(textCopy)) {
                        this.activeCharacters.push(char);
                        textCopy = textCopy.replace(
                            nameRegex,
                            ' '.repeat(char.name.length),
                        );
                    }
                }
            }
        }

        if (this.editingType === 'master') {
            if (this.projectData) {
                this.projectData.masterPrompt = text;
                this.saveProject();
            }
        } else if (this.editingType === 'character' && this.editingCharacter) {
            let nameMatch = text.match(/Name:\s*(.*?)(?=\n|$)/i);
            if (nameMatch) this.editingCharacter.name = nameMatch[1].trim();

            let variantMatch = text.match(/Variant:\s*(.*?)(?=\n|$)/i);
            if (variantMatch)
                this.editingCharacter.variant = variantMatch[1].trim();

            let roleMatch = text.match(/Role:\s*(.*?)(?=\n|$)/i);
            if (roleMatch) this.editingCharacter.role = roleMatch[1].trim();

            let appMatch = text.match(
                /Appearance:\s*(.*?)(?=\n(?:Name|Variant|Role|Appearance|Personality|Prompt):|$)/is,
            );
            if (appMatch) this.editingCharacter.appearance = appMatch[1].trim();

            let persMatch = text.match(
                /Personality:\s*(.*?)(?=\n(?:Name|Variant|Role|Appearance|Personality|Prompt):|$)/is,
            );
            if (persMatch)
                this.editingCharacter.personality = persMatch[1].trim();

            let promptMatch = text.match(/Prompt:\s*([\s\S]*)/i);
            if (promptMatch) {
                this.editingCharacter.prompt = promptMatch[1].trim();
            } else if (!nameMatch && !roleMatch && !appMatch && !persMatch) {
                // Nếu người dùng xóa hết các tag và chỉ gõ text thuần, coi toàn bộ là prompt
                this.editingCharacter.prompt = text;
            }

            this.saveProject();
        } else if (this.editingType === 'scene' && this.selectedNode) {
            if (this.selectedNode.type === 'tts') {
                this.selectedNode.data = {
                    ...this.selectedNode.data,
                    text: text,
                };
                this.selectedNode.title = text || 'Text to Speech';
                if (
                    this.selectedNode.data.sceneData &&
                    this.selectedNode.data.sceneData.subtitles &&
                    this.selectedNode.data.sceneData.subtitles.length > 0
                ) {
                    this.selectedNode.data.sceneData.subtitles[0].text = text;
                }
                this.saveProject();
                return;
            }

            let savedText = text;

            // Parse Master Prompt (chỉ cập nhật khi còn ranh giới section rõ ràng, tránh nuốt [Voice:]/(Constraints:) hoặc nội dung scene)
            const masterMarker = 'Master Prompt: ';
            const masterMatch = text.match(
                /Master Prompt:\s*([\s\S]*?)(?=\n+(?:Setting|Time|Characters|Dialogue|Action\/Visuals):|\n+\(Constraints:|\n+\[Voice:)/is,
            );
            if (masterMatch && this.projectData) {
                const nextMaster = masterMatch[1]
                    .replace(/\n*\[Voice:\s*(?:"(?:\\.|[^"\\])*"|[^\]"])*\]/gi, '')
                    .trim();
                if (nextMaster) {
                    this.projectData.masterPrompt = nextMaster;
                }
            }

            // Parse Characters
            let charMatch = text.match(
                /Characters:\n([\s\S]*?)(?=\n\n(?:Dialogue|Action\/Visuals):|$)/is,
            );
            if (charMatch && this.projectData && this.projectData.characters) {
                const charLines = charMatch[1].split('\n');
                for (const line of charLines) {
                    if (line.trim().startsWith('- Name:')) {
                        const nameM = line.match(
                            /- Name:\s*(.*?)(?:, Role:|, Appearance:|, Personality:|, Prompt:|$)/i,
                        );
                        if (nameM) {
                            const cName = nameM[1].trim().toLowerCase();
                            const character = this.projectData.characters.find(
                                (c: any) =>
                                    c.name && c.name.toLowerCase() === cName,
                            );
                            if (character) {
                                const roleM = line.match(
                                    /Role:\s*(.*?)(?:, Appearance:|, Personality:|, Prompt:|$)/i,
                                );
                                if (roleM) character.role = roleM[1].trim();

                                const appM = line.match(
                                    /Appearance:\s*(.*?)(?:, Personality:|, Prompt:|$)/i,
                                );
                                if (appM) character.appearance = appM[1].trim();

                                const persM = line.match(
                                    /Personality:\s*(.*?)(?:, Prompt:|$)/i,
                                );
                                if (persM)
                                    character.personality = persM[1].trim();

                                const prM = line.match(/Prompt:\s*(.*?)$/i);
                                if (prM) character.prompt = prM[1].trim();
                            }
                        }
                    }
                }
            }

            // Parse Scene Prompt (Action/Visuals) — hỗ trợ cả "Action/Visuals: " lẫn "Action/Visuals:\n"
            const visualMarkerRegex = /Action\/Visuals:\s*/gi;
            let visualMatchEnd = -1;
            let vm: RegExpExecArray | null;
            while ((vm = visualMarkerRegex.exec(text)) !== null) {
                visualMatchEnd = vm.index + vm[0].length;
            }
            if (visualMatchEnd !== -1) {
                savedText = text.substring(visualMatchEnd).trim();
            } else {
                const dialogMarker = 'Dialogue: ';
                const charMarker = 'Characters:\n';

                let lastKnownIndex = Math.max(
                    text.lastIndexOf(dialogMarker) > -1
                        ? text.lastIndexOf(dialogMarker) + dialogMarker.length
                        : -1,
                    text.lastIndexOf(charMarker) > -1
                        ? text.lastIndexOf(charMarker) +
                              text.indexOf(
                                  '\n\n',
                                  text.lastIndexOf(charMarker),
                              ) +
                              2
                        : -1,
                    text.lastIndexOf(masterMarker) > -1
                        ? text.lastIndexOf(masterMarker) +
                              text.indexOf(
                                  '\n\n',
                                  text.lastIndexOf(masterMarker),
                              ) +
                              2
                        : -1,
                );

                if (lastKnownIndex > -1) {
                    savedText = text.substring(lastKnownIndex).trim();
                }
            }

            if (this.selectedNode.data?.sceneData) {
                if (this.selectedNode.data.sceneData.prompt !== undefined) {
                    this.selectedNode.data.sceneData.prompt = savedText;
                } else if (
                    this.selectedNode.data.sceneData.visualPrompt !== undefined
                ) {
                    this.selectedNode.data.sceneData.visualPrompt = savedText;
                } else if (
                    this.selectedNode.data.sceneData.imagePrompt !== undefined
                ) {
                    this.selectedNode.data.sceneData.imagePrompt = savedText;
                } else {
                    this.selectedNode.data.sceneData.prompt = savedText;
                }
                // Luôn cập nhật .data.prompt để UI Sticky note nhận diện
                this.selectedNode.data.prompt = savedText;
            } else {
                if (!this.selectedNode.data) this.selectedNode.data = {};
                this.selectedNode.data.text = savedText;
                this.selectedNode.data.prompt = savedText;
            }
            this.saveProject();
        }
    }

    onScenePromptChange(node: any, text: string) {
        if (node.data) {
            node.data.prompt = text;
            if (node.data.sceneData) {
                node.data.sceneData.prompt = text;
            }
        }
        this.saveProject();
    }

    addSceneNode() {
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
                availableClips: [],
            },
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result && result.selectedClip && result.prompt) {
                const clip = result.selectedClip;
                const newId = `scene_${Date.now()}`;

                const newNode: NodeItem = {
                    id: newId,
                    type: 'video',
                    title: 'Scene Mới',
                    subtitle: 'Video',
                    x: 150,
                    y: 150,
                    inputs: [],
                    outputs: ['out'],
                    data: {
                        text: clip.description,
                        sceneData: {
                            prompt: result.prompt,
                            script: clip.description,
                        },
                        showOnCanvas: true,
                        projectCharacters: this.projectData?.characters || [],
                    },
                    baseX: 150,
                    baseY: 150,
                };

                if (this.nodes.length > 0) {
                    const lastNode = this.nodes[this.nodes.length - 1];
                    newNode.x = lastNode.x + 350;
                    newNode.y = lastNode.y + (Math.random() * 200 - 100);
                    newNode.baseX = newNode.x;
                    newNode.baseY = newNode.y;
                }

                this.nodes.push(newNode);
                this.selectedNode = newNode;
                this.calculateCanvasSize();
                this.saveEditorState();
            }
        });
    }

    toggleCharacter(index: number) {
        if (this.expandedCharIndex === index) {
            this.expandedCharIndex = null;
        } else {
            this.expandedCharIndex = index;
        }
    }

    filterModels(query: string) {
        const targetList =
            this.globalActiveModality === 'VIDEO'
                ? this.videoModels
                : this.imageModels;

        const baseList =
            targetList && targetList.length > 0
                ? targetList
                : this.availableModels;

        if (!query) {
            this.filteredModels = [...baseList];
        } else {
            const lowerQuery = query.toLowerCase();
            const matchedFromApi = baseList.filter((m) =>
                m.toLowerCase().includes(lowerQuery),
            );

            // Auto-suggest models that have hints (i.e. documented) even if not in API yet
            const matchedFromHints = Object.keys(MODEL_HINTS).filter(
                (hintKey) =>
                    hintKey.toLowerCase().includes(lowerQuery) &&
                    !baseList.some(
                        (m) => m.toLowerCase() === hintKey.toLowerCase(),
                    ),
            );

            this.filteredModels = [...matchedFromApi, ...matchedFromHints];
        }
        this.filteredModelGroups = this.groupModels(this.filteredModels);
    }

    groupModels(models: string[]): { name: string; models: string[] }[] {
        if (this.globalActiveModality === 'IMAGE') {
            return [{ name: 'Mô hình tạo hình ảnh', models: models }];
        }
        if (this.globalActiveModality === 'VIDEO') {
            return [{ name: 'Mô hình tạo video', models: models }];
        }

        const textModels = [];
        const imageModels = [];
        const videoModels = [];
        const otherModels = [];

        for (const m of models) {
            const lower = m.toLowerCase();
            if (
                lower.includes('dall-e') ||
                lower.includes('midjourney') ||
                lower.includes('stable-diffusion') ||
                lower.includes('imagen') ||
                lower.includes('flux') ||
                lower.includes('image') ||
                lower.includes('seedream')
            ) {
                imageModels.push(m);
            } else if (
                lower.includes('sora') ||
                lower.includes('runway') ||
                lower.includes('pika') ||
                lower.includes('luma') ||
                lower.includes('kling') ||
                lower.includes('video') ||
                lower.includes('wan2') ||
                lower.includes('wan3') ||
                lower.includes('vidu') ||
                lower.includes('happyhorse') ||
                lower.includes('hailuo') ||
                lower.includes('seedance') ||
                lower.includes('magi-2') ||
                lower.includes('magi2')
            ) {
                videoModels.push(m);
            } else if (
                lower.includes('gpt') ||
                lower.includes('claude') ||
                lower.includes('gemini') ||
                lower.includes('llama') ||
                lower.includes('mixtral') ||
                lower.includes('qwen') ||
                lower.includes('deepseek')
            ) {
                textModels.push(m);
            } else {
                otherModels.push(m);
            }
        }

        const groups = [];
        if (imageModels.length)
            groups.push({ name: 'Hình ảnh', models: imageModels });
        if (videoModels.length)
            groups.push({ name: 'Video', models: videoModels });
        if (textModels.length)
            groups.push({ name: 'Text / Ngôn ngữ', models: textModels });
        if (otherModels.length)
            groups.push({ name: 'Khác', models: otherModels });
        return groups;
    }

    trimModel(m: string): string {
        if (!m) return 'Chưa chọn';
        return m.length > 14 ? m.substring(0, 14) + '...' : m;
    }

    activateModality(modality: 'IMAGE' | 'VIDEO', inputEl: HTMLInputElement) {
        this.globalActiveModality = modality;
        this.isModelInputFocused = true;
        this.modelSearchValue = '';
        this.filterModels('');
        setTimeout(() => inputEl.focus(), 50);
    }

    onModelInputBlur() {
        setTimeout(() => {
            this.isModelInputFocused = false;
            this.cdr.detectChanges();
        }, 250);
    }

    onModelSelected(model: string) {
        if (this.globalActiveModality === 'VIDEO') {
            this.selectedVideoModel = model;
        } else {
            this.selectedModel = model;
        }

        // Tự động dùng luôn model vừa chọn (không lưu vào profile hay localStorage)
        this.submitPrompt(false, this.globalActiveModality);
    }

    async toggleUsePreviousFrame() {
        if (
            this.selectedNode &&
            this.selectedNode.type === 'video' &&
            this.selectedNode.data
        ) {
            if (!this.selectedNode.data.sceneData) return;

            if (!this.selectedNode.data.sceneData.videos) {
                this.selectedNode.data.sceneData.videos = [{}];
            }
            if (this.selectedNode.data.sceneData.videos.length === 0) {
                this.selectedNode.data.sceneData.videos.push({});
            }

            const videoObj = this.selectedNode.data.sceneData.videos[0];
            videoObj.usePreviousSceneFrame = !videoObj.usePreviousSceneFrame;

            if (videoObj.usePreviousSceneFrame) {
                let prevNode = null;
                const incomingConn = this.connections.find(
                    (c) => c.toNode === this.selectedNode!.id,
                );
                if (incomingConn) {
                    prevNode = this.nodes.find(
                        (x) => x.id === incomingConn.fromNode,
                    );
                }
                if (!prevNode || prevNode.type !== 'video') {
                    prevNode = this.nodes.find(
                        (x) =>
                            x.type === 'video' &&
                            x.data?.sceneIndex ===
                                this.selectedNode!.data.sceneIndex - 1,
                    );
                }

                let previousVideoUrl =
                    prevNode?.data?.videoUrl ||
                    prevNode?.data?.sceneData?.videos?.[0]?.videoUrl;
                let previousImageUrl =
                    prevNode?.data?.imageUrl ||
                    prevNode?.data?.thumbnailUrl ||
                    prevNode?.data?.sceneData?.imageUrl;

                let finalUrl = '';

                if (previousVideoUrl) {
                    try {
                        this.toastr.info(
                            'Đang trích xuất khung hình từ cảnh trước...',
                            'Hệ thống',
                        );
                        try {
                            finalUrl = await this.extractLastFrameFromVideoUrl(previousVideoUrl, prevNode?.id);
                        } catch (extractErr) {
                            console.warn('Lỗi trích xuất video frame, thử fallback ảnh:', extractErr);
                        }

                        // Nếu trích xuất video thất bại nhưng có sẵn ảnh cảnh trước, tự động fallback
                        if (!finalUrl && previousImageUrl) {
                            finalUrl = previousImageUrl;
                            this.toastr.info(
                                'Đã kế thừa hình ảnh từ cảnh trước thay cho video.',
                                'Hệ thống',
                            );
                        } else if (!finalUrl) {
                            this.toastr.error(
                                'Không thể trích xuất khung hình từ video trước.',
                            );
                            videoObj.usePreviousSceneFrame = false;
                            return;
                        }
                    } catch (e) {
                        if (previousImageUrl) {
                            finalUrl = previousImageUrl;
                            this.toastr.info(
                                'Đã kế thừa hình ảnh từ cảnh trước.',
                                'Hệ thống',
                            );
                        } else {
                            this.toastr.error('Lỗi khi trích xuất khung hình.');
                            videoObj.usePreviousSceneFrame = false;
                            console.error(e);
                            return;
                        }
                    }
                } else if (previousImageUrl) {
                    // Fallback to image if video is not available
                    finalUrl = previousImageUrl;
                    this.toastr.info(
                        'Đã lấy hình ảnh từ cảnh trước để kế thừa.',
                        'Hệ thống',
                    );
                } else {
                    this.toastr.warning(
                        'Cảnh trước chưa có Hình ảnh/Video để kế thừa!',
                    );
                    videoObj.usePreviousSceneFrame = false;
                    return;
                }

                if (finalUrl) {
                    this.selectedNode.data.imageUrl = finalUrl;
                    // Update thumbnail explicitly to show in UI
                    this.selectedNode.data.thumbnailUrl = finalUrl;
                    this.selectedNode.data.startFrameUrl = finalUrl;
                    if (prevNode?.data?.styleAppliedSig) {
                        this.selectedNode.data.styleAppliedSig =
                            prevNode.data.styleAppliedSig;
                    }

                    // Clear existing video so the UI can show the new extracted image frame
                    this.selectedNode.data.isVideo = false;
                    this.selectedNode.data.videoUrl = null;
                    if (this.selectedNode.data.sceneData?.videos?.length > 0) {
                        this.selectedNode.data.sceneData.videos[0].videoUrl =
                            null;
                    }

                    const constraintMsg =
                        '\n\n[MANDATORY: Seamless continuous motion from previous frame. NO teleportation. NO cuts.]';
                    let prompt =
                        this.selectedNode.data.sceneData?.prompt ||
                        this.selectedNode.data.sceneData?.visualPrompt ||
                        this.selectedNode.data.sceneData?.imagePrompt ||
                        this.selectedNode.data.prompt ||
                        '';
                    if (
                        prompt &&
                        !prompt.includes(
                            'Seamless continuous motion from previous frame',
                        )
                    ) {
                        prompt += constraintMsg;
                    } else if (!prompt) {
                        prompt = constraintMsg.trim();
                    }

                    if (this.selectedNode.data.sceneData) {
                        if (
                            this.selectedNode.data.sceneData.prompt !==
                            undefined
                        ) {
                            this.selectedNode.data.sceneData.prompt = prompt;
                        } else {
                            this.selectedNode.data.sceneData.visualPrompt =
                                prompt;
                        }
                    }
                    this.selectedNode.data.prompt = prompt;
                    this.selectNode(this.selectedNode);
                    this.saveProject();
                    if (previousVideoUrl) {
                        this.toastr.success(
                            'Đã trích xuất và gán khung hình nối tiếp thành công!',
                        );
                    }
                }
            } else {
                const constraintMsg =
                    '\n\n[MANDATORY: Seamless continuous motion from previous frame. NO teleportation. NO cuts.]';
                let prompt =
                    this.selectedNode.data.sceneData?.prompt ||
                    this.selectedNode.data.sceneData?.visualPrompt ||
                    this.selectedNode.data.sceneData?.imagePrompt ||
                    this.selectedNode.data.prompt ||
                    '';

                if (prompt.includes(constraintMsg)) {
                    prompt = prompt.replace(constraintMsg, '');
                } else if (prompt.includes(constraintMsg.trim())) {
                    prompt = prompt.replace(constraintMsg.trim(), '');
                }

                if (this.selectedNode.data.sceneData) {
                    if (this.selectedNode.data.sceneData.prompt !== undefined) {
                        this.selectedNode.data.sceneData.prompt = prompt;
                    } else {
                        this.selectedNode.data.sceneData.visualPrompt = prompt;
                    }
                }
                this.selectedNode.data.prompt = prompt;
                this.selectedNode.data.imageUrl = null;
                this.selectedNode.data.thumbnailUrl = null;
                this.selectedNode.data.startFrameUrl = null;
                this.selectNode(this.selectedNode);
                this.saveProject();
            }
            this.saveProject();
            this.cdr.detectChanges();
        }
    }

    attachedFiles: {
        file: File;
        base64: string;
        mimeType: string;
        url: string;
        referenceType?: string;
        durationSec?: number;
    }[] = [];
    pendingFileType: string = 'image';

    @ViewChild('hiddenFileInput') hiddenFileInput!: ElementRef;

    private _styleRefB64Cache = new Map<string, string>();
    private _styleDescWarnedSig = '';
    isExtractingStyleDesc = false;

    get projectStyleDescription(): string {
        return String(this.projectData?.styleDescription || '');
    }

    async refreshProjectStyleDescription(force = true): Promise<void> {
        const parts = await this.resolveProjectStyleRefParts();
        if (parts.length === 0) return;
        await this.ensureProjectStyleDescription(parts, force);
    }

    private async ensureProjectStyleDescription(
        styleParts: { inlineData: { data: string; mimeType: string }; referenceType: 'STYLE'; fileName: string }[],
        force = false,
    ): Promise<string> {
        if (!this.projectData) return '';
        const sig = this.getProjectStyleSignature();
        const existing = String(this.projectData.styleDescription || '').trim();
        if (!force && existing && this.projectData.styleDescriptionSig === sig) {
            return existing;
        }
        if (styleParts.length === 0 || this.isExtractingStyleDesc) {
            return existing;
        }

        const currentMaster = String(this.projectData.masterPrompt || '').trim();
        const useAiAgent =
            this.isAiAgentEnabled || this.genaiService.isAiAgentEnabled();
        const timeoutMs = useAiAgent ? 120000 : 25000;
        this.isExtractingStyleDesc = true;
        if (force) {
            this.toastr.info(
                useAiAgent
                    ? 'AI Agent đang phân tích ảnh phong cách chung...'
                    : 'AI đang phân tích ảnh phong cách chung...',
            );
        }
        this.cdr.detectChanges();
        try {
            const promptParts: any[] = styleParts.slice(0, 2).map((p, idx) => ({
                inlineData: {
                    data: this.extractCleanBase64(p.inlineData.data),
                    mimeType: p.inlineData.mimeType || 'image/png',
                },
                fileName: p.fileName || `style_ref_${idx + 1}.png`,
            }));
            promptParts.push({
                text: `Analyze ONLY the visual art style of the attached reference image(s).
Return valid JSON only with exactly these two keys (no extra commentary):
{
  "styleDescription": "40-65 word concise positive English rendering-style specification covering exact visual medium (e.g., 2D cel-shaded anime illustration, 3D stylized animation, comic ink art, watercolor painting, oil painting, or photography), linework/outlines, shading/texture, and lighting/color mood. Describe ONLY the style (no character names, people, weapons, or plot objects, and no negative words like no/not/avoid).",
  "masterPrompt": "${currentMaster ? 'Rewrite the EXISTING MASTER PROMPT below in Vietnamese to keep the exact story setting, time of day, atmosphere, and action tension, while replacing ANY conflicting art-style/medium/camera phrasing (such as người thật, điện ảnh, live-action, photorealistic, hyper-realistic, 35mm lens, 8k resolution, 1080P, màu phim) with the exact visual art style of the attached image(s).' : 'Write a concise Vietnamese Master Prompt (1-2 sentences) describing this exact visual art style for the entire video.'}"
}${currentMaster ? `\n\nEXISTING MASTER PROMPT:\n${currentMaster}` : ''}`,
            });

            const aiCall = this.genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: promptParts }],
                config: {
                    responseMimeType: 'application/json',
                    maxOutputTokens: 700,
                    systemInstruction: useAiAgent
                        ? 'Nếu có mục [ATTACHED FILES], hãy dùng read_file xem trực tiếp ảnh phong cách đính kèm rồi trả về DUY NHẤT JSON hợp lệ đúng 2 khóa styleDescription và masterPrompt. Không chạy lệnh shell và không tạo tệp.'
                        : undefined,
                } as any,
            });
            const timeout = new Promise<never>((_, reject) =>
                setTimeout(
                    () =>
                        reject(
                            new Error(
                                `Quá thời gian chờ (${Math.round(timeoutMs / 1000)}s) khi phân tích ảnh phong cách.`,
                            ),
                        ),
                    timeoutMs,
                ),
            );
            const resp: any = await Promise.race([aiCall, timeout]);
            const rawParts = resp?.candidates?.[0]?.content?.parts || [];
            const rawText = (
                Array.isArray(rawParts)
                    ? rawParts.map((p: any) => String(p?.text || '')).join(' ')
                    : String(resp?.text || '')
            ).trim();

            let extractedStyle = '';
            let rewrittenMaster = '';
            try {
                const jsonMatch = rawText.match(/\{[\s\S]*\}/);
                const jsonStr = (jsonMatch ? jsonMatch[0] : rawText)
                    .replace(/^```(?:json)?\s*/i, '')
                    .replace(/```\s*$/i, '')
                    .trim();
                const parsed = JSON.parse(jsonStr);
                extractedStyle = String(parsed?.styleDescription || '').trim();
                rewrittenMaster = String(parsed?.masterPrompt || '').trim();
            } catch {
                extractedStyle = rawText;
            }

            extractedStyle = extractedStyle
                .replace(/[\r\n]+/g, ' ')
                .replace(/^["']|["']$/g, '')
                .replace(/\s{2,}/g, ' ')
                .trim()
                .slice(0, 360);

            if (extractedStyle.length >= 12) {
                this.projectData.styleDescription = extractedStyle;
                this.projectData.styleDescriptionSig = sig;
                if (rewrittenMaster.length >= 12) {
                    this.projectData.masterPrompt = this.stripConflictingLiveActionTokens(
                        rewrittenMaster,
                    );
                    if (this.editingType === 'master') {
                        this.globalPromptText = this.projectData.masterPrompt;
                    }
                } else if (currentMaster) {
                    this.projectData.masterPrompt = this.stripConflictingLiveActionTokens(
                        currentMaster,
                    );
                    if (this.editingType === 'master') {
                        this.globalPromptText = this.projectData.masterPrompt;
                    }
                }
                this.saveProject(true);
                if (force) {
                    this.toastr.success(
                        'AI đã phân tích xong phong cách chung và đồng bộ vào toàn bộ dự án.',
                    );
                }
                return extractedStyle;
            }
            throw new Error('Phản hồi từ AI rỗng hoặc không đúng định dạng mô tả phong cách.');
        } catch (err: any) {
            console.warn('[NodeEditor] Không thể tự phân tích styleDescription từ ảnh:', err);
            const reason = String(err?.message || err || '').trim();
            if (force || (!existing && this._styleDescWarnedSig !== sig)) {
                this._styleDescWarnedSig = sig;
                this.toastr.warning(
                    reason
                        ? `Chưa phân tích được ảnh phong cách: ${reason}`
                        : 'Chưa phân tích được ảnh phong cách từ AI Agent hiện tại.',
                );
            }
        } finally {
            this.isExtractingStyleDesc = false;
            this.cdr.detectChanges();
        }
        return existing;
    }

    getProjectStyleReferences(): { name: string; mimeType: string; url?: string; base64?: string }[] {
        const list = this.projectData?.styleReferences;
        return Array.isArray(list) ? list.filter((s: any) => s && (s.url || s.base64)) : [];
    }

    private getProjectStyleSignature(): string {
        const refs = this.getProjectStyleReferences();
        if (refs.length === 0) return '';
        return refs
            .map((r) => r.url || `${r.name}:${String(r.base64 || '').length}`)
            .join('|');
    }

    private buildAsymmetricAnatomyLock(text: string): string {
        const raw = String(text || '');
        if (!raw || raw.includes('ANATOMY LEFT/RIGHT LOCK')) return '';
        const low = raw.toLowerCase();
        const hasMark =
            /(hình xăm|xăm|tattoo|sẹo|scar|vết bớt|birthmark|bịt mắt|eyepatch|băng|bandage|armband|đồng hồ|watch|khuyên|earring|vòng tay|bracelet|túi đeo|strap|rẽ ngôi|hair part|tay giả|chân giả|prosthetic|cụt|missing|một bên|one-sided)/i.test(
                low,
            );
        const leftArm =
            /((bắp|cánh|cổ|bàn)\s+)?tay\s+trái|vai\s+trái|left\s+(upper\s+|fore)?arm|left\s+bicep|left\s+shoulder|left\s+wrist|left\s+hand/i.test(
                low,
            );
        const rightArm =
            /((bắp|cánh|cổ|bàn)\s+)?tay\s+phải|vai\s+phải|right\s+(upper\s+|fore)?arm|right\s+bicep|right\s+shoulder|right\s+wrist|right\s+hand/i.test(
                low,
            );
        const anyLeft =
            leftArm ||
            /(mắt|tai|má|chân|đùi|ngực|bên)\s+trái|left\s+(eye|ear|cheek|leg|thigh|chest|side)/i.test(
                low,
            );
        const anyRight =
            rightArm ||
            /(mắt|tai|má|chân|đùi|ngực|bên)\s+phải|right\s+(eye|ear|cheek|leg|thigh|chest|side)/i.test(
                low,
            );

        if (hasMark && leftArm && !rightArm) {
            return '[ANATOMY LEFT/RIGHT LOCK - NO MIRRORING]: Any asymmetrical mark/accessory on the arm belongs STRICTLY on the character\'s ANATOMICAL LEFT ARM ONLY (viewer\'s RIGHT side when facing the camera; viewer\'s LEFT side when seen from behind; visible directly in left-side profile). The character\'s ANATOMICAL RIGHT ARM MUST remain unmarked/bare. STRICTLY DO NOT flip or mirror the character horizontally.';
        }
        if (hasMark && rightArm && !leftArm) {
            return '[ANATOMY LEFT/RIGHT LOCK - NO MIRRORING]: Any asymmetrical mark/accessory on the arm belongs STRICTLY on the character\'s ANATOMICAL RIGHT ARM ONLY (viewer\'s LEFT side when facing the camera; viewer\'s RIGHT side when seen from behind; visible directly in right-side profile). The character\'s ANATOMICAL LEFT ARM MUST remain unmarked/bare. STRICTLY DO NOT flip or mirror the character horizontally.';
        }
        if (anyLeft || anyRight) {
            return '[ANATOMY LEFT/RIGHT LOCK - NO MIRRORING]: Preserve exact anatomical left vs right orientation for every asymmetrical trait (face, eyes, ears, limbs, tattoos, scars, accessories, hair parting). Character\'s anatomical LEFT appears on VIEWER\'S RIGHT when facing the camera and VIEWER\'S LEFT from behind (vice versa for RIGHT). STRICTLY DO NOT mirror horizontally.';
        }
        return '';
    }

    private buildFlowCharacterProfiles(
        chars: any[],
        imageParts: any[],
    ): FlowCharacterRegistrationInput[] {
        const out: FlowCharacterRegistrationInput[] = [];
        const seen = new Set<string>();
        for (const c of Array.isArray(chars) ? chars : []) {
            const name = String(c?.name || '').trim();
            if (!name) continue;
            const normKey = name.toLowerCase();
            if (seen.has(normKey)) continue;
            seen.add(normKey);

            const matchedPart = (Array.isArray(imageParts) ? imageParts : []).find(
                (p: any) =>
                    String(p?.characterName || '').trim().toLowerCase() === normKey &&
                    p?.inlineData?.data,
            );
            const rawDescParts = [
                c?.role ? `Role: ${c.role}` : '',
                c?.appearance ? `Appearance: ${c.appearance}` : '',
                c?.personality ? `Personality: ${c.personality}` : '',
                c?.prompt ? `Design notes: ${c.prompt}` : '',
                'Body consistency: Keep exact height, shoulder/torso width, waist, limb thickness, muscle/body-fat ratio, face shape, and apparent age identical to the reference image across every shot — do NOT make noticeably skinnier, broader, heavier, or older/younger.',
            ].filter(Boolean);
            const baseDesc = rawDescParts.join('\n').trim();
            const lock = this.buildAsymmetricAnatomyLock(baseDesc);
            const fullDesc = [lock, baseDesc].filter(Boolean).join('\n').slice(0, 1200);

            out.push({
                name,
                description: fullDesc,
                base64: matchedPart
                    ? this.extractCleanBase64(matchedPart.inlineData.data)
                    : undefined,
                mimeType: matchedPart?.inlineData?.mimeType || 'image/png',
                fileName: matchedPart?.fileName || `${name}.png`,
            });
        }
        return out;
    }

    private async buildProjectContinuityAnchorRef(
        currentNode: any,
        currentStyleSig: string,
    ): Promise<FlowReferenceImageInput | null> {
        const candidates = (Array.isArray(this.nodes) ? this.nodes : [])
            .filter((n) => {
                if (!n || n.id === currentNode?.id) return false;
                if (n.type !== 'video' && n.type !== 'storyboard') return false;
                const imgUrl =
                    n.data?.startFrameUrl ||
                    n.data?.originalSceneImageUrl ||
                    (!n.data?.isVideo ? n.data?.imageUrl : '');
                if (!imgUrl) return false;
                if (currentStyleSig) {
                    return n.data?.styleAppliedSig === currentStyleSig;
                }
                return true;
            })
            .sort(
                (a, b) =>
                    (Number(a.data?.sceneIndex) || 0) -
                    (Number(b.data?.sceneIndex) || 0),
            );
        if (candidates.length === 0) return null;
        const anchorNode = candidates[0];
        const anchorUrl =
            anchorNode.data?.startFrameUrl ||
            anchorNode.data?.originalSceneImageUrl ||
            anchorNode.data?.imageUrl;
        if (!anchorUrl) return null;
        try {
            const b64 = this.extractCleanBase64(
                await this.getBase64FromImageUrl(anchorUrl),
            );
            if (!b64 || b64.length <= 64) return null;
            const lowerUrl = String(anchorUrl).toLowerCase();
            return {
                base64: b64,
                mimeType:
                    lowerUrl.endsWith('.jpg') || lowerUrl.endsWith('.jpeg')
                        ? 'image/jpeg'
                        : 'image/png',
                fileName: 'continuity_anchor.png',
                role: 'continuity',
                label:
                    anchorNode.title ||
                    `Scene ${(Number(anchorNode.data?.sceneIndex) || 0) + 1}`,
            };
        } catch {
            return null;
        }
    }

    private stripMasterStyleForLockedFrame(
        text: string,
        hasProjectStyleRefs: boolean,
    ): string {
        let out = String(text || '')
            .replace(/\[GLOBAL STYLE AUTHORITY:[^\]]*\]\s*/gi, '')
            .replace(/^Setting & mood[^\n]*\n?/gim, '')
            .replace(/^Master Style:[^\n]*\n?/gim, '');
        if (hasProjectStyleRefs) {
            out = this.stripConflictingLiveActionTokens(out);
        }
        return out.replace(/\n{3,}/g, '\n\n').trim();
    }

    private stripConflictingLiveActionTokens(text: string): string {
        return String(text || '')
            .replace(/\([^)]*live[\s-]*action[^)]*\)/gi, '')
            .replace(/\([^)]*cinematic(?:\s+lighting)?[^)]*\)/gi, '')
            .replace(/\blive[\s-]*action\b/gi, '')
            .replace(/Phong\s+cách\s+điện\s+ảnh\s+người\s+thật/g, 'Phong cách')
            .replace(/phong\s+cách\s+điện\s+ảnh\s+người\s+thật/gi, 'phong cách')
            .replace(/Phong\s+cách\s+điện\s+ảnh/g, 'Phong cách')
            .replace(/phong\s+cách\s+điện\s+ảnh/gi, 'phong cách')
            .replace(/ánh\s+sáng\s+điện\s+ảnh/gi, 'ánh sáng')
            .replace(/điện\s+ảnh/gi, '')
            .replace(/người\s+thật/gi, '')
            .replace(/\bcinematic(?:\s+lighting)?\b/gi, '')
            .replace(/\b(?:photo|hyper|ultra|semi)[\s-]*realistic\b/gi, '')
            .replace(/\breal[\s-]*life\b/gi, '')
            .replace(/\bshot\s+on\s+\d+mm\s+lens\b/gi, '')
            .replace(/\b\d+mm\s+lens\b/gi, '')
            .replace(/\b(?:8k|4k|uhd|1080p|2k)\s*(?:resolution|sắc\s+nét|hd)?\b/gi, '')
            .replace(/\bđộ\s+phân\s+giải\s*(?:1080p|4k|8k|2k)?\s*(?:sắc\s+nét)?\b/gi, '')
            .replace(/\bfilm\s+(?:grain|still|look)\b/gi, '')
            .replace(/màu\s+phim/gi, 'bảng màu')
            .replace(/\b(?:raw\s+photo|dslr|canon|nikon|sony\s+a7|arri\s+alexa)\b/gi, '')
            .replace(/\(\s*\)/g, '')
            .replace(/\s+([,.;])/g, '$1')
            .replace(/(?:,\s*){2,}/g, ', ')
            .replace(/,\s*\./g, '.')
            .replace(/\s{2,}/g, ' ')
            .replace(/^\s*[,.;]+\s*/, '')
            .trim();
    }

    getStyleRefPreviewUrl(item: { name: string; mimeType: string; url?: string; base64?: string }): any {
        if (item?.url) return this.getSafeUrl(item.url);
        if (item?.base64) {
            return this.sanitizer.bypassSecurityTrustResourceUrl(
                `data:${item.mimeType || 'image/png'};base64,${item.base64}`,
            );
        }
        return '';
    }

    removeProjectStyleReference(index: number): void {
        if (!Array.isArray(this.projectData?.styleReferences)) return;
        this.projectData.styleReferences.splice(index, 1);
        this.projectData.styleReferences = [...this.projectData.styleReferences];
        if (this.projectData.styleReferences.length === 0) {
            this.projectData.styleDescription = '';
            this.projectData.styleDescriptionSig = '';
        } else {
            this.projectData.styleDescriptionSig = '';
        }
        this._styleDescWarnedSig = '';
        this.saveProject(true);
        this.cdr.detectChanges();
    }

    private async resolveProjectStyleRefParts(): Promise<
        { inlineData: { data: string; mimeType: string }; referenceType: 'STYLE'; fileName: string }[]
    > {
        const refs = this.getProjectStyleReferences();
        if (refs.length === 0) return [];
        const parts: {
            inlineData: { data: string; mimeType: string };
            referenceType: 'STYLE';
            fileName: string;
        }[] = [];
        for (const ref of refs) {
            let b64 = this.extractCleanBase64(ref.base64);
            if (!b64 && ref.url) {
                const cached = this._styleRefB64Cache.get(ref.url);
                if (cached) {
                    b64 = cached;
                } else {
                    try {
                        const loaded = await this.getBase64FromImageUrl(ref.url);
                        if (loaded) {
                            b64 = this.extractCleanBase64(loaded);
                            this._styleRefB64Cache.set(ref.url, b64);
                        }
                    } catch (_) {}
                }
            }
            if (!b64) continue;
            parts.push({
                inlineData: {
                    data: b64,
                    mimeType: ref.mimeType || 'image/png',
                },
                referenceType: 'STYLE',
                fileName: ref.name || 'style_reference.png',
            });
        }
        return parts;
    }

    triggerFileInput(type: string) {
        this.pendingFileType = type;
        if (this.hiddenFileInput?.nativeElement) {
            this.hiddenFileInput.nativeElement.accept =
                type === 'REFERENCE_AUDIO'
                    ? 'audio/mpeg,audio/wav,audio/mp3,audio/x-wav,.mp3,.wav,audio/*'
                    : type === 'STYLE'
                      ? 'image/*'
                      : 'image/*,video/*,audio/*,.mp3,.wav';
            this.hiddenFileInput.nativeElement.click();
        }
    }

    private inferSelectedFileMime(file: File, requestedType: string): string {
        const rawType = String(file?.type || '').trim().toLowerCase();
        if (rawType && rawType !== 'application/octet-stream') {
            return rawType;
        }
        const nameLower = String(file?.name || '').trim().toLowerCase();
        if (nameLower.endsWith('.wav')) return 'audio/wav';
        if (nameLower.endsWith('.mp3')) return 'audio/mpeg';
        if (nameLower.endsWith('.m4a')) return 'audio/mp4';
        if (nameLower.endsWith('.ogg')) return 'audio/ogg';
        if (nameLower.endsWith('.aac')) return 'audio/aac';
        if (nameLower.endsWith('.png')) return 'image/png';
        if (nameLower.endsWith('.webp')) return 'image/webp';
        if (nameLower.endsWith('.gif')) return 'image/gif';
        if (nameLower.endsWith('.mp4')) return 'video/mp4';
        if (nameLower.endsWith('.mov')) return 'video/quicktime';
        if (nameLower.endsWith('.webm')) return 'video/webm';
        if (requestedType === 'REFERENCE_AUDIO') return 'audio/mpeg';
        return 'image/jpeg';
    }

    private async measureDataUrlAudioDurationSec(dataUrl: string): Promise<number> {
        if (!dataUrl || typeof document === 'undefined') return 0;
        return new Promise<number>((resolve) => {
            try {
                const audio = document.createElement('audio');
                audio.preload = 'metadata';
                const timer = setTimeout(() => resolve(0), 4000);
                audio.onloadedmetadata = () => {
                    clearTimeout(timer);
                    resolve(
                        isFinite(audio.duration) && audio.duration > 0
                            ? audio.duration
                            : 0,
                    );
                };
                audio.onerror = () => {
                    clearTimeout(timer);
                    resolve(0);
                };
                audio.src = dataUrl;
            } catch {
                resolve(0);
            }
        });
    }

    private async persistStartFrameForScene(
        node: NodeItem,
        dataUrl: string,
        base64Raw: string,
        mimeType: string,
    ) {
        if (!node) return;
        let savedUrl = '';
        const ext = String(mimeType || '').includes('png') ? 'png' : 'jpg';
        const safeFileName = `start_frame_${node.id}_${Date.now()}.${ext}`;
        const electronWin =
            typeof window !== 'undefined' ? (window as any).electron : null;
        const username = this.projectData?.username || 'anonymous';
        const projectUuid = this.uuid || this.projectData?.uuid || 'default';

        if (electronWin && electronWin.saveBase64 && base64Raw) {
            try {
                const res = await electronWin.saveBase64({
                    base64: base64Raw,
                    fileName: safeFileName,
                    folder: 'images',
                    username: username,
                    customDir: `tts/${username}/${projectUuid}`,
                });
                if (res && res.success && res.path) {
                    savedUrl = `file://${res.path.replace(/\\/g, '/')}`;
                }
            } catch {
                // fallback
            }
        }
        if (!savedUrl) {
            savedUrl = dataUrl;
        }
        if (!node.data) node.data = {};
        node.data.startFrameUrl = savedUrl;
        node.data.originalSceneImageUrl = savedUrl;
        if (node.data.sceneData) {
            node.data.sceneData.originalImageUrl = savedUrl;
        }
    }

    onFileSelected(event: any) {
        const files = event.target.files;
        const requestedType = this.pendingFileType;
        if (files && files.length > 0) {
            for (let i = 0; i < files.length; i++) {
                const file: File = files[i];
                const resolvedMime = this.inferSelectedFileMime(
                    file,
                    requestedType,
                );
                const isAudio =
                    requestedType === 'REFERENCE_AUDIO' ||
                    resolvedMime.startsWith('audio/');
                const effectiveRefType = isAudio
                    ? 'REFERENCE_AUDIO'
                    : requestedType;
                const reader = new FileReader();
                reader.onload = async () => {
                    const dataUrl = reader.result as string;
                    const base64String = dataUrl.split(',')[1] || '';

                    if (requestedType === 'STYLE' && resolvedMime.startsWith('image/')) {
                        if (!this.projectData) this.projectData = {};
                        const username = this.projectData?.username || 'anonymous';
                        const projectUuid = this.uuid || this.projectData?.uuid || 'default';
                        const electronWin = typeof window !== 'undefined' ? (window as any).electron : null;
                        let savedEntry: { name: string; mimeType: string; url?: string; base64?: string } = {
                            name: file.name || 'style_reference.png',
                            mimeType: resolvedMime,
                            base64: base64String,
                        };
                        if (electronWin?.saveBase64 && base64String) {
                            const ext = resolvedMime.includes('png')
                                ? 'png'
                                : resolvedMime.includes('webp')
                                  ? 'webp'
                                  : 'jpg';
                            try {
                                const res = await electronWin.saveBase64({
                                    base64: base64String,
                                    fileName: `style_${Date.now()}_${i + 1}.${ext}`,
                                    folder: 'style',
                                    username,
                                    customDir: `tts/${username}/${projectUuid}`,
                                });
                                if (res?.success && res?.path) {
                                    const fileUrl = `file://${res.path.replace(/\\/g, '/')}`;
                                    this._styleRefB64Cache.set(fileUrl, base64String);
                                    savedEntry = {
                                        name: file.name || 'style_reference.png',
                                        mimeType: resolvedMime,
                                        url: fileUrl,
                                    };
                                }
                            } catch (_) {}
                        }
                        if (!Array.isArray(this.projectData.styleReferences)) {
                            this.projectData.styleReferences = [];
                        }
                        this.projectData.styleReferences = [
                            ...this.projectData.styleReferences,
                            savedEntry,
                        ];
                        this.projectData.styleDescriptionSig = '';
                        this._styleDescWarnedSig = '';
                        this.saveProject(true);
                        this.toastr.success(
                            `Đã gắn ảnh phong cách "${file.name}" áp dụng xuyên suốt cả video.`,
                        );
                        void this.refreshProjectStyleDescription(true);
                        this.cdr.detectChanges();
                        return;
                    }

                    let detectedAudioDur = 0;
                    if (isAudio) {
                        detectedAudioDur =
                            await this.measureDataUrlAudioDurationSec(dataUrl);
                        // Xóa tệp giọng đọc cũ trong hàng đợi nếu chọn tệp mới
                        this.attachedFiles = this.attachedFiles.filter(
                            (f) =>
                                f.referenceType !== 'REFERENCE_AUDIO' &&
                                !String(f.mimeType || '').startsWith('audio/'),
                        );
                    }

                    this.attachedFiles.push({
                        file: file,
                        base64: base64String,
                        mimeType: resolvedMime,
                        url: dataUrl,
                        referenceType: effectiveRefType,
                        durationSec: detectedAudioDur || undefined,
                    });

                    if (isAudio && this.selectedNode?.type === 'video') {
                        await this.persistCustomAvatarAudioForScene(
                            this.selectedNode,
                            dataUrl,
                            base64String,
                            resolvedMime,
                            file.name,
                            detectedAudioDur,
                        );
                        this.setSceneAiAvatarFlag(this.selectedNode, true);
                        this.ensureSeedanceAvatarModelSelected();
                    }

                    this.cdr.detectChanges();
                };
                reader.readAsDataURL(file);
            }
        }
        // reset input
        if (this.hiddenFileInput) {
            this.hiddenFileInput.nativeElement.value = '';
        }
    }

    isAiAvatarEnabled(node?: NodeItem | null): boolean {
        const target = node || this.selectedNode;
        if (!target || target.type !== 'video') return false;
        return Boolean(
            target.data?.aiAvatarMode ??
                target.data?.sceneData?.videos?.[0]?.aiAvatarMode,
        );
    }

    hasAttachedAudioInQueue(): boolean {
        return this.attachedFiles.some(
            (f) =>
                f.referenceType === 'REFERENCE_AUDIO' ||
                String(f.mimeType || '').startsWith('audio/'),
        );
    }

    getPersistedAvatarAudioName(node?: NodeItem | null): string {
        const target = node || this.selectedNode;
        if (!target || target.type !== 'video') return '';
        return (
            target.data?.avatarAudioName ||
            target.data?.sceneData?.videos?.[0]?.avatarAudioName ||
            ''
        );
    }

    clearPersistedAvatarAudio(event?: Event) {
        if (event) {
            event.stopPropagation();
        }
        this.attachedFiles = this.attachedFiles.filter(
            (f) =>
                f.referenceType !== 'REFERENCE_AUDIO' &&
                !String(f.mimeType || '').startsWith('audio/'),
        );
        if (!this.selectedNode || this.selectedNode.type !== 'video') {
            this.cdr.detectChanges();
            return;
        }
        if (this.selectedNode.data) {
            this.selectedNode.data.avatarAudioUrl = null;
            this.selectedNode.data.avatarAudioName = null;
            this.selectedNode.data.avatarAudioDuration = null;
            if (this.selectedNode.data.sceneData?.videos?.[0]) {
                this.selectedNode.data.sceneData.videos[0].avatarAudioUrl =
                    null;
                this.selectedNode.data.sceneData.videos[0].avatarAudioName =
                    null;
                this.selectedNode.data.sceneData.videos[0].avatarAudioDuration =
                    null;
            }
            const sIdx = this.selectedNode.data.sceneIndex;
            if (
                sIdx !== undefined &&
                sIdx !== null &&
                this.projectData?.scenes?.[sIdx]?.videos?.[0]
            ) {
                this.projectData.scenes[sIdx].videos[0].avatarAudioUrl = null;
                this.projectData.scenes[sIdx].videos[0].avatarAudioName = null;
                this.projectData.scenes[sIdx].videos[0].avatarAudioDuration =
                    null;
            }
        }
        this.saveEditorState();
        this.saveProject(true);
        this.cdr.detectChanges();
    }

    private setSceneAiAvatarFlag(node: NodeItem, enabled: boolean) {
        if (!node.data) node.data = {};
        node.data.aiAvatarMode = enabled;
        if (node.data.sceneData) {
            if (
                !node.data.sceneData.videos ||
                node.data.sceneData.videos.length === 0
            ) {
                node.data.sceneData.videos = [{}];
            }
            node.data.sceneData.videos[0].aiAvatarMode = enabled;
        }
        const sIdx = node.data.sceneIndex;
        if (
            sIdx !== undefined &&
            sIdx !== null &&
            this.projectData?.scenes?.[sIdx]
        ) {
            if (
                !this.projectData.scenes[sIdx].videos ||
                this.projectData.scenes[sIdx].videos.length === 0
            ) {
                this.projectData.scenes[sIdx].videos = [{}];
            }
            this.projectData.scenes[sIdx].videos[0].aiAvatarMode = enabled;
        }
    }

    private ensureSeedanceAvatarModelSelected() {
        const cur = String(this.selectedVideoModel || '').toLowerCase();
        if (!cur.includes('seedance-2') && !cur.includes('magi-2') && !cur.includes('magi2')) {
            const preferred =
                this.availableModels.find(
                    (m) => m.toLowerCase() === 'doubao-seedance-2-5-260628-global',
                ) ||
                this.availableModels.find((m) =>
                    m.toLowerCase().includes('seedance-2-5'),
                ) ||
                'doubao-seedance-2-5-260628-global';
            this.selectedVideoModel = preferred;
            this.toastr.info(
                `Đã chọn model ${preferred} để đồng bộ khẩu hình AI Avatar.`,
                'AI Avatar',
            );
        }
    }

    private async persistCustomAvatarAudioForScene(
        node: NodeItem,
        dataUrl: string,
        base64Raw: string,
        mimeType: string,
        originalName: string,
        durationSec = 0,
    ) {
        let savedUrl = '';
        const ext = mimeType.includes('wav') ? 'wav' : 'mp3';
        const safeFileName = `avatar_voice_${node.id}_${Date.now()}.${ext}`;
        const electronWin =
            typeof window !== 'undefined' ? (window as any).electron : null;
        const username = this.projectData?.username || 'anonymous';
        const projectUuid = this.uuid || this.projectData?.uuid || 'default';

        if (electronWin && electronWin.saveBase64) {
            try {
                const res = await electronWin.saveBase64({
                    base64: base64Raw,
                    fileName: safeFileName,
                    folder: 'audio',
                    username: username,
                    customDir: `tts/${username}/${projectUuid}`,
                });
                if (res && res.success && res.path) {
                    savedUrl = `file://${res.path.replace(/\\/g, '/')}`;
                }
            } catch (e) {
                console.warn('[AI Avatar] Lỗi lưu audio cục bộ:', e);
            }
        }

        if (!savedUrl) {
            savedUrl = dataUrl;
        }

        if (!node.data) node.data = {};
        node.data.avatarAudioUrl = savedUrl;
        node.data.avatarAudioName = originalName;
        if (durationSec > 0) {
            node.data.avatarAudioDuration = durationSec;
        }
        if (node.data.sceneData) {
            if (
                !node.data.sceneData.videos ||
                node.data.sceneData.videos.length === 0
            ) {
                node.data.sceneData.videos = [{}];
            }
            node.data.sceneData.videos[0].avatarAudioUrl = savedUrl;
            node.data.sceneData.videos[0].avatarAudioName = originalName;
            if (durationSec > 0) {
                node.data.sceneData.videos[0].avatarAudioDuration = durationSec;
            }
        }
        const sIdx = node.data.sceneIndex;
        if (
            sIdx !== undefined &&
            sIdx !== null &&
            this.projectData?.scenes?.[sIdx]
        ) {
            if (
                !this.projectData.scenes[sIdx].videos ||
                this.projectData.scenes[sIdx].videos.length === 0
            ) {
                this.projectData.scenes[sIdx].videos = [{}];
            }
            this.projectData.scenes[sIdx].videos[0].avatarAudioUrl = savedUrl;
            this.projectData.scenes[sIdx].videos[0].avatarAudioName =
                originalName;
            if (durationSec > 0) {
                this.projectData.scenes[sIdx].videos[0].avatarAudioDuration =
                    durationSec;
            }
        }
        this.saveEditorState();
        this.saveProject(true);
    }

    private resolveAvatarDialogueText(
        node: NodeItem,
        attachedAudioName?: string,
    ): string {
        if (!node) return '';

        // 1. Nếu tên file .wav/.mp3 trùng với một đoạn thoại trong kịch bản dự án -> lấy chính xác 100% lời thoại của file đó
        const cleanAttName = String(attachedAudioName || '')
            .trim()
            .toLowerCase();
        if (cleanAttName && Array.isArray(this.projectData?.scenes)) {
            for (const sc of this.projectData.scenes) {
                for (const sub of sc?.subtitles || []) {
                    const subAud = String(sub?.audioUrl || '').toLowerCase();
                    if (
                        subAud &&
                        (subAud.endsWith('/' + cleanAttName) ||
                            subAud.endsWith('\\' + cleanAttName) ||
                            subAud === cleanAttName)
                    ) {
                        const matchedTxt = String(sub?.text || '').trim();
                        if (matchedTxt) return matchedTxt;
                    }
                }
            }
        }

        // 2. Lấy lời thoại từ các node TTS nối trực tiếp vào cảnh trên Canvas
        const connectedTts = this.connections
            .filter((c) => c.toNode === node.id)
            .map((c) => this.nodes.find((n) => n.id === c.fromNode))
            .filter((n): n is NodeItem => Boolean(n && n.type === 'tts'))
            .sort((a, b) => (a.y || 0) - (b.y || 0));
        if (connectedTts.length > 0) {
            const ttsJoined = connectedTts
                .map((n) => String(n.data?.text || '').trim())
                .filter(Boolean)
                .join(' ');
            if (ttsJoined) return ttsJoined;
        }

        // 3. Lấy từ subtitles của sceneData hoặc projectData.scenes[sIdx]
        const sceneSubs =
            node.data?.sceneData?.subtitles ||
            (node.data?.sceneIndex !== undefined &&
            node.data?.sceneIndex !== null
                ? this.projectData?.scenes?.[node.data.sceneIndex]?.subtitles
                : null);
        if (Array.isArray(sceneSubs) && sceneSubs.length > 0) {
            const subJoined = sceneSubs
                .map((s: any) => String(s?.text || '').trim())
                .filter(Boolean)
                .join(' ');
            if (subJoined) return subJoined;
        }

        // 4. Lấy từ script của cảnh
        const scriptTxt = String(
            node.data?.text ||
                node.data?.sceneData?.script ||
                (node.data?.sceneIndex !== undefined &&
                node.data?.sceneIndex !== null
                    ? this.projectData?.scenes?.[node.data.sceneIndex]?.script
                    : '') ||
                '',
        ).trim();
        return scriptTxt;
    }

    private parseAudioNodeDurationSeconds(rawDur: any): number {
        if (typeof rawDur === 'number' && !isNaN(rawDur) && rawDur > 0) {
            return rawDur;
        }
        const s = String(rawDur || '').trim();
        if (!s) return 0;
        const mmss = s.match(/^(\d+):(\d+(?:\.\d+)?)$/);
        if (mmss) {
            return parseInt(mmss[1], 10) * 60 + parseFloat(mmss[2]);
        }
        const secMatch = s.match(/(\d+(?:\.\d+)?)\s*s/i);
        if (secMatch) {
            return parseFloat(secMatch[1]);
        }
        const num = parseFloat(s);
        return !isNaN(num) && num > 0 ? num : 0;
    }

    getConnectedSceneAudioSources(node?: NodeItem | null): {
        urls: string[];
        label: string;
        durationSec: number;
        fromSceneSubtitles: boolean;
    } {
        const target = node || this.selectedNode;
        if (!target || target.type !== 'video') {
            return {
                urls: [],
                label: '',
                durationSec: 0,
                fromSceneSubtitles: false,
            };
        }

        // 1. Ưu tiên tệp .mp3 / .wav người dùng tải riêng cho cảnh
        const customUrl =
            target.data?.avatarAudioUrl ||
            target.data?.sceneData?.videos?.[0]?.avatarAudioUrl;
        if (customUrl) {
            const customName =
                target.data?.avatarAudioName ||
                target.data?.sceneData?.videos?.[0]?.avatarAudioName ||
                'Audio riêng';
            const customDur = Number(
                target.data?.avatarAudioDuration ||
                    target.data?.sceneData?.videos?.[0]?.avatarAudioDuration ||
                    0,
            );
            const cleanLower = String(customName || '').toLowerCase();
            const sameAsSceneSub = Boolean(
                cleanLower &&
                    target.data?.sceneData?.subtitles?.some((s: any) =>
                        String(s?.audioUrl || '')
                            .toLowerCase()
                            .endsWith(cleanLower),
                    ),
            );
            return {
                urls: [customUrl],
                label:
                    customDur > 0
                        ? `${customName} (${customDur.toFixed(1)}s)`
                        : customName,
                durationSec: customDur,
                fromSceneSubtitles: sameAsSceneSub,
            };
        }

        // 2. Node âm thanh (type === 'tts') nối trực tiếp vào cảnh trên Canvas
        const connectedTtsNodes = this.connections
            .filter((c) => c.toNode === target.id)
            .map((c) => this.nodes.find((n) => n.id === c.fromNode))
            .filter(
                (n): n is NodeItem =>
                    Boolean(n && n.type === 'tts' && n.data?.audioUrl),
            )
            .sort((a, b) => (a.y || 0) - (b.y || 0));

        if (connectedTtsNodes.length > 0) {
            const urls = connectedTtsNodes
                .map((n) => String(n.data.audioUrl))
                .filter(Boolean);
            const totalDur = connectedTtsNodes.reduce(
                (sum, n) =>
                    sum +
                    (this.parseAudioNodeDurationSeconds(n.data?.duration) ||
                        this.parseAudioNodeDurationSeconds(n.subtitle)),
                0,
            );
            const hasSubLink = Boolean(
                target.data?.sceneData?.subtitles?.some((s: any) => s?.audioUrl),
            );
            return {
                urls,
                label:
                    connectedTtsNodes.length === 1
                        ? connectedTtsNodes[0].data?.duration ||
                          connectedTtsNodes[0].subtitle ||
                          'Audio nối sẵn'
                        : `${connectedTtsNodes.length} đoạn thoại`,
                durationSec: totalDur,
                fromSceneSubtitles: hasSubLink,
            };
        }

        // 3. Dự phòng từ mảng subtitles trong sceneData
        const subs = (target.data?.sceneData?.subtitles || []).filter(
            (s: any) => Boolean(s?.audioUrl),
        );
        if (subs.length > 0) {
            const urls = subs.map((s: any) => String(s.audioUrl));
            const subDur = subs.reduce(
                (sum: number, s: any) =>
                    sum + this.parseAudioNodeDurationSeconds(s.duration),
                0,
            );
            return {
                urls,
                label:
                    subDur > 0 ? `${Math.round(subDur)}s` : `${subs.length} thoại`,
                durationSec: subDur,
                fromSceneSubtitles: true,
            };
        }

        return {
            urls: [],
            label: '',
            durationSec: 0,
            fromSceneSubtitles: false,
        };
    }

    getSceneAvatarAudioBadge(node?: NodeItem | null): string {
        const target = node || this.selectedNode;
        if (!target || target.type !== 'video') return '';
        const queuedAudio = this.attachedFiles.find(
            (f) =>
                f.referenceType === 'REFERENCE_AUDIO' ||
                String(f.mimeType || '').startsWith('audio/'),
        );
        if (queuedAudio) {
            return queuedAudio.file?.name || 'Audio đính kèm';
        }
        const info = this.getConnectedSceneAudioSources(target);
        return info.label || '';
    }

    toggleAiAvatarMode() {
        if (!this.selectedNode || this.selectedNode.type !== 'video') return;
        const nextVal = !this.isAiAvatarEnabled(this.selectedNode);
        this.setSceneAiAvatarFlag(this.selectedNode, nextVal);

        if (nextVal) {
            this.ensureSeedanceAvatarModelSelected();
            const hasQueuedAudio = this.hasAttachedAudioInQueue();
            const connectedInfo = this.getConnectedSceneAudioSources(
                this.selectedNode,
            );
            if (!hasQueuedAudio && connectedInfo.urls.length === 0) {
                this.toastr.info(
                    'Chọn tệp giọng đọc (.mp3 hoặc .wav) hoặc nối node thoại vào cảnh để nhân vật nhép miệng.',
                    'AI Avatar',
                );
                this.triggerFileInput('REFERENCE_AUDIO');
            } else {
                this.toastr.success(
                    'Đã bật chế độ AI Avatar (khớp khẩu hình theo giọng đọc) cho phân cảnh này.',
                );
            }
        } else {
            this.toastr.info('Đã tắt chế độ AI Avatar cho phân cảnh này.');
        }

        this.saveEditorState();
        this.saveProject(true);
        this.cdr.detectChanges();
    }

    removeAttachedFile(index: number) {
        this.attachedFiles.splice(index, 1);
    }

    getFirstFrame() {
        return this.attachedFiles.find(
            (f) => f.referenceType === 'START_FRAME',
        );
    }

    getLastFrame() {
        return this.attachedFiles.find((f) => f.referenceType === 'END_FRAME');
    }

    getRegularFiles() {
        return this.attachedFiles.filter(
            (f) =>
                f.referenceType !== 'START_FRAME' &&
                f.referenceType !== 'END_FRAME' &&
                f.referenceType !== 'REFERENCE_AUDIO' &&
                !String(f.mimeType || '').startsWith('audio/'),
        );
    }

    hasFrameAttached() {
        return this.getFirstFrame() != null || this.getLastFrame() != null;
    }

    removeFileByRef(file: any) {
        const idx = this.attachedFiles.indexOf(file);
        if (idx > -1) {
            this.attachedFiles.splice(idx, 1);
        }
    }

    swapFrames() {
        const first = this.getFirstFrame();
        const last = this.getLastFrame();
        if (first) first.referenceType = 'END_FRAME';
        if (last) last.referenceType = 'START_FRAME';
    }

    openAudioGeneration(node?: NodeItem) {
        const targetNode = node || this.selectedNode;
        const isSpecificNode = !!targetNode;

        if (isSpecificNode && targetNode.type === 'tts') {
            if (
                targetNode.data?.sceneData &&
                Object.keys(targetNode.data.sceneData).length > 0
            ) {
                const sceneData = targetNode.data.sceneData;
                if (sceneData.subtitles) {
                    sceneData.subtitles.forEach(
                        (sub: any) => (sub.audioUrl = null),
                    );
                }
            } else {
                targetNode.data.audioUrl = null;
            }
        }

        const dialogRef = this.dialog.open(AudioGenerationComponent, {
            width: '400px',
            maxWidth: '100vw',
            data: {
                ...this.projectData,
                selectedModel: this.selectedModel,
                scenePrompt: targetNode?.data?.text || '',
                targetSceneIndex: isSpecificNode
                    ? targetNode.data.sceneIndex
                    : null,
                standaloneTTSNode:
                    isSpecificNode &&
                    targetNode.type === 'tts' &&
                    (!targetNode.data.sceneData ||
                        Object.keys(targetNode.data.sceneData).length === 0)
                        ? targetNode
                        : null,
            },
        });

        dialogRef.afterClosed().subscribe((data) => {
            if (data && data.action === 'start') {
                this.generateAudioInBackground(
                    data,
                    targetNode,
                    isSpecificNode,
                );
            } else if (data && !data.action) {
                // Backward compatibility
                this.projectData = data;
                this.saveEditorState();
                this.buildGraphFromData(this.projectData);
                this.cdr.detectChanges();
            }
        });
    }

    async generateAudioInBackground(
        config: any,
        targetNode: NodeItem,
        isSpecificNode: boolean,
    ) {
        const pendingSubs: {
            sub: any;
            sIdx: number;
            subIdx: number;
            globalIndex: number;
        }[] = [];
        let globalCounter = 0;

        // Gom dữ liệu
        if (
            isSpecificNode &&
            targetNode.type === 'tts' &&
            (!targetNode.data.sceneData ||
                Object.keys(targetNode.data.sceneData).length === 0)
        ) {
            targetNode.data.isGeneratingAudio = true;
            this.cdr.detectChanges();
            pendingSubs.push({
                sub: targetNode.data,
                sIdx: -1,
                subIdx: -1,
                globalIndex: 0,
            });
        } else if (this.projectData.scenes) {
            this.projectData.scenes.forEach((scene: any, sIdx: number) => {
                const targetSceneIndex = isSpecificNode
                    ? targetNode.data.sceneIndex
                    : null;
                if (
                    targetSceneIndex !== undefined &&
                    targetSceneIndex !== null &&
                    targetSceneIndex !== sIdx
                ) {
                    return;
                }
                if (targetSceneIndex === sIdx && targetNode) {
                    targetNode.data.isGeneratingAudio = true;
                }
                scene.subtitles.forEach((sub: any, subIdx: number) => {
                    if (!sub.audioUrl) {
                        pendingSubs.push({
                            sub,
                            sIdx,
                            subIdx,
                            globalIndex: globalCounter,
                        });
                    }
                    globalCounter++;
                });
            });
            this.cdr.detectChanges();
        }

        if (pendingSubs.length === 0) return;

        this.toastr.info(
            `Bắt đầu xử lý ${pendingSubs.length} mục...`,
            'System',
        );

        const edgeVoices = ['vi-VN-NamMinhNeural', 'vi-VN-HoaiMyNeural'];
        const isEdgeVoice = edgeVoices.includes(config.selectedVoice);
        const isTTSTypeVoice =
            config.selectedVoice.indexOf('tts.type.vn') !== -1;
        const concurrencyLimit = isEdgeVoice || isTTSTypeVoice ? 3 : 1;

        try {
            let currentIndex = 0;
            const worker = async () => {
                while (currentIndex < pendingSubs.length) {
                    const taskIndex = currentIndex++;
                    const item = pendingSubs[taskIndex];

                    await this.generateAudioForSub(
                        item.sub,
                        item.globalIndex,
                        config,
                    );

                    this.ngZone.run(() => {
                        this.saveEditorState();
                        this.buildGraphFromData(this.projectData);
                        this.cdr.detectChanges();
                    });
                }
            };

            const workers = [];
            for (let i = 0; i < concurrencyLimit; i++) {
                workers.push(worker());
            }
            await Promise.all(workers);

            this.ngZone.run(() => {
                this.nodes.forEach((n) => {
                    if (n.data) n.data.isGeneratingAudio = false;
                });
                if (this.projectData.scenes) {
                    this.projectData.scenes.forEach((scene: any) => {
                        scene.subtitles.forEach((sub: any) => {
                            sub.isGeneratingAudio = false;
                        });
                    });
                }

                const hasErrors = pendingSubs.some((item) => item.sub.hasError);
                if (hasErrors) {
                    this.toastr.warning(
                        'Quá trình hoàn tất nhưng có lỗi xảy ra ở một số tiến trình.',
                    );
                } else {
                    this.toastr.success('Đã hoàn tất quá trình tạo audio!');
                }
                this.saveEditorState();
                this.buildGraphFromData(this.projectData);
                this.cdr.detectChanges();
            });
        } catch (err) {
            this.ngZone.run(() => {
                this.nodes.forEach((n) => {
                    if (n.data) n.data.isGeneratingAudio = false;
                });
                console.error('Concurrency processing error:', err);
                this.toastr.error(
                    'Có lỗi xảy ra trong quá trình xử lý liên tục.',
                );
                this.cdr.detectChanges();
            });
        }
    }

    toSlug(str: string): string {
        str = str || '';
        str = str.toLowerCase();
        str = str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        str = str.replace(/[đĐ]/g, 'd');
        str = str.replace(/([^0-9a-z-\s])/g, '');
        str = str.replace(/(\s+)/g, '-');
        str = str.replace(/^-+|-+$/g, '');
        return str;
    }

    async generateAudioForSub(
        sub: any,
        globalIndex: number,
        config: any,
    ): Promise<void> {
        return new Promise(async (resolve) => {
            if (!sub.text || !sub.text.trim()) {
                resolve();
                return;
            }
            const edgeVoices = ['vi-VN-NamMinhNeural', 'vi-VN-HoaiMyNeural'];
            const isEdgeVoice = edgeVoices.includes(config.selectedVoice);

            if (!isEdgeVoice && (!(window as any).electron || !(window as any).electron.invoke)) {
                this.toastr.error('Giọng đọc này cần chạy trên App Desktop (Electron).');
                resolve();
                return;
            }

            const username = this.projectData.username || 'anonymous';
            const subPath = `${username}/${this.projectData.uuid || 'default'}`;
            const prefix = (globalIndex >= 0 ? globalIndex + 1 : 0)
                .toString()
                .padStart(3, '0');
            const slug = this.toSlug(sub.text.substring(0, 50));

            let res: any;
            try {
                if (isEdgeVoice) {
                    const niceFilename = `${prefix}_${slug}`;
                    if ((window as any).electron && (window as any).electron.invoke) {
                        const payload = {
                            text: sub.text,
                            voice: config.selectedVoice,
                            rate: config.selectedRate,
                            pitch: config.selectedPitch,
                            filename: niceFilename,
                            username: subPath,
                        };
                        res = await (window as any).electron.invoke(
                            'tts-generate',
                            payload,
                        );
                    } else {
                        // CHẠY BẰNG BROWSER/CAPACITOR (IPAD/TABLET) THÔNG QUA REST PROXY
                        const rateNum = config.selectedRate || 1.0;
                        const pitchNum = config.selectedPitch || 0;
                        const ratePercent = Math.round((rateNum - 1.0) * 100);
                        const rateStr = ratePercent >= 0 ? `+${ratePercent}%` : `${ratePercent}%`;
                        const pitchStr = pitchNum >= 0 ? `+${pitchNum}Hz` : `${pitchNum}Hz`;

                        // Theo server của tài khoản đang dùng (không còn hard-code apiv1)
                        const proxyUrl = this.resolveTtsProxyUrl();

                        const response = await fetch(proxyUrl, {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                            },
                            body: JSON.stringify({
                                text: sub.text,
                                voice: config.selectedVoice,
                                rate: rateStr,
                                pitch: pitchStr,
                            }),
                        });

                        const data = await response.json();
                        if (!response.ok || !data.success || !data.audioBase64) {
                            throw new Error(data.message || data.error || 'Lỗi tạo âm thanh qua proxy server.');
                        }

                        const binaryStr = atob(data.audioBase64);
                        const len = binaryStr.length;
                        const bytes = new Uint8Array(len);
                        for (let i = 0; i < len; i++) {
                            bytes[i] = binaryStr.charCodeAt(i);
                        }
                        const blob = new Blob([bytes.buffer], { type: 'audio/mpeg' });
                        const fullUrl = URL.createObjectURL(blob);
                        res = { success: true, url: fullUrl, filePath: niceFilename };
                    }
                } else {
                    const isTTSTypeVoice =
                        config.selectedVoice.endsWith('tts.type.vn');
                    const isAusyncVoice =
                        config.selectedVoice.endsWith('ausynclab.io');

                    if (isTTSTypeVoice) {
                        const voice_id = config.selectedVoice.replace(
                            '-tts.type.vn',
                            '',
                        );
                        const niceFilename = `${prefix}_${slug}`;
                        const voice = await config.myvoices.filter(
                            (voice: any) =>
                                String(voice['id']) === String(voice_id),
                        );
                        let safeText = sub.text;
                        if (safeText.length < 150) {
                            safeText = safeText.replace(/[.!?\n]+/g, ', ');
                            safeText = safeText.replace(/,\s*$/, '').trim();
                        }
                        const payload = {
                            text: safeText,
                            voice_id: voice[0]['id'],
                            key: voice[0]['api_key'],
                            ref_audio_name: voice[0]['ref_audio_name'],
                            ref_text: voice[0]['ref_text'],
                            speed:
                                voice[0]['speed'] || config.selectedRate || 1.0,
                            num_step: voice[0]['num_step'] || 16,
                            filename: niceFilename,
                            username: subPath,
                        };
                        res = await (window as any).electron.invoke(
                            'tts-type-generate',
                            payload,
                        );
                    } else if (isAusyncVoice) {
                        const voice_id = config.selectedVoice.replace(
                            '-ausynclab.io',
                            '',
                        );
                        const niceFilename = `${prefix}_${slug}_ausync`;
                        const voice = await config.myvoices.filter(
                            (voice: any) =>
                                String(voice['id']) === String(voice_id),
                        );
                        const payload = {
                            text: sub.text,
                            voice_id: voice_id,
                            key: voice[0]['api_key'],
                            speed:
                                voice[0]['speed'] || config.selectedRate || 1.0,
                            filename: niceFilename,
                            username: subPath,
                        };
                        res = await (window as any).electron.invoke(
                            'tts-ausync-generate',
                            payload,
                        );
                    } else if (config.selectedVoice.startsWith('omnivoice-') || config.selectedVoice === 'omnivoice') {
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
                            text: sub.text,
                            voice_id: targetVoiceName,
                            ref_audio_name: refAudioName,
                            ref_text: '',
                            speed: config.selectedRate || 1.0,
                            num_step: 16,
                            filename: niceFilename,
                            username: subPath,
                            sst_url: sstUrl,
                        };
                        res = await (window as any).electron.invoke(
                            'tts-type-generate',
                            payload,
                        );
                    }
                }

                if (res && res.success !== false && !res.error) {
                    const rawPath = res.filePath || res.url || res.result;
                    if (rawPath) {
                        let finalAudioUrl = rawPath;
                        if (
                            !rawPath.startsWith('http://') &&
                            !rawPath.startsWith('https://') &&
                            !rawPath.startsWith('file://') &&
                            !rawPath.startsWith('media://')
                        ) {
                            finalAudioUrl = `file://${rawPath}`;
                        }
                        sub.audioUrl = finalAudioUrl;
                        if (
                            sub.sceneData &&
                            sub.sceneData.subtitles &&
                            sub.sceneData.subtitles.length > 0
                        ) {
                            sub.sceneData.subtitles[0].audioUrl = finalAudioUrl;
                        }
                        sub.hasError = false;
                        sub.errorMessage = '';
                    }
                } else {
                    let errorMsg = res?.error || 'Lỗi không xác định từ API';
                    if (
                        errorMsg.includes('CUDA error') ||
                        errorMsg.includes('device-side assert')
                    ) {
                        errorMsg =
                            'Hệ thống đang bị quá tải hoặc gặp sự cố phần cứng (GPU).';
                    }
                    console.error(
                        `Error processing sub ${sub.text}:`,
                        errorMsg,
                    );
                    this.toastr.error(`Lỗi tạo âm thanh: ${errorMsg}`);
                    sub.hasError = true;
                    sub.errorMessage = errorMsg;
                }
            } catch (err: any) {
                console.error(`Lỗi Electron cho sub ${sub.id}:`, err.message);
            } finally {
                resolve();
            }
        });
    }

    private safeUrlCache: { [url: string]: string } = {};
    private safeAudioUrlCache: { [url: string]: SafeUrl | string } = {};
    private safeVideoUrlCache: { [url: string]: string } = {};

    private _isInvalidPlaceholderUrl(url: string | null | undefined): boolean {
        if (!url || typeof url !== 'string') return true;
        const trimmed = url.trim();
        if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return true;
        if (/(^|\/)assets\/images\/placeholder\.jpg$/i.test(trimmed)) return true;
        return false;
    }

    getSafeUrl(url: string | null): string | null {
        if (this._isInvalidPlaceholderUrl(url)) return null;
        const raw = url!.trim();
        if (
            raw.startsWith('http://') ||
            raw.startsWith('https://') ||
            raw.startsWith('blob:') ||
            raw.startsWith('data:')
        ) {
            return raw;
        }

        let cleanUrl = raw.replace(/^unsafe:/, '');

        if (Capacitor.isNativePlatform() && !isRemoteBridgeEnabled()) {
            if (cleanUrl.startsWith('file://')) {
                cleanUrl = Capacitor.convertFileSrc(cleanUrl);
            } else if (cleanUrl.startsWith('/')) {
                cleanUrl = Capacitor.convertFileSrc('file://' + cleanUrl);
            }
            this.safeUrlCache[raw] = cleanUrl;
            return cleanUrl;
        }

        if (cleanUrl.startsWith('file://')) {
            let originalPath = cleanUrl.replace(/^file:\/\//i, '');
            if (!/^[a-zA-Z]:/.test(originalPath) && !originalPath.startsWith('/')) {
                originalPath = '/' + originalPath;
            }
            cleanUrl = `mediacors://SMART_FIND/?path=${encodeURIComponent(originalPath)}`;
        } else if (cleanUrl.startsWith('media://')) {
            cleanUrl = cleanUrl.replace(/^media:\/+/i, 'mediacors:///');
        } else if (cleanUrl.startsWith('/')) {
            cleanUrl = `mediacors://SMART_FIND/?path=${encodeURIComponent(cleanUrl)}`;
        } else if (/^[a-zA-Z]:[\\/]/.test(cleanUrl)) {
            cleanUrl = `mediacors://SMART_FIND/?path=${encodeURIComponent(cleanUrl.replace(/\\/g, '/'))}`;
        }

        if (isRemoteBridgeEnabled()) {
            return resolveRemoteMediaUrl(cleanUrl);
        }

        if (this.safeUrlCache[cleanUrl]) return this.safeUrlCache[cleanUrl];

        this.safeUrlCache[cleanUrl] = cleanUrl;
        return cleanUrl;
    }

    getSafeVideoUrl(url: string | null): string | null {
        if (this._isInvalidPlaceholderUrl(url)) return null;
        const raw = url!.trim();
        if (
            raw.startsWith('http://') ||
            raw.startsWith('https://') ||
            raw.startsWith('blob:') ||
            raw.startsWith('data:')
        ) {
            return raw;
        }

        let cleanUrl = raw.replace(/^unsafe:/, '');

        // Trên iOS / iPad Capacitor chạy độc lập (không ghép nối Desktop Bridge): dùng Capacitor.convertFileSrc()
        if (Capacitor.isNativePlatform() && !isRemoteBridgeEnabled()) {
            let capPath = cleanUrl;
            if (capPath.startsWith('media://')) {
                capPath = capPath.replace(/^media:\/+/i, '/');
            } else if (capPath.startsWith('mediacors://')) {
                capPath = capPath.replace(/^mediacors:\/+/i, '/');
            }
            if (capPath.startsWith('file://')) {
                cleanUrl = Capacitor.convertFileSrc(capPath);
            } else {
                if (!capPath.startsWith('/')) capPath = '/' + capPath;
                cleanUrl = Capacitor.convertFileSrc('file://' + capPath);
            }
            this.safeVideoUrlCache[raw] = cleanUrl;
            return cleanUrl;
        }

        let targetPath = '';

        if (cleanUrl.startsWith('file://')) {
            targetPath = cleanUrl.replace(/^file:\/\//i, '');
        } else if (cleanUrl.startsWith('media://')) {
            targetPath = cleanUrl.replace(/^media:\/+/i, '');
        } else if (cleanUrl.startsWith('mediacors://')) {
            targetPath = cleanUrl.replace(/^mediacors:\/+/i, '');
            if (targetPath.toLowerCase().startsWith('smart_find/')) {
                const qIdx = targetPath.indexOf('?');
                if (qIdx !== -1) {
                    const p = new URLSearchParams(targetPath.substring(qIdx + 1));
                    targetPath = p.get('path') || targetPath;
                }
            }
        } else {
            targetPath = cleanUrl;
        }

        if (!/^[a-zA-Z]:/.test(targetPath) && !targetPath.startsWith('/')) {
            targetPath = '/' + targetPath;
        }

        // Tách suffix ?v=... / ?_t=... / ?t=... hoặc #t=... hợp lệ ở cuối (nếu có) trước khi mã hóa đường dẫn tệp
        let suffix = '';
        const hashMatch = targetPath.match(/(#t=[\d.,]+)$/i);
        if (hashMatch) {
            suffix = hashMatch[1] + suffix;
            targetPath = targetPath.slice(0, -hashMatch[1].length);
        }
        const queryMatch = targetPath.match(/(\?(?:v|_t|t)=\d+)$/i);
        if (queryMatch) {
            suffix = queryMatch[1] + suffix;
            targetPath = targetPath.slice(0, -queryMatch[1].length);
        }

        const normalizedPath = targetPath.replace(/\\/g, '/').replace(/^\/+/, '');
        const encodedPath = normalizedPath
            .split('/')
            .map((seg, idx) => {
                if (idx === 0 && /^[a-zA-Z]:$/.test(seg)) return seg;
                let decoded = seg;
                try {
                    decoded = decodeURIComponent(seg);
                } catch {}
                return encodeURIComponent(decoded);
            })
            .join('/');

        // Dùng media:/// protocol để Electron stream byte-range (HTTP 206) cho thẻ <video>
        const mediaUrl = `media:///${encodedPath}${suffix}`;
        if (isRemoteBridgeEnabled()) {
            return resolveRemoteMediaUrl(mediaUrl);
        }
        if (this.safeVideoUrlCache[mediaUrl]) return this.safeVideoUrlCache[mediaUrl];

        this.safeVideoUrlCache[mediaUrl] = mediaUrl;
        return mediaUrl;
    }

    playVideo(videoEl: HTMLVideoElement, event?: Event) {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        if (videoEl) {
            const promise = videoEl.play();
            if (promise !== undefined) {
                promise.catch(err => {
                    console.warn('Lỗi khi phát video:', err);
                });
            }
        }
    }

    onVideoError(event: any, node: any) {
        console.warn('Lỗi tải video thẻ DOM:', { node: node?.id, error: event });
    }

    updateDuration(node: NodeItem, durationSec: number) {
        if (durationSec && !isNaN(durationSec)) {
            const m = Math.floor(durationSec / 60);
            const s = Math.floor(durationSec % 60);
            node.data.duration = `${m > 0 ? m + ':' : '00:'}${s.toString().padStart(2, '0')}`;
            this.cdr.detectChanges();
        }
    }

    private isCompositionOutputNode(node: any): boolean {
        return Boolean(
            node &&
                (node.type === 'composition' ||
                    node.id === 'comp1' ||
                    node.id === 'comp_final' ||
                    node.subtitle === 'Final Output'),
        );
    }

    onVideoLoaded(node: any, videoEl: HTMLVideoElement) {
        if (videoEl && videoEl.duration) {
            // Tự phục hồi các tệp video cũ mã hóa HEVC (H.265) / 10-bit chỉ có tiếng mà không lên hình trên Chromium
            const electronApi =
                typeof window !== 'undefined' ? (window as any).electron : null;
            if (
                videoEl.videoWidth === 0 &&
                node?.data?.videoUrl &&
                node.data._repairedCodecForUrl !== node.data.videoUrl &&
                electronApi?.ensurePlayableVideo
            ) {
                const rawUrl = String(node.data.videoUrl);
                node.data._repairedCodecForUrl = rawUrl;
                electronApi
                    .ensurePlayableVideo(rawUrl)
                    .then((fixRes: any) => {
                        if (fixRes?.success && fixRes?.converted) {
                            this.safeVideoUrlCache = {};
                            const cleanBase = rawUrl.split('?')[0];
                            const bustedUrl = `${cleanBase}?v=${Date.now()}`;
                            node.data.videoUrl = bustedUrl;
                            node.data._repairedCodecForUrl = bustedUrl;
                            node.data._lastLoadedVideoUrl = bustedUrl;
                            if (node.data.sceneData?.videos?.[0]) {
                                node.data.sceneData.videos[0].videoUrl =
                                    cleanBase;
                            }
                            this.cdr.detectChanges();
                        }
                    })
                    .catch(() => {});
            }

            node.data.totalDuration = videoEl.duration;

            if (this.isCompositionOutputNode(node)) {
                node.data.videoStart = 0;
                node.data.videoEnd = videoEl.duration;
                node.data.sceneData = { forcedDuration: videoEl.duration };
                node.subtitle = `${Math.round(videoEl.duration)}s`;
                this.saveEditorState();
            } else {
                const isNewVideoSource =
                    Boolean(node.data.videoUrl) &&
                    node.data._lastLoadedVideoUrl !== node.data.videoUrl;
                if (
                    isNewVideoSource ||
                    node.data.videoStart === undefined ||
                    node.data.videoStart === null ||
                    node.data.videoStart >= videoEl.duration
                ) {
                    node.data.videoStart = 0;
                }
                if (
                    isNewVideoSource ||
                    node.data.videoEnd === undefined ||
                    node.data.videoEnd === null
                ) {
                    node.data.videoEnd = videoEl.duration;
                }
                if (node.data.videoUrl) {
                    node.data._lastLoadedVideoUrl = node.data.videoUrl;
                }
                if (node.data.sceneData?.videos?.[0]) {
                    node.data.sceneData.videos[0].duration = parseFloat(
                        videoEl.duration.toFixed(2),
                    );
                }
                if (isNewVideoSource) {
                    const realDur = parseFloat(videoEl.duration.toFixed(2));
                    if (!node.data.sceneData) node.data.sceneData = {};
                    node.data.sceneData.forcedDuration = realDur;
                    node.subtitle = `${this.formatSceneDurationValue(videoEl.duration)}s`;
                    const sIdx = node.data.sceneIndex;
                    if (
                        sIdx !== undefined &&
                        sIdx !== null &&
                        this.projectData?.scenes?.[sIdx]
                    ) {
                        this.projectData.scenes[sIdx].forcedDuration = realDur;
                        if (this.projectData.scenes[sIdx].videos?.[0]) {
                            this.projectData.scenes[sIdx].videos[0].duration =
                                realDur;
                        }
                    }
                    this.saveEditorState();
                    this.saveProject(true);
                }
            }

            // Initialize speed if not defined
            if (
                node.data.videoSpeed === undefined ||
                node.data.videoSpeed === null
            ) {
                node.data.videoSpeed = 1;
            }
            const speed = node.data.videoSpeed;
            videoEl.playbackRate = speed < 0 ? 1 / Math.abs(speed) : speed;

            // Seek to starting cut time so browser renders the start frame as poster thumbnail
            videoEl.currentTime = node.data.videoStart;

            this.updateNodeDurationAndSubtitle(node);
            this.cdr.detectChanges();
        }
    }

    // Video timeline drag state variables
    private activeDragNode: any = null;
    private activeDragType: 'start' | 'end' | null = null;
    private activeDragVideoEl: HTMLVideoElement | null = null;
    private dragTrackWidth = 0;
    private dragTrackLeft = 0;

    onHandleMouseDown(
        event: MouseEvent | TouchEvent,
        type: 'start' | 'end',
        node: any,
        trackEl: HTMLElement,
        videoEl: HTMLVideoElement,
    ) {
        event.stopPropagation();
        if (event.cancelable) event.preventDefault();
        this.activeDragNode = node;
        this.activeDragType = type;
        this.activeDragVideoEl = videoEl;

        const rect = trackEl.getBoundingClientRect();
        this.dragTrackWidth = rect.width;
        this.dragTrackLeft = rect.left;

        const onMouseMove = (moveEvent: MouseEvent) => {
            this.handleTimelineDrag(moveEvent);
        };

        const onTouchMove = (moveEvent: TouchEvent) => {
            if (moveEvent.touches && moveEvent.touches.length > 0) {
                if (moveEvent.cancelable) moveEvent.preventDefault();
                this.updateTimelineValue(moveEvent.touches[0].clientX);
            }
        };

        const onEnd = () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onEnd);
            window.removeEventListener('touchmove', onTouchMove);
            window.removeEventListener('touchend', onEnd);
            window.removeEventListener('touchcancel', onEnd);
            this.activeDragNode = null;
            this.activeDragType = null;
            this.activeDragVideoEl = null;
            this.saveProject();
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onEnd);
        window.addEventListener('touchmove', onTouchMove, { passive: false });
        window.addEventListener('touchend', onEnd);
        window.addEventListener('touchcancel', onEnd);
    }

    onTimelineTrackMouseDown(
        event: MouseEvent | TouchEvent,
        node: any,
        trackEl: HTMLElement,
        videoEl: HTMLVideoElement,
    ) {
        event.stopPropagation();
        if (event.cancelable) event.preventDefault();

        const clientX = 'touches' in event && event.touches.length > 0
            ? event.touches[0].clientX
            : (event as MouseEvent).clientX;

        const rect = trackEl.getBoundingClientRect();
        const clickX = clientX - rect.left;
        const percentage = clickX / rect.width;
        const totalDur =
            node.data.totalDuration || node.data.sceneData?.forcedDuration || 5;
        const clickTime = percentage * totalDur;

        const distToStart = Math.abs(clickTime - (node.data.videoStart || 0));
        const distToEnd = Math.abs(
            clickTime -
                (node.data.videoEnd !== undefined
                    ? node.data.videoEnd
                    : totalDur),
        );

        const dragType = distToStart < distToEnd ? 'start' : 'end';
        this.activeDragNode = node;
        this.activeDragType = dragType;
        this.activeDragVideoEl = videoEl;
        this.dragTrackWidth = rect.width;
        this.dragTrackLeft = rect.left;

        this.updateTimelineValue(clientX);

        const onMouseMove = (moveEvent: MouseEvent) => {
            this.handleTimelineDrag(moveEvent);
        };

        const onTouchMove = (moveEvent: TouchEvent) => {
            if (moveEvent.touches && moveEvent.touches.length > 0) {
                if (moveEvent.cancelable) moveEvent.preventDefault();
                this.updateTimelineValue(moveEvent.touches[0].clientX);
            }
        };

        const onEnd = () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onEnd);
            window.removeEventListener('touchmove', onTouchMove);
            window.removeEventListener('touchend', onEnd);
            window.removeEventListener('touchcancel', onEnd);
            this.activeDragNode = null;
            this.activeDragType = null;
            this.activeDragVideoEl = null;
            this.saveProject();
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onEnd);
        window.addEventListener('touchmove', onTouchMove, { passive: false });
        window.addEventListener('touchend', onEnd);
        window.addEventListener('touchcancel', onEnd);
    }

    private handleTimelineDrag(event: MouseEvent) {
        if (!this.activeDragNode || !this.activeDragType) return;
        this.updateTimelineValue(event.clientX);
    }

    private updateTimelineValue(clientX: number) {
        const node = this.activeDragNode;
        const type = this.activeDragType;
        const totalDuration =
            node.data.totalDuration || node.data.sceneData?.forcedDuration || 5;

        let relativeX = clientX - this.dragTrackLeft;
        relativeX = Math.max(0, Math.min(this.dragTrackWidth, relativeX));
        const percentage = relativeX / this.dragTrackWidth;
        let newTime = parseFloat((percentage * totalDuration).toFixed(1));

        if (type === 'start') {
            const currentEnd =
                node.data.videoEnd !== undefined
                    ? node.data.videoEnd
                    : totalDuration;
            newTime = Math.min(newTime, currentEnd - 0.5);
            node.data.videoStart = Math.max(0, newTime);
            if (this.activeDragVideoEl) {
                this.activeDragVideoEl.currentTime = node.data.videoStart;
            }
        } else if (type === 'end') {
            const currentStart =
                node.data.videoStart !== undefined ? node.data.videoStart : 0;
            newTime = Math.max(newTime, currentStart + 0.5);
            node.data.videoEnd = Math.min(totalDuration, newTime);
            if (this.activeDragVideoEl) {
                this.activeDragVideoEl.currentTime = node.data.videoEnd;
            }
        }

        this.updateNodeDurationAndSubtitle(node);
        this.cdr.detectChanges();
    }

    changeVideoSpeed(node: any, speed: any, videoEl: HTMLVideoElement) {
        const numSpeed = Number(speed) || 1;
        node.data.videoSpeed = numSpeed;
        if (videoEl) {
            const actualSpeed =
                numSpeed < 0 ? 1 / Math.abs(numSpeed) : numSpeed;
            videoEl.playbackRate = actualSpeed;
        }
        this.updateNodeDurationAndSubtitle(node);
        this.saveProject();
    }

    updateNodeDurationAndSubtitle(node: any) {
        if (node.data && node.data.sceneData) {
            const start =
                node.data.videoStart !== undefined ? node.data.videoStart : 0;
            const totalDur =
                node.data.totalDuration ||
                node.data.sceneData?.forcedDuration ||
                5;
            const end =
                node.data.videoEnd !== undefined
                    ? node.data.videoEnd
                    : totalDur;
            const speed = node.data.videoSpeed || 1;

            const actualSpeed = speed < 0 ? 1 / Math.abs(speed) : speed;
            node.data.sceneData.forcedDuration = parseFloat(
                ((end - start) / actualSpeed).toFixed(1),
            );
            node.subtitle = `${Math.round(node.data.sceneData.forcedDuration)}s`;
        }
    }

    formatSceneDurationValue(seconds: number): string {
        const rounded = Math.round(Number(seconds) * 10) / 10;
        if (!Number.isFinite(rounded) || rounded <= 0) return '5';
        return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
    }

    getNodeCurrentDuration(node: NodeItem): number {
        const data = node?.data || {};
        const fromForced = Number(data.sceneData?.forcedDuration);
        if (Number.isFinite(fromForced) && fromForced > 0) {
            return Math.max(1, Math.min(30, Math.round(fromForced * 10) / 10));
        }
        const fromVideo = Number(data.sceneData?.videos?.[0]?.duration);
        if (Number.isFinite(fromVideo) && fromVideo > 0) {
            return Math.max(1, Math.min(30, Math.round(fromVideo * 10) / 10));
        }
        const fromTotal = Number(data.totalDuration);
        if (Number.isFinite(fromTotal) && fromTotal > 0) {
            return Math.max(1, Math.min(30, Math.round(fromTotal * 10) / 10));
        }
        const fromSubtitle = parseFloat(
            String(node?.subtitle || '').replace(/[^0-9.]/g, ''),
        );
        if (Number.isFinite(fromSubtitle) && fromSubtitle > 0) {
            return Math.max(1, Math.min(30, Math.round(fromSubtitle * 10) / 10));
        }
        return 5;
    }

    openSceneDurationMenu(
        node: NodeItem,
        event: MouseEvent,
        trigger?: MatMenuTrigger,
    ): void {
        event.stopPropagation();
        if (
            this.activeDurationNode &&
            this.activeDurationNode !== node &&
            this.sceneDurationDirty
        ) {
            this.setSceneDuration(
                this.activeDurationNode,
                this.sceneDurationInput,
            );
            this.sceneDurationDirty = false;
        }
        this.activeDurationNode = node;
        this.activeDurationMenuTrigger = trigger || null;
        this.sceneDurationInput = this.getNodeCurrentDuration(node);
        this.sceneDurationDirty = false;
    }

    onSceneDurationInputChange(rawValue: any): void {
        this.sceneDurationInput = rawValue;
        this.sceneDurationDirty = true;
    }

    stepSceneDuration(delta: number): void {
        const current = Number(this.sceneDurationInput);
        const base =
            Number.isFinite(current) && current > 0
                ? current
                : this.activeDurationNode
                  ? this.getNodeCurrentDuration(this.activeDurationNode)
                  : 5;
        const next = Math.max(1, Math.min(30, Math.round((base + delta) * 10) / 10));
        this.sceneDurationInput = next;
        this.sceneDurationDirty = false;
        if (this.activeDurationNode) {
            this.setSceneDuration(this.activeDurationNode, next);
        }
    }

    applySceneDurationPreset(preset: number): void {
        this.sceneDurationInput = preset;
        this.sceneDurationDirty = false;
        if (this.activeDurationNode) {
            this.setSceneDuration(this.activeDurationNode, preset);
        }
    }

    applySceneDurationFromMenu(closeAfter: boolean = false): void {
        const target = this.activeDurationNode;
        const parsed = Number(this.sceneDurationInput);
        this.sceneDurationDirty = false;
        if (target && Number.isFinite(parsed) && parsed > 0) {
            const clamped = Math.max(1, Math.min(30, Math.round(parsed * 10) / 10));
            this.sceneDurationInput = clamped;
            this.setSceneDuration(target, clamped);
        }
        if (closeAfter) {
            this.activeDurationMenuTrigger?.closeMenu();
        }
    }

    cancelSceneDurationMenu(): void {
        this.sceneDurationDirty = false;
        this.activeDurationMenuTrigger?.closeMenu();
        this.activeDurationMenuTrigger = null;
    }

    onSceneDurationMenuClosed(): void {
        if (this.activeDurationNode && this.sceneDurationDirty) {
            const parsed = Number(this.sceneDurationInput);
            if (Number.isFinite(parsed) && parsed > 0) {
                this.setSceneDuration(this.activeDurationNode, parsed);
            }
        }
        this.sceneDurationDirty = false;
        this.activeDurationMenuTrigger = null;
    }

    setSceneDuration(node: NodeItem, rawSec: number): void {
        if (!node || !node.data) return;
        const parsed = Number(rawSec);
        if (!Number.isFinite(parsed)) return;
        const clamped = Math.max(1, Math.min(30, Math.round(parsed * 10) / 10));

        const replaceDurationNote = (value: any): any => {
            if (typeof value !== 'string' || !value) return value;
            return value.replace(
                /(NOTE:\s*This\s*scene\s*is\s*)([\d.]+)(\s*seconds?\s*long)/gi,
                `$1${clamped}$3`,
            );
        };

        if (!node.data.sceneData) {
            node.data.sceneData = {};
        }
        node.data.sceneData.forcedDuration = clamped;
        if (node.data.sceneData.videos?.[0]) {
            node.data.sceneData.videos[0].duration = clamped;
        }
        ['prompt', 'videoPrompt', 'script'].forEach((key) => {
            if (typeof node.data.sceneData[key] === 'string') {
                node.data.sceneData[key] = replaceDurationNote(
                    node.data.sceneData[key],
                );
            }
        });
        if (typeof node.data.text === 'string') {
            node.data.text = replaceDurationNote(node.data.text);
        }

        const sIdx = node.data.sceneIndex;
        if (
            sIdx !== undefined &&
            sIdx !== null &&
            this.projectData?.scenes?.[sIdx]
        ) {
            const scene = this.projectData.scenes[sIdx];
            scene.forcedDuration = clamped;
            if (scene.videos?.[0]) {
                scene.videos[0].duration = clamped;
            }
            ['prompt', 'videoPrompt', 'script'].forEach((key) => {
                if (typeof scene[key] === 'string') {
                    scene[key] = replaceDurationNote(scene[key]);
                }
            });
        }

        const totalDur = Number(node.data.totalDuration);
        if (node.data.videoUrl && Number.isFinite(totalDur) && totalDur > 0) {
            const start =
                node.data.videoStart !== undefined
                    ? Number(node.data.videoStart)
                    : 0;
            const speed = Number(node.data.videoSpeed) || 1;
            const actualSpeed = speed < 0 ? 1 / Math.abs(speed) : speed;
            const targetEnd = start + clamped * actualSpeed;
            node.data.videoEnd = parseFloat(
                Math.min(totalDur, Math.max(start + 0.1, targetEnd)).toFixed(2),
            );
        }

        const formatted = this.formatSceneDurationValue(clamped);
        node.subtitle = node.data.videoUrl ? `${formatted}s` : `~${formatted}s`;

        this.saveEditorState();
        this.saveProject(true);
        this.cdr.markForCheck();
    }

    onVideoTimeUpdate(node: any, videoEl: HTMLVideoElement) {
        if (this.isCompositionOutputNode(node)) {
            if (videoEl && videoEl.duration && !isNaN(videoEl.duration)) {
                if (
                    node.data.totalDuration !== videoEl.duration ||
                    node.data.videoEnd !== videoEl.duration
                ) {
                    node.data.totalDuration = videoEl.duration;
                    node.data.videoStart = 0;
                    node.data.videoEnd = videoEl.duration;
                    node.data.sceneData = { forcedDuration: videoEl.duration };
                    node.subtitle = `${Math.round(videoEl.duration)}s`;
                    this.cdr.detectChanges();
                    this.saveEditorState();
                }
            }
            this.cdr.detectChanges();
            return;
        }

        const start =
            node.data.videoStart !== undefined ? node.data.videoStart : 0;
        const end =
            node.data.videoEnd !== undefined
                ? node.data.videoEnd
                : node.data.totalDuration || videoEl.duration || 5;

        if (videoEl.currentTime < start) {
            videoEl.currentTime = start;
        }
        if (videoEl.currentTime > end) {
            videoEl.pause();
            videoEl.currentTime = start;
        }
        this.cdr.detectChanges();
    }

    getPlayheadPercent(node: any, videoEl: HTMLVideoElement): number {
        const start =
            node.data.videoStart !== undefined ? node.data.videoStart : 0;
        let end =
            node.data.videoEnd !== undefined
                ? node.data.videoEnd
                : node.data.totalDuration || videoEl.duration || 5;

        if (this.isCompositionOutputNode(node)) {
            end = videoEl.duration || node.data.totalDuration || 5;
        }

        const total =
            node.data.totalDuration || node.data.sceneData?.forcedDuration || 5;

        const current = Math.max(
            start,
            Math.min(end, videoEl.currentTime || 0),
        );
        return (current / total) * 100;
    }

    getPlayheadPercentInsideGreen(
        node: any,
        videoEl: HTMLVideoElement,
    ): number {
        const start =
            node.data.videoStart !== undefined ? node.data.videoStart : 0;
        let end =
            node.data.videoEnd !== undefined
                ? node.data.videoEnd
                : node.data.totalDuration || videoEl.duration || 5;

        if (this.isCompositionOutputNode(node)) {
            end = videoEl.duration || node.data.totalDuration || 5;
        }

        const range = end - start;
        if (range <= 0) return 0;

        const current = Math.max(
            start,
            Math.min(end, videoEl.currentTime || 0),
        );
        return ((current - start) / range) * 100;
    }

    getConnectedVideoNodes(compositionNodeId: string): any[] {
        const visited = new Set<string>();
        const tempVisited = new Set<string>();
        const sortedNodes: any[] = [];

        const reachable = new Set<string>();
        const queue = [compositionNodeId];
        const backwardAdj = new Map<string, string[]>();

        this.connections.forEach((c) => {
            if (!backwardAdj.has(c.toNode)) {
                backwardAdj.set(c.toNode, []);
            }
            backwardAdj.get(c.toNode)!.push(c.fromNode);
        });

        let head = 0;
        while (head < queue.length) {
            const curr = queue[head++];
            reachable.add(curr);
            const parents = backwardAdj.get(curr) || [];
            parents.forEach((p) => {
                if (!queue.includes(p)) {
                    queue.push(p);
                }
            });
        }

        const forwardAdj = new Map<string, string[]>();
        this.connections.forEach((c) => {
            if (reachable.has(c.fromNode) && reachable.has(c.toNode)) {
                if (!forwardAdj.has(c.fromNode)) {
                    forwardAdj.set(c.fromNode, []);
                }
                forwardAdj.get(c.fromNode)!.push(c.toNode);
            }
        });

        const visit = (nodeId: string) => {
            if (tempVisited.has(nodeId)) {
                return;
            }
            if (!visited.has(nodeId)) {
                tempVisited.add(nodeId);
                const children = forwardAdj.get(nodeId) || [];
                children.forEach((childId) => visit(childId));
                tempVisited.delete(nodeId);
                visited.add(nodeId);

                const nodeObj = this.nodes.find((n) => n.id === nodeId);
                if (
                    nodeObj &&
                    nodeId !== compositionNodeId &&
                    (nodeObj.type === 'video' || nodeObj.type === 'composition')
                ) {
                    sortedNodes.unshift(nodeObj);
                }
            }
        };

        const hasIncoming = new Set<string>();
        this.connections.forEach((c) => {
            if (reachable.has(c.toNode)) {
                hasIncoming.add(c.toNode);
            }
        });

        reachable.forEach((nodeId) => {
            if (!hasIncoming.has(nodeId)) {
                visit(nodeId);
            }
        });

        reachable.forEach((nodeId) => {
            if (!visited.has(nodeId)) {
                visit(nodeId);
            }
        });

        return sortedNodes;
    }

    async renderFinalOutput(node: any, event: MouseEvent) {
        if (event) {
            event.stopPropagation();
            event.preventDefault();
        }

        const videoNodes = this.getConnectedVideoNodes(node.id).filter(
            (n) => n.data?.videoUrl,
        );

        if (videoNodes.length === 0) {
            this.toastr.warning(
                'Không tìm thấy video nào được kết nối đến khối Final Output. Hãy kết nối các khối video của bạn!',
            );
            return;
        }

        const videosData = videoNodes.map((n) => {
            const connectedAudios = this.connections
                .filter((c) => c.toNode === n.id)
                .map((c) =>
                    this.nodes.find((nodeObj) => nodeObj.id === c.fromNode),
                )
                .filter(
                    (nodeObj) =>
                        nodeObj &&
                        nodeObj.type === 'tts' &&
                        nodeObj.data?.audioUrl,
                )
                .map((nodeObj) => nodeObj.data.audioUrl);

            return {
                videoUrl: n.data.videoUrl,
                videoStart:
                    n.data.videoStart !== undefined ? n.data.videoStart : 0,
                videoEnd:
                    n.data.videoEnd !== undefined
                        ? n.data.videoEnd
                        : n.data.totalDuration || 5,
                videoSpeed: n.data.videoSpeed || 1,
                title: n.title || 'scene',
                audios: connectedAudios,
            };
        });

        node.data.isGenerating = true;
        this.cdr.detectChanges();
        this.toastr.info('Đang chuẩn bị render và ghép video...');

        try {
            const res = await (window as any).electron.invoke(
                'render-final-composition',
                {
                    projectTitle: this.projectData?.title || 'final_video',
                    projectUuid: this.uuid,
                    username: this.name || this.projectData?.username || 'admin',
                    aspectRatio:
                        this.projectData?.settings?.aspectRatio || '16:9',
                    videos: videosData,
                },
            );

            node.data.isGenerating = false;
            this.cdr.detectChanges();

            if (res && res.success) {
                this.toastr.success('Ghép video thành công!');

                // Force the video element to reload by clearing it temporarily
                node.data.videoUrl = '';
                this.cdr.detectChanges();

                setTimeout(() => {
                    const normalizedResPath = String(res.path || '').replace(
                        /\\/g,
                        '/',
                    );
                    const filePrefix = normalizedResPath.startsWith('/')
                        ? 'file://'
                        : 'file:///';
                    node.data.videoUrl = `${filePrefix}${normalizedResPath}?v=${Date.now()}`;
                    node.data.isVideo = true;
                    node.data.imageUrl = '';

                    // Clear any old boundaries so that the video element's duration determines them on load
                    delete node.data.totalDuration;
                    delete node.data.videoStart;
                    delete node.data.videoEnd;

                    this.cdr.detectChanges();
                    this.saveEditorState();
                }, 50);

                if (res.path) {
                    (window as any).electron.invoke('open-file-path', res.path);
                }
            } else {
                this.toastr.error(
                    'Lỗi render: ' + (res?.error || 'Không rõ nguyên nhân'),
                );
            }
        } catch (err: any) {
            node.data.isGenerating = false;
            this.cdr.detectChanges();
            this.toastr.error('Lỗi ghép video: ' + err.message);
        }
    }

    getSafeAudioUrl(url: string | null): SafeUrl | string | null {
        if (!url) return null;
        if (
            url.startsWith('http://') ||
            url.startsWith('https://') ||
            url.startsWith('blob:') ||
            url.startsWith('data:')
        ) {
            return this.sanitizer.bypassSecurityTrustUrl(url);
        }

        let cleanUrl = url.replace(/^unsafe:/, '');

        if (Capacitor.isNativePlatform() && !isRemoteBridgeEnabled()) {
            let capPath = cleanUrl;
            if (capPath.startsWith('media://')) {
                capPath = capPath.replace(/^media:\/+/i, '/');
            } else if (capPath.startsWith('mediacors://')) {
                capPath = capPath.replace(/^mediacors:\/+/i, '/');
            }
            if (capPath.startsWith('file://')) {
                cleanUrl = Capacitor.convertFileSrc(capPath);
            } else {
                if (!capPath.startsWith('/')) capPath = '/' + capPath;
                cleanUrl = Capacitor.convertFileSrc('file://' + capPath);
            }
            if (this.safeAudioUrlCache[cleanUrl]) return this.safeAudioUrlCache[cleanUrl];
            const safe = this.sanitizer.bypassSecurityTrustUrl(cleanUrl);
            this.safeAudioUrlCache[cleanUrl] = safe;
            return safe;
        }

        let targetPath = '';

        if (cleanUrl.startsWith('file://')) {
            targetPath = cleanUrl.replace(/^file:\/\//i, '');
        } else if (cleanUrl.startsWith('media://')) {
            targetPath = cleanUrl.replace(/^media:\/+/i, '');
        } else if (cleanUrl.startsWith('mediacors://')) {
            targetPath = cleanUrl.replace(/^mediacors:\/+/i, '');
            if (targetPath.toLowerCase().startsWith('smart_find/')) {
                const qIdx = targetPath.indexOf('?');
                if (qIdx !== -1) {
                    const p = new URLSearchParams(targetPath.substring(qIdx + 1));
                    targetPath = p.get('path') || targetPath;
                }
            }
        } else {
            targetPath = cleanUrl;
        }

        if (!/^[a-zA-Z]:/.test(targetPath) && !targetPath.startsWith('/')) {
            targetPath = '/' + targetPath;
        }

        // Native media:// protocol trong Electron hỗ trợ byte-range streaming hoàn hảo cho audio
        const mediaUrl = `media:///${targetPath.replace(/^[\/\\]+/, '')}`;
        if (isRemoteBridgeEnabled()) {
            return this.sanitizer.bypassSecurityTrustUrl(resolveRemoteMediaUrl(mediaUrl));
        }
        if (this.safeAudioUrlCache[mediaUrl]) return this.safeAudioUrlCache[mediaUrl];

        const safe = this.sanitizer.bypassSecurityTrustUrl(mediaUrl);
        this.safeAudioUrlCache[mediaUrl] = safe;
        return safe;
    }

    onAudioError(event: any, node: NodeItem) {
        if (!node.data.audioUrl) return;
        console.warn('Lỗi tải Audio thẻ DOM:', { raw: node.data.audioUrl });
    }

    async toggleAudio(node: NodeItem, audioEl: HTMLAudioElement, event: Event) {
        if (!node.data.audioUrl) return;
        event.stopPropagation();

        // 1. Nếu node này đang phát, dừng lại
        if (this.playingAudioNodeId === node.id) {
            if (this.currentAudioInstance) {
                this.currentAudioInstance.pause();
                this.currentAudioInstance.currentTime = 0;
                this.currentAudioInstance = null;
            }
            if (audioEl) {
                audioEl.pause();
                audioEl.currentTime = 0;
            }
            this.playingAudioNodeId = null;
            this.cdr.detectChanges();
            return;
        }

        // 2. Dừng bất kỳ âm thanh nào khác đang phát trước đó
        if (this.currentAudioInstance) {
            this.currentAudioInstance.pause();
            this.currentAudioInstance.currentTime = 0;
            this.currentAudioInstance = null;
        }
        this.playingAudioNodeId = null;

        const rawUrl = node.data.audioUrl;
        let cleanPath = rawUrl.replace(/^unsafe:/, '');
        if (cleanPath.startsWith('file://')) {
            cleanPath = cleanPath.replace(/^file:\/\//i, '');
        } else if (cleanPath.startsWith('media://')) {
            cleanPath = cleanPath.replace(/^media:\/+/i, '');
        } else if (cleanPath.startsWith('mediacors://')) {
            cleanPath = cleanPath.replace(/^mediacors:\/+/i, '');
            if (cleanPath.toLowerCase().startsWith('smart_find/')) {
                const qIdx = cleanPath.indexOf('?');
                if (qIdx !== -1) {
                    const p = new URLSearchParams(cleanPath.substring(qIdx + 1));
                    cleanPath = p.get('path') || cleanPath;
                }
            }
        }
        if (!/^[a-zA-Z]:/.test(cleanPath) && !cleanPath.startsWith('/')) {
            cleanPath = '/' + cleanPath;
        }

        // Chuẩn hóa source phát tùy theo nền tảng (Capacitor iOS/iPad vs Electron)
        let resolvedAudioSrc = '';
        if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://') || rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) {
            resolvedAudioSrc = rawUrl;
        } else if (Capacitor.isNativePlatform() && !isRemoteBridgeEnabled()) {
            resolvedAudioSrc = Capacitor.convertFileSrc('file://' + cleanPath);
        } else {
            resolvedAudioSrc = resolveRemoteMediaUrl(`media:///${cleanPath.replace(/^[\/\\]+/, '')}`);
        }

        // 3. Thử phát qua thẻ DOM audioEl trước
        let playedViaDom = false;
        if (audioEl) {
            try {
                // Đảm bảo audioEl có source hợp lệ
                const needReload =
                    !audioEl.src ||
                    (isRemoteBridgeEnabled()
                        ? audioEl.src !== resolvedAudioSrc
                        : !audioEl.src.includes(encodeURIComponent(cleanPath).slice(0, 20)));
                if (needReload) {
                    audioEl.src = resolvedAudioSrc;
                    audioEl.load();
                }
                await audioEl.play();
                this.playingAudioNodeId = node.id;
                this.currentAudioInstance = audioEl;
                playedViaDom = true;
                this.cdr.detectChanges();
            } catch (domErr: any) {
                console.warn('Phát bằng DOM audioEl không thành công, chuyển sang runtime Audio fallback:', domErr);
            }
        }

        if (playedViaDom) return;

        // 4. Fallback: Phát trực tiếp qua đối tượng new Audio() và nạp Base64 nếu môi trường Electron hỗ trợ
        try {
            let playableSrc = resolvedAudioSrc;

            // Kiểm tra đọc file nhị phân qua Electron IPC nếu có
            const electron = (window as any).electron;
            if (electron && typeof electron.invoke === 'function') {
                try {
                    const fileBuffer = await electron.invoke('read-file-buffer', cleanPath);
                    if (fileBuffer) {
                        const blob = new Blob([fileBuffer], { type: 'audio/mpeg' });
                        playableSrc = URL.createObjectURL(blob);
                    }
                } catch (e) {
                    // Nếu không có handler read-file-buffer thì giữ nguyên playableSrc
                }
            }

            const runtimeAudio = new Audio(playableSrc);
            this.currentAudioInstance = runtimeAudio;
            this.playingAudioNodeId = node.id;

            runtimeAudio.onended = () => {
                if (this.playingAudioNodeId === node.id) {
                    this.playingAudioNodeId = null;
                    this.currentAudioInstance = null;
                    this.cdr.detectChanges();
                }
            };

            runtimeAudio.onerror = (e) => {
                console.error('Lỗi phát âm thanh runtime Audio:', e);
                this.playingAudioNodeId = null;
                this.currentAudioInstance = null;
                this.toastr.error('Không thể phát âm thanh: Nguồn tệp không tồn tại hoặc định dạng không hỗ trợ.');
                this.cdr.detectChanges();
            };

            await runtimeAudio.play();
            this.cdr.detectChanges();
        } catch (finalErr: any) {
            this.playingAudioNodeId = null;
            this.currentAudioInstance = null;
            this.cdr.detectChanges();
            console.error('Không thể phát âm thanh:', finalErr);
            this.toastr.error('Không thể phát âm thanh: ' + (finalErr?.message || 'Lỗi không xác định'));
        }
    }

    openMagicPromptDialog() {
        const dialogRef = this.dialog.open(MagicPromptDialogComponent, {
            width: '680px',
            maxWidth: '94vw',
            maxHeight: '90vh',
            panelClass: 'custom-dialog-bulk',
            data: {
                currentPrompt: this.globalPromptText,
                type: this.editingType,
                selectedModel: this.selectedModel,
            },
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result) {
                this.updatePrompt(result);
            }
        });
    }

    openAddCharacter() {
        this.selectedNode = null;
        const dialogRef = this.dialog.open(CharacterDialogComponent, {
            width: '800px',
            maxWidth: '95vw',
            maxHeight: '90vh',
            disableClose: true,
            data: {
                char: null,
                index: -1,
                projectUuid: this.uuid,
            },
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result) {
                if (!this.projectData) this.projectData = {};
                if (!this.projectData.characters)
                    this.projectData.characters = [];
                this.projectData.characters.push(result);
                this.saveProject();
            }
        });
    }

    insertCharacterToPrompt(char: any) {
        this.selectedNode = null;
        this.editingType = 'character';
        this.editingCharacter = char;
        this.activeCharacters = [char];

        let parts = [];
        if (char.name) parts.push(`Name: ${char.name}`);
        if (char.variant) parts.push(`Variant: ${char.variant}`);
        if (char.role) parts.push(`Role: ${char.role}`);
        if (char.appearance) parts.push(`Appearance: ${char.appearance}`);
        if (char.personality) parts.push(`Personality: ${char.personality}`);
        if (char.prompt) parts.push(`Prompt: ${char.prompt}`);
        let charDesc = parts.join('\n');
        if (!charDesc) charDesc = `Portrait of ${char.name}`;

        this.globalPromptText = charDesc;
        this.saveProject();
    }

    private buildCharacterPromptText(char: any): string {
        const parts: string[] = [];
        if (char?.name) parts.push(`Name: ${char.name}`);
        if (char?.variant) parts.push(`Variant: ${char.variant}`);
        if (char?.role) parts.push(`Role: ${char.role}`);
        if (char?.appearance) parts.push(`Appearance: ${char.appearance}`);
        if (char?.personality) parts.push(`Personality: ${char.personality}`);
        if (char?.prompt) parts.push(`Prompt: ${char.prompt}`);
        return parts.length > 0
            ? parts.join('\n')
            : `Portrait of ${char?.name || 'character'}`;
    }

    private cleanCharName(name: string): string {
        return String(name || '')
            .replace(/\s*\([^)]*\)\s*/g, '')
            .trim()
            .toLowerCase();
    }

    async generateAllCharacterAvatars() {
        if (this.isBatchGeneratingCharacters) return;
        const allChars: any[] = Array.isArray(this.projectData?.characters)
            ? this.projectData.characters.filter((c: any) => !!c)
            : [];
        if (allChars.length === 0) {
            this.toastr.warning('Chưa có nhân vật nào để tạo ảnh.');
            return;
        }

        let targets = allChars.filter((c: any) => !c.avatarUrl);
        if (targets.length === 0) {
            const regen = window.confirm(
                `Tất cả ${allChars.length} nhân vật đã có ảnh đại diện. Bạn có muốn tạo lại ảnh cho toàn bộ không?`,
            );
            if (!regen) return;
            targets = [...allChars];
        }

        const electron = (window as any).electron;
        const useGoogleFlowChar =
            this.isElectronEnv &&
            isGoogleFlowEnabled() &&
            (this.isGoogleFlowModel(this.selectedModel) ||
                (!this.isMitomAiEnabled &&
                    this.selectedModel !== 'Local ComfyUI'));

        this.isBatchGeneratingCharacters = true;
        this.batchCharacterProgress = { done: 0, total: targets.length };
        this.beginPromptJob();
        this.cdr.detectChanges();

        this.toastr.info(
            useGoogleFlowChar
                ? `Bắt đầu tạo ảnh hàng loạt cho ${targets.length} nhân vật bằng Google Flow (Web Tools)...`
                : `Bắt đầu tạo ảnh hàng loạt cho ${targets.length} nhân vật...`,
        );

        let okCount = 0;
        let failCount = 0;

        try {
            const master = this.projectData?.masterPrompt
                ? String(this.projectData.masterPrompt).trim()
                : '';
            const projectStyleParts = await this.resolveProjectStyleRefParts();
            const username = this.projectData?.username || 'anonymous';
            const projectUuid =
                this.uuid || this.projectData?.uuid || 'default';

            for (let i = 0; i < targets.length; i++) {
                const targetCharacter = targets[i];
                const charLabel =
                    targetCharacter?.name || `Nhân vật #${i + 1}`;
                this.toastr.info(
                    `Đang tạo ảnh nhân vật (${i + 1}/${targets.length}): ${charLabel}...`,
                );

                try {
                    const charDesc =
                        this.buildCharacterPromptText(targetCharacter);
                    let finalPrompt = master
                        ? `${master}\n\n${charDesc}`
                        : charDesc;
                    if (!finalPrompt.includes('--ar')) {
                        finalPrompt += ' --ar 1:1';
                    }

                    const charParts: any[] = [{ text: finalPrompt }];
                    if (projectStyleParts.length > 0) {
                        const cleanedCharPrompt =
                            this.stripConflictingLiveActionTokens(
                                charParts[0].text,
                            );
                        charParts[0].text = `[GLOBAL STYLE AUTHORITY: Strictly match the exact visual art style, rendering medium, linework/brushwork, color palette, shading, texture, and lighting mood of the attached style reference image(s). Keep the character identity, pose, and design consistent with this style.]\n\n${cleanedCharPrompt}`;
                        for (const sp of projectStyleParts) {
                            charParts.push(sp);
                        }
                    }

                    // Nếu là biến thể cùng tên với nhân vật đã có ảnh thì tự động nạp làm ảnh tham chiếu giữ khuôn mặt
                    const targetClean = this.cleanCharName(
                        targetCharacter?.name,
                    );
                    const refSameChar = targetClean
                        ? allChars.find(
                              (c: any) =>
                                  c !== targetCharacter &&
                                  c.avatarUrl &&
                                  this.cleanCharName(c.name) === targetClean,
                          )
                        : null;
                    let refCharBase64: string | null = null;
                    if (
                        refSameChar?.avatarUrl &&
                        String(refSameChar.avatarUrl).startsWith('file://') &&
                        electron?.readFileBase64
                    ) {
                        try {
                            const refPath = decodeURIComponent(
                                String(refSameChar.avatarUrl)
                                    .replace(/^file:\/\//i, '')
                                    .split('?')[0],
                            );
                            refCharBase64 =
                                await electron.readFileBase64(refPath);
                        } catch (_) {}
                    }
                    if (refCharBase64) {
                        charParts[0].text +=
                            '\n[Yêu cầu bắt buộc: Dựa sát vào tệp ảnh tham chiếu đính kèm để giữ chính xác gương mặt, đường nét, kiểu tóc và đặc điểm nhận diện của nhân vật đồng nhất.]';
                        charParts.push({
                            inlineData: {
                                data: refCharBase64,
                                mimeType: 'image/png',
                            },
                            fileName: `char_ref_${i + 1}.png`,
                            referenceType: 'CHARACTER',
                        });
                    }

                    let base64Data: string | null = null;
                    if (useGoogleFlowChar) {
                        const { projectKey, projectName } =
                            this.getFlowProjectMeta();
                        const savedProj =
                            this.googleFlowService.getSavedProjectInfo(
                                projectKey,
                                projectName,
                            );
                        const flowRefs: FlowReferenceImageInput[] = [
                            ...projectStyleParts.map((sp, idx) => ({
                                base64: this.extractCleanBase64(
                                    sp.inlineData.data,
                                ),
                                mimeType: sp.inlineData.mimeType || 'image/png',
                                fileName:
                                    sp.fileName || `style_ref_${idx + 1}.png`,
                                role: 'style' as const,
                                label: sp.fileName || 'Style',
                            })),
                            ...(refCharBase64
                                ? [
                                      {
                                          base64:
                                              this.extractCleanBase64(
                                                  refCharBase64,
                                              ),
                                          mimeType: 'image/png',
                                          fileName: `char_ref_${i + 1}.png`,
                                          role: 'character' as const,
                                          label: charLabel,
                                      },
                                  ]
                                : []),
                        ]
                            .filter((r) => !!r.base64)
                            .slice(0, 6);

                        const flowRes =
                            await this.googleFlowService.generateImage({
                                prompt: String(charParts[0].text || finalPrompt)
                                    .replace(/\s*--ar\s+\S+/gi, '')
                                    .trim(),
                                aspectRatio: '1:1',
                                referenceImages: flowRefs,
                                projectKey,
                                projectName,
                                savedProjectUrl:
                                    this.projectData?.flowProjectUrl ||
                                    savedProj?.url ||
                                    undefined,
                            });
                        if (flowRes?.projectUrl && this.projectData) {
                            this.projectData.flowProjectUrl =
                                flowRes.projectUrl;
                        }
                        base64Data =
                            flowRes?.base64 ||
                            this.extractCleanBase64(flowRes?.dataUrl);
                    } else {
                        const response =
                            await this.genaiService.generateContent({
                                model: this.selectedModel || 'gemini-3.8-flash',
                                contents: [{ role: 'user', parts: charParts }],
                                config: {
                                    aspectRatio: '1:1',
                                    responseModalities: ['IMAGE'],
                                } as any,
                            });
                        base64Data =
                            await this.extractBase64FromResponse(response);
                    }

                    if (!base64Data) {
                        throw new Error('Không nhận được ảnh từ AI');
                    }

                    let finalAvatarUrl = '';
                    const fileName = `char_${Date.now()}_${i}.png`;
                    if (electron && electron.saveBase64) {
                        const result = await electron.saveBase64({
                            base64: base64Data,
                            fileName,
                            folder: 'characters',
                            username,
                            customDir: `tts/${username}/${projectUuid}`,
                        });
                        if (result && result.success) {
                            finalAvatarUrl = `file://${result.path.replace(/\\/g, '/')}`;
                        } else {
                            throw new Error('Lỗi khi lưu ảnh xuống đĩa');
                        }
                    } else {
                        try {
                            const cdnUrl =
                                await this.genaiService.uploadBase64ToCdn(
                                    base64Data,
                                    fileName,
                                    'characters',
                                );
                            finalAvatarUrl =
                                cdnUrl ||
                                `data:image/png;base64,${base64Data}`;
                        } catch (_) {
                            finalAvatarUrl = `data:image/png;base64,${base64Data}`;
                        }
                    }

                    if (finalAvatarUrl) {
                        targetCharacter.avatarUrl = finalAvatarUrl;
                        okCount++;
                        this.saveProject();
                        this.cdr.detectChanges();
                    }
                } catch (err: any) {
                    failCount++;
                    console.error(
                        `[BatchCharacterAvatar] Lỗi tạo ảnh cho ${charLabel}:`,
                        err,
                    );
                    this.toastr.error(
                        `Lỗi tạo ảnh nhân vật ${charLabel}: ${err?.message || err}`,
                    );
                } finally {
                    this.batchCharacterProgress = {
                        done: i + 1,
                        total: targets.length,
                    };
                    this.cdr.detectChanges();
                }
            }

            if (okCount > 0 && failCount === 0) {
                this.toastr.success(
                    `Đã tạo ảnh hàng loạt thành công cho ${okCount}/${targets.length} nhân vật!`,
                );
            } else if (okCount > 0) {
                this.toastr.warning(
                    `Hoàn tất: thành công ${okCount}, lỗi ${failCount}/${targets.length} nhân vật.`,
                );
            }
        } finally {
            this.isBatchGeneratingCharacters = false;
            this.batchCharacterProgress = { done: 0, total: 0 };
            this.endPromptJob();
            this.cdr.detectChanges();
        }
    }

    async onNodeVisualDoubleClick(event: MouseEvent, node: NodeItem) {
        if (node.type !== 'video' && node.type !== 'composition') return;
        event.stopPropagation();
        event.preventDefault();

        if (!(window as any).electron || !(window as any).electron.invoke) {
            this.toastr.warning('Chỉ hỗ trợ trên ứng dụng Desktop.');
            return;
        }

        try {
            const filePath = await (window as any).electron.invoke(
                'select-video-file',
            );

            if (filePath) {
                const safeUrl = `file://${filePath.replace(/\\/g, '/')}`;

                node.data.videoUrl = safeUrl;
                node.data.isVideo = true;

                if ((window as any).electron.extractLastFrame) {
                    try {
                        const thumbRes = await (
                            window as any
                        ).electron.extractLastFrame(filePath);
                        if (thumbRes && thumbRes.success) {
                            if (thumbRes.path) {
                                node.data.imageUrl = `file://${thumbRes.path.replace(/\\/g, '/')}`;
                            } else if (thumbRes.base64) {
                                node.data.imageUrl = `data:image/png;base64,${thumbRes.base64}`;
                            }
                        }
                    } catch (thumbErr) {
                        console.warn('Không trích xuất được thumbnail khung cuối:', thumbErr);
                    }
                }

                if (node.data.sceneData && node.data.sceneData.videos) {
                    if (node.data.sceneData.videos.length === 0) {
                        node.data.sceneData.videos.push({});
                    }
                    node.data.sceneData.videos[0].videoUrl = safeUrl;
                    node.data.sceneData.videos[0].imageUrl = node.data.imageUrl;
                }

                this.saveProject();
                this.cdr.detectChanges();
                this.toastr.success('Đã import video thành công!');
            }
        } catch (e) {
            console.error('Lỗi khi import video:', e);
            this.toastr.error('Có lỗi xảy ra khi import video.');
        }
    }

    private upsertVoiceTagInText(
        rawText: string,
        charName: string,
        subtitleText: string,
    ): string {
        let effectiveDialogue = subtitleText ? subtitleText.trim() : '';
        const currentPrompt = rawText || '';

        if (!effectiveDialogue && currentPrompt) {
            const existingMatch = currentPrompt.match(
                /\[Voice:\s*[^\-\]]*-\s*"((?:\\.|[^"\\])*)"\s*\]/i,
            );
            if (existingMatch?.[1]?.trim()) {
                effectiveDialogue = existingMatch[1].trim();
            }
        }

        const voiceTag = effectiveDialogue
            ? `[Voice: ${charName} - "${effectiveDialogue}"]`
            : `[Voice: ${charName} - ]`;

        const voiceBlockRegex =
            /\[Voice:\s*(?:"(?:\\.|[^"\\])*"|[^\]"])*\]/gi;
        if (voiceBlockRegex.test(currentPrompt)) {
            const cleaned = currentPrompt
                .replace(/\n*\[Voice:\s*(?:"(?:\\.|[^"\\])*"|[^\]"])*\]/gi, '')
                .replace(/\n{3,}/g, '\n\n')
                .trim();
            return cleaned ? `${cleaned}\n${voiceTag}` : voiceTag;
        }
        if (!currentPrompt.trim()) {
            return voiceTag;
        }
        return `${currentPrompt.replace(/\s+$/, '')}\n${voiceTag}`;
    }

    private resolveActiveFlowVoiceForScene(promptText: string): string | undefined {
        const match = String(promptText || '').match(
            /\[Voice:\s*([^\-\]\r\n"]+?)(?:\s*-\s*|\s*\])/i,
        );
        const rawCandidate = match?.[1]?.trim().toLowerCase() || '';
        const allVoices = [...this.flowFemaleVoices, ...this.flowMaleVoices];
        if (rawCandidate) {
            const known = allVoices.find(
                (v) => v.name.toLowerCase() === rawCandidate,
            );
            if (known) return known.name;
        }
        const projectDefault = String(
            this.projectData?.defaultFlowVoice || '',
        ).trim();
        return projectDefault || undefined;
    }

    private getSceneSubtitleTextForVoice(node?: NodeItem | null, scene?: any): string {
        const directSub =
            scene?.subtitles?.[0]?.text ||
            node?.data?.sceneData?.subtitles?.[0]?.text ||
            '';
        if (String(directSub || '').trim()) {
            return String(directSub).trim();
        }
        if (node) {
            const connectedTts = this.connections
                .filter((c) => c.toNode === node.id)
                .map((c) => this.nodes.find((n) => n.id === c.fromNode))
                .find((n) => n && n.type === 'tts' && n.data?.text);
            if (connectedTts?.data?.text) {
                return String(connectedTts.data.text).trim();
            }
        }
        return '';
    }

    applyDefaultFlowVoice(voiceName: string): void {
        if (!this.projectData) return;
        const cleanVoice = String(voiceName || '').trim();
        if (!cleanVoice) {
            delete this.projectData.defaultFlowVoice;
            this.saveEditorState();
            this.saveProject(true);
            this.cdr.markForCheck();
            this.toastr.info('Đã bỏ giọng đọc mặc định toàn dự án.');
            return;
        }

        this.projectData.defaultFlowVoice = cleanVoice;
        const updatedSceneIndices = new Set<number>();
        let updatedCount = 0;

        const updateScenePromptObj = (
            sceneObj: any,
            subtitleText: string,
        ): void => {
            if (!sceneObj || typeof sceneObj !== 'object') return;
            if (sceneObj.prompt !== undefined) {
                sceneObj.prompt = this.upsertVoiceTagInText(
                    sceneObj.prompt,
                    cleanVoice,
                    subtitleText,
                );
            } else if (sceneObj.visualPrompt !== undefined) {
                sceneObj.visualPrompt = this.upsertVoiceTagInText(
                    sceneObj.visualPrompt,
                    cleanVoice,
                    subtitleText,
                );
            } else if (sceneObj.imagePrompt !== undefined) {
                sceneObj.imagePrompt = this.upsertVoiceTagInText(
                    sceneObj.imagePrompt,
                    cleanVoice,
                    subtitleText,
                );
            } else {
                sceneObj.prompt = this.upsertVoiceTagInText(
                    '',
                    cleanVoice,
                    subtitleText,
                );
            }
        };

        for (const node of this.nodes) {
            if (node.type !== 'video') continue;
            const sIdx = node.data?.sceneIndex;
            const projectScene =
                sIdx !== undefined &&
                sIdx !== null &&
                this.projectData?.scenes?.[sIdx]
                    ? this.projectData.scenes[sIdx]
                    : null;
            const subtitleText = this.getSceneSubtitleTextForVoice(
                node,
                projectScene,
            );
            if (node.data?.sceneData) {
                updateScenePromptObj(node.data.sceneData, subtitleText);
                const syncedVoicePrompt =
                    node.data.sceneData.prompt ||
                    node.data.sceneData.visualPrompt ||
                    node.data.sceneData.imagePrompt;
                if (syncedVoicePrompt) {
                    node.data.prompt = syncedVoicePrompt;
                }
            }
            if (projectScene && projectScene !== node.data?.sceneData) {
                updateScenePromptObj(projectScene, subtitleText);
            }
            if (node.data?.text && /\[Voice:/i.test(node.data.text)) {
                node.data.text = this.upsertVoiceTagInText(
                    node.data.text,
                    cleanVoice,
                    subtitleText,
                );
            }
            if (sIdx !== undefined && sIdx !== null) {
                updatedSceneIndices.add(sIdx);
            }
            updatedCount++;
        }

        if (Array.isArray(this.projectData.scenes)) {
            this.projectData.scenes.forEach((scene: any, idx: number) => {
                if (updatedSceneIndices.has(idx)) return;
                const subtitleText = this.getSceneSubtitleTextForVoice(
                    null,
                    scene,
                );
                updateScenePromptObj(scene, subtitleText);
                updatedCount++;
            });
        }

        if (
            this.editingType === 'scene' &&
            this.selectedNode &&
            this.selectedNode.type === 'video'
        ) {
            const sIdx = this.selectedNode.data?.sceneIndex;
            const projectScene =
                sIdx !== undefined &&
                sIdx !== null &&
                this.projectData?.scenes?.[sIdx]
                    ? this.projectData.scenes[sIdx]
                    : null;
            const subtitleText = this.getSceneSubtitleTextForVoice(
                this.selectedNode,
                projectScene,
            );
            this.globalPromptText = this.upsertVoiceTagInText(
                this.globalPromptText,
                cleanVoice,
                subtitleText,
            );
        }

        this.saveEditorState();
        this.saveProject(true);
        this.cdr.markForCheck();
        this.toastr.success(
            `Đã đặt giọng "${cleanVoice}" mặc định cho toàn bộ ${updatedCount} scene.`,
        );
    }

    insertVoiceTag(voiceName?: string) {
        if (this.editingType === 'none') return;

        let subtitleText = '';
        if (
            this.selectedNode &&
            this.selectedNode.type === 'video' &&
            this.selectedNode.data?.sceneData?.subtitles?.length > 0
        ) {
            subtitleText =
                this.selectedNode.data.sceneData.subtitles[0].text || '';
        } else if (
            this.selectedNode &&
            this.selectedNode.type === 'tts' &&
            this.selectedNode.data?.text
        ) {
            subtitleText = this.selectedNode.data.text;
        }

        let charName =
            voiceName?.trim() ||
            String(this.projectData?.defaultFlowVoice || '').trim() ||
            'Tên Nhân Vật';
        if (
            !voiceName?.trim() &&
            !this.projectData?.defaultFlowVoice &&
            this.projectData &&
            this.projectData.characters &&
            this.projectData.characters.length > 0
        ) {
            charName = this.projectData.characters[0].name || charName;
        }

        this.globalPromptText = this.upsertVoiceTagInText(
            this.globalPromptText,
            charName,
            subtitleText,
        );
        this.updatePrompt(this.globalPromptText);
    }

    onAvatarDoubleClick(event: MouseEvent, char: any) {
        event.stopPropagation();
        event.preventDefault();
        if (char) {
            this.targetAvatarChar = char;
        } else if (this.editingType === 'character' && this.editingCharacter) {
            this.targetAvatarChar = this.editingCharacter;
        } else {
            return;
        }
        if (this.avatarFileInput?.nativeElement) {
            this.avatarFileInput.nativeElement.click();
        }
    }

    onAvatarFileSelected(event: any) {
        const file = event.target.files[0];
        if (file && this.targetAvatarChar) {
            const reader = new FileReader();
            reader.onload = (e: any) => {
                this.targetAvatarChar.avatarUrl = e.target.result;
                this.saveProject();
                this.targetAvatarChar = null;
                if (this.avatarFileInput?.nativeElement) {
                    this.avatarFileInput.nativeElement.value = '';
                }
            };
            reader.readAsDataURL(file);
        }
    }

    private _nodeCharactersCache = new WeakMap<
        any,
        { sig: string; chars: any[] }
    >();

    getNodeCharacters(node: any): any[] {
        if (!node || node.type !== 'video') return [];
        const allChars: any[] = Array.isArray(this.projectData?.characters)
            ? this.projectData.characters
            : [];
        if (allChars.length === 0) return [];

        const sd = node.data?.sceneData || {};
        const cleanedNodePrompt = String(node.data?.prompt || '')
            .replace(
                /Characters:\n[\s\S]*?(?=\n\nDialogue:|\n\nAction\/Visuals:|$)/is,
                '',
            )
            .replace(
                /Master Prompt:\s*[\s\S]*?(?=\n\nCharacters:|\n\nDialogue:|\n\nAction\/Visuals:|$)/is,
                '',
            );
        const searchParts = [
            sd.prompt || '',
            sd.script || '',
            sd.setting || '',
            cleanedNodePrompt,
        ];
        const fullText = searchParts.join(' ');
        const explicitRefs: any[] = [
            ...(Array.isArray(sd.characters) ? sd.characters : []),
            ...(Array.isArray(node.data?.characters) ? node.data.characters : []),
        ];
        const charsSig = allChars
            .map(
                (c) =>
                    `${c?.id || ''}:${c?.name || ''}:${c?.avatarUrl || c?.avatarUrls?.[0] || ''}`,
            )
            .join('|');
        const sig = `${charsSig}#${explicitRefs.map((r) => (typeof r === 'string' ? r : r?.id || r?.name || '')).join(',')}#${fullText}`;
        const cached = this._nodeCharactersCache.get(node);
        if (cached && cached.sig === sig) {
            return cached.chars;
        }

        const matched: any[] = [];
        const seen = new Set<any>();
        const pushChar = (c: any) => {
            if (!c || seen.has(c)) return;
            seen.add(c);
            matched.push(c);
        };

        for (const ref of explicitRefs) {
            if (!ref) continue;
            if (typeof ref === 'object') {
                const hit = allChars.find(
                    (c) =>
                        c === ref ||
                        (ref.id && c.id === ref.id) ||
                        (ref.name &&
                            c.name &&
                            c.name.toLowerCase() === String(ref.name).toLowerCase()),
                );
                if (hit) pushChar(hit);
            } else if (typeof ref === 'string') {
                const lower = ref.trim().toLowerCase();
                const hit = allChars.find(
                    (c) =>
                        (c.id && String(c.id).toLowerCase() === lower) ||
                        (c.name && c.name.toLowerCase() === lower),
                );
                if (hit) pushChar(hit);
            }
        }

        if (fullText.trim()) {
            let textCopy = fullText;
            const sortedChars = [...allChars].sort(
                (a, b) => (b?.name || '').length - (a?.name || '').length,
            );
            const escapeRegExp = (str: string) =>
                str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            for (const char of sortedChars) {
                if (!char?.name) continue;
                const nameRegex = new RegExp(
                    `(?<=^|[^\\p{L}\\p{N}_])${escapeRegExp(char.name)}(?=[^\\p{L}\\p{N}_]|$)`,
                    'giu',
                );
                if (nameRegex.test(textCopy)) {
                    pushChar(char);
                    textCopy = textCopy.replace(
                        nameRegex,
                        ' '.repeat(char.name.length),
                    );
                }
            }
        }

        this._nodeCharactersCache.set(node, { sig, chars: matched });
        return matched;
    }

    getUnusedCharacters(): any[] {
        if (!this.projectData?.characters) return [];

        const currentPromptText = (this.globalPromptText || '').toLowerCase();

        return this.projectData.characters.filter((c: any) => {
            if (!c.name) return false;
            return !currentPromptText.includes(c.name.toLowerCase());
        });
    }

    addCharacterToPrompt(char: any) {
        if (char && char.name) {
            const actionMatch =
                this.globalPromptText?.match(/Action\/Visuals:\s*/i);
            if (actionMatch) {
                const insertIndex = actionMatch.index! + actionMatch[0].length;
                this.globalPromptText =
                    this.globalPromptText.slice(0, insertIndex) +
                    char.name +
                    ' ' +
                    this.globalPromptText.slice(insertIndex);
            } else {
                if (
                    this.globalPromptText &&
                    !this.globalPromptText.endsWith(' ') &&
                    !this.globalPromptText.endsWith('\n')
                ) {
                    this.globalPromptText += ', ';
                }
                this.globalPromptText += char.name;
            }
            this.updatePrompt(this.globalPromptText);

            // Refresh the node to rebuild the Characters section with the new character's details
            if (this.selectedNode) {
                this.selectNode(this.selectedNode);
            }
        }
    }

    removeCharacterFromPrompt(char: any, event: Event) {
        event.stopPropagation();
        if (!this.selectedNode) return;

        const escapeRegExp = (string: string) =>
            string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const charNameEscaped = escapeRegExp(char.name);

        // Loại bỏ tên nhân vật và các dấu câu thừa xung quanh (như phẩy, khoảng trắng)
        const nameRegex = new RegExp(
            `[,\\s]*(?<=^|[^\\p{L}\\p{N}_])${charNameEscaped}(?=[^\\p{L}\\p{N}_]|$)[,\\s]*`,
            'giu',
        );

        const sd = this.selectedNode.data?.sceneData;

        if (sd) {
            if (sd.prompt !== undefined) {
                sd.prompt = sd.prompt.replace(nameRegex, ' ').trim();
                // Xóa dấu phẩy thừa ở cuối nếu có
                if (sd.prompt.endsWith(','))
                    sd.prompt = sd.prompt.slice(0, -1).trim();
            }
            if (sd.imagePrompt !== undefined) {
                sd.imagePrompt = sd.imagePrompt.replace(nameRegex, ' ').trim();
                if (sd.imagePrompt.endsWith(','))
                    sd.imagePrompt = sd.imagePrompt.slice(0, -1).trim();
            }
            if (sd.script !== undefined) {
                sd.script = sd.script.replace(nameRegex, ' ').trim();
            }
            if (sd.setting !== undefined) {
                sd.setting = sd.setting.replace(nameRegex, ' ').trim();
            }
        } else {
            if (this.selectedNode.data?.text) {
                this.selectedNode.data.text = this.selectedNode.data.text
                    .replace(nameRegex, ' ')
                    .trim();
                if (this.selectedNode.data.text.endsWith(','))
                    this.selectedNode.data.text = this.selectedNode.data.text
                        .slice(0, -1)
                        .trim();
            }
        }

        this.saveProject();
        this.selectNode(this.selectedNode);
    }

    onMouseMoveOutside(event: MouseEvent) {
        if (this.isPanning) {
            const dx = event.clientX - this.startX;
            const dy = event.clientY - this.startY;
            this.workspace.nativeElement.scrollLeft = this.startScrollLeft - dx;
            this.workspace.nativeElement.scrollTop = this.startScrollTop - dy;
        } else if (this.draggedNode) {
            const dx = (event.clientX - this.startX) / this.scale;
            const dy = (event.clientY - this.startY) / this.scale;
            let newX = this.nodeStartX + dx;
            let newY = this.nodeStartY + dy;

            const maxRadius = 50;
            if (
                this.draggedNode.baseX !== undefined &&
                this.draggedNode.baseY !== undefined
            ) {
                const dist = Math.sqrt(
                    Math.pow(newX - this.draggedNode.baseX, 2) +
                        Math.pow(newY - this.draggedNode.baseY, 2),
                );
                if (dist > maxRadius) {
                    const angle = Math.atan2(
                        newY - this.draggedNode.baseY,
                        newX - this.draggedNode.baseX,
                    );
                    newX = this.draggedNode.baseX + Math.cos(angle) * maxRadius;
                    newY = this.draggedNode.baseY + Math.sin(angle) * maxRadius;
                }
            }
            this.draggedNode.x = newX;
            this.draggedNode.y = newY;

            const el = document.getElementById(this.draggedNode.id);
            if (el) {
                el.style.left = newX + 'px';
                el.style.top = newY + 'px';
            }

            this.connections.forEach((conn) => {
                if (
                    conn.fromNode === this.draggedNode!.id ||
                    conn.toNode === this.draggedNode!.id
                ) {
                    conn.path = this.getConnectionPath(conn);
                    const cEl = document.getElementById('conn_' + conn.id);
                    if (cEl && conn.path) {
                        cEl.setAttribute('d', conn.path);
                    }
                }
            });
        } else if (this.draggedConnection) {
            const rect = this.workspace.nativeElement.getBoundingClientRect();
            const mouseX =
                (event.clientX -
                    rect.left +
                    this.workspace.nativeElement.scrollLeft) /
                this.scale;
            const mouseY =
                (event.clientY -
                    rect.top +
                    this.workspace.nativeElement.scrollTop) /
                this.scale;
            this.draggedConnection.toX = mouseX;
            this.draggedConnection.toY = mouseY;
            this.draggedConnection.path = this.getDraggedConnectionPath();

            const dEl = document.getElementById('dragged_conn');
            if (dEl && this.draggedConnection.path) {
                dEl.setAttribute('d', this.draggedConnection.path);
            }
        }
    }

    onMouseUpOutside() {
        this.ngZone.run(() => {
            if (this.draggedConnection) {
                if (this.hoveredInput) {
                    this.createConnection(
                        this.draggedConnection.fromNode,
                        this.draggedConnection.fromPort,
                        this.hoveredInput.node.id,
                        this.hoveredInput.port,
                    );
                } else if (this.hoveredNode) {
                    const fromObj = this.nodes.find(
                        (n) => n.id === this.draggedConnection!.fromNode,
                    );
                    let targetPort = null;

                    if (fromObj?.type === 'tts') {
                        targetPort = this.hoveredNode.inputs.includes('tts_in')
                            ? 'tts_in'
                            : null;
                    } else if (
                        fromObj?.type === 'video' ||
                        fromObj?.type === 'image'
                    ) {
                        if (
                            this.hoveredNode.type === 'video' ||
                            this.hoveredNode.type === 'image'
                        ) {
                            targetPort = this.hoveredNode.inputs.includes('in1')
                                ? 'in1'
                                : this.hoveredNode.inputs.includes(
                                        'prev_scene_in',
                                    )
                                  ? 'prev_scene_in'
                                  : this.hoveredNode.inputs.length > 0
                                    ? this.hoveredNode.inputs[0]
                                    : 'in1';
                        } else if (this.hoveredNode.type === 'composition') {
                            targetPort =
                                this.hoveredNode.inputs.length > 0
                                    ? this.hoveredNode.inputs[0]
                                    : null;
                        }
                    } else {
                        targetPort =
                            this.hoveredNode.inputs.length > 0
                                ? this.hoveredNode.inputs[0]
                                : null;
                    }

                    if (targetPort) {
                        this.createConnection(
                            this.draggedConnection.fromNode,
                            this.draggedConnection.fromPort,
                            this.hoveredNode.id,
                            targetPort,
                        );
                    }
                } else {
                    this.updateConnectionPaths();
                    this.saveEditorState();
                }
                this.draggedConnection = null;
                this.autoStashDisconnectedNodes(true);
            }

            if (this.draggedNode) {
                if (
                    this.draggedNode.x !== this.nodeStartX ||
                    this.draggedNode.y !== this.nodeStartY
                ) {
                    this.saveEditorState();
                }
            }

            this.isPanning = false;
            this.draggedNode = null;
            this.cdr.detectChanges();
        });
    }

    openDirectorMode(event?: Event) {
        if (event) {
            event.stopPropagation();
            event.preventDefault();
        }

        let promptText = '';
        let target = '';
        let aspectRatio = '16:9';

        if (this.selectedNode) {
            promptText =
                this.selectedNode.data?.sceneData?.prompt ||
                this.selectedNode.data?.sceneData?.visualPrompt ||
                this.selectedNode.data?.sceneData?.imagePrompt ||
                this.selectedNode.data?.text ||
                '';
            target = 'Apply to Scene';
            aspectRatio = this.selectedNode.data?.aspectRatio || '16:9';
        } else if (this.projectData) {
            promptText = this.projectData.masterPrompt || '';
            target = 'Apply to Master Prompt';
            aspectRatio = this.projectData.aspectRatio || '16:9';
        } else {
            return; // nothing to edit
        }

        const dialogRef = this.dialog.open(DirectorModeComponent, {
            width: '650px',
            maxWidth: '95vw',
            maxHeight: '90vh',
            data: {
                prompt: promptText,
                targetName: target,
                aspectRatio: aspectRatio,
            },
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (result && result.prompt !== undefined) {
                let currentPrompt = promptText;
                currentPrompt = currentPrompt
                    .replace(/[\[\(](?:Director|Cinematography):.*?[\]\)]/g, '')
                    .replace(/\n{3,}/g, '\n\n')
                    .trim();

                if (result.prompt) {
                    if (currentPrompt) {
                        currentPrompt =
                            '(Cinematography: ' +
                            result.prompt +
                            ')\n\n' +
                            currentPrompt;
                    } else {
                        currentPrompt =
                            '(Cinematography: ' + result.prompt + ')';
                    }
                }

                if (this.selectedNode) {
                    this.selectedNode.data.prompt = currentPrompt;
                    if (this.selectedNode.data.sceneData) {
                        this.selectedNode.data.sceneData.prompt = currentPrompt;
                        this.selectedNode.data.sceneData.visualPrompt =
                            currentPrompt;
                    }
                    this.saveProject();
                    this.selectNode(this.selectedNode);
                } else if (this.projectData) {
                    this.projectData.masterPrompt = currentPrompt;
                    this.saveProject();
                    this.selectNode({ id: 'master', type: 'master' } as any);
                }
            }
        });
    }

    onWheel(event: WheelEvent) {
        // Only zoom if ctrl is pressed, otherwise native scroll works!
        if (event.ctrlKey || event.metaKey) {
            event.preventDefault();
            const el = this.workspace.nativeElement;
            const rect = el.getBoundingClientRect();
            const cx = event.clientX - rect.left;
            const cy = event.clientY - rect.top;

            // Tọa độ nội dung đang nằm dưới con trỏ chuột trước khi zoom
            const contentX = (cx + el.scrollLeft) / this.scale;
            const contentY = (cy + el.scrollTop) / this.scale;

            const zoomIntensity = 0.03;
            const delta = event.deltaY > 0 ? -zoomIntensity : zoomIntensity;
            // Giới hạn zoom từ 0.1x (10%) đến 3x (300%) - zoom out sâu để nhìn bao quát toàn bộ
            const newScale = Math.min(Math.max(0.1, this.scale + delta), 3);
            if (newScale === this.scale) {
                return;
            }
            this.scale = newScale;

            // Căn lại scroll để điểm nội dung dưới con trỏ chuột đứng yên
            setTimeout(() => {
                el.scrollLeft = Math.max(0, contentX * this.scale - cx);
                el.scrollTop = Math.max(0, contentY * this.scale - cy);
            }, 0);
        }
    }

    onNodeMouseDown(event: MouseEvent, node: NodeItem) {
        event.stopPropagation();

        if (!node.data) node.data = {};
        node.data.showOnCanvas = true;

        this.draggedNode = node;
        const isNewSelection =
            this.selectedNode !== node || this.editingType !== 'scene';
        if (isNewSelection) {
            this.expandedCharIndex = null;
            this.selectNode(node);
        }
        this.startX = event.clientX;
        this.startY = event.clientY;
        this.nodeStartX = node.x;
        this.nodeStartY = node.y;
    }

    hasIncomingConnection(node: NodeItem | null): boolean {
        if (!node) return false;
        return this.connections.some((c) => c.toNode === node.id);
    }

    private getBase64FromImageUrl(url: string): Promise<string> {
        return new Promise((resolve, reject) => {
            if (!url) {
                reject('Empty URL');
                return;
            }
            if (url.startsWith('data:image')) {
                resolve(url.split(',')[1]);
                return;
            }

            let finalUrl = url;
            if (
                !finalUrl.startsWith('http') &&
                !finalUrl.startsWith('data:') &&
                !finalUrl.startsWith('blob:') &&
                !finalUrl.startsWith('media://')
            ) {
                finalUrl = finalUrl.replace(/^unsafe:/, '');
                let originalPath = finalUrl.split('?')[0];
                originalPath = originalPath.replace(/^file:\/\//i, '');
                finalUrl = `media://SMART_FIND/?path=${encodeURIComponent(originalPath)}&dir=&uuid=default`;
            }

            const img = new Image();
            img.crossOrigin = 'Anonymous';
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = img.width;
                canvas.height = img.height;
                const ctx = canvas.getContext('2d');
                if (ctx) ctx.drawImage(img, 0, 0);
                const dataURL = canvas.toDataURL('image/png');
                resolve(
                    dataURL.replace(/^data:image\/(png|jpg|jpeg);base64,/, ''),
                );
            };
            img.onerror = (error) => reject(error);
            img.src = finalUrl;
        });
    }

    /**
     * Trích xuất frame cuối cùng từ video URL qua:
     * 1. Thẻ DOM <video> đang render trên canvas (nếu có nodeId)
     * 2. Electron IPC native FFmpeg
     * 3. HTML5 Video / Canvas offscreen
     * Hoạt động trơn tru đa nền tảng (Web, iPad/iOS Capacitor, Electron Desktop).
     */
    private async extractLastFrameFromVideoUrl(rawVideoUrl: string, prevNodeId?: string): Promise<string> {
        if (!rawVideoUrl) throw new Error('Empty video URL');

        // B0: Nếu có DOM video element đã nạp sẵn của node trước đó, chụp trực tiếp bằng canvas
        if (prevNodeId) {
            try {
                const domEl = document.getElementById(`video-node-${prevNodeId}`) as HTMLVideoElement;
                if (domEl && domEl.videoWidth > 0) {
                    const canvas = document.createElement('canvas');
                    canvas.width = domEl.videoWidth;
                    canvas.height = domEl.videoHeight;
                    const ctx = canvas.getContext('2d');
                    if (ctx) {
                        ctx.drawImage(domEl, 0, 0, canvas.width, canvas.height);
                        const dataUrl = canvas.toDataURL('image/png');
                        if (dataUrl && dataUrl.length > 100) {
                            return dataUrl;
                        }
                    }
                }
            } catch (domErr) {
                console.warn('[extractLastFrame] Không thể chụp trực tiếp từ DOM video, chuyển sang luồng trích xuất:', domErr);
            }
        }

        // B1: Nếu chạy trong Electron Desktop và video là đường dẫn file cục bộ hoặc có IPC
        const electron = (window as any).electron;
        if (electron && electron.extractLastFrame) {
            let cleanUrl = String(rawVideoUrl || '').trim();
            if (typeof cleanUrl !== 'string' && (cleanUrl as any).changingThisBreaksApplicationSecurity) {
                cleanUrl = String((cleanUrl as any).changingThisBreaksApplicationSecurity || '');
            }
            cleanUrl = cleanUrl
                .replace(/^unsafe:/i, '')
                .replace(/^media:\/{2,3}/i, '/')
                .replace(/^mediacors:\/{2,3}/i, '/')
                .replace(/^file:\/{2,3}/i, '/');
            try {
                cleanUrl = decodeURIComponent(cleanUrl.split('?')[0].split('#')[0]);
            } catch (e) {
                cleanUrl = cleanUrl.split('?')[0].split('#')[0];
            }
            if (cleanUrl.startsWith('//')) cleanUrl = cleanUrl.replace(/^\/+/, '/');

            try {
                const extractResult = await electron.extractLastFrame(cleanUrl);
                if (extractResult && extractResult.success) {
                    if (extractResult.base64) {
                        return 'data:image/png;base64,' + extractResult.base64;
                    }
                    if (extractResult.path) {
                        let p = extractResult.path.replace(/\\/g, '/');
                        if (!p.startsWith('/')) p = '/' + p;
                        return 'file://' + p;
                    }
                }
            } catch (err) {
                console.warn('[extractLastFrame] Electron native extract failed, fallback to HTML5 canvas:', err);
            }
        }

        // B2: Trích xuất qua HTML5 <video> + <canvas> (Universal web/iPad/electron)
        return new Promise<string>((resolve, reject) => {
            const video = document.createElement('video');
            video.crossOrigin = 'anonymous';
            video.preload = 'auto';
            video.muted = true;
            (video as any).playsInline = true;

            let resolved = false;
            let timeoutId: any = null;

            const cleanup = () => {
                if (timeoutId) clearTimeout(timeoutId);
                video.pause();
                video.removeAttribute('src');
                video.load();
            };

            const captureCanvas = () => {
                if (resolved) return;
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = video.videoWidth || 1280;
                    canvas.height = video.videoHeight || 720;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) {
                        throw new Error('Could not get 2d context');
                    }
                    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                    const dataUrl = canvas.toDataURL('image/png');
                    resolved = true;
                    cleanup();
                    resolve(dataUrl);
                } catch (e) {
                    resolved = true;
                    cleanup();
                    reject(e);
                }
            };

            video.onloadedmetadata = () => {
                try {
                    const dur = video.duration;
                    if (!dur || isNaN(dur) || dur <= 0) {
                        video.currentTime = 0;
                    } else {
                        // Lấy frame sát frame cuối cùng (cách 0.08 giây)
                        video.currentTime = Math.max(0, dur - 0.08);
                    }
                } catch (e) {
                    captureCanvas();
                }
            };

            video.onseeked = () => {
                captureCanvas();
            };

            video.onerror = (e) => {
                if (!resolved) {
                    resolved = true;
                    cleanup();
                    reject(new Error('HTML5 video load error'));
                }
            };

            // Timeout an toàn 12s nếu video quá nặng hoặc mạng chậm
            timeoutId = setTimeout(() => {
                if (!resolved) {
                    if (video.videoWidth > 0) {
                        captureCanvas();
                    } else {
                        resolved = true;
                        cleanup();
                        reject(new Error('Video frame extract timeout'));
                    }
                }
            }, 12000);

            // Xác định src phát được trên trình duyệt / webview
            let playSrc = rawVideoUrl;
            if (playSrc.startsWith('media://') || playSrc.startsWith('mediacors://')) {
                video.src = playSrc;
            } else if (playSrc.startsWith('file://') || playSrc.startsWith('/')) {
                let p = playSrc.replace(/^file:\/\//i, '');
                if (!p.startsWith('/')) p = '/' + p;
                video.src = `mediacors://SMART_FIND/?path=${encodeURIComponent(p)}`;
            } else {
                video.src = playSrc;
            }
        });
    }
}


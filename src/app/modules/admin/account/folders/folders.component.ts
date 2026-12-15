import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, HostListener, OnInit, TemplateRef, ViewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import * as uuid from 'uuid';
import { FuseConfirmationService } from '@fuse/services/confirmation';
import { N8nService } from 'app/_services/n8n.service';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { ProjectStoreService } from 'app/_services/project-store.service';
import { PdfTextService } from 'app/_services/pdf-text.service';
import { GenaiService } from 'app/genai.service';
import {
    FlowReferenceImageInput,
    GoogleFlowWebToolsService
} from 'app/_services/google-flow-webtools.service';
import { getSettings } from 'app/_services/user-settings.service';
import { HelperService } from 'app/helper.service';
import { VideoTimelineDialogComponent } from 'app/modules/admin/content/ai-tts/tools/video-timeline-dialog.component';

export interface WorkspaceRootInfo {
    id: string;
    name: string;
    badge: string;
    description: string;
    path: string;
    exists: boolean;
    isCustom: boolean;
    folderCount: number;
    fileCount: number;
    directSize: number;
}

export interface WorkspaceTreeNode {
    id: string;
    name: string;
    path: string;
    isDirectory: boolean;
    isRoot?: boolean;
    isCustomRoot?: boolean;
    badge?: string;
    description?: string;
    exists?: boolean;
    size: number;
    mtimeMs: number;
    ext: string;
    category: string;
    childCount: number;
    videoCount?: number;
    generatedVideoCount?: number;
    hasVideo?: boolean;
    hasGeneratedVideo?: boolean;
    latestVideoName?: string;
    videoStatsLoaded?: boolean;
    depth: number;
    expanded?: boolean;
    loading?: boolean;
    loaded?: boolean;
    children?: WorkspaceTreeNode[];
    parentPath?: string;
}

export interface FilePreviewData {
    type: 'directory' | 'text' | 'image' | 'video' | 'audio' | 'binary';
    category?: string;
    ext?: string;
    size?: number;
    mtimeMs?: number;
    truncated?: boolean;
    content?: string;
    dataUrl?: string;
    mediaUrl?: string;
}

export interface WorkspaceBreadcrumbItem {
    name: string;
    path: string;
    isRoot: boolean;
    isCurrent: boolean;
}

export interface FolderPromptResult {
    id: string;
    name: string;
    path: string;
    isDirectory: boolean;
    sourceItems: WorkspaceTreeNode[];
    status: 'pending' | 'scanning' | 'generating' | 'done' | 'error';
    statusText: string;
    fileStatsText: string;
    totalFilesScanned: number;
    summary: string;
    recommendedDurationSec?: number;
    prompt: string;
    error?: string;
    savedFilePath?: string;
    savedFileName?: string;
    loadedFromCache?: boolean;
    isSaving?: boolean;
    referenceImagePaths?: string[];
    productImagePath?: string;
    productImageName?: string;
    productImagePaths?: string[];
    productTextPath?: string;
    backdropImagePath?: string;
    backdropImageName?: string;
    backdropTextPath?: string;
    modelImagePath?: string;
    modelImageName?: string;
    modelTextPath?: string;
    previewImageDataUrl?: string;
    previewImageName?: string;
    previewImagePath?: string;
    previewImageStatus?: 'idle' | 'generating' | 'done' | 'error';
    previewImageStatusText?: string;
    previewImageError?: string;
    previewImageIsGenerated?: boolean;
    videoStatus?: 'idle' | 'pending' | 'generating' | 'done' | 'error';
    videoStatusText?: string;
    videoPath?: string;
    videoFileName?: string;
    videoPreviewSafeUrl?: SafeUrl;
    videoError?: string;
    flowProjectUrl?: string;
    customInstruction?: string;
    manualPrompt?: string;
    skipAutoSketch?: boolean;
}

@Component({
    selector: 'app-workspace-folders',
    standalone: false,
    templateUrl: './folders.component.html',
    styleUrls: ['./folders.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class WorkspaceFoldersComponent implements OnInit {
    @ViewChild('tableWrapRef') tableWrapRef?: ElementRef<HTMLElement>;
    @ViewChild('promptGeneratorDialog') promptGeneratorDialog?: TemplateRef<any>;
    @ViewChild('promptCustomizeDialog') promptCustomizeDialog?: TemplateRef<any>;

    isLoadingRoots = false;
    treeRoots: WorkspaceTreeNode[] = [];
    selectedNode: WorkspaceTreeNode | null = null;
    currentDirItems: WorkspaceTreeNode[] = [];

    // Multi-select bảng danh sách bằng chuột (kéo vùng marquee, Ctrl/Shift+Click, checkbox)
    selectedTablePaths = new Set<string>();
    private _lastSelectionAnchorIndex = -1;
    isMarqueeActive = false;
    marqueeRect: { left: number; top: number; width: number; height: number } | null = null;
    private _isPointerDown = false;
    private _marqueeMoved = false;
    private _suppressNextClick = false;
    private _marqueeStartClientX = 0;
    private _marqueeStartClientY = 0;
    private _marqueeStartContentX = 0;
    private _marqueeStartContentY = 0;
    private _marqueeInitialSelection = new Set<string>();
    isBulkDeleting = false;

    // Tạo prompt & tạo video nhanh bằng AI Agent cho các thư mục/tệp đã chọn
    readonly promptDurationSliderMin = 3;
    readonly promptDurationSliderMax = 30;
    promptDurationMin = 5;
    promptDurationMax = 15;
    promptAspectRatio: '9:16' | '16:9' | '1:1' | '3:4' | '4:3' = '9:16';
    readonly promptAspectRatioOptions: Array<{
        value: '9:16' | '16:9' | '1:1' | '3:4' | '4:3';
        label: string;
        promptDesc: string;
    }> = [
        { value: '9:16', label: '9:16 (Dọc)', promptDesc: 'khung hình dọc 9:16 (chuẩn Reels/TikTok/Shorts)' },
        { value: '16:9', label: '16:9 (Ngang)', promptDesc: 'khung hình ngang 16:9 (chuẩn YouTube/điện ảnh)' },
        { value: '1:1', label: '1:1 (Vuông)', promptDesc: 'khung hình vuông 1:1' },
        { value: '3:4', label: '3:4 (Dọc)', promptDesc: 'khung hình dọc 3:4' },
        { value: '4:3', label: '4:3 (Ngang)', promptDesc: 'khung hình ngang 4:3' }
    ];
    isGeneratingPrompts = false;
    isCheckingExistingPrompts = false;
    isGeneratingQuickVideos = false;
    private _promptGenAborted = false;
    private _videoGenAborted = false;
    private _flowTaskQueue: Promise<any> = Promise.resolve();
    promptResults: FolderPromptResult[] = [];
    private _promptDialogRef: MatDialogRef<any> | null = null;
    private _promptCustomizeDialogRef: MatDialogRef<any> | null = null;

    // Cấu hình dialog tùy chỉnh lần đầu khi thư mục chưa có prompt_video.txt
    private readonly _promptInstructionStorageKey = 'ws_folder_prompt_custom_instruction';
    private readonly _promptAutoSketchStorageKey = 'ws_folder_prompt_auto_sketch';
    private readonly _quickVideoEngineStorageKey = 'ws_folder_quick_video_engine';
    quickVideoEngine: 'default' | 'google_flow' = 'google_flow';
    promptCustomizeMode: 'ai' | 'manual' = 'ai';
    promptCustomizeEditOnly = false;
    promptCustomInstruction = '';
    promptManualContent = '';
    promptAutoGenerateSketch = true;
    promptPendingMissingNames: string[] = [];
    promptPendingTotalCount = 0;
    private _pendingPromptJobs: FolderPromptResult[] = [];
    readonly promptCustomPresets: Array<{ label: string; text: string }> = [
        {
            label: 'Review TikTok Shop',
            text: 'Quay theo phong cách review bán hàng TikTok Shop năng động, mở đầu 2 giây đầu gây chú ý mạnh vào điểm ăn tiền của sản phẩm và kết thúc bằng lời kêu gọi chốt đơn.'
        },
        {
            label: 'Lookbook thời trang',
            text: 'Phong cách lookbook thời trang hiện đại, người mẫu tự tin xoay nhẹ khoe toàn bộ phom dáng, chuyển cảnh mượt mà kết hợp góc cận chất liệu vải và đường may.'
        },
        {
            label: 'Cận cảnh sản phẩm',
            text: 'Ưu tiên các góc quay cận cảnh sắc nét xoay 360 độ làm nổi bật chất liệu, họa tiết, đường nét hoàn thiện và chi tiết đắt giá của sản phẩm.'
        },
        {
            label: 'Lời thoại tiếng Việt',
            text: 'Kèm lời thoại tiếng Việt tự nhiên, ngắn gọn, dễ nghe, khớp đúng nhịp hình ảnh và thời lượng video.'
        },
        {
            label: 'Không lời thoại · Cinematic',
            text: 'Không dùng lời thoại, tập trung hoàn toàn vào hình ảnh điện ảnh sang trọng, ánh sáng tự nhiên và nhịp chuyển động chậm cuốn hút.'
        },
        {
            label: 'Góc quay chậm sang trọng',
            text: 'Chuyển động máy quay chậm mượt (slow-motion push-in / orbit), ánh sáng studio cao cấp, màu sắc thanh lịch.'
        }
    ];

    searchQuery = '';
    activeCategoryFilter: string = 'all';

    // Xem trước & chỉnh sửa tệp
    isLoadingPreview = false;
    previewData: FilePreviewData | null = null;
    safeMediaUrl: SafeUrl | string = '';
    private _cachedRawMediaUrl = '';
    editableTextContent = '';
    isTextDirty = false;
    isSavingText = false;

    // Form tạo mới / đổi tên inline
    inlineActionMode: 'none' | 'create-folder' | 'create-file' | 'rename' = 'none';
    inlineActionTargetNode: WorkspaceTreeNode | null = null;
    inlineInputName = '';
    isSubmittingInline = false;

    // Công cụ chia sẻ Video (Facebook, TikTok, YouTube)
    activeShareTab: 'facebook' | 'tiktok' | 'youtube' = 'facebook';
    videoShareTitle = '';
    videoShareDescription = '';
    videoShareAffiliateLink = '';
    videoShareScheduleTime = '';
    isSharingVideo = false;

    // Facebook Fanpage state (đồng bộ với AMXHShareAppComponent)
    fbPages: any[] = [];
    selectedFbPageIds: string[] = [];
    searchPageTerm = '';
    showTokenInput = false;
    fbTokenInput = '';
    isFetchingPages = false;

    // TikTok & YouTube options
    tiktokPrivacy: 'PUBLIC_TO_EVERYONE' | 'MUTUAL_FOLLOW_FRIENDS' | 'SELF_ONLY' = 'PUBLIC_TO_EVERYONE';
    youtubePrivacy: 'public' | 'unlisted' | 'private' = 'public';
    youtubeIsShorts = true;

    readonly suggestedHashtags = [
        '#xuhuong',
        '#fyp',
        '#reels',
        '#shorts',
        '#tiktok',
        '#viral',
        '#aitype'
    ];

    readonly categoryFilters = [
        { id: 'all', label: 'Tất cả' },
        { id: 'folder', label: 'Thư mục' },
        { id: 'video', label: 'Video' },
        { id: 'audio', label: 'Âm thanh' },
        { id: 'image', label: 'Hình ảnh' },
        { id: 'model3d', label: '3D (.GLB)' },
        { id: 'document', label: 'Tài liệu' },
        { id: 'code', label: 'Mã nguồn' }
    ];

    constructor(
        private _cdr: ChangeDetectorRef,
        private _toastr: ToastrService,
        private _confirmationService: FuseConfirmationService,
        private _http: HttpClient,
        private _sanitizer: DomSanitizer,
        private _n8nService: N8nService,
        private _multiAccountService: MultiAccountService,
        private _helperService: HelperService,
        private _dialog: MatDialog,
        private _projectStore: ProjectStoreService,
        private _genaiService: GenaiService,
        private _googleFlowService: GoogleFlowWebToolsService,
        private _pdfTextService: PdfTextService
    ) {}

    private get _electron(): any {
        return typeof window !== 'undefined' ? (window as any).electron : null;
    }

    get isElectronEnv(): boolean {
        return !!this._electron?.invoke;
    }

    get isGoogleFlowQuickVideo(): boolean {
        return this.isElectronEnv && this.quickVideoEngine === 'google_flow';
    }

    get isAnySketchGenerating(): boolean {
        return this.promptResults.some(r => r.previewImageStatus === 'generating');
    }

    setQuickVideoEngine(engine: 'default' | 'google_flow'): void {
        this.quickVideoEngine = engine === 'google_flow' ? 'google_flow' : 'default';
        try {
            localStorage.setItem(this._quickVideoEngineStorageKey, this.quickVideoEngine);
        } catch (_) {}
        this._cdr.markForCheck();
    }

    private _getFlowProjectMeta(job: FolderPromptResult): { projectKey: string; projectName: string } {
        const cleanPath = String(job?.path || '').replace(/[/\\]+$/, '');
        const folderName = String(job?.name || '').trim() || 'AI.Type Folder';
        const segments = cleanPath.split(/[/\\]+/).filter(Boolean);
        const parentName = segments.length >= 2 ? segments[segments.length - 2].trim() : '';
        const genericRoots = new Set([
            'ai.type',
            'affiliate',
            'data',
            'documents',
            'desktop',
            'downloads',
            'home',
            'users',
            'projects',
            'agent-workspace',
            'local_articles'
        ]);
        const projectName =
            parentName &&
            parentName.toLowerCase() !== folderName.toLowerCase() &&
            !genericRoots.has(parentName.toLowerCase())
                ? `${parentName} - ${folderName}`
                : folderName;
        return {
            projectKey: `ws_folder:${cleanPath || job?.id || folderName}`,
            projectName
        };
    }

    private _enqueueFlowTask<T>(task: () => Promise<T>): Promise<T> {
        const run = this._flowTaskQueue.then(task, task);
        this._flowTaskQueue = run.then(
            () => undefined,
            () => undefined
        );
        return run;
    }

    openFlowProjectForJob(job: FolderPromptResult): void {
        const { projectKey, projectName } = this._getFlowProjectMeta(job);
        const saved = this._googleFlowService.getSavedProjectInfo(projectKey, projectName);
        const url = String(job?.flowProjectUrl || saved?.url || '').trim();
        this._googleFlowService.openProductFlowProject(url || undefined);
    }

    private _isMitomAiReadyForQuickVideo(): boolean {
        if (this._genaiService.isUModelverseEnabled()) {
            return true;
        }
        const url = String(this._genaiService.umodelverseUrl || '').trim();
        return !!url && !GenaiService.isAnthropicDirectUrl(url);
    }

    ngOnInit(): void {
        this._loadSavedPromptPreferences();
        this.loadSavedFacebookPages();
        this.loadWorkspaceRoots(true);
    }

    async loadWorkspaceRoots(selectFirst = false): Promise<void> {
        if (!this._electron?.invoke) {
            this._toastr.warning('Tính năng Quản lý Thư mục yêu cầu chạy trên ứng dụng Desktop.', 'Thư mục làm việc');
            return;
        }
        this.isLoadingRoots = true;
        this._cdr.markForCheck();

        try {
            const res = await this._electron.invoke('workspace:get-roots');
            if (res?.success && Array.isArray(res.roots)) {
                const prevExpandedPaths = new Set<string>();
                this._collectExpandedPaths(this.treeRoots, prevExpandedPaths);

                this.treeRoots = res.roots.map((r: WorkspaceRootInfo) => ({
                    id: r.id,
                    name: r.name,
                    path: r.path,
                    isDirectory: true,
                    isRoot: true,
                    isCustomRoot: r.isCustom,
                    badge: r.badge,
                    description: r.description,
                    exists: r.exists,
                    size: r.directSize || 0,
                    mtimeMs: 0,
                    ext: '',
                    category: 'folder',
                    childCount: (r.folderCount || 0) + (r.fileCount || 0),
                    depth: 0,
                    expanded: false,
                    loaded: false,
                    children: []
                }));

                // Tự động mở rộng thư mục gốc đầu tiên hoặc các nhánh đã mở trước đó
                for (let i = 0; i < this.treeRoots.length; i++) {
                    const root = this.treeRoots[i];
                    if (prevExpandedPaths.has(root.path) || (selectFirst && i === 0 && root.exists)) {
                        await this.toggleNodeExpand(root, true);
                    }
                }

                if (selectFirst && this.treeRoots.length > 0) {
                    await this.selectNode(this.treeRoots[0]);
                } else if (this.selectedNode) {
                    const matched = this._findNodeByPath(this.treeRoots, this.selectedNode.path);
                    if (matched) {
                        await this.selectNode(matched);
                    }
                }
            }
        } catch (err: any) {
            this._toastr.error('Không thể tải danh sách thư mục làm việc: ' + (err?.message || err), 'Lỗi');
        } finally {
            this.isLoadingRoots = false;
            this._cdr.markForCheck();
        }
    }

    private _collectExpandedPaths(nodes: WorkspaceTreeNode[], out: Set<string>): void {
        for (const n of nodes || []) {
            if (n.expanded) out.add(n.path);
            if (n.children?.length) this._collectExpandedPaths(n.children, out);
        }
    }

    private _findNodeByPath(nodes: WorkspaceTreeNode[], targetPath: string): WorkspaceTreeNode | null {
        for (const n of nodes || []) {
            if (n.path === targetPath) return n;
            if (n.children?.length) {
                const found = this._findNodeByPath(n.children, targetPath);
                if (found) return found;
            }
        }
        return null;
    }

    /** Làm phẳng cây thư mục để hiển thị danh sách Tree View có thụt lề mượt mà */
    get flattenedTreeNodes(): WorkspaceTreeNode[] {
        const result: WorkspaceTreeNode[] = [];
        const q = (this.searchQuery || '').trim().toLowerCase();
        const cat = this.activeCategoryFilter;

        const walk = (nodes: WorkspaceTreeNode[]) => {
            for (const node of nodes) {
                const matchesQuery = !q || node.name.toLowerCase().includes(q) || node.path.toLowerCase().includes(q);
                const matchesCat = cat === 'all' || node.isRoot || node.isDirectory || node.category === cat;

                if (node.isRoot || (matchesQuery && matchesCat) || this._hasMatchingDescendant(node, q, cat)) {
                    result.push(node);
                }

                if (node.isDirectory && node.expanded && node.children?.length) {
                    walk(node.children);
                }
            }
        };

        walk(this.treeRoots);
        return result;
    }

    private _hasMatchingDescendant(node: WorkspaceTreeNode, q: string, cat: string): boolean {
        if (!node.children || node.children.length === 0) return false;
        for (const child of node.children) {
            const mQuery = !q || child.name.toLowerCase().includes(q) || child.path.toLowerCase().includes(q);
            const mCat = cat === 'all' || child.category === cat;
            if (mQuery && mCat) return true;
            if (this._hasMatchingDescendant(child, q, cat)) return true;
        }
        return false;
    }

    /** Danh sách phân đoạn Breadcrumb từ thư mục gốc đến mục đang chọn */
    get selectedNodeBreadcrumbs(): WorkspaceBreadcrumbItem[] {
        if (!this.selectedNode) return [];
        const normPath = (p: string) => (p || '').replace(/\\/g, '/').replace(/\/+$/, '');
        const selNorm = normPath(this.selectedNode.path);

        const root = (this.treeRoots || []).find(r => {
            const rNorm = normPath(r.path);
            return selNorm === rNorm || selNorm.startsWith(rNorm + '/');
        });

        if (!root) {
            return [
                {
                    name: this.selectedNode.name,
                    path: this.selectedNode.path,
                    isRoot: !!this.selectedNode.isRoot,
                    isCurrent: true
                }
            ];
        }

        const rootNorm = normPath(root.path);
        const shortRootName = (root.name || '').replace(/\s*\(.*?\)\s*$/, '').trim() || root.name;
        const crumbs: WorkspaceBreadcrumbItem[] = [
            {
                name: shortRootName,
                path: root.path,
                isRoot: true,
                isCurrent: selNorm === rootNorm
            }
        ];

        if (selNorm.length > rootNorm.length) {
            const sep = root.path.includes('\\') ? '\\' : '/';
            const rel = selNorm.slice(rootNorm.length).replace(/^\/+/, '');
            const parts = rel.split('/').filter(Boolean);
            let accPath = root.path.replace(/[/\\]+$/, '');

            for (let i = 0; i < parts.length; i++) {
                accPath = accPath + sep + parts[i];
                crumbs.push({
                    name: parts[i],
                    path: accPath,
                    isRoot: false,
                    isCurrent: i === parts.length - 1
                });
            }
        }

        return crumbs;
    }

    async navigateToBreadcrumb(crumb: WorkspaceBreadcrumbItem, event?: Event): Promise<void> {
        if (event) {
            event.stopPropagation();
        }
        if (!crumb || this.selectedNode?.path === crumb.path) return;

        // Thử tìm nhanh nếu node đã có sẵn trong cây
        const existing = this._findNodeByPath(this.treeRoots, crumb.path);
        if (existing) {
            if (existing.isDirectory) {
                existing.expanded = true;
            }
            await this.selectNode(existing);
            return;
        }

        // Nếu chưa mở nhánh cha, duyệt từ gốc xuống từng cấp
        const crumbs = this.selectedNodeBreadcrumbs;
        if (!crumbs.length) return;
        let current = this._findNodeByPath(this.treeRoots, crumbs[0].path);
        if (!current) return;

        for (let i = 0; i < crumbs.length; i++) {
            const step = crumbs[i];
            if (i > 0) {
                if (!current.loaded) {
                    await this.loadNodeChildren(current);
                }
                current.expanded = true;
                const nextNode = (current.children || []).find(c => c.path === step.path);
                if (!nextNode) break;
                current = nextNode;
            }
            if (step.path === crumb.path) {
                if (current.isDirectory) {
                    current.expanded = true;
                }
                await this.selectNode(current);
                return;
            }
        }
    }

    /** Danh sách mục con hiển thị ở bảng chi tiết bên phải khi đang chọn 1 thư mục (sắp xếp mới nhất lên đầu) */
    get filteredCurrentDirItems(): WorkspaceTreeNode[] {
        const q = (this.searchQuery || '').trim().toLowerCase();
        const cat = this.activeCategoryFilter;
        return (this.currentDirItems || [])
            .filter(item => {
                const matchQ = !q || item.name.toLowerCase().includes(q);
                const matchCat = cat === 'all' || item.category === cat;
                return matchQ && matchCat;
            })
            .slice()
            .sort((a, b) => {
                if (a.isDirectory !== b.isDirectory) {
                    return a.isDirectory ? -1 : 1;
                }
                if ((b.mtimeMs || 0) !== (a.mtimeMs || 0)) {
                    return (b.mtimeMs || 0) - (a.mtimeMs || 0);
                }
                return a.name.localeCompare(b.name, 'vi', { numeric: true, sensitivity: 'base' });
            });
    }

    async toggleNodeExpand(node: WorkspaceTreeNode, forceExpand?: boolean, event?: Event): Promise<void> {
        if (event) {
            event.stopPropagation();
        }
        if (!node.isDirectory) {
            await this.selectNode(node);
            return;
        }

        if (node.isRoot && node.exists === false) {
            await this.ensureRootExists(node);
        }

        const nextState = forceExpand !== undefined ? forceExpand : !node.expanded;
        if (!nextState) {
            node.expanded = false;
            this._cdr.markForCheck();
            return;
        }

        node.expanded = true;
        await this.loadNodeChildren(node);
    }

    async loadNodeChildren(node: WorkspaceTreeNode): Promise<void> {
        if (!this._electron?.invoke || !node.isDirectory) return;
        node.loading = true;
        this._cdr.markForCheck();

        try {
            const res = await this._electron.invoke('workspace:list-dir', { dirPath: node.path });
            if (res?.success && Array.isArray(res.items)) {
                const existingMap = new Map<string, WorkspaceTreeNode>();
                for (const oldChild of node.children || []) {
                    existingMap.set(oldChild.path, oldChild);
                }

                node.children = res.items.map((item: any) => {
                    const prev = existingMap.get(item.path);
                    const hasMainStats =
                        !item.isDirectory ||
                        (typeof item.videoCount === 'number' && typeof item.generatedVideoCount === 'number');
                    return {
                        id: item.path,
                        name: item.name,
                        path: item.path,
                        isDirectory: item.isDirectory,
                        size: item.size || 0,
                        mtimeMs: item.mtimeMs || 0,
                        ext: item.ext || '',
                        category: item.category || (item.isDirectory ? 'folder' : 'other'),
                        childCount: item.childCount || 0,
                        videoCount: hasMainStats ? (item.videoCount || 0) : (prev?.videoCount || 0),
                        generatedVideoCount: hasMainStats ? (item.generatedVideoCount || 0) : (prev?.generatedVideoCount || 0),
                        hasVideo: hasMainStats ? (!!item.hasVideo || (item.videoCount || 0) > 0) : !!prev?.hasVideo,
                        hasGeneratedVideo: hasMainStats ? (!!item.hasGeneratedVideo || (item.generatedVideoCount || 0) > 0) : !!prev?.hasGeneratedVideo,
                        latestVideoName: hasMainStats ? (item.latestVideoName || '') : (prev?.latestVideoName || ''),
                        videoStatsLoaded: hasMainStats ? true : !!prev?.videoStatsLoaded,
                        depth: node.depth + 1,
                        expanded: prev ? prev.expanded : false,
                        loaded: prev ? prev.loaded : false,
                        children: prev ? prev.children : [],
                        parentPath: node.path
                    } as WorkspaceTreeNode;
                });
                node.childCount = node.children.length;
                const directVideos = node.children.filter(c => !c.isDirectory && c.category === 'video');
                const directGenVideos = directVideos.filter(c => /^video_/i.test(c.name || ''));
                node.videoCount = directVideos.length;
                node.generatedVideoCount = directGenVideos.length;
                node.hasVideo = directVideos.length > 0;
                node.hasGeneratedVideo = directGenVideos.length > 0;
                const latestVid = (directGenVideos[0] || directVideos[0]);
                node.latestVideoName = latestVid ? latestVid.name : '';
                node.videoStatsLoaded = true;
                node.loaded = true;
                node.exists = true;

                // Fallback quét nhanh trạng thái video của các thư mục con khi tiến trình Electron chưa nạp bản workspace-folders.js mới
                if (this.selectedNode?.path === node.path) {
                    void this._hydrateChildDirectoryVideoStats(node);
                }
            }
        } catch (err: any) {
            this._toastr.error('Lỗi đọc thư mục: ' + (err?.message || err), 'Thư mục làm việc');
        } finally {
            node.loading = false;
            this._cdr.markForCheck();
        }
    }

    private _applyVideoStatsFromEntries(target: WorkspaceTreeNode, entries: any[]): void {
        const directVideos = (entries || []).filter(
            (e: any) => !e.isDirectory && (e.category === 'video' || /\.(mp4|webm|mov|mkv|avi|m4v)$/i.test(e.name || ''))
        );
        const directGenVideos = directVideos.filter((e: any) => /^video_/i.test(e.name || ''));
        directGenVideos.sort((a: any, b: any) => (b.mtimeMs || 0) - (a.mtimeMs || 0));
        directVideos.sort((a: any, b: any) => (b.mtimeMs || 0) - (a.mtimeMs || 0));

        target.videoCount = directVideos.length;
        target.generatedVideoCount = directGenVideos.length;
        target.hasVideo = directVideos.length > 0;
        target.hasGeneratedVideo = directGenVideos.length > 0;
        const latest = directGenVideos[0] || directVideos[0];
        target.latestVideoName = latest ? latest.name : '';
        target.videoStatsLoaded = true;
    }

    private async _hydrateChildDirectoryVideoStats(parentNode: WorkspaceTreeNode, forceRefresh = false): Promise<void> {
        if (!this._electron?.invoke || !parentNode?.children?.length) return;
        const targets = parentNode.children.filter(
            c => c.isDirectory && !c.isRoot && (forceRefresh || !c.videoStatsLoaded)
        );
        if (targets.length === 0) return;

        const batchSize = 6;
        let updated = false;
        for (let i = 0; i < targets.length; i += batchSize) {
            const batch = targets.slice(i, i + batchSize);
            await Promise.all(
                batch.map(async (child) => {
                    try {
                        const res = await this._electron.invoke('workspace:list-dir', { dirPath: child.path });
                        if (res?.success && Array.isArray(res.items)) {
                            this._applyVideoStatsFromEntries(child, res.items);
                            updated = true;
                        }
                    } catch (_) {}
                })
            );
            if (updated) {
                this._cdr.markForCheck();
            }
        }
    }

    async selectNode(node: WorkspaceTreeNode, event?: Event): Promise<void> {
        if (event) {
            event.stopPropagation();
        }
        const isSameFile = !node.isDirectory && this.selectedNode?.path === node.path && !!this.previewData;
        const isDirChanged = this.selectedNode?.path !== node.path;
        this.selectedNode = node;
        this.cancelInlineAction();
        if (isDirChanged || !node.isDirectory) {
            this.clearTableSelection(false);
        }

        if (node.isDirectory) {
            this.previewData = null;
            this.safeMediaUrl = '';
            this._cachedRawMediaUrl = '';
            if (!node.loaded) {
                await this.loadNodeChildren(node);
            }
            this.currentDirItems = node.children || [];
            this._cdr.markForCheck();
            void this._hydrateChildDirectoryVideoStats(node);
        } else if (!isSameFile) {
            await this.loadFilePreview(node);
        }
    }

    async onNodeRowClick(node: WorkspaceTreeNode, event?: Event): Promise<void> {
        if (event) {
            event.stopPropagation();
        }
        if (node.isDirectory) {
            if (this.selectedNode?.path === node.path) {
                await this.toggleNodeExpand(node);
            } else {
                await this.toggleNodeExpand(node, true);
                await this.selectNode(node);
            }
        } else {
            await this.selectNode(node);
        }
    }

    async openChildFromTable(item: WorkspaceTreeNode): Promise<void> {
        this.clearTableSelection(false);
        if (item.isDirectory && this.selectedNode) {
            this.selectedNode.expanded = true;
            await this.toggleNodeExpand(item, true);
            await this.selectNode(item);
        } else {
            await this.selectNode(item);
        }
    }

    // ── Multi-select bằng chuột (Marquee drag-select, Ctrl/Shift+Click, Checkbox, Phím tắt) ──

    get selectedTableItems(): WorkspaceTreeNode[] {
        if (this.selectedTablePaths.size === 0) return [];
        return this.filteredCurrentDirItems.filter(item => this.selectedTablePaths.has(item.path));
    }

    get selectedTableTotalSize(): number {
        return this.selectedTableItems.reduce((sum, item) => sum + (item.isDirectory ? 0 : (item.size || 0)), 0);
    }

    get isAllTableItemsSelected(): boolean {
        const items = this.filteredCurrentDirItems;
        return items.length > 0 && items.every(item => this.selectedTablePaths.has(item.path));
    }

    get isSomeTableItemsSelected(): boolean {
        const items = this.filteredCurrentDirItems;
        if (items.length === 0) return false;
        const count = items.filter(item => this.selectedTablePaths.has(item.path)).length;
        return count > 0 && count < items.length;
    }

    isTableItemSelected(item: WorkspaceTreeNode): boolean {
        return !!item && this.selectedTablePaths.has(item.path);
    }

    clearTableSelection(triggerDetect = true): void {
        if (this.selectedTablePaths.size === 0 && this._lastSelectionAnchorIndex === -1) return;
        this.selectedTablePaths = new Set<string>();
        this._lastSelectionAnchorIndex = -1;
        if (triggerDetect) {
            this._cdr.markForCheck();
        }
    }

    selectAllTableItems(): void {
        const next = new Set<string>();
        for (const item of this.filteredCurrentDirItems) {
            next.add(item.path);
        }
        this.selectedTablePaths = next;
        this._lastSelectionAnchorIndex = this.filteredCurrentDirItems.length > 0 ? 0 : -1;
        this._cdr.markForCheck();
    }

    toggleSelectAllTableItems(): void {
        if (this.isAllTableItemsSelected) {
            this.clearTableSelection();
        } else {
            this.selectAllTableItems();
        }
    }

    onRowCheckboxClick(item: WorkspaceTreeNode, index: number, event: MouseEvent): void {
        event.stopPropagation();
        const items = this.filteredCurrentDirItems;
        if (event.shiftKey && this._lastSelectionAnchorIndex >= 0 && this._lastSelectionAnchorIndex < items.length) {
            const next = new Set<string>(this.selectedTablePaths);
            const start = Math.min(this._lastSelectionAnchorIndex, index);
            const end = Math.max(this._lastSelectionAnchorIndex, index);
            for (let i = start; i <= end; i++) {
                next.add(items[i].path);
            }
            this.selectedTablePaths = next;
        } else {
            const next = new Set<string>(this.selectedTablePaths);
            if (next.has(item.path)) {
                next.delete(item.path);
            } else {
                next.add(item.path);
            }
            this.selectedTablePaths = next;
            this._lastSelectionAnchorIndex = index;
        }
        const target = event.target as HTMLInputElement | null;
        if (target && target.tagName === 'INPUT' && target.type === 'checkbox') {
            target.checked = this.selectedTablePaths.has(item.path);
        }
        this._cdr.markForCheck();
    }

    async onTableRowClick(item: WorkspaceTreeNode, index: number, event: MouseEvent): Promise<void> {
        if (this._suppressNextClick) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }

        const items = this.filteredCurrentDirItems;

        if (event.shiftKey) {
            event.preventDefault();
            const anchor = this._lastSelectionAnchorIndex >= 0 && this._lastSelectionAnchorIndex < items.length
                ? this._lastSelectionAnchorIndex
                : 0;
            const next = (event.ctrlKey || event.metaKey)
                ? new Set<string>(this.selectedTablePaths)
                : new Set<string>();
            const start = Math.min(anchor, index);
            const end = Math.max(anchor, index);
            for (let i = start; i <= end; i++) {
                next.add(items[i].path);
            }
            this.selectedTablePaths = next;
            if (this._lastSelectionAnchorIndex < 0) {
                this._lastSelectionAnchorIndex = anchor;
            }
            this._cdr.markForCheck();
            return;
        }

        if (event.ctrlKey || event.metaKey) {
            event.preventDefault();
            const next = new Set<string>(this.selectedTablePaths);
            if (next.has(item.path)) {
                next.delete(item.path);
            } else {
                next.add(item.path);
            }
            this.selectedTablePaths = next;
            this._lastSelectionAnchorIndex = index;
            this._cdr.markForCheck();
            return;
        }

        // Nếu đang có danh sách chọn nhiều: bấm đơn vào 1 dòng sẽ chọn riêng dòng đó (nhấp đúp để mở)
        if (this.selectedTablePaths.size > 0) {
            this.selectedTablePaths = new Set<string>([item.path]);
            this._lastSelectionAnchorIndex = index;
            this._cdr.markForCheck();
            return;
        }

        await this.openChildFromTable(item);
    }

    onTableWrapMouseDown(event: MouseEvent): void {
        if (event.button !== 0 || !this.selectedNode?.isDirectory) return;
        const target = event.target as HTMLElement | null;
        if (!target) return;
        if (target.closest('button, input, a, mat-checkbox, .ws-table__actions, .ws-table__check-cell, thead')) {
            return;
        }

        const container = this.tableWrapRef?.nativeElement;
        if (!container) return;

        const rect = container.getBoundingClientRect();
        this._isPointerDown = true;
        this._marqueeMoved = false;
        this._marqueeStartClientX = event.clientX;
        this._marqueeStartClientY = event.clientY;
        this._marqueeStartContentX = event.clientX - rect.left + container.scrollLeft;
        this._marqueeStartContentY = event.clientY - rect.top + container.scrollTop;
        this._marqueeInitialSelection = (event.ctrlKey || event.metaKey || event.shiftKey)
            ? new Set<string>(this.selectedTablePaths)
            : new Set<string>();
    }

    @HostListener('window:mousemove', ['$event'])
    onWindowMouseMove(event: MouseEvent): void {
        if (!this._isPointerDown) return;
        const container = this.tableWrapRef?.nativeElement;
        if (!container) {
            this._isPointerDown = false;
            return;
        }

        const dx = event.clientX - this._marqueeStartClientX;
        const dy = event.clientY - this._marqueeStartClientY;
        if (!this._marqueeMoved && Math.hypot(dx, dy) < 5) {
            return;
        }

        if (!this._marqueeMoved) {
            this._marqueeMoved = true;
            this.isMarqueeActive = true;
        }

        const rect = container.getBoundingClientRect();

        // Cuộn tự động nhẹ khi kéo chuột sát mép trên/dưới bảng
        const edgeThreshold = 32;
        if (event.clientY < rect.top + edgeThreshold) {
            container.scrollTop = Math.max(0, container.scrollTop - 16);
        } else if (event.clientY > rect.bottom - edgeThreshold) {
            container.scrollTop += 16;
        }

        const clampedClientX = Math.max(rect.left, Math.min(rect.right, event.clientX));
        const clampedClientY = Math.max(rect.top, Math.min(rect.bottom, event.clientY));
        const curContentX = clampedClientX - rect.left + container.scrollLeft;
        const curContentY = clampedClientY - rect.top + container.scrollTop;

        const left = Math.min(this._marqueeStartContentX, curContentX);
        const top = Math.min(this._marqueeStartContentY, curContentY);
        const width = Math.abs(curContentX - this._marqueeStartContentX);
        const height = Math.abs(curContentY - this._marqueeStartContentY);
        this.marqueeRect = { left, top, width, height };

        const mLeft = rect.left + left - container.scrollLeft;
        const mTop = rect.top + top - container.scrollTop;
        const mRight = mLeft + width;
        const mBottom = mTop + height;

        const nextSelected = new Set<string>(this._marqueeInitialSelection);
        const rows = container.querySelectorAll('tbody tr[data-item-path]');
        let lastMatchedIdx = -1;
        rows.forEach((rowEl, idx) => {
            const r = rowEl.getBoundingClientRect();
            const intersects = r.right >= mLeft && r.left <= mRight && r.bottom >= mTop && r.top <= mBottom;
            if (intersects) {
                const itemPath = rowEl.getAttribute('data-item-path');
                if (itemPath) {
                    nextSelected.add(itemPath);
                    lastMatchedIdx = idx;
                }
            }
        });

        this.selectedTablePaths = nextSelected;
        if (lastMatchedIdx >= 0) {
            this._lastSelectionAnchorIndex = lastMatchedIdx;
        }
        this._cdr.markForCheck();
    }

    @HostListener('window:mouseup', ['$event'])
    onWindowMouseUp(event: MouseEvent): void {
        if (!this._isPointerDown) return;
        this._isPointerDown = false;

        if (this._marqueeMoved) {
            this._marqueeMoved = false;
            this.isMarqueeActive = false;
            this.marqueeRect = null;
            this._suppressNextClick = true;
            setTimeout(() => {
                this._suppressNextClick = false;
            }, 0);
            this._cdr.markForCheck();
            return;
        }

        // Bấm vào vùng trống bên ngoài các dòng bảng -> bỏ chọn
        const target = event.target as HTMLElement | null;
        if (
            target &&
            this.tableWrapRef?.nativeElement?.contains(target) &&
            !target.closest('tbody tr') &&
            !(event.ctrlKey || event.metaKey || event.shiftKey) &&
            this.selectedTablePaths.size > 0
        ) {
            this.clearTableSelection();
        }
    }

    @HostListener('window:keydown', ['$event'])
    onWindowKeyDown(event: KeyboardEvent): void {
        if (!this.selectedNode?.isDirectory || this.inlineActionMode !== 'none') return;
        const active = document.activeElement as HTMLElement | null;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {
            return;
        }

        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
            if (this.filteredCurrentDirItems.length > 0) {
                event.preventDefault();
                this.selectAllTableItems();
            }
            return;
        }

        if (event.key === 'Escape' && this.selectedTablePaths.size > 0) {
            event.preventDefault();
            this.clearTableSelection();
            return;
        }

        if (
            (event.key === 'Delete' || (event.key === 'Backspace' && event.metaKey)) &&
            this.selectedTablePaths.size > 0 &&
            !this.isBulkDeleting
        ) {
            event.preventDefault();
            this.deleteSelectedTableItems();
        }
    }

    async copySelectedPaths(): Promise<void> {
        const items = this.selectedTableItems;
        if (items.length === 0) return;
        try {
            await navigator.clipboard.writeText(items.map(i => i.path).join('\n'));
            this._toastr.info(`Đã sao chép ${items.length} đường dẫn vào bộ nhớ tạm.`);
        } catch (_) {}
    }

    deleteSelectedTableItems(): void {
        const items = this.selectedTableItems.filter(i => !i.isRoot);
        if (items.length === 0 || !this._electron?.invoke || this.isBulkDeleting) return;

        const confirmRef = this._confirmationService.open({
            title: `Xóa ${items.length} mục đã chọn`,
            message: `Bạn có chắc chắn muốn chuyển ${items.length} mục đã chọn vào thùng rác không?`,
            icon: { name: 'delete_outline', color: 'warn' },
            actions: {
                confirm: { label: `Xóa (${items.length})` },
                cancel: { label: 'Hủy' }
            },
            dismissible: true
        });

        confirmRef.afterClosed().subscribe(async (result) => {
            if (result !== 'confirmed') return;
            this.isBulkDeleting = true;
            this._cdr.markForCheck();

            let deletedCount = 0;
            let failedCount = 0;
            try {
                for (const item of items) {
                    try {
                        const res = await this._electron.invoke('workspace:delete-item', { itemPath: item.path });
                        if (res?.success) {
                            deletedCount++;
                        } else {
                            failedCount++;
                        }
                    } catch {
                        failedCount++;
                    }
                }

                this.clearTableSelection(false);
                if (this.selectedNode?.isDirectory) {
                    await this.loadNodeChildren(this.selectedNode);
                    this.currentDirItems = this.selectedNode.children || [];
                } else {
                    await this.loadWorkspaceRoots(false);
                }

                if (deletedCount > 0 && failedCount === 0) {
                    this._toastr.success(`Đã xóa ${deletedCount} mục vào thùng rác.`);
                } else if (deletedCount > 0) {
                    this._toastr.warning(`Đã xóa ${deletedCount} mục, ${failedCount} mục không thể xóa.`);
                } else {
                    this._toastr.error('Không thể xóa các mục đã chọn.');
                }
            } finally {
                this.isBulkDeleting = false;
                this._cdr.markForCheck();
            }
        });
    }

    // ── AI Agent tạo prompt gợi ý video theo nội dung từng thư mục ──

    onPromptDurationRangeChange(): void {
        let minVal = Math.round(Number(this.promptDurationMin) || this.promptDurationSliderMin);
        let maxVal = Math.round(Number(this.promptDurationMax) || this.promptDurationSliderMax);
        minVal = Math.max(this.promptDurationSliderMin, Math.min(this.promptDurationSliderMax, minVal));
        maxVal = Math.max(this.promptDurationSliderMin, Math.min(this.promptDurationSliderMax, maxVal));
        if (minVal > maxVal) {
            const tmp = minVal;
            minVal = maxVal;
            maxVal = tmp;
        }
        this.promptDurationMin = minVal;
        this.promptDurationMax = maxVal;
        this._cdr.markForCheck();
    }

    get completedPromptCount(): number {
        return this.promptResults.filter(r => r.status === 'done' && !!r.prompt?.trim()).length;
    }

    get completedQuickVideoCount(): number {
        return this.promptResults.filter(r => r.videoStatus === 'done').length;
    }

    get pendingQuickVideoCount(): number {
        return this.promptResults.filter(
            r => r.status === 'done' && !!r.prompt?.trim() && r.videoStatus !== 'done'
        ).length;
    }

    get activeVideoModelLabel(): string {
        return this._genaiService.umodelverseVideoModel || 'doubao-seedance-2-5-260628-global';
    }

    stopPromptGeneration(): void {
        this._promptGenAborted = true;
        this.isGeneratingPrompts = false;
        this._cdr.markForCheck();
    }

    stopQuickVideoGeneration(): void {
        this._videoGenAborted = true;
        this.isGeneratingQuickVideos = false;
        for (const job of this.promptResults) {
            if (job.videoStatus === 'pending') {
                job.videoStatus = 'idle';
                job.videoStatusText = '';
            }
        }
        this._cdr.markForCheck();
    }

    closePromptDialog(): void {
        this._promptGenAborted = true;
        this._videoGenAborted = true;
        if (this._promptDialogRef) {
            this._promptDialogRef.close();
            this._promptDialogRef = null;
        }
    }

    get hasSavedPromptInstruction(): boolean {
        return !!this._getSavedPromptCustomInstruction();
    }

    get promptCustomizeButtonTooltip(): string {
        const saved = this._getSavedPromptCustomInstruction();
        if (saved) {
            const preview = saved.length > 90 ? `${saved.slice(0, 90)}...` : saved;
            return `Chỉnh sửa yêu cầu tạo prompt đang lưu: "${preview}"`;
        }
        return 'Cài đặt yêu cầu / ý tưởng để AI sinh prompt đúng ý bạn';
    }

    private _getSavedPromptCustomInstruction(): string {
        try {
            const raw = localStorage.getItem(this._promptInstructionStorageKey);
            if (raw && raw.trim()) return raw.trim();
        } catch (_) {}
        return '';
    }

    private _loadSavedPromptPreferences(): void {
        try {
            const savedInstruction = localStorage.getItem(this._promptInstructionStorageKey);
            this.promptCustomInstruction = savedInstruction ? savedInstruction.trim() : '';
            const savedAutoSketch = localStorage.getItem(this._promptAutoSketchStorageKey);
            if (savedAutoSketch === 'false') {
                this.promptAutoGenerateSketch = false;
            } else if (savedAutoSketch === 'true') {
                this.promptAutoGenerateSketch = true;
            }
            if (this.isElectronEnv) {
                this.quickVideoEngine = 'google_flow';
                const savedEngine = localStorage.getItem(this._quickVideoEngineStorageKey);
                if (savedEngine === 'google_flow' || savedEngine === 'default') {
                    this.quickVideoEngine = savedEngine;
                }
            } else {
                this.quickVideoEngine = 'default';
            }
        } catch (_) {}
    }

    private _savePromptPreferences(instruction: string, autoSketch: boolean): void {
        const clean = (instruction || '').trim();
        this.promptCustomInstruction = clean;
        this.promptAutoGenerateSketch = autoSketch;
        try {
            if (clean) {
                localStorage.setItem(this._promptInstructionStorageKey, clean);
            } else {
                localStorage.removeItem(this._promptInstructionStorageKey);
            }
            localStorage.setItem(this._promptAutoSketchStorageKey, String(autoSketch));
        } catch (_) {}
    }

    openPromptCustomizeSettings(): void {
        if (this.isGeneratingPrompts || this.isCheckingExistingPrompts || !this.promptCustomizeDialog) return;
        this._loadSavedPromptPreferences();
        this._pendingPromptJobs = [];
        this.promptPendingMissingNames = [];
        this.promptPendingTotalCount = 0;
        this.promptCustomizeEditOnly = true;
        this.promptCustomizeMode = 'ai';
        this.promptManualContent = '';
        this._cdr.markForCheck();

        this._promptCustomizeDialogRef = this._dialog.open(this.promptCustomizeDialog, {
            width: '680px',
            maxWidth: '94vw',
            maxHeight: '88vh',
            disableClose: false,
            panelClass: 'custom-dialog-bulk'
        });
        this._promptCustomizeDialogRef.afterClosed().subscribe(() => {
            this._promptCustomizeDialogRef = null;
            this.promptCustomizeEditOnly = false;
            this._pendingPromptJobs = [];
            this._cdr.markForCheck();
        });
    }

    closePromptCustomizeDialog(): void {
        this._pendingPromptJobs = [];
        this.promptPendingMissingNames = [];
        this.promptPendingTotalCount = 0;
        this.promptCustomizeEditOnly = false;
        if (this._promptCustomizeDialogRef) {
            this._promptCustomizeDialogRef.close();
            this._promptCustomizeDialogRef = null;
        }
    }

    appendPromptCustomPreset(presetText: string): void {
        const cleanPreset = (presetText || '').trim();
        if (!cleanPreset) return;
        const current = (this.promptCustomInstruction || '').trim();
        if (!current) {
            this.promptCustomInstruction = cleanPreset;
        } else if (!current.includes(cleanPreset)) {
            this.promptCustomInstruction = `${current}\n${cleanPreset}`;
        }
        this._cdr.markForCheck();
    }

    clearPromptCustomInstruction(): void {
        this.promptCustomInstruction = '';
        this._cdr.markForCheck();
    }

    async confirmPromptCustomizeAndRun(): Promise<void> {
        this.onPromptDurationRangeChange();
        const instruction = this.promptCustomInstruction.trim();
        const autoSketch = this.promptAutoGenerateSketch;

        // Chế độ bấm nút Sửa cài đặt ở cạnh nút Tạo prompt -> chỉ lưu xuống local
        if (this.promptCustomizeEditOnly) {
            this._savePromptPreferences(instruction, autoSketch);
            this.closePromptCustomizeDialog();
            if (instruction) {
                this._toastr.success('Đã lưu yêu cầu tạo prompt mặc định. Lần sau bấm "Tạo prompt" sẽ tự động áp dụng.');
            } else {
                this._toastr.info('Đã xóa yêu cầu mặc định. Lần sau khi tạo prompt mới hệ thống sẽ hỏi lại.');
            }
            this._cdr.markForCheck();
            return;
        }

        const jobs = [...this._pendingPromptJobs];
        if (jobs.length === 0) {
            this.closePromptCustomizeDialog();
            return;
        }

        if (this.promptCustomizeMode === 'manual' && !this.promptManualContent.trim()) {
            this._toastr.warning('Vui lòng nhập nội dung prompt tùy chỉnh trước khi lưu.');
            return;
        }

        const manualText = this.promptCustomizeMode === 'manual' ? this.promptManualContent.trim() : '';
        const skipAutoSketch = !autoSketch;

        this._savePromptPreferences(instruction, autoSketch);

        for (const job of jobs) {
            job.customInstruction = instruction || undefined;
            job.manualPrompt = manualText || undefined;
            job.skipAutoSketch = skipAutoSketch;
        }

        this._pendingPromptJobs = [];
        this.promptPendingMissingNames = [];
        this.promptPendingTotalCount = 0;
        this.promptCustomizeEditOnly = false;
        if (this._promptCustomizeDialogRef) {
            this._promptCustomizeDialogRef.close();
            this._promptCustomizeDialogRef = null;
        }

        await this._executeFolderPromptJobs(jobs);
    }

    private async _jobHasExistingPromptContent(job: FolderPromptResult): Promise<boolean> {
        try {
            let files: Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }> = [];
            if (job.isDirectory) {
                files = await this._collectFilesInDirectory(job.path);
            } else {
                files = job.sourceItems.map(item => ({
                    name: item.name,
                    relPath: item.name,
                    path: item.path,
                    ext: (item.ext || '').toLowerCase(),
                    category: item.category || 'other',
                    size: item.size || 0,
                    mtimeMs: item.mtimeMs || 0
                }));
            }
            const existingPromptFile = this._findExistingPromptFile(files);
            if (!existingPromptFile) return false;
            const prevRes = await this._electron.invoke('workspace:preview-item', { itemPath: existingPromptFile.path });
            const text = prevRes?.success && prevRes.type === 'text' ? String(prevRes.content || '').trim() : '';
            return text.length > 0;
        } catch {
            return false;
        }
    }

    async generatePromptsForSelectedItems(): Promise<void> {
        const selected = this.selectedTableItems;
        if (selected.length === 0 || this.isGeneratingPrompts || this.isCheckingExistingPrompts) return;
        if (!this._electron?.invoke) {
            this._toastr.warning('Tính năng đọc tệp thư mục yêu cầu chạy trên ứng dụng Desktop.');
            return;
        }

        this.onPromptDurationRangeChange();

        // Tách từng thư mục đã chọn thành 1 tác vụ riêng; các tệp lẻ (nếu có chọn) gom chung thành 1 nhóm
        const jobs: FolderPromptResult[] = [];
        const selectedDirs = selected.filter(i => i.isDirectory);
        const selectedFiles = selected.filter(i => !i.isDirectory);

        for (const dir of selectedDirs) {
            jobs.push({
                id: `prompt-${uuid.v4()}`,
                name: dir.name,
                path: dir.path,
                isDirectory: true,
                sourceItems: [dir],
                status: 'pending',
                statusText: 'Đang chờ quét thư mục...',
                fileStatsText: '',
                totalFilesScanned: 0,
                summary: '',
                prompt: ''
            });
        }

        if (selectedFiles.length > 0) {
            const parentDir = this.selectedNode;
            jobs.push({
                id: `prompt-${uuid.v4()}`,
                name: selectedFiles.length === 1
                    ? selectedFiles[0].name
                    : `${parentDir?.name || 'Tệp đã chọn'} (${selectedFiles.length} tệp)`,
                path: parentDir?.path || selectedFiles[0].parentPath || '',
                isDirectory: false,
                sourceItems: selectedFiles,
                status: 'pending',
                statusText: 'Đang chờ đọc tệp...',
                fileStatsText: '',
                totalFilesScanned: 0,
                summary: '',
                prompt: ''
            });
        }

        if (jobs.length === 0) return;

        // Kiểm tra nhanh xem có mục nào chưa có tệp prompt_video.txt không
        this.isCheckingExistingPrompts = true;
        this._cdr.markForCheck();
        let missingJobs: FolderPromptResult[] = [];
        try {
            const checks = await Promise.all(
                jobs.map(async (job) => ({
                    job,
                    hasPrompt: await this._jobHasExistingPromptContent(job)
                }))
            );
            missingJobs = checks.filter(c => !c.hasPrompt).map(c => c.job);
        } finally {
            this.isCheckingExistingPrompts = false;
            this._cdr.markForCheck();
        }

        // Đọc yêu cầu đã lưu dưới local; nếu đã có yêu cầu thì tự động áp dụng mà không cần bật lại dialog
        this._loadSavedPromptPreferences();
        const savedInstruction = this._getSavedPromptCustomInstruction();
        const skipAutoSketch = !this.promptAutoGenerateSketch;

        for (const job of jobs) {
            job.customInstruction = savedInstruction || undefined;
            job.skipAutoSketch = skipAutoSketch;
        }

        // Chỉ mở dialog tùy chỉnh lần đầu khi có mục chưa có prompt_video.txt VÀ chưa có yêu cầu nào được lưu dưới local
        if (missingJobs.length > 0 && !savedInstruction && this.promptCustomizeDialog) {
            this._pendingPromptJobs = jobs;
            this.promptPendingMissingNames = missingJobs.map(j => j.name);
            this.promptPendingTotalCount = jobs.length;
            this.promptCustomizeEditOnly = false;
            this.promptCustomizeMode = 'ai';
            this.promptManualContent = '';
            this._cdr.markForCheck();

            this._promptCustomizeDialogRef = this._dialog.open(this.promptCustomizeDialog, {
                width: '680px',
                maxWidth: '94vw',
                maxHeight: '88vh',
                disableClose: false,
                panelClass: 'custom-dialog-bulk'
            });
            this._promptCustomizeDialogRef.afterClosed().subscribe(() => {
                this._promptCustomizeDialogRef = null;
                this._pendingPromptJobs = [];
                this._cdr.markForCheck();
            });
            return;
        }

        await this._executeFolderPromptJobs(jobs);
    }

    private async _executeFolderPromptJobs(jobs: FolderPromptResult[]): Promise<void> {
        if (!jobs || jobs.length === 0) return;

        this.promptResults = jobs;
        this.isGeneratingPrompts = true;
        this._promptGenAborted = false;
        this._cdr.markForCheck();

        if (this.promptGeneratorDialog) {
            this._promptDialogRef = this._dialog.open(this.promptGeneratorDialog, {
                width: '900px',
                maxWidth: '94vw',
                maxHeight: '88vh',
                disableClose: false,
                panelClass: 'custom-dialog-bulk'
            });
            this._promptDialogRef.afterClosed().subscribe(() => {
                this._promptGenAborted = true;
                this._videoGenAborted = true;
                this._promptDialogRef = null;
            });
        }

        try {
            const maxPromptWorkers = Math.min(4, this.promptResults.length);
            let cursor = 0;
            const runWorker = async (): Promise<void> => {
                while (cursor < this.promptResults.length) {
                    if (this._promptGenAborted) return;
                    const job = this.promptResults[cursor++];
                    if (!job) continue;
                    await this._runSingleFolderPromptJob(job, false);
                }
            };
            await Promise.all(Array.from({ length: maxPromptWorkers }, () => runWorker()));
        } finally {
            this.isGeneratingPrompts = false;
            this._cdr.markForCheck();
        }
    }

    async regenerateSingleFolderPrompt(job: FolderPromptResult): Promise<void> {
        if (!job || this.isGeneratingPrompts) return;
        const savedInstruction = this._getSavedPromptCustomInstruction();
        if (savedInstruction) {
            job.customInstruction = savedInstruction;
        }
        this.isGeneratingPrompts = true;
        this._promptGenAborted = false;
        this._cdr.markForCheck();
        try {
            await this._runSingleFolderPromptJob(job, true);
        } finally {
            this.isGeneratingPrompts = false;
            this._cdr.markForCheck();
        }
    }

    private _buildLocalMediaSafeUrl(filePath: string): SafeUrl {
        const normalized = (filePath || '').replace(/\\/g, '/');
        const mediaUrl = normalized.startsWith('/') ? `media://${normalized}` : `media:///${normalized}`;
        return this._sanitizer.bypassSecurityTrustUrl(mediaUrl);
    }

    private async _collectFilesInDirectory(
        dirPath: string,
        relativePrefix = '',
        depth = 0,
        maxDepth = 3,
        maxFiles = 80
    ): Promise<Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }>> {
        if (depth > maxDepth || !this._electron?.invoke) return [];
        const collected: Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }> = [];
        try {
            const res = await this._electron.invoke('workspace:list-dir', { dirPath });
            if (!res?.success || !Array.isArray(res.items)) return [];

            for (const entry of res.items) {
                if (collected.length >= maxFiles) break;
                const name = entry?.name || '';
                if (!name || name.startsWith('.') || name === 'Thumbs.db' || name === 'desktop.ini') continue;
                const relPath = relativePrefix ? `${relativePrefix}/${name}` : name;

                if (entry.isDirectory) {
                    const nested = await this._collectFilesInDirectory(
                        entry.path,
                        relPath,
                        depth + 1,
                        maxDepth,
                        maxFiles - collected.length
                    );
                    collected.push(...nested);
                } else {
                    collected.push({
                        name,
                        relPath,
                        path: entry.path,
                        ext: (entry.ext || '').toLowerCase(),
                        category: entry.category || 'other',
                        size: entry.size || 0,
                        mtimeMs: entry.mtimeMs || 0
                    });
                }
            }
        } catch (err) {
            console.warn('[FolderPrompt] Lỗi duyệt thư mục:', dirPath, err);
        }
        return collected;
    }

    private _findExistingPromptFile(
        files: Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }>
    ): { name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number } | null {
        const textFiles = files.filter(f => f.ext === '.txt' || f.ext === '.md');
        if (textFiles.length === 0) return null;

        const directDefault = textFiles.find(f => !f.relPath.includes('/') && f.name.toLowerCase() === 'prompt_video.txt');
        if (directDefault) return directDefault;

        const nestedDefault = textFiles.find(f => f.name.toLowerCase() === 'prompt_video.txt');
        if (nestedDefault) return nestedDefault;

        const directNamedPrompt = textFiles
            .filter(f => !f.relPath.includes('/') && /prompt|promtp/i.test(f.name))
            .sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0));
        if (directNamedPrompt.length > 0) return directNamedPrompt[0];

        return null;
    }

    private _isGeneratedResultVideoFile(
        file: { name: string; relPath: string },
        jobName?: string
    ): boolean {
        if (!file || file.relPath.includes('/')) return false;
        const name = (file.name || '').trim();
        // Chỉ nhận đúng tệp video kết quả do Tạo video nhanh sinh ra: video_<slug>_<13-chữ-số-timestamp>.mp4
        if (!/^video_[a-z0-9_]+_\d{13}\.mp4$/i.test(name)) return false;
        if (jobName) {
            const expectedPrefix = `video_${this._slugifyFilePart(jobName)}_`.toLowerCase();
            if (!name.toLowerCase().startsWith(expectedPrefix)) return false;
        }
        return true;
    }

    private _findExistingResultVideo(
        files: Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }>,
        jobName?: string,
        minMtimeMs?: number
    ): { name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number } | null {
        const vidFiles = files.filter(f => f.category === 'video');
        if (vidFiles.length === 0) return null;

        // Tuyệt đối không lấy video nguồn/tư liệu có sẵn trong thư mục làm video kết quả;
        // chỉ hiển thị khi thực sự có video kết quả được sinh ra từ prompt của thư mục này.
        const directGenerated = vidFiles
            .filter(f => {
                if (!this._isGeneratedResultVideoFile(f, jobName)) return false;
                if (typeof minMtimeMs === 'number' && minMtimeMs > 0) {
                    return (f.mtimeMs || 0) + 2000 >= minMtimeMs;
                }
                return true;
            })
            .sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0));

        return directGenerated[0] || null;
    }

    private _isGeneratedSketchFile(file: { name: string }): boolean {
        return /^anh_phac_hoa\.(png|jpe?g|webp|bmp|gif)$/i.test((file?.name || '').trim());
    }

    private _normalizeRoleStem(fileName: string): string {
        return (fileName || '')
            .replace(/\.[^.]+$/, '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .replace(/Đ/g, 'D')
            .trim()
            .toLowerCase();
    }

    private _isBackdropAssetFile(file: { name: string }): boolean {
        const stem = this._normalizeRoleStem(file?.name || '');
        return /^boi[_ -]?canh(?:[_ -].+)?$/.test(stem);
    }

    private _isModelAssetFile(file: { name: string }): boolean {
        const stem = this._normalizeRoleStem(file?.name || '');
        return /^nguoi[_ -]?mau(?:[_ -].+)?$/.test(stem);
    }

    private _isProductAssetFile(file: { name: string }): boolean {
        const stem = this._normalizeRoleStem(file?.name || '');
        return /^san[_ -]?pham(?:[_ -].+)?$/.test(stem);
    }

    private _pickRoleFiles(
        files: Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }>,
        role: 'boi_canh' | 'nguoi_mau' | 'san_pham',
        kind: 'image' | 'text'
    ): Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }> {
        const exactStem = role;
        const matched = files.filter(f => {
            const isRole = role === 'boi_canh'
                ? this._isBackdropAssetFile(f)
                : (role === 'nguoi_mau' ? this._isModelAssetFile(f) : this._isProductAssetFile(f));
            if (!isRole) return false;
            if (kind === 'image') return f.category === 'image';
            return ['.txt', '.md'].includes((f.ext || '').toLowerCase());
        });
        if (matched.length === 0) return [];

        matched.sort((a, b) => {
            const aRoot = a.relPath.includes('/') ? 1 : 0;
            const bRoot = b.relPath.includes('/') ? 1 : 0;
            if (aRoot !== bRoot) return aRoot - bRoot;
            const aExact = this._normalizeRoleStem(a.name) === exactStem ? 0 : 1;
            const bExact = this._normalizeRoleStem(b.name) === exactStem ? 0 : 1;
            if (aExact !== bExact) return aExact - bExact;
            return (b.mtimeMs || 0) - (a.mtimeMs || 0) || (b.size || 0) - (a.size || 0);
        });
        return matched;
    }

    private _pickBestRoleFile(
        files: Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }>,
        role: 'boi_canh' | 'nguoi_mau' | 'san_pham',
        kind: 'image' | 'text'
    ): { name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number } | null {
        return this._pickRoleFiles(files, role, kind)[0] || null;
    }

    private _assignRoleAssetsToJob(
        job: FolderPromptResult,
        files: Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }>
    ): {
        imgFiles: Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }>;
        sourceImgFiles: Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }>;
        backdropImg: { name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number } | null;
        modelImg: { name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number } | null;
        productImg: { name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number } | null;
        namedProductImgs: Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }>;
        productImgFiles: Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }>;
    } {
        const imgFiles = files.filter(f => f.category === 'image');
        const sourceImgFiles = imgFiles.filter(f => !this._isGeneratedSketchFile(f));

        const backdropImg = this._pickBestRoleFile(sourceImgFiles, 'boi_canh', 'image');
        const modelImg = this._pickBestRoleFile(sourceImgFiles, 'nguoi_mau', 'image');
        const namedProductImgs = this._pickRoleFiles(sourceImgFiles, 'san_pham', 'image');
        const productImg = namedProductImgs[0] || null;
        const backdropTxt = this._pickBestRoleFile(files, 'boi_canh', 'text');
        const modelTxt = this._pickBestRoleFile(files, 'nguoi_mau', 'text');
        const productTxt = this._pickBestRoleFile(files, 'san_pham', 'text');

        job.productImagePath = productImg?.path;
        job.productImageName = productImg?.name;
        job.productImagePaths = namedProductImgs.map(f => f.path);
        job.productTextPath = productTxt?.path;
        job.backdropImagePath = backdropImg?.path;
        job.backdropImageName = backdropImg?.name;
        job.backdropTextPath = backdropTxt?.path;
        job.modelImagePath = modelImg?.path;
        job.modelImageName = modelImg?.name;
        job.modelTextPath = modelTxt?.path;

        const namedProductPathSet = new Set(namedProductImgs.map(f => f.path));
        const otherProductImgFiles = sourceImgFiles
            .filter(f => f.path !== backdropImg?.path && f.path !== modelImg?.path && !namedProductPathSet.has(f.path))
            .sort((a, b) => (b.size || 0) - (a.size || 0));
        const productImgFiles = [...namedProductImgs, ...otherProductImgFiles];

        // Giữ ảnh san_pham.* ưu tiên hàng đầu + ảnh tư liệu khác + người mẫu + bối cảnh để dùng chung cho ảnh phác họa và video nhanh
        const prioritizedPaths: string[] = [];
        for (const p of [
            ...productImgFiles.map(im => im.path),
            ...(modelImg ? [modelImg.path] : []),
            ...(backdropImg ? [backdropImg.path] : [])
        ]) {
            if (p && !prioritizedPaths.includes(p)) {
                prioritizedPaths.push(p);
            }
        }
        job.referenceImagePaths = prioritizedPaths;

        return { imgFiles, sourceImgFiles, backdropImg, modelImg, productImg, namedProductImgs, productImgFiles };
    }

    private _findExistingGeneratedSketch(
        imgFiles: Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }>
    ): { name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number } | null {
        const directSketches = imgFiles
            .filter(f => !f.relPath.includes('/') && this._isGeneratedSketchFile(f))
            .sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0));
        if (directSketches.length > 0) return directSketches[0];
        return null;
    }

    private async _loadExistingPreviewImage(
        job: FolderPromptResult,
        file: { name: string; path: string }
    ): Promise<boolean> {
        if (!file?.path || !this._electron?.invoke) return false;
        try {
            const prevRes = await this._electron.invoke('workspace:preview-item', { itemPath: file.path });
            if (prevRes?.success && prevRes.dataUrl) {
                job.previewImageDataUrl = String(prevRes.dataUrl);
                job.previewImageName = file.name;
                job.previewImagePath = file.path;
                job.previewImageIsGenerated = true;
                job.previewImageStatus = 'done';
                job.previewImageError = undefined;
                return true;
            }
        } catch (err) {
            console.warn('[FolderPrompt] Không thể nạp ảnh phác họa đã lưu:', file.path, err);
        }
        return false;
    }

    private async _readSmallTextAsset(filePath?: string): Promise<string> {
        if (!filePath || !this._electron?.invoke) return '';
        try {
            const res = await this._electron.invoke('workspace:preview-item', { itemPath: filePath });
            if (res?.success && res.type === 'text' && res.content) {
                return String(res.content).trim().slice(0, 2000);
            }
        } catch (err) {
            console.warn('[FolderSketch] Không thể đọc tệp mô tả bổ trợ:', filePath, err);
        }
        return '';
    }

    private async _prepareSketchReferenceContext(
        job: FolderPromptResult,
        maxProductImages = 3
    ): Promise<{
        parts: Array<{ inlineData: { mimeType: string; data: string } }>;
        flowRefs: FlowReferenceImageInput[];
        guideLines: string[];
        backdropText: string;
        modelText: string;
        productText: string;
        hasNamedProductImage: boolean;
    }> {
        if (!this._electron?.invoke) {
            return { parts: [], flowRefs: [], guideLines: [], backdropText: '', modelText: '', productText: '', hasNamedProductImage: false };
        }

        // Quét lại thư mục để luôn nhận đủ san_pham.*, nguoi_mau.*, boi_canh.* và ảnh sản phẩm mới nhất trước khi vẽ
        if (job.isDirectory && job.path) {
            const latestFiles = await this._collectFilesInDirectory(job.path);
            if (latestFiles.length > 0) {
                this._assignRoleAssetsToJob(job, latestFiles);
            }
        }

        const orderedCandidates: Array<{ path: string; name: string; role: 'named_product' | 'model' | 'backdrop' | 'product' }> = [];
        const seenPaths = new Set<string>();
        let addedProducts = 0;

        // 1. Luôn ưu tiên tối đa các tệp ảnh sản phẩm được đặt tên rõ san_pham.* (tránh bị đẩy ra khỏi giới hạn bởi ảnh khác)
        const explicitProductPaths = (job.productImagePaths && job.productImagePaths.length > 0)
            ? job.productImagePaths
            : (job.productImagePath ? [job.productImagePath] : []);
        for (const prodPath of explicitProductPaths) {
            if (addedProducts >= maxProductImages) break;
            if (!prodPath || seenPaths.has(prodPath)) continue;
            seenPaths.add(prodPath);
            orderedCandidates.push({
                path: prodPath,
                name: prodPath.split(/[/\\]/).pop() || job.productImageName || 'san_pham',
                role: 'named_product'
            });
            addedProducts++;
        }

        // 2. Ảnh người mẫu (nguoi_mau.*)
        if (job.modelImagePath && !seenPaths.has(job.modelImagePath)) {
            seenPaths.add(job.modelImagePath);
            orderedCandidates.push({
                path: job.modelImagePath,
                name: job.modelImageName || job.modelImagePath.split(/[/\\]/).pop() || 'nguoi_mau',
                role: 'model'
            });
        }

        // 3. Ảnh bối cảnh (boi_canh.*)
        if (job.backdropImagePath && !seenPaths.has(job.backdropImagePath)) {
            seenPaths.add(job.backdropImagePath);
            orderedCandidates.push({
                path: job.backdropImagePath,
                name: job.backdropImageName || job.backdropImagePath.split(/[/\\]/).pop() || 'boi_canh',
                role: 'backdrop'
            });
        }

        // 4. Các ảnh sản phẩm / tư liệu bổ sung khác trong thư mục (nếu còn slot)
        for (const imgPath of (job.referenceImagePaths || [])) {
            if (addedProducts >= maxProductImages) break;
            if (!imgPath || seenPaths.has(imgPath)) continue;
            seenPaths.add(imgPath);
            orderedCandidates.push({
                path: imgPath,
                name: imgPath.split(/[/\\]/).pop() || 'san_pham',
                role: 'product'
            });
            addedProducts++;
        }

        const hasExplicitProductCandidate = orderedCandidates.some(c => c.role === 'named_product');
        const parts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
        const flowRefs: FlowReferenceImageInput[] = [];
        const guideLines: string[] = [];
        let hasNamedProductImage = false;

        for (const cand of orderedCandidates) {
            try {
                const prevRes = await this._electron.invoke('workspace:preview-item', { itemPath: cand.path });
                if (!prevRes?.success || !prevRes.dataUrl || !String(prevRes.dataUrl).startsWith('data:image/')) {
                    continue;
                }
                const rawDataUrl = String(prevRes.dataUrl);
                const mimeMatch = rawDataUrl.match(/^data:(image\/[^;]+);base64,(.+)$/i);
                if (!mimeMatch || !mimeMatch[2]) continue;

                const inspected = await this._inspectAndNormalizeRefImage(rawDataUrl, mimeMatch[1]);
                const finalDataUrl = inspected?.dataUrl || rawDataUrl;
                const finalMatch = finalDataUrl.match(/^data:(image\/[^;]+);base64,(.+)$/i);
                if (finalMatch && finalMatch[2]) {
                    const idx = parts.length + 1;
                    parts.push({
                        inlineData: {
                            mimeType: finalMatch[1],
                            data: finalMatch[2]
                        }
                    });
                    flowRefs.push({
                        base64: finalMatch[2],
                        mimeType: finalMatch[1],
                        fileName: cand.name || `ref_${idx}.jpg`
                    });
                    if (cand.role === 'named_product') {
                        hasNamedProductImage = true;
                        guideLines.push(
                            `- Ảnh tham chiếu #${idx} (${cand.name}): ẢNH SẢN PHẨM CHÍNH (san_pham) — BẮT BUỘC tái hiện chính xác 100% sản phẩm trong ảnh này (đúng kiểu dáng, phom dáng, màu sắc, họa tiết, chất liệu, chi tiết nhận diện và tỉ lệ thật), làm nổi bật sản phẩm theo đúng PROMPT VIDEO.`
                        );
                    } else if (cand.role === 'model') {
                        guideLines.push(
                            hasExplicitProductCandidate
                                ? `- Ảnh tham chiếu #${idx} (${cand.name}): ẢNH NGƯỜI MẪU (nguoi_mau) — BẮT BUỘC giữ đúng khuôn mặt, kiểu tóc, vóc dáng và thần thái của người mẫu trong ảnh này làm nhân vật chính (ưu tiên để người mẫu mặc/đeo/cầm đúng sản phẩm san_pham.* theo PROMPT VIDEO, không để trang phục cũ trên ảnh người mẫu ghi đè lên sản phẩm).`
                                : `- Ảnh tham chiếu #${idx} (${cand.name}): ẢNH NGƯỜI MẪU (nguoi_mau) — BẮT BUỘC dùng đúng khuôn mặt, kiểu tóc, vóc dáng, trang phục/phong thái của người mẫu trong ảnh này làm nhân vật chính.`
                        );
                    } else if (cand.role === 'backdrop') {
                        guideLines.push(
                            `- Ảnh tham chiếu #${idx} (${cand.name}): ẢNH BỐI CẢNH (boi_canh) — BẮT BUỘC dựng khung hình đặt trong đúng không gian, phông nền, nội thất, bố cục và ánh sáng của bối cảnh này.`
                        );
                    } else {
                        guideLines.push(
                            `- Ảnh tham chiếu #${idx} (${cand.name}): ẢNH SẢN PHẨM / CHỦ THỂ — BẮT BUỘC giữ nguyên chính xác sản phẩm (phom dáng, màu sắc, chất liệu, chi tiết nhận diện) khớp 1:1 với ảnh gốc.`
                        );
                    }
                }
            } catch (err) {
                console.warn('[FolderSketch] Bỏ qua ảnh tham chiếu lỗi:', cand.path, err);
            }
        }

        const [backdropText, modelText, productText] = await Promise.all([
            this._readSmallTextAsset(job.backdropTextPath),
            this._readSmallTextAsset(job.modelTextPath),
            this._readSmallTextAsset(job.productTextPath)
        ]);

        return { parts, flowRefs, guideLines, backdropText, modelText, productText, hasNamedProductImage };
    }

    private async _extractGeneratedImageFromResponse(response: any): Promise<{ base64: string; mimeType: string } | null> {
        if (!response) return null;

        const parseDataUrl = (val: string): { base64: string; mimeType: string } | null => {
            const m = String(val || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
            if (m && m[2]) {
                return { mimeType: m[1].toLowerCase(), base64: m[2].replace(/\s+/g, '') };
            }
            return null;
        };

        const fetchUrlToBase64 = async (url: string): Promise<{ base64: string; mimeType: string } | null> => {
            try {
                const resp = await fetch(url);
                if (!resp.ok) return null;
                const blob = await resp.blob();
                const mimeType = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/png';
                const dataUrl = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onloadend = () => resolve(String(reader.result || ''));
                    reader.onerror = reject;
                    reader.readAsDataURL(blob);
                });
                const parsed = parseDataUrl(dataUrl);
                return parsed ? { base64: parsed.base64, mimeType } : null;
            } catch {
                return null;
            }
        };

        const readLocalFile = async (rawPath: string): Promise<{ base64: string; mimeType: string } | null> => {
            if (!this._electron?.invoke) return null;
            let filePath = String(rawPath || '').trim().replace(/^file:\/\//i, '');
            try {
                filePath = decodeURIComponent(filePath);
            } catch (_) {}
            if (/^\/[a-zA-Z]:[\\/]/.test(filePath)) {
                filePath = filePath.slice(1);
            }
            try {
                const res = await this._electron.invoke('read-file-base64', { filePath });
                const rawB64 = typeof res === 'string' ? res : (res?.base64 || res?.data || '');
                if (!rawB64) return null;
                const parsed = parseDataUrl(rawB64);
                if (parsed) return parsed;
                const ext = filePath.split('.').pop()?.toLowerCase() || 'png';
                const mimeType = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : (ext === 'webp' ? 'image/webp' : 'image/png');
                return { base64: rawB64, mimeType };
            } catch {
                return null;
            }
        };

        if (response.image?.base64) {
            const parsed = parseDataUrl(response.image.base64);
            return parsed || { base64: String(response.image.base64), mimeType: response.image.mimeType || 'image/png' };
        }
        if (typeof response.image === 'string' && response.image.length > 50) {
            const parsed = parseDataUrl(response.image);
            return parsed || { base64: response.image, mimeType: 'image/png' };
        }
        if (response.data?.[0]?.b64_json) {
            return { base64: String(response.data[0].b64_json), mimeType: 'image/png' };
        }
        if (response.data?.[0]?.url && /^https?:\/\//i.test(response.data[0].url)) {
            const fetched = await fetchUrlToBase64(response.data[0].url);
            if (fetched) return fetched;
        }

        const parts = response.candidates?.[0]?.content?.parts || response.parts || [];
        if (!Array.isArray(parts)) return null;

        for (const part of parts) {
            if (!part) continue;
            if (part.inlineData?.data) {
                const parsed = parseDataUrl(part.inlineData.data);
                if (parsed) return parsed;
                return {
                    base64: String(part.inlineData.data).replace(/\s+/g, ''),
                    mimeType: part.inlineData.mimeType || 'image/png'
                };
            }
            if (typeof part.imageUrl === 'string' && part.imageUrl) {
                const parsed = parseDataUrl(part.imageUrl);
                if (parsed) return parsed;
                if (/^https?:\/\//i.test(part.imageUrl)) {
                    const fetched = await fetchUrlToBase64(part.imageUrl);
                    if (fetched) return fetched;
                } else if (part.imageUrl.startsWith('file://') || part.imageUrl.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(part.imageUrl)) {
                    const localImg = await readLocalFile(part.imageUrl);
                    if (localImg) return localImg;
                }
            }
            if (typeof part.image === 'string' && part.image.length > 50) {
                const parsed = parseDataUrl(part.image);
                return parsed || { base64: part.image, mimeType: 'image/png' };
            }
            if (typeof part.text === 'string' && part.text) {
                const dataUrlMatch = part.text.match(/data:(image\/(?:png|jpe?g|webp));base64,([A-Za-z0-9+/=]+)/i);
                if (dataUrlMatch && dataUrlMatch[2]) {
                    return { mimeType: dataUrlMatch[1].toLowerCase(), base64: dataUrlMatch[2] };
                }
                const localMatch =
                    part.text.match(/\[LOCAL_IMAGE:\s*(.+?)\]/) ||
                    part.text.match(/!\[[^\]]*\]\((file:\/\/\/?[^)]+|\/[^)]+|[a-zA-Z]:[\\/][^)]+)\)/);
                if (localMatch && localMatch[1]) {
                    const localImg = await readLocalFile(localMatch[1]);
                    if (localImg) return localImg;
                }
            }
        }
        return null;
    }

    private async _generatePreviewSketchForJob(job: FolderPromptResult, notifyOnResult = false): Promise<void> {
        if (!job?.prompt?.trim()) return;
        const useGoogleFlow = this.isGoogleFlowQuickVideo;
        job.previewImageStatus = 'generating';
        job.previewImageStatusText = useGoogleFlow
            ? '[Google Flow] Đang chuẩn bị tạo ảnh phác họa...'
            : 'Đang tạo ảnh phác họa theo prompt...';
        job.previewImageError = undefined;
        this._cdr.markForCheck();

        const refreshSketchUi = () => {
            this._cdr.markForCheck();
            try {
                this._cdr.detectChanges();
            } catch { /* ignore if view detached */ }
        };

        try {
            const aspectRatio = this._detectAspectRatioFromPrompt(job.prompt);
            const { parts: refParts, flowRefs, guideLines, backdropText, modelText, productText, hasNamedProductImage } = await this._prepareSketchReferenceContext(job, 3);
            if (this._promptGenAborted) return;

            const refGuideBlock = guideLines.length > 0
                ? `\n\nDANH SÁCH ẢNH THAM CHIẾU ĐÍNH KÈM (BẮT BUỘC TẬN DỤNG ĐẦY ĐỦ):\n${guideLines.join('\n')}`
                : '';
            const extraTextNotes: string[] = [];
            if (productText) {
                extraTextNotes.push(`MÔ TẢ SẢN PHẨM (từ tệp san_pham.*):\n${productText}`);
            }
            if (modelText) {
                extraTextNotes.push(`MÔ TẢ NGƯỜI MẪU (từ tệp nguoi_mau.*):\n${modelText}`);
            }
            if (backdropText) {
                extraTextNotes.push(`MÔ TẢ BỐI CẢNH (từ tệp boi_canh.*):\n${backdropText}`);
            }
            const extraNotesBlock = extraTextNotes.length > 0
                ? `\n\n${extraTextNotes.join('\n\n')}`
                : '';

            const hasProductRef = Boolean(hasNamedProductImage || job.productImagePath || productText);
            const hasModelRef = Boolean(job.modelImagePath || modelText);
            const hasBackdropRef = Boolean(job.backdropImagePath || backdropText);
            const roleRules: string[] = [
                `- Tỉ lệ khung hình bắt buộc: ${aspectRatio}.`
            ];
            if (hasProductRef) {
                roleRules.push('- Tận dụng triệt để tệp SẢN PHẨM (san_pham.*): giữ nguyên CHÍNH XÁC 100% kiểu dáng, phom dáng, màu sắc, họa tiết, chất liệu và chi tiết nhận diện của sản phẩm (không biến tấu thành sản phẩm khác); kết hợp tự nhiên sản phẩm vào nhân vật/bối cảnh khớp hoàn toàn với PROMPT VIDEO.');
            }
            if (hasModelRef) {
                roleRules.push('- Tận dụng triệt để tệp NGƯỜI MẪU (nguoi_mau.*): giữ đúng khuôn mặt, kiểu tóc, vóc dáng và thần thái của người mẫu trong khung hình.');
            }
            if (hasBackdropRef) {
                roleRules.push('- Tận dụng triệt để tệp BỐI CẢNH (boi_canh.*): dựng cảnh quay trong đúng không gian, phông nền, nội thất và ánh sáng của bối cảnh đã cung cấp.');
            }
            if (!hasProductRef && refParts.length > 0) {
                roleRules.push('- Giữ nguyên CHÍNH XÁC sản phẩm / chủ thể từ ảnh sản phẩm tham chiếu đính kèm (đúng phom dáng, màu sắc, chất liệu, chi tiết nhận diện; không biến đổi thành sản phẩm khác).');
            }
            roleRules.push(
                '- Bố cục, góc máy, hành động, ánh sáng và không khí PHẢI khớp hoàn toàn với câu PROMPT VIDEO ở trên.',
                '- Trình bày như một khung hình cắt trực tiếp từ video hoàn chỉnh; KHÔNG chèn chữ, phụ đề, logo lạ, watermark hay khung viền.'
            );

            const sketchInstruction = `Tạo ĐÚNG 1 ảnh phác họa khung hình xem trước (keyframe mở đầu video) chất lượng cao, bám sát 100% nội dung, bố cục và phong cách của câu PROMPT VIDEO dưới đây.

PROMPT VIDEO BẮT BUỘC BÁM SÁT:
${job.prompt.trim()}${refGuideBlock}${extraNotesBlock}

QUY TẮC BẮT BUỘC:
${roleRules.join('\n')}`;

            let extracted: { base64: string; mimeType: string } | null = null;

            if (useGoogleFlow) {
                const { projectKey, projectName } = this._getFlowProjectMeta(job);
                const savedProj = this._googleFlowService.getSavedProjectInfo(projectKey, projectName);
                const flowAspect = this._resolveFlowAspectRatio(aspectRatio);
                const flowPrompt = sketchInstruction.length > 3300
                    ? sketchInstruction.slice(0, 3300)
                    : sketchInstruction;

                job.previewImageStatusText = `[Google Flow] Đang chờ tạo dự án "${projectName}" và vẽ ảnh phác họa...`;
                refreshSketchUi();

                const flowRes = await this._enqueueFlowTask(async () => {
                    if (this._promptGenAborted) {
                        throw new Error('Đã hủy tiến trình tạo ảnh phác họa.');
                    }
                    return await this._googleFlowService.generateImage({
                        prompt: flowPrompt,
                        aspectRatio: flowAspect,
                        referenceImages: flowRefs.slice(0, 6),
                        projectKey,
                        projectName,
                        savedProjectUrl: job.flowProjectUrl || savedProj?.url || undefined,
                        onStatus: (msg: string) => {
                            if (this._promptGenAborted) return;
                            job.previewImageStatusText = `[Google Flow] ${msg}`;
                            refreshSketchUi();
                        },
                        isCancelled: () => this._promptGenAborted
                    });
                });

                if (flowRes?.projectUrl) {
                    job.flowProjectUrl = flowRes.projectUrl;
                }
                if (this._promptGenAborted) return;

                let base64 = String(flowRes?.base64 || '').trim();
                let mimeType = String(flowRes?.mimeType || 'image/png').trim();
                if (!base64 && flowRes?.dataUrl) {
                    const m = String(flowRes.dataUrl).match(/^data:(image\/[^;]+);base64,(.+)$/i);
                    if (m?.[2]) {
                        mimeType = m[1];
                        base64 = m[2];
                    }
                }
                if (base64) {
                    extracted = { base64, mimeType };
                }
            } else {
                const imgRes = await this._genaiService.generateContent({
                    model: 'gemini-3.1-flash-image-preview',
                    contents: [
                        {
                            role: 'user',
                            parts: [{ text: sketchInstruction }, ...refParts]
                        }
                    ],
                    config: {
                        aspectRatio,
                        responseModalities: ['IMAGE'],
                        imageConfig: {
                            aspectRatio,
                            imageSize: '1K'
                        }
                    } as any
                });

                if (this._promptGenAborted) return;
                extracted = await this._extractGeneratedImageFromResponse(imgRes);
            }

            if (!extracted || !extracted.base64) {
                throw new Error(
                    useGoogleFlow
                        ? 'Google Flow không trả về dữ liệu ảnh phác họa hợp lệ.'
                        : 'AI không trả về dữ liệu ảnh phác họa hợp lệ.'
                );
            }

            const ext = extracted.mimeType.includes('jpeg') || extracted.mimeType.includes('jpg')
                ? 'jpg'
                : (extracted.mimeType.includes('webp') ? 'webp' : 'png');
            const fileName = `anh_phac_hoa.${ext}`;
            let savedPath: string | undefined;

            if (job.path && this._electron?.invoke) {
                const sep = job.path.includes('\\') ? '\\' : '/';
                const cleanBase = job.path.replace(/[/\\]+$/, '');
                const targetSketchPath = `${cleanBase}${sep}${fileName}`;
                try {
                    const saveRes = await this._electron.invoke('overwrite-file-base64', {
                        filePath: targetSketchPath,
                        base64: extracted.base64
                    });
                    if (saveRes?.success) {
                        savedPath = targetSketchPath;
                        const matchedNode = this._findNodeByPath(this.treeRoots, job.path);
                        if (matchedNode?.isDirectory) {
                            await this.loadNodeChildren(matchedNode);
                        }
                        if (this.selectedNode?.isDirectory && this.selectedNode.path === job.path) {
                            await this.loadNodeChildren(this.selectedNode);
                            this.currentDirItems = this.selectedNode.children || [];
                        }
                    }
                } catch (saveErr) {
                    console.warn('[FolderSketch] Không thể lưu ảnh phác họa vào thư mục:', targetSketchPath, saveErr);
                }
            }

            job.previewImageDataUrl = `data:${extracted.mimeType};base64,${extracted.base64}`;
            job.previewImageName = fileName;
            job.previewImagePath = savedPath;
            job.previewImageIsGenerated = true;
            job.previewImageStatus = 'done';
            job.previewImageStatusText = undefined;
            job.previewImageError = undefined;
            refreshSketchUi();

            if (notifyOnResult) {
                this._toastr.success(
                    useGoogleFlow
                        ? `Đã tạo lại ảnh phác họa bằng Google Flow cho "${job.name}".`
                        : `Đã tạo lại ảnh phác họa khớp theo prompt cho "${job.name}".`
                );
            }
        } catch (err: any) {
            if (this._promptGenAborted) return;
            job.previewImageStatus = 'error';
            job.previewImageStatusText = undefined;
            job.previewImageError = err?.message || String(err || 'Không thể tạo ảnh phác họa theo prompt.');
            refreshSketchUi();
            if (notifyOnResult) {
                this._toastr.error(`Lỗi tạo ảnh phác họa "${job.name}": ${job.previewImageError}`);
            }
        }
    }

    async regeneratePreviewImageForJob(job: FolderPromptResult): Promise<void> {
        if (
            !job ||
            job.status !== 'done' ||
            !job.prompt?.trim() ||
            job.previewImageStatus === 'generating' ||
            this.isGeneratingQuickVideos
        ) {
            return;
        }
        this._promptGenAborted = false;
        if (job.path) {
            await this.savePromptToFolder(job, true);
        }
        await this._generatePreviewSketchForJob(job, true);
    }

    getPreviewMediaAspectRatio(job: FolderPromptResult): string {
        const ratio = this._detectAspectRatioFromPrompt(job?.prompt || '');
        return ratio.replace(':', ' / ');
    }

    private _base64ToFile(base64: string, fileName: string, mimeType: string): File {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return new File([bytes], fileName, { type: mimeType });
    }

    private _parseFolderPromptReply(rawText: string): { summary: string; recommendedDurationSec?: number; prompt: string } {
        const cleaned = (rawText || '')
            .replace(/<think>[\s\S]*?<\/think>/gi, '')
            .trim();
        const withoutFence = cleaned
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();

        const candidates = [withoutFence];
        const firstBrace = withoutFence.indexOf('{');
        const lastBrace = withoutFence.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
            candidates.push(withoutFence.slice(firstBrace, lastBrace + 1));
        }

        for (const cand of candidates) {
            try {
                const parsed = JSON.parse(cand);
                if (parsed && typeof parsed === 'object' && typeof parsed.prompt === 'string' && parsed.prompt.trim()) {
                    const dur = Number(parsed.recommendedDurationSec);
                    return {
                        summary: String(parsed.summary || '').trim(),
                        recommendedDurationSec: Number.isFinite(dur) && dur >= 3 ? Math.round(dur) : undefined,
                        prompt: parsed.prompt.trim()
                    };
                }
            } catch {
                // try next candidate
            }
        }

        return {
            summary: '',
            recommendedDurationSec: Math.round((this.promptDurationMin + this.promptDurationMax) / 2),
            prompt: withoutFence
        };
    }

    private async _runSingleFolderPromptJob(job: FolderPromptResult, forceRegenerate = false): Promise<void> {
        job.status = 'scanning';
        job.error = undefined;
        job.loadedFromCache = false;
        job.statusText = 'Đang quét danh sách tệp bên trong...';
        if (forceRegenerate) {
            job.previewImageDataUrl = undefined;
            job.previewImageName = undefined;
            job.previewImagePath = undefined;
            job.previewImageStatus = 'idle';
            job.previewImageError = undefined;
            job.previewImageIsGenerated = false;
            job.videoPreviewSafeUrl = undefined;
            job.videoPath = undefined;
            job.videoFileName = undefined;
            job.videoStatus = 'idle';
            job.videoStatusText = undefined;
            job.videoError = undefined;
        }
        this._cdr.markForCheck();

        try {
            let files: Array<{ name: string; relPath: string; path: string; ext: string; category: string; size: number; mtimeMs: number }> = [];
            if (job.isDirectory) {
                files = await this._collectFilesInDirectory(job.path);
            } else {
                files = job.sourceItems.map(item => ({
                    name: item.name,
                    relPath: item.name,
                    path: item.path,
                    ext: (item.ext || '').toLowerCase(),
                    category: item.category || 'other',
                    size: item.size || 0,
                    mtimeMs: item.mtimeMs || 0
                }));
            }

            job.totalFilesScanned = files.length;
            const { imgFiles, sourceImgFiles, backdropImg, modelImg, namedProductImgs, productImgFiles } = this._assignRoleAssetsToJob(job, files);
            const vidFiles = files.filter(f => f.category === 'video');
            const sourceVidFiles = vidFiles.filter(f => !this._isGeneratedResultVideoFile(f, job.name));
            const audFiles = files.filter(f => f.category === 'audio');
            const docOrTextFiles = files.filter(f =>
                f.category === 'code' ||
                f.category === 'document' ||
                ['.txt', '.md', '.json', '.csv', '.srt', '.vtt', '.html', '.xml', '.yml', '.yaml', '.pdf', '.docx'].includes(f.ext)
            );

            const statParts: string[] = [];
            if (sourceImgFiles.length > 0) statParts.push(`${sourceImgFiles.length} ảnh`);
            if (sourceVidFiles.length > 0) statParts.push(`${sourceVidFiles.length} video`);
            if (docOrTextFiles.length > 0) statParts.push(`${docOrTextFiles.length} tài liệu/văn bản`);
            if (audFiles.length > 0) statParts.push(`${audFiles.length} âm thanh`);
            const otherCount = Math.max(0, files.length - imgFiles.length - vidFiles.length - docOrTextFiles.length - audFiles.length);
            if (otherCount > 0) statParts.push(`${otherCount} tệp khác`);
            job.fileStatsText = files.length > 0
                ? `${files.length} tệp (${statParts.join(', ')})`
                : 'Thư mục trống';

            // Ưu tiên đưa san_pham.*, nguoi_mau.* và boi_canh.* lên đầu cùng các ảnh sản phẩm khác để AI không bỏ sót khi viết prompt
            const namedProductPathSet = new Set(namedProductImgs.map(f => f.path));
            const promptImgFiles = [
                ...namedProductImgs,
                ...(modelImg ? [modelImg] : []),
                ...(backdropImg ? [backdropImg] : []),
                ...productImgFiles.filter(f => !namedProductPathSet.has(f.path))
            ];
            this._cdr.markForCheck();

            if (this._promptGenAborted) return;

            // Nếu đã có sẵn file prompt + video kết quả thực sự (hoặc prompt có sẵn) thì nạp thẳng ra dialog, không gọi AI tạo lại
            const existingPromptFile = this._findExistingPromptFile(files);
            const existingVideoFile = this._findExistingResultVideo(files, job.name, existingPromptFile?.mtimeMs);
            const existingSketch = this._findExistingGeneratedSketch(imgFiles);

            if (!forceRegenerate && existingPromptFile) {
                try {
                    const prevPromptRes = await this._electron.invoke('workspace:preview-item', { itemPath: existingPromptFile.path });
                    const existingPromptText = prevPromptRes?.success && prevPromptRes.type === 'text'
                        ? String(prevPromptRes.content || '').trim()
                        : '';

                    if (existingPromptText) {
                        job.prompt = existingPromptText;
                        job.savedFilePath = existingPromptFile.path;
                        job.savedFileName = existingPromptFile.name;
                        job.loadedFromCache = true;
                        job.summary = '';

                        if (existingVideoFile) {
                            job.videoPath = existingVideoFile.path;
                            job.videoFileName = existingVideoFile.name;
                            job.videoPreviewSafeUrl = this._buildLocalMediaSafeUrl(existingVideoFile.path);
                            job.videoStatus = 'done';
                            job.videoStatusText = `Video kết quả có sẵn: ${existingVideoFile.name}`;
                            job.videoError = undefined;
                            job.status = 'done';
                            job.statusText = 'Đã có prompt & video kết quả';
                            this._cdr.markForCheck();
                            return;
                        }

                        job.status = 'done';
                        job.statusText = 'Đã có sẵn prompt';
                        this._cdr.markForCheck();

                        // Nếu đã có sẵn anh_phac_hoa.* trong thư mục thì nạp trực tiếp, KHÔNG tự động tạo lại mỗi lần mở dialog
                        if (existingSketch) {
                            const loaded = await this._loadExistingPreviewImage(job, existingSketch);
                            this._cdr.markForCheck();
                            if (loaded) return;
                        }

                        // Chỉ tự tạo lần đầu khi thư mục chưa có anh_phac_hoa.*
                        if (!job.skipAutoSketch) {
                            await this._generatePreviewSketchForJob(job, false);
                        }
                        return;
                    }
                } catch (cacheErr) {
                    console.warn('[FolderPrompt] Lỗi đọc prompt có sẵn, chuyển sang tạo mới bằng AI:', cacheErr);
                }
            }

            // Chế độ người dùng tự viết prompt thủ công (khi thư mục chưa có prompt_video.txt)
            if (!forceRegenerate && job.manualPrompt && job.manualPrompt.trim()) {
                const aspectOptManual = this.promptAspectRatioOptions.find(o => o.value === this.promptAspectRatio) || this.promptAspectRatioOptions[0];
                const defaultDur = Math.round((this.promptDurationMin + this.promptDurationMax) / 2);
                job.summary = 'Prompt tùy chỉnh do người dùng tự nhập';
                job.recommendedDurationSec = defaultDur;
                job.prompt = job.manualPrompt.trim();
                job.status = 'done';
                job.statusText = `Prompt tùy chỉnh · ${defaultDur}s · ${aspectOptManual.value}`;
                this._cdr.markForCheck();

                if (job.path) {
                    await this.savePromptToFolder(job, true);
                }

                if (!this._promptGenAborted && !job.videoPreviewSafeUrl) {
                    if (existingSketch) {
                        const loaded = await this._loadExistingPreviewImage(job, existingSketch);
                        this._cdr.markForCheck();
                        if (!loaded && !job.skipAutoSketch) {
                            await this._generatePreviewSketchForJob(job, false);
                        }
                    } else if (!job.skipAutoSketch) {
                        await this._generatePreviewSketchForJob(job, false);
                    }
                }
                return;
            }

            // Đọc chi tiết nội dung từng nhóm tệp để Agent hiểu sâu nội dung thư mục
            const textExcerpts: string[] = [];
            const inlineParts: any[] = [];
            let totalTextChars = 0;
            const MAX_TEXT_BUDGET = 14000;

            // 1. Đọc các tệp văn bản / tài liệu (ưu tiên không đọc đè file prompt_video.txt cũ nếu có)
            const readableDocs = docOrTextFiles
                .filter(f => f.name.toLowerCase() !== 'prompt_video.txt')
                .slice(0, 8);
            for (const f of readableDocs) {
                if (this._promptGenAborted || totalTextChars >= MAX_TEXT_BUDGET) break;
                job.statusText = `Đang đọc nội dung: ${f.name}...`;
                this._cdr.markForCheck();

                try {
                    if (f.ext === '.pdf' || f.ext === '.docx') {
                        const b64Res = await this._electron.invoke('read-file-base64', { filePath: f.path });
                        if (b64Res?.success && b64Res.base64) {
                            const mime = f.ext === '.pdf'
                                ? 'application/pdf'
                                : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
                            const fileObj = this._base64ToFile(b64Res.base64, f.name, mime);
                            const processed = await this._pdfTextService.processFileAttachment(fileObj);
                            if (processed.textSection) {
                                const slice = processed.textSection.slice(0, Math.min(3500, MAX_TEXT_BUDGET - totalTextChars));
                                textExcerpts.push(slice);
                                totalTextChars += slice.length;
                            }
                            for (const p of (processed.inlineParts || []).slice(0, 2)) {
                                if (inlineParts.length < 10) {
                                    inlineParts.push({ inlineData: { mimeType: p.mimeType, data: p.data } });
                                }
                            }
                        }
                    } else {
                        const prevRes = await this._electron.invoke('workspace:preview-item', { itemPath: f.path });
                        if (prevRes?.success && prevRes.type === 'text' && prevRes.content) {
                            const snippet = String(prevRes.content).trim().slice(0, Math.min(3000, MAX_TEXT_BUDGET - totalTextChars));
                            if (snippet) {
                                textExcerpts.push(`--- TỆP: ${f.relPath} ---\n${snippet}`);
                                totalTextChars += snippet.length;
                            }
                        }
                    }
                } catch (docErr) {
                    console.warn('[FolderPrompt] Bỏ qua lỗi đọc tài liệu:', f.path, docErr);
                }
            }

            // 2. Đọc tối đa 6 ảnh đại diện (luôn ưu tiên nguoi_mau.*, boi_canh.* trước rồi tới ảnh sản phẩm dung lượng lớn)
            for (const img of promptImgFiles.slice(0, 6)) {
                if (this._promptGenAborted || inlineParts.length >= 10) break;
                job.statusText = `Đang xem ảnh: ${img.name}...`;
                this._cdr.markForCheck();
                try {
                    const prevRes = await this._electron.invoke('workspace:preview-item', { itemPath: img.path });
                    if (prevRes?.success && prevRes.dataUrl) {
                        const match = String(prevRes.dataUrl).match(/^data:(image\/[^;]+);base64,(.+)$/i);
                        if (match && match[2]) {
                            inlineParts.push({
                                fileName: img.name,
                                inlineData: { mimeType: match[1], data: match[2] }
                            });
                        }
                    }
                } catch (imgErr) {
                    console.warn('[FolderPrompt] Bỏ qua lỗi đọc ảnh:', img.path, imgErr);
                }
            }

            // 3. Nếu có video nguồn và còn slot hình ảnh, thử trích xuất tối đa 3 khung hình đại diện từ 1-2 video
            for (const vid of sourceVidFiles.slice(0, 2)) {
                if (this._promptGenAborted || inlineParts.length >= 10) break;
                job.statusText = `Đang trích xuất khung hình video: ${vid.name}...`;
                this._cdr.markForCheck();
                try {
                    const vidRes = await this._electron.invoke('analyze-video-local', {
                        url: vid.path,
                        extractInterval: 4
                    });
                    if (vidRes?.success) {
                        if (Array.isArray(vidRes.frames) && vidRes.frames.length > 0) {
                            const maxFrames = Math.min(3, 10 - inlineParts.length);
                            const step = Math.max(1, Math.floor(vidRes.frames.length / maxFrames));
                            for (let k = 0; k < vidRes.frames.length && inlineParts.length < 10; k += step) {
                                const rawB64 = String(vidRes.frames[k] || '');
                                const data = rawB64.split(',')[1] || rawB64;
                                if (data) {
                                    inlineParts.push({
                                        fileName: vid.name,
                                        inlineData: { mimeType: 'image/jpeg', data }
                                    });
                                }
                                if (k / step + 1 >= maxFrames) break;
                            }
                        }
                        if (vidRes.subtitles && totalTextChars < MAX_TEXT_BUDGET) {
                            const subSlice = String(vidRes.subtitles).trim().slice(0, 2000);
                            if (subSlice) {
                                textExcerpts.push(`--- PHỤ ĐỀ VIDEO: ${vid.relPath} ---\n${subSlice}`);
                                totalTextChars += subSlice.length;
                            }
                        }
                    }
                } catch (vidErr) {
                    console.warn('[FolderPrompt] Không thể trích xuất video:', vid.path, vidErr);
                }
            }

            if (this._promptGenAborted) return;

            job.status = 'generating';
            job.statusText = 'AI Agent đang tổng hợp nội dung và viết câu prompt gợi ý...';
            this._cdr.markForCheck();

            const manifestFiles = files.filter(
                f =>
                    !this._isGeneratedSketchFile(f) &&
                    !this._isGeneratedResultVideoFile(f, job.name) &&
                    f.name.toLowerCase() !== 'prompt_video.txt'
            );
            const fileManifest = manifestFiles.length > 0
                ? manifestFiles.slice(0, 60).map((f, idx) => `${idx + 1}. ${f.relPath} [${this.getCategoryLabel(f.category)}, ${this.formatBytes(f.size)}]`).join('\n')
                : '(Thư mục hiện chưa có tệp nào, hãy tạo câu prompt gợi ý bám theo tên thư mục)';

            const textSection = textExcerpts.length > 0
                ? `\n\nNỘI DUNG TRÍCH XUẤT TỪ CÁC TỆP TRONG THƯ MỤC:\n${textExcerpts.join('\n\n')}`
                : '';

            const durationText = this.promptDurationMin === this.promptDurationMax
                ? `đúng ${this.promptDurationMin} giây`
                : `từ ${this.promptDurationMin} giây đến ${this.promptDurationMax} giây`;

            const aspectOpt = this.promptAspectRatioOptions.find(o => o.value === this.promptAspectRatio) || this.promptAspectRatioOptions[0];

            const roleHintLines: string[] = [];
            if (namedProductImgs.length > 0 || job.productTextPath) {
                const productNames = namedProductImgs.length > 0
                    ? namedProductImgs.map(f => f.name).join(', ')
                    : 'san_pham.*';
                roleHintLines.push(`- Tệp SẢN PHẨM có sẵn: ${productNames} (hãy bám sát sản phẩm này làm chủ thể/trang phục/vật thể trọng tâm trong prompt video).`);
            }
            if (modelImg || job.modelTextPath) {
                roleHintLines.push(`- Tệp NGƯỜI MẪU có sẵn: ${modelImg?.name || 'nguoi_mau.*'} (hãy bám sát người mẫu này làm nhân vật trong prompt video).`);
            }
            if (backdropImg || job.backdropTextPath) {
                roleHintLines.push(`- Tệp BỐI CẢNH có sẵn: ${backdropImg?.name || 'boi_canh.*'} (hãy bám sát bối cảnh này làm không gian quay trong prompt video).`);
            }
            const roleHintSection = roleHintLines.length > 0 ? `\n${roleHintLines.join('\n')}` : '';
            const customReqText = (job.customInstruction || '').trim();
            const customReqSection = customReqText
                ? `\n\nYÊU CẦU TÙY CHỈNH BẮT BUỘC TỪ NGƯỜI DÙNG (ƯU TIÊN TUÂN THỦ CAO NHẤT):\n${customReqText}`
                : '';

            const agentInstruction = `Bạn là AI Agent chuyên phân tích tư liệu thư mục và sáng tạo câu prompt làm video ngắn cực cuốn, sát thực tế.

THÔNG TIN THƯ MỤC ĐANG KIỂM TRA:
- Tên thư mục: "${job.name}"
- Đường dẫn: "${job.path}"
- Thống kê tư liệu: ${job.fileStatsText}
- Yêu cầu thời lượng video: ${durationText} (giới hạn min = ${this.promptDurationMin}s, max = ${this.promptDurationMax}s).
- Yêu cầu tỉ lệ khung hình video: ${aspectOpt.value} (${aspectOpt.promptDesc}).${roleHintSection}${customReqSection}

DANH SÁCH CÁC TỆP BÊN TRONG THƯ MỤC:
${fileManifest}${textSection}

NHIỆM VỤ CỦA BẠN:
1. Quan sát kỹ toàn bộ hình ảnh/khung hình video đính kèm (nếu có), đọc kỹ tên tệp và nội dung văn bản trích xuất ở trên để hiểu chính xác thư mục này đang chứa sản phẩm, chủ đề, phong cách hay câu chuyện gì.
2. Đề xuất ĐÚNG 1 câu prompt gợi ý hoàn chỉnh bằng tiếng Việt, cụ thể, sinh động, dùng ngay được để tạo video (BẮT BUỘC ghi rõ tỉ lệ khung hình ${aspectOpt.value} và bố cục máy quay phù hợp với ${aspectOpt.promptDesc}; nêu rõ chủ thể/sản phẩm thấy trong thư mục, bối cảnh, hành động/chuyển động máy quay, ánh sáng, không khí, điểm nhấn cần làm nổi bật và nhịp dựng phù hợp đúng khung thời lượng ${durationText}${customReqText ? '; ĐẶC BIỆT BÁM SÁT mọi yêu cầu tùy chỉnh của người dùng nêu ở trên' : ''}).
3. Chọn một thời lượng đề xuất hợp lý ("recommendedDurationSec") nằm trong khoảng [${this.promptDurationMin}, ${this.promptDurationMax}].

ĐỊNH DẠNG ĐẦU RA BẮT BUỘC:
Trả về duy nhất 1 đối tượng JSON hợp lệ (không bọc markdown code block, không giải thích ngoài JSON):
{
  "summary": "Tóm tắt ngắn gọn 1-2 câu về những tư liệu/nội dung Agent tìm thấy trong thư mục này",
  "recommendedDurationSec": ${Math.round((this.promptDurationMin + this.promptDurationMax) / 2)},
  "prompt": "Câu prompt gợi ý hoàn chỉnh bằng tiếng Việt (có ghi rõ tỉ lệ khung hình ${aspectOpt.value}) để tạo video bám sát nội dung thư mục và đúng thời lượng ${durationText}"
}`;

            const response = await this._genaiService.generateContent({
                model: 'gemini-3.8-flash',
                contents: [{ role: 'user', parts: [{ text: agentInstruction }, ...inlineParts] }]
            });

            const rawReply = response?.text || '';
            if (!rawReply.trim()) {
                throw new Error('AI chưa trả về nội dung prompt.');
            }

            const parsed = this._parseFolderPromptReply(rawReply);
            const clampedDur = parsed.recommendedDurationSec
                ? Math.max(this.promptDurationMin, Math.min(this.promptDurationMax, parsed.recommendedDurationSec))
                : Math.round((this.promptDurationMin + this.promptDurationMax) / 2);

            let finalGeneratedPrompt = (parsed.prompt || '').trim();
            const ratioPattern = new RegExp(`\\b${aspectOpt.value.replace(':', '\\s*:\\s*')}\\b`, 'i');
            if (finalGeneratedPrompt && !ratioPattern.test(finalGeneratedPrompt)) {
                finalGeneratedPrompt = `${finalGeneratedPrompt.replace(/[.\s]+$/, '')}. Tỉ lệ khung hình ${aspectOpt.value} (${aspectOpt.promptDesc}).`;
            }

            job.summary = parsed.summary;
            job.recommendedDurationSec = clampedDur;
            job.prompt = finalGeneratedPrompt;
            job.status = 'done';
            job.statusText = `Hoàn tất · ${clampedDur}s · ${aspectOpt.value}`;
            this._cdr.markForCheck();

            // Tự động lưu tệp prompt_video.txt vào cùng thư mục ngay khi tạo xong
            if (job.path) {
                await this.savePromptToFolder(job, true);
            }

            // Nếu thư mục đã có sẵn anh_phac_hoa.* thì nạp lại (tránh tự động vẽ lại tốn thời gian); chỉ tự vẽ khi chưa có và người dùng không tắt tùy chọn vẽ phác họa
            if (!this._promptGenAborted && !job.videoPreviewSafeUrl) {
                if (existingSketch) {
                    const loaded = await this._loadExistingPreviewImage(job, existingSketch);
                    this._cdr.markForCheck();
                    if (!loaded && !job.skipAutoSketch) {
                        await this._generatePreviewSketchForJob(job, false);
                    }
                } else if (!job.skipAutoSketch) {
                    await this._generatePreviewSketchForJob(job, false);
                }
            }
        } catch (err: any) {
            job.status = 'error';
            job.error = err?.message || String(err || 'Lỗi không xác định');
            job.statusText = 'Thất bại';
            this._cdr.markForCheck();
        }
    }

    async onPromptTextBlur(job: FolderPromptResult): Promise<void> {
        if (!job || job.status !== 'done' || !job.prompt?.trim() || !job.path) return;
        await this.savePromptToFolder(job, true);
    }

    async savePromptToFolder(job: FolderPromptResult, silent = false): Promise<void> {
        if (!job?.prompt?.trim() || !job.path || !this._electron?.invoke || job.isSaving) return;
        job.isSaving = true;
        this._cdr.markForCheck();
        try {
            const sep = job.path.includes('\\') ? '\\' : '/';
            const cleanBase = job.path.replace(/[/\\]+$/, '');
            const targetFilePath = job.savedFilePath || `${cleanBase}${sep}prompt_video.txt`;
            const targetFileName = targetFilePath.split(/[/\\]/).pop() || 'prompt_video.txt';
            const res = await this._electron.invoke('workspace:save-text-file', {
                itemPath: targetFilePath,
                content: job.prompt.trim()
            });
            if (res?.success) {
                job.savedFilePath = targetFilePath;
                job.savedFileName = targetFileName;
                if (!silent) {
                    this._toastr.success(`Đã lưu ${targetFileName} vào "${job.name}".`);
                }
                const matchedNode = this._findNodeByPath(this.treeRoots, job.path);
                if (matchedNode?.isDirectory) {
                    await this.loadNodeChildren(matchedNode);
                }
                if (this.selectedNode?.isDirectory) {
                    await this.loadNodeChildren(this.selectedNode);
                    this.currentDirItems = this.selectedNode.children || [];
                }
            } else if (!silent) {
                this._toastr.error(res?.error || 'Không thể lưu tệp prompt.');
            }
        } catch (err: any) {
            if (!silent) {
                this._toastr.error('Lỗi lưu prompt: ' + (err?.message || err));
            }
        } finally {
            job.isSaving = false;
            this._cdr.markForCheck();
        }
    }

    private _detectAspectRatioFromPrompt(prompt: string): string {
        const text = (prompt || '').toLowerCase();
        if (/\b16\s*:\s*9\b/.test(text)) return '16:9';
        if (/\b9\s*:\s*16\b/.test(text)) return '9:16';
        if (/\b3\s*:\s*4\b/.test(text)) return '3:4';
        if (/\b4\s*:\s*3\b/.test(text)) return '4:3';
        if (/\b1\s*:\s*1\b/.test(text)) return '1:1';
        if (/khung hình ngang|video ngang|landscape/.test(text)) return '16:9';
        if (/khung hình vuông/.test(text)) return '1:1';
        if (/khung hình dọc|video dọc|portrait/.test(text)) return '9:16';
        return this.promptAspectRatio || '9:16';
    }

    private _slugifyFilePart(input: string): string {
        return (input || 'video')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .replace(/Đ/g, 'D')
            .replace(/[^a-zA-Z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .toLowerCase()
            .slice(0, 32) || 'video';
    }

    private _inspectAndNormalizeRefImage(
        rawDataUrl: string,
        rawMimeType: string
    ): Promise<{
        dataUrl: string;
        mimeType: string;
        origPixels: number;
        origMinDim: number;
        aspectRatio: number;
    } | null> {
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                const w = img.naturalWidth || img.width || 0;
                const h = img.naturalHeight || img.height || 0;
                if (w <= 0 || h <= 0) {
                    resolve(null);
                    return;
                }
                const origPixels = w * h;
                const origMinDim = Math.min(w, h);
                const origMaxDim = Math.max(w, h);
                const aspectRatio = w / h;

                // Seedance 2.5 r2v yêu cầu tổng số pixel >= 90,000 (an toàn nhất >= 160,000 và cạnh nhỏ >= 320px)
                const needsUpscale = origPixels < 120000 || origMinDim < 320;
                const needsDownscale = origMaxDim > 1920;

                if (!needsUpscale && !needsDownscale) {
                    resolve({
                        dataUrl: rawDataUrl,
                        mimeType: rawMimeType,
                        origPixels,
                        origMinDim,
                        aspectRatio
                    });
                    return;
                }

                try {
                    let scale = 1;
                    if (needsUpscale) {
                        scale = Math.max(320 / origMinDim, Math.sqrt(160000 / origPixels));
                    }
                    if (origMaxDim * scale > 1920) {
                        scale = 1920 / origMaxDim;
                    }
                    const targetW = Math.max(300, Math.round(w * scale));
                    const targetH = Math.max(300, Math.round(h * scale));

                    const canvas = document.createElement('canvas');
                    canvas.width = targetW;
                    canvas.height = targetH;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) {
                        resolve({
                            dataUrl: rawDataUrl,
                            mimeType: rawMimeType,
                            origPixels,
                            origMinDim,
                            aspectRatio
                        });
                        return;
                    }
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = 'high';
                    ctx.drawImage(img, 0, 0, targetW, targetH);
                    const normalizedUrl = canvas.toDataURL('image/jpeg', 0.92);
                    resolve({
                        dataUrl: normalizedUrl,
                        mimeType: 'image/jpeg',
                        origPixels,
                        origMinDim,
                        aspectRatio
                    });
                } catch {
                    resolve({
                        dataUrl: rawDataUrl,
                        mimeType: rawMimeType,
                        origPixels,
                        origMinDim,
                        aspectRatio
                    });
                }
            };
            img.onerror = () => resolve(null);
            img.src = rawDataUrl;
        });
    }

    private async _buildReferenceImagesForJob(job: FolderPromptResult): Promise<any[]> {
        const paths = (job.referenceImagePaths && job.referenceImagePaths.length > 0)
            ? job.referenceImagePaths
            : (job.previewImagePath ? [job.previewImagePath] : []);
        if (!this._electron?.invoke || paths.length === 0) return [];

        const highResRefs: any[] = [];
        const fallbackRefs: any[] = [];

        for (const imgPath of paths) {
            if (highResRefs.length >= 4) break;
            try {
                const prevRes = await this._electron.invoke('workspace:preview-item', { itemPath: imgPath });
                if (!prevRes?.success || !prevRes.dataUrl || !String(prevRes.dataUrl).startsWith('data:image/')) {
                    continue;
                }
                const rawDataUrl = String(prevRes.dataUrl);
                const mimeMatch = rawDataUrl.match(/^data:(image\/[^;]+);base64,/i);
                const rawMimeType = mimeMatch?.[1] || 'image/jpeg';
                const inspected = await this._inspectAndNormalizeRefImage(rawDataUrl, rawMimeType);
                if (!inspected) continue;

                // Bỏ qua các dải ảnh quá dẹt / méo khung hình (tránh bị API từ chối tỷ lệ)
                if (inspected.aspectRatio < 0.4 || inspected.aspectRatio > 2.5) {
                    continue;
                }

                const name = imgPath.split(/[/\\]/).pop() || 'reference.jpg';
                const refObj = {
                    image: {
                        imageBytes: inspected.dataUrl,
                        mimeType: inspected.mimeType
                    },
                    referenceType: 'CHARACTER_REFERENCE',
                    characterName: name
                };

                if (inspected.origPixels >= 90000 && inspected.origMinDim >= 300) {
                    highResRefs.push(refObj);
                } else if (fallbackRefs.length < 4) {
                    fallbackRefs.push(refObj);
                }
            } catch (err) {
                console.warn('[QuickVideo] Bỏ qua ảnh tham chiếu lỗi:', imgPath, err);
            }
        }

        return highResRefs.length > 0 ? highResRefs : fallbackRefs;
    }

    private _resolveFlowAspectRatio(detectedRatio: string): '9:16' | '16:9' {
        const r = String(detectedRatio || '').trim();
        if (r === '16:9' || r === '4:3') return '16:9';
        return '9:16';
    }

    private async _buildFlowVideoInputsForJob(job: FolderPromptResult): Promise<{
        referenceImages: FlowReferenceImageInput[];
        videoSubMode: 'frames' | 'ingredients';
        prompt: string;
    }> {
        const rawPrompt = job.prompt.trim();

        // Ưu tiên 1: Nếu đã có ảnh phác họa (anh_phac_hoa.*) -> dùng làm Start Frame chuẩn xác nhất cho Google Flow (Frames to Video)
        let sketchDataUrl =
            job.previewImageIsGenerated && job.previewImageDataUrl && job.previewImageDataUrl.startsWith('data:image/')
                ? job.previewImageDataUrl
                : '';
        if (!sketchDataUrl && job.previewImagePath && this._electron?.invoke) {
            try {
                const prevRes = await this._electron.invoke('workspace:preview-item', { itemPath: job.previewImagePath });
                if (prevRes?.success && prevRes.dataUrl && String(prevRes.dataUrl).startsWith('data:image/')) {
                    sketchDataUrl = String(prevRes.dataUrl);
                }
            } catch (_) {}
        }

        if (sketchDataUrl) {
            const mimeMatch = sketchDataUrl.match(/^data:(image\/[^;]+);base64,(.+)$/i);
            if (mimeMatch?.[2]) {
                const rawMime = mimeMatch[1] || 'image/jpeg';
                const normalized = await this._inspectAndNormalizeRefImage(sketchDataUrl, rawMime);
                const finalUrl = normalized?.dataUrl || sketchDataUrl;
                const finalMatch = finalUrl.match(/^data:(image\/[^;]+);base64,(.+)$/i);
                if (finalMatch?.[2]) {
                    const startFramePrompt = `Start seamlessly from the exact attached Start Frame image (preserve 100% identical subject, outfit, product geometry/colors/details, and background environment without morphing).\n${rawPrompt}`;
                    return {
                        referenceImages: [
                            {
                                base64: finalMatch[2],
                                mimeType: finalMatch[1] || 'image/jpeg',
                                fileName: job.previewImageName || 'anh_phac_hoa.jpg'
                            }
                        ],
                        videoSubMode: 'frames',
                        prompt: startFramePrompt
                    };
                }
            }
        }

        // Ưu tiên 2: Nếu chưa có ảnh phác họa -> dùng các ảnh tư liệu trong thư mục (san_pham.*, nguoi_mau.*, boi_canh.*) qua chế độ Ingredients
        const refs = await this._buildReferenceImagesForJob(job);
        const flowRefs: FlowReferenceImageInput[] = [];
        for (const ref of refs.slice(0, 3)) {
            const dataUrl = String(ref?.image?.imageBytes || '');
            const m = dataUrl.match(/^data:(image\/[^;]+);base64,(.+)$/i);
            if (m?.[2]) {
                flowRefs.push({
                    base64: m[2],
                    mimeType: m[1] || 'image/jpeg',
                    fileName: ref?.characterName || `ref_${flowRefs.length + 1}.jpg`
                });
            }
        }
        if (flowRefs.length > 0) {
            return {
                referenceImages: flowRefs,
                videoSubMode: 'ingredients',
                prompt: rawPrompt
            };
        }

        return {
            referenceImages: [],
            videoSubMode: 'frames',
            prompt: rawPrompt
        };
    }

    private async _runSingleQuickVideoJob(job: FolderPromptResult, videoModel: string): Promise<void> {
        if (!job?.prompt?.trim()) return;
        const useGoogleFlow = this.isGoogleFlowQuickVideo;
        job.videoStatus = 'generating';
        job.videoError = undefined;
        job.videoStatusText = useGoogleFlow
            ? '[Google Flow] Đang chuẩn bị dựng video trên Web Tools...'
            : `Đang tạo video (${videoModel})...`;
        this._cdr.markForCheck();

        const refreshUiNow = () => {
            this._cdr.markForCheck();
            try {
                this._cdr.detectChanges();
            } catch { /* ignore if view detached */ }
        };

        try {
            const aspectRatio = this._detectAspectRatioFromPrompt(job.prompt);
            let pureBase64 = '';

            if (useGoogleFlow) {
                const flowInputs = await this._buildFlowVideoInputsForJob(job);
                if (this._videoGenAborted) {
                    job.videoStatus = 'idle';
                    job.videoStatusText = '';
                    refreshUiNow();
                    return;
                }

                const flowAspect = this._resolveFlowAspectRatio(aspectRatio);
                const { projectKey, projectName } = this._getFlowProjectMeta(job);
                const savedProj = this._googleFlowService.getSavedProjectInfo(projectKey, projectName);

                const flowRes = await this._enqueueFlowTask(async () => {
                    if (this._videoGenAborted) {
                        throw new Error('Đã hủy tiến trình tạo video.');
                    }
                    return await this._googleFlowService.generateVideo({
                        prompt: flowInputs.prompt,
                        aspectRatio: flowAspect,
                        referenceImages: flowInputs.referenceImages,
                        videoSubMode: flowInputs.videoSubMode,
                        projectKey,
                        projectName,
                        savedProjectUrl: job.flowProjectUrl || savedProj?.url || undefined,
                        onStatus: (message: string) => {
                            if (this._videoGenAborted) return;
                            job.videoStatusText = `[Google Flow] ${message}`;
                            refreshUiNow();
                        },
                        isCancelled: () => this._videoGenAborted
                    });
                });

                if (flowRes?.projectUrl) {
                    job.flowProjectUrl = flowRes.projectUrl;
                }
                if (this._videoGenAborted) {
                    job.videoStatus = 'idle';
                    job.videoStatusText = '';
                    refreshUiNow();
                    return;
                }

                if (flowRes?.localPath && this._electron?.invoke) {
                    job.videoStatusText = '[Google Flow] Đang đọc tệp video đã tải...';
                    refreshUiNow();
                    const readRes = await this._electron.invoke('read-file-base64', { filePath: flowRes.localPath });
                    if (typeof readRes === 'string') {
                        pureBase64 = readRes;
                    } else if (readRes?.base64) {
                        pureBase64 = readRes.base64;
                    } else if (readRes?.data) {
                        pureBase64 = readRes.data;
                    }
                } else if (flowRes?.videoUrl && /^https?:\/\//i.test(flowRes.videoUrl)) {
                    job.videoStatusText = '[Google Flow] Đang tải tệp video về máy...';
                    refreshUiNow();
                    pureBase64 = await this._genaiService.downloadVideoAsBase64(flowRes.videoUrl);
                }

                if (!pureBase64) {
                    throw new Error('Google Flow không trả về dữ liệu video hợp lệ.');
                }
            } else {
                const referenceImages = await this._buildReferenceImagesForJob(job);
                const durationSec = Math.max(
                    this.promptDurationSliderMin,
                    Math.min(
                        this.promptDurationSliderMax,
                        Math.round(job.recommendedDurationSec || this.promptDurationMax || 10)
                    )
                );

                let finalPrompt = job.prompt.trim();
                if (referenceImages.length > 0 && !/@Image\s*1\b/i.test(finalPrompt)) {
                    const refTags = referenceImages.map((_, idx) => `@Image ${idx + 1}`).join(', ');
                    finalPrompt = `Sử dụng chính xác sản phẩm/chủ thể từ ảnh tham chiếu (${refTags}) làm trung tâm video.\n${finalPrompt}`;
                }

                const outMeta: {
                    url?: string | null;
                    duration?: number;
                    onStatus?: (message: string, phase?: 'submitting' | 'polling' | 'downloading') => void;
                } = {
                    onStatus: (message: string) => {
                        if (this._videoGenAborted) return;
                        job.videoStatusText = message;
                        refreshUiNow();
                    }
                };
                const rawResult = await this._genaiService.generateVideoUModelverse(
                    finalPrompt,
                    aspectRatio,
                    referenceImages,
                    durationSec,
                    undefined,
                    videoModel,
                    '720p',
                    outMeta
                );

                if (this._videoGenAborted) return;

                if (typeof rawResult === 'string' && rawResult.trim()) {
                    if (rawResult.startsWith('data:')) {
                        pureBase64 = rawResult.split(',')[1] || '';
                    } else if (/^https?:\/\//i.test(rawResult.trim())) {
                        job.videoStatusText = 'AI đã tạo xong! Đang tải tệp video về máy...';
                        refreshUiNow();
                        pureBase64 = await this._genaiService.downloadVideoAsBase64(rawResult.trim());
                    } else {
                        pureBase64 = rawResult.trim();
                    }
                } else if (outMeta.url && /^https?:\/\//i.test(outMeta.url)) {
                    job.videoStatusText = 'AI đã tạo xong! Đang tải tệp video về máy...';
                    refreshUiNow();
                    pureBase64 = await this._genaiService.downloadVideoAsBase64(outMeta.url);
                }

                if (!pureBase64) {
                    throw new Error('Mì Tôm AI không trả về dữ liệu video hợp lệ.');
                }
            }

            // Lưu video .mp4 vào cùng thư mục
            job.videoStatusText = 'Đang lưu tệp video vào thư mục...';
            refreshUiNow();
            const sep = (job.path || '').includes('\\') ? '\\' : '/';
            const cleanBase = (job.path || '').replace(/[/\\]+$/, '');
            const fileName = `video_${this._slugifyFilePart(job.name)}_${Date.now()}.mp4`;
            const targetVideoPath = `${cleanBase}${sep}${fileName}`;

            const saveRes = await this._electron.invoke('overwrite-file-base64', {
                filePath: targetVideoPath,
                base64: pureBase64
            });
            if (!saveRes?.success) {
                throw new Error(saveRes?.error || 'Không thể lưu tệp video vào thư mục.');
            }

            const normalizedPath = targetVideoPath.replace(/\\/g, '/');
            const mediaUrl = normalizedPath.startsWith('/') ? `media://${normalizedPath}` : `media:///${normalizedPath}`;
            job.videoPath = targetVideoPath;
            job.videoFileName = fileName;
            job.videoPreviewSafeUrl = this._sanitizer.bypassSecurityTrustUrl(mediaUrl);
            job.videoStatus = 'done';
            job.videoStatusText = `Đã tạo xong: ${fileName}`;
            refreshUiNow();

            // Làm mới cây thư mục & bảng danh sách để thấy ngay video vừa tạo
            const matchedNode = this._findNodeByPath(this.treeRoots, job.path);
            if (matchedNode?.isDirectory) {
                await this.loadNodeChildren(matchedNode);
            }
            if (this.selectedNode?.isDirectory) {
                await this.loadNodeChildren(this.selectedNode);
                this.currentDirItems = this.selectedNode.children || [];
                void this._hydrateChildDirectoryVideoStats(this.selectedNode, true);
            }
            refreshUiNow();
        } catch (err: any) {
            if (this._videoGenAborted) {
                job.videoStatus = 'idle';
                job.videoStatusText = '';
                job.videoError = undefined;
                refreshUiNow();
                return;
            }
            job.videoStatus = 'error';
            job.videoError = err?.message || String(err || 'Lỗi tạo video');
            job.videoStatusText = 'Tạo video thất bại';
            this._cdr.markForCheck();
            try { this._cdr.detectChanges(); } catch { /* ignore */ }
        }
    }

    async generateQuickVideoForSingleJob(job: FolderPromptResult): Promise<void> {
        if (!job || job.status !== 'done' || !job.prompt?.trim() || this.isGeneratingQuickVideos || this.isGeneratingPrompts) {
            return;
        }
        const useGoogleFlow = this.isGoogleFlowQuickVideo;
        if (!useGoogleFlow && !this._isMitomAiReadyForQuickVideo()) {
            this._toastr.warning('Vui lòng cấu hình Mì Tôm AI trong Cài đặt tài khoản hoặc bật công tắc Google Flow trước khi tạo video nhanh.');
            return;
        }
        const videoModel = this._genaiService.umodelverseVideoModel || 'doubao-seedance-2-5-260628-global';
        this.isGeneratingQuickVideos = true;
        this._videoGenAborted = false;
        this._cdr.markForCheck();
        let shouldAutoClose = false;
        try {
            await this._runSingleQuickVideoJob(job, videoModel);
            if (!this._videoGenAborted && job.videoStatus === 'done') {
                this._toastr.success(`Đã tạo xong video cho "${job.name}".`);
                const readyPromptJobs = this.promptResults.filter(j => j.status === 'done' && !!j.prompt?.trim());
                if (readyPromptJobs.length > 0 && readyPromptJobs.every(j => j.videoStatus === 'done')) {
                    shouldAutoClose = true;
                }
            } else if (!this._videoGenAborted && job.videoError) {
                this._toastr.error(`Lỗi tạo video "${job.name}": ${job.videoError}`);
            }
        } finally {
            this.isGeneratingQuickVideos = false;
            this._cdr.markForCheck();
            if (shouldAutoClose) {
                this.closePromptDialog();
            }
        }
    }

    async generateQuickVideosForAllPrompts(): Promise<void> {
        if (this.isGeneratingQuickVideos || this.isGeneratingPrompts) return;
        const readyJobs = this.promptResults.filter(j => j.status === 'done' && !!j.prompt?.trim() && j.videoStatus !== 'done');
        if (readyJobs.length === 0) {
            this._toastr.info('Tất cả các mục đã tạo video xong hoặc chưa có prompt sẵn sàng.');
            return;
        }
        const useGoogleFlow = this.isGoogleFlowQuickVideo;
        if (!useGoogleFlow && !this._isMitomAiReadyForQuickVideo()) {
            this._toastr.warning('Vui lòng cấu hình Mì Tôm AI trong Cài đặt tài khoản hoặc bật công tắc Google Flow để tạo video nhanh.');
            return;
        }

        const videoModel = this._genaiService.umodelverseVideoModel || 'doubao-seedance-2-5-260628-global';
        this.isGeneratingQuickVideos = true;
        this._videoGenAborted = false;
        for (const job of readyJobs) {
            job.videoStatus = 'pending';
            job.videoError = undefined;
            job.videoStatusText = useGoogleFlow
                ? '[Google Flow] Đang chờ tới lượt dựng video...'
                : 'Đang chờ trong hàng đợi tạo video...';
        }
        this._cdr.markForCheck();

        let okCount = 0;
        let failCount = 0;
        let shouldAutoClose = false;
        try {
            // Google Flow dùng chung 1 WebView nên chạy tuần tự từng mục; Mì Tôm AI chạy song song tối đa 3 mục
            const maxVideoWorkers = useGoogleFlow ? 1 : Math.min(3, readyJobs.length);
            let cursor = 0;
            const runWorker = async (): Promise<void> => {
                while (cursor < readyJobs.length) {
                    if (this._videoGenAborted) return;
                    const job = readyJobs[cursor++];
                    if (!job) continue;
                    await this._runSingleQuickVideoJob(job, videoModel);
                    if (job.videoStatus === 'done') okCount++;
                    else if (job.videoStatus === 'error') failCount++;
                }
            };
            await Promise.all(Array.from({ length: maxVideoWorkers }, () => runWorker()));
            if (!this._videoGenAborted) {
                if (okCount > 0 && failCount === 0) {
                    this._toastr.success(`Đã tạo xong ${okCount} video và lưu trực tiếp vào từng thư mục!`);
                    shouldAutoClose = true;
                } else if (okCount > 0) {
                    this._toastr.warning(`Hoàn tất ${okCount} video, lỗi ${failCount} mục.`);
                } else if (failCount > 0) {
                    this._toastr.error(
                        useGoogleFlow
                            ? 'Không thể tạo video bằng Google Flow. Vui lòng kiểm tra phiên đăng nhập Google Flow trên Web Tools.'
                            : 'Không thể tạo video. Vui lòng kiểm tra lại cấu hình Mì Tôm AI.'
                    );
                }
            }
        } finally {
            this.isGeneratingQuickVideos = false;
            this._cdr.markForCheck();
            if (shouldAutoClose) {
                this.closePromptDialog();
            }
        }
    }

    async loadFilePreview(node: WorkspaceTreeNode): Promise<void> {
        if (!this._electron?.invoke) return;
        this.isLoadingPreview = true;
        this.previewData = null;
        this.safeMediaUrl = '';
        this._cachedRawMediaUrl = '';
        this.isTextDirty = false;
        this._cdr.markForCheck();

        try {
            const res = await this._electron.invoke('workspace:preview-item', { itemPath: node.path });
            if (res?.success) {
                this.previewData = res;
                if (res.mediaUrl) {
                    this._cachedRawMediaUrl = res.mediaUrl;
                    this.safeMediaUrl = this._sanitizer.bypassSecurityTrustUrl(res.mediaUrl);
                }
                if (res.type === 'text') {
                    this.editableTextContent = res.content || '';
                } else if (res.type === 'video') {
                    const cleanName = (node.name || '')
                        .replace(/\.[^.]+$/, '')
                        .replace(/[_-]+/g, ' ')
                        .trim();
                    this.videoShareTitle = cleanName || node.name;
                    this.videoShareAffiliateLink = this._getSavedVideoAffiliateLink(node.path);
                    if (!this.videoShareDescription) {
                        this.videoShareDescription = `${this.videoShareTitle}\n\n#xuhuong #fyp #reels #shorts #tiktok`;
                    }
                }
            } else {
                this._toastr.warning(res?.error || 'Không thể xem trước tệp này.');
            }
        } catch (err: any) {
            this._toastr.error('Lỗi xem trước tệp: ' + (err?.message || err));
        } finally {
            this.isLoadingPreview = false;
            this._cdr.markForCheck();
        }
    }

    onEditableTextChange(): void {
        this.isTextDirty = true;
    }

    async saveCurrentTextFile(): Promise<void> {
        if (!this.selectedNode || this.selectedNode.isDirectory || !this._electron?.invoke) return;
        this.isSavingText = true;
        this._cdr.markForCheck();

        try {
            const res = await this._electron.invoke('workspace:save-text-file', {
                itemPath: this.selectedNode.path,
                content: this.editableTextContent
            });
            if (res?.success) {
                this.isTextDirty = false;
                this._toastr.success(`Đã lưu tệp "${this.selectedNode.name}".`, 'Lưu thành công');
                await this.refreshSelectedBranch();
            } else {
                this._toastr.error(res?.error || 'Không thể lưu tệp.');
            }
        } catch (err: any) {
            this._toastr.error('Lỗi lưu tệp: ' + (err?.message || err));
        } finally {
            this.isSavingText = false;
            this._cdr.markForCheck();
        }
    }

    async ensureRootExists(node: WorkspaceTreeNode, event?: Event): Promise<void> {
        if (event) event.stopPropagation();
        if (!this._electron?.invoke) return;
        const res = await this._electron.invoke('workspace:ensure-root', { path: node.path });
        if (res?.success) {
            node.exists = true;
            await this.loadNodeChildren(node);
            this._toastr.success(`Đã khởi tạo thư mục: ${node.path}`, 'Thư mục làm việc');
            this._cdr.markForCheck();
        } else {
            this._toastr.error(res?.error || 'Không thể tạo thư mục.');
        }
    }

    collapseAllNodes(): void {
        const collapseRec = (nodes: WorkspaceTreeNode[]) => {
            for (const n of nodes || []) {
                n.expanded = false;
                if (n.children?.length) collapseRec(n.children);
            }
        };
        collapseRec(this.treeRoots);
        this._cdr.markForCheck();
    }

    async refreshSelectedBranch(): Promise<void> {
        if (!this.selectedNode) {
            await this.loadWorkspaceRoots(false);
            return;
        }
        if (this.selectedNode.isDirectory) {
            await this.loadNodeChildren(this.selectedNode);
            this.currentDirItems = this.selectedNode.children || [];
        } else if (this.selectedNode.parentPath) {
            const parent = this._findNodeByPath(this.treeRoots, this.selectedNode.parentPath);
            if (parent) {
                await this.loadNodeChildren(parent);
            }
            await this.loadFilePreview(this.selectedNode);
        }
        this._cdr.markForCheck();
    }

    startCreateFolder(targetNode?: WorkspaceTreeNode, event?: Event): void {
        if (event) event.stopPropagation();
        const baseNode = targetNode || this.selectedNode || this.treeRoots[0];
        if (!baseNode) return;
        const folderNode = baseNode.isDirectory
            ? baseNode
            : (baseNode.parentPath ? this._findNodeByPath(this.treeRoots, baseNode.parentPath) : this.treeRoots[0]);
        if (!folderNode) return;

        this.inlineActionMode = 'create-folder';
        this.inlineActionTargetNode = folderNode;
        this.inlineInputName = '';
        this._cdr.markForCheck();
    }

    startCreateFile(targetNode?: WorkspaceTreeNode, event?: Event): void {
        if (event) event.stopPropagation();
        const baseNode = targetNode || this.selectedNode || this.treeRoots[0];
        if (!baseNode) return;
        const folderNode = baseNode.isDirectory
            ? baseNode
            : (baseNode.parentPath ? this._findNodeByPath(this.treeRoots, baseNode.parentPath) : this.treeRoots[0]);
        if (!folderNode) return;

        this.inlineActionMode = 'create-file';
        this.inlineActionTargetNode = folderNode;
        this.inlineInputName = 'ghi-chu-moi.md';
        this._cdr.markForCheck();
    }

    startRenameNode(node: WorkspaceTreeNode, event?: Event): void {
        if (event) event.stopPropagation();
        if (!node || node.isRoot) return;
        this.inlineActionMode = 'rename';
        this.inlineActionTargetNode = node;
        this.inlineInputName = node.name;
        this._cdr.markForCheck();
    }

    cancelInlineAction(): void {
        this.inlineActionMode = 'none';
        this.inlineActionTargetNode = null;
        this.inlineInputName = '';
        this.isSubmittingInline = false;
        this._cdr.markForCheck();
    }

    async confirmInlineAction(): Promise<void> {
        if (!this._electron?.invoke || !this.inlineActionTargetNode) return;
        const name = (this.inlineInputName || '').trim();
        if (!name) {
            this._toastr.warning('Vui lòng nhập tên hợp lệ.');
            return;
        }

        this.isSubmittingInline = true;
        this._cdr.markForCheck();

        try {
            const target = this.inlineActionTargetNode;
            if (this.inlineActionMode === 'create-folder') {
                const res = await this._electron.invoke('workspace:create-folder', {
                    parentPath: target.path,
                    folderName: name
                });
                if (res?.success) {
                    this._toastr.success(`Đã tạo thư mục "${name}".`);
                    target.expanded = true;
                    await this.loadNodeChildren(target);
                    if (this.selectedNode?.path === target.path) {
                        this.currentDirItems = target.children || [];
                    }
                    this.cancelInlineAction();
                } else {
                    this._toastr.error(res?.error || 'Không thể tạo thư mục.');
                }
            } else if (this.inlineActionMode === 'create-file') {
                const res = await this._electron.invoke('workspace:create-file', {
                    parentPath: target.path,
                    fileName: name,
                    content: ''
                });
                if (res?.success) {
                    this._toastr.success(`Đã tạo tệp "${name}".`);
                    target.expanded = true;
                    await this.loadNodeChildren(target);
                    if (this.selectedNode?.path === target.path) {
                        this.currentDirItems = target.children || [];
                    }
                    const createdNode = (target.children || []).find(c => c.path === res.path);
                    this.cancelInlineAction();
                    if (createdNode) {
                        await this.selectNode(createdNode);
                    }
                } else {
                    this._toastr.error(res?.error || 'Không thể tạo tệp.');
                }
            } else if (this.inlineActionMode === 'rename') {
                const res = await this._electron.invoke('workspace:rename-item', {
                    itemPath: target.path,
                    newName: name
                });
                if (res?.success) {
                    this._toastr.success(`Đã đổi tên thành "${name}".`);
                    const parent = target.parentPath ? this._findNodeByPath(this.treeRoots, target.parentPath) : null;
                    this.cancelInlineAction();
                    if (parent) {
                        await this.loadNodeChildren(parent);
                        if (this.selectedNode?.path === parent.path) {
                            this.currentDirItems = parent.children || [];
                        } else if (this.selectedNode?.path === target.path) {
                            const updated = (parent.children || []).find(c => c.path === res.newPath);
                            if (updated) await this.selectNode(updated);
                        }
                    } else {
                        await this.loadWorkspaceRoots(false);
                    }
                } else {
                    this._toastr.error(res?.error || 'Không thể đổi tên.');
                }
            }
        } finally {
            this.isSubmittingInline = false;
            this._cdr.markForCheck();
        }
    }

    deleteNode(node: WorkspaceTreeNode, event?: Event): void {
        if (event) event.stopPropagation();
        if (!node || node.isRoot || !this._electron?.invoke) return;

        const confirmRef = this._confirmationService.open({
            title: node.isDirectory ? 'Xóa thư mục' : 'Xóa tệp tin',
            message: `Bạn có chắc chắn muốn chuyển "${node.name}" vào thùng rác không?`,
            icon: { name: 'delete_outline', color: 'warn' },
            actions: {
                confirm: { label: 'Xóa' },
                cancel: { label: 'Hủy' }
            },
            dismissible: true
        });

        confirmRef.afterClosed().subscribe(async (result) => {
            if (result !== 'confirmed') return;
            const res = await this._electron.invoke('workspace:delete-item', { itemPath: node.path });
            if (res?.success) {
                this._toastr.success(`Đã xóa "${node.name}".`);
                const parent = node.parentPath ? this._findNodeByPath(this.treeRoots, node.parentPath) : null;
                if (parent) {
                    await this.loadNodeChildren(parent);
                    if (this.selectedNode?.path === node.path) {
                        await this.selectNode(parent);
                    } else if (this.selectedNode?.path === parent.path) {
                        this.currentDirItems = parent.children || [];
                    }
                } else {
                    await this.loadWorkspaceRoots(false);
                }
                this._cdr.markForCheck();
            } else {
                this._toastr.error(res?.error || 'Không thể xóa mục này.');
            }
        });
    }

    async openInOs(node: WorkspaceTreeNode | null, mode: 'open' | 'reveal' = 'open', event?: Event): Promise<void> {
        if (event) event.stopPropagation();
        if (!node || !this._electron?.invoke) return;
        const res = await this._electron.invoke('workspace:open-item', {
            itemPath: node.path,
            mode
        });
        if (!res?.success) {
            this._toastr.warning(res?.error || 'Không thể mở đường dẫn này trên hệ điều hành.');
        }
    }

    async copyPath(pathStr?: string, event?: Event): Promise<void> {
        if (event) event.stopPropagation();
        const target = pathStr || this.selectedNode?.path;
        if (!target) return;
        try {
            await navigator.clipboard.writeText(target);
            this._toastr.info('Đã sao chép đường dẫn vào bộ nhớ tạm.');
        } catch (_) {}
    }

    async addCustomWorkspaceRoot(): Promise<void> {
        if (!this._electron?.invoke) return;
        const res = await this._electron.invoke('workspace:add-custom-root');
        if (res?.success) {
            this._toastr.success('Đã thêm thư mục làm việc vào danh sách quản lý.');
            await this.loadWorkspaceRoots(false);
        }
    }

    async removeCustomWorkspaceRoot(node: WorkspaceTreeNode, event?: Event): Promise<void> {
        if (event) event.stopPropagation();
        if (!node?.isCustomRoot || !this._electron?.invoke) return;
        const res = await this._electron.invoke('workspace:remove-custom-root', { path: node.path });
        if (res?.success) {
            this._toastr.info('Đã gỡ thư mục tùy chỉnh khỏi danh sách (không xóa dữ liệu trên đĩa).');
            await this.loadWorkspaceRoots(true);
        }
    }

    cleanTempFolders(): void {
        if (!this._electron?.invoke) return;
        const confirmRef = this._confirmationService.open({
            title: 'Dọn dẹp thư mục tạm (_temp_*)',
            message: 'Hệ thống sẽ xóa các thư mục phân tích tạm thời (_temp_*) trong Downloads/AI.TYPING để giải phóng dung lượng ổ cứng. Các video chính vẫn được giữ nguyên.',
            icon: { name: 'cleaning_services', color: 'primary' },
            actions: {
                confirm: { label: 'Dọn ngay' },
                cancel: { label: 'Hủy' }
            },
            dismissible: true
        });

        confirmRef.afterClosed().subscribe(async (result) => {
            if (result !== 'confirmed') return;
            const res = await this._electron.invoke('workspace:clean-temp-dirs');
            if (res?.success) {
                this._toastr.success(
                    `Đã dọn ${res.removedCount || 0} thư mục tạm, giải phóng ${this.formatBytes(res.freedBytes || 0)}.`,
                    'Dọn dẹp hoàn tất'
                );
                await this.loadWorkspaceRoots(false);
            } else {
                this._toastr.error(res?.error || 'Lỗi khi dọn thư mục tạm.');
            }
        });
    }

    hasFolderVideo(node: WorkspaceTreeNode | null | undefined): boolean {
        if (!node || !node.isDirectory || node.isRoot) return false;
        return !!(node.hasVideo || (node.videoCount && node.videoCount > 0));
    }

    getFolderVideoBadgeLabel(node: WorkspaceTreeNode): string {
        const genCount = node.generatedVideoCount || 0;
        const total = node.videoCount || 0;
        if (node.hasGeneratedVideo || genCount > 0) {
            return genCount > 1 ? `Đã tạo ${genCount} video` : 'Đã tạo video';
        }
        return total > 1 ? `Đã có ${total} video` : 'Đã có video';
    }

    getFolderVideoTooltip(node: WorkspaceTreeNode): string {
        const genCount = node.generatedVideoCount || 0;
        const total = node.videoCount || 0;
        const latest = node.latestVideoName ? ` — mới nhất: ${node.latestVideoName}` : '';
        if (node.hasGeneratedVideo || genCount > 0) {
            const extra = total > genCount ? ` (tổng ${total} tệp video)` : '';
            return `Thư mục đã tạo được ${genCount || 1} video${latest}${extra}`;
        }
        return `Thư mục đang có ${total} tệp video${latest}`;
    }

    getNodeIcon(node: WorkspaceTreeNode): string {
        if (node.isRoot) return 'folder_special';
        if (node.isDirectory) return node.expanded ? 'folder_open' : 'folder';
        switch (node.category) {
            case 'video': return 'movie';
            case 'audio': return 'audiotrack';
            case 'image': return 'image';
            case 'model3d': return 'view_in_ar';
            case 'code': return 'code';
            case 'document': return 'description';
            case 'database': return 'storage';
            case 'archive': return 'inventory_2';
            default: return 'insert_drive_file';
        }
    }

    getCategoryLabel(category: string): string {
        switch (category) {
            case 'folder': return 'Thư mục';
            case 'video': return 'Video';
            case 'audio': return 'Âm thanh';
            case 'image': return 'Hình ảnh';
            case 'model3d': return 'Mô hình 3D';
            case 'code': return 'Mã nguồn';
            case 'document': return 'Tài liệu';
            case 'database': return 'Cơ sở dữ liệu';
            case 'archive': return 'Tệp nén';
            default: return 'Tệp tin';
        }
    }

    formatBytes(bytes: number): string {
        if (!bytes || bytes <= 0) return '0 B';
        const units = ['B', 'KB', 'MB', 'GB', 'TB'];
        const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
        const val = bytes / Math.pow(1024, i);
        return `${val >= 10 || i === 0 ? Math.round(val) : val.toFixed(1)} ${units[i]}`;
    }

    formatTimeAgo(mtimeMs: number): string {
        if (!mtimeMs || mtimeMs <= 0) return '—';
        const diffSec = Math.max(0, Math.floor((Date.now() - mtimeMs) / 1000));
        if (diffSec < 60) return 'Vừa xong';
        const diffMin = Math.floor(diffSec / 60);
        if (diffMin < 60) return `${diffMin} phút trước`;
        const diffHour = Math.floor(diffMin / 60);
        if (diffHour < 24) return `${diffHour} giờ trước`;
        const diffDay = Math.floor(diffHour / 24);
        if (diffDay < 30) return `${diffDay} ngày trước`;
        const diffMonth = Math.floor(diffDay / 30);
        if (diffMonth < 12) return `${diffMonth} tháng trước`;
        const diffYear = Math.floor(diffDay / 365);
        return `${diffYear} năm trước`;
    }

    trackByPath(_index: number, item: WorkspaceTreeNode): string {
        return item.path;
    }

    // -------------------------------------------------------------------------
    // CÔNG CỤ CHIA SẺ VIDEO (FACEBOOK, TIKTOK, YOUTUBE)
    // -------------------------------------------------------------------------

    getSafeMediaUrl(url?: string): SafeUrl | string {
        if (!url) return '';
        if (this._cachedRawMediaUrl === url && this.safeMediaUrl) {
            return this.safeMediaUrl;
        }
        this._cachedRawMediaUrl = url;
        this.safeMediaUrl = this._sanitizer.bypassSecurityTrustUrl(url);
        return this.safeMediaUrl;
    }

    loadSavedFacebookPages(): void {
        try {
            const savedPages = this._multiAccountService.getItem('fb_pages');
            if (savedPages) {
                this.fbPages = typeof savedPages === 'string' ? JSON.parse(savedPages) : savedPages;
            }
            const savedSelected = this._multiAccountService.getItem('fb_selected_pages');
            if (savedSelected && Array.isArray(this.fbPages) && this.fbPages.length > 0) {
                const parsed = typeof savedSelected === 'string' ? JSON.parse(savedSelected) : savedSelected;
                if (Array.isArray(parsed)) {
                    const validIds = parsed.filter((id: string) => this.fbPages.some(p => p.id === id));
                    this.selectedFbPageIds = validIds.length > 0 ? validIds : [this.fbPages[0].id];
                }
            } else if (Array.isArray(this.fbPages) && this.fbPages.length > 0) {
                this.selectedFbPageIds = [this.fbPages[0].id];
            }
        } catch (_) {}
    }

    get filteredFbPages(): any[] {
        if (!this.searchPageTerm) return this.fbPages || [];
        const term = this.searchPageTerm.toLowerCase();
        return (this.fbPages || []).filter(
            p => (p.name || '').toLowerCase().includes(term) || String(p.id || '').includes(term)
        );
    }

    onSelectedFbPagesChange(ids: string[]): void {
        this.selectedFbPageIds = ids || [];
        if (this.selectedFbPageIds.length > 0) {
            this._multiAccountService.setItem('fb_selected_pages', this.selectedFbPageIds);
        }
        this._cdr.markForCheck();
    }

    getSelectedPageNames(): string {
        if (!this.selectedFbPageIds?.length) return '';
        const selected = (this.fbPages || []).filter(p => this.selectedFbPageIds.includes(p.id));
        return selected.map(p => p.name).join(', ');
    }

    toggleTokenInput(): void {
        this.showTokenInput = !this.showTokenInput;
        this._cdr.markForCheck();
    }

    fetchFacebookPages(): void {
        if (!this.fbTokenInput?.trim()) {
            this._toastr.warning('Vui lòng nhập Access Token Facebook trước khi đồng bộ.');
            return;
        }
        this.isFetchingPages = true;
        this._cdr.markForCheck();

        this._http
            .get(
                `https://graph.facebook.com/v20.0/me/accounts?fields=id,name,access_token,category,picture{url}&access_token=${encodeURIComponent(this.fbTokenInput.trim())}`
            )
            .subscribe({
                next: (res: any) => {
                    if (res?.data?.length > 0) {
                        this.fbPages = res.data;
                        this._multiAccountService.setItem('fb_pages', this.fbPages);
                        if (!this.selectedFbPageIds?.length) {
                            this.selectedFbPageIds = [this.fbPages[0].id];
                            this._multiAccountService.setItem('fb_selected_pages', this.selectedFbPageIds);
                        }
                        this.showTokenInput = false;
                        this._toastr.success(`Đã đồng bộ ${this.fbPages.length} Fanpage thành công.`);
                    } else {
                        this._toastr.warning('Không tìm thấy Fanpage nào hoặc Token không có quyền.');
                    }
                    this.isFetchingPages = false;
                    this._cdr.markForCheck();
                },
                error: () => {
                    this._toastr.error('Lỗi khi lấy danh sách Fanpage. Vui lòng kiểm tra lại Token.');
                    this.isFetchingPages = false;
                    this._cdr.markForCheck();
                }
            });
    }

    insertHashtag(tag: string): void {
        const cur = (this.videoShareDescription || '').trim();
        if (cur.includes(tag)) return;
        this.videoShareDescription = cur ? `${cur} ${tag}` : tag;
        this._cdr.markForCheck();
    }

    private _getSavedVideoAffiliateLink(videoPath: string): string {
        if (!videoPath) return '';
        try {
            const map = this._multiAccountService.getItem('video_affiliate_links') || {};
            const parsed = typeof map === 'string' ? JSON.parse(map) : map;
            return parsed?.[videoPath] || '';
        } catch (_) {
            return '';
        }
    }

    onAffiliateLinkChange(value: string): void {
        this.videoShareAffiliateLink = value || '';
        if (!this.selectedNode?.path) return;
        try {
            const raw = this._multiAccountService.getItem('video_affiliate_links') || {};
            const map = typeof raw === 'string' ? JSON.parse(raw) : { ...raw };
            if (this.videoShareAffiliateLink.trim()) {
                map[this.selectedNode.path] = this.videoShareAffiliateLink.trim();
            } else {
                delete map[this.selectedNode.path];
            }
            this._multiAccountService.setItem('video_affiliate_links', map);
        } catch (_) {}
    }

    formatAffiliateCtaLine(rawLink?: string): string {
        const link = (rawLink ?? this.videoShareAffiliateLink ?? '').trim();
        if (!link) return '';
        const settings = getSettings() || {};
        const affCfg = settings?.affiliate || this._multiAccountService.getItem('affiliate_config') || {};
        const lower = link.toLowerCase();

        let tpl = '';
        if (lower.includes('shopee') || lower.includes('shp.ee')) {
            tpl = affCfg.shopeeCtaTemplate || 'Mua ngay chính hãng trên Shopee tại đây: {link}';
        } else if (lower.includes('lazada')) {
            tpl = affCfg.lazadaCtaTemplate || 'Săn deal Lazada giá hời tại đây: {link}';
        } else if (lower.includes('tiktok')) {
            tpl = affCfg.tiktokCtaTemplate || 'Sản phẩm có trong giỏ hàng góc trái màn hình hoặc tại: {link}';
        } else {
            tpl = 'Mua ngay sản phẩm tại đây: {link}';
        }

        return tpl.includes('{link}') ? tpl.replace(/\{link\}/g, link) : `${tpl} ${link}`;
    }

    insertAffiliateLinkToDescription(): void {
        const link = (this.videoShareAffiliateLink || '').trim();
        if (!link) return;
        const ctaLine = this.formatAffiliateCtaLine(link);
        const cur = (this.videoShareDescription || '').trim();
        if (!cur.includes(link)) {
            this.videoShareDescription = cur ? `${cur}\n\n${ctaLine}` : ctaLine;
            this._toastr.info('Đã chèn Link Affiliate vào nội dung bài đăng.');
            this._cdr.markForCheck();
        }
    }

    private _buildFinalDescriptionWithAffiliate(baseDesc: string): string {
        let desc = (baseDesc || '').trim();
        const affLink = (this.videoShareAffiliateLink || '').trim();
        if (affLink && !desc.includes(affLink)) {
            const ctaLine = this.formatAffiliateCtaLine(affLink);
            desc = desc ? `${desc}\n\n${ctaLine}` : ctaLine;
        }
        return desc;
    }

    async copyShareCaption(): Promise<void> {
        const title = (this.videoShareTitle || '').trim();
        const desc = this._buildFinalDescriptionWithAffiliate(this.videoShareDescription);
        const fullText = [title, desc].filter(Boolean).join('\n\n');
        if (!fullText) {
            this._toastr.warning('Chưa có tiêu đề hoặc nội dung để sao chép.');
            return;
        }
        try {
            await navigator.clipboard.writeText(fullText);
            this._toastr.info('Đã sao chép tiêu đề, nội dung và link Affiliate vào bộ nhớ tạm.');
        } catch (_) {}
    }

    private async _readSelectedVideoBlob(): Promise<{ blob: Blob; fileName: string } | null> {
        if (!this.selectedNode || this.selectedNode.isDirectory) return null;
        let safePath = this.selectedNode.path.replace(/\\/g, '/');
        if (!safePath.startsWith('/')) safePath = '/' + safePath;
        const fileName = this.selectedNode.name || safePath.split('/').pop() || 'video.mp4';

        const candidateUrls = [
            `mediacors://${safePath.replace(/^\/+/, '')}`,
            this.previewData?.mediaUrl || '',
            `file://${safePath}`
        ].filter(Boolean);

        for (const url of candidateUrls) {
            try {
                const response = await fetch(url);
                if (response.ok) {
                    const blob = await response.blob();
                    return { blob, fileName };
                }
            } catch (_) {}
        }
        return null;
    }

    /** Mở Công cụ chỉnh sửa video bằng AI (VideoTimelineDialogComponent) cho tệp video đang chọn */
    async openVideoEditorDialog(): Promise<void> {
        if (!this.selectedNode || this.selectedNode.isDirectory) return;

        try {
            const rawPath = this.selectedNode.path.trim();
            const normalizedPath = rawPath.replace(/\\/g, '/');
            const fileUrl = normalizedPath.startsWith('file://')
                ? normalizedPath
                : `file://${normalizedPath.startsWith('/') ? normalizedPath : '/' + normalizedPath}`;

            const rawMap = this._multiAccountService.getItem('ai_type_workspace_video_uuid_map') || {};
            const videoMap: Record<string, string> = typeof rawMap === 'string' ? JSON.parse(rawMap) : { ...rawMap };
            const existingUuid = videoMap[rawPath] || null;

            let projectData: any = null;
            if (existingUuid) {
                projectData = await this._multiAccountService.getItem('ai_type_video_ready_data_' + existingUuid);
                if (!projectData) {
                    const parts = await this._projectStore.load(null, existingUuid);
                    projectData = parts?.timeline || null;
                }
            }

            // Đo thời lượng và tỷ lệ khung hình thực tế của video
            let actualDuration = 5;
            let detectedAspectRatio: '9:16' | '16:9' = '16:9';
            try {
                if (this._electron?.getMediaDuration) {
                    const durRes = await this._electron.getMediaDuration(fileUrl);
                    if (durRes?.success && durRes.duration > 0) {
                        actualDuration = Math.round(durRes.duration * 10) / 10;
                    }
                }
                const meta = await new Promise<{ duration: number; width: number; height: number }>((resolve) => {
                    const video = document.createElement('video');
                    video.preload = 'metadata';
                    const cleanup = () => {
                        video.onloadedmetadata = null;
                        video.onerror = null;
                        video.src = '';
                        try { video.load(); } catch (_) {}
                    };
                    video.onloadedmetadata = () => {
                        const info = {
                            duration: video.duration || 5,
                            width: video.videoWidth || 1920,
                            height: video.videoHeight || 1080
                        };
                        cleanup();
                        resolve(info);
                    };
                    video.onerror = () => {
                        cleanup();
                        resolve({ duration: actualDuration, width: 1920, height: 1080 });
                    };
                    video.src = this.previewData?.mediaUrl || fileUrl;
                });
                if (actualDuration === 5 && meta.duration > 0) {
                    actualDuration = Math.round(meta.duration * 10) / 10;
                }
                if (meta.height > meta.width) {
                    detectedAspectRatio = '9:16';
                }
            } catch (_) {}

            const targetUuid = existingUuid || uuid.v4();
            if (!existingUuid) {
                videoMap[rawPath] = targetUuid;
                this._multiAccountService.setItem('ai_type_workspace_video_uuid_map', videoMap);
            }

            if (projectData && Array.isArray(projectData.scenes) && projectData.scenes.length > 0) {
                const v0 = projectData.scenes[0]?.videos?.[0];
                if (v0) {
                    v0.videoUrl = fileUrl;
                    if (!v0.duration || v0.duration === 5) {
                        v0.duration = actualDuration;
                        v0.maxDuration = actualDuration;
                    }
                }
            } else {
                projectData = {
                    uuid: targetUuid,
                    aspectRatio: detectedAspectRatio,
                    scenes: [
                        {
                            videos: [
                                {
                                    id: 1,
                                    videoUrl: fileUrl,
                                    duration: actualDuration,
                                    maxDuration: actualDuration
                                }
                            ]
                        }
                    ]
                };
            }

            this._projectStore.save(this.selectedNode.name || null, targetUuid, { timeline: projectData });

            const dialogRef = this._dialog.open(VideoTimelineDialogComponent, {
                width: '100vw',
                maxWidth: '100vw',
                height: '100vh',
                maxHeight: '100vh',
                panelClass: ['custom-timeline-container', 'dialog-no-padding', 'overflow-hidden'],
                data: {
                    uuid: targetUuid,
                    projectData,
                    audioList: [],
                    videoFormat: 'video'
                },
                disableClose: true
            });

            dialogRef.afterClosed().subscribe(() => {
                this.refreshSelectedBranch();
            });
        } catch (err: any) {
            this._toastr.error('Không thể mở trình chỉnh sửa video: ' + (err?.message || err));
        }
    }

    async openPlatformStudio(platform: 'facebook' | 'tiktok' | 'youtube', revealFile = true): Promise<void> {
        const title = (this.videoShareTitle || '').trim();
        let desc = this._buildFinalDescriptionWithAffiliate(this.videoShareDescription);
        if (platform === 'youtube' && this.youtubeIsShorts && !/#shorts/i.test(title) && !/#shorts/i.test(desc)) {
            desc = desc ? `${desc} #Shorts` : '#Shorts';
        }
        const combined = [title, desc].filter(Boolean).join('\n\n');
        if (combined) {
            try {
                await navigator.clipboard.writeText(combined);
            } catch (_) {}
        }

        const studioConfig: Record<'facebook' | 'tiktok' | 'youtube', { name: string; url: string }> = {
            facebook: {
                name: 'Facebook',
                url: 'https://www.facebook.com/reels/create'
            },
            tiktok: {
                name: 'Tiktok',
                url: 'https://www.tiktok.com/tiktokstudio/upload'
            },
            youtube: {
                name: 'YouTube Studio',
                url: 'https://studio.youtube.com'
            }
        };

        const target = studioConfig[platform];
        window.dispatchEvent(
            new CustomEvent('open-web-tool', {
                detail: {
                    name: target.name,
                    url: target.url
                }
            })
        );

        if (revealFile && this.selectedNode) {
            await this.openInOs(this.selectedNode, 'reveal');
        }

        this._toastr.success(
            `Đã mở ${target.name}, sao chép sẵn nội dung bài đăng và hiển thị vị trí tệp video để kéo thả.`,
            'Sẵn sàng đăng Video'
        );
    }

    async submitVideoShare(platform: 'facebook' | 'tiktok' | 'youtube' = this.activeShareTab): Promise<void> {
        if (!this.selectedNode || this.selectedNode.isDirectory) return;

        const title = (this.videoShareTitle || '').trim();
        if (!title) {
            this._toastr.warning('Vui lòng nhập tiêu đề video trước khi đăng.');
            return;
        }

        if (platform === 'facebook' && (!this.selectedFbPageIds || this.selectedFbPageIds.length === 0)) {
            this._toastr.warning('Vui lòng chọn ít nhất 1 Fanpage Facebook hoặc bấm "Mở Facebook Reels" để đăng trực tiếp.');
            return;
        }

        this.isSharingVideo = true;
        this._cdr.markForCheck();

        try {
            const fileData = await this._readSelectedVideoBlob();
            if (!fileData) {
                this._toastr.error('Không thể đọc tệp video từ ổ đĩa.');
                return;
            }

            let delayMinutes = 0;
            if (this.videoShareScheduleTime) {
                const selectedTime = new Date(this.videoShareScheduleTime).getTime();
                delayMinutes = Math.max(0, Math.floor((selectedTime - Date.now()) / 60000));
            }

            const formData = new FormData();
            let finalTitle = title;
            let finalDesc = this._buildFinalDescriptionWithAffiliate(this.videoShareDescription);
            if (platform === 'youtube' && this.youtubeIsShorts && !/#shorts/i.test(finalTitle)) {
                finalTitle = `${finalTitle} #Shorts`;
            }

            formData.append('title', finalTitle);
            formData.append('description', finalDesc || finalTitle);
            if (this.videoShareAffiliateLink?.trim()) {
                formData.append('affiliateLink', this.videoShareAffiliateLink.trim());
            }
            formData.append('platform', platform);
            formData.append('delay_minutes', String(delayMinutes));
            if (this.videoShareScheduleTime) {
                formData.append('scheduleTime', this.videoShareScheduleTime);
            }
            formData.append('file_0', fileData.blob, fileData.fileName);

            let webhookPath = 'share-facebook';
            if (platform === 'facebook') {
                webhookPath = 'share-facebook';
                const selectedPages = (this.fbPages || [])
                    .filter(p => this.selectedFbPageIds.includes(p.id))
                    .map(p => ({
                        id: p.id,
                        name: p.name,
                        access_token: p.access_token
                    }));
                formData.append('pages', JSON.stringify(selectedPages));
            } else if (platform === 'tiktok') {
                webhookPath = 'share-tiktok';
                formData.append('privacy_level', this.tiktokPrivacy);
            } else if (platform === 'youtube') {
                webhookPath = 'share-youtube';
                formData.append('privacyStatus', this.youtubePrivacy);
                formData.append('isShorts', String(this.youtubeIsShorts));
            }

            const platformLabel =
                platform === 'facebook' ? 'Facebook Fanpage' : platform === 'tiktok' ? 'TikTok' : 'YouTube';
            this._toastr.info(
                delayMinutes > 0
                    ? `Đang gửi video lên ${platformLabel} (hẹn đăng sau ${delayMinutes} phút)...`
                    : `Đang tải video lên ${platformLabel} qua n8n...`
            );

            await firstValueFrom(this._n8nService.triggerWebhook(webhookPath, formData));
            this._toastr.success(
                delayMinutes > 0
                    ? `Đã lên lịch đăng video lên ${platformLabel} sau ${delayMinutes} phút.`
                    : `Đã gửi lệnh đăng video lên ${platformLabel} thành công.`
            );
        } catch (err: any) {
            console.error('[submitVideoShare] Error:', err);
            this._toastr.warning(
                'Không thể gửi qua n8n Webhook. Bạn có thể bấm nút "Mở Studio & Kéo thả nhanh" bên cạnh để đăng trực tiếp.',
                'Thông báo'
            );
        } finally {
            this.isSharingVideo = false;
            this._cdr.markForCheck();
        }
    }
}

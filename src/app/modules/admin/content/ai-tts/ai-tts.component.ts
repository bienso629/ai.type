import {
    ChangeDetectorRef,
    Component,
    OnDestroy,
    OnInit,
    ViewEncapsulation,
    AfterViewInit,
    ChangeDetectionStrategy,
} from '@angular/core';
import { Title, DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { BackgroundTaskRegistryService } from 'app/_services/background-task-registry.service';
import { ElectronToolsDispatcherService } from 'app/_services/electron-tools-dispatcher.service';
import { CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import {
    filter,
    interval,
    Subject,
    switchMap,
    take,
    takeUntil,
    debounceTime,
} from 'rxjs';
import { UserService } from 'app/core/user/user.service';
import { HelperService } from 'app/helper.service';
import { ToastrService } from 'ngx-toastr';
import { FuseConfirmationService } from '@fuse/services/confirmation';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { FuseConfigService } from '@fuse/services/config';
import { AppConfig } from 'app/core/config/app.config';
import { User } from 'app/core/user/user.types';
import { CrawlService } from 'app/_services/crawl';
import { RemoveHTMLPipe } from 'app/app.pipe';
import { Clipboard } from '@angular/cdk/clipboard';

import { HttpClient } from '@angular/common/http';
import WaveSurfer from 'wavesurfer.js';
import { MatDialog } from '@angular/material/dialog';
import { VideoTimelineDialogComponent } from './tools/video-timeline-dialog.component';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { ProjectStoreService } from 'app/_services/project-store.service';
import { GenaiService } from 'app/genai.service';
import { MyKeysService } from 'app/_services/mykey';
import { SharedService } from 'app/shared.service';
import { VideoEditorSettingsDialogComponent } from 'app/shared/components/video-editor-settings-dialog/video-editor-settings-dialog.component';
import { ArticlePasswordDialog } from '../ai-writer/tools/article-password-dialog';
import { ArchiveOrgDialogComponent } from './tools/archive-org-dialog.component';
import * as CryptoJS from 'crypto-js';
import {
    tryDecryptWithMasterFallback,
    isMasterKey,
} from 'app/core/auth/crypto.helper';

export interface AudioClip {
    id: string;
    name: string;
    duration: number;
    file?: File;
    url?: SafeUrl | string;
    rawUrl?: string;
    audioFileName?: string;
    username?: string;
    description?: string;
    originalHtml?: string;
    isProcessing?: boolean;
    voice?: string;
    rate?: number; // Thêm mới: Tốc độ (0.5 đến 2.0)
    pitch?: number; // Thêm mới: Cao độ (-20 đến 20)
    prompt?: string;
    localFilePath?: string | null;
    isEditing?: boolean;
    tempDescription?: string;
    // Mô tả hình ảnh của nhịp/phân cảnh (khi nguồn là kịch bản có phân cảnh), không đưa vào giọng đọc
    visualNote?: string;
    // Thời lượng tường minh lấy từ mốc thời gian trong kịch bản (giây)
    scriptDuration?: number;
}

/** Một nhịp lời thoại / phân cảnh sau khi chuẩn hóa kịch bản. */
interface ScreenplayClipSeed {
    name: string;
    description: string;
    visualNote: string;
    scriptDuration: number;
}

import { getSettings } from 'app/_services/user-settings.service';

@Component({
    selector: 'ai-tts',
    styleUrls: ['./ai-tts.component.scss'],
    templateUrl: './ai-tts.component.html',
    encapsulation: ViewEncapsulation.None,
    providers: [CrawlService, MyKeysService],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class Voice2videoComponent implements OnInit, OnDestroy, AfterViewInit {
    config: AppConfig;
    user: User;
    wavesurfer: WaveSurfer;
    settings: any;
    secretKey: any;
    searchAPIKey: any;

    ai: any;
    useImageAI: boolean = false;
    uuid: string = '';

    isAnalyzing: boolean = false; // Biến trạng thái loading cho việc tạo video
    drawerMode: 'over' | 'side' = 'side';
    drawerOpened: boolean = true;

    private readonly STORAGE_CLIPS_KEY = 'ai_type_video_ready_data';
    private readonly STORAGE_AUDIO_KEY = 'ai_type_audio_merger_data';
    private SERVER_AUDIO_URL: string;
    private readonly MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

    projectTitle: string = 'Dự án mới';
    videoProject: any = null; // [MỚI] Biến lưu trữ kịch bản phân cảnh (scenes)
    extraPrompt: string = ''; // [MỚI] Biến lưu trữ prompt người dùng nhập thêm
    videoFormat: string = 'video'; // Biến lưu định dạng tác phẩm
    aspectRatio: string = '16:9'; // [MỚI] Tỉ lệ khung hình
    resolution: string = '720p'; // [MỚI] Độ phân giải video mục tiêu (480p | 720p | 1080p | 4k)
    minDuration: number = 0; // Thời lượng tối thiểu của mỗi cảnh (0 = Không giới hạn dưới, 1..30s)
    maxDuration: number = 0; // Thời lượng tối đa của mỗi cảnh (0 = Tự do, 1..30s)
    attachedVideoFiles: { file?: File; name?: string; base64: string; mimeType: string; url?: string }[] = [];
    styleReferences: { name: string; mimeType: string; url?: string; base64?: string }[] = [];

    // [MỚI] Lưu lại params để dùng cho tính năng "Làm mới" (Reload)
    currentUuid: string | null = null;
    currentName: string | null = null;
    originalArchiveData: any = null; // [MỚI] Lưu lại toàn bộ dữ liệu gốc từ Server

    voiceList: any[] = [
        { id: 'vi-VN-NamMinhNeural', name: 'Nam Minh' },
        { id: 'vi-VN-HoaiMyNeural', name: 'Hoài My' },
        // { id: 'nam-calm', name: 'Nam điềm tĩnh (Server)' },
        // { id: 'nam-cham', name: 'Nam chậm (Server)' },
        // { id: 'nam-nhanh', name: 'Nam nhanh (Server)' },
        // { id: 'nam-truyen-cam', name: 'Nam truyền cảm (Server)' },
        // { id: 'nu-calm', name: 'Nữ điềm tĩnh (Server)' },
        // { id: 'nu-cham', name: 'Nữ chậm (Server)' },
        // { id: 'nu-luu-loat', name: 'Nữ lưu loát (Server)' },
        // { id: 'nu-nhe-nhang', name: 'Nữ nhẹ nhàng (Server)' }
    ];

    isColabConnected: boolean = false;
    isColabPluginActive: boolean = false;
    selectedVoice = 'vi-VN-HoaiMyNeural';
    isDownloadingModel: boolean = false; // Thêm biến này
    isColabConnecting: boolean = false; // Trạng thái đang kết nối Colab GPU

    removeHTML: RemoveHTMLPipe = new RemoveHTMLPipe();
    audioList: AudioClip[] = [];
    isDraggingOver: boolean = false;
    totalDuration: number = 0;

    isGlobalProcessing: boolean = false;
    isCancelled: boolean = false; // Thêm biến này
    isUploadingArchive: boolean = false;
    myvoices: any = [];

    get isVoiceGenerated(): boolean {
        if (
            !this.audioList ||
            this.audioList.length === 0 ||
            this.isGlobalProcessing
        ) {
            return false;
        }
        return this.audioList.every(
            (clip) =>
                !clip.isProcessing &&
                !!(
                    clip.audioFileName ||
                    clip.localFilePath ||
                    clip.url ||
                    clip.rawUrl ||
                    clip.file
                ),
        );
    }

    private _unsubscribeAll: Subject<any> = new Subject<any>();
    private saveSubject = new Subject<string | undefined>();

    get canUseColabGpu(): boolean {
        return this._userService.canAccessPlugins(this.user || this._userService.user);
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

            if ((window as any).electronAPI && (window as any).electronAPI.checkColabGpuStatus) {
                const res = await (window as any).electronAPI.checkColabGpuStatus();
                connected = !!(res && res.is_connected);
                pluginActive = !!(res && res.plugin_active);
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
                    }
                } catch (e) {}
            }

            this.isColabPluginActive = pluginActive;
            this.cd.detectChanges();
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
                    { id: 'omnivoice-yenai', name: 'Yenai' },
                    { id: 'omnivoice-mpsg', name: 'MPSG' }
                ];
            }

            omniVoices.forEach(ov => {
                const existing = this.voiceList.find(v => v.id === ov.id);
                if (!existing) {
                    this.voiceList.push(ov);
                } else {
                    existing.name = ov.name;
                    existing.audioFile = ov.audioFile;
                    existing.refText = ov.refText;
                }
            });
        } else {
            // Khi Colab GPU chưa kích hoạt hoặc tắt, xóa sạch khỏi danh sách chọn
            this.voiceList = this.voiceList.filter(v => !v.id.startsWith('omnivoice-'));
            if (!this.selectedVoice || this.selectedVoice.startsWith('omnivoice-')) {
                this.selectedVoice = 'vi-VN-HoaiMyNeural';
            }
            if (this.audioList && this.audioList.length > 0) {
                this.audioList.forEach(clip => {
                    if (!clip.voice || clip.voice === 'vi-VN-Standard-A' || clip.voice.startsWith('omnivoice-')) {
                        clip.voice = 'vi-VN-HoaiMyNeural';
                    }
                });
            }
        }

        this.cd.detectChanges();
    }

    getMyKeys() {
        this.checkColabStatus();
    }

    cleanupBlobs() {
        this.audioList.forEach((clip) => {
            if (clip.rawUrl && clip.rawUrl.startsWith('blob:')) {
                URL.revokeObjectURL(clip.rawUrl);
            }
        });
    }

    async downloadVoiceModel() {
        if (!(window as any).electron) return;

        this.isDownloadingModel = true;
        this.cd.markForCheck();
        this.toastr.info(
            'Đang kiểm tra và tải Model Yenai. Vui lòng không tắt app...',
            'Hệ thống',
        );

        try {
            await this._taskRegistry.runTask(
                {
                    id: 'tts-model-download',
                    order: 61,
                    title: 'Tải Model giọng Yenai (RVC)',
                    initialMessage: 'Đang kiểm tra và tải Model Yenai...',
                    progressTone: 'indigo',
                },
                async (ctx) => {
                    const res = await (window as any).electron.invoke(
                        'download-rvc-models',
                        {},
                    );
                    if (res.success) {
                        ctx.setProgress(100, 'Đã tải/cập nhật xong Giọng Yenai.');
                        this.toastr.success('Đã tải/cập nhật xong Giọng Yenai!');
                    } else {
                        this.error('Lỗi tải Model: ' + res.error);
                        throw new Error(res.error || 'Lỗi tải Model');
                    }
                },
            );
        } catch (e: any) {
            if (!String(e?.message || '').includes('Lỗi tải Model')) {
                this.error('Ngoại lệ: ' + e.message);
            }
        } finally {
            this.isDownloadingModel = false;
            this.cd.markForCheck();
        }
    }

    // -----------------------------------------------------------------------------------------------------
    // @ CORE TTS LOGIC (CONCURRENT & RETRY)
    // -----------------------------------------------------------------------------------------------------

    // Hàm hỗ trợ đọc thời lượng file Audio bằng HTML5
    // [MỚI] Hàm lấy thời lượng Audio trực tiếp trên Trình duyệt
    private getAudioDuration(blobUrl: string): Promise<number> {
        return new Promise((resolve) => {
            const audio = new Audio(blobUrl);
            audio.onloadedmetadata = () => {
                // Trả về thời lượng dạng giây, làm tròn 2 chữ số thập phân
                resolve(Number(audio.duration.toFixed(2)));
                audio.removeAttribute('src');
            };
            audio.onerror = () => {
                console.warn('Không thể đọc duration từ:', blobUrl);
                resolve(0);
                audio.removeAttribute('src');
            };
        });
    }

    async generateAll() {
        const pendingClips = [...this.audioList];
        if (pendingClips.length === 0) {
            this.toastr.warning('Danh sách phát đang trống.');
            return;
        }

        this.isGlobalProcessing = true;
        this.isCancelled = false;
        this.cd.markForCheck();

        // Không giới hạn số luồng chuyển đổi: có bao nhiêu đoạn thì chạy đồng thời bấy nhiêu đoạn
        const totalClips = pendingClips.length;
        this.toastr.info(
            `Bắt đầu chuyển đổi đồng thời ${totalClips} đoạn thoại...`,
            'System',
        );

        try {
            let doneCount = 0;

            await this._taskRegistry.runTask(
                {
                    id: 'tts-batch-generate',
                    order: 62,
                    title: 'Tạo giọng đọc hàng loạt',
                    subtitle: this.projectTitle ? `Dự án: ${this.projectTitle}` : undefined,
                    initialMessage: `Đang chuyển đổi đồng thời ${totalClips} đoạn thoại...`,
                    progressTone: 'blue',
                    onCancel: () => {
                        this.isCancelled = true;
                        this.cd.markForCheck();
                    },
                },
                async (ctx) => {
                    const tasks = pendingClips.map(async (clip) => {
                        if (this.isCancelled) return;
                        const globalIndex = this.audioList.indexOf(clip);

                        await this.generateAudio(clip, globalIndex);
                        doneCount += 1;

                        const ok = !!(clip.localFilePath || clip.rawUrl || clip.url);
                        ctx.setProgress(
                            Math.round((doneCount / Math.max(1, totalClips)) * 100),
                            ok
                                ? `Đã xong đoạn ${globalIndex >= 0 ? globalIndex + 1 : doneCount} (${doneCount}/${totalClips})...`
                                : `Đang tạo giọng đọc ${doneCount}/${totalClips}...`,
                            [{ label: 'Đã xử lý', value: `${doneCount}/${totalClips}` }],
                        );

                        // Lưu dữ liệu và cập nhật UI ngay khi xong từng đoạn để có thể nghe luôn
                        this.saveToLocal();
                        try {
                            this.cd.detectChanges();
                        } catch (_) {}
                    });

                    await Promise.all(tasks);

                    if (this.isCancelled) {
                        ctx.setMessage(`Đã hủy ở đoạn ${doneCount}/${totalClips}.`, [
                            { label: 'Đã xử lý', value: `${doneCount}/${totalClips}` },
                        ]);
                    } else {
                        ctx.setProgress(100, `Hoàn tất ${totalClips} đoạn thoại.`, [
                            { label: 'Hoàn tất', value: `${doneCount}/${totalClips}` },
                        ]);
                        this.toastr.success('Đã hoàn tất toàn bộ danh sách!');
                        this.update();
                    }
                },
            );
        } catch (err) {
            console.error('Concurrency processing error:', err);
            this.toastr.error('Có lỗi xảy ra trong quá trình xử lý đồng thời.');
        } finally {
            this.isGlobalProcessing = false;
            try {
                this.cd.detectChanges();
            } catch (_) {
                this.cd.markForCheck();
            }
        }
    }

    async uploadToArchiveOrg() {
        if (!this.isVoiceGenerated) {
            this.toastr.warning(
                'Vui lòng tạo xong giọng đọc cho tất cả nội dung trước khi upload.',
            );
            return;
        }

        const dialogRef = this.dialog.open(ArchiveOrgDialogComponent, {
            data: {
                title: this.projectTitle || 'Giọng đọc AI',
                username: this.user?.name || 'AI.Type User',
            },
            width: '520px',
            disableClose: false,
        });

        dialogRef.afterClosed().subscribe(async (credentials: any) => {
            if (!credentials) return;

            this.isUploadingArchive = true;
            this.cd.markForCheck();
            this.toastr.info(
                'Đang kết nối và upload audio lên tài khoản Archive.org...',
                'Archive.org Upload',
            );

            try {
                for (let clip of this.audioList) {
                    if (clip.file && !clip.audioFileName) {
                        clip.isProcessing = true;
                        this.cd.markForCheck();
                        try {
                            const serverFilename =
                                await this.uploadLocalFile(clip);
                            if (serverFilename) {
                                clip.audioFileName = serverFilename;
                                clip.username = this.user?.name || 'anonymous';
                            }
                        } catch (e) {}
                        clip.isProcessing = false;
                        this.cd.markForCheck();
                    }
                }

                const validClips = this.audioList.filter(
                    (c) => c.audioFileName || c.localFilePath || c.rawUrl,
                );
                if (validClips.length === 0) {
                    this.toastr.error('Chưa có file audio hợp lệ để upload.');
                    return;
                }

                const payload = {
                    accessKey: credentials.accessKey,
                    secretKey: credentials.secretKey,
                    title:
                        credentials.title ||
                        this.projectTitle ||
                        'Giọng đọc AI',
                    creator:
                        credentials.creator || this.user?.name || 'AI.Type',
                    collection: credentials.collection || 'opensource_audio',
                    uuid: this.uuid,
                    username: this.user?.name || 'anonymous',
                    clips: validClips.map((c) => ({
                        id: c.id,
                        name: c.name,
                        description: c.description,
                        audioFileName: c.audioFileName,
                        localFilePath: c.localFilePath,
                        duration: c.duration,
                    })),
                };

                if (
                    (window as any).electron &&
                    (window as any).electron.invoke
                ) {
                    const res = await (window as any).electron.invoke(
                        'upload-to-archive-org',
                        payload,
                    );
                    if (res && res.success) {
                        this.toastr.success(
                            `Đã upload thành công ${res.uploadedCount || validClips.length} file lên Archive.org!`,
                            'Thành công',
                        );
                        if (res.itemUrl) {
                            window.open(res.itemUrl, '_blank');
                        }
                    } else {
                        const errMsg =
                            res?.error || 'Không thể upload lên Archive.org.';
                        this.toastr.error(errMsg, 'Upload thất bại');
                    }
                } else {
                    let baseUrl = this.SERVER_AUDIO_URL || '';
                    if (baseUrl && !baseUrl.endsWith('/')) baseUrl += '/';
                    if (baseUrl) {
                        this.http
                            .post(`${baseUrl}upload-archive-org`, payload)
                            .subscribe({
                                next: (res: any) => {
                                    this.toastr.success(
                                        'Upload lên archive.org thành công!',
                                    );
                                    if (res && res.itemUrl) {
                                        window.open(res.itemUrl, '_blank');
                                    }
                                },
                                error: (err) => {
                                    this.toastr.error(
                                        'Lỗi kết nối tới Server Upload Archive.org.',
                                    );
                                },
                            });
                    } else {
                        this.toastr.success(
                            'Khởi tạo yêu cầu upload lên archive.org hoàn tất.',
                        );
                    }
                }
            } catch (error: any) {
                console.error('Archive.org upload error:', error);
                this.toastr.error(
                    'Có lỗi xảy ra khi kết nối và upload lên archive.org.',
                );
            } finally {
                this.isUploadingArchive = false;
                this.cd.markForCheck();
            }
        });
    }

    // Tìm đến hàm generateAudio và sửa lại như sau:
    async generateAudio(clip: AudioClip, globalIndex?: number): Promise<void> {
        return new Promise(async (resolve) => {
            if (!clip.description || !clip.description.trim()) {
                this.toastr.warning(`"${clip.name}" không có nội dung text`);
                resolve();
                return;
            }

            
            const edgeVoicesTemp = ['vi-VN-NamMinhNeural', 'vi-VN-HoaiMyNeural'];
            const clipVoiceTemp = clip.voice || this.selectedVoice;
            const isEdgeVoiceTemp = edgeVoicesTemp.includes(clipVoiceTemp);

            if (!isEdgeVoiceTemp && (!(window as any).electron || !(window as any).electron.invoke)) {
                this.toastr.error('Tính năng này (giọng ngoài Edge TTS) cần chạy trên App Desktop (Electron).');
                resolve();
                return;
            }


            clip.isProcessing = true;
            this.cd.markForCheck();

            const username = this.user?.name || 'anonymous';
            const subPath = `${username}/${this.uuid || 'default'}`;

            // Nếu không truyền globalIndex (ví dụ bấm tạo lẻ từng cái), tự tìm index của nó
            const actualIndex =
                globalIndex !== undefined
                    ? globalIndex
                    : this.audioList.indexOf(clip);
            const prefix = (actualIndex >= 0 ? actualIndex + 1 : 0)
                .toString()
                .padStart(3, '0');
            const slug = this.toSlug(clip.description.substring(0, 50));

            // Lấy thông tin voice của clip (nếu chưa bật/kết nối Colab GPU hoặc không thuộc nhóm-sử-dụng-plugins thì tự động fallback về giọng mặc định)
            let clipVoice = clip.voice || this.selectedVoice;
            if ((clipVoice.startsWith('omnivoice-') || clipVoice === 'omnivoice') && (!this.canUseColabGpu || !this.isColabConnected)) {
                clipVoice = 'vi-VN-HoaiMyNeural';
                clip.voice = clipVoice;
            }
            const edgeVoices = ['vi-VN-NamMinhNeural', 'vi-VN-HoaiMyNeural'];
            const isEdgeVoice = edgeVoices.includes(clipVoice);

            let res: any;

            try {
                const fileSuffix = this.uuid;
                if (isEdgeVoice) {
                    const niceFilename = `${prefix}_${slug}_${fileSuffix}.mp3`;
                    
                    if ((window as any).electron && (window as any).electron.invoke) {
                        const payload = {
                            text: clip.description,
                            voice: clipVoice,
                            rate: clip.rate || 1.0,
                            pitch: clip.pitch || 0,
                            filename: niceFilename,
                            username: subPath,
                        };
                        res = await (window as any).electron.invoke(
                            'tts-generate',
                            payload,
                        );
                    } else {
                        // CHẠY BẰNG BROWSER/CAPACITOR (IPAD/TABLET) THÔNG QUA REST PROXY
                        const rateNum = clip.rate || 1.0;
                        const pitchNum = clip.pitch || 0;
                        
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
                                text: clip.description,
                                voice: clipVoice,
                                rate: rateStr,
                                pitch: pitchStr,
                            }),
                        });

                        const data = await response.json();
                        if (!response.ok || !data.success || !data.audioBase64) {
                            throw new Error(data.message || data.error || 'Lỗi tạo âm thanh qua proxy server.');
                        }

                        // Chuyển Base64 thành Blob Audio
                        const binaryStr = atob(data.audioBase64);
                        const len = binaryStr.length;
                        const bytes = new Uint8Array(len);
                        for (let i = 0; i < len; i++) {
                            bytes[i] = binaryStr.charCodeAt(i);
                        }
                        const blob = new Blob([bytes.buffer], { type: 'audio/mpeg' });
                        const fullUrl = URL.createObjectURL(blob);

                        res = { success: true, url: fullUrl, filePath: niceFilename };
                        clip['localFilePath'] = niceFilename;
                        clip.rawUrl = fullUrl; 
                        clip.url = this.sanitizer.bypassSecurityTrustUrl(fullUrl);
                    }
                } else if (clipVoice.startsWith('omnivoice-') || clipVoice === 'omnivoice') {
                    const niceFilename = `${prefix}_${slug}_${fileSuffix}`;
                    const targetVoiceName = clipVoice.replace('omnivoice-', '');
                    const refAudioName = targetVoiceName.endsWith('.wav') || targetVoiceName.endsWith('.mp3')
                        ? targetVoiceName
                        : `${targetVoiceName}.wav`;
                    const selectedVoiceObj = this.voiceList.find(v => v.id === clipVoice);

                    let settings = getSettings() || {};
                    try {
                    } catch (e) {}
                    const sstUrl = (settings.sst || '').trim().replace(/\/+$/, '');

                    const payload = {
                        text: clip.description,
                        voice_id: targetVoiceName,
                        ref_audio_name: refAudioName,
                        ref_text: clip['ref_text'] || selectedVoiceObj?.refText || '',
                        speed: clip.rate || 1.0,
                        num_step: 16,
                        filename: niceFilename,
                        username: subPath,
                        sst_url: sstUrl,
                    };

                    res = await (window as any).electron.invoke(
                        'tts-type-generate',
                        payload,
                    );
                } else {
                    const selectedVoiceSplit = clipVoice.split('-');
                    const voice_id = selectedVoiceSplit[0];

                    if (clipVoice.indexOf('tts.type.vn') !== -1) {
                        const niceFilename = `${prefix}_${slug}_${fileSuffix}`;
                        const voiceInfo = this.myvoices.filter(
                            (v: any) => v['id'] === voice_id,
                        );

                        if (!voiceInfo || voiceInfo.length === 0)
                            throw new Error(
                                'Không tìm thấy thông tin API Key cho giọng đọc này.',
                            );

                        // Xử lý text để tránh lỗi ở backend khi câu quá ngắn bị cắt nhỏ thêm
                        let safeText = clip.description;
                        if (safeText.length < 150) {
                            safeText = safeText.replace(/[.!?\n]+/g, ', ');
                            safeText = safeText.replace(/,\s*$/, '').trim();
                        }
                        if (!safeText) {
                            safeText = clip.description.trim();
                        }

                        const payload = {
                            text: safeText,
                            voice_id: voiceInfo[0]['id'],
                            key: voiceInfo[0]['api_key'],
                            ref_audio_name: voiceInfo[0]['ref_audio_name'],
                            ref_text: voiceInfo[0]['ref_text'],
                            speed: clip.rate || voiceInfo[0]['speed'] || 1.0,
                            num_step: voiceInfo[0]['num_step'] || 16,
                            filename: niceFilename,
                            username: subPath,
                        };
                        res = await (window as any).electron.invoke(
                            'tts-type-generate',
                            payload,
                        );
                    } else {
                        const niceFilename = `${prefix}_${slug}_ausync_${fileSuffix}`;
                        const voiceInfo = this.myvoices.filter(
                            (v: any) => v['id'] === voice_id,
                        );

                        if (!voiceInfo || voiceInfo.length === 0)
                            throw new Error(
                                'Không tìm thấy thông tin API Key cho giọng đọc này.',
                            );

                        const payload = {
                            text: clip.description,
                            voice_id: voice_id,
                            key: voiceInfo[0]['api_key'],
                            speed: clip.rate || voiceInfo[0]['speed'] || 1.0,
                            filename: niceFilename,
                            username: subPath,
                        };
                        res = await (window as any).electron.invoke(
                            'tts-ausync-generate',
                            payload,
                        );
                    }
                }

                // Xử lý kết quả trả về
                if (res && res.success !== false && !res.error) {
                    const rawPath = res.filePath || res.url || res.result;
                    if (rawPath) {
                        clip['localFilePath'] = rawPath;
                        clip.audioFileName = rawPath.split(/[\\/]/).pop();
                        clip.username = subPath;
                        clip.isProcessing = false;

                        // Nếu res có sẵn fake blob URL từ browser/iPad thì giữ lại, ngược lại load từ electron
                        if (!(window as any).electron && res.url && res.url.startsWith('blob:')) {
                            clip.rawUrl = res.url;
                            clip.url = this.sanitizer.bypassSecurityTrustUrl(res.url);
                        } else {
                            clip.rawUrl = null;
                            await this.loadLocalAudioContent(clip);
                        }

                        if (!this.isGlobalProcessing) {
                            this.playClip(clip);
                            this.toastr.success(
                                `Đã tạo: ${clip.audioFileName}`,
                            );
                            this.update(); // Tự động lưu lên server
                        }
                        this.saveToLocal();
                        try {
                            this.cd.detectChanges();
                        } catch (_) {
                            this.cd.markForCheck();
                        }
                    }
                } else {
                    const errorMsg = res?.error || 'Lỗi không xác định từ API';
                    this.handleTTSError(clip, errorMsg, resolve);
                    return; // Dừng tại đây, hàm handleTTSError sẽ quyết định gọi resolve sau
                }
            } catch (err: any) {
                console.error(`Lỗi cho clip ${clip.name}:`, err.message);
                this.handleTTSError(clip, err.message, resolve);
                return;
            } finally {
                clip.isProcessing = false;
                this.cd.markForCheck();
                resolve();
            }
        });
    }

    async toggleColabGpu(enable: boolean) {
        if (!this.canUseColabGpu) {
            this.isColabPluginActive = false;
            await this.updateColabVoices(false);
            this.toastr.error('Chỉ tài khoản thuộc nhóm "nhóm-sử-dụng-plugins" mới được phép sử dụng Colab GPU.', 'Colab GPU');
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
        if (!this.canUseColabGpu) {
            this.isColabPluginActive = false;
            await this.updateColabVoices(false);
            return;
        }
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
            this.updateColabVoices(false);
            this.isColabConnecting = false;
            this.cd.detectChanges();
        }
    }

    async openColabBridge() {
        if (!this.canUseColabGpu) {
            this.isColabPluginActive = false;
            await this.updateColabVoices(false);
            this.toastr.error('Chỉ tài khoản thuộc nhóm "nhóm-sử-dụng-plugins" mới được phép sử dụng Colab GPU.', 'Colab GPU');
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
                this.updateColabVoices(true);
            } else {
                this.toastr.error(res?.error || 'Không thể khởi tạo GPU Colab. Vui lòng kiểm tra tab Plugins trong Cài đặt.', 'Colab GPU');
                this.updateColabVoices(false);
            }
        } catch (e: any) {
            this.toastr.error('Lỗi kết nối Colab Agent Plugin: ' + (e?.message || e), 'Colab GPU');
            this.updateColabVoices(false);
        } finally {
            this.isColabConnecting = false;
            this.cd.detectChanges();
        }
    }

    async cancelProcessing() {
        this.isCancelled = true;
        this.toastr.warning('Đang dừng quá trình tạo Audio...');
        try {
            if ((window as any).electron) {
                await (window as any).electron.invoke('cancel-tts');
            }
        } catch (err) {}
    }

    // Thêm hàm generateAusyncTTS vào class Voice2videoComponent
    async generateAusyncTTS(clip: AudioClip): Promise<void> {
        if (!(window as any).electron || !(window as any).electron.invoke) {
            this.toastr.error('Cần chạy trên App Desktop.');
            return;
        }

        clip.isProcessing = true;
        this.cd.markForCheck();

        const username = this.user?.name || 'anonymous';
        const subPath = `${username}/${this.uuid || 'default'}`;
        const index = this.audioList.indexOf(clip);
        const prefix = (index >= 0 ? index + 1 : 0).toString().padStart(3, '0');
        const slug = this.toSlug(clip.description.substring(0, 50));
        const niceFilename = `${prefix}_${slug}`;

        const payload = {
            text: clip.description,
            voice_id: clip.voice, // Ví dụ: 1248295
            speed: 1.0,
            filename: niceFilename,
            username: subPath,
        };

        try {
            // Gọi Electron để xử lý chuỗi API phức tạp (POST -> GET -> DOWNLOAD)
            const res = await (window as any).electron.invoke(
                'tts-ausync-generate',
                payload,
            );

            if (res && res.success) {
                clip.audioFileName = res.filePath.split(/[\\/]/).pop();
                clip.username = subPath;
                clip['localFilePath'] = res.filePath;
                clip.rawUrl = null;
                clip.isProcessing = false;

                await this.loadLocalAudioContent(clip);

                if (!this.isGlobalProcessing) {
                    this.playClip(clip);
                }

                this.saveToLocal();
                this.toastr.success(`Đã tải xong: ${clip.audioFileName}`);
            } else {
                this.handleTTSError(clip, res.error || 'Lỗi từ AusyncLab API');
            }
        } catch (err: any) {
            this.handleTTSError(clip, 'Lỗi hệ thống: ' + err.message);
        } finally {
            this.cd.markForCheck();
        }
    }

    async generateEdgeTTSLocal(clip: AudioClip): Promise<void> {
        clip.isProcessing = true;
        this.cd.markForCheck();

        const username = this.user?.name || 'anonymous';
        const subPath = `${username}/${this.uuid || 'default'}`;
        const index = this.audioList.indexOf(clip);
        const prefix = (index >= 0 ? index + 1 : 0).toString().padStart(3, '0');
        const shortText = clip.description.substring(0, 50);
        const slug = this.toSlug(shortText);

        const niceFilename = `${prefix}_${slug}.mp3`;

        const payload = {
            text: clip.description,
            voice: clip.voice || this.selectedVoice, // Lấy đúng giọng trên giao diện (Nam Minh/Hoài My)
            rate: clip.rate || 1.0,
            pitch: clip.pitch || 0,
            filename: niceFilename,
            username: subPath,
        };

        try {
            if ((window as any).electron && (window as any).electron.invoke) {
                // BƯỚC 1: SINH AUDIO GỐC (EDGE TTS) + FILE .VTT
                const ttsRes = await (window as any).electron.invoke(
                    'tts-generate',
                    payload,
                );

                if (ttsRes && ttsRes.success) {
                    clip.audioFileName = ttsRes.filePath.split(/[\\/]/).pop();
                    clip.username = subPath;
                    clip['localFilePath'] = ttsRes.filePath;
                    clip.rawUrl = null;
                    clip.isProcessing = false;

                    await this.loadLocalAudioContent(clip);

                    if (!this.isGlobalProcessing) {
                        this.playClip(clip);
                    }

                    this.saveToLocal();
                    this.toastr.success(`Đã tạo: ${clip.audioFileName}`);
                } else {
                    this.handleTTSError(
                        clip,
                        ttsRes.error || 'Lỗi tạo giọng đọc gốc.',
                    );
                }
            } else {
                // CHẠY TRÊN BROWSER / CAPACITOR (IPAD)
                const rateNum = clip.rate || 1.0;
                const pitchNum = clip.pitch || 0;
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
                        text: clip.description,
                        voice: clip.voice || this.selectedVoice,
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

                clip.audioFileName = niceFilename;
                clip.username = subPath;
                clip['localFilePath'] = niceFilename;
                clip.rawUrl = fullUrl;
                clip.url = this.sanitizer.bypassSecurityTrustUrl(fullUrl);
                clip.isProcessing = false;

                if (!this.isGlobalProcessing) {
                    this.playClip(clip);
                }

                this.saveToLocal();
                this.toastr.success(`Đã tạo: ${clip.audioFileName}`);
            }
        } catch (err: any) {
            console.error(err);
            this.handleTTSError(clip, 'Lỗi hệ thống: ' + err.message);
        } finally {
            this.cd.markForCheck();
        }
    }

    // =====================================================================
    // [MỚI] HÀM KIỂM TRA VÀ GỌI RVC RIÊNG LẺ
    // =====================================================================
    async applyRvcToClip(clip: AudioClip) {
        if (!(window as any).electron || !(window as any).electron.invoke) {
            this.toastr.error(
                'Tính năng này chỉ hoạt động trên ứng dụng Desktop.',
            );
            return;
        }

        clip.isProcessing = true;
        this.cd.markForCheck();

        try {
            // 1. NẾU CHƯA CÓ FILE GỐC -> Gọi AI sinh Audio nháp trước
            if (!clip['localFilePath'] || !clip.url) {
                this.toastr.info(`Đang tạo audio cho: ${clip.name}...`);
                await this.generateAudio(clip);

                // Nếu gọi xong mà vẫn không sinh ra được file (do lỗi mạng/API) thì dừng
                if (!clip['localFilePath']) {
                    throw new Error('Không thể tạo audio gốc để xử lý RVC.');
                }
            }

            // 2. BẮT ĐẦU QUÁ TRÌNH CLONE GIỌNG RVC
            this.toastr.info('Đang biến đổi qua RVC AI...', 'Hệ thống');

            const inputPath = clip['localFilePath'];
            // GHI ĐÈ THẲNG TÊN GỐC (chỉ đổi đuôi thành .wav cho chuẩn RVC)
            const outputPath = inputPath.replace(/\.(mp3|wav)$/i, `.wav`);

            // ĐƯỜNG DẪN MODEL (Tùy chỉnh model của bạn tại đây)
            const envPath = inputPath.split('ai.type')[0];
            const pthPath = `${envPath}ai.type\\data\\models\\muaphosaigon\\muaphosaigon_3700e_18500s.pth`;
            const indexPath = `${envPath}ai.type\\data\\models\\muaphosaigon\\added_IVF44_Flat_nprobe_1_muaphosaigon_v2.index`;

            // Giữ nguyên Tone mặc định
            const finalPitch = clip.pitch || 0;

            const data = {
                inputAudio: inputPath,
                outputAudio: outputPath,
                pitch: finalPitch,
                pthPath: pthPath,
                indexPath: indexPath,
            };

            // 3. GỌI API PYTHON ĐỂ CLONE
            const rvcRes = await (window as any).electron.invoke(
                'apply-rvc',
                data,
            );

            if (rvcRes && rvcRes.success) {
                // 4. CẬP NHẬT FILE MỚI VÀO GIAO DIỆN
                clip['localFilePath'] = outputPath;
                clip.audioFileName = outputPath.split(/[\\/]/).pop();
                clip.rawUrl = null; // Bắt buộc set null để WaveSurfer xóa đệm cũ

                await this.loadLocalAudioContent(clip);
                this.saveToLocal();
                this.toastr.success(`Đã đổi giọng thành công!`);

                if (!this.isGlobalProcessing) {
                    this.playClip(clip);
                }
            } else {
                throw new Error(
                    rvcRes?.error || 'Lỗi không xác định từ RVC Engine',
                );
            }
        } catch (err: any) {
            console.error(err);
            this.toastr.error('Lỗi RVC: ' + err.message);
        } finally {
            clip.isProcessing = false;
            this.cd.markForCheck();
        }
    }

    /**
     * Xác định URL proxy TTS theo server mà tài khoản đang dùng (nguyên tắc:
     * tài khoản dùng server nào thì gọi server đó). Thứ tự ưu tiên:
     * 1. server của session/tài khoản hiện tại (multiAccount -> UserService)
     * 2. fallback 'vn.s3' (domain công khai, thay cho hard-code apiv1 cũ)
     * Vẫn hỗ trợ iPad Capacitor vì trả về domain công khai, không phải localhost.
     */
    private resolveTtsProxyUrl(): string {
        const apiMap = this.config?.settings?.api || {};
        const sessionUser: any = this.multiAccountService.getItem('user') || this._userService.user || this.user;
        const candidate =
            (sessionUser?.server && apiMap[sessionUser.server])
                ? sessionUser.server
                : ((this._userService.user?.server && apiMap[this._userService.user.server])
                    ? this._userService.user.server
                    : 'vn.s3');
        return `${apiMap[candidate] || apiMap['vn.s3'] || 'https://apiv3.type.vn/v1'}/tts/generate`;
    }

    private handleTTSError(
        clip: AudioClip,
        errorMessage: string,
        resolveCallback?: () => void,
    ) {
        clip.isProcessing = false;

        // Reset properties to ensure it doesn't look like it's done if it failed
        clip.localFilePath = null;
        clip.audioFileName = null;
        clip.url = null;
        clip.rawUrl = null;
        clip.duration = 0;

        this.calculateTotalDuration();
        this.cd.markForCheck();

        // Hiển thị thông báo lỗi lên góc phải màn hình cho người dùng biết
        this.toastr.error(
            `Lỗi khi tạo "${clip.name}": ${errorMessage}`,
            'Thất bại',
        );

        if (resolveCallback) resolveCallback();
    }

    // -----------------------------------------------------------------------------------------------------
    // @ STORAGE & LEGACY SERVER MERGE
    // -----------------------------------------------------------------------------------------------------
    onInputChanged() {
        this.saveSubject.next(undefined);
    }

    saveToLocal(currentUuid?: string): Promise<void> {
        // Ưu tiên dùng uuid truyền vào, nếu không thì dùng uuid hiện tại của component
        const targetUuid = currentUuid || this.uuid;
        if (!targetUuid) return Promise.resolve();

        // 1. GOM DỮ LIỆU VÀ LƯU AUDIO LIST
        const dataToSave = {
            uuid: targetUuid,
            title: this.projectTitle,
            extraPrompt: this.extraPrompt,
            videoFormat: this.videoFormat,
            aspectRatio: this.aspectRatio,
            resolution: this.resolution,
            minDuration: this.minDuration,
            maxDuration: this.maxDuration,
            styleReferences: this.styleReferences,
            clips: this.audioList.map((clip) => ({
                id: clip.id,
                name: clip.name,
                description: clip.description,
                voice: clip.voice,
                rate: clip.rate || 1.0,
                pitch: clip.pitch || 0,
                duration: clip.duration,
                audioFileName: clip.audioFileName,
                username: clip.username,
                prompt: clip.prompt,
                localFilePath: clip['localFilePath'] || null,
                visualNote: clip.visualNote || '',
                scriptDuration: clip.scriptDuration || 0,
            })),
        };

        // 2. [MỚI] ĐỒNG BỘ CẤU HÌNH VÀO VIDEO TIMELINE (SCENES) NẾU CÓ DỮ LIỆU
        if (this.videoProject) {
            this.videoProject.aspectRatio = this.aspectRatio || '16:9';
            this.videoProject.resolution = this.resolution || '720p';
            this.videoProject.minDuration = this.minDuration;
            this.videoProject.maxDuration = this.maxDuration;
            this.videoProject.styleReferences = this.styleReferences;
        }

        // Lưu cấu trúc dự án xuống đĩa qua project-store (không nhét vào session IndexedDB)
        return this.projectStore.save(this.currentName || null, targetUuid, {
            meta: dataToSave,
            timeline: this.videoProject
                ? Object.assign(
                      {},
                      this.multiAccountService.getItem(
                          `ai_type_video_ready_data_${targetUuid}`,
                      ) || {},
                      this.videoProject,
                      {
                          aspectRatio: this.aspectRatio || '16:9',
                          resolution: this.resolution || '720p',
                          minDuration: this.minDuration,
                          maxDuration: this.maxDuration,
                          styleReferences: this.styleReferences,
                      },
                  )
                : null,
        });
    }

    loadAudiosFromLocal(currentUuid: string): boolean {
        if (!currentUuid) return false;

        // Ưu tiên đọc từ đĩa (project-store); nếu chưa có thì dùng session
        const storageKey = `${this.STORAGE_AUDIO_KEY}_${currentUuid}`;
        const parsed =
            this.multiAccountService.getItem(storageKey) ||
            this._diskProjectCache?.meta ||
            this._diskProjectCache ||
            null;

        if (parsed) {
            try {
                if (parsed.title) {
                    this.projectTitle = parsed.title;
                }

                if (parsed.uuid) {
                    this.uuid = parsed.uuid;
                }

                if (parsed.extraPrompt !== undefined) {
                    this.extraPrompt = parsed.extraPrompt;
                }

                if (parsed.videoFormat !== undefined) {
                    this.videoFormat = parsed.videoFormat;
                }

                if (parsed.aspectRatio !== undefined) {
                    this.aspectRatio = parsed.aspectRatio;
                }

                if (parsed.resolution !== undefined) {
                    this.resolution = parsed.resolution;
                }

                if (parsed.minDuration !== undefined) {
                    const parsedMin = Number(parsed.minDuration);
                    this.minDuration = Number.isFinite(parsedMin)
                        ? Math.max(0, Math.min(30, Math.round(parsedMin)))
                        : 0;
                }

                if (parsed.maxDuration !== undefined) {
                    const parsedDur = Number(parsed.maxDuration);
                    this.maxDuration = Number.isFinite(parsedDur)
                        ? Math.max(0, Math.min(30, Math.round(parsedDur)))
                        : 0;
                }
                if (this.maxDuration > 0 && this.minDuration > this.maxDuration) {
                    this.minDuration = this.maxDuration;
                }

                if (Array.isArray(parsed.styleReferences)) {
                    this.styleReferences = parsed.styleReferences.filter(
                        (s: any) => s && (s.url || s.base64),
                    );
                    if (this.styleReferences.length > 0 && this.attachedVideoFiles.length === 0) {
                        this.attachedVideoFiles = this.styleReferences.map((s) => ({
                            name: s.name || 'style_reference.png',
                            mimeType: s.mimeType || 'image/png',
                            url: s.url,
                            base64: s.base64 || '',
                        }));
                    }
                }

                const clips = parsed.clips || [];
                if (Array.isArray(clips) && clips.length > 0) {
                    this.restoreClips(clips);

                    if (parsed.autoTriggerAction) {
                        const autoAction = parsed.autoTriggerAction;
                        delete parsed.autoTriggerAction;
                        this.multiAccountService.setItem(storageKey, parsed);

                        if (autoAction === 'create') {
                            setTimeout(() => {
                                this.createVideo();
                            }, 600);
                        } else if (
                            autoAction === 'script' &&
                            this.videoProject
                        ) {
                            setTimeout(() => {
                                this.openTimelineDialog(this.videoProject);
                            }, 600);
                        }
                    }

                    return true;
                }
            } catch (e) {
                console.error('Lỗi khi khôi phục Audio Clips:', e);
                return false;
            }
        }
        return false;
    }

    loadClipsFromLocal(currentUuid?: string): boolean {
        if (!currentUuid) return false;

        const storageKey = `${this.STORAGE_CLIPS_KEY}_${currentUuid}`;
        const videoProject = this.multiAccountService.getItem(storageKey);

        if (videoProject) {
            try {
                // Kiểm tra xem project có dữ liệu scenes thực tế không
                if (videoProject.scenes && videoProject.scenes.length > 0) {
                    this.videoProject = videoProject; // [MỚI] Gán vào biến class
                    return true;
                }
            } catch (e) {
                console.error('Dữ liệu video cũ bị lỗi:', e);
                return false;
            }
        }
        return false;
    }

    restoreClips(clips: any[]) {
        // Dự án cũ được tạo từ kịch bản phân cảnh nhưng bị tách thô theo từng đoạn văn (Caption, tiêu đề CẢNH,
        // nhãn VOICEOVER...) và CHƯA tạo giọng đọc: tự động chuẩn hóa lại thành đúng các nhịp lời thoại của kịch bản.
        const alreadyNormalized = clips.some(
            (c: any) => !!c?.visualNote || Number(c?.scriptDuration) > 0,
        );
        const hasAnyAudio = clips.some(
            (c: any) => !!c?.audioFileName || !!c?.localFilePath,
        );
        if (!alreadyNormalized && !hasAnyAudio && clips.length > 1) {
            const rawTexts = clips.map((c: any) => {
                const raw = String(c?.description || c?.name || '');
                const doc = new DOMParser().parseFromString(raw, 'text/html');
                return doc.documentElement.textContent || raw;
            });
            const seeds = this.normalizeScreenplayParagraphs(rawTexts);
            if (seeds && seeds.length > 0 && seeds.length < clips.length) {
                const template = clips[0] || {};
                clips = seeds.map((seed) => ({
                    id: this.generateId(),
                    name: seed.name,
                    description: seed.description,
                    visualNote: seed.visualNote,
                    scriptDuration: seed.scriptDuration,
                    duration: 0,
                    voice: template.voice || 'vi-VN-NamMinhNeural',
                    rate: template.rate || 1.0,
                    pitch: template.pitch || 0,
                    prompt: template.prompt || '',
                    username: template.username,
                }));
                setTimeout(() => {
                    this.saveToLocal();
                }, 0);
            }
        }

        this.audioList = clips.map((item: any) => {
            // Dự án tạo từ luồng Tạo video hàng loạt trước đây bị gán nhầm video prompt vào clip.prompt
            // khiến giao diện hiện thừa nút "Tạo ảnh từ Prompt" (Dreamina)
            if (String(item?.id || '').startsWith('batch_') && item.prompt) {
                item.prompt = '';
            }
            if (item.description) {
                const doc = new DOMParser().parseFromString(
                    item.description,
                    'text/html',
                );
                item.description =
                    doc.documentElement.textContent || item.description;
            }
            if (item.name) {
                const doc = new DOMParser().parseFromString(
                    item.name,
                    'text/html',
                );
                item.name = doc.documentElement.textContent || item.name;
            }

            let restoredUrl = null;
            let restoredRawUrl = null;

            const offlineVoices = ['vi-VN-NamMinhNeural', 'vi-VN-HoaiMyNeural'];
            const offlineKeywords = ['ausync', 'tts.type.vn'];
            const isOfflineVoice =
                (item.voice && offlineVoices.includes(item.voice)) ||
                (item.voice &&
                    offlineKeywords.some((k) => item.voice.includes(k))) ||
                (item.audioFileName &&
                    offlineKeywords.some((k) =>
                        item.audioFileName.includes(k),
                    ));

            // Khởi tạo đối tượng mới trước để có thể truyền vào loadLocalAudioContent
            let voiceToUse = item.voice;
            if (!voiceToUse || voiceToUse === 'vi-VN-Standard-A' || ((voiceToUse.startsWith('omnivoice-') || voiceToUse === 'omnivoice') && (!this.canUseColabGpu || !this.isColabConnected))) {
                voiceToUse = 'vi-VN-HoaiMyNeural';
            }

            const newItem = {
                ...item,
                voice: voiceToUse,
                file: null,
                url: null,
                rawUrl: null,
                isProcessing: false,
            };

            if (item.audioFileName) {
                // [CẬP NHẬT TRỌNG TÂM]: Kiểm tra localFilePath ĐẦU TIÊN
                if (item.localFilePath || isOfflineVoice) {
                    // NẾU CÓ localFilePath (C:\...) HOẶC LÀ GIỌNG EDGE TTS
                    // => ĐÂY LÀ FILE ĐANG NẰM Ở Ổ CỨNG, BẮT BUỘC ĐỌC TỪ LOCAL

                    setTimeout(() => {
                        this.loadLocalAudioContent(newItem);
                    }, 100);
                } else {
                    // CHỈ KHI NÀO KHÔNG CÓ localFilePath THÌ MỚI GẮN LINK SERVER
                    let userFolder =
                        item.username || this.user?.name || 'anonymous';
                    let baseUrl = this.SERVER_AUDIO_URL || '';
                    if (baseUrl && !baseUrl.endsWith('/')) baseUrl += '/';

                    if (baseUrl) {
                        const fullUrl = `${baseUrl}${userFolder}/${item.audioFileName}`;
                        restoredRawUrl = fullUrl;
                        restoredUrl =
                            this.sanitizer.bypassSecurityTrustUrl(fullUrl);
                    }
                }
            }

            newItem.file = null;
            newItem.url = restoredUrl;
            newItem.rawUrl = restoredRawUrl;
            newItem.isProcessing = false;

            return newItem;
        });

        this.calculateTotalDuration();
        this.syncSettingsFromFirst(); // [MỚI] Tự động đồng bộ cài đặt từ clip đầu tiên
        this.cd.markForCheck();

        // Tự động quét các file ở dưới local để map nếu có sẵn
        setTimeout(() => {
            this.scanAndAttachLocalFiles();
        }, 300);
    }

    // Hàm trung gian: Kiểm tra file tồn tại trên ổ cứng -> Gán trực tiếp file:/// protocol vào Clip

    async loadLocalAudioContent(
        clip: AudioClip,
        retryCount = 0,
    ): Promise<boolean> {
        if (!(window as any).electron) return false;

        let filePath = clip['localFilePath'];
        if (!filePath) return false;

        try {
            // Kiểm tra xem tệp tin cục bộ có thực sự tồn tại trên ổ cứng hay không
            const result = await (window as any).electron.invoke(
                'check-local-file-exists',
                {
                    path: filePath,
                    filename: clip.audioFileName,
                    username: this.user?.name || 'admin',
                    targetUuid: this.uuid,
                },
            );

            if (result && result.exists) {
                // Luôn sử dụng absolute path trả về từ backend (result.path)
                let cleanPath = result.path.replace(/\\/g, '/');
                if (cleanPath.startsWith('file:///')) {
                    cleanPath = cleanPath.slice(8);
                } else if (cleanPath.startsWith('file://')) {
                    cleanPath = cleanPath.slice(7);
                }

                // Dùng protocol media:// để không bị Chromium chặn
                const fileUrl = cleanPath.startsWith('/')
                    ? `media://${cleanPath}`
                    : `media:///${cleanPath}`;

                // Nếu clip đã được gán đúng URL này rồi, không cần gán lại hay đo lại duration (tránh nhấp nháy WaveSurfer)
                if (clip.rawUrl === fileUrl) {
                    return true;
                }

                clip.rawUrl = fileUrl;
                clip.url = this.sanitizer.bypassSecurityTrustUrl(fileUrl);
                // Cập nhật UI ngay để nút nghe và trạng thái hoàn tất hiển thị tức thì trước khi đo duration
                try {
                    this.cd.detectChanges();
                } catch (_) {
                    this.cd.markForCheck();
                }

                // ==========================================
                // [MỚI] ĐO VÀ CẬP NHẬT DURATION NGAY LẬP TỨC
                // ==========================================
                // Luôn cập nhật lại duration với file mới nhất từ ổ cứng
                clip.duration = await this.getAudioDuration(fileUrl);
                this.calculateTotalDuration(); // Cập nhật ngay tổng thời gian của toàn project
                try {
                    this.cd.detectChanges();
                } catch (_) {
                    this.cd.markForCheck();
                }
                // ==========================================

                return true;
            } else {
                if (retryCount < 3) {
                    console.warn(`Chưa thấy file, thử lại sau 500ms...`);
                    await new Promise((r) => setTimeout(r, 500));
                    return this.loadLocalAudioContent(clip, retryCount + 1);
                } else {
                    // Báo lỗi cho người dùng và reset trạng thái file để có thể tạo lại
                    clip['localFilePath'] = null;
                    clip.audioFileName = null;
                    clip.url = null;
                    clip.rawUrl = null;
                    clip.duration = 0;
                    if (this.wavesurfer) {
                        this.wavesurfer.empty();
                    }
                    this.calculateTotalDuration();
                    this.cd.markForCheck();
                    this.saveToLocal(); // [QUAN TRỌNG] Lưu lại trạng thái vào local để không bị lặp lại lỗi khi F5
                    this.toastr.warning(
                        `File audio của đoạn "${clip.name}" không tồn tại trên máy. Vui lòng tạo lại!`,
                        'Lỗi File',
                    );
                    return false;
                }
            }
        } catch (e) {
            console.error('Lỗi load local file:', e);
            if (retryCount < 3) {
                console.warn(`Lỗi đọc file, thử lại sau 500ms...`);
                await new Promise((r) => setTimeout(r, 500));
                return this.loadLocalAudioContent(clip, retryCount + 1);
            } else {
                // Xử lý lỗi catch tương tự để người dùng biết
                clip['localFilePath'] = null;
                clip.audioFileName = null;
                clip.url = null;
                clip.rawUrl = null;
                clip.duration = 0;
                if (this.wavesurfer) {
                    this.wavesurfer.empty();
                }
                this.calculateTotalDuration();
                this.cd.markForCheck();
                this.saveToLocal(); // [QUAN TRỌNG] Lưu lại trạng thái vào local
                this.toastr.warning(
                    `File audio của đoạn "${clip.name}" bị lỗi hoặc không tồn tại.`,
                    'Lỗi File',
                );
                return false;
            }
        }
    }

    async scanAndAttachLocalFiles() {
        if (!(window as any).electron) return;

        let modified = false;
        const baseUsername = this.user?.name || 'anonymous';
        const projectSubPath = `${baseUsername}/${this.uuid || 'default'}`;

        for (let i = 0; i < this.audioList.length; i++) {
            const clip = this.audioList[i];

            // Bỏ qua nếu đã tải hoặc file thực tế
            if (
                clip['localFilePath'] ||
                clip.file ||
                (clip.rawUrl && clip.rawUrl.startsWith('blob:'))
            )
                continue;

            let possibleFilenames = [];
            if (clip.audioFileName) {
                possibleFilenames.push(clip.audioFileName);
            } else if (clip.description && clip.description.trim() !== '') {
                // Tạo guess
                const prefix = (i >= 0 ? i + 1 : 0).toString().padStart(3, '0');
                const shortText = clip.description.substring(0, 50);
                const slug = this.toSlug(shortText);

                possibleFilenames.push(`${prefix}_${slug}.mp3`);
                possibleFilenames.push(`${prefix}_${slug}.wav`);
                possibleFilenames.push(`${prefix}_${slug}_ausync.mp3`);
                possibleFilenames.push(`${prefix}_${slug}_ausync.wav`);
            }

            for (const fname of possibleFilenames) {
                try {
                    const payload = {
                        username: projectSubPath,
                        filename: fname,
                    };
                    const result = await (window as any).electron.invoke(
                        'check-local-file-exists',
                        payload,
                    );

                    if (result && result.exists) {
                        clip['localFilePath'] = fname; // Chỉ lưu basename
                        clip.audioFileName = fname;
                        clip.username = projectSubPath;

                        modified = true;

                        // Tiến hành load luôn cho WaveSurfer có blob
                        await this.loadLocalAudioContent(clip);
                        break;
                    }
                } catch (e) {}
            }
        }

        if (modified) {
            this.cd.markForCheck();
            this.saveToLocal();
        }
    }

    uploadLocalFile(clip: AudioClip): Promise<string | null> {
        return new Promise((resolve) => {
            if (!clip.file) return resolve(null);
            if (clip.file.size > this.MAX_FILE_SIZE) {
                this.toastr.error(`File lớn >10MB`);
                return resolve(null);
            }
            const formData = new FormData();
            formData.append('file', clip.file);
            formData.append('username', this.user?.name || 'anonymous');
            let baseUrl = this.SERVER_AUDIO_URL || '';
            if (!baseUrl.endsWith('/')) baseUrl += '/';
            this.http.post(`${baseUrl}upload-audio`, formData).subscribe({
                next: (res: any) =>
                    resolve(res && res.filename ? res.filename : null),
                error: () => {
                    this.toastr.error(`Lỗi upload`);
                    resolve(null);
                },
            });
        });
    }

    onVideoAttachmentSelected(event: any) {
        const files: FileList = event.target.files;
        if (!files || files.length === 0) return;

        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            const reader = new FileReader();
            reader.onload = () => {
                const base64String = (reader.result as string).split(',')[1];
                this.attachedVideoFiles.push({
                    file: file,
                    base64: base64String,
                    mimeType: file.type,
                });
            };
            reader.readAsDataURL(file);
        }
        this.toastr.success(
            `Đã đính kèm ${files.length} tệp tài liệu.`,
            'Thành công',
        );
        event.target.value = ''; // Reset input
    }

    private async persistStyleReferences(
        targetUuid?: string,
    ): Promise<{ name: string; mimeType: string; url?: string; base64?: string }[]> {
        const uuid = targetUuid || this.uuid;
        const username = this.user?.name || this.currentName || 'anonymous';
        const electron = (window as any).electron;
        const out: { name: string; mimeType: string; url?: string; base64?: string }[] = [];
        for (const item of this.attachedVideoFiles) {
            const mime = String(item?.mimeType || item?.file?.type || '').toLowerCase();
            const fileName = item?.name || item?.file?.name || 'style_reference.png';
            const isImage = mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(fileName);
            if (!isImage) continue;
            const resolvedMime = mime.startsWith('image/') ? mime : 'image/png';
            if (item.url) {
                out.push({ name: fileName, mimeType: resolvedMime, url: item.url });
                continue;
            }
            const cleanB64 = String(item.base64 || '').trim();
            if (!cleanB64) continue;
            if (electron?.saveBase64 && uuid) {
                const ext = resolvedMime.includes('png')
                    ? 'png'
                    : resolvedMime.includes('webp')
                      ? 'webp'
                      : 'jpg';
                try {
                    const saved = await electron.saveBase64({
                        base64: cleanB64,
                        fileName: `style_${Date.now()}_${out.length + 1}.${ext}`,
                        folder: 'style',
                        username,
                        customDir: `tts/${username}/${uuid}`,
                    });
                    if (saved?.success && saved?.path) {
                        const fileUrl = `file://${saved.path.replace(/\\/g, '/')}`;
                        item.url = fileUrl;
                        out.push({ name: fileName, mimeType: resolvedMime, url: fileUrl });
                        continue;
                    }
                } catch (_) {}
            }
            out.push({ name: fileName, mimeType: resolvedMime, base64: cleanB64 });
        }
        this.styleReferences = out;
        return out;
    }

    openVideoSettings() {
        const dialogRef = this.dialog.open(VideoEditorSettingsDialogComponent, {
            width: '600px',
            maxWidth: '95vw',
            panelClass: 'dlg-primary',
            data: {
                extraPrompt: this.extraPrompt,
                videoFormat: this.videoFormat,
                aspectRatio: this.aspectRatio,
                resolution: this.resolution,
                minDuration: this.minDuration,
                maxDuration: this.maxDuration,
                attachedVideoFiles: this.attachedVideoFiles,
                hasVideoProject: !!this.videoProject,
                isAnalyzing: this.isAnalyzing,
            },
        });

        dialogRef.afterClosed().subscribe(async (result) => {
            if (result) {
                this.extraPrompt = result.extraPrompt;
                this.videoFormat = result.videoFormat;
                this.aspectRatio = result.aspectRatio;
                if (result.resolution) {
                    this.resolution = result.resolution;
                }
                const parsedMin = Number(result.minDuration);
                this.minDuration = Number.isFinite(parsedMin)
                    ? Math.max(0, Math.min(30, Math.round(parsedMin)))
                    : 0;
                const parsedDur = Number(result.maxDuration);
                this.maxDuration = Number.isFinite(parsedDur)
                    ? Math.max(0, Math.min(30, Math.round(parsedDur)))
                    : 0;
                if (this.maxDuration > 0 && this.minDuration > this.maxDuration) {
                    this.minDuration = this.maxDuration;
                }

                if (Array.isArray(result.attachedVideoFiles)) {
                    this.attachedVideoFiles = [];
                    for (const file of result.attachedVideoFiles) {
                        if (file && (file.base64 !== undefined || file.url)) {
                            this.attachedVideoFiles.push({
                                file: file.file,
                                name: file.name || file.file?.name || 'style_reference.png',
                                base64: file.base64 || '',
                                mimeType: file.mimeType || file.file?.type || 'image/png',
                                url: file.url,
                            });
                        } else if (file) {
                            const base64String = await new Promise<string>(
                                (resolve) => {
                                    const reader = new FileReader();
                                    reader.onload = () => {
                                        resolve(
                                            (reader.result as string).split(
                                                ',',
                                            )[1],
                                        );
                                    };
                                    reader.readAsDataURL(file);
                                },
                            );
                            this.attachedVideoFiles.push({
                                file: file,
                                name: file.name,
                                base64: base64String,
                                mimeType: file.type || 'image/png',
                            });
                        }
                    }
                    await this.persistStyleReferences();
                }

                // Lưu lại cấu hình (thay cho auto-save trước đây)
                this.saveToLocal();

                if (result.action === 'create') {
                    this.createVideo();
                } else if (result.action === 'script') {
                    this.openTimelineDialog(this.videoProject);
                }
            }
        });
    }

    private parseTimeTokenToSeconds(token: string): number | null {
        if (!token) return null;
        const clean = token.trim();
        const colonParts = clean.split(':');
        if (colonParts.length === 2 || colonParts.length === 3) {
            const nums = colonParts.map((p) => Number(p));
            if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
            if (nums.length === 3) {
                return nums[0] * 3600 + nums[1] * 60 + nums[2];
            }
            return nums[0] * 60 + nums[1];
        }
        const secMatch = clean.match(
            /^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds|giây)?$/i,
        );
        if (secMatch) {
            const val = parseFloat(secMatch[1]);
            return Number.isFinite(val) && val >= 0 ? val : null;
        }
        return null;
    }

    private extractExplicitScriptDuration(text: string): number | null {
        if (!text) return null;

        // 1. Khoảng thời gian dạng đồng hồ: (0:00 - 0:03), [00:06 - 00:10], 0:03 – 0:06, 0:00 đến 0:03
        const clockRangeMatch = text.match(
            /(?:\(|\[|\b)(\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?)\s*(?:[-–—~]|đến|to)\s*(\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?)(?:\)|\]|\b)/i,
        );
        if (clockRangeMatch) {
            const startSec = this.parseTimeTokenToSeconds(clockRangeMatch[1]);
            const endSec = this.parseTimeTokenToSeconds(clockRangeMatch[2]);
            if (
                startSec !== null &&
                endSec !== null &&
                endSec > startSec &&
                endSec - startSec <= 300
            ) {
                return Math.round((endSec - startSec) * 10) / 10;
            }
        }

        // 2. Khoảng thời gian có đơn vị giây ở cả hai đầu: (0s - 3s), [3s - 6s], 6 giây - 10 giây
        const secRangeMatch = text.match(
            /(?:\(|\[|\b)(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds|giây)\s*(?:[-–—~]|đến|to)\s*(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds|giây)(?:\)|\]|\b)/i,
        );
        if (secRangeMatch) {
            const startSec = parseFloat(secRangeMatch[1]);
            const endSec = parseFloat(secRangeMatch[2]);
            if (
                Number.isFinite(startSec) &&
                Number.isFinite(endSec) &&
                endSec > startSec &&
                endSec - startSec <= 300
            ) {
                return Math.round((endSec - startSec) * 10) / 10;
            }
        }

        // 3. Khoảng bắt đầu từ 0 ngay ở tiêu đề cảnh: PHÂN CẢNH 1 (0 - 3s)
        const zeroStartHeaderMatch = text
            .trim()
            .match(
                /^(?:[#*\-\d.)\s]*)(?:phân\s*cảnh|cảnh|scene|shot|phân\s*đoạn)\s*\d+[^\n()\[\]]*[\(\[]\s*0(?:\.0+)?\s*(?:[-–—~]|đến|to)\s*(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds|giây)\s*[\)\]]/i,
            );
        if (zeroStartHeaderMatch) {
            const endSec = parseFloat(zeroStartHeaderMatch[1]);
            if (Number.isFinite(endSec) && endSec > 0 && endSec <= 300) {
                return Math.round(endSec * 10) / 10;
            }
        }

        // 4. Thời lượng đơn được khai báo tường minh: Thời lượng: 4s, Duration: 3.5s, hoặc PHÂN CẢNH 1 (3s)
        const labeledDurationMatch = text.match(
            /(?:thời\s*lượng|duration)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds|giây)\b/i,
        );
        if (labeledDurationMatch) {
            const dur = parseFloat(labeledDurationMatch[1]);
            if (Number.isFinite(dur) && dur > 0 && dur <= 300) {
                return Math.round(dur * 10) / 10;
            }
        }

        const headerSingleDurMatch = text
            .trim()
            .match(
                /^(?:[#*\-\d.)\s]*)(?:phân\s*cảnh|cảnh|scene|shot|phân\s*đoạn)\s*\d+[^\n()\[\]]*[\(\[]\s*(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds|giây)\s*[\)\]]/i,
            );
        if (headerSingleDurMatch) {
            const dur = parseFloat(headerSingleDurMatch[1]);
            if (Number.isFinite(dur) && dur > 0 && dur <= 300) {
                return Math.round(dur * 10) / 10;
            }
        }

        return null;
    }

    private isClipPreSegmentedScene(text: string): boolean {
        if (!text) return false;
        const head = text.trim().substring(0, 140);
        if (
            /(?:^|\b)(?:phân\s*cảnh|cảnh|scene|shot|phân\s*đoạn)\s*\d+\b/i.test(
                head,
            )
        ) {
            return true;
        }
        return this.extractExplicitScriptDuration(head) !== null;
    }

    /**
     * Chuẩn hóa kịch bản phân cảnh (dạng "CẢNH 1 ... / [00:00-00:03 | HOOK] mô tả hình / VOICEOVER / lời thoại")
     * thành đúng các nhịp lời thoại theo mốc thời gian của kịch bản.
     * - Bỏ các đoạn không phải phân cảnh: Caption / Thông điệp, tiêu đề CẢNH, nhãn nhân vật (VOICEOVER), ghi chú giọng.
     * - Mỗi nhịp thời gian ([00:00-00:03], [00:03-00:12]...) thành 1 clip: lời đọc = đúng câu thoại của nhịp đó,
     *   mô tả hình ảnh lưu riêng ở visualNote, thời lượng = đúng mốc thời gian.
     * Trả về null nếu văn bản không phải kịch bản phân cảnh để giữ nguyên cách tách theo đoạn văn như cũ.
     */
    private normalizeScreenplayParagraphs(
        texts: string[],
    ): ScreenplayClipSeed[] | null {
        const paragraphs = (texts || [])
            .map((t) => String(t || '').replace(/\s+/g, ' ').trim())
            .filter((t) => t.length > 0);
        if (paragraphs.length < 2) return null;

        const timeSrc =
            '(\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\.\\d+)?)\\s*(?:[-–—~]|đến|to)\\s*(\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\.\\d+)?)';
        const sceneHeadingRe =
            /^(?:[#*\-\s]*)(?:phân\s*cảnh|cảnh|scene|shot)\s*\d+\b/i;
        const bracketBeatRe = new RegExp(
            `^[\\[(]\\s*${timeSrc}\\s*(?:[|:\\-–—]\\s*([^\\])]*))?[\\])]\\s*[:\\-–—|]?\\s*([\\s\\S]*)$`,
            'i',
        );
        const plainBeatRe = new RegExp(
            `^${timeSrc}\\s*(?:\\|\\s*([^:\\-–—]{0,40}))?\\s*[:\\-–—|]\\s*([\\s\\S]+)$`,
            'i',
        );
        const inlineRangeRe = new RegExp(
            `[\\[(]?\\s*${timeSrc}\\s*[\\])]?\\s*[:\\-–—]?\\s*`,
            'gi',
        );
        const captionRe =
            /^(?:caption|thông\s*điệp|mô\s*tả\s*video|hashtags?|tags?|cta\s*caption)(?:\s*\/\s*[^:]{0,30})?\s*:/i;
        const inlineSpeakerRe =
            /^([A-ZÀ-Ỹ][A-ZÀ-Ỹ0-9 ._\-]{1,30})\s*(?:\([^)]*\))?\s*:\s*(.+)$/;

        const toSec = (token: string): number | null =>
            this.parseTimeTokenToSeconds(token);
        const isSpeakerLabel = (p: string): boolean =>
            p.length <= 45 &&
            /[A-ZÀ-Ỹ]/.test(p) &&
            p === p.toUpperCase() &&
            !new RegExp(timeSrc).test(p) &&
            !sceneHeadingRe.test(p);
        const stripQuotes = (s: string): string =>
            s
                .trim()
                .replace(/^[\s'"“”‘’«»]+/, '')
                .replace(/[\s'"“”‘’«»]+$/, '')
                .trim();

        type Beat = { start: number; end: number; label: string; visual: string };
        type Dialogue = { start: number | null; end: number | null; text: string; group?: number };

        const splitDialogue = (text: string): Dialogue[] => {
            const result: Dialogue[] = [];
            const matches = Array.from(text.matchAll(inlineRangeRe));
            if (matches.length === 0) {
                const clean = stripQuotes(text);
                if (clean) result.push({ start: null, end: null, text: clean });
                return result;
            }
            const firstIdx = matches[0].index || 0;
            const lead = stripQuotes(text.substring(0, firstIdx));
            if (lead) result.push({ start: null, end: null, text: lead });
            matches.forEach((m, i) => {
                const segStart = (m.index || 0) + m[0].length;
                const segEnd =
                    i + 1 < matches.length
                        ? matches[i + 1].index || text.length
                        : text.length;
                const segText = stripQuotes(text.substring(segStart, segEnd));
                const s = toSec(m[1]);
                const e = toSec(m[2]);
                if (segText) {
                    result.push({
                        start: s !== null && e !== null && e > s ? s : null,
                        end: s !== null && e !== null && e > s ? e : null,
                        text: segText,
                    });
                }
            });
            return result;
        };

        const beats: Beat[] = [];
        const headingBeats: Beat[] = [];
        const dialogues: Dialogue[] = [];
        const looseVisuals: string[] = [];
        let headingRange: { start: number; end: number } | null = null;
        let pendingSpeaker = false;
        let sawHeading = false;
        let sawSpeaker = false;
        const pushDialogues = (items: Dialogue[]) => {
            items.forEach((d) => {
                d.group = headingBeats.length - 1;
                dialogues.push(d);
            });
        };

        for (const p of paragraphs) {
            if (captionRe.test(p)) {
                pendingSpeaker = false;
                continue;
            }
            if (sceneHeadingRe.test(p)) {
                sawHeading = true;
                pendingSpeaker = false;
                const hm = p.match(new RegExp(timeSrc, 'i'));
                if (hm) {
                    const s = toSec(hm[1]);
                    const e = toSec(hm[2]);
                    if (s !== null && e !== null && e > s) {
                        headingRange = { start: s, end: e };
                        headingBeats.push({ start: s, end: e, label: '', visual: '' });
                    }
                }
                continue;
            }
            const beatMatch = p.match(bracketBeatRe) || p.match(plainBeatRe);
            if (beatMatch && !pendingSpeaker) {
                const s = toSec(beatMatch[1]);
                const e = toSec(beatMatch[2]);
                if (s !== null && e !== null && e > s) {
                    beats.push({
                        start: s,
                        end: e,
                        label: (beatMatch[3] || '').trim(),
                        visual: (beatMatch[4] || '').trim(),
                    });
                    continue;
                }
            }
            if (isSpeakerLabel(p)) {
                sawSpeaker = true;
                pendingSpeaker = true;
                continue;
            }
            if (pendingSpeaker && /^\([^)]*\)$/.test(p) && !new RegExp(timeSrc).test(p)) {
                // Ghi chú giọng đọc, ví dụ "(cuốn hút, dứt khoát)"
                continue;
            }
            const inlineSpeaker = p.match(inlineSpeakerRe);
            if (inlineSpeaker && inlineSpeaker[1] === inlineSpeaker[1].toUpperCase()) {
                sawSpeaker = true;
                pendingSpeaker = false;
                pushDialogues(splitDialogue(inlineSpeaker[2]));
                continue;
            }
            if (pendingSpeaker) {
                pendingSpeaker = false;
                pushDialogues(splitDialogue(p));
                continue;
            }
            if (beats.length > 0) {
                beats[beats.length - 1].visual = `${beats[beats.length - 1].visual} ${p}`.trim();
            } else {
                looseVisuals.push(p);
                if (headingBeats.length > 0) {
                    const hb = headingBeats[headingBeats.length - 1];
                    hb.visual = `${hb.visual} ${p}`.trim();
                }
            }
        }

        if (!sawHeading && beats.length < 2) return null;
        if (dialogues.length === 0) return null;
        if (beats.length === 0 && !sawSpeaker) return null;

        // Không có nhịp [mm:ss] chi tiết nhưng các tiêu đề CẢNH có mốc thời gian: dùng chính các cảnh làm nhịp
        const useHeadingBeats = beats.length === 0 && headingBeats.length > 0;
        if (useHeadingBeats) {
            beats.push(...headingBeats);
        }

        const fmt = (sec: number): string => {
            const m = Math.floor(sec / 60);
            const s = Math.round(sec % 60);
            return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
        };
        const shorten = (s: string, n = 50): string =>
            s.length > n ? s.substring(0, n) + '...' : s;

        // Không có nhịp hình ảnh: mỗi câu thoại (có hoặc không có mốc thời gian) là một clip
        if (beats.length === 0) {
            const visualJoined = looseVisuals.join(' ').trim();
            const timedAll = dialogues.every((d) => d.start !== null);
            return dialogues.map((d, idx) => {
                let dur =
                    d.start !== null && d.end !== null ? d.end - d.start : 0;
                if (!timedAll && dialogues.length === 1 && headingRange) {
                    dur = headingRange.end - headingRange.start;
                }
                return {
                    name:
                        d.start !== null && d.end !== null
                            ? `[${fmt(d.start)}-${fmt(d.end)}] ${shorten(d.text, 40)}`
                            : shorten(d.text),
                    description: d.text,
                    visualNote: idx === 0 ? visualJoined : '',
                    scriptDuration: Math.round(dur * 10) / 10,
                };
            });
        }

        // Gán câu thoại có mốc thời gian vào đúng nhịp hình ảnh trùng thời gian nhiều nhất
        const beatSpoken: string[][] = beats.map(() => []);
        const timed = dialogues.filter((d) => d.start !== null && d.end !== null);
        const untimed = dialogues.filter((d) => d.start === null || d.end === null);
        timed.forEach((d) => {
            let bestIdx = -1;
            let bestOverlap = 0;
            beats.forEach((b, bi) => {
                const overlap =
                    Math.min(b.end, d.end as number) -
                    Math.max(b.start, d.start as number);
                if (overlap > bestOverlap) {
                    bestOverlap = overlap;
                    bestIdx = bi;
                }
            });
            if (bestIdx === -1) {
                // Không trùng nhịp nào: gán vào nhịp có điểm bắt đầu gần nhất
                let bestDist = Number.POSITIVE_INFINITY;
                beats.forEach((b, bi) => {
                    const dist = Math.abs(b.start - (d.start as number));
                    if (dist < bestDist) {
                        bestDist = dist;
                        bestIdx = bi;
                    }
                });
            }
            beatSpoken[bestIdx].push(d.text);
        });
        untimed.forEach((d, k) => {
            const bi =
                useHeadingBeats &&
                typeof d.group === 'number' &&
                d.group >= 0 &&
                d.group < beats.length
                    ? d.group
                    : untimed.length === beats.length
                      ? k
                      : Math.min(
                            beats.length - 1,
                            Math.floor((k * beats.length) / untimed.length),
                        );
            beatSpoken[bi].push(d.text);
        });

        // Gộp nhịp không lời vào nhịp kề bên để không phát sinh clip rỗng, giữ nguyên tổng thời lượng
        const seeds: ScreenplayClipSeed[] = [];
        let carry: { visual: string; dur: number; start: number } | null = null;
        beats.forEach((b, bi) => {
            const spoken = beatSpoken[bi].join(' ').trim();
            const dur = b.end - b.start;
            const visual = `${b.label ? `[${b.label}] ` : ''}${b.visual}`.trim();
            if (!spoken) {
                if (seeds.length > 0) {
                    const prev = seeds[seeds.length - 1];
                    prev.visualNote = `${prev.visualNote} ${visual}`.trim();
                    prev.scriptDuration = Math.round((prev.scriptDuration + dur) * 10) / 10;
                } else {
                    carry = carry
                        ? { visual: `${carry.visual} ${visual}`.trim(), dur: carry.dur + dur, start: carry.start }
                        : { visual, dur, start: b.start };
                }
                return;
            }
            let start = b.start;
            let totalDur = dur;
            let visualNote = visual;
            if (carry) {
                start = carry.start;
                totalDur += carry.dur;
                visualNote = `${carry.visual} ${visual}`.trim();
                carry = null;
            }
            seeds.push({
                name: `[${fmt(start)}-${fmt(start + totalDur)}]${b.label ? ` ${b.label}` : ''} - ${shorten(spoken, 40)}`,
                description: spoken,
                visualNote,
                scriptDuration: Math.round(totalDur * 10) / 10,
            });
        });

        return seeds.length > 0 ? seeds : null;
    }

    private analyzeSceneMappingMode(
        allClips: any[],
        extraPrompt: string,
    ): {
        isStrictSceneMapping: boolean;
        wantsMoreScenes: boolean;
        requestedSceneCount: number | null;
    } {
        const promptClean = (extraPrompt || '').trim();

        const wantsMoreScenes =
            /(?:tự\s*do\s*thêm\s*cảnh|thêm\s*(?:nhiều\s*)?(?:phân\s*)?cảnh|chia\s*nhỏ\s*(?:thêm\s*)?(?:phân\s*)?cảnh|tách\s*thêm\s*(?:phân\s*)?cảnh|add\s+(?:more|extra)\s+scenes|split\s+into\s+more\s+scenes)/i.test(
                promptClean,
            );

        const countMatch = promptClean.match(
            /(?:tạo|chia\s*thành|đúng|gồm|thành|make|create|into|exact(?:ly)?)\s+(\d+)\s*(?:phân\s*cảnh|cảnh|scenes?)\b/i,
        );
        const requestedSceneCount = countMatch
            ? parseInt(countMatch[1], 10)
            : null;

        const wantsStrictPerScene =
            /(?:theo\s*từng\s*(?:phân\s*)?cảnh|đúng\s*(?:theo\s*)?(?:từng\s*)?(?:phân\s*)?cảnh|dựa\s*(?:vào|theo)\s*từng\s*(?:phân\s*)?cảnh|bám\s*sát\s*(?:từng\s*)?(?:phân\s*)?cảnh|giữ\s*nguyên\s*(?:số\s*(?:lượng\s*)?)?(?:phân\s*)?cảnh|đúng\s*số\s*(?:lượng\s*)?(?:phân\s*)?cảnh|không\s*(?:tự\s*(?:ý\s*)?)?(?:thêm|bịa|chèn|tách|chia\s*nhỏ)\s*(?:phân\s*)?cảnh|mỗi\s*(?:đoạn|dòng|mục|clip|id)\s*(?:là\s*)?(?:1|một)\s*(?:phân\s*)?cảnh|follow\s+each\s+scene|keep\s+(?:the\s+)?exact\s+scenes|do\s+not\s+add\s+(?:extra\s+)?scenes|1\s*[:\-]\s*1)/i.test(
                promptClean,
            ) ||
            (requestedSceneCount !== null &&
                requestedSceneCount === allClips.length);

        const preSegmentedCount = allClips.filter(
            (c: any) =>
                Number(c?.scriptDuration) > 0 ||
                this.isClipPreSegmentedScene(c?.description || c?.name || ''),
        ).length;
        const isPreSegmentedScript =
            allClips.length > 0 &&
            preSegmentedCount >= Math.max(1, Math.ceil(allClips.length * 0.5));

        const isStrictSceneMapping =
            wantsStrictPerScene ||
            (isPreSegmentedScript &&
                !wantsMoreScenes &&
                (requestedSceneCount === null ||
                    requestedSceneCount === allClips.length));

        return {
            isStrictSceneMapping,
            wantsMoreScenes,
            requestedSceneCount,
        };
    }

    async createVideo() {
        this.isAnalyzing = true;

        // Đã bỏ check API key vì bây giờ hệ thống gọi qua AI Agent (agy) cục bộ

        // let geminiKey = this.secretKey[6] || this.secretKey[0];
        // this.ai = new GoogleGenAI({ apiKey: geminiKey });

        // [FIX] Dữ liệu dự án kể từ bản refactor lưu đĩa (project-store) có thể nằm ở 3 nơi:
        // 1. Session (MultiAccountService) - nguồn cũ, có thể đã bị dọn sau khi saveToLocal()
        // 2. audioList trên RAM - nguồn tươi nhất đang hiển thị trên UI
        // 3. Đĩa (project-store) - nguồn sự thật lâu dài
        const storageKey = `${this.STORAGE_AUDIO_KEY}_${this.uuid}`;
        let data = this.multiAccountService.getItem(storageKey);

        // Fallback 1: dựng lại từ audioList đang có trên RAM (luôn đồng bộ với UI)
        if ((!data || !data.clips) && this.audioList && this.audioList.length > 0) {
            data = {
                uuid: this.uuid,
                title: this.projectTitle,
                clips: this.audioList.map((clip) => ({
                    id: clip.id,
                    name: clip.name,
                    description: clip.description,
                    voice: clip.voice,
                    rate: clip.rate || 1.0,
                    pitch: clip.pitch || 0,
                    duration: clip.duration,
                    audioFileName: clip.audioFileName,
                    username: clip.username,
                    prompt: clip.prompt,
                    localFilePath: clip['localFilePath'] || null,
                    visualNote: clip.visualNote || '',
                    scriptDuration: clip.scriptDuration || 0,
                })),
            };
            this.multiAccountService.setItem(storageKey, data);
        }

        // Fallback 2: đọc từ đĩa qua project-store nếu vẫn chưa có
        if (!data || !data.clips) {
            try {
                const parts = await this.projectStore.load(
                    this.currentName || null,
                    this.uuid,
                );
                if (parts && parts.meta && parts.meta.clips) {
                    data = parts.meta;
                    this._diskProjectCache = parts.meta;
                    this.multiAccountService.setItem(storageKey, data);
                }
            } catch (e) {}
        }

        if (!data || !data.clips) {
            this.toastr.warning(
                'Không tìm thấy dữ liệu âm thanh để phân tích.',
            );
            this.isAnalyzing = false;
            return;
        }

        const allClips = data.clips;

        // KIỂM TRA FILE TRÊN Ổ CỨNG TRƯỚC KHI TIẾN HÀNH
        for (const clip of allClips) {
            if (clip.localFilePath && (window as any).electron?.invoke) {
                try {
                    const result = await (window as any).electron.invoke(
                        'check-local-file-exists',
                        {
                            path: clip.localFilePath,
                            filename: clip.audioFileName,
                            username: this.user?.name || 'admin',
                            targetUuid: this.uuid,
                        },
                    );
                    if (result && result.exists) {
                        clip.localFilePath = result.path || clip.localFilePath;
                    } else if (!clip.rawUrl) {
                        clip.localFilePath = null;
                    }
                } catch (e) {
                    if (!clip.rawUrl) {
                        clip.localFilePath = null;
                    }
                }
            }
        }

        const clipScriptDurationMap = new Map<string, number>();
        for (const clip of allClips) {
            const storedScriptDur = Number(clip.scriptDuration);
            const parsedScriptDur =
                Number.isFinite(storedScriptDur) && storedScriptDur > 0
                    ? storedScriptDur
                    : this.extractExplicitScriptDuration(
                          clip.description || clip.name || '',
                      );
            if (parsedScriptDur !== null && parsedScriptDur > 0) {
                clipScriptDurationMap.set(String(clip.id), parsedScriptDur);
            }
        }

        let hasMissingAudio = false;
        for (const clip of allClips) {
            if (!clip.localFilePath && !clip.rawUrl) {
                hasMissingAudio = true;
                clip.duration = 0;
            }
        }

        const {
            isStrictSceneMapping,
            wantsMoreScenes,
            requestedSceneCount,
        } = this.analyzeSceneMappingMode(allClips, this.extraPrompt);

        const hasLongAudioClips = allClips.some(
            (c: any) => (c.duration || 0) > 8,
        );
        const allowExtraCutawayScenes =
            !isStrictSceneMapping &&
            (wantsMoreScenes ||
                (requestedSceneCount !== null &&
                    requestedSceneCount > allClips.length) ||
                hasLongAudioClips);

        if (hasMissingAudio) {
            if (clipScriptDurationMap.size > 0) {
                this.toastr.info(
                    `Đã nhận diện mốc thời gian kịch bản cho ${clipScriptDurationMap.size}/${allClips.length} phân cảnh...`,
                    'Thông báo',
                );
            } else {
                this.toastr.info(
                    'Hệ thống đang phân tích kịch bản và ước lượng thời lượng cho từng phân cảnh...',
                    'Thông báo',
                );
            }
        }

        // Rút gọn format đầu vào để AI dễ đọc: phân biệt rõ AUDIO thật, SCRIPT_DURATION trong kịch bản và NO_AUDIO_YET
        const continuousText = allClips
            .map((c: any) => {
                const hasRealAudio =
                    (c.localFilePath || c.rawUrl) && c.duration > 0;
                const scriptDur = clipScriptDurationMap.get(String(c.id));
                const metaTag = hasRealAudio
                    ? `AUDIO: ${c.duration}s`
                    : scriptDur
                      ? `SCRIPT_DURATION: ${scriptDur}s`
                      : 'NO_AUDIO_YET';
                const visualTag = c.visualNote
                    ? ` || VISUAL (mô tả hình ảnh của phân cảnh trong kịch bản): ${c.visualNote}`
                    : '';
                return `[${c.id} | ${metaTag}] ${c.description}${visualTag}`;
            })
            .join('\n');

        const userCustomPromptClean =
            this.extraPrompt && this.extraPrompt.trim() !== ''
                ? this.extraPrompt.trim()
                : '';

        // Lấy định dạng từ select box
        const userFormat = userCustomPromptClean || 'Cinematic chuyên nghiệp';

        const isComic = this.videoFormat === 'comic';
        const isSlide = this.videoFormat === 'slide';
        const isPodcast = this.videoFormat === 'podcast';
        const isVideo = this.videoFormat === 'video';

        // Nhận diện tỉ lệ dọc để tinh chỉnh nhắc nhở AI
        const isVertical =
            this.aspectRatio === '9:16' || this.aspectRatio === '3:4';

        let formatText = 'Video';
        switch (this.videoFormat) {
            case 'video':
                formatText = 'Video';
                break;
            case 'comic':
                formatText = 'Truyện tranh';
                break;
            case 'slide':
                formatText = 'Slide Thuyết trình / Khung hình tĩnh';
                break;
            case 'podcast':
                formatText = 'Podcast / Kể chuyện Audio';
                break;
        }

        // Tự động giải thích tỉ lệ cho AI
        let aspectDesc = `Tỉ lệ ${this.aspectRatio}`;
        if (this.aspectRatio === '21:9')
            aspectDesc += ' (Khung hình điện ảnh siêu rộng Ultrawide)';
        if (this.aspectRatio === '16:9')
            aspectDesc += ' (Khung hình ngang tiêu chuẩn)';
        if (this.aspectRatio === '4:3')
            aspectDesc += ' (Khung hình ngang truyền thống)';
        if (this.aspectRatio === '1:1')
            aspectDesc += ' (Khung hình vuông)';
        if (this.aspectRatio === '3:4') aspectDesc += ' (Khung hình dọc vừa)';
        if (this.aspectRatio === '9:16')
            aspectDesc += ' (Khung hình dọc mỏng - Tiktok/Shorts)';

        const resolutionLabel = (this.resolution || '720p').toUpperCase();
        const finalFormatRequest = `${formatText} - ${aspectDesc} - Độ phân giải ${resolutionLabel}. Phong cách/Yêu cầu: ${userFormat}`;

        const userOverrideDirective = userCustomPromptClean
            ? `\n            ⚠️ CHỈ THỊ TRỰC TIẾP TỪ NGƯỜI DÙNG (ƯU TIÊN TỐI THƯỢNG - BẮT BUỘC TUÂN THỦ TUYỆT ĐỐI VÀ GHI ĐÈ MỌI QUY TẮC MẶC ĐỊNH NẾU CÓ XUNG ĐỘT):\n            "${userCustomPromptClean}"\n`
            : '';

        // Quy đổi tổng thời gian (Chỉ dùng thông báo cho Video)
        const totalScriptSecs = Array.from(
            clipScriptDurationMap.values(),
        ).reduce((a, b) => a + b, 0);
        const totalSecs = Math.round(
            this.totalDuration > 0 ? this.totalDuration : totalScriptSecs,
        );
        const mins = Math.floor(totalSecs / 60);
        const secs = totalSecs % 60;
        const durationString =
            mins > 0 ? `${mins} phút ${secs} giây` : `${secs} giây`;

        // Khởi tạo các biến điều hướng Prompt
        let maxDurationRule = '';
        let formatInstruction = '';
        let timeConstraintPrompt = 'Tôi có một kịch bản thoại chi tiết.';
        let masterPromptDurationLimit = '';
        let storyboardTaskRule = '';
        let sceneDurationDirective = '';

        const effectiveMinDur =
            this.minDuration > 0 && this.maxDuration > 0
                ? Math.min(this.minDuration, this.maxDuration)
                : this.minDuration;
        const effectiveMaxDur = this.maxDuration;
        const hasDurationRange = effectiveMinDur > 0 || effectiveMaxDur > 0;
        const defaultEstHint =
            effectiveMinDur > 0 && effectiveMaxDur > 0
                ? `${effectiveMinDur}s-${effectiveMaxDur}s`
                : effectiveMinDur > 0
                  ? `tối thiểu ${effectiveMinDur}s`
                  : effectiveMaxDur > 0
                    ? `tối đa ${effectiveMaxDur}s`
                    : '3s-5s';

        if (isStrictSceneMapping) {
            storyboardTaskRule = `3. CHUYỂN THỂ ĐÚNG TỪNG PHÂN CẢNH KỊCH BẢN (STRICT 1:1 SCENE MAPPING - BẮT BUỘC): Kịch bản đầu vào đã được chia sẵn thành đúng ${allClips.length} phân cảnh hoặc người dùng yêu cầu bám sát từng phân cảnh. BẮT BUỘC mảng "scenes" trả về PHẢI CÓ ĐÚNG CHÍNH XÁC ${allClips.length} PHÂN CẢNH theo đúng thứ tự từ 1 đến ${allClips.length}. Mỗi scene thứ i chỉ chứa đúng 1 ID đầu vào tương ứng ("subtitleIds": ["<id_thứ_i>"]). TUYỆT ĐỐI CẤM tự bịa/chèn thêm bất kỳ cảnh phụ không lời nào ("subtitleIds": []), CẤM tách 1 ID thành nhiều scene và CẤM gộp nhiều ID vào 1 scene!`;
            sceneDurationDirective = `- ⏱️ THỜI LƯỢNG CẢNH (estimatedDuration): BẮT BUỘC điền cho mọi scene. Nếu dòng đầu vào đã có SCRIPT_DURATION hoặc mốc thời gian (ví dụ 0:00 - 0:03 = 3s, 0:06 - 0:10 = 4s) hoặc AUDIO duration, BẮT BUỘC đặt "estimatedDuration" bằng ĐÚNG số giây đó. Nếu không có, ước lượng hợp lý trong khoảng ${defaultEstHint}. TUYỆT ĐỐI KHÔNG tự tạo thêm scene rỗng ("subtitleIds": [])!`;
        } else if (allowExtraCutawayScenes) {
            const targetCountNote =
                requestedSceneCount !== null && requestedSceneCount > 0
                    ? ` Đảm bảo tổng số lượng phần tử trong "scenes" khớp yêu cầu (${requestedSceneCount} phân cảnh).`
                    : '';
            storyboardTaskRule = `3. CHIA PHÂN CẢNH VÀ TẠO BỐI CẢNH (STORYBOARD/SHOT LIST): Thiết kế các cảnh quay sinh động từ kịch bản.${targetCountNote} Với những đoạn AUDIO quá dài (>8s) hoặc khi người dùng yêu cầu thêm cảnh phụ, bạn có thể chèn thêm cảnh hành động minh họa ("subtitleIds": []) tiếp nối để tránh khung hình bị tĩnh quá lâu.`;
            sceneDurationDirective = `- ⏱️ THỜI LƯỢNG CẢNH (estimatedDuration): BẮT BUỘC điền cho mọi scene (ưu tiên nằm trong khoảng ${defaultEstHint} mỗi cảnh quay). Nếu 1 câu thoại có AUDIO dài hơn giới hạn tối đa, có thể chia tiếp nối hợp lý để khớp tổng thời gian.`;
        } else {
            const targetCountNote =
                requestedSceneCount !== null && requestedSceneCount > 0
                    ? ` Tổng số scene trả về phải đúng ${requestedSceneCount} phân cảnh.`
                    : '';
            storyboardTaskRule = `3. CHIA PHÂN CẢNH VÀ TẠO BỐI CẢNH (STORYBOARD/SHOT LIST): Thiết kế phân cảnh bám sát danh sách ID đầu vào.${targetCountNote} Mỗi scene PHẢI gắn với ít nhất 1 ID trong "subtitleIds". TUYỆT ĐỐI KHÔNG tự ý bịa thêm các scene rỗng không lời ("subtitleIds": []) gây lệch bố cục kịch bản của người dùng!`;
            sceneDurationDirective = `- ⏱️ THỜI LƯỢNG CẢNH (estimatedDuration): BẮT BUỘC điền cho mọi scene. Ưu tiên khớp đúng SCRIPT_DURATION hoặc tổng AUDIO duration của các ID gắn với scene đó (trong khoảng ${defaultEstHint}). KHÔNG tự ý chèn thêm scene rỗng ("subtitleIds": []).`;
        }

        if (isVideo) {
            // LUẬT KHẮT KHE CHO VIDEO (Để AI render không bị lỗi)
            if (hasDurationRange || totalSecs > 0) {
                timeConstraintPrompt = `Tôi có kịch bản gồm ${allClips.length} mục với TỔNG THỜI LƯỢNG MỤC TIÊU: ${durationString} (${totalSecs}s).`;
            } else {
                timeConstraintPrompt = `Tôi có kịch bản gồm ${allClips.length} mục chi tiết.`;
            }

            if (effectiveMinDur > 0 && effectiveMaxDur > 0) {
                const rangeText =
                    effectiveMinDur === effectiveMaxDur
                        ? `đúng khoảng ${effectiveMinDur} GIÂY`
                        : `từ ${effectiveMinDur} GIÂY đến ${effectiveMaxDur} GIÂY`;
                const minMergeInstruction = isStrictSceneMapping
                    ? ''
                    : `\n            - 🔗 GỘP THOẠI NGẮN ĐỂ ĐẠT TỐI THIỂU (${effectiveMinDur}s): Nếu một đoạn thoại có thời lượng ngắn hơn ${effectiveMinDur} giây, BẮT BUỘC chủ động gộp nhiều ID liền kề có cùng bối cảnh/mạch cảm xúc vào chung 1 scene sao cho tổng thời lượng mỗi scene đạt TỐI THIỂU ${effectiveMinDur} giây và KHÔNG VƯỢT QUÁ ${effectiveMaxDur} giây (tránh sinh ra các cảnh vụn 2s-3s).`;
                maxDurationRule = `
            - GIỚI HẠN THỜI LƯỢNG MỖI PHÂN CẢNH (MIN - MAX): ${rangeText} cho mỗi Phân cảnh (tối thiểu ${effectiveMinDur}s, tối đa ${effectiveMaxDur}s).${minMergeInstruction}
            - ⚠️ NGOẠI LỆ KHI 1 ID VƯỢT TRẦN ${effectiveMaxDur}s: Nếu bản thân MỘT đoạn thoại (1 ID) đã có thời lượng dài hơn ${effectiveMaxDur} giây, BẠN PHẢI xếp ID đó đứng một mình trong một scene. VÀ BẮT BUỘC trong nội dung "prompt" của scene đó, bạn phải chủ động chia đều thành nhiều câu prompt nhỏ (mỗi prompt nằm trong khoảng ${effectiveMinDur}s-${effectiveMaxDur}s, tránh đoạn cuối bị ngắn dưới ${effectiveMinDur}s, kết hợp thay đổi góc máy để sinh động).
              (Ví dụ: "Prompt 1 (${effectiveMaxDur}s): Góc máy rộng... \\nPrompt 2 (${Math.max(effectiveMinDur, Math.min(effectiveMaxDur, 8))}s): Góc máy cận cảnh...").
            TUYỆT ĐỐI KHÔNG ĐƯỢC TỰ Ý CHIA CẮT một ID ra làm nhiều scene riêng biệt trong JSON.`;
            } else if (effectiveMaxDur > 0) {
                maxDurationRule = `
            - GIỚI HẠN THỜI GIAN: Tối đa ${effectiveMaxDur} GIÂY cho mỗi Phân cảnh.
            - ⚠️ NGOẠI LỆ BẮT BUỘC: Nếu bản thân MỘT đoạn thoại (1 ID) đã có thời lượng dài hơn ${effectiveMaxDur} giây, BẠN PHẢI xếp ID đó đứng một mình trong một scene. VÀ BẮT BUỘC trong nội dung "prompt" của scene đó, bạn phải chủ động chia thành nhiều câu prompt nhỏ (mỗi prompt đại diện cho tối đa ${effectiveMaxDur}s, kết hợp thay đổi góc máy để sinh động) để người dùng có thể tạo nhiều video nối tiếp. 
              (Ví dụ: "Prompt 1 (${effectiveMaxDur}s): Góc máy rộng... \\nPrompt 2 (6s): Góc máy cận cảnh..."). 
            TUYỆT ĐỐI KHÔNG ĐƯỢC TỰ Ý CHIA CẮT một ID ra làm nhiều scene riêng biệt trong JSON.`;
            } else if (effectiveMinDur > 0) {
                const minMergeInstruction = isStrictSceneMapping
                    ? ''
                    : `\n            - 🔗 GỘP THOẠI NGẮN: Chủ động gộp các ID thoại ngắn liền kề (cùng bối cảnh/mạch cảm xúc) vào chung 1 scene sao cho tổng thời lượng mỗi phân cảnh đạt TỐI THIỂU ${effectiveMinDur} giây.`;
                maxDurationRule = `
            - GIỚI HẠN TỐI THIỂU: Tối thiểu ${effectiveMinDur} GIÂY cho mỗi Phân cảnh.${minMergeInstruction}
            - BẢO TOÀN SỐ LƯỢNG ID: Toàn bộ 100% ID đầu vào phải xuất hiện đúng 1 lần trong JSON trả về. Ghi rõ "estimatedDuration" (>= ${effectiveMinDur}s) cho mỗi scene.`;
            } else if (isStrictSceneMapping) {
                maxDurationRule = `
            - ÁNH XẠ PHÂN CẢNH 1-1 TUYỆT ĐỐI:
              + BẢO TOÀN ĐÚNG ${allClips.length} PHÂN CẢNH: Mảng "scenes" PHẢI có đúng ${allClips.length} phần tử, mỗi phần tử chứa đúng 1 ID tương ứng theo thứ tự đầu vào ("subtitleIds": ["id"]).
              + CẤM THÊM / BỚT / GỘP / TÁCH CẢNH: TUYỆT ĐỐI KHÔNG chèn thêm scene có "subtitleIds": [], KHÔNG gộp 2 ID vào 1 scene, KHÔNG tách 1 ID thành nhiều scene.
              + MỖI SCENE MỘT PROMPT DUY NHẤT: Ngắn gọn, cô đọng (15-25 từ), tập trung vào Chủ thể, Hành động và Góc máy của đúng phân cảnh đó.
              + THỜI LƯỢNG CHÍNH XÁC: Ghi đúng "estimatedDuration" theo SCRIPT_DURATION / mốc thời gian của phân cảnh đó.`;
            } else {
                maxDurationRule = `
            - THỜI LƯỢNG TỰ DO: Bạn quyết định thời lượng hợp lý cho mỗi video clip dựa vào nội dung. ĐẶC BIỆT chú ý:
              + BẢO TOÀN SỐ LƯỢNG ID: BẮT BUỘC toàn bộ 100% các ID đầu vào PHẢI xuất hiện trong JSON trả về. TUYỆT ĐỐI KHÔNG bỏ sót, lược bớt hay tự ý xóa bất kỳ ID nào.
              + CHI TIẾT HÓA CẢNH QUAY: Mỗi scene gắn với 1-2 ID liên quan. TUYỆT ĐỐI KHÔNG tự ý cắt 1 ID ra làm nhiều scene.
              + TUYỆT ĐỐI KHÔNG CHIA NHỎ MÔ TẢ: Mỗi scene trong JSON chỉ được chứa MỘT câu prompt duy nhất.
              + LƯỢC BỎ TỪ NGỮ THỪA THÃI: Rút gọn câu prompt cực kỳ ngắn gọn (Tối đa 15-20 từ). Tập trung vào Chủ thể và Hành động.
              + BẮT BUỘC ghi rõ thời lượng ước tính "estimatedDuration" cho mỗi scene.`;
            }

            if (isVertical) {
                formatInstruction = `\n👉 HƯỚNG DẪN CHO VIDEO DỌC (9:16): Mỗi "scene" là một phân cảnh khung hình dọc. Hãy đảm bảo chủ thể luôn được đặt ở trung tâm.`;
            } else {
                formatInstruction = `\n👉 HƯỚNG DẪN CHO VIDEO TĨNH/ĐỘNG: Mỗi "scene" là một góc máy đơn lẻ, tập trung vào một hành động cụ thể.`;
            }
        } else {
            // LUẬT TỰ DO CHO TRUYỆN TRANH, SLIDE, PODCAST
            maxDurationRule = isStrictSceneMapping
                ? `
            - ÁNH XẠ 1-1 THEO KỊCH BẢN: Giữ nguyên đúng ${allClips.length} phân cảnh tương ứng 1-1 với ${allClips.length} ID đầu vào, không tự ý thêm hoặc gộp phân cảnh.`
                : `
            - GOM NHÓM TỰ DO: Gom nhóm các thoại phù hợp với diễn biến câu chuyện, KHÔNG bị giới hạn số giây cho mỗi scene.`;

            if (isComic) {
                if (isVertical) {
                    formatInstruction = `\n👉 HƯỚNG DẪN CHO TRUYỆN TRANH DỌC (WEBTOON 9:16): Mỗi "scene" đại diện cho MỘT TRANG TRUYỆN CUỘN DỌC. Prompt BẮT BUỘC mở đầu: "Một đoạn truyện tranh webtoon cuộn dọc, bố cục chia thành nhiều khung hình (panels) xếp chồng lên nhau, ngăn cách bằng khoảng trắng rõ ràng..."`;
                } else {
                    formatInstruction = `\n👉 HƯỚNG DẪN CHO TRUYỆN TRANH NGANG: Mỗi "scene" đại diện cho MỘT TRANG TRUYỆN. Prompt BẮT BUỘC mở đầu: "Bố cục một trang truyện tranh với nhiều ô truyện, các khung hình được phân chia bằng viền trắng rành mạch..."`;
                }
            } else if (isSlide) {
                formatInstruction = `\n👉 HƯỚNG DẪN CHO SLIDESHOW/TRÌNH CHIẾU: Mỗi "scene" là MỘT SLIDE ẢNH. Chừa khoảng trống (không gian âm) tinh tế để chèn chữ.`;
            } else if (isPodcast) {
                formatInstruction = `\n👉 HƯỚNG DẪN CHO PODCAST/RADIO: Mỗi "scene" đại diện cho một bối cảnh. CÁC SCENE LIÊN TIẾP PHẢI MIÊU TẢ CÙNG MỘT BỐI CẢNH TĨNH LẶNG nhưng thay đổi nhẹ góc máy để tạo chiều sâu.`;
            }
        }

        const antiDuplicationRule = `
            - 🚫 CHỐNG TRÙNG LẶP: Mỗi ID thoại CHỈ ĐƯỢC XUẤT HIỆN ĐÚNG 1 LẦN DUY NHẤT trong toàn bộ JSON trả về.`;

        let targetLanguage = 'TIẾNG ANH (ENGLISH)';
        if (this.settings?.language) {
            const langMap: { [key: string]: string } = {
                vi: 'TIẾNG VIỆT',
                en: 'TIẾNG ANH',
                fr: 'TIẾNG PHÁP',
                es: 'TIẾNG TÂY BAN NHA',
                ja: 'TIẾNG NHẬT',
                ko: 'TIẾNG HÀN',
                zh: 'TIẾNG TRUNG',
            };
            targetLanguage =
                langMap[this.settings.language] ||
                `MÃ NGÔN NGỮ: ${this.settings.language.toUpperCase()}`;
        }

        // PROMPT TỔNG LỰC GỬI CHO GEMINI
        const promptText = `
            BẠN LÀ GIÁM ĐỐC SÁNG TẠO ĐA PHƯƠNG TIỆN XUẤT SẮC. 
            ${timeConstraintPrompt}

            🎯 ĐỊNH DẠNG TÁC PHẨM YÊU CẦU: "${finalFormatRequest}"${formatInstruction}${userOverrideDirective}

            🌍 QUY TẮC NGÔN NGỮ BẮT BUỘC:
            - TẤT CẢ CÁC TRƯỜNG "masterPrompt", "characters" (kể cả "prompt" tạo hình nhân vật), "imagePrompt", và "prompt" bên trong "scenes" BẮT BUỘC PHẢI VIẾT BẰNG ${targetLanguage}.
            - Riêng phần tên nhân vật ("name") nếu là tên riêng thì giữ nguyên ngôn ngữ gốc (VD: "Ông Bảy", "Lan").
            - Mọi mô tả, hành động, bối cảnh, hãy sử dụng các từ khóa chuyên ngành kỹ thuật điện ảnh (như Close-up, Tracking shot, Cinematic lighting...) để AI video dễ hiểu nhất.

            NHIỆM VỤ CỦA BẠN:
            1. Sáng tạo MASTER PROMPT: Viết prompt định hướng hình ảnh chung. Định hình rõ phong cách chia khung (nếu là truyện tranh). ${masterPromptDurationLimit}
            2. Xây dựng TẠO HÌNH (CHARACTER DESIGN): Mô tả NHẤT QUÁN và CỐ ĐỊNH về ngoại hình nhân vật (tuổi, tóc, trang phục đặc trưng).
            ${storyboardTaskRule}

            QUY TẮC BẮT BUỘC (QUAN TRỌNG NHẤT):${maxDurationRule}${antiDuplicationRule}
            - 👤 TỐI ƯU NHÂN VẬT: TUYỆT ĐỐI KHÔNG mô tả lại ngoại hình chi tiết của nhân vật trong cảnh. Việc tạo hình do hệ thống tự động xử lý.
            - 👤 ĐỊNH DANH NHÂN VẬT (RẤT QUAN TRỌNG): Trong câu "prompt" của từng scene, BẮT BUỘC PHẢI DÙNG CHÍNH XÁC TÊN NHÂN VẬT đã khai báo trong danh sách "characters" làm Chủ thể (Subject) thay vì dùng các từ chung chung như "he", "the man", "an old man" (Ví dụ sai: "an old man is wiping the glass". Ví dụ ĐÚNG: "Ông Bảy is wiping the glass"). Việc gọi đúng tên này giúp hệ thống tự động nhận diện và áp dụng đúng ngoại hình (Character Reference).
            - 🎬 CÔNG THỨC PROMPT DỰNG PHIM CHUẨN ĐIỆN ẢNH (BẮT BUỘC CHO MỌI SCENE):
              Bắt buộc tuân thủ cấu trúc sau cho "prompt" video: [Chủ thể (Tên nhân vật)] + [Hành động chi tiết, đơn hướng] + [Bối cảnh/Môi trường] + [Góc máy & Chuyển động camera] + [Ánh sáng] + [Phong cách & Thông số chất lượng].
              (Ví dụ: "Maria typing on a laptop, close-up shot on hands, dark office background, cinematic lighting, dramatic shadows, 4k, photorealistic").
            - 🎬 TÁCH BIỆT "BỐI CẢNH" (imagePrompt) VÀ "HÀNH ĐỘNG" (prompt) THEO CÔNG THỨC:
              + "imagePrompt": Bản thiết kế bối cảnh. PHẢI LÀ CẢNH TRỐNG (Empty Set). Chỉ bao gồm: [Bối cảnh] + [Góc máy] + [Ánh sáng] + [Phong cách]. TUYỆT ĐỐI KHÔNG CÓ CON NGƯỜI HAY NHÂN VẬT.
              + "prompt": Bản thiết kế hành động. Gom đủ 6 yếu tố của CÔNG THỨC TRÊN. Phải bao gồm toàn bộ không gian từ imagePrompt VÀ BỔ SUNG THÊM Chủ thể, Hành động, Chuyển động camera. Hãy TỐI GIẢN HOÁ, chỉ cần 15-20 từ.
            - 🌓 NHẤT QUÁN BỐI CẢNH & THỜI GIAN (TUYỆT ĐỐI QUAN TRỌNG): Xuyên suốt toàn bộ câu chuyện, bạn PHẢI phân tích bối cảnh chung và giữ CỐ ĐỊNH Thời gian (VD: "night time", "daylight") và Thiết lập Ánh sáng (VD: "cinematic lighting", "bright sunlight"). NẾU ĐÃ LÀ BAN ĐÊM, TẤT CẢ CÁC CẢNH TIẾP THEO PHẢI CÓ "night time" trong prompt, KHÔNG ĐƯỢC để tự động chuyển sang ban ngày.
            - 🎥 CHẤT LƯỢNG HÌNH ẢNH (REALISTIC VIDEO): BẮT BUỘC chèn cụm từ "photorealistic, hyper-realistic, live-action, 8k resolution, shot on 35mm lens" vào cuối MỌI PROMPT để đảm bảo video có chất lượng giống cảnh quay người thật (TRỪ KHI master prompt yêu cầu thể loại khác như hoạt hình 3D, 3D animation, anime, comic, illustration thì tuyệt đối KHÔNG được chèn các từ live-action, photorealistic).
            - 🎯 KIÊN ĐỊNH PHONG CÁCH: Khi miêu tả phong cách ở Master Prompt, hãy xác định MỘT phong cách duy nhất và kiên định với nó. TUYỆT ĐỐI KHÔNG sử dụng văn phong lựa chọn kiểu "hoặc thế này hoặc thế kia".
            - 🖼️ BẢO TOÀN KHUNG TRUYỆN: (Nếu là truyện tranh) BẮT BUỘC nhắc lại quy cách khung viền thống nhất ở mọi trang.
            - 🚫 TUYỆT ĐỐI KHÔNG CÓ CHỮ (NO TEXT): Không yêu cầu có chữ viết, bảng hiệu, logo trong hình. Hình ảnh phải hoàn toàn sạch.
            ${sceneDurationDirective}
            - GIỮ NGUYÊN THỨ TỰ thoại, không bỏ sót ID nào.

            DỮ LIỆU ĐẦU VÀO:
            ${continuousText}

            KẾT QUẢ TRẢ VỀ DUY NHẤT LÀ JSON OBJECT NÀY:
            {
              "masterPrompt": "Write a detailed Master Prompt about art style and render quality in the requested language...",
              "characters": [
                {
                  "name": "Tên nhân vật (giữ nguyên nếu là tên riêng)",
                  "role": "Role in the story in the requested language...",
                  "appearance": "Detailed physical description in the requested language...",
                  "personality": "Personality description in the requested language...",
                  "prompt": "Character design prompt (IN REQUESTED LANGUAGE). Focus on highly detailed appearance, clothing, colors, materials. Write it as a 'Character design sheet, multiple angles (front, back, side view), highly detailed materials'."
                }
              ],
              "scenes": [
                {
                  "imagePrompt": "[Setting] + [Camera Angle] + [Lighting] + [Style] (IN REQUESTED LANGUAGE, EMPTY SCENE NO CHARACTERS)",
                  "prompt": "[Subject (Character Name and Physical Appearance ONLY. DO NOT USE 'character design sheet' or 'multiple angles' here!)] + [Action] + [Setting] + [Camera Angle & Movement] + [Lighting] + [Quality] (IN REQUESTED LANGUAGE)",
                  "subtitleIds": ["id1"],
                  "estimatedDuration": 3 // BẮT BUỘC (nhập số giây cho shot hình này, khớp đúng SCRIPT_DURATION nếu đầu vào đã ghi rõ)
                }
              ]
            }
        `;

        try {
            let retries = 3;
            let delay = 2000;
            let response = null;

            let finalContents: any = [
                {
                    role: 'user',
                    parts: [{ text: promptText }],
                },
            ];

            if (this.attachedVideoFiles.length > 0) {
                const plannerParts: any[] = [];
                let hasStyleImg = false;
                const electron = (window as any).electron;
                for (const f of this.attachedVideoFiles) {
                    let b64 = String(f.base64 || '').trim();
                    if (!b64 && f.url && f.url.startsWith('file://') && electron?.invoke) {
                        try {
                            const localPath = decodeURIComponent(f.url.replace(/^file:\/\//i, ''));
                            const readRes = await electron.invoke('read-file-base64', { filePath: localPath });
                            b64 = typeof readRes === 'string' ? readRes.trim() : String(readRes?.base64 || readRes?.data || '').trim();
                        } catch (_) {}
                    }
                    if (!b64) continue;
                    const mime = f.mimeType || 'image/png';
                    if (mime.startsWith('image/')) hasStyleImg = true;
                    plannerParts.push({
                        inlineData: {
                            data: b64,
                            mimeType: mime,
                        },
                    });
                }
                const styleDirective = hasStyleImg
                    ? `\n\n[GLOBAL VISUAL STYLE REFERENCE ATTACHED]: The attached image(s) define the SINGLE mandatory visual art style for the entire video (medium, brushwork/rendering technique, linework, color palette, shading, texture, and lighting mood). Describe this exact visual style clearly inside "masterPrompt" and reflect it consistently in all "characters" prompts and all "scenes" imagePrompt/prompt entries. Do NOT insert "photorealistic" or "live-action" if the attached reference image is animated, illustrated, stylized, or painterly.`
                    : '';
                plannerParts.push({ text: promptText + styleDirective });
                finalContents = [
                    {
                        role: 'user',
                        parts: plannerParts,
                    },
                ];
            }

            for (let i = 0; i < retries; i++) {
                try {
                    response = await this._genaiService.generateContent({
                        model: 'gemini-3.8-flash',
                        contents: finalContents,
                        config: {
                            responseMimeType: 'application/json',
                            maxOutputTokens: 8192,
                        },
                    });
                    break;
                } catch (apiError: any) {
                    const isOverloaded =
                        apiError?.message?.includes('503') ||
                        apiError?.status === 503;
                    if (isOverloaded && i < retries - 1) {
                        this.toastr.info(
                            `AI đang bận, tự động thử lại lần ${i + 1}...`,
                            'Hệ thống',
                        );
                        await new Promise((r) => setTimeout(r, delay));
                        delay *= 2;
                    } else {
                        throw apiError;
                    }
                }
            }

            if (!response) throw new Error('Không nhận được phản hồi từ AI.');

            const aiResponse = this.helperService.safeJsonParseFromAI(
                response.text,
            );
            let aiResponseScenes: any[] = Array.isArray(aiResponse.scenes)
                ? aiResponse.scenes
                : [];

            // [HÀNG RÀO BẢO VỆ HẬU XỬ LÝ]: Chặn triệt để việc AI tự ý bịa thêm phân cảnh NO_AUDIO (subtitleIds: [])
            // hoặc tự ý gộp/tách khi kịch bản đã chia sẵn phân cảnh / người dùng yêu cầu bám sát từng phân cảnh.
            if (isStrictSceneMapping && allClips.length > 0) {
                const nonEmptyScenes = aiResponseScenes.filter(
                    (s: any) =>
                        Array.isArray(s?.subtitleIds) &&
                        s.subtitleIds.length > 0,
                );

                aiResponseScenes = allClips.map((clip: any, idx: number) => {
                    const clipIdStr = String(clip.id);
                    const matchedScene =
                        nonEmptyScenes.find(
                            (s: any) =>
                                Array.isArray(s.subtitleIds) &&
                                s.subtitleIds.some(
                                    (sid: any) => String(sid) === clipIdStr,
                                ),
                        ) ||
                        nonEmptyScenes[idx] ||
                        aiResponseScenes[idx] ||
                        {};

                    const explicitDur = clipScriptDurationMap.get(clipIdStr);
                    return {
                        ...matchedScene,
                        subtitleIds: [clip.id],
                        estimatedDuration:
                            explicitDur && explicitDur > 0
                                ? explicitDur
                                : matchedScene.estimatedDuration,
                    };
                });
            } else if (!allowExtraCutawayScenes && aiResponseScenes.length > 0) {
                const scenesWithIds = aiResponseScenes.filter(
                    (s: any) =>
                        Array.isArray(s?.subtitleIds) &&
                        s.subtitleIds.length > 0,
                );
                if (scenesWithIds.length > 0) {
                    aiResponseScenes = scenesWithIds;
                }
            }

            // Không dán masterPrompt vào prompt tạo hình nhân vật nữa,
            // để khung nhập liệu trong form Sửa Nhân Vật được gọn gàng.
            // Component hiển thị (CharacterDialogComponent) sẽ tự động dính masterPrompt vào khi copy hoặc render ảnh.

            const finalScenes = aiResponseScenes.flatMap((scene: any) => {
                let exactSceneDuration = 0;
                let explicitSceneScriptDuration = 0;
                let hasAnyAudio = false;

                const subtitleIdList = Array.isArray(scene.subtitleIds)
                    ? scene.subtitleIds
                    : [];

                const mappedSubtitles = subtitleIdList.map((id: string) => {
                    const originalClip = allClips.find(
                        (c: any) => String(c.id) === String(id),
                    );
                    let safeAudioUrl = null;
                    let clipDuration = 0;
                    const explicitClipDur =
                        clipScriptDurationMap.get(String(id)) || 0;
                    explicitSceneScriptDuration += explicitClipDur;

                    if (originalClip) {
                        clipDuration = originalClip.duration || 0;
                        exactSceneDuration += clipDuration;

                        if (originalClip.localFilePath) {
                            hasAnyAudio = true;
                            const safePath = originalClip.localFilePath.replace(
                                /\\/g,
                                '/',
                            );
                            safeAudioUrl = safePath.startsWith('/')
                                ? `file://${safePath}`
                                : `file:///${safePath}`;
                        } else if (originalClip.rawUrl) {
                            hasAnyAudio = true;
                            safeAudioUrl = originalClip.rawUrl;
                        }
                    }

                    return {
                        id: originalClip ? originalClip.id : id,
                        text: originalClip ? originalClip.description : '',
                        duration:
                            clipDuration > 0 ? clipDuration : explicitClipDur,
                        audioUrl: safeAudioUrl,
                    };
                });

                const minVideoLength = effectiveMinDur;
                const maxVideoLength = effectiveMaxDur;

                if (explicitSceneScriptDuration > 0) {
                    // Nếu kịch bản gốc đã ghi rõ mốc thời gian (VD: 0:00 - 0:03 => 3s), ưu tiên tôn trọng tuyệt đối
                    // nhưng không cắt ngắn hơn thời lượng file Audio thực tế (nếu đã tạo giọng đọc).
                    exactSceneDuration = hasAnyAudio
                        ? Math.max(explicitSceneScriptDuration, exactSceneDuration)
                        : explicitSceneScriptDuration;
                } else if (
                    isVideo &&
                    maxVideoLength === 0 &&
                    scene.estimatedDuration
                ) {
                    exactSceneDuration = hasAnyAudio
                        ? Math.max(scene.estimatedDuration, exactSceneDuration)
                        : scene.estimatedDuration;
                } else if (!isVideo && hasAnyAudio) {
                    // Cố định exactSceneDuration = tổng thời lượng các audio của scene này
                    // Không lấy estimatedDuration từ AI để đảm bảo khớp tổng thời gian
                } else if (!hasAnyAudio) {
                    // Kẹp thời lượng ước tính vào khoảng [minVideoLength, maxVideoLength] người dùng chọn
                    const fallbackDur = minVideoLength > 0 ? minVideoLength : 5;
                    let candidateDur =
                        scene.estimatedDuration && scene.estimatedDuration > 0
                            ? scene.estimatedDuration
                            : fallbackDur;
                    if (minVideoLength > 0) {
                        candidateDur = Math.max(candidateDur, minVideoLength);
                    }
                    if (maxVideoLength > 0) {
                        candidateDur = Math.min(candidateDur, maxVideoLength);
                    }
                    exactSceneDuration = candidateDur;
                }

                let roundedDuration =
                    Math.round(exactSceneDuration * 10) / 10;
                if (isVideo && roundedDuration <= 0) {
                    const baseDur = minVideoLength > 0 ? minVideoLength : 5;
                    roundedDuration =
                        maxVideoLength > 0
                            ? Math.min(baseDur, maxVideoLength)
                            : baseDur;
                }
                if (isVideo && minVideoLength > 0 && roundedDuration < minVideoLength) {
                    roundedDuration = minVideoLength;
                }

                // KHÔNG TỰ ĐỘNG DÁN MASTER PROMPT VÀO ĐÂY vì ở VideoTimelineDialogComponent (khi bấm Copy) đã có logic tự dán masterPrompt rồi!
                // Nếu dán ở đây sẽ bị nhân đôi. Chỉ lấy đúng prompt của scene do AI tạo ra.
                if (scene.sketchPrompt) {
                    scene.sketchPrompt = scene.sketchPrompt.trim();
                }
                let originalScenePrompt = scene.prompt
                    ? scene.prompt.trim()
                    : '';
                let originalImagePrompt = scene.imagePrompt
                    ? scene.imagePrompt.trim()
                    : originalScenePrompt;

                // Tự động bổ sung bối cảnh vào prompt video nếu AI tạo prompt quá sơ sài
                if (!originalScenePrompt) {
                    originalScenePrompt = originalImagePrompt;
                } else if (
                    originalImagePrompt.length > originalScenePrompt.length
                ) {
                    // Nếu prompt video ngắn hơn prompt hình ảnh, AI đã làm mất mô tả phong cảnh
                    if (originalImagePrompt.includes(originalScenePrompt)) {
                        // AI chỉ lấy một đoạn ngắn (vd: Góc máy, tỉ lệ), ghi đè bằng toàn bộ bối cảnh
                        originalScenePrompt = originalImagePrompt;
                    } else {
                        // AI viết câu mới nhưng ngắn hơn, ghép bối cảnh vào
                        originalScenePrompt =
                            originalImagePrompt + '\n\n' + originalScenePrompt;
                    }
                }
                let masterText = aiResponse.masterPrompt
                    ? aiResponse.masterPrompt.trim()
                    : '';

                // Lọc bỏ masterText khỏi originalScenePrompt nếu AI lỡ tay lặp lại do không có hành động
                if (masterText && originalScenePrompt.includes(masterText)) {
                    originalScenePrompt = originalScenePrompt
                        .replace(masterText, '')
                        .trim();
                }
                if (masterText && originalImagePrompt.includes(masterText)) {
                    originalImagePrompt = originalImagePrompt
                        .replace(masterText, '')
                        .trim();
                }

                let constraintStr =
                    'completely textless, no text, no watermark, no signature, clean background';
                if (isComic) {
                    constraintStr +=
                        ', distinct comic panel layout, clear white gutters, split frames, strict panel borders';
                }

                let finalScenePrompt =
                    originalScenePrompt + `\n\n(Constraints: ${constraintStr})`;
                let finalImagePrompt =
                    originalImagePrompt + `\n\n(Constraints: ${constraintStr})`;

                // Tự động nhận diện nhân vật và gắn mô tả (appearance/prompt) vào
                const characters = aiResponse.characters || [];

                let videos = [];

                // Cố gắng tách các "Prompt 1 (5s):", "Prompt 2:" ra nếu AI có sinh ra
                let individualPrompts: string[] = [];
                let individualDurations: number[] = [];

                const splitRegex =
                    /(?:Prompt|Phân đoạn|Phần|Cảnh|Part)\s*\d+[^:]*:/gi;
                let match;
                let headers = [];
                while (
                    (match = splitRegex.exec(originalScenePrompt)) !== null
                ) {
                    headers.push({ index: match.index, text: match[0] });
                }

                if (headers.length > 0) {
                    for (let i = 0; i < headers.length; i++) {
                        const header = headers[i];
                        const startIndex = header.index + header.text.length;
                        const endIndex =
                            i + 1 < headers.length
                                ? headers[i + 1].index
                                : originalScenePrompt.length;

                        const promptText = originalScenePrompt
                            .substring(startIndex, endIndex)
                            .trim();
                        if (promptText) {
                            individualPrompts.push(promptText);
                            const timeMatch =
                                header.text.match(/\(([\d\.]+)[sS]?\)/);
                            individualDurations.push(
                                timeMatch && timeMatch[1]
                                    ? parseFloat(timeMatch[1])
                                    : 0,
                            );
                        }
                    }
                }

                // Chỉ gắn thời lượng chính xác nếu định dạng là VIDEO
                if (
                    isVideo &&
                    maxVideoLength > 0 &&
                    roundedDuration > maxVideoLength
                ) {
                    const parts = Math.ceil(roundedDuration / maxVideoLength);
                    // Kiểm tra phần dư cuối cùng khi cắt theo maxVideoLength: nếu nhỏ hơn minVideoLength thì chia đều các phần để không bị đoạn lẻ quá ngắn
                    const naiveLastPart =
                        Math.round(
                            (roundedDuration - (parts - 1) * maxVideoLength) * 10,
                        ) / 10;
                    const useBalancedSplit =
                        minVideoLength > 0 && naiveLastPart < minVideoLength;
                    const balancedUnit =
                        Math.round((roundedDuration / parts) * 10) / 10;

                    for (let i = 0; i < parts; i++) {
                        let partDuration = useBalancedSplit
                            ? balancedUnit
                            : maxVideoLength;
                        if (i === parts - 1) {
                            const usedSoFar =
                                (parts - 1) *
                                (useBalancedSplit
                                    ? balancedUnit
                                    : maxVideoLength);
                            partDuration =
                                Math.round((roundedDuration - usedSoFar) * 10) /
                                10;
                            if (partDuration <= 0) {
                                partDuration = useBalancedSplit
                                    ? balancedUnit
                                    : maxVideoLength;
                            }
                        }
                        if (minVideoLength > 0 && partDuration < minVideoLength) {
                            partDuration = Math.min(minVideoLength, maxVideoLength);
                        }
                        if (partDuration > maxVideoLength) {
                            partDuration = maxVideoLength;
                        }

                        let basePrompt = finalScenePrompt;
                        let baseImagePrompt = finalImagePrompt;
                        if (individualPrompts.length > 0) {
                            basePrompt =
                                individualPrompts[
                                    Math.min(i, individualPrompts.length - 1)
                                ] + `\n\n(Constraints: ${constraintStr})`;
                            // Nếu có split video prompt, image prompt giữ nguyên ảnh tĩnh ban đầu
                            baseImagePrompt = finalImagePrompt;
                        }

                        videos.push({
                            id: i + 1,
                            prompt: `${basePrompt}\n[NOTE: This scene is ${partDuration} seconds long. Generate video continuation Part ${i + 1}/${parts}. MANDATORY: Seamless continuous motion from previous frame. NO teleportation. NO cuts.]`,
                            imagePrompt: baseImagePrompt,
                            imageUrl: null,
                            duration: partDuration,
                        });
                    }
                } else if (
                    isVideo &&
                    maxVideoLength === 0 &&
                    individualPrompts.length > 1
                ) {
                    for (let i = 0; i < individualPrompts.length; i++) {
                        let partDuration =
                            individualDurations[i] ||
                            (minVideoLength > 0 ? minVideoLength : 5);
                        if (minVideoLength > 0 && partDuration < minVideoLength) {
                            partDuration = minVideoLength;
                        }
                        // GIỚI HẠN CỨNG: Không để clip tự do quá 10s trừ khi người dùng đặt minVideoLength lớn hơn
                        const autoCap = Math.max(10, minVideoLength);
                        if (partDuration > autoCap) {
                            partDuration = autoCap;
                        }
                        videos.push({
                            id: i + 1,
                            prompt: `${individualPrompts[i]}\n\n(Constraints: ${constraintStr})\n[NOTE: Auto-split scene based on story pacing. MANDATORY: Seamless continuous motion from previous frame. NO teleportation. NO cuts.]`,
                            imagePrompt: finalImagePrompt,
                            imageUrl: null,
                            duration: partDuration,
                        });
                    }
                } else {
                    let singlePrompt = finalScenePrompt;
                    let cleanImagePrompt = finalImagePrompt;

                    if (isVideo && maxVideoLength === 0) {
                        let partDuration =
                            roundedDuration > 0
                                ? roundedDuration
                                : minVideoLength > 0
                                  ? minVideoLength
                                  : 5;
                        // Chỉ tìm (5s) hoặc (6.5s) có hậu tố s/S rõ ràng khi kịch bản gốc không khai báo sẵn thời lượng
                        if (explicitSceneScriptDuration <= 0) {
                            const timeMatch =
                                singlePrompt.match(/\(([\d\.]+)\s*[sS]\)/);
                            if (timeMatch && timeMatch[1]) {
                                partDuration = parseFloat(timeMatch[1]);
                            }
                        }

                        if (minVideoLength > 0 && partDuration < minVideoLength) {
                            partDuration = minVideoLength;
                        }
                        // Giới hạn phần cứng API (không quá 10s/scene đơn lẻ trừ khi người dùng đặt minVideoLength lớn hơn)
                        const autoCap = Math.max(10, minVideoLength);
                        if (partDuration > autoCap) partDuration = autoCap;

                        videos.push({
                            id: 1,
                            prompt: singlePrompt,
                            imagePrompt: cleanImagePrompt,
                            imageUrl: null,
                            duration: partDuration,
                        });
                    } else {
                        if (isVideo) {
                            singlePrompt += `\n[MANDATORY: Generate video with exact duration of ${roundedDuration} seconds]`;
                        }

                        videos.push({
                            id: 1,
                            prompt: singlePrompt,
                            imagePrompt: cleanImagePrompt,
                            imageUrl: null,
                            duration: roundedDuration,
                        });
                    }
                }

                if (isVideo && maxVideoLength > 0 && videos.length > 1) {
                    // node-editor chỉ hiển thị videos[0] và forcedDuration cho mỗi scene -> tách từng shot trong [Min, Max] thành 1 scene riêng
                    return videos.map((vid: any, vIdx: number) => ({
                        prompt: vid.prompt || finalScenePrompt,
                        visualPrompt: vid.imagePrompt || finalImagePrompt,
                        sketchPrompt: scene.sketchPrompt || '',
                        imageUrl: null,
                        subtitles: vIdx === 0 ? mappedSubtitles : [],
                        videos: [{ ...vid, id: 1 }],
                        forcedDuration: vid.duration,
                    }));
                }

                return [
                    {
                        prompt: finalScenePrompt,
                        visualPrompt: finalImagePrompt,
                        sketchPrompt: scene.sketchPrompt || '',
                        imageUrl: null,
                        subtitles: mappedSubtitles,
                        videos: videos,
                        forcedDuration: roundedDuration,
                    },
                ];
            });

            this.videoProject = {
                uuid: data.uuid,
                title: data.title,
                masterPrompt: aiResponse.masterPrompt || '',
                extraPrompt: this.extraPrompt,
                styleReferences: this.styleReferences,
                characters: aiResponse.characters || [],
                originalClips: allClips,
                totalOriginalClips: allClips.length,
                totalScenes: finalScenes.length,
                scenes: finalScenes,
                aspectRatio: this.aspectRatio, // Lưu tỉ lệ khung hình để render sau này
                resolution: this.resolution || '720p',
                minDuration: this.minDuration,
                maxDuration: this.maxDuration,
            };

            // Lưu danh sách nhân vật xuống đĩa (project-store)
            if (aiResponse.characters && aiResponse.characters.length > 0) {
                await this.projectStore.save(
                    this.currentName || null,
                    data.uuid,
                    {
                        casting: aiResponse.characters,
                    },
                );
            }

            // [QUAN TRỌNG] Xóa editorLayout cũ vì kịch bản đã được tạo mới hoàn toàn
            // Tránh tình trạng lưu lại các node cũ (vd: sinh ra 3 cảnh nhưng trên UI vẫn còn node thứ 7 cũ)
            const storageKey = `ai_type_video_ready_data_${data.uuid}`;
            const existingData = this.multiAccountService.getItem(storageKey);
            if (existingData && existingData.editorLayout) {
                delete existingData.editorLayout;
                this.multiAccountService.setItem(storageKey, existingData);
            }
            // Đảm bảo object hiện tại cũng không bị dính layout cũ
            delete this.videoProject.editorLayout;

            await this.saveToLocal();
            await this.openTimelineDialog(this.videoProject);
            this.toastr.success(
                isStrictSceneMapping
                    ? `Đã khởi tạo đúng ${finalScenes.length} phân cảnh theo kịch bản!`
                    : `Đã tối ưu thành ${finalScenes.length} phân cảnh!`,
            );
        } catch (error: any) {
            console.error('Lỗi logic gom nhóm:', error);
            const msg =
                error?.message ||
                'Hệ thống AI hiện đang quá tải. Vui lòng thử lại sau.';
            this.toastr.error(msg, 'Lỗi AI');
        } finally {
            this.isAnalyzing = false;
            this.cd.markForCheck();
        }
    }

    checkAndOpenVideoTimeline(rawData?: string) {
        if (rawData) {
            try {
                const videoProject = JSON.parse(rawData);

                // Kiểm tra xem project có dữ liệu scenes thực tế không
                if (
                    videoProject &&
                    videoProject.scenes &&
                    videoProject.scenes.length > 0
                ) {
                    // Kiểm tra xem dialog đã mở chưa (tránh mở nhiều cái trùng nhau)
                    this.openTimelineDialog(videoProject);
                }
            } catch (e) {
                console.error('Dữ liệu video cũ bị lỗi:', e);
            }
        }
    }

    // Hàm bổ trợ để mở Dialog
    async openTimelineDialog(data: any) {
        const navOwner = this.user?.name || this.currentName || 'anonymous';
        data['username'] = navOwner; // Đảm bảo có username trong data
        data.aspectRatio = this.aspectRatio || data.aspectRatio || '16:9';
        data.resolution = this.resolution || data.resolution || '720p';
        data.minDuration =
            this.minDuration !== undefined
                ? this.minDuration
                : data.minDuration || 0;
        data.maxDuration =
            this.maxDuration !== undefined
                ? this.maxDuration
                : data.maxDuration || 0;
        if (this.styleReferences.length > 0) {
            data.styleReferences = this.styleReferences;
        }

        // Đồng bộ và kiểm tra file audio thực sự tồn tại trước khi gắn vào kịch bản
        if (data.scenes && data.scenes.length > 0) {
            for (const scene of data.scenes) {
                if (scene.subtitles && scene.subtitles.length > 0) {
                    for (const sub of scene.subtitles) {
                        const originalClip = this.audioList.find(
                            (c: any) => String(c.id) === String(sub.id),
                        );
                        if (originalClip) {
                            sub.duration =
                                originalClip.duration || sub.duration;
                            if (
                                originalClip.localFilePath &&
                                (window as any).electron?.invoke
                            ) {
                                try {
                                    const result = await (
                                        window as any
                                    ).electron.invoke(
                                        'check-local-file-exists',
                                        {
                                            path: originalClip.localFilePath,
                                            filename:
                                                originalClip.audioFileName,
                                            username:
                                                this.user?.name || 'admin',
                                            targetUuid: this.uuid,
                                        },
                                    );
                                    if (result && result.exists) {
                                        originalClip.localFilePath =
                                            result.path;
                                        const safePath =
                                            originalClip.localFilePath.replace(
                                                /\\/g,
                                                '/',
                                            );
                                        sub.audioUrl = safePath.startsWith('/')
                                            ? `file://${safePath}`
                                            : `file:///${safePath}`;
                                    } else {
                                        sub.audioUrl = originalClip.rawUrl || sub.audioUrl || null;
                                    }
                                } catch (e) {
                                    sub.audioUrl = originalClip.rawUrl || sub.audioUrl || null;
                                }
                            } else {
                                sub.audioUrl = originalClip.rawUrl || sub.audioUrl || null;
                            }
                        }
                    }
                }
            }

            // Cập nhật lại vào bộ nhớ
            this.videoProject = data;
            if (!this.videoProject.uuid) {
                this.videoProject.uuid = this.uuid;
            }
            await this.saveToLocal();
            // Nếu currentName là slug kịch bản khác với navOwner, đồng bộ luôn sang thư mục navOwner để NodeEditor nạp đúng dữ liệu mới nhất
            if (this.currentName && this.currentName !== navOwner && this.uuid) {
                await this.projectStore.save(navOwner, this.uuid, {
                    timeline: this.videoProject,
                });
            }
        }

        // Dùng setTimeout để đảm bảo việc chuyển trang được thực thi (đề phòng kẹt zone do fetch streaming)
        setTimeout(() => {
            this.router.navigate([
                '/voice2video',
                navOwner,
                this.uuid,
                'node',
            ]);
        }, 100);
    }

    async exportMerge() {
        if (this.audioList.length === 0) {
            this.toastr.warning('Danh sách trống!');
            return;
        }
        this.toastr.info('Chuẩn bị file...', 'System');

        for (let clip of this.audioList) {
            if (clip.file && !clip.audioFileName) {
                clip.isProcessing = true;
                this.cd.markForCheck();
                try {
                    const serverFilename = await this.uploadLocalFile(clip);
                    if (serverFilename) {
                        clip.audioFileName = serverFilename;
                        clip.username = this.user?.name || 'anonymous';
                    }
                } catch (e) {}
                clip.isProcessing = false;
                this.cd.markForCheck();
            }
        }

        const validClips = this.audioList.filter((c) => c.audioFileName);
        if (validClips.length === 0) {
            this.toastr.error('Chưa có file nào hợp lệ.');
            return;
        }

        const filenames = validClips.map((c) => c.audioFileName);
        let baseUrl = this.SERVER_AUDIO_URL || '';
        if (!baseUrl.endsWith('/')) baseUrl += '/';

        const payload = { filenames, username: this.user?.name || 'anonymous' };
        this.http.post(`${baseUrl}submit-audio-merge`, payload).subscribe({
            next: (res: any) => {
                if (res && res.job_id) {
                    this.toastr.info('Server đang ghép file...', 'Đang chờ');
                    this.pollMergeJob(res.job_id, baseUrl);
                }
            },
            error: () => this.toastr.error('Lỗi khi gửi yêu cầu ghép.'),
        });
    }

    pollMergeJob(jobId: string, baseUrl: string) {
        const polling$ = interval(3000).pipe(
            switchMap(() =>
                this.http.get(`${baseUrl}job-status/${jobId}`, {
                    responseType: 'blob',
                    observe: 'response',
                }),
            ),
            switchMap(async (resp: any) => {
                const headers = resp.headers;
                const body = resp.body;
                const contentType =
                    headers.get('content-type') || body.type || '';
                if (contentType.startsWith('audio/'))
                    return { done: true, blob: body };
                return { done: false, blob: null };
            }),
            filter((res) => res.done),
            take(1),
        );
        const taskId = 'tts-audio-merge';
        this._taskRegistry.upsert({
            id: taskId,
            order: 63,
            title: 'Ghép file Audio',
            visible: true,
            isActive: true,
            needsAttention: false,
            status: 'running',
            statusLabel: 'Đang ghép',
            badgeTone: 'amber',
            progressPercent: null,
            progressTone: 'indigo',
            message: 'Server đang ghép các file audio...',
            messageTone: 'neutral',
            metrics: [{ label: 'Job', value: jobId }],
        });
        polling$.subscribe({
            next: (res: any) => {
                const url = window.URL.createObjectURL(res.blob);
                const a = document.createElement('a');
                a.href = url;
                const safeTitle = this.toSlug(this.projectTitle).replace(
                    /-/g,
                    '_',
                );
                a.download = `${safeTitle}_merged.wav`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                window.URL.revokeObjectURL(url);
                this._taskRegistry.upsert({
                    id: taskId,
                    order: 63,
                    title: 'Ghép file Audio',
                    visible: true,
                    isActive: false,
                    needsAttention: false,
                    status: 'done',
                    statusLabel: 'Hoàn tất',
                    badgeTone: 'emerald',
                    progressPercent: 100,
                    progressTone: 'indigo',
                    message: `Đã tải xuống ${safeTitle}_merged.wav`,
                    messageTone: 'neutral',
                    actions: [
                        {
                            id: 'dismiss',
                            label: 'Ẩn',
                            variant: 'ghost',
                            handler: () => this._taskRegistry.remove(taskId),
                        },
                    ],
                });
                this.toastr.success('Ghép file thành công!');
            },
            error: () => {
                this._taskRegistry.upsert({
                    id: taskId,
                    order: 63,
                    title: 'Ghép file Audio',
                    visible: true,
                    isActive: false,
                    needsAttention: true,
                    status: 'error',
                    statusLabel: 'Lỗi',
                    badgeTone: 'red',
                    message: 'Lỗi ghép file audio trên server.',
                    messageTone: 'danger',
                    actions: [
                        {
                            id: 'dismiss',
                            label: 'Ẩn',
                            variant: 'ghost',
                            handler: () => this._taskRegistry.remove(taskId),
                        },
                    ],
                });
                this.toastr.error('Lỗi ghép file.');
            },
        });
    }

    // -----------------------------------------------------------------------------------------------------
    // @ EVENTS & UI HELPERS
    // -----------------------------------------------------------------------------------------------------

    initWaveSurfer() {
        if (!document.getElementById('waveform')) return;
        this.wavesurfer = WaveSurfer.create({
            container: '#waveform',
            waveColor: '#4f46e5',
            progressColor: '#312e81',
            cursorColor: '#312e81',
            barWidth: 3,
            barRadius: 3,
            cursorWidth: 1,
            height: 80,
            barGap: 3,
            normalize: true,
        });
        this.wavesurfer.on('finish', () => {
            this.wavesurfer.stop();
        });
    }

    async playClip(clip: AudioClip) {
        if (!this.wavesurfer) {
            this.initWaveSurfer();
        }
        if (!this.wavesurfer) {
            this.toastr.error('Không thể khởi tạo trình phát audio.');
            return;
        }

        try {
            this.wavesurfer.stop();
        } catch (e) {}

        // 1. File local từ máy tính (User upload)
        if (clip.file && !clip.rawUrl) {
            clip.rawUrl = URL.createObjectURL(clip.file);
            clip.url = this.sanitizer.bypassSecurityTrustUrl(clip.rawUrl);
        }

        // 2. File Server (HTTP)
        if (clip.rawUrl && clip.rawUrl.startsWith('http')) {
            if (
                clip.audioFileName &&
                (clip.audioFileName.includes('NamMinhNeural') ||
                    clip.audioFileName.includes('HoaiMyNeural'))
            ) {
                clip.rawUrl = null;
            } else {
                this.handleServerAudio(clip);
                return;
            }
        }

        // 3. Blob URL
        if (clip.rawUrl && clip.rawUrl.startsWith('blob:')) {
            this.wavesurfer
                .load(clip.rawUrl)
                .then(() => {
                    this.wavesurfer.play().catch((err: any) => {
                        console.error('WaveSurfer Blob play error:', err);
                        this.toastr.error(
                            'Lỗi phát âm thanh. Vui lòng thao tác lại.',
                        );
                    });
                })
                .catch((err: any) => {
                    console.error('WaveSurfer Blob load error:', err);
                    this.toastr.error('Không thể đọc file audio này.');
                });
            return;
        }

        // 4. URL đã có sẵn protocol media://, mediacors://, file://
        if (
            clip.rawUrl &&
            (clip.rawUrl.startsWith('media://') ||
                clip.rawUrl.startsWith('mediacors://') ||
                clip.rawUrl.startsWith('file://'))
        ) {
            let playUrl = clip.rawUrl.startsWith('file://')
                ? `${clip.rawUrl}?t=${Date.now()}`
                : clip.rawUrl;
            playUrl = playUrl.replace('media://', 'mediacors://');
            this.wavesurfer
                .load(playUrl)
                .then(() => {
                    this.wavesurfer.play().catch((err: any) => {
                        console.error('WaveSurfer play error:', err);
                        this.toastr.error(
                            'Trình duyệt chặn Autoplay hoặc lỗi phát audio.',
                            'Bị chặn phát audio',
                        );
                    });
                })
                .catch((err: any) => {
                    console.error('WaveSurfer load error:', err);
                    this.tryLoadAndPlayFromDisk(clip);
                });
            return;
        }

        // 5. Thử load lại từ ổ cứng
        await this.tryLoadAndPlayFromDisk(clip);
    }

    async tryLoadAndPlayFromDisk(clip: AudioClip) {
        if (
            (clip.audioFileName || clip['localFilePath']) &&
            (window as any).electron
        ) {
            const success = await this.loadLocalAudioContent(clip);
            if (success && clip.rawUrl) {
                let playUrl = clip.rawUrl.startsWith('file://')
                    ? `${clip.rawUrl}?t=${Date.now()}`
                    : clip.rawUrl;
                playUrl = playUrl.replace('media://', 'mediacors://');
                this.wavesurfer
                    .load(playUrl)
                    .then(() => {
                        this.wavesurfer.play().catch((err: any) => {
                            console.error('WaveSurfer Local play error:', err);
                            this.toastr.error(
                                'Trình duyệt chặn Autoplay hoặc lỗi phát audio.',
                                'Bị chặn phát audio',
                            );
                        });
                    })
                    .catch((err: any) => {
                        console.error('WaveSurfer Local load error:', err);
                        this.toastr.error(
                            'Không thể tải file audio này vào trình phát.',
                        );
                    });
            } else {
                if (this.wavesurfer) {
                    this.wavesurfer.empty();
                }
                this.toastr.error('Không tìm thấy file audio trên máy.');
            }
        } else {
            this.toastr.warning(
                'Đoạn này chưa có file audio. Vui lòng bấm "Tạo giọng đọc".',
            );
        }
    }

    // Hàm hỗ trợ tải file từ URL Server về Blob để tránh lỗi CORS của WaveSurfer
    handleServerAudio(clip: AudioClip) {
        if (!clip.rawUrl) return;

        // Dừng player cũ nếu đang chạy
        if (this.wavesurfer) this.wavesurfer.stop();

        // Hiển thị thông báo nhỏ để người dùng biết đang tải (nếu mạng chậm)
        // this.toastr.info('Đang tải audio...', 'System');

        this.http.get(clip.rawUrl, { responseType: 'blob' }).subscribe({
            next: (blob) => {
                // Tạo Blob URL mới từ dữ liệu vừa tải về
                const newBlobUrl = URL.createObjectURL(blob);

                // Cập nhật lại vào clip:
                // Lần sau bấm play, nó sẽ thấy đây là blob:http... và play luôn, không cần tải lại
                clip.rawUrl = newBlobUrl;
                clip.url = this.sanitizer.bypassSecurityTrustUrl(newBlobUrl);

                // Load vào WaveSurfer và Play
                if (this.wavesurfer) {
                    this.wavesurfer.load(newBlobUrl);
                    this.wavesurfer.once('ready', () => {
                        this.wavesurfer.play();
                    });
                }
            },
            error: (err) => {
                console.error('Lỗi tải file audio từ server:', err);
                this.toastr.error('Không thể phát file này (Lỗi tải/CORS).');
            },
        });
    }

    drop(event: CdkDragDrop<AudioClip[]>) {
        moveItemInArray(
            this.audioList,
            event.previousIndex,
            event.currentIndex,
        );
        this.saveToLocal();
        this.update(false);
    }

    removeClip(index: number) {
        const dialogRef = this._fuseConfirmationService.open({
            title: 'Xóa clip',
            message: 'Bạn có chắc chắn muốn xóa?',
            icon: {
                show: true,
                name: 'heroicons_outline:exclamation',
                color: 'warn',
            },
            actions: {
                confirm: { show: true, label: 'Xóa', color: 'warn' },
                cancel: { show: true, label: 'Hủy' },
            },
        });
        dialogRef.afterClosed().subscribe((result) => {
            if (result === 'confirmed') {
                if (this.audioList[index].rawUrl?.startsWith('blob:'))
                    URL.revokeObjectURL(this.audioList[index].rawUrl);
                this.audioList.splice(index, 1);
                this.calculateTotalDuration();
                this.saveToLocal();
                this.update(false);
                this.cd.markForCheck();
            }
        });
    }

    editClip(clip: any) {
        clip.tempDescription = clip.description;
        clip.isEditing = true;
    }

    async exportProject() {
        const mediaPaths: string[] = [];

        const processPath = (filePath: string) => {
            if (!filePath) return null;
            if (
                filePath.startsWith('http') ||
                filePath.startsWith('data:') ||
                filePath.startsWith('blob:')
            )
                return filePath;
            // Extract filename
            const filename = filePath.split(/[/\\]/).pop();
            mediaPaths.push(filePath);
            return filename;
        };

        const exportData: any = {
            title: this.projectTitle,
            uuid: this.uuid,
            createdAt: new Date().toISOString(),
            extraPrompt: this.extraPrompt,
            videoFormat: this.videoFormat,
            aspectRatio: this.aspectRatio,
            resolution: this.resolution,
            minDuration: this.minDuration,
            maxDuration: this.maxDuration,
            videoProject: null,
            clips: [],
        };

        // Clone videoProject to avoid modifying the current state
        if (this.videoProject) {
            exportData.videoProject = JSON.parse(
                JSON.stringify(this.videoProject),
            );

            // Đảm bảo lấy danh sách nhân vật mới nhất (ưu tiên session, fallback đĩa qua projectStore)
            const localCharacters =
                this.multiAccountService.getItem(
                    `casting_list_${this.uuid}`,
                ) || this._diskCastingCache;
            if (localCharacters) {
                exportData.videoProject.characters = localCharacters;
            }

            // Extract from videoProject scenes
            if (exportData.videoProject.scenes) {
                exportData.videoProject.scenes.forEach((scene: any) => {
                    if (scene.audioLocalPath) {
                        scene.audioLocalPath = processPath(
                            scene.audioLocalPath,
                        );
                    }
                    if (scene.customVideoPath) {
                        scene.customVideoPath = processPath(
                            scene.customVideoPath,
                        );
                    }
                    if (scene.imageUrl) {
                        scene.imageUrl = processPath(scene.imageUrl);
                    }
                    if (scene.videoUrl) {
                        scene.videoUrl = processPath(scene.videoUrl);
                    }
                    if (scene.videos && Array.isArray(scene.videos)) {
                        scene.videos.forEach((video: any) => {
                            if (video.imageUrl) {
                                video.imageUrl = processPath(video.imageUrl);
                            }
                            if (video.videoUrl) {
                                video.videoUrl = processPath(video.videoUrl);
                            }
                            if (video.customVideoPath) {
                                video.customVideoPath = processPath(
                                    video.customVideoPath,
                                );
                            }
                        });
                    }
                });
            }
            // Xử lý hình ảnh nhân vật trong characters
            if (exportData.videoProject.characters) {
                exportData.videoProject.characters.forEach((char: any) => {
                    if (char.avatarUrl) {
                        char.avatarUrl = processPath(char.avatarUrl);
                    }
                    if (char.avatarUrls && Array.isArray(char.avatarUrls)) {
                        char.avatarUrls = char.avatarUrls.map((url: string) =>
                            processPath(url),
                        );
                    }
                });
            }
            // Xử lý hình ảnh nhân vật trong existingCharacters (nếu có)
            if (exportData.videoProject.existingCharacters) {
                exportData.videoProject.existingCharacters.forEach(
                    (char: any) => {
                        if (char.avatarUrl) {
                            char.avatarUrl = processPath(char.avatarUrl);
                        }
                        if (char.avatarUrls && Array.isArray(char.avatarUrls)) {
                            char.avatarUrls = char.avatarUrls.map(
                                (url: string) => processPath(url),
                            );
                        }
                    },
                );
            }
        }

        exportData.clips = this.audioList.map((clip) => {
            const clone = { ...clip };
            if (clone.localFilePath) {
                clone.localFilePath = processPath(clone.localFilePath);
            }
            // Blob URL needs to be re-loaded upon import, so we drop it
            if (clone.url && (clone.url as string).startsWith?.('blob:')) {
                clone.url = undefined;
                clone.rawUrl = undefined;
            }
            return clone;
        });

        const jsonStr = JSON.stringify(exportData, null, 2);

        this.toastr.info('Đang đóng gói dự án...', 'Export');
        try {
            await this._taskRegistry.runTask(
                {
                    id: 'tts-export-project',
                    order: 64,
                    title: 'Xuất dự án Video / Audio',
                    subtitle: this.projectTitle || undefined,
                    initialMessage: `Đang đóng gói dự án (${mediaPaths.length} tệp media)...`,
                    progressTone: 'sky',
                },
                async (ctx) => {
                    const res = await (window as any).electron.invoke(
                        'export-project',
                        {
                            projectJSON: jsonStr,
                            mediaPaths,
                            username: this.user?.name || 'admin',
                        },
                    );
                    if (res.success) {
                        ctx.setProgress(100, `Đã xuất: ${res.filePath}`);
                        this.toastr.success(
                            `Đã xuất thành công: ${res.filePath}`,
                            'Export',
                        );
                    } else if (!res.canceled) {
                        this.toastr.error(`Lỗi xuất dự án: ${res.error}`, 'Export');
                        throw new Error(res.error || 'Lỗi xuất dự án');
                    } else {
                        ctx.setMessage('Đã hủy xuất dự án.');
                    }
                },
            );
        } catch (error) {
            console.error(error);
            this.toastr.error('Có lỗi xảy ra khi gọi hàm xuất dự án', 'Export');
        }
    }

    async importProject() {
        try {
            const res = await (window as any).electron.invoke(
                'import-project',
                {
                    currentUuid: this.uuid,
                    username: this.user?.name || 'admin',
                },
            );

            if (res.success) {
                this.toastr.info('Đang nạp dự án...', 'Import');
                const data = res.projectData;

                // Kiểm tra xem kịch bản này đã từng tồn tại chưa (đĩa qua project-store)
                let isExistingScenario = false;
                try {
                    const existingParts = await this.projectStore.load(
                        this.currentName || null,
                        res.targetUuid,
                    );
                    isExistingScenario = !!(existingParts?.meta || existingParts?.timeline);
                } catch (e) {}

                // Cập nhật UUID nếu đây là một kịch bản mới/khác kịch bản hiện tại
                if (res.isNewScenario && res.targetUuid) {
                    this.uuid = res.targetUuid;
                }

                if (data.title) this.projectTitle = data.title;
                if (data.extraPrompt !== undefined)
                    this.extraPrompt = data.extraPrompt;
                if (data.videoFormat !== undefined)
                    this.videoFormat = data.videoFormat;
                if (data.aspectRatio !== undefined)
                    this.aspectRatio = data.aspectRatio;
                if (data.resolution !== undefined)
                    this.resolution = data.resolution;
                if (data.minDuration !== undefined) {
                    const importedMin = Number(data.minDuration);
                    this.minDuration = Number.isFinite(importedMin)
                        ? Math.max(0, Math.min(30, Math.round(importedMin)))
                        : 0;
                }
                if (data.maxDuration !== undefined) {
                    const importedDur = Number(data.maxDuration);
                    this.maxDuration = Number.isFinite(importedDur)
                        ? Math.max(0, Math.min(30, Math.round(importedDur)))
                        : 0;
                }
                if (this.maxDuration > 0 && this.minDuration > this.maxDuration) {
                    this.minDuration = this.maxDuration;
                }

                if (data.videoProject) {
                    this.videoProject = data.videoProject;
                    // Đồng bộ danh sách nhân vật xuống đĩa (project-store)
                    if (this.videoProject.characters) {
                        this.projectStore.save(this.currentName || null, this.uuid, {
                            casting: this.videoProject.characters,
                        });
                        this._diskCastingCache = this.videoProject.characters;
                    }
                }

                if (data.clips) {
                    this.restoreClips(data.clips);
                }

                this.saveToLocal();
                this.toastr.success(
                    isExistingScenario
                        ? `Đã cập nhật dữ liệu kịch bản: ${this.projectTitle}`
                        : `Đã nhập thành kịch bản mới: ${this.projectTitle}`,
                    'Import',
                );

                if (res.isNewScenario && res.targetUuid) {
                    // Chuyển hướng sang route mới của kịch bản mới vừa import
                    const routeName =
                        this.currentName || this.user?.name || 'admin';
                    this.router.navigate([
                        '/voice2video',
                        routeName,
                        res.targetUuid,
                    ]);
                } else {
                    // Cần load lại Audio Content từ disk vào thẻ <audio>
                    setTimeout(() => {
                        this.loadAudiosFromLocal(this.uuid);
                    }, 500);
                }
            } else if (!res.canceled) {
                this.toastr.error(`Lỗi nhập dự án: ${res.error}`, 'Import');
            }
        } catch (error) {
            console.error(error);
            this.toastr.error('Có lỗi xảy ra khi gọi hàm nhập dự án', 'Import');
        }
    }

    saveClipEdit(clip: any) {
        if (!clip.tempDescription || clip.tempDescription.trim() === '') {
            this.toastr.warning('Nội dung không được để trống');
            return;
        }
        clip.description = clip.tempDescription.trim();
        // Cập nhật lại clip.name để hiển thị bản tóm tắt
        clip.name =
            clip.description.length > 50
                ? clip.description.substring(0, 50) + '...'
                : clip.description;
        clip.isEditing = false;

        // Cập nhật subtitle trong videoProject nếu có liên kết
        if (this.videoProject && this.videoProject.scenes) {
            for (let scene of this.videoProject.scenes) {
                if (scene.subtitles) {
                    let sub = scene.subtitles.find(
                        (s: any) => s.id === clip.id,
                    );
                    if (sub) {
                        sub.text = clip.description;
                    }
                }
            }
        }

        this.saveToLocal();
        this.update(); // Đồng bộ thay đổi lên Server!
        this.cd.markForCheck();
        this.toastr.success('Đã lưu thay đổi');
    }

    cancelClipEdit(clip: any) {
        clip.isEditing = false;
    }

    /**
     * Sửa archive đồng bộ lên Server
     */
    update(confirm: boolean = false) {
        if (!this.uuid) return;

        // Nếu có bản gốc (được nạp từ Server bằng hàm detail) thì lấy làm cơ sở
        let data = this.originalArchiveData
            ? { ...this.originalArchiveData }
            : {
                  uuid: this.uuid,
                  title: this.projectTitle,
              };

        // Ghi đè các trường quan trọng
        // Clip đã được chuẩn hóa từ kịch bản phân cảnh chỉ còn lời thoại: giữ nguyên nội dung kịch bản gốc
        // (mô tả hình ảnh, tiêu đề cảnh) thay vì ghi đè làm mất phần mô tả phân cảnh của bài viết.
        const isScreenplayProject = this.audioList.some(
            (clip) => !!clip.visualNote || Number(clip.scriptDuration) > 0,
        );
        if (!isScreenplayProject || !Array.isArray(data.done)) {
            data.done = this.audioList.map((clip) => `<p>${clip.description}</p>`);
        }
        data.confirm = confirm;
        data.username = this.user?.name;

        // Chỉ định new_version = -1 để ghi đè lên bản gốc
        data.new_version = -1;
        if (this.originalArchiveData && this.originalArchiveData.createdAt) {
            data.createdAt = this.originalArchiveData.createdAt;
        }

        this._crawlService
            .archiveUpdate(data)
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                error: (err) => {
                    console.error('Lỗi khi đồng bộ lên Server', err);
                },
                complete: () => {
                    // Không cần thông báo thành công ở đây vì saveClipEdit đã thông báo rồi
                    // Để phòng hờ có thể thêm 1 thông báo nhỏ:
                    // this.toastr.info('Đã đồng bộ nội dung lên Server');
                },
            });
    }

    downloadClip(clip: AudioClip) {
        if (!clip.rawUrl) return;
        const link = document.createElement('a');
        link.href = clip.rawUrl;
        link.download = clip.audioFileName || `${this.toSlug(clip.name)}.mp3`;
        link.target = '_blank';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    // [CẬP NHẬT] Hàm Clear - Làm mới thông minh (Chỉ cập nhật text, giữ nguyên Audio)
    clear() {
        this.toastr.info(
            'Đang đồng bộ lại văn bản từ Server, giữ nguyên Audio cũ...',
            'Làm mới thông minh',
        );

        // Gọi detail với tham số thứ 3 báo hiệu đây là Reload
        this.detail(this.currentUuid, this.currentName || '', true);
    }

    calculateTotalDuration() {
        this.totalDuration = this.audioList.reduce(
            (acc, curr) => acc + (curr.duration || 0),
            0,
        );
    }

    async createImgWithDreamina(url: string, prompt: string) {
        this.copy(prompt);

        const uniqueID = Math.random().toString(36).substr(2, 9);
        await this._electronTools.invoke({
            url: url,
            command: 'dreamina.capcut',
            uniqueID,
            username: this.user.name,
            filenamePrefix: 'dream_',
            width: 1600,
            height: 900,
        });
    }

    copy(text: string) {
        this.clipboard.copy(text);
        this.toastr.success(`Copy prompt xong.`);
    }

    genaralImageFromPrompt(done: any): Promise<string | null> {
        return Promise.resolve(null);
    }

    /**
     * Đồng bộ cấu hình từ dòng đầu tiên (clip 0) cho tất cả các clip khác
     */
    syncSettingsFromFirst(): void {
        if (!this.audioList || this.audioList.length <= 1) return;

        const firstClip = this.audioList[0];
        const voice = firstClip.voice;
        const rate = firstClip.rate;
        const pitch = firstClip.pitch;

        let count = 0;
        for (let i = 1; i < this.audioList.length; i++) {
            const clip = this.audioList[i];
            if (!clip.file) {
                // Chỉ áp dụng cho clip text
                if (voice) clip.voice = voice;
                if (rate !== undefined) clip.rate = rate;
                if (pitch !== undefined) clip.pitch = pitch;
                count++;
            }
        }

        if (count > 0) {
            this.saveToLocal(); // Lưu vào IndexedDB ngay
            this.toastr.success(
                `Đã đồng bộ cấu hình xuống ${count} clips thành công!`,
            );
            this.cd.markForCheck();
        }
    }

    detail(uuid: string, name: string, isReload: boolean = false) {
        this._crawlService
            .detail({ uuid: uuid, username: name })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: async (result) => {
                    if (result && result.data) {
                        this.processDetailResult(result, uuid, isReload);
                    } else {
                        this.toastr.warning('Không tìm thấy dữ liệu bài viết.');
                    }
                },
                error: (e: any) => {
                    this.toastr.warning('Tải dữ liệu bài viết thất bại.');
                },
            });
    }

    processDetailResult(result: any, uuid: string, isReload: boolean) {
        if (result && result.data) {
            // Kiểm tra và giải mã dữ liệu nếu bài viết bị mã hóa
            const isEncrypted =
                result.data.is_encrypted ||
                (result.data.source && result.data.source.encrypted) ||
                result.data.cipher;
            const cipher = result.data.cipher || result.data.source?.cipher;
            const masterCipher =
                result.data.master_cipher || result.data.source?.master_cipher;

            if (isEncrypted && (cipher || masterCipher)) {
                let password = '';
                const token = sessionStorage.getItem(
                    'nav_handshake_pwd_' + uuid,
                );
                if (token) {
                    try {
                        const parsedToken = JSON.parse(token);
                        if (parsedToken && parsedToken.password) {
                            password = parsedToken.password;
                        }
                    } catch (e) {}
                }

                if (password || isEncrypted) {
                    try {
                        const decryptedText = tryDecryptWithMasterFallback(
                            cipher,
                            password,
                            masterCipher,
                        );
                        if (decryptedText && decryptedText !== 'VALID') {
                            let decryptedPayload: any = null;
                            try {
                                decryptedPayload = JSON.parse(decryptedText);
                            } catch (e) {
                                decryptedPayload = decryptedText;
                            }

                            if (decryptedPayload) {
                                if (typeof decryptedPayload === 'object') {
                                    if (
                                        decryptedPayload.done &&
                                        Array.isArray(decryptedPayload.done) &&
                                        decryptedPayload.done.length > 0
                                    ) {
                                        result.data.done =
                                            decryptedPayload.done;
                                    }
                                    if (decryptedPayload.title) {
                                        result.data.title =
                                            decryptedPayload.title;
                                    }
                                } else if (
                                    typeof decryptedPayload === 'string'
                                ) {
                                    result.data.done = [decryptedPayload];
                                }
                            }
                        }
                    } catch (e) {
                        console.error(
                            'Lỗi giải mã bài viết trong processDetailResult:',
                            e,
                        );
                    }
                }
            }

            if (result.data.done) {
                if (result.data.title) {
                    this.projectTitle = result.data.title;
                    this.titleService.setTitle(
                        `${this.projectTitle} | Audio Manager`,
                    );
                }

                // Lưu lại danh sách cũ để đối chiếu
                const oldAudioList = this.audioList || [];

                // Lưu lại bản gốc từ server để có thể update() lên lại
                this.originalArchiveData = JSON.parse(
                    JSON.stringify(result.data),
                );

                const cleanTexts: string[] = result.data.done.map(
                    (htmlItem: any) => {
                        let cleanText = this.removeHTML.transform(htmlItem);
                        if (cleanText) {
                            const doc = new DOMParser().parseFromString(
                                cleanText,
                                'text/html',
                            );
                            cleanText =
                                doc.documentElement.textContent || cleanText;
                        }
                        return cleanText || '';
                    },
                );

                // Kịch bản có phân cảnh / mốc thời gian: gom đúng theo nhịp lời thoại thay vì mỗi đoạn văn một clip
                // (tránh Caption, tiêu đề CẢNH, nhãn VOICEOVER... bị biến thành phân cảnh video thừa).
                const screenplaySeeds =
                    this.normalizeScreenplayParagraphs(cleanTexts);
                const sourceItems: Array<{
                    description: string;
                    name?: string;
                    visualNote?: string;
                    scriptDuration?: number;
                }> = screenplaySeeds
                    ? screenplaySeeds
                    : cleanTexts.map((t) => ({ description: t }));

                this.audioList = sourceItems.map(
                    (item, index: number) => {
                        const cleanText = item.description || '';
                        const shortName =
                            item.name ||
                            (cleanText.length > 50
                                ? cleanText.substring(0, 50) + '...'
                                : cleanText);
                        const extraFields = {
                            visualNote: item.visualNote || '',
                            scriptDuration: item.scriptDuration || 0,
                        };

                        // Nếu đang Reload VÀ vị trí này đã có clip cũ -> Giữ nguyên file, đắp text mới
                        if (isReload && index < oldAudioList.length) {
                            const oldClip = oldAudioList[index];
                            return {
                                ...oldClip, // Giữ nguyên url, audioFileName, duration, ID, voice...
                                description: cleanText, // Ghi đè text thoại mới
                                name: shortName, // Ghi đè tiêu đề mới
                                ...extraFields,
                            };
                        }

                        // Nếu tạo mới (hoặc đoạn văn mới được thêm vào từ Server)
                        return {
                            id: this.generateId(),
                            name: shortName,
                            duration: 0,
                            description: cleanText,
                            isProcessing: false,
                            voice: 'vi-VN-NamMinhNeural',
                            rate: 1.0,
                            pitch: 0,
                            prompt: '',
                            ...extraFields,
                        };
                    },
                );

                this.calculateTotalDuration();
                this.syncSettingsFromFirst(); // [MỚI] Tự động đồng bộ cài đặt từ clip đầu tiên

                // Lưu đè lại Storage (Lúc này Storage đã chứa Text mới + Link Audio cũ)
                this.saveToLocal(uuid);
                this.cd.markForCheck();

                if (isReload) {
                    this.toastr.success('Đã cập nhật văn bản mới thành công!');
                }
            }
        }
    }

    onFileSelected(event: any) {
        const files: FileList = event.target.files;
        if (files?.length > 0) this.processFiles(files);
        event.target.value = '';
    }
    onDragOver(event: DragEvent) {
        event.preventDefault();
        event.stopPropagation();
        this.isDraggingOver = true;
    }
    onDragLeave(event: DragEvent) {
        event.preventDefault();
        event.stopPropagation();
        this.isDraggingOver = false;
    }
    onDropFile(event: DragEvent) {
        event.preventDefault();
        event.stopPropagation();
        this.isDraggingOver = false;
        const files = event.dataTransfer?.files;
        if (files?.length > 0) this.processFiles(files);
    }

    selectedAudioIndex: number = -1;

    async processFiles(files: FileList) {
        const promises: Promise<AudioClip>[] = [];
        for (let i = 0; i < files.length; i++) {
            if (files[i].type.startsWith('audio/'))
                promises.push(this.createAudioClipFromFile(files[i]));
        }
        try {
            const newClips = await Promise.all(promises);
            if (
                this.selectedAudioIndex !== -1 &&
                this.selectedAudioIndex < this.audioList.length
            ) {
                this.audioList.splice(
                    this.selectedAudioIndex + 1,
                    0,
                    ...newClips,
                );
                this.audioList = [...this.audioList];
            } else {
                this.audioList = [...this.audioList, ...newClips];
            }
            this.selectedAudioIndex = -1;
            this.calculateTotalDuration();
            this.saveToLocal();
            this.update(false);
            this.cd.markForCheck();
            this.toastr.success(`Đã thêm ${newClips.length} files.`);
        } catch (err) {}
    }

    addEmptyClip() {
        const newClip: AudioClip = {
            id: this.generateId(),
            name: 'Đoạn thoại mới',
            duration: 0,
            description: '',
            username: this.user?.name || '',
            voice: this.selectedVoice || 'vi-VN-HoaiMyNeural',
            rate: 1.0,
            pitch: 0,
            isEditing: true, // Auto open edit mode
            tempDescription: '',
        };
        if (
            this.selectedAudioIndex !== -1 &&
            this.selectedAudioIndex < this.audioList.length
        ) {
            this.audioList.splice(this.selectedAudioIndex + 1, 0, newClip);
            this.audioList = [...this.audioList];
        } else {
            this.audioList = [...this.audioList, newClip];
        }
        this.selectedAudioIndex = -1;
        this.saveToLocal();
        this.update(false);
        this.cd.markForCheck();
    }

    splitClipText(text: string, maxLength: number = 300): string[] {
        if (!text) return [];

        // Thêm khoảng trắng sau dấu câu nếu bị dính liền (ví dụ: "có.Power" -> "có. Power")
        text = text.replace(
            /([.!?])([A-ZÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴEÈÉẸẺẼÊỀẾỆỂỄIÌÍỊỈĨOÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠUÙÚỤỦŨƯỪỨỰỬỮYỲÝỴỶỸĐ])/g,
            '$1 $2',
        );

        // Tách theo dấu . ! ? hoặc xuống dòng (giữ lại dấu câu)
        const sentences = text
            .split(/([.!?\n]+(?:\s+|$))/)
            .reduce((acc: string[], val: string, i: number, arr: string[]) => {
                if (i % 2 === 0) {
                    const next = arr[i + 1] || '';
                    const combined = (val + next).trim();
                    if (combined) {
                        acc.push(combined);
                    }
                }
                return acc;
            }, []);

        const result: string[] = [];

        for (let sentence of sentences) {
            sentence = sentence.trim();
            if (!sentence) continue;

            if (sentence.length <= maxLength) {
                result.push(sentence);
            } else {
                // Nếu câu dài hơn maxLength, tách theo dấu phẩy, chấm phẩy
                const parts = sentence
                    .split(/([,;]+(?:\s+|$))/)
                    .reduce(
                        (
                            acc: string[],
                            val: string,
                            i: number,
                            arr: string[],
                        ) => {
                            if (i % 2 === 0) {
                                const next = arr[i + 1] || '';
                                const combined = (val + next).trim();
                                if (combined) acc.push(combined);
                            }
                            return acc;
                        },
                        [],
                    );

                let currentPart = '';
                for (const part of parts) {
                    if ((currentPart + ' ' + part).trim().length <= maxLength) {
                        currentPart = (currentPart + ' ' + part).trim();
                    } else {
                        if (currentPart) result.push(currentPart);
                        if (part.length > maxLength) {
                            const words = part.split(' ');
                            let tempWord = '';
                            for (const word of words) {
                                if (
                                    (tempWord + ' ' + word).trim().length <=
                                    maxLength
                                ) {
                                    tempWord = (tempWord + ' ' + word).trim();
                                } else {
                                    if (tempWord) result.push(tempWord);
                                    tempWord = word;
                                }
                            }
                            if (tempWord) currentPart = tempWord;
                        } else {
                            currentPart = part;
                        }
                    }
                }
                if (currentPart) result.push(currentPart);
            }
        }
        return result;
    }

    splitClip(clip: any, index: number) {
        if (!clip.description) {
            this.toastr.warning('Đoạn văn trống, không thể chia nhỏ.');
            return;
        }

        const parts = this.splitClipText(clip.description, 300);

        if (parts.length <= 1) {
            this.toastr.info('Đoạn văn này đã đủ ngắn, không cần chia nhỏ.');
            return;
        }

        const newClips = parts.map((part) => {
            return {
                ...clip,
                id: this.generateId(),
                description: part,
                name: part.substring(0, 50) + (part.length > 50 ? '...' : ''),
                url: null,
                audioFileName: null,
                localFilePath: null,
                duration: 0,
                tempDescription: part,
                isEditing: false,
            };
        });

        this.audioList.splice(index, 1, ...newClips);
        this.audioList = [...this.audioList];

        this.selectedAudioIndex = -1;
        this.saveToLocal();
        this.update(false);
        this.cd.markForCheck();
        this.toastr.success(`Đã chia nhỏ thành ${parts.length} đoạn ngắn.`);
    }

    private async createAudioClipFromFile(file: File): Promise<AudioClip> {
        let localPath: string | null = null;
        let audioFileName: string | null = null;
        const electronApi = (window as any).electron;

        if (electronApi) {
            try {
                let originalPath = '';
                if (electronApi.getPathForFile) {
                    originalPath = electronApi.getPathForFile(file);
                } else if ((file as any).path) {
                    originalPath = (file as any).path;
                }

                if (originalPath && electronApi.selectLocalFile) {
                    const customDir = this.uuid ? `tts/admin/${this.uuid}` : undefined;
                    const resPath = await electronApi.selectLocalFile(originalPath, customDir);
                    if (resPath) {
                        localPath = resPath.replace(/^file:\/\//i, '');
                        audioFileName = localPath.split(/[\\/]/).pop() || file.name;
                    }
                } else if (originalPath) {
                    localPath = originalPath;
                    audioFileName = originalPath.split(/[\\/]/).pop() || file.name;
                }
            } catch (e) {
                console.warn('Lỗi khi lấy đường dẫn local cho audio file:', e);
            }
        }

        return new Promise((resolve) => {
            const objectUrl = URL.createObjectURL(file);
            const audio = new Audio();
            audio.onloadedmetadata = () => {
                resolve({
                    id: this.generateId(),
                    name: file.name,
                    duration: Math.round(audio.duration),
                    file: file,
                    rawUrl: objectUrl,
                    url: this.sanitizer.bypassSecurityTrustUrl(objectUrl),
                    description: file.name.replace(/\.[^/.]+$/, ''),
                    voice: 'nam-calm',
                    localFilePath: localPath || (file as any).path || null,
                    audioFileName: audioFileName || file.name,
                    username: this.uuid ? `admin/${this.uuid}` : 'admin',
                });
            };
            audio.onerror = () => {
                resolve({
                    id: this.generateId(),
                    name: file.name,
                    duration: 5,
                    file: file,
                    rawUrl: objectUrl,
                    url: this.sanitizer.bypassSecurityTrustUrl(objectUrl),
                    description: file.name.replace(/\.[^/.]+$/, ''),
                    voice: 'nam-calm',
                    localFilePath: localPath || (file as any).path || null,
                    audioFileName: audioFileName || file.name,
                    username: this.uuid ? `admin/${this.uuid}` : 'admin',
                });
            };
            audio.src = objectUrl;
        });
    }

    // -----------------------------------------------------------------------------------------------------
    // @ UTILS
    // -----------------------------------------------------------------------------------------------------

    getDateStr(): string {
        const d = new Date();
        const day = ('0' + d.getDate()).slice(-2);
        const month = ('0' + (d.getMonth() + 1)).slice(-2);
        const year = d.getFullYear();
        return `${day}${month}${year}`;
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

    generateId(): string {
        return Math.random().toString(36).substr(2, 9);
    }

    // -----------------------------------------------------------------------------------------------------
    // @ LIFECYCLE
    // -----------------------------------------------------------------------------------------------------

    constructor(
        private titleService: Title,
        private _voice: MyKeysService,
        private _crawlService: CrawlService,
        private _userService: UserService,
        private helperService: HelperService,
        private toastr: ToastrService,
        private cd: ChangeDetectorRef,
        private sanitizer: DomSanitizer,
        private clipboard: Clipboard,
        private dialog: MatDialog,
        private multiAccountService: MultiAccountService,
        private projectStore: ProjectStoreService,
        private router: Router,
        private route: ActivatedRoute,
        private _fuseConfigService: FuseConfigService,
        private http: HttpClient,
        private _fuseConfirmationService: FuseConfirmationService,
        private _genaiService: GenaiService,
        private _taskRegistry: BackgroundTaskRegistryService,
        private _electronTools: ElectronToolsDispatcherService,
    ) {
        this.titleService.setTitle(`chương trình làm video | ai.type`);

        this.settings = getSettings();
        if (this.settings) {
            try {
                this.secretKey = this.settings.secretKey
                    ? this.settings.secretKey.split(';')
                    : undefined;
            } catch {}
        }

        this._fuseConfigService.config$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((config: AppConfig) => {
                this.config = config;
            });
        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;
                if (!this.canUseColabGpu) {
                    this.isColabPluginActive = false;
                    this.isColabConnected = false;
                }
                setTimeout(() => {
                    if (!this._unsubscribeAll.isStopped) {
                        this.checkColabStatus();
                    }
                }, 0);
            });
    }

    // Cache RAM cho danh sách nhân vật đọc từ đĩa (project-store)
    private _diskCastingCache: any = null;

    // Cache RAM cho dữ liệu meta đọc từ đĩa (project-store)
    private _diskProjectCache: any = null;

    ngOnInit(): void {
        // Nạp dữ liệu dự án từ đĩa (project-store) ở nền để loadAudiosFromLocal dùng được
        this.route.params
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe(async (params: Params) => {
                if (!params['uuid']) return;
                try {
                    const parts = await this.projectStore.load(
                        params['name'] || null,
                        params['uuid'],
                    );
                    this._diskProjectCache = parts?.meta || null;
                    this._diskCastingCache = parts?.casting || null;
                } catch (e) {
                    console.warn('[ai-tts] Không nạp được dự án từ đĩa:', e);
                }
            });

        this.saveSubject
            .pipe(debounceTime(2500), takeUntil(this._unsubscribeAll))
            .subscribe((uuid) => {
                this.saveToLocal(uuid);
            });

        let settings = getSettings();
        if (settings) {
            try {
                if (settings['tts']) {
                    this.SERVER_AUDIO_URL = settings['tts'];
                }
            } catch (e) {
                console.error('Error parsing settings:', e);
            }
        }

        this.route.params.subscribe(async (params: Params) => {
            this.uuid = params['uuid'];
            let name = params['name'];

            this.currentUuid = this.uuid;
            this.currentName = name;

            if (this.uuid) {
                this.getMyKeys();

                // Đảm bảo IndexedDB đã sẵn sàng
                await this.multiAccountService.isReady;

                // 1. Kiểm tra xác thực mật khẩu trước khi nạp dữ liệu
                this.verifyAndLoadProject(this.uuid, name);

                // Lắng nghe yêu cầu sửa kịch bản từ NodeEditorComponent
                this.route.queryParams
                    .pipe(takeUntil(this._unsubscribeAll))
                    .subscribe((qParams) => {
                        if (qParams['action'] === 'edit-script') {
                            setTimeout(() => {
                                if (
                                    this.audioList &&
                                    this.audioList.length > 0
                                ) {
                                    this.openVideoSettings();
                                } else {
                                    // Thử lại sau nếu audioList chưa kịp load
                                    setTimeout(
                                        () => this.openVideoSettings(),
                                        1000,
                                    );
                                }

                                // Xóa query param để không bị lặp lại nếu f5
                                this.router.navigate([], {
                                    queryParams: {
                                        action: null,
                                    },
                                    queryParamsHandling: 'merge',
                                });
                            }, 500);
                        }
                    });
            } else {
                this.router.navigate(['/tools']);
            }
        });
    }

    async verifyAndLoadProject(uuid: string, name: string) {
        // 1. Kiểm tra xem đã giải mã trong phiên làm việc sessionStorage chưa
        const token = sessionStorage.getItem('nav_handshake_pwd_' + uuid);
        if (token) {
            try {
                const parsed = JSON.parse(token);
                if (parsed && parsed.password) {
                    this.executeLoadProject(uuid, name);
                    return;
                }
            } catch (e) {}
        }

        // 2. Lấy dữ liệu local để kiểm tra mã hóa
        const storageKey = `${this.STORAGE_AUDIO_KEY}_${uuid}`;
        const localData = this.multiAccountService.getItem(storageKey);

        // 3. Gọi API detail để kiểm tra trạng thái is_encrypted chính xác nhất
        this._crawlService
            .detail({ uuid: uuid, username: name })
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: (res: any) => {
                    const artData = res?.data || localData;
                    this.executeLoadProject(uuid, name, res);
                },
                error: (err) => {
                    this.executeLoadProject(uuid, name);
                },
            });
    }

    executeLoadProject(uuid: string, name: string, detailRes?: any) {
        // Nạp đồng bộ dữ liệu từ đĩa (nếu chưa có trong session) trước khi quyết định fetch server
        this.projectStore
            .load(name || null, uuid)
            .then((parts) => {
                if (parts?.meta) {
                    this._diskProjectCache = parts.meta;
                    const existingMeta = this.multiAccountService.getItem(
                        `ai_type_audio_merger_data_${uuid}`,
                    );
                    const diskUpdatedAt = Number(parts.meta?.updatedAt || 0);
                    const sessionUpdatedAt = Number(existingMeta?.updatedAt || 0);
                    // Nạp vào session nếu session thiếu hoặc bản trên đĩa mới hơn (VD vừa chuyển từ Xem kịch bản)
                    if (!existingMeta || (diskUpdatedAt > 0 && diskUpdatedAt >= sessionUpdatedAt)) {
                        this.multiAccountService.setItem(
                            `ai_type_audio_merger_data_${uuid}`,
                            parts.meta,
                        );
                        if (parts.timeline) {
                            this.multiAccountService.setItem(
                                `ai_type_video_ready_data_${uuid}`,
                                parts.timeline,
                            );
                        }
                    }
                }
            })
            .catch(() => {})
            .finally(() => this.executeLoadProjectInner(uuid, name, detailRes));
    }

    private executeLoadProjectInner(
        uuid: string,
        name: string,
        detailRes?: any,
    ) {
        const hasAudioLocal = this.loadAudiosFromLocal(uuid);
        const isEncryptedPlaceholder =
            this.audioList &&
            this.audioList.some(
                (clip) =>
                    clip.description &&
                    clip.description.includes('NỘI DUNG ĐÃ ĐƯỢC MÃ HÓA'),
            );

        if (!hasAudioLocal || isEncryptedPlaceholder) {
            if (detailRes) {
                this.processDetailResult(detailRes, uuid, false);
            } else {
                this.detail(uuid, name);
            }
        }
        this.loadClipsFromLocal(uuid);
    }

    ngAfterViewInit(): void {
        this.initWaveSurfer();
    }

    ngOnDestroy(): void {
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
        if (this.wavesurfer) this.wavesurfer.destroy();

        // Hàm này sẽ dọn sạch cả các blob vừa được tạo ra từ playClip (Trường hợp 2)
        this.cleanupBlobs();
    }

    error(message?: string) {
        const dialogRef = this._fuseConfirmationService.open({
            title: 'Thông báo!',
            message: message
                ? message
                : 'Yêu cầu hiển thị của bạn không được tìm thấy vào lúc này.',
            icon: {
                show: true,
                name: 'feather:alert-triangle',
                color: 'error',
            },
            actions: {
                confirm: { show: true, label: 'Đóng', color: 'warn' },
                cancel: { show: false, label: 'Đóng lại' },
            },
            dismissible: false,
        });
        dialogRef.afterClosed().subscribe((_) => {
            this.router.navigate(['/tools']);
        });
    }
}

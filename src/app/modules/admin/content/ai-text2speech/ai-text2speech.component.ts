import {
    AfterViewInit,
    Component,
    Inject,
    OnDestroy,
    OnInit,
    Optional,
    ViewEncapsulation,
    ChangeDetectionStrategy,
    ChangeDetectorRef,
} from '@angular/core';
import { UntypedFormBuilder, UntypedFormGroup } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { DomSanitizer, Title } from '@angular/platform-browser';
import { FuseConfigService } from '@fuse/services/config';
import { AppConfig } from 'app/core/config/app.config';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { BlogService } from 'app/_services/blog';
import { filter, interval, Subject, switchMap, take, takeUntil } from 'rxjs';
import WaveSurfer from 'wavesurfer.js';
import { RemoveHTMLPipe } from 'app/app.pipe';
import { Router } from '@angular/router';
import { FuseConfirmationService } from '@fuse/services/confirmation';
import { ToastrService } from 'ngx-toastr';
import { MatSelectChange } from '@angular/material/select';

import { getSettings } from 'app/_services/user-settings.service';

@Component({
    selector: 'ai-text2speech',
    templateUrl: './ai-text2speech.component.html',
    encapsulation: ViewEncapsulation.None,
    providers: [BlogService],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class AIText2SpeechComponent
    implements OnInit, OnDestroy, AfterViewInit
{
    config: AppConfig;
    user: User;
    wavesurfer: WaveSurfer;

    max = 200;
    min = 0;
    showTicks = false;
    step = 10;
    thumbLabel = true;
    text2speechForm: UntypedFormGroup;

    downloadMP3Href: any;
    nameMP3Href: string = '';
    removeHTML: RemoveHTMLPipe = new RemoveHTMLPipe();

    audioUrl: string | null = null;
    generatedAudioUrl: string | null = null;
    isGenerating: boolean = false;

    voiceList: any[] = [
        { id: 'vi-VN-NamMinhNeural', name: 'Nam Minh (Chuẩn)' },
        { id: 'vi-VN-HoaiMyNeural', name: 'Hoài My (Truyền cảm)' },
    ];
    isColabConnected: boolean = false;
    isColabPluginActive: boolean = false;
    isColabConnecting: boolean = false;

    get canUseColabGpu(): boolean {
        return this._userService.canAccessPlugins(this.user || this._userService.user);
    }

    private _unsubscribeAll: Subject<any> = new Subject<any>();

    constructor(
        private _userService: UserService,
        private _blogService: BlogService,
        private _formBuilder: UntypedFormBuilder,
        private domSanitizer: DomSanitizer,
        private _fuseConfigService: FuseConfigService,
        private _fuseConfirmationService: FuseConfirmationService,
        private toastr: ToastrService,
        private router: Router,
        private titleService: Title,
        private cd: ChangeDetectorRef,
        @Optional() @Inject(MAT_DIALOG_DATA) public data: any,
        @Optional() public dialogRef?: MatDialogRef<AIText2SpeechComponent>,
    ) {
        this.titleService.setTitle(
            `text2speech | ai.type - công cụ tạo content`,
        );

        // Subscribe to config changes
        this._fuseConfigService.config$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((config: AppConfig) => {
                this.config = config;
            });

        // Subscribe to user changes
        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;
                if (!this.canUseColabGpu) {
                    this.isColabPluginActive = false;
                    this.isColabConnected = false;
                    this.voiceList = this.voiceList.filter(v => !v.id.startsWith('omnivoice-'));
                }
                this.cd.markForCheck();
            });

        // Create the form
        this.text2speechForm = this._formBuilder.group({
            text: [this.data ? this.removeHTML.transform(this.data) : ''],
            voice: ['vi-VN-NamMinhNeural'],
            rate: [1.0], // <--- THÊM MỚI
            pitch: [0], // <--- THÊM MỚI
            speed: [0],
        });
    }

    ngAfterViewInit() {
        this.text2speechForm.controls['speed'].setValue(140);
    }

    ngOnInit(): void {
        this.fetchAudioWithHeader();
        this.checkColabStatus();
    }

    ngOnDestroy(): void {
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    close() {
        if (this.dialogRef) {
            this.dialogRef.close();
        }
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
                    { id: 'omnivoice-mpsg', name: 'OmniVoice - MPSG (Colab GPU)' },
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
            const currentVoice = this.text2speechForm?.get('voice')?.value;
            if (currentVoice && currentVoice.startsWith('omnivoice-')) {
                this.text2speechForm.get('voice')?.setValue('vi-VN-NamMinhNeural');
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

    onVoiceChange(event: MatSelectChange) {
        // Edge voices và Colab voices không có file sample tĩnh
        const edgeVoices = ['vi-VN-NamMinhNeural', 'vi-VN-HoaiMyNeural'];
        if (!edgeVoices.includes(event.value) && !event.value?.startsWith('omnivoice-')) {
            this.wavesurfer.load(`assets/audios/${event.value}.wav`);
            this.wavesurfer.once('interaction', () => {
                this.wavesurfer.play();
            });
        }
    }

    generateId(): string {
        return Math.random().toString(36).substr(2, 5); // ID ngắn gọn 5 ký tự
    }

    // [MỚI] Hàm tạo Slug từ tiếng Việt (VD: "Xin chào Việt Nam" -> "xin-chao-viet-nam")
    toSlug(str: string): string {
        str = str || '';
        str = str.toLowerCase();
        str = str.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); // Bỏ dấu
        str = str.replace(/[đĐ]/g, 'd');
        str = str.replace(/([^0-9a-z-\s])/g, ''); // Bỏ ký tự đặc biệt
        str = str.replace(/(\s+)/g, '-'); // Thay khoảng trắng bằng gạch ngang
        str = str.replace(/^-+|-+$/g, ''); // Bỏ gạch ngang đầu cuối
        return str;
    }

    async text2speech2025() {
        if (!this.text2speechForm) {
            this.toastr.error(
                'Form chưa được khởi tạo, vui lòng tải lại trang.',
            );
            return;
        }

        const textControl = this.text2speechForm.get('text');
        const voiceControl = this.text2speechForm.get('voice');
        // [MỚI] Lấy Rate và Pitch
        const rate = this.text2speechForm.get('rate')?.value || 1.0;
        const pitch = this.text2speechForm.get('pitch')?.value || 0;

        const text = (textControl?.value || '').toString();
        const voice = (voiceControl?.value || 'nam-calm').toString();

        if (!text.trim()) {
            this.toastr.warning('Vui lòng nhập nội dung cần đọc.');
            return;
        }

        const edgeVoices = ['vi-VN-NamMinhNeural', 'vi-VN-HoaiMyNeural'];
        if (edgeVoices.includes(voice)) {
            // [MỚI] Truyền thêm rate và pitch
            this.generateEdgeTTSLocal(text, voice, rate, pitch);
            return;
        }

        // Logic Colab GPU OmniVoice
        if (voice.startsWith('omnivoice-') || voice === 'omnivoice') {
            this.generateOmniVoiceColab(text, voice, rate);
            return;
        }
        // -------------------------------------------------

        // --- LOGIC CŨ (GỌI API PYTHON BACKEND) ---
        const payload = {
            tts_text: text.split(/\r?\n|\r|\n/g),
            speaker_audio: `${voice}.wav`,
            language: 'vi',
            normalize_text: true,
            use_filter: false,
            output_sr: 48000,
            crossfade_ms: 30,
            concurrency: 2,
            join_silence_ms: 800,
            flat: true,
            username: this.user.name,
        };

        this.toastr.info('Đang gửi yêu cầu', 'Đang xử lý');
        this.isGenerating = true;

        // BƯỚC 1: Gửi job, backend trả về job_id
        this._blogService
            .text2speech3(payload)
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe({
                next: (res: any) => {
                    if (res?.job_id) {
                        // BƯỚC 2: Poll job-status cho đến khi xong
                        this.pollJobUntilDone(res.job_id);
                    } else {
                        this.isGenerating = false;
                        this.toastr.error('Không nhận được job từ server.');
                    }
                },
                error: () => {
                    this.isGenerating = false;
                    this.toastr.error(
                        'Gửi yêu cầu chuyển đổi không thành công.',
                    );
                },
            });
    }

    // [CẬP NHẬT] Thêm tham số rate và pitch
    async generateEdgeTTSLocal(
        text: string,
        voice: string,
        rate: number,
        pitch: number,
    ) {
        this.toastr.info('Đang xử lý giọng đọc qua WebSocket...', 'System');
        this.isGenerating = true;

        const shortText = text.substring(0, 60);
        const slug = this.toSlug(shortText);
        const niceFilename = `${slug}_${this.generateId()}.mp3`;

        try {
            // Khởi tạo EdgeTTSBrowser chạy được trên Web/Capacitor
            // Chuyển rate/pitch (số dương/âm thành chuỗi +10% hoặc -10Hz...)
            // Ở đây mặc định edge-tts nhận rate: '+0%', pitch: '+0Hz'
            const rateStr = rate >= 0 ? `+${rate}%` : `${rate}%`;
            const pitchStr = pitch >= 0 ? `+${pitch}Hz` : `${pitch}Hz`;

            // Gọi trực tiếp API Edge TTS (WebSocket) theo lệnh
            const arrayBuffer: any = await (async () => {
                
            return new Promise((resolve, reject) => {
                const ws = new WebSocket('wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=6A5AA1D4EAFF4E9FB37E23D68491D6F4');
                let audioChunks = [];
                
                ws.onopen = () => {
                    const date = new Date().toString();
                    const configMsg = `X-Timestamp:${date}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"true"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}`;
                    ws.send(configMsg);
                    
                    const reqId = Math.random().toString(36).substring(2);
                    const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'><voice name='${voice}'><prosody pitch='${pitchStr}' rate='${rateStr}' volume='+0%'>${text}</prosody></voice></speak>`;
                    const ssmlMsg = `X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${date}\r\nPath:ssml\r\n\r\n${ssml}`;
                    ws.send(ssmlMsg);
                };
                
                ws.onmessage = async (event) => {
                    if (event.data instanceof Blob) {
                        const buffer = await event.data.arrayBuffer();
                        const view = new Uint8Array(buffer);
                        // Tìm "Path:audio\r\n" để tách header
                        const headerStr = "Path:audio\r\n";
                        let headerEnd = -1;
                        for (let i = 0; i < view.length - 4; i++) {
                            if (view[i] === 13 && view[i+1] === 10 && view[i+2] === 13 && view[i+3] === 10) {
                                headerEnd = i + 4;
                                break;
                            }
                        }
                        if (headerEnd !== -1) {
                            audioChunks.push(buffer.slice(headerEnd));
                        } else {
                            audioChunks.push(buffer);
                        }
                    } else if (typeof event.data === 'string') {
                        if (event.data.includes('Path:turn.end')) {
                            ws.close();
                            const totalLength = audioChunks.reduce((acc, val) => acc + val.byteLength, 0);
                            const finalBuffer = new Uint8Array(totalLength);
                            let offset = 0;
                            for (const chunk of audioChunks) {
                                finalBuffer.set(new Uint8Array(chunk), offset);
                                offset += chunk.byteLength;
                            }
                            resolve(finalBuffer.buffer);
                        }
                    }
                };
                
                ws.onerror = (err) => {
                    reject(new Error('WebSocket lỗi: Không thể kết nối tới Edge TTS API trực tiếp (có thể do Origin bị chặn)'));
                };
            });

            })();
            const blob = new Blob([arrayBuffer], { type: 'audio/mpeg' });
            const fullUrl = URL.createObjectURL(blob);

            this.generatedAudioUrl = fullUrl;
            this.downloadMP3Href = this.domSanitizer.bypassSecurityTrustUrl(fullUrl);
            this.nameMP3Href = niceFilename;

            this.wavesurfer.load(fullUrl);
            this.wavesurfer.once('interaction', () => {
                this.wavesurfer.play();
            });

            this.isGenerating = false;
            this.toastr.success('Chuyển đổi thành công!');
        } catch (e) {
            console.error('Edge TTS Error:', e);
            this.toastr.error('Lỗi khi đọc giọng Edge TTS: ' + e.message);
            this.isGenerating = false;
        }
    }

    async generateOmniVoiceColab(text: string, voice: string, rate: number) {
        this.toastr.info('Đang gửi tác vụ tới Colab GPU OmniVoice...', 'Colab GPU');
        this.isGenerating = true;

        const shortText = text.substring(0, 50);
        const slug = this.toSlug(shortText);
        const fileSuffix = this.generateId();
        const niceFilename = `omnivoice_${slug}_${fileSuffix}`;

        const targetVoiceName = voice.replace('omnivoice-', '');
        const refAudioName = targetVoiceName.endsWith('.wav') || targetVoiceName.endsWith('.mp3')
            ? targetVoiceName
            : `${targetVoiceName}.wav`;
        const selectedVoiceObj = this.voiceList.find(v => v.id === voice);

        let settings = getSettings() || {};
        const sstUrl = (settings.sst || '').trim().replace(/\/+$/, '');

        const username = this.user?.name || 'anonymous';
        const subPath = `${username}/text2speech`;

        const payload = {
            text: text,
            voice_id: targetVoiceName,
            ref_audio_name: refAudioName,
            ref_text: selectedVoiceObj?.refText || '',
            speed: rate || 1.0,
            num_step: 16,
            filename: niceFilename,
            username: subPath,
            sst_url: sstUrl,
        };

        try {
            let res: any;
            if ((window as any).electron && (window as any).electron.invoke) {
                res = await (window as any).electron.invoke('tts-type-generate', payload);
            } else if (sstUrl) {
                const resp = await fetch(`${sstUrl}/tts_generate`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                    signal: AbortSignal.timeout(60000)
                });
                if (resp.ok) {
                    res = await resp.json();
                } else {
                    const errText = await resp.text();
                    throw new Error(errText || 'Lỗi server Colab GPU');
                }
            } else {
                throw new Error('Không tìm thấy kết nối Electron hoặc địa chỉ Colab GPU SST.');
            }

            if (res && res.success !== false && !res.error) {
                const rawPath = res.filePath || res.url || res.result;
                if (!rawPath) {
                    throw new Error('Tạo giọng đọc thành công nhưng không nhận được đường dẫn audio.');
                }

                let finalAudioUrl = rawPath;
                if (
                    !rawPath.startsWith('http://') &&
                    !rawPath.startsWith('https://') &&
                    !rawPath.startsWith('blob:') &&
                    !rawPath.startsWith('file://') &&
                    !rawPath.startsWith('media://')
                ) {
                    let cleanPath = rawPath.replace(/\\/g, '/');
                    if (cleanPath.startsWith('/')) {
                        finalAudioUrl = `media://${cleanPath}`;
                    } else {
                        finalAudioUrl = `media:///${cleanPath}`;
                    }
                }

                this.generatedAudioUrl = finalAudioUrl;
                this.downloadMP3Href = this.domSanitizer.bypassSecurityTrustUrl(finalAudioUrl);
                this.nameMP3Href = `${niceFilename}.wav`;

                this.wavesurfer.load(finalAudioUrl);
                this.wavesurfer.once('interaction', () => {
                    this.wavesurfer.play();
                });

                this.isGenerating = false;
                this.toastr.success('Tạo giọng đọc Colab GPU OmniVoice thành công!');
            } else {
                throw new Error(res?.error || 'Lỗi không xác định từ Colab GPU OmniVoice.');
            }
        } catch (err: any) {
            console.error('OmniVoice error:', err);
            this.toastr.error('Lỗi khi tạo giọng đọc Colab GPU: ' + (err?.message || err));
            this.isGenerating = false;
        }
        this.cd.detectChanges();
    }

    insertIntoParagraph() {
        if (!this.generatedAudioUrl) {
            this.toastr.warning('Vui lòng tạo giọng đọc trước khi chèn.');
            return;
        }

        this.dialogRef?.close({
            action: 'insert',
            audioUrl: this.generatedAudioUrl,
            filename: this.nameMP3Href,
            text: this.text2speechForm?.get('text')?.value,
        });
    }

    private pollJobUntilDone(jobId: string) {
        const polling$ = interval(3000).pipe(
            switchMap(() => this._blogService.getJobStatus(jobId)),
            switchMap(async (resp: any) => {
                const httpResp =
                    resp as import('@angular/common/http').HttpResponse<Blob>;
                const headers = httpResp.headers;
                const body = httpResp.body as Blob;

                const contentType =
                    headers.get('content-type') || body.type || '';

                // Nếu là audio (job DONE) -> trả kết quả
                if (contentType.startsWith('audio/')) {
                    let filename = 'tts-audio.wav';

                    const cd = headers.get('content-disposition') || '';
                    const match = /filename="?([^"]+)"?/i.exec(cd);
                    if (match && match[1]) {
                        filename = match[1];
                    }

                    return { done: true, blob: body, filename };
                }

                // Còn lại: coi body là JSON ở dạng blob -> parse thử
                const text = await body.text();
                try {
                    const json = JSON.parse(text);

                    if (json.status === 'failed') {
                        throw new Error(json.error || 'Job failed');
                    }

                    // pending / processing -> chưa xong
                    return { done: false, blob: null, filename: '' };
                } catch {
                    // parse lỗi -> cũng coi là chưa xong
                    return { done: false, blob: null, filename: '' };
                }
            }),
            filter((res) => res.done),
            take(1),
        );

        polling$.pipe(takeUntil(this._unsubscribeAll)).subscribe({
            next: (res: any) => {
                const blob = res.blob as Blob;
                const filename = res.filename || 'tts-audio.wav';

                const audioUrl = URL.createObjectURL(blob);

                this.generatedAudioUrl = audioUrl;
                // dùng cho nút download
                this.downloadMP3Href =
                    this.domSanitizer.bypassSecurityTrustUrl(audioUrl);
                this.nameMP3Href = filename;

                // dùng cho waveform player
                this.wavesurfer.load(audioUrl);
                this.wavesurfer.once('interaction', () => {
                    this.wavesurfer.play();
                });

                this.isGenerating = false;
                this.toastr.success('Chuyển đổi thành công!');
            },
            error: (err) => {
                console.error(err);
                this.isGenerating = false;
                this.toastr.error('Chuyển đổi không thành công.');
            },
        });
    }

    fetchAudioWithHeader() {
        this.wavesurfer = WaveSurfer.create({
            container: '#waveform',
            waveColor: 'rgb(200, 0, 200)',
            progressColor: 'rgb(100, 0, 100)',
            barWidth: 4,
            barRadius: 4,
            barGap: 2,
            height: 100,
        });

        const url =
            'assets/la-mot-lap-trinh-vien-toi-luon-tim-cach-toi-uu-hoa-moi-quy_ctxqq.mp3';

        this.wavesurfer.load(url);

        this.wavesurfer.once('interaction', () => {
            this.wavesurfer.play();
        });

        this.wavesurfer.on('finish', () => {
            // Seek về đầu
            this.wavesurfer.seekTo(0);
            // Gắn lại sự kiện để lần sau người dùng tương tác sẽ play lại
            this.wavesurfer.once('interaction', () => {
                this.wavesurfer.play();
            });
        });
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
                confirm: {
                    show: true,
                    label: 'Đóng',
                    color: 'warn',
                },
                cancel: {
                    show: false,
                    label: 'Đóng lại',
                },
            },
            dismissible: false,
        });

        dialogRef.afterClosed().subscribe((_) => {
            this.router.navigate(['/tools']);
        });
    }
}

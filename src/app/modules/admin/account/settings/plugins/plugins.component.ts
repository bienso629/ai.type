import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit, OnDestroy, ViewEncapsulation } from '@angular/core';
import { FuseConfirmationService } from '@fuse/services/confirmation/confirmation.service';
import { ToastrService } from 'ngx-toastr';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { UserClientService } from 'app/_services/user';
import { BackgroundTaskRegistryService } from 'app/_services/background-task-registry.service';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { Subject, takeUntil } from 'rxjs';
import { Title } from '@angular/platform-browser';
import { Browser } from '@capacitor/browser';

import { getSettings, updateUserSettingsCache } from 'app/_services/user-settings.service';

@Component({
    selector: 'settings-plugins',
    templateUrl: './plugins.component.html',
    styleUrls: ['./plugins.component.scss'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [UserClientService],
    standalone: false
})
export class SettingsPluginsComponent implements OnInit, OnDestroy {
    plugins: any[] = [];
    zaloPluginMode: string = 'tool';
    aiAgentApiKey: string = '';
    aiAgentCliEngine: 'auto' | 'agy' | 'claude' = 'auto';
    showAiAgentKey: boolean = false;
    ttsVoice: string = 'vi-VN-HoaiMyNeural';
    ttsRate: string = '+0%';
    aiAgentModel: string = 'gemini-3.8-flash-medium';
    aiAgentMaxTurns: number = 25;
    aiAgentPrompt: string = '';

    colabStatus: any = { status: 'offline', is_connected: false, gpu: '', colab_url: '' };
    colabChecking: boolean = false;
    isColabLoggedIn: boolean = false;
    isColabStarting: boolean = false;
    isColabAuthenticating: boolean = false;
    colabAuthCode: string = '';
    colabConfigUrl: string = '';
    colabSourceMode: 'binary' | 'config' = 'binary';

    colabModels: any[] = [];
    colabGpuMemory: any = null;
    colabActiveGpuTask: any = null;
    colabModelsLoading: boolean = false;
    colabModelsError: string = '';
    colabModelsLegacyServer: boolean = false;
    colabModelBusyMap: { [id: string]: 'start' | 'stop' | 'restart' | null } = {};
    private _colabModelsPollTimer: any = null;

    user: User;
    private _unsubscribeAll: Subject<any> = new Subject<any>();

    getPlugin(id: string): any {
        return this.plugins.find(p => p.id === id) || {
            id: id,
            name: id === 'colab_agent' ? 'Colab GPU Agent' : (id === 'ai_agent' ? 'AI Agent' : (id === 'tiktok_100' ? '100 TikTokers' : 'Quản lý Zalo')),
            installed: false,
            enabled: false,
            canInstall: true,
            version: '1.0'
        };
    }

    constructor(
        private titleService: Title,
        private _fuseConfirmationService: FuseConfirmationService,
        private toastr: ToastrService,
        private cd: ChangeDetectorRef,
        private multiAccountService: MultiAccountService,
        private _userService: UserService,
        private _userClientService: UserClientService,
        private _taskRegistry: BackgroundTaskRegistryService
    ) {
        this.titleService.setTitle(`plugins | ai.type - công cụ tạo content`);
    }

    get hasPluginAccess(): boolean {
        const activeUser = this.user || this._userService.user;
        return this._userService.canAccessPlugins(activeUser);
    }

    private _ensurePluginAccess(notify: boolean = true): boolean {
        const activeUser = this.user || this._userService.user;
        if (this._userService.canAccessPlugins(activeUser)) {
            return true;
        }
        if (notify) {
            this.toastr.error('Chỉ tài khoản thuộc nhóm "nhóm-sử-dụng-plugins" mới được phép sử dụng Plugins.');
        }
        return false;
    }

    ngOnInit(): void {
        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;
                if (this._userService.canAccessPlugins(user)) {
                    this.getPluginsStatus();
                    this.checkColabStatus();
                } else {
                    this.stopColabModelsPolling();
                    this.colabModels = [];
                    this.colabGpuMemory = null;
                    this.plugins = [];
                    this.cd.detectChanges();
                }
            });
    }

    private normalizeLocalAgentModel(rawModel?: string): string {
        const m = String(rawModel || '').trim();
        if (!m || /^glm-/i.test(m)) return 'gemini-3.8-flash-medium';
        const lower = m.toLowerCase();
        if (lower === 'gemini-3.8-flash' || lower === 'gemini-3.7-flash') return 'gemini-3.8-flash-medium';
        if (lower === 'gemini-3.7-flash-low' || lower === 'gemini-3.6-flash-low') return 'gemini-3.8-flash-low';
        if (lower === 'gemini-3.7-flash-medium' || lower === 'gemini-3.6-flash-medium') return 'gemini-3.8-flash-medium';
        if (lower === 'gemini-3.7-flash-high' || lower === 'gemini-3.6-flash-high') return 'gemini-3.8-flash-high';
        if (lower === 'gemini-3.5-pro' || lower === 'gemini-3.1-pro') return 'gemini-4-neon-medium';
        return m;
    }

    ngOnDestroy(): void {
        this.stopColabModelsPolling();
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }

    syncSettingsToBackend(settings: any) {
        updateUserSettingsCache(settings, this.user?.name);
    }


    async getPluginsStatus() {
        if (!this._ensurePluginAccess(false)) {
            this.plugins = [];
            this.cd.detectChanges();
            return;
        }
        if (!(window as any).electronAPI || !(window as any).electronAPI.getPluginsStatus) {
            // Mẫu tĩnh khi test trên trình duyệt
            this.plugins = [
                {
                    id: 'zalo_reply',
                    name: 'Quản lý Zalo',
                    description: 'Tự động đọc và trả lời tin nhắn Zalo thông minh.',
                    installed: false,
                    canInstall: true,
                    enabled: false,
                    mode: 'tool',
                    version: '1.0'
                },
                {
                    id: 'ai_agent',
                    name: 'AI Agent System',
                    description: 'Tích hợp Agent thông minh trên máy tính của bạn.',
                    installed: false,
                    canInstall: true,
                    enabled: false,
                    version: '1.0'
                },
                {
                    id: 'colab_agent',
                    name: 'Colab GPU Agent',
                    description: 'Tự động hóa kết nối Google Colab GPU, bóc tách MinerU và thực thi code từ xa.',
                    installed: false,
                    canInstall: true,
                    enabled: false,
                    version: '1.0'
                },
                {
                    id: 'tiktok_100',
                    name: '100 TikTokers',
                    description: 'Tự động hóa theo dõi, phân tích xu hướng và khai thác nội dung từ 100 kênh TikTok.',
                    installed: false,
                    canInstall: false,
                    enabled: false,
                    version: '1.0'
                }
            ];
            
            let settings = getSettings() || {};
            
            const zaloPlugin = this.plugins.find(p => p.id === 'zalo_reply');
            if (zaloPlugin) zaloPlugin.enabled = settings.zaloPluginEnabled || false;
            
            const aiAgentPlugin = this.plugins.find(p => p.id === 'ai_agent');
            if (aiAgentPlugin) aiAgentPlugin.enabled = settings.enableAiAgent || false;

            const tiktokPlugin = this.plugins.find(p => p.id === 'tiktok_100');
            if (tiktokPlugin) tiktokPlugin.enabled = settings.tiktokPluginEnabled || false;
            
            const colabAgentPlugin = this.plugins.find(p => p.id === 'colab_agent');
            if (colabAgentPlugin) colabAgentPlugin.enabled = settings.colabPluginEnabled || false;
            
            this.zaloPluginMode = settings.zaloPluginMode || 'tool';
            this.aiAgentApiKey = settings.aiAgentApiKey || '';
            this.aiAgentCliEngine = settings.aiAgentCliEngine || 'auto';
            this.ttsVoice = settings.ttsVoice || 'vi-VN-HoaiMyNeural';
            this.ttsRate = settings.ttsRate || '+0%';
            this.aiAgentModel = this.normalizeLocalAgentModel(settings.aiAgentModel);
            this.aiAgentMaxTurns = settings.aiAgentMaxTurns !== undefined ? Number(settings.aiAgentMaxTurns) : 25;
            this.aiAgentPrompt = settings.aiAgentPrompt || '';
            this.cd.detectChanges();
            return;
        }

        try {
            const list = await (window as any).electronAPI.getPluginsStatus();
            this.plugins = list || [];
            const zalo = this.plugins.find(p => p.id === 'zalo_reply');
            if (zalo) {
                this.zaloPluginMode = zalo.mode || 'tool';
            }
            const aiAgent = this.plugins.find(p => p.id === 'ai_agent');
            let settings = getSettings() || {};

            // Chỉ nhận trạng thái từ tài khoản khi máy này CHƯA từng có config cục bộ (enabled === null).
            // Nếu đã có config (enabled là boolean), trạng thái máy là nguồn chân lý để tránh F5 tự bật lại.
            if (aiAgent && aiAgent.enabled === null && settings.enableAiAgent !== undefined) {
                aiAgent.enabled = !!settings.enableAiAgent;
            }
            if (zalo && settings.zaloPluginEnabled !== undefined) {
                zalo.enabled = !!settings.zaloPluginEnabled;
            }

            this.aiAgentCliEngine = settings.aiAgentCliEngine || aiAgent?.cliEngine || 'auto';
            this.aiAgentApiKey = settings.aiAgentApiKey || aiAgent?.apiKey || '';

            this.ttsVoice = settings.ttsVoice || 'vi-VN-HoaiMyNeural';
            this.ttsRate = settings.ttsRate || '+0%';
            this.aiAgentModel = this.normalizeLocalAgentModel(settings.aiAgentModel);
            this.aiAgentMaxTurns = settings.aiAgentMaxTurns !== undefined ? Number(settings.aiAgentMaxTurns) : 25;
            this.aiAgentPrompt = settings.aiAgentPrompt || '';
            this.checkColabStatus();
        } catch (err) {
            this.toastr.error('Lỗi khi lấy trạng thái plugin: ' + err.message);
        }
        this.cd.detectChanges();
    }

    async installPlugin(plugin: any) {
        if (!this._ensurePluginAccess(true)) return;
        if (!(window as any).electronAPI || !(window as any).electronAPI.installPlugin) {
            this.toastr.error('Tính năng này chỉ khả dụng trên ứng dụng Desktop.');
            return;
        }
        
        try {
            await this._taskRegistry.runTask(
                {
                    id: `plugin-install-${plugin.id}`,
                    order: 81,
                    title: `Cài đặt Plugin: ${plugin.name || plugin.id}`,
                    initialMessage: 'Đang tải và cài đặt plugin...',
                    progressTone: 'sky',
                },
                async (ctx) => {
                    const res = await (window as any).electronAPI.installPlugin(plugin.id);
                    if (res && res.success) {
                        ctx.setProgress(100, res.message || 'Cài đặt plugin thành công.');
                        this.toastr.success(res.message || 'Cài đặt plugin thành công!');
                        this.getPluginsStatus();
                    } else {
                        throw new Error(res?.error || 'Cài đặt plugin thất bại.');
                    }
                },
            );
        } catch (err: any) {
            this.toastr.error('Lỗi cài đặt plugin: ' + (err?.message || err));
        }
    }

    async uninstallPlugin(plugin: any) {
        if (!this._ensurePluginAccess(true)) return;
        const dialogRef = this._fuseConfirmationService.open({
            title: 'Gỡ cài đặt Plugin',
            message: `Bạn có chắc chắn muốn gỡ cài đặt plugin <span class="font-semibold">${plugin.name}</span> không?`,
            icon: { show: true, name: 'feather:alert-triangle', color: 'warn' },
            actions: {
                confirm: { show: true, label: 'Gỡ bỏ', color: 'warn' },
                cancel: { show: true, label: 'Hủy' }
            },
            dismissible: true
        });

        dialogRef.afterClosed().subscribe(async (result) => {
            if (result === 'confirmed') {
                if (!(window as any).electronAPI || !(window as any).electronAPI.uninstallPlugin) {
                    this.toastr.error('Tính năng này chỉ khả dụng trên ứng dụng Desktop.');
                    return;
                }
                
                try {
                    await this._taskRegistry.runTask(
                        {
                            id: `plugin-uninstall-${plugin.id}`,
                            order: 82,
                            title: `Gỡ cài đặt Plugin: ${plugin.name || plugin.id}`,
                            initialMessage: 'Đang gỡ cài đặt plugin...',
                            progressTone: 'orange',
                        },
                        async (ctx) => {
                            const res = await (window as any).electronAPI.uninstallPlugin(plugin.id);
                            if (res && res.success) {
                                ctx.setProgress(100, 'Đã gỡ cài đặt plugin.');
                                this.toastr.success('Đã gỡ cài đặt plugin.');
                                this.getPluginsStatus();
                            } else {
                                throw new Error(res?.error || 'Gỡ cài đặt plugin thất bại.');
                            }
                        },
                    );
                } catch (err: any) {
                    this.toastr.error('Lỗi gỡ cài đặt: ' + (err?.message || err));
                }
            }
        });
    }

    async togglePlugin(plugin: any, event: any) {
        if (!this._ensurePluginAccess(true)) {
            if (event?.source) event.source.checked = !event.checked;
            return;
        }
        if (!(window as any).electronAPI) {
            if (plugin.id === 'ai_agent') {
                plugin.enabled = event.checked;
                const settings = getSettings() || {};
                settings.enableAiAgent = event.checked;
                updateUserSettingsCache(settings);
                    this.syncSettingsToBackend(settings);
                this.toastr.success(event.checked ? 'Đã kích hoạt AI Agent trên trình duyệt/mobile.' : 'Đã tắt AI Agent.');
            } else if (plugin.id === 'zalo_reply') {
                plugin.enabled = event.checked;
                const settings = getSettings() || {};
                settings.zaloPluginEnabled = event.checked;
                updateUserSettingsCache(settings);
                    this.syncSettingsToBackend(settings);
                this.toastr.success(event.checked ? 'Đã kích hoạt Zalo trên trình duyệt.' : 'Đã tắt Zalo.');
            } else if (plugin.id === 'tiktok_100') {
                plugin.enabled = event.checked;
                const settings = getSettings() || {};
                settings.tiktokPluginEnabled = event.checked;
                updateUserSettingsCache(settings);
                    this.syncSettingsToBackend(settings);
                this.toastr.success(event.checked ? 'Đã kích hoạt 100 TikTokers trên trình duyệt.' : 'Đã tắt 100 TikTokers.');
            }
            return;
        }

        try {
            if (plugin.id === 'zalo_reply') {
                const res = await (window as any).electronAPI.toggleZaloPlugin(event.checked, this.zaloPluginMode);
                if (res && res.success) {
                    plugin.enabled = event.checked;

                    const settings = getSettings() || {};
                    settings.zaloPluginEnabled = event.checked;
                    updateUserSettingsCache(settings);
                    this.syncSettingsToBackend(settings);

                    this.toastr.success(event.checked ? 'Đã kích hoạt Quản lý Zalo.' : 'Đã hủy kích hoạt Quản lý Zalo.');
                } else {
                    this.toastr.error(res?.error || 'Không thể thay đổi trạng thái plugin.');
                }
            } else if (plugin.id === 'tiktok_100') {
                const res = await (window as any).electronAPI.toggleTiktokPlugin(event.checked);
                if (res && res.success) {
                    plugin.enabled = event.checked;

                    const settings = getSettings() || {};
                    settings.tiktokPluginEnabled = event.checked;
                    updateUserSettingsCache(settings);
                    this.syncSettingsToBackend(settings);

                    this.toastr.success(event.checked ? 'Đã kích hoạt 100 TikTokers.' : 'Đã hủy kích hoạt 100 TikTokers.');
                } else {
                    this.toastr.error(res?.error || 'Không thể thay đổi trạng thái plugin 100 TikTokers.');
                }
            } else if (plugin.id === 'ai_agent') {
                const settings = getSettings() || {};
                const res = await (window as any).electronAPI.toggleAiAgent(event.checked, this.aiAgentApiKey, {
                    cliEngine: this.aiAgentCliEngine,
                    model: this.aiAgentModel,
                    maxTurns: Number(this.aiAgentMaxTurns) || 25,
                    umodelverseUrl: settings.umodelverseUrl,
                    umodelverseKey: settings.umodelverseKey
                });
                if (res && res.success) {
                    plugin.enabled = event.checked;
                    settings.enableAiAgent = event.checked;
                    settings.aiAgentCliEngine = this.aiAgentCliEngine;
                    updateUserSettingsCache(settings);
                    this.syncSettingsToBackend(settings);

                    // Đảm bảo config cục bộ ghi đúng trạng thái cuối (phòng trường hợp main.js trả success sớm)
                    try {
                        (window as any).electronAPI.toggleAiAgent(event.checked, this.aiAgentApiKey, {
                            cliEngine: this.aiAgentCliEngine,
                            model: this.aiAgentModel,
                            maxTurns: Number(this.aiAgentMaxTurns) || 25
                        });
                    } catch (_) {}

                    this.toastr.success(event.checked ? 'Đã kích hoạt AI Agent cục bộ (AGY / Claude CLI).' : 'Đã hủy kích hoạt AI Agent.');
                } else {
                    this.toastr.error(res?.error || 'Không thể thay đổi trạng thái plugin.');
                }
            } else if (plugin.id === 'colab_agent') {
                const res = await (window as any).electronAPI.toggleColabAgent(event.checked);
                if (res && res.success) {
                    plugin.enabled = event.checked;
                    this.toastr.success(event.checked ? 'Đã kích hoạt Colab GPU Agent.' : 'Đã tắt Colab GPU Agent.');
                    setTimeout(() => this.checkColabStatus(), 500);
                } else {
                    this.toastr.error(res?.error || 'Không thể thay đổi trạng thái Colab Agent.');
                }
            }
        } catch (err) {
            this.toastr.error('Lỗi thay đổi trạng thái: ' + err.message);
            event.source.checked = !event.checked;
        }
    }

    colabAccounts: any[] = [];
    colabActiveEmail: string = '';

    async checkColabStatus() {
        if (!this._ensurePluginAccess(false)) {
            this.colabStatus = { status: 'offline', is_connected: false, gpu: '', colab_url: '' };
            this.colabChecking = false;
            this.cd.detectChanges();
            return;
        }
        this.colabChecking = true;
        try {
            // Lấy cấu hình sst ("Sử dụng Google Colab" trong Cài đặt -> Tài khoản)
            let settings = getSettings() || {};
            this.colabConfigUrl = (settings.sst || '').trim().replace(/\/+$/, '');

            // Bước 1: Luôn nạp thông tin đăng nhập Google Colab từ Electron (đọc từ ổ đĩa hoặc daemon)
            if ((window as any).electronAPI && (window as any).electronAPI.getColabAuthStatus) {
                try {
                    const authRes = await (window as any).electronAPI.getColabAuthStatus();
                    if (authRes) {
                        if (authRes.authenticated !== undefined) {
                            this.isColabLoggedIn = authRes.authenticated;
                        }
                        if (Array.isArray(authRes.accounts) && authRes.accounts.length > 0) {
                            this.colabAccounts = authRes.accounts;
                            this.isColabLoggedIn = true;
                        }
                        if (authRes.active_email) {
                            this.colabActiveEmail = authRes.active_email;
                        }
                    }
                } catch(e) {}
            }

            // Bước 2: Kiểm tra daemon local (cổng 7868)
            let localOnline = false;
            try {
                const resp = await fetch('http://127.0.0.1:7868/status', { signal: AbortSignal.timeout(1000) });
                if (resp.ok) {
                    this.colabStatus = await resp.json();
                    localOnline = true;
                }
            } catch(e) {}

            // Bước 2b: Đồng bộ thêm từ Electron IPC (khi MCP Client đã kết nối trực tiếp)
            if ((!localOnline || !this.colabStatus?.is_connected) && (window as any).electronAPI?.checkColabGpuStatus) {
                try {
                    const ipcStatus = await (window as any).electronAPI.checkColabGpuStatus();
                    if (ipcStatus && ipcStatus.is_connected && ipcStatus.colab_url) {
                        this.colabStatus = {
                            status: 'online',
                            is_connected: true,
                            colab_url: ipcStatus.colab_url,
                            gpu: ipcStatus.gpu || 'NVIDIA Tesla T4'
                        };
                        localOnline = true;
                    }
                } catch (_) {}
            }

            // Nếu daemon local online, thử lấy thêm auth từ local daemon nếu chưa có
            if (localOnline && this.colabAccounts.length === 0) {
                try {
                    const authResp = await fetch('http://127.0.0.1:7868/auth_status');
                    if (authResp.ok) {
                        const authData = await authResp.json();
                        if (authData && authData.authenticated) {
                            this.isColabLoggedIn = true;
                            if (Array.isArray(authData.accounts) && authData.accounts.length > 0) {
                                this.colabAccounts = authData.accounts;
                            }
                            if (authData.active_email) {
                                this.colabActiveEmail = authData.active_email;
                            }
                        }
                    }
                } catch(e) {}
            }

            // Xác định sourceMode: Ưu tiên 'binary' nếu đã cài hoặc có tài khoản local, ngược lại nếu có config URL thì dùng 'config'
            const colabPlugin = this.getPlugin('colab_agent');
            const hasBinary = !!(colabPlugin?.installed || colabPlugin?.hasBinary);

            if (hasBinary || this.isColabLoggedIn || !this.colabConfigUrl) {
                this.colabSourceMode = 'binary';
                if (!localOnline) {
                    this.colabStatus = { status: 'offline', is_connected: false };
                }
            } else if (this.colabConfigUrl) {
                this.colabSourceMode = 'config';
                this.isColabLoggedIn = true;

                // Thử kiểm tra URL cấu hình từ xa nếu local không online
                if (!localOnline) {
                    try {
                        const resp = await this.fetchWithTimeout(`${this.getColabBaseUrl()}/status`, {}, 5000);
                        if (resp.ok) {
                            const data = await resp.json();
                            this.colabStatus = {
                                status: data.status || 'running',
                                is_connected: data.is_connected !== undefined ? data.is_connected : true,
                                colab_url: this.colabConfigUrl,
                                gpu: data.gpu || 'Colab GPU'
                            };
                        } else {
                            this.colabStatus = {
                                status: 'offline',
                                is_connected: false,
                                colab_url: this.colabConfigUrl,
                                gpu: 'Colab GPU (Cấu hình Tác vụ)'
                            };
                        }
                    } catch(err) {
                        this.colabStatus = {
                            status: 'offline',
                            is_connected: false,
                            colab_url: this.colabConfigUrl,
                            gpu: 'Colab GPU (Cấu hình Tác vụ)'
                        };
                    }
                }
            } else {
                this.colabSourceMode = 'binary';
                if (!localOnline) {
                    this.colabStatus = { status: 'offline', is_connected: false };
                }
            }
        } catch(e) {
            this.colabStatus = { status: 'offline', is_connected: false };
        } finally {
            this.colabChecking = false;
            if (this.colabStatus?.is_connected && this.hasPluginAccess) {
                this.loadColabModels(true);
                this.startColabModelsPolling();
            } else {
                this.stopColabModelsPolling();
                this.colabModels = [];
                this.colabGpuMemory = null;
                this.colabActiveGpuTask = null;
                this.colabModelsError = '';
                this.colabModelsLegacyServer = false;
            }
            this.cd.detectChanges();
        }
    }

    startColabModelsPolling() {
        if (!this.hasPluginAccess || !this.colabStatus?.is_connected) {
            this.stopColabModelsPolling();
            return;
        }
        if (this._colabModelsPollTimer) {
            return;
        }
        this._colabModelsPollTimer = setInterval(() => {
            if (!this.colabStatus?.is_connected || !this.hasPluginAccess) {
                this.stopColabModelsPolling();
                return;
            }
            if (!this.colabModelsLoading && !this.colabModelsLegacyServer) {
                this.loadColabModels(true);
            }
        }, 8000);
    }

    stopColabModelsPolling() {
        if (this._colabModelsPollTimer) {
            clearInterval(this._colabModelsPollTimer);
            this._colabModelsPollTimer = null;
        }
    }

    async loadColabModels(silent: boolean = false) {
        if (!this._ensurePluginAccess(false)) {
            this.stopColabModelsPolling();
            return;
        }
        if (!this.colabStatus?.is_connected) {
            this.stopColabModelsPolling();
            this.colabModels = [];
            this.colabGpuMemory = null;
            this.colabActiveGpuTask = null;
            this.colabModelsError = '';
            this.colabModelsLegacyServer = false;
            this.cd.detectChanges();
            return;
        }
        if (!silent) {
            this.colabModelsLoading = true;
            this.cd.detectChanges();
        }
        try {
            const fallbackUrl = (this.colabStatus?.colab_url || this.colabConfigUrl || '').trim();
            let res: any = null;
            if ((window as any).electronAPI && (window as any).electronAPI.getColabModels) {
                res = await (window as any).electronAPI.getColabModels({ baseUrl: fallbackUrl });
            } else {
                const baseUrl = (fallbackUrl || this.getColabBaseUrl()).replace(/\/+$/, '');
                const resp = await this.fetchWithTimeout(`${baseUrl}/models`, {}, 8000);
                if (resp.status === 404) {
                    res = {
                        success: false,
                        legacyServer: true,
                        error: 'Phiên Colab đang chạy bản server cũ chưa hỗ trợ Quản lý Models. Hãy bấm Dừng GPU rồi Khởi chạy GPU T4 lại.'
                    };
                } else if (resp.ok) {
                    const data = await resp.json();
                    res = { success: true, ...data };
                } else {
                    res = { success: false, error: `Colab server trả về HTTP ${resp.status}.` };
                }
            }

            if (res && res.success) {
                this.colabModels = Array.isArray(res.models) ? res.models : [];
                this.colabGpuMemory = res.gpu || null;
                this.colabActiveGpuTask = res.active_gpu_task || null;
                this.colabModelsError = '';
                this.colabModelsLegacyServer = false;
            } else if (res && res.legacyServer) {
                this.colabModelsLegacyServer = true;
                this.colabModelsError = res.error || 'Phiên Colab đang chạy bản server cũ.';
                this.colabModels = [];
                this.stopColabModelsPolling();
            } else if (res && res.offline) {
                this.colabModels = [];
                this.colabGpuMemory = null;
                this.colabActiveGpuTask = null;
                this.colabModelsError = '';
                this.stopColabModelsPolling();
            } else {
                this.colabModelsError = res?.error || 'Không thể lấy trạng thái model từ Colab GPU.';
            }
        } catch (e: any) {
            if (!silent) {
                this.colabModelsError = e?.message || 'Lỗi kết nối tới Colab GPU server.';
            }
        } finally {
            this.colabModelsLoading = false;
            this.cd.detectChanges();
        }
    }

    async controlColabModel(model: any, action: 'start' | 'stop' | 'restart') {
        if (!this._ensurePluginAccess(true)) return;
        if (!model || !model.id || this.colabModelBusyMap[model.id]) return;

        const modelId = model.id;
        this.colabModelBusyMap[modelId] = action;
        this.cd.detectChanges();

        try {
            const fallbackUrl = (this.colabStatus?.colab_url || this.colabConfigUrl || '').trim();
            let res: any = null;
            if ((window as any).electronAPI && (window as any).electronAPI.controlColabModel) {
                res = await (window as any).electronAPI.controlColabModel({
                    modelId,
                    action,
                    baseUrl: fallbackUrl
                });
            } else {
                const baseUrl = (fallbackUrl || this.getColabBaseUrl()).replace(/\/+$/, '');
                const resp = await this.fetchWithTimeout(
                    `${baseUrl}/models/${encodeURIComponent(modelId)}/${encodeURIComponent(action)}`,
                    { method: 'POST' },
                    25000
                );
                if (resp.status === 404) {
                    res = {
                        success: false,
                        legacyServer: true,
                        error: 'Phiên Colab đang chạy bản server cũ. Hãy bấm Dừng GPU rồi Khởi chạy GPU T4 lại.'
                    };
                } else {
                    const data = await resp.json().catch(() => ({}));
                    res = resp.ok
                        ? { success: true, ...data }
                        : { success: false, error: data?.detail || data?.error || `Lỗi HTTP ${resp.status}` };
                }
            }

            if (res && res.success) {
                if (Array.isArray(res.models)) {
                    this.colabModels = res.models;
                }
                if (res.gpu) {
                    this.colabGpuMemory = res.gpu;
                }
                if (res.active_gpu_task !== undefined) {
                    this.colabActiveGpuTask = res.active_gpu_task;
                }
                this.colabModelsError = '';
                this.colabModelsLegacyServer = false;

                if (res.status === 'starting') {
                    this.toastr.info(res.message || `Đang khởi chạy ${model.name} trên Colab GPU...`);
                } else {
                    this.toastr.success(res.message || `Đã thực hiện ${action} cho ${model.name}.`);
                }

                setTimeout(() => this.loadColabModels(true), 2500);
                if (action === 'start' || action === 'restart') {
                    setTimeout(() => this.loadColabModels(true), 7000);
                }
            } else {
                if (res && res.legacyServer) {
                    this.colabModelsLegacyServer = true;
                    this.colabModelsError = res.error || '';
                    this.stopColabModelsPolling();
                }
                this.toastr.error(this.formatErrorMessage(res?.error || `Không thể ${action} model ${model.name}.`));
            }
        } catch (e: any) {
            this.toastr.error(this.formatErrorMessage('Lỗi điều khiển model: ' + (e?.message || e)));
        } finally {
            this.colabModelBusyMap[modelId] = null;
            this.cd.detectChanges();
        }
    }

    getColabVramPercent(): number {
        const total = Number(this.colabGpuMemory?.memory_total_mb || 0);
        const used = Number(this.colabGpuMemory?.memory_used_mb || 0);
        if (total <= 0) return 0;
        return Math.min(100, Math.max(0, Math.round((used / total) * 100)));
    }

    formatMbToGb(mb: number): string {
        return `${(Number(mb || 0) / 1024).toFixed(1)} GB`;
    }

    getRunningModelsCount(): number {
        return this.colabModels.filter(m => ['running', 'busy', 'ready', 'starting'].includes(m?.status)).length;
    }

    getModelStatusLabel(status: string): string {
        switch (status) {
            case 'running':
                return 'Đang chạy (VRAM)';
            case 'busy':
                return 'Đang xử lý';
            case 'starting':
                return 'Đang khởi tạo...';
            case 'ready':
                return 'Sẵn sàng';
            case 'error':
                return 'Lỗi';
            default:
                return 'Đã dừng';
        }
    }

    getModelBadgeClass(status: string): string {
        switch (status) {
            case 'running':
                return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
            case 'busy':
                return 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300';
            case 'starting':
                return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
            case 'ready':
                return 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300';
            case 'error':
                return 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300';
            default:
                return 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
        }
    }

    async switchColabAccount(email: string) {
        if (!this._ensurePluginAccess(true)) return;
        if (!email || email === this.colabActiveEmail) return;
        this.toastr.info(`Đang chuyển sang tài khoản ${email}...`);
        try {
            if ((window as any).electronAPI && (window as any).electronAPI.switchColabAccount) {
                const res = await (window as any).electronAPI.switchColabAccount(email);
                if (res && res.success) {
                    this.colabActiveEmail = res.active_email || email;
                    this.colabAccounts = res.accounts || this.colabAccounts;
                    this.toastr.success(`Đã kích hoạt tài khoản ${email}`);
                } else {
                    this.toastr.error(res?.error || 'Không thể chuyển tài khoản.');
                }
            } else {
                const baseUrl = this.getColabBaseUrl();
                const resp = await fetch(`${baseUrl}/switch_account`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email })
                });
                const res = await resp.json();
                if (res && res.success) {
                    this.colabActiveEmail = res.active_email || email;
                    this.colabAccounts = res.accounts || this.colabAccounts;
                    this.toastr.success(`Đã kích hoạt tài khoản ${email}`);
                }
            }
        } catch(e: any) {
            this.toastr.error('Lỗi chuyển tài khoản: ' + e.message);
        }
        this.cd.detectChanges();
    }

    async removeColabAccount(email: string, event?: MouseEvent) {
        if (event) event.stopPropagation();
        if (!this._ensurePluginAccess(true)) return;
        if (!confirm(`Bạn có chắc muốn xóa tài khoản ${email} khỏi danh sách Colab GPU?`)) return;

        try {
            if ((window as any).electronAPI && (window as any).electronAPI.removeColabAccount) {
                const res = await (window as any).electronAPI.removeColabAccount(email);
                if (res && res.success) {
                    this.colabAccounts = res.accounts || [];
                    this.colabActiveEmail = res.active_email || '';
                    this.isColabLoggedIn = this.colabAccounts.length > 0;
                    this.toastr.success(`Đã gỡ tài khoản ${email}`);
                }
            } else {
                const baseUrl = this.getColabBaseUrl();
                const resp = await fetch(`${baseUrl}/remove_account`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email })
                });
                const res = await resp.json();
                if (res && res.success) {
                    this.colabAccounts = res.accounts || [];
                    this.colabActiveEmail = res.active_email || '';
                    this.isColabLoggedIn = this.colabAccounts.length > 0;
                    this.toastr.success(`Đã gỡ tài khoản ${email}`);
                }
            }
        } catch(e: any) {
            this.toastr.error('Lỗi xóa tài khoản: ' + e.message);
        }
        this.cd.detectChanges();
    }

    /**
     * Phân giải URL gốc của Colab Agent một cách thông minh.
     * Trên Desktop (Electron): dùng URL cấu hình như bình thường.
     * Trên Web/iPad (Capacitor): nếu URL cấu hình là địa chỉ local (localhost/127.0.0.1/LAN)
     * thì thay bằng URL công khai, vì iPad không thể tự gọi tới máy tính qua địa chỉ đó.
     */
    getColabBaseUrl(): string {
        const fallback = 'https://colab.type.vn';
        if ((window as any).electronAPI) {
            return (this.colabConfigUrl || '').trim() || fallback;
        }
        const url = (this.colabConfigUrl || '').trim();
        if (!url || /localhost|127\.0\.0\.1|^https?:\/\/(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/i.test(url)) {
            return fallback;
        }
        return url;
    }

    /**
     * Fetch kèm thời gian chờ, tương thích cả Safari/iOS cũ (không có AbortSignal.timeout).
     */
    fetchWithTimeout(url: string, options: any = {}, timeoutMs: number = 8000): Promise<Response> {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
    }

    async loginGoogleColab() {
        if (!this._ensurePluginAccess(true)) return;
        this.isColabAuthenticating = true;

        if ((window as any).electronAPI && (window as any).electronAPI.loginColabGoogle) {
            this.toastr.info('Đang mở trình duyệt để xác thực Google Colab...');
            try {
                const res = await (window as any).electronAPI.loginColabGoogle();
                if (res && res.success) {
                    this.toastr.info('Vui lòng chọn tài khoản Google trên trình duyệt, bấm "Cho phép" và dán mã xác thực (4/0A...) vào ô bên dưới.');
                    this.startClipboardWatcher();
                } else {
                    this.toastr.error(res?.error || 'Không thể mở trình duyệt xác thực.');
                }
            } catch(e) {
                this.toastr.error('Lỗi: ' + e.message);
            }
        } else {
            // Dành cho Web/iPad (Capacitor) gọi thẳng vào Colab Agent Daemon
            const baseUrl = this.getColabBaseUrl();
            this.toastr.info('Đang lấy đường dẫn xác thực từ Colab Agent...');
            try {
                const resp = await this.fetchWithTimeout(`${baseUrl}/auth_url`, {}, 8000);
                if (resp.ok) {
                    const data = await resp.json();
                    if (data && data.auth_url) {
                        // Trên app Native (Capacitor/iPad) phải dùng Browser plugin để mở trình duyệt trong app
                        if ((window as any).Capacitor && (window as any).Capacitor.isNativePlatform && (window as any).Capacitor.isNativePlatform()) {
                            try {
                                await Browser.open({ url: data.auth_url, presentationStyle: 'fullscreen' });
                                this.toastr.info('Vui lòng chọn tài khoản Google, bấm "Cho phép" (Allow), copy mã xác thực rồi quay lại app dán vào ô bên dưới.');
                            } catch (browserErr) {
                                console.warn('Browser plugin lỗi, fallback sang window.open:', browserErr);
                                window.open(data.auth_url, '_blank');
                            }
                        } else {
                            window.open(data.auth_url, '_blank');
                        }
                        this.startClipboardWatcher();
                    } else {
                        this.toastr.error('Không tìm thấy đường dẫn xác thực từ Agent.');
                    }
                } else {
                    this.toastr.error('Lỗi kết nối tới Colab Agent. Đảm bảo Agent đang chạy trên máy tính.');
                }
            } catch (e) {
                this.toastr.error('Lỗi kết nối tới Colab Agent: ' + e.message);
            }
        }
        this.cd.detectChanges();
    }

    startClipboardWatcher() {
        let count = 0;
        const interval = setInterval(async () => {
            count++;
            if (count > 60 || !this.isColabAuthenticating) {
                clearInterval(interval);
                return;
            }
            try {
                if (navigator.clipboard && navigator.clipboard.readText) {
                    const text = await navigator.clipboard.readText();
                    if (text && text.trim().startsWith('4/') && text.trim().length > 20 && text.trim() !== this.colabAuthCode) {
                        this.colabAuthCode = text.trim();
                        clearInterval(interval);
                        this.submitColabAuthCode();
                    }
                }
            } catch(e) {}
        }, 1000);
    }

    async submitColabAuthCode() {
        if (!this._ensurePluginAccess(true)) return;
        if (!this.colabAuthCode || !this.colabAuthCode.trim()) {
            this.toastr.warning('Vui lòng nhập hoặc dán mã xác thực (4/0A...).');
            return;
        }

        // Dành cho Web/iPad (Capacitor): gọi thẳng API /exchange_token của Colab Agent Daemon
        if (!(window as any).electronAPI || !(window as any).electronAPI.exchangeColabCode) {
            const baseUrl = this.getColabBaseUrl();
            this.toastr.info('Đang kiểm tra và xác thực mã Google Colab...');
            try {
                const resp = await fetch(`${baseUrl}/exchange_token`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ code: this.colabAuthCode.trim() })
                });
                const res = await resp.json();
                if (resp.ok && res && res.success) {
                    this.isColabLoggedIn = true;
                    this.isColabAuthenticating = false;
                    this.colabAuthCode = '';
                    this.toastr.success(res.message || 'Đã liên kết tài khoản Google Colab thành công!');
                    this.checkColabStatus();
                } else {
                    this.toastr.error(this.formatErrorMessage(res?.error || 'Mã xác thực không hợp lệ hoặc đã hết hạn.'));
                }
            } catch (e: any) {
                this.toastr.error(this.formatErrorMessage('Lỗi kết nối tới Colab Agent: ' + e.message));
            }
            this.cd.detectChanges();
            return;
        }

        this.toastr.info('Đang kiểm tra và xác thực mã Google Colab...');
        try {
            const res = await (window as any).electronAPI.exchangeColabCode(this.colabAuthCode.trim());
            if (res && res.success) {
                this.isColabLoggedIn = true;
                this.isColabAuthenticating = false;
                this.colabAuthCode = '';
                this.toastr.success(res.message || 'Đã liên kết tài khoản Google Colab thành công!');
                this.checkColabStatus();
            } else {
                this.toastr.error(this.formatErrorMessage(res?.error || 'Mã xác thực không hợp lệ hoặc đã hết hạn.'));
            }
        } catch(e) {
            this.toastr.error(this.formatErrorMessage('Lỗi xác thực: ' + e.message));
        }
        this.cd.detectChanges();
    }

    private formatErrorMessage(err: any): string {
        if (!err) return 'Đã có lỗi xảy ra.';
        const errStr = typeof err === 'string' ? err : (err.message || JSON.stringify(err));
        if (errStr.includes('TooManyAssignmentsError') || errStr.includes('412') || errStr.includes('Too many assignments')) {
            return 'Tài khoản Google đã đạt giới hạn cấp phát GPU Colab hôm nay. Vui lòng thử lại sau vài giờ.';
        }
        if (errStr.includes('Unauthenticated') || errStr.includes('401') || errStr.includes('invalid_grant')) {
            return 'Phiên đăng nhập Google Colab đã hết hạn. Vui lòng liên kết lại mã xác thực.';
        }
        if (/fetch failed|ECONNREFUSED|Failed to fetch/i.test(errStr)) {
            return 'Không thể kết nối tới Colab GPU Agent cục bộ (cổng 7868). Vui lòng thử bấm Khởi chạy GPU T4 lại.';
        }
        const cleanLines = errStr.split('\n').map(l => l.trim().replace(/^\|+\s*/, '')).filter(l => l && !l.startsWith('Traceback') && !l.startsWith('File ') && !l.startsWith('site-packages/'));
        const lastLine = cleanLines[cleanLines.length - 1];
        if (lastLine && lastLine.length > 5) {
            return lastLine.length > 120 ? lastLine.slice(0, 120) + '...' : lastLine;
        }
        return errStr.length > 120 ? errStr.slice(0, 120) + '...' : errStr;
    }

    async startColabGpuCli() {
        if (!this._ensurePluginAccess(true)) return;
        if (!(window as any).electronAPI || !(window as any).electronAPI.startColabGpu) return;
        this.isColabStarting = true;
        this.toastr.info('Đang khởi tạo máy ảo GPU Tesla T4 trên Colab...');
        try {
            await this._taskRegistry.runTask(
                {
                    id: 'colab-gpu',
                    order: 83,
                    title: 'Máy ảo GPU Colab (Tesla T4)',
                    initialMessage: 'Đang khởi tạo máy ảo GPU Tesla T4 trên Colab...',
                    progressTone: 'emerald',
                },
                async (ctx) => {
                    const res = await (window as any).electronAPI.startColabGpu();
                    if (res && res.success) {
                        ctx.setProgress(100, res.message || 'Đã kết nối GPU Colab thành công.');
                        this.toastr.success(res.message || 'Đã kết nối GPU Colab thành công!');
                        this.checkColabStatus();
                        setTimeout(() => this.checkColabStatus(), 2000);
                    } else {
                        throw new Error(this.formatErrorMessage(res?.error || 'Không thể khởi tạo GPU Colab.'));
                    }
                },
            );
        } catch(e: any) {
            this.toastr.error(this.formatErrorMessage('Lỗi: ' + (e?.message || e)));
        } finally {
            this.isColabStarting = false;
            this.cd.detectChanges();
        }
    }

    async stopColabGpuCli() {
        if (!this._ensurePluginAccess(true)) return;
        if (!(window as any).electronAPI || !(window as any).electronAPI.stopColabGpu) return;
        try {
            await this._taskRegistry.runTask(
                {
                    id: 'colab-gpu',
                    order: 83,
                    title: 'Máy ảo GPU Colab (Tesla T4)',
                    initialMessage: 'Đang giải phóng máy ảo GPU Colab...',
                    progressTone: 'orange',
                },
                async (ctx) => {
                    const res = await (window as any).electronAPI.stopColabGpu();
                    if (res && res.success) {
                        this.stopColabModelsPolling();
                        this.colabModels = [];
                        this.colabGpuMemory = null;
                        this.colabActiveGpuTask = null;
                        this.colabModelsError = '';
                        this.colabModelsLegacyServer = false;
                        ctx.setProgress(100, 'Đã giải phóng máy ảo Colab GPU.');
                        this.toastr.success('Đã giải phóng máy ảo Colab GPU.');
                        this.checkColabStatus();
                    } else {
                        throw new Error(this.formatErrorMessage(res?.error || 'Không thể dừng GPU.'));
                    }
                },
            );
        } catch(e: any) {
            this.toastr.error(this.formatErrorMessage('Lỗi: ' + (e?.message || e)));
        }
        this.cd.detectChanges();
    }

    openColabNotebook() {
        if (!this._ensurePluginAccess(true)) return;
        window.dispatchEvent(new CustomEvent('open-colab-gpu-bridge'));
    }

    async restartColabRuntime() {
        if (!this._ensurePluginAccess(true)) return;
        try {
            // Bước 1: Lấy tunnel URL THẬT của phiên Colab đang chạy từ daemon (cổng 7868) qua Electron IPC.
            // KHÔNG dùng getColabBaseUrl() vì nó chỉ trả cấu hình sst hoặc fallback (không phải tunnel sống).
            let baseUrl = '';
            try {
                if ((window as any).electronAPI && (window as any).electronAPI.checkColabGpuStatus) {
                    const gpuStatus = await (window as any).electronAPI.checkColabGpuStatus();
                    if (gpuStatus && gpuStatus.colab_url) {
                        baseUrl = String(gpuStatus.colab_url).trim().replace(/\/+$/, '');
                    }
                }
            } catch(gpuErr) {
                console.warn('[Colab] Không lấy được trạng thái GPU từ daemon:', gpuErr);
            }
            // Fallback cho môi trường web/iOS (không có Electron daemon): dùng cấu hình sst
            if (!baseUrl) {
                baseUrl = this.getColabBaseUrl();
            }
            if (!baseUrl || !baseUrl.trim()) {
                this.toastr.error('Chưa có phiên Colab nào đang chạy. Hãy bấm "Khởi chạy GPU T4" trước.');
                return;
            }
            let done = false;
            // Ưu tiên gọi trực tiếp route /restart_runtime
            try {
                const resp = await this.fetchWithTimeout(`${baseUrl}/restart_runtime`, { method: 'POST' }, 8000);
                if (resp.ok) {
                    done = true;
                } else {
                    console.warn('[Colab] /restart_runtime trả về HTTP ' + resp.status + ', thử fallback /call_tool...');
                }
            } catch(routeErr) {
                console.warn('[Colab] Lỗi gọi /restart_runtime, thử fallback /call_tool...', routeErr);
            }
            // Fallback: gọi qua /call_tool với tool restart_runtime (dành cho phiên server cũ chưa có route riêng)
            if (!done) {
                try {
                    const resp2 = await this.fetchWithTimeout(`${baseUrl}/call_tool`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ name: 'restart_runtime', arguments: {} })
                    }, 8000);
                    if (resp2.ok) {
                        const data = await resp2.json().catch(() => null);
                        done = !(data && data.status === 'error');
                    }
                } catch(toolErr) {
                    console.warn('[Colab] Lỗi fallback /call_tool:', toolErr);
                }
            }
            if (done) {
                this.toastr.success('Đã khởi động lại Colab Runtime (giải phóng bộ nhớ VRAM).');
                setTimeout(() => this.checkColabStatus(), 1500);
            } else {
                this.toastr.error('Không thể khởi động lại Colab Runtime (tunnel có thể đã chết). Hãy bấm "Khởi chạy GPU T4" để tạo phiên mới rồi thử lại.');
            }
        } catch(e) {
            this.toastr.error('Colab Agent chưa kết nối. Hãy bật Colab GPU hoặc cấu hình URL.');
        }
    }

    async saveAiAgentKey(plugin: any) {
        if (!this._ensurePluginAccess(true)) return;
        if (!(window as any).electronAPI) {
            const settings = getSettings() || {};
            settings.aiAgentCliEngine = this.aiAgentCliEngine;
            settings.aiAgentApiKey = this.aiAgentApiKey;
            settings.ttsVoice = this.ttsVoice;
            settings.ttsRate = this.ttsRate;
            settings.aiAgentModel = this.aiAgentModel;
            settings.aiAgentMaxTurns = Number(this.aiAgentMaxTurns) || 25;
            settings.aiAgentPrompt = this.aiAgentPrompt;
            updateUserSettingsCache(settings);
            this.syncSettingsToBackend(settings);

            this.toastr.success('Đã lưu cấu hình AI Agent.');
            return;
        }
        try {
            const settings = getSettings() || {};
            settings.aiAgentCliEngine = this.aiAgentCliEngine;
            settings.ttsVoice = this.ttsVoice;
            settings.ttsRate = this.ttsRate;
            settings.aiAgentApiKey = this.aiAgentApiKey;
            settings.aiAgentModel = this.aiAgentModel;
            settings.aiAgentMaxTurns = Number(this.aiAgentMaxTurns) || 25;
            settings.aiAgentPrompt = this.aiAgentPrompt;
            updateUserSettingsCache(settings);
            this.syncSettingsToBackend(settings);

            const res = await (window as any).electronAPI.toggleAiAgent(plugin.enabled, this.aiAgentApiKey, {
                cliEngine: this.aiAgentCliEngine,
                model: this.aiAgentModel,
                maxTurns: Number(this.aiAgentMaxTurns) || 25,
                umodelverseUrl: settings.umodelverseUrl,
                umodelverseKey: settings.umodelverseKey
            });
            if (res && res.success) {
                this.toastr.success('Đã lưu cấu hình AI Agent cục bộ.');
            } else {
                this.toastr.error(res?.error || 'Lỗi lưu cấu hình.');
            }
        } catch (err) {
            this.toastr.error('Lỗi: ' + err.message);
        }
    }
}

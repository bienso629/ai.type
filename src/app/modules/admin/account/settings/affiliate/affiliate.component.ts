import { ChangeDetectionStrategy, ChangeDetectorRef, Component, NgZone, OnDestroy, OnInit, TemplateRef, ViewChild, ViewEncapsulation } from '@angular/core';
import { UntypedFormBuilder, UntypedFormGroup } from '@angular/forms';
import { Clipboard } from '@angular/cdk/clipboard';
import { CdkVirtualScrollViewport } from '@angular/cdk/scrolling';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { UserService } from 'app/core/user/user.service';
import { User } from 'app/core/user/user.types';
import { MultiAccountService } from 'app/_services/multi-account.service';
import { UserClientService } from 'app/_services/user';
import { UserSettingsService, getSettings, saveSettingsPartial, updateUserSettingsCache } from 'app/_services/user-settings.service';
import { ShopeeOfferItem, ShopeeOffersService, ShopeeOfferSyncState } from 'app/_services/shopee-offers.service';
import { LazadaOffersService, LazadaOfferSyncState } from 'app/_services/lazada-offers.service';
import { AffiliateLivestreamService } from 'app/_services/affiliate-livestream.service';
import { StorefrontPlatform, StorefrontSyncService, StorefrontSyncStatus } from 'app/_services/storefront-sync.service';
import {
    AffiliateLivestreamDialogComponent,
    AffiliateLivestreamDialogData,
    AffiliateLivestreamDialogResult,
} from './dialogs/affiliate-livestream-dialog.component';

@Component({
    selector: 'settings-affiliate',
    templateUrl: './affiliate.component.html',
    styleUrls: ['./affiliate.component.scss'],
    providers: [UserClientService],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class SettingsAffiliateComponent implements OnInit, OnDestroy {
    user: User;
    affiliateForm: UntypedFormGroup;
    isSaving = false;

    showShopeeSecret = false;
    showLazadaSecret = false;
    showLazadaUserToken = false;
    showTiktokSecret = false;

    // Kho sản phẩm Shopee Affiliate Offer đã đồng bộ trong database collection của tài khoản
    @ViewChild(CdkVirtualScrollViewport) offerViewport?: CdkVirtualScrollViewport;
    shopeeOffers: ShopeeOfferItem[] = [];
    offerTotalDocs = 0;
    offerLoading = false;
    offerLoadingMore = false;
    offerKeyword = '';
    offerSortBy = 'updatedAt';
    offerCategory = '';
    offerCategories: Array<{ id: string; name: string; count: number }> = [];
    offerCategoriesLoading = false;
    offerShop = '';
    offerShopSearchKeyword = '';
    offerShops: Array<{ id: string; name: string; count: number }> = [];
    filteredOfferShops: Array<{ id: string; name: string; count: number }> = [];
    offerShopsLoading = false;
    readonly offerUncategorizedValue = '__uncategorized__';
    offerPage = 0;
    readonly offerPageSize = 50;
    readonly offerRowHeight = 104;
    offerSource: 'server' | 'local' = 'server';
    shopeeSyncState: ShopeeOfferSyncState;
    generatingLinkOfferId: string | null = null;
    deletingShopeeOfferId: string | null = null;
    reloadingShopeeOfferId: string | null = null;
    reloadingAllShopeeOffers = false;
    reloadAllProgress = { current: 0, total: 0 };

    // Gắn link YouTube & shortlink công cụ 3D cho sản phẩm trên s.type.vn
    @ViewChild('productMediaDialog') productMediaDialog?: TemplateRef<any>;
    private _productMediaDialogRef: MatDialogRef<any> | null = null;
    productMediaSaving = false;
    productMediaError = '';
    productMediaTargetItem: ShopeeOfferItem | null = null;
    productMediaTargetPlatform: StorefrontPlatform = 'shopee';
    productMediaForm = {
        video_url: '',
        preview_3d_url: '',
    };

    // Gắn link sản phẩm Shopee Affiliate thủ công
    @ViewChild('attachShopeeLinkDialog') attachShopeeLinkDialog?: TemplateRef<any>;
    private _attachShopeeDialogRef: MatDialogRef<any> | null = null;
    shopeeAttachResolving = false;
    shopeeAttachSaving = false;
    shopeeAttachError = '';
    shopeeAttachEditingId: string | null = null;
    shopeeAttachForm: {
        rawUrl: string;
        short_link: string;
        offer_link: string;
        product_link: string;
        source_url: string;
        item_id: string;
        shop_id: string;
        product_name: string;
        shop_name: string;
        price: number | null;
        original_price: number;
        sales: number;
        rating_star: number;
        commission_rate: number | null;
        image_url: string;
        images: string[];
        attributes: Array<{ name: string; value: string }>;
        variations: Array<{ name: string; options: string[] }>;
        description: string;
    } = this._createEmptyShopeeAttachForm();
    shopeeAttachNeedWebTools = false;
    shopeeAttachCapturingWebTools = false;
    private _shopeeAttachPollTimer: any = null;
    private _autoOpenedShopeeWebToolsForUrl = '';
    private _lastResolvedShopeeUrl = '';

    // Kho sản phẩm Lazada Affiliate (Demo, Gắn link, Đồng bộ giống Shopee)
    @ViewChild('lazadaOfferViewport') lazadaOfferViewport?: CdkVirtualScrollViewport;
    @ViewChild('attachLazadaLinkDialog') attachLazadaLinkDialog?: TemplateRef<any>;
    private _attachLazadaDialogRef: MatDialogRef<any> | null = null;
    lazadaOffers: ShopeeOfferItem[] = [];
    lazadaOfferTotalDocs = 0;
    lazadaOfferLoading = false;
    lazadaOfferLoadingMore = false;
    lazadaOfferKeyword = '';
    lazadaOfferSortBy = 'updatedAt';
    lazadaOfferCategory = '';
    lazadaOfferCategories: Array<{ id: string; name: string; count: number }> = [];
    lazadaOfferCategoriesLoading = false;
    readonly lazadaUncategorizedValue = '__uncategorized__';
    lazadaOfferPage = 0;
    lazadaSyncState: LazadaOfferSyncState;
    generatingLazadaLinkOfferId: string | null = null;
    deletingLazadaOfferId: string | null = null;
    reloadingLazadaOfferId: string | null = null;
    lazadaAttachResolving = false;
    lazadaAttachSaving = false;
    lazadaAttachError = '';
    lazadaAttachEditingId: string | null = null;
    lazadaAttachNeedWebTools = false;
    lazadaAttachCapturingWebTools = false;
    private _lazadaAttachPollTimer: any = null;
    private _autoOpenedLazadaWebToolsForUrl = '';
    private _lastResolvedLazadaUrl = '';
    private _lazadaAttachRemovedImages: string[] = [];
    lazadaAttachForm: {
        rawUrl: string;
        short_link: string;
        offer_link: string;
        product_link: string;
        source_url: string;
        item_id: string;
        shop_id: string;
        product_name: string;
        shop_name: string;
        price: number | null;
        original_price: number;
        sales: number;
        rating_star: number;
        commission_rate: number | null;
        image_url: string;
        images: string[];
        attributes: Array<{ name: string; value: string }>;
        variations: Array<{ name: string; options: string[] }>;
        description: string;
    } = this._createEmptyShopeeAttachForm();

    // Kho sản phẩm TikTok Shop Affiliate (gắn link thủ công)
    @ViewChild('attachTiktokLinkDialog') attachTiktokLinkDialog?: TemplateRef<any>;
    private _attachTiktokDialogRef: MatDialogRef<any> | null = null;
    tiktokOffers: ShopeeOfferItem[] = [];
    tiktokOfferTotalDocs = 0;
    tiktokOfferLoading = false;
    tiktokOfferKeyword = '';
    tiktokOfferSortBy = 'updatedAt';
    tiktokAttachResolving = false;
    tiktokAttachSaving = false;
    tiktokAttachError = '';
    tiktokAttachEditingId: string | null = null;
    reloadingTiktokOfferId: string | null = null;
    tiktokAttachForm: {
        rawUrl: string;
        short_link: string;
        offer_link: string;
        product_link: string;
        source_url: string;
        item_id: string;
        shop_id: string;
        creator_id: string;
        share_region: string;
        product_name: string;
        shop_name: string;
        price: number | null;
        original_price: number;
        sales: number;
        rating_star: number;
        commission_rate: number | null;
        image_url: string;
        images: string[];
        attributes: Array<{ name: string; value: string }>;
        variations: Array<{ name: string; options: string[] }>;
        description: string;
    } = this._createEmptyTiktokAttachForm();
    tiktokAttachNeedWebTools = false;
    tiktokAttachCapturingWebTools = false;
    private _tiktokAttachPollTimer: any = null;
    private _autoOpenedWebToolsForUrl = '';
    private _lastResolvedTiktokUrl = '';
    private _tiktokAttachRemovedImages: string[] = [];
    private _shopeeAttachRemovedImages: string[] = [];

    // Kết nối đồng bộ lên website bán hàng s.type.vn
    selectedAffiliateTabIndex = 0;
    storefrontStatus: StorefrontSyncStatus;
    storefrontBaseUrl = 'https://s.type.vn';
    storefrontSyncKey = '';
    showStorefrontConfig = false;
    syncingStorefrontAllPlatform: StorefrontPlatform | null = null;
    syncingStorefrontProgressText = '';
    syncingStorefrontOfferId: string | null = null;
    removingStorefrontOfferId: string | null = null;
    checkingShopeeAvailability = false;
    shopeeAvailabilityStatusText = '';

    get hasMoreOffers(): boolean {
        return this.shopeeOffers.length < this.offerTotalDocs;
    }

    get hasMoreLazadaOffers(): boolean {
        return this.lazadaOffers.length < this.lazadaOfferTotalDocs;
    }

    trackByOfferId(index: number, item: ShopeeOfferItem): string {
        return item?._id || item?.id || item?.item_id || String(index);
    }

    private _unsubscribeAll: Subject<any> = new Subject<any>();
    private _pendingOfferReload = false;
    private readonly _onOffersSynced = () => {
        this._ngZone.run(() => {
            this.loadShopeeOfferCategories();
            this.loadShopeeOfferShops();
            this.loadShopeeOffers(true);
        });
    };
    private readonly _onTiktokOffersUpdated = () => {
        this._ngZone.run(() => {
            this.loadTiktokOffers();
        });
    };
    private readonly _onLazadaOffersSynced = () => {
        this._ngZone.run(() => {
            this.loadLazadaOfferCategories();
            this.loadLazadaOffers(true);
        });
    };

    constructor(
        private _formBuilder: UntypedFormBuilder,
        private _userService: UserService,
        private _userClientService: UserClientService,
        private _userSettingsService: UserSettingsService,
        private _multiAccountService: MultiAccountService,
        private _shopeeOffersService: ShopeeOffersService,
        private _lazadaOffersService: LazadaOffersService,
        private _affiliateLivestreamService: AffiliateLivestreamService,
        private _storefrontSyncService: StorefrontSyncService,
        private _matDialog: MatDialog,
        private _router: Router,
        private _activatedRoute: ActivatedRoute,
        private _clipboard: Clipboard,
        private _toastr: ToastrService,
        private _cdr: ChangeDetectorRef,
        private _ngZone: NgZone
    ) {
        this.shopeeSyncState = this._shopeeOffersService.currentState;
        this.lazadaSyncState = this._lazadaOffersService.currentState;
        this.storefrontStatus = this._storefrontSyncService.currentStatus;
        const sfCfg = this._storefrontSyncService.getConfig();
        this.storefrontBaseUrl = sfCfg.baseUrl;
        this.storefrontSyncKey = sfCfg.syncKey;
    }

    private _ensureAffiliateAccess(notify = true): boolean {
        const activeUser = this.user || this._userService.user;
        if (this._userService.canAccessAffiliate(activeUser)) {
            return true;
        }
        if (notify) {
            this._toastr.warning('Chỉ tài khoản thuộc nhóm "nhóm-làm-affiliate" mới được phép truy cập Affiliate.');
        }
        return false;
    }

    ngOnInit(): void {
        // Khởi tạo đồng bộ FormGroup ngay từ đầu để tránh lỗi NG01052
        this.affiliateForm = this._formBuilder.group({
            // Shopee Affiliate
            shopeeEnabled: [false],
            shopeeAppId: [''],
            shopeeSecret: [''],
            shopeeSubId: [''],
            shopeeCookie: [''],
            shopeeCtaTemplate: ['Mua ngay chính hãng trên Shopee tại đây: {link}'],

            // Lazada Affiliate
            lazadaEnabled: [false],
            lazadaAppKey: [''],
            lazadaAppSecret: [''],
            lazadaUserToken: [''],
            lazadaTrackingId: [''],
            lazadaCookie: [''],
            lazadaCtaTemplate: ['Săn deal Lazada giá hời tại đây: {link}'],

            // TikTok Shop Affiliate
            tiktokShopEnabled: [false],
            tiktokCreatorId: [''],
            tiktokAppKey: [''],
            tiktokAppSecret: [''],
            tiktokShopCipher: [''],
            tiktokCtaTemplate: ['Sản phẩm có trong giỏ hàng góc trái màn hình hoặc tại: {link}']
        });

        this._userService.user$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((user: User) => {
                this.user = user;
                this._cdr.markForCheck();
                if (user?.name && this._userService.canAccessAffiliate(user)) {
                    this.loadShopeeOfferCategories();
                    this.loadShopeeOfferShops();
                    this.loadLazadaOfferCategories();
                    this.loadShopeeOffers(true);
                    this.loadLazadaOffers(true);
                    this.loadTiktokOffers();
                } else {
                    this.shopeeOffers = [];
                    this.offerTotalDocs = 0;
                    this.lazadaOffers = [];
                    this.lazadaOfferTotalDocs = 0;
                    this.tiktokOffers = [];
                    this.tiktokOfferTotalDocs = 0;
                }
            });

        this._shopeeOffersService.syncState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((st) => {
                this._ngZone.run(() => {
                    this.shopeeSyncState = st;
                    this._cdr.markForCheck();
                });
            });

        this._lazadaOffersService.syncState$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((st) => {
                this._ngZone.run(() => {
                    this.lazadaSyncState = st;
                    this._cdr.markForCheck();
                });
            });

        this._storefrontSyncService.status$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((st) => {
                this._ngZone.run(() => {
                    this.storefrontStatus = st;
                    this._cdr.markForCheck();
                });
            });
        this._storefrontSyncService.config$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((cfg) => {
                this._ngZone.run(() => {
                    this.storefrontBaseUrl = cfg.baseUrl;
                    this.storefrontSyncKey = cfg.syncKey;
                    this._cdr.markForCheck();
                });
            });
        void this._storefrontSyncService.refreshStatus();

        window.addEventListener('shopee-offers-synced', this._onOffersSynced);
        window.addEventListener('lazada-offers-synced', this._onLazadaOffersSynced);
        window.addEventListener('tiktok-offers-updated', this._onTiktokOffersUpdated);

        this.loadAffiliateSettings();

        if (this._multiAccountService.isReady) {
            this._multiAccountService.isReady.then(() => {
                this.loadAffiliateSettings();
            });
        }

        this._userSettingsService.settings$
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((settings: any) => {
                if (settings?.affiliate && typeof settings.affiliate === 'object') {
                    this.affiliateForm.patchValue(settings.affiliate, { emitEvent: false });
                    this._multiAccountService.setItem('affiliate_config', settings.affiliate);
                    this._cdr.markForCheck();
                }
            });

        // Nếu người dùng quay lại từ màn hình kiểm thử Livestream để sửa kịch bản -> tự động mở lại dialog sản phẩm đó
        this._activatedRoute.queryParams
            .pipe(takeUntil(this._unsubscribeAll))
            .subscribe((params) => {
                const reopenOfferId = params?.['livestreamOffer'];
                if (reopenOfferId && this._ensureAffiliateAccess(false)) {
                    const draft = this._affiliateLivestreamService.loadDraftByOfferId(reopenOfferId);
                    if (draft?.product) {
                        this._router.navigate([], {
                            relativeTo: this._activatedRoute,
                            queryParams: { livestreamOffer: null },
                            queryParamsHandling: 'merge',
                            replaceUrl: true,
                        });
                        setTimeout(() => {
                            this.openLivestreamScriptDialog(draft.product);
                        }, 150);
                    }
                }
            });
    }

    loadAffiliateSettings(): void {
        const currentSettings = getSettings() || {};
        const savedAffiliate =
            currentSettings.affiliate ||
            this._multiAccountService.getItem('affiliate_config') ||
            null;

        if (savedAffiliate && typeof savedAffiliate === 'object') {
            this.affiliateForm.patchValue(savedAffiliate, { emitEvent: false });
            this._cdr.markForCheck();
        }
    }

    save(): void {
        if (!this._ensureAffiliateAccess(true)) {
            return;
        }
        if (this.affiliateForm.invalid || this.isSaving) {
            return;
        }

        const affiliateValue = { ...this.affiliateForm.value };
        this._multiAccountService.setItem('affiliate_config', affiliateValue);

        const currentSettings = getSettings() || {};
        const updatedSettings = {
            ...currentSettings,
            affiliate: affiliateValue
        };

        const username =
            this.user?.name ||
            this._multiAccountService.getItem('username') ||
            localStorage.getItem('username') ||
            undefined;

        updateUserSettingsCache(updatedSettings, username || undefined);
        this.isSaving = false;
        this._toastr.success('Lưu cấu hình Affiliate thành công!');
        this._cdr.markForCheck();
    }

    async loadShopeeOffers(reset = true): Promise<void> {
        if (reset) {
            if (this.offerLoading) {
                this._pendingOfferReload = true;
                return;
            }
            this._pendingOfferReload = false;
            this.offerPage = 0;
            this.offerLoading = true;
            this.offerLoadingMore = false;
        } else {
            if (this.offerLoading || this.offerLoadingMore || !this.hasMoreOffers) return;
            this.offerLoadingMore = true;
        }
        this._cdr.markForCheck();

        try {
            const username =
                this.user?.name ||
                this._multiAccountService.getItem('username') ||
                localStorage.getItem('username') ||
                'admin';

            // Lọc riêng toàn bộ sản phẩm đang có bản nháp kịch bản / ảnh khung nền / chuỗi video livestream (mới chỉnh gần nhất lên đầu)
            if (this.offerSortBy === 'livestream_in_progress') {
                const drafts = this._affiliateLivestreamService.getInProgressDrafts();
                let items: ShopeeOfferItem[] = drafts
                    .map((d) => ({
                        ...d.product,
                        images: Array.isArray(d.productImages) && d.productImages.length > 0
                            ? d.productImages
                            : d.product?.images || [],
                        attributes: Array.isArray(d.productAttributes) && d.productAttributes.length > 0
                            ? d.productAttributes
                            : d.product?.attributes || [],
                        variations: Array.isArray(d.productVariations) && d.productVariations.length > 0
                            ? d.productVariations
                            : d.product?.variations || [],
                        description: d.productDescription || d.product?.description || '',
                        updatedAt: d.updatedAt || d.product?.updatedAt,
                    }))
                    .filter((p) => !!p);

                // Gộp thêm thông tin mới nhất từ SQLite cục bộ (giá, hoa hồng, ảnh gallery, chi tiết sản phẩm)
                const electron = (window as any).electron;
                if (items.length > 0 && (electron?.getLocalShopeeOffersByIds || electron?.invoke)) {
                    try {
                        const ids = items.map((p) => p._id || p.id || '').filter(Boolean);
                        const itemIds = items.map((p) => p.item_id || '').filter(Boolean);
                        const localRes = electron.getLocalShopeeOffersByIds
                            ? await electron.getLocalShopeeOffersByIds({ username, ids, itemIds })
                            : await electron.invoke('get-local-shopee-offers-by-ids', { username, ids, itemIds });
                        if (localRes?.success && Array.isArray(localRes.data) && localRes.data.length > 0) {
                            const byId = new Map<string, ShopeeOfferItem>();
                            const byItemId = new Map<string, ShopeeOfferItem>();
                            for (const ld of localRes.data as ShopeeOfferItem[]) {
                                if (ld.id) byId.set(ld.id, ld);
                                if (ld._id) byId.set(ld._id, ld);
                                if (ld.item_id) byItemId.set(ld.item_id, ld);
                            }
                            items = items.map((p) => {
                                const lm = byId.get(p._id || p.id || '') || (p.item_id ? byItemId.get(p.item_id) : undefined);
                                if (!lm) return p;
                                const bestAffLink =
                                    this._shopeeOffersService.getBestAffiliateLink(lm) ||
                                    this._shopeeOffersService.getBestAffiliateLink(p);
                                const bestShort =
                                    (this._shopeeOffersService.isRealAffiliateLink(lm.short_link) ? lm.short_link : '') ||
                                    (this._shopeeOffersService.isRealAffiliateLink(p.short_link) ? p.short_link : '');
                                return {
                                    ...lm,
                                    ...p,
                                    short_link: bestShort,
                                    offer_link: bestAffLink,
                                    price: lm.price > 0 ? lm.price : p.price,
                                    commission_rate: lm.commission_rate > 0 ? lm.commission_rate : p.commission_rate,
                                    commission_amount: lm.commission_amount > 0 ? lm.commission_amount : p.commission_amount,
                                    sales: lm.sales > 0 ? lm.sales : p.sales,
                                    image_url: lm.image_url || p.image_url,
                                    images: Array.isArray(lm.images) && lm.images.length >= (p.images?.length || 0) ? lm.images : p.images,
                                    attributes: Array.isArray(lm.attributes) && lm.attributes.length >= (p.attributes?.length || 0) ? lm.attributes : p.attributes,
                                    variations: Array.isArray(lm.variations) && lm.variations.length >= (p.variations?.length || 0) ? lm.variations : p.variations,
                                    description: (lm.description || '').length >= (p.description || '').length ? lm.description : p.description,
                                };
                            });
                        }
                    } catch (_) {}
                }

                const kw = String(this.offerKeyword || '').trim().toLowerCase();
                if (kw) {
                    items = items.filter((p) =>
                        `${p.product_name || ''} ${p.shop_name || ''} ${p.item_id || ''} ${p.product_link || ''}`
                            .toLowerCase()
                            .includes(kw),
                    );
                }
                const liveShopeeCat = this.getOfferCategoryFilter();
                if (liveShopeeCat.uncategorized || liveShopeeCat.categoryId || liveShopeeCat.categoryName) {
                    items = items.filter((p) => {
                        const pid = String((p as any).category_id || '').trim();
                        const pname = String((p as any).category_name || '').trim();
                        if (liveShopeeCat.uncategorized) return !pid && !pname;
                        return (
                            (liveShopeeCat.categoryId && pid === liveShopeeCat.categoryId) ||
                            (liveShopeeCat.categoryName && pname === liveShopeeCat.categoryName)
                        );
                    });
                }

                this.shopeeOffers = items;
                this.offerTotalDocs = items.length;
                this.offerSource = 'local';
                setTimeout(() => {
                    this.offerViewport?.scrollToIndex(0);
                    this.offerViewport?.checkViewportSize();
                }, 0);
                return;
            }

            const shopeeCat = this.getOfferCategoryFilter();
            const selectedShop = (this.offerShops || []).find((s) => s.name === this.offerShop);
            const res = await this._shopeeOffersService.listOffers({
                username,
                keyword: this.offerKeyword,
                categoryId: shopeeCat.categoryId,
                categoryName: shopeeCat.categoryName,
                shopName: this.offerShop,
                shopId: selectedShop?.id || '',
                uncategorized: shopeeCat.uncategorized,
                sortBy: this.offerSortBy,
                pageNumber: this.offerPage,
                size: this.offerPageSize,
            });
            const incoming = res.docs || [];
            if (reset) {
                this.shopeeOffers = incoming;
                setTimeout(() => {
                    this.offerViewport?.scrollToIndex(0);
                    this.offerViewport?.checkViewportSize();
                }, 0);
            } else {
                const seen = new Set(this.shopeeOffers.map((x) => x._id || x.id));
                const next = incoming.filter((x) => !seen.has(x._id || x.id));
                this.shopeeOffers = [...this.shopeeOffers, ...next];
                setTimeout(() => {
                    this.offerViewport?.checkViewportSize();
                }, 0);
            }
            this.offerTotalDocs = res.totalDocs || this.shopeeOffers.length;
            this.offerSource = res.source;
        } catch (_) {
            // Giữ trạng thái hiện tại
        } finally {
            this.offerLoading = false;
            this.offerLoadingMore = false;
            this._cdr.markForCheck();
            if (this._pendingOfferReload) {
                this._pendingOfferReload = false;
                setTimeout(() => this.loadShopeeOffers(true), 120);
            }
        }
    }

    async loadShopeeOfferCategories(): Promise<void> {
        this.offerCategoriesLoading = true;
        this._cdr.markForCheck();
        try {
            const username =
                this.user?.name ||
                this._multiAccountService.getItem('username') ||
                localStorage.getItem('username') ||
                'admin';
            const cats = await this._shopeeOffersService.listLocalOfferCategories(username);
            const list = Array.isArray(cats) ? cats : [];
            const uncategorizedCount = await this._shopeeOffersService.countLocalUncategorizedOffers(username);
            this.offerCategories = uncategorizedCount > 0
                ? [...list, { id: this.offerUncategorizedValue, name: 'Chưa phân loại', count: uncategorizedCount }]
                : list;
        } catch (_) {
            this.offerCategories = [];
        } finally {
            this.offerCategoriesLoading = false;
            this._cdr.markForCheck();
        }
    }

    async loadShopeeOfferShops(): Promise<void> {
        this.offerShopsLoading = true;
        this._cdr.markForCheck();
        try {
            const username =
                this.user?.name ||
                this._multiAccountService.getItem('username') ||
                localStorage.getItem('username') ||
                'admin';
            const shops = await this._shopeeOffersService.listLocalOfferShops(username);
            this.offerShops = Array.isArray(shops) ? shops : [];
            this.updateFilteredOfferShops();
        } catch (_) {
            this.offerShops = [];
            this.filteredOfferShops = [];
        } finally {
            this.offerShopsLoading = false;
            this._cdr.markForCheck();
        }
    }

    private _normalizeVietnameseSearch(val: string): string {
        return String(val || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .replace(/Đ/g, 'D')
            .toLowerCase()
            .trim();
    }

    updateFilteredOfferShops(): void {
        const tokens = this._normalizeVietnameseSearch(this.offerShopSearchKeyword)
            .split(/\s+/)
            .filter(Boolean);
        if (tokens.length === 0) {
            this.filteredOfferShops = [...this.offerShops];
        } else {
            this.filteredOfferShops = this.offerShops.filter((s) => {
                if (!s.name) return false;
                const normName = this._normalizeVietnameseSearch(s.name);
                return tokens.every((t) => normName.includes(t));
            });
        }
        this._cdr.markForCheck();
    }

    onShopeeShopSearchInput(keyword: string): void {
        this.offerShopSearchKeyword = keyword;
        this.updateFilteredOfferShops();
    }

    onShopeeShopSelected(shopName: string): void {
        this.offerShop = (shopName || '').trim();
        this.offerShopSearchKeyword = this.offerShop;
        this.loadShopeeOffers(true);
    }

    clearShopeeShopFilter(): void {
        this.offerShop = '';
        this.offerShopSearchKeyword = '';
        this.updateFilteredOfferShops();
        this.loadShopeeOffers(true);
    }

    onShopeeOfferShopChange(): void {
        this.loadShopeeOffers(true);
    }

    filterByShop(shopName: string, event?: Event): void {
        if (event) {
            event.stopPropagation();
            event.preventDefault();
        }
        if (!shopName) return;
        this.offerShop = shopName;
        this.offerShopSearchKeyword = shopName;
        this.updateFilteredOfferShops();
        this.loadShopeeOffers(true);
    }

    getOfferCategoryFilter(): { categoryId: string; categoryName: string; uncategorized: boolean } {
        const selected = String(this.offerCategory || '');
        if (!selected) return { categoryId: '', categoryName: '', uncategorized: false };
        if (selected === this.offerUncategorizedValue) {
            return { categoryId: '', categoryName: '', uncategorized: true };
        }
        const found = (this.offerCategories || []).find((c) => String(c?.id || '') === selected);
        if (found) return { categoryId: String(found.id || ''), categoryName: '', uncategorized: false };
        return { categoryId: '', categoryName: selected, uncategorized: false };
    }

    onShopeeOfferCategoryChange(): void {
        this.loadShopeeOffers(true);
    }

    loadMoreShopeeOffers(): void {
        if (this.offerLoading || this.offerLoadingMore || !this.hasMoreOffers) return;
        this.offerPage += 1;
        this.loadShopeeOffers(false);
    }

    onOffersScrolled(): void {
        if (!this.offerViewport || this.offerLoading || this.offerLoadingMore || !this.hasMoreOffers) {
            return;
        }
        const renderedRange = this.offerViewport.getRenderedRange();
        const bottomOffset = this.offerViewport.measureScrollOffset('bottom');
        const totalLoaded = this.shopeeOffers.length;
        if (totalLoaded > 0 && (bottomOffset <= 260 || renderedRange.end >= totalLoaded - 6)) {
            this.loadMoreShopeeOffers();
        }
    }

    onOffersViewportScroll(event: Event): void {
        if (this.offerLoading || this.offerLoadingMore || !this.hasMoreOffers) {
            return;
        }
        const el = event?.target as HTMLElement | null;
        if (el) {
            const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            if (distanceToBottom <= 260) {
                this.loadMoreShopeeOffers();
                return;
            }
        }
        this.onOffersScrolled();
    }

    stopShopeeOfferSync(): void {
        if (!this._ensureAffiliateAccess(true)) return;
        this._shopeeOffersService.stopSync(!!this.shopeeSyncState?.stopping);
    }

    restartShopeeOfferSync(): void {
        if (!this._ensureAffiliateAccess(true)) return;
        const wv = this._shopeeOffersService.findShopeeAffiliateWebview();
        if (wv && typeof wv.executeJavaScript === 'function') {
            this._shopeeOffersService.restartSyncFromWebview(wv, true);
            return;
        }
        this._shopeeOffersService.forceStopSync('', true);
        this.openWebToolsAndSyncShopeeOffers();
    }

    openWebToolsAndSyncShopeeOffers(): void {
        if (!this._ensureAffiliateAccess(true)) return;
        if (this.shopeeSyncState?.isSyncing) return;

        // Mở Web Tools tới Shopee Affiliate (giữ nguyên trang hiện tại nếu người dùng đang mở Commissions XTRA / Brand Offer / Shop Offer)
        window.dispatchEvent(
            new CustomEvent('open-web-tool', {
                detail: {
                    id: 'affiliate.shopee.vn',
                    name: 'Shopee Affiliate',
                    url: 'https://affiliate.shopee.vn/offer/product_offer',
                    keepCurrentUrl: true,
                },
            }),
        );

        const findShopeeWebview = (): any => {
            const container = document.getElementById('webview-container-div');
            if (!container) return null;
            return (
                Array.from(container.querySelectorAll('webview')).find((wv: any) => {
                    try {
                        const u = (typeof wv.getURL === 'function' ? wv.getURL() : '') || wv.getAttribute('src') || '';
                        return u.toLowerCase().includes('affiliate.shopee.vn');
                    } catch (_) {
                        return false;
                    }
                }) || null
            );
        };

        // Đợi thẻ webview Shopee Affiliate xuất hiện và tải xong trang trước khi tự động đồng bộ
        const startedAt = Date.now();
        const tryStartSync = () => {
            if (this.shopeeSyncState?.isSyncing) return;
            const wv = findShopeeWebview();
            if (wv && typeof wv.executeJavaScript === 'function') {
                let loading = false;
                try {
                    loading = typeof wv.isLoading === 'function' ? !!wv.isLoading() : false;
                } catch (_) {}
                if (!loading) {
                    setTimeout(() => {
                        if (!this.shopeeSyncState?.isSyncing) {
                            this._shopeeOffersService.syncAllFromWebview(wv, {
                                mode: 'multi_category',
                                keepExisting: true,
                            });
                        }
                    }, 500);
                    return;
                }
            }
            if (Date.now() - startedAt < 12000) {
                setTimeout(tryStartSync, 400);
            } else {
                this._toastr.info(
                    'Đã mở trang Shopee Product Offer trên Web Tools. Sau khi trang tải xong, hãy bấm nút "Đồng bộ sản phẩm offer" trên thanh tiêu đề cửa sổ Web Tools.',
                    'Đồng bộ Shopee Offer',
                    { timeOut: 7000 },
                );
            }
        };
        setTimeout(tryStartSync, 500);
    }

    hasLivestreamDraft(item: ShopeeOfferItem): boolean {
        return this._affiliateLivestreamService.hasDraft(item);
    }

    openLivestreamScriptDialog(
        item: ShopeeOfferItem,
        options?: { isDemo?: boolean; startBlank?: boolean; ctaTemplate?: string },
    ): void {
        if (!this._ensureAffiliateAccess(true)) return;
        const username =
            this.user?.name ||
            this._multiAccountService.getItem('username') ||
            localStorage.getItem('username') ||
            'admin';

        const inferredDemo =
            typeof options?.isDemo === 'boolean'
                ? options.isDemo
                : String(item?._id || item?.id || '').startsWith('demo_');

        const isTiktokItem =
            item?.offer_type === 'tiktok_affiliate' ||
            String(item?._id || item?.id || '').startsWith('tiktok_');
        const resolvedCta =
            options?.ctaTemplate !== undefined
                ? options.ctaTemplate
                : isTiktokItem
                  ? this.affiliateForm?.get('tiktokCtaTemplate')?.value || ''
                  : this.affiliateForm?.get('shopeeCtaTemplate')?.value || '';

        const dialogRef = this._matDialog.open<
            AffiliateLivestreamDialogComponent,
            AffiliateLivestreamDialogData,
            AffiliateLivestreamDialogResult
        >(AffiliateLivestreamDialogComponent, {
            width: '94vw',
            maxWidth: '1180px',
            maxHeight: '90vh',
            panelClass: ['dialog-no-padding'],
            autoFocus: false,
            data: {
                product: item,
                username,
                ctaTemplate: resolvedCta,
                isDemo: inferredDemo,
                startBlank: !!options?.startBlank,
            },
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (this.offerSortBy === 'livestream_in_progress') {
                this.loadShopeeOffers(true);
            }
            if (this.tiktokOfferSortBy === 'livestream_in_progress') {
                this.loadTiktokOffers();
            }
            this._cdr.markForCheck();
            if (result?.action === 'preview' && result.uuid) {
                this._router.navigate(['/livestream', result.uuid], {
                    queryParams: { mode: 'preview' },
                });
            }
        });
    }

    isRealAffiliateLink(item: ShopeeOfferItem): boolean {
        return !!this._shopeeOffersService.getBestAffiliateLink(item);
    }

    getOfferAffiliateLink(item: ShopeeOfferItem): string {
        return this._shopeeOffersService.getBestAffiliateLink(item);
    }

    async copyOfferLink(item: ShopeeOfferItem): Promise<void> {
        if (!item) return;
        const existingAffLink = this.getOfferAffiliateLink(item);
        if (existingAffLink) {
            this._clipboard.copy(existingAffLink);
            this._toastr.success(`Đã sao chép link Affiliate: ${existingAffLink}`);
            return;
        }

        const key = this.trackByOfferId(0, item);
        if (this.generatingLinkOfferId === key) return;
        this.generatingLinkOfferId = key;
        this._cdr.markForCheck();

        try {
            const res = await this._shopeeOffersService.generateAffiliateLinks([item], {
                persist: true,
                configOverride: this.affiliateForm?.value,
            });
            const generatedLink = this.getOfferAffiliateLink(item);
            if (generatedLink) {
                this._clipboard.copy(generatedLink);
                this._toastr.success(`Đã tạo và sao chép link Affiliate: ${generatedLink}`, 'Link Affiliate Shopee');
            } else if (res.needLogin) {
                this._toastr.warning(
                    'Chưa tạo được link Affiliate Shopee (s.shopee.vn). Hãy đăng nhập tài khoản affiliate.shopee.vn trên Web Tools (hoặc điền App ID + API Secret Shopee) rồi bấm lại.',
                    'Cần đăng nhập Shopee Affiliate',
                    { timeOut: 7000 },
                );
            } else {
                this._toastr.warning(
                    `Chưa tạo được link Affiliate Shopee (${res.error || 'kiểm tra đăng nhập affiliate.shopee.vn trên Web Tools hoặc App ID + Secret'}).`,
                    'Không thể tạo link Affiliate',
                    { timeOut: 7000 },
                );
            }
        } catch (err: any) {
            this._toastr.error(`Lỗi tạo link Affiliate Shopee: ${err?.message || 'Không xác định'}`);
        } finally {
            this.generatingLinkOfferId = null;
            this._cdr.markForCheck();
            try {
                this._cdr.detectChanges();
            } catch (_) {}
        }
    }

    openOfferLink(item: ShopeeOfferItem): void {
        const isTiktok =
            item?.offer_type === 'tiktok_affiliate' ||
            /tiktok\.com/i.test(String(item?.offer_link || item?.short_link || item?.product_link || ''));
        const itemId = String(item?.item_id || '').trim();
        const link = isTiktok
            ? (itemId ? `https://www.tiktok.com/view/product/${itemId}?share_region=VN` : '') ||
              item?.product_link ||
              this.getOfferAffiliateLink(item)
            : this.getOfferAffiliateLink(item) || item?.product_link;
        if (!link) return;

        const electron = (window as any).electron;
        if (electron) {
            window.dispatchEvent(
                new CustomEvent('open-web-tool', {
                    detail: {
                        name: isTiktok ? 'TikTok Shop Product' : 'Shopee Product',
                        url: link,
                    },
                }),
            );
        } else {
            window.open(link, '_blank', 'noopener,noreferrer');
        }
    }

    formatVnd(amount: number | undefined): string {
        const num = Number(amount) || 0;
        if (num <= 0) return '-';
        return num.toLocaleString('vi-VN') + ' ₫';
    }

    // ── TikTok Shop Affiliate: Gắn link thủ công & quản lý kho sản phẩm ──

    private _createEmptyTiktokAttachForm() {
        return {
            rawUrl: '',
            short_link: '',
            offer_link: '',
            product_link: '',
            source_url: '',
            item_id: '',
            shop_id: '',
            creator_id: '',
            share_region: 'VN',
            product_name: '',
            shop_name: '',
            price: null as number | null,
            original_price: 0,
            sales: 0,
            rating_star: 0,
            commission_rate: null as number | null,
            image_url: '',
            images: [] as string[],
            attributes: [] as Array<{ name: string; value: string }>,
            variations: [] as Array<{ name: string; options: string[] }>,
            description: '',
        };
    }

    private _getActiveUsername(): string {
        return (
            this.user?.name ||
            this._multiAccountService.getItem('username') ||
            localStorage.getItem('username') ||
            'admin'
        );
    }

    private _getTiktokFallbackStorageKey(): string {
        return `tiktok_affiliate_offers_${this._getActiveUsername()}`;
    }

    private _readFallbackTiktokOffers(): ShopeeOfferItem[] {
        try {
            const stored = this._multiAccountService.getItem(this._getTiktokFallbackStorageKey());
            return Array.isArray(stored) ? stored : [];
        } catch (_) {
            return [];
        }
    }

    private _writeFallbackTiktokOffers(items: ShopeeOfferItem[]): void {
        try {
            this._multiAccountService.setItem(this._getTiktokFallbackStorageKey(), items);
        } catch (_) {}
    }

    async loadTiktokOffers(): Promise<void> {
        if (!this._ensureAffiliateAccess(false)) return;
        this.tiktokOfferLoading = true;
        this._cdr.markForCheck();

        try {
            const username = this._getActiveUsername();
            const electron = (window as any).electron;
            let items: ShopeeOfferItem[] = [];

            if (electron?.listLocalTiktokOffers || electron?.invoke) {
                const res = electron.listLocalTiktokOffers
                    ? await electron.listLocalTiktokOffers({
                          username,
                          keyword: this.tiktokOfferKeyword,
                          sortBy:
                              this.tiktokOfferSortBy === 'livestream_in_progress'
                                  ? 'updatedAt'
                                  : this.tiktokOfferSortBy,
                      })
                    : await electron.invoke('list-local-tiktok-offers', {
                          username,
                          keyword: this.tiktokOfferKeyword,
                          sortBy:
                              this.tiktokOfferSortBy === 'livestream_in_progress'
                                  ? 'updatedAt'
                                  : this.tiktokOfferSortBy,
                      });
                if (res?.success && res.data && Array.isArray(res.data.docs)) {
                    items = res.data.docs;
                }
            } else {
                items = this._readFallbackTiktokOffers();
                const kw = String(this.tiktokOfferKeyword || '').trim().toLowerCase();
                if (kw) {
                    items = items.filter((p) =>
                        `${p.product_name || ''} ${p.shop_name || ''} ${p.item_id || ''} ${p.short_link || ''} ${p.product_link || ''}`
                            .toLowerCase()
                            .includes(kw),
                    );
                }
            }

            if (this.tiktokOfferSortBy === 'livestream_in_progress') {
                items = items.filter((p) => this.hasLivestreamDraft(p));
            }

            items = items.map((p) => this._shopeeOffersService.applyRemovedImagesFilterToOffer(p, username));
            this.tiktokOffers = items;
            this.tiktokOfferTotalDocs = items.length;
        } catch (_) {
            // Giữ danh sách hiện tại
        } finally {
            this.tiktokOfferLoading = false;
            this._cdr.markForCheck();
        }
    }

    openAttachTiktokLinkDialog(existingItem?: ShopeeOfferItem): void {
        if (!this._ensureAffiliateAccess(true)) return;
        this.tiktokAttachError = '';
        this.tiktokAttachResolving = false;
        this.tiktokAttachSaving = false;
        this.tiktokAttachNeedWebTools = false;
        this._autoOpenedWebToolsForUrl = '';
        this._tiktokAttachRemovedImages = [];
        this._stopTiktokAttachWebToolsCapture();

        if (existingItem) {
            this.tiktokAttachEditingId = existingItem._id || existingItem.id || null;
            const link = existingItem.short_link || existingItem.offer_link || existingItem.product_link || '';
            this._lastResolvedTiktokUrl = link;
            const existingImgs = Array.isArray(existingItem.images) ? [...existingItem.images] : [];
            if (existingItem.image_url && !existingImgs.includes(existingItem.image_url)) {
                existingImgs.unshift(existingItem.image_url);
            }
            this.tiktokAttachForm = {
                rawUrl: link,
                short_link: existingItem.short_link || link,
                offer_link: existingItem.offer_link || link,
                product_link: existingItem.product_link || link,
                source_url: existingItem.source_url || '',
                item_id: existingItem.item_id || '',
                shop_id: existingItem.shop_id || '',
                creator_id: (existingItem as any).creator_id || '',
                share_region: (existingItem as any).share_region || 'VN',
                product_name: existingItem.product_name || '',
                shop_name: existingItem.shop_name || '',
                price: existingItem.price > 0 ? existingItem.price : null,
                original_price: existingItem.original_price || 0,
                sales: existingItem.sales || 0,
                rating_star: existingItem.rating_star || 0,
                commission_rate: existingItem.commission_rate > 0 ? existingItem.commission_rate : null,
                image_url: existingItem.image_url || existingImgs[0] || '',
                images: existingImgs,
                attributes: Array.isArray(existingItem.attributes) ? [...existingItem.attributes] : [],
                variations: Array.isArray(existingItem.variations) ? [...existingItem.variations] : [],
                description: existingItem.description || '',
            };
        } else {
            this.tiktokAttachEditingId = null;
            this._lastResolvedTiktokUrl = '';
            this.tiktokAttachForm = this._createEmptyTiktokAttachForm();
        }

        if (this.attachTiktokLinkDialog) {
            this._attachTiktokDialogRef = this._matDialog.open(this.attachTiktokLinkDialog, {
                width: '680px',
                maxWidth: '94vw',
                maxHeight: '88vh',
                panelClass: 'custom-dialog-bulk',
                autoFocus: true,
            });
            this._attachTiktokDialogRef.afterClosed().subscribe(() => {
                this._stopTiktokAttachWebToolsCapture();
                this._attachTiktokDialogRef = null;
            });
        }
        this._cdr.markForCheck();
    }

    closeAttachTiktokLinkDialog(): void {
        this._stopTiktokAttachWebToolsCapture();
        this._autoOpenedWebToolsForUrl = '';
        if (this._attachTiktokDialogRef) {
            this._attachTiktokDialogRef.close();
            this._attachTiktokDialogRef = null;
        }
    }

    private _stopTiktokAttachWebToolsCapture(): void {
        if (this._tiktokAttachPollTimer) {
            clearInterval(this._tiktokAttachPollTimer);
            this._tiktokAttachPollTimer = null;
        }
        this.tiktokAttachCapturingWebTools = false;
    }

    private _mergeTiktokAttachImages(newUrls: string[]): void {
        const list = Array.isArray(this.tiktokAttachForm.images) ? [...this.tiktokAttachForm.images] : [];
        const normKey = (u: string): string => this._shopeeOffersService.getImageDedupeKey(u);
        const existingKeys = new Set(list.map(normKey).filter(Boolean));
        const removedKeys = new Set(this._tiktokAttachRemovedImages.map(normKey).filter(Boolean));
        if (this.tiktokAttachEditingId || this.tiktokAttachForm.item_id) {
            for (const rk of this._shopeeOffersService.getRemovedOfferImageKeySet(
                { id: this.tiktokAttachEditingId || undefined, item_id: this.tiktokAttachForm.item_id },
                this._getActiveUsername(),
            )) {
                removedKeys.add(rk);
            }
        }
        for (const raw of newUrls) {
            const u = String(raw || '').trim();
            if (!u || !/^https?:\/\//i.test(u)) continue;
            const k = normKey(u);
            if (!k || existingKeys.has(k) || removedKeys.has(k)) continue;
            existingKeys.add(k);
            list.push(u);
        }
        this.tiktokAttachForm.images = list.slice(0, 30);
        if (!this.tiktokAttachForm.image_url && this.tiktokAttachForm.images.length > 0) {
            this.tiktokAttachForm.image_url = this.tiktokAttachForm.images[0];
        }
    }

    removeTiktokAttachImage(index: number, event?: Event): void {
        event?.stopPropagation();
        if (!Array.isArray(this.tiktokAttachForm.images) || index < 0 || index >= this.tiktokAttachForm.images.length) {
            return;
        }
        const removedUrl = this.tiktokAttachForm.images[index];
        this.tiktokAttachForm.images = this.tiktokAttachForm.images.filter((_, idx) => idx !== index);
        if (removedUrl) {
            this._tiktokAttachRemovedImages.push(removedUrl);
        }
        const removedKey = this._shopeeOffersService.getImageDedupeKey(removedUrl);
        const coverKey = this._shopeeOffersService.getImageDedupeKey(this.tiktokAttachForm.image_url);
        if (
            this.tiktokAttachForm.image_url === removedUrl ||
            (removedKey && coverKey && removedKey === coverKey)
        ) {
            this.tiktokAttachForm.image_url = this.tiktokAttachForm.images[0] || '';
        }
        this._cdr.markForCheck();
    }

    captureTiktokAttachFromWebTools(autoTriggered = false, forceOverwrite = false): void {
        const itemId = String(this.tiktokAttachForm.item_id || '').trim();
        const productUrl = itemId
            ? `https://www.tiktok.com/view/product/${itemId}?share_region=VN`
            : String(this.tiktokAttachForm.product_link || this.tiktokAttachForm.short_link || this.tiktokAttachForm.rawUrl || '').trim();
        if (!productUrl) return;

        window.dispatchEvent(
            new CustomEvent('open-web-tool', {
                detail: {
                    name: 'TikTok Shop Product',
                    url: productUrl,
                },
            }),
        );

        this._stopTiktokAttachWebToolsCapture();
        this.tiktokAttachCapturingWebTools = true;
        this.tiktokAttachNeedWebTools = true;
        this._cdr.markForCheck();
        if (!autoTriggered) {
            this._toastr.info(
                'Đang mở trang sản phẩm TikTok Shop trên Web Tools để tự động lấy đủ ảnh, giá và chi tiết.',
                'Lấy dữ liệu TikTok Shop',
                { timeOut: 5000 },
            );
        }

        const startedAt = Date.now();
        let firstCapturedAt = 0;
        const readTiktokScript = `
            (function () {
                try {
                    var href = String(location.href || '');
                    var title = String(document.title || '');
                    var bodyText = (document.body && document.body.innerText) || '';
                    if (
                        document.getElementById('captcha_container') ||
                        document.getElementById('captcha-config') ||
                        /security check/i.test(title) ||
                        /\\/verify|captcha|\\/login/i.test(href) ||
                        /verify to continue|drag the slider|xác minh để tiếp tục/i.test(bodyText.slice(0, 1200))
                    ) {
                        return { ready: false, waitingAuth: true };
                    }

                    if (!window.__aiTypeTiktokPdpHooked) {
                        window.__aiTypeTiktokPdpHooked = true;
                        window.__aiTypeTiktokPdpPayloads = [];
                        var origFetch = window.fetch;
                        if (typeof origFetch === 'function') {
                            window.fetch = function () {
                                var p = origFetch.apply(this, arguments);
                                try {
                                    var reqUrl = typeof arguments[0] === 'string' ? arguments[0] : (arguments[0] && arguments[0].url) || '';
                                    if (/\\/pdp|product_info|product_detail|oec\\/|shop\\/pdp/i.test(reqUrl)) {
                                        p.then(function (resp) {
                                            return resp.clone().json().then(function (j) {
                                                if (window.__aiTypeTiktokPdpPayloads.length < 10) {
                                                    window.__aiTypeTiktokPdpPayloads.push(j);
                                                }
                                            }).catch(function () {});
                                        }).catch(function () {});
                                    }
                                } catch (_) {}
                                return p;
                            };
                        }
                    }

                    var parseVndPrice = function (raw) {
                        if (raw === null || raw === undefined || raw === '') return 0;
                        if (typeof raw === 'number') return isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
                        var s = String(raw).trim();
                        if (!s) return 0;
                        if (s.includes('-') || s.includes('~') || s.includes('–')) s = s.split(/[-~–]/)[0].trim();
                        s = s.replace(/[^\\d.,]/g, '');
                        if (!s) return 0;
                        if (/^\\d{1,3}(?:\\.\\d{3})+$/.test(s)) return parseInt(s.replace(/\\./g, ''), 10) || 0;
                        if (/^\\d{1,3}(?:,\\d{3})+$/.test(s)) return parseInt(s.replace(/,/g, ''), 10) || 0;
                        s = s.replace(/[.,]\\d{1,2}$/, '').replace(/[^\\d]/g, '');
                        var n = parseInt(s, 10);
                        return isFinite(n) && n > 0 ? n : 0;
                    };

                    var parseSales = function (raw) {
                        if (typeof raw === 'number') return isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
                        var s = String(raw || '').trim().toLowerCase();
                        var m = s.match(/([\\d.,]+)[ \\t]*([km])?/);
                        if (!m) return 0;
                        var num = parseFloat(m[1].replace(',', '.'));
                        if (!isFinite(num)) return 0;
                        if (m[2] === 'k') num *= 1000;
                        else if (m[2] === 'm') num *= 1000000;
                        return Math.max(0, Math.round(num));
                    };

                    var imgMap = {};
                    var imgKeys = [];
                    var qualityScore = function (u) {
                        var m = String(u || '').match(/:(\\d{3,4}):(\\d{3,4})/);
                        if (m) return parseInt(m[1], 10) * parseInt(m[2], 10);
                        if (/origin|orig/i.test(u)) return 2000000;
                        return 100000;
                    };
                    var pushImg = function (raw) {
                        if (!raw || typeof raw !== 'string') return;
                        var s = raw.trim();
                        if (!s || s.startsWith('data:') || s.startsWith('blob:')) return;
                        if (s.startsWith('//')) s = 'https:' + s;
                        if (!/^https?:\\/\\//i.test(s)) return;
                        if (/(?:avatar|logo|icon|badge|flag|sprite|emoji|sticker|placeholder|captcha|ttwstatic)/i.test(s)) return;
                        if (!/(?:ibyteimg\\.com|oecstatic\\.com|tiktokcdn|bytedimg)/i.test(s)) return;
                        var clean = s.split('?')[0].split('@')[0];
                        var last = clean.split('/').pop() || clean;
                        var key = last.replace(/~tplv-.*$/i, '').replace(/\\.(?:webp|jpg|jpeg|png)$/i, '').toLowerCase();
                        if (!key || key.length < 6) return;
                        if (!imgMap[key]) {
                            imgKeys.push(key);
                            imgMap[key] = s;
                        } else if (qualityScore(s) > qualityScore(imgMap[key])) {
                            imgMap[key] = s;
                        }
                    };

                    var attrs = [];
                    var attrSet = {};
                    var pushAttr = function (k, v) {
                        var kk = String(k || '').trim().replace(/[:：]$/, '').trim();
                        var vv = String(v || '').trim();
                        if (!kk || !vv || kk.length > 80 || vv.length > 300) return;
                        if (/^(?:xem thêm|thu gọn|view more|show less|mua ngay|thêm vào giỏ)/i.test(kk)) return;
                        if (!attrSet[kk.toLowerCase()]) {
                            attrSet[kk.toLowerCase()] = true;
                            attrs.push({ name: kk, value: vv });
                        }
                    };

                    var variations = [];
                    var desc = '';
                    var prodName = '';
                    var videoUrl = '';
                    var videoUrls = [];
                    var pushVideo = function (v) {
                        if (!v) return;
                        var sv = typeof v === 'string' ? v : (v.url || (v.default_format && v.default_format.url) || '');
                        sv = String(sv || '').trim();
                        if (sv && (sv.startsWith('http://') || sv.startsWith('https://')) && !videoUrls.includes(sv)) {
                            videoUrls.push(sv);
                            if (!videoUrl) videoUrl = sv;
                        }
                    };
                    var shopName = '';
                    var price = 0;
                    var originalPrice = 0;
                    var sales = 0;
                    var ratingStar = 0;

                    var collectDesc = function (rawDesc) {
                        if (!rawDesc) return;
                        var extractNode = function (node, lines, d) {
                            if (!node || d > 10) return;
                            if (typeof node === 'string') {
                                var t = node.trim();
                                if (t) lines.push(t);
                                return;
                            }
                            if (Array.isArray(node)) {
                                for (var i = 0; i < node.length; i++) extractNode(node[i], lines, d + 1);
                                return;
                            }
                            if (typeof node === 'object') {
                                if (typeof node.title === 'string' && node.title.trim()) lines.push(node.title.trim());
                                if (typeof node.text === 'string' && node.text.trim()) lines.push(node.text.trim());
                                if (typeof node.label === 'string' && typeof node.value === 'string' && node.label.trim() && node.value.trim()) {
                                    pushAttr(node.label, node.value);
                                    lines.push(node.label.trim() + ': ' + node.value.trim());
                                } else if (typeof node.name === 'string' && typeof node.value === 'string' && node.name.trim() && node.value.trim()) {
                                    pushAttr(node.name, node.value);
                                    lines.push(node.name.trim() + ': ' + node.value.trim());
                                }
                                if (node.content !== undefined) extractNode(node.content, lines, d + 1);
                                if (node.image && Array.isArray(node.image.url_list)) node.image.url_list.forEach(pushImg);
                                if (Array.isArray(node.url_list)) node.url_list.forEach(pushImg);
                                var nKeys = ['items', 'children', 'list', 'ul', 'ol', 'blocks', 'paragraphs', 'sections', 'details'];
                                for (var nki = 0; nki < nKeys.length; nki++) {
                                    if (node[nKeys[nki]] && typeof node[nKeys[nki]] === 'object') extractNode(node[nKeys[nki]], lines, d + 1);
                                }
                            }
                        };
                        if (typeof rawDesc === 'object') {
                            var linesObj = [];
                            extractNode(rawDesc, linesObj, 0);
                            var jObj = linesObj.join('\\n').trim();
                            if (jObj.length > desc.length) desc = jObj;
                            return;
                        }
                        if (typeof rawDesc !== 'string') return;
                        var t = rawDesc.trim();
                        if (!t) return;
                        if (t.startsWith('[') || t.startsWith('{')) {
                            try {
                                var p = JSON.parse(t);
                                var lines = [];
                                extractNode(p, lines, 0);
                                var joined = lines.join('\\n').trim();
                                if (joined.length > desc.length) desc = joined;
                                return;
                            } catch (_) {}
                        }
                        var plain = t
                            .replace(/<br\\s*\\/?>/gi, '\\n')
                            .replace(/<\\/(?:p|div|li|h[1-6]|tr)>/gi, '\\n')
                            .replace(/<[^>]+>/g, ' ')
                            .replace(/[ \\t]+\\n/g, '\\n')
                            .replace(/\\n{3,}/g, '\\n\\n')
                            .replace(/[ \\t]{2,}/g, ' ')
                            .trim();
                        if (plain.length > desc.length) desc = plain;
                    };

                    var targetId = ${JSON.stringify(itemId)};
                    var seenNodes = typeof WeakSet === 'function' ? new WeakSet() : null;
                    var walkJson = function (obj, depth) {
                        if (!obj || typeof obj !== 'object' || depth > 18) return;
                        if (seenNodes) {
                            if (seenNodes.has(obj)) return;
                            seenNodes.add(obj);
                        }
                        if (Array.isArray(obj)) {
                            for (var i = 0; i < obj.length; i++) walkJson(obj[i], depth + 1);
                            return;
                        }
                        var oid = obj.product_id || obj.productId || obj.item_id || obj.itemId;
                        if (targetId && oid && String(oid) !== targetId && depth >= 2 && /^\\d{10,}$/.test(String(oid))) return;

                        var ct = obj.title || obj.product_name || obj.productName;
                        if (typeof ct === 'string' && ct.trim().length > prodName.length && ct.trim().length < 400 && !/tiktok|security check/i.test(ct)) {
                            prodName = ct.trim();
                        }

                        var imgArrKeys = ['images', 'main_images', 'gallery_images', 'product_images', 'detail_images'];
                        for (var k = 0; k < imgArrKeys.length; k++) {
                            var arr = obj[imgArrKeys[k]];
                            if (Array.isArray(arr)) {
                                for (var j = 0; j < arr.length; j++) {
                                    var it = arr[j];
                                    if (typeof it === 'string') pushImg(it);
                                    else if (it && typeof it === 'object') {
                                        if (Array.isArray(it.url_list)) it.url_list.forEach(pushImg);
                                        if (Array.isArray(it.thumb_url_list)) it.thumb_url_list.forEach(pushImg);
                                        if (typeof it.url === 'string') pushImg(it.url);
                                        if (typeof it.image_url === 'string') pushImg(it.image_url);
                                    }
                                }
                            }
                        }

                        var po = (obj.price && typeof obj.price === 'object') ? obj.price : (obj.price_info || obj.product_price || null);
                        if (po && typeof po === 'object') {
                            var pc = parseVndPrice(po.real_price) || parseVndPrice(po.sale_price_val) || parseVndPrice(po.price_val) || parseVndPrice(po.sale_price) || parseVndPrice(po.min_price) || parseVndPrice(po.format_price);
                            if (pc > 0 && (!price || pc < price)) price = pc;
                            var oc = parseVndPrice(po.original_price) || parseVndPrice(po.origin_price) || parseVndPrice(po.market_price);
                            if (oc > originalPrice) originalPrice = oc;
                        }
                        if (obj.sale_price !== undefined) {
                            var sp = parseVndPrice(obj.sale_price);
                            if (sp > 0 && (!price || sp < price)) price = sp;
                        }
                        if (obj.real_price !== undefined) {
                            var rp = parseVndPrice(obj.real_price);
                            if (rp > 0 && (!price || rp < price)) price = rp;
                        }
                        if (obj.original_price !== undefined) {
                            var op = parseVndPrice(obj.original_price);
                            if (op > originalPrice) originalPrice = op;
                        }

                        var sCands = [
                            obj.seller && (obj.seller.name || obj.seller.shop_name),
                            obj.seller_info && (obj.seller_info.name || obj.seller_info.shop_name),
                            obj.shop && (obj.shop.name || obj.shop.shop_name),
                            obj.shop_info && (obj.shop_info.shop_name || obj.shop_info.name),
                            obj.shop_name,
                            obj.seller_name,
                            obj.store_name
                        ];
                        for (var sci = 0; sci < sCands.length && !shopName; sci++) {
                            if (typeof sCands[sci] === 'string' && sCands[sci].trim() && sCands[sci].trim().length < 120) {
                                shopName = sCands[sci].trim();
                            }
                        }

                        if (obj.brand) {
                            var bn = typeof obj.brand === 'string' ? obj.brand : (obj.brand.name || obj.brand.brand_name || '');
                            if (String(bn).trim() && String(bn).trim() !== '0') pushAttr('Thương hiệu', String(bn).trim());
                        }
                        if (typeof obj.category_name === 'string' && obj.category_name.trim()) {
                            pushAttr('Danh mục', obj.category_name.trim());
                        }

                        var sc = parseSales(obj.sold_count || obj.soldCount || obj.sales_count || obj.sales);
                        if (sc > sales) sales = sc;
                        var rc = Number(obj.product_rating || obj.rating_star || obj.rating || 0);
                        if (isFinite(rc) && rc > 0 && rc <= 5 && rc > ratingStar) ratingStar = Number(rc.toFixed(2));

                        var propLists = [obj.sale_props, obj.sku_props];
                        for (var plIdx = 0; plIdx < propLists.length; plIdx++) {
                            var pList = propLists[plIdx];
                            if (!Array.isArray(pList)) continue;
                            for (var s = 0; s < pList.length; s++) {
                                var prop = pList[s];
                                if (!prop || typeof prop !== 'object') continue;
                                var pName = String(prop.prop_name || prop.name || prop.title || '').trim();
                                var vals = Array.isArray(prop.sale_prop_values)
                                    ? prop.sale_prop_values
                                    : (Array.isArray(prop.values) ? prop.values : (Array.isArray(prop.sku_prop_values) ? prop.sku_prop_values : []));
                                var opts = [];
                                for (var vi = 0; vi < vals.length; vi++) {
                                    var vv = vals[vi];
                                    if (typeof vv === 'string' && vv.trim()) { opts.push(vv.trim()); continue; }
                                    if (!vv) continue;
                                    var lbl = String(vv.prop_value || vv.value || vv.name || vv.text || '').trim();
                                    if (lbl) opts.push(lbl);
                                    if (vv.image && Array.isArray(vv.image.url_list)) vv.image.url_list.forEach(pushImg);
                                    if (vv.image && Array.isArray(vv.image.thumb_url_list)) vv.image.thumb_url_list.forEach(pushImg);
                                }
                                if (pName && opts.length > 0 && !variations.some(function (x) { return x.name === pName; })) {
                                    variations.push({ name: pName, options: Array.from(new Set(opts)) });
                                }
                            }
                        }

                        var specLists = [obj.specifications, obj.specification_list, obj.spec_list, obj.specs, obj.spec_info, obj.product_attributes, obj.attributes, obj.attrs, obj.product_props, obj.key_attributes, obj.product_details];
                        for (var sl = 0; sl < specLists.length; sl++) {
                            var scNode = specLists[sl];
                            var scArr = Array.isArray(scNode)
                                ? scNode
                                : (scNode && typeof scNode === 'object' ? (scNode.items || scNode.list || scNode.specs || scNode.attributes || scNode.specification_list || scNode.data || null) : null);
                            if (Array.isArray(scArr)) {
                                for (var a = 0; a < scArr.length; a++) {
                                    var itemA = scArr[a];
                                    if (itemA && typeof itemA === 'object') {
                                        var ak = itemA.name || itemA.label || itemA.key || itemA.attr_name || itemA.prop_name || itemA.spec_name || itemA.title || '';
                                        var av = itemA.value || itemA.val || itemA.attr_value || itemA.prop_value || itemA.spec_value || itemA.text || '';
                                        if (!av && Array.isArray(itemA.values)) {
                                            av = itemA.values.map(function (x) { return typeof x === 'string' ? x : (x && (x.name || x.value)) || ''; }).filter(Boolean).join(', ');
                                        }
                                        if (!av && Array.isArray(itemA.value_list)) {
                                            av = itemA.value_list.map(function (x) { return typeof x === 'string' ? x : (x && (x.name || x.value)) || ''; }).filter(Boolean).join(', ');
                                        }
                                        pushAttr(ak, av);
                                    }
                                }
                            }
                        }

                        if (obj.desc_detail) collectDesc(obj.desc_detail);
                        if (obj.product_desc) collectDesc(obj.product_desc);
                        if (obj.rich_desc) collectDesc(obj.rich_desc);
                        if (obj.detail_desc) collectDesc(obj.detail_desc);
                        if (obj.description) collectDesc(obj.description);
                        if (obj.product_details) collectDesc(obj.product_details);

                        var keys = Object.keys(obj);
                        for (var ki = 0; ki < keys.length; ki++) {
                            var key = keys[ki];
                            var ch = obj[key];
                            if (!ch || typeof ch !== 'object') continue;
                            if (Array.isArray(ch) && (imgArrKeys.indexOf(key) >= 0 || key === 'sale_props' || key === 'sku_props' || key === 'specifications')) continue;
                            if (/recommend|related|similar|guess_you_like|review|comment|voucher|coupon|logistic/i.test(key)) continue;
                            walkJson(ch, depth + 1);
                        }
                    };

                    var scriptIds = ['__UNIVERSAL_DATA_FOR_REHYDRATION__', '__NEXT_DATA__', 'SIGI_STATE', 'RENDER_DATA', '__MODERN_ROUTER_DATA__', '__INITIAL_DATA__'];
                    for (var si = 0; si < scriptIds.length; si++) {
                        var el = document.getElementById(scriptIds[si]);
                        if (el && el.textContent && el.textContent.length > 20) {
                            try { walkJson(JSON.parse(el.textContent), 0); } catch (_) {}
                        }
                    }
                    var ldNodes = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
                    for (var li = 0; li < ldNodes.length; li++) {
                        try { walkJson(JSON.parse(ldNodes[li].textContent || '{}'), 0); } catch (_) {}
                    }
                    var winGlobals = ['_ROUTER_DATA', '__MODERN_ROUTER_DATA__', '__INIT_PROPS__', '__INITIAL_STATE__', '__INITIAL_DATA__', '__SSR_DATA__', '__PRELOADED_STATE__'];
                    for (var wi = 0; wi < winGlobals.length; wi++) {
                        try {
                            if (window[winGlobals[wi]] && typeof window[winGlobals[wi]] === 'object') {
                                walkJson(window[winGlobals[wi]], 0);
                            }
                        } catch (_) {}
                    }
                    try {
                        if (Array.isArray(window.__aiTypeTiktokPdpPayloads)) {
                            window.__aiTypeTiktokPdpPayloads.forEach(function (pl) { walkJson(pl, 0); });
                        }
                    } catch (_) {}
                    var inlineScripts = Array.from(document.querySelectorAll('script:not([src])'));
                    for (var is = 0; is < inlineScripts.length; is++) {
                        var stxt = inlineScripts[is].textContent || '';
                        if (stxt.length < 400 || stxt.length > 2500000) continue;
                        if (!/(?:desc_detail|product_base|sale_props|specifications|product_info)/i.test(stxt)) continue;
                        var ts = stxt.trim();
                        if (ts.startsWith('{') && ts.endsWith('}')) {
                            try { walkJson(JSON.parse(ts), 0); } catch (_) {}
                        } else {
                            var fi = ts.indexOf('{');
                            var lb = ts.lastIndexOf('}');
                            if (fi > 0 && lb > fi) {
                                try { walkJson(JSON.parse(ts.slice(fi, lb + 1)), 0); } catch (_) {}
                            }
                        }
                    }

                    var allImgs = Array.from(document.querySelectorAll('img'));
                    for (var i = 0; i < allImgs.length; i++) {
                        var im = allImgs[i];
                        if (im.closest && im.closest('[class*="review" i], [class*="comment" i], [class*="recommend" i], [class*="similar" i], [class*="related" i], footer, header')) continue;
                        var rect = im.getBoundingClientRect();
                        if ((im.naturalWidth && im.naturalWidth < 80) || (rect.width > 0 && rect.width < 36)) continue;
                        var src = im.currentSrc || im.src || im.getAttribute('data-src') || '';
                        if (src && /(?:ibyteimg\\.com|oecstatic\\.com|tiktokcdn)/i.test(src)) {
                            pushImg(src);
                        }
                    }

                    if (!price) {
                        var pMatches = bodyText.slice(0, 2500).match(/(?:₫|đ|VND)\\s*[\\d.,]+|[\\d.,]+\\s*(?:₫|đ|VND)/gi) || [];
                        if (pMatches.length > 0) price = parseVndPrice(pMatches[0]);
                        if (pMatches.length > 1 && !originalPrice) {
                            var op2 = parseVndPrice(pMatches[1]);
                            if (op2 > price) originalPrice = op2;
                        }
                    }
                    if (!sales) {
                        var sm = bodyText.slice(0, 3000).match(/(?:Đã bán|sold)[ \\t]*[:：]?[ \\t]*([\\d.,]+(?:[ \\t]*[kKmM])?(?![a-zA-Z]))|([\\d.,]+(?:[ \\t]*[kKmM])?)[ \\t]*(?:đã bán|sold)/i);
                        if (sm) sales = parseSales(sm[1] || sm[2]);
                    }
                    if (!prodName) {
                        var h1 = document.querySelector('h1');
                        if (h1 && h1.innerText) prodName = String(h1.innerText).trim();
                    }
                    if (!shopName) {
                        var shopEls = Array.from(document.querySelectorAll('a[href*="/shop/"], [data-e2e*="shop-name"], [data-e2e*="seller-name"], a[href*="/@"]'));
                        for (var sei = 0; sei < shopEls.length && !shopName; sei++) {
                            var sFirst = String(shopEls[sei].innerText || '').trim().split('\\n')[0].trim();
                            if (sFirst && sFirst.length >= 2 && sFirst.length < 90 && !/visit|ghé thăm|xem shop|xem cửa hàng|view shop|follow|theo dõi|đăng nhập|log in/i.test(sFirst)) {
                                shopName = sFirst;
                            }
                        }
                        if (!shopName && bodyText) {
                            var bLines = bodyText.split('\\n').map(function (l) { return l.trim(); }).filter(Boolean);
                            for (var bli = 1; bli < bLines.length && !shopName; bli++) {
                                if (/^(?:Ghé thăm cửa hàng|Xem cửa hàng|Visit store|Visit shop)$/i.test(bLines[bli])) {
                                    for (var back = 1; back <= 3 && bli - back >= 0; back++) {
                                        var cand = bLines[bli - back];
                                        if (cand.length >= 2 && cand.length < 85 && !/^(?:[\\d.,\\s★%]+|đã bán|sold|đánh giá|reviews?|sản phẩm|products?|tỷ lệ|phản hồi|người theo dõi|followers?)/i.test(cand)) {
                                            shopName = cand;
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    }

                    var findSecContainer = function (el, minLen) {
                        if (el.nextElementSibling && String(el.nextElementSibling.innerText || '').trim().length >= minLen) {
                            return el.nextElementSibling;
                        }
                        var cur = el.parentElement;
                        for (var up = 0; up < 4 && cur; up++) {
                            var len = String(cur.innerText || '').trim().length;
                            if (len >= minLen && len < 20000) return cur;
                            cur = cur.parentElement;
                        }
                        return cur;
                    };

                    var headEls = Array.from(document.querySelectorAll('h2, h3, h4, h5, div, span, p'));
                    for (var hi = 0; hi < headEls.length; hi++) {
                        var hel = headEls[hi];
                        if (hel.children && hel.children.length > 2) continue;
                        var ht = String(hel.innerText || '').trim();
                        if (!ht || ht.length > 70) continue;
                        if (/^(?:chi tiết sản phẩm|thông số kỹ thuật|thông số sản phẩm|thông số|đặc điểm kỹ thuật|chi tiết|product details|specifications|key attributes|details)$/i.test(ht) && attrs.length === 0) {
                            var sec = findSecContainer(hel, 35);
                            if (sec) {
                                var rows = Array.from(sec.querySelectorAll('tr, li, dl > div, div')).filter(function (r) {
                                    return r.children && r.children.length === 2 && String(r.innerText || '').length < 300;
                                });
                                for (var ri = 0; ri < rows.length; ri++) {
                                    pushAttr(rows[ri].children[0].innerText, rows[ri].children[1].innerText);
                                }
                            }
                        } else if (/^(?:giới thiệu về sản phẩm này|giới thiệu sản phẩm|mô tả sản phẩm|thông tin sản phẩm|thông tin chi tiết|mô tả|about this product|product description|description)$/i.test(ht) && !desc) {
                            var secD = findSecContainer(hel, 60);
                            if (secD) {
                                var rawD = String(secD.innerText || '')
                                    .replace(new RegExp('^' + ht.replace(/[.*+?^$()|[\\]\\\\]/g, '\\\\$&') + '\\\\s*', 'i'), '')
                                    .replace(/(?:^|\\n)(?:xem thêm|thu gọn|view more|show less|read more)(?:\\n|$)/gi, '\\n')
                                    .trim();
                                if (rawD.length > 25 && rawD.length < 15000) desc = rawD;
                            }
                        } else if (variations.length === 0 && /^(?:màu sắc|màu|kích cỡ|kích thước|phân loại|phiên bản|dung lượng|loại|kiểu|mẫu|color|colour|size|style|model|option|variant)(?:\\s*[:：].*)?$/i.test(ht)) {
                            var varName = ht.split(/[:：]/)[0].trim();
                            var vSec = findSecContainer(hel, 20);
                            if (vSec && !variations.some(function (x) { return x.name.toLowerCase() === varName.toLowerCase(); })) {
                                var optBtns = Array.from(vSec.querySelectorAll('button, [role="radio"], [role="option"], li, span'))
                                    .map(function (b) { return String(b.innerText || '').trim(); })
                                    .filter(function (t) { return t && t.length <= 60 && t.toLowerCase() !== varName.toLowerCase() && t !== ht && !/mua ngay|thêm vào giỏ|xem thêm/i.test(t); });
                                var uniqOpts = Array.from(new Set(optBtns)).slice(0, 20);
                                if (uniqOpts.length >= 2) {
                                    variations.push({ name: varName, options: uniqOpts });
                                }
                            }
                        }
                    }

                    if (!desc && bodyText) {
                        var startRe = /(?:^|\\n)(?:Giới thiệu về sản phẩm này|About this product|Mô tả sản phẩm|Product description|Thông tin sản phẩm|Chi tiết sản phẩm|Product details|Mô tả|Description)\\s*(?:\\n|$)/i;
                        var smIdx = bodyText.search(startRe);
                        if (smIdx >= 0) {
                            var sub = bodyText.slice(smIdx).replace(startRe, '').trim();
                            var stopRe = /\\n(?:Đánh giá của khách hàng|Đánh giá sản phẩm|Customer reviews|Reviews\\s*\\(|Có thể bạn cũng thích|Sản phẩm tương tự|You may also like|Similar products|More from this shop|Đề xuất cho bạn|Sản phẩm khác của shop)/i;
                            var stIdx = sub.search(stopRe);
                            if (stIdx > 20) sub = sub.slice(0, stIdx);
                            sub = sub.replace(/(?:^|\\n)(?:xem thêm|thu gọn|view more|show less|read more)(?:\\n|$)/gi, '\\n').trim();
                            if (sub.length > 25) desc = sub.slice(0, 8000);
                        }
                    }

                    if (desc && attrs.length === 0) {
                        var dLines = desc.split('\\n');
                        for (var dl = 0; dl < dLines.length && attrs.length < 15; dl++) {
                            var line = dLines[dl].trim();
                            var kv = line.match(/^([^:：\\n]{2,40})[:：]\\s*(.{1,160})$/);
                            if (kv && !/^https?/i.test(kv[1])) {
                                pushAttr(kv[1], kv[2]);
                            }
                        }
                    }

                    var scrollCount = Number(window.__aiTypeTiktokScrollCount || 0);
                    if (!desc && attrs.length === 0 && scrollCount < 2) {
                        window.__aiTypeTiktokScrollCount = scrollCount + 1;
                        try { window.scrollBy(0, 800); } catch (_) {}
                    }

                    var images = imgKeys.map(function (k) { return imgMap[k]; }).slice(0, 30);
                    var hasEnough = images.length >= 2 || price > 0 || attrs.length > 0 || desc.length > 20 || variations.length > 0;
                    return {
                        ready: hasEnough,
                        images: images,
                        price: price,
                        original_price: originalPrice,
                        shop_name: shopName,
                        sales: sales,
                        rating_star: ratingStar,
                        product_name: prodName,
                        attributes: attrs,
                        variations: variations,
                        description: desc,
                        video_url: videoUrl,
                        video_urls: videoUrls
                    };
                } catch (e) {
                    return { ready: false };
                }
            })();
        `;

        this._tiktokAttachPollTimer = setInterval(async () => {
            if (Date.now() - startedAt > 90000 || !this._attachTiktokDialogRef) {
                this._stopTiktokAttachWebToolsCapture();
                this._cdr.markForCheck();
                return;
            }
            try {
                const container = document.getElementById('webview-container-div');
                if (!container) return;
                const webviews = Array.from(container.querySelectorAll('webview')) as any[];
                const targetWv = webviews.find((wv) => {
                    try {
                        const u = (typeof wv.getURL === 'function' ? wv.getURL() : wv.getAttribute('src')) || '';
                        return /tiktok\.com/i.test(u) && (u.includes('/product/') || (itemId && u.includes(itemId)) || u.includes('vt.tiktok.com'));
                    } catch (_) {
                        return false;
                    }
                });
                if (!targetWv || typeof targetWv.executeJavaScript !== 'function') return;

                const data = await targetWv.executeJavaScript(readTiktokScript);
                if (data && data.ready) {
                    if (Array.isArray(data.images) && data.images.length > 0) {
                        this._mergeTiktokAttachImages(data.images);
                    }
                    if (Number(data.price) > 0 && (forceOverwrite || !this.tiktokAttachForm.price)) {
                        this.tiktokAttachForm.price = Math.round(Number(data.price));
                    }
                    if (Number(data.original_price) > 0) {
                        this.tiktokAttachForm.original_price = Math.round(Number(data.original_price));
                    }
                    if (typeof data.shop_name === 'string' && data.shop_name.trim() && (forceOverwrite || !this.tiktokAttachForm.shop_name)) {
                        this.tiktokAttachForm.shop_name = data.shop_name.trim();
                    }
                    if (Number(data.sales) > 0) {
                        this.tiktokAttachForm.sales = Math.round(Number(data.sales));
                    }
                    if (Number(data.rating_star) > 0) {
                        this.tiktokAttachForm.rating_star = Number(data.rating_star);
                    }
                    if (
                        typeof data.product_name === 'string' &&
                        data.product_name.trim() &&
                        (forceOverwrite || data.product_name.trim().length > (this.tiktokAttachForm.product_name || '').length)
                    ) {
                        this.tiktokAttachForm.product_name = data.product_name.trim();
                    }
                    if (Array.isArray(data.attributes) && (forceOverwrite ? data.attributes.length > 0 : data.attributes.length > this.tiktokAttachForm.attributes.length)) {
                        this.tiktokAttachForm.attributes = data.attributes.slice(0, 40);
                    }
                    if (Array.isArray(data.variations) && (forceOverwrite ? data.variations.length > 0 : data.variations.length > this.tiktokAttachForm.variations.length)) {
                        this.tiktokAttachForm.variations = data.variations.slice(0, 10);
                    }
                    if (
                        typeof data.description === 'string' &&
                        data.description.trim() &&
                        (forceOverwrite || data.description.trim().length > (this.tiktokAttachForm.description || '').length)
                    ) {
                        this.tiktokAttachForm.description = data.description.trim();
                    }

                    this._cdr.markForCheck();
                    try {
                        this._cdr.detectChanges();
                    } catch (_) {}

                    if (!firstCapturedAt) firstCapturedAt = Date.now();
                    const hasDetail =
                        this.tiktokAttachForm.attributes.length > 0 ||
                        this.tiktokAttachForm.variations.length > 0 ||
                        (this.tiktokAttachForm.description || '').trim().length > 0;
                    const gotComplete =
                        this.tiktokAttachForm.images.length >= 2 &&
                        (this.tiktokAttachForm.price || 0) > 0 &&
                        hasDetail;
                    const waitedEnough = Date.now() - firstCapturedAt >= 9000;

                    if (gotComplete || waitedEnough) {
                        this.tiktokAttachNeedWebTools = false;
                        this._stopTiktokAttachWebToolsCapture();
                        const parts: string[] = [`${this.tiktokAttachForm.images.length} ảnh`];
                        if (this.tiktokAttachForm.price) parts.push('giá bán');
                        if (this.tiktokAttachForm.attributes.length > 0) parts.push(`${this.tiktokAttachForm.attributes.length} thông số`);
                        if (this.tiktokAttachForm.description) parts.push('mô tả sản phẩm');
                        this._toastr.success(`Đã tự động lấy ${parts.join(', ')} từ TikTok Shop.`);
                        this._cdr.markForCheck();
                        try {
                            this._cdr.detectChanges();
                        } catch (_) {}
                    }
                }
            } catch (_) {}
        }, 1800);
    }

    onTiktokLinkPaste(): void {
        setTimeout(() => {
            this.onTiktokLinkAutoResolve();
        }, 60);
    }

    onTiktokLinkAutoResolve(): void {
        const raw = (this.tiktokAttachForm.rawUrl || '').trim();
        if (raw && !this.tiktokAttachResolving && /https?:\/\/[^\s]*tiktok/i.test(raw) && raw !== this._lastResolvedTiktokUrl) {
            this.resolveTiktokAttachLink();
        }
    }

    async resolveTiktokAttachLink(silent = false, forceOverwrite = false): Promise<boolean> {
        const raw = String(this.tiktokAttachForm.rawUrl || '').trim();
        if (!raw) {
            if (!silent) {
                this.tiktokAttachError = 'Vui lòng dán link Affiliate TikTok (ví dụ: https://vt.tiktok.com/...).';
                this._cdr.markForCheck();
            }
            return false;
        }

        if (forceOverwrite) {
            this._autoOpenedWebToolsForUrl = '';
        }

        this.tiktokAttachResolving = true;
        this.tiktokAttachError = '';
        this._cdr.markForCheck();

        try {
            const electron = (window as any).electron;
            if (electron?.resolveTiktokAffiliateLink || electron?.invoke) {
                const res = electron.resolveTiktokAffiliateLink
                    ? await electron.resolveTiktokAffiliateLink({ url: raw })
                    : await electron.invoke('resolve-tiktok-affiliate-link', { url: raw });

                if (!res?.success || !res.data) {
                    this.tiktokAttachError = res?.error || 'Không thể phân tích link TikTok Affiliate.';
                    return false;
                }

                const d = res.data;
                this._lastResolvedTiktokUrl = d.short_link || raw;
                this.tiktokAttachForm.rawUrl = d.short_link || raw;
                this.tiktokAttachForm.short_link = d.short_link || this.tiktokAttachForm.short_link || raw;
                this.tiktokAttachForm.offer_link = d.offer_link || d.short_link || this.tiktokAttachForm.offer_link || raw;
                this.tiktokAttachForm.product_link = d.product_link || d.short_link || this.tiktokAttachForm.product_link || raw;
                this.tiktokAttachForm.source_url = d.source_url || this.tiktokAttachForm.source_url || '';
                this.tiktokAttachForm.item_id = d.item_id || this.tiktokAttachForm.item_id;
                this.tiktokAttachForm.shop_id = d.shop_id || this.tiktokAttachForm.shop_id;
                this.tiktokAttachForm.creator_id = d.creator_id || this.tiktokAttachForm.creator_id;
                this.tiktokAttachForm.share_region = d.share_region || 'VN';
                if (d.product_name && (forceOverwrite || !this.tiktokAttachForm.product_name)) {
                    this.tiktokAttachForm.product_name = d.product_name;
                }
                if (d.image_url) {
                    if (forceOverwrite || !this.tiktokAttachForm.image_url) {
                        this.tiktokAttachForm.image_url = d.image_url;
                    }
                    this._mergeTiktokAttachImages([d.image_url]);
                }
                if (d.shop_name && (forceOverwrite || !this.tiktokAttachForm.shop_name)) {
                    this.tiktokAttachForm.shop_name = d.shop_name;
                }
                if (d.price > 0 && (forceOverwrite || !this.tiktokAttachForm.price)) {
                    this.tiktokAttachForm.price = d.price;
                }
                if (d.description && (forceOverwrite || !this.tiktokAttachForm.description)) {
                    this.tiktokAttachForm.description = d.description;
                }
                this._cdr.markForCheck();

                // Nạp thêm toàn bộ ảnh gallery, giá bán, tên shop, lượt bán, thông số và mô tả từ phiên TikTok đã đăng nhập (nếu không gặp Security Check)
                if (electron.fetchTiktokProductDetails || electron.invoke) {
                    try {
                        const detailPayload = {
                            itemId: this.tiktokAttachForm.item_id,
                            offerId: this.tiktokAttachEditingId || (this.tiktokAttachForm.item_id ? `tiktok_${this.tiktokAttachForm.item_id}` : ''),
                            productName: this.tiktokAttachForm.product_name,
                            productLink: this.tiktokAttachForm.product_link,
                            offerLink: this.tiktokAttachForm.short_link,
                            coverImageUrl: this.tiktokAttachForm.image_url,
                            existingImages: this.tiktokAttachForm.images,
                        };
                        const detailRes = electron.fetchTiktokProductDetails
                            ? await electron.fetchTiktokProductDetails(detailPayload)
                            : await electron.invoke('fetch-tiktok-product-details', detailPayload);
                        if (detailRes?.success) {
                            if (Array.isArray(detailRes.images) && detailRes.images.length > 0) {
                                this._mergeTiktokAttachImages(detailRes.images);
                            }
                            if (detailRes.product_name && (forceOverwrite || detailRes.product_name.length > (this.tiktokAttachForm.product_name || '').length)) {
                                this.tiktokAttachForm.product_name = detailRes.product_name;
                            }
                            if (detailRes.price > 0 && (forceOverwrite || !this.tiktokAttachForm.price)) {
                                this.tiktokAttachForm.price = detailRes.price;
                            }
                            if (detailRes.original_price > 0) {
                                this.tiktokAttachForm.original_price = detailRes.original_price;
                            }
                            if (detailRes.shop_name && (forceOverwrite || !this.tiktokAttachForm.shop_name)) {
                                this.tiktokAttachForm.shop_name = detailRes.shop_name;
                            }
                            if (detailRes.sales > 0) {
                                this.tiktokAttachForm.sales = detailRes.sales;
                            }
                            if (detailRes.rating_star > 0) {
                                this.tiktokAttachForm.rating_star = detailRes.rating_star;
                            }
                            if (Array.isArray(detailRes.attributes) && detailRes.attributes.length > 0) {
                                this.tiktokAttachForm.attributes = detailRes.attributes;
                            }
                            if (Array.isArray(detailRes.variations) && detailRes.variations.length > 0) {
                                this.tiktokAttachForm.variations = detailRes.variations;
                            }
                            if (detailRes.description && (forceOverwrite || detailRes.description.length > this.tiktokAttachForm.description.length)) {
                                this.tiktokAttachForm.description = detailRes.description;
                            }
                            const stillMissingDetails =
                                !!detailRes.blocked ||
                                (this.tiktokAttachForm.images.length <= 1 &&
                                    !this.tiktokAttachForm.price &&
                                    !this.tiktokAttachForm.description);
                            this.tiktokAttachNeedWebTools = stillMissingDetails;

                            // Tự động mở trang TikTok Shop trên Web Tools ngay khi cần xác minh hoặc thiếu dữ liệu (chỉ tự mở 1 lần cho mỗi link)
                            const urlKey = this.tiktokAttachForm.item_id || this.tiktokAttachForm.short_link || raw;
                            if (
                                stillMissingDetails &&
                                !silent &&
                                this._attachTiktokDialogRef &&
                                this._autoOpenedWebToolsForUrl !== urlKey
                            ) {
                                this._autoOpenedWebToolsForUrl = urlKey;
                                this.captureTiktokAttachFromWebTools(true, forceOverwrite);
                                return true;
                            }
                        }
                    } catch (_) {}
                }

                if (!silent) {
                    const imgCount = this.tiktokAttachForm.images.length;
                    this._toastr.success(
                        imgCount > 1
                            ? `Đã lấy đủ ${imgCount} ảnh${this.tiktokAttachForm.price ? ', giá bán' : ''} và thông tin sản phẩm từ TikTok Shop.`
                            : 'Đã lấy thông tin cơ bản từ link TikTok Affiliate.',
                    );
                }
                return true;
            }

            // Fallback môi trường web (không có Electron IPC)
            const m = raw.match(/https?:\/\/[^\s<>"']+/i);
            if (!m) {
                this.tiktokAttachError = 'Đường dẫn TikTok không hợp lệ.';
                return false;
            }
            const cleanUrl = m[0].replace(/[),.;!?]+$/, '');
            this._lastResolvedTiktokUrl = cleanUrl;
            this.tiktokAttachForm.rawUrl = cleanUrl;
            this.tiktokAttachForm.short_link = cleanUrl;
            this.tiktokAttachForm.offer_link = cleanUrl;
            this.tiktokAttachForm.product_link = cleanUrl;
            const idMatch = cleanUrl.match(/\/(?:view\/)?product\/(\d{6,})/i);
            if (idMatch?.[1]) {
                this.tiktokAttachForm.item_id = idMatch[1];
            }
            return true;
        } catch (err: any) {
            this.tiktokAttachError = err?.message || 'Lỗi khi lấy thông tin từ link TikTok.';
            return false;
        } finally {
            this.tiktokAttachResolving = false;
            this._cdr.markForCheck();
        }
    }

    async saveAttachedTiktokOffer(): Promise<void> {
        if (!this._ensureAffiliateAccess(true) || this.tiktokAttachSaving) return;
        const raw = String(this.tiktokAttachForm.rawUrl || '').trim();
        if (!raw) {
            this.tiktokAttachError = 'Vui lòng dán link Affiliate TikTok trước khi lưu.';
            this._cdr.markForCheck();
            return;
        }

        // Nếu người dùng vừa dán link mà chưa bấm Lấy thông tin -> tự động lấy thông tin trước khi lưu
        if (raw !== this._lastResolvedTiktokUrl || (!this.tiktokAttachForm.product_name && !this.tiktokAttachForm.image_url)) {
            const ok = await this.resolveTiktokAttachLink(true);
            if (!ok && !this.tiktokAttachForm.short_link) {
                return;
            }
        }

        const urlMatch = raw.match(/https?:\/\/[^\s<>"']+/i);
        const cleanLink = (this.tiktokAttachForm.short_link || (urlMatch ? urlMatch[0] : raw)).trim();
        if (!/^https?:\/\//i.test(cleanLink)) {
            this.tiktokAttachError = 'Link Affiliate TikTok không hợp lệ (cần bắt đầu bằng https://).';
            this._cdr.markForCheck();
            return;
        }

        const price = Math.max(0, Number(this.tiktokAttachForm.price) || 0);
        const commissionRate = Math.max(0, Number(this.tiktokAttachForm.commission_rate) || 0);
        const commissionAmount = price > 0 && commissionRate > 0 ? Math.round((price * commissionRate) / 100) : 0;
        const imageUrl = String(this.tiktokAttachForm.image_url || '').trim();
        const mergedImages = Array.isArray(this.tiktokAttachForm.images)
            ? [...this.tiktokAttachForm.images]
            : [];
        if (imageUrl && !mergedImages.includes(imageUrl)) {
            mergedImages.unshift(imageUrl);
        }
        const productName =
            String(this.tiktokAttachForm.product_name || '').trim() ||
            (this.tiktokAttachForm.item_id
                ? `Sản phẩm TikTok Shop #${this.tiktokAttachForm.item_id}`
                : 'Sản phẩm TikTok Shop');

        const offerPayload: any = {
            id: this.tiktokAttachEditingId || (this.tiktokAttachForm.item_id ? `tiktok_${this.tiktokAttachForm.item_id}` : undefined),
            item_id: this.tiktokAttachForm.item_id || '',
            shop_id: this.tiktokAttachForm.shop_id || '',
            creator_id: this.tiktokAttachForm.creator_id || '',
            share_region: this.tiktokAttachForm.share_region || 'VN',
            product_name: productName,
            shop_name: String(this.tiktokAttachForm.shop_name || '').trim(),
            price,
            original_price: this.tiktokAttachForm.original_price || 0,
            sales: this.tiktokAttachForm.sales || 0,
            rating_star: this.tiktokAttachForm.rating_star || 0,
            commission_rate: commissionRate,
            commission_amount: commissionAmount,
            image_url: imageUrl || mergedImages[0] || '',
            images: mergedImages,
            attributes: Array.isArray(this.tiktokAttachForm.attributes) ? this.tiktokAttachForm.attributes : [],
            variations: Array.isArray(this.tiktokAttachForm.variations) ? this.tiktokAttachForm.variations : [],
            description: String(this.tiktokAttachForm.description || '').trim(),
            product_link: this.tiktokAttachForm.product_link || cleanLink,
            offer_link: cleanLink,
            short_link: cleanLink,
            offer_type: 'tiktok_affiliate',
            source_url: this.tiktokAttachForm.source_url || cleanLink,
            updatedAt: new Date().toISOString(),
        };

        this.tiktokAttachSaving = true;
        this._cdr.markForCheck();

        try {
            const username = this._getActiveUsername();
            if (this._tiktokAttachRemovedImages.length > 0) {
                for (const ru of this._tiktokAttachRemovedImages) {
                    this._shopeeOffersService.markOfferImageRemoved(offerPayload, ru, username);
                }
            }
            const electron = (window as any).electron;
            if (electron?.saveLocalTiktokOffer || electron?.invoke) {
                const res = electron.saveLocalTiktokOffer
                    ? await electron.saveLocalTiktokOffer({ username, offer: offerPayload })
                    : await electron.invoke('save-local-tiktok-offer', { username, offer: offerPayload });
                if (!res?.success) {
                    this.tiktokAttachError = res?.error || 'Không thể lưu sản phẩm TikTok.';
                    return;
                }
            } else {
                const list = this._readFallbackTiktokOffers();
                const finalId = offerPayload.id || `tiktok_${Date.now()}`;
                const savedObj = { ...offerPayload, id: finalId, _id: finalId };
                const idx = list.findIndex((x) => (x._id || x.id) === finalId);
                if (idx >= 0) list[idx] = savedObj;
                else list.unshift(savedObj);
                this._writeFallbackTiktokOffers(list);
            }

            this._toastr.success(
                this.tiktokAttachEditingId
                    ? 'Đã cập nhật sản phẩm TikTok Shop Affiliate.'
                    : 'Đã gắn link và lưu sản phẩm vào kho TikTok Shop Affiliate!',
            );
            this.closeAttachTiktokLinkDialog();
            await this.loadTiktokOffers();
        } catch (err: any) {
            this.tiktokAttachError = err?.message || 'Lỗi khi lưu sản phẩm TikTok.';
        } finally {
            this.tiktokAttachSaving = false;
            this._cdr.markForCheck();
        }
    }

    copyTiktokOfferLink(item: ShopeeOfferItem): void {
        const link = item?.short_link || item?.offer_link || item?.product_link || '';
        if (!link) return;
        this._clipboard.copy(link);
        this._toastr.success(`Đã sao chép link Affiliate TikTok: ${link}`);
    }

    async deleteTiktokOffer(item: ShopeeOfferItem): Promise<void> {
        if (!this._ensureAffiliateAccess(true)) return;
        const id = item?._id || item?.id || '';
        if (!id) return;

        try {
            const username = this._getActiveUsername();
            const electron = (window as any).electron;
            if (electron?.deleteLocalTiktokOffer || electron?.invoke) {
                const res = electron.deleteLocalTiktokOffer
                    ? await electron.deleteLocalTiktokOffer({ username, id })
                    : await electron.invoke('delete-local-tiktok-offer', { username, id });
                if (!res?.success) {
                    this._toastr.error(res?.error || 'Không thể xóa sản phẩm TikTok.');
                    return;
                }
            } else {
                const list = this._readFallbackTiktokOffers().filter((x) => (x._id || x.id) !== id);
                this._writeFallbackTiktokOffers(list);
            }

            await this._affiliateLivestreamService.deleteDraft(item);
            this._toastr.success(`Đã xóa "${item.product_name || 'sản phẩm'}" khỏi kho TikTok.`);
            await this.loadTiktokOffers();
        } catch (err: any) {
            this._toastr.error(`Lỗi xóa sản phẩm TikTok: ${err?.message || 'Không xác định'}`);
        }
    }

    async deleteShopeeOffer(item: ShopeeOfferItem): Promise<void> {
        if (!this._ensureAffiliateAccess(true)) return;
        const key = this.trackByOfferId(0, item);
        if (!key || this.deletingShopeeOfferId === key) return;

        this.deletingShopeeOfferId = key;
        this._cdr.markForCheck();

        try {
            const username = this._getActiveUsername();
            const isDemoOnly = String(item?._id || item?.id || '').startsWith('demo_');

            if (!isDemoOnly) {
                const res = await this._shopeeOffersService.deleteOffer(item, username);
                if (!res?.success) {
                    this._toastr.error(res?.error || 'Không thể xóa sản phẩm Shopee.');
                    return;
                }
            }

            await this._affiliateLivestreamService.deleteDraft(item);

            const targetId = String(item?._id || item?.id || '').trim();
            const targetItemId = String(item?.item_id || '').trim();
            const prevLen = this.shopeeOffers.length;
            this.shopeeOffers = this.shopeeOffers.filter((x) => {
                const xId = String(x?._id || x?.id || '').trim();
                const xItemId = String(x?.item_id || '').trim();
                if (targetId && xId === targetId) return false;
                if (targetItemId && xItemId === targetItemId) return false;
                return true;
            });
            const removedCount = Math.max(1, prevLen - this.shopeeOffers.length);
            this.offerTotalDocs = Math.max(this.shopeeOffers.length, this.offerTotalDocs - removedCount);
            setTimeout(() => {
                this.offerViewport?.checkViewportSize();
            }, 0);

            this._toastr.success(`Đã xóa "${item.product_name || 'sản phẩm'}" khỏi kho Shopee.`);

            if (this.shopeeOffers.length === 0 && this.offerTotalDocs > 0) {
                await this.loadShopeeOffers(true);
            }
        } catch (err: any) {
            this._toastr.error(`Lỗi xóa sản phẩm Shopee: ${err?.message || 'Không xác định'}`);
        } finally {
            this.deletingShopeeOfferId = null;
            this._cdr.markForCheck();
        }
    }

    async reloadAllShopeeOffers(): Promise<void> {
        if (!this._ensureAffiliateAccess(true)) return;
        if (this.reloadingAllShopeeOffers) return;

        this.reloadingAllShopeeOffers = true;
        const username = this._getActiveUsername();
        this._cdr.markForCheck();

        let successCount = 0;
        let failCount = 0;

        try {
            // Đọc toàn bộ danh sách sản phẩm (bao phủ toàn bộ > 2188 SP từ SQLite / Server)
            let allItems: ShopeeOfferItem[] = [];
            const shopeeCat = this.getOfferCategoryFilter();
            let pageNum = 0;
            const pageSize = 200;

            this._toastr.info('Đang nạp danh sách sản phẩm cần làm mới...');
            while (this.reloadingAllShopeeOffers) {
                const res = await this._shopeeOffersService.listOffers({
                    username,
                    keyword: this.offerKeyword,
                    categoryId: shopeeCat.categoryId,
                    categoryName: shopeeCat.categoryName,
                    uncategorized: shopeeCat.uncategorized,
                    sortBy: this.offerSortBy,
                    pageNumber: pageNum,
                    size: pageSize,
                });
                const docs = res.docs || [];
                if (docs.length === 0) break;
                allItems = allItems.concat(docs);
                if (allItems.length >= res.totalDocs || docs.length < pageSize) break;
                pageNum++;
            }

            if (allItems.length === 0) {
                allItems = [...this.shopeeOffers];
            }

            const total = allItems.length;
            if (total === 0) {
                this._toastr.info('Không có sản phẩm nào để làm mới.');
                return;
            }

            this.reloadAllProgress = { current: 0, total };
            this._cdr.markForCheck();

            // Chạy tuần tự kèm batch song song 2-3 sản phẩm để tối ưu tốc độ mà không nghẽn mạng
            const concurrency = 2;
            for (let i = 0; i < total; i += concurrency) {
                if (!this.reloadingAllShopeeOffers) break;
                const chunk = allItems.slice(i, i + concurrency);
                await Promise.all(
                    chunk.map(async (item) => {
                        try {
                            const ok = await this.reloadShopeeOfferData(item, { silent: true });
                            if (ok) successCount++;
                            else failCount++;
                        } catch (_) {
                            failCount++;
                        }
                    })
                );
                this.reloadAllProgress = { current: Math.min(total, i + chunk.length), total };
                this._cdr.markForCheck();
                await new Promise((r) => setTimeout(r, 60));
            }

            if (successCount > 0) {
                this._toastr.success(`Đã cập nhật thành công ${successCount}/${total} sản phẩm Shopee (giá, ảnh, video, thông số).`);
                await this.loadShopeeOffers(true);
            } else if (failCount > 0) {
                this._toastr.warning(`Đã hoàn tất quét ${total} sản phẩm Shopee.`);
            }
        } finally {
            this.reloadingAllShopeeOffers = false;
            this.reloadAllProgress = { current: 0, total: 0 };
            this._cdr.markForCheck();
        }
    }

    stopReloadAllShopeeOffers(): void {
        this.reloadingAllShopeeOffers = false;
        this._toastr.info('Đã dừng tiến trình làm mới dữ liệu sản phẩm.');
        this._cdr.markForCheck();
    }

    async reloadShopeeOfferData(item: ShopeeOfferItem, options?: { silent?: boolean }): Promise<boolean> {
        if (!this._ensureAffiliateAccess(true)) return;
        const key = this.trackByOfferId(0, item);
        if (!key || this.reloadingShopeeOfferId === key) return;

        const targetUrl =
            (item.shop_id && item.item_id ? `https://shopee.vn/product/${item.shop_id}/${item.item_id}` : '') ||
            item.product_link ||
            item.short_link ||
            item.offer_link ||
            '';
        if (!targetUrl) {
            if (!options?.silent) {
                this.openAttachShopeeLinkDialog(item);
            }
            return false;
        }

        const electron = (window as any).electron;
        if (!electron?.invoke) {
            if (!options?.silent) {
                this.openAttachShopeeLinkDialog(item);
            }
            return false;
        }

        this.reloadingShopeeOfferId = key;
        this._cdr.markForCheck();

        try {
            let shopId = String(item.shop_id || '').trim();
            let itemId = String(item.item_id || '').trim();
            let productLink = String(item.product_link || '').trim();
            let shortLink = this._shopeeOffersService.isRealAffiliateLink(item.short_link) ? String(item.short_link) : '';
            let offerLink = this._shopeeOffersService.isRealAffiliateLink(item.offer_link) ? String(item.offer_link) : shortLink;

            if (!shopId || !itemId) {
                try {
                    const resolved = electron.resolveShopeeAffiliateLink
                        ? await electron.resolveShopeeAffiliateLink({ url: shortLink || offerLink || targetUrl })
                        : await electron.invoke('resolve-shopee-affiliate-link', { url: shortLink || offerLink || targetUrl });
                    if (resolved?.success && resolved.data) {
                        shopId = resolved.data.shop_id || shopId;
                        itemId = resolved.data.item_id || itemId;
                        productLink = resolved.data.product_link || productLink;
                        if (resolved.data.short_link) shortLink = resolved.data.short_link;
                        if (resolved.data.offer_link) offerLink = resolved.data.offer_link;
                    }
                } catch (_) {}
            }

            if (shopId && itemId) {
                productLink = `https://shopee.vn/product/${shopId}/${itemId}`;
            }

            const existingImages = Array.isArray(item.images) ? [...item.images] : [];
            if (item.image_url && !existingImages.includes(item.image_url)) {
                existingImages.unshift(item.image_url);
            }

            // 1. Nếu tab sản phẩm Shopee này đang mở sẵn trên Web Tools -> đọc trực tiếp dữ liệu live (giá hiển thị mới nhất, ảnh, chi tiết) ngay lập tức
            let detailRes: any = await this._tryReadOpenShopeeWebToolsTab(shopId, itemId);
            let gotFreshRich = !!(detailRes?.success && Number(detailRes.price) > 0);

            // 2. Nếu chưa mở sẵn hoặc chưa đọc được giá -> gọi IPC lấy dữ liệu tươi mới từ Shopee (forceFresh: true, không dùng ảnh cũ để giả thành công)
            if (!gotFreshRich) {
                detailRes = await electron.invoke('fetch-shopee-product-images', {
                    shopId,
                    itemId,
                    offerId: item._id || item.id || (shopId && itemId ? `offer_${shopId}_${itemId}` : ''),
                    productName: item.product_name || '',
                    productLink: productLink || targetUrl,
                    offerLink: shortLink || offerLink,
                    coverImageUrl: '',
                    existingImages: [],
                    forceFresh: true,
                });

                gotFreshRich = !!(
                    detailRes?.success &&
                    !detailRes.blocked &&
                    (Number(detailRes.price) > 0 ||
                        (detailRes.freshFetched === true &&
                            (Number(detailRes.fetchedImageCount) > 0 ||
                                (Array.isArray(detailRes.attributes) && detailRes.attributes.length > 0) ||
                                (typeof detailRes.description === 'string' && detailRes.description.trim().length > 20))))
                );
            }

            if (!gotFreshRich) {
                if (!options?.silent) {
                    this._toastr.info(
                        'Shopee cần tải qua phiên Web Tools — đang mở trang sản phẩm để tự động cập nhật giá và dữ liệu mới nhất.',
                        'Tải lại dữ liệu Shopee',
                        { timeOut: 5000 },
                    );
                    this.openAttachShopeeLinkDialog(item);
                    setTimeout(() => {
                        this.captureShopeeAttachFromWebTools(true, true, true);
                    }, 150);
                }
                return false;
            }

            const username = this._getActiveUsername();
            const freshImages: string[] = Array.isArray(detailRes?.images) ? detailRes.images.filter(Boolean) : [];
            const rawMergedImages = freshImages.length > 0 ? [...freshImages, ...existingImages] : existingImages;
            const seenImgKeys = new Set<string>();
            const dedupedImages: string[] = [];
            for (const u of rawMergedImages) {
                const k = this._shopeeOffersService.getImageDedupeKey(u);
                if (!k || seenImgKeys.has(k)) continue;
                seenImgKeys.add(k);
                dedupedImages.push(u);
            }
            const mergedImages = this._shopeeOffersService
                .filterRemovedOfferImages(item, dedupedImages, username)
                .slice(0, 30);
            const nextPrice = Number(detailRes.price) > 0 ? Math.round(Number(detailRes.price)) : (item.price || 0);
            const nextCommRate = Number(item.commission_rate) || 0;
            const nextCommAmt =
                nextPrice > 0 && nextCommRate > 0
                    ? Math.round((nextPrice * nextCommRate) / 100)
                    : (item.commission_amount || 0);
            const nowIso = new Date().toISOString();

            const updatedOffer: ShopeeOfferItem = {
                ...item,
                _id: item._id || item.id || (shopId && itemId ? `offer_${shopId}_${itemId}` : undefined),
                id: item.id || item._id || (shopId && itemId ? `offer_${shopId}_${itemId}` : undefined),
                shop_id: shopId || item.shop_id || '',
                item_id: itemId || item.item_id || '',
                product_name:
                    typeof detailRes.product_name === 'string' && detailRes.product_name.trim().length > 3
                        ? detailRes.product_name.trim()
                        : item.product_name,
                shop_name:
                    typeof detailRes.shop_name === 'string' && detailRes.shop_name.trim()
                        ? detailRes.shop_name.trim()
                        : (item.shop_name || ''),
                price: nextPrice,
                price_min: nextPrice || item.price_min || 0,
                price_max: nextPrice || item.price_max || 0,
                original_price: Number(detailRes.original_price) > 0 ? Math.round(Number(detailRes.original_price)) : (item.original_price || 0),
                commission_rate: nextCommRate,
                commission_amount: nextCommAmt,
                sales: Number(detailRes.sales) > 0 ? Math.round(Number(detailRes.sales)) : (item.sales || 0),
                rating_star: Number(detailRes.rating_star) > 0 ? Number(detailRes.rating_star) : (item.rating_star || 0),
                image_url: mergedImages[0] || item.image_url || '',
                images: mergedImages,
                attributes:
                    Array.isArray(detailRes.attributes) && detailRes.attributes.length > 0
                        ? detailRes.attributes
                        : (item.attributes || []),
                variations:
                    Array.isArray(detailRes.variations) && detailRes.variations.length > 0
                        ? detailRes.variations
                        : (item.variations || []),
                description:
                    typeof detailRes.description === 'string' && detailRes.description.trim().length > 0
                        ? detailRes.description.trim()
                        : (item.description || ''),
                video_url: detailRes.video_url || item.video_url || '',
                video_urls: (Array.isArray(detailRes.video_urls) && detailRes.video_urls.length > 0)
                    ? detailRes.video_urls
                    : (item.video_urls || (detailRes.video_url ? [detailRes.video_url] : [])),
                product_link: productLink || item.product_link || targetUrl,
                short_link: shortLink || item.short_link || '',
                offer_link: offerLink || item.offer_link || '',
                syncedAt: nowIso,
                updatedAt: nowIso,
            };

            await this._shopeeOffersService.syncSingleOfferDetails(updatedOffer, username, {
                replaceImages: this._shopeeOffersService.hasRemovedOfferImages(item, username),
            });

            const idx = this.shopeeOffers.findIndex((x) => this.trackByOfferId(0, x) === key);
            if (idx >= 0) {
                const nextList = [...this.shopeeOffers];
                nextList[idx] = updatedOffer;
                this.shopeeOffers = nextList;
            }

            const parts: string[] = [`${mergedImages.length} ảnh`];
            if (updatedOffer.price > 0) parts.push(`giá ${this.formatVnd(updatedOffer.price)}`);
            if ((updatedOffer.attributes?.length || 0) > 0) parts.push(`${updatedOffer.attributes!.length} thông số`);
            if (updatedOffer.description) parts.push('mô tả');
            if (!options?.silent) {
                this._toastr.success(`Đã cập nhật dữ liệu mới nhất (${parts.join(', ')}).`);
            }
            return true;
        } catch (err: any) {
            if (!options?.silent) {
                this._toastr.error(`Lỗi tải lại dữ liệu Shopee: ${err?.message || 'Không xác định'}`);
            }
            return false;
        } finally {
            this.reloadingShopeeOfferId = null;
            this._cdr.markForCheck();
        }
    }

    async reloadTiktokOfferData(item: ShopeeOfferItem): Promise<void> {
        if (!this._ensureAffiliateAccess(true)) return;
        const key = this.trackByOfferId(0, item);
        if (!key || this.reloadingTiktokOfferId === key) return;

        const targetUrl = item.short_link || item.offer_link || item.product_link || '';
        if (!targetUrl) {
            this.openAttachTiktokLinkDialog(item);
            return;
        }

        const electron = (window as any).electron;
        if (!electron?.invoke && !electron?.fetchTiktokProductDetails) {
            this.openAttachTiktokLinkDialog(item);
            return;
        }

        this.reloadingTiktokOfferId = key;
        this._cdr.markForCheck();

        try {
            let resolvedData: any = {};
            try {
                const res = electron.resolveTiktokAffiliateLink
                    ? await electron.resolveTiktokAffiliateLink({ url: targetUrl })
                    : await electron.invoke('resolve-tiktok-affiliate-link', { url: targetUrl });
                if (res?.success && res.data) {
                    resolvedData = res.data;
                }
            } catch (_) {}

            const existingImages = Array.isArray(item.images) ? [...item.images] : [];
            if (item.image_url && !existingImages.includes(item.image_url)) {
                existingImages.unshift(item.image_url);
            }

            const detailPayload = {
                itemId: resolvedData.item_id || item.item_id || '',
                offerId: item._id || item.id || (item.item_id ? `tiktok_${item.item_id}` : ''),
                productName: resolvedData.product_name || item.product_name || '',
                productLink: resolvedData.product_link || item.product_link || targetUrl,
                offerLink: resolvedData.short_link || item.short_link || targetUrl,
                coverImageUrl: resolvedData.image_url || item.image_url || existingImages[0] || '',
                existingImages,
            };
            const detailRes = electron.fetchTiktokProductDetails
                ? await electron.fetchTiktokProductDetails(detailPayload)
                : await electron.invoke('fetch-tiktok-product-details', detailPayload);

            const freshImages: string[] = Array.isArray(detailRes?.images) ? detailRes.images.filter(Boolean) : [];
            const gotFreshRich =
                detailRes?.success &&
                !detailRes.blocked &&
                (freshImages.length > existingImages.length ||
                    freshImages.length >= 2 ||
                    Number(detailRes.price) > 0 ||
                    (Array.isArray(detailRes.attributes) && detailRes.attributes.length > 0) ||
                    (typeof detailRes.description === 'string' && detailRes.description.trim().length > 20));

            if (!gotFreshRich) {
                this._toastr.info(
                    'TikTok Shop cần phiên Web Tools — đang mở trang sản phẩm để cập nhật dữ liệu mới nhất.',
                    'Tải lại dữ liệu TikTok Shop',
                    { timeOut: 5000 },
                );
                this.openAttachTiktokLinkDialog(item);
                setTimeout(() => {
                    this.captureTiktokAttachFromWebTools(true, true);
                }, 150);
                return;
            }

            const mergedImages = freshImages.length > 0 ? freshImages : existingImages;
            const nextPrice = Number(detailRes.price) > 0
                ? Math.round(Number(detailRes.price))
                : Number(resolvedData.price) > 0
                  ? Math.round(Number(resolvedData.price))
                  : (item.price || 0);
            const nextCommRate = Number(item.commission_rate) || 0;
            const nextCommAmt =
                nextPrice > 0 && nextCommRate > 0
                    ? Math.round((nextPrice * nextCommRate) / 100)
                    : (item.commission_amount || 0);

            const offerPayload: any = {
                ...item,
                id: item._id || item.id || (item.item_id ? `tiktok_${item.item_id}` : undefined),
                item_id: resolvedData.item_id || item.item_id || '',
                shop_id: resolvedData.shop_id || item.shop_id || '',
                creator_id: resolvedData.creator_id || (item as any).creator_id || '',
                share_region: resolvedData.share_region || (item as any).share_region || 'VN',
                product_name:
                    (typeof detailRes.product_name === 'string' && detailRes.product_name.trim()) ||
                    (typeof resolvedData.product_name === 'string' && resolvedData.product_name.trim()) ||
                    item.product_name,
                shop_name:
                    (typeof detailRes.shop_name === 'string' && detailRes.shop_name.trim()) ||
                    (typeof resolvedData.shop_name === 'string' && resolvedData.shop_name.trim()) ||
                    (item.shop_name || ''),
                price: nextPrice,
                original_price: Number(detailRes.original_price) > 0 ? Math.round(Number(detailRes.original_price)) : (item.original_price || 0),
                commission_rate: nextCommRate,
                commission_amount: nextCommAmt,
                sales: Number(detailRes.sales) > 0 ? Math.round(Number(detailRes.sales)) : (item.sales || 0),
                rating_star: Number(detailRes.rating_star) > 0 ? Number(detailRes.rating_star) : (item.rating_star || 0),
                image_url: mergedImages[0] || resolvedData.image_url || item.image_url || '',
                images: mergedImages,
                attributes:
                    Array.isArray(detailRes.attributes) && detailRes.attributes.length > 0
                        ? detailRes.attributes
                        : (item.attributes || []),
                variations:
                    Array.isArray(detailRes.variations) && detailRes.variations.length > 0
                        ? detailRes.variations
                        : (item.variations || []),
                description:
                    (typeof detailRes.description === 'string' && detailRes.description.trim()) ||
                    (typeof resolvedData.description === 'string' && resolvedData.description.trim()) ||
                    (item.description || ''),
                product_link: resolvedData.product_link || item.product_link || targetUrl,
                offer_link: item.offer_link || resolvedData.offer_link || targetUrl,
                short_link: item.short_link || resolvedData.short_link || targetUrl,
                source_url: resolvedData.source_url || item.source_url || '',
            };

            const username = this._getActiveUsername();
            if (electron.saveLocalTiktokOffer) {
                await electron.saveLocalTiktokOffer({ username, offer: offerPayload });
            } else if (electron.invoke) {
                await electron.invoke('save-local-tiktok-offer', { username, offer: offerPayload });
            }

            const parts: string[] = [`${mergedImages.length} ảnh`];
            if (nextPrice > 0) parts.push(`giá ${this.formatVnd(nextPrice)}`);
            if ((offerPayload.attributes?.length || 0) > 0) parts.push(`${offerPayload.attributes.length} thông số`);
            if (offerPayload.description) parts.push('mô tả');
            this._toastr.success(`Đã cập nhật dữ liệu mới nhất (${parts.join(', ')}).`);
            await this.loadTiktokOffers();
        } catch (err: any) {
            this._toastr.error(`Lỗi tải lại dữ liệu TikTok: ${err?.message || 'Không xác định'}`);
        } finally {
            this.reloadingTiktokOfferId = null;
            this._cdr.markForCheck();
        }
    }

    // =========================================================================
    // SHOPEE AFFILIATE — GẮN LINK THỦ CÔNG & TỰ ĐỘNG LẤY THÔNG TIN SẢN PHẨM
    // =========================================================================

    private _createEmptyShopeeAttachForm() {
        return {
            rawUrl: '',
            short_link: '',
            offer_link: '',
            product_link: '',
            source_url: '',
            item_id: '',
            shop_id: '',
            product_name: '',
            shop_name: '',
            price: null as number | null,
            original_price: 0,
            sales: 0,
            rating_star: 0,
            commission_rate: null as number | null,
            image_url: '',
            images: [] as string[],
            attributes: [] as Array<{ name: string; value: string }>,
            variations: [] as Array<{ name: string; options: string[] }>,
            description: '',
        };
    }

    openAttachShopeeLinkDialog(existingItem?: ShopeeOfferItem): void {
        if (!this._ensureAffiliateAccess(true)) return;
        this.shopeeAttachError = '';
        this.shopeeAttachResolving = false;
        this.shopeeAttachSaving = false;
        this.shopeeAttachNeedWebTools = false;
        this._autoOpenedShopeeWebToolsForUrl = '';
        this._shopeeAttachRemovedImages = [];
        this._stopShopeeAttachWebToolsCapture();

        if (existingItem) {
            this.shopeeAttachEditingId = existingItem._id || existingItem.id || null;
            const realAffLink = this._shopeeOffersService.getBestAffiliateLink(existingItem);
            const productLink =
                existingItem.product_link ||
                (existingItem.shop_id && existingItem.item_id
                    ? `https://shopee.vn/product/${existingItem.shop_id}/${existingItem.item_id}`
                    : '');
            const displayUrl = realAffLink || productLink || existingItem.short_link || existingItem.offer_link || '';
            this._lastResolvedShopeeUrl = displayUrl;
            const existingImgs = Array.isArray(existingItem.images) ? [...existingItem.images] : [];
            if (existingItem.image_url && !existingImgs.includes(existingItem.image_url)) {
                existingImgs.unshift(existingItem.image_url);
            }
            this.shopeeAttachForm = {
                rawUrl: displayUrl,
                short_link: this._shopeeOffersService.isRealAffiliateLink(existingItem.short_link)
                    ? String(existingItem.short_link)
                    : realAffLink,
                offer_link: realAffLink || '',
                product_link: productLink,
                source_url: existingItem.source_url || '',
                item_id: existingItem.item_id || '',
                shop_id: existingItem.shop_id || '',
                product_name: existingItem.product_name || '',
                shop_name: existingItem.shop_name || '',
                price: existingItem.price > 0 ? existingItem.price : null,
                original_price: existingItem.original_price || 0,
                sales: existingItem.sales || 0,
                rating_star: existingItem.rating_star || 0,
                commission_rate: existingItem.commission_rate > 0 ? existingItem.commission_rate : null,
                image_url: existingItem.image_url || existingImgs[0] || '',
                images: existingImgs,
                attributes: Array.isArray(existingItem.attributes) ? [...existingItem.attributes] : [],
                variations: Array.isArray(existingItem.variations) ? [...existingItem.variations] : [],
                description: existingItem.description || '',
            };

            // Nạp thêm dữ liệu chi tiết đầy đủ từ SQLite cục bộ (nếu bản trên list thiếu ảnh/mô tả/thông số)
            const electron = (window as any).electron;
            if (electron?.getLocalShopeeOffer || electron?.invoke) {
                const username = this._getActiveUsername();
                const req = electron.getLocalShopeeOffer
                    ? electron.getLocalShopeeOffer({
                          username,
                          id: this.shopeeAttachEditingId || '',
                          itemId: existingItem.item_id || '',
                          shopId: existingItem.shop_id || '',
                      })
                    : electron.invoke('get-local-shopee-offer', {
                          username,
                          id: this.shopeeAttachEditingId || '',
                          itemId: existingItem.item_id || '',
                          shopId: existingItem.shop_id || '',
                      });
                Promise.resolve(req)
                    .then((res: any) => {
                        const local = res?.success ? res.data : null;
                        if (!local || !this._attachShopeeDialogRef) return;
                        if (Array.isArray(local.images) && local.images.length > 0) {
                            this._mergeShopeeAttachImages(local.images);
                        }
                        if (Array.isArray(local.attributes) && local.attributes.length > this.shopeeAttachForm.attributes.length) {
                            this.shopeeAttachForm.attributes = [...local.attributes];
                        }
                        if (Array.isArray(local.variations) && local.variations.length > this.shopeeAttachForm.variations.length) {
                            this.shopeeAttachForm.variations = [...local.variations];
                        }
                        if (typeof local.description === 'string' && local.description.trim().length > (this.shopeeAttachForm.description || '').length) {
                            this.shopeeAttachForm.description = local.description.trim();
                        }
                        if (local.shop_name && !this.shopeeAttachForm.shop_name) {
                            this.shopeeAttachForm.shop_name = local.shop_name;
                        }
                        this._cdr.markForCheck();
                    })
                    .catch(() => {});
            }
        } else {
            this.shopeeAttachEditingId = null;
            this._lastResolvedShopeeUrl = '';
            this.shopeeAttachForm = this._createEmptyShopeeAttachForm();
        }

        if (this.attachShopeeLinkDialog) {
            this._attachShopeeDialogRef = this._matDialog.open(this.attachShopeeLinkDialog, {
                width: '680px',
                maxWidth: '94vw',
                maxHeight: '88vh',
                panelClass: 'custom-dialog-bulk',
                autoFocus: true,
            });
            this._attachShopeeDialogRef.afterClosed().subscribe(() => {
                this._stopShopeeAttachWebToolsCapture();
                this._attachShopeeDialogRef = null;
            });
        }
        this._cdr.markForCheck();
    }

    closeAttachShopeeLinkDialog(): void {
        this._stopShopeeAttachWebToolsCapture();
        this._autoOpenedShopeeWebToolsForUrl = '';
        if (this._attachShopeeDialogRef) {
            this._attachShopeeDialogRef.close();
            this._attachShopeeDialogRef = null;
        }
    }

    private _stopShopeeAttachWebToolsCapture(): void {
        if (this._shopeeAttachPollTimer) {
            clearInterval(this._shopeeAttachPollTimer);
            this._shopeeAttachPollTimer = null;
        }
        this.shopeeAttachCapturingWebTools = false;
    }

    private _mergeShopeeAttachImages(newUrls: string[]): void {
        const list = Array.isArray(this.shopeeAttachForm.images) ? [...this.shopeeAttachForm.images] : [];
        const normKey = (u: string): string => this._shopeeOffersService.getImageDedupeKey(u);
        const existingKeys = new Set(list.map(normKey).filter(Boolean));
        const removedKeys = new Set(this._shopeeAttachRemovedImages.map(normKey).filter(Boolean));
        if (this.shopeeAttachEditingId || this.shopeeAttachForm.item_id) {
            for (const rk of this._shopeeOffersService.getRemovedOfferImageKeySet(
                {
                    id: this.shopeeAttachEditingId || undefined,
                    item_id: this.shopeeAttachForm.item_id,
                    shop_id: this.shopeeAttachForm.shop_id,
                },
                this._getActiveUsername(),
            )) {
                removedKeys.add(rk);
            }
        }
        for (const raw of newUrls) {
            const u = String(raw || '').trim();
            if (!u || !/^https?:\/\//i.test(u)) continue;
            const k = normKey(u);
            if (!k || existingKeys.has(k) || removedKeys.has(k)) continue;
            existingKeys.add(k);
            list.push(u);
        }
        this.shopeeAttachForm.images = list.slice(0, 30);
        if (!this.shopeeAttachForm.image_url && this.shopeeAttachForm.images.length > 0) {
            this.shopeeAttachForm.image_url = this.shopeeAttachForm.images[0];
        }
    }

    removeShopeeAttachImage(index: number, event?: Event): void {
        event?.stopPropagation();
        if (!Array.isArray(this.shopeeAttachForm.images) || index < 0 || index >= this.shopeeAttachForm.images.length) {
            return;
        }
        const removedUrl = this.shopeeAttachForm.images[index];
        this.shopeeAttachForm.images = this.shopeeAttachForm.images.filter((_, idx) => idx !== index);
        if (removedUrl) {
            this._shopeeAttachRemovedImages.push(removedUrl);
        }
        const removedKey = this._shopeeOffersService.getImageDedupeKey(removedUrl);
        const coverKey = this._shopeeOffersService.getImageDedupeKey(this.shopeeAttachForm.image_url);
        if (
            this.shopeeAttachForm.image_url === removedUrl ||
            (removedKey && coverKey && removedKey === coverKey)
        ) {
            this.shopeeAttachForm.image_url = this.shopeeAttachForm.images[0] || '';
        }
        this._cdr.markForCheck();
    }

    onShopeeLinkPaste(): void {
        setTimeout(() => {
            this.onShopeeLinkAutoResolve();
        }, 60);
    }

    onShopeeLinkAutoResolve(): void {
        const raw = (this.shopeeAttachForm.rawUrl || '').trim();
        if (
            raw &&
            !this.shopeeAttachResolving &&
            /https?:\/\/[^\s]*(?:shopee\.|shope\.ee|shp\.ee)/i.test(raw) &&
            raw !== this._lastResolvedShopeeUrl
        ) {
            this.resolveShopeeAttachLink();
        }
    }

    private _buildShopeeWebToolsReadScript(): string {
        return `
            (function () {
                try {
                    var href = String(location.href || '');
                    if (/\\/buyer\\/login|\\/verify|captcha|\\/account\\/signin/i.test(href)) {
                        return { ready: false, waitingAuth: true };
                    }
                    var bodyText = (document.body && document.body.innerText) || '';
                    if (/verify to continue|xác minh để tiếp tục|trượt để xác minh|captcha/i.test(bodyText.slice(0, 1200))) {
                        return { ready: false, waitingAuth: true };
                    }

                    if (!window.__aiTypeShopeePdpHooked) {
                        window.__aiTypeShopeePdpHooked = true;
                        window.__aiTypeShopeePdpCache = window.__aiTypeShopeePdpCache || null;
                        var origFetch = window.fetch;
                        if (typeof origFetch === 'function') {
                            window.fetch = function () {
                                var p = origFetch.apply(this, arguments);
                                try {
                                    var reqUrl = typeof arguments[0] === 'string' ? arguments[0] : (arguments[0] && arguments[0].url) || '';
                                    if (reqUrl.includes('/api/v4/pdp/get_pc') || reqUrl.includes('/api/v4/item/get')) {
                                        p.then(function (resp) {
                                            return resp.clone().json().then(function (j) { window.__aiTypeShopeePdpCache = j; }).catch(function () {});
                                        }).catch(function () {});
                                    }
                                } catch (_) {}
                                return p;
                            };
                        }
                        if (window.XMLHttpRequest && window.XMLHttpRequest.prototype) {
                            var origOpen = window.XMLHttpRequest.prototype.open;
                            var origSend = window.XMLHttpRequest.prototype.send;
                            window.XMLHttpRequest.prototype.open = function (_m, u) {
                                this.__aiTypeUrl = String(u || '');
                                return origOpen.apply(this, arguments);
                            };
                            window.XMLHttpRequest.prototype.send = function () {
                                try {
                                    if (this.__aiTypeUrl && (this.__aiTypeUrl.includes('/api/v4/pdp/get_pc') || this.__aiTypeUrl.includes('/api/v4/item/get'))) {
                                        this.addEventListener('load', function () {
                                            try { window.__aiTypeShopeePdpCache = JSON.parse(this.responseText); } catch (_) {}
                                        });
                                    }
                                } catch (_) {}
                                return origSend.apply(this, arguments);
                            };
                        }
                    }

                    var normalizePrice = function (raw) {
                        if (raw === null || raw === undefined || raw === '') return 0;
                        if (typeof raw === 'number') {
                            if (!isFinite(raw) || raw <= 0) return 0;
                            if (raw >= 100000000) return Math.round(raw / 100000);
                            return Math.round(raw);
                        }
                        var s = String(raw).trim();
                        if (!s) return 0;
                        if (s.includes('-') || s.includes('~') || s.includes('–')) s = s.split(/[-~–]/)[0].trim();
                        s = s.replace(/[^\\d.,]/g, '');
                        if (!s) return 0;
                        if (/^\\d{1,3}(?:\\.\\d{3})+$/.test(s)) return parseInt(s.replace(/\\./g, ''), 10) || 0;
                        if (/^\\d{1,3}(?:,\\d{3})+$/.test(s)) return parseInt(s.replace(/,/g, ''), 10) || 0;
                        var n = parseInt(s.replace(/[.,]\\d{1,2}$/, '').replace(/[^\\d]/g, ''), 10);
                        if (!isFinite(n) || n <= 0) return 0;
                        if (n >= 100000000) return Math.round(n / 100000);
                        return n;
                    };

                    var parseSales = function (raw) {
                        if (typeof raw === 'number') return isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
                        var s = String(raw || '').trim().toLowerCase();
                        var m = s.match(/([\\d.,]+)[ \\t]*([km])?/);
                        if (!m) return 0;
                        var num = parseFloat(m[1].replace(',', '.'));
                        if (!isFinite(num)) return 0;
                        if (m[2] === 'k') num *= 1000;
                        else if (m[2] === 'm') num *= 1000000;
                        return Math.max(0, Math.round(num));
                    };

                    var normalizeImg = function (raw) {
                        if (!raw || typeof raw !== 'string') return '';
                        var s = raw.trim();
                        if (!s || s.startsWith('data:') || s.startsWith('blob:')) return '';
                        if (s.startsWith('//')) s = 'https:' + s;
                        if (!/^https?:\\/\\//i.test(s)) {
                            if (!/^[a-zA-Z0-9._-]{10,}$/.test(s)) return '';
                            s = 'https://down-vn.img.susercontent.com/file/' + s.replace(/^\\/+/, '');
                        }
                        if (/(?:avatar|logo|icon|badge|flag|overlay|placeholder|static\\.shopee|deo\\.shopeemobile)/i.test(s)) return '';
                        if (/(?:susercontent\\.com|shopee\\.vn)\\/file\\//i.test(s)) {
                            s = s.split('@')[0].split('?')[0].replace(/_tn(?=\\.[a-z0-9]+$|$)/i, '');
                        }
                        return s;
                    };

                    var imgSet = {};
                    var images = [];
                    var pushImg = function (u) {
                        var nu = normalizeImg(u);
                        if (!nu) return;
                        var fk = (nu.split('/file/')[1] || nu).replace(/\\.(?:webp|jpg|jpeg|png)$/i, '').toLowerCase();
                        if (!imgSet[fk]) { imgSet[fk] = true; images.push(nu); }
                    };

                    var attrs = [];
                    var attrSet = {};
                    var pushAttr = function (k, v) {
                        var kk = String(k || '').trim().replace(/[:：]$/, '').trim();
                        var vv = String(v || '').trim();
                        if (!kk || !vv || kk.length > 80 || vv.length > 300) return;
                        if (!attrSet[kk.toLowerCase()]) { attrSet[kk.toLowerCase()] = true; attrs.push({ name: kk, value: vv }); }
                    };

                    var variations = [];
                    var desc = '';
                    var prodName = '';
                    var shopName = '';
                    var price = 0;
                    var voucherPrice = 0;
                    var originalPrice = 0;
                    var sales = 0;
                    var ratingStar = 0;
                    var foundShopId = '';
                    var foundItemId = '';

                    var urlMatch = href.match(/\\/product\\/(\\d{4,})\\/(\\d{4,})/i) || href.match(/-i\\.(\\d{4,})\\.(\\d{4,})/i);
                    if (urlMatch) { foundShopId = urlMatch[1]; foundItemId = urlMatch[2]; }

                    var cached = window.__aiTypeShopeePdpCache;
                    var itemObj = cached && cached.data && (cached.data.item || cached.data.product);
                    var shopObj = cached && cached.data && cached.data.shop_detailed;
                    var prodImagesObj = cached && cached.data && cached.data.product_images;
                    var prodAttrsObj = cached && cached.data && cached.data.product_attributes;
                    var prodPriceObj = cached && cached.data && cached.data.product_price;
                    if (shopObj && shopObj.name) shopName = String(shopObj.name).trim();
                    if (prodPriceObj && typeof prodPriceObj === 'object') {
                        var ppv =
                            normalizePrice(prodPriceObj.price_after_voucher && (prodPriceObj.price_after_voucher.single_value || prodPriceObj.price_after_voucher.range_min) || prodPriceObj.price_after_voucher) ||
                            normalizePrice(prodPriceObj.after_voucher_price && (prodPriceObj.after_voucher_price.single_value || prodPriceObj.after_voucher_price.range_min) || prodPriceObj.after_voucher_price) ||
                            normalizePrice(prodPriceObj.final_price && (prodPriceObj.final_price.single_value || prodPriceObj.final_price.range_min) || prodPriceObj.final_price) ||
                            normalizePrice(prodPriceObj.discount_price && (prodPriceObj.discount_price.single_value || prodPriceObj.discount_price.range_min) || prodPriceObj.discount_price);
                        if (ppv >= 1000) voucherPrice = ppv;
                        var ppb =
                            normalizePrice(prodPriceObj.price && prodPriceObj.price.single_value) ||
                            normalizePrice(prodPriceObj.price && prodPriceObj.price.range_min) ||
                            normalizePrice(prodPriceObj.price);
                        if (ppb >= 1000) price = ppb;
                        var ppo =
                            normalizePrice(prodPriceObj.price_before_discount && prodPriceObj.price_before_discount.single_value) ||
                            normalizePrice(prodPriceObj.price_before_discount && prodPriceObj.price_before_discount.range_max) ||
                            normalizePrice(prodPriceObj.price_before_discount);
                        if (ppo > originalPrice) originalPrice = ppo;
                    }
                    if (prodImagesObj) {
                        if (Array.isArray(prodImagesObj.images)) prodImagesObj.images.forEach(pushImg);
                        if (Array.isArray(prodImagesObj.first_tier_variations)) {
                            prodImagesObj.first_tier_variations.forEach(function (fv) {
                                if (fv && typeof fv.image === 'string') pushImg(fv.image);
                            });
                        }
                    }
                    if (prodAttrsObj && Array.isArray(prodAttrsObj.attrs)) {
                        prodAttrsObj.attrs.forEach(function (a) { pushAttr(a && a.name, a && a.value); });
                    }
                    if (itemObj) {
                        if (itemObj.shop_id || itemObj.shopid) foundShopId = String(itemObj.shop_id || itemObj.shopid);
                        if (itemObj.item_id || itemObj.itemid) foundItemId = String(itemObj.item_id || itemObj.itemid);
                        if (itemObj.title || itemObj.name) prodName = String(itemObj.title || itemObj.name).trim();
                        if (!price) price = normalizePrice(itemObj.price_min) || normalizePrice(itemObj.price) || 0;
                        if (!originalPrice) originalPrice = normalizePrice(itemObj.price_max_before_discount) || normalizePrice(itemObj.price_before_discount) || 0;
                        sales = parseSales(itemObj.historical_sold || itemObj.global_sold_count || itemObj.sold || 0);
                        if (itemObj.item_rating && itemObj.item_rating.rating_star) {
                            ratingStar = Number(Number(itemObj.item_rating.rating_star).toFixed(2)) || 0;
                        }
                        if (Array.isArray(itemObj.images)) itemObj.images.forEach(pushImg);
                        if (Array.isArray(itemObj.tier_variations)) {
                            itemObj.tier_variations.forEach(function (tv) {
                                if (tv && Array.isArray(tv.images)) tv.images.forEach(pushImg);
                                if (tv && tv.name && Array.isArray(tv.options) && tv.options.length) {
                                    variations.push({ name: String(tv.name).trim(), options: tv.options.map(String).filter(Boolean) });
                                }
                            });
                        }
                        if (Array.isArray(itemObj.attributes)) {
                            itemObj.attributes.forEach(function (a) { pushAttr(a && a.name, a && a.value); });
                        }
                        if (itemObj.video_url || itemObj.videoUrl || itemObj.video) {
                            pushVideo(itemObj.video_url || itemObj.videoUrl || itemObj.video);
                        }
                        if (Array.isArray(itemObj.video_info_list)) {
                            itemObj.video_info_list.forEach(function (vi) {
                                if (vi && vi.default_format && vi.default_format.url) pushVideo(vi.default_format.url);
                                if (vi && Array.isArray(vi.formats)) {
                                    vi.formats.forEach(function (vf) { if (vf && vf.url) pushVideo(vf.url); });
                                }
                            });
                        }
                        if (Array.isArray(itemObj.videos)) {
                            itemObj.videos.forEach(function (vi) {
                                if (typeof vi === 'string') pushVideo(vi);
                                else if (vi && vi.url) pushVideo(vi.url);
                            });
                        }
                        if (typeof itemObj.description === 'string' && itemObj.description.trim()) {
                            desc = itemObj.description.trim();
                        }
                        if (itemObj.rich_text_description && Array.isArray(itemObj.rich_text_description.paragraph_list)) {
                            var rpLines = [];
                            itemObj.rich_text_description.paragraph_list.forEach(function (p) {
                                if (p && typeof p.text === 'string' && p.text.trim()) rpLines.push(p.text.trim());
                                if (p && typeof p.img_id === 'string' && p.img_id.trim()) pushImg(p.img_id.trim());
                            });
                            var rpJoined = rpLines.join('\\n').trim();
                            if (rpJoined.length > desc.length) desc = rpJoined;
                        }
                    }

                    // Đọc thêm từ React Fiber state đã nạp sẵn trên trang Shopee
                    try {
                        var extractShopeeObj = function (o, d, seen) {
                            if (!o || typeof o !== 'object' || d > 5) return;
                            if (seen.has(o)) return;
                            seen.add(o);
                            if (Array.isArray(o)) {
                                if (o.length <= 40) {
                                    for (var ai = 0; ai < o.length; ai++) {
                                        if (typeof o[ai] === 'string' && /^(?:vn-|sg-|cn-)?[a-zA-Z0-9_-]{18,}$/.test(o[ai])) pushImg(o[ai]);
                                    }
                                }
                                return;
                            }
                            if (Array.isArray(o.images) && o.images.length > 0) o.images.forEach(function (u) { if (typeof u === 'string') pushImg(u); });
                            if (o.product_images && Array.isArray(o.product_images.images)) o.product_images.images.forEach(pushImg);
                            if (o.product_images && Array.isArray(o.product_images.first_tier_variations)) {
                                o.product_images.first_tier_variations.forEach(function (fv) { if (fv && typeof fv.image === 'string') pushImg(fv.image); });
                            }
                            if (Array.isArray(o.tier_variations)) {
                                o.tier_variations.forEach(function (tv) {
                                    if (tv && Array.isArray(tv.images)) tv.images.forEach(pushImg);
                                    if (tv && tv.name && Array.isArray(tv.options) && tv.options.length && !variations.some(function (x) { return x.name === String(tv.name).trim(); })) {
                                        variations.push({ name: String(tv.name).trim(), options: tv.options.map(String).filter(Boolean) });
                                    }
                                });
                            }
                            if (Array.isArray(o.attributes)) o.attributes.forEach(function (a) { pushAttr(a && a.name, a && a.value); });
                            if (o.product_attributes && Array.isArray(o.product_attributes.attrs)) {
                                o.product_attributes.attrs.forEach(function (a) { pushAttr(a && a.name, a && a.value); });
                            }
                            if (typeof o.description === 'string' && o.description.trim().length > desc.length && o.description.trim().length < 15000) {
                                desc = o.description.trim();
                            }
                            var subKeys = ['item', 'product', 'data', 'pdp', 'productData', 'itemData', 'product_images', 'product_attributes', 'product_price', 'media', 'gallery'];
                            for (var sk = 0; sk < subKeys.length; sk++) {
                                if (o[subKeys[sk]] && typeof o[subKeys[sk]] === 'object') {
                                    extractShopeeObj(o[subKeys[sk]], d + 1, seen);
                                }
                            }
                        };
                        var fiberSeeds = [document.querySelector('h1'), document.querySelector('section img'), document.getElementById('main')].filter(Boolean);
                        var fSeen = typeof WeakSet === 'function' ? new WeakSet() : { has: function () { return false; }, add: function () {} };
                        for (var fsi = 0; fsi < fiberSeeds.length; fsi++) {
                            var domNode = fiberSeeds[fsi];
                            var fKey = Object.keys(domNode).find(function (k) { return k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'); });
                            if (!fKey) continue;
                            var fiber = domNode[fKey];
                            for (var hop = 0; hop < 18 && fiber; hop++) {
                                if (fiber.memoizedProps) extractShopeeObj(fiber.memoizedProps, 0, fSeen);
                                if (fiber.memoizedState && fiber.memoizedState.memoizedState) extractShopeeObj(fiber.memoizedState.memoizedState, 0, fSeen);
                                fiber = fiber.return;
                            }
                        }
                    } catch (_) {}

                    // JSON-LD Product schema
                    try {
                        var ldScripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
                        for (var ld = 0; ld < ldScripts.length; ld++) {
                            var ldObj = JSON.parse(ldScripts[ld].textContent || '{}');
                            var ldList = Array.isArray(ldObj) ? ldObj : [ldObj];
                            for (var li = 0; li < ldList.length; li++) {
                                var node = ldList[li];
                                if (!node || typeof node !== 'object') continue;
                                if (node.name && String(node.name).trim().length > prodName.length) prodName = String(node.name).trim();
                                if (Array.isArray(node.image)) node.image.forEach(pushImg);
                                else if (typeof node.image === 'string') pushImg(node.image);
                                if (node.offers) {
                                    var off = Array.isArray(node.offers) ? node.offers[0] : node.offers;
                                    if (off && !price) price = normalizePrice(off.lowPrice || off.price);
                                }
                                if (typeof node.description === 'string' && node.description.trim().length > desc.length) {
                                    desc = node.description.trim();
                                }
                                if (node.brand && (node.brand.name || typeof node.brand === 'string')) {
                                    pushAttr('Thương hiệu', typeof node.brand === 'string' ? node.brand : node.brand.name);
                                }
                            }
                        }
                    } catch (_) {}

                    // DOM ảnh (img + picture source + inline background-image phần trên sản phẩm)
                    var allImgs = Array.from(document.querySelectorAll('img'));
                    for (var i = 0; i < allImgs.length; i++) {
                        var im = allImgs[i];
                        var rect = im.getBoundingClientRect();
                        if (rect.top > 1300 || rect.top < -950) continue;
                        if ((im.naturalWidth && im.naturalWidth < 60) || (rect.width > 0 && rect.width < 32)) continue;
                        var src = im.currentSrc || im.src || im.getAttribute('data-src') || '';
                        if (src && (src.includes('susercontent.com/file/') || src.includes('shopee.vn/file/'))) {
                            pushImg(src);
                        }
                    }
                    try {
                        var vEls = Array.from(document.querySelectorAll('video, video source[src]'));
                        for (var vi = 0; vi < vEls.length; vi++) {
                            var vSrc = vEls[vi].currentSrc || vEls[vi].src || vEls[vi].getAttribute('src') || '';
                            pushVideo(vSrc);
                        }
                    } catch (_) {}

                    var allSources = Array.from(document.querySelectorAll('picture source[srcset]'));
                    for (var si = 0; si < allSources.length; si++) {
                        var srcEl = allSources[si];
                        var pRect = srcEl.parentElement ? srcEl.parentElement.getBoundingClientRect() : null;
                        if (pRect && (pRect.top > 1300 || pRect.top < -950)) continue;
                        var srcset = srcEl.getAttribute('srcset') || '';
                        var sMatches = srcset.match(/https?:\\/\\/[^\\s,]+(?:susercontent\\.com|shopee\\.vn)\\/file\\/[^\\s,]+/gi) || [];
                        for (var smi = 0; smi < sMatches.length; smi++) pushImg(sMatches[smi]);
                    }
                    var bgEls = Array.from(document.querySelectorAll('[style*="susercontent.com/file/"], [style*="shopee.vn/file/"]'));
                    for (var bi = 0; bi < bgEls.length; bi++) {
                        var bRect = bgEls[bi].getBoundingClientRect();
                        if (bRect.top > 1300 || bRect.top < -950) continue;
                        var bStyle = bgEls[bi].getAttribute('style') || '';
                        var bMatches = bStyle.match(/https?:\\/\\/[^"'()\\s]+(?:susercontent\\.com|shopee\\.vn)\\/file\\/[^"'()\\s]+/gi) || [];
                        for (var bmi = 0; bmi < bMatches.length; bmi++) pushImg(bMatches[bmi]);
                    }

                    if (!prodName) {
                        var h1 = document.querySelector('h1');
                        if (h1 && h1.innerText) prodName = String(h1.innerText).trim();
                    }

                    // Ưu tiên tuyệt đối giá hiển thị thực tế trên trang sản phẩm Shopee (After Voucher / Sau voucher / giá chữ lớn màu đỏ)
                    var topTxt = String(bodyText || '').slice(0, 4000);
                    var avMatch =
                        topTxt.match(/(?:₫|đ)\\s*([\\d.,]+)\\s*(?:After Voucher|Sau voucher|Sau khi áp dụng voucher)/i) ||
                        topTxt.match(/([\\d.,]+)\\s*(?:₫|đ)\\s*(?:After Voucher|Sau voucher|Sau khi áp dụng voucher)/i) ||
                        topTxt.match(/(?:Buy With Voucher|Mua với voucher)[\\s\\S]{0,35}?(?:(?:₫|đ)\\s*([\\d.,]+)|([\\d.,]+)\\s*(?:₫|đ))/i);
                    var domVoucherPrice = avMatch ? normalizePrice(avMatch[1] || avMatch[2] || '') : 0;
                    if (domVoucherPrice < 1000) domVoucherPrice = 0;

                    var largePriceCands = [];
                    var strikePriceCands = [];
                    var priceNodes = Array.from(document.querySelectorAll('div, span, p, strong, b, h2, h3, del, s'));
                    for (var pi = 0; pi < priceNodes.length; pi++) {
                        var pel = priceNodes[pi];
                        if (!pel || pel.children.length > 3) continue;
                        var ptxt = String(pel.innerText || '').trim();
                        if (!ptxt || ptxt.length > 60 || !/[₫đ]/i.test(ptxt)) continue;
                        if (/\\d\\s*k\\s*[₫đ]/i.test(ptxt)) continue;
                        if (/off|giảm|free\\s*ship|miễn\\s*phí|hoàn\\s*xu|get up to|tối đa|đơn tối thiểu|voucher\\s*của/i.test(ptxt)) continue;
                        if (pel.closest && pel.closest('header, nav, footer, [class*="recommend" i], [class*="similar" i], [class*="review" i], [class*="comment" i]')) continue;
                        var prect = pel.getBoundingClientRect();
                        if (!prect || prect.width <= 0 || prect.height <= 0 || prect.top < 40 || prect.top > 1100) continue;
                        var pm = ptxt.match(/(?:₫|đ)\\s*([\\d.,]+)|([\\d.,]+)\\s*(?:₫|đ)/i);
                        if (!pm) continue;
                        var pval = normalizePrice(pm[1] || pm[2] || '');
                        if (pval < 1000) continue;
                        var pstyle = window.getComputedStyle ? window.getComputedStyle(pel) : null;
                        var pfs = pstyle ? parseFloat(pstyle.fontSize || '0') : 0;
                        var pdeco = pstyle ? String(pstyle.textDecorationLine || pstyle.textDecoration || '') : '';
                        var isStrike = pel.tagName === 'DEL' || pel.tagName === 'S' || !!(pel.closest && pel.closest('del, s')) || pdeco.includes('line-through');
                        if (isStrike) strikePriceCands.push({ val: pval, fs: pfs, top: prect.top });
                        else if (pfs >= 20) largePriceCands.push({ val: pval, fs: pfs, top: prect.top });
                    }
                    largePriceCands.sort(function (a, b) { return (b.fs - a.fs) || (a.top - b.top); });
                    strikePriceCands.sort(function (a, b) { return b.val - a.val; });
                    var domDisplayPrice = domVoucherPrice || (largePriceCands.length > 0 ? largePriceCands[0].val : 0);
                    var domOrigPrice = strikePriceCands.length > 0 ? strikePriceCands[0].val : 0;

                    if (domDisplayPrice >= 1000) {
                        if (price > domDisplayPrice && !originalPrice) originalPrice = price;
                        price = domDisplayPrice;
                    } else if (voucherPrice >= 1000 && (!price || voucherPrice < price)) {
                        if (price > voucherPrice && !originalPrice) originalPrice = price;
                        price = voucherPrice;
                    } else if (!price) {
                        var pMatches = topTxt.slice(0, 2500).match(/(?:₫|đ|VND)\\s*[\\d.,]+|[\\d.,]+\\s*(?:₫|đ|VND)/gi) || [];
                        if (pMatches.length > 0) price = normalizePrice(pMatches[0]);
                        if (pMatches.length > 1 && !originalPrice) {
                            var op2 = normalizePrice(pMatches[1]);
                            if (op2 > price) originalPrice = op2;
                        }
                    }
                    if (domOrigPrice > price && domOrigPrice > originalPrice) {
                        originalPrice = domOrigPrice;
                    }

                    if (!sales) {
                        var sm = bodyText.slice(0, 3000).match(/(?:Đã bán|sold)[ \\t]*[:：]?[ \\t]*([\\d.,]+(?:[ \\t]*[kKmM])?(?![a-zA-Z]))|([\\d.,]+(?:[ \\t]*[kKmM])?)[ \\t]*(?:đã bán|sold)/i);
                        if (sm) sales = parseSales(sm[1] || sm[2]);
                    }
                    if (!shopName) {
                        var shopEl = document.querySelector('[class*="page-product__shop" i] a, section a[href^="/"]');
                        if (shopEl && shopEl.innerText) {
                            var sFirst = String(shopEl.innerText).trim().split('\\n')[0].trim();
                            if (sFirst && sFirst.length >= 2 && sFirst.length < 90 && !/xem shop|chat ngay|theo dõi|shopee/i.test(sFirst)) {
                                shopName = sFirst;
                            }
                        }
                    }

                    // DOM CHI TIẾT SẢN PHẨM & MÔ TẢ SẢN PHẨM (hỗ trợ cả giao diện Tiếng Việt và Tiếng Anh)
                    var sections = Array.from(document.querySelectorAll('section, div'));
                    for (var s = 0; s < sections.length; s++) {
                        var heading = sections[s].querySelector('h2, h3');
                        if (!heading) continue;
                        var ht = String(heading.innerText || '').trim().toUpperCase();
                        if ((ht === 'CHI TIẾT SẢN PHẨM' || ht === 'PRODUCT SPECIFICATIONS') && attrs.length === 0) {
                            var rows = Array.from(sections[s].querySelectorAll('div')).filter(function (el) {
                                return el.children.length === 2 && el.querySelector('label');
                            });
                            for (var r = 0; r < rows.length; r++) {
                                var lbl = rows[r].querySelector('label');
                                pushAttr(lbl && lbl.innerText, rows[r].children[1] && rows[r].children[1].innerText);
                            }
                        } else if ((ht === 'MÔ TẢ SẢN PHẨM' || ht === 'PRODUCT DESCRIPTION') && !desc) {
                            var cloneText = String(sections[s].innerText || '').replace(/^(?:MÔ TẢ SẢN PHẨM|PRODUCT DESCRIPTION)\\s*/i, '').trim();
                            if (cloneText.length > 15 && cloneText.length < 15000) desc = cloneText;
                        }
                    }

                    if (!desc && bodyText) {
                        var dIdx = bodyText.search(/(?:^|\\n)(?:MÔ TẢ SẢN PHẨM|PRODUCT DESCRIPTION)\\s*(?:\\n|$)/i);
                        if (dIdx >= 0) {
                            var dSub = bodyText.slice(dIdx).replace(/(?:^|\\n)(?:MÔ TẢ SẢN PHẨM|PRODUCT DESCRIPTION)\\s*(?:\\n|$)/i, '').trim();
                            var eIdx = dSub.search(/\\n(?:ĐÁNH GIÁ SẢN PHẨM|PRODUCT RATINGS|CÁC SẢN PHẨM KHÁC CỦA SHOP|FROM THE SAME SHOP|CÓ THỂ BẠN CŨNG THÍCH|YOU MAY ALSO LIKE)/i);
                            if (eIdx > 15) dSub = dSub.slice(0, eIdx).trim();
                            if (dSub.length > 15) desc = dSub.slice(0, 8000);
                        }
                    }

                    var shScrollCount = Number(window.__aiTypeShopeeScrollCount || 0);
                    if (!desc && attrs.length === 0 && shScrollCount < 2) {
                        window.__aiTypeShopeeScrollCount = shScrollCount + 1;
                        try { window.scrollBy(0, 850); } catch (_) {}
                    }

                    var hasEnough = images.length >= 1 || price > 0 || attrs.length > 0 || desc.length > 20;
                    return {
                        ready: hasEnough,
                        shop_id: foundShopId,
                        item_id: foundItemId,
                        images: images.slice(0, 30),
                        price: price,
                        original_price: originalPrice,
                        shop_name: shopName,
                        sales: sales,
                        rating_star: ratingStar,
                        product_name: prodName,
                        attributes: attrs,
                        variations: variations,
                        description: desc
                    };
                } catch (e) {
                    return { ready: false };
                }
            })();
        `;
    }

    private async _tryReadOpenShopeeWebToolsTab(shopId: string, itemId: string): Promise<any | null> {
        try {
            const container = document.getElementById('webview-container-div');
            if (!container) return null;
            const webviews = Array.from(container.querySelectorAll('webview')) as any[];
            const cleanItemId = String(itemId || '').trim();
            const cleanShopId = String(shopId || '').trim();
            const targetWv = webviews.find((wv) => {
                try {
                    const u = (typeof wv.getURL === 'function' ? wv.getURL() : wv.getAttribute('src')) || '';
                    if (!/(?:shopee\.|shope\.ee|shp\.ee)/i.test(u)) return false;
                    if (cleanItemId && u.includes(cleanItemId)) return true;
                    if (cleanShopId && cleanItemId && (u.includes(`/product/${cleanShopId}/${cleanItemId}`) || u.includes(`-i.${cleanShopId}.${cleanItemId}`))) {
                        return true;
                    }
                    return false;
                } catch (_) {
                    return false;
                }
            });
            if (!targetWv || typeof targetWv.executeJavaScript !== 'function') return null;

            const data = await targetWv.executeJavaScript(this._buildShopeeWebToolsReadScript()).catch(() => null);
            if (data && data.ready && !data.waitingAuth) {
                if (cleanItemId && data.item_id && String(data.item_id) !== cleanItemId) {
                    return null;
                }
                return {
                    success: true,
                    freshFetched: true,
                    blocked: false,
                    ...data,
                };
            }
        } catch (_) {}
        return null;
    }

    captureShopeeAttachFromWebTools(autoTriggered = false, forceOverwrite = false, autoSaveOnComplete = false): void {
        const shopId = String(this.shopeeAttachForm.shop_id || '').trim();
        const itemId = String(this.shopeeAttachForm.item_id || '').trim();
        const productUrl =
            shopId && itemId
                ? `https://shopee.vn/product/${shopId}/${itemId}`
                : String(this.shopeeAttachForm.product_link || this.shopeeAttachForm.short_link || this.shopeeAttachForm.rawUrl || '').trim();
        if (!productUrl) return;

        window.dispatchEvent(
            new CustomEvent('open-web-tool', {
                detail: {
                    name: 'Shopee Product',
                    url: productUrl,
                },
            }),
        );

        this._stopShopeeAttachWebToolsCapture();
        this.shopeeAttachCapturingWebTools = true;
        this.shopeeAttachNeedWebTools = true;
        this._cdr.markForCheck();
        if (!autoTriggered) {
            this._toastr.info(
                'Đang mở trang sản phẩm Shopee trên Web Tools để tự động lấy đủ ảnh, giá và chi tiết.',
                'Lấy dữ liệu Shopee',
                { timeOut: 5000 },
            );
        }

        const startedAt = Date.now();
        let firstCapturedAt = 0;
        const readShopeeScript = this._buildShopeeWebToolsReadScript();

        this._shopeeAttachPollTimer = setInterval(async () => {
            if (Date.now() - startedAt > 90000 || !this._attachShopeeDialogRef) {
                this._stopShopeeAttachWebToolsCapture();
                this._cdr.markForCheck();
                return;
            }
            try {
                const container = document.getElementById('webview-container-div');
                if (!container) return;
                const webviews = Array.from(container.querySelectorAll('webview')) as any[];
                const targetWv = webviews.find((wv) => {
                    try {
                        const u = (typeof wv.getURL === 'function' ? wv.getURL() : wv.getAttribute('src')) || '';
                        return (
                            /(?:shopee\.|shope\.ee|shp\.ee)/i.test(u) &&
                            (u.includes('/product/') || /-i\.\d+\.\d+/i.test(u) || (itemId && u.includes(itemId)))
                        );
                    } catch (_) {
                        return false;
                    }
                });
                if (!targetWv || typeof targetWv.executeJavaScript !== 'function') return;

                const data = await targetWv.executeJavaScript(readShopeeScript).catch(() => null);
                if (data && data.ready) {
                    if (data.shop_id && !this.shopeeAttachForm.shop_id) this.shopeeAttachForm.shop_id = data.shop_id;
                    if (data.item_id && !this.shopeeAttachForm.item_id) this.shopeeAttachForm.item_id = data.item_id;
                    if (this.shopeeAttachForm.shop_id && this.shopeeAttachForm.item_id) {
                        this.shopeeAttachForm.product_link = `https://shopee.vn/product/${this.shopeeAttachForm.shop_id}/${this.shopeeAttachForm.item_id}`;
                    }
                    if (Array.isArray(data.images) && data.images.length > 0) {
                        this._mergeShopeeAttachImages(data.images);
                    }
                    if (Number(data.price) > 0 && (forceOverwrite || !this.shopeeAttachForm.price)) {
                        this.shopeeAttachForm.price = Math.round(Number(data.price));
                    }
                    if (Number(data.original_price) > 0) {
                        this.shopeeAttachForm.original_price = Math.round(Number(data.original_price));
                    }
                    if (typeof data.shop_name === 'string' && data.shop_name.trim() && (forceOverwrite || !this.shopeeAttachForm.shop_name)) {
                        this.shopeeAttachForm.shop_name = data.shop_name.trim();
                    }
                    if (Number(data.sales) > 0) {
                        this.shopeeAttachForm.sales = Math.round(Number(data.sales));
                    }
                    if (Number(data.rating_star) > 0) {
                        this.shopeeAttachForm.rating_star = Number(data.rating_star);
                    }
                    if (
                        typeof data.product_name === 'string' &&
                        data.product_name.trim() &&
                        (forceOverwrite || data.product_name.trim().length > (this.shopeeAttachForm.product_name || '').length)
                    ) {
                        this.shopeeAttachForm.product_name = data.product_name.trim();
                    }
                    if (Array.isArray(data.attributes) && (forceOverwrite ? data.attributes.length > 0 : data.attributes.length > this.shopeeAttachForm.attributes.length)) {
                        this.shopeeAttachForm.attributes = data.attributes.slice(0, 40);
                    }
                    if (Array.isArray(data.variations) && (forceOverwrite ? data.variations.length > 0 : data.variations.length > this.shopeeAttachForm.variations.length)) {
                        this.shopeeAttachForm.variations = data.variations.slice(0, 10);
                    }
                    if (
                        typeof data.description === 'string' &&
                        data.description.trim() &&
                        (forceOverwrite || data.description.trim().length > (this.shopeeAttachForm.description || '').length)
                    ) {
                        this.shopeeAttachForm.description = data.description.trim();
                    }

                    this._cdr.markForCheck();
                    try {
                        this._cdr.detectChanges();
                    } catch (_) {}

                    if (!firstCapturedAt) firstCapturedAt = Date.now();
                    const hasDetail =
                        this.shopeeAttachForm.attributes.length > 0 ||
                        this.shopeeAttachForm.variations.length > 0 ||
                        (this.shopeeAttachForm.description || '').trim().length > 0;
                    const gotComplete =
                        (this.shopeeAttachForm.images.length >= 4 &&
                            (this.shopeeAttachForm.price || 0) > 0 &&
                            hasDetail) ||
                        (autoSaveOnComplete &&
                            Number(data.price) > 0 &&
                            (hasDetail || Date.now() - firstCapturedAt >= 3200));
                    const waitedEnough = Date.now() - firstCapturedAt >= 9000;

                    if (gotComplete || waitedEnough) {
                        this.shopeeAttachNeedWebTools = false;
                        this._stopShopeeAttachWebToolsCapture();
                        if (autoSaveOnComplete && !this.shopeeAttachSaving && this._attachShopeeDialogRef) {
                            void this.saveAttachedShopeeOffer();
                            return;
                        }
                        const parts: string[] = [`${this.shopeeAttachForm.images.length} ảnh`];
                        if (this.shopeeAttachForm.price) parts.push(`giá ${this.formatVnd(this.shopeeAttachForm.price)}`);
                        if (this.shopeeAttachForm.attributes.length > 0) parts.push(`${this.shopeeAttachForm.attributes.length} thông số`);
                        if (this.shopeeAttachForm.description) parts.push('mô tả sản phẩm');
                        this._toastr.success(`Đã tự động lấy ${parts.join(', ')} từ Shopee.`);
                        this._cdr.markForCheck();
                        try {
                            this._cdr.detectChanges();
                        } catch (_) {}
                    }
                }
            } catch (_) {}
        }, 1800);
    }

    async resolveShopeeAttachLink(silent = false, forceOverwrite = false): Promise<boolean> {
        const raw = String(this.shopeeAttachForm.rawUrl || '').trim();
        if (!raw) {
            if (!silent) {
                this.shopeeAttachError = 'Vui lòng dán link Affiliate hoặc link sản phẩm Shopee (ví dụ: https://s.shopee.vn/...).';
                this._cdr.markForCheck();
            }
            return false;
        }

        if (forceOverwrite) {
            this._autoOpenedShopeeWebToolsForUrl = '';
        }

        this.shopeeAttachResolving = true;
        this.shopeeAttachError = '';
        this._cdr.markForCheck();

        try {
            const electron = (window as any).electron;
            if (electron?.resolveShopeeAffiliateLink || electron?.invoke) {
                const res = electron.resolveShopeeAffiliateLink
                    ? await electron.resolveShopeeAffiliateLink({ url: raw })
                    : await electron.invoke('resolve-shopee-affiliate-link', { url: raw });

                if (!res?.success || !res.data) {
                    this.shopeeAttachError = res?.error || 'Không thể phân tích link Shopee.';
                    return false;
                }

                const d = res.data;
                this._lastResolvedShopeeUrl = d.short_link || d.product_link || raw;
                this.shopeeAttachForm.rawUrl = d.short_link || raw;
                if (d.short_link) {
                    this.shopeeAttachForm.short_link = d.short_link;
                }
                if (d.offer_link || d.short_link) {
                    this.shopeeAttachForm.offer_link = d.offer_link || d.short_link;
                }
                this.shopeeAttachForm.product_link = d.product_link || this.shopeeAttachForm.product_link || raw;
                this.shopeeAttachForm.source_url = d.source_url || this.shopeeAttachForm.source_url || '';
                this.shopeeAttachForm.shop_id = d.shop_id || this.shopeeAttachForm.shop_id;
                this.shopeeAttachForm.item_id = d.item_id || this.shopeeAttachForm.item_id;
                if (d.product_name && (forceOverwrite || !this.shopeeAttachForm.product_name)) {
                    this.shopeeAttachForm.product_name = d.product_name;
                }
                this._cdr.markForCheck();

                // Nạp thêm toàn bộ ảnh gallery, giá bán, tên shop, lượt bán, thông số và mô tả từ Shopee
                if (electron.invoke) {
                    try {
                        let detailRes: any = forceOverwrite
                            ? await this._tryReadOpenShopeeWebToolsTab(this.shopeeAttachForm.shop_id, this.shopeeAttachForm.item_id)
                            : null;
                        if (!detailRes?.success || !Number(detailRes?.price)) {
                            detailRes = await electron.invoke('fetch-shopee-product-images', {
                                shopId: this.shopeeAttachForm.shop_id,
                                itemId: this.shopeeAttachForm.item_id,
                                offerId:
                                    this.shopeeAttachEditingId ||
                                    (this.shopeeAttachForm.shop_id && this.shopeeAttachForm.item_id
                                        ? `offer_${this.shopeeAttachForm.shop_id}_${this.shopeeAttachForm.item_id}`
                                        : ''),
                                productName: this.shopeeAttachForm.product_name,
                                productLink: this.shopeeAttachForm.product_link,
                                offerLink: this.shopeeAttachForm.short_link || this.shopeeAttachForm.offer_link,
                                coverImageUrl: forceOverwrite ? '' : this.shopeeAttachForm.image_url,
                                existingImages: forceOverwrite ? [] : this.shopeeAttachForm.images,
                                forceFresh: forceOverwrite,
                            });
                        }
                        if (detailRes?.success) {
                            if (Array.isArray(detailRes.images) && detailRes.images.length > 0) {
                                this._mergeShopeeAttachImages(detailRes.images);
                            }
                            if (detailRes.product_name && (forceOverwrite || detailRes.product_name.length > (this.shopeeAttachForm.product_name || '').length)) {
                                this.shopeeAttachForm.product_name = detailRes.product_name;
                            }
                            if (detailRes.price > 0 && (forceOverwrite || !this.shopeeAttachForm.price)) {
                                this.shopeeAttachForm.price = detailRes.price;
                            }
                            if (detailRes.original_price > 0) {
                                this.shopeeAttachForm.original_price = detailRes.original_price;
                            }
                            if (detailRes.shop_name && (forceOverwrite || !this.shopeeAttachForm.shop_name)) {
                                this.shopeeAttachForm.shop_name = detailRes.shop_name;
                            }
                            if (detailRes.sales > 0) {
                                this.shopeeAttachForm.sales = detailRes.sales;
                            }
                            if (detailRes.rating_star > 0) {
                                this.shopeeAttachForm.rating_star = detailRes.rating_star;
                            }
                            if (Array.isArray(detailRes.attributes) && detailRes.attributes.length > 0) {
                                this.shopeeAttachForm.attributes = detailRes.attributes;
                            }
                            if (Array.isArray(detailRes.variations) && detailRes.variations.length > 0) {
                                this.shopeeAttachForm.variations = detailRes.variations;
                            }
                            if (detailRes.description && (forceOverwrite || detailRes.description.length > this.shopeeAttachForm.description.length)) {
                                this.shopeeAttachForm.description = detailRes.description;
                            }

                            const stillMissingDetails =
                                !!detailRes.blocked ||
                                (forceOverwrite && !Number(detailRes.price)) ||
                                this.shopeeAttachForm.images.length <= 2 ||
                                !this.shopeeAttachForm.price ||
                                (!this.shopeeAttachForm.description && this.shopeeAttachForm.attributes.length === 0);
                            this.shopeeAttachNeedWebTools = stillMissingDetails;

                            const urlKey = this.shopeeAttachForm.item_id || this.shopeeAttachForm.short_link || raw;
                            if (
                                (stillMissingDetails || (forceOverwrite && !!detailRes.blocked)) &&
                                !silent &&
                                this._attachShopeeDialogRef &&
                                this._autoOpenedShopeeWebToolsForUrl !== urlKey
                            ) {
                                this._autoOpenedShopeeWebToolsForUrl = urlKey;
                                this.captureShopeeAttachFromWebTools(true, forceOverwrite);
                                return true;
                            }
                        }
                    } catch (_) {}
                }

                if (!silent) {
                    const imgCount = this.shopeeAttachForm.images.length;
                    this._toastr.success(
                        imgCount > 0
                            ? `Đã lấy ${imgCount} ảnh${this.shopeeAttachForm.price ? ', giá bán' : ''} và thông tin sản phẩm từ Shopee.`
                            : 'Đã phân tích link Shopee.',
                    );
                }
                return true;
            }

            // Fallback môi trường web (không có Electron IPC)
            const m = raw.match(/https?:\/\/[^\s<>"']+/i);
            if (!m) {
                this.shopeeAttachError = 'Đường dẫn Shopee không hợp lệ.';
                return false;
            }
            const cleanUrl = m[0].replace(/[),.;!?]+$/, '');
            this._lastResolvedShopeeUrl = cleanUrl;
            this.shopeeAttachForm.rawUrl = cleanUrl;
            const idMatch =
                cleanUrl.match(/\/(?:product|opaanlp)\/(\d{4,})\/(\d{4,})/i) ||
                cleanUrl.match(/-i\.(\d{4,})\.(\d{4,})/i);
            if (idMatch) {
                this.shopeeAttachForm.shop_id = idMatch[1];
                this.shopeeAttachForm.item_id = idMatch[2];
                this.shopeeAttachForm.product_link = `https://shopee.vn/product/${idMatch[1]}/${idMatch[2]}`;
            } else {
                this.shopeeAttachForm.product_link = cleanUrl;
            }
            if (/(?:s\.shopee\.|shope\.ee|shp\.ee|an_redir|aff_sid)/i.test(cleanUrl)) {
                this.shopeeAttachForm.short_link = cleanUrl;
                this.shopeeAttachForm.offer_link = cleanUrl;
            }
            return true;
        } catch (err: any) {
            this.shopeeAttachError = err?.message || 'Lỗi khi lấy thông tin từ link Shopee.';
            return false;
        } finally {
            this.shopeeAttachResolving = false;
            this._cdr.markForCheck();
        }
    }

    async saveAttachedShopeeOffer(): Promise<void> {
        if (!this._ensureAffiliateAccess(true) || this.shopeeAttachSaving) return;
        const raw = String(this.shopeeAttachForm.rawUrl || '').trim();
        if (!raw) {
            this.shopeeAttachError = 'Vui lòng dán link Shopee trước khi lưu.';
            this._cdr.markForCheck();
            return;
        }

        if (raw !== this._lastResolvedShopeeUrl || (!this.shopeeAttachForm.product_name && !this.shopeeAttachForm.item_id)) {
            const ok = await this.resolveShopeeAttachLink(true);
            if (!ok && !this.shopeeAttachForm.product_link) {
                return;
            }
        }

        const urlMatch = raw.match(/https?:\/\/[^\s<>"']+/i);
        const fallbackUrl = urlMatch ? urlMatch[0].replace(/[),.;!?]+$/, '') : raw;
        const productLink =
            this.shopeeAttachForm.shop_id && this.shopeeAttachForm.item_id
                ? `https://shopee.vn/product/${this.shopeeAttachForm.shop_id}/${this.shopeeAttachForm.item_id}`
                : (this.shopeeAttachForm.product_link || fallbackUrl).trim();
        if (!/^https?:\/\//i.test(productLink)) {
            this.shopeeAttachError = 'Link Shopee không hợp lệ (cần bắt đầu bằng https://).';
            this._cdr.markForCheck();
            return;
        }

        const price = Math.max(0, Number(this.shopeeAttachForm.price) || 0);
        const commissionRate = Math.max(0, Number(this.shopeeAttachForm.commission_rate) || 0);
        const commissionAmount = price > 0 && commissionRate > 0 ? Math.round((price * commissionRate) / 100) : 0;
        const imageUrl = String(this.shopeeAttachForm.image_url || '').trim();
        const mergedImages = Array.isArray(this.shopeeAttachForm.images) ? [...this.shopeeAttachForm.images] : [];
        if (imageUrl && !mergedImages.includes(imageUrl)) {
            mergedImages.unshift(imageUrl);
        }
        const productName =
            String(this.shopeeAttachForm.product_name || '').trim() ||
            (this.shopeeAttachForm.item_id ? `Sản phẩm Shopee #${this.shopeeAttachForm.item_id}` : 'Sản phẩm Shopee');
        const cleanAffLink = (this.shopeeAttachForm.short_link || this.shopeeAttachForm.offer_link || '').trim();
        const finalId =
            this.shopeeAttachEditingId ||
            (this.shopeeAttachForm.shop_id && this.shopeeAttachForm.item_id
                ? `offer_${this.shopeeAttachForm.shop_id}_${this.shopeeAttachForm.item_id}`
                : this.shopeeAttachForm.item_id
                  ? `offer_${this.shopeeAttachForm.item_id}`
                  : `shopee_manual_${Date.now()}`);
        const nowIso = new Date().toISOString();

        const offerPayload: ShopeeOfferItem = {
            _id: finalId,
            id: finalId,
            item_id: this.shopeeAttachForm.item_id || '',
            shop_id: this.shopeeAttachForm.shop_id || '',
            product_name: productName,
            shop_name: String(this.shopeeAttachForm.shop_name || '').trim(),
            price,
            price_min: price,
            price_max: price,
            original_price: this.shopeeAttachForm.original_price || 0,
            commission_rate: commissionRate,
            commission_amount: commissionAmount,
            sales: this.shopeeAttachForm.sales || 0,
            rating_star: this.shopeeAttachForm.rating_star || 0,
            image_url: imageUrl || mergedImages[0] || '',
            images: mergedImages,
            attributes: Array.isArray(this.shopeeAttachForm.attributes) ? this.shopeeAttachForm.attributes : [],
            variations: Array.isArray(this.shopeeAttachForm.variations) ? this.shopeeAttachForm.variations : [],
            description: String(this.shopeeAttachForm.description || '').trim(),
            product_link: productLink,
            offer_link: cleanAffLink,
            short_link: cleanAffLink,
            offer_type: 'product_offer',
            source_url: this.shopeeAttachForm.source_url || productLink,
            syncedAt: nowIso,
            updatedAt: nowIso,
        };

        this.shopeeAttachSaving = true;
        this._cdr.markForCheck();

        try {
            const username = this._getActiveUsername();
            const isEditing = !!this.shopeeAttachEditingId;
            if (this._shopeeAttachRemovedImages.length > 0) {
                for (const ru of this._shopeeAttachRemovedImages) {
                    this._shopeeOffersService.markOfferImageRemoved(offerPayload, ru, username);
                }
            }
            await this._shopeeOffersService.syncSingleOfferDetails(offerPayload, username, {
                replaceImages: isEditing || this._shopeeAttachRemovedImages.length > 0,
            });
            this._toastr.success(
                isEditing
                    ? 'Đã cập nhật thông tin sản phẩm Shopee Offer!'
                    : 'Đã gắn link và lưu sản phẩm vào kho Shopee Offer!',
            );
            this.closeAttachShopeeLinkDialog();
            await this.loadShopeeOffers(true);
        } catch (err: any) {
            this.shopeeAttachError = err?.message || 'Lỗi khi lưu sản phẩm Shopee.';
        } finally {
            this.shopeeAttachSaving = false;
            this._cdr.markForCheck();
        }
    }

    // ── ĐỒNG BỘ SẢN PHẨM AFFILIATE LÊN WEBSITE BÁN HÀNG s.type.vn ──

    isOfferSyncedToStorefront(item: ShopeeOfferItem, platform: StorefrontPlatform): boolean {
        return this._storefrontSyncService.isProductSynced(item, platform);
    }

    getOfferStorefrontUrl(item: ShopeeOfferItem, platform: StorefrontPlatform): string | null {
        return this._storefrontSyncService.getProductPublicUrl(item, platform);
    }

    get storefrontDomainLabel(): string {
        return this._storefrontSyncService.extractDomainHost(this.storefrontBaseUrl) || 's.type.vn';
    }

    get enabledStorefronts(): Array<{ domain: string; baseUrl: string; syncKey: string }> {
        return this._storefrontSyncService.getEnabledStorefronts();
    }

    selectActiveStorefrontDomain(domain: string): void {
        const found = this.enabledStorefronts.find((item) => item.domain === domain);
        if (!found) return;
        const username = this._getActiveUsername();
        this._storefrontSyncService.saveConfig(found.baseUrl, found.syncKey, username);
        void this._storefrontSyncService.refreshStatus();
    }

    goToDomainStorefrontConfig(): void {
        this._router.navigate([], {
            relativeTo: this._activatedRoute,
            queryParams: { tab: 'domain' },
            queryParamsHandling: 'merge',
        });
    }

    openStorefrontUrl(url?: string | null): void {
        const target = url || this._storefrontSyncService.getConfig().baseUrl;
        if (!target) return;
        const electron: any = (window as any).electron;
        if (electron?.openExternal) {
            electron.openExternal(target);
        } else {
            window.open(target, '_blank', 'noopener,noreferrer');
        }
    }

    async toggleShopeeAvailabilityCheck(): Promise<void> {
        if (this.checkingShopeeAvailability) {
            this._storefrontSyncService.stopShopeeAvailabilityCheck();
            this.shopeeAvailabilityStatusText = 'Đang dừng sau lô hiện tại...';
            this._cdr.markForCheck();
            return;
        }
        this.checkingShopeeAvailability = true;
        this.shopeeAvailabilityStatusText = 'Đang lấy danh sách sản phẩm ưu tiên từ s.type.vn...';
        this._cdr.markForCheck();
        try {
            const res = await this._storefrontSyncService.runShopeeAvailabilityCheck({
                batchSize: 15,
                staleHours: 168,
                delayMs: 1200,
                maxItems: 300,
                onProgress: (st) => {
                    this._ngZone.run(() => {
                        this.shopeeAvailabilityStatusText = st.message;
                        this._cdr.markForCheck();
                    });
                },
            });
            this.shopeeAvailabilityStatusText = res.message;
            if (res.blocked) {
                this._toastr.warning(res.message);
            } else {
                this._toastr.success(res.message);
            }
        } catch (err: any) {
            const msg = err?.message || 'Lỗi kiểm tra ngầm trạng thái sản phẩm Shopee.';
            this.shopeeAvailabilityStatusText = msg;
            this._toastr.error(msg);
        } finally {
            this.checkingShopeeAvailability = false;
            this._cdr.markForCheck();
        }
    }

    async syncSingleOfferToStorefront(item: ShopeeOfferItem, platform: StorefrontPlatform): Promise<void> {
        const rowId = this.trackByOfferId(0, item);
        if (this.syncingStorefrontOfferId === rowId) return;
        this.syncingStorefrontOfferId = rowId;
        this._cdr.markForCheck();
        try {
            const username = this._getActiveUsername();
            const res = await this._storefrontSyncService.syncProducts([item], platform, username);
            const url = res.items?.[0]?.url;
            this._toastr.success(
                url
                    ? `Đã đồng bộ "${item.product_name}" lên s.type.vn!`
                    : 'Đã đồng bộ sản phẩm lên s.type.vn!'
            );
        } catch (err: any) {
            this._toastr.error(err?.message || 'Lỗi đồng bộ sản phẩm lên s.type.vn');
        } finally {
            this.syncingStorefrontOfferId = null;
            this._cdr.markForCheck();
        }
    }

    async removeOfferFromStorefront(item: ShopeeOfferItem, platform: StorefrontPlatform, event?: Event): Promise<void> {
        if (event) {
            event.stopPropagation();
            event.preventDefault();
        }
        const rowId = this.trackByOfferId(0, item);
        if (this.removingStorefrontOfferId === rowId) return;
        this.removingStorefrontOfferId = rowId;
        this._cdr.markForCheck();
        try {
            const stableId = this._storefrontSyncService.buildStableProductId(item, platform);
            await this._storefrontSyncService.deleteProduct(stableId);
            this._toastr.info('Đã gỡ sản phẩm khỏi s.type.vn.');
        } catch (err: any) {
            this._toastr.error(err?.message || 'Không thể gỡ sản phẩm khỏi s.type.vn');
        } finally {
            this.removingStorefrontOfferId = null;
            this._cdr.markForCheck();
        }
    }

    get canSyncActiveTabToStorefront(): boolean {
        const hasShopee = this.offerTotalDocs > 0 || this.shopeeOffers.length > 0;
        const hasLazada = this.lazadaOfferTotalDocs > 0 || this.lazadaOffers.length > 0;
        const hasTiktok = this.tiktokOfferTotalDocs > 0 || this.tiktokOffers.length > 0;
        if (this.selectedAffiliateTabIndex === 2) {
            return hasTiktok;
        }
        if (this.selectedAffiliateTabIndex === 1) {
            return hasLazada;
        }
        return hasShopee;
    }

    get storefrontUploadTooltip(): string {
        const host = this.storefrontDomainLabel;
        if (this.selectedAffiliateTabIndex === 2) {
            return `Đẩy toàn bộ sản phẩm TikTok Shop lên gian hàng ${host}`;
        }
        if (this.selectedAffiliateTabIndex === 1) {
            return `Đẩy toàn bộ sản phẩm Lazada trong kho lên gian hàng ${host}`;
        }
        return `Đẩy toàn bộ sản phẩm Shopee trong kho lên gian hàng ${host}`;
    }

    async syncActiveTabOffersToStorefront(): Promise<void> {
        if (this.selectedAffiliateTabIndex === 2) {
            await this.syncAllOffersToStorefront('tiktok');
            return;
        }
        if (this.selectedAffiliateTabIndex === 1) {
            await this.syncAllOffersToStorefront('lazada');
            return;
        }
        await this.syncAllOffersToStorefront('shopee');
    }

    async syncAllOffersToStorefront(platform: 'shopee' | 'tiktok' | 'lazada'): Promise<void> {
        if (this.syncingStorefrontAllPlatform) return;
        this.syncingStorefrontAllPlatform = platform;
        this.syncingStorefrontProgressText = 'Đang chuẩn bị...';
        this._cdr.markForCheck();
        try {
            const username = this._getActiveUsername();
            let list: ShopeeOfferItem[] = [];

            if (platform === 'tiktok') {
                list = Array.isArray(this.tiktokOffers) ? [...this.tiktokOffers] : [];
                if (list.length === 0) {
                    const electron: any = (window as any).electron;
                    if (electron?.invoke) {
                        const r = await electron.invoke('list-local-tiktok-offers', { username }).catch(() => null);
                        list = Array.isArray(r?.items) ? r.items : (Array.isArray(r?.data) ? r.data : []);
                    }
                }
            }

            const platformLabel = platform === 'tiktok' ? 'TikTok Shop' : platform === 'lazada' ? 'Lazada' : 'Shopee';

            if (platform === 'shopee' || platform === 'lazada') {
                const initialTotal = platform === 'lazada' ? (this.lazadaOfferTotalDocs || 0) : (this.offerTotalDocs || 0);
                this.syncingStorefrontProgressText = initialTotal > 0
                    ? `Đang đẩy 0/${initialTotal} SP...`
                    : 'Đang đọc kho...';
                this._cdr.markForCheck();
                this._toastr.info(`Đang đồng bộ toàn bộ sản phẩm ${platformLabel} lên ${this.storefrontDomainLabel}...`);

                const remoteStatus = platform === 'shopee'
                    ? await this._storefrontSyncService.refreshStatus().catch(() => null)
                    : null;
                const resetShopeeCp = Boolean(
                    platform === 'shopee' && remoteStatus?.connected && (remoteStatus.productCount || 0) === 0,
                );

                const streamRes = await this._storefrontSyncService.syncProductsStream(
                    (onPage, startAfterId) =>
                        platform === 'lazada'
                            ? this._lazadaOffersService.forEachOfferPage(username, onPage, { pageSize: 500 })
                            : this._shopeeOffersService.forEachOfferPage(username, onPage, {
                                  pageSize: 500,
                                  startAfterId,
                              }),
                    platform,
                    username,
                    (done, total) => {
                        this.syncingStorefrontProgressText = `Đang đẩy ${done}/${total || '?'} SP...`;
                        this._cdr.markForCheck();
                    },
                    platform === 'shopee'
                        ? {
                              initialTotal,
                              useCheckpoint: true,
                              resetCheckpoint: resetShopeeCp,
                              getLiveTotal: () => this._shopeeOffersService.currentState.totalInDb || 0,
                              followWhile: () => this._shopeeOffersService.currentState.isSyncing,
                              followEventName: 'shopee-offers-synced',
                              forEachUpdatedSince: (cursor, onPage) =>
                                  this._shopeeOffersService.forEachOffersUpdatedSince(username, cursor, onPage, {
                                      pageSize: 500,
                                  }),
                          }
                        : { initialTotal },
                );

                if (streamRes.mode === 'delta' && streamRes.syncedCount === 0) {
                    this._toastr.success(`Đã cập nhật đầy đủ sản phẩm ${platformLabel} mới nhất trên ${this.storefrontDomainLabel}!`);
                    return;
                }

                if (streamRes.readCount === 0 && streamRes.mode === 'full') {
                    const cached = platform === 'lazada' ? this.lazadaOffers : this.shopeeOffers;
                    if (cached.length === 0) {
                        this._toastr.warning(`Chưa có sản phẩm ${platformLabel} nào để đồng bộ lên ${this.storefrontDomainLabel}.`);
                        return;
                    }
                    const fallbackRes = await this._storefrontSyncService.syncProducts([...cached], platform, username, (done, total) => {
                        this.syncingStorefrontProgressText = `Đang đẩy ${done}/${total} SP...`;
                        this._cdr.markForCheck();
                    });
                    this._toastr.success(`Đã đồng bộ thành công toàn bộ ${fallbackRes.syncedCount} sản phẩm lên ${this.storefrontDomainLabel}!`);
                    return;
                }

                this._toastr.success(`Đã đồng bộ thành công toàn bộ ${streamRes.syncedCount} sản phẩm lên ${this.storefrontDomainLabel}!`);
                return;
            }

            if (!list.length) {
                this._toastr.warning(`Chưa có sản phẩm ${platformLabel} nào để đồng bộ lên ${this.storefrontDomainLabel}.`);
                return;
            }

            this.syncingStorefrontProgressText = `Đang đẩy 0/${list.length} SP...`;
            this._cdr.markForCheck();
            this._toastr.info(`Đang đồng bộ toàn bộ ${list.length} sản phẩm ${platformLabel} lên ${this.storefrontDomainLabel}...`);
            const res = await this._storefrontSyncService.syncProducts(list, platform, username, (done, total) => {
                this.syncingStorefrontProgressText = `Đang đẩy ${done}/${total} SP...`;
                this._cdr.markForCheck();
            });
            this._toastr.success(`Đã đồng bộ thành công toàn bộ ${res.syncedCount} sản phẩm lên ${this.storefrontDomainLabel}!`);
        } catch (err: any) {
            this._toastr.error(err?.message || `Lỗi đồng bộ hàng loạt lên ${this.storefrontDomainLabel}`);
        } finally {
            this.syncingStorefrontAllPlatform = null;
            this.syncingStorefrontProgressText = '';
            this._cdr.markForCheck();
        }
    }

    // -------------------------------------------------------------------------
    // LAZADA AFFILIATE: KHO SẢN PHẨM, GẮN LINK & ĐỒNG BỘ (LOGIC GIỐNG SHOPEE)
    // -------------------------------------------------------------------------

    async loadLazadaOfferCategories(): Promise<void> {
        this.lazadaOfferCategoriesLoading = true;
        this._cdr.markForCheck();
        try {
            const username = this._getActiveUsername();
            const cats = await this._lazadaOffersService.listLocalOfferCategories(username);
            const list = Array.isArray(cats) ? cats : [];
            const uncategorizedCount = await this._lazadaOffersService.countLocalUncategorizedOffers(username);
            this.lazadaOfferCategories = uncategorizedCount > 0
                ? [...list, { id: this.lazadaUncategorizedValue, name: 'Chưa phân loại', count: uncategorizedCount }]
                : list;
        } catch (_) {
            this.lazadaOfferCategories = [];
        } finally {
            this.lazadaOfferCategoriesLoading = false;
            this._cdr.markForCheck();
        }
    }

    getLazadaOfferCategoryFilter(): { categoryId: string; categoryName: string; uncategorized: boolean } {
        const selected = String(this.lazadaOfferCategory || '');
        if (!selected) return { categoryId: '', categoryName: '', uncategorized: false };
        if (selected === this.lazadaUncategorizedValue) {
            return { categoryId: '', categoryName: '', uncategorized: true };
        }
        const found = (this.lazadaOfferCategories || []).find((c) => String(c?.id || '') === selected);
        if (found) return { categoryId: String(found.id || ''), categoryName: '', uncategorized: false };
        return { categoryId: '', categoryName: selected, uncategorized: false };
    }

    onLazadaOfferCategoryChange(): void {
        this.loadLazadaOffers(true);
    }

    async loadLazadaOffers(reset = true): Promise<void> {
        if (!this._ensureAffiliateAccess(false)) {
            this.lazadaOffers = [];
            this.lazadaOfferTotalDocs = 0;
            this._cdr.markForCheck();
            return;
        }
        if (reset) {
            this.lazadaOfferPage = 0;
            this.lazadaOfferLoading = true;
            this.lazadaOfferLoadingMore = false;
        } else {
            if (this.lazadaOfferLoading || this.lazadaOfferLoadingMore || !this.hasMoreLazadaOffers) return;
            this.lazadaOfferLoadingMore = true;
        }
        this._cdr.markForCheck();

        try {
            const username = this._getActiveUsername();
            if (this.lazadaOfferSortBy === 'livestream_in_progress') {
                const allDocs = await this._lazadaOffersService.listAllOffers(username);
                const kw = (this.lazadaOfferKeyword || '').trim().toLowerCase();
                const liveLazadaCat = this.getLazadaOfferCategoryFilter();
                const filtered = allDocs.filter((it) => {
                    if (!this.hasLivestreamDraft(it)) return false;
                    if (liveLazadaCat.uncategorized || liveLazadaCat.categoryId || liveLazadaCat.categoryName) {
                        const pid = String((it as any).category_id || '').trim();
                        const pname = String((it as any).category_name || '').trim();
                        const catMatched = liveLazadaCat.uncategorized
                            ? !pid && !pname
                            : (liveLazadaCat.categoryId && pid === liveLazadaCat.categoryId) ||
                              (liveLazadaCat.categoryName && pname === liveLazadaCat.categoryName);
                        if (!catMatched) return false;
                    }
                    if (!kw) return true;
                    return (
                        String(it.product_name || '').toLowerCase().includes(kw) ||
                        String(it.shop_name || '').toLowerCase().includes(kw) ||
                        String(it.item_id || '').includes(kw)
                    );
                });
                this.lazadaOffers = filtered;
                this.lazadaOfferTotalDocs = filtered.length;
            } else {
                const lazadaCat = this.getLazadaOfferCategoryFilter();
                const res = await this._lazadaOffersService.listOffers({
                    username,
                    keyword: this.lazadaOfferKeyword,
                    categoryId: lazadaCat.categoryId,
                    categoryName: lazadaCat.categoryName,
                    uncategorized: lazadaCat.uncategorized,
                    sortBy: this.lazadaOfferSortBy,
                    pageNumber: this.lazadaOfferPage,
                    size: this.offerPageSize,
                });
                const nextDocs = Array.isArray(res.docs) ? res.docs : [];
                if (reset) {
                    this.lazadaOffers = nextDocs;
                    this.lazadaOfferViewport?.scrollToOffset(0);
                } else {
                    const seen = new Set(this.lazadaOffers.map((d) => this.trackByOfferId(0, d)));
                    const appended = nextDocs.filter((d) => !seen.has(this.trackByOfferId(0, d)));
                    this.lazadaOffers = [...this.lazadaOffers, ...appended];
                }
                this.lazadaOfferTotalDocs = Number(res.totalDocs) || this.lazadaOffers.length;
                if (nextDocs.length > 0) {
                    this.lazadaOfferPage += 1;
                }
            }
        } catch (err) {
            console.warn('[Affiliate] Lỗi tải kho Lazada:', err);
        } finally {
            this.lazadaOfferLoading = false;
            this.lazadaOfferLoadingMore = false;
            this._cdr.markForCheck();
        }
    }

    onLazadaOffersViewportScroll(event?: Event): void {
        if (!this.hasMoreLazadaOffers || this.lazadaOfferLoading || this.lazadaOfferLoadingMore) return;
        const el = event?.target as HTMLElement | undefined;
        if (!el) return;
        const remaining = el.scrollHeight - (el.scrollTop + el.clientHeight);
        if (remaining <= this.offerRowHeight * 4) {
            this.loadLazadaOffers(false);
        }
    }

    onLazadaOffersScrolled(): void {
        if (!this.hasMoreLazadaOffers || this.lazadaOfferLoading || this.lazadaOfferLoadingMore || !this.lazadaOfferViewport) {
            return;
        }
        const range = this.lazadaOfferViewport.getRenderedRange();
        if (range.end >= this.lazadaOffers.length - 8) {
            this.loadLazadaOffers(false);
        }
    }

    isRealLazadaAffiliateLink(item: ShopeeOfferItem): boolean {
        return !!this._lazadaOffersService.getBestAffiliateLink(item);
    }

    getLazadaOfferAffiliateLink(item: ShopeeOfferItem): string {
        return this._lazadaOffersService.getBestAffiliateLink(item) || item.offer_link || item.product_link || '';
    }

    private _getCurrentLazadaApiConfig() {
        return this._lazadaOffersService.getApiConfig(this.affiliateForm?.value || {});
    }

    async copyLazadaOfferLink(item: ShopeeOfferItem): Promise<void> {
        if (!this._ensureAffiliateAccess(true)) return;
        const existingReal = this._lazadaOffersService.getBestAffiliateLink(item);
        if (existingReal) {
            this._clipboard.copy(existingReal);
            this._toastr.success(`Đã sao chép link Affiliate Lazada: ${existingReal}`);
            return;
        }

        const cfg = this._getCurrentLazadaApiConfig();
        if (this._lazadaOffersService.hasApiCredentials(cfg)) {
            const key = this.trackByOfferId(0, item);
            if (this.generatingLazadaLinkOfferId === key) return;
            this.generatingLazadaLinkOfferId = key;
            this._cdr.markForCheck();
            try {
                const res = await this._lazadaOffersService.generateAffiliateLinks([item], {
                    configOverride: cfg,
                    persist: true,
                    username: this._getActiveUsername(),
                });
                const generated = this._lazadaOffersService.getBestAffiliateLink(item);
                if (generated) {
                    this._clipboard.copy(generated);
                    this._toastr.success(`Đã tạo & sao chép link Affiliate Lazada: ${generated}`);
                    this._cdr.markForCheck();
                    return;
                }
                if (res.error) {
                    this._toastr.warning(res.error);
                }
            } finally {
                this.generatingLazadaLinkOfferId = null;
                this._cdr.markForCheck();
            }
        }

        const link = this.getLazadaOfferAffiliateLink(item);
        if (!link) {
            this._toastr.warning('Sản phẩm này chưa có link Lazada.');
            return;
        }
        this._clipboard.copy(link);
        this._toastr.success(`Đã sao chép link Lazada: ${link}`);
    }

    openLazadaOfferLink(item: ShopeeOfferItem): void {
        if (!this._ensureAffiliateAccess(true)) return;
        const link = this.getLazadaOfferAffiliateLink(item);
        if (!link) return;
        window.dispatchEvent(
            new CustomEvent('open-web-tool', {
                detail: {
                    name: item.product_name || 'Lazada Affiliate',
                    url: link,
                },
            }),
        );
    }

    openLazadaLivestreamDialog(item: ShopeeOfferItem): void {
        const ctaTpl =
            this.affiliateForm?.get('lazadaCtaTemplate')?.value ||
            'Săn deal Lazada giá hời tại đây: {link}';
        this.openLivestreamScriptDialog(item, { ctaTemplate: ctaTpl });
    }

    stopLazadaOfferSync(): void {
        if (!this._ensureAffiliateAccess(true)) return;
        this._lazadaOffersService.stopSync(!!this.lazadaSyncState?.stopping);
    }

    restartLazadaOfferSync(): void {
        if (!this._ensureAffiliateAccess(true)) return;
        const cfg = this._getCurrentLazadaApiConfig();
        if (this._lazadaOffersService.hasApiCredentials(cfg)) {
            this._lazadaOffersService.restartSyncFromOpenApi(cfg);
            return;
        }
        const wv = this._lazadaOffersService.findLazadaAffiliateWebview();
        if (wv && typeof wv.executeJavaScript === 'function') {
            this._lazadaOffersService.restartSyncFromWebview(wv);
            return;
        }
        this._lazadaOffersService.forceStopSync('', true);
        this.openWebToolsAndSyncLazadaOffers();
    }

    openWebToolsAndSyncLazadaOffers(): void {
        if (!this._ensureAffiliateAccess(true)) return;
        if (this.lazadaSyncState?.isSyncing) return;

        // Ưu tiên 1: Nếu đã cấu hình đủ LiteApp Key + LiteApp Secret + User Token -> đồng bộ trực tiếp qua Lazada Open API
        const cfg = this._getCurrentLazadaApiConfig();
        if (this._lazadaOffersService.hasApiCredentials(cfg)) {
            void this._lazadaOffersService.syncAllFromOpenApi(cfg);
            return;
        }

        window.dispatchEvent(
            new CustomEvent('open-web-tool', {
                detail: {
                    name: 'Lazada Affiliate',
                    url: 'https://adsense.lazada.vn/index.htm',
                },
            }),
        );

        const startedAt = Date.now();
        const tryStartSync = () => {
            if (this.lazadaSyncState?.isSyncing) return;
            const wv = this._lazadaOffersService.findLazadaAffiliateWebview();
            if (wv && typeof wv.executeJavaScript === 'function') {
                let loading = false;
                try {
                    loading = typeof wv.isLoading === 'function' ? !!wv.isLoading() : false;
                } catch (_) {}
                if (!loading) {
                    setTimeout(() => {
                        if (!this.lazadaSyncState?.isSyncing) {
                            this._lazadaOffersService.syncAllFromWebview(wv);
                        }
                    }, 700);
                    return;
                }
            }
            if (Date.now() - startedAt < 12000) {
                setTimeout(tryStartSync, 450);
            } else {
                this._toastr.info(
                    'Đã mở trang Lazada Affiliate trên Web Tools. Sau khi đăng nhập và mở danh sách sản phẩm, hãy bấm nút "Đồng bộ Lazada" trên thanh tiêu đề Web Tools.',
                    'Đồng bộ Lazada Affiliate',
                    { timeOut: 7000 },
                );
            }
        };
        setTimeout(tryStartSync, 600);
    }

    async deleteLazadaOffer(item: ShopeeOfferItem): Promise<void> {
        if (!this._ensureAffiliateAccess(true)) return;
        const id = item?._id || item?.id || '';
        if (!id || this.deletingLazadaOfferId) return;
        this.deletingLazadaOfferId = id;
        this._cdr.markForCheck();
        try {
            const username = this._getActiveUsername();
            await this._lazadaOffersService.deleteOffer(id, username);
            this.lazadaOffers = this.lazadaOffers.filter((it) => (it._id || it.id) !== id);
            this.lazadaOfferTotalDocs = Math.max(0, this.lazadaOfferTotalDocs - 1);
            this._toastr.success('Đã xóa sản phẩm khỏi kho Lazada.');
        } catch (err: any) {
            this._toastr.error(err?.message || 'Không thể xóa sản phẩm Lazada.');
        } finally {
            this.deletingLazadaOfferId = null;
            this._cdr.markForCheck();
        }
    }

    async reloadLazadaOfferData(item: ShopeeOfferItem): Promise<void> {
        if (!this._ensureAffiliateAccess(true)) return;
        const id = item?._id || item?.id || '';
        if (!id || this.reloadingLazadaOfferId) return;
        this.openAttachLazadaLinkDialog(item);
        setTimeout(() => {
            this.resolveLazadaAttachLink(false, true);
        }, 120);
    }

    openAttachLazadaLinkDialog(existingItem?: ShopeeOfferItem): void {
        if (!this._ensureAffiliateAccess(true)) return;
        this.lazadaAttachError = '';
        this.lazadaAttachResolving = false;
        this.lazadaAttachSaving = false;
        this.lazadaAttachNeedWebTools = false;
        this._autoOpenedLazadaWebToolsForUrl = '';
        this._lazadaAttachRemovedImages = [];
        this._stopLazadaAttachWebToolsCapture();

        if (existingItem) {
            this.lazadaAttachEditingId = existingItem._id || existingItem.id || null;
            const realAffLink = this._lazadaOffersService.getBestAffiliateLink(existingItem);
            const productLink =
                existingItem.product_link ||
                (existingItem.item_id ? `https://www.lazada.vn/products/i${existingItem.item_id}.html` : '');
            const displayUrl = realAffLink || productLink || existingItem.short_link || existingItem.offer_link || '';
            this._lastResolvedLazadaUrl = displayUrl;
            const existingImgs = Array.isArray(existingItem.images) ? [...existingItem.images] : [];
            if (existingItem.image_url && !existingImgs.includes(existingItem.image_url)) {
                existingImgs.unshift(existingItem.image_url);
            }
            this.lazadaAttachForm = {
                rawUrl: displayUrl,
                short_link: this._lazadaOffersService.isRealAffiliateLink(existingItem.short_link)
                    ? String(existingItem.short_link)
                    : realAffLink,
                offer_link: realAffLink || existingItem.offer_link || '',
                product_link: productLink,
                source_url: existingItem.source_url || '',
                item_id: existingItem.item_id || '',
                shop_id: existingItem.shop_id || '',
                product_name: existingItem.product_name || '',
                shop_name: existingItem.shop_name || '',
                price: existingItem.price > 0 ? existingItem.price : null,
                original_price: existingItem.original_price || 0,
                sales: existingItem.sales || 0,
                rating_star: existingItem.rating_star || 0,
                commission_rate: existingItem.commission_rate > 0 ? existingItem.commission_rate : null,
                image_url: existingItem.image_url || existingImgs[0] || '',
                images: existingImgs,
                attributes: Array.isArray(existingItem.attributes) ? [...existingItem.attributes] : [],
                variations: Array.isArray(existingItem.variations) ? [...existingItem.variations] : [],
                description: existingItem.description || '',
            };
        } else {
            this.lazadaAttachEditingId = null;
            this._lastResolvedLazadaUrl = '';
            this.lazadaAttachForm = this._createEmptyShopeeAttachForm();
        }

        if (this.attachLazadaLinkDialog) {
            this._attachLazadaDialogRef = this._matDialog.open(this.attachLazadaLinkDialog, {
                width: '680px',
                maxWidth: '94vw',
                maxHeight: '88vh',
                panelClass: 'custom-dialog-bulk',
                autoFocus: true,
            });
            this._attachLazadaDialogRef.afterClosed().subscribe(() => {
                this._stopLazadaAttachWebToolsCapture();
                this._attachLazadaDialogRef = null;
            });
        }
        this._cdr.markForCheck();
    }

    closeAttachLazadaLinkDialog(): void {
        this._stopLazadaAttachWebToolsCapture();
        this._autoOpenedLazadaWebToolsForUrl = '';
        if (this._attachLazadaDialogRef) {
            this._attachLazadaDialogRef.close();
            this._attachLazadaDialogRef = null;
        }
    }

    private _stopLazadaAttachWebToolsCapture(): void {
        if (this._lazadaAttachPollTimer) {
            clearInterval(this._lazadaAttachPollTimer);
            this._lazadaAttachPollTimer = null;
        }
        this.lazadaAttachCapturingWebTools = false;
    }

    private _mergeLazadaAttachImages(newUrls: string[]): void {
        const list = Array.isArray(this.lazadaAttachForm.images) ? [...this.lazadaAttachForm.images] : [];
        const normKey = (u: string): string => this._lazadaOffersService.getImageDedupeKey(u);
        const existingKeys = new Set(list.map(normKey).filter(Boolean));
        const removedKeys = new Set(this._lazadaAttachRemovedImages.map(normKey).filter(Boolean));
        for (const raw of newUrls) {
            const u = String(raw || '').trim();
            if (!u || !/^https?:\/\//i.test(u)) continue;
            const k = normKey(u);
            if (!k || existingKeys.has(k) || removedKeys.has(k)) continue;
            existingKeys.add(k);
            list.push(u);
        }
        this.lazadaAttachForm.images = list.slice(0, 30);
        if (!this.lazadaAttachForm.image_url && this.lazadaAttachForm.images.length > 0) {
            this.lazadaAttachForm.image_url = this.lazadaAttachForm.images[0];
        }
    }

    removeLazadaAttachImage(index: number, event?: Event): void {
        event?.stopPropagation();
        if (!Array.isArray(this.lazadaAttachForm.images) || index < 0 || index >= this.lazadaAttachForm.images.length) {
            return;
        }
        const removedUrl = this.lazadaAttachForm.images[index];
        this.lazadaAttachForm.images = this.lazadaAttachForm.images.filter((_, idx) => idx !== index);
        if (removedUrl) {
            this._lazadaAttachRemovedImages.push(removedUrl);
        }
        if (this.lazadaAttachForm.image_url === removedUrl) {
            this.lazadaAttachForm.image_url = this.lazadaAttachForm.images[0] || '';
        }
        this._cdr.markForCheck();
    }

    onLazadaLinkPaste(): void {
        setTimeout(() => {
            this.onLazadaLinkAutoResolve();
        }, 60);
    }

    onLazadaLinkAutoResolve(): void {
        const raw = (this.lazadaAttachForm.rawUrl || '').trim();
        if (
            raw &&
            !this.lazadaAttachResolving &&
            /https?:\/\/[^\s]*(?:lazada\.|lzd\.co)/i.test(raw) &&
            raw !== this._lastResolvedLazadaUrl
        ) {
            this.resolveLazadaAttachLink();
        }
    }

    private _buildLazadaWebToolsReadScript(): string {
        return `
            (function () {
                try {
                    var href = String(location.href || '');
                    var bodyText = ((document.body && document.body.innerText) || '').slice(0, 1500);
                    if (/slide to verify|trượt để xác minh|captcha|punish/i.test(href + ' ' + bodyText)) {
                        return { ready: false, waitingAuth: true };
                    }
                    var parsePrice = function (raw) {
                        if (typeof raw === 'number') return isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
                        var s = String(raw || '').trim();
                        if (!s) return 0;
                        s = s.replace(/[^\\d.,]/g, '');
                        if (/^\\d{1,3}(?:\\.\\d{3})+$/.test(s)) return parseInt(s.replace(/\\./g, ''), 10) || 0;
                        if (/^\\d{1,3}(?:,\\d{3})+$/.test(s)) return parseInt(s.replace(/,/g, ''), 10) || 0;
                        var n = parseFloat(s.replace(/,/g, ''));
                        return isFinite(n) && n > 0 ? Math.round(n) : 0;
                    };
                    var normImg = function (raw) {
                        if (!raw || typeof raw !== 'string') return '';
                        var s = raw.trim();
                        if (!s || s.startsWith('data:') || s.startsWith('blob:')) return '';
                        if (s.startsWith('//')) s = 'https:' + s;
                        if (!/^https?:\\/\\//i.test(s)) return '';
                        if (/(?:avatar|logo|icon|badge|flag|placeholder|favicon)/i.test(s)) return '';
                        return s.replace(/_\\d+x\\d+q\\d+\\.(?:jpg|jpeg|png|webp)(?:_\\.webp)?$/i, '.jpg');
                    };
                    var images = [];
                    var imgSeen = {};
                    var pushImg = function (u) {
                        var nu = normImg(u);
                        if (nu && !imgSeen[nu]) { imgSeen[nu] = true; images.push(nu); }
                    };

                    var prodName = '';
                    var shopName = '';
                    var price = 0;
                    var originalPrice = 0;
                    var ratingStar = 0;
                    var desc = '';
                    var attrs = [];
                    var variations = [];
                    var itemId = '';
                    var mId = href.match(/-i(\\d{5,})(?:-s\\d+)?/i) || href.match(/\\/i(\\d{5,})/i);
                    if (mId) itemId = mId[1];

                    // 1. Đọc JSON-LD Product (Lazada PDP luôn nhúng khá chuẩn)
                    var ldScripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
                    ldScripts.forEach(function (sc) {
                        try {
                            var obj = JSON.parse(sc.textContent || '{}');
                            var list = Array.isArray(obj) ? obj : [obj];
                            list.forEach(function (entry) {
                                if (!entry || typeof entry !== 'object') return;
                                if (entry['@type'] === 'Product') {
                                    if (!prodName && entry.name) prodName = String(entry.name).trim();
                                    if (!desc && entry.description) desc = String(entry.description).trim();
                                    if (entry.image) {
                                        if (Array.isArray(entry.image)) entry.image.forEach(pushImg);
                                        else if (typeof entry.image === 'string') pushImg(entry.image);
                                    }
                                    if (entry.brand && entry.brand.name && !shopName) shopName = String(entry.brand.name).trim();
                                    if (entry.offers) {
                                        var off = Array.isArray(entry.offers) ? entry.offers[0] : entry.offers;
                                        if (off) {
                                            var p = parsePrice(off.price || off.lowPrice);
                                            if (p > 0 && !price) price = p;
                                            if (off.seller && off.seller.name) shopName = String(off.seller.name).trim();
                                        }
                                    }
                                    if (entry.aggregateRating && entry.aggregateRating.ratingValue) {
                                        ratingStar = Number(Number(entry.aggregateRating.ratingValue).toFixed(2)) || 0;
                                    }
                                }
                            });
                        } catch (_) {}
                    });

                    // 2. Đọc DOM Lazada PDP
                    var h1 = document.querySelector('h1.pdp-mod-product-badge-title, h1');
                    if (!prodName && h1 && h1.innerText) prodName = h1.innerText.trim();
                    var metaTitle = document.querySelector('meta[property="og:title"]');
                    if (!prodName && metaTitle) prodName = (metaTitle.getAttribute('content') || '').replace(/\\s*\\|\\s*Lazada.*$/i, '').trim();
                    var metaImg = document.querySelector('meta[property="og:image"]');
                    if (metaImg) pushImg(metaImg.getAttribute('content') || '');

                    var priceEl = document.querySelector('.pdp-price_type_normal, .pdp-product-price span, [class*="pdp-price"]');
                    if (!price && priceEl) price = parsePrice(priceEl.innerText || '');
                    var origPriceEl = document.querySelector('.pdp-price_type_deleted');
                    if (!originalPrice && origPriceEl) originalPrice = parsePrice(origPriceEl.innerText || '');
                    var shopEl = document.querySelector('.seller-name__detail-name, .pdp-link_theme_black.seller-name__detail-name');
                    if (!shopName && shopEl) shopName = (shopEl.innerText || '').trim();

                    Array.from(document.querySelectorAll('.item-gallery__thumbnail-image, .pdp-mod-common-image img, img[src*="slatic.net"], img[src*="lazcdn.com"]')).forEach(function (img) {
                        var src = img.currentSrc || img.src || img.getAttribute('data-src') || '';
                        if (src && (img.naturalWidth === 0 || img.naturalWidth >= 120)) pushImg(src);
                    });

                    var specItems = Array.from(document.querySelectorAll('.pdp-mod-specification .key-li'));
                    specItems.forEach(function (li) {
                        var k = li.querySelector('.key-title');
                        var v = li.querySelector('.key-value');
                        if (k && v && k.innerText && v.innerText) {
                            attrs.push({ name: k.innerText.trim(), value: v.innerText.trim() });
                        }
                    });

                    var ready = Boolean((prodName && prodName.length >= 4) && (images.length > 0 || price > 0));
                    return {
                        ready: ready,
                        waitingAuth: false,
                        href: href,
                        item_id: itemId,
                        product_name: prodName,
                        shop_name: shopName,
                        price: price,
                        original_price: originalPrice,
                        rating_star: ratingStar,
                        image_url: images[0] || '',
                        images: images.slice(0, 20),
                        attributes: attrs.slice(0, 30),
                        variations: variations,
                        description: desc.slice(0, 6000),
                    };
                } catch (e) {
                    return { ready: false, error: String((e && e.message) || e) };
                }
            })();
        `;
    }

    async resolveLazadaAttachLink(silent = false, forceRefresh = false): Promise<void> {
        const rawUrl = (this.lazadaAttachForm.rawUrl || '').trim();
        if (!rawUrl) {
            if (!silent) this.lazadaAttachError = 'Vui lòng dán link Affiliate hoặc link sản phẩm Lazada.';
            this._cdr.markForCheck();
            return;
        }
        this.lazadaAttachError = '';
        this.lazadaAttachResolving = true;
        this._cdr.markForCheck();

        try {
            const electron: any = (window as any).electron;
            const cfg = this._getCurrentLazadaApiConfig();
            let resolved: any = null;
            let resolvedFromApi = false;
            if (electron?.resolveLazadaAffiliateLink || electron?.invoke) {
                const payload = {
                    url: rawUrl,
                    appKey: cfg.lazadaAppKey,
                    appSecret: cfg.lazadaAppSecret,
                    userToken: cfg.lazadaUserToken,
                    subAffId: cfg.lazadaTrackingId,
                };
                const res = electron.resolveLazadaAffiliateLink
                    ? await electron.resolveLazadaAffiliateLink(payload)
                    : await electron.invoke('resolve-lazada-affiliate-link', payload);
                if (!res?.success) {
                    this.lazadaAttachError = res?.error || 'Không thể phân tích link Lazada.';
                    return;
                }
                resolved = res.data;
                resolvedFromApi = !!res.fromApi;
            } else {
                const isAff = this._lazadaOffersService.isRealAffiliateLink(rawUrl);
                resolved = {
                    product_link: rawUrl,
                    offer_link: isAff ? rawUrl : '',
                    short_link: isAff ? rawUrl : '',
                    source_url: rawUrl,
                };
            }

            if (resolved) {
                this._lastResolvedLazadaUrl = rawUrl;
                if (resolved.item_id) this.lazadaAttachForm.item_id = resolved.item_id;
                if (resolved.shop_id) this.lazadaAttachForm.shop_id = resolved.shop_id;
                if (resolved.product_link) this.lazadaAttachForm.product_link = resolved.product_link;
                if (resolved.short_link) this.lazadaAttachForm.short_link = resolved.short_link;
                if (resolved.offer_link) this.lazadaAttachForm.offer_link = resolved.offer_link;
                if (resolved.source_url) this.lazadaAttachForm.source_url = resolved.source_url;
                if (resolved.product_name && (forceRefresh || !this.lazadaAttachForm.product_name)) {
                    this.lazadaAttachForm.product_name = resolved.product_name;
                }
                if (resolved.shop_name && (forceRefresh || !this.lazadaAttachForm.shop_name)) {
                    this.lazadaAttachForm.shop_name = resolved.shop_name;
                }
                if (Number(resolved.price) > 0 && (forceRefresh || !this.lazadaAttachForm.price)) {
                    this.lazadaAttachForm.price = Number(resolved.price);
                }
                if (Number(resolved.commission_rate) > 0 && (forceRefresh || !this.lazadaAttachForm.commission_rate)) {
                    this.lazadaAttachForm.commission_rate = Number(resolved.commission_rate);
                }
                if (Number(resolved.sales) > 0) {
                    this.lazadaAttachForm.sales = Number(resolved.sales);
                }
                if (Array.isArray(resolved.images) && resolved.images.length > 0) {
                    if (forceRefresh) {
                        this.lazadaAttachForm.images = [];
                        this.lazadaAttachForm.image_url = '';
                    }
                    this._mergeLazadaAttachImages(resolved.images);
                } else if (resolved.image_url) {
                    this._mergeLazadaAttachImages([resolved.image_url]);
                }
            }

            const hasBasicDetail =
                Boolean(this.lazadaAttachForm.image_url) &&
                Number(this.lazadaAttachForm.price) > 0 &&
                this.lazadaAttachForm.images.length > 0;
            const needsDetail = resolvedFromApi ? !hasBasicDetail : forceRefresh || !hasBasicDetail;
            if (resolvedFromApi && !needsDetail && !silent) {
                this._toastr.success('Đã lấy thông tin sản phẩm từ Lazada Affiliate Open API.');
            } else if (needsDetail && (forceRefresh || this._autoOpenedLazadaWebToolsForUrl !== rawUrl)) {
                this._autoOpenedLazadaWebToolsForUrl = rawUrl;
                this.captureLazadaAttachFromWebTools(silent, forceRefresh);
            }
        } catch (err: any) {
            this.lazadaAttachError = err?.message || 'Lỗi khi phân tích link Lazada.';
        } finally {
            this.lazadaAttachResolving = false;
            this._cdr.markForCheck();
        }
    }

    captureLazadaAttachFromWebTools(silent = false, replaceExisting = false): void {
        const targetUrl =
            this.lazadaAttachForm.product_link ||
            this.lazadaAttachForm.short_link ||
            this.lazadaAttachForm.rawUrl ||
            '';
        if (!targetUrl.trim()) return;

        this._stopLazadaAttachWebToolsCapture();
        this.lazadaAttachCapturingWebTools = true;
        this.lazadaAttachNeedWebTools = false;
        this._cdr.markForCheck();

        window.dispatchEvent(
            new CustomEvent('open-web-tool', {
                detail: {
                    name: 'Lazada Product',
                    url: targetUrl.trim(),
                },
            }),
        );

        const startedAt = Date.now();
        const readScript = this._buildLazadaWebToolsReadScript();

        this._lazadaAttachPollTimer = setInterval(async () => {
            if (!this._attachLazadaDialogRef) {
                this._stopLazadaAttachWebToolsCapture();
                return;
            }
            if (Date.now() - startedAt > 35000) {
                this._stopLazadaAttachWebToolsCapture();
                this.lazadaAttachNeedWebTools = true;
                this._cdr.markForCheck();
                return;
            }

            const wv = this._lazadaOffersService.findLazadaAffiliateWebview();
            if (!wv || typeof wv.executeJavaScript !== 'function') return;
            try {
                const data: any = await wv.executeJavaScript(readScript, true);
                if (!data || !data.ready) return;

                if (data.item_id) this.lazadaAttachForm.item_id = data.item_id;
                if (data.product_name && (replaceExisting || !this.lazadaAttachForm.product_name || this.lazadaAttachForm.product_name.startsWith('Sản phẩm Lazada'))) {
                    this.lazadaAttachForm.product_name = data.product_name;
                }
                if (data.shop_name && (replaceExisting || !this.lazadaAttachForm.shop_name)) {
                    this.lazadaAttachForm.shop_name = data.shop_name;
                }
                if (data.price > 0 && (replaceExisting || !this.lazadaAttachForm.price)) {
                    this.lazadaAttachForm.price = data.price;
                }
                if (data.original_price > 0) this.lazadaAttachForm.original_price = data.original_price;
                if (data.rating_star > 0) this.lazadaAttachForm.rating_star = data.rating_star;
                if (Array.isArray(data.images) && data.images.length > 0) {
                    if (replaceExisting) {
                        this.lazadaAttachForm.images = [];
                        this.lazadaAttachForm.image_url = '';
                    }
                    this._mergeLazadaAttachImages(data.images);
                }
                if (Array.isArray(data.attributes) && data.attributes.length > 0) {
                    this.lazadaAttachForm.attributes = data.attributes;
                }
                if (typeof data.description === 'string' && data.description.trim()) {
                    this.lazadaAttachForm.description = data.description.trim();
                }

                this._stopLazadaAttachWebToolsCapture();
                if (!silent) {
                    this._toastr.success('Đã lấy thông tin sản phẩm Lazada từ Web Tools.');
                }
                this._cdr.markForCheck();
            } catch (_) {}
        }, 1200);
    }

    async saveAttachedLazadaOffer(): Promise<void> {
        if (!this._ensureAffiliateAccess(true)) return;
        const rawUrl = (this.lazadaAttachForm.rawUrl || '').trim();
        if (!rawUrl) {
            this.lazadaAttachError = 'Vui lòng nhập link Lazada.';
            this._cdr.markForCheck();
            return;
        }
        this.lazadaAttachSaving = true;
        this.lazadaAttachError = '';
        this._cdr.markForCheck();

        try {
            const username = this._getActiveUsername();
            const isAffRaw = this._lazadaOffersService.isRealAffiliateLink(rawUrl);
            const shortLink = this.lazadaAttachForm.short_link || (isAffRaw ? rawUrl : '');
            const offerLink = this.lazadaAttachForm.offer_link || shortLink || rawUrl;
            const productLink = this.lazadaAttachForm.product_link || rawUrl;
            const price = Math.max(0, Number(this.lazadaAttachForm.price) || 0);
            const commRate = Math.max(0, Number(this.lazadaAttachForm.commission_rate) || 0);
            const commAmt = price > 0 && commRate > 0 ? Math.round((price * commRate) / 100) : 0;

            const images = Array.isArray(this.lazadaAttachForm.images) ? [...this.lazadaAttachForm.images] : [];
            const imageUrl = (this.lazadaAttachForm.image_url || '').trim() || images[0] || '';
            if (imageUrl && !images.includes(imageUrl)) images.unshift(imageUrl);

            const id =
                this.lazadaAttachEditingId ||
                (this.lazadaAttachForm.item_id
                    ? `lazada_${this.lazadaAttachForm.item_id}`
                    : `lazada_${Date.now()}`);

            const doc: ShopeeOfferItem = {
                _id: id,
                id,
                item_id: this.lazadaAttachForm.item_id || '',
                shop_id: this.lazadaAttachForm.shop_id || '',
                product_name:
                    (this.lazadaAttachForm.product_name || '').trim() ||
                    (this.lazadaAttachForm.item_id ? `Sản phẩm Lazada #${this.lazadaAttachForm.item_id}` : 'Sản phẩm Lazada'),
                shop_name: (this.lazadaAttachForm.shop_name || '').trim(),
                price,
                price_min: price,
                price_max: price,
                original_price: Math.max(0, Number(this.lazadaAttachForm.original_price) || 0),
                commission_rate: commRate,
                commission_amount: commAmt,
                sales: Math.max(0, Math.round(Number(this.lazadaAttachForm.sales) || 0)),
                rating_star: Math.max(0, Number(this.lazadaAttachForm.rating_star) || 0),
                image_url: imageUrl,
                images,
                attributes: Array.isArray(this.lazadaAttachForm.attributes) ? this.lazadaAttachForm.attributes : [],
                variations: Array.isArray(this.lazadaAttachForm.variations) ? this.lazadaAttachForm.variations : [],
                description: (this.lazadaAttachForm.description || '').trim(),
                product_link: productLink,
                offer_link: offerLink,
                short_link: shortLink,
                offer_type: 'lazada_affiliate',
                source_url: this.lazadaAttachForm.source_url || rawUrl,
                updatedAt: new Date().toISOString(),
            };

            const replaceImages = Boolean(this.lazadaAttachEditingId || this._lazadaAttachRemovedImages.length > 0);
            await this._lazadaOffersService.persistBatch([doc], username, doc.source_url, replaceImages);
            this._toastr.success(
                this.lazadaAttachEditingId
                    ? 'Đã cập nhật sản phẩm Lazada.'
                    : 'Đã lưu sản phẩm vào kho Lazada Affiliate.',
            );
            this.closeAttachLazadaLinkDialog();
            await this.loadLazadaOffers(true);
        } catch (err: any) {
            this.lazadaAttachError = err?.message || 'Không thể lưu sản phẩm Lazada.';
        } finally {
            this.lazadaAttachSaving = false;
            this._cdr.markForCheck();
        }
    }

    hasOfferMedia(item: Partial<ShopeeOfferItem> | null | undefined): boolean {
        return Boolean(String(item?.video_url || '').trim() || String(item?.preview_3d_url || '').trim());
    }

    get productMediaSummary(): string {
        const hasVid = Boolean(String(this.productMediaForm.video_url || '').trim());
        const has3d = Boolean(String(this.productMediaForm.preview_3d_url || '').trim());
        const platLabel =
            this.productMediaTargetPlatform === 'tiktok'
                ? 'TikTok'
                : this.productMediaTargetPlatform === 'lazada'
                  ? 'Lazada'
                  : 'Shopee';
        const parts = [platLabel];
        if (hasVid) parts.push('Video');
        if (has3d) parts.push('3D');
        if (!hasVid && !has3d) parts.push('Ẩn nút Video / 3D trên s.type.vn');
        return parts.join(' · ');
    }

    openProductMediaDialog(item: ShopeeOfferItem, platform: StorefrontPlatform): void {
        if (!item || !this.productMediaDialog) return;
        this.productMediaTargetItem = item;
        this.productMediaTargetPlatform = platform;
        this.productMediaError = '';
        this.productMediaForm = {
            video_url: String(item.video_url || '').trim(),
            preview_3d_url: String(item.preview_3d_url || '').trim(),
        };
        this._productMediaDialogRef = this._matDialog.open(this.productMediaDialog, {
            width: '680px',
            maxWidth: '94vw',
            maxHeight: '90vh',
            panelClass: 'custom-dialog-bulk',
            autoFocus: false,
        });
        this._productMediaDialogRef.afterClosed().subscribe(() => {
            this._productMediaDialogRef = null;
            this.productMediaTargetItem = null;
            this.productMediaError = '';
            this._cdr.markForCheck();
        });
        this._cdr.markForCheck();
    }

    closeProductMediaDialog(): void {
        if (this._productMediaDialogRef) {
            this._productMediaDialogRef.close();
            this._productMediaDialogRef = null;
        }
        this.productMediaTargetItem = null;
        this.productMediaError = '';
        this._cdr.markForCheck();
    }

    async saveProductMedia(): Promise<void> {
        const item = this.productMediaTargetItem;
        if (!item || this.productMediaSaving) return;
        const videoUrl = String(this.productMediaForm.video_url || '').trim();
        const preview3dUrl = String(this.productMediaForm.preview_3d_url || '').trim();
        const isValidUrl = (u: string) => !u || /^https?:\/\//i.test(u) || u.startsWith('/scene/');
        if (!isValidUrl(videoUrl)) {
            this.productMediaError = 'Link video YouTube / MP4 phải bắt đầu bằng http:// hoặc https://.';
            this._cdr.markForCheck();
            return;
        }
        if (!isValidUrl(preview3dUrl)) {
            this.productMediaError = 'Shortlink công cụ 3D phải bắt đầu bằng http://, https:// hoặc /scene/.';
            this._cdr.markForCheck();
            return;
        }
        this.productMediaSaving = true;
        this.productMediaError = '';
        this._cdr.markForCheck();
        try {
            const platform = this.productMediaTargetPlatform;
            const username = this._getActiveUsername();
            item.video_url = videoUrl;
            item.preview_3d_url = preview3dUrl;
            const stableId = this._storefrontSyncService.buildStableProductId(item, platform);
            const res = await this._storefrontSyncService.updateProductMedia(stableId, {
                video_url: videoUrl,
                preview_3d_url: preview3dUrl,
            });
            if (res.notFound) {
                await this._storefrontSyncService.syncProducts([item], platform, username);
            } else {
                await this._storefrontSyncService.refreshStatus();
            }
            this._toastr.success(
                videoUrl || preview3dUrl
                    ? `Đã gắn Video / 3D cho "${item.product_name}" lên s.type.vn!`
                    : `Đã gỡ Video / 3D khỏi "${item.product_name}".`
            );
            this.closeProductMediaDialog();
        } catch (err: any) {
            this.productMediaError = err?.message || 'Không thể lưu link Video / 3D.';
        } finally {
            this.productMediaSaving = false;
            this._cdr.markForCheck();
        }
    }

    ngOnDestroy(): void {
        this.closeProductMediaDialog();
        this.closeAttachShopeeLinkDialog();
        this.closeAttachLazadaLinkDialog();
        this.closeAttachTiktokLinkDialog();
        window.removeEventListener('shopee-offers-synced', this._onOffersSynced);
        window.removeEventListener('lazada-offers-synced', this._onLazadaOffersSynced);
        window.removeEventListener('tiktok-offers-updated', this._onTiktokOffersUpdated);
        this._unsubscribeAll.next(null);
        this._unsubscribeAll.complete();
    }
}

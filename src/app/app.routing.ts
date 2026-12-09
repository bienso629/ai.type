import { Route } from '@angular/router';
import { AuthGuard } from 'app/core/auth/guards/auth.guard';
import { NoAuthGuard } from 'app/core/auth/guards/noAuth.guard';
import { PermissionGuard } from 'app/core/auth/guards/permission.guard';
import { LayoutComponent } from 'app/layout/layout.component';
import { InitialDataResolver } from 'app/app.resolvers';

// @formatter:off
/* eslint-disable max-len */
/* eslint-disable @typescript-eslint/explicit-function-return-type */
export const appRoutes: Route[] = [
    { path: '', pathMatch: 'full', redirectTo: 'app' },
    { path: 'signed-in-redirect', pathMatch: 'full', redirectTo: 'dashboard' },
    { path: 'json', loadChildren: () => import('app/modules/microsites/json/json.module').then(m => m.ReadJsonModule) },

    // Auth routes for guests
    {
        path: '',
        canActivate: [NoAuthGuard],
        canActivateChild: [NoAuthGuard],
        component: LayoutComponent,
        data: { layout: 'empty' },
        children: [
            { path: 'confirmation-required', loadChildren: () => import('app/modules/auth/confirmation-required/confirmation-required.module').then(m => m.AuthConfirmationRequiredModule) },
            { path: 'forgot-password', loadChildren: () => import('app/modules/auth/forgot-password/forgot-password.module').then(m => m.AuthForgotPasswordModule) },
            { path: 'reset-password', loadChildren: () => import('app/modules/auth/reset-password/reset-password.module').then(m => m.AuthResetPasswordModule) },
            { path: 'sign-in', loadChildren: () => import('app/modules/auth/sign-in/sign-in.module').then(m => m.AuthSignInModule) },
            { path: 'sign-up', loadChildren: () => import('app/modules/auth/sign-up/sign-up.module').then(m => m.AuthSignUpModule) }
        ]
    },

    // Landing routes
    {
        path: '',
        component: LayoutComponent,
        data: { layout: 'empty' },
        children: [
            { canActivate: [NoAuthGuard], path: 'app', loadChildren: () => import('app/modules/microsites/home/home.module').then(m => m.LandingAppModule) },
            { path: 'read', loadChildren: () => import('app/modules/microsites/read/read.module').then(m => m.ReadModule) },
            { path: 'livestream', loadChildren: () => import('app/modules/microsites/livestream/livestream.module').then(m => m.LivestreamModule) },
            { path: 'policy', loadChildren: () => import('app/modules/microsites/policy/policy.module').then(m => m.PolicyModule) },
            { path: 'privacy-policy', loadChildren: () => import('app/modules/microsites/policy/policy.module').then(m => m.PolicyModule) },
            { path: 'chinh-sach-giao-nhan', loadChildren: () => import('app/modules/microsites/policy/delivery-policy/delivery-policy.module').then(m => m.DeliveryPolicyModule) },
            { path: 'delivery-policy', loadChildren: () => import('app/modules/microsites/policy/delivery-policy/delivery-policy.module').then(m => m.DeliveryPolicyModule) },
            { path: 'chinh-sach/chinh-sach-giao-nhan', loadChildren: () => import('app/modules/microsites/policy/delivery-policy/delivery-policy.module').then(m => m.DeliveryPolicyModule) },
            { path: 'chinh-sach-bao-hanh', loadChildren: () => import('app/modules/microsites/policy/warranty-policy/warranty-policy.module').then(m => m.WarrantyPolicyModule) },
            { path: 'warranty-policy', loadChildren: () => import('app/modules/microsites/policy/warranty-policy/warranty-policy.module').then(m => m.WarrantyPolicyModule) },
            { path: 'chinh-sach/chinh-sach-bao-hanh', loadChildren: () => import('app/modules/microsites/policy/warranty-policy/warranty-policy.module').then(m => m.WarrantyPolicyModule) },
            { path: 'chinh-sach-mua-hang', loadChildren: () => import('app/modules/microsites/policy/payment-policy/payment-policy.module').then(m => m.PaymentPolicyModule) },
            { path: 'chinh-sach-thanh-toan', loadChildren: () => import('app/modules/microsites/policy/payment-policy/payment-policy.module').then(m => m.PaymentPolicyModule) },
            { path: 'payment-policy', loadChildren: () => import('app/modules/microsites/policy/payment-policy/payment-policy.module').then(m => m.PaymentPolicyModule) },
            { path: 'purchasing-policy', loadChildren: () => import('app/modules/microsites/policy/payment-policy/payment-policy.module').then(m => m.PaymentPolicyModule) },
            { path: 'chinh-sach/chinh-sach-thanh-toan', loadChildren: () => import('app/modules/microsites/policy/payment-policy/payment-policy.module').then(m => m.PaymentPolicyModule) },
            { path: 'chinh-sach-su-dung', loadChildren: () => import('app/modules/microsites/policy/terms-policy/terms-policy.module').then(m => m.TermsPolicyModule) },
            { path: 'dieu-khoan-su-dung', loadChildren: () => import('app/modules/microsites/policy/terms-policy/terms-policy.module').then(m => m.TermsPolicyModule) },
            { path: 'terms-of-service', loadChildren: () => import('app/modules/microsites/policy/terms-policy/terms-policy.module').then(m => m.TermsPolicyModule) },
            { path: 'terms', loadChildren: () => import('app/modules/microsites/policy/terms-policy/terms-policy.module').then(m => m.TermsPolicyModule) },
            { path: 'chinh-sach/dieu-khoan-chinh-sach', loadChildren: () => import('app/modules/microsites/policy/terms-policy/terms-policy.module').then(m => m.TermsPolicyModule) },
            { path: 'clause/privacy-policy', loadChildren: () => import('app/modules/microsites/policy/policy.module').then(m => m.PolicyModule) },
            {
                canActivate: [AuthGuard],
                canActivateChild: [AuthGuard],
                path: 'archive',
                loadChildren: () => import('app/modules/microsites/archive/archive.module').then(m => m.ArchiveModule)
            },
        ]
    },

    // Auth routes for authenticated users
    {
        path: '',
        canActivate: [AuthGuard],
        canActivateChild: [AuthGuard],
        component: LayoutComponent,
        data: { layout: 'empty' },
        children: [
            { path: 'sign-out', loadChildren: () => import('app/modules/auth/sign-out/sign-out.module').then(m => m.AuthSignOutModule) },
            { path: 'unlock-session', loadChildren: () => import('app/modules/auth/unlock-session/unlock-session.module').then(m => m.AuthUnlockSessionModule) }
        ]
    },

    // Admin routes
    {
        path: '',
        canActivate: [AuthGuard],
        canActivateChild: [AuthGuard],
        component: LayoutComponent,
        resolve: { initialData: InitialDataResolver },
        children: [
            // --- Free routes (mở cho tài khoản Miễn phí & Pro) ---
            { path: 'ai-writer',      loadChildren: () => import('app/modules/admin/content/ai-writer/ai-writer.module').then(m => m.AIWriterModule) },
            { path: 'ai-image',       loadChildren: () => import('app/modules/admin/content/ai-image/ai-image.module').then(m => m.AIImageModule) },
            { path: 'import',         loadChildren: () => import('app/modules/admin/content/sitemap/sitemap.module').then(m => m.SitemapModule) },
            { path: 'wp2md',          loadChildren: () => import('app/modules/admin/content/archives/wp2md/wp2md.module').then(m => m.WP2MDModule) },
            { path: 'dashboard',      loadChildren: () => import('app/modules/admin/account/dashboard/dashboard.module').then(m => m.DashboardModule) },
            { path: 'tools',          loadChildren: () => import('app/modules/admin/account/tools/tools.module').then(m => m.AIToolsModule) },
            { path: 'folders',        loadChildren: () => import('app/modules/admin/account/folders/folders.module').then(m => m.WorkspaceFoldersModule) },
            { path: 'dollar',         loadChildren: () => import('app/modules/admin/account/dollar/dollar.module').then(m => m.DollarModule) },
            { path: 'archives',       loadChildren: () => import('app/modules/admin/content/archives/archives.module').then(m => m.AIArchiveModule) },
            { path: 'collection',     loadChildren: () => import('app/modules/admin/content/collection/collection.module').then(m => m.CollectionModule) },
            { path: 'synonym',        loadChildren: () => import('app/modules/admin/content/synonym/synonym.module').then(m => m.SynonymModule) },
            { path: 'payment',        loadChildren: () => import('app/modules/microsites/payment/payment.module').then(m => m.PaymentModule) },
            { path: 'settings',       loadChildren: () => import('app/modules/admin/account/settings/settings.module').then(m => m.SettingsModule) },
            { path: 'gscr',           loadChildren: () => import('app/modules/admin/marketing/seo-report/seo-report.module').then(m => m.GSCReportModule) },

            // --- Pro routes (chỉ mở khi đã thanh toán nâng cấp tài khoản lên Pro còn hạn) ---
            { path: 'voice2video',    canActivate: [PermissionGuard], data: { requirePro: true }, loadChildren: () => import('app/modules/admin/content/ai-tts/ai-tts.module').then(m => m.Voice2videoModule) },
            { path: 'ai-text2speech', canActivate: [PermissionGuard], data: { requirePro: true }, loadChildren: () => import('app/modules/admin/content/ai-text2speech/ai-text2speech.module').then(m => m.AIText2SpeechModule) },
            { path: 'all-tube',       canActivate: [PermissionGuard], data: { requirePro: true }, loadChildren: () => import('app/modules/admin/content/all-tube/all-tube.module').then(m => m.AllTubeModule) },
            { path: 'profiles',       canActivate: [PermissionGuard], data: { requirePro: true }, loadChildren: () => import('app/modules/admin/marketing/gologin/gologin.module').then(m => m.ProfilesModule) },
            { path: 'woocommerce',    canActivate: [PermissionGuard], data: { requirePro: true }, loadChildren: () => import('app/modules/admin/marketing/clone-product/export.module').then(m => m.WoocommerceExportModule) },
            { path: 'customers',      canActivate: [PermissionGuard], data: { requirePro: true }, loadChildren: () => import('app/modules/admin/marketing/x-cms/x-cms.module').then(m => m.XCmsModule) },
            { path: 'zalo',           canActivate: [PermissionGuard], data: { requirePro: true }, loadChildren: () => import('app/modules/admin/marketing/zalo/zalo.module').then(m => m.ZaloModule) },

            // --- Pro + nhóm chuyên biệt ---
            { path: 'profile',   canActivate: [PermissionGuard], data: { requirePro: true, requiredGroup: 'làm-phim', allowAdmin: true, deniedMessage: 'Bạn bị từ chối truy cập' }, loadChildren: () => import('app/modules/admin/account/profile/profile.module').then(m => m.ProfileModule) },
            { path: 'chatbot',   canActivate: [PermissionGuard], data: { requirePro: true, requiredGroup: 'nhóm-đã-mua-chatbot' }, loadChildren: () => import('app/modules/admin/marketing/chatbot/chatbot.module').then(m => m.ChatBotModule) },
            { path: 'nodes',     canActivate: [PermissionGuard], data: { requirePro: true, requiredGroup: 'nhóm-thu-thập-dữ-liệu' }, loadChildren: () => import('app/modules/admin/content/ai-nodes/ai-nodes.module').then(m => m.AINodesModule) },
            { path: 'ai-crawl',  canActivate: [PermissionGuard], data: { requirePro: true, requiredGroup: 'nhóm-thu-thập-dữ-liệu' }, loadChildren: () => import('app/modules/admin/content/ai-crawl/ai-crawl.module').then(m => m.AIWordModule) },
            { path: 'face2node', canActivate: [PermissionGuard], data: { requirePro: true, requiredGroup: 'nhóm-thu-thập-dữ-liệu' }, loadChildren: () => import('app/modules/admin/marketing/trend/trend.module').then(m => m.AIFacePostModule) },
            { path: 'data',      canActivate: [PermissionGuard], data: { requirePro: true, requiredGroup: 'nhóm-thu-thập-dữ-liệu' }, loadChildren: () => import('app/modules/admin/marketing/bigdata/bigdata.module').then(m => m.BigDataModule) },
            { path: 'amxh',      canActivate: [PermissionGuard], data: { requirePro: true, requiredGroup: 'nhóm-tự-động-hóa' }, loadChildren: () => import('app/modules/admin/marketing/n8n/n8n.module').then(m => m.AMXHModule) },
            { path: 'links',     canActivate: [PermissionGuard], data: { requirePro: true, requiredGroup: 'nhóm-seo-và-phân-tích' }, loadChildren: () => import('app/modules/admin/marketing/seo-links/seo-links.module').then(m => m.LinksModule) },
            { path: 'schedule',  redirectTo: 'amxh/schedule', pathMatch: 'full' },
        ]
    },

    // Fallback route cho các đường dẫn không tồn tại -> đi qua AuthGuard (tự đẩy về /sign-in hoặc /settings?tab=active nếu chưa có bản quyền)
    { path: '**', redirectTo: 'dashboard' },
];

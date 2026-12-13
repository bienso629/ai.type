import { NgModule } from '@angular/core';
import {
    provideHttpClient,
    withInterceptorsFromDi,
    withXhr,
} from '@angular/common/http';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { RouterModule } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { FuseFullscreenModule } from '@fuse/components/fullscreen';
import { FuseLoadingBarModule } from '@fuse/components/loading-bar';
import { FuseNavigationModule } from '@fuse/components/navigation';
import { LanguagesModule } from 'app/layout/common/languages/languages.module';
import { MessagesModule } from 'app/layout/common/messages/messages.module';
import { NotificationsModule } from 'app/layout/common/notifications/notifications.module';
import { QuickChatModule } from 'app/layout/common/quick-chat/quick-chat.module';
import { ChatGPTLayoutModule } from 'app/layout/common/chatgpt2s/chatgpt2s.module';
import { SearchModule } from 'app/layout/common/search/search.module';
import { QuickSearchComponent } from 'app/layout/common/quick-search/quick-search.component';
import { ShortcutsModule } from 'app/layout/common/shortcuts/shortcuts.module';
import { UserModule } from 'app/layout/common/user/user.module';
import { SharedModule } from 'app/shared.module';
import { ThinLayoutComponent } from 'app/layout/layouts/vertical/thin/thin.component';
import { EcoFabSpeedDialModule } from '@ecodev/fab-speed-dial';
import { TranslocoModule } from '@jsverse/transloco';
import { MatTooltipModule } from '@angular/material/tooltip';
import { AiAgentFloatingButtonComponent } from 'app/shared/ai-agent-floating-button/ai-agent-floating-button.component';

@NgModule({
    declarations: [ThinLayoutComponent],
    exports: [ThinLayoutComponent],
    imports: [
        AiAgentFloatingButtonComponent,
        QuickSearchComponent,
        TranslocoModule,
        MatTooltipModule,
        MatTooltipModule,
        TranslocoModule,
        RouterModule,
        MatButtonModule,
        MatDividerModule,
        MatIconModule,
        MatMenuModule,
        MatSlideToggleModule,
        FuseFullscreenModule,
        FuseLoadingBarModule,
        FuseNavigationModule,
        LanguagesModule,
        MessagesModule,
        NotificationsModule,
        QuickChatModule,
        ChatGPTLayoutModule,
        SearchModule,
        ShortcutsModule,
        UserModule,
        EcoFabSpeedDialModule,
        SharedModule,
    ],
    providers: [provideHttpClient(withXhr(), withInterceptorsFromDi())],
})
export class ThinLayoutModule {}

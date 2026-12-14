import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatDialogModule } from '@angular/material/dialog';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatTabsModule } from '@angular/material/tabs';
import { FuseDrawerModule } from '@fuse/components/drawer';
import { FuseScrollbarModule } from '@fuse/directives/scrollbar';
import { TimeagoModule } from 'ngx-timeago';
import { SharedModule } from 'app/shared.module';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { QuickChatComponent } from 'app/layout/common/quick-chat/quick-chat.component';
import { AddToolDialog } from 'app/layout/common/quick-chat/add-tool-dialog.component';
import { ImportChromeAppsDialog } from 'app/layout/common/quick-chat/import-chrome-apps-dialog.component';
import { WebToolSessionDialog } from 'app/layout/common/quick-chat/web-tool-session-dialog.component';
import { TranslocoModule } from '@jsverse/transloco';
import { MatTooltipModule } from '@angular/material/tooltip';

@NgModule({
    declarations: [
        QuickChatComponent,
        AddToolDialog,
        ImportChromeAppsDialog,
        WebToolSessionDialog
    ],
    imports: [
        TranslocoModule,
        MatTooltipModule,
        MatTooltipModule,
        TranslocoModule,
        RouterModule,
        MatButtonModule,
        MatCheckboxModule,
        MatTabsModule,
        MatFormFieldModule,
        MatIconModule,
        MatInputModule,
        MatDialogModule,
        FuseDrawerModule,
        FuseScrollbarModule,
        DragDropModule,
        TimeagoModule.forRoot(),
        SharedModule
    ],
    exports     : [
        QuickChatComponent
    ]
})
export class QuickChatModule
{
}

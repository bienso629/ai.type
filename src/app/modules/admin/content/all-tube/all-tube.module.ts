import { TranslocoModule } from '@jsverse/transloco';
import { CUSTOM_ELEMENTS_SCHEMA, NgModule } from '@angular/core';
import { Route, RouterModule } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatGridListModule } from '@angular/material/grid-list';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatListModule } from '@angular/material/list';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatInputModule } from '@angular/material/input';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatStepperModule } from '@angular/material/stepper';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatDialogModule } from '@angular/material/dialog';
import { TextFieldModule } from '@angular/cdk/text-field';
import { TimeagoModule } from 'ngx-timeago';
import { SharedModule } from 'app/shared.module';
import { AllTubeComponent } from 'app/modules/admin/content/all-tube/all-tube.component';
import { ScanVideoLinkFormComponent } from 'app/modules/admin/content/all-tube/form/scan.component';
import { EditYoutubeVideoDialogComponent } from 'app/modules/admin/content/all-tube/form/edit-youtube-video-dialog.component';
import { WriteYoutubeArticleDialogComponent } from 'app/modules/admin/content/all-tube/form/write-youtube-article-dialog.component';

const Routes: Route[] = [
    {
        path: '',
        component: AllTubeComponent
    }
];

@NgModule({
    declarations: [
        AllTubeComponent,
        ScanVideoLinkFormComponent,
        EditYoutubeVideoDialogComponent,
        WriteYoutubeArticleDialogComponent
    ],
    imports: [
        TranslocoModule,
        MatTooltipModule,
        RouterModule.forChild(Routes),
        MatButtonModule,
        MatIconModule,
        MatButtonModule,
        MatCheckboxModule,
        MatFormFieldModule,
        MatIconModule,
        MatInputModule,
        MatStepperModule,
        MatGridListModule,
        MatExpansionModule,
        MatListModule,
        MatSidenavModule,
        MatTooltipModule,
        MatMenuModule,
        MatSelectModule,
        MatAutocompleteModule,
        MatDialogModule,
        TextFieldModule,
        TimeagoModule.forRoot(),
        SharedModule
    ],
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class AllTubeModule {
}

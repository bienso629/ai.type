import { provideZoneChangeDetection } from '@angular/core';
import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';
import { DataTableBodyComponent } from '@swimlane/ngx-datatable';
import { AppModule } from 'app/app.module';
import { bootstrapRemoteBridgeShim } from 'app/core/services/remote-bridge.client';

bootstrapRemoteBridgeShim();

// Vá toàn cục lỗi ngx-datatable giữ kẹt offsetY cũ khi lọc còn ít bản ghi (không có scrollbar để cuộn ngược về 0)
(function installNgxDatatableOffsetClamp(): void {
    const bodyProto = DataTableBodyComponent.prototype as any;
    if (!bodyProto || bodyProto.__aiTypeOffsetClampPatched || typeof bodyProto.updateIndexes !== 'function') {
        return;
    }
    bodyProto.__aiTypeOffsetClampPatched = true;
    const origUpdateIndexes = bodyProto.updateIndexes;

    const syncScrollerOffset = (body: any, targetY: number): void => {
        try {
            if (body.scroller && typeof body.scroller.setOffset === 'function') {
                body.scroller.setOffset(targetY);
            }
        } catch (_) {}
    };

    bodyProto.updateIndexes = function (): void {
        if (this.__aiTypeClampingOffset) {
            return origUpdateIndexes.call(this);
        }
        this.__aiTypeClampingOffset = true;
        try {
            const rowCount = Number(this.rowCount || 0);
            const curOffsetY = Number(this.offsetY || 0);

            if (this.scrollbarV && this.virtualization && rowCount > 0) {
                const treeArr = this.rowHeightsCache?.treeArray;
                if (Array.isArray(treeArr) && treeArr.length >= rowCount) {
                    const totalHeight = Number(this.rowHeightsCache.query(rowCount - 1) || 0);
                    const parsedHeight = parseInt(this.bodyHeight, 10);
                    const viewportHeight = Number.isFinite(parsedHeight) && parsedHeight > 0 ? parsedHeight : 0;
                    const maxScrollY = viewportHeight > 0 ? Math.max(0, totalHeight - viewportHeight) : 0;

                    if (curOffsetY < 0 || curOffsetY > maxScrollY) {
                        this.offsetY = Math.max(0, maxScrollY);
                        syncScrollerOffset(this, this.offsetY);
                    }
                } else if (curOffsetY !== 0) {
                    this.offsetY = 0;
                    syncScrollerOffset(this, 0);
                }
            } else if (rowCount === 0 && curOffsetY !== 0) {
                this.offsetY = 0;
                syncScrollerOffset(this, 0);
            }

            origUpdateIndexes.call(this);

            if (
                this.scrollbarV &&
                this.virtualization &&
                rowCount > 0 &&
                this.indexes &&
                this.indexes.first >= rowCount
            ) {
                this.offsetY = 0;
                syncScrollerOffset(this, 0);
                this.indexes = { first: 0, last: rowCount };
            }
        } finally {
            this.__aiTypeClampingOffset = false;
        }
    };
})();

platformBrowserDynamic()
    .bootstrapModule(AppModule, {
        applicationProviders: [provideZoneChangeDetection()],
    })
    .catch((err) => console.error(err));

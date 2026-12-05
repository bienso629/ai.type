import { ChangeDetectionStrategy, Component, OnInit, ViewEncapsulation } from '@angular/core';
import { Title } from '@angular/platform-browser';

@Component({
    selector: 'policy',
    templateUrl: './policy.component.html',
    styleUrls: ['./policy.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    standalone: false
})
export class PolicyComponent implements OnInit {
    readonly sections = [
        { id: 'purpose', title: '1. Mục đích xử lý thông tin' },
        { id: 'scope', title: '2. Phạm vi thông tin' },
        { id: 'retention', title: '3. Lưu trữ cục bộ & Dữ liệu' },
        { id: 'content-responsibility', title: '4. Trách nhiệm nội dung' },
        { id: 'user-access', title: '5. Quản lý & Sao lưu dữ liệu' },
        { id: 'complaint-mechanism', title: '6. Giới hạn trách nhiệm & Hỗ trợ' },
    ];

    constructor(private titleService: Title) {
        this.titleService.setTitle(`Chính sách bảo mật | AI Type`);
    }

    ngOnInit(): void {}
}

import { ChangeDetectionStrategy, Component, OnInit, ViewEncapsulation } from '@angular/core';
import { Title } from '@angular/platform-browser';

@Component({
    selector: 'terms-policy',
    templateUrl: './terms-policy.component.html',
    styleUrls: ['./terms-policy.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    standalone: false
})
export class TermsPolicyComponent implements OnInit {
    readonly sections = [
        { id: 'intro', title: 'Giới thiệu chung' },
        { id: 'usage-guidelines', title: '1. Phạm vi & Trách nhiệm' },
        { id: 'data-disclaimer', title: '2. Lưu trữ dữ liệu cục bộ' },
        { id: 'intellectual-property', title: '3. Sở hữu trí tuệ' },
        { id: 'orders-pricing', title: '4. Đơn hàng & Thanh toán' },
        { id: 'info-errors', title: '5. Xử lý sự cố kỹ thuật' },
        { id: 'important-rules', title: '6. Quy định gói bản quyền' },
        { id: 'support-contact', title: '7. Kênh hỗ trợ' },
    ];

    constructor(private titleService: Title) {
        this.titleService.setTitle(`Điều khoản sử dụng | AI Type`);
    }

    ngOnInit(): void {}
}

import { ChangeDetectionStrategy, Component, OnInit, ViewEncapsulation } from '@angular/core';
import { Title } from '@angular/platform-browser';

@Component({
    selector: 'payment-policy',
    templateUrl: './payment-policy.component.html',
    styleUrls: ['./payment-policy.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    standalone: false
})
export class PaymentPolicyComponent implements OnInit {
    readonly sections = [
        { id: 'ordering-process', title: 'Quy trình mua gói' },
        { id: 'payment-methods', title: '1. Thanh toán duy nhất' },
        { id: 'payment-confirmation', title: '2. Kích hoạt & Xác nhận' },
        { id: 'payment-conditions', title: '3. Điều kiện & Trách nhiệm' },
        { id: 'support-contact', title: '4. Kênh hỗ trợ' },
    ];

    constructor(private titleService: Title) {
        this.titleService.setTitle(`Chính sách thanh toán | AI Type`);
    }

    ngOnInit(): void {}
}

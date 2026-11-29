export interface NapasBankOption {
    code: string;
    bin: string;
    name: string;
}

export interface DirectBankPaymentConfig {
    bankCode: string;
    bankBin: string;
    bankName: string;
    accountNumber: string;
    accountHolder: string;
    pricePerMonth: number;
}

export const NAPAS_BANKS: NapasBankOption[] = [
    { code: 'VCB', bin: '970436', name: 'Vietcombank' },
    { code: 'MB', bin: '970422', name: 'MBBank' },
    { code: 'TCB', bin: '970407', name: 'Techcombank' },
    { code: 'ACB', bin: '970416', name: 'ACB' },
    { code: 'BIDV', bin: '970418', name: 'BIDV' },
    { code: 'ICB', bin: '970415', name: 'VietinBank' },
    { code: 'VPB', bin: '970432', name: 'VPBank' },
    { code: 'TPB', bin: '970423', name: 'TPBank' },
    { code: 'STB', bin: '970403', name: 'Sacombank' },
    { code: 'VBA', bin: '970405', name: 'Agribank' },
    { code: 'VIB', bin: '970441', name: 'VIB' },
    { code: 'HDB', bin: '970437', name: 'HDBank' },
    { code: 'SHB', bin: '970443', name: 'SHB' },
    { code: 'OCB', bin: '970448', name: 'OCB' },
    { code: 'MSB', bin: '970426', name: 'MSB' },
];

export const DEFAULT_DIRECT_BANK_CONFIG: DirectBankPaymentConfig = {
    bankCode: 'VCB',
    bankBin: '970436',
    bankName: 'Vietcombank',
    accountNumber: '0441000725568',
    accountHolder: 'NGUYEN QUANG YEN',
    pricePerMonth: 225000,
};

function tlv(id: string, value: string): string {
    const len = String(value.length).padStart(2, '0');
    return `${id}${len}${value}`;
}

function sanitizeAsciiMemo(input: string, maxLen = 25): string {
    return String(input || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .replace(/[^A-Za-z0-9 ]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLen);
}

/**
 * Tính checksum CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) theo chuẩn EMVCo / VietQR (NAPAS 247).
 */
export function computeEmvCrc16(payloadWithCrcPrefix: string): string {
    let crc = 0xffff;
    for (let i = 0; i < payloadWithCrcPrefix.length; i++) {
        crc ^= (payloadWithCrcPrefix.charCodeAt(i) & 0xff) << 8;
        for (let bit = 0; bit < 8; bit++) {
            if ((crc & 0x8000) !== 0) {
                crc = ((crc << 1) ^ 0x1021) & 0xffff;
            } else {
                crc = (crc << 1) & 0xffff;
            }
        }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Sinh chuỗi VietQR chuẩn EMVCo / NAPAS 247 (QRIBFTTA) 100% nội bộ,
 * không gọi bất kỳ máy chủ hay dịch vụ bên thứ 3 nào.
 */
export function buildVietQrPayload(params: {
    bankBin: string;
    accountNumber: string;
    amount?: number;
    description?: string;
}): string {
    const bin = String(params.bankBin || '').replace(/\D/g, '');
    const acc = String(params.accountNumber || '').replace(/\s+/g, '');
    const amountNum = Math.max(0, Math.round(Number(params.amount) || 0));
    const memo = sanitizeAsciiMemo(params.description || '', 25);

    const beneficiaryOrg = tlv('00', bin) + tlv('01', acc);
    const merchantAccountInfo =
        tlv('00', 'A000000727') + // NAPAS GUID
        tlv('01', beneficiaryOrg) +
        tlv('02', 'QRIBFTTA'); // Chuyển nhanh NAPAS 247 tới số tài khoản

    const parts: string[] = [
        tlv('00', '01'), // Payload Format Indicator
        tlv('01', amountNum > 0 ? '12' : '11'), // 12 = QR động (kèm số tiền), 11 = QR tĩnh
        tlv('38', merchantAccountInfo), // VietQR / NAPAS
        tlv('53', '704'), // Mã tiền tệ VND (ISO 4217)
    ];

    if (amountNum > 0) {
        parts.push(tlv('54', String(amountNum)));
    }

    parts.push(tlv('58', 'VN'));

    if (memo) {
        parts.push(tlv('62', tlv('08', memo)));
    }

    const bodyWithCrcHeader = `${parts.join('')}6304`;
    const crc = computeEmvCrc16(bodyWithCrcHeader);
    return `${bodyWithCrcHeader}${crc}`;
}

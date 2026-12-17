#!/usr/bin/env python3
"""Bundle all 37 cleaned pages/posts + cleaned excerpts & RankMath SEO meta into a single JSON for WP-CLI sync."""
import json, os

BASE = "/home/yenai/Documents/Projects/Typing/ai.type/website-audit-clean"
orig = json.load(open(f"{BASE}/backup/wp_all_published_pre_clean.json", encoding="utf-8"))

META_CLEAN = {
    57: {
        "rm_title": "AI Type v1.3.29 - Phòng sáng tác số cho Nội dung, Ảnh, Video & SEO",
        "rm_desc": "AI Type v1.3.29 trên Windows, macOS và Ubuntu: viết bài SEO, tạo và sửa ảnh AI, Chat AI miễn phí, giọng đọc tự nhiên, dựng video AI trọn quy trình và Chatbot bán hàng.",
    },
    308: {
        "excerpt": "Giới thiệu phần mềm AI Type — không gian sáng tạo nội dung, hình ảnh, giọng đọc và video AI gọn nhẹ ngay trên máy tính cá nhân.",
    },
    1682: {
        "rm_title": "Tải xuống phần mềm AI Type v1.3.29 (Windows, macOS, Ubuntu)",
        "rm_desc": "Tải bộ cài chính thức AI Type v1.3.29 cho Windows, macOS và Ubuntu. Mở máy dùng ngay gói Miễn phí không cần nhập khóa bản quyền.",
    },
    2890: {
        "excerpt": "Hướng dẫn từng bước tạo hình ảnh minh họa đẹp mắt bằng Dreamina tích hợp ngay trong phần mềm AI Type, nhận lượt tạo miễn phí mỗi ngày.",
    },
    2891: {
        "excerpt": "Hướng dẫn cách viết mô tả hình ảnh hiệu quả để tạo ra những bức ảnh minh họa sắc nét, đúng ý ngay trong phần mềm AI Type.",
    },
    3075: {
        "excerpt": "Hướng dẫn chi tiết cách tạo khóa kết nối Google AI (Gemini) miễn phí trên Google AI Studio và gắn vào phần mềm AI Type chỉ trong vài phút.",
    },
    3109: {
        "excerpt": "Khám phá trải nghiệm sáng tạo khi tích hợp Google Gemini vào AI Type: hỏi đáp siêu nhanh, viết bài chuẩn SEO, tạo ảnh minh họa và xây dựng Chatbot bán hàng.",
    },
    3129: {
        "excerpt": "Hướng dẫn chi tiết cách tải, cài đặt và kết nối tiện ích Simple Chatbot của AI Type lên website WordPress để chăm sóc khách hàng 24/7.",
    },
    3249: {
        "rm_title": "Chatbot AI, Săn xu hướng & Kiểm tra SEO - AI Type",
        "rm_desc": "Huấn luyện Chatbot từ tài liệu nội bộ, săn chủ đề nóng đăng Facebook, tổng hợp dữ liệu thị trường và kiểm tra SEO liên kết trên AI Type.",
    },
    3251: {
        "rm_title": "Lịch viết bài, Tự động hóa MXH, Affiliate Shopee & Tiện ích mở rộng - AI Type",
        "rm_desc": "Lên lịch đăng bài định kỳ, đồng bộ sản phẩm Shopee, dựng video hoạt hình, ảnh nền 4K, Lookbook, Livestream AI cùng bộ tiện ích mở rộng và dựng phim 3D trên AI Type.",
    },
    3793: {
        "excerpt": "Hướng dẫn chi tiết cách tải, cài đặt phần mềm AI Type v1.3.29 trên Windows, macOS, Ubuntu và sử dụng tính năng tự động cập nhật một chạm ngay trong ứng dụng.",
        "rm_title": "Hướng dẫn cài đặt AI Type (Windows, macOS, Ubuntu) và Tự động cập nhật",
        "rm_desc": "Hướng dẫn tải bộ cài chính thức AI Type v1.3.29 cho Windows, macOS, Ubuntu và tự động cập nhật phiên bản mới ngay bên trong ứng dụng.",
    },
    3796: {
        "excerpt": "Khám phá lợi ích của hệ thống 3 tầng AI trong AI Type — kết hợp Mì Tôm AI, Trợ lý công việc và Google Gemini giúp sáng tạo liên tục và tối ưu chi phí.",
        "rm_title": "Hệ thống 3 tầng AI trong AI Type: Làm việc mượt mà, không lo gián đoạn",
        "rm_desc": "Tìm hiểu cơ chế 3 tầng AI linh hoạt trong AI Type giúp viết bài, chỉnh ảnh, dựng video xuyên suốt và tối ưu chi phí sáng tạo nội dung mỗi tháng.",
    },
    3797: {
        "excerpt": "Phân biệt rõ chế độ Lưu cục bộ trên máy tính cá nhân và Đồng bộ trực tuyến trên AI Type v1.3.29, cách sao lưu một chạm và chuyển sang máy mới an toàn.",
        "rm_title": "Lưu cục bộ và Đồng bộ trực tuyến trong AI Type: Cách sao lưu an toàn",
        "rm_desc": "So sánh chế độ Lưu cục bộ và Đồng bộ trực tuyến trên AI Type v1.3.29, hướng dẫn sao lưu một chạm và bảo vệ kho bài viết cá nhân khi đổi máy.",
    },
    3798: {
        "excerpt": "Giải thích chi tiết quyền lợi 3 gói Miễn phí, Tiêu chuẩn (225.000đ/tháng) và 7 nhóm Mở rộng chuyên sâu trên phần mềm AI Type v1.3.29.",
        "rm_title": "Hệ thống phân quyền 3 gói tính năng trên AI Type v1.3.29",
        "rm_desc": "Tra cứu đầy đủ tính năng gói Miễn phí, gói Tiêu chuẩn và 7 nhóm Mở rộng theo đúng nhu cầu công việc trên phần mềm AI Type v1.3.29.",
    },
    3822: {
        "rm_title": "Tạo & Sửa ảnh AI và Chat AI miễn phí - AI Type",
        "rm_desc": "Tạo ảnh từ mô tả tiếng Việt, chỉnh sửa ảnh giữ đúng bố cục gốc và trò chuyện với Chat AI miễn phí ngay trên thanh tiêu đề phần mềm AI Type.",
    },
    3823: {
        "rm_title": "Quản lý Website WordPress & Báo cáo Google - AI Type",
        "rm_desc": "Kết nối nhiều website WordPress, đồng bộ bài viết hai chiều, tra từ điển tiếng Việt và xem báo cáo hiệu suất Google ngay trong AI Type v1.3.29.",
    },
    3824: {
        "rm_title": "Dựng Video AI trọn quy trình từ kịch bản đến HD - AI Type",
        "rm_desc": "Soạn kịch bản phân cảnh, sắp xếp cảnh quay trực quan, ghép giọng đọc tự nhiên, nhạc nền, phụ đề và xuất video sắc nét chuẩn HD trên AI Type.",
    },
    3825: {
        "rm_title": "Tải & Chuyển thể Video đa nền tảng và Tăng trưởng Traffic - AI Type",
        "rm_desc": "Tải video hàng loạt từ YouTube, TikTok, Facebook về máy, chuyển thể thành bài viết SEO, dựng lại video HD và hỗ trợ tăng trưởng truy cập trên AI Type.",
    },
}

bundle = []
for item in orig:
    pid = item["ID"]
    folder = "pages" if item["type"] == "page" else "posts"
    content = open(f"{BASE}/cleaned/{folder}/{pid}.html", encoding="utf-8").read().strip()
    title = open(f"{BASE}/cleaned/{folder}/{pid}.title", encoding="utf-8").read().strip()
    entry = {
        "ID": pid,
        "type": item["type"],
        "slug": item["slug"],
        "title": title,
        "content": content,
    }
    if pid in META_CLEAN:
        entry.update(META_CLEAN[pid])
    bundle.append(entry)

out_path = f"{BASE}/deploy_all_clean.json"
with open(out_path, "w", encoding="utf-8") as f:
    json.dump(bundle, f, ensure_ascii=False, indent=2)

print(f"Wrote {len(bundle)} items to {out_path} ({os.path.getsize(out_path)} bytes)")

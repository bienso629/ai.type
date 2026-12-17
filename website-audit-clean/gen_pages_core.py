#!/usr/bin/env python3
"""Generate clean, ul/li-free, zero-tech-leak HTML for core pages: 57, 1682, 308, 91, 92, 3630, 3, 3442."""
import os

OUT = "/home/yenai/Documents/Projects/Typing/ai.type/website-audit-clean/cleaned/pages"
os.makedirs(OUT, exist_ok=True)

PAGES = {}

# ==============================================================================
# PAGE 57: TRANG CHỦ
# ==============================================================================
PAGES[57] = {
    "title": "AI Type - Phòng sáng tác số cho Nội dung, Ảnh, Video và SEO",
    "content": """<!-- wp:flatsome/uxbuilder -->
[section label="Hero AI Type" bg_color="rgb(250, 247, 242)" padding="48px"]

[row style="normal" v_align="middle" h_align="center" class="aitype-safe-row"]

[col span="6" span__sm="12" class="aitype-hero-col"]

[ux_text font_size="0.86" class="aitype-eyebrow-box"]

<p>Ấn bản mới nhất <strong>v1.3.29</strong> · Windows · macOS · Ubuntu</p>
[/ux_text]
[title text="AI Type — Phòng sáng tác số cho con chữ, hình ảnh và thước phim" tag_name="h1" margin_top="6px" margin_bottom="14px" class="aitype-hero-h1"]

[ux_text font_size="1"]

<p>Viết để nghĩ sâu hơn, sáng tạo liền mạch hơn. AI Type gom trọn quy trình viết bài chuẩn SEO, tạo và sửa ảnh AI, giọng đọc tự nhiên, dựng video AI và tự động hóa công việc về một không gian làm việc yên tĩnh ngay trên máy tính cá nhân.</p>
[/ux_text]
[button text="Tải miễn phí v1.3.29" color="primary" radius="8" icon="icon-angle-down" link="/download"]
[button text="Xem bảng giá" color="primary" style="outline" radius="8" link="#download"]

[ux_text font_size="0.88" text_color="#726A60" class="aitype-hero-sub"]

<p>Mở máy là dùng miễn phí không cần nhập khóa bản quyền · Đăng nhập nhanh Google · Tự cập nhật trong ứng dụng</p>
[/ux_text]

[/col]
[col span="6" span__sm="12"]

[ux_image id="3608" image_size="large" class="aitype-ui-shot"]

[/col]

[/row]

[/section]
[section label="Chức năng AI Type" bg_color="rgb(242, 236, 225)" padding="56px"]

[scroll_to title="Chức năng" link="functions" bullet="false"]

[row style="normal" h_align="center" class="aitype-safe-row"]

[col span="12" span__sm="12"]

[title text="Bộ công cụ tích hợp trong AI Type" tag_name="h2" margin_top="0px" margin_bottom="8px" class="aitype-sec-title"]

[ux_text font_size="1" text_align="left"]

<p>Từ trang bản thảo đầu tiên đến thước phim hoàn chỉnh — mọi công cụ được sắp đặt ngăn nắp trong một phần mềm máy tính duy nhất, phân chia rõ ràng giữa ba gói <strong>Miễn phí</strong>, <strong>Tiêu chuẩn</strong> và <strong>Mở rộng</strong>.</p>
[/ux_text]

[/col]

[/row]
[row style="small" v_align="equal" h_align="center" class="aitype-safe-row aitype-fgrid-row"]

[col span="3" span__md="6" span__sm="12" bg_color="rgb(255, 253, 249)" bg_radius="10" padding="22px 16px 18px 16px" class="aitype-fcard-col"]

[featured_box img="3011" img_width="48" inline_svg="0" pos="center" title="Viết bài SEO & Xuất bản nhanh" font_size="small"]

[ux_text font_size="0.78" class="aitype-tier aitype-tier-free"]

<p>Miễn phí</p>
[/ux_text]
[ux_text font_size="0.92"]

<p>Lên dàn ý, viết bài từ từ khóa hoặc đường dẫn tham khảo, chấm điểm SEO và đăng thẳng lên website WordPress.</p>
[/ux_text]
[button text="Xem chi tiết" style="link" size="xsmall" link="/tinh-nang/tao-bai-viet"]


[/featured_box]

[/col]
[col span="3" span__md="6" span__sm="12" bg_color="rgb(255, 253, 249)" bg_radius="10" padding="22px 16px 18px 16px" class="aitype-fcard-col"]

[featured_box img="3599" img_width="48" inline_svg="0" pos="center" title="Tạo & Sửa ảnh AI, Chat AI" font_size="small"]

[ux_text font_size="0.78" class="aitype-tier aitype-tier-free"]

<p>Miễn phí</p>
[/ux_text]
[ux_text font_size="0.92"]

<p>Tạo và chỉnh sửa ảnh AI giữ nguyên bố cục gốc, lưu thư viện ảnh riêng và mở Chat AI hỏi đáp ngay trên thanh tiêu đề.</p>
[/ux_text]
[button text="Xem chi tiết" style="link" size="xsmall" link="/tinh-nang/anh-ai-chat-ai-check-seo"]


[/featured_box]

[/col]
[col span="3" span__md="6" span__sm="12" bg_color="rgb(255, 253, 249)" bg_radius="10" padding="22px 16px 18px 16px" class="aitype-fcard-col"]

[featured_box img="3598" img_width="48" inline_svg="0" pos="center" title="Quản lý Website & Báo cáo Google" font_size="small"]

[ux_text font_size="0.78" class="aitype-tier aitype-tier-free"]

<p>Miễn phí</p>
[/ux_text]
[ux_text font_size="0.92"]

<p>Đồng bộ bài viết WordPress hai chiều, quản lý nhiều tên miền, tra từ điển tiếng Việt và xem báo cáo hiệu suất Google.</p>
[/ux_text]
[button text="Xem chi tiết" style="link" size="xsmall" link="/tinh-nang/wp-post-bao-cao-google"]


[/featured_box]

[/col]
[col span="3" span__md="6" span__sm="12" bg_color="rgb(255, 253, 249)" bg_radius="10" padding="22px 16px 18px 16px" class="aitype-fcard-col"]

[featured_box img="3013" img_width="48" inline_svg="0" pos="center" title="Giọng đọc AI & Podcast" font_size="small"]

[ux_text font_size="0.78" class="aitype-tier aitype-tier-pro"]

<p>Tiêu chuẩn</p>
[/ux_text]
[ux_text font_size="0.92"]

<p>Chuyển kịch bản thành giọng đọc tiếng Việt tự nhiên, giàu cảm xúc và tùy chỉnh nhịp đọc linh hoạt theo từng phân đoạn.</p>
[/ux_text]
[button text="Xem chi tiết" style="link" size="xsmall" link="/tinh-nang/lam-podcast-video"]


[/featured_box]

[/col]

[/row]
[gap height="16px"]

[row style="small" v_align="equal" h_align="center" class="aitype-safe-row aitype-fgrid-row"]

[col span="3" span__md="6" span__sm="12" bg_color="rgb(255, 253, 249)" bg_radius="10" padding="22px 16px 18px 16px" class="aitype-fcard-col"]

[featured_box img="2992" img_width="48" inline_svg="0" pos="center" title="Dựng Video AI trọn quy trình" font_size="small"]

[ux_text font_size="0.78" class="aitype-tier aitype-tier-pro"]

<p>Tiêu chuẩn</p>
[/ux_text]
[ux_text font_size="0.92"]

<p>Soạn kịch bản phân cảnh, sắp xếp mạch cảnh trực quan, ghép giọng đọc, nhạc nền và phụ đề để xuất video sắc nét chuẩn HD.</p>
[/ux_text]
[button text="Xem chi tiết" style="link" size="xsmall" link="/tinh-nang/dung-video-ai-da-model"]


[/featured_box]

[/col]
[col span="3" span__md="6" span__sm="12" bg_color="rgb(255, 253, 249)" bg_radius="10" padding="22px 16px 18px 16px" class="aitype-fcard-col"]

[featured_box img="3597" img_width="48" inline_svg="0" pos="center" title="Tải Video & Tăng trưởng Traffic" font_size="small"]

[ux_text font_size="0.78" class="aitype-tier aitype-tier-pro"]

<p>Tiêu chuẩn</p>
[/ux_text]
[ux_text font_size="0.92"]

<p>Tải video hàng loạt từ YouTube, TikTok, Facebook; chuyển thể thành bài viết SEO, dựng lại video HD và hỗ trợ tăng trưởng truy cập.</p>
[/ux_text]
[button text="Xem chi tiết" style="link" size="xsmall" link="/tinh-nang/tai-video-gologin-traffic"]


[/featured_box]

[/col]
[col span="3" span__md="6" span__sm="12" bg_color="rgb(255, 253, 249)" bg_radius="10" padding="22px 16px 18px 16px" class="aitype-fcard-col"]

[featured_box img="3234" img_width="48" inline_svg="0" pos="center" title="Chatbot, Xu hướng & Kiểm tra SEO" font_size="small"]

[ux_text font_size="0.78" class="aitype-tier aitype-tier-ext"]

<p>Mở rộng</p>
[/ux_text]
[ux_text font_size="0.92"]

<p>Huấn luyện Chatbot từ tài liệu nội bộ, bắt nhanh xu hướng mạng xã hội, tạo ảnh đa tỉ lệ và kiểm tra SEO liên kết hàng loạt.</p>
[/ux_text]
[button text="Xem chi tiết" style="link" size="xsmall" link="/tinh-nang/tro-ly-ao-cong-viec"]


[/featured_box]

[/col]
[col span="3" span__md="6" span__sm="12" bg_color="rgb(255, 253, 249)" bg_radius="10" padding="22px 16px 18px 16px" class="aitype-fcard-col"]

[featured_box img="3596" img_width="48" inline_svg="0" pos="center" title="Lịch đăng, Affiliate & Tiện ích mở rộng" font_size="small"]

[ux_text font_size="0.78" class="aitype-tier aitype-tier-ext"]

<p>Mở rộng</p>
[/ux_text]
[ux_text font_size="0.92"]

<p>Lên lịch đăng bài tự động, làm tiếp thị liên kết Shopee, dựng video hoạt hình, ảnh nền 4K, Lookbook và bộ tiện ích vận hành đa kênh.</p>
[/ux_text]
[button text="Xem chi tiết" style="link" size="xsmall" link="/tinh-nang/tu-dong-hoa"]


[/featured_box]

[/col]

[/row]

[/section]
[section label="Giao diện thực tế" bg_color="rgb(236, 229, 217)" padding="56px"]

[scroll_to title="Giao diện" link="images" bullet="false"]

[row style="normal" h_align="center" class="aitype-safe-row"]

[col span="12" span__sm="12"]

[title text="Giao diện thực tế AI Type v1.3.29" tag_name="h2" margin_top="0px" margin_bottom="8px" class="aitype-sec-title"]

[ux_text font_size="1" text_align="left"]

<p>Những khung hình chụp trực tiếp từ bàn làm việc AI Type: nơi bản thảo SEO, kịch bản phân cảnh, phòng dựng video trực quan, giọng đọc theo phân đoạn, Chatbot chăm sóc khách hàng và trình sửa ảnh cùng hội tụ gọn gàng.</p>
[/ux_text]

[/col]

[/row]
[row width="full-width" style="collapse" v_align="equal"]

[col span__sm="12" divider="0"]

[ux_slider style="focus" slide_width="60%" margin="20px" hide_nav="false" nav_size="normal" nav_style="simple" nav_color="dark" bullets="true" bullet_style="simple"]

[ux_image id="3608" image_size="2048x2048" class="br-10"]
[ux_image id="3613" image_size="2048x2048" class="br-10"]
[ux_image id="3612" image_size="2048x2048" class="br-10"]
[ux_image id="3609" image_size="2048x2048" class="br-10"]
[ux_image id="3610" image_size="2048x2048" class="br-10"]
[ux_image id="3606" image_size="2048x2048" class="br-10"]

[/ux_slider]

[/col]

[/row]

[/section]
[section label="Mô tả AI Type" bg_color="rgb(250, 247, 242)" padding="56px"]

[scroll_to title="Mô tả" link="info" bullet="false"]

[row style="normal" h_align="center" class="aitype-safe-row"]

[col span="12" span__sm="12"]

[title text="Trọn mạch sáng tác ngay trên máy tính của bạn" tag_name="h2" margin_top="0px" margin_bottom="8px" class="aitype-sec-title"]

[ux_text font_size="1" text_align="left"]

<p>Từ tia ý tưởng thoáng qua đến bài viết trọn vẹn, hình ảnh, giọng đọc và thước phim AI hoàn chỉnh — cảm hứng của bạn được giữ trọn vẹn mà không phải mở hàng chục trang web rời rạc.</p>
[/ux_text]

[/col]

[/row]
[row style="normal" v_align="middle" h_align="center" class="aitype-safe-row"]

[col span="6" span__sm="12"]

[ux_image id="3613" image_size="large" class="aitype-ui-shot"]

[ux_text font_size="0.86" text_align="center" text_color="#726A60"]

<p><em>Không gian dựng cảnh trực quan kết nối kịch bản, nhân vật, tạo ảnh và dựng video AI theo từng phân cảnh.</em></p>
[/ux_text]

[/col]
[col span="6" span__sm="12"]

[ux_text class="aitype-epigraph"]

<p>“Để AI gánh phần nặng nhọc lặp lại, còn người sáng tạo giữ trọn tư duy và cảm xúc câu chuyện.”</p>
[/ux_text]
[ux_text font_size="1"]

<p><strong>AI Type v1.3.29</strong> là ứng dụng máy tính gọn nhẹ, lưu giữ bản thảo an toàn ngay trên thiết bị cá nhân và giúp bạn chủ động tối ưu chi phí sáng tạo nội dung mỗi tháng.</p>
<p><strong>Làm việc liên tục, ít gián đoạn:</strong> Cơ chế 3 lớp AI linh hoạt tự động hỗ trợ nối tiếp nhau, kèm tính năng Chat AI dùng được ngay từ gói Miễn phí.</p>
<p><strong>Trọn bộ đa phương tiện:</strong> Từ bài viết SEO đăng thẳng lên WordPress đến giọng đọc tự nhiên, dựng video AI sắc nét và quản lý nhiều tài khoản gọn gàng trên cùng một máy.</p>
<p><strong>An tâm dữ liệu và luôn mới nhất:</strong> Lưu giữ dự án trực tiếp trên máy tính cá nhân, sao lưu chỉ với một chạm và tự động cập nhật phiên bản mới ngay trong ứng dụng.</p>
[/ux_text]
[button text="Xem video giới thiệu" color="secondary" style="underline" icon="icon-youtube" icon_pos="left" link="https://www.youtube.com/watch?v=PqmwHobKyAg" target="_blank"]

[/col]

[/row]

[/section]
[section label="Bảng giá AI Type" bg_color="rgb(242, 236, 225)" padding="56px"]

[scroll_to title="Tải xuống" link="download" bullet="false"]

[row style="normal" h_align="center" class="aitype-safe-row"]

[col span="12" span__sm="12"]

[title text="Bảng giá bản quyền AI Type" tag_name="h2" margin_top="0px" margin_bottom="8px" class="aitype-sec-title"]

[ux_text font_size="1" text_align="left"]

<p>Tải phần mềm và trải nghiệm gói <strong>Miễn phí</strong> ngay mà không cần nhập khóa bản quyền — nâng cấp <strong>Tiêu chuẩn (225.000đ/tháng)</strong> hoặc kích hoạt thêm nhóm tính năng <strong>Mở rộng</strong> theo đúng nhu cầu công việc.</p>
[/ux_text]

[/col]

[/row]
[row style="small" v_align="middle" h_align="center" class="aitype-safe-row"]

[col span="4" span__sm="12"]

[ux_price_table title="MIỄN PHÍ" price="0đ" description="Không cần nhập khóa bản quyền" bg_color="rgb(255, 253, 249)" radius="12" depth_hover="0"]

[bullet_item text="Mở máy dùng ngay miễn phí" tooltip="Tải phần mềm, đăng nhập tài khoản type.vn hoặc Google và sử dụng ngay bộ công cụ cốt lõi không cần khóa bản quyền"]

[bullet_item text="Viết bài SEO & Tạo, sửa ảnh AI" tooltip="Đầy đủ trình viết bài chuẩn SEO, xuất bản WordPress và công cụ tạo, chỉnh sửa hình ảnh AI giữ bố cục gốc"]

[bullet_item text="Chat AI, Đồng bộ bài & Báo cáo Google" tooltip="Chat AI trực tiếp trên thanh tiêu đề, đồng bộ bài viết WordPress hai chiều, quản lý tên miền, từ điển và xem báo cáo Google"]

[bullet_item text="Kết nối Google Gemini cá nhân" tooltip="Dễ dàng gắn tài khoản AI cá nhân hoặc bật Mì Tôm AI linh hoạt theo nhu cầu sử dụng"]

[bullet_item text="Lưu trên máy cá nhân & Tự cập nhật" tooltip="Giữ toàn bộ bản thảo an toàn ngay trên máy tính, sao lưu một chạm và tự động cập nhật bản mới trong ứng dụng"]

[button text="Tải miễn phí v1.3.29" radius="8" expand="0" icon="icon-checkmark" link="/download"]


[/ux_price_table]

[/col]
[col span="4" span__sm="12" divider="0" class="aitype-price-featured"]

[ux_price_table title="TIÊU CHUẨN" price="225.000đ" description="1 tháng · Có gói 3, 6, 12 tháng" bg_color="rgb(255, 253, 249)" radius="12" depth_hover="0"]

[bullet_item text="Toàn bộ chức năng gói Miễn phí" tooltip="Bao gồm viết bài SEO, Tạo & Sửa ảnh AI, Chat AI, đồng bộ WordPress, báo cáo Google và lưu trữ trên máy cá nhân"]

[bullet_item text="Giọng đọc AI & Dựng Video trọn quy trình" tooltip="Chuyển văn bản thành giọng đọc tự nhiên, dựng kịch bản phân cảnh, ghép nhạc, phụ đề và xuất video chuẩn HD"]

[bullet_item text="Tải & chuyển thể Video đa nền tảng" tooltip="Tải video hàng loạt từ YouTube, TikTok, Facebook; chuyển thể thành bài viết SEO và dựng lại video mới sắc nét"]

[bullet_item text="Chạy AI liên tục & Trợ lý công việc" tooltip="Hỗ trợ luân phiên nhiều khóa AI giúp làm việc liền mạch cả ngày cùng trợ lý xử lý công việc nhanh ngay trên thanh công cụ"]

[bullet_item text="Tăng trưởng truy cập & Khôi phục 1 chạm" tooltip="Hỗ trợ kịch bản tăng chất lượng truy cập cho website; tự động đồng bộ quyền ngay khi mua gói, gia hạn hoặc đổi máy"]

[button text="Xem cách kích hoạt" color="secondary" style="outline" radius="8" expand="0" icon="icon-checkmark" link="/huong-dan-cach-nhan-key-va-kich-hoat-phan-mem-ai-type.html"]


[/ux_price_table]

[/col]
[col span="4" span__sm="12"]

[ux_price_table title="MỞ RỘNG" price="Theo nhóm" description="Kích hoạt thêm trên nền Tiêu chuẩn" bg_color="rgb(255, 253, 249)" radius="12" depth_hover="0"]

[bullet_item text="Chatbot học tài liệu nội bộ" tooltip="Huấn luyện Chatbot riêng từ tài liệu PDF, Word và nội dung website phục vụ tư vấn bán hàng và chăm sóc khách hàng 24/7"]

[bullet_item text="Kiểm tra SEO, Xu hướng & Dữ liệu" tooltip="Kiểm tra SEO liên kết chuyên sâu hàng loạt, săn chủ đề nóng Facebook/MXH và tổng hợp dữ liệu thị trường tự động"]

[bullet_item text="Lịch đăng bài & Tự động hóa MXH" tooltip="Lên lịch viết và đăng bài định kỳ cho website, kết hợp kịch bản tự động tương tác mạng xã hội đều đặn"]

[bullet_item text="Affiliate Shopee & Livestream AI" tooltip="Đồng bộ sản phẩm Shopee hoa hồng cao, dựng video hoạt hình theo ảnh mẫu, khung nền 4K sắc nét, Lookbook thời trang và Livestream AI"]

[bullet_item text="Tiện ích mở rộng & Phòng dựng 3D" tooltip="Bổ sung bộ tiện ích vận hành đa kênh (quản lý Zalo, trợ lý tự động hóa, tăng tốc xử lý ảnh/video, quản lý kênh TikTok) và dựng phim 3D"]

[button text="Xem chi tiết phân quyền" color="primary" style="outline" radius="8" expand="0" icon="icon-checkmark" link="/he-thong-phan-quyen-nhom-tinh-nang-tren-ai-type.html"]


[/ux_price_table]

[/col]

[/row]
[row style="normal" h_align="center" class="aitype-safe-row"]

[col span="12" span__sm="12"]

[ux_text font_size="0.9" text_align="center" text_color="#726A60"]

<p><em>Kênh thanh toán hợp lệ duy nhất: trực tiếp trên ứng dụng AI Type qua mã VietQR — <strong>Vietcombank 0441000725568 - Nguyễn Quang Yên</strong>.</em></p>
[/ux_text]

[/col]

[/row]

[/section]
[section label="Vì sao chọn AI Type" bg_color="rgb(250, 247, 242)" padding="56px"]

[scroll_to title="Sản phẩm" link="sanpham" bullet="false"]

[row style="normal" h_align="center" class="aitype-safe-row"]

[col span="12" span__sm="12"]

[title text="Vì sao người sáng tạo chọn AI Type?" tag_name="h2" margin_top="0px" margin_bottom="8px" class="aitype-sec-title"]

[ux_text font_size="1" text_align="left"]

<p>Sự yên tĩnh cho tư duy, độ bền bỉ cho nhịp xuất bản hằng ngày và quyền làm chủ trọn vẹn kho bản thảo riêng.</p>
[/ux_text]

[/col]

[/row]
[row style="small" col_bg_radius="10" v_align="equal" h_align="center" class="aitype-safe-row"]

[col span="3" span__md="6" span__sm="12"]

[featured_box img="1445" img_width="72" pos="center" title="Lưu cục bộ an toàn" font_size="small"]

[ux_text font_size="0.95"]

<p>Bản thảo và dự án lưu trực tiếp ngay trên máy tính cá nhân, tốc độ mở tức thì và sao lưu chủ động một chạm.</p>
[/ux_text]

[/featured_box]

[/col]
[col span="3" span__md="6" span__sm="12"]

[featured_box img="1567" img_width="72" pos="center" title="Đa nền tảng & Tự cập nhật" font_size="small"]

[ux_text font_size="0.95"]

<p>Cài đặt gọn nhẹ trên Windows, macOS và Ubuntu; tự động tải phiên bản mới ngay bên trong ứng dụng.</p>
[/ux_text]

[/featured_box]

[/col]
[col span="3" span__md="6" span__sm="12"]

[featured_box img="1566" img_width="72" pos="center" title="3 Tầng AI liền mạch" font_size="small"]

[ux_text font_size="0.95"]

<p>Chuyển đổi linh hoạt giữa Mì Tôm AI, Trợ lý công việc và Google Gemini giúp tiến độ sáng tạo không bị đứt quãng.</p>
[/ux_text]

[/featured_box]

[/col]
[col span="3" span__md="6" span__sm="12"]

[featured_box img="1565" img_width="72" pos="center" title="Hỗ trợ trực tiếp" font_size="small"]

[ux_text font_size="0.95"]

<p>Đồng hành sát sao qua diễn đàn <strong>type.vn</strong>, Telegram <strong>@AITypeSupport_bot</strong> và email <strong>typevn@gmail.com</strong>.</p>
[/ux_text]

[/featured_box]

[/col]

[/row]

[/section]
[section label="Bắt đầu nhanh" bg_color="rgb(242, 236, 225)" padding="52px"]

[row style="normal" h_align="center" class="aitype-safe-row"]

[col span="6" span__sm="12"]

[ux_text text_align="left" text_color="#1F1C18"]

<h3>Mục lục bắt đầu nhanh — AI Type v1.3.29</h3>
[/ux_text]
[divider align="left" width="44px" height="2px" color="#A63D2F"]

[ux_menu divider="solid"]

[ux_menu_link text="1. Cài đặt AI Type & tự động cập nhật trong ứng dụng" link="/huong-dan-cai-dat-ai-type-va-tu-dong-cap-nhat.html"]
[ux_menu_link text="2. Đăng ký tài khoản type.vn & đăng nhập nhanh Google" link="/dang-ky-tai-khoan-ai-type-o-dau.html"]
[ux_menu_link text="3. Mua gói 225.000đ/tháng, VietQR & Khôi phục tài khoản" link="/huong-dan-cach-nhan-key-va-kich-hoat-phan-mem-ai-type.html"]
[ux_menu_link text="4. Hệ thống 3 tầng AI: Làm việc mượt mà, không gián đoạn" link="/hieu-dung-3-tang-ai-trong-ai-type-mi-tom-ai-ai-agent-gemini.html"]
[ux_menu_link text="5. Chế độ Lưu cục bộ & sao lưu dữ liệu an toàn" link="/che-do-luu-cuc-bo-va-dong-bo-may-chu-trong-ai-type.html"]
[ux_menu_link text="6. Hệ thống phân quyền các nhóm tính năng mở rộng" link="/he-thong-phan-quyen-nhom-tinh-nang-tren-ai-type.html"]

[/ux_menu]

[/col]
[col span="6" span__sm="12"]

[ux_text text_align="left" text_color="#1F1C18"]

<h3>AI Type dành cho ai?</h3>
[/ux_text]
[divider align="left" width="44px" height="2px" color="#8C3B2B"]

[ux_text text_align="left"]

<p><strong>Người cầm bút &amp; Làm SEO:</strong> Rèn chữ, lên dàn ý, chỉnh sửa ảnh minh họa, kiểm tra SEO, theo dõi báo cáo Google và xuất bản bài viết lên WordPress nhanh gọn.</p>
<p><strong>Nhà sáng tạo Video &amp; Podcast:</strong> Thổi hồn cho kịch bản bằng giọng đọc tự nhiên, dựng video AI đa phong cách và tái tạo video sắc nét để đăng đều đặn lên YouTube, TikTok, Reels.</p>
<p><strong>Chủ shop &amp; Người làm Affiliate:</strong> Đồng bộ sản phẩm Shopee, dựng video hoạt hình theo ảnh mẫu, Lookbook thời trang bắt mắt và triển khai Livestream AI tối ưu đơn hàng.</p>
<p><strong>Doanh nghiệp &amp; Đội nhóm:</strong> Huấn luyện Chatbot từ kho tài liệu nội bộ, lên lịch xuất bản bài viết tự động và giữ kín toàn bộ tài sản nội dung trên máy tính riêng.</p>
<p><em>Lưu ý: AI Type là công cụ đồng hành nâng đỡ tư duy sáng tạo; người dùng chủ động kiểm duyệt nội dung, sao lưu dữ liệu định kỳ và tuân thủ Pháp luật Việt Nam hiện hành.</em></p>
[/ux_text]

[/col]

[/row]

[/section]

<!-- /wp:flatsome/uxbuilder -->"""
}

# ==============================================================================
# PAGE 1682: TẢI XUỐNG (/download)
# ==============================================================================
PAGES[1682] = {
    "title": "Tải xuống phần mềm AI Type v1.3.29 (Windows, macOS, Ubuntu)",
    "content": """<!-- wp:flatsome/uxbuilder -->
[section label="Download AI Type" bg_color="rgb(250, 247, 242)" padding="52px"]

[row style="normal" v_align="middle" h_align="center" class="aitype-safe-row"]

[col span="12" span__sm="12" align="center"]

[ux_text font_size="0.88" text_align="center" class="aitype-eyebrow-box aitype-eyebrow-center"]

<p>Ấn bản mới nhất <strong>v1.3.29</strong> · Cập nhật 09/12/2026 · Bộ cài chính thức trực tiếp từ Google Drive</p>
[/ux_text]

[title text="Tải xuống phần mềm AI Type" tag_name="h1" style="center" margin_top="4px" margin_bottom="10px" class="aitype-sec-title aitype-sec-title-center"]

[ux_text font_size="1" text_align="center"]

<p>Một phòng sáng tác gọn nhẹ cho <strong>Windows</strong>, <strong>macOS</strong> và <strong>Linux (Ubuntu)</strong>, giữ trọn bản thảo và dự án an toàn ngay trên máy tính cá nhân.<br />Tải về và đăng nhập bằng tài khoản <strong>type.vn</strong> hoặc <strong>Google</strong> để bắt đầu dùng gói <strong>Miễn phí</strong> ngay — không cần nhập khóa bản quyền.</p>
[/ux_text]

[gap height="28px"]

[row_inner style="small" v_align="equal" h_align="center" width="full-width"]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2906" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>Windows</strong></h3>
<p>Windows 10, Windows 11 (64-bit)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-win"]

<p>Bộ cài Windows v1.3.29 · 426 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản Windows (.exe)" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-win" link="https://drive.usercontent.google.com/download?id=1g7PxnjKcOa5YZBg1ytjzUb-YlDnQ_csv&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Bản cài qua Microsoft Store (537 MB)" color="primary" style="link" size="small" class="aitype-dl-win-store" link="https://drive.usercontent.google.com/download?id=1urnqZ3i_fFI1oN_fvJo1Mc_hRvMg6BG6&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2905" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>macOS</strong></h3>
<p>Máy Mac chip Apple Silicon (M1–M4)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-mac"]

<p>Bộ cài macOS v1.3.29 · 462 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản macOS" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-mac" link="https://drive.usercontent.google.com/download?id=1ATh8Di55L5dmVBTZDGixSgVDGEUbhYiT&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói nén (.zip · 461 MB)" color="primary" style="link" size="small" class="aitype-dl-mac-zip" link="https://drive.usercontent.google.com/download?id=1QABUanIpG2QawRZRaJJn6wOSalwMFC3I&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2904" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>Linux (Ubuntu)</strong></h3>
<p>Ubuntu 20.04 trở lên (64-bit)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-linux"]

<p>Bộ cài Ubuntu v1.3.29 · 558 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản chạy trực tiếp" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-linux" link="https://drive.usercontent.google.com/download?id=1S5wMi-vcyRI0x_qFiBXHMuLvUE2LAuKP&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói cài Ubuntu (.deb · 480 MB)" color="primary" style="link" size="small" class="aitype-dl-linux-deb" link="https://drive.usercontent.google.com/download?id=1ItFX6fSSkeUWB5sJW2037QRFtazFnTIY&export=download&confirm=t" target="_blank"]

[/col_inner]

[/row_inner]

[gap height="26px"]

[button text="Mở thư mục Google Drive gốc" style="outline" radius="8" size="small" link="https://drive.google.com/drive/folders/1p228LR7CLBpATu2ZuaG4_qHxQpmP_vvr?usp=sharing" target="_blank"]
[button text="Hướng dẫn cài đặt & tự cập nhật" color="secondary" style="outline" radius="8" size="small" link="/huong-dan-cai-dat-ai-type-va-tu-dong-cap-nhat.html"]
[button text="Xem bảng giá 3 gói" style="link" size="small" link="/#download"]
[button text="Liên hệ hỗ trợ" style="link" size="small" link="/lien-he"]

[/col]

[/row]

[gap height="34px"]

[row style="small" v_align="equal" h_align="center" class="aitype-safe-row"]

[col span="6" span__sm="12" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="26px 24px 18px 24px" class="aitype-info-col"]

[ux_text text_align="left"]

<h3>Có gì mới trên AI Type v1.3.29?</h3>
<p><strong>Đồng bộ quyền tức thì &amp; Tách nhóm Kiểm tra SEO:</strong> Ngay khi bạn mua gói hoặc gia hạn trực tiếp trên ứng dụng, toàn bộ quyền sử dụng mới nhất được cập nhật tức thì mà không cần đăng nhập lại; công cụ kiểm tra SEO liên kết cũng được sắp xếp gọn vào nhóm chuyên biệt.</p>
<p><strong>Tích hợp sẵn tăng tốc xử lý &amp; Tinh gọn giao diện:</strong> Sẵn sàng hạ tầng xử lý ảnh và video mạnh mẽ ngay bên trong phần mềm, đồng thời tinh gọn thao tác quét kênh YouTube, xem trước video xu hướng và kéo thả khung thời gian dựng phim mượt mà hơn.</p>
<p><strong>Hình ảnh 4K đa góc &amp; 7 phong cách hoạt hình:</strong> Tạo khung hình nền sắc nét chuẩn <strong>4K</strong> tham chiếu nhiều góc sản phẩm, bắt chước sát phong cách ảnh mẫu, dựng Lookbook thời trang không thoại và tạo ảnh tỉ lệ <strong>4:3</strong>.</p>
<p><strong>Dùng Miễn phí không cần khóa bản quyền &amp; Tự động cập nhật:</strong> Mở dùng ngay bộ viết bài SEO, tạo và sửa ảnh AI, Chat AI trên thanh tiêu đề, đồng bộ WordPress, xem báo cáo Google, lưu giữ dữ liệu riêng trên máy và nhận bản mới chỉ bằng một cú bấm.</p>
[/ux_text]

[/col]
[col span="6" span__sm="12" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="26px 24px 18px 24px" class="aitype-info-col"]

[ux_text text_align="left"]

<h3>Lưu ý cài đặt nhanh &amp; Yêu cầu máy tính</h3>
<p><strong>Trên Windows 10 / 11:</strong> Mở tệp cài đặt vừa tải về và bấm tiếp theo hướng dẫn. Nếu Windows hiện cảnh báo bảo mật ứng dụng mới, chọn <em>More info</em> rồi bấm <em>Run anyway</em> để hoàn tất.</p>
<p><strong>Trên macOS (chip M1–M4):</strong> Mở bộ cài và kéo biểu tượng <strong>AI.Type</strong> vào thư mục <em>Applications</em>. Lần đầu khởi chạy, nhấp chuột phải chọn <em>Open</em> (hoặc cho phép mở trong phần <em>Privacy &amp; Security</em>).</p>
<p><strong>Trên Ubuntu / Linux:</strong> Mở bản chạy trực tiếp (bật quyền thực thi trong mục Thuộc tính của tệp) hoặc nhấp đúp vào gói cài Ubuntu để cài đặt vào danh sách ứng dụng.</p>
<p><strong>Cấu hình khuyến nghị:</strong> Máy tính 64-bit, bộ nhớ RAM từ 8 GB trở lên, còn trống tối thiểu 2 GB dung lượng lưu trữ và có kết nối Internet ổn định.</p>
[/ux_text]

[/col]

[/row]

[/section]

<!-- /wp:flatsome/uxbuilder -->"""
}

# ==============================================================================
# PAGE 308: GIỚI THIỆU
# ==============================================================================
PAGES[308] = {
    "title": "Giới thiệu",
    "content": """<!-- wp:flatsome/uxbuilder -->
[ux_banner height="500px" height__sm="99.99%" bg_color="rgb(255,255,255)"]

[ux_image id="1791" image_size="original" height="500px" position_x="50" position_x__sm="50" position_y="50" position_y__sm="50"]

[text_box width="50" position_x="5" position_y="50" text_align="left" text_depth="1"]

<h4>Không chỉ là một phần mềm viết bài tự động, AI Type còn là người bạn đồng hành tin cậy trên hành trình sáng tạo nội dung bền vững của bạn.</h4>

[/text_box]

[/ux_banner]
[section bg_color="rgb(250, 247, 242)"]

[row v_align="equal" h_align="center"]

[col span="8" span__sm="12"]

[ux_text]

<h2>Giới thiệu về phần mềm AI Type</h2>
<p>Chào bạn! Nếu bạn đang tìm một không gian gọn gàng để viết bài nhanh hơn, làm hình ảnh đẹp hơn và dựng video trọn vẹn ngay trên máy tính mà không phải mở hàng chục công cụ rời rạc, <strong>AI Type</strong> được tạo ra dành riêng cho công việc đó.</p>

<h2>AI Type giúp bạn sáng tạo nội dung nhanh và đều đặn như thế nào?</h2>
<p>AI Type là phần mềm máy tính đồng hành cùng người làm nội dung, SEO, chủ shop và đội nhóm tiếp thị, giúp rút ngắn thời gian sản xuất từ ý tưởng ban đầu đến sản phẩm hoàn chỉnh.</p>
<p><strong>Trợ lý viết bài chuẩn SEO thông minh:</strong> Lên dàn ý mạch lạc, gợi ý câu chữ tự nhiên, chấm điểm tối ưu công cụ tìm kiếm và đăng thẳng lên website WordPress chỉ với vài thao tác.</p>
<p><strong>Kho ý tưởng và văn phong linh hoạt:</strong> Dễ dàng xây dựng mẫu nội dung riêng theo từng chiến dịch, tái sử dụng tư liệu từ YouTube, Facebook, TikTok để tạo góc nhìn mới mang dấu ấn cá nhân.</p>
<p><strong>Trọn bộ hình ảnh, giọng đọc và video AI:</strong> Không chỉ dừng lại ở con chữ, bạn có thể tạo và chỉnh sửa ảnh minh họa, chuyển kịch bản thành giọng đọc tự nhiên, dựng video sắc nét và huấn luyện Chatbot bán hàng ngay trên cùng một ứng dụng.</p>
<p>Ví dụ thực tế: khi cần viết một bài đánh giá sản phẩm mới kèm hình ảnh và video ngắn giới thiệu, thay vì ngồi gõ từ con số 0 rồi nhảy qua nhiều trang web khác nhau, bạn chỉ cần đưa chủ đề vào AI Type, chọn phong cách mong muốn, chỉnh sửa lại theo trải nghiệm thật của mình rồi xuất bản đồng bộ trong tích tắc.</p>

<h2>Làm sao để bắt đầu sử dụng AI Type?</h2>
<p><strong>Bước 1 — Tải phần mềm chính thức:</strong> Truy cập trang <a href="https://ai.type.vn/download">Tải xuống AI Type</a> để chọn đúng bộ cài cho máy tính Windows, macOS hoặc Ubuntu của bạn.</p>
<p><strong>Bước 2 — Trải nghiệm ngay gói Miễn phí:</strong> Đăng nhập bằng tài khoản <a href="https://type.vn" target="_blank" rel="noopener noreferrer">type.vn</a> hoặc Google là bạn đã có thể mở dùng ngay bộ công cụ viết bài SEO, tạo và sửa ảnh AI, Chat AI, đồng bộ WordPress và xem báo cáo Google mà không cần nhập khóa bản quyền.</p>
<p><strong>Bước 3 — Khám phá tài liệu hướng dẫn và nâng cấp khi cần:</strong> Tham khảo các bài hướng dẫn chi tiết trên <a href="https://ai.type.vn/huong-dan">ai.type.vn</a> để khai thác tối đa sức mạnh phần mềm. Khi công việc mở rộng sang giọng đọc AI, dựng video, Chatbot hay bán hàng tự động, bạn có thể nâng cấp trực tiếp ngay bên trong ứng dụng.</p>
<p><strong>Lời khuyên nhỏ dành cho bạn:</strong> Hãy dùng AI Type để gánh phần nặng nhọc như nghiên cứu, lên khung sườn và hoàn thiện hình ảnh, còn bạn dành trọn tâm trí để thổi hồn, trải nghiệm thực tế và góc nhìn riêng vào từng sản phẩm nội dung.</p>
<p>Chúc bạn luôn giữ được cảm hứng viết lách đều đặn và gặt hái thật nhiều kết quả rực rỡ cùng AI Type! Mình là <strong>Yên Nguyễn AI</strong>.</p>

[/ux_text]

[/col]

[/row]

[/section]

<!-- /wp:flatsome/uxbuilder -->"""
}

# ==============================================================================
# PAGE 91: LIÊN HỆ
# ==============================================================================
PAGES[91] = {
    "title": "Liên hệ",
    "content": """<!-- wp:flatsome/uxbuilder -->
[section bg_color="rgb(250, 247, 242)"]

[row h_align="center"]

[col span="10" span__sm="12"]

[ux_text]
<h3><a href="https://type.vn/" target="_blank" rel="noopener">Diễn đàn Thế giới công nghệ AI — Type.vn</a></h3>
[/ux_text]
[ux_image id="2922" height="56.25%" class="br-10"]

[ux_text]
<p>Thân mời anh em tham gia giao lưu, chia sẻ kinh nghiệm sử dụng phần mềm và hỏi đáp trực tiếp tại: <a href="https://type.vn" target="_blank" rel="noopener">Diễn đàn Thế giới công nghệ AI — Type.vn</a>.</p>
[/ux_text]

[/col]

[/row]

[/section]
[section label="Thông tin liên hệ" bg_color="rgb(242, 236, 225)" padding="52px"]

[row]

[col span="4" span__sm="12"]

[ux_text font_size="1"]

<h3>Liên hệ trực tiếp</h3>
<p>Quận Tân Bình, TP. Hồ Chí Minh, Việt Nam</p>
<p>Telegram hỗ trợ: <strong>@AITypeSupport_bot</strong><br />Email: <a href="mailto:typevn@gmail.com">typevn@gmail.com</a><br />Website: <a href="https://ai.type.vn">https://ai.type.vn</a></p>
[/ux_text]

[/col]
[col span="4" span__sm="12"]

[ux_text font_size="1"]

<h3>Tư vấn &amp; Bản quyền</h3>
<p>Đăng ký và gia hạn gói sử dụng AI Type</p>
<p>Bạn muốn tìm hiểu bảng giá 3 gói hoặc cách kích hoạt bản quyền? Mời xem ngay <a href="https://ai.type.vn/huong-dan-cach-nhan-key-va-kich-hoat-phan-mem-ai-type.html">hướng dẫn đăng ký và gia hạn AI Type</a>.</p>
[/ux_text]

[/col]
[col span="4" span__sm="12"]

[ux_text font_size="1"]

<h3>Hỗ trợ sử dụng</h3>
<p>Giải đáp nhanh mọi thắc mắc</p>
<p>Cần trợ giúp cài đặt hoặc hướng dẫn sử dụng các công cụ trong AI Type? Bạn có thể hỏi ngay trợ lý Chatbot ở góc dưới màn hình hoặc nhắn Telegram <strong>@AITypeSupport_bot</strong> (08:00 - 22:00, Thứ 2 - Thứ 5).</p>
[/ux_text]

[/col]

[/row]

[/section]

<!-- /wp:flatsome/uxbuilder -->"""
}

# ==============================================================================
# PAGE 92: HƯỚNG DẪN (Posts page placeholder)
# ==============================================================================
PAGES[92] = {
    "title": "Hướng dẫn",
    "content": """<!-- wp:paragraph -->
<p>Tổng hợp hướng dẫn cài đặt, kích hoạt bản quyền và khai thác hiệu quả các tính năng của phần mềm AI Type.</p>
<!-- /wp:paragraph -->"""
}

# ==============================================================================
# PAGE 3630: TÍNH NĂNG
# ==============================================================================
PAGES[3630] = {
    "title": "Tính năng",
    "content": """<!-- wp:paragraph -->
<p>Khám phá trọn bộ công cụ sáng tạo nội dung, tạo hình ảnh, giọng đọc, dựng video AI và tự động hóa tích hợp sẵn trong phần mềm AI Type.</p>
<!-- /wp:paragraph -->"""
}

# ==============================================================================
# PAGE 3: CHÍNH SÁCH BẢO MẬT (Bỏ sạch ul/ol/li + sửa placeholder [Tên Website], ai.tpe.vn)
# ==============================================================================
PAGES[3] = {
    "title": "Chính sách bảo mật",
    "content": """<!-- wp:flatsome/uxbuilder -->
[section bg_color="rgb(250, 247, 242)" padding="56px"]

[row style="large" v_align="middle" h_align="center"]

[col span="8" span__sm="12"]

[ux_text font_size="1"]

<h1>Chính sách bảo mật</h1>
<p><em>Cập nhật mới nhất: 09/12/2026 — Áp dụng cho website và dịch vụ phần mềm tại ai.type.vn</em></p>

<h2>1. Mục đích và phạm vi áp dụng</h2>
<p>Chính sách bảo mật này quy định cách thức <strong>AI Type (ai.type.vn)</strong> thu thập, sử dụng, lưu trữ và bảo vệ thông tin cá nhân của người dùng khi truy cập website, tải phần mềm và sử dụng các dịch vụ hỗ trợ đi kèm.</p>
<p>Bằng việc truy cập, đăng ký tài khoản, tải xuống phần mềm hoặc liên hệ hỗ trợ trên <strong>ai.type.vn</strong>, bạn xác nhận đã đọc, hiểu và đồng ý với các điều khoản trong Chính sách này.</p>

<h2>2. Thông tin chúng tôi thu thập</h2>
<p>Tùy theo mức độ bạn tương tác và sử dụng dịch vụ, chúng tôi có thể tiếp nhận các nhóm thông tin sau:</p>
<p><strong>2.1. Thông tin bạn chủ động cung cấp:</strong> Bao gồm họ tên hoặc tên hiển thị, địa chỉ email, thông tin tài khoản đăng nhập (mật khẩu luôn được bảo vệ an toàn, không lưu ở dạng đọc được) cùng nội dung góp ý, đánh giá hoặc yêu cầu hỗ trợ bạn gửi tới chúng tôi.</p>
<p><strong>2.2. Thông tin ghi nhận tự động khi truy cập website:</strong> Bao gồm địa chỉ truy cập mạng, loại thiết bị, trình duyệt, hệ điều hành, thời điểm xem trang, lượt tải bộ cài và dữ liệu cookie cơ bản nhằm giữ cho trang web vận hành ổn định.</p>
<p><strong>2.3. Thông tin từ đối tác thống kê:</strong> Website có thể sử dụng dịch vụ đo lường lượt truy cập phổ biến (như Google Analytics) để hiểu nhu cầu độc giả và cải thiện trải nghiệm. Các bên thứ ba này áp dụng chính sách bảo mật độc lập của riêng họ.</p>

<h2>3. Mục đích sử dụng thông tin</h2>
<p><strong>Cung cấp và duy trì dịch vụ:</strong> Hỗ trợ bạn tải bộ cài chính thức, xác thực tài khoản, đồng bộ quyền sử dụng gói dịch vụ và khôi phục bản quyền khi đổi máy tính.</p>
<p><strong>Nâng cao trải nghiệm người dùng:</strong> Thống kê lượt xem và lượt tải để tối ưu tốc độ website, nội dung hướng dẫn và chất lượng phần mềm ngày càng tốt hơn.</p>
<p><strong>Hỗ trợ và chăm sóc khách hàng:</strong> Tiếp nhận, giải đáp thắc mắc, xử lý yêu cầu hỗ trợ kỹ thuật và gửi thông báo quan trọng liên quan đến bản quyền hoặc thay đổi chính sách.</p>
<p><strong>Thông báo cập nhật sản phẩm:</strong> Gửi tin tức về phiên bản mới, bài hướng dẫn hữu ích hoặc chương trình ưu đãi khi bạn đồng ý nhận thông tin.</p>

<h2>4. Sử dụng Cookie</h2>
<p>Cookie là các tệp nhỏ được trình duyệt lưu lại khi bạn ghé thăm website nhằm ghi nhớ phiên đăng nhập, tùy chọn hiển thị và hỗ trợ thống kê chất lượng truy cập. Bạn luôn có thể tắt hoặc xóa cookie trong phần cài đặt của trình duyệt; tuy nhiên một số tiện ích trên website có thể hoạt động kém thuận tiện hơn khi tắt cookie.</p>

<h2>5. Chia sẻ thông tin với bên thứ ba</h2>
<p>Chúng tôi <strong>không bán hoặc cho thuê</strong> thông tin cá nhân của người dùng dưới bất kỳ hình thức nào. Dữ liệu chỉ có thể được chia sẻ trong những trường hợp thật sự cần thiết sau:</p>
<p><strong>Đơn vị hỗ trợ vận hành thiết yếu:</strong> Các nhà cung cấp dịch vụ gửi email thông báo hoặc thống kê truy cập phục vụ trực tiếp cho hoạt động của website và cam kết giữ kín thông tin.</p>
<p><strong>Theo yêu cầu pháp luật:</strong> Khi có yêu cầu chính thức từ cơ quan nhà nước có thẩm quyền theo quy định pháp luật hiện hành.</p>
<p><strong>Thống kê tổng hợp ẩn danh:</strong> Các số liệu tổng quan không định danh cá nhân về lượt truy cập hoặc xu hướng sử dụng nhằm phục vụ cải tiến sản phẩm.</p>

<h2>6. Liên kết ngoài website</h2>
<p>Website có thể dẫn liên kết tới kho tải bộ cài chính thức, diễn đàn cộng đồng hoặc các trang hướng dẫn bên ngoài. Chúng tôi không kiểm soát nội dung và chính sách riêng tư của các trang web bên thứ ba; bạn nên tham khảo chính sách bảo mật tương ứng khi truy cập.</p>

<h2>7. An toàn dữ liệu và trách nhiệm sao lưu</h2>
<p>Chúng tôi áp dụng kết nối bảo mật mã hóa, bảo vệ mật khẩu tài khoản và giới hạn quyền tiếp cận thông tin cá nhân trong phạm vi cần thiết. Bên cạnh đó, với dữ liệu công việc lưu trực tiếp trên máy tính cá nhân của bạn trong phần mềm AI Type, bạn có toàn quyền làm chủ và cần chủ động sao lưu định kỳ để phòng ngừa sự cố thiết bị hoặc xóa nhầm.</p>

<h2>8. Quyền của người dùng</h2>
<p><strong>Cập nhật và chỉnh sửa thông tin:</strong> Bạn có thể tự điều chỉnh thông tin cá nhân trong phần quản lý tài khoản hoặc liên hệ với chúng tôi để được hỗ trợ cập nhật.</p>
<p><strong>Yêu cầu xóa dữ liệu hoặc tài khoản:</strong> Bạn có quyền đề nghị xóa tài khoản và dữ liệu cá nhân liên quan, ngoại trừ các thông tin bắt buộc lưu giữ theo quy định pháp luật.</p>
<p><strong>Từ chối nhận thư thông báo:</strong> Bạn có thể hủy đăng ký nhận email thông tin mới bất kỳ lúc nào thông qua hướng dẫn đính kèm trong thư hoặc liên hệ trực tiếp với chúng tôi.</p>

<h2>9. Bảo mật đối với trẻ em</h2>
<p>Website <strong>ai.type.vn</strong> không hướng tới đối tượng trẻ em dưới 13 tuổi và không cố ý thu thập thông tin cá nhân của trẻ em. Nếu phụ huynh hoặc người giám hộ phát hiện thông tin được gửi nhầm, vui lòng liên hệ ngay để chúng tôi kịp thời hỗ trợ xóa bỏ.</p>

<h2>10. Thay đổi Chính sách bảo mật</h2>
<p>Chính sách này có thể được điều chỉnh theo tiến độ phát triển tính năng sản phẩm hoặc thay đổi về quy định pháp luật. Phiên bản mới nhất luôn được công bố công khai kèm ngày cập nhật tại trang này.</p>

<h2>11. Thông tin liên hệ</h2>
<p>Mọi câu hỏi, góp ý hoặc yêu cầu liên quan đến Chính sách bảo mật, xin vui lòng liên hệ qua website chính thức <a href="https://ai.type.vn">https://ai.type.vn</a>, Telegram <strong>@AITypeSupport_bot</strong> hoặc email hỗ trợ <strong><a href="mailto:typevn@gmail.com">typevn@gmail.com</a></strong>.</p>

[/ux_text]

[/col]

[/row]

[/section]

<!-- /wp:flatsome/uxbuilder -->"""
}

# ==============================================================================
# PAGE 3442: DỊCH VỤ THIẾT KẾ WEBSITE TRỌN GÓI (Bỏ ul/li + bỏ lộ framework Astro + sửa typo)
# ==============================================================================
PAGES[3442] = {
    "title": "Dịch vụ thiết kế Website trọn gói theo yêu cầu",
    "content": """<!-- wp:paragraph -->
<p>Bạn đang tìm kiếm một website không chỉ đẹp mắt, chuyên nghiệp mà còn mang đậm dấu ấn thương hiệu và đem lại hiệu quả kinh doanh rõ rệt? Dịch vụ thiết kế website trọn gói theo yêu cầu của chúng tôi là giải pháp đồng hành từ khâu lên ý tưởng đến khi vận hành ổn định, kết hợp giữa tư duy thẩm mỹ tinh tế và trải nghiệm mượt mà cho khách hàng của bạn.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">Kiến tạo Website độc bản theo yêu cầu — Giải pháp trọn gói cho thương hiệu của bạn</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Khác với những mẫu giao diện đại trà rập khuôn, mỗi website do chúng tôi thực hiện đều được chăm chút tỉ mỉ theo câu chuyện riêng, tốc độ tải siêu nhanh và sẵn sàng thân thiện với công cụ tìm kiếm ngay ngày đầu ra mắt.</p>
<!-- /wp:paragraph -->

<!-- wp:heading {"level":3} -->
<h3 class="wp-block-heading">1. Thiết kế độc bản — Thể hiện đúng bản sắc thương hiệu</h3>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Cá nhân hóa theo thương hiệu:</strong> Từng bố cục, bảng màu, kiểu chữ và nhịp trình bày được thiết kế riêng dựa trên giá trị cốt lõi và chân dung khách hàng mục tiêu của bạn, không sao chép khuôn mẫu có sẵn.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Tỉ mỉ trong từng điểm chạm:</strong> Giao diện cân đối trên cả máy tính lẫn điện thoại, giúp khách hàng cảm nhận ngay sự chuyên nghiệp, đáng tin cậy ngay từ giây đầu tiên ghé thăm.</p>
<!-- /wp:paragraph -->

<!-- wp:heading {"level":3} -->
<h3 class="wp-block-heading">2. Đo ni đóng giày theo đúng nhu cầu kinh doanh</h3>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Đáp ứng đa dạng mục tiêu:</strong> Từ trang giới thiệu doanh nghiệp, trang hồ sơ cá nhân, blog chia sẻ kiến thức đến trang bán hàng chuyên nghiệp, mọi tính năng đều được bố trí hợp lý phục vụ tối đa mục tiêu chuyển đổi.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Đồng hành chặt chẽ và dễ dàng mở rộng:</strong> Bạn trực tiếp tham gia góp ý từ bản phác thảo đến bản hoàn thiện; website luôn sẵn sàng nâng cấp, bổ sung thêm chuyên mục và tính năng mới khi quy mô kinh doanh lớn mạnh.</p>
<!-- /wp:paragraph -->

<!-- wp:heading {"level":3} -->
<h3 class="wp-block-heading">3. Tốc độ mượt mà, chuẩn SEO và tối ưu chi phí vận hành</h3>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Tải trang nhanh và ổn định:</strong> Khách hàng mở trang gần như tức thì trên mọi thiết bị, hạn chế tỷ lệ thoát trang và tạo ấn tượng tích cực khi tìm hiểu sản phẩm, dịch vụ.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Sẵn sàng tăng hạng trên Google:</strong> Cấu trúc nội dung rõ ràng, tối ưu tốt các yếu tố SEO cốt lõi ngay từ đầu giúp website dễ dàng thu hút lượng truy cập tự nhiên chất lượng.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>An toàn và tiết kiệm lâu dài:</strong> Hệ thống vận hành tinh gọn, ít lỗi vặt, bảo mật cao và tối ưu chi phí duy trì hằng năm cho doanh nghiệp.</p>
<!-- /wp:paragraph -->

<!-- wp:heading {"level":3} -->
<h3 class="wp-block-heading">4. Dịch vụ trọn gói — An tâm tuyệt đối từ A đến Z</h3>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Tư vấn chiến lược và xây dựng cấu trúc:</strong> Cùng bạn phân tích nhu cầu, định vị khách hàng và sắp xếp nội dung hợp lý trước khi bắt tay thiết kế.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Hoàn thiện trọn bộ và bàn giao dễ dùng:</strong> Hỗ trợ kết nối tên miền, đưa website hoạt động ổn định trên Internet, tối ưu SEO cơ bản, hướng dẫn quản trị chi tiết và đồng hành hỗ trợ lâu dài sau bàn giao.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Hãy để chúng tôi giúp bạn sở hữu một website đẳng cấp, khác biệt và sinh lời bền vững. Liên hệ ngay qua <a href="https://ai.type.vn/lien-he">trang Liên hệ</a> hoặc nhắn trực tiếp Telegram @AITypeSupport_bot để nhận tư vấn miễn phí!</strong></p>
<!-- /wp:paragraph -->"""
}

for pid, info in PAGES.items():
    with open(os.path.join(OUT, f"{pid}.html"), "w", encoding="utf-8") as f:
        f.write(info["content"].strip() + "\n")
    with open(os.path.join(OUT, f"{pid}.title"), "w", encoding="utf-8") as f:
        f.write(info["title"].strip())

print(f"Generated {len(PAGES)} core pages successfully.")

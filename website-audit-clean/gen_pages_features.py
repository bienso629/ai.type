#!/usr/bin/env python3
"""Generate clean, ul/li-free, zero-tech-leak HTML for feature pages (3247, 3249, 3251, 3253, 3822-3825) and VinTrans pages (3776, 3783)."""
import os, re

OUT = "/home/yenai/Documents/Projects/Typing/ai.type/website-audit-clean/cleaned/pages"
os.makedirs(OUT, exist_ok=True)

PAGES = {}

# ==============================================================================
# PAGE 3247: TẠO BÀI VIẾT
# ==============================================================================
PAGES[3247] = {
    "title": "Tạo bài viết",
    "content": """<!-- wp:flatsome/uxbuilder -->
[ux_banner height="540px" bg_color="rgb(255,255,255)" bg_overlay__sm="rgba(0, 0, 0, 0.3)"]

[text_box width="100" width__sm="80" animate="fadeInLeft" position_x="50" position_x__sm="50" position_y="50" position_y__sm="50"]

[row style="collapse" v_align="middle"]

[col span="6" span__sm="12"]

[ux_image_box style="label" img="3608" image_size="large" depth="5" depth_hover="4" text_bg="rgba(255, 255, 255, 0)" text_color="dark" class="br-10"]


[/ux_image_box]

[/col]
[col span="6" span__sm="12" padding="5% 5% 5% 5%" max_width="520px"]

[ux_text text_color="rgb(0,0,0)"]

<h3 class="alt-font">Màn hình Viết 247</h3>
<h2 class="uppercase"><strong>CÔNG CỤ AI TYPE</strong></h2>
<p>Giữa nhịp sống số vội vã, viết liên tục mỗi ngày giúp bạn làm rõ suy nghĩ, rèn luyện tư duy mạch lạc và lan tỏa câu chuyện thương hiệu bền bỉ hơn.</p>
[/ux_text]
[button text="Dùng miễn phí" color="secondary" style="outline" radius="99" link="https://ai.type.vn/download"]


[/col]

[/row]

[/text_box]

[/ux_banner]
[ux_banner height="540px" bg="8957" bg_color="rgb(255,255,255)" bg_pos="60% 16%" parallax="3"]

[text_box width="100" width__sm="82" animate="fadeInRight" position_x="50" position_x__sm="50" position_y="50" position_y__sm="50"]

[row v_align="middle"]

[col span="6" span__sm="12"]

[ux_text text_color="rgb(0,0,0)"]

<h3 class="alt-font">Hoàn thiện</h3>
<h2 class="uppercase"><strong>CÂU CHUYỆN CỦA BẠN</strong></h2>
<p>AI gợi mở cho bạn một khung dàn ý sắc bén, còn bạn thổi hồn và trải nghiệm thực tế để biến nó thành một bài viết chạm tới người đọc.</p>
[/ux_text]
[button text="Khám phá bảng giá" color="success" style="outline" radius="99" link="https://ai.type.vn/#download"]


[/col]
[col span="6" span__sm="12"]

[ux_image_box style="label" img="3648" image_size="large" depth="5" depth_hover="4" text_bg="rgba(255, 255, 255, 0)" text_color="dark" class="br-10"]


[/ux_image_box]

[/col]

[/row]

[/text_box]

[/ux_banner]
[row style="large" col_style="dashed"]

[col span="4" span__sm="12"]

[featured_box]

<h3>Dựng Video từ bài viết</h3>
<p>Viết ra để có thể nhân bản sang nhiều định dạng: từ mỗi bài viết trên AI Type, bạn dễ dàng tách thành kịch bản ngắn và dựng thành thước phim hoàn chỉnh.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Tạo kịch bản liền mạch</h3>
<p>Để tạo nên một câu chuyện lôi cuốn không thể thiếu phần kịch bản chi tiết. AI Type giúp bạn lên kịch bản cho từng bài viết lẫn cả tuyển tập dài kỳ thật gọn gàng.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Sửa và rẽ nhánh dàn ý</h3>
<p>Bạn có thể linh hoạt thay đổi hướng triển khai, mở thêm góc nhìn mới hoặc lưu nhiều phiên bản nội dung khác nhau cho cùng một chủ đề.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Tạo hình ảnh minh họa</h3>
<p>Tạo trực tiếp hình ảnh minh họa khớp với từng đoạn văn ngay trên màn hình viết bài, giúp nội dung trực quan, sinh động và cuốn hút hơn hẳn.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Hoàn thiện Video nhanh gọn</h3>
<p>Dễ dàng thêm khung hình trang trí mang dấu ấn riêng và tạo phụ đề chuẩn xác cho video ngay trong quy trình làm việc của AI Type.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Xuất bản thảo PDF tiện lợi</h3>
<p>Xuất nhanh bài viết thành tệp PDF trình bày sạch đẹp để gửi duyệt cho khách hàng, chia sẻ với đội nhóm hoặc lưu làm tài liệu riêng.</p>

[/featured_box]

[/col]

[/row]
[gap height="60px"]

[row style="large" col_style="dashed" v_align="middle"]

[col span__sm="12" class="br-10"]

[accordion title="Các tính năng soạn thảo nổi bật" faq_schema="true"]

[accordion-item title="Tìm kiếm ý tưởng trên Internet"]

<p>Internet là kho ý tưởng rộng lớn để bạn nghiên cứu và khai thác chủ đề mỗi ngày. AI Type giúp gom gọn nguồn tham khảo để bạn dành trọn thời gian cho góc nhìn và chiêm nghiệm của riêng mình.</p>

[/accordion-item]
[accordion-item title="Lên ý tưởng chuyên sâu bằng AI"]

<p>Vào những ngày bí ý tưởng, tính năng tổng hợp kiến thức chuyên sâu trong AI Type sẽ gợi ý nhanh các góc khai thác mới mẻ và hệ thống hóa luận điểm để bạn bắt tay vào viết ngay.</p>

[/accordion-item]
[accordion-item title="Viết lại nội dung từ đường dẫn tham khảo"]

<p>Chỉ cần đưa vào đường dẫn bài tham khảo, AI Type sẽ đề xuất dàn ý mới và giúp bạn viết lại theo văn phong riêng phù hợp đúng định hướng website của bạn.</p>

[/accordion-item]
[accordion-item title="Chuyển thể nội dung từ Video"]

<p>Thay vì tốn hàng giờ ngồi chép lại từng câu trong video dài, bạn có thể nhờ AI Type tóm tắt ý chính, diễn giải rõ ràng và phát triển thành bài viết sâu sắc trên blog.</p>

[/accordion-item]
[accordion-item title="Tạo giọng đọc cho bài viết"]

<p>Nếu bạn làm Vlog hay Podcast, AI Type hỗ trợ chuyển ngay đoạn văn thành giọng đọc tự nhiên hoặc tạo bản đọc mang sắc thái riêng cho kênh của bạn.</p>

[/accordion-item]
[accordion-item title="Gợi ý và gắn liên kết nội bộ chuẩn SEO"]

<p>Tự động gợi ý các bài viết liên quan trên website để xây dựng mạng lưới liên kết chặt chẽ, giúp độc giả ở lại lâu hơn và cải thiện thứ hạng trên Google.</p>

[/accordion-item]

[/accordion]

[/col]

[/row]
[gap]

<!-- /wp:flatsome/uxbuilder -->"""
}

# ==============================================================================
# PAGE 3249: CHATBOT AI, XU HƯỚNG & KIỂM TRA SEO
# ==============================================================================
PAGES[3249] = {
    "title": "Chatbot AI, Xu hướng & Kiểm tra SEO",
    "content": """<!-- wp:flatsome/uxbuilder -->
[section label="Hero Chatbot & Dữ liệu" bg_color="rgb(250, 247, 242)" padding="40px"]

[row style="normal" v_align="middle" h_align="center"]

[col span="6" span__sm="12"]

[ux_text font_size="0.86" class="aitype-eyebrow-box"]

<p><strong>Gói Mở rộng</strong> · Kích hoạt linh hoạt theo nhu cầu trên nền Tiêu chuẩn</p>
[/ux_text]
[title text="Chatbot AI học tài liệu, Quét xu hướng, Tổng hợp dữ liệu & Kiểm tra SEO" tag_name="h1" margin_top="6px" margin_bottom="12px" class="aitype-hero-h1"]

[ux_text font_size="1"]

<p>Huấn luyện trợ lý Chatbot trả lời chính xác dựa trên tài liệu nội bộ (PDF, Word, nội dung website); kết hợp bộ công cụ săn chủ đề nóng mạng xã hội để chọn lọc đăng Facebook, tổng hợp dữ liệu thị trường tự động và Kiểm tra SEO liên kết hàng loạt.</p>
[/ux_text]
[button text="Xem chi tiết phân quyền" color="secondary" radius="8" link="/he-thong-phan-quyen-nhom-tinh-nang-tren-ai-type.html"]
[button text="Tải xuống v1.3.29" color="primary" style="outline" radius="8" link="/download"]

[/col]
[col span="6" span__sm="12"]

[ux_image id="3610" image_size="large" class="aitype-ui-shot"]

[/col]

[/row]

[/section]
[section label="Tính năng Chatbot & Thu thập dữ liệu" bg_color="rgb(242, 236, 225)" padding="48px"]

[row style="normal" h_align="center"]

[col span="12" span__sm="12"]

[title text="6 tính năng cốt lõi cho đội nhóm kinh doanh & nghiên cứu thị trường" tag_name="h2" margin_top="0px" margin_bottom="12px"]

[/col]

[/row]
[row style="small" col_style="dashed" v_align="equal"]

[col span="4" span__sm="12"]

[featured_box]

<h3>Chọn đúng tài liệu để Chatbot học</h3>
<p>Tải lên bảng giá sản phẩm, hồ sơ giới thiệu, tài liệu PDF/Word hoặc nhập địa chỉ website để Chatbot trả lời bám sát tri thức doanh nghiệp, hạn chế sai lệch thông tin.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Chủ động kiểm soát nguồn tri thức</h3>
<p>Dễ dàng thêm mới, cập nhật hoặc gỡ bỏ từng tài liệu học, đồng thời điều chỉnh giọng điệu tư vấn thân thiện đúng với phong cách thương hiệu của bạn.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Tích hợp nhanh lên website WordPress</h3>
<p>Cài đặt tiện ích Simple Chatbot lên website WordPress chỉ sau vài bước cấu hình để trợ lý AI tiếp đón và giải đáp thắc mắc khách hàng suốt 24/7.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Săn xu hướng &amp; Chọn lọc đăng Facebook</h3>
<p>Cập nhật nhanh chủ đề đang được quan tâm trên mạng xã hội với giao diện xem trước gọn gàng; chọn chính xác ảnh hoặc video yêu thích để sáng tạo ảnh mới đa tỉ lệ (bao gồm tỉ lệ <strong>4:3</strong>) hoặc chia sẻ chọn lọc lên trang Facebook.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Tổng hợp thông tin thị trường tự động</h3>
<p>Chỉ cần khai báo nguồn tham khảo cần theo dõi, AI Type tự động gom lọc thông tin trọng tâm về kho dữ liệu riêng giúp bạn tiết kiệm hàng giờ đọc lướt thủ công.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Kiểm tra SEO liên kết &amp; Chuyển sang viết bài</h3>
<p>Rà soát hàng loạt tiêu đề, mô tả, mật độ từ khóa và chất lượng tối ưu trang trong nhóm SEO &amp; Phân tích, kết nối liền mạch sang trình viết bài để cải thiện thứ hạng website nhanh chóng.</p>

[/featured_box]

[/col]

[/row]

[/section]
[section label="FAQ Chatbot & Dữ liệu" bg_color="rgb(250, 247, 242)" padding="44px"]

[row style="normal" h_align="center"]

[col span="12" span__sm="12"]

[accordion title="Câu hỏi thường gặp" faq_schema="true"]

[accordion-item title="Làm sao để kích hoạt nhóm Chatbot AI, Xu hướng hoặc Kiểm tra SEO?"]

<p>Các nhóm tính năng này thuộc gói <strong>Mở rộng</strong>, cho phép bạn chọn kích hoạt đúng nghiệp vụ cần dùng trên nền tài khoản <strong>Tiêu chuẩn</strong> còn hạn. Bạn có thể xem chi tiết từng gói hoặc nhắn Telegram <strong>@AITypeSupport_bot</strong> để được tư vấn nhanh.</p>

[/accordion-item]
[accordion-item title="Chatbot có đọc hiểu được nhiều tài liệu PDF cùng lúc không?"]

<p>Có. Bạn có thể tải lên nhiều tệp PDF, Word song song, đánh dấu chọn phạm vi tài liệu muốn dùng để Chatbot tra cứu và giải đáp đồng thời toàn bộ kho kiến thức đó.</p>

[/accordion-item]
[accordion-item title="Có bài hướng dẫn chi tiết cách gắn Chatbot lên WordPress không?"]

<p>Có. Bạn chỉ cần bấm nút <strong>Xem hướng dẫn Chatbot AI</strong> ngay bên dưới để xem từng bước kết nối tài khoản AI Type và cài đặt lên website WordPress.</p>

[/accordion-item]

[/accordion]

[gap height="24px"]

[row_inner h_align="center"]

[col_inner span="12" align="center"]

[button text="Xem hướng dẫn Chatbot AI" color="primary" radius="8" link="/c/tich-hop-simple-chatbot"]
[button text="Xem bảng giá 3 gói" style="outline" radius="8" link="/#download"]

[/col_inner]

[/row_inner]

[/col]

[/row]

[/section]

<!-- /wp:flatsome/uxbuilder -->"""
}

# ==============================================================================
# PAGE 3251: LỊCH VIẾT BÀI, AFFILIATE & TIỆN ÍCH MỞ RỘNG
# ==============================================================================
PAGES[3251] = {
    "title": "Lịch viết bài, Affiliate & Tiện ích mở rộng",
    "content": """<!-- wp:flatsome/uxbuilder -->
[section label="Hero Tự động hóa, Affiliate & Tiện ích" bg_color="rgb(250, 247, 242)" padding="40px"]

[row style="normal" v_align="middle" h_align="center"]

[col span="6" span__sm="12"]

[ux_text font_size="0.86" class="aitype-eyebrow-box"]

<p><strong>Gói Mở rộng</strong> · Tự động hóa đa kênh &amp; Hệ sinh thái tiện ích</p>
[/ux_text]
[title text="Lịch viết bài, Tự động hóa MXH, Affiliate Shopee & Bộ tiện ích mở rộng" tag_name="h1" margin_top="6px" margin_bottom="12px" class="aitype-hero-h1"]

[ux_text font_size="1"]

<p>Biến AI Type thành trạm vận hành nội dung và bán hàng tự động cho cá nhân lẫn đội nhóm: lên lịch viết bài định kỳ cho website, làm tiếp thị liên kết Shopee kèm chuỗi video Lookbook và Livestream AI, kết hợp bộ tiện ích mở rộng đa kênh và phòng dựng phim 3D.</p>
[/ux_text]
[button text="Xem chi tiết phân quyền" color="secondary" radius="8" link="/he-thong-phan-quyen-nhom-tinh-nang-tren-ai-type.html"]
[button text="Tải xuống v1.3.29" color="primary" style="outline" radius="8" link="/download"]

[/col]
[col span="6" span__sm="12"]

[ux_image id="3607" image_size="large" class="aitype-ui-shot"]

[/col]

[/row]

[/section]
[section label="6 nhóm mở rộng chuyên sâu" bg_color="rgb(242, 236, 225)" padding="48px"]

[row style="normal" h_align="center"]

[col span="12" span__sm="12"]

[title text="6 nhóm tính năng Mở rộng mạnh mẽ nhất trên AI Type v1.3.29" tag_name="h2" margin_top="0px" margin_bottom="12px"]

[/col]

[/row]
[row style="small" col_style="dashed" v_align="equal"]

[col span="4" span__sm="12"]

[featured_box]

<h3>Lịch viết bài định kỳ cho website</h3>
<p>Lập sẵn danh sách chủ đề và khung giờ xuất bản để AI Type duy trì nhịp đăng bài đều đặn cho hệ thống website mỗi ngày mà không cần canh giờ thủ công.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Tự động hóa mạng xã hội &amp; Quy trình làm việc</h3>
<p>Thiết lập kịch bản chăm sóc tương tác mạng xã hội đều đặn và kết nối mượt mà với quy trình vận hành sẵn có của đội nhóm, giảm tối đa thao tác lặp lại.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Affiliate Shopee đa danh mục</h3>
<p>Đồng bộ danh sách sản phẩm hoa hồng hấp dẫn từ Shopee theo nhiều ngành hàng, tạo liên kết tiếp thị nhanh và theo dõi chiến dịch tập trung trên một màn hình.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Video hoạt hình ảnh mẫu, Nền 4K &amp; Lookbook</h3>
<p>Tùy chọn 7 phong cách dựng video (Người thật, Hoạt hình 2D/3D, Anime, Chibi, Đất sét, Theo ảnh mẫu), tạo khung hình nền chuẩn <strong>4K</strong> sắc nét theo nhiều góc sản phẩm, dựng Lookbook thời trang không thoại và phát Livestream AI.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Hệ thống tiện ích mở rộng đa kênh</h3>
<p>Kích hoạt linh hoạt ngay trên ứng dụng bộ tiện ích chuyên sâu gồm: <strong>Quản lý tin nhắn Zalo</strong>, <strong>Trợ lý tự động hóa công việc</strong>, <strong>Tăng tốc xử lý ảnh &amp; video tích hợp sẵn</strong> và <strong>Quản lý hệ thống kênh TikTok</strong>.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Phòng dựng phim 3D &amp; Tạo hình nhân vật</h3>
<p>Không gian tạo hình nhân vật đồng nhất và sắp đặt bối cảnh 3D trực quan dành cho nhà sáng tạo nội dung và đội ngũ sản xuất video chuyên nghiệp.</p>

[/featured_box]

[/col]

[/row]

[/section]
[section label="FAQ Tự động hóa & Tiện ích" bg_color="rgb(250, 247, 242)" padding="44px"]

[row style="normal" h_align="center"]

[col span="12" span__sm="12"]

[accordion title="Câu hỏi thường gặp" faq_schema="true"]

[accordion-item title="Tôi có phải mua tất cả các nhóm Mở rộng cùng lúc không?"]

<p>Không. AI Type phân chia rành mạch 7 nhóm Mở rộng (Chatbot AI, Săn xu hướng &amp; Dữ liệu, Tự động hóa, Affiliate Shopee, Bộ tiện ích mở rộng, Làm phim 3D và Kiểm tra SEO) để bạn chỉ kích hoạt đúng nhóm phục vụ công việc thực tế trên nền tài khoản Tiêu chuẩn. Mọi quyền mới được tự động đồng bộ ngay khi bạn nâng cấp hoặc gia hạn.</p>

[/accordion-item]
[accordion-item title="Tính năng chọn phong cách video và Lookbook không thoại trong Affiliate mang lại lợi ích gì?"]

<p>Bạn có thể biến ảnh sản phẩm thành loạt video đa dạng với 7 phong cách hấp dẫn (từ người thật, hoạt hình 2D/3D, Anime, Chibi, đất sét đến bắt chước sát phong cách ảnh mẫu), tạo nền sắc nét chuẩn 4K theo nhiều góc chụp sản phẩm, kết hợp chế độ Lookbook thời trang không thoại rất hợp để xây kênh TikTok và Reels bán hàng.</p>

[/accordion-item]
[accordion-item title="Bộ tiện ích mở rộng hiện hỗ trợ những nhu cầu nào?"]

<p>Mục Tiện ích mở rộng trên ứng dụng AI Type hỗ trợ 4 nhóm nhu cầu thực chiến: chăm sóc khách hàng trên Zalo, trợ lý tự động hóa công việc, tăng tốc xử lý ảnh và video tích hợp sẵn, và hỗ trợ vận hành nhiều kênh TikTok.</p>

[/accordion-item]

[/accordion]

[gap height="24px"]

[row_inner h_align="center"]

[col_inner span="12" align="center"]

[button text="Xem bảng phân quyền đầy đủ" color="primary" radius="8" link="/he-thong-phan-quyen-nhom-tinh-nang-tren-ai-type.html"]
[button text="Tải xuống AI Type v1.3.29" style="outline" radius="8" link="/download"]

[/col_inner]

[/row_inner]

[/col]

[/row]

[/section]

<!-- /wp:flatsome/uxbuilder -->"""
}

# ==============================================================================
# PAGE 3253: LÀM PODCAST & VIDEO (GIỌNG ĐỌC AI)
# ==============================================================================
PAGES[3253] = {
    "title": "Làm Podcast & Video",
    "content": """<!-- wp:flatsome/uxbuilder -->
[ux_slider type="fade" infinitive="false" nav_size="normal" arrows="false" nav_style="simple" bullets="false" auto_slide="false" pause_hover="false"]

[ux_banner height="100%" bg="3612" bg_size="original" bg_overlay="rgba(0,0,0,.5)" bg_pos="0 0" parallax="10"]

[text_box width="45" width__sm="78" scale__sm="125" position_x="5" position_y="80" text_align="left"]

<h2 class="uppercase"><strong>TẠI SAO BẠN NÊN LÀM PODCAST?</strong></h2>
<p>Âm thanh là cầu nối gần gũi giúp thương hiệu cá nhân và doanh nghiệp đồng hành cùng khán giả ở bất kỳ đâu, mọi lúc trong ngày.</p>
[button text="Bắt đầu làm Podcast" color="white" style="outline" size="large" link="https://ai.type.vn/download"]


[/text_box]

[/ux_banner]

[/ux_slider]
[row style="large" col_style="dashed"]

[col span="4" span__sm="12"]

[featured_box]

<h3>Kho giọng đọc tự nhiên</h3>
<p>AI Type cung cấp sẵn nhiều giọng đọc tiếng Việt truyền cảm, dễ nghe để bạn chuyển kịch bản thành tập Podcast hoặc lời bình video trong vài phút.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Tạo giọng đọc mang dấu ấn riêng</h3>
<p>Chỉ cần một đoạn thu âm ngắn giọng nói của bạn, tính năng làm Podcast trên AI Type có thể tái hiện sắc thái giọng quen thuộc để đọc lại các bài viết yêu thích.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Bền bỉ &amp; Sản xuất liên tục</h3>
<p>Không còn lo khản tiếng hay phải thu đi thu lại nhiều lần vì vấp chữ — bạn có thể sản xuất đều đặn hàng loạt tập Podcast chất lượng ngay trong một ngày.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Nghe trước &amp; Chỉnh nhịp từng đoạn</h3>
<p>Nghe thử trực tiếp từng câu thoại, điều chỉnh tốc độ nhanh chậm và ngắt nghỉ tự nhiên trước khi xuất bản ra các nền tảng chia sẻ.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Lưu trữ &amp; Chia sẻ thuận tiện</h3>
<p>Xuất tệp âm thanh chất lượng rõ nét lưu gọn ngay trên máy tính hoặc đồng bộ kho lưu trữ trực tuyến để bạn toàn tâm sáng tạo nội dung.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Kết nối mượt sang Dựng Video</h3>
<p>Đưa thẳng tệp giọng đọc vừa hoàn thiện sang phòng dựng video trên AI Type để tự động khớp phụ đề và cảnh quay thành thước phim hoàn chỉnh.</p>

[/featured_box]

[/col]

[/row]
[gap]

<!-- /wp:flatsome/uxbuilder -->"""
}

# ==============================================================================
# PAGE 3822: TẠO & SỬA ẢNH AI, CHAT AI
# ==============================================================================
PAGES[3822] = {
    "title": "Tạo & Sửa ảnh AI, Chat AI",
    "content": """<!-- wp:flatsome/uxbuilder -->
[section label="Hero Ảnh AI & Chat AI" bg_color="rgb(250, 247, 242)" padding="40px"]

[row style="normal" v_align="middle" h_align="center"]

[col span="6" span__sm="12"]

[ux_text font_size="0.86" class="aitype-eyebrow-box"]

<p><strong>Gói Miễn phí</strong> · Dùng ngay không cần nhập khóa bản quyền</p>
[/ux_text]
[title text="Tạo & Sửa ảnh AI và Chat AI miễn phí ngay trong AI Type" tag_name="h1" margin_top="6px" margin_bottom="12px" class="aitype-hero-h1"]

[ux_text font_size="1"]

<p>Tạo hình ảnh minh họa sắc nét từ mô tả tiếng Việt, chỉnh sửa ảnh gốc ngay trên phần mềm và mở Chat AI hỏi đáp nhanh trên thanh tiêu đề — tất cả đều sẵn sàng ngay khi bạn tải bản Miễn phí v1.3.29. Ngoài ra, hệ thống còn hỗ trợ nhóm Kiểm tra SEO liên kết chuyên sâu cho tài khoản mở rộng.</p>
[/ux_text]
[button text="Tải miễn phí v1.3.29" color="primary" radius="8" icon="icon-angle-down" link="/download"]
[button text="Xem bảng giá 3 gói" color="primary" style="outline" radius="8" link="/#download"]

[/col]
[col span="6" span__sm="12"]

[ux_image id="3606" image_size="large" class="aitype-ui-shot"]

[/col]

[/row]

[/section]
[section label="Chat AI & SEO" bg_color="rgb(242, 236, 225)" padding="44px"]

[row style="normal" v_align="middle" h_align="center"]

[col span="6" span__sm="12"]

[ux_image id="3605" image_size="large" class="aitype-ui-shot"]

[/col]
[col span="6" span__sm="12"]

[title text="Chat AI sẵn trên thanh tiêu đề & Tích hợp liền mạch với bài viết" tag_name="h2" margin_top="0px" margin_bottom="10px"]

[ux_text font_size="1"]

<p>Không cần chuyển qua lại nhiều tab trình duyệt hay đăng ký rời rạc từng công cụ. Ngay trên góc phải ứng dụng AI Type, bạn có thể bấm mở khung Chat AI để lên ý tưởng, tóm tắt tài liệu và trau chuốt câu chữ tức thì.</p>
<p><strong>Chat AI dùng được ngay ở gói Miễn phí:</strong> Lưu lịch sử hội thoại rõ ràng theo thời gian giúp bạn tra cứu và mở lại bất cứ lúc nào.</p>
<p><strong>Chủ động lựa chọn nguồn AI:</strong> Linh hoạt gắn khóa Google AI cá nhân hoặc bật Mì Tôm AI tiện lợi ngay trong phần Cài đặt của ứng dụng.</p>
<p><strong>Liên thông trực tiếp với bài viết và video:</strong> Hình ảnh tạo ra được lưu sẵn vào thư viện cá nhân trên máy để chèn thẳng vào bài blog hoặc kịch bản video chỉ bằng một cú bấm.</p>
[/ux_text]

[/col]

[/row]

[/section]
[section label="Điểm nổi bật" bg_color="rgb(250, 247, 242)" padding="48px"]

[row style="normal" h_align="center"]

[col span="12" span__sm="12"]

[title text="6 tính năng chính trong nhóm Ảnh AI, Chat AI & Kiểm tra SEO" tag_name="h2" margin_top="0px" margin_bottom="12px"]

[/col]

[/row]
[row style="small" col_style="dashed" v_align="equal"]

[col span="4" span__sm="12"]

[featured_box]

<h3>Tạo ảnh AI từ mô tả tiếng Việt</h3>
<p>Nhập ý tưởng bằng tiếng Việt tự nhiên, chọn đúng tỉ lệ khung hình mong muốn để tạo ảnh minh họa bài viết, ảnh sản phẩm và ảnh đại diện bắt mắt chỉ trong tích tắc.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Chỉnh sửa ảnh giữ nguyên tỉ lệ gốc</h3>
<p>Thêm chữ tiêu đề, chọn phông chữ, phối màu nổi bật, căn chỉnh bố cục hoặc nhờ AI thay đổi chi tiết bối cảnh mà vẫn giữ đúng đường nét và tỉ lệ của ảnh gốc.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Thư viện ảnh &amp; Tìm ảnh tham khảo nhanh</h3>
<p>Quản lý tập trung toàn bộ kho ảnh đã sáng tạo ngay trên máy tính, kết hợp tìm kiếm nhanh hình ảnh tham khảo ngay trong cửa sổ làm việc.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Chat AI miễn phí trên thanh tiêu đề</h3>
<p>Hỏi đáp, gợi ý tiêu đề thu hút, rút gọn đoạn văn và kiểm tra ý tưởng ngay trên thanh công cụ chính mà không làm gián đoạn tác vụ đang mở.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Kiểm tra SEO liên kết (Mở rộng)</h3>
<p>Rà soát hàng loạt yếu tố tối ưu trang quan trọng như tiêu đề, đoạn mô tả, mật độ từ khóa chính, cấu trúc mục lục và liên kết trong nhóm SEO &amp; Phân tích.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Lưu dữ liệu ngay trên máy cá nhân</h3>
<p>Toàn bộ hình ảnh, lịch sử hội thoại và thiết lập cá nhân nằm gọn trên máy tính của bạn, truy xuất nhanh và dễ dàng sao lưu một chạm.</p>

[/featured_box]

[/col]

[/row]

[/section]
[section label="FAQ Ảnh AI & Chat AI" bg_color="rgb(242, 236, 225)" padding="44px"]

[row style="normal" h_align="center"]

[col span="12" span__sm="12"]

[accordion title="Câu hỏi thường gặp" faq_schema="true"]

[accordion-item title="Tài khoản Miễn phí dùng được những công cụ nào trong nhóm này?"]

<p>Trên AI Type v1.3.29, toàn bộ nhóm Tạo &amp; Sửa ảnh AI và Chat AI trên thanh tiêu đề đều mở sẵn cho tài khoản Miễn phí không cần nhập khóa bản quyền (kèm chấm điểm SEO ngay trong trình viết bài). Riêng tính năng Kiểm tra SEO liên kết hàng loạt được kích hoạt trong gói Mở rộng (nhóm SEO &amp; Phân tích).</p>

[/accordion-item]
[accordion-item title="Tôi cần chuẩn bị gì để AI tạo ảnh và trả lời câu hỏi?"]

<p>Bạn chỉ cần vào mục Cài đặt trên ứng dụng, gắn khóa Google AI cá nhân (tạo miễn phí trên Google AI Studio) hoặc bật kết nối Mì Tôm AI theo nhu cầu sử dụng.</p>

[/accordion-item]
[accordion-item title="Khi nào tôi nên nâng cấp lên gói Tiêu chuẩn?"]

<p>Khi bạn cần kết nối luân phiên nhiều khóa AI để làm việc cường độ cao cả ngày không lo gián đoạn, hoặc muốn mở thêm Giọng đọc AI, Dựng Video AI và Tải video đa nền tảng.</p>

[/accordion-item]

[/accordion]

[gap height="24px"]

[ux_text text_align="center"]

<p>Sẵn sàng trải nghiệm trọn bộ công cụ miễn phí ngay trên máy tính của bạn?</p>
[/ux_text]
[row_inner h_align="center"]

[col_inner span="12" align="center"]

[button text="Tải xuống AI Type v1.3.29" color="primary" radius="8" link="/download"]
[button text="Xem toàn bộ chức năng trên Trang chủ" style="outline" radius="8" link="/#functions"]

[/col_inner]

[/row_inner]

[/col]

[/row]

[/section]

<!-- /wp:flatsome/uxbuilder -->"""
}

# ==============================================================================
# PAGE 3823: QUẢN LÝ WEBSITE & BÁO CÁO GOOGLE
# ==============================================================================
PAGES[3823] = {
    "title": "Quản lý Website & Báo cáo Google",
    "content": """<!-- wp:flatsome/uxbuilder -->
[section label="Hero WP Post & Báo cáo" bg_color="rgb(250, 247, 242)" padding="40px"]

[row style="normal" v_align="middle" h_align="center"]

[col span="6" span__sm="12"]

[ux_text font_size="0.86" class="aitype-eyebrow-box"]

<p><strong>Gói Miễn phí</strong> · Quản trị nội dung website &amp; theo dõi tăng trưởng</p>
[/ux_text]
[title text="Đồng bộ bài viết WordPress, Quản lý Tên miền & Báo cáo Google" tag_name="h1" margin_top="6px" margin_bottom="12px" class="aitype-hero-h1"]

[ux_text font_size="1"]

<p>Kết nối nhiều website WordPress cùng lúc, đồng bộ bài viết cũ về máy tính để làm mới nội dung, phân nhóm kho bài viết khoa học và xem trực tiếp báo cáo hiệu suất Google Search Console, Google Analytics 4 ngay trên AI Type.</p>
[/ux_text]
[button text="Tải miễn phí v1.3.29" color="primary" radius="8" icon="icon-angle-down" link="/download"]
[button text="Xem hướng dẫn Lưu cục bộ" color="primary" style="outline" radius="8" link="/che-do-luu-cuc-bo-va-dong-bo-may-chu-trong-ai-type.html"]

[/col]
[col span="6" span__sm="12"]

[ux_image id="3607" image_size="large" class="aitype-ui-shot"]

[/col]

[/row]

[/section]
[section label="Dashboard & Báo cáo" bg_color="rgb(242, 236, 225)" padding="44px"]

[row style="normal" v_align="middle" h_align="center"]

[col span="6" span__sm="12"]

[ux_image id="3605" image_size="large" class="aitype-ui-shot"]

[/col]
[col span="6" span__sm="12"]

[title text="Theo dõi hiệu quả nội dung trên nhiều website tại một màn hình" tag_name="h2" margin_top="0px" margin_bottom="10px"]

[ux_text font_size="1"]

<p>Thay vì phải đăng nhập lần lượt từng trang quản trị WordPress hay mở nhiều báo cáo rời rạc, AI Type gom gọn tiến độ sáng tác, lịch sử đăng bài và số liệu tăng trưởng về một bảng điều khiển trực quan.</p>
<p><strong>Kết nối an toàn và tiện lợi:</strong> Liên kết website bằng mã xác thực ứng dụng riêng của WordPress mà không cần nhập mật khẩu quản trị chính.</p>
<p><strong>Tổ chức bài viết theo Tập và Thư mục:</strong> Dễ dàng sắp xếp kho nội dung theo từng chiến dịch, chuyên mục hoặc dự án khách hàng riêng biệt.</p>
<p><strong>Biểu đồ hiệu suất rõ ràng theo thời gian:</strong> Nắm nhanh sản lượng bài viết hằng tháng, danh sách tên miền đang vận hành và xu hướng tăng trưởng lượt truy cập từ Google.</p>
[/ux_text]

[/col]

[/row]

[/section]
[section label="Tính năng chi tiết WP Post" bg_color="rgb(250, 247, 242)" padding="48px"]

[row style="normal" h_align="center"]

[col span="12" span__sm="12"]

[title text="6 công cụ cốt lõi cho người vận hành website & SEO" tag_name="h2" margin_top="0px" margin_bottom="12px"]

[/col]

[/row]
[row style="small" col_style="dashed" v_align="equal"]

[col span="4" span__sm="12"]

[featured_box]

<h3>Quản lý nhiều tên miền cùng lúc</h3>
<p>Thêm nhiều website WordPress vào danh sách quản lý, chọn tên miền mặc định và đổi trang đích xuất bản chỉ với một cú nhấp chuột.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Đồng bộ bài viết hai chiều</h3>
<p>Kéo danh sách bài viết đang có trên website về kho máy tính để biên tập bổ sung, gắn liên kết nội bộ thông minh hoặc chuyển thể thành kịch bản video.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Báo cáo Google Search Console &amp; GA4</h3>
<p>Theo dõi lượt hiển thị, lượt nhấp, từ khóa đang lên hạng và hành vi độc giả để nhận biết nhanh bài viết nào cần tối ưu thêm.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Từ điển đồng nghĩa tiếng Việt</h3>
<p>Tra cứu và giải nghĩa từ vựng tiếng Việt ngay bên trong phần mềm giúp câu văn tự nhiên, đa dạng cách diễn đạt và tránh lặp từ nhàm chán.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Kho lưu trữ &amp; Ghim bài trọng điểm</h3>
<p>Tìm kiếm tức thì theo tiêu đề hoặc tên miền; ghim sẵn những bài viết quan trọng để quay lại cập nhật bất kỳ lúc nào.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Lưu trên máy cá nhân &amp; Sao lưu 1 chạm</h3>
<p>Toàn bộ bản thảo và dự án nằm an toàn ngay trên máy tính cá nhân, mở cực nhanh và chủ động sao lưu bất cứ khi nào cần đổi máy.</p>

[/featured_box]

[/col]

[/row]

[/section]
[section label="FAQ WP Post" bg_color="rgb(242, 236, 225)" padding="44px"]

[row style="normal" h_align="center"]

[col span="12" span__sm="12"]

[accordion title="Câu hỏi thường gặp" faq_schema="true"]

[accordion-item title="AI Type hỗ trợ kết nối và xuất bản lên website nào?"]

<p>AI Type hỗ trợ kết nối và đăng bài trực tiếp lên hệ thống website WordPress (kèm các kênh diễn đàn cộng đồng phổ biến) với cơ chế xác thực an toàn, gọn nhẹ.</p>

[/accordion-item]
[accordion-item title="Nhóm tính năng Quản lý tên miền, Đồng bộ bài viết và Báo cáo Google có mất phí không?"]

<p>Không. Toàn bộ nhóm quản lý Tên miền, đồng bộ bài viết WordPress, Từ điển tiếng Việt, Kho lưu trữ và Báo cáo Google đều mở sẵn trong gói Miễn phí của AI Type v1.3.29.</p>

[/accordion-item]
[accordion-item title="Tôi có thể đăng bài cho nhiều website khác nhau không?"]

<p>Có. Bạn có thể khai báo nhiều tên miền trong mục Cài đặt (tab Tên miền) và chọn đúng website cần đăng ngay trên giao diện viết bài.</p>

[/accordion-item]

[/accordion]

[gap height="24px"]

[row_inner h_align="center"]

[col_inner span="12" align="center"]

[button text="Tải miễn phí AI Type v1.3.29" color="primary" radius="8" link="/download"]
[button text="Xem bảng giá 3 gói" style="outline" radius="8" link="/#download"]

[/col_inner]

[/row_inner]

[/col]

[/row]

[/section]

<!-- /wp:flatsome/uxbuilder -->"""
}

# ==============================================================================
# PAGE 3824: DỰNG VIDEO AI TRỌN QUY TRÌNH
# ==============================================================================
PAGES[3824] = {
    "title": "Dựng Video AI trọn quy trình",
    "content": """<!-- wp:flatsome/uxbuilder -->
[section label="Hero Dựng Video AI" bg_color="rgb(250, 247, 242)" padding="40px"]

[row style="normal" v_align="middle" h_align="center"]

[col span="6" span__sm="12"]

[ux_text font_size="0.86" class="aitype-eyebrow-box"]

<p><strong>Gói Tiêu chuẩn</strong> · 225.000đ/tháng · Dựng phim trọn quy trình</p>
[/ux_text]
[title text="Dựng Video AI trực quan từ kịch bản đến thước phim hoàn chỉnh" tag_name="h1" margin_top="6px" margin_bottom="12px" class="aitype-hero-h1"]

[ux_text font_size="1"]

<p>Biến ý tưởng hoặc bài viết thành video sống động ngay trên máy tính: tự động chia kịch bản phân cảnh, giữ ngoại hình nhân vật đồng nhất, kéo thả mạch cảnh trực quan rồi ghép giọng đọc, nhạc nền và phụ đề xuất chuẩn HD sắc nét.</p>
[/ux_text]
[button text="Tải xuống v1.3.29" color="primary" radius="8" icon="icon-angle-down" link="/download"]
[button text="Xem hướng dẫn kích hoạt" color="success" style="outline" radius="8" link="/huong-dan-cach-nhan-key-va-kich-hoat-phan-mem-ai-type.html"]

[/col]
[col span="6" span__sm="12"]

[ux_image id="3613" image_size="large" class="aitype-ui-shot"]

[/col]

[/row]

[/section]
[section label="Kịch bản phân cảnh" bg_color="rgb(242, 236, 225)" padding="44px"]

[row style="normal" v_align="middle" h_align="center"]

[col span="6" span__sm="12"]

[ux_image id="3609" image_size="large" class="aitype-ui-shot"]

[/col]
[col span="6" span__sm="12"]

[title text="Từ kịch bản phân cảnh mạch lạc đến video hoàn chỉnh" tag_name="h2" margin_top="0px" margin_bottom="10px"]

[ux_text font_size="1"]

<p>Không còn cảnh thao tác rời rạc từng cảnh rồi tải hàng chục đoạn clip về tự ghép thủ công. AI Type tổ chức trọn quy trình dựng phim mạch lạc từ khâu lên ý tưởng đến lúc xuất tệp thành phẩm.</p>
<p><strong>Kịch bản phân cảnh chi tiết:</strong> Tự động chia từng cảnh quay kèm mô tả bối cảnh, góc nhìn, biểu cảm nhân vật và lời thoại gọn gàng.</p>
<p><strong>Chuyển tiếp 1 chạm sang phòng dựng trực quan:</strong> Chỉ cần bấm <em>Dựng video</em> để đưa toàn bộ phân cảnh sang không gian kéo thả trực quan, dễ quan sát và chỉnh sửa.</p>
<p><strong>Chuyển cảnh tự nhiên, giữ đúng nhân vật:</strong> Nối tiếp mạch hình ảnh giữa cảnh trước và cảnh sau mượt mà giúp câu chuyện xuyên suốt và chuyên nghiệp hơn.</p>
[/ux_text]

[/col]

[/row]

[/section]
[section label="Tính năng Dựng Video AI" bg_color="rgb(250, 247, 242)" padding="48px"]

[row style="normal" h_align="center"]

[col span="12" span__sm="12"]

[title text="6 năng lực nổi bật của phòng dựng Video AI trên AI Type" tag_name="h2" margin_top="0px" margin_bottom="12px"]

[/col]

[/row]
[row style="small" col_style="dashed" v_align="equal"]

[col span="4" span__sm="12"]

[featured_box]

<h3>Bảng phân cảnh kéo thả trực quan</h3>
<p>Quan sát rõ toàn bộ chuỗi phân cảnh, mô tả chủ đạo, thẻ nhân vật và từng hình ảnh hay đoạn phim trên một bàn làm việc rộng rãi, dễ điều chỉnh từng cảnh riêng lẻ.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Đa dạng phong cách ảnh &amp; video AI</h3>
<p>Linh hoạt lựa chọn nhiều phong cách thể hiện khác nhau từ hoạt hình 3D, quảng cáo sản phẩm đến phim kể chuyện ngắn phù hợp đúng kênh của bạn.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Dòng thời gian ghép nhạc, thoại &amp; phụ đề</h3>
<p>Sắp xếp trực tiếp lớp hình ảnh, đoạn phim, giọng đọc AI, nhạc nền và phụ đề; bật tắt nhanh từng lớp, thu phóng mượt mà và xem trước đồng bộ ngay lập tức.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Giọng đọc tự động khớp từng phân cảnh</h3>
<p>Kết nối liền mạch với công cụ giọng đọc AI giúp tự canh thời lượng mỗi cảnh quay vừa khít với nhịp câu thoại thực tế.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Quản lý chuỗi video theo Tập</h3>
<p>Gom nhiều bài viết thành một tuyển tập lớn để sản xuất chuỗi video dài kỳ đăng đều đặn lên YouTube, TikTok và Facebook Reels.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Đa tỉ lệ khung hình &amp; Xuất bản HD</h3>
<p>Hỗ trợ đầy đủ khung dọc 9:16 cho video ngắn và khung ngang 16:9 cho YouTube, tùy biến khung trang trí mang dấu ấn cá nhân và xuất video độ phân giải cao.</p>

[/featured_box]

[/col]

[/row]

[/section]
[section label="FAQ Video AI" bg_color="rgb(242, 236, 225)" padding="44px"]

[row style="normal" h_align="center"]

[col span="12" span__sm="12"]

[accordion title="Câu hỏi thường gặp" faq_schema="true"]

[accordion-item title="Tính năng Dựng Video AI nằm trong gói bản quyền nào?"]

<p>Bộ công cụ Dựng Video AI trọn quy trình và Tạo giọng đọc AI nằm trong gói <strong>Tiêu chuẩn (225.000đ/tháng)</strong>, kích hoạt trực tiếp ngay trên ứng dụng qua mã VietQR Vietcombank.</p>

[/accordion-item]
[accordion-item title="Tôi có thể chỉnh sửa lại riêng một cảnh chưa ưng ý mà không phải làm lại từ đầu không?"]

<p>Có. Trên bảng phân cảnh trực quan, bạn chỉ cần chọn tạo lại đúng cảnh mong muốn, chỉnh lại mô tả hoặc phong cách cho riêng cảnh đó rồi xuất lại bản cuối rất nhanh gọn.</p>

[/accordion-item]
[accordion-item title="Phần mềm có hỗ trợ dựng video dọc cho TikTok và Reels không?"]

<p>Có. Bạn có thể chọn nhanh tỉ lệ dọc 9:16 cho TikTok, YouTube Shorts, Facebook Reels hoặc tỉ lệ ngang 16:9 cho YouTube ngay từ bước khởi tạo dự án.</p>

[/accordion-item]

[/accordion]

[gap height="24px"]

[row_inner h_align="center"]

[col_inner span="12" align="center"]

[button text="Tải xuống AI Type v1.3.29" color="primary" radius="8" link="/download"]
[button text="Xem bảng giá 3 gói" style="outline" radius="8" link="/#download"]

[/col_inner]

[/row_inner]

[/col]

[/row]

[/section]

<!-- /wp:flatsome/uxbuilder -->"""
}

# ==============================================================================
# PAGE 3825: TẢI VIDEO & TĂNG TRƯỞNG TRAFFIC
# ==============================================================================
PAGES[3825] = {
    "title": "Tải Video & Tăng trưởng Traffic",
    "content": """<!-- wp:flatsome/uxbuilder -->
[section label="Hero Tải Video & Traffic" bg_color="rgb(250, 247, 242)" padding="40px"]

[row style="normal" v_align="middle" h_align="center"]

[col span="6" span__sm="12"]

[ux_text font_size="0.86" class="aitype-eyebrow-box"]

<p><strong>Gói Tiêu chuẩn</strong> · 225.000đ/tháng · Khai thác video &amp; phát triển truy cập</p>
[/ux_text]
[title text="Tải & Chuyển thể Video đa nền tảng và Hỗ trợ tăng trưởng Traffic" tag_name="h1" margin_top="6px" margin_bottom="12px" class="aitype-hero-h1"]

[ux_text font_size="1"]

<p>Quét và tải video hàng loạt từ YouTube, TikTok, Facebook về lưu gọn trên máy tính; tự động chuyển thể nội dung video thành bài viết chuẩn SEO hoặc dựng lại phiên bản video HD mới, kết hợp quản lý hồ sơ làm việc tách biệt hỗ trợ tăng chất lượng từ khóa và lượt truy cập.</p>
[/ux_text]
[button text="Tải xuống v1.3.29" color="primary" radius="8" icon="icon-angle-down" link="/download"]
[button text="Xem cách kích hoạt Tiêu chuẩn" color="success" style="outline" radius="8" link="/huong-dan-cach-nhan-key-va-kich-hoat-phan-mem-ai-type.html"]

[/col]
[col span="6" span__sm="12"]

[ux_image id="3611" image_size="large" class="aitype-ui-shot"]

[/col]

[/row]

[/section]
[section label="Tính năng Tải Video & Traffic" bg_color="rgb(242, 236, 225)" padding="48px"]

[row style="normal" h_align="center"]

[col span="12" span__sm="12"]

[title text="6 năng lực nổi bật giúp nhân bản nội dung video & kéo truy cập" tag_name="h2" margin_top="0px" margin_bottom="12px"]

[/col]

[/row]
[row style="small" col_style="dashed" v_align="equal"]

[col span="4" span__sm="12"]

[featured_box]

<h3>Tải video hàng loạt đa nền tảng</h3>
<p>Dán đường dẫn kênh hoặc danh sách liên kết YouTube, TikTok, Facebook trên thanh quét tinh gọn mới để tổng hợp danh sách và tải song song tốc độ cao ngay về máy.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Lưu thư viện video gọn gàng trên máy</h3>
<p>Mọi kênh tham khảo và danh sách video đã quét đều được lưu lại ngay trên máy tính cá nhân để bạn mở lại làm việc tức thì mà không cần quét lại từ đầu.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Chuyển thể video thành bài viết SEO</h3>
<p>Tự động nắm bắt ý chính từ nội dung video đã tải để phát triển thành bài blog mạch lạc, sẵn sàng biên tập bổ sung và đăng lên website WordPress.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Dựng lại video HD &amp; Tái dùng giọng đọc</h3>
<p>Sáng tạo phiên bản video mới độ phân giải cao từ kho tư liệu đã chọn lọc, tận dụng lại giọng đọc có sẵn để tiết kiệm tối đa thời gian và chi phí dựng.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Quản lý hồ sơ làm việc tách biệt</h3>
<p>Quản lý tập trung nhiều hồ sơ trình duyệt riêng biệt ngay trong AI Type, gọn gàng, sạch sẽ và thuận tiện cho các chiến dịch tiếp thị đa kênh.</p>

[/featured_box]

[/col]
[col span="4" span__sm="12"]

[featured_box]

<h3>Cải thiện tín hiệu từ khóa &amp; Truy cập</h3>
<p>Hỗ trợ xây dựng kịch bản truy cập tự nhiên cho các bài viết trọng điểm, góp phần cải thiện tín hiệu tương tác thực tế cho website của bạn.</p>

[/featured_box]

[/col]

[/row]

[/section]
[section label="Quy trình làm việc" bg_color="rgb(250, 247, 242)" padding="44px"]

[row style="normal" v_align="middle" h_align="center"]

[col span="6" span__sm="12"]

[title text="Quy trình 4 bước tái sử dụng nội dung video hiệu quả" tag_name="h2" margin_top="0px" margin_bottom="10px"]

[ux_text font_size="1"]

<p><strong>Bước 1 — Quét kênh tham khảo:</strong> Nhập đường dẫn kênh hoặc danh sách video từ YouTube, TikTok, Facebook vào công cụ tải video trên AI Type.</p>
<p><strong>Bước 2 — Chọn lọc &amp; Lưu về máy:</strong> Tải những video hữu ích nhất và lưu giữ gọn gàng ngay trên máy tính cá nhân để tiện tra cứu.</p>
<p><strong>Bước 3 — Chuyển thể nội dung bằng AI:</strong> Chỉ một cú bấm để phát triển thành bài viết chuẩn SEO hoặc dựng lại phiên bản video HD mới kèm giọng đọc tự nhiên.</p>
<p><strong>Bước 4 — Xuất bản &amp; Phát triển truy cập:</strong> Đăng bài lên WordPress và đưa các bài viết mục tiêu vào chiến dịch kéo lượt truy cập tự nhiên.</p>
[/ux_text]

[/col]
[col span="6" span__sm="12"]

[ux_image id="3607" image_size="large" class="aitype-ui-shot"]

[/col]

[/row]

[/section]
[section label="FAQ Tải Video & Traffic" bg_color="rgb(242, 236, 225)" padding="44px"]

[row style="normal" h_align="center"]

[col span="12" span__sm="12"]

[accordion title="Câu hỏi thường gặp" faq_schema="true"]

[accordion-item title="Tải video đa nền tảng và hỗ trợ tăng trưởng Traffic có cần mua gói Mở rộng không?"]

<p>Không. Cả hai nhóm công cụ Tải &amp; chuyển thể video và Quản lý hồ sơ tăng trưởng Traffic đều nằm sẵn trong gói <strong>Tiêu chuẩn (225.000đ/tháng)</strong>.</p>

[/accordion-item]
[accordion-item title="Phần mềm hỗ trợ tải video từ những nền tảng nào?"]

<p>AI Type hỗ trợ quét và tải video từ các nền tảng phổ biến như YouTube, TikTok và Facebook, đồng thời lưu gọn trên máy để phục vụ chuyển thể bài viết và dựng lại video HD.</p>

[/accordion-item]
[accordion-item title="Khi sử dụng video tham khảo tôi cần lưu ý điều gì?"]

<p>Người dùng nên khai thác theo hướng tham khảo ý tưởng, biên tập lại nội dung mới mang dấu ấn cá nhân và luôn tuân thủ quy định bản quyền cùng pháp luật hiện hành.</p>

[/accordion-item]

[/accordion]

[gap height="24px"]

[row_inner h_align="center"]

[col_inner span="12" align="center"]

[button text="Tải xuống AI Type v1.3.29" color="primary" radius="8" link="/download"]
[button text="Xem bảng giá 3 gói" style="outline" radius="8" link="/#download"]

[/col_inner]

[/row_inner]

[/col]

[/row]

[/section]

<!-- /wp:flatsome/uxbuilder -->"""
}

# ==============================================================================
# PAGES 3776 & 3783 (VinTrans): Giữ nguyên nghiệp vụ/bảng biểu/pháp lý, bỏ sạch ul/ol/li & bỏ tên file mã nguồn/Firebase/OCR/hash
# ==============================================================================
def clean_vintrans_lists(html: str) -> str:
    # Convert <ol><li>...</li></ol> to numbered <p> and <ul><li>...</li></ul> to clean <p>
    def repl_ol(m):
        body = m.group(1)
        items = re.findall(r"<li[^>]*>(.*?)</li>", body, re.S | re.I)
        out = []
        for idx, it in enumerate(items, 1):
            it = it.strip()
            # If item wraps inner <p>, keep nicely formatted
            if re.match(r"^<p\b", it, re.I):
                it = re.sub(r"^<p([^>]*)>", f"<p\\1><strong>{idx}.</strong> ", it, count=1, flags=re.I)
                out.append(it)
            else:
                out.append(f"<p><strong>{idx}.</strong> {it}</p>")
        return "\n".join(out)

    def repl_ul(m):
        body = m.group(1)
        items = re.findall(r"<li[^>]*>(.*?)</li>", body, re.S | re.I)
        out = []
        for it in items:
            it = it.strip()
            if re.match(r"^<p\b", it, re.I):
                out.append(it)
            else:
                out.append(f"<p>{it}</p>")
        return "\n".join(out)

    # Loop until no nested ul/ol remain
    prev = None
    while prev != html:
        prev = html
        html = re.sub(r"<ol[^>]*>(.*?)</ol>", repl_ol, html, flags=re.S | re.I)
        html = re.sub(r"<ul[^>]*>(.*?)</ul>", repl_ul, html, flags=re.S | re.I)
    return html

with open("/home/yenai/Documents/Projects/Typing/ai.type/website-audit-clean/export/pages/3776_phan-mem-quan-ly-van-tai-vintrans.html", encoding="utf-8") as f:
    raw_3776 = f.read()
raw_3776 = re.sub(r"^<!-- ID:.*?<!-- TITLE:[^\n]*\n+", "", raw_3776, flags=re.S)
raw_3776 = clean_vintrans_lists(raw_3776)
# Remove source-file & technical leaks in 3776
raw_3776 = raw_3776.replace(
    "<p><strong>Nguồn đối chiếu</strong>: tài liệu đặc tả <code>Dac_ta_app_tai_xe_Flutter.docx</code> (bản 2, ngày 10/10/2026), danh sách tài khoản <code>DANH_SACH_TAI_KHOAN_VA_MAT_KHAU.md</code>, mã nguồn app <code>app_tai_xe</code>.</p>\n",
    ""
)
raw_3776 = raw_3776.replace("được OCR đọc số km", "tự động nhận diện số km")
raw_3776 = raw_3776.replace("Hệ thống OCR đọc số km", "Hệ thống tự động nhận diện số km")
raw_3776 = raw_3776.replace("hệ thống OCR đọc khối lượng và mã lệnh", "hệ thống tự động nhận diện khối lượng và mã lệnh")
raw_3776 = raw_3776.replace("OCR đọc sai số km", "Hệ thống nhận diện nhầm số km")
raw_3776 = raw_3776.replace("khung mẫu mờ (overlay)", "khung mẫu mờ căn góc")
raw_3776 = raw_3776.replace(
    "<p>| Bước | Vị trí chụp | Ghi chú | |:---:|:---|:---| | 1 | <strong>Gầm trước</strong> (Cản và Trục lái) | Flash tự bật mặc định | | 2 | <strong>Gầm sau</strong> (Bầu vi sai) | Flash tự bật mặc định | | 3 | <strong>Hông trái</strong> (Lốp và Bồn) | Chụp đủ thấy lốp | | 4 | <strong>Hông phải</strong> (Bình dầu và Lốp) | Chụp đủ thấy lốp | | 5 | <strong>Táp lô và Đồng hồ ODO</strong> | Hệ thống tự động nhận diện số km, tài xế kiểm tra và xác nhận/sửa lại nếu sai |</p>",
    """<table><thead><tr><th>Bước</th><th>Vị trí chụp</th><th>Ghi chú</th></tr></thead><tbody>
<tr><td>1</td><td><strong>Gầm trước</strong> (Cản và Trục lái)</td><td>Flash tự bật mặc định</td></tr>
<tr><td>2</td><td><strong>Gầm sau</strong> (Bầu vi sai)</td><td>Flash tự bật mặc định</td></tr>
<tr><td>3</td><td><strong>Hông trái</strong> (Lốp và Bồn)</td><td>Chụp đủ thấy lốp</td></tr>
<tr><td>4</td><td><strong>Hông phải</strong> (Bình dầu và Lốp)</td><td>Chụp đủ thấy lốp</td></tr>
<tr><td>5</td><td><strong>Táp lô và Đồng hồ ODO</strong></td><td>Hệ thống tự động nhận diện số km, tài xế kiểm tra và xác nhận/sửa lại nếu sai</td></tr>
</tbody></table>"""
)
PAGES[3776] = {
    "title": "Phần mềm quản lý Vận tải VinTrans",
    "content": raw_3776.strip()
}

with open("/home/yenai/Documents/Projects/Typing/ai.type/website-audit-clean/export/pages/3783_chinh-sach-phan-mem-van-tai-vintrans.html", encoding="utf-8") as f:
    raw_3783 = f.read()
raw_3783 = re.sub(r"^<!-- ID:.*?<!-- TITLE:[^\n]*\n+", "", raw_3783, flags=re.S)
raw_3783 = clean_vintrans_lists(raw_3783)
raw_3783 = raw_3783.replace("Token thông báo đẩy (push notification)", "Mã nhận thông báo đẩy")
raw_3783 = raw_3783.replace("Push notification token", "Push notification identifier")
raw_3783 = raw_3783.replace("dưới dạng mã hóa băm (hash)", "dưới dạng mã hóa bảo mật")
raw_3783 = raw_3783.replace("stored hashed", "stored encrypted")
raw_3783 = raw_3783.replace("(Google/Firebase, Apple)", "(Google, Apple)")
PAGES[3783] = {
    "title": "Chính sách phần mềm vận tải VinTrans",
    "content": raw_3783.strip()
}

for pid, info in PAGES.items():
    with open(os.path.join(OUT, f"{pid}.html"), "w", encoding="utf-8") as f:
        f.write(info["content"].strip() + "\n")
    with open(os.path.join(OUT, f"{pid}.title"), "w", encoding="utf-8") as f:
        f.write(info["title"].strip())

print(f"Generated {len(PAGES)} feature + VinTrans pages successfully.")

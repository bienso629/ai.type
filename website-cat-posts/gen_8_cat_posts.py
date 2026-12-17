#!/usr/bin/env python3
"""Generate 8 polished Guide + PR posts (0 ul/ol/li, 0 tech leaks) for the 8 empty categories on ai.type.vn."""
import json, os, re

OUT = "/home/yenai/Documents/Projects/Typing/ai.type/website-cat-posts"
os.makedirs(f"{OUT}/posts", exist_ok=True)

POSTS = [
    # 1. Category 1: Thu thập dữ liệu & Xu hướng
    {
        "cat_id": 1,
        "cat_slug": "thu-thap-du-lieu-web",
        "thumb_key": "cat_1",
        "slug": "huong-dan-san-xu-huong-va-tong-hop-du-lieu-tren-ai-type",
        "title": "Hướng dẫn săn xu hướng mạng xã hội và tổng hợp dữ liệu thị trường trên AI Type",
        "excerpt": "Hướng dẫn cách bắt nhanh chủ đề nóng mạng xã hội, chọn lọc ảnh và video đăng Facebook, tạo ảnh AI đa tỉ lệ và gom gọn dữ liệu thị trường ngay trên phần mềm AI Type v1.3.29.",
        "rm_title": "Hướng dẫn săn xu hướng MXH & tổng hợp dữ liệu thị trường - AI Type",
        "rm_desc": "Bắt nhanh chủ đề nóng Facebook, chọn lọc hình ảnh đăng bài, tạo ảnh tỉ lệ 4:3 và tổng hợp dữ liệu thị trường tự động ngay trên AI Type v1.3.29.",
        "content": """<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Áp dụng từ phiên bản:</strong> AI Type v1.3.29 | <strong>Gói hỗ trợ:</strong> Gói Mở rộng (nhóm Săn xu hướng &amp; Tổng hợp dữ liệu trên nền gói Tiêu chuẩn)<br><strong>Phù hợp cho:</strong> Người xây trang Facebook, đội nhóm truyền thông, SEOer và chủ shop muốn luôn đi trước xu hướng thị trường.</p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">1. Vì sao nên săn xu hướng và gom dữ liệu tập trung ngay trên AI Type?</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Một trong những việc ngốn nhiều thời gian nhất của người làm nội dung mỗi sáng là mở hàng chục trang tin, lướt khắp mạng xã hội để tìm xem hôm nay cộng đồng đang bàn tán chuyện gì rồi lại chép từng đoạn thông tin về máy. Với bộ công cụ <strong>Xu hướng &amp; Tổng hợp dữ liệu</strong> trên <strong>AI Type v1.3.29</strong>, toàn bộ khâu tìm chủ đề nóng, lọc tư liệu và chuyển hóa thành bài viết hoặc hình ảnh mới đều được gom gọn về một màn hình duy nhất.</p>
<!-- /wp:paragraph -->

<!-- wp:image {"id":3610,"sizeSlug":"large","linkDestination":"none"} -->
<figure class="wp-block-image size-large"><img src="https://ai.type.vn/wp-content/uploads/2026/10/IMG_7042.png" alt="Giao diện theo dõi xu hướng và kho dữ liệu tập trung trên AI Type" class="wp-image-3610"/><figcaption class="wp-element-caption">Giao diện quản lý tập trung giúp bạn theo dõi chủ đề nóng và khai thác kho dữ liệu gọn gàng trên AI Type.</figcaption></figure>
<!-- /wp:image -->

<!-- wp:heading -->
<h2 class="wp-block-heading">2. Các bước săn chủ đề nóng và chọn lọc đăng Facebook</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Bước 1 — Mở mục Xu hướng trên Bộ công cụ:</strong> Từ thanh điều hướng chính của AI Type, chọn nhóm <strong>Xu hướng</strong> để xem nhanh danh sách các chủ đề đang được quan tâm nhiều nhất trong ngày.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2 — Xem trước và chọn lọc tư liệu:</strong> Trình xem trước tinh gọn mới trên phiên bản v1.3.29 giúp bạn lướt nhanh bài viết, xem thử video xu hướng và đánh dấu chọn chính xác từng hình ảnh hoặc đoạn clip phù hợp với định hướng kênh của mình.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3 — Làm mới hình ảnh và nội dung theo chất riêng:</strong> Bạn có thể dùng ảnh xu hướng làm tham chiếu để tạo bộ ảnh mới độc bản theo đúng 6 tỉ lệ phổ biến (bao gồm cả tỉ lệ <strong>4:3</strong> rất hợp đăng Facebook), đính kèm thêm ảnh sản phẩm cá nhân từ máy tính, hoặc chuyển ngay ý tưởng sang trình viết bài để viết lại theo văn phong thương hiệu.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 4 — Chia sẻ chọn lọc lên Facebook:</strong> Sau khi đã duyệt kỹ nội dung và hình ảnh, bạn có thể xuất bản chọn lọc lên trang Facebook mà vẫn giữ trọn kiểm soát chất lượng cho từng bài đăng.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">3. Hướng dẫn tổng hợp dữ liệu thị trường về kho riêng</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Ngoài mạng xã hội, AI Type còn giúp bạn theo dõi và tổng hợp thông tin từ các trang tham khảo chuyên ngành về một kho lưu trữ ngăn nắp ngay trên máy tính cá nhân.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 1 — Khai báo nguồn thông tin cần theo dõi:</strong> Nhập danh sách địa chỉ trang tin hoặc chuyên mục bạn muốn cập nhật thường xuyên vào mục <strong>Thu thập dữ liệu</strong>.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2 — Tự động gom lọc nội dung trọng tâm:</strong> AI Type tự động tách gọn phần nội dung chính sạch sẽ, loại bỏ các thành phần thừa rối mắt và lưu sắp xếp khoa học vào kho dữ liệu riêng.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3 — Chuyển thẳng sang viết bài SEO hoặc kịch bản video:</strong> Từ bất kỳ mục dữ liệu nào đã gom được, chỉ cần một cú bấm là bạn đã có dàn ý mới để phát triển thành bài blog chuyên sâu hoặc kịch bản video ngắn.</p>
<!-- /wp:paragraph -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Nhu cầu thực tế</th><th>Công cụ sử dụng trên AI Type</th><th>Lợi ích đạt được</th></tr></thead><tbody><tr><td>Tìm ý tưởng bài đăng Facebook mỗi ngày</td><td>Quét xu hướng &amp; Xem trước nhanh</td><td>Tiết kiệm hàng giờ lướt tìm thủ công, bắt kịp chủ đề đang hút tương tác.</td></tr><tr><td>Làm ảnh minh họa hợp chủ đề nóng</td><td>Tạo ảnh AI đa tỉ lệ (kể cả 4:3)</td><td>Có ngay bộ ảnh mới sắc nét, mang dấu ấn riêng không lo trùng lặp.</td></tr><tr><td>Nghiên cứu thị trường &amp; đối thủ</td><td>Tổng hợp dữ liệu về kho riêng</td><td>Lưu giữ tư liệu khoa học, dễ dàng tìm kiếm và chuyển thể thành nội dung mới.</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">4. Bắt đầu trải nghiệm bộ công cụ Xu hướng &amp; Dữ liệu</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Bạn có thể <a href="https://ai.type.vn/download"><strong>tải miễn phí AI Type v1.3.29</strong></a> để làm quen không gian làm việc trước, sau đó xem thêm <a href="https://ai.type.vn/he-thong-phan-quyen-nhom-tinh-nang-tren-ai-type.html">chi tiết quyền lợi 3 gói sử dụng</a> hoặc nhắn trực tiếp Telegram <strong>@AITypeSupport_bot</strong> để được tư vấn kích hoạt nhanh nhóm Mở rộng phù hợp nhất.</p>
<!-- /wp:paragraph -->"""
    },

    # 2. Category 171: Giọng đọc AI & Podcast
    {
        "cat_id": 171,
        "cat_slug": "giong-doc-ai-podcast",
        "thumb_key": "cat_171",
        "slug": "huong-dan-tao-giong-doc-ai-va-lam-podcast-tren-ai-type",
        "title": "Hướng dẫn tạo giọng đọc AI tự nhiên và sản xuất Podcast nhanh trên AI Type",
        "excerpt": "Hướng dẫn từng bước chuyển bài viết, kịch bản thành giọng đọc tiếng Việt truyền cảm, chỉnh tốc độ từng phân đoạn và sản xuất Podcast đều đặn trên AI Type v1.3.29.",
        "rm_title": "Hướng dẫn tạo giọng đọc AI & làm Podcast nhanh trên AI Type",
        "rm_desc": "Biến bài viết thành giọng đọc tiếng Việt tự nhiên, điều chỉnh nhịp ngắt nghỉ từng đoạn và kết nối thẳng sang dựng video HD trên phần mềm AI Type v1.3.29.",
        "content": """<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Áp dụng từ phiên bản:</strong> AI Type v1.3.29 | <strong>Gói hỗ trợ:</strong> Gói Tiêu chuẩn (225.000đ/tháng)<br><strong>Phù hợp cho:</strong> Nhà sáng tạo Podcast, người làm video YouTube, TikTok, sách nói và chủ thương hiệu muốn phủ sóng kênh âm thanh.</p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">1. Biến bài viết thành giọng đọc truyền cảm không cần phòng thu đắt tiền</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Nhiều người có kho bài viết rất hay nhưng lại ngại thu âm vì phòng có tạp âm, dễ vấp chữ hoặc không có thời gian ngồi thu đi thu lại hàng tiếng đồng hồ. Tính năng <strong>Giọng đọc AI &amp; Podcast</strong> tích hợp ngay trong gói Tiêu chuẩn của <strong>AI Type</strong> giúp bạn chuyển mọi bản thảo thành tệp âm thanh trong trẻo, tự nhiên chỉ sau vài phút thao tác.</p>
<!-- /wp:paragraph -->

<!-- wp:image {"id":3612,"sizeSlug":"large","linkDestination":"none"} -->
<figure class="wp-block-image size-large"><img src="https://ai.type.vn/wp-content/uploads/2026/10/IMG_7045.png" alt="Màn hình tạo giọng đọc AI và quản lý phân đoạn Podcast trong AI Type" class="wp-image-3612"/><figcaption class="wp-element-caption">Giao diện chuyển kịch bản thành giọng đọc tự nhiên theo từng phân đoạn ngay trên AI Type.</figcaption></figure>
<!-- /wp:image -->

<!-- wp:heading -->
<h2 class="wp-block-heading">2. Quy trình 4 bước tạo giọng đọc AI mượt mà trên AI Type</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Bước 1 — Đưa kịch bản hoặc bài viết vào phòng thu âm:</strong> Bạn có thể mở thẳng một bài viết vừa soạn trên AI Type hoặc dán kịch bản Podcast mới vào mục <strong>Giọng đọc AI</strong>. Hệ thống tự động chia đoạn hợp lý giúp bạn dễ kiểm soát từng ý đọc.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2 — Lựa chọn giọng đọc và sắc thái phù hợp:</strong> Chọn giọng nam trầm ấm, giọng nữ dịu dàng hoặc tái hiện sắc thái giọng nói đặc trưng từ đoạn mẫu ngắn của chính bạn sao cho ăn khớp với phong cách kênh.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3 — Nghe thử và tinh chỉnh nhịp từng phân đoạn:</strong> Bấm nghe trực tiếp từng đoạn để kiểm tra cách nhấn nhá. Bạn có thể tăng giảm tốc độ đọc nhanh chậm riêng cho phần mở đầu sôi nổi hoặc đoạn kết sâu lắng mà không phải tạo lại cả bài.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 4 — Xuất tệp âm thanh hoặc đẩy thẳng sang dựng Video:</strong> Khi đã hài lòng, bấm xuất tệp âm thanh chất lượng rõ nét lưu ngay về máy tính để đăng Podcast, hoặc chuyển liền mạch sang phòng dựng Video AI trên AI Type để tự động khớp cảnh quay và phụ đề.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">3. Mẹo nhỏ để giọng đọc AI nghe tự nhiên như người thật kể chuyện</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Ngắt câu gọn gàng bằng dấu phẩy và dấu chấm:</strong> Những câu ngắn khoảng 15 đến 25 chữ luôn giúp nhịp thở của giọng đọc tự nhiên, dễ nghe và giữ chân người nghe lâu hơn hẳn các câu dài liên miên.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Viết rõ các từ viết tắt hoặc con số đặc biệt:</strong> Với tên thương hiệu nước ngoài hay ký hiệu đo lường, bạn có thể thử nghe trước một câu ngắn và điều chỉnh cách viết cho sát phát âm mong muốn.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Duy trì một giọng đọc xuyên suốt cho cả kênh:</strong> Sự nhất quán về âm sắc giúp khán giả nhận ra kênh Podcast hay video của bạn ngay từ những giây đầu tiên.</p>
<!-- /wp:paragraph -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Ứng dụng phổ biến</th><th>Cách làm hiệu quả trên AI Type</th><th>Kết quả mang lại</th></tr></thead><tbody><tr><td>Podcast chia sẻ kiến thức</td><td>Chuyển trực tiếp bài blog dài thành từng tập âm thanh theo chương</td><td>Nhân đôi độ phủ nội dung mà không tốn thêm thời gian viết kịch bản mới.</td></tr><tr><td>Lời bình video TikTok / YouTube</td><td>Tách kịch bản ngắn theo từng cảnh, chỉnh nhịp nhanh gọn cuốn hút</td><td>Khớp chặt thời lượng từng khung hình, tăng tỷ lệ xem hết video.</td></tr><tr><td>Kể chuyện &amp; Sách nói</td><td>Chọn giọng ấm áp, giảm nhẹ tốc độ ở những đoạn cảm xúc</td><td>Sản xuất đều đặn hàng loạt tập mỗi ngày mà không lo khản tiếng.</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">4. Trải nghiệm ngay công cụ Giọng đọc AI &amp; Podcast</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Khám phá thêm tại trang <a href="https://ai.type.vn/tinh-nang/lam-podcast-video">Làm Podcast &amp; Giọng đọc AI</a>, <a href="https://ai.type.vn/download">tải phần mềm AI Type v1.3.29</a> về máy tính và xem <a href="https://ai.type.vn/huong-dan-cach-nhan-key-va-kich-hoat-phan-mem-ai-type.html">hướng dẫn kích hoạt gói Tiêu chuẩn 225.000đ/tháng</a> để bắt đầu sản xuất kênh âm thanh của riêng bạn ngay hôm nay.</p>
<!-- /wp:paragraph -->"""
    },

    # 3. Category 172: Tải & Tái tạo Video
    {
        "cat_id": 172,
        "cat_slug": "video-downloader",
        "thumb_key": "cat_172",
        "slug": "huong-dan-tai-video-da-nen-tang-va-chuyen-the-noi-dung-tren-ai-type",
        "title": "Hướng dẫn tải video đa nền tảng và chuyển thể thành bài viết SEO, video mới trên AI Type",
        "excerpt": "Hướng dẫn quét kênh, tải video hàng loạt từ YouTube, TikTok, Facebook về máy và chuyển thể nhanh thành bài viết chuẩn SEO hoặc dựng lại video HD trên AI Type.",
        "rm_title": "Hướng dẫn tải & chuyển thể Video đa nền tảng trên AI Type",
        "rm_desc": "Quét kênh YouTube, TikTok, Facebook tải video hàng loạt về máy, chuyển thể thành bài blog SEO và dựng lại phiên bản video HD mới trên AI Type v1.3.29.",
        "content": """<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Áp dụng từ phiên bản:</strong> AI Type v1.3.29 | <strong>Gói hỗ trợ:</strong> Gói Tiêu chuẩn (225.000đ/tháng)<br><strong>Phù hợp cho:</strong> Người làm nội dung đa kênh, chủ website SEO và nhà sáng tạo muốn khai thác ý tưởng hiệu quả từ kho video tham khảo.</p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">1. Một video tham khảo — Nhân bản thành bài viết SEO và video mới sắc nét</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Mỗi ngày có hàng triệu video chia sẻ kiến thức, đánh giá sản phẩm và câu chuyện thú vị xuất hiện trên YouTube, TikTok và Facebook. Thay vì phải xem từng đoạn rồi gõ ghi chú thủ công, công cụ <strong>Tải &amp; Tái tạo Video</strong> trong <strong>AI Type v1.3.29</strong> giúp bạn quét danh sách video gọn gàng, lưu trữ ngay trên máy tính và chuyển thể thành bài viết chuẩn SEO hoặc phiên bản video HD mới mang phong cách riêng chỉ trong tích tắc.</p>
<!-- /wp:paragraph -->

<!-- wp:image {"id":3611,"sizeSlug":"large","linkDestination":"none"} -->
<figure class="wp-block-image size-large"><img src="https://ai.type.vn/wp-content/uploads/2026/10/IMG_7043.png" alt="Màn hình quét kênh và tải video hàng loạt trên AI Type" class="wp-image-3611"/><figcaption class="wp-element-caption">Quản lý danh sách kênh tham khảo và tải video gọn gàng ngay trên màn hình AI Type.</figcaption></figure>
<!-- /wp:image -->

<!-- wp:heading -->
<h2 class="wp-block-heading">2. Quy trình 4 bước khai thác video hiệu quả trên AI Type</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Bước 1 — Dán liên kết kênh hoặc video cần tham khảo:</strong> Mở mục <strong>Tải Video</strong> trên AI Type, nhập đường dẫn kênh YouTube, TikTok hoặc danh sách video Facebook vào thanh quét tinh gọn mới để hệ thống hiển thị toàn bộ danh sách trực quan.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2 — Chọn lọc và tải lưu về máy cá nhân:</strong> Đánh dấu những video đúng chủ đề bạn quan tâm rồi bấm tải xuống. Toàn bộ thông tin kênh và thư viện video được lưu bền vững ngay trên máy tính để lần sau mở lên là dùng ngay, không cần quét lại từ đầu.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3 — Chuyển thể thành bài viết chuẩn SEO:</strong> Bấm chọn tính năng chuyển thể bài viết để AI Type tự nắm bắt đầy đủ ý chính trong video, sắp xếp thành dàn ý mạch lạc và viết lại theo góc nhìn, giọng văn riêng phù hợp với độc giả website của bạn.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 4 — Dựng lại video HD mới kèm giọng đọc riêng:</strong> Khi cần sản xuất video mới cho kênh của mình, bạn có thể tận dụng kịch bản vừa chuyển thể, ghép giọng đọc AI tiếng Việt tự nhiên, thêm khung hình trang trí cá nhân và xuất bản độ phân giải HD sắc nét.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">3. Lưu ý để tái tạo nội dung bền vững và giữ trọn dấu ấn cá nhân</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Biên tập và bổ sung góc nhìn thực tế:</strong> Hãy xem video gốc như nguồn cảm hứng và tư liệu tham khảo; luôn lồng ghép thêm trải nghiệm cá nhân, số liệu cập nhật tại Việt Nam và hình ảnh thương hiệu của riêng bạn để tạo giá trị mới mẻ cho khán giả.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Tôn trọng quy định bản quyền:</strong> Luôn tuân thủ chính sách bản quyền của từng nền tảng và quy định pháp luật hiện hành khi khai thác tư liệu tham khảo.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">4. Bắt đầu sử dụng tính năng Tải &amp; Tái tạo Video</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Xem chi tiết tính năng tại <a href="https://ai.type.vn/tinh-nang/tai-video-gologin-traffic">Tải Video &amp; Tăng trưởng Traffic</a>, <a href="https://ai.type.vn/download">tải xuống AI Type v1.3.29</a> ngay hôm nay và tham khảo <a href="https://ai.type.vn/huong-dan-cach-nhan-key-va-kich-hoat-phan-mem-ai-type.html">cách kích hoạt gói Tiêu chuẩn</a> để mở khóa trọn bộ công cụ sản xuất nội dung đa nền tảng.</p>
<!-- /wp:paragraph -->"""
    },

    # 4. Category 173: Tên miền & WP Post
    {
        "cat_id": 173,
        "cat_slug": "ten-mien",
        "thumb_key": "cat_173",
        "slug": "huong-dan-ket-noi-ten-mien-wordpress-va-dong-bo-bai-viet-tren-ai-type",
        "title": "Hướng dẫn kết nối nhiều tên miền WordPress và đồng bộ bài viết hai chiều trên AI Type",
        "excerpt": "Hướng dẫn chi tiết cách kết nối an toàn nhiều website WordPress vào AI Type, đăng bài một chạm và đồng bộ bài viết cũ về máy để tối ưu lại nội dung hoàn toàn miễn phí.",
        "rm_title": "Hướng dẫn kết nối Tên miền WordPress & Đồng bộ WP Post - AI Type",
        "rm_desc": "Quản lý hàng loạt website WordPress trên cùng một màn hình, đăng bài chuẩn SEO tức thì và kéo bài cũ về máy làm mới nội dung miễn phí trên AI Type v1.3.29.",
        "content": """<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Áp dụng từ phiên bản:</strong> AI Type v1.3.29 | <strong>Gói hỗ trợ:</strong> Mở sẵn ngay trong gói <strong>Miễn phí</strong> (không cần nhập khóa bản quyền)<br><strong>Phù hợp cho:</strong> Chủ website WordPress, đội ngũ SEO quản lý nhiều trang vệ tinh và cộng tác viên viết bài.</p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">1. Quản trị hàng loạt website WordPress ngay trên một bàn làm việc duy nhất</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Nếu bạn đang vận hành từ 2 website trở lên, cảnh phải mở lần lượt từng trang quản trị, đăng nhập đi đăng nhập lại, chép bài rồi tải từng ảnh lên chắc chắn rất tốn thời gian. Với nhóm công cụ <strong>Tên miền &amp; Đồng bộ WP Post</strong> (mở sẵn hoàn toàn miễn phí trên <strong>AI Type v1.3.29</strong>), bạn kết nối một lần duy nhất và thoải mái đăng bài, đồng bộ kho bài viết cho tất cả website ngay trên máy tính.</p>
<!-- /wp:paragraph -->

<!-- wp:image {"id":3607,"sizeSlug":"large","linkDestination":"none"} -->
<figure class="wp-block-image size-large"><img src="https://ai.type.vn/wp-content/uploads/2026/10/IMG_7038.png" alt="Giao diện quản lý danh sách tên miền và đồng bộ bài viết WordPress trên AI Type" class="wp-image-3607"/><figcaption class="wp-element-caption">Quản lý nhiều tên miền WordPress và theo dõi trạng thái bài viết gọn gàng ngay trên AI Type.</figcaption></figure>
<!-- /wp:image -->

<!-- wp:heading -->
<h2 class="wp-block-heading">2. Cách kết nối website WordPress an toàn vào AI Type</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Bước 1 — Tạo mật khẩu ứng dụng trong WordPress:</strong> Đăng nhập vào trang quản trị website WordPress của bạn, vào mục <strong>Thành viên (Users) -&gt; Hồ sơ (Profile)</strong>, cuộn xuống phần <strong>Mật khẩu ứng dụng</strong>, đặt một tên gợi nhớ (ví dụ: <em>AI Type</em>) rồi bấm tạo để nhận chuỗi mật khẩu riêng. Cách này cực kỳ an toàn vì bạn không cần dùng mật khẩu quản trị chính và có thể thu hồi bất cứ lúc nào.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2 — Thêm tên miền trong AI Type:</strong> Mở ứng dụng AI Type, vào <strong>Cài đặt -&gt; Tab Tên miền</strong>, bấm thêm website mới rồi nhập địa chỉ trang web, tên tài khoản WordPress và chuỗi mật khẩu ứng dụng vừa tạo ở Bước 1.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3 — Kiểm tra kết nối và chọn tên miền mặc định:</strong> Bấm lưu để ứng dụng tự động lấy danh sách chuyên mục trên website của bạn. Bạn có thể lặp lại thao tác này cho nhiều website khác nhau và chọn một trang mặc định hay đăng nhất.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">3. Đăng bài một chạm và đồng bộ bài viết cũ về máy làm mới</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Xuất bản thẳng từ màn hình viết bài:</strong> Sau khi soạn xong bài viết và chèn đủ hình ảnh minh họa, bạn chỉ cần chọn đúng tên miền đích, chọn chuyên mục, trạng thái (Lưu nháp hoặc Xuất bản ngay) rồi bấm đăng — toàn bộ nội dung, tiêu đề và hình ảnh sẽ lên website sạch đẹp chỉ sau vài giây.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Đồng bộ bài viết cũ về máy (WP Post):</strong> Vào mục <strong>WP Post</strong> để kéo toàn bộ danh sách bài viết đang có trên website về lưu gọn trong máy tính. Từ đây, bạn dễ dàng rà lại những bài cũ đã tụt hạng, cập nhật thông tin mới nhất, bổ sung liên kết nội bộ thông minh hoặc chuyển thể ngay bài viết có sẵn thành kịch bản Podcast và Video.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Tổ chức bài viết theo Tập và Thư mục:</strong> Phân loại gọn gàng từng dự án khách hàng hoặc từng chủ đề lớn, ghim sẵn các bài trọng điểm và yên tâm với chế độ lưu trực tiếp ngay trên máy tính cá nhân.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">4. Tải AI Type và kết nối website đầu tiên ngay hôm nay</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Toàn bộ nhóm quản lý Tên miền, đồng bộ WP Post, Từ điển tiếng Việt và Viết bài SEO đều dùng được ngay ở gói Miễn phí. Mời bạn <a href="https://ai.type.vn/download"><strong>tải xuống AI Type v1.3.29</strong></a> và xem thêm <a href="https://ai.type.vn/che-do-luu-cuc-bo-va-dong-bo-may-chu-trong-ai-type.html">hướng dẫn lưu trữ và sao lưu kho bài viết an toàn</a>.</p>
<!-- /wp:paragraph -->"""
    },

    # 5. Category 174: Kiểm tra SEO & Báo cáo
    {
        "cat_id": 174,
        "cat_slug": "kiem-tra-seo",
        "thumb_key": "cat_174",
        "slug": "huong-dan-kiem-tra-seo-va-xem-bao-cao-google-tren-ai-type",
        "title": "Hướng dẫn kiểm tra SEO liên kết và xem báo cáo hiệu suất Google ngay trên AI Type",
        "excerpt": "Hướng dẫn theo dõi hiệu suất Google Search Console, Google Analytics 4 miễn phí và rà soát tối ưu SEO On-page hàng loạt ngay trong phần mềm AI Type v1.3.29.",
        "rm_title": "Hướng dẫn Kiểm tra SEO & Xem Báo cáo Google GSC, GA4 - AI Type",
        "rm_desc": "Theo dõi lượt hiển thị, lượt nhấp từ khóa trên Google miễn phí và kiểm tra tối ưu SEO liên kết hàng loạt để đẩy thứ hạng website bền vững trên AI Type v1.3.29.",
        "content": """<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Áp dụng từ phiên bản:</strong> AI Type v1.3.29 | <strong>Gói hỗ trợ:</strong> Xem báo cáo Google &amp; chấm điểm SEO khi viết bài nằm trong gói <strong>Miễn phí</strong>; Kiểm tra SEO liên kết hàng loạt thuộc gói <strong>Mở rộng</strong> (nhóm SEO &amp; Phân tích).<br><strong>Phù hợp cho:</strong> Người làm SEO, quản trị website và chủ doanh nghiệp muốn biết chính xác bài viết nào đang kéo khách hàng từ Google.</p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">1. Đọc đúng số liệu Google để tối ưu đúng bài viết sinh ra doanh thu</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Viết thật nhiều bài mà không theo dõi hiệu quả thực tế giống như chèo thuyền trong sương mù. <strong>AI Type v1.3.29</strong> tích hợp trực tiếp <strong>Báo cáo Google Search Console, Google Analytics 4</strong> cùng công cụ <strong>Kiểm tra SEO liên kết</strong> ngay trên bàn làm việc giúp bạn nhìn rõ bài nào đang lên hạng, bài nào cần bổ sung ý và lỗi tối ưu nào cần khắc phục ngay.</p>
<!-- /wp:paragraph -->

<!-- wp:image {"id":3605,"sizeSlug":"large","linkDestination":"none"} -->
<figure class="wp-block-image size-large"><img src="https://ai.type.vn/wp-content/uploads/2026/10/IMG_7035.png" alt="Màn hình báo cáo hiệu suất Google và bảng điều khiển SEO trên AI Type" class="wp-image-3605"/><figcaption class="wp-element-caption">Theo dõi trực quan hiệu quả nội dung và tăng trưởng truy cập ngay bên trong AI Type.</figcaption></figure>
<!-- /wp:image -->

<!-- wp:heading -->
<h2 class="wp-block-heading">2. Cách xem báo cáo Google Search Console &amp; GA4 (Miễn phí)</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Bước 1 — Kết nối tài khoản Google quản trị website:</strong> Trong mục <strong>Báo cáo Google</strong> trên AI Type, bạn đăng nhập bằng tài khoản Google đang quản lý Search Console và Analytics của website.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2 — Chọn tên miền và khoảng thời gian theo dõi:</strong> Xem ngay biểu đồ lượt hiển thị, lượt nhấp chuột, vị trí trung bình và danh sách từ khóa mang lại nhiều độc giả nhất trong 7 ngày, 28 ngày hoặc 3 tháng gần nhất.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3 — Tìm nhanh "mỏ vàng" cần tối ưu:</strong> Lọc những bài viết đang có lượt hiển thị cao nhưng tỷ lệ nhấp còn thấp (thường đứng quanh vị trí 5 đến 15 trên Google). Bạn chỉ cần mở lại bài đó ngay trong AI Type, trau chuốt tiêu đề hấp dẫn hơn và bổ sung thêm vài đoạn giải đáp thực tế để nhanh chóng bứt phá lên nhóm đầu.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">3. Hướng dẫn Kiểm tra SEO liên kết hàng loạt (Nhóm Mở rộng)</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Với những website có hàng trăm bài viết, việc kiểm tra thủ công từng đường dẫn rất dễ bỏ sót lỗi. Công cụ <strong>Kiểm tra SEO liên kết</strong> trong nhóm SEO &amp; Phân tích của AI Type giúp bạn rà soát nhanh toàn bộ danh sách bài đăng chỉ trong vài phút.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Kiểm tra độ dài tiêu đề và mô tả:</strong> Phát hiện ngay những trang bị thiếu mô tả, tiêu đề quá dài bị cắt chữ hoặc chưa chứa từ khóa trọng tâm.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Rà soát cấu trúc đề mục và mật độ từ khóa:</strong> Đánh giá bố cục các thẻ tiêu đề lớn nhỏ, sự phân bổ tự nhiên của từ khóa chính và chất lượng liên kết nội bộ giữa các bài viết liên quan.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Sửa trực tiếp và cập nhật lại ngay:</strong> Khi phát hiện bài nào đạt điểm thấp, bạn kéo thẳng về trình soạn thảo AI Type để biên tập nâng cấp rồi đăng cập nhật lên WordPress trong một quy trình khép kín.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">4. Bắt đầu tối ưu website bài bản cùng AI Type</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Bạn có thể <a href="https://ai.type.vn/download"><strong>tải miễn phí AI Type v1.3.29</strong></a> để dùng ngay tính năng Báo cáo Google và chấm điểm SEO trong trình viết bài, hoặc xem thêm <a href="https://ai.type.vn/he-thong-phan-quyen-nhom-tinh-nang-tren-ai-type.html">bảng quyền lợi các nhóm Mở rộng</a> khi cần kích hoạt công cụ Kiểm tra SEO liên kết chuyên sâu.</p>
<!-- /wp:paragraph -->"""
    },

    # 6. Category 176: Dựng Video AI & Kịch bản
    {
        "cat_id": 176,
        "cat_slug": "dung-video-ai-kich-ban",
        "thumb_key": "cat_176",
        "slug": "huong-dan-len-kich-ban-va-dung-video-ai-tron-quy-trinh-tren-ai-type",
        "title": "Hướng dẫn lên kịch bản phân cảnh và dựng Video AI chuẩn HD trọn quy trình trên AI Type",
        "excerpt": "Hướng dẫn từ A đến Z cách soạn kịch bản phân cảnh, giữ nhân vật đồng nhất, kéo thả mạch cảnh trực quan, ghép giọng đọc, nhạc nền và xuất video HD trên AI Type.",
        "rm_title": "Hướng dẫn lên Kịch bản & Dựng Video AI trọn quy trình - AI Type",
        "rm_desc": "Biến ý tưởng hoặc bài viết thành video AI chuẩn HD ngay trên máy tính: tự chia kịch bản phân cảnh, giữ đồng nhất nhân vật, ghép nhạc và phụ đề trên AI Type v1.3.29.",
        "content": """<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Áp dụng từ phiên bản:</strong> AI Type v1.3.29 | <strong>Gói hỗ trợ:</strong> Gói Tiêu chuẩn (225.000đ/tháng)<br><strong>Phù hợp cho:</strong> Nhà sáng tạo YouTube, TikTok, Facebook Reels, chủ thương hiệu làm video quảng cáo và kể chuyện ngắn.</p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">1. Trọn quy trình làm phim AI gọn gàng trên một màn hình máy tính</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Khó khăn lớn nhất khi làm video AI bằng các trang web rời rạc là nhân vật mỗi cảnh một khuôn mặt, phải tải hàng chục mảnh clip về máy rồi tự mày mò cắt ghép lại. <strong>AI Type v1.3.29</strong> kết nối trọn mạch từ khâu viết kịch bản phân cảnh, tạo hình nhân vật đồng nhất, dựng cảnh trực quan đến ghép giọng đọc, nhạc nền và phụ đề xuất chuẩn HD ngay trên cùng một phần mềm.</p>
<!-- /wp:paragraph -->

<!-- wp:image {"id":3613,"sizeSlug":"large","linkDestination":"none"} -->
<figure class="wp-block-image size-large"><img src="https://ai.type.vn/wp-content/uploads/2026/10/IMG_7047.png" alt="Không gian sắp xếp phân cảnh và dựng Video AI trực quan trên AI Type" class="wp-image-3613"/><figcaption class="wp-element-caption">Bảng phân cảnh trực quan giúp bạn nhìn rõ toàn bộ chuỗi cảnh quay, nhân vật và thành phẩm video.</figcaption></figure>
<!-- /wp:image -->

<!-- wp:heading -->
<h2 class="wp-block-heading">2. 5 bước dựng hoàn chỉnh một thước phim AI trên AI Type</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Bước 1 — Khởi tạo ý tưởng và chọn tỉ lệ khung hình:</strong> Mở mục <strong>Dựng Video AI</strong>, chọn tỉ lệ dọc <strong>9:16</strong> cho TikTok, Reels, Shorts hoặc tỉ lệ ngang <strong>16:9</strong> cho YouTube. Bạn có thể nhập ý tưởng ngắn gọn hoặc chuyển thể ngay từ một bài viết sẵn có.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2 — Soạn kịch bản phân cảnh và khóa tạo hình nhân vật:</strong> AI Type tự động chia nhỏ câu chuyện thành từng phân cảnh rõ ràng gồm bối cảnh, góc máy, cảm xúc nhân vật và lời thoại. Bạn xác nhận tạo hình nhân vật chính để giữ sự đồng nhất xuyên suốt cả thước phim.</p>
<!-- /wp:paragraph -->

<!-- wp:image {"id":3609,"sizeSlug":"large","linkDestination":"none"} -->
<figure class="wp-block-image size-large"><img src="https://ai.type.vn/wp-content/uploads/2026/10/IMG_7041.png" alt="Kịch bản phân cảnh chi tiết trong AI Type" class="wp-image-3609"/><figcaption class="wp-element-caption">Chia kịch bản chi tiết theo từng phân cảnh giúp kiểm soát mạch truyện chặt chẽ trước khi dựng.</figcaption></figure>
<!-- /wp:image -->

<!-- wp:paragraph -->
<p><strong>Bước 3 — Dựng hình ảnh và cảnh quay trực quan:</strong> Bấm chuyển sang bảng phân cảnh trực quan để tạo hình và chuyển động cho từng cảnh. Điểm lợi hại là mạch hình ảnh giữa cảnh trước và cảnh sau được nối tiếp tự nhiên; cảnh nào chưa ưng ý bạn chỉ cần bấm làm lại riêng đúng cảnh đó mà không ảnh hưởng toàn bộ dự án.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 4 — Ghép giọng đọc AI, nhạc nền và phụ đề trên dòng thời gian:</strong> Đưa tất cả cảnh quay vào dòng thời gian dựng phim, tự động khớp giọng đọc tiếng Việt theo độ dài từng phân cảnh, chèn nhạc nền, bật phụ đề đẹp mắt và thu phóng xem trước cực mượt.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 5 — Xuất video HD sắc nét:</strong> Kiểm tra lại bản xem trước một lượt, tùy chọn gắn khung trang trí mang dấu ấn kênh cá nhân rồi bấm xuất video hoàn chỉnh sẵn sàng đăng lên mọi nền tảng.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">3. Bí quyết để video AI hút người xem ngay 3 giây đầu</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Mở đầu bằng khung hình giàu chuyển động và câu thoại gợi tò mò:</strong> Đừng mở màn bằng lời chào dài dòng; hãy đi thẳng vào tình huống bất ngờ hoặc câu hỏi chạm đúng tâm lý khán giả.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Quản lý dự án dài kỳ theo Tập:</strong> Nếu bạn xây kênh kể chuyện hoặc chuỗi chia sẻ kiến thức nhiều tập, hãy gom kịch bản vào cùng một Tập trên AI Type để giữ thống nhất phong cách hình ảnh và giọng kể.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">4. Bắt đầu dựng thước phim đầu tiên của bạn</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Xem thêm chi tiết tại <a href="https://ai.type.vn/tinh-nang/dung-video-ai-da-model">trang tính năng Dựng Video AI</a>, <a href="https://ai.type.vn/download">tải xuống AI Type v1.3.29</a> và tham khảo <a href="https://ai.type.vn/huong-dan-cach-nhan-key-va-kich-hoat-phan-mem-ai-type.html">hướng dẫn kích hoạt gói Tiêu chuẩn</a> để biến những trang kịch bản của bạn thành thước phim sống động ngay hôm nay.</p>
<!-- /wp:paragraph -->"""
    },

    # 7. Category 177: Plugins mở rộng
    {
        "cat_id": 177,
        "cat_slug": "plugins-mo-rong",
        "thumb_key": "cat_177",
        "slug": "kham-pha-he-thong-tien-ich-mo-rong-da-kenh-tren-ai-type",
        "title": "Khám phá hệ thống tiện ích mở rộng đa kênh trên AI Type: Zalo, TikTok và trợ lý tự động hóa",
        "excerpt": "Tìm hiểu cách bật và khai thác bộ 4 tiện ích mở rộng trên AI Type v1.3.29 gồm quản lý Zalo, trợ lý tự động hóa công việc, tăng tốc xử lý ảnh/video và quản lý kênh TikTok.",
        "rm_title": "Khám phá bộ Tiện ích mở rộng đa kênh trên AI Type v1.3.29",
        "rm_desc": "Mở rộng sức mạnh AI Type với bộ tiện ích chuyên sâu: chăm sóc khách hàng Zalo, trợ lý tự động hóa, tăng tốc xử lý media tích hợp sẵn và vận hành đa kênh TikTok.",
        "content": """<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Áp dụng từ phiên bản:</strong> AI Type v1.3.29 | <strong>Gói hỗ trợ:</strong> Gói Mở rộng (nhóm Bộ tiện ích mở rộng trên nền gói Tiêu chuẩn)<br><strong>Phù hợp cho:</strong> Chủ shop bán hàng đa kênh, đội ngũ chăm sóc khách hàng và đơn vị vận hành nhiều kênh nội dung cùng lúc.</p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">1. Tiện ích mở rộng trên AI Type giúp giải quyết bài toán gì?</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Khi hoạt động kinh doanh và xây kênh phát triển mạnh hơn, nhu cầu của bạn không chỉ dừng lại ở việc viết bài hay dựng video mà còn mở rộng sang chăm sóc tin nhắn khách hàng, tăng tốc xử lý đồ họa và quản lý đồng loạt nhiều kênh truyền thông. Thay vì khiến giao diện chính trở nên rườm rà, <strong>AI Type v1.3.29</strong> thiết kế kho <strong>Tiện ích mở rộng</strong> linh hoạt — bạn cần tiện ích nào thì bật đúng tiện ích đó chỉ bằng một công tắc.</p>
<!-- /wp:paragraph -->

<!-- wp:image {"id":3608,"sizeSlug":"large","linkDestination":"none"} -->
<figure class="wp-block-image size-large"><img src="https://ai.type.vn/wp-content/uploads/2026/10/IMG_7040.png" alt="Không gian làm việc gọn gàng tích hợp tiện ích mở rộng trên AI Type" class="wp-image-3608"/><figcaption class="wp-element-caption">Bật tắt linh hoạt các tiện ích chuyên sâu ngay trên giao diện làm việc gọn gàng của AI Type.</figcaption></figure>
<!-- /wp:image -->

<!-- wp:heading -->
<h2 class="wp-block-heading">2. Điểm danh 4 tiện ích mở rộng nổi bật trên AI Type v1.3.29</h2>
<!-- /wp:heading -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Tiện ích mở rộng</th><th>Công dụng thực tế</th><th>Dành cho ai?</th></tr></thead><tbody><tr><td><strong>Quản lý tin nhắn Zalo</strong></td><td>Theo dõi danh bạ, xem lịch sử hội thoại và hỗ trợ phản hồi tin nhắn khách hàng nhanh chóng ngay trong ứng dụng.</td><td>Chủ shop online, nhân viên tư vấn và đội chăm sóc khách hàng.</td></tr><tr><td><strong>Trợ lý tự động hóa công việc</strong></td><td>Hỗ trợ tiếp nhận yêu cầu phức tạp, xử lý chuỗi tác vụ lặp lại và đồng hành trực chiến ngay trên máy tính cá nhân.</td><td>Người quản trị dự án, chủ doanh nghiệp và đội vận hành tinh gọn.</td></tr><tr><td><strong>Tăng tốc xử lý ảnh &amp; video tích hợp sẵn</strong></td><td>Sẵn sàng hạ tầng xử lý đồ họa mạnh mẽ ngay bên trong ứng dụng giúp dựng ảnh và video nặng mượt mà hơn mà không cần cài đặt rườm rà.</td><td>Nhà sáng tạo nội dung, người làm phim ngắn và thiết kế sản phẩm.</td></tr><tr><td><strong>Vận hành hệ thống kênh TikTok</strong></td><td>Hỗ trợ quản lý và chăm sóc nhịp tương tác cho nhiều kênh TikTok bán hàng hoặc xây dựng thương hiệu song song.</td><td>Đội ngũ làm Affiliate, xây hệ thống kênh ngắn đa chủ đề.</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">3. Cách bật và sử dụng tiện ích mở rộng chỉ trong 3 bước</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Bước 1 — Mở mục quản lý Tiện ích:</strong> Đăng nhập tài khoản đã kích hoạt nhóm mở rộng trên ứng dụng AI Type, sau đó vào mục <strong>Cài đặt -&gt; Tiện ích mở rộng</strong>.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2 — Bật công tắc tiện ích cần dùng:</strong> Chọn đúng tiện ích phù hợp với công việc hiện tại (ví dụ: Quản lý Zalo hoặc Tăng tốc xử lý tích hợp sẵn) và gạt công tắc kích hoạt. Những tiện ích chưa dùng tới bạn cứ để tắt để màn hình làm việc luôn thoáng mắt.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3 — Quay lại Bộ công cụ và bắt đầu vận hành:</strong> Ngay sau khi bật, biểu tượng công cụ mới sẽ xuất hiện sẵn sàng trên màn hình <strong>Bộ công cụ</strong> để bạn mở dùng tức thì.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">4. Tư vấn kích hoạt đúng bộ tiện ích cho đội nhóm của bạn</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Bạn có thể tìm hiểu thêm tại trang <a href="https://ai.type.vn/tinh-nang/tu-dong-hoa">Lịch viết bài, Affiliate &amp; Tiện ích mở rộng</a>, tra cứu đủ 7 nhóm mở rộng tại <a href="https://ai.type.vn/he-thong-phan-quyen-nhom-tinh-nang-tren-ai-type.html">Hệ thống phân quyền AI Type</a> hoặc nhắn trực tiếp Telegram <strong>@AITypeSupport_bot</strong> để được hỗ trợ kích hoạt nhanh chóng.</p>
<!-- /wp:paragraph -->"""
    },

    # 8. Category 248: Affiliate & Livestream AI
    {
        "cat_id": 248,
        "cat_slug": "affiliate-livestream-ai",
        "thumb_key": "cat_248",
        "slug": "huong-dan-lam-affiliate-shopee-lookbook-4k-va-livestream-ai-tren-ai-type",
        "title": "Hướng dẫn làm Affiliate Shopee, dựng video hoạt hình, Lookbook 4K và Livestream AI trên AI Type",
        "excerpt": "Hướng dẫn đồng bộ sản phẩm Shopee hoa hồng cao, dựng video 7 phong cách (bắt chước sát ảnh mẫu), tạo khung hình nền 4K đa góc sản phẩm, Lookbook không thoại và Livestream AI trên AI Type v1.3.29.",
        "rm_title": "Hướng dẫn làm Affiliate Shopee, Lookbook 4K & Livestream AI - AI Type",
        "rm_desc": "Biến ảnh sản phẩm Shopee thành chuỗi video 7 phong cách hoạt hình, nền 4K đa góc, Lookbook thời trang không thoại và Livestream AI bán hàng đều đặn trên AI Type v1.3.29.",
        "content": """<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Áp dụng từ phiên bản:</strong> AI Type v1.3.29 | <strong>Gói hỗ trợ:</strong> Gói Mở rộng (nhóm Affiliate Shopee &amp; Livestream AI trên nền gói Tiêu chuẩn)<br><strong>Phù hợp cho:</strong> Người làm tiếp thị liên kết Shopee, chủ shop thời trang, mỹ phẩm, gia dụng và nhà sáng tạo xây kênh bán hàng ngắn.</p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">1. Biến ảnh sản phẩm thành cỗ máy sản xuất video bán hàng đa phong cách</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Nỗi đau quen thuộc của người làm tiếp thị liên kết (Affiliate) và chủ shop là không đủ thời gian quay dựng từng sản phẩm mới, hoặc tốn chi phí lớn để thuê mẫu chụp ảnh, thuê bối cảnh quay Lookbook. Bộ công cụ <strong>Affiliate Shopee &amp; Livestream AI</strong> trên <strong>AI Type v1.3.29</strong> giải quyết trọn vẹn bài toán này: chỉ từ vài tấm ảnh sản phẩm, bạn đã có thể tạo ra cả loạt video quảng cáo sắc nét, bắt mắt và không lo trùng lặp nội dung.</p>
<!-- /wp:paragraph -->

<!-- wp:image {"id":3606,"sizeSlug":"large","linkDestination":"none"} -->
<figure class="wp-block-image size-large"><img src="https://ai.type.vn/wp-content/uploads/2026/10/IMG_7036.png" alt="Sáng tạo hình ảnh sản phẩm và video Affiliate sắc nét trên AI Type" class="wp-image-3606"/><figcaption class="wp-element-caption">Tùy biến bối cảnh, phong cách hình ảnh và dàn dựng video sản phẩm nổi bật ngay trên AI Type.</figcaption></figure>
<!-- /wp:image -->

<!-- wp:heading -->
<h2 class="wp-block-heading">2. Quy trình 4 bước triển khai chiến dịch Affiliate Shopee trên AI Type</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Bước 1 — Đồng bộ sản phẩm Shopee hoa hồng cao:</strong> Vào mục <strong>Affiliate</strong> trên AI Type để đồng bộ nhanh danh sách sản phẩm theo nhiều ngành hàng hot, chọn ra những món có tỷ lệ hoa hồng tốt và nhu cầu mua cao để tạo liên kết tiếp thị tập trung.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2 — Chọn phong cách dựng video hút mắt:</strong> AI Type v1.3.29 cung cấp sẵn <strong>7 phong cách hình ảnh ấn tượng</strong> gồm Người thật, Hoạt hình 2D, Hoạt hình 3D, Anime, Chibi, Đất sét và chế độ <strong>Theo ảnh mẫu</strong> giúp bắt chước sát nét vẽ, bảng màu của hình tham khảo bạn yêu thích.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3 — Tạo khung hình nền 4K đa góc sản phẩm &amp; Lookbook không thoại:</strong> Đưa vào nhiều góc chụp khác nhau của sản phẩm để phần mềm dựng khung hình nền sắc nét tối đa chuẩn <strong>4K</strong> giữ đúng chi tiết hàng thật. Đặc biệt với ngành thời trang, phụ kiện hay đồ trang trí, chế độ <strong>Lookbook không thoại</strong> kết hợp nhạc nền bắt tai cực kỳ phù hợp để đăng đều đặn lên TikTok và Reels.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 4 — Duy trì phiên phát trực tiếp với Livestream AI:</strong> Kết hợp tính năng <strong>Livestream AI</strong> giúp gian hàng của bạn xuất hiện giới thiệu sản phẩm liên tục, giữ chân người xem và gia tăng cơ hội chốt đơn kể cả ngoài giờ làm việc hành chính.</p>
<!-- /wp:paragraph -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Ngành hàng tiêu biểu</th><th>Phong cách khuyên dùng trên AI Type</th><th>Điểm mạnh hút người mua</th></tr></thead><tbody><tr><td>Thời trang, giày dép, túi xách</td><td>Lookbook không thoại + Khung nền 4K đa góc</td><td>Tôn dáng trang phục sang trọng, dễ bắt trend nhạc trên TikTok và Reels.</td></tr><tr><td>Gia dụng, mẹ &amp; bé, đồ ăn vặt</td><td>Hoạt hình 3D / Chibi / Theo ảnh mẫu riêng</td><td>Nội dung sinh động, dễ thương, khác biệt hẳn kiểu quay giới thiệu thông thường.</td></tr><tr><td>Mỹ phẩm, chăm sóc cá nhân</td><td>Người thật + Livestream AI kết hợp giọng đọc</td><td>Tạo cảm giác tin cậy, giải đáp công dụng sản phẩm rõ ràng và trực quan.</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">3. Mẹo giúp kênh Affiliate tăng trưởng đơn hàng ổn định</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Đầu tư ảnh sản phẩm đầu vào rõ nét:</strong> Cung cấp đủ góc chính diện, góc nghiêng và cận chất liệu giúp khung hình nền 4K thể hiện sản phẩm chân thực, tăng niềm tin khi khách bấm đặt hàng.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Giữ lịch đăng đều và đa dạng phong cách:</strong> Luân phiên giữa video Lookbook ngắn gọn, video hoạt hình kể chuyện vui nhộn và phiên Livestream AI giúp kênh luôn mới mẻ với thuật toán đề xuất.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">4. Bắt đầu bứt tốc doanh thu Affiliate cùng AI Type</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Mời bạn <a href="https://ai.type.vn/download"><strong>tải xuống AI Type v1.3.29</strong></a>, khám phá thêm trang <a href="https://ai.type.vn/tinh-nang/tu-dong-hoa">Lịch viết bài, Affiliate &amp; Tiện ích mở rộng</a> hoặc nhắn trực tiếp Telegram <strong>@AITypeSupport_bot</strong> để được tư vấn kích hoạt nhanh nhóm Affiliate Shopee &amp; Livestream AI.</p>
<!-- /wp:paragraph -->"""
    },
]

# Self-audit zero ul/ol/li & zero tech leaks
strict_tech = re.compile(
    r"\b(sqlite|electron|react|vite|node\.?js|typescript|javascript|python|php|docker|redis|plesk|ffmpeg|yt-dlp|"
    r"playwright|puppeteer|cdp|devtools|websocket|ipc|json|markdown|wp2md|rag|vector|embedding|llm|api|token|prompt|"
    r"webhook|nsis|msix|appx|dpkg|appimage|dmg|arm64|x64|amd64|cli|claude|agy|colab|gpu|t4|edge tts|omnivoice|"
    r"node editor|gologin|n8n|opera|sơn tinh|son tinh|agent\.type\.vn|nodebb|localhost|chroma|sql|database|server|"
    r"hosting|vps|endpoint|cron|script|bash|terminal|shell|chmod|sudo|git|github|openclaw|veo|imagen|kling|sora|"
    r"runway|openai|chatgpt|chromium|headless|webdriver|proxy|rest|graphql|mysql|mongodb|firebase|supabase|aws|s3|"
    r"cdn|xml|rss|sitemap|regex|ocr|tts|stt|whisper|elevenlabs|flux|sdxl|comfyui|midjourney|selenium|playcanvas|"
    r"mocap|wan animate|all-tube|face2node|astro|flutter|sha-512|apptranslocation|xattr|atomic|binary|nano banana|"
    r"deep research|archive\.org|big data|zalo_reply|tiktok_100|nhóm-đã-mua|nhóm-seo|429)\b", re.I
)

for p in POSTS:
    blob = p["title"] + "\n" + p["excerpt"] + "\n" + p["rm_title"] + "\n" + p["rm_desc"] + "\n" + re.sub(r'(?:src|href)="[^"]+"', '', p["content"])
    ul_hits = re.findall(r"<(?:ul|ol|li)\b|wp:list", p["content"], re.I)
    tech_hits = sorted(set(m.group(0).lower() for m in strict_tech.finditer(blob)))
    assert not ul_hits, f"UL/LI found in cat {p['cat_id']}: {ul_hits}"
    assert not tech_hits, f"TECH leak in cat {p['cat_id']}: {tech_hits}"

with open(f"{OUT}/new_8_posts.json", "w", encoding="utf-8") as f:
    json.dump(POSTS, f, ensure_ascii=False, indent=2)

print(f"Successfully generated & verified all {len(POSTS)} new category posts (0 ul/li, 0 tech leaks)!")

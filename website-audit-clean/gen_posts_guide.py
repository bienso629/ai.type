#!/usr/bin/env python3
"""Generate clean, ul/li-free, zero-tech-leak HTML for 10 core user-guide posts: 3793, 2652, 3385, 3796, 3797, 3798, 3075, 3109, 3129, 3327."""
import os

OUT = "/home/yenai/Documents/Projects/Typing/ai.type/website-audit-clean/cleaned/posts"
os.makedirs(OUT, exist_ok=True)

POSTS = {}

# ==============================================================================
# POST 3793: HƯỚNG DẪN CÀI ĐẶT & TỰ ĐỘNG CẬP NHẬT
# ==============================================================================
POSTS[3793] = {
    "title": "Hướng dẫn cài đặt AI Type trên Windows, macOS, Ubuntu và tự động cập nhật trong ứng dụng",
    "content": """<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Áp dụng từ phiên bản:</strong> AI Type v1.3.29 | <strong>Nền tảng hỗ trợ:</strong> Windows 10/11, macOS (Apple Silicon), Ubuntu / Linux<br><strong>Vị trí cập nhật trong ứng dụng:</strong> Thanh chân trang -&gt; nút <strong>Kiểm tra cập nhật</strong></p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">1. Bắt đầu nhanh với phần mềm AI Type ngay trên máy tính</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>AI Type</strong> là phần mềm sáng tạo nội dung cài đặt trực tiếp trên máy tính cá nhân, giúp bạn viết bài chuẩn SEO, tạo và sửa ảnh AI, làm giọng đọc, dựng video và vận hành công việc gọn gàng trong một không gian duy nhất. Bài viết này hướng dẫn bạn tải đúng bộ cài chính thức cho Windows, macOS, Ubuntu và sử dụng tính năng <strong>tự động cập nhật một chạm</strong> ngay trong ứng dụng mỗi khi có phiên bản mới.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">2. Nguồn tải chính thức và cấu hình máy tính khuyên dùng</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Để luôn nhận đúng bộ cài chuẩn mới nhất và an toàn tuyệt đối, bạn chỉ nên tải AI Type từ 2 kênh phát hành chính thức của chúng tôi.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Trang tải xuống chính thức:</strong> <a href="https://ai.type.vn/download">https://ai.type.vn/download</a></p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Kho lưu trữ bộ cài chính thức (Google Drive):</strong> <a href="https://drive.google.com/drive/folders/1p228LR7CLBpATu2ZuaG4_qHxQpmP_vvr?usp=sharing" target="_blank" rel="noopener noreferrer">Thư mục phát hành AI Type chính thức</a></p>
<!-- /wp:paragraph -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Hệ điều hành</th><th>Lựa chọn bộ cài</th><th>Cấu hình khuyến nghị</th></tr></thead><tbody><tr><td><strong>Windows</strong></td><td>Bộ cài trực tiếp (<code>.exe</code>) hoặc bản <strong>Microsoft Store</strong></td><td>Windows 10 / Windows 11 (64-bit), RAM tối thiểu 8GB, trống từ 2GB dung lượng</td></tr><tr><td><strong>macOS</strong></td><td>Bộ cài chuẩn cho máy Mac hoặc gói nén</td><td>Máy Mac dùng chip Apple Silicon (M1 / M2 / M3 / M4)</td></tr><tr><td><strong>Ubuntu / Linux</strong></td><td>Bản chạy trực tiếp hoặc gói cài đặt Ubuntu</td><td>Ubuntu 20.04 trở lên (64-bit), RAM tối thiểu 8GB</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">3. Hướng dẫn cài đặt trên từng hệ điều hành</h2>
<!-- /wp:heading -->

<!-- wp:heading {"level":3} -->
<h3 class="wp-block-heading">3.1. Cài đặt trên Windows 10 / 11</h3>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Cách 1 — Cài bằng tệp cài đặt trực tiếp (phổ biến nhất):</strong> Tải bản Windows mới nhất từ trang <a href="https://ai.type.vn/download">Tải xuống</a>, nhấp đúp để chạy trình cài đặt. Nếu Windows hiện thông báo kiểm tra ứng dụng mới, bạn chỉ cần bấm <strong>More info</strong> rồi chọn <strong>Run anyway</strong> và chờ vài giây để hoàn tất.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Cách 2 — Cài qua Microsoft Store:</strong> Mở <strong>Microsoft Store</strong> có sẵn trên Windows 10/11, tìm kiếm <strong>AI.Type</strong> và nhấn <strong>Install</strong>. Bản cài qua cửa hàng ứng dụng Windows sẽ tự quản lý cập nhật gọn gàng.</p>
<!-- /wp:paragraph -->

<!-- wp:heading {"level":3} -->
<h3 class="wp-block-heading">3.2. Cài đặt trên macOS</h3>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Bước 1:</strong> Tải bộ cài dành cho máy Mac chip Apple Silicon từ trang tải xuống chính thức.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2:</strong> Mở tệp vừa tải về và kéo biểu tượng <strong>AI.Type</strong> thả vào thư mục <strong>Applications</strong>. <em>Lưu ý quan trọng:</em> luôn mở ứng dụng từ thư mục <strong>Applications</strong> (không chạy trực tiếp trong thư mục Tải xuống) để tính năng tự cập nhật hoạt động trơn tru.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3:</strong> Ở lần mở đầu tiên, nếu macOS hiển thị hỏi xác nhận, bạn nhấp chuột phải vào biểu tượng AI.Type chọn <strong>Open</strong>, hoặc vào <strong>System Settings -&gt; Privacy &amp; Security</strong> rồi bấm <strong>Open Anyway</strong>.</p>
<!-- /wp:paragraph -->

<!-- wp:heading {"level":3} -->
<h3 class="wp-block-heading">3.3. Cài đặt trên Ubuntu / Linux</h3>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Dùng bản chạy trực tiếp:</strong> Sau khi tải tệp về máy, nhấp chuột phải vào tệp chọn <strong>Properties -&gt; Permissions</strong>, bật quyền cho phép chạy như chương trình rồi nhấp đúp để mở ngay.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Dùng gói cài đặt Ubuntu:</strong> Nhấp đúp vào gói cài Ubuntu vừa tải về để trình cài đặt phần mềm tự động đưa AI Type vào danh sách ứng dụng trên máy.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">4. Cách tự động cập nhật chỉ bằng một cú bấm</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>AI Type tích hợp sẵn tính năng cập nhật ngay bên trong ứng dụng giúp bạn luôn trải nghiệm những cải tiến mới nhất mà không phải mất công gỡ bản cũ rồi tải lại thủ công mỗi tuần.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 1:</strong> Quan sát thanh chân trang ở cạnh dưới màn hình ứng dụng, ngay cạnh số phiên bản hiện tại (ví dụ: <strong>1.3.29</strong>).</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2:</strong> Khi có bản phát hành mới, hệ thống tự hiện nhãn màu xanh lá báo cập nhật. Bạn cũng có thể chủ động bấm nút <strong>Kiểm tra cập nhật</strong> bất kỳ lúc nào.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3:</strong> Bấm <strong>Tải xuống và cài đặt</strong>. Hệ thống sẽ tự động tải bản mới ổn định (kể cả khi mạng chập chờn vẫn nối tiếp mượt mà), kiểm tra an toàn rồi tự khởi động lại ứng dụng với phiên bản mới nhất.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><em>An tâm dữ liệu:</em> Quá trình cập nhật chỉ làm mới chương trình, <strong>không làm mất bài viết, dự án đang làm, tài khoản đăng nhập hay bản quyền</strong> đã kích hoạt trên máy bạn.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">5. Xử lý nhanh vài tình huống thường gặp khi cài đặt</h2>
<!-- /wp:heading -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Tình huống gặp phải</th><th>Nguyên nhân phổ biến</th><th>Cách xử lý nhanh</th></tr></thead><tbody><tr><td>Không thấy nút <strong>Kiểm tra cập nhật</strong> ở cạnh dưới</td><td>Đang sử dụng phiên bản quá cũ trước đây</td><td>Tải bộ cài mới nhất một lần từ <a href="https://ai.type.vn/download">ai.type.vn/download</a> rồi cài đè lên bản cũ.</td></tr><tr><td>macOS báo không thể tự cập nhật ứng dụng</td><td>Mở ứng dụng trực tiếp từ thư mục Tải xuống thay vì thư mục Applications</td><td>Đóng ứng dụng, kéo biểu tượng <strong>AI.Type</strong> vào đúng thư mục <strong>Applications</strong> rồi mở lại từ đó.</td></tr><tr><td>Windows hiện bảng xác nhận quyền lúc cập nhật</td><td>Hệ thống Windows xin phép nâng cấp chương trình đã cài</td><td>Bấm <strong>Yes</strong> để trình cập nhật hoàn tất và tự mở lại AI Type.</td></tr><tr><td>Tải bản cập nhật bị chậm hoặc gián đoạn</td><td>Đường truyền Internet tại thời điểm đó chưa ổn định</td><td>Bấm thử lại ngay trên hộp thoại cập nhật để tiếp tục tải phần còn lại.</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">6. Bước tiếp theo sau khi cài đặt xong</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Sau khi cài đặt hoàn tất, mời bạn xem tiếp <a href="https://ai.type.vn/dang-ky-tai-khoan-ai-type-o-dau.html">Hướng dẫn đăng ký tài khoản AI Type qua type.vn và đăng nhập nhanh bằng Google</a>, hoặc tham khảo ngay <a href="https://ai.type.vn/huong-dan-cach-nhan-key-va-kich-hoat-phan-mem-ai-type.html">Hướng dẫn mua gói bản quyền 225.000đ/tháng, thanh toán VietQR và Khôi phục tài khoản</a>.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p>Nếu cần hỗ trợ trong quá trình cài đặt, đừng ngại nhắn trực tiếp Telegram <strong>@AITypeSupport_bot</strong> hoặc gửi thư về email <strong>typevn@gmail.com</strong> (hỗ trợ từ 08:00 - 22:00, Thứ 2 đến Thứ 5).</p>
<!-- /wp:paragraph -->"""
}

# ==============================================================================
# POST 2652: ĐĂNG KÝ TÀI KHOẢN & ĐĂNG NHẬP GOOGLE
# ==============================================================================
POSTS[2652] = {
    "title": "Hướng dẫn đăng ký tài khoản AI Type qua type.vn và đăng nhập nhanh bằng Google",
    "content": """<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Áp dụng từ phiên bản:</strong> AI Type v1.3.29 | <strong>Hệ sinh thái tài khoản:</strong> Cộng đồng <a href="https://type.vn" target="_blank" rel="noopener noreferrer">type.vn</a><br><strong>Vị trí thao tác:</strong> Màn hình Đăng nhập khi mở ứng dụng AI Type</p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">1. Một tài khoản duy nhất cho toàn bộ hệ sinh thái AI Type</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Tài khoản sử dụng phần mềm <strong>AI Type</strong> được liên kết đồng bộ với diễn đàn cộng đồng <a href="https://type.vn" target="_blank" rel="noopener noreferrer">type.vn</a>. Chỉ cần một tài khoản duy nhất, mọi quyền lợi bản quyền, cấu hình cá nhân và các gói tính năng của bạn đều được đồng bộ tức thì mỗi khi đăng nhập.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p>Đặc biệt, AI Type hỗ trợ <strong>Truy cập nhanh bằng Google</strong> ngay trên màn hình đăng nhập giúp bạn bắt đầu trải nghiệm gói <strong>Miễn phí</strong> chỉ trong vài giây mà không phải nhớ thêm mật khẩu mới.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">2. Cách 1: Truy cập nhanh bằng Google (Khuyên dùng)</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Bước 1:</strong> Mở ứng dụng <strong>AI Type</strong> trên máy tính của bạn.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2:</strong> Nhấn vào nút màu xanh <strong>Truy cập nhanh bằng Google</strong> nằm ngay phía dưới khung đăng nhập.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3:</strong> Trình duyệt sẽ mở trang chọn tài khoản Google liên kết với <strong>type.vn</strong>. Bạn chọn đúng địa chỉ Gmail muốn dùng và bấm xác nhận.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 4:</strong> Ngay sau khi xác nhận xong, ứng dụng AI Type tự động đăng nhập và mở sẵn giao diện làm việc để bạn bắt tay vào sáng tạo ngay lập tức.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">3. Cách 2: Đăng ký mới trên type.vn và đăng nhập bằng Email</h2>
<!-- /wp:heading -->

<!-- wp:heading {"level":3} -->
<h3 class="wp-block-heading">Giai đoạn 1: Tạo tài khoản trên diễn đàn type.vn</h3>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Truy cập trang đăng ký tại <a href="https://type.vn/register" target="_blank" rel="noopener noreferrer">https://type.vn/register</a> (hoặc bấm trực tiếp liên kết <strong>Tạo tài khoản</strong> ngay dưới logo AI Type ở màn hình đăng nhập). Tiếp theo, điền địa chỉ Email, tên đăng nhập và mật khẩu mong muốn rồi mở hộp thư để bấm xác nhận kích hoạt tài khoản.</p>
<!-- /wp:paragraph -->

<!-- wp:heading {"level":3} -->
<h3 class="wp-block-heading">Giai đoạn 2: Đăng nhập vào phần mềm AI Type</h3>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Quay lại ứng dụng AI Type, nhập đúng Email và Mật khẩu vừa tạo. Bạn nên tích chọn <strong>Ghi nhớ tài khoản</strong> nếu dùng trên máy tính cá nhân để tiện cho những lần mở sau, nhập mã xác thực hiển thị trên màn hình rồi bấm <strong>Truy cập ứng dụng</strong>.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">4. Dùng nhiều tài khoản trên cùng một máy tính thật tiện lợi</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Nếu bạn vận hành nhiều dự án hoặc chia sẻ máy tính cùng đồng nghiệp, AI Type hiển thị sẵn danh sách ảnh đại diện các tài khoản đã từng đăng nhập ở cột bên phải màn hình đăng nhập. Chỉ cần nhấp vào ảnh đại diện tương ứng để chuyển đổi nhanh chóng.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p>Mỗi tài khoản trên máy đều có <strong>không gian lưu trữ bài viết, cấu hình và bản quyền tách biệt hoàn toàn</strong>, tuyệt đối không bị lẫn lộn hay ghi đè dữ liệu của nhau.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">5. Xử lý nhanh các tình huống thường gặp khi đăng nhập</h2>
<!-- /wp:heading -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Tình huống gặp phải</th><th>Nguyên nhân phổ biến</th><th>Cách xử lý nhanh</th></tr></thead><tbody><tr><td>Quên mật khẩu tài khoản <strong>type.vn</strong></td><td>Lâu ngày không đăng nhập hoặc gõ nhầm ký tự</td><td>Truy cập <a href="https://type.vn/reset" target="_blank" rel="noopener noreferrer">https://type.vn/reset</a> (hoặc bấm <strong>Quên tài khoản?</strong> trên ứng dụng) để đặt lại mật khẩu mới qua email.</td></tr><tr><td>Báo chưa kích hoạt tài khoản</td><td>Chưa bấm liên kết xác thực gửi về email sau khi đăng ký</td><td>Kiểm tra hộp thư đến hoặc thư mục Spam, hoặc nhắn Telegram <strong>@AITypeSupport_bot</strong> để được hỗ trợ ngay.</td></tr><tr><td>Bấm vào tính năng nâng cao thì app mở trang <strong>Gia hạn</strong></td><td>Tài khoản đang ở gói Miễn phí hoặc gói Tiêu chuẩn vừa hết hạn</td><td>Ở gói Miễn phí bạn vẫn dùng thoải mái viết bài SEO, Tạo &amp; Sửa ảnh AI, Chat AI và quản lý WordPress. Muốn mở thêm Giọng đọc, Video AI hay Chatbot, chỉ cần kích hoạt gói trong mục Gia hạn.</td></tr><tr><td>Cần hỗ trợ kiểm tra quyền tài khoản</td><td>Thay đổi gói dịch vụ hoặc cần tư vấn mở nhóm tính năng</td><td>Bấm liên kết hỗ trợ ngay trên màn hình đăng nhập để kết nối Telegram <strong>@AITypeSupport_bot</strong>.</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">6. Bước tiếp theo dành cho bạn</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Nếu chưa cài phần mềm, mời xem lại <a href="https://ai.type.vn/huong-dan-cai-dat-ai-type-va-tu-dong-cap-nhat.html">Hướng dẫn cài đặt AI Type trên Windows, macOS, Ubuntu</a>. Nếu bạn đã sẵn sàng mở khóa trọn bộ giọng đọc AI, dựng video và các công cụ chuyên sâu, xem tiếp <a href="https://ai.type.vn/huong-dan-cach-nhan-key-va-kich-hoat-phan-mem-ai-type.html">Hướng dẫn mua gói bản quyền 225.000đ/tháng, thanh toán VietQR và Khôi phục tài khoản</a>.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p>Mọi vướng mắc vui lòng liên hệ Telegram <strong>@AITypeSupport_bot</strong> hoặc email <strong>typevn@gmail.com</strong> (08:00 - 22:00, Thứ 2 - Thứ 5).</p>
<!-- /wp:paragraph -->"""
}

# ==============================================================================
# POST 3385: MUA GÓI BẢN QUYỀN, VIETQR & KHÔI PHỤC TÀI KHOẢN
# ==============================================================================
POSTS[3385] = {
    "title": "Hướng dẫn mua gói bản quyền AI Type (225.000đ/tháng), thanh toán VietQR, kích hoạt Key và Khôi phục tài khoản",
    "content": """<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Áp dụng từ phiên bản:</strong> AI Type v1.3.29 | <strong>Đơn giá gói Tiêu chuẩn:</strong> 225.000đ / tháng<br><strong>Vị trí thao tác trong ứng dụng:</strong> Thanh menu trái -&gt; <strong>Cài đặt</strong> -&gt; <strong>Gia hạn</strong></p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">1. Trải nghiệm Miễn phí trước — Nâng cấp Tiêu chuẩn khi cần</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Trên <strong>AI Type v1.3.29</strong>, bạn có thể tải phần mềm và sử dụng ngay gói <strong>Miễn phí</strong> (gồm viết bài SEO, Tạo &amp; Sửa ảnh AI, Chat AI trên thanh tiêu đề, đồng bộ WordPress, báo cáo Google và lưu trữ trên máy cá nhân) mà <strong>không cần nhập khóa bản quyền</strong>.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p>Khi nhu cầu công việc mở rộng sang <strong>Giọng đọc AI</strong>, <strong>Dựng Video AI trọn quy trình</strong>, <strong>Tải &amp; chuyển thể Video đa nền tảng</strong>, hỗ trợ tăng trưởng truy cập hay kích hoạt thêm các nhóm <strong>Mở rộng</strong> (Chatbot, Affiliate Shopee, Tự động hóa, Kiểm tra SEO...), bạn chỉ cần nâng cấp trực tiếp trong mục <strong>Cài đặt -&gt; Gia hạn</strong>. Ngay sau khi thanh toán hoặc gia hạn thành công, toàn bộ quyền sử dụng mới nhất được kích hoạt tự động chỉ trong giây lát.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">2. Bảng giá niêm yết và kênh thanh toán hợp lệ duy nhất</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Mức phí gói Tiêu chuẩn được niêm yết minh bạch ngay trong ứng dụng là <strong>225.000đ/tháng</strong> với 4 lựa chọn thời hạn linh hoạt:</p>
<!-- /wp:paragraph -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Thời hạn đăng ký</th><th>Chi phí</th><th>Hình thức kích hoạt</th></tr></thead><tbody><tr><td><strong>1 tháng</strong></td><td>225.000đ</td><td>Tự động xác nhận &amp; kích hoạt ngay trên ứng dụng</td></tr><tr><td><strong>3 tháng</strong></td><td>675.000đ</td><td>Tự động xác nhận &amp; kích hoạt ngay trên ứng dụng</td></tr><tr><td><strong>6 tháng</strong></td><td>1.350.000đ</td><td>Tự động xác nhận &amp; kích hoạt ngay trên ứng dụng</td></tr><tr><td><strong>1 năm (12 tháng)</strong></td><td>2.700.000đ</td><td>Tự động xác nhận &amp; kích hoạt ngay trên ứng dụng</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Lưu ý quan trọng về kênh thanh toán duy nhất:</strong> AI Type <strong>chỉ chấp nhận thanh toán trực tiếp ngay trên ứng dụng AI Type</strong> qua mã VietQR chuyển về duy nhất tài khoản chính chủ:<br><strong>Ngân hàng:</strong> Vietcombank<br><strong>Số tài khoản:</strong> <strong>0441000725568</strong><br><strong>Chủ tài khoản:</strong> NGUYEN QUANG YEN (Nguyễn Quang Yên)<br>Mọi giao dịch mua ứng dụng, mua mã bản quyền hoặc mua tài khoản qua trung gian hay chuyển khoản vào số tài khoản khác đều không hợp lệ, không được công nhận và không nằm trong phạm vi hỗ trợ bảo hành.</p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">3. Cách mua gói hoặc gia hạn nhanh bằng VietQR trên ứng dụng</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Bước 1:</strong> Mở ứng dụng AI Type, đăng nhập tài khoản <strong>type.vn</strong> của bạn rồi chọn mục <strong>Cài đặt -&gt; Gia hạn</strong>.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2:</strong> Chọn nút tương ứng với trạng thái hiện tại của tài khoản: bấm <strong>Thanh toán kích hoạt</strong> (nếu mua lần đầu), <strong>Thêm ngày sử dụng</strong> (nếu muốn cộng dồn thêm ngày khi đang còn hạn) hoặc <strong>Gia hạn ngay</strong> (nếu gói vừa hết hạn).</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3:</strong> Tại cửa sổ thanh toán, chọn thời hạn <strong>1 tháng, 3 tháng, 6 tháng hoặc 1 năm</strong>. Ứng dụng sẽ hiển thị sẵn mã VietQR kèm đúng số tiền và nội dung chuyển khoản chuẩn xác cho tài khoản của bạn.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 4:</strong> Mở ứng dụng ngân hàng trên điện thoại để quét mã QR và <strong>giữ nguyên nội dung chuyển khoản</strong> (không xóa hoặc sửa thêm ký tự).</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 5:</strong> Chờ từ vài giây đến vài phút để hệ thống tự động đối soát giao dịch. Ngay khi xác nhận hoàn tất, AI Type tự động kích hoạt bản quyền, đồng bộ đầy đủ quyền lợi và mở khóa toàn bộ công cụ cho bạn.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">4. Cách nhập mã bản quyền (License Key) thủ công</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Trong trường hợp bạn đã có sẵn chuỗi mã bản quyền 6 cụm ký tự được cấp riêng cho email tài khoản:</p>
<!-- /wp:paragraph -->

<!-- wp:image {"id":3388,"sizeSlug":"full","linkDestination":"none"} -->
<figure class="wp-block-image size-full"><img src="https://ai.type.vn/wp-content/uploads/2026/02/Screenshot-2026-02-13-at-09.39.48.png" alt="Màn hình nhập License Key trong phần mềm AI Type" class="wp-image-3388"/></figure>
<!-- /wp:image -->

<!-- wp:paragraph -->
<p><strong>Bước 1:</strong> Vào mục <strong>Cài đặt -&gt; Gia hạn</strong> và tìm khu vực <strong>Nhập License Key</strong> gồm 6 ô nhập liệu.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2:</strong> Sao chép toàn bộ mã bản quyền, đặt con trỏ vào ô đầu tiên rồi bấm dán (Ctrl + V trên Windows hoặc Cmd + V trên macOS) — phần mềm sẽ tự động chia gọn vào đủ 6 ô mà bạn không cần gõ tay từng đoạn.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3:</strong> Bấm <strong>Kích hoạt phần mềm</strong> để hệ thống xác nhận trạng thái bản quyền chính hãng kèm ngày hết hạn và mở khóa toàn bộ chức năng.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">5. Khôi phục tài khoản một chạm khi đổi máy hoặc cài lại hệ điều hành</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Bạn không cần phải ghi chép hay tìm lại mã bản quyền mỗi lần thay máy tính mới hay cài lại hệ điều hành. Chỉ cần cài đặt AI Type, đăng nhập đúng địa chỉ email đã đăng ký gói trên <strong>type.vn</strong>, vào mục <strong>Cài đặt -&gt; Gia hạn</strong> và bấm nút <strong>Khôi phục tài khoản</strong>. Hệ thống sẽ tự nhận diện bản quyền đang còn hạn và kích hoạt lại trọn vẹn cho bạn trong tích tắc.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">6. Giải đáp nhanh khi kích hoạt hoặc gia hạn</h2>
<!-- /wp:heading -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Tình huống gặp phải</th><th>Nguyên nhân phổ biến</th><th>Cách xử lý nhanh</th></tr></thead><tbody><tr><td>Đã chuyển khoản quá 15 phút nhưng chưa thấy kích hoạt</td><td>Giao dịch ngân hàng chậm thông báo hoặc lỡ sửa nội dung chuyển khoản</td><td>Chụp ảnh biên lai chuyển khoản kèm email tài khoản <strong>type.vn</strong> gửi ngay qua Telegram <strong>@AITypeSupport_bot</strong> hoặc email <strong>typevn@gmail.com</strong> (08:00 - 22:00, Thứ 2 - Thứ 5).</td></tr><tr><td>Bấm <strong>Khôi phục tài khoản</strong> báo chưa có gói</td><td>Đang đăng nhập nhầm sang địa chỉ email khác</td><td>Đăng xuất và đăng nhập lại đúng email đã thực hiện thanh toán rồi bấm khôi phục lại.</td></tr><tr><td>Báo mã bản quyền đã hết hạn</td><td>Thời gian sử dụng của gói trước đã kết thúc</td><td>Bấm <strong>Gia hạn ngay</strong> trên màn hình Gia hạn để nạp thêm ngày sử dụng.</td></tr><tr><td>Báo không kết nối được hệ thống xác thực</td><td>Đường truyền mạng gián đoạn hoặc đang bật công cụ đổi vùng mạng</td><td>Tắt tạm VPN, kiểm tra lại kết nối Internet rồi bấm kích hoạt lại.</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">7. Bước tiếp theo sau khi kích hoạt bản quyền</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Mời bạn đọc tiếp <a href="https://ai.type.vn/hieu-dung-3-tang-ai-trong-ai-type-mi-tom-ai-ai-agent-gemini.html">Hệ thống 3 tầng AI trong AI Type: Làm việc mượt mà, không lo gián đoạn</a> và tham khảo chi tiết các nhóm quyền chuyên sâu tại <a href="https://ai.type.vn/he-thong-phan-quyen-nhom-tinh-nang-tren-ai-type.html">Hệ thống phân quyền nhóm tính năng trên AI Type</a>.</p>
<!-- /wp:paragraph -->"""
}

# ==============================================================================
# POST 3796: HỆ THỐNG 3 TẦNG AI TRONG AI TYPE (Bỏ sạch ul/li, giữ nguyên văn phong thương mại xuất sắc)
# ==============================================================================
POSTS[3796] = {
    "title": "Hệ thống 3 tầng AI trong AI Type: Làm việc mượt mà, không lo gián đoạn",
    "content": """<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Dành cho:</strong> Người làm nội dung, SEOer, chủ shop bán hàng và đội ngũ marketing muốn sáng tạo liên tục với AI mà không lo đứt quãng hay phát sinh chi phí dàn trải.</p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">1. Vì sao AI Type xây dựng hệ thống 3 tầng AI linh hoạt?</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Nỗi phiền lớn nhất khi chỉ phụ thuộc vào một công cụ AI duy nhất là cảm giác đứt mạch công việc: đang viết dở bài bán hàng, đang chỉnh gấp ảnh sản phẩm hay dựng video cho chiến dịch thì hệ thống báo bận, hết lượt dùng hoặc buộc phải chuyển qua lại giữa nhiều nền tảng rời rạc.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>AI Type</strong> giải quyết trọn vẹn bài toán này bằng <strong>cơ chế 3 tầng AI hoạt động nối tiếp nhau</strong>. Thay vì trói buộc bạn vào một lựa chọn duy nhất, phần mềm cho phép bạn linh hoạt chọn tầng phù hợp nhất với mục tiêu và ngân sách — đồng thời sẵn sàng tầng dự phòng giúp tiến độ sáng tạo luôn thông suốt.</p>
<!-- /wp:paragraph -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Tầng AI</th><th>Thế mạnh nổi bật</th><th>Phù hợp nhất cho</th><th>Gói hỗ trợ</th></tr></thead><tbody><tr><td><strong>Tầng 1: Mì Tôm AI</strong></td><td>Hội tụ nhiều năng lực viết bài, tạo ảnh, sửa ảnh giữ bố cục và dựng video AI cao cấp trong một nơi</td><td>Sản xuất nội dung chất lượng cao, ảnh sản phẩm đẹp mắt và video quảng cáo ngắn</td><td>Gói Tiêu chuẩn &amp; Mở rộng</td></tr><tr><td><strong>Tầng 2: Trợ lý AI Agent</strong></td><td>Đọc hiểu tài liệu dài, trả lời bám sát kho kiến thức riêng và hỗ trợ tự động hóa đầu việc hằng ngày</td><td>Chủ doanh nghiệp, đội nhóm muốn có trợ lý trực chiến ngay trên máy tính cá nhân</td><td>Gói Mở rộng</td></tr><tr><td><strong>Tầng 3: Google Gemini</strong></td><td>Dễ bắt đầu, tiết kiệm chi phí, hỗ trợ luân phiên nhiều khóa giúp nhịp làm việc ổn định</td><td>Người mới trải nghiệm và lớp dự phòng bền bỉ cho nhu cầu viết lách hằng ngày</td><td>Gói Miễn phí, Tiêu chuẩn &amp; Mở rộng</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">2. Tầng 1: Mì Tôm AI — Một điểm chạm cho mọi nhu cầu sáng tạo cao cấp</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Thay vì phải đăng ký rời rạc và trả phí từng tháng cho hàng loạt dịch vụ viết bài, tạo ảnh và làm video khác nhau, <strong>Mì Tôm AI</strong> gói gọn những năng lực sáng tạo mạnh mẽ nhất ngay bên trong ứng dụng AI Type.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Đa dạng lựa chọn cho từng loại nội dung:</strong> Dễ dàng chọn đúng phong cách viết bài SEO tự nhiên, tạo hình ảnh sắc nét hoặc dựng video AI thế hệ mới trên cùng một giao diện gọn gàng.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Chỉnh sửa trực tiếp trên ảnh sản phẩm gốc:</strong> Khi cần thay đổi phông nền, ánh sáng hay bối cảnh quảng cáo, hình ảnh vẫn giữ trọn bố cục và nhận diện sản phẩm gốc thay vì bị vẽ lệch sang mẫu khác.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bật hoặc tắt trong một thao tác:</strong> Nút gạt <strong>Mì Tôm AI</strong> đặt sẵn ngay trên thanh tiêu đề giúp bạn linh hoạt chuyển đổi chế độ tùy theo từng chiến dịch mà không mất thời gian tìm lại cài đặt.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">3. Tầng 2: Trợ lý AI Agent — Tăng tốc năng suất và tự động hóa công việc</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Khi khối lượng công việc vượt ra ngoài việc viết từng bài lẻ, <strong>Trợ lý AI Agent</strong> ở Tầng 2 đóng vai trò như một cộng sự trực chiến ngay trên máy tính của bạn, hỗ trợ xử lý gọn những tác vụ tốn nhiều thời gian nhất trong ngày.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Khai thác sâu tài liệu nội bộ:</strong> Làm việc trực tiếp trên hồ sơ sản phẩm, giáo trình, báo cáo PDF hay Word để tóm tắt, phân tích và chuyển hóa nhanh thành nội dung bán hàng chuẩn xác.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Tối ưu chuỗi đầu việc lặp lại:</strong> Hỗ trợ xây dựng kịch bản, tra cứu thông tin theo ngữ cảnh riêng và giải quyết các tác vụ nối tiếp nhau mượt mà ngay trong không gian làm việc AI Type.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Giữ mạch sản xuất không đứt quãng:</strong> Tự động đồng hành khi bạn muốn tối ưu ngân sách ở Tầng 1, giúp cá nhân và đội nhóm giữ nhịp xuất bản đều đặn kể cả mùa cao điểm.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">4. Tầng 3: Google Gemini — Khởi đầu nhẹ nhàng, dự phòng bền bỉ</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Google Gemini</strong> là tầng AI quen thuộc và dễ tiếp cận nhất để bất kỳ ai cũng có thể bắt tay vào sáng tạo nội dung trên AI Type chỉ sau vài phút cài đặt.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Trải nghiệm ngay từ gói Miễn phí:</strong> Không cần nhập khóa bản quyền phần mềm, bạn vẫn có thể gắn khóa Google AI cá nhân để viết bài, lên dàn ý và trau chuốt câu chữ hằng ngày.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Giữ nhịp làm việc ổn định suốt cả ngày:</strong> Khi nâng cấp gói <strong>Tiêu chuẩn</strong>, AI Type cho phép thêm nhiều khóa Gemini hoạt động luân phiên tự động để bạn làm việc liên tục mà không phải dừng tay chờ đợi.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Lớp dự phòng đáng tin cậy:</strong> Luôn sẵn sàng ở tầng nền để mọi thao tác biên tập của bạn lúc nào cũng có phương án hỗ trợ kịp thời.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">5. Nên chọn cách kết hợp nào cho công việc của bạn?</h2>
<!-- /wp:heading -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Nhóm người dùng</th><th>Giải pháp khuyên dùng</th><th>Lợi ích đạt được</th></tr></thead><tbody><tr><td><strong>Người mới, Blogger cá nhân</strong></td><td>Gói <strong>Miễn phí</strong> + Google Gemini cá nhân</td><td>Làm quen trọn bộ quy trình viết bài, quản lý kho nội dung và lưu dữ liệu trên máy hoàn toàn không tốn phí bản quyền.</td></tr><tr><td><strong>SEOer, Creator, Chủ shop</strong></td><td>Gói <strong>Tiêu chuẩn</strong> (225.000đ/tháng) + <strong>Mì Tôm AI</strong> và đa khóa Gemini</td><td>Chủ động sản xuất bài viết số lượng lớn, chỉnh sửa ảnh sản phẩm, dựng video AI đa phong cách và tối ưu chi phí hằng tháng.</td></tr><tr><td><strong>Đội nhóm &amp; Doanh nghiệp</strong></td><td>Gói <strong>Mở rộng</strong> + đủ <strong>3 tầng AI</strong></td><td>Kết hợp sản xuất nội dung đa kênh, trợ lý xử lý tài liệu nội bộ, Chatbot bán hàng và tự động hóa đồng bộ.</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">6. Bắt đầu trải nghiệm AI Type ngay hôm nay</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Bạn có thể <a href="https://ai.type.vn/download"><strong>tải xuống phần mềm AI Type mới nhất</strong></a> về máy tính để trải nghiệm gói Miễn phí ngay hôm nay, sau đó xem thêm <a href="https://ai.type.vn/huong-dan-cach-nhan-key-va-kich-hoat-phan-mem-ai-type.html"><strong>bảng giá gói Tiêu chuẩn và cách kích hoạt</strong></a> hoặc tham khảo <a href="https://ai.type.vn/he-thong-phan-quyen-nhom-tinh-nang-tren-ai-type.html"><strong>quyền lợi chi tiết của 3 gói Miễn phí, Tiêu chuẩn và Mở rộng</strong></a>.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p>Cần tư vấn chọn gói vừa vặn nhất với nhu cầu? Nhắn trực tiếp Telegram <strong>@AITypeSupport_bot</strong> hoặc gửi email về <strong>typevn@gmail.com</strong> (08:00 - 22:00, Thứ 2 - Thứ 5).</p>
<!-- /wp:paragraph -->"""
}

# ==============================================================================
# POST 3797: CHẾ ĐỘ LƯU CỤC BỘ VÀ ĐỒNG BỘ (Bỏ SQLite/.sqlite/.md/.json/server/ul/li)
# ==============================================================================
POSTS[3797] = {
    "title": "Chế độ Lưu cục bộ và Đồng bộ trực tuyến trong AI Type: Khác nhau gì và cách sao lưu dữ liệu an toàn",
    "content": """<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Áp dụng từ phiên bản:</strong> AI Type v1.3.29 (Windows, macOS, Ubuntu)<br><strong>Vị trí thiết lập trong ứng dụng:</strong> <strong>Cài đặt -&gt; Tài khoản -&gt; Tab Cá nhân</strong> (công tắc <strong>Lưu cục bộ</strong>) &amp; <strong>Tab Sao lưu</strong></p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">1. Lợi ích của chế độ lưu trữ ngay trên máy tính cá nhân</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Khác với những công cụ trực tuyến bắt buộc đẩy toàn bộ tài liệu lên đám mây, phần mềm <strong>AI Type</strong> ưu tiên <strong>lưu giữ bản thảo và dự án trực tiếp ngay trên máy tính cá nhân của bạn</strong>. Cách làm này mang lại tốc độ mở bài tức thì, làm việc ổn định ngay cả khi mạng chập chờn và giúp bạn giữ trọn quyền riêng tư cho kho nội dung thương hiệu.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p>Nắm rõ sự khác biệt giữa <strong>Lưu cục bộ</strong> và <strong>Đồng bộ trực tuyến</strong> sẽ giúp bạn yên tâm làm việc, sao lưu định kỳ gọn gàng và chuyển đổi sang máy tính mới thật nhẹ nhàng.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">2. So sánh chế độ Lưu cục bộ (mặc định) và Đồng bộ trực tuyến</h2>
<!-- /wp:heading -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Tiêu chí</th><th>Chế độ Lưu cục bộ (BẬT — Mặc định)</th><th>Chế độ Đồng bộ trực tuyến (TẮT Lưu cục bộ)</th></tr></thead><tbody><tr><td><strong>Nơi lưu kho nội dung</strong> (bài viết, kịch bản, tập bài viết, danh sách tên miền, lịch sử chat AI...)</td><td>Lưu hoàn toàn riêng tư ngay trên ổ cứng máy tính theo từng tài khoản đăng nhập.</td><td>Bản ghi bài viết và dự án được đồng bộ trực tuyến gắn liền với tài khoản của bạn.</td></tr><tr><td><strong>Nơi lưu hình ảnh, âm thanh và video xuất ra</strong></td><td>Lưu trực tiếp trên máy tính cá nhân.</td><td>Tệp hình ảnh, giọng đọc và video xuất ra vẫn lưu gọn ngay trên thiết bị của bạn.</td></tr><tr><td><strong>Thiết lập tài khoản</strong> (ngôn ngữ, tùy chọn giao diện, cài đặt kết nối)</td><td>Luôn tự động đồng bộ theo tài khoản khi bạn đăng nhập lại.</td><td>Luôn tự động đồng bộ theo tài khoản.</td></tr><tr><td><strong>Tốc độ &amp; Quyền riêng tư</strong></td><td>Mở tức thì, riêng tư tối đa vì bài viết nằm trọn trong máy cá nhân.</td><td>Tiện lợi khi bạn cần xem lại danh sách bài viết trên nhiều máy tính khác nhau.</td></tr><tr><td><strong>Lưu ý khi chuyển chế độ</strong></td><td colspan="2">Bật hoặc tắt công tắc <strong>Lưu cục bộ</strong> không tự động di chuyển bài cũ qua lại giữa hai nơi; bài viết tạo ở chế độ nào sẽ hiển thị ở chế độ đó.</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">3. Cách kiểm tra chế độ lưu trữ và sao lưu về máy chỉ bằng 1 chạm</h2>
<!-- /wp:heading -->

<!-- wp:heading {"level":3} -->
<h3 class="wp-block-heading">3.1. Bật hoặc kiểm tra chế độ Lưu cục bộ</h3>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Bước 1:</strong> Mở ứng dụng AI Type, vào mục <strong>Cài đặt -&gt; Tài khoản -&gt; Tab Cá nhân</strong>.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2:</strong> Bật sẵn công tắc <strong>Tự động lưu bài viết</strong> để bảo vệ từng đoạn văn đang gõ nếu lỡ cúp điện hoặc đóng nhầm cửa sổ. Giữ <strong>BẬT</strong> công tắc <strong>Lưu cục bộ</strong> nếu bạn muốn toàn bộ bài viết nằm an toàn trên máy tính cá nhân; chỉ tắt khi bạn chủ động muốn làm việc theo chế độ đồng bộ trực tuyến.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3:</strong> Bấm <strong>Lưu cấu hình</strong> ở góc dưới bên phải để ghi nhận thay đổi.</p>
<!-- /wp:paragraph -->

<!-- wp:heading {"level":3} -->
<h3 class="wp-block-heading">3.2. Tải toàn bộ bài viết trực tuyến về máy tính (Tab Sao lưu)</h3>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Nếu trước đây bạn từng lưu bài viết trực tuyến và nay muốn gom tất cả về máy tính để chuyển sang dùng chế độ <strong>Lưu cục bộ</strong>, bạn chỉ cần vào <strong>Cài đặt -&gt; Tài khoản -&gt; Tab Sao lưu</strong>, bấm nút <strong>Sao lưu về máy</strong> và chờ vài giây để ứng dụng gom gọn toàn bộ kho bài về máy tính rồi tự tải lại giao diện.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">4. Thói quen sao lưu an toàn trước khi đổi máy hoặc cài lại hệ điều hành</h2>
<!-- /wp:heading -->

<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Nhắc nhỏ hữu ích:</strong> Vì dữ liệu ở chế độ Lưu cục bộ nằm trọn trong quyền kiểm soát của bạn trên máy tính cá nhân, hãy giữ thói quen sao lưu định kỳ để luôn an tâm trước mọi sự cố ổ cứng, xóa nhầm hay khi nâng cấp sang máy tính mới.</p></blockquote>
<!-- /wp:quote -->

<!-- wp:paragraph -->
<p><strong>Bước 1 — Đóng ứng dụng gọn gàng:</strong> Trước khi sao chép kho dữ liệu, hãy tắt hẳn AI Type để bảo đảm mọi bản thảo mới nhất đã được ghi hoàn chỉnh.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2 — Sao chép thư mục dữ liệu cá nhân:</strong> Mở thư mục <strong>Documents -&gt; ai.type</strong> trên máy tính và chép dự phòng định kỳ (mỗi tuần một lần hoặc trước khi cài lại máy) sang ổ cứng ngoài, USB hoặc kho Google Drive / OneDrive cá nhân của bạn.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3 — Chuyển sang máy mới nhanh chóng:</strong> Trên máy tính mới, bạn cài AI Type, đăng nhập đúng tài khoản <strong>type.vn</strong>, bấm <strong>Khôi phục tài khoản</strong> để lấy lại bản quyền, tắt ứng dụng rồi dán lại thư mục dữ liệu đã sao lưu vào đúng thư mục <strong>Documents -&gt; ai.type</strong> là toàn bộ bài viết và dự án trở lại nguyên vẹn.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">5. Giải đáp nhanh các tình huống thường gặp</h2>
<!-- /wp:heading -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Tình huống</th><th>Nguyên nhân</th><th>Cách xử lý nhanh</th></tr></thead><tbody><tr><td>Vừa gạt bật/tắt <strong>Lưu cục bộ</strong> thì không thấy bài viết cũ</td><td>Hai chế độ hiển thị hai kho dữ liệu riêng biệt (trên máy và trực tuyến)</td><td>Gạt công tắc về lại trạng thái trước đó để xem lại bài cũ. Nếu muốn gom bài trực tuyến về máy, dùng nút <strong>Sao lưu về máy</strong> trong <strong>Tab Sao lưu</strong>.</td></tr><tr><td>Cài AI Type lên máy mới không thấy các bài đã viết ở máy cũ</td><td>Máy cũ đang dùng chế độ <strong>Lưu cục bộ</strong> nên bài viết nằm trong máy cũ</td><td>Sao chép thư mục <strong>Documents -&gt; ai.type</strong> từ máy cũ sang đúng vị trí đó trên máy mới (khi đã đóng ứng dụng).</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">6. Khám phá tiếp bộ hướng dẫn nền tảng</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Mời bạn xem lại <a href="https://ai.type.vn/hieu-dung-3-tang-ai-trong-ai-type-mi-tom-ai-ai-agent-gemini.html">Hệ thống 3 tầng AI trong AI Type: Làm việc mượt mà, không lo gián đoạn</a> hoặc chuyển tiếp sang <a href="https://ai.type.vn/he-thong-phan-quyen-nhom-tinh-nang-tren-ai-type.html">Hệ thống phân quyền nhóm tính năng trên AI Type</a> để nắm trọn quyền lợi từng gói.</p>
<!-- /wp:paragraph -->"""
}

# ==============================================================================
# POST 3798: HỆ THỐNG PHÂN QUYỀN 3 GÓI (Bỏ sạch route /tools, /links, slug nhóm-*, SQLite, RAG, PlayCanvas, MoCap, CLI, Colab GPU T4, ul/li)
# ==============================================================================
POSTS[3798] = {
    "title": "Hệ thống phân quyền nhóm tính năng trên AI Type: Giải thích chi tiết từng gói sử dụng",
    "content": """<!-- wp:quote -->
<blockquote class="wp-block-quote"><p><strong>Áp dụng từ phiên bản:</strong> AI Type v1.3.29 | <strong>Quản lý đồng bộ:</strong> Tài khoản cộng đồng <a href="https://type.vn" target="_blank" rel="noopener noreferrer">type.vn</a><br><strong>Vị trí xem công cụ:</strong> Màn hình <strong>Bộ công cụ</strong> &amp; thanh menu bên trái ứng dụng</p></blockquote>
<!-- /wp:quote -->

<!-- wp:heading -->
<h2 class="wp-block-heading">1. Vì sao AI Type chia rõ 3 gói Miễn phí, Tiêu chuẩn và Mở rộng?</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>AI Type v1.3.29</strong> quy tụ hơn 20 công cụ sáng tạo và vận hành từ viết bài SEO, tạo và sửa ảnh AI, Chat AI, giọng đọc, dựng video đến Chatbot bán hàng, săn xu hướng, kiểm tra SEO, Affiliate Shopee (với 7 phong cách hoạt hình, ảnh nền 4K đa góc, Lookbook không thoại) và dựng phim 3D.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p>Thay vì ép người dùng phải trả chi phí cao cho những chức năng chưa cần tới, AI Type tổ chức hệ thống theo <strong>3 cấp độ minh bạch</strong> để giao diện luôn gọn gàng và tối ưu ngân sách đúng với nhu cầu thực tế của từng cá nhân hay doanh nghiệp.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Gói Miễn phí &amp; Gói Tiêu chuẩn:</strong> Ngay khi tải phần mềm và đăng nhập, bạn được dùng ngay gói <strong>Miễn phí</strong> mà không cần nhập khóa bản quyền. Khi muốn mở khóa bộ công cụ sản xuất âm thanh, video và khai thác đa nền tảng, bạn nâng cấp lên gói <strong>Tiêu chuẩn (225.000đ/tháng)</strong> ngay trong mục <strong>Cài đặt -&gt; Gia hạn</strong>.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Gói Mở rộng theo nghiệp vụ:</strong> Trên nền gói Tiêu chuẩn còn hạn, bạn có thể chọn kích hoạt riêng từng nhóm công cụ chuyên sâu như Chatbot, Affiliate Shopee, Tự động hóa hay Kiểm tra SEO. Ngay khi bạn nâng cấp hoặc gia hạn, ứng dụng tự động cập nhật danh sách công cụ mới tức thì.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">2. Bộ công cụ Miễn phí (không cần nhập khóa bản quyền)</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Mọi tài khoản đăng nhập bằng <strong>type.vn</strong> hoặc <strong>Google</strong> đều sử dụng miễn phí ngay bộ công cụ lõi cực kỳ đầy đủ cho công việc viết lách và quản trị website hằng ngày:</p>
<!-- /wp:paragraph -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Công cụ trong gói Miễn phí</th><th>Lợi ích và chức năng chính</th></tr></thead><tbody><tr><td><strong>Tổng quan làm việc</strong></td><td>Theo dõi trực quan tiến độ viết bài, sản lượng xuất bản và hoạt động chung trên một màn hình.</td></tr><tr><td><strong>Viết bài SEO &amp; Biên tập</strong></td><td>Lên dàn ý, viết bài chuẩn SEO, chỉnh sửa hình ảnh minh họa, tìm ảnh tham khảo và đăng thẳng lên WordPress hoặc xuất tệp PDF.</td></tr><tr><td><strong>Tạo &amp; Sửa ảnh AI</strong></td><td>Tạo ảnh từ mô tả tiếng Việt, chỉnh sửa ảnh giữ đúng bố cục gốc và lưu gọn trong thư viện ảnh cá nhân.</td></tr><tr><td><strong>Chat AI trên thanh tiêu đề</strong></td><td>Mở hộp trò chuyện AI hỏi đáp, lên ý tưởng và biên tập câu chữ tức thì ngay trên thanh tiêu đề.</td></tr><tr><td><strong>Đồng bộ bài viết WordPress</strong></td><td>Kéo bài viết có sẵn trên website về máy tính để làm mới nội dung và mở rộng chuỗi bài liên quan.</td></tr><tr><td><strong>Thư mục, Kho lưu trữ &amp; Tập bài viết</strong></td><td>Sắp xếp dự án gọn gàng theo thư mục, ghim bài trọng điểm và quản lý tuyển tập nội dung khoa học.</td></tr><tr><td><strong>Từ điển tiếng Việt &amp; Quản lý Tên miền</strong></td><td>Tra cứu từ đồng nghĩa giúp câu chữ mượt mà; kết nối sẵn nhiều website WordPress để đăng bài một chạm.</td></tr><tr><td><strong>Báo cáo Google (Search Console &amp; GA4)</strong></td><td>Xem trực tiếp lượt hiển thị, lượt nhấp và từ khóa đang lên hạng ngay trong phần mềm.</td></tr><tr><td><strong>Kết nối AI cơ bản &amp; Lưu trên máy</strong></td><td>Hỗ trợ gắn khóa Google AI cá nhân hoặc bật Mì Tôm AI, lưu trữ riêng tư trên máy và tự động cập nhật phiên bản mới.</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">3. Bộ công cụ gói Tiêu chuẩn (225.000đ/tháng)</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Khi kích hoạt gói <strong>Tiêu chuẩn</strong>, ngoài toàn bộ quyền lợi gói Miễn phí, tài khoản của bạn được mở khóa trọn bộ sản xuất đa phương tiện và tăng tốc hiệu suất sau:</p>
<!-- /wp:paragraph -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Công cụ gói Tiêu chuẩn</th><th>Lợi ích và chức năng chính</th></tr></thead><tbody><tr><td><strong>Giọng đọc AI &amp; Podcast</strong></td><td>Chuyển kịch bản thành giọng đọc tiếng Việt tự nhiên, điều chỉnh nhịp đọc linh hoạt theo từng phân đoạn.</td></tr><tr><td><strong>Dựng Video AI trọn quy trình</strong></td><td>Lên kịch bản phân cảnh, sắp xếp cảnh quay trực quan, ghép giọng đọc, nhạc nền, phụ đề và xuất video chuẩn HD.</td></tr><tr><td><strong>Tải &amp; Chuyển thể Video đa nền tảng</strong></td><td>Tải video hàng loạt từ YouTube, TikTok, Facebook về lưu gọn trên máy, chuyển thể thành bài viết SEO hoặc dựng lại video mới sắc nét.</td></tr><tr><td><strong>Hỗ trợ tăng trưởng Traffic</strong></td><td>Quản lý hồ sơ làm việc tách biệt và triển khai kịch bản cải thiện tín hiệu truy cập tự nhiên cho website.</td></tr><tr><td><strong>Chạy AI liên tục &amp; Trợ lý công việc</strong></td><td>Kết nối luân phiên nhiều khóa Google AI giúp làm việc xuyên suốt cả ngày, đồng thời mở nút Trợ lý công việc nhanh ngay trên thanh công cụ.</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">4. Bảng tra cứu 7 nhóm công cụ chuyên sâu (Gói Mở rộng)</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Dành cho chủ shop, người làm tiếp thị liên kết, đội nhóm marketing và doanh nghiệp cần tự động hóa sâu hơn, AI Type tách riêng <strong>7 nhóm mở rộng</strong> để bạn chỉ kích hoạt đúng bộ công cụ mang lại doanh thu cho mình:</p>
<!-- /wp:paragraph -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>STT</th><th>Nhóm tính năng Mở rộng</th><th>Quyền lợi và ứng dụng thực tế</th></tr></thead><tbody><tr><td>1</td><td><strong>Chatbot AI bán hàng</strong></td><td>Huấn luyện trợ lý Chatbot riêng từ tài liệu PDF, Word và nội dung website; dễ dàng gắn lên website WordPress để tư vấn khách hàng 24/7.</td></tr><tr><td>2</td><td><strong>Săn xu hướng &amp; Tổng hợp dữ liệu</strong></td><td>Cập nhật chủ đề nóng trên Facebook và mạng xã hội, chọn lọc ảnh/video đăng bài hoặc tạo ảnh đa tỉ lệ (gồm tỉ lệ 4:3); tự động gom lọc dữ liệu thị trường về kho riêng.</td></tr><tr><td>3</td><td><strong>Lịch viết bài &amp; Tự động hóa MXH</strong></td><td>Lên lịch viết và đăng bài định kỳ cho hệ thống website, kết hợp kịch bản chăm sóc tương tác mạng xã hội đều đặn.</td></tr><tr><td>4</td><td><strong>Affiliate Shopee &amp; Livestream AI</strong></td><td>Đồng bộ danh sách sản phẩm Shopee hoa hồng cao, dựng video 7 phong cách (bắt chước sát ảnh mẫu), ảnh nền 4K theo nhiều góc sản phẩm, Lookbook thời trang không thoại và Livestream AI.</td></tr><tr><td>5</td><td><strong>Bộ tiện ích mở rộng đa kênh</strong></td><td>Kích hoạt linh hoạt các tiện ích chuyên sâu ngay trên ứng dụng: chăm sóc tin nhắn Zalo, trợ lý tự động hóa công việc, tăng tốc xử lý ảnh/video tích hợp sẵn và hỗ trợ vận hành nhiều kênh TikTok.</td></tr><tr><td>6</td><td><strong>Phòng dựng phim 3D</strong></td><td>Không gian tạo hình nhân vật đồng nhất, mô phỏng chuyển động từ video thực tế và dựng cảnh phim 3D sáng tạo.</td></tr><tr><td>7</td><td><strong>Kiểm tra SEO &amp; Phân tích liên kết</strong></td><td>Rà soát hàng loạt tiêu đề, mô tả, mật độ từ khóa, cấu trúc bài viết và chất lượng liên kết để tối ưu thứ hạng toàn website.</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">5. Giải đáp nhanh khi nâng cấp hoặc chưa thấy tính năng mới</h2>
<!-- /wp:heading -->

<!-- wp:table -->
<figure class="wp-block-table"><table><thead><tr><th>Tình huống</th><th>Nguyên nhân</th><th>Cách xử lý nhanh</th></tr></thead><tbody><tr><td>Vào mục Cài đặt chưa thấy mục <strong>Tiện ích mở rộng</strong> hoặc <strong>Affiliate</strong></td><td>Tài khoản chưa kích hoạt nhóm Mở rộng tương ứng</td><td>Nhắn trực tiếp Telegram <strong>@AITypeSupport_bot</strong> kèm email tài khoản để được tư vấn kích hoạt đúng nhóm cần dùng.</td></tr><tr><td>Vừa được cấp thêm nhóm Mở rộng nhưng ứng dụng chưa hiện ngay</td><td>Ứng dụng đang giữ phiên mở từ trước lúc cấp quyền</td><td>Khi tự mua hoặc gia hạn trên app, quyền mới sẽ tự đồng bộ ngay. Nếu được hỗ trợ mở thủ công trong lúc đang mở app, bạn chỉ cần đăng xuất rồi đăng nhập lại một lần là thấy đủ.</td></tr><tr><td>Đã mở nhóm tiện ích nhưng chưa thấy thẻ quản lý Zalo hoặc TikTok</td><td>Tiện ích đó chưa được bật công tắc trong phần Cài đặt</td><td>Vào <strong>Cài đặt -&gt; Tiện ích mở rộng</strong>, bật công tắc tiện ích muốn sử dụng rồi quay lại màn hình <strong>Bộ công cụ</strong>.</td></tr></tbody></table></figure>
<!-- /wp:table -->

<!-- wp:heading -->
<h2 class="wp-block-heading">6. Liên hệ tư vấn gói phù hợp và hỗ trợ nhanh</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Bạn có thể liên hệ trực tiếp qua Telegram <strong>@AITypeSupport_bot</strong> hoặc email <strong>typevn@gmail.com</strong> (hỗ trợ từ 08:00 - 22:00, Thứ 2 đến Thứ 5) để được gợi ý đúng gói tối ưu nhất cho công việc. Xem thêm <a href="https://ai.type.vn/huong-dan-cach-nhan-key-va-kich-hoat-phan-mem-ai-type.html">Hướng dẫn mua gói bản quyền 225.000đ/tháng, thanh toán VietQR và Khôi phục tài khoản</a>.</p>
<!-- /wp:paragraph -->"""
}

# ==============================================================================
# POST 3075: TÍCH HỢP GEMINI VÀO AI TYPE (Sửa link # chết + giữ sạch hướng dẫn + hình ảnh)
# ==============================================================================
POSTS[3075] = {
    "title": "Tích hợp Gemini vào AI Type như thế nào?",
    "content": """<!-- wp:paragraph -->
<p>Chào mừng bạn đến với hành trình sáng tạo nội dung thông minh cùng <strong>AI Type</strong>! Hôm nay, mình sẽ hướng dẫn bạn từng bước cách lấy khóa kết nối <strong>Google AI (Gemini)</strong> miễn phí và gắn vào AI Type chỉ trong vài phút. Dù bạn mới làm quen lần đầu cũng có thể thực hiện dễ dàng ngay từ lần thử đầu tiên.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph {"style":{"typography":{"fontSize":"17px"}},"gradient":"pale-ocean"} -->
<p class="has-pale-ocean-gradient-background has-background" style="font-size:17px">Sau khi kết nối xong, bạn có thể xem tiếp bài <a href="https://ai.type.vn/khai-pha-suc-manh-google-gemini-tich-hop-trong-ai-type.html"><strong>Khai phá sức mạnh Google Gemini tích hợp trong AI Type</strong></a> để tận dụng hết các tính năng hay nhé.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">Bước 1: Truy cập Google AI Studio</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Mở trình duyệt web trên máy tính và truy cập địa chỉ <a href="https://aistudio.google.com/app/api-keys" target="_blank" rel="noopener noreferrer"><strong>Google AI Studio</strong></a>. Đây là trang chính thức của Google giúp bạn khởi tạo khóa kết nối cá nhân hoàn toàn miễn phí.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">Bước 2: Đăng nhập bằng tài khoản Google của bạn</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Đăng nhập bằng tài khoản Gmail bạn thường dùng. Nếu chưa có tài khoản Google, bạn có thể tạo mới rất nhanh ngay tại màn hình đăng nhập.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">Bước 3: Xác nhận điều khoản sử dụng của Google</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Ở lần truy cập đầu tiên, Google sẽ hiển thị bảng điều khoản dịch vụ. Bạn đánh dấu đồng ý và bấm tiếp tục để vào giao diện quản lý chính.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">Bước 4: Tạo khóa kết nối mới</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Nhấn vào nút <strong>Create API key</strong> (hoặc <strong>Get API key</strong>) trên màn hình. Chọn tạo một dự án mới để Google sinh ra một dãy khóa cá nhân dành riêng cho tài khoản của bạn.</p>
<!-- /wp:paragraph -->

<!-- wp:image {"id":3092,"sizeSlug":"full","linkDestination":"none","style":{"shadow":"var:preset|shadow|natural"}} -->
<figure class="wp-block-image size-full"><img src="https://ai.type.vn/wp-content/uploads/2025/10/Google-AI-Studio-1-scaled.png" alt="Điền đầy đủ thông tin và chọn dự án để tạo khóa Google AI" class="wp-image-3092" style="box-shadow:var(--wp--preset--shadow--natural)"/><figcaption class="wp-element-caption">Điền tên và chọn dự án để khởi tạo khóa kết nối trên Google AI Studio.</figcaption></figure>
<!-- /wp:image -->

<!-- wp:heading -->
<h2 class="wp-block-heading">Bước 5: Sao chép và bảo quản khóa cẩn thận</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Khi dãy khóa hiện ra, bạn bấm sao chép và cất giữ cẩn thận. Hãy xem đây như chìa khóa cá nhân của riêng bạn và không chia sẻ công khai cho người khác.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">Bước 6: Gắn khóa vào phần mềm AI Type</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p>Mở phần mềm <strong>AI Type</strong>, vào mục <strong>Cài đặt</strong>, chọn phần <strong>Cấu hình AI</strong> rồi dán dãy khóa vừa sao chép vào mục <strong>Gemini AI Studio</strong> và bấm nút <strong>Lưu cấu hình</strong> màu xanh. Vậy là xong! AI Type của bạn đã sẵn sàng đồng hành viết bài, lên ý tưởng và sáng tạo hình ảnh ngay lập tức.</p>
<!-- /wp:paragraph -->

<!-- wp:image {"id":3100,"sizeSlug":"full","linkDestination":"none","style":{"shadow":"var:preset|shadow|natural"}} -->
<figure class="wp-block-image size-full"><img src="https://ai.type.vn/wp-content/uploads/2025/10/Screenshot-2025-10-05-at-14.51.50-scaled.png" alt="Dán khóa Google AI vào mục Gemini AI Studio trong AI Type" class="wp-image-3100" style="box-shadow:var(--wp--preset--shadow--natural)"/><figcaption class="wp-element-caption">Dán khóa kết nối vừa sao chép vào mục <strong>Gemini AI Studio</strong> rồi lưu cấu hình.</figcaption></figure>
<!-- /wp:image -->

<!-- wp:paragraph -->
<p>Chúc mừng bạn đã thiết lập thành công! Bạn có thể tải thêm bản mới nhất hoặc khám phá trọn bộ tính năng tại <a href="https://ai.type.vn" title="AI Type">trang chủ AI Type</a>. Mình là <strong>Yên AI</strong>, chúc bạn có thật nhiều ý tưởng hay mỗi ngày!</p>
<!-- /wp:paragraph -->"""
}

# ==============================================================================
# POST 3109: KHAI PHÁ SỨC MẠNH GOOGLE GEMINI TRONG AI TYPE (Bỏ ul/li, bỏ Nano Banana, sửa typo Xêm thêm)
# ==============================================================================
POSTS[3109] = {
    "title": "Khai phá sức mạnh Google Gemini tích hợp trong AI Type",
    "content": """<!-- wp:paragraph -->
<p>Bạn đang tìm một người bạn đồng hành giúp viết bài nhanh hơn, hình ảnh bắt mắt hơn và tiết kiệm hàng giờ chuẩn bị nội dung mỗi tuần? Khi kết nối <strong>Google Gemini</strong> vào phần mềm <strong>AI Type</strong>, bạn sẽ mở ra trọn bộ tiện ích sáng tạo mượt mà ngay trên máy tính cá nhân.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p>Nếu bạn chưa kết nối khóa cá nhân, mời xem trước bài hướng dẫn từng bước tại đây: <a href="https://ai.type.vn/tich-hop-gemini-vao-ai-type-nhu-the-nao.html">Tích hợp Gemini vào AI Type như thế nào?</a></p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">Những trải nghiệm nổi bật khi kết nối Google Gemini vào AI Type</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Hỏi đáp và gợi ý ý tưởng siêu nhanh:</strong> Mở ngay hộp Chat AI trên thanh tiêu đề để tra cứu thông tin, tinh chỉnh tiêu đề thu hút hoặc rút gọn đoạn văn dài chỉ trong vài giây.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Soạn thảo bài viết chuẩn SEO mượt mà:</strong> Hỗ trợ xây dựng dàn ý mạch lạc, triển khai nội dung tự nhiên theo đúng từ khóa mục tiêu giúp website của bạn tăng sức hút với độc giả lẫn công cụ tìm kiếm.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Sáng tạo hình ảnh minh họa ấn tượng:</strong> Biến mô tả tiếng Việt thành những bức ảnh sắc nét, đồng điệu với tinh thần bài viết mà không cần tốn nhiều thời gian tìm ảnh rời rạc bên ngoài.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Xây dựng trợ lý Chatbot chăm sóc khách hàng:</strong> Kết hợp với tính năng Simple Chatbot trong AI Type để huấn luyện trợ lý ảo hiểu rõ sản phẩm và giải đáp thắc mắc khách hàng tự động suốt ngày đêm.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Làm việc liền mạch hơn với gói Tiêu chuẩn:</strong> Khi cần cường độ sáng tạo cao mỗi ngày, bạn còn có thể thêm nhiều khóa Google Gemini hoạt động luân phiên tự động để giữ nhịp công việc luôn thông suốt.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p>Trải nghiệm ngay sức mạnh kết hợp giữa AI Type và Google Gemini bằng cách tải bản mới nhất tại <a title="AI Type" href="https://ai.type.vn/download">trang tải xuống AI Type</a>.</p>
<!-- /wp:paragraph -->"""
}

# ==============================================================================
# POST 3129: CÀI ĐẶT SIMPLE CHATBOT PLUGIN CHO WORDPRESS (Bỏ ul/ol/li, giữ link zip + hình ảnh + hướng dẫn sạch)
# ==============================================================================
POSTS[3129] = {
    "title": "Cài đặt Simple Chatbot cho website WordPress của bạn",
    "content": """<!-- wp:paragraph -->
<p>Bạn muốn website WordPress có ngay một trợ lý AI thông minh trực sẵn 24/7 để chào đón, tư vấn sản phẩm và giải đáp thắc mắc dựa trên đúng tài liệu doanh nghiệp? Bài viết này sẽ hướng dẫn bạn từng bước cài đặt và kết nối <strong>Simple Chatbot</strong> của <strong>AI Type</strong> lên website WordPress thật nhanh gọn.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">Phần 1: Tải và cài đặt Simple Chatbot lên WordPress</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Bước 1 — Tải bộ cài tiện ích:</strong> Tải gói cài đặt chính thức tại đây: <a href="https://ai.type.vn/phan-mem/plugins/simple-chatbot.zip" target="_blank" rel="noreferrer noopener"><strong>Tải bộ cài Simple Chatbot</strong></a> và lưu tệp nén về máy tính.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2 — Tải lên trang quản trị WordPress:</strong> Đăng nhập vào trang quản trị WordPress của bạn, vào mục <strong>Plugins (Gói mở rộng) -&gt; Add New (Cài mới)</strong>, sau đó bấm nút <strong>Upload Plugin (Tải gói mở rộng lên)</strong> ở đầu trang.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3 — Cài đặt và kích hoạt:</strong> Chọn tệp nén vừa tải ở Bước 1, bấm <strong>Install Now (Cài đặt ngay)</strong> rồi nhấn <strong>Activate Plugin (Kích hoạt)</strong> khi quá trình cài hoàn tất.</p>
<!-- /wp:paragraph -->

<!-- wp:heading -->
<h2 class="wp-block-heading">Phần 2: Kết nối Simple Chatbot với tài khoản AI Type</h2>
<!-- /wp:heading -->

<!-- wp:image {"id":3431,"sizeSlug":"full","linkDestination":"none","style":{"shadow":"var:preset|shadow|natural"}} -->
<figure class="wp-block-image size-full"><img src="https://ai.type.vn/wp-content/uploads/2025/10/Opera-Snapshot_2026-02-26_090621_ai.type_.vn_.png" alt="Màn hình cấu hình Simple Chatbot trên WordPress" class="wp-image-3431" style="box-shadow:var(--wp--preset--shadow--natural)"/><figcaption class="wp-element-caption">Màn hình thiết lập kết nối Simple Chatbot ngay trong trang quản trị WordPress.</figcaption></figure>
<!-- /wp:image -->

<!-- wp:paragraph -->
<p><strong>Bước 4 — Điền thông tin kết nối:</strong> Mở mục <strong>Simple Chatbot</strong> ở thanh menu quản trị WordPress. Tại đây, bạn nhập lần lượt các thông tin kết nối gồm khóa Google Gemini cá nhân, mã kết nối lấy từ ứng dụng <a href="https://ai.type.vn">AI Type</a>, tên đăng nhập tài khoản <strong>type.vn</strong> và đường dẫn kết nối được cấp riêng cho tài khoản của bạn.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 5 — Lưu thay đổi:</strong> Kiểm tra lại thông tin đã điền rồi bấm nút <strong>Save Changes (Lưu thay đổi)</strong> để hoàn tất liên kết.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 6 — Cá nhân hóa lời chào (tùy chọn):</strong> Bạn có thể điều chỉnh lời chào mở đầu, tên trợ lý và phong cách giao tiếp ngay trong bảng cấu hình để Chatbot thật gần gũi với khách ghé thăm website.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p>Để nạp tài liệu PDF, Word và nội dung website cho Chatbot trả lời thông minh hơn, mời bạn xem tiếp bài <a href="https://ai.type.vn/cach-ket-noi-tai-khoan-ai-type-voi-simple-chatbot.html">Cách kết nối tài khoản AI Type với Simple Chatbot</a>. Chúc website của bạn phục vụ khách hàng thật chuyên nghiệp và gia tăng tỷ lệ chuyển đổi mỗi ngày!</p>
<!-- /wp:paragraph -->"""
}

# ==============================================================================
# POST 3327: CÁCH KẾT NỐI TÀI KHOẢN AI TYPE VỚI SIMPLE CHATBOT (Giữ hình ảnh, bỏ sitemap tech jargon)
# ==============================================================================
POSTS[3327] = {
    "title": "Cách kết nối tài khoản AI Type với Simple Chatbot",
    "content": """<!-- wp:paragraph -->
<p>Sau khi đăng nhập tài khoản <strong>AI Type</strong>, bạn có thể biến phần mềm thành một trung tâm huấn luyện trợ lý ảo <strong>Simple Chatbot</strong> hiểu tường tận sản phẩm, dịch vụ và tài liệu riêng của doanh nghiệp. Dưới đây là hướng dẫn thao tác nhanh để bắt đầu ngay.</p>
<!-- /wp:paragraph -->

<!-- wp:image {"id":3290,"sizeSlug":"full","linkDestination":"none"} -->
<figure class="wp-block-image size-full"><img src="https://ai.type.vn/wp-content/uploads/2026/02/screenshot_1770867057165-scaled.png" alt="Màn hình Chatbot trong phần mềm AI Type" class="wp-image-3290"/><figcaption class="wp-element-caption">Giao diện quản lý và trò chuyện cùng Simple Chatbot ngay trong AI Type.</figcaption></figure>
<!-- /wp:image -->

<!-- wp:heading -->
<h2 class="wp-block-heading">Hướng dẫn huấn luyện và sử dụng Simple Chatbot trong AI Type</h2>
<!-- /wp:heading -->

<!-- wp:paragraph -->
<p><strong>Bước 1 — Mở mục Chatbot:</strong> Từ giao diện Bộ công cụ chính của AI Type, nhấn chọn mục <strong>Chatbot</strong> để vào màn hình làm việc.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 2 — Nạp tài liệu nội bộ (PDF, Word):</strong> Bấm nút màu xanh <strong>Tải PDF, DOCx</strong> rồi chọn các tệp bảng giá, hướng dẫn sử dụng hoặc hồ sơ sản phẩm bạn muốn trợ lý ghi nhớ.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 3 — Quản lý và cập nhật kho tri thức:</strong> Sau khi tải lên xong, vào mục <strong>Quản lý Tài liệu</strong> để xem toàn bộ danh sách tệp đang có. Bạn có thể cập nhật thêm kiến thức mới hoặc xóa bỏ những tài liệu cũ không còn áp dụng chỉ bằng một cú bấm.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p><strong>Bước 4 — Chọn phạm vi trả lời phù hợp:</strong> Trong phần thiết lập Chatbot, bạn có 3 chế độ trả lời linh hoạt gồm: chỉ dựa trên <strong>Tài liệu đã tải lên</strong>, chỉ dựa trên <strong>Nội dung Website</strong>, hoặc kết hợp <strong>Tất cả</strong>. <em>Mẹo nhỏ:</em> Chọn đúng phạm vi cần thiết sẽ giúp Chatbot phản hồi vừa nhanh vừa sát trọng tâm hơn.</p>
<!-- /wp:paragraph -->

<!-- wp:image {"id":3420,"sizeSlug":"large","linkDestination":"none"} -->
<figure class="wp-block-image size-large"><img src="https://ai.type.vn/wp-content/uploads/2026/02/Screenshot-2026-02-25-at-20.15.46-1280x800.png" alt="Cấu hình tài khoản AI Type với Simple Chatbot" class="wp-image-3420"/><figcaption class="wp-element-caption">Thiết lập nguồn tri thức cho Simple Chatbot trên AI Type.</figcaption></figure>
<!-- /wp:image -->

<!-- wp:paragraph -->
<p><strong>Mở rộng — Cho Chatbot học thêm nội dung từ website của bạn:</strong> Bấm vào mục <strong>Bot học Website</strong>, chọn tên miền đã kết nối trong danh sách, rà soát lại các trang muốn đưa vào kho kiến thức rồi bấm <strong>Tiếp tục</strong>. Sau đó, bạn có thể xem thêm <a href="https://ai.type.vn/cai-dat-simple-chatbot-plugin-cho-wordpress-cua-ban.html">hướng dẫn gắn Simple Chatbot lên WordPress</a> để đưa trợ lý này phục vụ khách hàng 24/7.</p>
<!-- /wp:paragraph -->

<!-- wp:paragraph -->
<p>Chúc bạn xây dựng được một trợ lý bán hàng thật thông minh và đắc lực cùng AI Type!</p>
<!-- /wp:paragraph -->"""
}

for pid, info in POSTS.items():
    with open(os.path.join(OUT, f"{pid}.html"), "w", encoding="utf-8") as f:
        f.write(info["content"].strip() + "\n")
    with open(os.path.join(OUT, f"{pid}.title"), "w", encoding="utf-8") as f:
        f.write(info["title"].strip())

print(f"Generated {len(POSTS)} guide posts successfully.")

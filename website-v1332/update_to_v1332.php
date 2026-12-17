<?php
/**
 * Update ai.type.vn Download page (ID 1682), Homepage (ID 57),
 * Feature pages, and Guide posts to AI Type v1.3.32 (13/12/2026).
 *
 * Rules enforced:
 * - Zero <ul>/<ol>/<li> tags
 * - Zero internal technology / implementation disclosures (pure commercial Guide + PR)
 * - Exact verified Google Drive download IDs & sizes for v1.3.32
 * - Rebuild ai-type Markdown cache for every updated post
 */
if (!defined('ABSPATH')) {
    fwrite(STDERR, "Run via WP-CLI eval-file.\n");
    exit(1);
}

$backup_dir = '/opt/ai_agent/v1332';
if (!is_dir($backup_dir)) {
    mkdir($backup_dir, 0755, true);
}

// 1. Collect all published pages & posts and save full pre-update backup
$all_posts = get_posts([
    'post_type'      => ['page', 'post'],
    'post_status'    => 'publish',
    'posts_per_page' => -1,
    'orderby'        => 'ID',
    'order'          => 'ASC',
]);

$backup = [];
foreach ($all_posts as $p) {
    $backup[$p->ID] = [
        'ID'         => $p->ID,
        'post_type'  => $p->post_type,
        'post_name'  => $p->post_name,
        'post_title' => $p->post_title,
        'post_excerpt' => $p->post_excerpt,
        'post_content' => $p->post_content,
        'rank_math_title'       => (string) get_post_meta($p->ID, 'rank_math_title', true),
        'rank_math_description' => (string) get_post_meta($p->ID, 'rank_math_description', true),
    ];
}
file_put_contents($backup_dir . '/full_backup_before_v1332.json', json_encode($backup, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
echo "BACKUP_SAVED=" . count($backup) . "\n";

// 2. Build updated Download Page (ID 1682)
$download_content = <<<'HTML'
<!-- wp:flatsome/uxbuilder -->
[section label="Download AI Type" bg_color="rgb(250, 247, 242)" padding="52px"]

[row style="normal" v_align="middle" h_align="center" class="aitype-safe-row"]

[col span="12" span__sm="12" align="center"]

[ux_text font_size="0.88" text_align="center" class="aitype-eyebrow-box aitype-eyebrow-center"]

<p>Ấn bản mới nhất <strong>v1.3.32</strong> · Cập nhật 13/12/2026 · Bộ cài chính thức trực tiếp từ Google Drive</p>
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

<p>Bộ cài Windows v1.3.32 · 426 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản Windows (.exe)" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-win" link="https://drive.usercontent.google.com/download?id=1NpRs78_VxLHCX8bzI0agEGsE0nmDs_b-&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Bản cài qua Microsoft Store (537 MB)" color="primary" style="link" size="small" class="aitype-dl-win-store" link="https://drive.usercontent.google.com/download?id=1URtsAGxPY3EMX_RcYEQ9zNQgkb2iZWxe&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2905" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>macOS</strong></h3>
<p>Máy Mac chip Apple Silicon (M1–M4)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-mac"]

<p>Bộ cài macOS v1.3.32 · 462 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản macOS" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-mac" link="https://drive.usercontent.google.com/download?id=1tHQ3BM2d-z25FiOcOI6Uwqc7DQyvBg2q&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói nén (.zip · 461 MB)" color="primary" style="link" size="small" class="aitype-dl-mac-zip" link="https://drive.usercontent.google.com/download?id=1bRNEosrOFrNhC3Vq_2rRSuTPwcnKiQAL&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2904" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>Linux (Ubuntu)</strong></h3>
<p>Ubuntu 20.04 trở lên (64-bit)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-linux"]

<p>Bộ cài Ubuntu v1.3.32 · 558 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản chạy trực tiếp" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-linux" link="https://drive.usercontent.google.com/download?id=1UqAnmU60LR4mur_dsWTp1EqEKBaRVKQ8&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói cài Ubuntu (.deb · 481 MB)" color="primary" style="link" size="small" class="aitype-dl-linux-deb" link="https://drive.usercontent.google.com/download?id=19lBn9EMqngdXVsZSekZW_AhywgU9Aysm&export=download&confirm=t" target="_blank"]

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

<h3>Có gì mới trên AI Type v1.3.32?</h3>
<p><strong>Affiliate Shopee &amp; Lazada + Đẩy gian hàng theo từng tên miền:</strong> Mở rộng đồng bộ sản phẩm tiếp thị liên kết sang cả <strong>Lazada</strong> song song với Shopee, hỗ trợ dán liên kết lấy thông tin sản phẩm tức thì và đẩy trọn kho sản phẩm lên đúng từng website bán hàng riêng chỉ bằng một thao tác.</p>
<p><strong>Tổng kết 1 năm &amp; Đo sức khỏe Website toàn diện:</strong> Theo dõi trực quan tiến độ hoàn thành công việc từ tháng 1 đến tháng 12, phân loại mục đích từng tên miền và đo nhanh sức khỏe tổng thể kết hợp <strong>Google Search Console</strong>, <strong>Google Analytics 4</strong> và <strong>Google PageSpeed</strong> cho cả máy tính lẫn di động.</p>
<p><strong>Tìm kiếm nhanh giữa màn hình &amp; Bộ lọc xu hướng tinh gọn:</strong> Tra cứu tức thì tên miền, bài viết, xu hướng và công cụ ngay giữa không gian làm việc; bổ sung bộ lọc linh hoạt giúp chọn chủ đề nóng nhanh và chính xác hơn.</p>
<p><strong>Lưu cài đặt bảo mật trên máy, sao lưu gọn nhẹ &amp; Giọng đọc AI ổn định hơn:</strong> Bảo vệ an toàn cấu hình cá nhân ngay trên máy tính kèm sao lưu đồng bộ thuận tiện khi chuyển thiết bị, đồng thời tối ưu độ mượt cho Giọng đọc AI và các tác vụ sáng tạo liên tục.</p>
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

<!-- /wp:flatsome/uxbuilder -->
HTML;

// 3. Targeted rich updates for Homepage, Feature Pages, and Guide Posts
$rich_replacements = [
    57 => [
        [
            'Đồng bộ bài viết WordPress hai chiều, quản lý nhiều tên miền, tra từ điển tiếng Việt và xem báo cáo hiệu suất Google.',
            'Đồng bộ bài viết WordPress hai chiều, theo dõi tiến độ 12 tháng, đo sức khỏe Website (Search Console, GA4, PageSpeed) và tìm kiếm nhanh mọi công cụ.',
        ],
        [
            'Lên lịch đăng bài tự động, làm tiếp thị liên kết Shopee, dựng video hoạt hình, ảnh nền 4K, Lookbook và bộ tiện ích vận hành đa kênh.',
            'Lên lịch đăng bài tự động, làm tiếp thị liên kết Shopee &amp; Lazada, đẩy gian hàng lên từng website riêng, dựng video hoạt hình, ảnh nền 4K, Lookbook và bộ tiện ích đa kênh.',
        ],
        [
            'tooltip="Chat AI trực tiếp trên thanh tiêu đề, đồng bộ bài viết WordPress hai chiều, quản lý tên miền, từ điển và xem báo cáo Google"',
            'tooltip="Chat AI trên thanh tiêu đề, tìm kiếm nhanh giữa màn hình, đồng bộ WordPress, theo dõi sức khỏe website (GSC, GA4, PageSpeed) và từ điển tiếng Việt"',
        ],
        [
            'text="Affiliate Shopee & Livestream AI" tooltip="Đồng bộ sản phẩm Shopee hoa hồng cao, dựng video hoạt hình theo ảnh mẫu, khung nền 4K sắc nét, Lookbook thời trang và Livestream AI"',
            'text="Affiliate Shopee, Lazada & Livestream AI" tooltip="Đồng bộ sản phẩm Shopee và Lazada hoa hồng cao, đẩy gian hàng lên từng website riêng, dựng video hoạt hình theo ảnh mẫu, nền 4K, Lookbook và Livestream AI"',
        ],
        [
            'Đồng bộ sản phẩm Shopee, dựng video hoạt hình theo ảnh mẫu, Lookbook thời trang bắt mắt và triển khai Livestream AI tối ưu đơn hàng.',
            'Đồng bộ sản phẩm Shopee và Lazada, đẩy trọn gian hàng lên từng website bán hàng riêng, dựng video hoạt hình theo ảnh mẫu, Lookbook bắt mắt và triển khai Livestream AI tối ưu đơn hàng.',
        ],
    ],
    3823 => [
        [
            'Kết nối nhiều website WordPress cùng lúc, đồng bộ bài viết cũ về máy tính để làm mới nội dung, phân nhóm kho bài viết khoa học và xem trực tiếp báo cáo hiệu suất Google Search Console, Google Analytics 4 ngay trên AI Type.',
            'Kết nối và phân loại nhiều website WordPress cùng lúc, đồng bộ bài viết cũ về máy tính, theo dõi tổng kết tiến độ 12 tháng, đo sức khỏe tên miền (Google Search Console, Analytics 4, PageSpeed) và tìm kiếm nhanh mọi tài nguyên ngay trên AI Type.',
        ],
        [
            'Theo dõi lượt hiển thị, lượt nhấp, từ khóa đang lên hạng và hành vi độc giả để nhận biết nhanh bài viết nào cần tối ưu thêm.',
            'Xem tổng kết tiến độ từ tháng 1 đến tháng 12, theo dõi lượt hiển thị, lượt nhấp, hành vi độc giả và đo tốc độ tải trang Google PageSpeed (cả máy tính lẫn di động) ngay trên cùng một màn hình.',
        ],
        [
            'Tìm kiếm tức thì theo tiêu đề hoặc tên miền; ghim sẵn những bài viết quan trọng để quay lại cập nhật bất kỳ lúc nào.',
            'Mở ô tìm kiếm nhanh ngay giữa màn hình để tra cứu tức thì tên miền, bài viết, xu hướng hay công cụ; ghim sẵn những bài viết quan trọng để quay lại cập nhật bất kỳ lúc nào.',
        ],
    ],
    3251 => [
        [
            'title text="Lịch viết bài, Tự động hóa MXH, Affiliate Shopee & Bộ tiện ích mở rộng"',
            'title text="Lịch viết bài, Tự động hóa MXH, Affiliate Shopee & Lazada, Tiện ích mở rộng"',
        ],
        [
            'làm tiếp thị liên kết Shopee kèm chuỗi video Lookbook và Livestream AI',
            'làm tiếp thị liên kết Shopee và Lazada, đẩy gian hàng sản phẩm lên từng website riêng kèm chuỗi video Lookbook và Livestream AI',
        ],
        [
            '<h3>Affiliate Shopee đa danh mục</h3>',
            '<h3>Affiliate Shopee, Lazada &amp; Gian hàng theo tên miền</h3>',
        ],
        [
            'Đồng bộ danh sách sản phẩm hoa hồng hấp dẫn từ Shopee theo nhiều ngành hàng, tạo liên kết tiếp thị nhanh và theo dõi chiến dịch tập trung trên một màn hình.',
            'Đồng bộ sản phẩm hoa hồng cao từ cả Shopee lẫn Lazada, dán liên kết sản phẩm để lấy thông tin tức thì và đẩy trọn bộ gian hàng sản phẩm lên đúng từng website bán hàng riêng chỉ bằng một nút bấm.',
        ],
    ],
    3249 => [
        [
            'kết hợp bộ công cụ săn chủ đề nóng mạng xã hội để chọn lọc đăng Facebook, tổng hợp dữ liệu thị trường tự động và Kiểm tra SEO liên kết hàng loạt.',
            'kết hợp bộ công cụ săn chủ đề nóng mạng xã hội với bộ lọc xu hướng linh hoạt để chọn lọc đăng Facebook, tổng hợp dữ liệu thị trường tự động và Kiểm tra SEO liên kết hàng loạt.',
        ],
    ],
    3911 => [
        [
            'gom gọn về một màn hình duy nhất.</p>',
            'gom gọn về một màn hình duy nhất. Từ bản <strong>v1.3.32</strong>, bộ lọc xu hướng được tinh gọn linh hoạt hơn, giúp bạn lọc đúng chủ đề nóng theo ngành hàng chỉ trong vài giây.</p>',
        ],
    ],
    3917 => [
        [
            'chọn một trang mặc định hay đăng nhất.</p>',
            'chọn một trang mặc định hay đăng nhất. Trên <strong>AI Type v1.3.32</strong>, bạn còn có thể phân loại mục đích từng website, theo dõi biểu đồ tiến độ 12 tháng và kết nối đồng bộ sản phẩm Affiliate lên đúng từng tên miền gian hàng riêng biệt.</p>',
        ],
    ],
    3919 => [
        [
            'Báo cáo Google Search Console, Google Analytics 4</strong> cùng',
            'Báo cáo Google Search Console, Google Analytics 4, đo tốc độ Google PageSpeed (máy tính &amp; di động) và tổng kết tiến độ 12 tháng</strong> cùng',
        ],
    ],
    3925 => [
        [
            '<strong>Bước 1 — Đồng bộ sản phẩm Shopee hoa hồng cao:</strong> Vào mục <strong>Affiliate</strong> trên AI Type để đồng bộ nhanh danh sách sản phẩm theo nhiều ngành hàng hot, chọn ra những món có tỷ lệ hoa hồng tốt và nhu cầu mua cao để tạo liên kết tiếp thị tập trung.</p>',
            '<strong>Bước 1 — Đồng bộ sản phẩm Shopee &amp; Lazada và đẩy lên gian hàng riêng:</strong> Vào mục <strong>Affiliate</strong> trên AI Type v1.3.32 để đồng bộ nhanh kho sản phẩm hoa hồng cao từ cả <strong>Shopee</strong> lẫn <strong>Lazada</strong> (hoặc dán trực tiếp liên kết sản phẩm cần lấy thông tin). Bạn còn có thể cấu hình và đẩy trọn bộ sản phẩm trong kho lên đúng từng tên miền website bán hàng riêng chỉ với một cú bấm <strong>Lên web</strong>.</p>',
        ],
    ],
    3797 => [
        [
            'bảo vệ từng đoạn văn đang gõ nếu lỡ cúp điện hoặc đóng nhầm cửa sổ.',
            'bảo vệ từng đoạn văn đang gõ nếu lỡ cúp điện hoặc đóng nhầm cửa sổ. Từ phiên bản <strong>v1.3.32</strong>, các cài đặt cá nhân của bạn cũng được lưu trữ bảo mật ngay trên máy tính kèm tính năng sao lưu và đồng bộ cấu hình gọn nhẹ mỗi khi chuyển sang thiết bị mới.',
        ],
    ],
];

$updated_ids = [];
$anchor_misses = [];

foreach ($all_posts as $p) {
    $id      = (int) $p->ID;
    $title   = $p->post_title;
    $excerpt = $p->post_excerpt;
    $content = $p->post_content;
    $rm_t    = (string) get_post_meta($id, 'rank_math_title', true);
    $rm_d    = (string) get_post_meta($id, 'rank_math_description', true);

    $orig = [$title, $excerpt, $content, $rm_t, $rm_d];

    if ($id === 1682) {
        $content = $download_content;
        $title   = 'Tải xuống phần mềm AI Type v1.3.32 (Windows, macOS, Ubuntu)';
        $rm_t    = 'Tải xuống phần mềm AI Type v1.3.32 (Windows, macOS, Ubuntu)';
        $rm_d    = 'Tải bộ cài chính thức AI Type v1.3.32 cho Windows, macOS và Ubuntu trực tiếp từ Google Drive. Dùng ngay gói Miễn phí không cần khóa bản quyền, hỗ trợ Affiliate Shopee & Lazada, đo sức khỏe Website và tìm kiếm nhanh.';
    } else {
        // Apply rich replacements first (normalized newlines only if needed)
        if (isset($rich_replacements[$id])) {
            foreach ($rich_replacements[$id] as [$find, $rep]) {
                $cnt = 0;
                $content = str_replace($find, $rep, $content, $cnt);
                if ($cnt === 0) {
                    $anchor_misses[] = "ID={$id} MISS: " . mb_substr($find, 0, 60);
                }
            }
        }
        // Global clean version bump 1.3.29 -> 1.3.32 across title, excerpt, content, RankMath
        $title   = str_replace(['v1.3.29', '1.3.29'], ['v1.3.32', '1.3.32'], $title);
        $excerpt = str_replace(['v1.3.29', '1.3.29'], ['v1.3.32', '1.3.32'], $excerpt);
        $content = str_replace(['v1.3.29', '1.3.29'], ['v1.3.32', '1.3.32'], $content);
        $rm_t    = str_replace(['v1.3.29', '1.3.29'], ['v1.3.32', '1.3.32'], $rm_t);
        $rm_d    = str_replace(['v1.3.29', '1.3.29'], ['v1.3.32', '1.3.32'], $rm_d);

        // Update homepage RankMath description & title subtly for v1.3.32
        if ($id === 57) {
            $rm_d = 'AI Type v1.3.32 trên Windows, macOS và Ubuntu: viết bài SEO, tạo và sửa ảnh AI, Chat AI miễn phí, đo sức khỏe Website, Affiliate Shopee & Lazada, giọng đọc tự nhiên, dựng video AI và Chatbot.';
        }
        if ($id === 3925) {
            $excerpt = 'Hướng dẫn đồng bộ sản phẩm Shopee & Lazada hoa hồng cao, đẩy gian hàng lên website riêng, dựng video 7 phong cách, khung hình nền 4K đa góc, Lookbook không thoại và Livestream AI trên AI Type v1.3.32.';
            $rm_d    = 'Đồng bộ sản phẩm Shopee & Lazada, đẩy gian hàng lên website riêng, dựng video 7 phong cách, nền 4K đa góc, Lookbook không thoại và Livestream AI trên AI Type v1.3.32.';
        }
    }

    if ([$title, $excerpt, $content, $rm_t, $rm_d] !== $orig) {
        $res = wp_update_post([
            'ID'           => $id,
            'post_title'   => wp_slash($title),
            'post_excerpt' => wp_slash($excerpt),
            'post_content' => wp_slash($content),
        ], true);
        if (is_wp_error($res)) {
            fwrite(STDERR, "ERROR updating ID={$id}: " . $res->get_error_message() . "\n");
            exit(2);
        }
        if ($rm_t !== $orig[3]) {
            update_post_meta($id, 'rank_math_title', $rm_t);
        }
        if ($rm_d !== $orig[4]) {
            update_post_meta($id, 'rank_math_description', $rm_d);
        }
        // Rebuild ai-type Markdown cache explicitly for posts
        if ($p->post_type === 'post' && function_exists('clbntb_update_post_cache')) {
            clbntb_update_post_cache($id, get_post($id), true);
        }
        $updated_ids[] = $id;
        echo "UPDATED [{$id}] ({$p->post_type}) {$p->post_name}\n";
    }
}

// 4. Final audit: check zero 1.3.29 left, zero ul/ol/li introduced, zero tech leaks
$leftover_29 = [];
$ul_leaks    = [];
$tech_leaks  = [];
$bad_tech    = ['/\bElectron\b/i', '/\bSQLite\b/i', '/\bOpen API\b/i', '/\bHMAC\b/i', '/\bkey rotation\b/i', '/\bAES-256\b/i', '/\bCDP\b/'];

$recheck = get_posts([
    'post_type'      => ['page', 'post'],
    'post_status'    => 'publish',
    'posts_per_page' => -1,
]);
foreach ($recheck as $rp) {
    $rm_t = (string) get_post_meta($rp->ID, 'rank_math_title', true);
    $rm_d = (string) get_post_meta($rp->ID, 'rank_math_description', true);
    $blob = $rp->post_title . ' ' . $rp->post_excerpt . ' ' . $rp->post_content . ' ' . $rm_t . ' ' . $rm_d;
    if (strpos($blob, '1.3.29') !== false) {
        $leftover_29[] = $rp->ID . ':' . $rp->post_name;
    }
    if (in_array((int) $rp->ID, $updated_ids, true)) {
        if (preg_match('/<\s*(?:ul|ol|li)\b/i', $rp->post_content)) {
            $ul_leaks[] = $rp->ID . ':' . $rp->post_name;
        }
        foreach ($bad_tech as $rx) {
            if (preg_match($rx, $blob)) {
                $tech_leaks[] = $rp->ID . ':' . $rx;
            }
        }
    }
}

echo "\n=== SUMMARY ===\n";
echo "UPDATED_COUNT=" . count($updated_ids) . "\n";
echo "ANCHOR_MISSES=" . (empty($anchor_misses) ? 'NONE' : implode(' | ', $anchor_misses)) . "\n";
echo "LEFTOVER_1329=" . (empty($leftover_29) ? 'NONE' : implode(', ', $leftover_29)) . "\n";
echo "UL_OL_LI_LEAKS=" . (empty($ul_leaks) ? 'NONE' : implode(', ', $ul_leaks)) . "\n";
echo "TECH_LEAKS=" . (empty($tech_leaks) ? 'NONE' : implode(', ', $tech_leaks)) . "\n";

if (!empty($anchor_misses) || !empty($leftover_29) || !empty($ul_leaks) || !empty($tech_leaks)) {
    exit(3);
}

<?php
/**
 * Update ai.type.vn Download page (ID 1682), Homepage (ID 57),
 * Feature pages, Guide posts, and SEO metadata to AI Type v1.3.34 (14/12/2026).
 *
 * Rules enforced:
 * - Zero <ul>/<ol>/<li> tags
 * - Zero internal technology / implementation disclosures
 * - Exact verified Google Drive download IDs & sizes for v1.3.34
 * - Rebuild ai-type Markdown cache for every updated post
 */
if (!defined('ABSPATH')) {
    fwrite(STDERR, "Run via WP-CLI eval-file.\n");
    exit(1);
}

$backup_dir = '/opt/ai_agent/v1334';
if (!is_dir($backup_dir)) {
    mkdir($backup_dir, 0755, true);
}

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
        'ID'                      => $p->ID,
        'post_type'               => $p->post_type,
        'post_name'               => $p->post_name,
        'post_title'              => $p->post_title,
        'post_excerpt'            => $p->post_excerpt,
        'post_content'            => $p->post_content,
        'rank_math_title'         => (string) get_post_meta($p->ID, 'rank_math_title', true),
        'rank_math_description'   => (string) get_post_meta($p->ID, 'rank_math_description', true),
        'rank_math_focus_keyword' => (string) get_post_meta($p->ID, 'rank_math_focus_keyword', true),
    ];
}
file_put_contents($backup_dir . '/full_backup_before_v1334.json', json_encode($backup, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
echo "BACKUP_SAVED=" . count($backup) . "\n";

$download_content = <<<'HTML'
<!-- wp:flatsome/uxbuilder -->
[section label="Download AI Type" bg_color="rgb(250, 247, 242)" padding="52px"]

[row style="normal" v_align="middle" h_align="center" class="aitype-safe-row"]

[col span="12" span__sm="12" align="center"]

[ux_text font_size="0.88" text_align="center" class="aitype-eyebrow-box aitype-eyebrow-center"]

<p>Ấn bản mới nhất <strong>v1.3.34</strong> · Cập nhật 14/12/2026 · Bộ cài chính thức trực tiếp từ Google Drive</p>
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

<p>Bộ cài Windows v1.3.34 · 426 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản Windows (.exe)" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-win" link="https://drive.usercontent.google.com/download?id=1DJYOAj7XhG-mqzY4lMGwm7Z2p2J1icEx&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Bản cài qua Microsoft Store (538 MB)" color="primary" style="link" size="small" class="aitype-dl-win-store" link="https://drive.usercontent.google.com/download?id=1ArmDbR3Uq3ara7hYXdRGTVIMpdR6GwV5&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2905" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>macOS</strong></h3>
<p>Máy Mac chip Apple Silicon (M1–M4)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-mac"]

<p>Bộ cài macOS v1.3.34 · 462 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản macOS" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-mac" link="https://drive.usercontent.google.com/download?id=1nI-1haOWiViPsKxncX7vs4-8beu-WVJM&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói nén (.zip · 462 MB)" color="primary" style="link" size="small" class="aitype-dl-mac-zip" link="https://drive.usercontent.google.com/download?id=1UsWo8ZuVkNwccdfuccwmmvzCSj140kDl&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2904" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>Linux (Ubuntu)</strong></h3>
<p>Ubuntu 20.04 trở lên (64-bit)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-linux"]

<p>Bộ cài Ubuntu v1.3.34 · 558 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản chạy trực tiếp" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-linux" link="https://drive.usercontent.google.com/download?id=1Z24cNj7Y7lBGx9MX9dei6q5s5BVsvXx0&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói cài Ubuntu (.deb · 481 MB)" color="primary" style="link" size="small" class="aitype-dl-linux-deb" link="https://drive.usercontent.google.com/download?id=1R89W67NbAcx2XAAljxF3ORjooPNXzb0_&export=download&confirm=t" target="_blank"]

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

<h3>Có gì mới trên AI Type v1.3.34?</h3>
<p><strong>Tạo ảnh &amp; video sản phẩm bằng Google Flow (giữ chuẩn chi tiết 1:1):</strong> Bật công tắc <strong>Google Flow</strong> ngay trong trình làm Affiliate &amp; Livestream AI để tự tạo dự án riêng theo tên từng sản phẩm, giữ trọn phom dáng, màu sắc và cấu trúc hàng thật xuyên suốt ảnh khung nền lẫn video trình diễn.</p>
<p><strong>Gom ứng dụng web từ Chrome vào AI Type &amp; Đồng bộ đăng nhập 1 chạm:</strong> Quét nhanh và đưa các ứng dụng web bạn hay dùng trên Google Chrome vào thanh công cụ làm việc ngay trong AI Type, hỗ trợ đồng bộ phiên đăng nhập gọn nhẹ để làm việc liền mạch trên một cửa sổ duy nhất.</p>
<p><strong>Chọn phong cách viết khi chuyển thể video &amp; Xem trước phân đoạn trực quan:</strong> Linh hoạt chọn văn phong viết bài ngay trên hộp thoại chuyển thể video YouTube, đối chiếu rõ từng phân đoạn nội dung cùng ảnh thu nhỏ gọn đẹp cho danh sách liên kết video.</p>
<p><strong>Xuất Video Full HD mát máy, Affiliate Shopee &amp; Lazada và Đo sức khỏe Website:</strong> Xuất video kèm phụ đề nhẹ tài nguyên, đồng bộ sản phẩm Shopee &amp; Lazada đẩy lên từng gian hàng riêng, theo dõi tiến độ 12 tháng kết hợp Google Search Console, Analytics 4 và PageSpeed.</p>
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

$rich_replacements = [
    57 => [
        [
            'Tạo và chỉnh sửa ảnh AI giữ nguyên bố cục gốc, lưu thư viện ảnh riêng và mở Chat AI hỏi đáp ngay trên thanh tiêu đề.',
            'Tạo và chỉnh sửa ảnh AI giữ nguyên bố cục gốc, lưu thư viện ảnh riêng, mở Chat AI và gom ứng dụng web từ Chrome ngay trên thanh tiêu đề.',
        ],
        [
            'Lên lịch đăng bài tự động, làm tiếp thị liên kết Shopee &amp; Lazada, đẩy gian hàng lên từng website riêng, dựng video hoạt hình, ảnh nền 4K, Lookbook và bộ tiện ích đa kênh.',
            'Lên lịch đăng bài tự động, làm tiếp thị liên kết Shopee &amp; Lazada, đẩy gian hàng lên website riêng, dựng ảnh và video chuẩn sản phẩm qua Google Flow, Lookbook và bộ tiện ích đa kênh.',
        ],
    ],
    3822 => [
        [
            'Ngay trên góc phải ứng dụng AI Type, bạn có thể bấm mở khung Chat AI để lên ý tưởng, tóm tắt tài liệu và trau chuốt câu chữ tức thì.',
            'Ngay trên góc phải ứng dụng AI Type, bạn có thể bấm mở khung Chat AI để lên ý tưởng, tóm tắt tài liệu, đồng thời quét và đưa các ứng dụng web quen dùng từ Google Chrome vào thanh làm việc kèm đồng bộ đăng nhập gọn nhẹ chỉ với một chạm.',
        ],
    ],
    3251 => [
        [
            'tạo khung hình nền chuẩn <strong>4K</strong> sắc nét theo nhiều góc sản phẩm, dựng Lookbook thời trang không thoại và phát Livestream AI.',
            'tạo khung hình nền chuẩn <strong>4K</strong> sắc nét theo nhiều góc sản phẩm, bật nhanh <strong>Google Flow</strong> để tạo dự án riêng giữ trọn chi tiết hàng thật cho từng sản phẩm, dựng Lookbook thời trang không thoại và phát Livestream AI.',
        ],
    ],
    3925 => [
        [
            'Đặc biệt với ngành thời trang, phụ kiện hay đồ trang trí, chế độ <strong>Lookbook không thoại</strong> kết hợp nhạc nền bắt tai cực kỳ phù hợp để đăng đều đặn lên TikTok và Reels.',
            'Từ bản <strong>v1.3.34</strong>, bạn còn có thể bật nhanh công tắc <strong>Google Flow</strong> để tự tạo dự án riêng theo tên từng sản phẩm và giữ chuẩn phom dáng, màu sắc hàng thật xuyên suốt khung nền lẫn video trình diễn. Đặc biệt với ngành thời trang, phụ kiện hay đồ trang trí, chế độ <strong>Lookbook không thoại</strong> kết hợp nhạc nền bắt tai cực kỳ phù hợp để đăng đều đặn lên TikTok và Reels.',
        ],
    ],
    3915 => [
        [
            'rồi bấm chuyển thể để tạo bài viết mạch lạc theo đúng giọng văn thương hiệu.</p>',
            'chọn nhanh phong cách viết mong muốn, đối chiếu rõ từng phân đoạn nội dung ngay trên hộp thoại rồi bấm chuyển thể để tạo bài viết mạch lạc theo đúng giọng văn thương hiệu.</p>',
        ],
    ],
];

$updated_ids   = [];
$anchor_misses = [];

foreach ($all_posts as $p) {
    $id      = (int) $p->ID;
    $title   = $p->post_title;
    $excerpt = $p->post_excerpt;
    $content = $p->post_content;
    $rm_t    = (string) get_post_meta($id, 'rank_math_title', true);
    $rm_d    = (string) get_post_meta($id, 'rank_math_description', true);
    $rm_k    = (string) get_post_meta($id, 'rank_math_focus_keyword', true);

    $orig = [$title, $excerpt, $content, $rm_t, $rm_d, $rm_k];

    if ($id === 1682) {
        $content = $download_content;
        $title   = 'Tải xuống phần mềm AI Type v1.3.34 (Windows, macOS, Ubuntu)';
        $rm_t    = 'Tải xuống phần mềm AI Type v1.3.34 (Windows, macOS, Ubuntu)';
        $rm_d    = 'Tải bộ cài chính thức AI Type v1.3.34 cho Windows, macOS và Ubuntu trực tiếp từ Google Drive. Dùng ngay gói Miễn phí, dựng ảnh và video chuẩn sản phẩm bằng Google Flow, gom ứng dụng web từ Chrome, Affiliate Shopee & Lazada và đo sức khỏe Website.';
        $rm_k    = str_replace(['v1.3.33', '1.3.33'], ['v1.3.34', '1.3.34'], $rm_k);
    } else {
        if (isset($rich_replacements[$id])) {
            foreach ($rich_replacements[$id] as [$find, $rep]) {
                $cnt = 0;
                $content = str_replace($find, $rep, $content, $cnt);
                if ($cnt === 0) {
                    $anchor_misses[] = "ID={$id} MISS: " . mb_substr($find, 0, 60);
                }
            }
        }
        $title   = str_replace(['v1.3.33', '1.3.33'], ['v1.3.34', '1.3.34'], $title);
        $excerpt = str_replace(['v1.3.33', '1.3.33'], ['v1.3.34', '1.3.34'], $excerpt);
        $content = str_replace(['v1.3.33', '1.3.33'], ['v1.3.34', '1.3.34'], $content);
        $rm_t    = str_replace(['v1.3.33', '1.3.33'], ['v1.3.34', '1.3.34'], $rm_t);
        $rm_d    = str_replace(['v1.3.33', '1.3.33'], ['v1.3.34', '1.3.34'], $rm_d);
        $rm_k    = str_replace(['v1.3.33', '1.3.33'], ['v1.3.34', '1.3.34'], $rm_k);
    }

    if ([$title, $excerpt, $content, $rm_t, $rm_d, $rm_k] !== $orig) {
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
        if ($rm_t !== $orig[3]) update_post_meta($id, 'rank_math_title', $rm_t);
        if ($rm_d !== $orig[4]) update_post_meta($id, 'rank_math_description', $rm_d);
        if ($rm_k !== $orig[5]) update_post_meta($id, 'rank_math_focus_keyword', $rm_k);

        if ($p->post_type === 'post' && function_exists('clbntb_update_post_cache')) {
            clbntb_update_post_cache($id, get_post($id), true);
        }
        $updated_ids[] = $id;
        echo "UPDATED [{$id}] ({$p->post_type}) {$p->post_name}\n";
    }
}

// Sweep any remaining non-serialized postmeta with 1.3.33
global $wpdb;
$extra_meta = $wpdb->get_results("SELECT post_id, meta_key, meta_value FROM {$wpdb->postmeta} WHERE meta_value LIKE '%1.3.33%' AND meta_key NOT LIKE '_edit_%'");
foreach ($extra_meta as $r) {
    if (!is_serialized($r->meta_value)) {
        update_post_meta((int) $r->post_id, $r->meta_key, str_replace('1.3.33', '1.3.34', $r->meta_value));
        echo "FIXED_META post={$r->post_id} key={$r->meta_key}\n";
    }
}

// Final audit
$leftover_33 = [];
$ul_leaks    = [];
$tech_leaks  = [];
$bad_tech    = [
    '/\bElectron\b/i', '/\bFFmpeg\b/i', '/\byt-dlp\b/i', '/\bSQLite\b/i',
    '/\bOpen API\b/i', '/\bHMAC\b/i', '/\bkey rotation\b/i', '/\bAES-256\b/i',
    '/\bCDP\b/', '/\bCORS\b/i', '/\byuv420p\b/i', '/\bSession Bridge\b/i',
    '/\bLoad unpacked\b/i', '/\bcookie\b/i',
];

$recheck = get_posts([
    'post_type'      => ['page', 'post'],
    'post_status'    => 'publish',
    'posts_per_page' => -1,
]);
foreach ($recheck as $rp) {
    $rm_t = (string) get_post_meta($rp->ID, 'rank_math_title', true);
    $rm_d = (string) get_post_meta($rp->ID, 'rank_math_description', true);
    $rm_k = (string) get_post_meta($rp->ID, 'rank_math_focus_keyword', true);
    $blob = $rp->post_title . ' ' . $rp->post_excerpt . ' ' . $rp->post_content . ' ' . $rm_t . ' ' . $rm_d . ' ' . $rm_k;
    if (strpos($blob, '1.3.33') !== false) {
        $leftover_33[] = $rp->ID . ':' . $rp->post_name;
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
echo "LEFTOVER_1333=" . (empty($leftover_33) ? 'NONE' : implode(', ', $leftover_33)) . "\n";
echo "UL_OL_LI_LEAKS=" . (empty($ul_leaks) ? 'NONE' : implode(', ', $ul_leaks)) . "\n";
echo "TECH_LEAKS=" . (empty($tech_leaks) ? 'NONE' : implode(', ', $tech_leaks)) . "\n";

if (!empty($anchor_misses) || !empty($leftover_33) || !empty($ul_leaks) || !empty($tech_leaks)) {
    exit(3);
}

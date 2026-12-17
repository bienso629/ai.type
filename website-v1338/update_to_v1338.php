<?php
/**
 * Update ai.type.vn Download page (ID 1682), Homepage (ID 57),
 * Feature pages, Guide posts, and SEO metadata to AI Type v1.3.38 (14/12/2026).
 *
 * Verified live Google Drive manifest (2026-12-14):
 * - Windows .exe / .appx & Linux .AppImage / .deb: v1.3.38
 * - macOS .dmg / .zip: v1.3.37 (latest published macOS build on Drive)
 *
 * Rules enforced:
 * - Zero <ul>/<ol>/<li> tags
 * - Zero internal technology / implementation disclosures
 * - Rebuild ai-type Markdown cache for every updated post
 */
if (!defined('ABSPATH')) {
    fwrite(STDERR, "Run via WP-CLI eval-file.\n");
    exit(1);
}

$backup_dir = '/opt/ai_agent/v1338';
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
file_put_contents($backup_dir . '/full_backup_before_v1338.json', json_encode($backup, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
echo "BACKUP_SAVED=" . count($backup) . "\n";

$download_content = <<<'HTML'
<!-- wp:flatsome/uxbuilder -->
[section label="Download AI Type" bg_color="rgb(250, 247, 242)" padding="52px"]

[row style="normal" v_align="middle" h_align="center" class="aitype-safe-row"]

[col span="12" span__sm="12" align="center"]

[ux_text font_size="0.88" text_align="center" class="aitype-eyebrow-box aitype-eyebrow-center"]

<p>Ấn bản mới nhất <strong>v1.3.38</strong> · Cập nhật 14/12/2026 · Bộ cài chính thức trực tiếp từ Google Drive</p>
[/ux_text]

[title text="Tải xuống phần mềm AI Type" tag_name="h1" style="center" margin_top="4px" margin_bottom="10px" class="aitype-sec-title aitype-sec-title-center"]

[ux_text font_size="1" text_align="center"]

<p>Một phòng sáng tác gọn nhẹ cho <strong>Windows</strong>, <strong>macOS</strong> và <strong>Linux (Ubuntu)</strong>, giữ trọn bản thảo và dự án an toàn ngay trên máy tính cá nhân.<br />Tải về và đăng nhập bằng tài khoản <strong>type.vn</strong> hoặc <strong>Google</strong> (bảo vệ 2 lớp qua Email OTP) để bắt đầu dùng gói <strong>Miễn phí</strong> ngay — không cần nhập khóa bản quyền.</p>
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

<p>Bộ cài Windows v1.3.38 · 426 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản Windows (.exe)" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-win" link="https://drive.usercontent.google.com/download?id=1a8C_0iuFnNfGDc4Sd5GdxDixQo47xJbH&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Bản cài qua Microsoft Store (538 MB)" color="primary" style="link" size="small" class="aitype-dl-win-store" link="https://drive.usercontent.google.com/download?id=1eH5a_HYaG2ksOZnqdrHczALGA7r_kHZD&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2905" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>macOS</strong></h3>
<p>Máy Mac chip Apple Silicon (M1–M4)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-mac"]

<p>Bộ cài macOS v1.3.37 · 462 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản macOS" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-mac" link="https://drive.usercontent.google.com/download?id=1LhWXY3S1k5dhzyoTp3nfrcb0r_AYQIDG&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói nén (.zip · 462 MB)" color="primary" style="link" size="small" class="aitype-dl-mac-zip" link="https://drive.usercontent.google.com/download?id=1OxzZkJaushVvJSK84e6x3zyDOfcBiodS&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2904" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>Linux (Ubuntu)</strong></h3>
<p>Ubuntu 20.04 trở lên (64-bit)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-linux"]

<p>Bộ cài Ubuntu v1.3.38 · 558 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản chạy trực tiếp" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-linux" link="https://drive.usercontent.google.com/download?id=13c9zjQoQRfSlooevJbM323-b1n-sm5iJ&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói cài Ubuntu (.deb · 481 MB)" color="primary" style="link" size="small" class="aitype-dl-linux-deb" link="https://drive.usercontent.google.com/download?id=16keFXVDim4kzkkb8co3kzediP7Mb0M2R&export=download&confirm=t" target="_blank"]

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

<h3>Có gì mới trên AI Type v1.3.38?</h3>
<p><strong>Dựng phác thảo &amp; video nhanh qua Google Flow trong Kho thư mục + Khóa giọng nhân vật:</strong> Mở rộng công tắc <strong>Google Flow</strong> sang màn hình Kho thư mục để tạo ảnh phác thảo và dựng video nhanh theo từng dự án riêng, giữ đồng nhất chất giọng nhân vật xuyên suốt các cảnh và hiển thị sẵn nút dựng video rõ ràng trên từng cảnh.</p>
<p><strong>Dựng video lẻ từng câu thoại &amp; gắn tức thì vào kịch bản Affiliate:</strong> Trên trình làm Affiliate &amp; Livestream AI, mỗi câu thoại hoặc nhịp phụ đề đều có nút tạo video riêng bằng <strong>Google Flow</strong> — xong đoạn nào tự gắn ngay vào chương trình đoạn đó, tự bỏ qua đoạn đã hoàn tất và báo rõ ngay tại chỗ nếu cần tạo lại.</p>
<p><strong>Bảo mật đăng nhập 2 lớp qua Email (OTP) &amp; Minh bạch chính sách sử dụng:</strong> Tăng cường bảo vệ tài khoản với mã xác thực 6 chữ số gửi qua email khi đăng nhập kèm xác nhận trọn bộ chính sách rõ ràng; tích hợp sẵn lối vào <strong>Google Flow</strong> ngay trên thanh công cụ và bảo toàn cài đặt cá nhân bền vững qua mỗi bản cập nhật.</p>
<p><strong>Gom ứng dụng web từ Chrome, Affiliate Shopee &amp; Lazada và Đo sức khỏe Website:</strong> Đưa các ứng dụng web quen dùng từ Chrome vào một cửa sổ duy nhất, đồng bộ sản phẩm Shopee &amp; Lazada đẩy lên từng gian hàng riêng, xuất Video Full HD mát máy và theo dõi sức khỏe Website (Google Search Console, Analytics 4, PageSpeed).</p>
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
            'Mở máy là dùng miễn phí không cần nhập khóa bản quyền · Đăng nhập nhanh Google · Tự cập nhật trong ứng dụng',
            'Mở máy là dùng miễn phí không cần nhập khóa bản quyền · Bảo mật đăng nhập 2 lớp OTP · Tự cập nhật trong ứng dụng',
        ],
        [
            'Soạn kịch bản phân cảnh, sắp xếp mạch cảnh trực quan, ghép giọng đọc, nhạc nền và phụ đề để xuất video Full HD sắc nét, êm ái và mát máy.',
            'Soạn kịch bản phân cảnh, dựng phác thảo và video nhanh qua Google Flow, khóa đồng nhất nhân vật – giọng nói và xuất video Full HD êm ái, mát máy.',
        ],
    ],
    2652 => [
        [
            'Đặc biệt, AI Type hỗ trợ <strong>Truy cập nhanh bằng Google</strong> ngay trên màn hình đăng nhập giúp bạn bắt đầu trải nghiệm gói <strong>Miễn phí</strong> chỉ trong vài giây mà không phải nhớ thêm mật khẩu mới.</p>',
            'Đặc biệt, AI Type hỗ trợ <strong>Truy cập nhanh bằng Google</strong> kèm <strong>xác thực bảo mật 2 lớp qua mã OTP 6 chữ số gửi về Email</strong> và bước xác nhận chính sách sử dụng minh bạch, giúp bảo vệ an toàn tài khoản của bạn mà vẫn mở dùng gói <strong>Miễn phí</strong> chỉ trong vài giây.</p>',
        ],
    ],
    3251 => [
        [
            'bật nhanh <strong>Google Flow</strong> để tạo dự án riêng giữ trọn chi tiết hàng thật cho từng sản phẩm, dựng Lookbook thời trang không thoại và phát Livestream AI.',
            'bật nhanh <strong>Google Flow</strong> để tạo dự án riêng giữ trọn chi tiết hàng thật, dựng video lẻ cho từng câu thoại và giữ đồng nhất giọng nhân vật, dựng Lookbook thời trang không thoại và phát Livestream AI.',
        ],
    ],
    3925 => [
        [
            'Từ bản <strong>v1.3.34</strong>, bạn còn có thể bật nhanh công tắc <strong>Google Flow</strong> để tự tạo dự án riêng theo tên từng sản phẩm và giữ chuẩn phom dáng, màu sắc hàng thật xuyên suốt khung nền lẫn video trình diễn.',
            'Trên phiên bản <strong>v1.3.38</strong>, bạn có thể bật nhanh công tắc <strong>Google Flow</strong> để tự tạo dự án riêng theo tên từng sản phẩm, dựng video lẻ cho từng câu thoại hoặc nhịp phụ đề (xong đoạn nào gắn ngay vào kịch bản đoạn đó), đồng thời giữ chuẩn phom dáng sản phẩm lẫn đồng nhất chất giọng nhân vật xuyên suốt cả thước phim.',
        ],
    ],
    3824 => [
        [
            'Gom nhiều bài viết thành một tuyển tập lớn để sản xuất chuỗi video dài kỳ đăng đều đặn lên YouTube, TikTok và Facebook Reels.',
            'Gom nhiều bài viết thành một tuyển tập lớn, dựng ảnh phác thảo và video nhanh bằng Google Flow theo từng dự án riêng ngay trong Kho thư mục để sản xuất chuỗi video dài kỳ đều đặn.',
        ],
    ],
    3921 => [
        [
            'Bạn xác nhận tạo hình nhân vật chính để giữ sự đồng nhất xuyên suốt cả thước phim.</p>',
            'Bạn xác nhận tạo hình nhân vật chính cùng tùy chọn khóa đồng nhất giọng nói để giữ sự liền mạch xuyên suốt cả thước phim; đồng thời có thể dùng thêm <strong>Google Flow</strong> dựng ảnh phác thảo và video nhanh theo từng dự án riêng ngay trong Kho thư mục.</p>',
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
        $title   = 'Tải xuống phần mềm AI Type v1.3.38 (Windows, macOS, Ubuntu)';
        $rm_t    = 'Tải xuống phần mềm AI Type v1.3.38 (Windows, macOS, Ubuntu)';
        $rm_d    = 'Tải bộ cài chính thức AI Type v1.3.38 cho Windows, macOS và Ubuntu trực tiếp từ Google Drive. Dùng ngay gói Miễn phí với bảo mật đăng nhập 2 lớp OTP, dựng phác thảo và video Google Flow khóa giọng nhân vật, Affiliate Shopee & Lazada.';
        $rm_k    = str_replace(['v1.3.34', '1.3.34'], ['v1.3.38', '1.3.38'], $rm_k);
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
        $title   = str_replace(['v1.3.34', '1.3.34'], ['v1.3.38', '1.3.38'], $title);
        $excerpt = str_replace(['v1.3.34', '1.3.34'], ['v1.3.38', '1.3.38'], $excerpt);
        $content = str_replace(['v1.3.34', '1.3.34'], ['v1.3.38', '1.3.38'], $content);
        $rm_t    = str_replace(['v1.3.34', '1.3.34'], ['v1.3.38', '1.3.38'], $rm_t);
        $rm_d    = str_replace(['v1.3.34', '1.3.34'], ['v1.3.38', '1.3.38'], $rm_d);
        $rm_k    = str_replace(['v1.3.34', '1.3.34'], ['v1.3.38', '1.3.38'], $rm_k);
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

// Sweep any remaining non-serialized postmeta with 1.3.34
global $wpdb;
$extra_meta = $wpdb->get_results("SELECT post_id, meta_key, meta_value FROM {$wpdb->postmeta} WHERE meta_value LIKE '%1.3.34%' AND meta_key NOT LIKE '_edit_%'");
foreach ($extra_meta as $r) {
    if (!is_serialized($r->meta_value)) {
        update_post_meta((int) $r->post_id, $r->meta_key, str_replace('1.3.34', '1.3.38', $r->meta_value));
        echo "FIXED_META post={$r->post_id} key={$r->meta_key}\n";
    }
}

// Final audit
$leftover_34 = [];
$ul_leaks    = [];
$tech_leaks  = [];
$bad_tech    = [
    '/\bElectron\b/i', '/\bFFmpeg\b/i', '/\byt-dlp\b/i', '/\bSQLite\b/i',
    '/\bOpen API\b/i', '/\bHMAC\b/i', '/\bkey rotation\b/i', '/\bAES-256\b/i',
    '/\bCDP\b/', '/\bCORS\b/i', '/\byuv420p\b/i', '/\bSession Bridge\b/i',
    '/\bLoad unpacked\b/i', '/\bcookie\b/i', '/\bsafeStorage\b/i', '/\bWebView\b/i',
    '/\bDB audit\b/i',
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
    if (strpos($blob, '1.3.34') !== false) {
        $leftover_34[] = $rp->ID . ':' . $rp->post_name;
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
echo "LEFTOVER_1334=" . (empty($leftover_34) ? 'NONE' : implode(', ', $leftover_34)) . "\n";
echo "UL_OL_LI_LEAKS=" . (empty($ul_leaks) ? 'NONE' : implode(', ', $ul_leaks)) . "\n";
echo "TECH_LEAKS=" . (empty($tech_leaks) ? 'NONE' : implode(', ', $tech_leaks)) . "\n";

if (!empty($anchor_misses) || !empty($leftover_34) || !empty($ul_leaks) || !empty($tech_leaks)) {
    exit(3);
}

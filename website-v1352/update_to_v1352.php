<?php
/**
 * Update ai.type.vn Download page (ID 1682), Homepage (ID 57),
 * Feature pages, Guide posts, and RankMath SEO metadata to AI Type v1.3.52 (22/12/2026).
 *
 * Verified live Google Drive manifest (2026-12-22T05:47:56Z):
 * - All 6 installers across Windows, macOS, and Ubuntu are v1.3.52.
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

$backup_dir = '/opt/ai_agent/v1352';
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
file_put_contents($backup_dir . '/full_backup_before_v1352.json', json_encode($backup, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
echo "BACKUP_SAVED=" . count($backup) . "\n";

$download_content = <<<'HTML'
<!-- wp:flatsome/uxbuilder -->
[section label="Download AI Type" bg_color="rgb(250, 247, 242)" padding="52px"]

[row style="normal" v_align="middle" h_align="center" class="aitype-safe-row"]

[col span="12" span__sm="12" align="center"]

[ux_text font_size="0.88" text_align="center" class="aitype-eyebrow-box aitype-eyebrow-center"]

<p>Ấn bản mới nhất <strong>v1.3.52</strong> · Cập nhật 22/12/2026 · Bộ cài chính thức trực tiếp từ Google Drive</p>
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

<p>Bộ cài Windows v1.3.52 · 426 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản Windows (.exe)" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-win" link="https://drive.usercontent.google.com/download?id=1zcnluSpOm-MMK_eODQXR1_c8WOCZIW-e&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Bản cài qua Microsoft Store (538 MB)" color="primary" style="link" size="small" class="aitype-dl-win-store" link="https://drive.usercontent.google.com/download?id=1OioEjIGvW2faGkIpxqKM3bwFQlUTXPkN&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2905" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>macOS</strong></h3>
<p>Máy Mac chip Apple Silicon (M1–M4)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-mac"]

<p>Bộ cài macOS v1.3.52 · 462 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản macOS" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-mac" link="https://drive.usercontent.google.com/download?id=1RCXaAMfUiKOGRZxU0GA8gd2evEBfdiia&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói nén (.zip · 462 MB)" color="primary" style="link" size="small" class="aitype-dl-mac-zip" link="https://drive.usercontent.google.com/download?id=1PS1xv3e30eEESneXx5TQjtPu5maOgxLh&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2904" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>Linux (Ubuntu)</strong></h3>
<p>Ubuntu 20.04 trở lên (64-bit)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-linux"]

<p>Bộ cài Ubuntu v1.3.52 · 559 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản chạy trực tiếp" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-linux" link="https://drive.usercontent.google.com/download?id=1rnWkB-lq5h6eWsp96QKKAN-HVeOIR6r7&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói cài Ubuntu (.deb · 481 MB)" color="primary" style="link" size="small" class="aitype-dl-linux-deb" link="https://drive.usercontent.google.com/download?id=1aCAwtGum-7Yq_SMtVay7eVf48bI7Rmju&export=download&confirm=t" target="_blank"]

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

<h3>Có gì mới trên AI Type v1.3.52?</h3>
<p><strong>Trung tâm Quản lý tiến trình chạy ngầm:</strong> Theo dõi và điều khiển mọi tác vụ nền (đồng bộ kho sản phẩm, thu thập danh sách Livestream...) ngay trên thanh công cụ bên phải mà không cần giữ nguyên cửa sổ đang mở, hiển thị rõ số việc đang chạy hoặc cần xử lý.</p>
<p><strong>Đồng bộ Shopee Affiliate thông minh &amp; Gộp đầy đủ Shop đang hoạt động:</strong> Tự ưu tiên làm mới các cửa hàng lâu chưa cập nhật, đối chiếu chính xác trạng thái hoạt động, tăng tốc độ gom sản phẩm và gộp trọn bộ gian hàng đang mở vào ô tìm kiếm – lọc nhanh theo Shop/Thương hiệu.</p>
<p><strong>Gắn Video YouTube / 3D cho sản phẩm &amp; Kiểm soát Livestream trên gian hàng:</strong> Đính kèm trực tiếp liên kết Video YouTube hoặc mô hình 3D vào từng sản phẩm Affiliate giúp tăng sức hút trên trang bán hàng, đồng thời chủ động bật hoặc tạm ẩn từng phiên Livestream trên gian hàng riêng.</p>
<p><strong>Khởi động nhẹ hơn, gọn bộ nhớ &amp; Trọn bộ tính năng mới:</strong> Tối ưu các cửa sổ công cụ chỉ mở khi thực sự cần dùng, giúp ứng dụng chạy êm ái trên cả Windows, macOS và Ubuntu bên cạnh bảo mật thanh toán Email OTP, chọn khung hình thông minh từ YouTube và hệ sinh thái AI Proxy · Google Flow.</p>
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
    3822 => [
        [
            'đồng bộ đăng nhập gọn nhẹ chỉ với một chạm.',
            'đồng bộ đăng nhập gọn nhẹ chỉ với một chạm, kèm trung tâm quản lý tiến trình chạy ngầm giúp bạn theo dõi các tác vụ nền dễ dàng ngay trên thanh công cụ.',
        ],
    ],
    3251 => [
        [
            'dựng Lookbook thời trang không thoại và phát Livestream AI.',
            'gắn Video YouTube hoặc mô hình 3D vào từng sản phẩm, chủ động kiểm soát phiên Livestream hiển thị trên gian hàng, dựng Lookbook thời trang không thoại và phát Livestream AI.',
        ],
    ],
    3925 => [
        [
            'lọc nhanh theo từng <strong>Shop / Thương hiệu</strong> bên cạnh nguồn Shopee, Lazada và TikTok Shop.</p>',
            'lọc nhanh theo từng <strong>Shop / Thương hiệu</strong> bên cạnh nguồn Shopee, Lazada và TikTok Shop. Từ bản <strong>v1.3.52</strong>, hệ thống tự ưu tiên làm mới các cửa hàng lâu chưa cập nhật, gộp đầy đủ gian hàng đang hoạt động vào danh sách lọc, cho phép gắn thêm Video YouTube / 3D cho từng sản phẩm và quản lý quyền hiển thị từng phiên Livestream trên gian hàng ngay trong trung tâm tiến trình chạy ngầm.</p>',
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
        $title   = 'Tải xuống phần mềm AI Type v1.3.52 (Windows, macOS, Ubuntu)';
        $rm_t    = 'Tải xuống phần mềm AI Type v1.3.52 (Windows, macOS, Ubuntu)';
        $rm_d    = 'Tải bộ cài chính thức AI Type v1.3.52 cho Windows, macOS và Ubuntu trực tiếp từ Google Drive. Quản lý tiến trình chạy ngầm, đồng bộ Shopee Affiliate thông minh gộp đầy đủ shop đang hoạt động, gắn Video YouTube / 3D cho sản phẩm và khởi động nhẹ mượt.';
        $rm_k    = str_replace(['v1.3.48', '1.3.48'], ['v1.3.52', '1.3.52'], $rm_k);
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
        $from = ['v1.3.48', '1.3.48'];
        $to   = ['v1.3.52', '1.3.52'];
        $title   = str_replace($from, $to, $title);
        $excerpt = str_replace($from, $to, $excerpt);
        $content = str_replace($from, $to, $content);
        $rm_t    = str_replace($from, $to, $rm_t);
        $rm_d    = str_replace($from, $to, $rm_d);
        $rm_k    = str_replace($from, $to, $rm_k);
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

// Sweep any remaining non-serialized postmeta with 1.3.48
global $wpdb;
$extra_meta = $wpdb->get_results("SELECT post_id, meta_key, meta_value FROM {$wpdb->postmeta} WHERE meta_value LIKE '%1.3.48%' AND meta_key NOT LIKE '_edit_%'");
foreach ($extra_meta as $r) {
    if (!is_serialized($r->meta_value)) {
        update_post_meta((int) $r->post_id, $r->meta_key, str_replace('1.3.48', '1.3.52', $r->meta_value));
        echo "FIXED_META post={$r->post_id} key={$r->meta_key}\n";
    }
}

// Final audit
$leftover_old = [];
$ul_leaks     = [];
$tech_leaks   = [];
$bad_tech     = [
    '/\bElectron\b/i', '/\bFFmpeg\b/i', '/\byt-dlp\b/i', '/\bSQLite\b/i',
    '/\bOpen API\b/i', '/\bHMAC\b/i', '/\bkey rotation\b/i', '/\bAES-256\b/i',
    '/\bCDP\b/', '/\bCORS\b/i', '/\byuv420p\b/i', '/\bSession Bridge\b/i',
    '/\bLoad unpacked\b/i', '/\bcookie\b/i', '/\bsafeStorage\b/i', '/\bWebView\b/i',
    '/\bbrand_offer\b/i', '/\bis_active\b/i', '/\bsoft-reconcile\b/i',
    '/\bAPI-first\b/i', '/\bdatatable\b/i',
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
    if (strpos($blob, '1.3.48') !== false) {
        $leftover_old[] = $rp->ID . ':' . $rp->post_name;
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
echo "LEFTOVER_1348=" . (empty($leftover_old) ? 'NONE' : implode(', ', $leftover_old)) . "\n";
echo "UL_OL_LI_LEAKS=" . (empty($ul_leaks) ? 'NONE' : implode(', ', $ul_leaks)) . "\n";
echo "TECH_LEAKS=" . (empty($tech_leaks) ? 'NONE' : implode(', ', $tech_leaks)) . "\n";

if (!empty($anchor_misses) || !empty($leftover_old) || !empty($ul_leaks) || !empty($tech_leaks)) {
    exit(3);
}

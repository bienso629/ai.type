<?php
/**
 * Update ai.type.vn Download page (ID 1682), Homepage (ID 57),
 * Feature pages, Guide posts, and RankMath SEO metadata to AI Type v1.3.60 (23/12/2026).
 *
 * Verified live Google Drive manifest (2026-12-23T02:41:45.888Z):
 * - Windows exe:    1uJpRTPqnmzjK2VgoXxdk-DfupmB3Q82B (v1.3.60, 447147274 bytes ~ 426 MB)
 * - Windows AppX:   1IEaMJAep9beW4peiM_8lE0E0CtgIPcTL (v1.3.60, 564309179 bytes ~ 538 MB)
 * - macOS dmg:      1lxmuPXjrSQNnG2SJFfUIIPX8e5OgGtzz (v1.3.57, 484875972 bytes ~ 462 MB)
 * - macOS zip:      1c-MYv9d3kwwwZ8E4bJUMmvlsuehxgkTk (v1.3.57, 484293524 bytes ~ 462 MB)
 * - Linux AppImage: 1tJGYawYVfsqwg4t7_VYb_VGDO2ELxMa8 (v1.3.60, 586094398 bytes ~ 559 MB)
 * - Linux deb:      1ac4vV3UfRMsAcJIMQmlbOaDT9z4gAbjQ (v1.3.60, 504601440 bytes ~ 481 MB)
 *
 * Rules enforced:
 * - Zero <ul>/<ol>/<li> tags
 * - Zero internal technology / implementation disclosures
 * - Label macOS accurately as v1.3.57 until v1.3.60 macOS build is uploaded
 * - Rebuild ai-type Markdown cache for every updated post
 */
if (!defined('ABSPATH')) {
    fwrite(STDERR, "Run via WP-CLI eval-file.\n");
    exit(1);
}

$backup_dir = '/opt/ai_agent/v1360';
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
file_put_contents($backup_dir . '/full_backup_before_v1360.json', json_encode($backup, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
echo "BACKUP_SAVED=" . count($backup) . "\n";

$download_content = <<<'HTML'
<!-- wp:flatsome/uxbuilder -->
[section label="Download AI Type" bg_color="rgb(250, 247, 242)" padding="52px"]

[row style="normal" v_align="middle" h_align="center" class="aitype-safe-row"]

[col span="12" span__sm="12" align="center"]

[ux_text font_size="0.88" text_align="center" class="aitype-eyebrow-box aitype-eyebrow-center"]

<p>Ấn bản mới nhất <strong>v1.3.60</strong> · Cập nhật 23/12/2026 · Bộ cài chính thức trực tiếp từ Google Drive</p>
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

<p>Bộ cài Windows v1.3.60 · 426 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản Windows (.exe)" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-win" link="https://drive.usercontent.google.com/download?id=1uJpRTPqnmzjK2VgoXxdk-DfupmB3Q82B&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Bản cài qua Microsoft Store (538 MB)" color="primary" style="link" size="small" class="aitype-dl-win-store" link="https://drive.usercontent.google.com/download?id=1IEaMJAep9beW4peiM_8lE0E0CtgIPcTL&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2905" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>macOS</strong></h3>
<p>Máy Mac chip Apple Silicon (M1–M4)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-mac"]

<p>Bộ cài macOS v1.3.57 · 462 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản macOS" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-mac" link="https://drive.usercontent.google.com/download?id=1lxmuPXjrSQNnG2SJFfUIIPX8e5OgGtzz&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói nén (.zip · 462 MB)" color="primary" style="link" size="small" class="aitype-dl-mac-zip" link="https://drive.usercontent.google.com/download?id=1c-MYv9d3kwwwZ8E4bJUMmvlsuehxgkTk&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2904" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>Linux (Ubuntu)</strong></h3>
<p>Ubuntu 20.04 trở lên (64-bit)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-linux"]

<p>Bộ cài Ubuntu v1.3.60 · 559 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản chạy trực tiếp" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-linux" link="https://drive.usercontent.google.com/download?id=1tJGYawYVfsqwg4t7_VYb_VGDO2ELxMa8&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói cài Ubuntu (.deb · 481 MB)" color="primary" style="link" size="small" class="aitype-dl-linux-deb" link="https://drive.usercontent.google.com/download?id=1ac4vV3UfRMsAcJIMQmlbOaDT9z4gAbjQ&export=download&confirm=t" target="_blank"]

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

<h3>Có gì mới trên AI Type v1.3.60?</h3>
<p><strong>Khóa phong cách nghệ thuật xuyên suốt trên Google Flow:</strong> Đính kèm ảnh mẫu phong cách toàn video để AI tự phân tích nét vẽ, bảng màu và ánh sáng, áp dụng đồng bộ từ đầu đến cuối cho từng nhân vật lẫn phân cảnh. Kết hợp đồng bộ tạo hình nhân vật, nối tiếp mạch khung hình cuối cảnh trước sang cảnh sau và tự động duyệt mượt mà hơn.</p>
<p><strong>Bảng theo dõi tác vụ tập trung &amp; Hủy tác vụ chủ động:</strong> Gom mọi công việc nền — từ săn xu hướng toàn kênh, tạo lịch đăng bài, viết nội dung SEO hàng loạt đến đẩy sản phẩm lên gian hàng riêng — về chung một bảng điều khiển ngay trên thanh công cụ, hiển thị rõ tiến độ và cho phép bấm dừng bất cứ lúc nào.</p>
<p><strong>Đăng bài viết AI thẳng lên gian hàng riêng &amp; Gọn kênh tên miền:</strong> Xuất bản trực tiếp bài viết từ trình soạn thảo AI sang mục Blog trên website gian hàng Affiliate đã kết nối, đồng thời khắc phục tình trạng trùng lặp kênh tên miền khi đồng bộ lịch đăng.</p>
<p><strong>Quét Shopee Affiliate êm ái &amp; Cảnh báo rõ ràng hơn:</strong> Điều chỉnh nhịp nghỉ hợp lý giữa các đợt quét cửa hàng giúp hạn chế gián đoạn, đồng thời thông báo cụ thể khi phiên xác minh Shopee hết hạn để bạn giữ nguyên tiến độ, nghỉ ngắn và tiếp tục đúng chỗ đang dở.</p>
[/ux_text]

[/col]
[col span="6" span__sm="12" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="26px 24px 18px 24px" class="aitype-info-col"]

[ux_text text_align="left"]

<h3>Lưu ý cài đặt nhanh &amp; Yêu cầu máy tính</h3>
<p><strong>Trên Windows 10 / 11:</strong> Mở tệp cài đặt vừa tải về và bấm tiếp theo hướng dẫn. Nếu Windows hiện cảnh báo bảo mật ứng dụng mới, chọn <em>More info</em> rồi bấm <em>Run anyway</em> để hoàn tất.</p>
<p><strong>Trên macOS (chip M1–M4):</strong> Mở bộ cài và kéo biểu tượng <strong>AI.Type</strong> vào thư mục <em>Applications</em>. Lần đầu khởi chạy, nhấp chuột phải chọn <em>Open</em> (hoặc cho phép mở trong phần <em>Privacy &amp; Security</em>). Hiện bộ cài macOS mới nhất là <strong>v1.3.57</strong> trong khi bản v1.3.60 đang được hoàn thiện.</p>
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
            'kèm trung tâm quản lý tiến trình chạy ngầm giúp bạn theo dõi các tác vụ nền dễ dàng ngay trên thanh công cụ.',
            'kèm bảng theo dõi tác vụ nền tập trung ngay trên thanh công cụ để quản lý tiến độ tạo lịch, viết bài SEO hàng loạt, săn xu hướng hay đẩy sản phẩm lên gian hàng và chủ động dừng khi cần.',
        ],
    ],
    3824 => [
        [
            'dựng ảnh phác thảo và video nhanh bằng Google Flow theo từng dự án riêng ngay trong Kho thư mục để sản xuất chuỗi video dài kỳ đều đặn.',
            'dựng ảnh phác thảo và video nhanh bằng Google Flow theo từng dự án riêng ngay trong Kho thư mục, đính kèm ảnh mẫu phong cách toàn video để AI tự phân tích và khóa đồng nhất nét vẽ xuyên suốt từng nhân vật lẫn phân cảnh, đồng thời nối tiếp mạch khung hình cuối cảnh trước sang cảnh sau.',
        ],
    ],
    3921 => [
        [
            'đồng thời dùng ngay <strong>Google Flow</strong> (đã bật sẵn mặc định và tự làm mới phiên đăng nhập liền mạch từ bản <strong>v1.3.52</strong>) để dựng ảnh phác thảo và video nhanh theo từng dự án riêng trong Kho thư mục.</p>',
            'đồng thời dùng ngay <strong>Google Flow</strong> (đã bật sẵn mặc định, tự làm mới phiên đăng nhập liền mạch và từ bản <strong>v1.3.60</strong> hỗ trợ đính kèm ảnh mẫu phong cách toàn video để AI tự phân tích, khóa đồng nhất nét vẽ từ đầu đến cuối kèm nối tiếp khung hình cuối giữa các phân cảnh) để dựng ảnh phác thảo và video nhanh theo từng dự án riêng trong Kho thư mục.</p>',
        ],
    ],
    3251 => [
        [
            'đẩy trọn bộ gian hàng sản phẩm lên đúng từng website bán hàng riêng chỉ bằng một nút bấm.',
            'đẩy trọn bộ gian hàng sản phẩm lẫn bài viết AI lên thẳng mục Blog của từng website bán hàng riêng chỉ bằng một nút bấm, theo dõi và hủy chủ động từng tác vụ trong bảng điều khiển chung mà không còn trùng lặp kênh tên miền.',
        ],
    ],
    3925 => [
        [
            'và quản lý quyền hiển thị từng phiên Livestream trên gian hàng ngay trong trung tâm tiến trình chạy ngầm.</p>',
            'và quản lý quyền hiển thị từng phiên Livestream trên gian hàng ngay trong bảng điều khiển tác vụ tập trung. Lên bản <strong>v1.3.60</strong>, bạn còn có thể xuất bản bài viết AI thẳng lên mục Blog của gian hàng riêng, chủ động bấm dừng tác vụ đẩy sản phẩm khi cần, tận hưởng nhịp nghỉ quét Shopee hợp lý hơn cùng thông báo rõ ràng nếu phiên xác minh hết hạn để giữ nguyên tiến độ.</p>',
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
        $title   = 'Tải xuống phần mềm AI Type v1.3.60 (Windows, macOS, Ubuntu)';
        $rm_t    = 'Tải xuống phần mềm AI Type v1.3.60 (Windows, macOS, Ubuntu)';
        $rm_d    = 'Tải bộ cài chính thức AI Type v1.3.60 cho Windows và Ubuntu (macOS hiện ở v1.3.57) trực tiếp từ Google Drive. Khóa phong cách nghệ thuật xuyên suốt trên Google Flow, theo dõi và hủy tác vụ nền tập trung, đăng bài viết AI lên gian hàng riêng và quét Shopee Affiliate ổn định hơn.';
        $rm_k    = str_replace(['v1.3.52', '1.3.52'], ['v1.3.60', '1.3.60'], $rm_k);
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
        $from = ['v1.3.52', '1.3.52'];
        $to   = ['v1.3.60', '1.3.60'];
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

// Sweep any remaining non-serialized postmeta with 1.3.52
global $wpdb;
$extra_meta = $wpdb->get_results("SELECT post_id, meta_key, meta_value FROM {$wpdb->postmeta} WHERE meta_value LIKE '%1.3.52%' AND meta_key NOT LIKE '_edit_%'");
foreach ($extra_meta as $r) {
    if (!is_serialized($r->meta_value)) {
        update_post_meta((int) $r->post_id, $r->meta_key, str_replace('1.3.52', '1.3.60', $r->meta_value));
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
    '/\bAPI-first\b/i', '/\bdatatable\b/i', '/\bX-Sync-Key\b/i',
    '/\bstyleDescription\b/i', '/\btemporal lock\b/i',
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
    if (strpos($blob, '1.3.52') !== false) {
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
echo "LEFTOVER_1352=" . (empty($leftover_old) ? 'NONE' : implode(', ', $leftover_old)) . "\n";
echo "UL_OL_LI_LEAKS=" . (empty($ul_leaks) ? 'NONE' : implode(', ', $ul_leaks)) . "\n";
echo "TECH_LEAKS=" . (empty($tech_leaks) ? 'NONE' : implode(', ', $tech_leaks)) . "\n";

if (!empty($anchor_misses) || !empty($leftover_old) || !empty($ul_leaks) || !empty($tech_leaks)) {
    exit(3);
}

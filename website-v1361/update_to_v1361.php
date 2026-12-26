<?php
/**
 * Update ai.type.vn Download page (ID 1682), Homepage (ID 57),
 * Feature pages, Guide posts, RankMath SEO metadata, Markdown cache,
 * and flush Redis + HTML full-page cache to AI Type v1.3.61 (23/12/2026).
 *
 * Verified live Google Drive manifest (2026-12-23T12:14:50.677Z):
 * - All 6 installers across Windows, macOS, and Ubuntu are v1.3.61.
 * - Windows exe:    1kmWoKLEiXoM-lSu9JkQFkLhZ2Zudi8gL (v1.3.61, 447151018 bytes ~ 426 MB)
 * - Windows AppX:   1b5s4FtGRUQ2VGxixKhh6H7lPv_wUDH2M (v1.3.61, 564334233 bytes ~ 538 MB)
 * - macOS dmg:      1EKwHwCjIX6mzCs60SuA8fKf2Hd1SWv94 (v1.3.61, 484925893 bytes ~ 462 MB)
 * - macOS zip:      1097vCdgXtMHEiXOJVMFRTzBJ2pTZazks (v1.3.61, 484325695 bytes ~ 462 MB)
 * - Linux AppImage: 1BvenxKXITI6nJZWvs3-7hvfqQ1flYOvB (v1.3.61, 586112649 bytes ~ 559 MB)
 * - Linux deb:      1BISQ8I_yKaf-ZSZ601K2XZzNHQDrpt9F (v1.3.61, 504589968 bytes ~ 481 MB)
 *
 * Rules enforced:
 * - Zero <ul>/<ol>/<li> tags
 * - Zero internal technology / implementation disclosures
 * - Rebuild ai-type Markdown cache for every updated post/page
 * - Flush Redis FPC + HTML full-page cache completely
 */
if (!defined('ABSPATH')) {
    fwrite(STDERR, "Run via WP-CLI eval-file.\n");
    exit(1);
}

$backup_dir = '/opt/ai_agent/v1361';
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
file_put_contents($backup_dir . '/full_backup_before_v1361.json', json_encode($backup, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
echo "BACKUP_SAVED=" . count($backup) . "\n";

$download_content = <<<'HTML'
<!-- wp:flatsome/uxbuilder -->
[section label="Download AI Type" bg_color="rgb(250, 247, 242)" padding="52px"]

[row style="normal" v_align="middle" h_align="center" class="aitype-safe-row"]

[col span="12" span__sm="12" align="center"]

[ux_text font_size="0.88" text_align="center" class="aitype-eyebrow-box aitype-eyebrow-center"]

<p>Ấn bản mới nhất <strong>v1.3.61</strong> · Cập nhật 23/12/2026 · Bộ cài chính thức trực tiếp từ Google Drive</p>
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

<p>Bộ cài Windows v1.3.61 · 426 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản Windows (.exe)" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-win" link="https://drive.usercontent.google.com/download?id=1kmWoKLEiXoM-lSu9JkQFkLhZ2Zudi8gL&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Bản cài qua Microsoft Store (538 MB)" color="primary" style="link" size="small" class="aitype-dl-win-store" link="https://drive.usercontent.google.com/download?id=1b5s4FtGRUQ2VGxixKhh6H7lPv_wUDH2M&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2905" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>macOS</strong></h3>
<p>Máy Mac chip Apple Silicon (M1–M4)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-mac"]

<p>Bộ cài macOS v1.3.61 · 462 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản macOS" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-mac" link="https://drive.usercontent.google.com/download?id=1EKwHwCjIX6mzCs60SuA8fKf2Hd1SWv94&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói nén (.zip · 462 MB)" color="primary" style="link" size="small" class="aitype-dl-mac-zip" link="https://drive.usercontent.google.com/download?id=1097vCdgXtMHEiXOJVMFRTzBJ2pTZazks&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2904" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>Linux (Ubuntu)</strong></h3>
<p>Ubuntu 20.04 trở lên (64-bit)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-linux"]

<p>Bộ cài Ubuntu v1.3.61 · 559 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản chạy trực tiếp" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-linux" link="https://drive.usercontent.google.com/download?id=1BvenxKXITI6nJZWvs3-7hvfqQ1flYOvB&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói cài Ubuntu (.deb · 481 MB)" color="primary" style="link" size="small" class="aitype-dl-linux-deb" link="https://drive.usercontent.google.com/download?id=1BISQ8I_yKaf-ZSZ601K2XZzNHQDrpt9F&export=download&confirm=t" target="_blank"]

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

<h3>Có gì mới trên AI Type v1.3.61?</h3>
<p><strong>AI phân tích &amp; tách cảnh từ nhiều video cùng lúc:</strong> Trong phòng dựng video trực quan, AI tự động đọc nội dung, bóc tách các phân cảnh tự nhiên từ một hoặc nhiều video nguồn theo yêu cầu sắp xếp riêng rồi lắp ráp mượt mà vào dòng thời gian, kèm hỗ trợ tải lên nhiều tệp một lượt.</p>
<p><strong>Chia sẻ bối cảnh 3D trực tiếp lên 3d.type.vn:</strong> Xuất bản và cập nhật không gian 3D tương tác ngay trong ứng dụng lên <strong>3d.type.vn</strong> với tùy chọn <em>Công khai</em> hoặc <em>Không công khai</em>, lấy sẵn đường dẫn chia sẻ và mã nhúng chỉ trong một thao tác.</p>
<p><strong>Ghim bài viết &amp; Cải thiện Kho lưu trữ:</strong> Bổ sung thao tác ghim bài quan trọng lên đầu danh sách và hoàn thiện khả năng đánh dấu hoàn thành giúp quản lý khối lượng lớn bài viết gọn gàng, rõ ràng hơn.</p>
<p><strong>Tải video đa nền tảng ổn định hơn &amp; Đồng bộ trọn bộ 3 hệ điều hành:</strong> Nâng cao khả năng xử lý các nguồn video yêu cầu quyền truy cập, đồng thời phát hành đồng nhất bộ cài <strong>v1.3.61</strong> cho cả <strong>Windows</strong>, <strong>macOS (Apple Silicon)</strong> và <strong>Ubuntu / Linux</strong> cùng toàn bộ cải tiến Google Flow, bảng theo dõi tác vụ nền và Affiliate Shopee từ bản trước.</p>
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
    3824 => [
        [
            'đồng thời nối tiếp mạch khung hình cuối cảnh trước sang cảnh sau.',
            'nối tiếp mạch khung hình cuối cảnh trước sang cảnh sau, hỗ trợ tải lên nhiều tệp một lượt và để AI tự phân tích, tách cảnh từ nhiều video nguồn rồi sắp xếp thẳng lên dòng thời gian.',
        ],
    ],
    3921 => [
        [
            'Đưa tất cả cảnh quay vào dòng thời gian dựng phim, tự động khớp giọng đọc tiếng Việt theo độ dài từng phân cảnh, chèn nhạc nền, bật phụ đề đẹp mắt và thu phóng xem trước cực mượt.</p>',
            'Đưa tất cả cảnh quay vào dòng thời gian dựng phim (từ bản <strong>v1.3.61</strong> hỗ trợ tải lên nhiều tệp cùng lúc và để AI tự động phân tích, tách cảnh từ nhiều video nguồn theo yêu cầu sắp xếp riêng), tự động khớp giọng đọc tiếng Việt theo độ dài từng phân cảnh, chèn nhạc nền, bật phụ đề đẹp mắt và thu phóng xem trước cực mượt.</p>',
        ],
    ],
    3251 => [
        [
            'Không gian tạo hình nhân vật đồng nhất và sắp đặt bối cảnh 3D trực quan dành cho nhà sáng tạo nội dung và đội ngũ sản xuất video chuyên nghiệp.',
            'Không gian tạo hình nhân vật đồng nhất, sắp đặt bối cảnh 3D trực quan và chia sẻ trực tiếp lên <strong>3d.type.vn</strong> (tùy chọn <em>Công khai</em> hoặc <em>Không công khai</em> kèm đường dẫn và mã nhúng) dành cho nhà sáng tạo nội dung và đội ngũ sản xuất video chuyên nghiệp.',
        ],
    ],
    3825 => [
        [
            'Dán đường dẫn kênh hoặc danh sách liên kết YouTube, TikTok, Facebook trên thanh quét tinh gọn mới để tổng hợp danh sách và tải song song tốc độ cao ngay về máy.',
            'Dán đường dẫn kênh hoặc danh sách liên kết YouTube, TikTok, Facebook trên thanh quét tinh gọn mới để tổng hợp danh sách và tải song song tốc độ cao, ổn định hơn cả với những nguồn yêu cầu xác thực truy cập ngay về máy.',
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
        $title   = 'Tải xuống phần mềm AI Type v1.3.61 (Windows, macOS, Ubuntu)';
        $rm_t    = 'Tải xuống phần mềm AI Type v1.3.61 (Windows, macOS, Ubuntu)';
        $rm_d    = 'Tải bộ cài chính thức AI Type v1.3.61 đồng bộ cho Windows, macOS và Ubuntu trực tiếp từ Google Drive. AI tự phân tích và tách cảnh nhiều video, tải lên nhiều tệp một lượt, chia sẻ bối cảnh 3D lên 3d.type.vn, ghim bài trong Kho lưu trữ và tải video đa nền tảng ổn định hơn.';
        $rm_k    = str_replace(['v1.3.60', '1.3.60'], ['v1.3.61', '1.3.61'], $rm_k);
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
        $from = ['v1.3.60', '1.3.60'];
        $to   = ['v1.3.61', '1.3.61'];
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

        if (function_exists('clbntb_update_post_cache')) {
            clbntb_update_post_cache($id, get_post($id), true);
        }
        $updated_ids[] = $id;
        echo "UPDATED [{$id}] ({$p->post_type}) {$p->post_name}\n";
    }
}

// Sweep any remaining non-serialized postmeta with 1.3.60
global $wpdb;
$extra_meta = $wpdb->get_results("SELECT post_id, meta_key, meta_value FROM {$wpdb->postmeta} WHERE meta_value LIKE '%1.3.60%' AND meta_key NOT LIKE '_edit_%'");
foreach ($extra_meta as $r) {
    if (!is_serialized($r->meta_value)) {
        update_post_meta((int) $r->post_id, $r->meta_key, str_replace('1.3.60', '1.3.61', $r->meta_value));
        echo "FIXED_META post={$r->post_id} key={$r->meta_key}\n";
    }
}

// Flush Redis FPC + HTML cache completely so no stale v1.3.60/v1.3.57 pages remain
$redis_deleted = 0;
if (class_exists('CLBNTB_Redis')) {
    $redis = CLBNTB_Redis::instance();
    if ($redis->is_available()) {
        $redis_deleted = (int) $redis->flush_all();
    }
}
$html_dir = wp_upload_dir()['basedir'] . '/ai-type-cache/html';
$html_removed = 0;
if (is_dir($html_dir)) {
    foreach (glob($html_dir . '/*') ?: [] as $f) {
        if (is_file($f) && unlink($f)) {
            $html_removed++;
        }
    }
}
echo "REDIS_DELETED={$redis_deleted}\n";
echo "HTML_FILES_REMOVED={$html_removed}\n";

// Final audit
$leftover_old = [];
$old_drive    = [];
$ul_leaks     = [];
$tech_leaks   = [];
$bad_drive_ids = [
    '1uJpRTPqnmzjK2VgoXxdk-DfupmB3Q82B',
    '1IEaMJAep9beW4peiM_8lE0E0CtgIPcTL',
    '1lxmuPXjrSQNnG2SJFfUIIPX8e5OgGtzz',
    '1c-MYv9d3kwwwZ8E4bJUMmvlsuehxgkTk',
    '1tJGYawYVfsqwg4t7_VYb_VGDO2ELxMa8',
    '1ac4vV3UfRMsAcJIMQmlbOaDT9z4gAbjQ',
];
$bad_tech = [
    '/\bElectron\b/i', '/\bFFmpeg\b/i', '/\byt-dlp\b/i', '/\bSQLite\b/i',
    '/\bOpen API\b/i', '/\bHMAC\b/i', '/\bkey rotation\b/i', '/\bAES-256\b/i',
    '/\bCDP\b/', '/\bCORS\b/i', '/\byuv420p\b/i', '/\bSession Bridge\b/i',
    '/\bLoad unpacked\b/i', '/\bcookie\b/i', '/\bsafeStorage\b/i', '/\bWebView\b/i',
    '/\bbrand_offer\b/i', '/\bis_active\b/i', '/\bsoft-reconcile\b/i',
    '/\bAPI-first\b/i', '/\bdatatable\b/i', '/\bX-Sync-Key\b/i',
    '/\bstyleDescription\b/i', '/\btemporal lock\b/i', '/\bswarm\b/i',
    '/\biframe\b/i', '/\bGemini\b/i',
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
    if (preg_match('/1\.3\.(?!61\b)\d+/', $blob)) {
        $leftover_old[] = $rp->ID . ':' . $rp->post_name;
    }
    foreach ($bad_drive_ids as $did) {
        if (strpos($blob, $did) !== false) {
            $old_drive[] = $rp->ID . ':' . $did;
        }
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
echo "LEFTOVER_NON_1361=" . (empty($leftover_old) ? 'NONE' : implode(', ', $leftover_old)) . "\n";
echo "OLD_DRIVE_IDS=" . (empty($old_drive) ? 'NONE' : implode(', ', $old_drive)) . "\n";
echo "UL_OL_LI_LEAKS=" . (empty($ul_leaks) ? 'NONE' : implode(', ', $ul_leaks)) . "\n";
echo "TECH_LEAKS=" . (empty($tech_leaks) ? 'NONE' : implode(', ', $tech_leaks)) . "\n";

if (!empty($anchor_misses) || !empty($leftover_old) || !empty($old_drive) || !empty($ul_leaks) || !empty($tech_leaks)) {
    exit(3);
}

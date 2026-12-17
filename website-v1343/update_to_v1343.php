<?php
/**
 * Update ai.type.vn Download page (ID 1682), Homepage (ID 57),
 * Feature pages, Guide posts, and SEO metadata to AI Type v1.3.43 (17/12/2026).
 *
 * Live Google Drive manifest (2026-12-17):
 * - Windows exe:  1BCNpkyIJcM5fPqtM01uZ9zgvgvFxTkN8 (AI.Type Setup 1.3.43.exe)
 * - Windows AppX: 1qKj-IyPhOvdTTQk1xudp0hUwv9T_yJzf (AI.Type-1.3.43-x64-MicrosoftStore.appx)
 * - macOS dmg:    12CRCunE24syIF6qxJM5suYOu5xzZDbDb (AI.Type-1.3.43-arm64.dmg)
 * - macOS zip:    1xr49n3R322WpKVZkpn3VOIvBOWXIaTp2 (AI.Type-1.3.43-arm64-mac.zip)
 * - Linux direct: 1LqQM68Iog5QUBthoWuhe_i2qaij8ntTD (AI.Type-1.3.43.AppImage)
 * - Linux deb:    1k6sD1Hi0A_WSPKi_8-vQxg2Nin2oPod9 (typing_1.3.43_amd64.deb)
 */
if (!defined('ABSPATH')) {
    fwrite(STDERR, "Run via WP-CLI eval-file.\n");
    exit(1);
}

$backup_dir = '/opt/ai_agent/v1343';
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
file_put_contents($backup_dir . '/full_backup_before_v1343.json', json_encode($backup, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
echo "BACKUP_SAVED=" . count($backup) . "\n";

$download_content = <<<'HTML'
<!-- wp:flatsome/uxbuilder -->
[section label="Download AI Type" bg_color="rgb(250, 247, 242)" padding="52px"]

[row style="normal" v_align="middle" h_align="center" class="aitype-safe-row"]

[col span="12" span__sm="12" align="center"]

[ux_text font_size="0.88" text_align="center" class="aitype-eyebrow-box aitype-eyebrow-center"]

<p>Ấn bản mới nhất <strong>v1.3.43</strong> · Cập nhật 17/12/2026 · Bộ cài chính thức trực tiếp từ Google Drive</p>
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

<p>Bộ cài Windows v1.3.43 · 426 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản Windows (.exe)" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-win" link="https://drive.usercontent.google.com/download?id=1BCNpkyIJcM5fPqtM01uZ9zgvgvFxTkN8&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Bản cài qua Microsoft Store (538 MB)" color="primary" style="link" size="small" class="aitype-dl-win-store" link="https://drive.usercontent.google.com/download?id=1qKj-IyPhOvdTTQk1xudp0hUwv9T_yJzf&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2905" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>macOS</strong></h3>
<p>Máy Mac chip Apple Silicon (M1–M4)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-mac"]

<p>Bộ cài macOS v1.3.43 · 462 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản macOS" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-mac" link="https://drive.usercontent.google.com/download?id=12CRCunE24syIF6qxJM5suYOu5xzZDbDb&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói nén (.zip · 462 MB)" color="primary" style="link" size="small" class="aitype-dl-mac-zip" link="https://drive.usercontent.google.com/download?id=1xr49n3R322WpKVZkpn3VOIvBOWXIaTp2&export=download&confirm=t" target="_blank"]

[/col_inner]

[col_inner span="4" span__sm="12" align="center" bg_color="rgb(255, 253, 249)" bg_radius="12" padding="28px 20px 24px 20px" class="aitype-dl-col"]

[featured_box img="2904" inline_svg="0" pos="center"]

[ux_text text_align="center"]

<h3><strong>Linux (Ubuntu)</strong></h3>
<p>Ubuntu 20.04 trở lên (64-bit)</p>
[/ux_text]
[ux_text font_size="0.85" text_align="center" text_color="#726A60" class="aitype-dl-meta-linux"]

<p>Bộ cài Ubuntu v1.3.43 · 558 MB</p>
[/ux_text]

[/featured_box]

[button text="Tải bản chạy trực tiếp" color="primary" radius="8" expand="true" icon="icon-angle-down" class="aitype-dl-linux" link="https://drive.usercontent.google.com/download?id=1LqQM68Iog5QUBthoWuhe_i2qaij8ntTD&export=download&confirm=t" target="_blank"]

[gap height="6px"]

[button text="Hoặc tải gói cài Ubuntu (.deb · 481 MB)" color="primary" style="link" size="small" class="aitype-dl-linux-deb" link="https://drive.usercontent.google.com/download?id=1k6sD1Hi0A_WSPKi_8-vQxg2Nin2oPod9&export=download&confirm=t" target="_blank"]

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

<h3>Có gì mới trên AI Type v1.3.43?</h3>
<p><strong>Chuẩn hóa trải nghiệm &amp; Cỡ chữ 15px thoáng mắt trên AI Writer:</strong> Tối ưu toàn bộ không gian viết bài SEO, dàn ý, khối tài liệu, ô nhập tác vụ và trình soạn thảo về cỡ chữ 15px kèm độ giãn dòng 1.5 chuẩn mực giúp mắt luôn dễ chịu, không mỏi khi sáng tạo nội dung dài hàng giờ liền.</p>
<p><strong>Thêm chế độ "Viết thành 1 câu chuyện hay hơn" từ video YouTube:</strong> Bổ sung chế độ chuyển thể mới giúp AI tái hiện toàn bộ nhân vật, hội thoại và diễn biến trong video thành một câu chuyện kể hấp dẫn, sâu sắc và truyền cảm hứng.</p>
<p><strong>Đồng bộ quy chuẩn giao diện hộp thoại (Dialog Themes):</strong> Chuẩn hóa đồng nhất bố cục, nút bấm và màu nền cho hộp thoại Tìm ảnh/video, Tạo video hàng loạt, Tùy chỉnh prompt và Viết bài YouTube AI.</p>
<p><strong>Bảo mật OTP 2 lớp, Google Flow đa tỷ lệ &amp; Affiliate Shopee &amp; Lazada:</strong> Bảo vệ tài khoản đăng nhập qua Email OTP, dựng phác thảo và video nhanh qua Google Flow tự xác nhận chất lượng, khóa giọng nhân vật và đồng bộ gian hàng chuẩn xác lên từng website.</p>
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
        $title   = 'Tải xuống phần mềm AI Type v1.3.43 (Windows, macOS, Ubuntu)';
        $rm_t    = 'Tải xuống phần mềm AI Type v1.3.43 (Windows, macOS, Ubuntu)';
        $rm_d    = 'Tải bộ cài chính thức AI Type v1.3.43 cho Windows, macOS và Ubuntu trực tiếp từ Google Drive. Trải nghiệm viết bài SEO với font chữ 15px chuẩn mực, chế độ kể chuyện video YouTube, bảo mật đăng nhập OTP và Google Flow đa tỷ lệ.';
        $rm_k    = str_replace(['v1.3.39', '1.3.39', 'v1.3.40', '1.3.40'], ['v1.3.43', '1.3.43', 'v1.3.43', '1.3.43'], $rm_k);
    } else {
        $title   = str_replace(['v1.3.39', '1.3.39', 'v1.3.40', '1.3.40'], ['v1.3.43', '1.3.43', 'v1.3.43', '1.3.43'], $title);
        $excerpt = str_replace(['v1.3.39', '1.3.39', 'v1.3.40', '1.3.40'], ['v1.3.43', '1.3.43', 'v1.3.43', '1.3.43'], $excerpt);
        $content = str_replace(['v1.3.39', '1.3.39', 'v1.3.40', '1.3.40'], ['v1.3.43', '1.3.43', 'v1.3.43', '1.3.43'], $content);
        $rm_t    = str_replace(['v1.3.39', '1.3.39', 'v1.3.40', '1.3.40'], ['v1.3.43', '1.3.43', 'v1.3.43', '1.3.43'], $rm_t);
        $rm_d    = str_replace(['v1.3.39', '1.3.39', 'v1.3.40', '1.3.40'], ['v1.3.43', '1.3.43', 'v1.3.43', '1.3.43'], $rm_d);
        $rm_k    = str_replace(['v1.3.39', '1.3.39', 'v1.3.40', '1.3.40'], ['v1.3.43', '1.3.43', 'v1.3.43', '1.3.43'], $rm_k);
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

// Sweep any remaining non-serialized postmeta with 1.3.39 or 1.3.40
global $wpdb;
$extra_meta = $wpdb->get_results("SELECT post_id, meta_key, meta_value FROM {$wpdb->postmeta} WHERE (meta_value LIKE '%1.3.39%' OR meta_value LIKE '%1.3.40%') AND meta_key NOT LIKE '_edit_%'");
foreach ($extra_meta as $r) {
    if (!is_serialized($r->meta_value)) {
        $nv = str_replace(['1.3.39', '1.3.40'], '1.3.43', $r->meta_value);
        update_post_meta((int) $r->post_id, $r->meta_key, $nv);
        echo "FIXED_META post={$r->post_id} key={$r->meta_key}\n";
    }
}

echo "\n=== SUMMARY ===\n";
echo "UPDATED_COUNT=" . count($updated_ids) . "\n";

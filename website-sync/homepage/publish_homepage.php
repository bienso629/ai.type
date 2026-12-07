<?php
/**
 * Cap nhat Trang chu (Page ID 57) + Site Tagline + RankMath SEO + Flatsome Custom CSS
 * Chay bang: wp --path=/var/www/vhosts/ai.type.vn/httpdocs --allow-root eval-file /opt/ai_agent/homepage/publish_homepage.php
 */

$html_path = __DIR__ . '/page_57_homepage.html';
if (!file_exists($html_path)) {
    fwrite(STDERR, "Khong tim thay file trang chu: {$html_path}\n");
    exit(1);
}

$content = trim(file_get_contents($html_path));
$page_id = 57;

$existing = get_post($page_id);
if (!$existing || $existing->post_type !== 'page') {
    fwrite(STDERR, "Khong tim thay Page ID {$page_id}\n");
    exit(1);
}

kses_remove_filters();

$updated = wp_update_post(wp_slash([
    'ID'           => $page_id,
    'post_title'   => 'AI Type - Phần mềm Desktop AI Studio cho Nội dung, Ảnh, Video và SEO',
    'post_content' => $content,
    'post_status'  => 'publish',
]), true);

kses_init_filters();

if (is_wp_error($updated)) {
    fwrite(STDERR, "Loi cap nhat trang chu: " . $updated->get_error_message() . "\n");
    exit(1);
}

// Cap nhat tagline toan site
update_option('blogdescription', 'Phần mềm Desktop AI Studio viết bài SEO, tạo ảnh, giọng đọc, dựng video AI và tự động hóa');

// Cap nhat RankMath SEO cho Trang chu
update_post_meta($page_id, 'rank_math_title', 'AI Type v1.3.25 - Phần mềm Desktop AI Studio cho Nội dung, Ảnh, Video & SEO');
update_post_meta($page_id, 'rank_math_description', 'AI Type v1.3.25 chạy trên Windows, macOS và Ubuntu: viết bài SEO, tạo và sửa ảnh AI, Chat AI miễn phí, giọng đọc OmniVoice, dựng video AI đa model, hoạt hình theo ảnh mẫu và Chatbot.');
update_post_meta($page_id, 'rank_math_focus_keyword', 'AI Type,phần mềm AI Type,Desktop AI Studio,công cụ tạo content AI');

// 1. CSS bang gia gon gang
$css_marker_start = '/* AITYPE_PRICING_CLEAN_START */';
$css_marker_end   = '/* AITYPE_PRICING_CLEAN_END */';
$pricing_css = $css_marker_start
    . '.pricing-table .title{padding:.55em 14px}'
    . '.pricing-table .items{padding:10px 14px}'
    . '.pricing-table .items>div{padding:8px 0}'
    . '.pricing-table .bullet-item{display:flex;align-items:center;justify-content:center;gap:6px;line-height:1.45;font-size:.94em}'
    . '.pricing-table .bullet-more-info{margin-left:0;flex-shrink:0}'
    . '.pricing-table .items .button:last-child{margin:22px 0 6px}'
    . $css_marker_end;

// 2. CSS ul li gon khong bullet
$ul_marker_start = '/* AITYPE_CLEAN_UL_START */';
$ul_marker_end   = '/* AITYPE_CLEAN_UL_END */';
$ul_css = $ul_marker_start
    . '#main .section-content ul:not([class]),#main .entry-content ul:not([class]):not([style]){list-style:none;margin:0 0 14px;padding-left:0}'
    . '#main .section-content ul:not([class])>li,#main .entry-content ul:not([class]):not([style])>li{list-style:none;margin:0;padding:6px 0;border-bottom:1px solid #f1f5f9;line-height:1.55}'
    . '#main .section-content ul:not([class])>li:last-child,#main .entry-content ul:not([class]):not([style])>li:last-child{border-bottom:none}'
    . '#main .section-content ul:not([class])>li>p,#main .entry-content ul:not([class]):not([style])>li>p{margin:0}'
    . '#main .row-collapse>.col:first-child ul:not([class]){padding-right:18px}'
    . '#main .entry-content ul:not([class]):not([style]) ul{list-style:none;margin:4px 0 0;padding-left:16px}'
    . '#main .entry-content ul:not([class]):not([style]) ul>li{list-style:none;margin:0;padding:3px 0;border-bottom:none}'
    . '#main .entry-content ul:not([class]):not([style]) ul>li>p{margin:0}'
    . $ul_marker_end;

// 3. CSS he thong giao dien Trang chu & Trang Download v1.3.22 (100% tuong thich Flatsome shortcodes)
$ui_marker_start = '/* AITYPE_V1322_UI_START */';
$ui_marker_end   = '/* AITYPE_V1322_UI_END */';
$ui_css = $ui_marker_start
    . '.aitype-eyebrow-box p{display:inline-block;padding:5px 13px;border-radius:999px;background:#f5f3ff;border:1px solid #ddd6fe;color:#5b21b6;margin:0 0 8px;line-height:1.35}'
    . '.aitype-eyebrow-center{text-align:center}'
    . '.aitype-hero-h1 .section-title-main,.aitype-hero-h1 h1{text-transform:none!important;font-size:30px!important;line-height:1.25!important;font-weight:700!important;color:#0f172a!important;padding-bottom:0!important;letter-spacing:-0.015em}'
    . '@media(max-width:549px){.aitype-hero-h1 .section-title-main,.aitype-hero-h1 h1{font-size:24px!important}}'
    . '.aitype-hero-sub p{margin:10px 0 0;line-height:1.5}'
    . '.aitype-ui-shot{border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 14px 32px -14px rgba(15,23,42,.2)}'
    . '.aitype-ui-shot img{display:block;width:100%;height:auto}'
    . '.aitype-fcard-col>.col-inner{border:1px solid #e2e8f0;transition:border-color .18s ease,box-shadow .18s ease,transform .18s ease}'
    . '.aitype-fcard-col>.col-inner:hover{border-color:#c4b5fd;box-shadow:0 10px 24px -12px rgba(109,40,217,.22);transform:translateY(-2px)}'
    . '.aitype-fcard-col .icon-box-text h5{text-transform:none!important;font-size:15px;font-weight:700;color:#0f172a;margin:8px 0 6px;line-height:1.35}'
    . '.aitype-tier p{display:inline-block;margin:0 0 8px!important;padding:2px 9px;border-radius:999px;font-weight:600;line-height:1.4}'
    . '.aitype-tier-free p{background:#ecfdf5;color:#047857;border:1px solid #a7f3d0}'
    . '.aitype-tier-pro p{background:#f5f3ff;color:#6d28d9;border:1px solid #ddd6fe}'
    . '.aitype-tier-ext p{background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe}'
    . '.aitype-dl-col>.col-inner,.aitype-info-col>.col-inner{border:1px solid #e2e8f0}'
    . '.aitype-info-col h3{text-transform:none!important;font-size:17px;font-weight:700;color:#0f172a;margin:0 0 10px}'
    . '.aitype-info-col code{background:#e2e8f0;color:#0f172a;padding:1px 6px;border-radius:5px;font-size:12.5px}'
    . $ui_marker_end;

$current_css = (string) get_theme_mod('html_custom_css', '');

$blocks = [
    [$css_marker_start, $css_marker_end, $pricing_css],
    [$ul_marker_start,  $ul_marker_end,  $ul_css],
    [$ui_marker_start,  $ui_marker_end,  $ui_css],
];

$new_css = $current_css;
foreach ($blocks as [$start, $end, $snippet]) {
    $pattern = '/' . preg_quote($start, '/') . '.*?' . preg_quote($end, '/') . '/s';
    if (preg_match($pattern, $new_css)) {
        $new_css = preg_replace($pattern, $snippet, $new_css);
    } else {
        $new_css = rtrim($new_css) . "\n" . $snippet;
    }
}

set_theme_mod('html_custom_css', $new_css);

echo json_encode([
    'post_id'         => $page_id,
    'post_title'      => get_the_title($page_id),
    'post_name'       => get_post_field('post_name', $page_id),
    'blogdescription' => get_option('blogdescription'),
    'permalink'       => home_url('/'),
    'content_bytes'   => strlen(get_post_field('post_content', $page_id)),
    'custom_css_len'  => strlen($new_css),
], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";

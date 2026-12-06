<?php
/**
 * Cap nhat Trang chu (Page ID 57) + Site Tagline + RankMath SEO + Flatsome Pricing Table CSS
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
    'post_title'   => 'AI Type - Desktop AI Studio tạo bài viết, hình ảnh, giọng đọc và video AI',
    'post_content' => $content,
    'post_status'  => 'publish',
]), true);

kses_init_filters();

if (is_wp_error($updated)) {
    fwrite(STDERR, "Loi cap nhat trang chu: " . $updated->get_error_message() . "\n");
    exit(1);
}

// Cap nhat tagline toan site
update_option('blogdescription', 'Desktop AI Studio trọn gói viết bài SEO, tạo ảnh, giọng đọc, video AI và tự động hóa');

// Cap nhat RankMath SEO cho Trang chu
update_post_meta($page_id, 'rank_math_title', 'AI Type v1.3.19 - Desktop AI Studio tạo bài viết, hình ảnh, giọng đọc và video AI');
update_post_meta($page_id, 'rank_math_description', 'AI Type v1.3.19 là ứng dụng Desktop AI Studio cho Windows, macOS và Ubuntu: viết bài SEO, chỉnh sửa ảnh AI, giọng đọc OmniVoice, dựng video AI đa model, Chatbot RAG và Affiliate.');
update_post_meta($page_id, 'rank_math_focus_keyword', 'AI Type,Desktop AI Studio,công cụ tạo content AI');

// Bo sung CSS giam padding qua rong tren bang gia (.pricing-table .items mac dinh 15% moi ben)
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

$current_css = (string) get_theme_mod('html_custom_css', '');
$pattern = '/' . preg_quote($css_marker_start, '/') . '.*?' . preg_quote($css_marker_end, '/') . '/s';
if (preg_match($pattern, $current_css)) {
    $new_css = preg_replace($pattern, $pricing_css, $current_css);
} else {
    $new_css = rtrim($current_css) . "\n" . $pricing_css;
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

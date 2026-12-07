<?php
/**
 * Dong bo trang /download (Page ID 1682) + RankMath SEO
 * Chay bang: wp --path=/var/www/vhosts/ai.type.vn/httpdocs --allow-root eval-file /opt/ai_agent/download/publish_download.php
 */

$html_path = __DIR__ . '/page_1682_download.html';
if (!file_exists($html_path)) {
    fwrite(STDERR, "Khong tim thay file: {$html_path}\n");
    exit(1);
}

$content = trim(file_get_contents($html_path));
$page_id = 1682;

$existing = get_post($page_id);
if (!$existing || $existing->post_type !== 'page') {
    fwrite(STDERR, "Khong tim thay Page ID {$page_id}\n");
    exit(1);
}

kses_remove_filters();

$updated = wp_update_post(wp_slash([
    'ID'           => $page_id,
    'post_title'   => 'Tải xuống phần mềm AI Type v1.3.25 (Windows, macOS, Ubuntu)',
    'post_content' => $content,
    'post_status'  => 'publish',
]), true);

kses_init_filters();

if (is_wp_error($updated)) {
    fwrite(STDERR, "Loi cap nhat trang download: " . $updated->get_error_message() . "\n");
    exit(1);
}

update_post_meta($page_id, 'rank_math_title', 'Tải xuống phần mềm AI Type v1.3.25 (Windows, macOS, Ubuntu)');
update_post_meta($page_id, 'rank_math_description', 'Tải bộ cài chính thức phần mềm AI Type v1.3.25 cho Windows (.exe, Microsoft Store .appx), macOS Apple Silicon (.dmg, .zip) và Linux Ubuntu (.AppImage, .deb) trực tiếp từ Google Drive.');
update_post_meta($page_id, 'rank_math_focus_keyword', 'tải phần mềm AI Type,download AI Type,AI Type v1.3.25');

delete_transient('aitype_gdrive_downloads_v1');

echo json_encode([
    'post_id'       => $page_id,
    'post_title'    => get_the_title($page_id),
    'post_name'     => get_post_field('post_name', $page_id),
    'permalink'     => get_permalink($page_id),
    'content_bytes' => strlen(get_post_field('post_content', $page_id)),
], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";

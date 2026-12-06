<?php
/**
 * Dong bo 6 bai viet nen tang Dot 1 len WordPress ai.type.vn
 * Chay bang: wp --path=/var/www/vhosts/ai.type.vn/httpdocs --allow-root eval-file /opt/ai_agent/dot-1/publish_dot1.php
 */

$base_dir = __DIR__;
$manifest_path = $base_dir . '/manifest.json';

if (!file_exists($manifest_path)) {
    fwrite(STDERR, "Khong tim thay manifest.json tai: {$manifest_path}\n");
    exit(1);
}

$items = json_decode(file_get_contents($manifest_path), true);
if (!is_array($items)) {
    fwrite(STDERR, "Loi doc JSON manifest.json\n");
    exit(1);
}

// Dam bao WordPress khong strip the HTML hop le trong Gutenberg khi chay qua WP-CLI
kses_remove_filters();

$results = [];

foreach ($items as $item) {
    $html_path = $base_dir . '/' . $item['file'];
    if (!file_exists($html_path)) {
        fwrite(STDERR, "Thieu file noi dung: {$html_path}\n");
        exit(1);
    }

    $content = trim(file_get_contents($html_path));
    $slug = $item['slug'];
    $title = $item['title'];
    $excerpt = $item['excerpt'];
    $cats = array_map('intval', $item['categories']);
    $primary_cat = intval($item['primary_category']);
    $thumb_id = intval($item['thumbnail_id']);

    $target_id = 0;
    $action = '';

    if ($item['mode'] === 'update' && !empty($item['post_id'])) {
        $existing = get_post(intval($item['post_id']));
        if ($existing && $existing->post_type === 'post') {
            $target_id = intval($existing->ID);
        }
    }

    if ($target_id === 0) {
        $existing_by_slug = get_page_by_path($slug, OBJECT, 'post');
        if ($existing_by_slug) {
            $target_id = intval($existing_by_slug->ID);
        }
    }

    $post_data = [
        'post_title'   => $title,
        'post_name'    => $slug,
        'post_excerpt' => $excerpt,
        'post_content' => $content,
        'post_status'  => 'publish',
        'post_type'    => 'post',
        'post_author'  => 1,
    ];

    if ($target_id > 0) {
        $post_data['ID'] = $target_id;
        // Cap nhat ngay sua moi nhat, giu nguyen ngay goc neu muon hoac lam moi thu tu hien thi
        $post_id = wp_update_post(wp_slash($post_data), true);
        $action = 'updated';
    } else {
        $post_id = wp_insert_post(wp_slash($post_data), true);
        $action = 'created';
    }

    if (is_wp_error($post_id)) {
        fwrite(STDERR, "Loi khi luu bai [{$item['order']}] {$slug}: " . $post_id->get_error_message() . "\n");
        exit(1);
    }

    wp_set_post_categories($post_id, $cats, false);

    if ($thumb_id > 0 && get_post($thumb_id)) {
        set_post_thumbnail($post_id, $thumb_id);
    }

    update_post_meta($post_id, 'rank_math_title', $item['rank_math_title']);
    update_post_meta($post_id, 'rank_math_description', $item['rank_math_description']);
    update_post_meta($post_id, 'rank_math_focus_keyword', $item['rank_math_focus_keyword']);
    update_post_meta($post_id, 'rank_math_primary_category', $primary_cat);

    $permalink = get_permalink($post_id);
    $results[] = [
        'order'     => $item['order'],
        'action'    => $action,
        'post_id'   => $post_id,
        'slug'      => get_post_field('post_name', $post_id),
        'title'     => get_the_title($post_id),
        'permalink' => $permalink,
        'thumb_id'  => get_post_thumbnail_id($post_id),
    ];
}

kses_init_filters();

echo json_encode($results, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";

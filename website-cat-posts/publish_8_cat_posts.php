<?php
/**
 * Dang 8 bai viet moi cho 8 category dang trong tren ai.type.vn, gan anh thumbnail vuong 1:1 va RankMath SEO.
 * Chay bang: wp --path=/var/www/vhosts/ai.type.vn/httpdocs --allow-root eval-file /opt/ai_agent/cat_posts/publish_8_cat_posts.php
 */

require_once ABSPATH . 'wp-admin/includes/media.php';
require_once ABSPATH . 'wp-admin/includes/file.php';
require_once ABSPATH . 'wp-admin/includes/image.php';

$json_path = __DIR__ . '/new_8_posts.json';
$posts = json_decode(file_get_contents($json_path), true);
if (!is_array($posts) || count($posts) !== 8) {
    fwrite(STDERR, "Payload khong hop le\n");
    exit(1);
}

$results = [];
kses_remove_filters();

foreach ($posts as $p) {
    $slug = $p['slug'];
    $cat_id = (int) $p['cat_id'];

    // Tranh tao trung neu da ton tai slug
    $existing = get_page_by_path($slug, OBJECT, 'post');
    $post_data = [
        'post_title'    => $p['title'],
        'post_name'     => $slug,
        'post_content'  => $p['content'],
        'post_excerpt'  => $p['excerpt'],
        'post_status'   => 'publish',
        'post_type'     => 'post',
        'post_author'   => 1,
        'post_category' => [$cat_id],
    ];

    if ($existing) {
        $post_data['ID'] = $existing->ID;
        $post_id = wp_update_post(wp_slash($post_data), true);
    } else {
        $post_id = wp_insert_post(wp_slash($post_data), true);
    }

    if (is_wp_error($post_id)) {
        fwrite(STDERR, "Loi luu bai {$slug}: " . $post_id->get_error_message() . "\n");
        exit(1);
    }

    // Gan RankMath SEO
    update_post_meta($post_id, 'rank_math_title', $p['rm_title']);
    update_post_meta($post_id, 'rank_math_description', $p['rm_desc']);

    // Nap thumbnail vuong 1:1 vao Media Library neu co
    $thumb_file = __DIR__ . '/thumbs/' . $p['thumb_key'] . '.jpg';
    $thumb_id = 0;
    if (file_exists($thumb_file)) {
        $upload_dir = wp_upload_dir();
        $dest_name = 'thumb-' . $slug . '.jpg';
        $dest_path = trailingslashit($upload_dir['path']) . $dest_name;
        copy($thumb_file, $dest_path);

        $filetype = wp_check_filetype($dest_name, null);
        $attach_id = wp_insert_attachment([
            'guid'           => trailingslashit($upload_dir['url']) . $dest_name,
            'post_mime_type' => $filetype['type'] ?: 'image/jpeg',
            'post_title'     => $p['title'],
            'post_content'   => '',
            'post_status'    => 'inherit',
        ], $dest_path, $post_id);

        if (!is_wp_error($attach_id)) {
            $attach_data = wp_generate_attachment_metadata($attach_id, $dest_path);
            wp_update_attachment_metadata($attach_id, $attach_data);
            set_post_thumbnail($post_id, $attach_id);
            $thumb_id = (int) $attach_id;
        }
    }

    $results[] = [
        'post_id'  => (int) $post_id,
        'cat_id'   => $cat_id,
        'cat_slug' => $p['cat_slug'],
        'thumb_id' => $thumb_id,
        'url'      => get_permalink($post_id),
        'title'    => get_the_title($post_id),
    ];
}

kses_init_filters();

echo json_encode($results, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";

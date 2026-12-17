<?php
/**
 * Dong bo toan bo 37 trang & bai viet da rao soat (0 ul/ol/li, 0 lo cong nghe) len WordPress.
 * Chay bang: wp --path=/var/www/vhosts/ai.type.vn/httpdocs --allow-root eval-file /opt/ai_agent/audit_clean/apply_all_clean.php
 */

$json_path = __DIR__ . '/deploy_all_clean.json';
if (!file_exists($json_path)) {
    fwrite(STDERR, "Khong tim thay file payload: {$json_path}\n");
    exit(1);
}

$items = json_decode(file_get_contents($json_path), true);
if (!is_array($items) || count($items) === 0) {
    fwrite(STDERR, "Payload JSON rong hoac loi dinh dang\n");
    exit(1);
}

kses_remove_filters();

$updated_count = 0;
$errors = [];

foreach ($items as $it) {
    $id = (int) $it['ID'];
    $post = get_post($id);
    if (!$post) {
        $errors[] = "ID {$id} khong ton tai";
        continue;
    }

    $args = [
        'ID'           => $id,
        'post_title'   => $it['title'],
        'post_content' => $it['content'],
    ];
    if (isset($it['excerpt'])) {
        $args['post_excerpt'] = $it['excerpt'];
    }

    $res = wp_update_post(wp_slash($args), true);
    if (is_wp_error($res)) {
        $errors[] = "ID {$id}: " . $res->get_error_message();
        continue;
    }

    if (isset($it['rm_title'])) {
        update_post_meta($id, 'rank_math_title', $it['rm_title']);
    }
    if (isset($it['rm_desc'])) {
        update_post_meta($id, 'rank_math_description', $it['rm_desc']);
    }

    $updated_count++;
}

kses_init_filters();

// Dong bo tagline khong lo cong nghe
update_option('blogdescription', 'Phòng sáng tác số trên máy tính cho bài viết SEO, hình ảnh, giọng đọc, video AI và tự động hóa');

echo json_encode([
    'total_in_bundle' => count($items),
    'updated_count'   => $updated_count,
    'errors'          => $errors,
], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";

if (!empty($errors)) {
    exit(1);
}

<?php
/**
 * Tai 12 anh quang cao/minh hoa 16:9 vao WP Media Library va chen chuan vao 10 bai dang thieu anh + nang cap 2 bai (#3923, #3925).
 * Chay bang: wp --path=/var/www/vhosts/ai.type.vn/httpdocs --allow-root eval-file /opt/ai_agent/post_images/attach_12_promo_images.php
 */

require_once ABSPATH . 'wp-admin/includes/media.php';
require_once ABSPATH . 'wp-admin/includes/file.php';
require_once ABSPATH . 'wp-admin/includes/image.php';

$specs = [
    2652 => [
        'file'    => 'promo_2652.jpg',
        'alt'     => 'Đăng nhập nhanh bằng Google và quản lý nhiều tài khoản trên AI Type',
        'caption' => 'Đăng nhập một chạm qua Google hoặc tài khoản type.vn, tách biệt dữ liệu từng tài khoản trên cùng máy tính.',
        'mode'    => 'after_first_h2_p',
    ],
    2720 => [
        'file'    => 'promo_2720.jpg',
        'alt'     => 'AI Type hỗ trợ tư duy sáng tạo, con người giữ trọn cảm xúc',
        'caption' => 'AI Type gánh phần nặng nhọc lặp lại để người sáng tạo giữ trọn tư duy và cảm xúc câu chuyện.',
        'mode'    => 'after_first_h2_p',
    ],
    2721 => [
        'file'    => 'promo_2721.jpg',
        'alt'     => 'Bộ 3 chinh phục độc giả blog: tiêu đề, nội dung và hình ảnh',
        'caption' => 'Kết hợp tiêu đề cuốn hút, nội dung giàu giá trị và hình ảnh minh họa sinh động cùng AI Type.',
        'mode'    => 'after_first_p',
    ],
    3006 => [
        'file'    => 'promo_3006.jpg',
        'alt'     => 'Viết để suy nghĩ rõ hơn và giải phóng tâm trí',
        'caption' => 'Viết đều đặn mỗi ngày giúp sắp xếp dòng suy nghĩ mạch lạc, nhẹ lòng và kết nối sâu sắc hơn.',
        'mode'    => 'after_first_p',
    ],
    3007 => [
        'file'    => 'promo_3007.jpg',
        'alt'     => '5 công thức đặt tiêu đề blog thu hút lượt đọc',
        'caption' => '5 công thức viết tiêu đề hiệu quả dễ áp dụng ngay trên phần mềm AI Type.',
        'mode'    => 'after_first_h2_p',
    ],
    3109 => [
        'file'    => 'promo_3109.jpg',
        'alt'     => 'Khai phá sức mạnh Google Gemini tích hợp trong AI Type',
        'caption' => 'Hỏi đáp nhanh, viết bài chuẩn SEO, tạo ảnh minh họa và xây dựng Chatbot bán hàng khi gắn Google Gemini vào AI Type.',
        'mode'    => 'after_first_h2_p',
    ],
    3793 => [
        'file'    => 'promo_3793.jpg',
        'alt'     => 'Cài đặt AI Type trên Windows, macOS, Ubuntu và tự động cập nhật',
        'caption' => 'Cài đặt gọn nhẹ trên cả Windows, macOS, Ubuntu và tự động cập nhật một chạm ngay bên trong ứng dụng.',
        'mode'    => 'after_first_h2_p',
    ],
    3796 => [
        'file'    => 'promo_3796.jpg',
        'alt'     => 'Hệ thống 3 tầng AI liền mạch trong AI Type',
        'caption' => 'Cơ chế 3 tầng AI hoạt động nối tiếp nhau giúp tiến độ viết bài, sửa ảnh và dựng video luôn thông suốt.',
        'mode'    => 'after_first_h2_p',
    ],
    3797 => [
        'file'    => 'promo_3797.jpg',
        'alt'     => 'Chế độ lưu cục bộ riêng tư trên máy tính và sao lưu một chạm',
        'caption' => 'Lưu giữ bản thảo an toàn ngay trên máy tính cá nhân, mở tức thì và sao lưu một chạm trước khi đổi máy.',
        'mode'    => 'after_first_h2_p',
    ],
    3798 => [
        'file'    => 'promo_3798.jpg',
        'alt'     => '3 gói bản quyền minh bạch trên AI Type v1.3.29',
        'caption' => 'Phân chia minh bạch giữa 3 gói Miễn phí, Tiêu chuẩn và Mở rộng theo đúng nhu cầu công việc.',
        'mode'    => 'after_first_h2_p',
    ],
    3923 => [
        'file'    => 'promo_3923.jpg',
        'alt'     => 'Bộ 4 tiện ích mở rộng đa kênh trên AI Type v1.3.29',
        'caption' => 'Bật tắt linh hoạt bộ tiện ích Zalo, TikTok, trợ lý tự động hóa và tăng tốc xử lý ảnh/video ngay trên AI Type.',
        'mode'    => 'replace_first_image',
    ],
    3925 => [
        'file'    => 'promo_3925.jpg',
        'alt'     => 'Affiliate Shopee, video hoạt hình, Lookbook 4K và Livestream AI trên AI Type',
        'caption' => 'Biến ảnh sản phẩm Shopee thành chuỗi video 7 phong cách, khung nền 4K đa góc, Lookbook không thoại và Livestream AI.',
        'mode'    => 'replace_first_image',
    ],
];

$upload_dir = wp_upload_dir();
$results = [];

kses_remove_filters();

foreach ($specs as $post_id => $cfg) {
    $post = get_post($post_id);
    if (!$post) {
        fwrite(STDERR, "Khong tim thay bai viet ID {$post_id}\n");
        continue;
    }

    $src_file = __DIR__ . '/images/' . $cfg['file'];
    if (!file_exists($src_file)) {
        fwrite(STDERR, "Thieu file anh: {$src_file}\n");
        continue;
    }

    $dest_name = 'promo-aitype-' . $post_id . '-' . $post->post_name . '.jpg';
    $dest_path = trailingslashit($upload_dir['path']) . $dest_name;
    copy($src_file, $dest_path);

    $attach_id = wp_insert_attachment([
        'guid'           => trailingslashit($upload_dir['url']) . $dest_name,
        'post_mime_type' => 'image/jpeg',
        'post_title'     => $cfg['alt'],
        'post_content'   => '',
        'post_status'    => 'inherit',
    ], $dest_path, $post_id);

    if (is_wp_error($attach_id)) {
        fwrite(STDERR, "Loi tao attachment cho {$post_id}: " . $attach_id->get_error_message() . "\n");
        continue;
    }

    $attach_data = wp_generate_attachment_metadata($attach_id, $dest_path);
    wp_update_attachment_metadata($attach_id, $attach_data);
    $img_url = wp_get_attachment_url($attach_id);

    $block = "\n\n<!-- wp:image {\"id\":{$attach_id},\"sizeSlug\":\"full\",\"linkDestination\":\"none\"} -->\n"
           . "<figure class=\"wp-block-image size-full\"><img src=\"{$img_url}\" alt=\"" . esc_attr($cfg['alt']) . "\" class=\"wp-image-{$attach_id}\"/><figcaption class=\"wp-element-caption\">" . esc_html($cfg['caption']) . "</figcaption></figure>\n"
           . "<!-- /wp:image -->\n\n";

    $content = $post->post_content;

    // Xoa block promo cu neu da tung chen (idempotent)
    $content = preg_replace('/\s*<!-- wp:image[^>]*-->\s*<figure[^>]*>.*?promo-aitype-' . $post_id . '-.*?<\/figure>\s*<!-- \/wp:image -->\s*/s', "\n\n", $content);

    if ($cfg['mode'] === 'replace_first_image') {
        $replaced = preg_replace('/<!-- wp:image[^>]*-->\s*<figure[^>]*>.*?<\/figure>\s*<!-- \/wp:image -->/s', trim($block), $content, 1, $cnt);
        if ($cnt > 0) {
            $content = $replaced;
        } else {
            $content = preg_replace('/(<!-- \/wp:paragraph -->)/', '$1' . $block, $content, 1);
        }
    } elseif ($cfg['mode'] === 'after_first_p') {
        $content = preg_replace('/(<!-- \/wp:paragraph -->)/', '$1' . $block, $content, 1);
    } else {
        // after_first_h2_p: chen ngay sau doan van dau tien nam sau the h2 dau tien
        $replaced = preg_replace('/(<!-- \/wp:heading -->.*?<!-- \/wp:paragraph -->)/s', '$1' . $block, $content, 1, $cnt);
        if ($cnt > 0) {
            $content = $replaced;
        } else {
            $content = preg_replace('/(<!-- \/wp:paragraph -->)/', '$1' . $block, $content, 1);
        }
    }

    $content = preg_replace("/\n{3,}/", "\n\n", trim($content));

    $res = wp_update_post(wp_slash([
        'ID'           => $post_id,
        'post_content' => $content,
    ]), true);

    if (is_wp_error($res)) {
        fwrite(STDERR, "Loi cap nhat bai {$post_id}: " . $res->get_error_message() . "\n");
        continue;
    }

    $results[] = [
        'post_id'   => $post_id,
        'attach_id' => (int) $attach_id,
        'img_url'   => $img_url,
        'post_url'  => get_permalink($post_id),
    ];
}

kses_init_filters();

echo json_encode($results, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";

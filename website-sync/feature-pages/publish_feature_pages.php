<?php
/**
 * Tao moi 4 Page tinh nang con thieu va hoan thien 2 Page tinh nang (3249, 3251) duoi cha 3630 (/tinh-nang)
 * Chay bang: wp --path=/var/www/vhosts/ai.type.vn/httpdocs --allow-root eval-file /opt/ai_agent/feature-pages/publish_feature_pages.php
 */

$parent_id = 3630; // Page "Tính năng" (/tinh-nang)

$pages = [
    [
        'mode'        => 'upsert_by_slug',
        'post_id'     => 0,
        'slug'        => 'anh-ai-chat-ai-check-seo',
        'title'       => 'Ảnh AI, Chat AI & Check SEO',
        'file'        => '01_anh_ai_chat_ai_check_seo.html',
        'rm_title'    => 'Tạo & Sửa ảnh AI, Chat AI và Check SEO miễn phí trên AI Type',
        'rm_desc'     => 'Tạo hình ảnh AI theo mô tả, chỉnh sửa ảnh giữ đúng tỉ lệ gốc, Chat AI miễn phí trên thanh tiêu đề và kiểm tra SEO liên kết ngay trên phần mềm AI Type v1.3.25.',
        'rm_kw'       => 'tạo ảnh AI Type,sửa ảnh AI,Chat AI miễn phí,kiểm tra SEO',
    ],
    [
        'mode'        => 'upsert_by_slug',
        'post_id'     => 0,
        'slug'        => 'wp-post-bao-cao-google',
        'title'       => 'WP Post & Báo cáo Google',
        'file'        => '02_wp_post_bao_cao_google.html',
        'rm_title'    => 'Đồng bộ WP Post, Quản lý Tên miền & Báo cáo Google GSC, GA4 - AI Type',
        'rm_desc'     => 'Kết nối nhiều website WordPress và NodeBB, đồng bộ bài viết WP2MD, tra từ điển tiếng Việt và xem báo cáo Google Search Console, GA4 ngay trong AI Type v1.3.25.',
        'rm_kw'       => 'đồng bộ WordPress AI Type,WP Post,báo cáo GSC GA4',
    ],
    [
        'mode'        => 'upsert_by_slug',
        'post_id'     => 0,
        'slug'        => 'dung-video-ai-da-model',
        'title'       => 'Dựng Video AI đa model',
        'file'        => '03_dung_video_ai_da_model.html',
        'rm_title'    => 'Dựng Video AI đa model với Node Editor & Timeline - AI Type',
        'rm_desc'     => 'Soạn kịch bản phân cảnh, kéo thả Node Editor dựng ảnh và video bằng nhiều model AI mới nhất, ghép giọng đọc, nhạc nền, phụ đề và xuất video HD trên AI Type.',
        'rm_kw'       => 'dựng video AI,Node Editor AI Type,tạo video AI đa model',
    ],
    [
        'mode'        => 'upsert_by_slug',
        'post_id'     => 0,
        'slug'        => 'tai-video-gologin-traffic',
        'title'       => 'Tải Video & GoLogin Traffic',
        'file'        => '04_tai_video_gologin_traffic.html',
        'rm_title'    => 'Tải & Tái tạo Video đa nền tảng (All-Tube) và GoLogin Traffic - AI Type',
        'rm_desc'     => 'Tải video hàng loạt từ YouTube, TikTok, Facebook lưu cục bộ SQLite, viết bài đa phương thức từ video, dựng lại video HD và tăng traffic với GoLogin trên AI Type.',
        'rm_kw'       => 'tải video đa nền tảng AI Type,All-Tube,GoLogin traffic',
    ],
    [
        'mode'        => 'update_by_id',
        'post_id'     => 3249,
        'slug'        => 'tro-ly-ao-cong-viec',
        'title'       => 'Chatbot AI & Thu thập dữ liệu',
        'file'        => '05_chatbot_va_thu_thap_du_lieu.html',
        'rm_title'    => 'Simple AI Chatbot học tài liệu riêng & Thu thập dữ liệu - AI Type',
        'rm_desc'     => 'Huấn luyện Chatbot AI từ tài liệu PDF, DOCX và website nội bộ, quét xu hướng mạng xã hội và thu thập dữ liệu web tự động trên AI Type v1.3.25.',
        'rm_kw'       => 'Simple AI Chatbot,chatbot học PDF,thu thập dữ liệu web AI Type',
    ],
    [
        'mode'        => 'update_by_id',
        'post_id'     => 3251,
        'slug'        => 'tu-dong-hoa',
        'title'       => 'Lịch viết bài, Affiliate & Plugins mở rộng',
        'file'        => '06_lich_dang_affiliate_plugins.html',
        'rm_title'    => 'Lịch viết bài, Tự động hóa MXH, Affiliate Shopee & Plugins - AI Type',
        'rm_desc'     => 'Lên lịch viết bài định kỳ, kết nối N8N, đồng bộ Shopee Offers, dựng video Lookbook, Livestream AI cùng bộ 4 Plugins mở rộng và Studio 3D trên AI Type.',
        'rm_kw'       => 'tự động hóa AI Type,Affiliate Shopee AI Type,Plugins AI Type',
    ],
];

kses_remove_filters();

$results = [];
foreach ($pages as $cfg) {
    $file_path = __DIR__ . '/' . $cfg['file'];
    if (!file_exists($file_path)) {
        fwrite(STDERR, "Khong tim thay file: {$file_path}\n");
        exit(1);
    }
    $content = trim(file_get_contents($file_path));

    $target_id = (int) $cfg['post_id'];
    if ($cfg['mode'] === 'upsert_by_slug') {
        $existing = get_page_by_path('tinh-nang/' . $cfg['slug'], OBJECT, 'page');
        if ($existing) {
            $target_id = (int) $existing->ID;
        }
    }

    $post_data = [
        'post_type'    => 'page',
        'post_status'  => 'publish',
        'post_parent'  => $parent_id,
        'post_title'   => $cfg['title'],
        'post_name'    => $cfg['slug'],
        'post_content' => $content,
    ];

    if ($target_id > 0) {
        $post_data['ID'] = $target_id;
        $saved_id = wp_update_post(wp_slash($post_data), true);
        $action = 'updated';
    } else {
        $saved_id = wp_insert_post(wp_slash($post_data), true);
        $action = 'created';
    }

    if (is_wp_error($saved_id)) {
        fwrite(STDERR, "Loi luu page {$cfg['slug']}: " . $saved_id->get_error_message() . "\n");
        exit(1);
    }

    update_post_meta($saved_id, '_wp_page_template', 'page-blank.php');
    update_post_meta($saved_id, 'rank_math_title', $cfg['rm_title']);
    update_post_meta($saved_id, 'rank_math_description', $cfg['rm_desc']);
    update_post_meta($saved_id, 'rank_math_focus_keyword', $cfg['rm_kw']);

    $results[] = [
        'id'      => (int) $saved_id,
        'action'  => $action,
        'title'   => get_the_title($saved_id),
        'url'     => get_permalink($saved_id),
        'bytes'   => strlen(get_post_field('post_content', $saved_id)),
    ];
}

kses_init_filters();
flush_rewrite_rules(false);

echo json_encode($results, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";

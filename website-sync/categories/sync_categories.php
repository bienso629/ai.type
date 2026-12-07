<?php
/**
 * Dong bo danh sach 14 Category va Menu Huong dan (Main Menu) khop 100% phan mem AI Type v1.3.22
 * Chay bang: wp --path=/var/www/vhosts/ai.type.vn/httpdocs --allow-root eval-file /opt/ai_agent/categories/sync_categories.php
 */

$categories = [
    // Nhom nen tang & Mien phi
    [
        'id'          => 157,
        'name'        => 'Tài khoản & Bản quyền',
        'slug'        => 'tai-khoan',
        'description' => 'Hướng dẫn cài đặt AI Type, đăng ký type.vn, đăng nhập Google, kích hoạt bản quyền, cấu hình 3 tầng AI, lưu cục bộ SQLite và phân quyền tính năng.',
    ],
    [
        'id'          => 161,
        'name'        => 'Viết bài AI (AI Writer)',
        'slug'        => 'viet-bai',
        'description' => 'Hướng dẫn sử dụng AI Writer lên dàn ý, viết bài chuẩn SEO, viết lại từ URL, quản lý kho lưu trữ, tập bài viết và từ điển tiếng Việt.',
    ],
    [
        'id'          => 156,
        'name'        => 'Tạo & Sửa ảnh AI',
        'slug'        => 'tao-hinh-anh-san-pham',
        'description' => 'Hướng dẫn tạo hình ảnh AI từ prompt, chỉnh sửa ảnh trực tiếp giữ đúng tỉ lệ gốc và quản lý thư viện ảnh cá nhân trên AI Type.',
    ],
    [
        'id'          => 173,
        'name'        => 'Tên miền & WP Post',
        'slug'        => 'ten-mien',
        'description' => 'Hướng dẫn kết nối website WordPress, NodeBB và đồng bộ bài viết tự động bằng công cụ WP Post (WP2MD / Sitemap).',
    ],
    [
        'id'          => 174,
        'name'        => 'Kiểm tra SEO & Báo cáo',
        'slug'        => 'kiem-tra-seo',
        'description' => 'Hướng dẫn kiểm tra SEO liên kết và theo dõi báo cáo hiệu suất Google Search Console (GSC), Google Analytics 4 (GA4).',
    ],

    // Nhom goi Tieu chuan (Pro)
    [
        'id'          => 171,
        'name'        => 'Giọng đọc AI & Podcast',
        'slug'        => 'giong-doc-ai-podcast',
        'description' => 'Hướng dẫn chuyển văn bản thành giọng đọc tự nhiên với Edge TTS, OmniVoice, chia phân đoạn hội thoại và sản xuất Podcast.',
    ],
    [
        'id'          => 176,
        'name'        => 'Dựng Video AI & Kịch bản',
        'slug'        => 'dung-video-ai-kich-ban',
        'description' => 'Hướng dẫn soạn kịch bản phân cảnh, dựng video AI đa model bằng Node Editor, Timeline, ghép nhạc, phụ đề và Studio Làm phim 3D.',
    ],
    [
        'id'          => 172,
        'name'        => 'Tải & Tái tạo Video',
        'slug'        => 'video-downloader',
        'description' => 'Hướng dẫn dùng All-Tube tải video hàng loạt từ YouTube, TikTok, Facebook; lưu cục bộ, viết lại bài viết và dựng lại video HD.',
    ],
    [
        'id'          => 175,
        'name'        => 'Tăng traffic (GoLogin)',
        'slug'        => 'tich-hop-gologin',
        'description' => 'Hướng dẫn tích hợp và quản lý hồ sơ trình duyệt GoLogin giúp cải thiện chất lượng từ khóa và tăng traffic tự nhiên.',
    ],

    // Nhom goi Mo rong (Theo nhom nghiep vu)
    [
        'id'          => 146,
        'name'        => 'Chatbot AI',
        'slug'        => 'tich-hop-simple-chatbot',
        'description' => 'Hướng dẫn huấn luyện Simple AI Chatbot từ tài liệu PDF, DOCX, website nội bộ và tích hợp lên WordPress.',
    ],
    [
        'id'          => 1,
        'name'        => 'Thu thập dữ liệu & Xu hướng',
        'slug'        => 'thu-thap-du-lieu-web',
        'description' => 'Hướng dẫn quét xu hướng Facebook/MXH, bóc tách dữ liệu web tự động bằng AI và quản lý kho dữ liệu tập trung.',
    ],
    [
        'id'          => 147,
        'name'        => 'Lịch viết bài & Tự động hóa',
        'slug'        => 'tu-dong',
        'description' => 'Hướng dẫn lên lịch viết bài định kỳ cho website, kết nối N8N và chạy kịch bản tự động hóa tương tác mạng xã hội.',
    ],
    [
        'id'          => 248,
        'name'        => 'Affiliate & Livestream AI',
        'slug'        => 'affiliate-livestream-ai',
        'description' => 'Hướng dẫn đồng bộ Shopee Offers đa danh mục, dựng video Lookbook thời trang không thoại và triển khai Livestream AI.',
    ],
    [
        'id'          => 177,
        'name'        => 'Plugins mở rộng',
        'slug'        => 'plugins-mo-rong',
        'description' => 'Hướng dẫn cài đặt và sử dụng hệ thống 4 Plugins: Quản lý Zalo, AI Agent cục bộ (AGY/Claude CLI), Colab GPU Agent (MinerU) và 100 TikTokers.',
    ],
];

$updated_terms = [];
foreach ($categories as $cat) {
    $res = wp_update_term($cat['id'], 'category', [
        'name'        => $cat['name'],
        'slug'        => $cat['slug'],
        'description' => $cat['description'],
    ]);
    if (is_wp_error($res)) {
        fwrite(STDERR, "Loi cap nhat category {$cat['id']}: " . $res->get_error_message() . "\n");
        exit(1);
    }
    $term = get_term($cat['id'], 'category');
    $updated_terms[] = [
        'id'    => (int) $term->term_id,
        'name'  => $term->name,
        'slug'  => $term->slug,
        'count' => (int) $term->count,
        'url'   => get_category_link($term->term_id),
    ];
}

// Go danh muc 177 khoi bai 3129 (bai nay thuoc 146 - Chatbot AI, truoc do gan nham Zalo OA)
$post_3129_cats = wp_get_post_categories(3129);
if (in_array(177, $post_3129_cats, true)) {
    $cleaned = array_values(array_diff($post_3129_cats, [177]));
    if (empty($cleaned)) {
        $cleaned = [146];
    }
    wp_set_post_categories(3129, $cleaned, false);
}

// Dong bo Menu chinh ("main", term_id 67) -> cap nhat du 14 muc con duoi "Huong dan" (2621) dung thu tu
$menu_obj = wp_get_nav_menu_object('main');
if (!$menu_obj) {
    fwrite(STDERR, "Khong tim thay menu 'main'\n");
    exit(1);
}

$parent_item_id = 2621;
$existing_items = wp_get_nav_menu_items($menu_obj->term_id);
$by_cat_id = [];
foreach ($existing_items as $item) {
    if ((int) $item->menu_item_parent === $parent_item_id && $item->object === 'category') {
        $by_cat_id[(int) $item->object_id] = (int) $item->ID;
    }
}

$position = 6;
$menu_summary = [];
foreach ($categories as $cat) {
    $cid = $cat['id'];
    $item_id = isset($by_cat_id[$cid]) ? $by_cat_id[$cid] : 0;

    $saved_id = wp_update_nav_menu_item($menu_obj->term_id, $item_id, [
        'menu-item-object-id'   => $cid,
        'menu-item-object'      => 'category',
        'menu-item-type'        => 'taxonomy',
        'menu-item-parent-id'   => $parent_item_id,
        'menu-item-position'    => $position,
        'menu-item-status'      => 'publish',
        'menu-item-title'       => '',
    ]);
    if (is_wp_error($saved_id)) {
        fwrite(STDERR, "Loi cap nhat menu item cho cat {$cid}: " . $saved_id->get_error_message() . "\n");
        exit(1);
    }
    $menu_summary[] = [
        'item_id' => (int) $saved_id,
        'cat_id'  => $cid,
        'name'    => $cat['name'],
        'pos'     => $position,
    ];
    $position++;
}

flush_rewrite_rules(false);

echo json_encode([
    'categories_updated' => count($updated_terms),
    'categories'         => $updated_terms,
    'menu_items'         => $menu_summary,
], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";

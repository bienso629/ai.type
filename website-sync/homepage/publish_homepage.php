<?php
/**
 * Cap nhat Trang chu (Page ID 57) + Phong cach Nghe thuat Van chuong (Lora + Be Vietnam Pro + Giay nga muc tram)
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
    'post_title'   => 'AI Type - Phòng sáng tác số cho Nội dung, Ảnh, Video và SEO',
    'post_content' => $content,
    'post_status'  => 'publish',
]), true);

kses_init_filters();

if (is_wp_error($updated)) {
    fwrite(STDERR, "Loi cap nhat trang chu: " . $updated->get_error_message() . "\n");
    exit(1);
}

// Cap nhat tagline toan site
update_option('blogdescription', 'Phòng sáng tác số trên máy tính cho bài viết SEO, hình ảnh, giọng đọc, video AI và tự động hóa');

// Cap nhat RankMath SEO cho Trang chu
update_post_meta($page_id, 'rank_math_title', 'AI Type v1.3.25 - Phòng sáng tác số cho Nội dung, Ảnh, Video & SEO');
update_post_meta($page_id, 'rank_math_description', 'AI Type v1.3.25 chạy trên Windows, macOS và Ubuntu: viết bài SEO, tạo và sửa ảnh AI, Chat AI miễn phí, giọng đọc OmniVoice, dựng video AI đa model, hoạt hình theo ảnh mẫu và Chatbot.');
update_post_meta($page_id, 'rank_math_focus_keyword', 'AI Type,phần mềm AI Type,Desktop AI Studio,công cụ tạo content AI');

// Nap Google Fonts van chuong (Lora + Be Vietnam Pro) trong head ma van giu nguyen the xac minh Google
$font_marker_start = '<!-- AITYPE_LITERARY_FONTS_START -->';
$font_marker_end   = '<!-- AITYPE_LITERARY_FONTS_END -->';
$font_snippet = $font_marker_start
    . '<link rel="preconnect" href="https://fonts.googleapis.com" />'
    . '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />'
    . '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:ital,wght@0,400;0,500;0,600;1,400&family=Lora:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500&display=swap" />'
    . $font_marker_end;

$current_scripts = (string) get_theme_mod('html_scripts_header', '');
$font_pattern = '/' . preg_quote($font_marker_start, '/') . '.*?' . preg_quote($font_marker_end, '/') . '/s';
if (preg_match($font_pattern, $current_scripts)) {
    $new_scripts = preg_replace($font_pattern, $font_snippet, $current_scripts);
} else {
    $new_scripts = rtrim($current_scripts) . "\n" . $font_snippet;
}
set_theme_mod('html_scripts_header', $new_scripts);

// Dong bo bang mau nen & nhan Flatsome sang tong giay nga - muc tram
set_theme_mod('color_primary', '#26221E');
set_theme_mod('color_secondary', '#5C3A77');
set_theme_mod('color_texts', '#3B3530');
set_theme_mod('body_bg', '#FAF7F2');
set_theme_mod('header_bg', '#FAF7F2');

// 1. CSS bang gia gon gang
$css_marker_start = '/* AITYPE_PRICING_CLEAN_START */';
$css_marker_end   = '/* AITYPE_PRICING_CLEAN_END */';
$pricing_css = $css_marker_start
    . '.pricing-table .title{padding:.7em 16px;font-family:"Be Vietnam Pro",sans-serif;font-size:12px;letter-spacing:.14em;text-transform:uppercase!important;font-weight:600;color:#5C3A77;border-bottom:1px solid #EAE2D6}'
    . '.pricing-table .price{font-family:"Lora",Georgia,serif!important;font-weight:600!important;font-size:34px!important;color:#1F1C18!important;padding:.65em .5em .15em!important;letter-spacing:-0.02em}'
    . '.pricing-table .description{font-family:"Lora",Georgia,serif;font-style:italic;color:#726A60;font-size:13.5px;padding-bottom:12px}'
    . '.pricing-table .items{padding:10px 18px}'
    . '.pricing-table .items>div{padding:9px 0;border-bottom:1px solid #EFE8DC}'
    . '.pricing-table .items>div:last-of-type{border-bottom:none}'
    . '.pricing-table .bullet-item{display:flex;align-items:center;justify-content:center;gap:6px;line-height:1.5;font-size:14px;color:#3B3530}'
    . '.pricing-table .bullet-more-info{margin-left:0;flex-shrink:0;opacity:.65}'
    . '.pricing-table .items .button:last-child{margin:22px 0 8px}'
    . $css_marker_end;

// 2. CSS ul li gon khong bullet
$ul_marker_start = '/* AITYPE_CLEAN_UL_START */';
$ul_marker_end   = '/* AITYPE_CLEAN_UL_END */';
$ul_css = $ul_marker_start
    . '#main .section-content ul:not([class]),#main .entry-content ul:not([class]):not([style]){list-style:none;margin:0 0 16px;padding-left:0}'
    . '#main .section-content ul:not([class])>li,#main .entry-content ul:not([class]):not([style])>li{list-style:none;margin:0;padding:8px 0;border-bottom:1px solid #EAE2D6;line-height:1.68}'
    . '#main .section-content ul:not([class])>li:last-child,#main .entry-content ul:not([class]):not([style])>li:last-child{border-bottom:none}'
    . '#main .section-content ul:not([class])>li>p,#main .entry-content ul:not([class]):not([style])>li>p{margin:0}'
    . '#main .row-collapse>.col:first-child ul:not([class]){padding-right:22px}'
    . '#main .entry-content ul:not([class]):not([style]) ul{list-style:none;margin:4px 0 0;padding-left:16px}'
    . '#main .entry-content ul:not([class]):not([style]) ul>li{list-style:none;margin:0;padding:4px 0;border-bottom:none}'
    . '#main .entry-content ul:not([class]):not([style]) ul>li>p{margin:0}'
    . $ul_marker_end;

// 3. CSS he thong giao dien Nghe thuat Van chuong (Literary Editorial — Giay nga, Muc than, Tim tram, Do son)
$ui_marker_start = '/* AITYPE_V1322_UI_START */';
$ui_marker_end   = '/* AITYPE_V1322_UI_END */';
$ui_css = $ui_marker_start
    // Bien mau & font toan cuc
    . ':root{--lit-serif:"Lora",Georgia,"Times New Roman",serif;--lit-sans:"Be Vietnam Pro","Maven Pro",sans-serif;--lit-paper:#FAF7F2;--lit-linen:#F2ECE1;--lit-card:#FFFDF9;--lit-ink:#1F1C18;--lit-body:#3B3530;--lit-muted:#726A60;--lit-rule:#E4DACB;--lit-plum:#5C3A77;--lit-plum-dark:#44295A;--lit-seal:#A63D2F;--lit-sage:#2D6A4F}'
    . 'body,#wrapper,#main{background-color:var(--lit-paper)!important;color:var(--lit-body);font-family:var(--lit-sans);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}'
    . 'p,li,td,th{color:var(--lit-body)}'
    // Bo ep IN HOA tho cung cua CSS cu -> dung chu co chan Lora mem mai, sang trong
    . 'h1,h2,h3,h4,h5,h6,.heading-font,.section-title-main,.entry-title,.entry-title a,.banner h1,.banner h2{font-family:var(--lit-serif)!important;text-transform:none!important;color:var(--lit-ink);letter-spacing:-0.012em}'
    . 'h1,.section-title-main{font-weight:600}'
    . 'h2{font-size:29px;line-height:1.28;font-weight:600}'
    . 'h3{font-size:20px;line-height:1.38;font-weight:600}'
    . '.section-title-normal span.section-title-main{font-size:30px;line-height:1.28;color:var(--lit-ink);padding-bottom:6px;position:relative}'
    . '.aitype-sec-title .section-title-main::after{content:"";display:block;width:42px;height:2px;background:linear-gradient(90deg,var(--lit-seal),var(--lit-plum));margin-top:10px;border-radius:2px}'
    . '.aitype-sec-title-center .section-title-main::after{margin-left:auto;margin-right:auto}'
    // Header & dieu huong tinh te tren nen giay nga
    . '.header-main,.header-wrapper,.stuck .header-main{background-color:rgba(250,247,242,.96)!important;backdrop-filter:blur(8px);border-bottom:1px solid var(--lit-rule);box-shadow:0 2px 14px rgba(31,28,24,.04)!important}'
    . '.header-nav-main>li>a{font-family:var(--lit-sans)!important;font-weight:500!important;font-size:14px!important;color:var(--lit-ink)!important;letter-spacing:.01em}'
    . '.header-nav-main>li>a:hover,.header-nav-main>li.active>a{color:var(--lit-plum)!important}'
    . '.nav-dropdown{background-color:var(--lit-card)!important;border:1px solid var(--lit-rule)!important;border-radius:10px!important;box-shadow:0 16px 36px -14px rgba(31,28,24,.16)!important}'
    . '.nav-dropdown-default>li>a:hover{color:var(--lit-plum)!important;background-color:#F6F0E6}'
    // Nut bam & input doi xung thanh lich (sua bo goc lech 10px 20px cu)
    . '.button,button,fieldset,input,select,textarea{border-radius:8px!important;font-family:var(--lit-sans)}'
    . '.button.primary:not(.is-outline):not(.is-link){background-color:var(--lit-ink)!important;border-color:var(--lit-ink)!important;color:#FAF7F2!important;letter-spacing:.02em;padding:0 22px;transition:all .22s ease}'
    . '.button.primary:not(.is-outline):not(.is-link):hover{background-color:var(--lit-plum)!important;border-color:var(--lit-plum)!important;transform:translateY(-1px);box-shadow:0 8px 20px -10px rgba(92,58,119,.45)}'
    . '.button.is-outline{border-width:1.5px!important;border-color:#C7B9A5!important;color:var(--lit-ink)!important;background:transparent!important;transition:all .22s ease}'
    . '.button.is-outline:hover{border-color:var(--lit-plum)!important;background-color:var(--lit-plum)!important;color:#FAF7F2!important}'
    . '.button.secondary.is-outline{border-color:var(--lit-plum)!important;color:var(--lit-plum)!important}'
    . '.button.secondary.is-outline:hover{background-color:var(--lit-plum)!important;color:#FAF7F2!important}'
    . '.button.success.is-outline{border-color:var(--lit-sage)!important;color:var(--lit-sage)!important}'
    . '.button.success.is-outline:hover{background-color:var(--lit-sage)!important;color:#FAF7F2!important}'
    . '.button.is-link{color:var(--lit-plum)!important;text-transform:none!important;letter-spacing:0!important;font-weight:500}'
    . '.button.is-link:hover{color:var(--lit-seal)!important}'
    . '.header-search-form input[type="search"]{border-radius:999px!important;background-color:var(--lit-linen)!important;border:1px solid var(--lit-rule)!important;color:var(--lit-ink)!important}'
    // Hero van chuong
    . '.aitype-eyebrow-box p{display:inline-block;padding:5px 14px;border-radius:999px;background:var(--lit-card);border:1px solid #DDD0BE;color:var(--lit-plum);margin:0 0 12px;line-height:1.4;font-size:12.5px;letter-spacing:.02em}'
    . '.aitype-eyebrow-center{text-align:center}'
    . '.aitype-hero-h1 .section-title-main,.aitype-hero-h1 h1{font-family:var(--lit-serif)!important;text-transform:none!important;font-size:37px!important;line-height:1.22!important;font-weight:600!important;color:var(--lit-ink)!important;padding-bottom:0!important;letter-spacing:-0.02em}'
    . '@media(max-width:549px){.aitype-hero-h1 .section-title-main,.aitype-hero-h1 h1{font-size:27px!important}.section-title-normal span.section-title-main,h2{font-size:24px!important}}'
    . '.aitype-hero-sub p{margin:12px 0 0;line-height:1.6;color:var(--lit-muted);font-style:italic;font-family:var(--lit-serif);font-size:14.5px}'
    . '.aitype-epigraph p{font-family:var(--lit-serif);font-style:italic;font-size:16.5px;line-height:1.65;color:#4E463F;border-left:2.5px solid var(--lit-seal);padding:4px 0 4px 16px;margin:0 0 18px}'
    // Khung anh giao dien nhu ban in dong khung
    . '.aitype-ui-shot{border-radius:12px;overflow:hidden;border:1px solid var(--lit-rule);background:var(--lit-card);padding:6px;box-shadow:0 18px 40px -20px rgba(31,28,24,.24)}'
    . '.aitype-ui-shot img{display:block;width:100%;height:auto;border-radius:8px}'
    // The cong cu kieu an pham giay cao cap
    . '.aitype-fcard-col>.col-inner{background-color:var(--lit-card)!important;border:1px solid var(--lit-rule);border-top:2px solid #DDD0BE;border-radius:10px!important;transition:border-color .22s ease,box-shadow .22s ease,transform .22s ease}'
    . '.aitype-fcard-col>.col-inner:hover{border-color:#CBBCE0;border-top-color:var(--lit-plum);box-shadow:0 14px 30px -16px rgba(92,58,119,.22);transform:translateY(-3px)}'
    . '.aitype-fcard-col .icon-box-text h5,.icon-box .icon-box-text h5{font-family:var(--lit-serif)!important;text-transform:none!important;font-size:16.5px;font-weight:600;color:var(--lit-ink);margin:10px 0 6px;line-height:1.35}'
    . '.aitype-fcard-col p{font-size:13.5px;line-height:1.6;color:#575049}'
    // Nhan goi tinh te
    . '.aitype-tier p{display:inline-block;margin:0 0 9px!important;padding:2px 10px;border-radius:999px;font-weight:600;font-size:11px;letter-spacing:.06em;text-transform:uppercase;line-height:1.5}'
    . '.aitype-tier-free p{background:#EEF6F1;color:#2D6A4F;border:1px solid #C4DFCE}'
    . '.aitype-tier-pro p{background:#F3EEF8;color:#5C3A77;border:1px solid #D8C7E8}'
    . '.aitype-tier-ext p{background:#FBF1EE;color:#9B3A2C;border:1px solid #EBD0C8}'
    // Bang gia 3 the cao cap
    . '.pricing-table{background-color:var(--lit-card)!important;border:1px solid var(--lit-rule)!important;box-shadow:0 10px 26px -18px rgba(31,28,24,.16)!important;overflow:hidden}'
    . '.aitype-price-featured .pricing-table{background-color:#FDFBFF!important;border:1.5px solid #B79FD0!important;box-shadow:0 18px 36px -20px rgba(92,58,119,.26)!important}'
    // Download cards & info boxes
    . '.aitype-dl-col>.col-inner,.aitype-info-col>.col-inner{background-color:var(--lit-card)!important;border:1px solid var(--lit-rule);border-radius:12px!important;box-shadow:0 10px 24px -18px rgba(31,28,24,.14)}'
    . '.aitype-dl-col h3{font-family:var(--lit-serif)!important;letter-spacing:.02em;color:var(--lit-ink)}'
    . '.aitype-info-col h3{font-family:var(--lit-serif)!important;text-transform:none!important;font-size:19px;font-weight:600;color:var(--lit-ink);margin:0 0 12px;padding-bottom:8px;border-bottom:1px solid #EAE2D6}'
    . '.aitype-info-col code{background:#EFE8DC;color:var(--lit-ink);padding:2px 7px;border-radius:5px;font-size:12.5px}'
    // Danh sach muc luc & accordion
    . '.ux-menu-link__link{font-family:var(--lit-sans);color:var(--lit-body)!important;border-color:#E6DDD0!important;padding:9px 2px!important}'
    . '.ux-menu-link__link:hover{color:var(--lit-plum)!important}'
    . '.accordion-title{font-family:var(--lit-serif)!important;font-size:16.5px!important;font-weight:600!important;color:var(--lit-ink)!important;border-top-color:var(--lit-rule)!important}'
    . '.accordion-title.active,.accordion-title:hover{color:var(--lit-plum)!important}'
    // Phong cach tap chi van chuong cho bai viet & danh muc
    . '.entry-category a,.is-xsmall.cat-label{font-family:var(--lit-sans)!important;font-size:11px!important;letter-spacing:.12em!important;text-transform:uppercase!important;color:var(--lit-seal)!important;font-weight:600}'
    . '.entry-header-text .entry-title,.entry-header-text h1.entry-title{font-size:32px;line-height:1.28;color:var(--lit-ink)}'
    . '.entry-header-text .entry-title a:hover{color:var(--lit-plum)}'
    . '.entry-meta{font-family:var(--lit-serif);font-style:italic;color:var(--lit-muted)!important;text-transform:none!important;font-size:13.5px!important}'
    . '.single-post .entry-content p{font-size:16px;line-height:1.86;margin-bottom:1.15em}'
    . '.entry-content blockquote,.wp-block-quote{background-color:#F4EEE4!important;border-left:3px solid var(--lit-seal)!important;padding:18px 22px!important;margin:22px 0!important;border-radius:0 10px 10px 0;font-family:var(--lit-serif)!important;font-style:italic;font-size:16px;line-height:1.75;color:#352F2A}'
    . '.entry-content blockquote p:last-child,.wp-block-quote p:last-child{margin-bottom:0}'
    . '.entry-content table,.wp-block-table table{border-collapse:collapse;background:var(--lit-card);border:1px solid var(--lit-rule);border-radius:8px;overflow:hidden}'
    . '.entry-content th,.wp-block-table th{background:#F2ECE1;color:var(--lit-ink);font-family:var(--lit-serif);font-weight:600;border-bottom:1px solid var(--lit-rule)!important;padding:11px 14px}'
    . '.entry-content td,.wp-block-table td{border-bottom:1px solid #EFE8DC!important;padding:10px 14px;line-height:1.65}'
    . '.entry-content a{color:var(--lit-plum);text-decoration-color:rgba(92,58,119,.35);text-underline-offset:3px}'
    . '.entry-content a:hover{color:var(--lit-seal)}'
    . '.widget-title{font-family:var(--lit-serif)!important;font-size:18px!important;font-weight:600!important;text-transform:none!important;color:var(--lit-ink)!important}'
    . '.widget ul li a{color:var(--lit-body)!important;font-size:14px}'
    . '.widget ul li a:hover{color:var(--lit-plum)!important}'
    // Hoa hop cac trang tinh nang co nen trang/xam cu sang giay nga & giay kem
    . '.page-template-page-blank .section[style*="rgb(255,255,255)"] .section-bg{background-color:var(--lit-paper)!important}'
    . '.page-template-page-blank .section[style*="rgb(248, 250, 252)"] .section-bg{background-color:var(--lit-linen)!important}'
    // Chan trang muc than sau sang trong
    . '.absolute-footer,.footer-wrapper .absolute-footer{background-color:#1E1B18!important;color:#D6CEC2!important;border-top:1px solid #352F29}'
    . '.absolute-footer a{color:#EDE5D8!important}'
    . '.absolute-footer a:hover{color:#D4BCE8!important}'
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
    'scripts_len'     => strlen($new_scripts),
], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";

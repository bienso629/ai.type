<?php
/**
 * Loai bo toan bo background mau tim (Section Slider Trang chu, the bang gia, nhan goi, nut bam secondary)
 * va dong bo sang bang mau giay nga - cat am - do son tram (#ECE5D9 / #FFFDF9 / #8C3B2B).
 */

$home_file = __DIR__ . '/57.html';
if (!file_exists($home_file)) {
    fwrite(STDERR, "Khong tim thay file 57.html\n");
    exit(1);
}

kses_remove_filters();
$res = wp_update_post(wp_slash([
    'ID'           => 57,
    'post_content' => trim(file_get_contents($home_file)),
]), true);
kses_init_filters();

if (is_wp_error($res)) {
    fwrite(STDERR, "Loi cap nhat Page 57: " . $res->get_error_message() . "\n");
    exit(1);
}

// Doi mau secondary Flatsome tu tim (#5C3A77) sang do son tram am (#8C3B2B)
set_theme_mod('color_secondary', '#8C3B2B');

// Cap nhat cac nen tim & sac tim trong html_custom_css
$css = (string) get_theme_mod('html_custom_css', '');
$replacements = [
    '--lit-plum:#5C3A77'                => '--lit-plum:#8C3B2B',
    '--lit-plum-dark:#44295A'           => '--lit-plum-dark:#6E2B1E',
    'color:#5C3A77'                     => 'color:#8C3B2B',
    'background:#F3EEF8'                => 'background:#F4EDE2',
    'background-color:#FDFBFF!important'=> 'background-color:#FFFDF9!important',
    'rgba(92,58,119,'                   => 'rgba(140,59,43,',
    'color:#D4BCE8!important'           => 'color:#E6C7B5!important',
];
$new_css = str_replace(array_keys($replacements), array_values($replacements), $css);
set_theme_mod('html_custom_css', $new_css);

echo json_encode([
    'page_57_updated' => true,
    'color_secondary' => get_theme_mod('color_secondary'),
    'custom_css_len'  => strlen($new_css),
    'purple_left_css' => (bool) preg_match('/f2edf7|fdfbff|f3eef8|5c3a77/i', $new_css),
], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";

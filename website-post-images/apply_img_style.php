<?php
/**
 * Apply centered alignment & uniform 12px border-radius for content/post images
 * in Flatsome theme_mod('html_custom_css') on ai.type.vn.
 */
if (!defined('ABSPATH')) {
    fwrite(STDERR, "Run via WP-CLI eval-file.\n");
    exit(1);
}

$css = (string) get_theme_mod('html_custom_css', '');
if (trim($css) === '') {
    fwrite(STDERR, "ERROR: html_custom_css is empty, aborting.\n");
    exit(1);
}

$start = '/* AITYPE_IMG_STYLE_START */';
$end   = '/* AITYPE_IMG_STYLE_END */';

$block = $start
    . '.entry-content p:has(> img:not(.emoji):not(.wp-smiley):not(.avatar)),'
    . '.entry-content p:has(> a > img:not(.emoji):not(.wp-smiley):not(.avatar)){'
    . 'text-align:center!important;margin:20px 0 10px!important}'
    . '.entry-content p>img:not(.emoji):not(.wp-smiley):not(.avatar),'
    . '.entry-content p>a>img:not(.emoji):not(.wp-smiley):not(.avatar),'
    . '.entry-content>img:not(.emoji):not(.wp-smiley):not(.avatar),'
    . '.entry-content figure.wp-block-image img,'
    . '.entry-content .wp-caption img{'
    . 'display:block!important;margin:0 auto!important;max-width:100%!important;height:auto!important;'
    . 'border-radius:12px!important;box-shadow:0 10px 26px -14px rgba(31,28,24,.16)}'
    . '.entry-content figure.wp-block-image,'
    . '.entry-content .wp-caption{text-align:center!important;margin:20px auto!important}'
    . '.entry-content p:has(> img:not(.emoji):not(.wp-smiley):not(.avatar))+p:has(> em:only-child),'
    . '.entry-content p:has(> a > img:not(.emoji):not(.wp-smiley):not(.avatar))+p:has(> em:only-child),'
    . '.entry-content figure.wp-block-image figcaption,'
    . '.entry-content .wp-caption-text{'
    . 'text-align:center!important;font-family:var(--lit-serif);font-size:13.5px!important;'
    . 'line-height:1.55!important;color:var(--lit-muted)!important;margin-top:-2px!important;'
    . 'margin-bottom:22px!important;padding:0 12px!important}'
    . '.entry-image,.entry-image-float{border-radius:12px!important;overflow:hidden!important;text-align:center!important}'
    . '.entry-image img,.entry-image-float img{display:block!important;margin:0 auto!important;border-radius:12px!important}'
    . '.box-blog-post .box-image{border-radius:12px!important;overflow:hidden!important}'
    . '.aitype-ui-shot{margin-left:auto!important;margin-right:auto!important}'
    . $end;

$pattern = '/' . preg_quote($start, '/') . '.*?' . preg_quote($end, '/') . '/s';
if (preg_match($pattern, $css)) {
    $new_css = preg_replace($pattern, $block, $css, 1);
    $mode = 'REPLACED';
} else {
    $new_css = rtrim($css) . "\n" . $block;
    $mode = 'APPENDED';
}

set_theme_mod('html_custom_css', $new_css);

$verify = (string) get_theme_mod('html_custom_css', '');
$ok = (strpos($verify, $start) !== false && strpos($verify, 'border-radius:12px!important') !== false);
echo "MODE={$mode} LEN_OLD=" . strlen($css) . " LEN_NEW=" . strlen($verify) . " VERIFY=" . ($ok ? 'OK' : 'FAIL') . "\n";
if (!$ok) {
    exit(2);
}

<?php
/**
 * Remove all border-bottom and bottom-heavy box-shadow on article tables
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

$start = '/* AITYPE_TABLE_CLEAN_START */';
$end   = '/* AITYPE_TABLE_CLEAN_END */';

$block = $start
    . '.entry-content table,.wp-block-table table{'
    . 'border-collapse:separate!important;border-spacing:0!important;'
    . 'background:var(--lit-card)!important;border:none!important;border-bottom:none!important;'
    . 'border-radius:10px!important;overflow:hidden!important;box-shadow:none!important}'
    . '.entry-content table thead,.entry-content table tbody,.entry-content table tfoot,.entry-content table tr,'
    . '.wp-block-table table thead,.wp-block-table table tbody,.wp-block-table table tfoot,.wp-block-table table tr{'
    . 'border:none!important;border-bottom:none!important}'
    . '.entry-content th,.wp-block-table th{'
    . 'background:#EFE8DA!important;color:var(--lit-ink)!important;'
    . 'font-family:var(--lit-serif)!important;font-weight:600!important;'
    . 'border:none!important;border-bottom:none!important;padding:12px 15px}'
    . '.entry-content td,.wp-block-table td{'
    . 'background:#FFFDF9!important;border:none!important;border-bottom:none!important;'
    . 'padding:11px 15px;line-height:1.65}'
    . '.entry-content tbody tr:nth-child(even) td,.wp-block-table tbody tr:nth-child(even) td{'
    . 'background:#F6F1E7!important}'
    . '@media(max-width:767px){'
    . '.entry-content th,.entry-content td,.wp-block-table th,.wp-block-table td{padding:8px 10px!important}'
    . '}'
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
$ok = (strpos($verify, $start) !== false && strpos($verify, 'border-collapse:separate!important') !== false && strpos($verify, 'border:none!important;border-bottom:none!important') !== false);
echo "MODE={$mode} LEN_OLD=" . strlen($css) . " LEN_NEW=" . strlen($verify) . " VERIFY=" . ($ok ? 'OK' : 'FAIL') . "\n";
if (!$ok) {
    exit(2);
}

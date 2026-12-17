<?php
if (!defined('ABSPATH')) { exit(1); }
$c = get_post(308)->post_content;
file_put_contents('/opt/ai_agent/about/about308_before_fullwidth.txt', $c);
$c = preg_replace('/\[ux_image id="3966"[^\]]*\]\s*/', '', $c, 1, $n1);
$c = preg_replace('/\[ux_banner height="500px" height__sm="99.99%" bg_color="rgb\(255,255,255\)"\]/', '[ux_banner height="500px" height__sm="99.99%" bg="3966" bg_size="original" bg_color="rgb(31,23,19)" bg_pos="50% 50%"]', $c, 1, $n2);
wp_update_post(['ID'=>308,'post_content'=>wp_slash($c)]);
echo "img_removed=$n1 banner_updated=$n2\n";

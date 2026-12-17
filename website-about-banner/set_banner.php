<?php
if (!defined('ABSPATH')) { exit(1); }
require_once ABSPATH.'wp-admin/includes/file.php';
require_once ABSPATH.'wp-admin/includes/media.php';
require_once ABSPATH.'wp-admin/includes/image.php';
$src='/opt/ai_agent/about/about-banner-ai-type.webp'; $tmp=wp_tempnam($src); copy($src,$tmp);
$id=media_handle_sideload(['name'=>'about-banner-ai-type.webp','tmp_name'=>$tmp],0,'Banner nền trang Giới thiệu AI Type');
if (is_wp_error($id)) { echo 'ERR '.$id->get_error_message()."\n"; exit(2); }
update_post_meta($id,'_wp_attachment_image_alt','Banner nền trang Giới thiệu AI Type');
$c=get_post(308)->post_content; file_put_contents('/opt/ai_agent/about/about308_before.txt',$c);
$n=0; $c=str_replace('[ux_image id="1791"','[ux_image id="'.$id.'"',$c,$n);
wp_update_post(['ID'=>308,'post_content'=>wp_slash($c)]);
echo "new_id=$id replaced=$n\n";

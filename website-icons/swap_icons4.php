<?php
if (!defined('ABSPATH')) { exit(1); }
require_once ABSPATH.'wp-admin/includes/file.php';
require_once ABSPATH.'wp-admin/includes/media.php';
require_once ABSPATH.'wp-admin/includes/image.php';
$map = [1445=>['luu-cuc-bo','Biểu tượng lưu cục bộ an toàn'],1567=>['da-nen-tang','Biểu tượng đa nền tảng và tự cập nhật'],1566=>['3-tang-ai','Biểu tượng ba tầng AI liền mạch'],1565=>['ho-tro','Biểu tượng hỗ trợ trực tiếp']];
$content = get_post(57)->post_content;
file_put_contents('/opt/ai_agent/icons/home57_before4.txt', $content);
foreach ($map as $old => [$slug,$title]) {
  $src="/opt/ai_agent/icons/icon-aitype-$slug.webp"; $tmp=wp_tempnam($src); copy($src,$tmp);
  $id=media_handle_sideload(['name'=>"icon-aitype-$slug.webp",'tmp_name'=>$tmp],0,$title);
  if (is_wp_error($id)) { echo "ERR $slug ".$id->get_error_message()."\n"; exit(2); }
  update_post_meta($id,'_wp_attachment_image_alt',$title);
  $n=0; $content=str_replace('img="'.$old.'"','img="'.$id.'"',$content,$n);
  global $wpdb; $other=$wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM {$wpdb->posts} WHERE ID<>57 AND post_status IN ('publish','draft') AND post_content LIKE %s",'%img="'.$old.'"%'));
  echo "$old -> $id replaced=$n other_posts_using_old=$other\n";
}
wp_update_post(['ID'=>57,'post_content'=>wp_slash($content)]);
echo "DONE\n";

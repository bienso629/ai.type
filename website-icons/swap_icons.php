<?php
if (!defined('ABSPATH')) { exit(1); }
require_once ABSPATH.'wp-admin/includes/file.php';
require_once ABSPATH.'wp-admin/includes/media.php';
require_once ABSPATH.'wp-admin/includes/image.php';

$map = [ // old id => [slug, title]
  3011=>['viet-bai','Biểu tượng viết bài SEO'],
  3599=>['anh-ai','Biểu tượng tạo và sửa ảnh AI'],
  3598=>['website','Biểu tượng quản lý website và báo cáo'],
  3013=>['giong-doc','Biểu tượng giọng đọc AI và podcast'],
  2992=>['dung-video','Biểu tượng dựng video AI'],
  3597=>['tai-video','Biểu tượng tải video và tăng trưởng'],
  3234=>['chatbot','Biểu tượng chatbot và trợ lý'],
  3596=>['lich-dang','Biểu tượng lịch đăng bài'],
];
$post = get_post(57);
$content = $post->post_content;
file_put_contents('/opt/ai_agent/icons/home57_before.txt', $content);
foreach ($map as $old => [$slug,$title]) {
  $src = "/opt/ai_agent/icons/icon-aitype-$slug.webp";
  $tmp = wp_tempnam($src); copy($src,$tmp);
  $id = media_handle_sideload(['name'=>"icon-aitype-$slug.webp",'tmp_name'=>$tmp], 0, $title);
  if (is_wp_error($id)) { echo "ERR $slug: ".$id->get_error_message()."\n"; exit(2); }
  update_post_meta($id,'_wp_attachment_image_alt',$title);
  $n = 0;
  $content = str_replace('img="'.$old.'"', 'img="'.$id.'"', $content, $n);
  echo "$old -> $id ($slug) replaced=$n\n";
}
wp_update_post(['ID'=>57,'post_content'=>wp_slash($content)]);
echo "DONE\n";

<?php
if (!defined('ABSPATH')) { exit(1); }
$css=(string)get_theme_mod('html_custom_css','');
if (trim($css)==='') { fwrite(STDERR,"empty css\n"); exit(1); }
$s='/* AITYPE_HEADER_CLEAN_START */'; $e='/* AITYPE_HEADER_CLEAN_END */';
$b=$s.'.header-main,.header-wrapper,.header-wrapper.stuck,.stuck .header-main,.header-bottom,.header-top{border-bottom:none!important;border:none!important;box-shadow:none!important}.header-shadow .header-wrapper,.layout-shadow #wrapper{box-shadow:none!important}'.$e;
$p='/'.preg_quote($s,'/').'.*?'.preg_quote($e,'/').'/s';
if (preg_match($p,$css)) { $n=preg_replace($p,$b,$css,1); $m='REPLACED'; } else { $n=rtrim($css)."\n".$b; $m='APPENDED'; }
set_theme_mod('html_custom_css',$n);
$v=(string)get_theme_mod('html_custom_css','');
echo "MODE=$m OK=".((strpos($v,$s)!==false)?'yes':'no')."\n";

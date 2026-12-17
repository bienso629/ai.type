$(window).on('action:ajaxify.end', function (event, data) {
    // 1. Phục hồi Highlight cho các Tab (vì Header không được render lại khi điều hướng AJAX)
    var relative_path = window.config ? window.config.relative_path : '';
    $('.weibo-top-tabs a.weibo-tab-link').removeClass('text-body border-bottom border-primary border-3').addClass('text-muted');
    
    // Nếu vào trang friends
    if (data.url === 'friends') {
        $('.weibo-top-tabs a.weibo-tab-link[href="' + relative_path + '/friends"]').removeClass('text-muted').addClass('text-body border-bottom border-primary border-3');
    } else if (data.url === 'recent' || data.url === '') {
        // Nếu ở trang chủ Thế giới
        $('.weibo-top-tabs a.weibo-tab-link[href="' + relative_path + '/"]').removeClass('text-muted').addClass('text-body border-bottom border-primary border-3');
    }

    if (data.tpl_url === 'recent' || data.url === '') {
        require(['api', 'alerts', 'bootbox', 'uploader'], function (api, alerts, bootbox, uploader) {
            var txt = $('#weibo-quick-post-content');
            var $categoryDropdown = $('.weibo-category-selector-wrapper [component="category-selector"]');
            var customSelectedCid = ajaxify.data.cid || 1;

            if ($categoryDropdown.length) {
                require(['categorySelector'], function (categorySelector) {
                    categorySelector.init($categoryDropdown, {
                        onSelect: function (category) {
                            customSelectedCid = category.cid;
                        }
                    });

                    // Nếu đang ở /category/:cid thì tự auto chọn cid đó
                    if (ajaxify.data.cid) {
                        categorySelector.selectCategory(ajaxify.data.cid, $categoryDropdown);
                    }
                });
            }

            // Handle action buttons
            $('.weibo-action-btn').off('click').on('click', function (e) {
                e.preventDefault();
                var action = $(this).data('action');

                if (action === 'image') {
                    // Tạo một hidden input file đa lựa chọn (multiple)
                    var $input = $('<input type="file" multiple accept="image/*,video/*,audio/*" style="display:none;" />');
                    $('body').append($input); // Gắn tạm vào DOM để chạy cho chuẩn

                    var $btn = $(this); // Lưu lại nút

                    $input.on('change', function (e) {
                        var files = e.target.files;
                        if (!files || !files.length) {
                            $input.remove();
                            return;
                        }

                        // Sử dụng FormData để gửi nhiều file đến API tải lên của NodeBB 
                        var formData = new FormData();
                        for (var i = 0; i < files.length; i++) {
                            formData.append('files[]', files[i]);
                        }

                        // Khóa phím Upload hiển thị đang quay
                        var originalHtml = $btn.html();
                        $btn.html('<i class="fa fa-spinner fa-spin"></i>').prop('disabled', true);

                        $.ajax({
                            url: config.relative_path + '/api/post/upload',
                            method: 'POST',
                            data: formData,
                            processData: false,
                            contentType: false,
                            headers: {
                                'x-csrf-token': config.csrf_token
                            },
                            success: function (res) {
                                var uploaded = [];
                                var data = res.responseJSON || res;
                                if (data && data.response) {
                                    if (data.response.images) uploaded = uploaded.concat(data.response.images);
                                    if (data.response.files) uploaded = uploaded.concat(data.response.files);
                                } else {
                                    uploaded = Array.isArray(data) ? data : [data];
                                }

                                var injectedText = '';
                                uploaded.forEach(function (u) {
                                    if (!u) return;
                                    var url = u.url ? u.url : (typeof u === 'string' ? u : (u.path || ''));
                                    if (url) {
                                        injectedText += '\n![](' + url + ')\n';
                                    }
                                });
                                txt.val(txt.val() + injectedText);
                                txt.focus();

                                $btn.html(originalHtml).prop('disabled', false);
                                $input.remove(); // Dọn dẹp DOM
                            },
                            error: function (err) {
                                require(['alerts'], function (alerts) {
                                    alerts.error(err.responseJSON ? err.responseJSON.error : 'Có lỗi khi tải lên');
                                });
                                $btn.html(originalHtml).prop('disabled', false);
                                $input.remove();
                            }
                        });
                    });

                    // Kích hoạt bật bảng chọn file của OS
                    $input.click();
                }
            });

            $('#weibo-quick-post-form').off('submit').on('submit', function (e) {
                e.preventDefault();
                var content = txt.val();
                var btn = $('#weibo-quick-post-btn');
                if (!content) return;

                btn.prop('disabled', true);

                // Lấy cid từ component Category Selector
                var cid = $categoryDropdown.attr('data-cid') || customSelectedCid;

                // Lọc bỏ markdown link hình / audio / thẻ a để có title bằng chữ tự nhiên
                var plainText = content
                    .replace(/!\[.*?\]\([^)]+\)/g, '')   // Xóa image markdown
                    .replace(/\[.*?\]\([^)]+\)/g, '')    // Xóa link / audio markdown
                    .replace(/\[.*?\]\(<[^>]+>\)/g, '')  // Xóa link / audio syntax <url>
                    .replace(/https?:\/\/[^\s]+/g, '')   // Xóa raw url
                    .trim();

                // Sinh tự động title, độ dài 40 kí tự
                var title = plainText.substring(0, 40);
                if (plainText.length > 40) {
                    title += '...';
                }

                // Nếu nội dung toàn ảnh (plainText rỗng), dùng fallback
                if (!title) {
                    title = 'Chia sẻ trạng thái mới';
                }

                api.post('/topics', {
                    cid: cid,
                    title: title,
                    content: content
                }).then(function (result) {
                    btn.prop('disabled', false);
                    txt.val('');
                    alerts.success('Tạo trạng thái thành công!');
                    // Load lại view hiện tại
                    ajaxify.refresh();
                }).catch(function (err) {
                    btn.prop('disabled', false);
                    alerts.error(err);
                });
            });
        });
    }
});

// Xử lý các sự kiện tải trang, tải thêm post trong chủ đề, và tải thêm topic (Load More / Infinite Scroll)
$(window).on('action:ajaxify.end action:posts.loaded action:topics.loaded', function () {

    // 0. Xử lý nút Reply trực tiếp trên Feed
    $('[component="category"]').off('click', '.weibo-reply-action').on('click', '.weibo-reply-action', function (e) {
        e.preventDefault();
        var tid = $(this).data('tid');
        var title = $(this).data('title') || 'Trả lời bài viết';
        require(['composer'], function (composer) {
            // composer.newReply(tid, pid, title, text)
            composer.newReply(tid, undefined, title, '');
        });
    });

    // 0. Xử lý nút Like trực tiếp trên Feed
    $('[component="category"]').off('click', '.weibo-like-action').on('click', '.weibo-like-action', function (e) {
        e.preventDefault();
        var $btn = $(this);
        var pid = $btn.data('pid');
        if (!pid) return; // Không có mainPid

        var isUpvoted = $btn.hasClass('upvoted');

        require(['api', 'alerts'], function (api, alerts) {
            if (isUpvoted) {
                api.del('/posts/' + pid + '/vote').then(function () {
                    $btn.removeClass('upvoted text-danger');
                    var $cnt = $btn.find('.vote-count');
                    $cnt.text(parseInt($cnt.text() || 0, 10) - 1);
                }).catch(function (err) { alerts.error(err); });
            } else {
                api.put('/posts/' + pid + '/vote', { delta: 1 }).then(function () {
                    $btn.addClass('upvoted text-danger');
                    var $cnt = $btn.find('.vote-count');
                    $cnt.text(parseInt($cnt.text() || 0, 10) + 1);
                }).catch(function (err) { alerts.error(err); });
            }
        });
    });

    // Helper: Tự động gắn class float 1/2 cho ảnh dọc (9:16, 2:3, 3:4, 4:5) và ảnh vuông 1:1 (ratio 0.35 - 1.12, tránh icon nhỏ < 150px)
    function applySquareImageFloat($img, $target) {
        if (!$img || !$img.length || !$target || !$target.length) return;
        var evaluate = function () {
            var el = $img[0];
            if (!el) return;
            var w = el.naturalWidth || parseInt(el.getAttribute('width'), 10) || 0;
            var h = el.naturalHeight || parseInt(el.getAttribute('height'), 10) || 0;
            if (!w || !h) return;
            var ratio = w / h;
            if (w >= 150 && h >= 150 && ratio >= 0.35 && ratio <= 1.12) {
                $target.addClass('weibo-media-float');
                // Nếu phần tử float nằm cùng <p> với chữ (vd: <p><a><img></a><br>Text</p>),
                // gỡ <br> thừa ngay sau nó và nhấc ra ngay trước <p> (nếu ở đầu đoạn) để tránh rule CSS p:has(> a:only-child > img) ghi đè width: 100%
                if ($target.is('img, a')) {
                    var targetNode = $target[0];
                    var parentP = targetNode.parentNode;
                    var nextNode = targetNode.nextSibling;
                    while (nextNode && nextNode.nodeType === 3 && nextNode.textContent.trim() === '') {
                        var wsAfter = nextNode;
                        nextNode = nextNode.nextSibling;
                        if (parentP && parentP.tagName === 'P') {
                            parentP.removeChild(wsAfter);
                        }
                    }
                    if (nextNode && nextNode.nodeType === 1 && nextNode.tagName === 'BR') {
                        nextNode.parentNode.removeChild(nextNode);
                    }
                    if (parentP && parentP.tagName === 'P' && parentP.parentNode) {
                        var firstNode = parentP.firstChild;
                        while (firstNode && firstNode.nodeType === 3 && firstNode.textContent.trim() === '') {
                            firstNode = firstNode.nextSibling;
                        }
                        if (firstNode === targetNode) {
                            parentP.parentNode.insertBefore(targetNode, parentP);
                        }
                    }
                }
            } else {
                $target.removeClass('weibo-media-float');
            }
        };
        $img.off('load.weiboFloat').on('load.weiboFloat', evaluate);
        evaluate();
    }

    // 1. Xử lý ảnh dạng Grid Album (Weibo-style) cho Feed / danh sách bài viết
    // Phần CSS Grid đã được di chuyển hoàn toàn sang weibo.scss để đồng bộ Giao diện Sáng/Tối

    $('.weibo-post .post-content').each(function () {
        var $content = $(this);
        if ($content.data('grid-initialized')) return;
        $content.data('grid-initialized', true);

        var children = $content.contents();
        var currentGroup = [];
        var groupsToBuild = [];
        var mixedInlineTargets = [];

        function flushGroup() {
            if (currentGroup.length > 0) {
                var $firstImg = currentGroup[0];
                var $target = $firstImg.parent('p');
                if (!$target.length) {
                    $target = $firstImg;
                }
                groupsToBuild.push({
                    images: currentGroup,
                    target: $target
                });
                currentGroup = [];
            }
        }

        children.each(function () {
            var $el = $(this);
            if (this.nodeType === 3) { // Text node
                if (this.textContent.trim() !== '') {
                    flushGroup();
                }
                return;
            }

            if (this.nodeType === 1) { // Element node
                if ($el.is('.weibo-fb-embed, .weibo-yt-embed, .weibo-video-facade') || $el.find('.weibo-video-facade').length) {
                    flushGroup();
                    return;
                }
                var $imgs = $el.find('img:not(.emoji, .avatar, .weibo-facade-img, [alt="😎"])');
                if ($el.is('img:not(.emoji, .avatar, .weibo-facade-img, [alt="😎"])')) {
                    $imgs = $el;
                }

                if ($imgs.length > 0) {
                    var clone = $el.clone();
                    clone.find('img, script, style').remove();
                    var hasText = clone.text().trim() !== '';

                    if (!hasText) {
                        $imgs.each(function () {
                            currentGroup.push($(this));
                        });
                    } else {
                        flushGroup();
                        // Trường hợp <p> chứa 1 ảnh kèm chữ (vd: <p><img ...><br>Nội dung...</p>)
                        if ($el.is('p') && $imgs.length === 1) {
                            var $singleImg = $imgs.first();
                            var imgHolder = $singleImg.parent('a').length ? $singleImg.parent('a')[0] : $singleImg[0];
                            // Kiểm tra xem ảnh có đứng ngay đầu thẻ <p> không
                            var isLeading = false;
                            var firstChild = $el[0].firstChild;
                            while (firstChild && firstChild.nodeType === 3 && firstChild.textContent.trim() === '') {
                                firstChild = firstChild.nextSibling;
                            }
                            if (firstChild === imgHolder) {
                                isLeading = true;
                            }
                            mixedInlineTargets.push({
                                $p: $el,
                                $img: $singleImg,
                                $holder: $(imgHolder),
                                isLeading: isLeading
                            });
                        }
                    }
                } else {
                    flushGroup();
                }
            }
        });
        flushGroup();

        if (groupsToBuild.length === 0 && mixedInlineTargets.length === 0) return;

        // Lấy link topic để chuyển trang khi nhấp vào hình
        var topicUrl = $content.closest('li[component="category/topic"]').find('a[href*="/topic/"]').attr('href') || '#';

        // Xử lý các ảnh đơn nằm chung thẻ <p> với chữ (vd: <p><img ...><br>Nội dung...</p>)
        mixedInlineTargets.forEach(function (item) {
            if (item.isLeading) {
                var $grid = $('<div class="weibo-img-grid grid-1"></div>');
                $grid.insertBefore(item.$p);

                // Gỡ <br> thừa ngay sau ảnh ở đầu đoạn <p> để chữ bên phải thẳng hàng mép trên ảnh
                var nextNode = item.$holder[0].nextSibling;
                while (nextNode && nextNode.nodeType === 3 && nextNode.textContent.trim() === '') {
                    var wsNode = nextNode;
                    nextNode = nextNode.nextSibling;
                    wsNode.parentNode.removeChild(wsNode);
                }
                if (nextNode && nextNode.nodeType === 1 && nextNode.tagName === 'BR') {
                    nextNode.parentNode.removeChild(nextNode);
                }

                item.$img.detach();
                if (item.$holder[0] !== item.$img[0] && item.$holder.length && item.$holder.html().trim() === '') {
                    item.$holder.remove();
                }

                var $wrap = $('<a href="' + topicUrl + '" class="grid-img-wrap text-decoration-none fb-skeleton-loading"></a>');
                $wrap.append(item.$img);
                item.$img.on('load', function () {
                    $wrap.removeClass('fb-skeleton-loading');
                }).each(function () {
                    if (this.complete) item.$img.trigger('load');
                });
                $grid.append($wrap);
                applySquareImageFloat(item.$img, $grid);
            } else {
                applySquareImageFloat(item.$img, item.$holder);
            }
        });

        groupsToBuild.forEach(function (group) {
            var $images = $(group.images.map(function ($img) { return $img[0]; }));
            var num = $images.length;
            var $target = group.target;

            var $grid = $('<div class="weibo-img-grid"></div>');
            $grid.addClass(num === 1 ? 'grid-1' : (num === 2 ? 'grid-2' : 'grid-3'));

            // Chèn grid vào trước phần tử mục tiêu
            $grid.insertBefore($target);

            // Bóc tách hình khỏi cấu trúc thẻ <p> mặc định
            $images.each(function () {
                var $img = $(this);
                var $p = $img.parent('p');
                $img.detach();
                if ($p.length && $p.html().trim() === '') {
                    $p.remove();
                }
            });

            // Append hình ảnh vào grid
            var limit = Math.min(3, num);
            $images.each(function (i) {
                if (i >= limit) return;
                var $img = $(this);
                var $wrap = $('<a href="' + topicUrl + '" class="grid-img-wrap text-decoration-none fb-skeleton-loading"></a>');
                $wrap.append($img);

                // Bắt sự kiện load xong ảnh để xóa class skeleton và kiểm tra ảnh vuông 1:1
                $img.on('load', function() {
                    $wrap.removeClass('fb-skeleton-loading');
                }).each(function() {
                    if(this.complete) $img.trigger('load');
                });

                if (num === 1) {
                    applySquareImageFloat($img, $grid);
                }

                if (i === 2 && num > 3) {
                    var leftover = num - limit;
                    $wrap.append('<div class="more-images-overlay">+' + leftover + '</div>');
                }
                $grid.append($wrap);
            });
        });
    });

    // 1b. Kiểm tra lại các grid-1 đã khởi tạo và ảnh vuông 1:1 trong chi tiết bài viết / trang nhóm
    $('.weibo-post .post-content > .weibo-img-grid.grid-1').each(function () {
        var $grid = $(this);
        var $img = $grid.find('img:not(.emoji):not(.avatar)').first();
        if ($img.length) {
            applySquareImageFloat($img, $grid);
        }
    });

    $('[component="post/content"]').each(function () {
        var $content = $(this);
        $content.find('img:not(.emoji):not(.avatar):not([alt="😎"])').each(function () {
            var $img = $(this);
            if ($img.parentsUntil($content, '.weibo-img-grid, blockquote, table, li').length) return;

            var $target = $img;
            var $a = $img.parent('a');
            var $p = $a.length ? $a.parent('p') : $img.parent('p');

            if ($p.length && $p.parent()[0] === $content[0]) {
                var $clone = $p.clone();
                $clone.find('img, br, script, style').remove();
                var hasText = $clone.text().trim() !== '';
                var imgCount = $p.find('img:not(.emoji):not(.avatar)').length;
                if (!hasText && imgCount === 1) {
                    $target = $p;
                } else if (imgCount === 1) {
                    $target = $a.length ? $a : $img;
                } else {
                    return;
                }
            } else if ($a.length && $a.parent()[0] === $content[0]) {
                $target = $a;
            } else if ($img.parent()[0] !== $content[0]) {
                return;
            }

            applySquareImageFloat($img, $target);
        });
    });

    // 2. Lọc các bài post dài để thêm nút "Mở rộng" không gây Forced Reflow (gom đọc layout trước, ghi DOM sau)
    var initSeeMoreBatched = function () {
        var candidates = [];
        $('.weibo-post .post-content').each(function () {
            var $content = $(this);
            if ($content.data('seemore-initialized') || $content.hasClass('see-more-expanded') || $content.hasClass('see-more-released')) return;
            $content.data('seemore-initialized', true);
            candidates.push(this);
        });
        if (!candidates.length) return;

        // Pha 1: chỉ ĐỌC kích thước của toàn bộ card (không xen kẽ ghi DOM)
        var overflowing = [];
        for (var i = 0; i < candidates.length; i++) {
            var el = candidates[i];
            if (el.scrollHeight > el.clientHeight + 15) {
                overflowing.push(el);
            }
        }

        // Pha 2: chỉ GHI DOM nút Mở rộng cho những card thực sự bị tràn
        overflowing.forEach(function (el) {
            var $content = $(el);
            var $fade = $('<div class="see-more-fade" style="position: absolute; bottom: 0; left: 0; right: 0; height: 120px; background: linear-gradient(to bottom, transparent, var(--bs-body-bg)); pointer-events: none; z-index: 1;"></div>');
            var $btnContainer = $('<div class="text-center see-more-btn-container" style="position: absolute; bottom: 15px; left: 0; right: 0; z-index: 2;"></div>');
            var $btn = $('<button type="button" class="btn btn-sm px-4" style="color: var(--bs-body-color); font-weight: 600; background: var(--bs-dark); border: 0px solid var(--bs-border-color); border-radius: 20px; box-shadow: 0 4px 6px rgba(0,0,0,0.3);">Mở rộng</button>');
            $btnContainer.append($btn);
            $content.append($fade);
            $content.append($btnContainer);

            $btn.on('click', function () {
                $content.removeClass('see-more-expanded').addClass('see-more-released');
                $fade.remove();
                $btnContainer.remove();
            });
        });
    };

    if (window.requestIdleCallback) {
        window.requestIdleCallback(initSeeMoreBatched, { timeout: 600 });
    } else {
        setTimeout(initSeeMoreBatched, 120);
    }

    // 3. Tự động nhận diện Video Dọc (Facebook Reels, TikTok, YouTube Shorts)
    $('.weibo-post .post-content iframe, [component="post/content"] iframe').each(function () {
        var $iframe = $(this);
        var src = $iframe.attr('src') || '';
        var isVertical = false;

        // Bắt link Facebook Reels (đã decode URL hoặc chưa)
        if (src.indexOf('facebook.com') !== -1 && (src.indexOf('%2Freel%2F') !== -1 || src.indexOf('/reel/') !== -1 || src.indexOf('%2Freal%2F') !== -1 || src.indexOf('/real/') !== -1 || src.indexOf('%2Fshare%2Fr%2F') !== -1 || src.indexOf('/share/r/') !== -1)) {
            isVertical = true;
        }
        // Bắt link TiKTok
        else if (src.indexOf('tiktok.com') !== -1) {
            isVertical = true;
        }
        // Bắt Youtube Shorts
        else if (src.indexOf('youtube.com') !== -1 && (src.indexOf('%2Fshorts%2F') !== -1 || src.indexOf('/shorts/') !== -1)) {
            isVertical = true;
        }

        // Với Facebook embeds đã được phân loại ở Backend (weibo-fb-embed)
        var $fbWrapper = $iframe.closest('.weibo-fb-embed');
        if ($fbWrapper.length) {
            if ($fbWrapper.hasClass('fb-vertical') || (isVertical && src.indexOf('facebook.com') !== -1)) {
                $fbWrapper.addClass('fb-vertical weibo-media-float');
            }
            // Thêm hiệu ứng loading skeleton
            $fbWrapper.addClass('fb-skeleton-loading');
            $iframe.on('load', function() {
                $fbWrapper.removeClass('fb-skeleton-loading');
            });
            return;
        }

        if (isVertical) {
            var isFbReel = src.indexOf('facebook.com') !== -1;
            // Thường NodeBB hoặc plugin đặt iframe trong một div container để tạo tỷ lệ 16:9
            var $wrapper = $iframe.closest('.ratio, .iframe-container, .video-container');

            if ($wrapper.length) {
                // Xóa tỷ lệ 16:9 mặc định
                $wrapper.removeClass('ratio-16x9');
                if (isFbReel) {
                    $wrapper.addClass('weibo-media-float');
                }
                // Ghi đè CSS ép thành khung dọc 9:16
                $wrapper.css({
                    'padding-bottom': '177.77%', // Tỷ lệ vàng của 9:16 (16 / 9 = 1.7777...)
                    'height': '0'
                });
                $wrapper.css('aspect-ratio', '9/16'); // Chuẩn hiện đại
                
                // Thêm skeleton loading
                $wrapper.addClass('fb-skeleton-loading');
                $iframe.on('load', function() {
                    $wrapper.removeClass('fb-skeleton-loading');
                });
            } else {
                if (isFbReel) {
                    $iframe.addClass('weibo-media-float');
                    $iframe.css({
                        'aspect-ratio': '9/16',
                        'height': 'auto'
                    });
                } else {
                    // Nếu không có wrapper thì set thẳng vào iframe
                    $iframe.css({
                        'aspect-ratio': '9/16',
                        'height': '600px', // Đặt 1 độ cao cố định an toàn
                        'width': '100%'
                    });
                }
                
                // Thêm skeleton loading
                $iframe.addClass('fb-skeleton-loading');
                $iframe.on('load', function() {
                    $iframe.removeClass('fb-skeleton-loading');
                });
            }
        }
    });

    // 4. Chỉ xử lý âm thanh nếu trên trang có khung audio chưa được khởi tạo
    if ($('.weibo-waveform:not(.initialized)').length === 0) return;

    var initWaves = function () {
        $('.weibo-waveform:not(.initialized)').each(function () {
            var $el = $(this);
            $el.addClass('initialized'); // Đánh dấu đã khởi tạo

            // Lấy link mp3 từ thẻ a ẩn
            var audioUrl = $el.find('.weibo-audio-url').attr('href') || $el.data('audio');

            // Tạo khung HTML: Đã bỏ nút Play, chỉ giữ lại container sóng âm.
            // Thêm cursor: pointer để hiện bàn tay khi trỏ chuột vào, báo hiệu có thể click.
            $el.html('<div class="wave-container rounded" style="cursor: pointer;" title="Nhấn để Phát / Tạm dừng"></div>');

            var $wave = $el.find('.wave-container');

            // Vẽ sóng âm
            var wavesurfer = window.WaveSurfer.create({
                container: $wave[0],
                waveColor: 'rgba(255, 255, 255, 0.25)', // Màu xám mờ/trong suốt khi chưa chạy
                progressColor: '#00d2ff',               // Màu xanh Cyan rực rỡ khi chạy qua (sáng màu lên)
                cursorColor: '#ffffff',                 // Vạch kẻ trắng sáng
                barWidth: 2,
                barRadius: 3,
                cursorWidth: 2,
                height: 80,             // Tăng chiều cao
                barGap: 3,
                hideScrollbar: true,    // Ẩn thanh cuộn ngang
                responsive: true        // Tự động co giãn vừa vặn với khung
            });

            wavesurfer.load(audioUrl);

            // Xử lý lỗi đen ngòm (width=0) do DOM của NodeBB render chưa xong (đang ẩn)
            wavesurfer.on('ready', function () {
                var attempts = 0;
                var checkWidth = setInterval(function () {
                    attempts++;
                    // Nếu thẻ div chứa sóng âm đã có chiều rộng thực tế (>0)
                    if ($wave.width() > 0) {
                        clearInterval(checkWidth);
                        // Ép WaveSurfer vẽ lại sóng
                        window.dispatchEvent(new Event('resize'));
                    }
                    // Dừng kiểm tra sau khoảng 3 giây (30 x 100ms) để tránh treo trình duyệt
                    if (attempts > 30) {
                        clearInterval(checkWidth);
                    }
                }, 100);
            });

            // Gắn sự kiện click trực tiếp vào khung sóng âm để Phát/Tạm dừng
            $wave.on('click', function () {
                wavesurfer.playPause();
            });
        });
    };

    // Cơ chế tải thư viện thông minh (lách Webpack)
    if (window.WaveSurfer) {
        // Đã tải rồi thì vẽ luôn
        initWaves();
    } else if (!window._loadingWaveSurfer) {
        // Chưa tải thì bắt đầu tải bằng jQuery
        window._loadingWaveSurfer = true;
        $.getScript('https://unpkg.com/wavesurfer.js@6.3.0/dist/wavesurfer.js', function () {
            initWaves();
        });
    } else {
        // Nếu kịch bản đang được tải dở do lướt trang nhanh, chờ 1 chút rồi vẽ
        var checkExist = setInterval(function () {
            if (window.WaveSurfer) {
                clearInterval(checkExist);
                initWaves();
            }
        }, 100);
    }
});

// Tự động lắng nghe postMessage từ iframe Facebook để tự điều chỉnh chiều cao chính xác theo video
window.addEventListener('message', function (event) {
    if (!event || !event.data) return;
    var raw = event.data;
    var data = raw;

    if (typeof raw === 'string') {
        try {
            // Facebook thường thêm tiền tố an toàn "for (;;);" trước chuỗi JSON
            var cleanStr = raw.replace(/^for\s*\(\s*;;\s*\);?/, '').trim();
            if (cleanStr.charAt(0) === '{') {
                data = JSON.parse(cleanStr);
            }
        } catch (e) { }
    }

    if (data && typeof data === 'object') {
        var h = data.height || (data.data && data.data.height);
        var w = data.width || (data.data && data.data.width);

        if (h && typeof h === 'number' && h > 50) {
            var $candidates = $('.weibo-fb-embed iframe, iframe[src*="facebook.com/plugins"]');
            var $exact = $candidates.filter(function () { return this.contentWindow === event.source; });
            var $targets = $exact.length ? $exact : $candidates;

            $targets.each(function () {
                if ($exact.length || (event.origin && event.origin.indexOf('facebook.com') !== -1)) {
                    var $iframe = $(this);
                    var $wrapper = $iframe.closest('.weibo-fb-embed');
                    var isVerticalEmbed = $wrapper.hasClass('fb-vertical') || (w && h > w * 1.15);

                    if ($wrapper.length && isVerticalEmbed) {
                        $wrapper.removeClass('fb-horizontal').addClass('fb-vertical weibo-media-float');
                        $wrapper.css({
                            'height': '',
                            'aspect-ratio': '',
                            'max-width': '',
                            'margin': ''
                        });
                        $iframe.css({
                            'height': '',
                            'aspect-ratio': ''
                        });
                        $wrapper.removeClass('fb-skeleton-loading');
                        return;
                    }

                    if ($wrapper.length && $wrapper.hasClass('weibo-video-floating')) {
                        $wrapper.removeClass('fb-skeleton-loading');
                        return;
                    }

                    $iframe.css({
                        'height': h + 'px',
                        'aspect-ratio': 'auto'
                    });

                    if ($wrapper.length) {
                        $wrapper.css({
                            'height': 'auto',
                            'aspect-ratio': 'auto',
                            'max-width': '100%'
                        });
                        $wrapper.removeClass('fb-skeleton-loading');
                    }
                }
            });
        }
    }
});


// =========================================================
// SMART STICKY SIDEBAR (2-Way Scroll without scrollbars)
// Khi người dùng cuộn xuống -> Cột phải cuộn xuống, cuộn lên -> Cột phải cuộn lên
// =========================================================
(function () {
    var lastScrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
    var ticking = false;

    function updateSmartSidebar() {
        ticking = false;
        var $sidebar = $('[data-widget-area="sidebar"]');
        if (!$sidebar.length || $(window).width() < 992) {
            if ($sidebar.length) {
                $sidebar.css('top', '');
            }
            return;
        }

        var currentScrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
        var scrollDiff = currentScrollY - lastScrollY;

        // Cột Category đã cố định căn giữa trục dọc bằng CSS; nếu màn hình thấp hơn danh sách thì đồng bộ cuộn 2 chiều
        if ($sidebar.find('.categories-list').length && $sidebar.css('position') === 'fixed') {
            var el = $sidebar[0];
            if (el.scrollHeight > el.clientHeight && scrollDiff !== 0) {
                el.scrollTop = Math.max(0, Math.min(el.scrollHeight - el.clientHeight, el.scrollTop + scrollDiff));
            }
            lastScrollY = currentScrollY;
            return;
        }

        var windowHeight = $(window).height();
        var sidebarHeight = $sidebar.outerHeight(true);

        // Nếu sidebar thấp hơn chiều cao màn hình -> Ghim cố định top 20px
        if (sidebarHeight <= windowHeight - 40) {
            $sidebar.css('top', '20px');
            lastScrollY = currentScrollY;
            return;
        }

        // Nếu sidebar cao hơn màn hình -> Xử lý cuộn 2 chiều mượt mà
        var currentTop = parseInt($sidebar.css('top'), 10);
        if (isNaN(currentTop)) {
            currentTop = 20;
        }

        var maxTop = 20;
        var minTop = windowHeight - sidebarHeight - 20;

        var newTop = currentTop - scrollDiff;
        newTop = Math.max(minTop, Math.min(maxTop, newTop));

        $sidebar.css('top', newTop + 'px');
        lastScrollY = currentScrollY;
    }

    function onScroll() {
        if (!ticking) {
            requestAnimationFrame(updateSmartSidebar);
            ticking = true;
        }
    }

    $(window).on('scroll.smartSidebar resize.smartSidebar', onScroll);
    $(window).on('action:ajaxify.end action:posts.loaded action:topics.loaded', function () {
        lastScrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
        var $sidebar = $('[data-widget-area="sidebar"]');
        if ($sidebar.length && $sidebar.find('.categories-list').length && $(window).width() >= 992) {
            $sidebar.css('top', '');
        } else {
            $sidebar.css('top', '20px');
        }
        setTimeout(updateSmartSidebar, 200);
    });
})();

// =========================================================
// SIMPLELIGHTBOX SLIDE NEXT / PREV CHO ẢNH TRONG BÀI VIẾT
// Chặn hành vi mở tab ảnh mới, mở slide SimpleLightbox tại chỗ
// =========================================================
(function () {
    function isImageHref(href, imgSrc) {
        if (!href || href === '#') return true;
        if (imgSrc) {
            if (href === imgSrc) return true;
            try {
                if (decodeURI(href) === decodeURI(imgSrc)) return true;
            } catch (err) { }
        }
        if (/\.(?:jpe?g|png|gif|webp|avif|bmp|svg)(?:[?#].*)?$/i.test(href)) return true;
        if (href.indexOf('/assets/uploads/') !== -1 || href.indexOf('cdn1.type.vn') !== -1) return true;
        return false;
    }

    function getCleanCaption($img) {
        var cap = ($img.attr('title') || $img.attr('alt') || '').trim();
        if (!cap) return '';
        if (/\.(?:jpe?g|png|gif|webp|avif|bmp|svg)$/i.test(cap)) return '';
        if (/^[0-9_-]{8,}$/.test(cap)) return '';
        return cap;
    }

    $(document).off('click.weiboLightbox').on('click.weiboLightbox', '[component="post/content"] img:not(.emoji):not(.avatar):not(.weibo-facade-img):not([alt="😎"]), .topic-main-thumbnail img:not(.emoji):not(.avatar)', function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        if (typeof window.SimpleLightbox === 'undefined' || typeof window.SimpleLightbox.open !== 'function') return;
        if (document.querySelector('.slbElement')) return;

        var $clickedImg = $(this);
        // Tránh mở trùng nếu nằm trong khối .images-slide đã có SimpleLightbox riêng
        if ($clickedImg.closest('.images-slide').length) return;

        // Nếu ảnh nằm trong thẻ <a> trỏ sang trang ngoài (không phải link ảnh) thì giữ nguyên
        var $link = $clickedImg.closest('a');
        var clickedSrc = ($clickedImg.attr('src') || '').trim();
        if ($link.length) {
            var linkHref = ($link.attr('href') || '').trim();
            if (!isImageHref(linkHref, clickedSrc)) return;
        }

        // Trong trang chủ đề: gom toàn bộ ảnh của chủ đề để slide Next/Prev mượt mà
        // Trong trang nhóm / danh sách bài: gom theo từng bài viết
        var $topicScope = $clickedImg.closest('.topic');
        var $imgs;
        if ($topicScope.length) {
            $imgs = $topicScope.find('.topic-main-thumbnail img:not(.emoji):not(.avatar), [component="topic"] [component="post/content"] img:not(.emoji):not(.avatar):not([alt="😎"])');
        } else {
            $imgs = $clickedImg.closest('[component="post/content"]').find('img:not(.emoji):not(.avatar):not([alt="😎"])');
        }

        $imgs = $imgs.filter(function () {
            var $el = $(this);
            if ($el.closest('.images-slide').length) return false;
            var src = this.currentSrc || this.getAttribute('src');
            if (!src) return false;
            var $a = $el.closest('a');
            if ($a.length && !isImageHref(($a.attr('href') || '').trim(), ($el.attr('src') || '').trim())) {
                return false;
            }
            return true;
        });

        if (!$imgs.length) return;

        e.preventDefault();
        e.stopPropagation();

        var items = [];
        var captions = [];
        var startAt = 0;

        $imgs.each(function (idx) {
            var $img = $(this);
            var $a = $img.closest('a');
            var url = this.currentSrc || $img.attr('src') || '';
            if ($a.length) {
                var aHref = ($a.attr('href') || '').trim();
                if (aHref && aHref !== '#' && isImageHref(aHref, ($img.attr('src') || '').trim())) {
                    url = aHref;
                }
            }
            items.push(url);
            captions.push(getCleanCaption($img));
            if (this === $clickedImg[0]) {
                startAt = idx;
            }
        });

        window.SimpleLightbox.open({
            items: items,
            captions: captions,
            startAt: startAt,
            closeBtnCaption: 'Đóng',
            nextBtnCaption: 'Tiếp theo',
            prevBtnCaption: 'Trước đó',
            loadingCaption: 'Đang tải...'
        });
    });
})();

// =========================================================
// STICKY FLOATING MINI VIDEO PLAYER (GÓC DƯỚI KHI SCROLL)
// Giữ nguyên iframe tại chỗ trong DOM (không reload video) và
// chèn sibling placeholder giữ nguyên chiều cao bài viết
// =========================================================
(function () {
    var VIDEO_SELECTOR = '.weibo-fb-embed, .weibo-yt-embed, .post-content > .video-container, [component="post/content"] > .video-container, .post-content > video, [component="post/content"] > video';

    var activeBox = null;
    var isFloating = false;
    var placeholderEl = null;
    var controlsEl = null;
    var ticking = false;
    var activeWatchTimer = null;
    var dismissedSet = typeof WeakSet !== 'undefined' ? new WeakSet() : null;

    function isDismissed(el) {
        if (!el) return false;
        return dismissedSet ? dismissedSet.has(el) : !!el._weiboPipDismissed;
    }

    function setDismissed(el, val) {
        if (!el) return;
        if (dismissedSet) {
            if (val) dismissedSet.add(el);
            else dismissedSet.delete(el);
        } else {
            el._weiboPipDismissed = !!val;
        }
    }

    function stopBoxPlayer(box) {
        if (!box) return;
        // 1. Dừng hẳn thẻ <video> HTML5 nếu có
        var videos = box.tagName === 'VIDEO' ? [box] : Array.prototype.slice.call(box.querySelectorAll('video'));
        videos.forEach(function (vid) {
            try { vid.pause(); } catch (err) { }
        });
        // 2. Hủy & nạp lại iframe sạch (không autoplay, không ghi history) để tắt hẳn âm thanh/video Facebook & YouTube
        var iframes = Array.prototype.slice.call(box.querySelectorAll('iframe'));
        iframes.forEach(function (iframe) {
            try {
                if (iframe.contentWindow && (iframe.src || '').indexOf('youtube.com/embed') !== -1) {
                    iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'stopVideo', args: [] }), '*');
                }
            } catch (err) { }
            if (iframe.parentNode) {
                var fresh = iframe.cloneNode(true);
                var src = fresh.getAttribute('src') || '';
                if (src) {
                    src = src.replace(/([?&])autoplay=1\b/gi, '$1autoplay=0');
                    fresh.setAttribute('src', src);
                }
                fresh._weiboYtBound = false;
                iframe.parentNode.replaceChild(fresh, iframe);
            }
        });
        bindYoutubeListeners();
    }

    function startActiveWatcher() {
        if (activeWatchTimer) return;
        // Theo dõi chuyển focus trực tiếp từ iframe A sang iframe B (khi window đã blur sẵn)
        activeWatchTimer = setInterval(function () {
            if (!activeBox || !document.body.contains(activeBox)) {
                stopActiveWatcher();
                return;
            }
            checkActiveIframe();
        }, 200);
    }

    function stopActiveWatcher() {
        if (activeWatchTimer) {
            clearInterval(activeWatchTimer);
            activeWatchTimer = null;
        }
    }

    function ensureControls() {
        if (controlsEl && document.body.contains(controlsEl)) return controlsEl;
        controlsEl = document.createElement('div');
        controlsEl.id = 'weibo-pip-controls';
        controlsEl.className = 'weibo-pip-controls';
        controlsEl.innerHTML =
            '<button type="button" class="weibo-pip-btn weibo-pip-back" title="Quay lại bài viết"><i class="fa fa-arrow-up"></i> Về bài</button>' +
            '<button type="button" class="weibo-pip-btn weibo-pip-close" title="Đóng và tắt video"><i class="fa fa-times"></i></button>';
        document.body.appendChild(controlsEl);

        controlsEl.querySelector('.weibo-pip-back').addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            var target = placeholderEl || activeBox;
            if (target && target.scrollIntoView) {
                target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        });

        controlsEl.querySelector('.weibo-pip-close').addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            var box = activeBox;
            if (box) {
                setDismissed(box, true);
            }
            undock(true);
            stopBoxPlayer(box);
        });

        return controlsEl;
    }

    function positionControls() {
        if (!isFloating || !activeBox) return;
        var ctrl = ensureControls();
        var rect = activeBox.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        var rightOffset = Math.max(8, Math.round(window.innerWidth - rect.right));
        var bottomOffset = Math.max(8, Math.round(window.innerHeight - rect.top + 6));
        ctrl.style.right = rightOffset + 'px';
        ctrl.style.bottom = bottomOffset + 'px';
        ctrl.classList.add('is-visible');
    }

    function dock(box) {
        if (!box || !document.body.contains(box)) return;
        if (isFloating && activeBox === box) {
            positionControls();
            return;
        }
        if (isFloating && activeBox !== box) {
            undock(false);
        }

        var rect = box.getBoundingClientRect();
        var cs = window.getComputedStyle(box);
        var ph = document.createElement('div');
        ph.className = 'weibo-video-placeholder';
        if (box.classList.contains('weibo-media-float') || box.classList.contains('fb-vertical')) {
            ph.classList.add('weibo-media-float');
        }
        ph.style.height = Math.max(120, Math.round(rect.height)) + 'px';
        if (!ph.classList.contains('weibo-media-float')) {
            ph.style.marginTop = cs.marginTop;
            ph.style.marginBottom = cs.marginBottom;
        }
        ph.innerHTML = '<span>Video đang phát ở góc dưới màn hình</span>';

        if (box.parentNode) {
            box.parentNode.insertBefore(ph, box);
        }
        placeholderEl = ph;
        activeBox = box;
        isFloating = true;
        box.classList.add('weibo-video-floating');

        requestAnimationFrame(positionControls);
    }

    function undock(clearActive) {
        if (activeBox) {
            activeBox.classList.remove('weibo-video-floating');
        }
        if (placeholderEl && placeholderEl.parentNode) {
            placeholderEl.parentNode.removeChild(placeholderEl);
        }
        placeholderEl = null;
        isFloating = false;
        if (controlsEl) {
            controlsEl.classList.remove('is-visible');
        }
        if (clearActive) {
            activeBox = null;
            stopActiveWatcher();
        }
    }

    function findVideoBox(node) {
        if (!node || node.nodeType !== 1) return null;
        var box = node.closest ? node.closest(VIDEO_SELECTOR) : null;
        if (!box) return null;
        if (!box.closest('.post-content, [component="post/content"]')) return null;
        return box;
    }

    function activateBox(box) {
        if (!box || !document.body.contains(box)) return;
        if (activeBox && activeBox !== box) {
            var prevBox = activeBox;
            undock(true);
            stopBoxPlayer(prevBox);
        }
        activeBox = box;
        setDismissed(box, false);
        startActiveWatcher();
        scheduleCheck();
    }

    // Chuyển Video Facade trên Feed thành iframe phát thật:
    // - YouTube: nhấn 1 lần phát ngay (?autoplay=1)
    // - Facebook (plugins/video.php bỏ qua autoplay): tự động nâng cấp âm thầm sang iframe thật
    //   ngay khi người dùng tương tác thật (cuộn/di chuột/chạm) và video vào gần khung nhìn,
    //   để bấm 1 lần là phát ngay mà vẫn giữ 0 iframe Facebook lúc tải đầu (PageSpeed Insights).
    function hydrateFacebookFacade(facadeEl, fromClick) {
        if (!facadeEl || !facadeEl.parentNode) return;
        if (facadeEl.getAttribute('data-fb-hydrating') === '1') return;
        var src = facadeEl.getAttribute('data-iframe-src') || '';
        if (!src) return;
        facadeEl.setAttribute('data-fb-hydrating', '1');

        var box = facadeEl.closest('.weibo-fb-embed');
        var parent = facadeEl.parentNode;

        var playSrc = src;
        if (fromClick && !/[?&]autoplay=/.test(playSrc)) {
            playSrc += (playSrc.indexOf('?') !== -1 ? '&' : '?') + 'autoplay=true';
        }

        var addedRelative = false;
        if (parent && window.getComputedStyle(parent).position === 'static') {
            parent.style.position = 'relative';
            addedRelative = true;
        }

        var iframe = document.createElement('iframe');
        iframe.src = playSrc;
        iframe.frameBorder = '0';
        iframe.setAttribute('scrolling', 'no');
        iframe.setAttribute('allowfullscreen', 'true');
        iframe.setAttribute('allow', 'autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share');
        iframe.style.cssText = 'border:none;overflow:hidden;width:100%;border-radius:8px;display:block;';

        // Giữ poster phủ lên trên trong lúc iframe đang nạp để không nháy trắng hay giật khung
        facadeEl.style.position = 'absolute';
        facadeEl.style.inset = '0';
        facadeEl.style.width = '100%';
        facadeEl.style.height = '100%';
        facadeEl.style.zIndex = '2';
        facadeEl.style.transition = 'opacity 0.22s ease';

        parent.insertBefore(iframe, facadeEl);

        var cleaned = false;
        function revealIframe() {
            if (cleaned) return;
            cleaned = true;
            facadeEl.style.pointerEvents = 'none';
            facadeEl.style.opacity = '0';
            setTimeout(function () {
                if (facadeEl && facadeEl.parentNode) {
                    facadeEl.parentNode.removeChild(facadeEl);
                }
                if (addedRelative && parent && !parent.classList.contains('weibo-video-floating')) {
                    parent.style.position = '';
                }
            }, 240);
        }

        iframe.addEventListener('load', function () {
            setTimeout(revealIframe, 120);
        }, { once: true });
        setTimeout(revealIframe, 2000);

        if (fromClick && box) {
            activateBox(box);
        }
    }

    function activateVideoFacade(facadeEl) {
        if (!facadeEl || !facadeEl.parentNode) return;
        var src = facadeEl.getAttribute('data-iframe-src') || '';
        if (!src) return;
        var provider = facadeEl.getAttribute('data-video-provider') || '';

        if (provider === 'fb') {
            hydrateFacebookFacade(facadeEl, true);
            return;
        }

        var box = facadeEl.closest('.weibo-fb-embed, .weibo-yt-embed');
        var playSrc = src;
        if (provider === 'yt') {
            if (!/[?&]autoplay=/.test(playSrc)) {
                playSrc += (playSrc.indexOf('?') !== -1 ? '&' : '?') + 'autoplay=1';
            }
        }

        var iframe = document.createElement('iframe');
        iframe.src = playSrc;
        iframe.frameBorder = '0';
        iframe.setAttribute('allowfullscreen', 'true');
        iframe.title = 'YouTube video player';
        iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share');
        iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
        iframe.style.cssText = 'width: 100%; aspect-ratio: 16/9; border-radius: 8px;';

        facadeEl.parentNode.replaceChild(iframe, facadeEl);
        bindYoutubeListeners();
        if (box) {
            activateBox(box);
        }
    }

    $(document).off('click.weiboFacade keydown.weiboFacade')
        .on('click.weiboFacade', '.weibo-video-facade', function (e) {
            e.preventDefault();
            e.stopPropagation();
            activateVideoFacade(this);
        })
        .on('keydown.weiboFacade', '.weibo-video-facade', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                activateVideoFacade(this);
            }
        });

    // Tự động nâng cấp âm thầm các Facebook Video Facade gần khung nhìn sau tương tác thật đầu tiên
    var fbHydrationArmed = false;
    var fbObserver = null;

    function observeFacebookFacades() {
        if (!fbHydrationArmed) return;
        var facades = document.querySelectorAll('.weibo-video-facade[data-video-provider="fb"]:not([data-fb-hydrating="1"])');
        if (!facades.length) return;

        if ('IntersectionObserver' in window) {
            if (!fbObserver) {
                fbObserver = new IntersectionObserver(function (entries) {
                    entries.forEach(function (entry) {
                        if (entry.isIntersecting) {
                            fbObserver.unobserve(entry.target);
                            hydrateFacebookFacade(entry.target, false);
                        }
                    });
                }, { rootMargin: '500px 0px', threshold: 0.01 });
            }
            facades.forEach(function (el) {
                if (el.getAttribute('data-fb-observed') === '1') return;
                el.setAttribute('data-fb-observed', '1');
                fbObserver.observe(el);
            });
        } else {
            for (var i = 0; i < Math.min(2, facades.length); i++) {
                hydrateFacebookFacade(facades[i], false);
            }
        }
    }

    (function initFacebookAutoHydration() {
        var mmX = null;
        var mmY = null;
        var mmReady = false;
        function enableMouseMove() {
            setTimeout(function () { mmReady = true; }, 450);
        }
        if (document.readyState === 'complete') {
            enableMouseMove();
        } else {
            window.addEventListener('load', enableMouseMove, { once: true });
        }

        var immediateEvs = ['pointerdown', 'touchstart', 'keydown', 'wheel'];

        function armHydration(e) {
            if (fbHydrationArmed) return;
            if (e && e.isTrusted === false) return;
            if (e && e.type === 'scroll' && (window.scrollY || window.pageYOffset || 0) < 15) return;
            fbHydrationArmed = true;
            immediateEvs.forEach(function (ev) { window.removeEventListener(ev, armHydration, true); });
            window.removeEventListener('scroll', armHydration, true);
            window.removeEventListener('mousemove', onRealMouseMove, true);
            observeFacebookFacades();
        }

        function onRealMouseMove(e) {
            if (fbHydrationArmed || !mmReady || !e || e.isTrusted === false) return;
            if (mmX === null) { mmX = e.clientX; mmY = e.clientY; return; }
            if (Math.abs(e.clientX - mmX) + Math.abs(e.clientY - mmY) >= 25) {
                armHydration(e);
            }
        }

        immediateEvs.forEach(function (ev) {
            window.addEventListener(ev, armHydration, { passive: true, capture: true, once: true });
        });
        window.addEventListener('scroll', armHydration, { passive: true, capture: true });
        window.addEventListener('mousemove', onRealMouseMove, { passive: true, capture: true });

        $(window).off('.weiboFbHydrate')
            .on('action:ajaxify.end.weiboFbHydrate action:topics.loaded.weiboFbHydrate', function () {
                if (fbHydrationArmed) {
                    setTimeout(observeFacebookFacades, 120);
                }
            });

        var contentEl = document.getElementById('content');
        if (contentEl && 'MutationObserver' in window) {
            var moTimer = null;
            var mo = new MutationObserver(function () {
                if (!fbHydrationArmed || moTimer) return;
                moTimer = setTimeout(function () {
                    moTimer = null;
                    observeFacebookFacades();
                }, 200);
            });
            mo.observe(contentEl, { childList: true, subtree: true });
        }
    })();

    function checkActiveIframe() {
        var ae = document.activeElement;
        if (ae && ae.tagName === 'IFRAME') {
            var box = findVideoBox(ae);
            if (box && box !== activeBox) {
                activateBox(box);
            } else if (box && isDismissed(box)) {
                setDismissed(box, false);
            }
        }
    }

    function updateFloatingState() {
        ticking = false;
        checkActiveIframe();

        if (!activeBox || !document.body.contains(activeBox)) {
            if (isFloating || activeBox) undock(true);
            return;
        }

        if (document.querySelector('.slbElement') || document.documentElement.classList.contains('composing')) {
            if (isFloating) undock(false);
            return;
        }

        var anchor = isFloating && placeholderEl && document.body.contains(placeholderEl) ? placeholderEl : activeBox;
        var rect = anchor.getBoundingClientRect();
        var vh = window.innerHeight || document.documentElement.clientHeight;

        if (!isFloating) {
            if (!isDismissed(activeBox) && (rect.bottom < 90 || rect.top > vh - 60)) {
                dock(activeBox);
            }
        } else {
            if (rect.bottom > 120 && rect.top < vh - 90) {
                undock(false);
            } else {
                positionControls();
            }
        }
    }

    function scheduleCheck() {
        if (!ticking) {
            ticking = true;
            requestAnimationFrame(updateFloatingState);
        }
    }

    window.addEventListener('blur', function () {
        setTimeout(checkActiveIframe, 0);
    });

    document.addEventListener('play', function (e) {
        var box = findVideoBox(e.target);
        if (box) activateBox(box);
    }, true);

    document.addEventListener('ended', function (e) {
        var box = findVideoBox(e.target);
        if (box && box === activeBox) {
            undock(true);
        }
    }, true);

    window.addEventListener('message', function (event) {
        if (!event || !event.origin || event.origin.indexOf('youtube.com') === -1) return;
        var data = event.data;
        if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (err) { return; }
        }
        if (!data || typeof data !== 'object') return;
        var state = null;
        if (data.event === 'onStateChange' && typeof data.info === 'number') {
            state = data.info;
        } else if (data.event === 'infoDelivery' && data.info && typeof data.info.playerState === 'number') {
            state = data.info.playerState;
        }
        if (state === null) return;

        var iframes = document.querySelectorAll('.weibo-yt-embed iframe');
        for (var i = 0; i < iframes.length; i++) {
            if (iframes[i].contentWindow === event.source) {
                var box = findVideoBox(iframes[i]);
                if (!box) break;
                if (state === 1) {
                    activateBox(box);
                } else if (state === 0 && box === activeBox) {
                    undock(true);
                }
                break;
            }
        }
    });

    function bindYoutubeListeners() {
        $('.weibo-yt-embed iframe[src*="enablejsapi=1"]').each(function () {
            var iframe = this;
            if (iframe._weiboYtBound) return;
            iframe._weiboYtBound = true;
            var sendListen = function () {
                if (iframe.contentWindow) {
                    try {
                        iframe.contentWindow.postMessage(JSON.stringify({ event: 'listening' }), '*');
                    } catch (err) { }
                }
            };
            iframe.addEventListener('load', sendListen);
            sendListen();
        });
    }

    window.addEventListener('scroll', scheduleCheck, { passive: true });
    window.addEventListener('resize', scheduleCheck, { passive: true });

    $(window).on('action:ajaxify.start', function () {
        undock(true);
    });
    $(window).on('action:ajaxify.end action:posts.loaded action:topics.loaded', function () {
        if (activeBox && !document.body.contains(activeBox)) {
            undock(true);
        }
        bindYoutubeListeners();
    });
})();

// Anti-bot JS proof cho form đăng ký /register (chạy cho cả SSR và điều hướng AJAX)
(function () {
    function computeWbRegProof(ts, nonce, sig) {
        var input = String(ts || '') + ':' + String(nonce || '') + ':' + String(sig || '').slice(0, 16) + ':typevn2026';
        var h1 = 0x811c9dc5;
        var h2 = 0x9e3779b9;
        for (var i = 0; i < input.length; i++) {
            var c = input.charCodeAt(i);
            h1 ^= c;
            h1 = Math.imul(h1, 0x01000193) >>> 0;
            h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
        }
        return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
    }

    function fillRegisterProof() {
        var form = document.getElementById('register-form');
        if (!form) return;
        var tsEl = document.getElementById('wb_reg_ts');
        var nonceEl = document.getElementById('wb_reg_nonce');
        var sigEl = document.getElementById('wb_reg_sig');
        var jsEl = document.getElementById('wb_reg_js');
        if (!tsEl || !nonceEl || !sigEl || !jsEl) return;
        if (tsEl.value && nonceEl.value && sigEl.value) {
            jsEl.value = computeWbRegProof(tsEl.value, nonceEl.value, sigEl.value);
        }
    }

    $(document).ready(fillRegisterProof);
    $(window).on('action:ajaxify.end.weiboRegGuard', fillRegisterProof);
    $(document).off('.weiboRegGuard')
        .on('focusin.weiboRegGuard submit.weiboRegGuard', '#register-form', fillRegisterProof);
})();

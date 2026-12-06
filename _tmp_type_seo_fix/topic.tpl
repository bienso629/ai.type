<!-- IMPORT partials/breadcrumbs-json-ld.tpl -->
{{{ if config.theme.enableBreadcrumbs }}}
<!-- IMPORT partials/breadcrumbs.tpl -->
{{{ end }}}
{{{ if widgets.header.length }}}
<div data-widget-area="header">
{{{each widgets.header}}}
{{widgets.header.html}}
{{{end}}}
</div>
{{{ end }}}

<div class="row flex-fill" itemid="{{{ if seoAbsUrl }}}{seoAbsUrl}{{{ else }}}{url}{{{ end }}}" itemscope itemtype="https://schema.org/DiscussionForumPosting">
	<meta itemprop="headline" content="{title}">
	<meta itemprop="text" content="{{{ if seoMainText }}}{seoMainText}{{{ else }}}{title}{{{ end }}}">
	<meta itemprop="url" content="{{{ if seoAbsUrl }}}{seoAbsUrl}{{{ else }}}{url}{{{ end }}}">
	<meta itemprop="datePublished" content="{timestampISO}">
	<meta itemprop="dateModified" content="{lastposttimeISO}">
	<div itemprop="author" itemscope itemtype="https://schema.org/Person">
		<meta itemprop="name" content="{author.username}">
	</div>
	<div itemprop="interactionStatistic" itemscope itemtype="https://schema.org/InteractionCounter">
		<meta itemprop="interactionType" content="https://schema.org/CommentAction">
		<meta itemprop="userInteractionCount" content="{increment(postcount, "-1")}">
	</div>
	<div itemprop="interactionStatistic" itemscope itemtype="https://schema.org/InteractionCounter">
		<meta itemprop="interactionType" content="https://schema.org/LikeAction">
		<meta itemprop="userInteractionCount" content="{upvotes}">
	</div>

	<!-- Cột 2 (CHÍNH GIỮA): Body Content / Post Details - 650px -->
	<div class="topic d-flex flex-column {{{ if widgets.sidebar.length }}}col-lg-8 col-sm-12{{{ else }}}col-lg-12{{{ end }}}">
		<div class="d-flex flex-wrap flex-column {{{ if config.theme.centerHeaderElements }}}align-items-center{{{ end }}} mb-2 topic-header">
			<h1 component="post/header" class="tracking-tight fw-semibold fs-3 mb-0 text-break {{{ if config.theme.centerHeaderElements }}}text-center{{{ end }}}">
				<span class="topic-title" component="topic/title">{title}</span>
			</h1>
			<p class="topic-ai-note text-muted mb-0 mt-1 {{{ if config.theme.centerHeaderElements }}}text-center{{{ end }}}" style="font-size: 0.8rem; line-height: 1.4; font-style: italic; padding-left: 20px; padding-right: 20px;">
				Bài viết, Hình ảnh và Video được tạo ra bằng AI và được quản trị viên kiểm duyệt trước khi đăng
			</p>
		</div>

		{{{ if thumb }}}
		<div class="topic-main-thumbnail mt-2 mb-3">
			<img src="{thumb}" class="img-fluid rounded w-100" alt="{title}" />
		</div>
		{{{ else }}}
			{{{ if thumbs.length }}}
			<div class="topic-main-thumbnail mt-2 mb-3">
				<img src="{thumbs.0.url}" class="img-fluid rounded w-100" alt="{title}" />
			</div>
			{{{ end }}}
		{{{ end }}}

		{{{ if merger }}}
		{{{ end }}}
		{{{ if forker }}}
		<!-- IMPORT partials/topic/forked-message.tpl -->
		{{{ end }}}
		{{{ if !scheduled }}}
		<!-- IMPORT partials/topic/deleted-message.tpl -->
		{{{ end }}}

		<div class="posts-container w-100" style="min-width: 0;">
			<ul component="topic" class="posts timeline list-unstyled p-0 m-0 w-100" style="min-width: 0;" data-tid="{tid}" data-cid="{cid}">
			{{{ each posts }}}
				<li component="post" class="{{{ if (./index != 0) }}}pt-4{{{ end }}} {{{ if posts.deleted }}}deleted{{{ end }}} {{{ if posts.selfPost }}}self-post{{{ end }}} {{{ if posts.topicOwnerPost }}}topic-owner-post{{{ end }}} p-0" <!-- IMPORT partials/data/topic.tpl -->>
					<a component="post/anchor" data-index="{./index}" id="{increment(./index, "1")}"></a>
					<meta itemprop="datePublished" content="{./timestampISO}">
					{{{ if ./editedISO }}}
					<meta itemprop="dateModified" content="{./editedISO}">
					{{{ end }}}

					<!-- IMPORT partials/topic/post.tpl -->
				</li>
				{{{ if (config.topicPostSort != "most_votes") }}}
				{{{ each ./events}}}<!-- IMPORT partials/topic/event.tpl -->{{{ end }}}
				{{{ end }}}
			{{{ end }}}
			</ul>

			<div class="topic-info d-flex flex-column align-items-end gap-3 mt-3 p-0 bg-body">
				<div class="d-flex gap-2 align-items-center flex-wrap">
					<span component="topic/labels" class="d-flex gap-2 {{{ if (!scheduled && (!pinned && (!locked && (!icons.length && (!oldCid || (oldCid == "-1")))))) }}}hidden{{{ end }}}">
						<span component="topic/scheduled" class="badge border border-gray-300 text-body {{{ if !scheduled }}}hidden{{{ end }}}">
							<i class="fa fa-clock-o"></i> {{tx("topic:scheduled")}}
						</span>
						<span component="topic/pinned" class=" badge border border-gray-300 text-body {{{ if (scheduled || !pinned) }}}hidden{{{ end }}}">
							<i class="fa fa-thumb-tack"></i> {{{ if !pinExpiry }}}{{tx("topic:pinned")}}{{{ else }}}{{tx("topic:pinned-with-expiry", isoTimeToLocaleString(./pinExpiryISO, config.userLang))}}{{{ end }}}
						</span>
						<span component="topic/locked" class="badge border border-gray-300 text-body {{{ if !locked }}}hidden{{{ end }}}">
							<i class="fa fa-lock"></i> {{tx("topic:locked")}}
						</span>
						<a component="topic/moved" href="{config.relative_path}/category/{oldCid}" class="badge border border-gray-300 text-body text-decoration-none {{{ if (!oldCid || (oldCid == "-1")) }}}hidden{{{ end }}}">
							<i class="fa fa-arrow-circle-right"></i> {{{ if privileges.isAdminOrMod }}}{{tx("topic:moved-from", oldCategory.name)}}{{{ else }}}{{tx("topic:moved")}}{{{ end }}}
						</a>
						{{{each icons}}}<span class="lh-1">{@value}</span>{{{end}}}
					</span>
					{{buildCategoryLabel(category, "a", "border")}}
					<div data-tid="{./tid}" component="topic/tags" class="lh-1 tags tag-list d-flex flex-wrap hidden-xs hidden-empty gap-2"><!-- IMPORT partials/topic/tags.tpl --></div>
					<div class="d-flex gap-2" component="topic/stats"><!-- IMPORT partials/topic/stats.tpl --></div>

					{{{ if (!feeds:disableRSS && rssFeedUrl) }}}
					<a class="badge border border-gray-300 text-body text-decoration-none d-flex align-items-center align-self-stretch" target="_blank" href="{rssFeedUrl}" title="{{tx("global:rss-feed")}}"><i class="fa fa-rss fa-sm text-muted lh-1"></i></a>
					{{{ end }}}
				</div>
			</div>

			<!-- IMPORT partials/post_bar.tpl -->

			{{{ if browsingUsers }}}
			<div class="visible-xs">
				<!-- IMPORT partials/topic/browsing-users.tpl -->
				<hr/>
			</div>
			{{{ end }}}

			{{{ if config.theme.enableQuickReply }}}
			<!-- IMPORT partials/topic/quickreply.tpl -->
			{{{ end }}}

			{{{ if !config.loggedIn }}}
			<!-- IMPORT partials/topic/guest-cta.tpl -->
			{{{ end }}}
		</div>

		{{{ if config.usePagination }}}
		<!-- IMPORT partials/paginator.tpl -->
		{{{ end }}}
	</div>

	<!-- Cột 3 (BÊN PHẢI): Sidebar Widgets / Topic Tools / Navigator - 320px -->
	<div data-widget-area="sidebar" class="col-lg-4 col-sm-12">
		<div class="d-none d-lg-block mb-3">
			<div class="sticky-top" style="top: 20px; z-index: 1;">
				<div class="d-flex flex-column gap-3 align-items-start">
					{{{ if config.theme.topicSidebarTools }}}
					<div class="topic-sidebar-tools d-flex flex-column gap-2 w-100">
						<!-- IMPORT partials/topic/reply-button.tpl -->
						<!-- IMPORT partials/topic/sort.tpl -->
						<!-- IMPORT partials/topic/crosspost.tpl -->
						<!-- IMPORT partials/topic/tools.tpl -->
					</div>
					<hr class="my-0 w-100"/>
					{{{ end }}}
					<!-- IMPORT partials/topic/navigator.tpl -->
					{{{ if browsingUsers }}}
					<hr class="my-0 w-100" />
					<div class="d-flex flex-column ps-2 hidden-xs w-100">
						<!-- IMPORT partials/topic/browsing-users.tpl -->
					</div>
					{{{ end }}}
				</div>
			</div>
		</div>

		{{{each widgets.sidebar}}}
		{{widgets.sidebar.html}}
		{{{end}}}
	</div>
</div>

<div data-widget-area="footer">
{{{each widgets.footer}}}
{{widgets.footer.html}}
{{{end}}}
</div>

{{{ if !config.usePagination }}}
<noscript>
<!-- IMPORT partials/paginator.tpl -->
</noscript>
{{{ end }}}

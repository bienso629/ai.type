<div data-widget-area="header">
	{{{each widgets.header}}}
	{{widgets.header.html}}
	{{{end}}}
</div>
<div class="auth-wrapper d-flex justify-content-center align-items-center w-100 flex-grow-1 py-4 my-auto">
	<div class="auth-card-box w-100" style="max-width: 650px;">
		<div class="register-block p-4 p-md-5 rounded-2 bg-body">
			<div class="text-center mb-4">
				<h2 class="tracking-tight fw-bold mb-1">{{tx("global:register")}}</h2>
				<p class="text-muted small">Tạo tài khoản mới</p>
			</div>

			<form component="register/local" class="d-flex flex-column gap-3" role="form" action="{config.relative_path}/register" method="post" id="register-form">
				<div class="mb-2 d-flex flex-column gap-2">
					<label for="username" class="fw-semibold small">{{tx("register:username")}}</label>
					<div class="d-flex flex-column">
						<input class="form-control border-0 rounded-1" type="text" placeholder="{{tx("register:username-placeholder")}}" name="username" id="username" autocorrect="off" autocapitalize="off" autocomplete="nickname" aria-required="true" required />
						<span class="register-feedback text-xs text-danger mt-1" id="username-notify" aria-live="polite"></span>
						<span class="form-text text-xs text-muted mt-1">{{tx("register:help.username-restrictions", minimumUsernameLength, maximumUsernameLength)}}</span>
					</div>
				</div>

				<div class="mb-2 d-flex flex-column gap-2">
					<label for="email" class="fw-semibold small">Email</label>
					<div class="d-flex flex-column">
						<input class="form-control border-0 rounded-1" type="email" placeholder="Nhập địa chỉ email của bạn" name="email" id="email" autocorrect="off" autocapitalize="off" autocomplete="email" aria-required="true" required />
						<span class="register-feedback text-xs text-danger mt-1" id="email-notify" aria-live="polite"></span>
					</div>
				</div>

				<div class="mb-2 d-flex flex-column gap-2">
					<label for="password" class="fw-semibold small">{{tx("register:password")}}</label>
					<div class="d-flex flex-column">
						<input class="form-control border-0 rounded-1" type="password" placeholder="Nhập mật khẩu" name="password" id="password" autocomplete="new-password" autocapitalize="off" aria-required="true" required />
						<span class="register-feedback text-xs text-danger mt-1" id="password-notify" aria-live="polite"></span>
						<span class="form-text text-xs text-muted mt-1">{{tx("register:help.minimum-password-length", minimumPasswordLength)}}</span>
						<p id="caps-lock-warning" class="text-danger hidden text-xs mb-0 mt-1">
							<i class="fa fa-exclamation-triangle"></i> {{tx("login:caps-lock-enabled")}}
						</p>
					</div>
				</div>

				<div class="mb-2 d-flex flex-column gap-2">
					<label for="password-confirm" class="fw-semibold small">{{tx("register:confirm-password")}}</label>
					<div>
						<input class="form-control border-0 rounded-1" type="password" placeholder="Xác nhận lại mật khẩu" name="password-confirm" id="password-confirm" autocomplete="new-password" autocapitalize="off" aria-required="true" required />
						<span class="register-feedback text-xs text-danger mt-1" id="password-confirm-notify" aria-live="polite"></span>
					</div>
				</div>

				{{{ each regFormEntry }}}
				<div class="mb-2 regFormEntry d-flex flex-column gap-2 {./styleName}">
					<label for="{./inputId}" class="fw-semibold small">{{tx(./label)}}</label>
					<div>{{./html}}</div>
				</div>
				{{{ end }}}

				<button class="btn btn-primary w-100 fw-semibold rounded-1 mt-2" id="register" type="submit">{{tx("register:register-now-button")}}</button>

				<div class="alert alert-danger{{{ if !error }}} hidden{{{ end }}} mt-2" id="register-error-notify" role="alert" aria-atomic="true">
					<strong>{{tx("error:registration-error")}}</strong>
					<p class="mb-0">{{tx(error)}}</p>
				</div>

				<hr class="my-2" />

				<div class="text-center">
					<span class="text-sm text-muted">{{tx("register:already-have-account")}}</span>
					<a class="btn btn-link text-decoration-none fw-semibold p-0 ms-1" href="{config.relative_path}/login">{{tx("global:login")}}</a>
				</div>

				{{{ if osw_logins }}}
				<button class="btn btn-outline-light text-body btn-sm mt-2" id="ap-register-handle-btn" type="button">
					<i class="fa fa-share-alt"></i> {{tx("login:manage-social-web-handles")}}
				</button>
				{{{ end }}}

				<div style="position:absolute;left:-9999px;top:-9999px;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;" aria-hidden="true">
					<label for="website_url">Website</label>
					<input type="text" name="website_url" id="website_url" value="" tabindex="-1" autocomplete="off" />
				</div>
				<input type="hidden" name="wb_reg_ts" id="wb_reg_ts" value="{wbRegTs}" />
				<input type="hidden" name="wb_reg_nonce" id="wb_reg_nonce" value="{wbRegNonce}" />
				<input type="hidden" name="wb_reg_sig" id="wb_reg_sig" value="{wbRegSig}" />
				<input type="hidden" name="wb_reg_js" id="wb_reg_js" value="" />
				<input id="token" type="hidden" name="token" value="" />
				<input id="noscript" type="hidden" name="noscript" value="true" />
				<input type="hidden" name="_csrf" value="{config.csrf_token}" />
				{{{ if (config.userLang != config.defaultLang) }}}
				<input type="hidden" name="userLang" value="{config.userLang}" />
				{{{ end }}}
			</form>

			{{{ if alternate_logins }}}
			<div class="alt-register-block mt-4 pt-3 border-top text-center">
				<label class="text-muted text-xs mb-3">{{tx("register:alternative-registration")}}</label>
				<ul class="alt-logins list-unstyled d-flex justify-content-center gap-2 mb-0">
					{{{ each authentication }}}
					<li class="{./name}">
						<a class="btn btn-outline-light d-flex align-items-center" rel="nofollow noopener noreferrer" target="_top" href="{config.relative_path}{./url}">
							{{{ if ./icons.svg }}}
							{{./icons.svg}}
							{{{ else }}}
							<i class="flex-shrink-0 {./icons.normal}" style="color:{./color};"></i>
							{{{ end }}}
							{{{ if ./labels.register }}}
							<div class="ms-2 text-body text-sm">{{tx(./labels.register)}}</div>
							{{{ end }}}
						</a>
					</li>
					{{{ end }}}
				</ul>
			</div>
			{{{ end }}}
		</div>
	</div>
</div>
<div data-widget-area="footer">
	{{{each widgets.footer}}}
	{{widgets.footer.html}}
	{{{end}}}
</div>

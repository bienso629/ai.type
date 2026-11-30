# Hướng dẫn đóng gói và đưa AI.Type lên Microsoft Store (Windows Store)

Tài liệu này hướng dẫn quy trình đóng gói bản **AppX / MSIX** chuẩn Microsoft Store cho `AI.Type` và nộp lên **Microsoft Partner Center**.

---

## 1. Cấu trúc cấu hình đã tích hợp trong dự án

- **Cấu hình đóng gói riêng cho Store:** `electron/build-win-store.json` (không ảnh hưởng bộ cài NSIS `.exe` hiện có).
- **Bộ biểu tượng chuẩn Windows 10/11 Store:** `electron/store-assets/appx/`
  - `StoreLogo.png` (50x50)
  - `Square44x44Logo.png` (44x44)
  - `SmallTile.png` (71x71)
  - `Square150x150Logo.png` (150x150)
  - `Wide310x150Logo.png` (310x150)
  - `LargeTile.png` (310x310)
  - `SplashScreen.png` (620x300)
- **Tương thích runtime MSIX:** `electron/src/main.js` tự bỏ qua `app.setAppUserModelId` khi `process.windowsStore === true` để giữ nguyên AUMID do Windows Store cấp.
- **Workflow CI tự động:** `.github/workflows/windows-store.yml` (chạy trên `windows-latest`, xuất tệp `AI.Type-<version>-x64-MicrosoftStore.appx`).

---

## 2. Tạo ứng dụng và lấy 3 thông số định danh trên Partner Center

1. Truy cập **Microsoft Partner Center** (`https://partner.microsoft.com/dashboard/windows/overview`) và đăng ký tài khoản nhà phát triển Windows (Individual hoặc Company).
2. Vào **Apps and games -> New product -> MSIX or PWA app**, đặt tên ứng dụng (ví dụ: `AI.Type`).
3. Mở mục **Product management -> Product Identity**, sao chép chính xác 3 giá trị:
   - **Package/Identity/Name** (ví dụ: `12345YenAI.AI.Type`)
   - **Package/Identity/Publisher** (ví dụ: `CN=XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX`)
   - **Package/Properties/PublisherDisplayName** (ví dụ: `Yen AI`)

---

## 3. Cấu hình GitHub Secrets và chạy Build `.appx`

1. Trên GitHub repository `ai.type`, vào **Settings -> Secrets and variables -> Actions -> New repository secret**, thêm 3 Secret:
   - `MS_STORE_IDENTITY_NAME`: dán giá trị `Package/Identity/Name`
   - `MS_STORE_PUBLISHER`: dán giá trị `Package/Identity/Publisher` (bắt buộc giữ nguyên tiền tố `CN=...`)
   - `MS_STORE_PUBLISHER_DISPLAY_NAME`: dán giá trị `Package/Properties/PublisherDisplayName`
2. Vào tab **Actions -> Build Windows Store (AppX) -> Run workflow**:
   - Để trống 3 ô định danh (hệ thống tự lấy từ 3 Secret trên).
   - `app_version`: để trống để dùng phiên bản trong `electron/package.json` (tự động đóng gói thành `x.y.z.0` đúng chuẩn Store, số thứ 4 luôn là `0`).
   - `include_ytdlp`: mặc định `true`; chỉ tắt `false` nếu Microsoft Store reviewer yêu cầu loại bỏ công cụ tải video.
   - `sign_for_sideload`: để **`false`** khi nộp lên Microsoft Store (Partner Center sẽ tự ký lại bằng chứng chỉ của Microsoft — không cần mua chứng chỉ EV Code Signing riêng).
3. Chờ build hoàn tất và tải artifact `AI.Type-Windows-Store-<run_number>` để lấy tệp `.appx`.

---

## 4. Nộp gói `.appx` lên Microsoft Partner Center

1. Mở bản phát hành mới (**Start your submission**) trên Partner Center.
2. Tại mục **Packages**, kéo thả tệp `AI.Type-x.y.z-x64-MicrosoftStore.appx` vừa tải về.
3. Tại mục **Submission options -> Notes for certification**:
   - Cung cấp 1 tài khoản đăng nhập test (có sẵn bản quyền hợp lệ) để nhân viên duyệt của Microsoft đăng nhập kiểm thử.
   - Giải trình ngắn quyền `runFullTrust` (bắt buộc cho ứng dụng desktop Win32/Electron):
     > *AI.Type is a Win32 desktop productivity application built with Electron that requires `runFullTrust` to manage local user workspace folders, execute bundled local media processing binaries (FFmpeg, Edge-TTS), and open user-selected files with default OS applications.*
4. Hoàn thiện **Properties**, **Age ratings**, **Store listings** (mô tả, ảnh chụp màn hình 16:9, đường dẫn chính sách bảo mật `https://ai.type.vn/...`) rồi bấm **Submit to the Store**.

---

## 5. Lưu ý khi phát hành bản cập nhật mới

- Microsoft Store yêu cầu số phiên bản mới **lớn hơn** bản trước và số thứ 4 luôn bằng `0` (`1.3.1.0` -> `1.3.2.0`).
- Chỉ cần tăng `version` trong `electron/package.json` (hoặc nhập `app_version` lúc chạy workflow) và tải tệp `.appx` mới lên bản submission tiếp theo.

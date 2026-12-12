# Kế hoạch gộp ba userscript vào Lestrade's - Zen Theme

**Mục tiêu** — Một bản cài Zen Theme cung cấp Trading Data Country Badges, Recent Posts Print và Quick Wishlist. Bản cập nhật dùng cùng tên script và cùng đường dẫn cài đặt hiện tại.

**Kiến trúc đề xuất** — Giữ một file `code.user.js` tự chứa. Mỗi tính năng có hàm khởi tạo và vùng DOM riêng. Khởi tạo sau khi DOM sẵn sàng ở cả Zen lẫn Classic; dùng CSS có phạm vi theo từng tính năng để Classic giữ giao diện gốc của Lestrades ở các phần còn lại.

**Cơ sở** — Ba script độc lập đang chạy ở `document-idle`, còn Zen Theme bắt đầu ở `document-start`. `boot(forceStyle)` hiện thoát sớm ở Classic. Bản làm việc của Zen Theme và Quick Wishlist đã có thay đổi chưa commit. Dùng cách tổ chức một file hiện có để giữ luồng cập nhật trực tiếp qua userscript manager và tránh thêm bước build.

## Phạm vi và file

- `Lestrade's - Zen Theme/code.user.js` nhận ba tính năng, CSS tương ứng và kiểm tra đường dẫn trang.
- `Lestrade's - Zen Theme/code.test.mjs` chứa các ca hồi quy. Dùng Node test runner hiện có, HTML mẫu tối thiểu và `fetch` giả lập cho các luồng ghi dữ liệu.
- Ba file cài riêng là nguồn đối chiếu và phương án quay lại trong đợt chuyển đổi. Phương án cài đặt được kiểm thử là chạy Zen Theme đã gộp sau khi tắt ba bản riêng.

## 0. Xác lập mốc kiểm thử

- [ ] Đối chiếu diff chưa commit trong Zen Theme và Quick Wishlist trước khi tách nhánh triển khai. Dùng bản Quick Wishlist local 1.1.0 làm nguồn cho cả Wishlist và Tradables. Giữ riêng diff triển khai so với các chỉnh sửa đã có.
- [ ] Chạy `node --check "Lestrade's - Zen Theme/code.user.js"` và `node --test "Lestrade's - Zen Theme/code.test.mjs"` từ thư mục gốc. Kết quả lúc lập kế hoạch là cú pháp hợp lệ và 4/5 test đạt. Test về số dư Lest bắt buộc lời gọi `markProfileFieldsHidden` nằm trên một dòng, trong khi mã local dùng nhiều dòng và điều kiện vẫn chỉ khớp `Username:`.
- [ ] Làm phép kiểm tra hiện có chịu được khoảng trắng và dấu phẩy cuối đối số. Giữ điều kiện chỉ khớp `Username:` để bài kiểm tra vẫn bắt được thay đổi làm ẩn số dư Lest. Chạy lại đến khi bộ test hiện có đạt 5/5 trước khi port.

## 1. Recent Posts Print và điểm khởi tạo

- [ ] Trong `boot(forceStyle)`, gọi `setupLestradesAddons()` trước nhánh trả về của Classic. Hàm này chọn đúng ba loại trang bằng `location`, chạy sau khi có DOM và bỏ qua trang `?action=printpage;topic=…`. Khi nhận diện `action=printpage`, xử lý cả `;` và `&` làm dấu phân cách. Giữ nguyên vị trí và thứ tự của các hàm nâng cấp giao diện Zen hiện có.
- [ ] Port `enhanceRecentPosts(document, location)` từ script Print. Dùng vùng `section.homehold table.homeposts td.latestp2` trên trang chủ. Chỉ chèn một link **Print** sau link chủ đề hợp lệ. Mở URL `/?action=printpage;topic=<id>.0` ở tab mới với `rel="noopener noreferrer"`. Giữ điều hướng qua link gốc của trang.
- [ ] Thêm ca kiểm thử cho link chủ đề cùng miền, link ngoài miền, link game/profile/offer, quét hai lần và URL trang in. Ví dụ, `/discussion/123/` phải sinh `/?action=printpage;topic=123.0`. Kiểm tra Zen và Classic cùng có một link Print. Trong bản đầu, dùng lượt quét sau DOM sẵn sàng như script hiện tại. Kiểm tra trên Chrome xem Recent Posts có được tải lại bằng JavaScript hay không. Nếu có, quan sát riêng bảng đó.

## 2. Trading Data Country Badges

- [ ] Thêm `setupTradingDataCountryBadges()` cho đường dẫn game có ID số. Gắn một nút **Show countries** gần tiêu đề Trading Data; nếu phần này xuất hiện muộn, gắn khi vùng game render. Giữ trạng thái mặc định tắt theo từng trang. Khi bật, hiện lá cờ và tên nước trong Trading Data, bao gồm người dùng lộ ra sau **Show more**. Khi tắt, xoá badge và ngừng lên lịch tải quốc gia.
- [ ] Dùng lại cache localStorage `lt_country_cache_v1`, TTL 14 ngày và giới hạn tối đa 6 request profile đồng thời. Chuẩn hoá URL hồ sơ cùng miền và dùng chung một request đang chạy cho mỗi hồ sơ. Gắn badge theo từng link để cùng một người xuất hiện ở hai hàng vẫn có hai badge. Dùng `Location` và ảnh trong `/assets/flags/`; hồ sơ thiếu dữ liệu hoặc lỗi được bỏ qua.
- [ ] Chỉ quan sát trong vùng game. Khi tắt giữa lúc tải, kết thúc các promise đang chờ, huỷ request còn chạy và chặn phản hồi của lần bật cũ ghi vào DOM sau khi người dùng bật lại. Bảo đảm hồ sơ đã có cache hợp lệ được dùng ngay.
- [ ] Thêm ca kiểm thử cho cache còn hạn và hết hạn, hồ sơ thiếu Location, một hồ sơ có nhiều link, thêm hàng sau **Show more**, bật–tắt–bật khi request đang chạy và giới hạn 6 request. Xác minh số GET hồ sơ bằng 0 khi chưa bật và một profile chỉ phát một GET trong cùng lượt tải.

## 3. Quick Wishlist và Quick Tradable

- [ ] Thêm `setupQuickWishlist()` với phạm vi wishlist của người khác, kể cả trang phân trang. Khi triển khai, xác định người đang đăng nhập và chủ danh sách từ HTML Lestrades đã kiểm tra. Bỏ qua wishlist của chính mình và trang chưa đăng nhập. Trong danh sách, chỉ thêm **+ Wishlist** khi hàng chưa có `.twl` và **+ Tradable** khi chưa có `.ttd`. Giữ nút dùng được bằng bàn phím và chặn kích hoạt checkbox/label của hàng khi bấm nút.
- [ ] Dùng form gốc cùng miền `POST /edit/` và giữ các trường ẩn do máy chủ cung cấp. Wishlist mới được thêm trước khi gọi `/wishlist/edit/<item-id>/quantity/99`. Wishlist đã tồn tại thì dùng ID hiện có. Với Tradables, xác nhận mục đã xuất hiện trong danh sách dựa trên HTML trả về hoặc một lượt đọc lại nếu phản hồi chỉ có thông báo.
- [ ] Khoá theo game và loại thao tác trong khi gửi. Nếu bước đặt số lượng lỗi sau khi đã thêm, nút **Retry** đọc trạng thái mới và chỉ thực hiện bước còn thiếu. Nếu phản hồi POST Tradables bị gián đoạn, đọc lại trạng thái trước khi quyết định gửi lại. Chỉ đánh dấu **Added ∞** hoặc **Added ⇄** sau khi luồng tương ứng được xác nhận.
- [ ] Thêm ca kiểm thử số POST khi bấm nhanh hai lần, một game đã có dấu `.twl` hoặc `.ttd`, thay hàng khi phân trang, server trả trang đăng nhập với HTTP 200 và lỗi sau khi thêm Wishlist. Kiểm tra lần thử lại gọi số lượng 99 mà số POST thêm Wishlist vẫn là một. Các ca ghi dữ liệu dùng phản hồi giả lập.

## 4. Kiểm tra bản cài và chuyển đổi

- [ ] Chạy lại `node --check "Lestrade's - Zen Theme/code.user.js"` và `node --test "Lestrade's - Zen Theme/code.test.mjs"`. Mốc đạt là toàn bộ test đạt và không có lỗi cú pháp.
- [ ] Dùng plugin Chrome kiểm tra bản cài thử trên Lestrades với desktop và mobile, ở cả Zen và Classic. Kiểm tra trang chủ và tab in, trang game có **Show more**, wishlist người khác và một trang ngoài phạm vi. Sau khi đổi theme và trang tải lại, mỗi tính năng vẫn hoạt động đúng phạm vi. Kiểm tra nút trong wishlist ở chiều rộng khoảng 390 px, cùng ô tìm kiếm và màn gửi offer để bắt lỗi bố cục. Xác minh luồng ghi bằng phản hồi giả lập hoặc dữ liệu thử được phép thay đổi.
- [ ] Sau khi kiểm tra bản cài thành công, đề xuất nâng `@version` lên `1.47.0` nếu số này còn trống. Đồng bộ dấu phiên bản CSS đang ở `1.46.27` với metadata. Giữ `@name`, `@namespace`, `@updateURL`, `@downloadURL` và các quyền hiện có để bản Zen Theme cũ nhận đúng cập nhật.
- [ ] Kiểm tra chuyển đổi theo thứ tự cập nhật Zen Theme, tắt ba bản riêng rồi tải lại các tab Lestrades. Xác minh một nút cho mỗi hành động và một lượt ghi cho mỗi thao tác. Nếu cần quay lại, dùng Zen Theme trước bản gộp rồi bật lại ba script riêng. Cache cờ dùng cùng kho lưu trữ nên vẫn có thể được đọc khi quay lại.

## Kết quả bàn giao

Kế hoạch ưu tiên Print → Country Badges → Quick Wishlist theo mức tác động tới dữ liệu. Các lựa chọn cần xác thực lúc triển khai là vị trí nút Countries, markup dùng để nhận diện chủ wishlist và phiên bản phát hành. Baseline trên đây lấy từ mã local. Selectors và hành vi trên trang thật sẽ được xác nhận trong bước kiểm tra bản cài.

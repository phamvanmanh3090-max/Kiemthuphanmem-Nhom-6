# Kiểm thử Excel AnhMen

Bộ chạy Python đọc từng dòng Excel, thay biến, chuẩn bị JWT riêng CUSTOMER/ADMIN, gửi request thật bằng Requests, kiểm tra HTTP và toàn bộ assertion rồi xuất báo cáo bằng Openpyxl. Không cần sửa mã khi thêm ca đúng cấu trúc.

API đích là `src/app.js`, được `npm start` sử dụng, mặc định `http://localhost:3000`. `backend/server/` là backend khác (SQL Server, trường Email/MatKhau); không tương thích bộ 401 ca này. Không đổi tên trường hay expected để thích nghi backend đó.

## Cài đặt và chạy

Từ thư mục gốc dự án, Python 3.10+:

```powershell
python -m pip install -r automation_test/requirements.txt
Copy-Item automation_test/config.example.json automation_test/config.local.json
python automation_test/run_tests.py --validate
```

Điền tài khoản và ID fixture **của database kiểm thử riêng** vào `config.local.json`. Giá trị null có nghĩa chưa cung cấp; runner sẽ BLOCKED khi cần biến đó. Không điền token: runner tự đăng nhập bằng email/password và kiểm tra role. Có thể đặt ANHMEN_CUSTOMER_EMAIL, ANHMEN_CUSTOMER_PASSWORD, ANHMEN_ADMIN_EMAIL, ANHMEN_ADMIN_PASSWORD thay cho cấu hình tài khoản. File config.local.json đã được ignore.

Bạn tự chuẩn bị server và database test. Trước khi khởi động server, đặt `DB_PATH` trỏ database test theo cấu hình `src/db/database.js` (kiểm tra tên biến trong source). Không dùng database dữ liệu thật. Bộ chạy có đăng ký, sửa mật khẩu, tạo/ẩn tài nguyên, thao tác đơn; không tự reset hoặc xóa dữ liệu để làm sạch. Khôi phục snapshot test giữa các lượt để tránh email/SKU/mã khuyến mãi trùng. Các email có tiền tố unique trong Excel giữ nguyên để bảo toàn dữ liệu gốc; có thể đổi thành email `{{runId}}` trong bản automation nếu cần chạy lại và ghi nhận thay đổi.

Sau khi bạn tự khởi động server:

```powershell
python automation_test/run_tests.py --config automation_test/config.local.json --base-url http://localhost:3000
```

Tùy chọn: `--timeout 15`, `--cases <xlsx>`, `--output <xlsx>`. ANHMEN_BASE_URL cũng được hỗ trợ. Timeout/kết nối lỗi không retry request thay đổi dữ liệu, runner ghi ERROR và tiếp tục. HTTP 4xx/5xx vẫn là response để đối chiếu expected. Redirect không được theo tự động. Ctrl+C xuất phần đã chạy và đánh dấu phần còn lại NOT RUN. Exit 0 chỉ khi toàn bộ PASS; 1 nếu có FAIL/ERROR/BLOCKED/NOT RUN.

`--validate` chỉ đọc và kiểm tra schema, không đăng nhập, không gọi HTTP, không tạo báo cáo kết quả. Trong quá trình triển khai không có API nào được chạy.

## File và báo cáo

- `test_cases.xlsx`: đủ 401 ca; giữ ID, nhóm, tình huống, thứ tự đăng ký/đăng nhập đầu tiên. Các cột Original giữ endpoint, input, expected gốc. Không có kết quả giả.
- `prepare_cases.py`: tái tạo bản chuẩn hóa từ Excel gốc; chỉ chạy khi muốn tạo lại (sẽ ghi đè bản automation và config.example.json, không ghi đè Excel gốc).
- `run_tests.py`: đọc, xử lý biến, xác thực, request, assertion và báo cáo.
- `AUTOMATION_GAPS.md`: từng ID chưa đủ fixture/oracle và lý do; không lược bỏ ca nào khỏi Excel.
- `results/test_results.xlsx`: chỉ sinh khi người dùng chạy, gồm đúng Test_Results và Summary. Không tạo sẵn vì chưa chạy API.
- `results/test_results.json`: bản đầy đủ đã che bí mật, phục vụ response vượt giới hạn một ô Excel; ô bị cắt có thông báo rõ ràng.

PASS: mọi assertion đều thỏa. FAIL: response thực tế sai HTTP/nội dung/hậu điều kiện. BLOCKED: thiếu biến, đăng nhập chuẩn bị sai, tiền điều kiện không thỏa hoặc mô tả chưa đủ để kiểm chứng. ERROR: lỗi mạng/timeout/cấu hình lúc chạy. NOT RUN: ca chưa đến lượt khi dừng. Actual Output ghi request và response thật của các bước đã thực hiện, kể cả bước chuẩn bị khi ca bị BLOCKED; null nếu chưa gửi request. Response Time là tổng thời gian request của ca, gồm chuẩn bị JWT và before/after.

Summary tính Total, Executed=PASS+FAIL+ERROR, từng trạng thái, Pass Rate=PASS/Executed (0 khi chưa thực thi), thời gian và số lượng theo chức năng. Đây là tỷ lệ của các ca đã thực thi; BLOCKED và NOT RUN vẫn hiển thị riêng. Mọi ô text bị ép thành text để tránh Excel thực thi công thức. Mật khẩu/token được che trước khi ghi Excel/JSON/Terminal; không ghi config hay JWT ra đĩa.

## Schema để bổ sung/chỉnh ca

Input và Expected Output là JSON object. Ví dụ minh họa schema (không phải kết quả):

```json
{"auth":"customer","json":{"variant_id":"{{variantId}}","quantity":1},"capture":{"cartItemId":"items.0.id"}}
```

```json
{"status":201,"checks":[{"path":"message","op":"nonempty"},{"path":"items","op":"type","value":"array"}]}
```

`auth`: none/customer/admin/literal. Literal dùng `token` để kiểm thử JWT hỏng/đã thu hồi. Không gửi JWT ở ca thiếu xác thực. `json`, `params`, `headers` hỗ trợ object. Placeholder toàn giá trị giữ kiểu số/bool/object; placeholder trong chuỗi được ghép thành chuỗi. Biến thiếu/null tạo BLOCKED, không thay bằng ID đoán. Chỉ chấp nhận endpoint bắt đầu /api/ trên Base URL đã chọn.

`capture` ánh xạ tên biến -> đường dẫn JSON, chỉ lưu sau khi assertion thành công. ID tạo mới từ category/product/variant/address/order/promotion được lưu theo tên entityId; ca cart lưu cartId/cartItemId. Token đăng nhập chỉ được lưu theo role thực tế. Đăng xuất lưu revokedToken và xóa customerToken, ca cần token sau đó sẽ đăng nhập lại. Đổi mật khẩu thành công cập nhật customerPassword trong bộ nhớ.

`before` và `after` là danh sách request với `method`, `endpoint`, `auth`, `json`, `expected`, `capture`. Dùng before để tạo fixture hoặc GET kiểm chứng trạng thái/ownership trước request chính. Before không đạt là BLOCKED, after không đạt là FAIL. Mọi response của các bước đều vào Actual Output. Không tự chọn ID người khác hay trạng thái đơn theo phỏng đoán. Để mở ca có blocker: chuẩn bị fixture, thêm bước xác minh và assertion đầy đủ rồi xóa trường `blocked` tương ứng trong Input/Expected; giữ Original Expected nguyên vẹn và review ý nghĩa trước khi chạy.

Assertion dùng `path` chấm (mảng dùng chỉ số), `op`, `value`:

- exists, nonempty, equals (so cả kiểu JSON), contains (chuỗi/phần tử/key), type (object/array/string/number/boolean).
- length/max_length cho mảng/chuỗi/object.
- all_equals với field cho từng phần tử mảng.
- sorted với field và value asc/desc; range với field và value [min,max].
- matches_input: object chứa toàn bộ trường và giá trị của request json (không yêu cầu bằng toàn bộ response).

Mảng rỗng hợp lệ đối với các điều kiện mọi phần tử/sắp xếp; nếu ca cần có dữ liệu, thêm nonempty. Không dùng eval, Python expression hoặc script từ Excel. Trường source_input/source_expected và các cột Original phục vụ truy vết, không được xem là assertion. Thông báo lỗi được so contains với nguyên nội dung expected; khác cách diễn đạt source có thể FAIL và cần được review, không tự sửa expected cho PASS.

Các ca rate limit, đăng nhập sau logout, review có lịch sử mua, giỏ/address trống, phân quyền dữ liệu người khác, trạng thái đơn, hoàn tồn kho và phép tính discount cần fixture/oracle cụ thể. Danh sách chính xác nằm trong AUTOMATION_GAPS.md. Bản chuẩn hóa đánh dấu BLOCKED những ca chưa đủ thông tin, không suy PASS từ status hoặc chỉ kiểm tra có field.

## Kiểm tra offline

```powershell
python -B automation_test/test_runner.py
python -B automation_test/run_tests.py --validate
```

Các kiểm tra dùng response trong bộ nhớ để kiểm tra bộ chạy, không gọi API, không khởi động server và không tạo báo cáo kết quả kiểm thử dự án.

Assertion bổ sung: all/any chứa checks lồng nhau; search so từ khóa; cart_totals kiểm tra tổng giỏ; cart_item tìm dòng theo trường; cart_delta so số lượng trước/sau theo variant_id; promotion_totals kiểm tra công thức giảm giá và vận chuyển. Capture có thể dùng object path/where/field để lấy đúng dòng trong mảng, ví dụ cartItemId theo variant_id.

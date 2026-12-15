# Kiểm thử hộp đen Anh Men Store bằng CSV

Chương trình `run_csv_tests.py` đọc `kiem_thu_hop_den_anh_men_store-v2.csv` và tạo báo cáo `test_results.xlsx` ngay trong thư mục này. Chương trình không tự khởi động backend và không chỉnh sửa CSV đầu vào.

## Dữ liệu kiểm thử và Postman collection

CSV hiện có 102 ca kiểm thử với bốn cột: mã ca, mô tả, câu hỏi kiểm thử dạng có/không và câu trả lời Y/N. CSV không chứa HTTP method, endpoint, request body hoặc expected HTTP response; cột Y/N chỉ được giữ trong báo cáo và không được dùng làm điều kiện PASS.

File `AnhMen_API_Automation.postman_collection.json` chứa các request và assertion. File `test_case_api_map.json` liên kết từng ID trong CSV với request tương ứng theo tên folder/request. Method, endpoint, input, HTTP status mong đợi và assertion được đọc từ collection.

CSV và collection hiện có 102 ca/request. Mapping hiện liên kết đủ các ID trong CSV. Tùy chọn `--check-only` kiểm tra mapping, backend route, dữ liệu lặp và các assertion được hỗ trợ trước khi gửi HTTP. Runner hỗ trợ các assertion trong collection và assertion dữ liệu lặp coupon; runner không thực thi JavaScript Postman tùy ý.

Khi thêm ca mới, hãy xác nhận request cùng assertion thật sự kiểm tra đúng kịch bản, sau đó cập nhật mapping bằng ID CSV và đường dẫn folder/request chính xác. Không ghép ca chỉ vì endpoint giống nhau nếu input hoặc expected behavior khác.

## Cài đặt và chạy

Mở PowerShell tại thư mục gốc dự án. Cài các thư viện Python:

```powershell
python -m pip install -r .\black-box-test\requirements.txt
```

Kiểm tra CSV, mapping, route và assertion mà chưa gửi request:

```powershell
python .\black-box-test\run_csv_tests.py --check-only
```

Chạy kiểm thử và tạo/cập nhật file Excel:

```powershell
python .\black-box-test\run_csv_tests.py
```

Để dùng tài khoản trong Postman environment local, truyền file environment rõ ràng:

```powershell
python .\black-box-test\run_csv_tests.py --environment .\postman-automation\environments\AnhMen_Test_Env.postman_environment.json
```

Runner chỉ nhập các credential và dynamic ID đã bật; không in giá trị ra màn hình, không nhập các cờ cho phép ghi dữ liệu và từ chối gửi credential tới host không phải loopback. Không commit environment chứa tài khoản/mật khẩu; sau khi clone, mỗi người cần tự cấu hình environment local hoặc biến môi trường của mình.

Nếu không dùng environment file, có thể cấu hình biến môi trường trong PowerShell:

```powershell
$env:ANHMEN_BASE_URL = "http://localhost:3000"
$env:ANHMEN_CUSTOMER_EMAIL = "customer-test@example.com"
$env:ANHMEN_CUSTOMER_PASSWORD = "<mat-khau-test>"
$env:ANHMEN_ADMIN_EMAIL = "admin-test@example.com"
$env:ANHMEN_ADMIN_PASSWORD = "<mat-khau-test>"
$env:ANHMEN_SECONDARY_CUSTOMER_EMAIL = "secondary-customer-test@example.com"
$env:ANHMEN_SECONDARY_CUSTOMER_PASSWORD = "<mat-khau-test>"
```

Protected requests sẽ tự đăng nhập để lấy JWT. Có thể truyền token trực tiếp bằng `ANHMEN_CUSTOMER_TOKEN`, `ANHMEN_ADMIN_TOKEN` hoặc `ANHMEN_SECONDARY_CUSTOMER_TOKEN`. Dynamic ID như `productId`, `orderId`, `addressId` được lấy từ response trước đó hoặc từ biến môi trường tương ứng. Runner tự dùng token sai định dạng cho các ca kiểm tra invalid token.

Backend và SQL Server phải được khởi động trước. Mặc định runner dùng CSV `-v2`, collection và mapping trong thư mục này; có thể đổi đường dẫn bằng `--input`, `--collection`, `--mapping` và `--output`.

Để tạo báo cáo khởi tạo, đánh dấu mọi ca là `NOT RUN` mà không gọi API:

```powershell
python .\black-box-test\run_csv_tests.py --initialize-report
```

## Bảo vệ dữ liệu kiểm thử

Các route có thể ghi dữ liệu được chặn mặc định. Chỉ chạy thao tác ghi trên database test riêng, có thể hủy bỏ và với host loopback. Để chủ động bật các thao tác này, cần đặt đủ các cờ sau trong PowerShell:

```powershell
$env:ANHMEN_TEST_MODE = "1"
$env:ANHMEN_ALLOW_MUTATIONS = "1"
$env:ANHMEN_CONFIRM_TEST_DATABASE = "YES"
```

Ca đăng ký tài khoản thành công còn cần opt-in riêng:

```powershell
$env:ANHMEN_RUN_MUTATING_TESTS = "true"
```

Runner không tự xóa dữ liệu đã tạo. Không dùng tài khoản hoặc database production.

## Đọc báo cáo

`test_results.xlsx` có hai sheet:

- `Test_Results`: dữ liệu ca nguồn, request mapping, input, expected/actual output đã lọc thông tin nhạy cảm, trạng thái, chi tiết lỗi và thời gian phản hồi.
- `Summary`: tổng số ca, PASS/FAIL/BLOCKED/ERROR/NOT RUN, pass rate trên ca đã chạy, pass rate trên toàn bộ ca và execution coverage theo từng chức năng.

Trạng thái gồm `PASS`, `FAIL`, `BLOCKED`, `ERROR` và `NOT RUN`. Câu trả lời Y trong CSV không đồng nghĩa với kết quả PASS. Một ca chỉ PASS khi response thật khớp HTTP status và toàn bộ assertion của request đã liên kết. Ca thiếu credential hoặc cần opt-in ghi dữ liệu sẽ ở trạng thái BLOCKED cho đến khi đáp ứng điều kiện.

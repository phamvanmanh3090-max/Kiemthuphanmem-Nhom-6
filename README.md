# Anh Men Store

Website bán hàng thời trang nam, gồm backend Node.js/Express, frontend HTML/CSS/JavaScript, SQL Server và bộ kiểm thử API.

## Yêu cầu

- Node.js 18 trở lên và npm.
- SQL Server (ví dụ SQL Server Express/Developer) để chạy backend.
- Visual Studio Code nếu muốn dùng các extension khuyến nghị để mở frontend và làm việc với SQL Server.

## Cài đặt sau khi clone

```powershell
git clone https://github.com/phamvanmanh3090-max/Kiemthuphanmem-Nhom-6.git
cd Kiemthuphanmem-Nhom-6
npm run setup
```

Lệnh `npm run setup` sẽ:

- Cài dependencies ở thư mục gốc và trong `postman-automation` theo các lockfile.
- Tạo `.env` từ `.env_example` nếu máy chưa có `.env`; file `.env` đã có sẽ không bị ghi đè.
- Cài các extension VS Code được khuyến nghị nếu lệnh `code` có sẵn trong PATH. Nếu không có VS Code hoặc CLI này, phần cài extension được bỏ qua; các extension không bắt buộc để cài package.

Nếu chỉ muốn cài package và không cài extension VS Code:

```powershell
npm run setup -- --skip-vscode
```

## Cấu hình database và môi trường

1. Mở `.env` ở thư mục gốc và điền thông tin kết nối SQL Server, `JWT_SECRET` và các cài đặt cần thiết. Không commit hoặc chia sẻ `.env`.
2. Mở `DB.sql` bằng SQL Server Management Studio (hoặc công cụ SQL Server tương đương) và thực thi để tạo database `AnhMenDB` cùng schema/dữ liệu khởi tạo.
3. Đảm bảo các giá trị `DB_USER`, `DB_PASS`, `DB_SERVER`, `DB_NAME` trong `.env` khớp với SQL Server của bạn. Cấu hình email (`EMAIL_USER`, `EMAIL_PASS`) chỉ cần thiết nếu muốn dùng tính năng gửi OTP qua email.
4. *QUAN TRỌNG:
   1. Mở SQL Server Configuration Manager. (Windows + R, nhập: SQLServerManager16.msc / 15.msc)
   2. Vào Protocols for SQLEXPRESS -> bật (Enable) TCP/IP.
   3. Vào TCP/IP Properties -> tab IP Addresses -> mục IPAll: xóa trống TCP Dynamic Ports và điền 1433 vào TCP Port.
   4. Bật dịch vụ SQL Server Browser và Restart lại SQL Server (SQLEXPRESS).
## Chạy backend và website

Từ thư mục gốc, khởi động backend:

```powershell
npm start
```

API chạy tại `http://localhost:3000`. Có thể kiểm tra bằng cách mở URL này trong trình duyệt; server sẽ trả về thông báo API đang chạy.

Frontend hiện không được Express phục vụ trực tiếp. Mở `frontend/client/html/index.html` bằng extension **Live Server** trong VS Code. Trang quản trị nằm tại `frontend/admin/index.html`. Frontend hiện gọi API tại `http://localhost:3000`, vì vậy hãy giữ backend chạy trong lúc sử dụng website.

## Kiểm thử

Chạy unit test backend từ thư mục gốc:

```powershell
npm test
```

Chạy API automation bằng Newman (cần SQL Server, backend đang chạy và cấu hình tài khoản test theo hướng dẫn trong [postman-automation/README.md](./postman-automation/README.md)):

```powershell
cd postman-automation
npm run test:full
```

### Chạy kiểm thử hộp đen

Từ thư mục gốc repository, chạy:

```powershell
npm run test:blackbox
```

Lệnh này chạy collection Postman trong `black-box-test/` bằng Newman và cập nhật báo cáo tại [black-box-test/AnhMen_Full_Report.html](./black-box-test/AnhMen_Full_Report.html). Cần cài dependencies trước bằng `npm run setup`, khởi động SQL Server/backend (`npm start`) và cấu hình tài khoản kiểm thử Admin/Customer trong environment local `postman-automation/environments/AnhMen_Test_Env.postman_environment.json`. Không commit environment này nếu có thông tin đăng nhập.

**Chỉ chạy với database dành riêng cho kiểm thử:** lệnh Newman bật ca đăng ký opt-in; mỗi lần chạy có thể tạo một tài khoản mới trong database và ứng dụng không có API xóa tài khoản. Một số request có thể bị bỏ qua nếu thiếu dữ liệu đầu vào. Đây là luồng chạy collection và báo cáo HTML; để chạy/đối chiếu các ca CSV, dùng runner Python ở phần tiếp theo.

### Chạy CSV test bằng Python

Để đối chiếu từng ca trong `kiem_thu_hop_den_anh_men_store-v2.csv` với request và expected response trong Postman collection, dùng runner Python riêng trong `black-box-test/`. Mở PowerShell tại thư mục gốc dự án, cài thư viện:

```powershell
python -m pip install -r .\black-box-test\requirements.txt
```

Kiểm tra mapping và assertion trước khi gửi request:

```powershell
python .\black-box-test\run_csv_tests.py --check-only
```

Chạy toàn bộ ca có thể thực thi và tạo báo cáo Excel:

```powershell
python .\black-box-test\run_csv_tests.py --environment .\postman-automation\environments\AnhMen_Test_Env.postman_environment.json
```

Runner đọc CSV `-v2` mặc định và ghi `black-box-test/test_results.xlsx`. Backend cùng SQL Server cần chạy trước. Environment chỉ dùng local; không commit file này nếu có tài khoản/mật khẩu. Các thao tác có thể ghi dữ liệu vẫn bị chặn nếu chưa bật rõ ràng các cờ test database an toàn. Xem [black-box-test/README.md](./black-box-test/README.md) để biết chi tiết cấu hình, trạng thái báo cáo và các tùy chọn runner.

## VS Code extensions

`npm run setup` khuyến nghị/cài các extension sau nếu tìm thấy VS Code CLI:

- [SQL Server (mssql)](https://marketplace.visualstudio.com/items?itemName=ms-mssql.mssql) để làm việc với SQL Server.
- [Live Server](https://marketplace.visualstudio.com/items?itemName=ritwickdey.LiveServer) để chạy frontend tĩnh.

Các extension này hỗ trợ phát triển; chúng không thay thế SQL Server và không cần thiết để cài các package Node.js.



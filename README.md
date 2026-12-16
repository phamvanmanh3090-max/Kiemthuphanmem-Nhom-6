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

## VS Code extensions

`npm run setup` khuyến nghị/cài các extension sau nếu tìm thấy VS Code CLI:

- [SQL Server (mssql)](https://marketplace.visualstudio.com/items?itemName=ms-mssql.mssql) để làm việc với SQL Server.
- [Live Server](https://marketplace.visualstudio.com/items?itemName=ritwickdey.LiveServer) để chạy frontend tĩnh.

Các extension này hỗ trợ phát triển; chúng không thay thế SQL Server và không cần thiết để cài các package Node.js.

git clone -b thuong --single-branch https://github.com/phamvanmanh3090-max/Kiemthuphanmem-Nhom-6.git


# 1. Cài đặt
python -m pip install -r automation_test/requirements.txt
# 2. Tạo config
Copy-Item automation_test/config.example.json automation_test/config.local.json
# 3. (Sửa config.local.json với tài khoản test)
# 4. Khởi động server (terminal khác)
npm start
# 5. Kiểm tra offline
python automation_test/run_tests.py --validate
# 6. Chạy thực tế
python automation_test/run_tests.py --config automation_test/config.local.json --base-url http://localhost:3000

node -e "const {DatabaseSync}=require('node:sqlite'); const db=new DatabaseSync('./data/anhmen.db'); db.prepare('DELETE FROM users WHERE email=?').run('unique_test@example.com'); console.log('Đã xóa tài khoản'); db.close();"
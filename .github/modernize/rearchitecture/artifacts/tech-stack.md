# Tech stack hiện tại

Tài liệu này ghi nhận công nghệ hiện có trong repository, không đề xuất stack thay thế.

## Ngôn ngữ và runtime

- Backend: JavaScript CommonJS chạy trên Node.js. `package.json` không khai báo trường `engines`, vì vậy không có phiên bản Node tối thiểu/tối đa được pin tại manifest.
- Frontend: HTML, CSS và JavaScript thuần, chạy trong trình duyệt; không có TypeScript, React/Vue/Angular, bundler hay frontend build script trong manifest gốc.
- Database: Microsoft SQL Server, truy cập bằng package `mssql`.
- SQL schema/seed: T-SQL trong `DB.sql`.

## Framework và thư viện theo manifest root

| Package | Phiên bản khai báo | Vai trò |
|---|---|---|
| `express` | `^5.2.1` | HTTP server và route |
| `mssql` | `^12.2.0` | SQL Server driver/pool |
| `body-parser` | `^2.2.1` | Parse JSON và URL-encoded request body |
| `cors` | `^2.8.5` | CORS middleware |
| `dotenv` | `^17.2.3` | Nạp cấu hình từ environment |
| `jsonwebtoken` | `^9.0.3` | Tạo/xác minh JWT |
| `bcryptjs` | `^3.0.3` | Hash/verify mật khẩu |
| `multer` | `^2.0.2` | Nhận upload multipart |
| `nodemailer` | `^7.0.11` | Gửi email, gồm OTP reset password |
| `jest` | `^29.7.0` | Unit test backend, dev dependency |

Các phiên bản trên là version range được ghi trong `package.json`, không phải kết quả khẳng định version đang cài tại runtime. `package-lock.json` dùng lockfileVersion 3.

## Frontend và dịch vụ ngoài

- Trang khách hàng nạp Tailwind CSS qua CDN và dùng Google Fonts Inter.
- Trang quản trị dùng CSS riêng và nạp Chart.js `4.4.0` qua CDN để hiển thị biểu đồ.
- Giao tiếp backend dùng browser `fetch` với JSON; bearer JWT lưu trong `localStorage`.
- Email OTP dùng Nodemailer với thông tin dịch vụ đọc từ environment.
- Không có framework frontend hoặc dependency frontend được khai báo trong root `package.json`.

## Kiểm thử và tự động hóa

- Root Jest config dùng `testEnvironment: node`, pattern `*.test.js`/`*.spec.js`, và thu coverage từ controller/middleware.
- `postman-automation/package.json` khai báo Newman `^6.2.1` và `newman-reporter-htmlextra` `^1.23.1` để chạy collection API và tạo HTML report.
- `npm start` chạy `node backend/server/server.js`; `npm run dev` dùng `nodemon` nhưng `nodemon` không nằm trong dependency khai báo ở manifest root.

## Cấu hình runtime được thể hiện

- Backend port: `PORT`, mặc định `3000`.
- SQL Server: `DB_USER`, `DB_PASS`, `DB_SERVER`, `DB_NAME`; cấu hình hiện đặt `encrypt: false` và `trustServerCertificate: true`.
- JWT: `JWT_SECRET`.
- Email: cấu hình SMTP/email được đọc từ environment trong auth controller.
- Frontend API URL: `http://localhost:3000/api` được hard-code trong API helper.

Không ghi giá trị bí mật hoặc nội dung environment file vào đây. Không có chỉ thị compiler/transpiler hoặc runtime Node version pin trong manifest root.

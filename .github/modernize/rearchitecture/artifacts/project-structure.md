# Cấu trúc hệ thống

## Phân loại

Ứng dụng web full-stack cho cửa hàng thời trang nam. Repository chứa backend Node.js/Express, frontend HTML/CSS/JavaScript cho khách hàng và quản trị viên, schema/seed SQL Server, cùng bộ kiểm thử API và unit test. Đây là một ứng dụng theo kiểu monolith: một Express server cung cấp các nhóm REST API, không thấy các service độc lập hoặc package backend riêng.

## Sơ đồ tổng quát

```text
Trình duyệt khách hàng                  Trình duyệt quản trị
frontend/client/html + js               frontend/admin + js
             \                              /
              \---- fetch / JSON / JWT -----/
                           |
                           v
             backend/server/server.js
        CORS + body parsing + route mounting
                           |
             route -> middleware -> controller
                           |
                  config/dbConfig.js
                 mssql connection pool
                           |
                           v
                    SQL Server AnhMenDB

Express còn phục vụ /asset từ frontend/client/asset.
Ảnh do upload được ghi vào backend/uploads/.
```

Frontend là các trang HTML riêng lẻ; không thấy SPA router, bundler hay bước build frontend. `server.js` chỉ mount API, endpoint kiểm tra `/` và thư mục ảnh `/asset`; mã này không cấu hình phục vụ trực tiếp các trang HTML. Vì vậy việc mở/host frontend là một bước riêng với việc chạy API.

## Cây thư mục chính

```text
.
├── backend/
│   ├── server/
│   │   ├── server.js
│   │   ├── config/dbConfig.js
│   │   ├── routes/
│   │   │   ├── authRoutes.js
│   │   │   ├── productRoutes.js
│   │   │   ├── cartRoutes.js
│   │   │   ├── orderRoutes.js
│   │   │   ├── userRoutes.js
│   │   │   ├── reviewRoutes.js
│   │   │   ├── uploadRoutes.js
│   │   │   └── admin/{order,product,coupon,report}Routes.js
│   │   ├── controllers/
│   │   │   ├── auth, cart, order, product, review,
│   │   │   │   upload, userController.js
│   │   │   └── admin/{coupon,order,report}Controller.js
│   │   ├── middleware/{auth,admin}Middleware.js
│   │   └── __tests__/
│   └── uploads/
├── frontend/
│   ├── client/
│   │   ├── html/       # 7 trang cửa hàng
│   │   ├── js/         # API client và logic theo trang
│   │   ├── css/
│   │   └── asset/
│   └── admin/
│       ├── *.html      # 5 trang quản trị
│       ├── js/
│       └── css/
├── DB.sql              # tạo schema và dữ liệu SQL Server
├── scripts/            # hỗ trợ báo cáo test
└── postman-automation/ # collection và chạy API test bằng Newman
```

## Các lớp và số lượng tệp nguồn

| Khu vực/lớp | Số tệp | Trách nhiệm |
|---|---:|---|
| Backend entry point | 1 JS | Cấu hình Express, middleware toàn cục, route mounts, static assets và listen port |
| Backend config | 1 JS | Cấu hình `mssql` và connection pool dùng chung |
| Backend routes | 11 JS | Khai báo các API theo nhóm tài nguyên |
| Backend controllers | 10 JS | Xử lý HTTP, validation/logic nghiệp vụ và truy vấn SQL trực tiếp |
| Backend middleware | 2 JS | Xác minh JWT và kiểm tra quyền quản trị |
| Backend tests/helpers | 12 JS | Jest tests cho controller/middleware và mock database |
| Frontend khách hàng | 7 HTML, 9 JS, 1 CSS | Trang cửa hàng, client API chung và logic tương tác |
| Frontend quản trị | 5 HTML, 5 JS, 1 CSS | Dashboard và các màn quản lý |
| SQL schema | 1 SQL | 14 bảng, khóa ngoại, dữ liệu mẫu và thiết lập database |

Con số trên lấy từ các tệp trong repository, không tính `node_modules`, coverage hoặc generated reports. Ngoài ra có 2 script JavaScript cho Postman/Newman và một script báo cáo test ở root.

## Backend: route và miền chức năng

`backend/server/server.js` mount 11 router, tổng cộng 42 endpoint được khai báo trong các router:

| Base path | Chức năng | Quyền truy cập chính |
|---|---|---|
| `/api/auth` | Đăng ký, đăng nhập, quên/đặt lại mật khẩu | Public |
| `/api/products` | Master data, danh mục, danh sách/tìm kiếm, chi tiết, biến thể | Public |
| `/api/cart` | Xem, thêm, gộp, sửa, xóa giỏ hàng | JWT |
| `/api/orders` | Kiểm tra coupon và tạo đơn hàng | Kiểm tra coupon public; tạo đơn cần JWT |
| `/api/user` | Hồ sơ, sổ địa chỉ, lịch sử/hủy đơn, đổi mật khẩu | JWT |
| `/api/reviews` | Đọc đánh giá và tạo đánh giá | Đọc public; tạo cần JWT |
| `/api/upload` | Upload ảnh đơn/lô | Admin middleware |
| `/api/admin/orders` | Danh sách đơn và cập nhật trạng thái | Admin middleware |
| `/api/admin/products` | CRUD, soft delete và hard delete sản phẩm | Admin middleware |
| `/api/admin/coupons` | CRUD mã giảm giá | JWT + admin middleware |
| `/api/admin/reports` | Doanh thu và chi tiết đơn hàng theo khoảng thời gian | JWT + admin middleware |

`GET /` trả chuỗi xác nhận API đang chạy. Các request đi qua CORS và JSON/urlencoded body parsers trước khi vào router. Controller truy cập SQL Server trực tiếp bằng `mssql`; repository/service/model layer riêng không xuất hiện trong mã nguồn hiện tại.

## Frontend: các khu vực chức năng

### Cửa hàng khách hàng

- `frontend/client/html/index.html`: trang cửa hàng/trang chủ.
- `search.html`: tìm kiếm và lọc sản phẩm.
- `product-detail.html`: chi tiết sản phẩm/biến thể và đánh giá.
- `cart.html`, `checkout.html`: giỏ hàng và đặt hàng.
- `profile.html`: tài khoản, địa chỉ và đơn hàng.
- `policy.html`: trang chính sách.

Các script trong `frontend/client/js/` được tổ chức theo tính năng: `api.js` dùng chung để gọi backend; `main.js` cho hành vi chung; `cart.js` cho giỏ hàng; `search-page.js`, `product-detail-page.js`/`detail.js`, `checkout-page.js`, `profile.js`, `policy-page.js` cho các trang; `banner-slider.js` cho banner.

### Quản trị

- `index.html`: dashboard và báo cáo doanh thu.
- `orders.html`: quản lý đơn.
- `products.html`: quản lý sản phẩm/biến thể và upload ảnh.
- `promotions.html`: quản lý coupon.
- `reports.html`: báo cáo.

`admin.js` kiểm tra trạng thái đăng nhập/role ở giao diện, điều hướng dashboard và tải báo cáo; `orders.js`, `products.js`, `promotions.js`, `reports.js` xử lý từng miền. Quyền thực sự của API được kiểm tra thêm ở backend middleware.

## Luồng xử lý quan trọng

1. Trình duyệt gọi API tại `http://localhost:3000/api`; `api.js` thêm bearer token lấy từ `localStorage` nếu có.
2. Router chuyển request đến controller; JWT middleware đưa payload giải mã vào `req.user`; admin middleware yêu cầu role `Admin`.
3. Controller gọi `connectDB()` và chạy SQL trên connection pool. Một số thao tác đăng ký, tạo đơn, cập nhật hồ sơ/sổ địa chỉ và thao tác sản phẩm có transaction.
4. Người dùng chưa đăng nhập có thể giữ giỏ trong `localStorage`; khi đăng nhập, API `/api/cart/merge` nhập giỏ local vào giỏ DB. Khi đăng ký, backend khởi tạo giỏ DB.
5. Tạo đơn hàng đọc các biến thể đã chọn trong giỏ, tính/áp coupon, ghi đơn và chi tiết, điều chỉnh tồn kho và dọn các mục giỏ trong transaction.
6. Quên mật khẩu dùng OTP gửi email qua Nodemailer. Upload dùng Multer và lưu tệp trong `backend/uploads`; ảnh frontend tĩnh được phục vụ qua `/asset`.

## Điểm vào và cấu hình

- `package.json`: các lệnh `npm start`, `npm run dev`, `npm test`, `npm run test:report`; điểm vào thực thi là `backend/server/server.js`.
- `backend/server/server.js`: Express app, route mounts, CORS/body parsers, static assets và cổng `PORT` (mặc định 3000).
- `backend/server/config/dbConfig.js`: cấu hình SQL Server từ `DB_USER`, `DB_PASS`, `DB_SERVER`, `DB_NAME`; bật connection pooling.
- `backend/server/.env`: tệp cấu hình môi trường được nạp bằng dotenv; giá trị không được đưa vào tài liệu này.
- `DB.sql`: schema và dữ liệu khởi tạo cho database `AnhMenDB`.
- `frontend/client/js/api.js`: URL API phía browser hiện đang đặt thành localhost cổng 3000.
- `postman-automation/`: Newman collection, environment mẫu, CSV coupon và script tạo/chạy báo cáo API.

## Database và các miền dữ liệu

`DB.sql` khai báo 14 bảng SQL Server. Các miền chính là người dùng/địa chỉ, catalog và biến thể sản phẩm, giỏ hàng, đơn hàng, coupon, đánh giá và bài viết. Quan hệ và field cụ thể được liệt kê trong [data-model.md](./data-model.md).

## Ranh giới vận hành thể hiện trong mã nguồn

- Backend là một tiến trình Express và một kết nối logic tới SQL Server; pool được cache trong module `dbConfig.js`.
- Frontend customer/admin là hai thư mục tĩnh tách riêng nhưng dùng chung backend API; API base URL đang hard-code ở `frontend/client/js/api.js`.
- File ảnh được lưu trên filesystem của backend, không thấy object-storage abstraction.
- Repository có test Jest cho backend và suite Postman/Newman riêng; không thấy build frontend hoặc test runner frontend.

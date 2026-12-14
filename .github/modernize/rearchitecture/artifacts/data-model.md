# Mô hình dữ liệu hiện tại

Nguồn: `DB.sql` và các truy vấn SQL trực tiếp trong backend. Database là SQL Server `AnhMenDB`; không thấy ORM hoặc thư mục entity/model trong backend. Field dưới đây giữ nguyên tên trong schema.

## Bảng và field

| Bảng | Các field được khai báo |
|---|---|
| `NguoiDung` | `MaNguoiDung` (PK, identity), `HoTen`, `Email`, `SoDienThoai`, `MatKhau`, `VaiTro`, `TrangThai`, `NgayDangKy` |
| `SoDiaChi` | `MaDiaChi` (PK, identity), `MaNguoiDung` (FK), `HoTenNguoiNhan`, `SoDienThoai`, `DiaChiChiTiet`, `LaMacDinh` |
| `DanhMuc` | `MaDanhMuc` (PK, identity), `TenDanhMuc`, `MaDanhMucCha` (self-FK, nullable), `MoTa` |
| `SanPham` | `MaSP` (PK, identity), `TenSP`, `MoTa`, `MaDanhMuc` (FK, nullable), `TrangThai`, `NgayTao` |
| `MauSac` | `MaMauSac` (PK, identity), `TenMauSac` |
| `KichCo` | `MaKichCo` (PK, identity), `TenKichCo` |
| `SanPham_BienThe` | `MaBienThe` (PK, identity), `MaSP` (FK), `MaKichCo` (FK, nullable), `MaMauSac` (FK, nullable), `Gia`, `SoLuongTon`, `HinhAnh` |
| `GioHang` | `MaGioHang` (PK, identity), `MaNguoiDung` (FK), `NgayCapNhatCuoi` |
| `ChiTietGioHang` | `MaChiTietGH` (PK, identity), `MaGioHang` (FK), `MaBienThe` (FK), `SoLuong` |
| `DonHang` | `MaDonHang` (PK, identity), `MaNguoiDung` (FK, nullable), `HoTenNguoiNhan`, `DiaChiGiaoHang`, `SoDienThoaiGiaoHang`, `NgayDatHang`, `TongTien`, `PhuongThucThanhToan`, `TrangThai`, `MaGiamGia` |
| `ChiTietDonHang` | `MaChiTietDH` (PK, identity), `MaDonHang` (FK), `MaBienThe` (FK), `SoLuong`, `DonGia` |
| `MaGiamGia` | `MaCoupon` (PK, identity), `Code`, `MoTa`, `LoaiGiamGia`, `GiaTri`, `DonHangToiThieu`, `NgayBatDau`, `NgayKetThuc`, `SoLuong` |
| `DanhGia` | `MaDanhGia` (PK, identity), `MaSP` (FK), `MaNguoiDung` (FK), `SoSao`, `BinhLuan`, `NgayDanhGia` |
| `BaiViet` | `MaBaiViet` (PK, identity), `TieuDe`, `NoiDung`, `LoaiBaiViet`, `MaNguoiDung` (FK, nullable), `NgayDang`, `URL_SEO` |

Kiểu dữ liệu chi tiết, độ dài và nullability được định nghĩa trực tiếp trong `DB.sql`; bảng trên tập trung vào inventory field/quan hệ. Các khóa chính là clustered identity integer theo script. `DanhGia.SoSao` có check constraint từ 1 đến 5. Script đặt default cho trạng thái/ngày tạo của một số bảng và cờ địa chỉ mặc định.

## Quan hệ khóa ngoại

- `NguoiDung` 1:N `SoDiaChi`, `GioHang`, `DonHang`, `DanhGia`, `BaiViet`.
- `DanhMuc` có cây phân cấp qua `DanhMuc.MaDanhMucCha` tự tham chiếu; `DanhMuc` 1:N `SanPham`.
- `SanPham` 1:N `SanPham_BienThe` và 1:N `DanhGia`.
- `MauSac` 1:N `SanPham_BienThe`; `KichCo` 1:N `SanPham_BienThe`.
- `GioHang` 1:N `ChiTietGioHang`; mỗi dòng chi tiết tham chiếu một `SanPham_BienThe`.
- `DonHang` 1:N `ChiTietDonHang`; mỗi dòng chi tiết tham chiếu một `SanPham_BienThe`.
- `DonHang.MaNguoiDung` nullable, phù hợp với việc đơn hàng lưu thông tin người nhận riêng.
- `MaGiamGia` có `Code`/thời hạn/số lượng; `DonHang.MaGiamGia` lưu mã coupon dạng chuỗi và trong các ràng buộc được liệt kê không có FK từ đơn hàng tới bảng coupon.

## Nhóm thực thể chính

1. **Người dùng** — tài khoản, role, thông tin đăng nhập và trạng thái.
2. **Địa chỉ** — sổ địa chỉ nhận hàng gắn với người dùng, có cờ mặc định.
3. **Danh mục** — nhóm sản phẩm hỗ trợ cấu trúc cha/con.
4. **Sản phẩm** — thông tin cấp sản phẩm, danh mục và trạng thái.
5. **Biến thể sản phẩm** — kích cỡ/màu sắc, giá, tồn kho và ảnh; là đơn vị được tham chiếu từ giỏ và chi tiết đơn hàng.
6. **Giỏ hàng** — giỏ theo tài khoản và các dòng biến thể/số lượng.
7. **Đơn hàng** — thông tin giao hàng, tổng tiền, thanh toán, trạng thái và mã giảm giá.
8. **Coupon/đánh giá** — mã giảm giá có hạn dùng/lượt dùng; đánh giá nối sản phẩm với người dùng và điểm sao/bình luận.

## Giao dịch được thể hiện trong backend

- Đăng ký: tạo người dùng và giỏ hàng trong cùng SQL transaction.
- Đặt hàng: tạo đơn, xử lý chi tiết/tồn kho/coupon và cập nhật giỏ trong transaction.
- Các thao tác cập nhật sản phẩm/biến thể và một số cập nhật hồ sơ/địa chỉ cũng dùng `sql.Transaction`.
- Không có transaction boundary khai báo ở ORM; ranh giới nằm trong controller và thao tác SQL tương ứng.

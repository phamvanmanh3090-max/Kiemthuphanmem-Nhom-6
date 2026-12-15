# Các ca cần bổ sung trước khi tự động hóa

Tổng 401 ca được bảo toàn. 54 ca có blocker tĩnh; các ca còn lại vẫn có thể BLOCKED nếu thiếu biến, tài khoản hoặc tiền điều kiện. Đây là phân tích tĩnh, không phải kết quả chạy API.

| ID | Tình huống | Lý do |
|---|---|---|
| TC029 | Giới hạn 15 lần sai trong 5 phút | Chưa có các bước chuẩn bị/xác minh Input: Gửi 15 lần đăng nhập sai cùng IP + email, lần thứ 16 |
| TC030 | Đăng nhập lại sau logout | Chưa có các bước chuẩn bị/xác minh Input: Đăng nhập tài khoản hợp lệ sau khi đăng xuất; Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Token JWT mới được cấp |
| TC197 | Đánh giá khi đã mua và nhận | Cần fixture riêng và xác minh tiền điều kiện: Bearer CUSTOMER; body {"rating":5,"comment":"Chất lượng tốt"}; đơn DELIVERED; Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Tạo review, có thông tin đánh giá |
| TC198 | Đánh giá chưa mua | Cần fixture riêng và xác minh tiền điều kiện: CUSTOMER chưa mua sản phẩm; {"rating":5} |
| TC199 | Đánh giá đơn chưa giao | Cần fixture riêng và xác minh tiền điều kiện: CUSTOMER có đơn PENDING; {"rating":4} |
| TC200 | Điểm sao 0 | Cần fixture riêng và xác minh tiền điều kiện: CUSTOMER đã nhận hàng; {"rating":0} |
| TC201 | Điểm sao 6 | Cần fixture riêng và xác minh tiền điều kiện: CUSTOMER đã nhận hàng; {"rating":6} |
| TC202 | Điểm sao 1 | Cần fixture riêng và xác minh tiền điều kiện: CUSTOMER đã nhận hàng; {"rating":1}; Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Tạo đánh giá 1 sao |
| TC203 | Điểm sao 5 | Cần fixture riêng và xác minh tiền điều kiện: CUSTOMER đã nhận hàng; {"rating":5}; Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Tạo đánh giá 5 sao |
| TC218 | Xem giỏ trống | Chưa có các bước chuẩn bị/xác minh Input: Giỏ của CUSTOMER chưa thêm sản phẩm |
| TC219 | Xem giỏ có hàng | Chưa có các bước chuẩn bị/xác minh Input: Giỏ có dòng variant id={{variantId}}, quantity=2; Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): items, subtotal=sum(price*quantity), total_quantity |
| TC243 | Xóa dòng giỏ hợp lệ | Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Dòng sản phẩm bị xóa |
| TC247 | Xem danh sách địa chỉ | Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): addresses chỉ của khách hàng; mặc định xếp đầu |
| TC249 | Địa chỉ đầu tiên tự mặc định | Cần fixture và bước xác minh tiền điều kiện: Giỏ địa chỉ trống; {"recipient":"Nguyen Van A","phone":"0901234567","address_line":"12 Tran Phu","province":"Ha Noi","ward":"Ha Dong","is_default":false} |
| TC259 | Đặt địa chỉ mới làm mặc định | Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Các địa chỉ cũ is_default=0; địa chỉ mới=1 |
| TC270 | Danh sách yêu thích | Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Trả danh sách wishlist của chính CUSTOMER |
| TC271 | Thêm sản phẩm yêu thích | Chưa có các bước chuẩn bị/xác minh Input: productId là sản phẩm đang bán; Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Thêm sản phẩm vào wishlist |
| TC273 | Xóa sản phẩm yêu thích | Chưa có các bước chuẩn bị/xác minh Input: productId đang có trong wishlist; Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Sản phẩm được xóa khỏi wishlist |
| TC274 | Xem thông báo | Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Trả thông báo của CUSTOMER |
| TC275 | Đánh dấu đã đọc | Chưa có các bước chuẩn bị/xác minh Input: Thông báo thuộc CUSTOMER; Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Thông báo chuyển đã đọc |
| TC285 | Đơn dưới ngưỡng | Mô tả lỗi chưa đủ chính xác để lập assertion: Đơn hàng tối thiểu ... để áp dụng mã |
| TC291 | Đặt COD hợp lệ | Cần fixture riêng và xác minh tiền điều kiện: {"address_id":{{addressId}},"payment_method":"COD"}; giỏ có hàng đủ tồn; Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Tạo đơn, order có items và thông tin tổng tiền |
| TC297 | Giỏ hàng trống | Cần fixture riêng và xác minh tiền điều kiện: {"address_id":{{addressId}},"payment_method":"COD"}; giỏ trống |
| TC298 | Sản phẩm ngừng bán | Chưa có các bước chuẩn bị/xác minh Input: Giỏ có variant vừa chuyển HIDDEN |
| TC299 | Số lượng vượt tồn | Chưa có các bước chuẩn bị/xác minh Input: Giỏ có số lượng vượt tồn kho sau thay đổi stock |
| TC300 | Mã khuyến mãi hết lượt | Mô tả lỗi chưa đủ chính xác để lập assertion: Mã hết lượt sử dụng hoặc bị từ chối |
| TC301 | Xem đơn của mình | Chưa có các bước chuẩn bị/xác minh Input: CUSTOMER đã có đơn; Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Danh sách chỉ chứa đơn của CUSTOMER |
| TC302 | Xem khi chưa có đơn | Chưa có các bước chuẩn bị/xác minh Input: CUSTOMER mới; Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Danh sách trống |
| TC303 | Phân trang danh sách đơn | Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Danh sách đơn và thông tin trang theo API |
| TC304 | Xem đơn của mình | Chưa có các bước chuẩn bị/xác minh Input: orderId thuộc CUSTOMER |
| TC309 | Hủy đơn PENDING của mình | Chưa có các bước chuẩn bị/xác minh Input: order.status=PENDING; Bearer CUSTOMER; Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Đơn chuyển CANCELLED; hoàn tồn kho |
| TC310 | Hủy đơn CONFIRMED của mình | Chưa có các bước chuẩn bị/xác minh Input: order.status=CONFIRMED; Bearer CUSTOMER; Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Đơn chuyển CANCELLED; hoàn tồn kho |
| TC311 | Hủy đơn PROCESSING | Chưa có các bước chuẩn bị/xác minh Input: order.status=PROCESSING |
| TC312 | Hủy đơn SHIPPING | Chưa có các bước chuẩn bị/xác minh Input: order.status=SHIPPING |
| TC313 | Hủy đơn DELIVERED | Chưa có các bước chuẩn bị/xác minh Input: order.status=DELIVERED |
| TC314 | Hủy đơn đã hủy | Chưa có các bước chuẩn bị/xác minh Input: order.status=CANCELLED |
| TC315 | Hủy đơn của người khác | Chưa có các bước chuẩn bị/xác minh Input: orderId thuộc CUSTOMER khác |
| TC318 | Liệt kê danh mục | Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): categories gồm cả ACTIVE/HIDDEN |
| TC333 | Ẩn danh mục | Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): status HIDDEN; không xóa cứng |
| TC351 | Ẩn sản phẩm | Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Sản phẩm được ẩn |
| TC369 | Chuyển trạng thái PENDING → CONFIRMED | Cần fixture riêng và xác minh tiền điều kiện: Đơn có status=PENDING; body {"status":"CONFIRMED"} |
| TC370 | Chuyển trạng thái PENDING → CANCELLED | Cần fixture riêng và xác minh tiền điều kiện: Đơn có status=PENDING; body {"status":"CANCELLED"} |
| TC371 | Chuyển trạng thái CONFIRMED → PROCESSING | Cần fixture riêng và xác minh tiền điều kiện: Đơn có status=CONFIRMED; body {"status":"PROCESSING"} |
| TC372 | Chuyển trạng thái CONFIRMED → CANCELLED | Cần fixture riêng và xác minh tiền điều kiện: Đơn có status=CONFIRMED; body {"status":"CANCELLED"} |
| TC373 | Chuyển trạng thái PROCESSING → SHIPPING | Cần fixture riêng và xác minh tiền điều kiện: Đơn có status=PROCESSING; body {"status":"SHIPPING"} |
| TC374 | Chuyển trạng thái SHIPPING → DELIVERED | Cần fixture riêng và xác minh tiền điều kiện: Đơn có status=SHIPPING; body {"status":"DELIVERED"} |
| TC375 | Không cho trạng thái PENDING → DELIVERED | Cần fixture riêng và xác minh tiền điều kiện: Đơn có status=PENDING; body {"status":"DELIVERED"} |
| TC376 | Không cho trạng thái PROCESSING → PENDING | Cần fixture riêng và xác minh tiền điều kiện: Đơn có status=PROCESSING; body {"status":"PENDING"} |
| TC377 | Không cho trạng thái PROCESSING → CANCELLED | Cần fixture riêng và xác minh tiền điều kiện: Đơn có status=PROCESSING; body {"status":"CANCELLED"} |
| TC378 | Không cho trạng thái SHIPPING → CANCELLED | Cần fixture riêng và xác minh tiền điều kiện: Đơn có status=SHIPPING; body {"status":"CANCELLED"} |
| TC379 | Không cho trạng thái DELIVERED → CANCELLED | Cần fixture riêng và xác minh tiền điều kiện: Đơn có status=DELIVERED; body {"status":"CANCELLED"} |
| TC380 | Không cho trạng thái CANCELLED → PENDING | Cần fixture riêng và xác minh tiền điều kiện: Đơn có status=CANCELLED; body {"status":"PENDING"} |
| TC384 | Xác nhận thanh toán đơn COD | Chưa có các bước chuẩn bị/xác minh Input: Đơn COD chưa thanh toán, không CANCELLED; Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): Trạng thái thanh toán PAID |
| TC385 | Thanh toán đơn đã hủy | Chưa có các bước chuẩn bị/xác minh Input: Đơn status=CANCELLED |

Các placeholder cần được cung cấp trong config hoặc capture từ phản hồi thật:

activePromoCode, addressId, adminEmail, adminPassword, adminToken, beforeItems, cartItemId, cartSubtotal, categoryId, categorySlug, customerEmail, customerPassword, customerToken, exhaustedPromoCode, existingCategorySlug, existingColor, existingEmail, existingProductCode, existingProductSlug, existingPromoCode, existingSKU, existingSize, expiredPromoCode, futurePromoCode, hiddenProductCode, hiddenProductId, hiddenVariantId, largeFixedPromoCode, lowStockSKU, minOrderPromoCode, notificationId, orderId, otherAddressId, otherCartItemId, otherCategorySlug, otherOrderId, outOfStockSKU, outOfStockVariantId, percentPromoCode, productId, productSlug, promotionId, revokedToken, variantId, zeroDiscountPromoCode

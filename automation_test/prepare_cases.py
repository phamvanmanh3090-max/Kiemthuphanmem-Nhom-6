"""Chuẩn hóa Excel gốc; không gửi HTTP và không thay đổi kỳ vọng gốc."""
import json
from pathlib import Path
import re
import openpyxl
from run_tests import ROOT, dumps, expand_json, style_sheet

SOURCE = ROOT.parent / 'AnhMen_BlackBox_TestCases_DangKy_DangNhap_Dau.xlsx'

def check(path, op='exists', value=None, **extra):
    return dict(path=path, op=op, **({'value': value} if value is not None else {}), **extra)

def exists(*paths):
    return [check(p, 'nonempty') for p in paths]

def normalize_input(raw, endpoint, method):
    spec = {'auth': 'none', 'source_input': raw}
    if endpoint.startswith('/api/admin/'):
        spec['auth'] = 'admin'
    elif not (endpoint in ('/api/auth/login', '/api/auth/register', '/api/categories') or
              (method == 'GET' and endpoint.startswith('/api/products'))):
        spec['auth'] = 'customer'
    if 'không gửi' in raw and 'Authorization' in raw:
        spec['auth'] = 'none'
    elif 'abc.invalid.token' in raw:
        spec.update(auth='literal', token='abc.invalid.token')
    elif '{{adminToken}}' in raw or 'Bearer ADMIN' in raw:
        spec['auth'] = 'admin'
    elif '{{customerToken}}' in raw or 'Bearer CUSTOMER' in raw:
        spec['auth'] = 'customer'
    elif '{{revokedToken}}' in raw:
        spec.update(auth='literal', token='{{revokedToken}}')
    elif raw.startswith('Bearer '):
        spec['blocked'] = 'Bearer không xác định: ' + raw
    # Endpoint cụ thể trong Input ưu tiên cột endpoint mẫu.
    match = re.match(r'^(/api/[^;\s]+)', raw)
    if match:
        endpoint = match[1]
    if raw.startswith('?'):
        endpoint += raw
    if raw.startswith('Thay {{productId}} bằng {{productSlug}}'):
        endpoint = endpoint.replace('{{productId}}', '{{productSlug}}')
    json_start = raw.find('{"')
    if raw.strip() == '{}':
        spec['json'] = {}
    elif json_start >= 0:
        end = raw.rfind('}')
        try:
            spec['json'] = expand_json(raw[json_start:end + 1])
        except ValueError:
            spec['blocked'] = 'Input JSON cần kiểm tra thủ công: ' + raw
        before, after = raw[:json_start].strip(' ;'), raw[end + 1:].strip(' ;')
        # Header/path là cú pháp; các điều kiện DB/nghiệp vụ phải được kiểm chứng.
        prefix_ok = not before or before.startswith('/api/') or before in ('Bearer CUSTOMER; body', 'body')
        if not prefix_ok or after:
            spec['blocked'] = 'Cần fixture và bước xác minh tiền điều kiện: ' + raw
    elif not (raw.startswith(('Authorization:', 'Bearer ', '/api/', '?', 'Thay ')) or raw in
              ('Không cần token', 'Không gửi query', 'ID danh mục tồn tại', 'ID sản phẩm tồn tại',
               'ID dòng giỏ của chính khách hàng', 'ID dòng giỏ vừa xóa', 'ID địa chỉ của CUSTOMER',
               'path id tồn tại, sản phẩm ACTIVE')):
        spec['blocked'] = 'Chưa có các bước chuẩn bị/xác minh Input: ' + raw
    # Dù có JSON, các quy tắc trạng thái luôn cần fixture trước request chính.
    if any(term in raw for term in ('đơn DELIVERED', 'CUSTOMER đã nhận', 'CUSTOMER chưa mua',
                                    'CUSTOMER có đơn', 'Đơn có status=', 'giỏ trống', 'giỏ có hàng')):
        spec['blocked'] = 'Cần fixture riêng và xác minh tiền điều kiện: ' + raw
    return spec, endpoint

def normalize_expected(raw, endpoint, method, spec):
    match = re.match(r'HTTP (\d{3});\s*(.*)', raw)
    if not match:
        raise ValueError('Expected không có HTTP: ' + raw)
    status, meaning = int(match[1]), match[2]
    expected = {'status': status, 'source_expected': raw, 'checks': []}
    checks = expected['checks']
    # Thông báo lỗi được giữ nguyên: khác nội dung source vẫn phải FAIL.
    if status >= 400:
        if ';' not in meaning and '...' not in meaning and ' hoặc bị từ chối' not in meaning:
            checks.append(check('message', 'contains', meaning))
        elif meaning == 'RATE_LIMITED; thông báo thử lại sau':
            checks.extend([check('error.code', 'equals', 'RATE_LIMITED'), check('message', 'nonempty')])
        else:
            expected['blocked'] = 'Mô tả lỗi chưa đủ chính xác để lập assertion: ' + meaning
        return expected
    simple = {
        'message, token, user.role=CUSTOMER, customer': exists('message', 'token', 'customer') + [check('user.role', 'equals', 'CUSTOMER')],
        'Tạo khách hàng và JWT thành công': exists('token', 'customer.id', 'user.id') + [check('user.role', 'equals', 'CUSTOMER')],
        'Email được lưu ở dạng chữ thường': [check('user.email', 'equals', spec.get('json', {}).get('email', '').lower())],
        'Số điện thoại được loại bỏ khoảng trắng': [check('customer.phone', 'equals', re.sub(r'\s+', '', spec.get('json', {}).get('phone', '')))],
        'Có token, user, customer': exists('token', 'user', 'customer') + [check('user.role', 'equals', 'CUSTOMER')],
        'user.role=ADMIN và token': exists('token') + [check('user.role', 'equals', 'ADMIN')],
        'user và customer': exists('user', 'customer'),
        'Đăng xuất thành công': [check('message', 'contains', 'Đăng xuất thành công')],
        'Trả profile khách hàng': exists('user', 'customer'),
        'Trả hồ sơ đã cập nhật': [check('customer', 'matches_input')],
        'Cập nhật thành công': [check('customer', 'matches_input')],
        'Đổi mật khẩu thành công': [check('message', 'contains', 'Đổi mật khẩu thành công')],
        'categories chỉ gồm status ACTIVE': [check('categories', 'type', 'array'), check('categories', 'all_equals', 'ACTIVE', field='status')],
        'products, pagination, filters; limit=12; page=1': [check('products', 'type', 'array'), check('pagination', 'type', 'object'), check('filters', 'type', 'object'), check('pagination.limit', 'equals', 12), check('pagination.page', 'equals', 1)],
        'products=[]; total=0': [check('products', 'equals', []), check('pagination.total', 'equals', 0)],
        'Chỉ is_featured=1': [check('products', 'type', 'array'), check('products', 'all_equals', 1, field='is_featured')],
        'effective_price tăng dần': [check('products', 'sorted', 'asc', field='effective_price')],
        'effective_price giảm dần': [check('products', 'sorted', 'desc', field='effective_price')],
        'created_at giảm dần': [check('products', 'sorted', 'desc', field='created_at')],
        'Mặc định sắp xếp mới nhất': [check('products', 'sorted', 'desc', field='created_at')],
        'pagination.page=2; limit=5; tối đa 5 products': [check('pagination.page', 'equals', 2), check('pagination.limit', 'equals', 5), check('products', 'max_length', 5)],
        'page được chuẩn hóa thành 1': [check('pagination.page', 'equals', 1)],
        'limit được chuẩn hóa thành 1': [check('pagination.limit', 'equals', 1)],
        'limit được giới hạn bằng 100': [check('pagination.limit', 'equals', 100)],
        'Trả về sản phẩm giá >=0': [check('products', 'range', [0, 1e20], field='effective_price')],
        'effective_price nằm trong khoảng': [check('products', 'range', [100000, 500000], field='effective_price')],
        'products=[] nếu không có giá thỏa': [check('products', 'equals', [])],
        'Không trả sản phẩm status HIDDEN': [check('products', 'type', 'array'), check('products', 'all_equals', 'ACTIVE', field='status')],
        'product có variants, images, reviews, rating_summary': [check('product', 'nonempty'), *[check('product.' + p) for p in ('variants', 'images', 'reviews', 'rating_summary')]],
        'Trả đúng sản phẩm slug': [check('product.slug', 'equals', '{{productSlug}}')],
        'items=[]; subtotal=0; total_quantity=0': [check('items', 'equals', []), check('subtotal', 'equals', 0), check('total_quantity', 'equals', 0)],
        'address chứa các trường đã lưu': [check('address', 'matches_input')],
        'address cập nhật': [check('address', 'matches_input')],
        'address.is_default=1': [check('address.is_default', 'equals', 1)],
        'Địa chỉ bị xóa': [check('message', 'contains', 'Đã xóa địa chỉ')],
        'shipping_fee=30000': [check('shipping_fee', 'equals', 30000)],
        'shipping_fee=0': [check('shipping_fee', 'equals', 0)],
        'Chi tiết order, items': [check('order', 'nonempty'), check('order.items', 'type', 'array'), check('order.id', 'equals', '{{orderId}}')],
        'Chi tiết đơn hàng': [check('order', 'nonempty'), check('order.id', 'equals', '{{orderId}}')],
        'summary, top_products, low_stock_variants, recent_orders': [check(p) for p in ('summary', 'top_products', 'low_stock_variants', 'recent_orders')],
        'category, status ACTIVE': exists('category.id') + [check('category.status', 'equals', 'ACTIVE'), check('category.name', 'equals', spec.get('json', {}).get('name'))],
        'category.status=HIDDEN': [check('category.status', 'equals', 'HIDDEN')],
        'status mặc định ACTIVE theo source': [check('category.status', 'equals', 'ACTIVE')],
        'Cập nhật tên': [check('category.name', 'equals', spec.get('json', {}).get('name'))],
        'Tạo product': exists('product.id') + [check('product', 'matches_input')],
        'Tạo sản phẩm HIDDEN': exists('product.id') + [check('product.status', 'equals', 'HIDDEN')],
        'product.name được cập nhật': [check('product.name', 'equals', spec.get('json', {}).get('name'))],
        'product.status=HIDDEN': [check('product.status', 'equals', 'HIDDEN')],
        'variant được tạo': exists('variant.id') + [check('variant', 'matches_input')],
        'variant có stock_quantity=20': [check('variant.stock_quantity', 'equals', 20)],
        'stock_quantity=0': [check('variant.stock_quantity', 'equals', 0)],
        'variants': [check('variants', 'type', 'array')],
        'Trả orders': [check('orders', 'type', 'array')],
        'Trả danh sách customers': [check('customers', 'type', 'array')],
        'Trả promotions': [check('promotions', 'type', 'array')],
        'promotion được tạo': exists('promotion.id') + [check('promotion', 'matches_input')],
        'Tạo promotion FIXED': exists('promotion.id') + [check('promotion.discount_type', 'equals', 'FIXED')],
        'promotion.status=HIDDEN': [check('promotion.status', 'equals', 'HIDDEN')],
        'promotion.status=ACTIVE': [check('promotion.status', 'equals', 'ACTIVE')],
    }
    if meaning in simple:
        checks.extend(simple[meaning])
    elif meaning in ('status=HIDDEN', 'status=ACTIVE', 'status=CONFIRMED', 'status=CANCELLED', 'status=PROCESSING', 'status=SHIPPING', 'status=DELIVERED'):
        entity = 'order' if '/orders/' in endpoint else 'category'
        checks.append(check(entity + '.status', 'equals', meaning.split('=')[1]))
    else:
        expected['blocked'] = 'Cần assertion nghiệp vụ đầy đủ (không suy PASS từ HTTP): ' + meaning
    return expected

def enhance(spec, expected, endpoint, method):
    meaning = expected['source_expected'].split('; ', 1)[1]
    query = endpoint.split('?', 1)[1] if '?' in endpoint else ''
    from urllib.parse import parse_qs
    params = {k:v[0] for k,v in parse_qs(query).items()}
    checks = None
    if meaning in ('products phù hợp từ khóa tên/mô tả/mã/SKU', 'products phù hợp từ khóa', 'Có sản phẩm chứa SKU tương ứng'):
        checks = [check('products', 'type', 'array'), check('products', 'search', params.get('q', params.get('search', '')))]
        if 'SKU' in meaning and '{{existingSKU}}' in query: checks.append(check('products', 'nonempty'))
    elif meaning == 'Chỉ sản phẩm của danh mục tương ứng':
        checks = [check('products', 'all_equals', '{{categoryId}}', field='category_id')]
    elif meaning == 'Chỉ sản phẩm thuộc slug tương ứng':
        checks = [check('products', 'all_equals', '{{categorySlug}}', field='category_slug')]
    elif meaning in ('Chỉ sản phẩm có biến thể ACTIVE size=M', 'Chỉ sản phẩm có biến thể ACTIVE màu tương ứng'):
        field = 'size' if 'size=M' in meaning else 'color'
        checks = [dict(path='products', op='all', checks=[dict(path='variants', op='any', checks=[check(field, 'equals', params[field])])])]
    elif meaning == 'Lọc giao các điều kiện và sort tăng':
        checks = [check('products', 'all_equals', '{{categoryId}}', field='category_id'), check('products', 'sorted', 'asc', field='effective_price')]
        for field in ('size', 'color'):
            checks.append(dict(path='products', op='all', checks=[dict(path='variants', op='any', checks=[check(field, 'equals', params[field])])]))
    elif meaning in ('Sản phẩm tổng tồn 1..5 có stock_status=LOW_STOCK', 'Sản phẩm tổng tồn 0 có stock_status=OUT_OF_STOCK'):
        low = 'LOW_STOCK' in meaning
        checks = [check('products', 'nonempty'), check('products', 'range', [1,5] if low else [0,0], field='total_stock'), check('products', 'all_equals', 'LOW_STOCK' if low else 'OUT_OF_STOCK', field='stock_status')]
    elif meaning in ('message và items chứa biến thể', 'Cộng số lượng vào dòng cũ (nếu tồn đủ)'):
        spec['before'] = [dict(method='GET', endpoint='/api/cart', auth='customer', expected={'status':200, 'checks':[check('items','type','array')]}, capture={'beforeItems':'items'})]
        checks = [check('message', 'nonempty'), check('', 'cart_totals'), check('items', 'cart_delta', {'before':'{{beforeItems}}','variant_id':'{{variantId}}','delta':spec['json']['quantity']})]
        # Capture theo variant thực tế, không chọn dòng đầu tiên tùy tiện.
    elif meaning == 'Giỏ trả về quantity mới':
        checks = [check('', 'cart_totals'), check('items', 'cart_item', {'id':'{{cartItemId}}','quantity':spec['json']['quantity']})]
    elif meaning in ('valid=true, discount, shipping_fee=0, total', 'discount=floor(subtotal*percent/100), không vượt max_discount', 'discount không vượt subtotal; total không âm'):
        checks = [check('', 'promotion_totals')]
        if 'shipping_fee=0' in meaning: checks.append(check('shipping_fee', 'equals', 0))
        if 'percent/100' in meaning: checks.append(check('promotion.discount_type', 'equals', 'PERCENT'))
        if 'không âm' in meaning: checks.append(check('promotion.discount_type', 'equals', 'FIXED'))
    elif meaning == 'subtotal được tính từ giỏ hàng có hàng':
        spec['before'] = [dict(method='GET', endpoint='/api/cart', auth='customer', expected={'status':200,'checks':[check('items','nonempty'),check('','cart_totals')]},capture={'cartSubtotal':'subtotal'})]
        checks = [check('subtotal','equals','{{cartSubtotal}}'), check('','promotion_totals')]
    elif meaning == 'products gồm variants và images':
        checks = [check('products', 'type', 'array'), dict(path='products',op='all',checks=[check('variants','type','array'),check('images','type','array')])]
    if checks is not None:
        expected['checks'] = checks
        expected.pop('blocked', None)
    return spec, expected


def add_capture(spec, expected, endpoint, method):
    if expected['status'] >= 400: return
    # Chỉ ID từ tài nguyên vừa tạo; không ghi đè ID đang dùng bằng tài nguyên ẩn.
    if method == 'POST' and expected['status'] == 201:
        entities = {'/api/admin/categories': 'category', '/api/admin/products': 'product',
                    '/api/admin/variants': 'variant', '/api/admin/promotions': 'promotion',
                    '/api/addresses': 'address', '/api/orders': 'order'}
        entity = entities.get(endpoint)
        if entity and spec.get('json', {}).get('status', 'ACTIVE') == 'ACTIVE':
            spec['capture'] = {entity + 'Id': entity + '.id'}
    if endpoint == '/api/cart/items' and method == 'POST' and expected['status'] == 201:
        spec['capture'] = {'cartId': 'cart_id', 'cartItemId': {'path':'items','where':{'variant_id':'{{variantId}}'},'field':'id'}}

def main():
    source = openpyxl.load_workbook(SOURCE, read_only=True)
    rows = list(source.active.values)[1:]
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.title = 'Test_Cases'
    sheet.append(['Test Case ID', 'Chức năng', 'Câu hỏi / Test Scenario', 'Method', 'API Endpoint', 'Input', 'Expected Output', 'Original Endpoint', 'Original Input', 'Original Expected Output'])
    blocked, variables = [], set()
    for row in rows:
        test_id, group, scenario, method, endpoint, raw_input, raw_expected = row[:7]
        spec, normalized_endpoint = normalize_input(raw_input, endpoint, method)
        expected = normalize_expected(raw_expected, normalized_endpoint, method, spec)
        spec, expected = enhance(spec, expected, normalized_endpoint, method)
        add_capture(spec, expected, normalized_endpoint, method)
        sheet.append([test_id, group, scenario, method, normalized_endpoint, dumps(spec), dumps(expected), endpoint, raw_input, raw_expected])
        variables.update(re.findall(r'{{(\w+)}}', normalized_endpoint + dumps(spec) + dumps(expected)))
        reasons = '; '.join(filter(None, [spec.get('blocked'), expected.get('blocked')]))
        if reasons: blocked.append((test_id, scenario, reasons))
    style_sheet(sheet)
    book.save(ROOT / 'test_cases.xlsx')
    source.close()
    text = '# Các ca cần bổ sung trước khi tự động hóa\n\n'
    text += f'Tổng {len(rows)} ca được bảo toàn. {len(blocked)} ca có blocker tĩnh; các ca còn lại vẫn có thể BLOCKED nếu thiếu biến, tài khoản hoặc tiền điều kiện. Đây là phân tích tĩnh, không phải kết quả chạy API.\n\n'
    text += '| ID | Tình huống | Lý do |\n|---|---|---|\n'
    for test_id, scenario, reason in blocked:
        text += f'| {test_id} | {scenario} | {reason.replace(chr(124), chr(47))} |\n'
    text += '\nCác placeholder cần được cung cấp trong config hoặc capture từ phản hồi thật:\n\n' + ', '.join(sorted(variables)) + '\n'
    (ROOT / 'AUTOMATION_GAPS.md').write_text(text, encoding='utf-8')
    config = {name: None for name in sorted(variables) if name not in ('customerToken', 'adminToken', 'revokedToken')}
    config.update(customerEmail='customer-test@example.com', customerPassword=None, adminEmail='admin-test@example.com', adminPassword=None)
    (ROOT / 'config.example.json').write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'Normalized {len(rows)} cases; {len(blocked)} static blockers; original untouched.')

if __name__ == '__main__': main()

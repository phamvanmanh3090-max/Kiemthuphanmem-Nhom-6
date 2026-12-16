# -*- coding: utf-8 -*-
"""
Bộ chạy data-driven AnhMen (Kiểm thử hộp đen tự động).
Không kết nối API khi import hoặc khi sử dụng --validate.
Mục đích: Đọc danh sách test case từ Excel, gửi request HTTP thật đến API,
kiểm tra phản hồi theo expectation, xuất báo cáo Excel/JSON.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import json
import os
from pathlib import Path
import re
import sys
import time
from urllib.parse import urlsplit
import uuid

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
import requests

# Thư mục gốc chứa bộ chạy (automation_test/)
ROOT = Path(__file__).resolve().parent

# Các trạng thái có thể có của một test case sau khi chạy
STATUSES = ('PASS', 'FAIL', 'BLOCKED', 'ERROR', 'NOT RUN')

# Màu tô nền cho từng trạng thái trong báo cáo Excel (mã hex)
COLORS = dict(zip(STATUSES, ('C6EFCE', 'FFC7CE', 'FCE4D6', 'FFEB9C', 'D9E1F2')))

# Danh sách tiêu đề cột xuất ra file báo cáo kết quả
HEADERS = [
    'Test Case ID', 'Chức năng', 'Câu hỏi / Test Scenario', 'Method',
    'API Endpoint', 'Input', 'Expected Output', 'Actual Output', 'Status',
    'Error Detail', 'Response Time (ms)'
]

# Biểu thức chính quy khớp placeholder dạng {{tên_biến}}
VARIABLE = re.compile(r'{{([A-Za-z_][A-Za-z0-9_]*)}}')

# Biểu thức chính quy nhận diện khóa nhạy cảm cần che trước khi xuất báo cáo
SENSITIVE = re.compile(r'password|matkhau|token|authorization|secret|cookie', re.I)

# Sentinel dùng để đánh dấu giá trị không tìm thấy khi tra cứu đường dẫn chấm
MISSING = object()

class Blocked(Exception):
    """Ngoại lệ ném khi test case bị chặn (thiếu biến, thiếu fixture, tiền điều kiện không thỏa).
    Khi bị Blocked, case không được coi là đã thực thi và thường không gửi request chính."""
    pass


class CheckFailure(Exception):
    """Ngoại lệ ném khi assertion kiểm tra phản hồi không đạt (sai HTTP status hoặc nội dung).
    Dùng để phân biệt FAIL với BLOCKED và ERROR."""


def dumps(value):
    """Chuyển đối tượng Python thành chuỗi JSON.
    - ensure_ascii=False: giữ nguyên tiếng Việt (không mã hóa \\uXXXX).
    - separators=(',', ':'): chuỗi gọn, không khoảng trắng, dùng ghi vào Excel/JSON báo cáo.
    """
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))

def lookup(value, path):
    """Tra cứu giá trị lồng nhau theo đường dẫn chấm (dot notation).
    - Hỗ trợ chỉ số mảng: 'items.0.id' lấy phần tử đầu của mảng items rồi trường id.
    - Trả về sentinel MISSING nếu không tìm thấy (không ném exception).
    """
    if not path:
        return value
    for key in path.split('.'):
        if isinstance(value, dict):
            value = value.get(key, MISSING)
        elif isinstance(value, list) and key.isdigit() and int(key) < len(value):
            value = value[int(key)]
        else:
            return MISSING
    return value


def substitute(value, context):
    """Thay thế placeholder {{tên_biến}} bằng giá trị thực từ context.
    - Đệ quy qua dict và list.
    - Nếu toàn chuỗi là {{var}}: giữ nguyên kiểu dữ liệu của biến (số, bool...).
    - Nếu {{var}} nằm trong văn bản: ghép thành chuỗi.
    - Nếu biến thiếu hoặc None trong context: ném Blocked.
    """
    if isinstance(value, dict):
        return {k: substitute(v, context) for k, v in value.items()}
    if isinstance(value, list):
        return [substitute(v, context) for v in value]
    if not isinstance(value, str):
        return value

    def resolve(name):
        if name not in context or context[name] is None:
            raise Blocked('Thiếu biến: ' + name)
        return context[name]

    match = VARIABLE.fullmatch(value)
    if match:
        return resolve(match[1])
    return VARIABLE.sub(lambda m: str(resolve(m[1])), value)

def expand_json(text):
    """Sửa chuỗi JSON từ Excel khi placeholder số không có dấu nháy (ví dụ :{{variantId}}).
Thêm dấu nháy xung quanh placeholder để chuỗi trở thành JSON hợp lệ, sau đó json.loads.
"""
    text = re.sub(r'(:\s*|\[\s*|,\s*)({{\w+}})(?=\s*[,}\]])', r'\1"\2"', text)
    return json.loads(text)

class Redactor:
    """Lớp che dữ liệu nhạy cảm (mật khẩu, token, JWT...) trước khi xuất ra terminal, Excel, JSON."""

    def __init__(self):
        self.secrets = set()

    def learn(self, value, key=''):
        """Quét cấu trúc dữ liệu để 'học' các giá trị nhạy cảm dựa trên tên khóa (key).
        - Đệ quy qua dict và list.
        - Nếu key khớp regex SENSITIVE (password, matkhau, token, authorization, secret, cookie)
          và value là chuỗi không rỗng → thêm vào self.secrets.
        """
        if isinstance(value, dict):
            for k, v in value.items():
                self.learn(v, k)
        elif isinstance(value, list):
            for v in value:
                self.learn(v, key)
        elif SENSITIVE.search(key) and isinstance(value, str) and value:
            self.secrets.add(value)

    def clean(self, value):
        """Thay thế mọi giá trị bí mật bằng '***' trong chuỗi hoặc cấu trúc.
        - Nếu là dict: các key nhạy cảm → '***', giá trị đệ quy clean.
        - Nếu là list: clean từng phần tử.
        - Nếu là chuỗi: thử parse JSON, nếu thành công → clean struct rồi dumps lại;
          thay thế từng secret bằng '***'; che Bearer token và chuỗi JWT (eyJ...);
          loại bỏ ký tự điều khiển Excel.
        """
        if isinstance(value, dict):
            return {k: '***' if SENSITIVE.search(k) else self.clean(v) for k, v in value.items()}
        if isinstance(value, list):
            return [self.clean(v) for v in value]
        if not isinstance(value, str):
            return value
        # JSON trong ô Excel có thể escape mật khẩu: che theo key trước khi so chuỗi.
        try:
            structured = expand_json(value)
        except (ValueError, TypeError):
            structured = None
        if isinstance(structured, (dict, list)):
            return dumps(self.clean(structured))
        for secret in sorted(self.secrets, key=len, reverse=True):
            value = value.replace(secret, '***')
        value = re.sub(r'Bearer\s+[^\s,;"}]+', 'Bearer ***', value, flags=re.I)
        value = re.sub(r'eyJ[\w-]+\.[\w-]+\.[\w-]+', '***', value)
        return value

def read_cases(path):
    """Đọc danh sách test case từ file Excel.
    - Chỉ đọc (data_only=False, read_only=True), không tính công thức.
    - Mỗi dòng thành một dictionary, key là tên cột header.
    - Parse cột 'Input' và 'Expected Output' từ chuỗi JSON sang dict.
    - Gọi validate_spec để kiểm tra cú pháp của mỗi case.
    - Sắp xếp: các case endpoint /api/auth/register và /api/auth/login luôn được đưa lên đầu.
    """
    book = openpyxl.load_workbook(path, data_only=False, read_only=True)
    try:
        sheet = book['Test_Cases']
        rows = list(sheet.values)
        headers = list(rows[0])
        cases = [dict(zip(headers, row)) for row in rows[1:] if row[0]]
    finally:
        book.close()
    seen = set()
    for case in cases:
        if case['Test Case ID'] in seen:
            raise ValueError('Trùng Test Case ID')
        seen.add(case['Test Case ID'])
        case['request'] = json.loads(case['Input'])
        case['expected'] = json.loads(case['Expected Output'])
        validate_spec(case['request'], case['expected'])
    # Giữ thứ tự tương đối trong mỗi nhóm, register/login luôn đứng đầu.
    return sorted(cases, key=lambda c: 0 if c['API Endpoint'] in
                  ('/api/auth/register', '/api/auth/login') else 1)


# Tập hợp các phép toán (assertion operator) được hỗ trợ trong expected.checks
OPS = {'exists', 'nonempty', 'equals', 'contains', 'type', 'length', 'all_equals',
       'sorted', 'range', 'max_length', 'matches_input', 'all', 'any', 'search',
       'cart_totals', 'cart_item', 'cart_delta', 'promotion_totals'}

def validate_spec(request, expected):
    """Kiểm tra tính hợp lệ của spec trước khi chạy.
    - auth phải là 'none', 'customer', 'admin' hoặc 'literal'.
    - expected.status phải là số nguyên (mã HTTP).
    - Mỗi check trong expected.checks phải có op nằm trong danh sách OPS.
    - Đệ quy kiểm tra các bước 'before' và 'after'.
    """
    if request.get('auth', 'none') not in ('none', 'customer', 'admin', 'literal'):
        raise ValueError('auth không hợp lệ')
    if not isinstance(expected.get('status'), int):
        raise ValueError('Expected thiếu HTTP status')
    for check in expected.get('checks', []):
        if check.get('op') not in OPS:
            raise ValueError('Assertion không hỗ trợ: ' + str(check))
    for step in request.get('before', []) + request.get('after', []):
        validate_spec(step, step['expected'])


def compare_response(status, body, expected, request_body=None):
    """So sánh phản hồi thực tế với mong đợi (expected).
    Trả về danh sách chuỗi lỗi. Danh sách rỗng nghĩa là PASS.
    Kiểm tra HTTP status và tất cả assertion checks trong expected.checks.
    """
    errors = []
    if status != expected['status']:
        errors.append(f"HTTP: expected {expected['status']}, actual {status}")
    checks = expected.get('checks', [])
    if not checks:
        raise Blocked('Expected chưa có assertion nội dung')
    for check in checks:
        path, op = check.get('path', ''), check['op']
        actual, wanted = lookup(body, path), check.get('value')
        ok = False
        if op == 'exists':
            ok = actual is not MISSING
        elif actual is not MISSING:
            if op == 'nonempty': ok = bool(actual)
            elif op == 'equals': ok = type(actual) is type(wanted) and actual == wanted
            elif op == 'contains': ok = isinstance(actual, (str, list, dict)) and wanted in actual
            elif op == 'type': ok = isinstance(actual, {'object': dict, 'array': list, 'string': str, 'number': (int, float), 'boolean': bool}[wanted])
            elif op == 'length': ok = isinstance(actual, (list, str, dict)) and len(actual) == wanted
            elif op == 'max_length': ok = isinstance(actual, (list, str, dict)) and len(actual) <= wanted
            elif op in ('all', 'any') and isinstance(actual, list):
                outcomes = [not compare_response(200, item, {'status': 200, 'checks': check['checks']}, request_body) for item in actual]
                ok = all(outcomes) if op == 'all' else any(outcomes)
            elif op == 'search' and isinstance(actual, list):
                def texts(item):
                    if isinstance(item, dict):
                        return [str(item.get(k, '')).lower() for k in ('name', 'description', 'code', 'sku')] + [t for v in item.get('variants', []) for t in texts(v)]
                    return []
                ok = all(any(str(wanted).lower() in t for t in texts(item)) for item in actual)
            elif op == 'cart_totals' and isinstance(actual, dict):
                items = actual.get('items', [])
                ok = isinstance(items, list) and actual.get('subtotal') == sum(i['unit_price'] * i['quantity'] for i in items) and actual.get('total_quantity') == sum(i['quantity'] for i in items)
            elif op == 'cart_item' and isinstance(actual, list):
                ok = any(all(item.get(k, MISSING) == v for k, v in wanted.items()) for item in actual)
            elif op == 'cart_delta' and isinstance(actual, list):
                variant = wanted['variant_id']
                old = sum(i['quantity'] for i in wanted['before'] if i['variant_id'] == variant)
                selected = [i for i in actual if i['variant_id'] == variant]
                ok = len(selected) == 1 and selected[0]['quantity'] == old + wanted['delta']
            elif op == 'promotion_totals' and isinstance(actual, dict):
                import math
                promo = actual['promotion']
                subtotal = actual['subtotal']
                discount = math.floor(subtotal * promo['discount_value'] / 100) if promo['discount_type'] == 'PERCENT' else promo['discount_value']
                if promo['discount_type'] == 'PERCENT' and promo.get('max_discount', 0) and promo['max_discount'] > 0:
                    discount = min(discount, promo['max_discount'])
                discount = max(0, min(discount, subtotal))
                fee = 0 if subtotal >= 500000 else 30000
                ok = actual.get('valid') is True and actual['discount'] == discount and actual['shipping_fee'] == fee and actual['total'] == max(0, subtotal-discount) + fee
            elif op == 'matches_input':
                ok = isinstance(actual, dict) and isinstance(request_body, dict) and all(actual.get(k, MISSING) == v for k, v in request_body.items())
            elif op in ('all_equals', 'sorted', 'range') and isinstance(actual, list):
                values = [lookup(item, check['field']) for item in actual]
                if any(v is MISSING for v in values): ok = False
                elif op == 'all_equals': ok = all(v == wanted for v in values)
                elif op == 'sorted': ok = values == sorted(values, reverse=wanted == 'desc')
                else: ok = all(isinstance(v, (int, float)) and wanted[0] <= v <= wanted[1] for v in values)
        if not ok:
            errors.append('Không thỏa ' + dumps(check))
    return errors

class Runner:
    """Điều phối việc chạy một test case: gửi request, quản lý JWT, kiểm tra assertion, ghi trace."""

    def __init__(self, base_url, context, timeout=15):
        """Khởi tạo runner với base URL, context (biến toàn cục) và thời gian chờ request.
        - trust_env=False: không sử dụng proxy/biến môi trường của hệ thống.
        - Xóa cookies sau mỗi request để JWT của case trước không rọ vào case khác.
        """
        self.base_url = base_url.rstrip('/')
        self.context = context
        self.timeout = timeout
        self.redactor = Redactor()
        self.redactor.learn(context)
        self.session = requests.Session()
        self.session.trust_env = False
        self.traces = []
        self.elapsed = 0.0

    def token(self, role):
        """Lấy hoặc tự động đăng nhập để có JWT cho vai trò 'customer' hoặc 'admin'.
        - Nếu đã có token trong context → trả về luôn.
        - Nếu chưa → gửi POST /api/auth/login với email/password từ config.
        - Kiểm tra role trong phản hồi phải khớp (CUSTOMER/ADMIN).
        - Lưu thêm userId, customerId sau khi login thành công.
        - Nếu thiếu email/password hoặc sai role → ném Blocked.
        """
        name = role + 'Token'
        if self.context.get(name):
            return self.context[name]
        email, password = self.context.get(role + 'Email'), self.context.get(role + 'Password')
        if not email or not password:
            raise Blocked('Thiếu cấu hình đăng nhập vai trò ' + role)
        status, body, _ = self.send('POST', '/api/auth/login',
                                    {'auth': 'none', 'json': {'email': email, 'password': password}})
        if status != 200 or not isinstance(body, dict) or lookup(body, 'user.role') != role.upper() or not body.get('token'):
            raise Blocked('Đăng nhập chuẩn bị thất bại hoặc sai vai trò ' + role)
        self.context[name] = body['token']
        if role == 'customer':
            self.context['userId'] = lookup(body, 'user.id')
            self.context['customerId'] = lookup(body, 'customer.id')
        return body['token']

    def send(self, method, endpoint, spec):
        """Gửi một request HTTP thật đến API.
        - Thay thế placeholder trong endpoint, headers, json, params.
        - Chỉ cho phép endpoint bắt đầu bằng '/api/' (chặn URL tuyệt đối, fragment).
        - Thêm header Authorization: Bearer <token> nếu auth là customer/admin/literal.
        - Gửi bằng requests.Session, không tự động theo redirect (allow_redirects=False).
        - Xóa cookies sau mỗi request để JWT không rọ giữa các case.
        - Ghi trace (method, endpoint, input, status, body) vào self.traces.
        - Trả về (status_code, body, payload_gửi_di).
        """
        endpoint = substitute(endpoint, self.context)
        # Chỉ gửi tới Base URL đã chọn, không nhận absolute URL từ bảng tính.
        if not endpoint.startswith('/api/') or urlsplit(endpoint).netloc or '#' in endpoint:
            raise Blocked('Endpoint phải là đường dẫn /api/ trong môi trường kiểm thử')
        auth = spec.get('auth', 'none')
        headers = substitute(spec.get('headers', {}), self.context)
        if auth in ('customer', 'admin'):
            headers['Authorization'] = 'Bearer ' + self.token(auth)
        elif auth == 'literal':
            headers['Authorization'] = 'Bearer ' + str(substitute(spec['token'], self.context))
        payload = substitute(spec.get('json'), self.context)
        params = substitute(spec.get('params', {}), self.context)
        self.redactor.learn(headers)
        self.redactor.learn(payload)
        started = time.perf_counter()
        try:
            response = self.session.request(method, self.base_url + endpoint,
                json=payload, params=params, headers=headers, timeout=self.timeout, allow_redirects=False)
        finally:
            self.elapsed += (time.perf_counter() - started) * 1000
            self.session.cookies.clear()  # JWT của ca trước không rò sang ca thiếu xác thực.
        try:
            body = response.json()
        except ValueError:
            body = response.text
        self.redactor.learn(body)
        self.traces.append({'method': method, 'endpoint': endpoint, 'input': payload,
                            'http_status': response.status_code, 'body': body})
        return response.status_code, body, payload

    def capture(self, body, mapping):
        """Trích xuất biến từ phản hồi và lưu vào context để các case sau dùng.
        - Hỗ trợ 2 kiểu mapping:
            1. Đường dẫn đơn: 'cartId': 'cart.id'
            2. Nâng cao (object path/where/field): lấy phần tử trong mảng thỏa điều kiện where,
               rồi lấy trường field.
        - Nếu không lấy được biến → ném Blocked.
        """
        for name, path in mapping.items():
            if isinstance(path, dict):
                options = substitute(path, self.context)
                items = lookup(body, options['path'])
                matches = [item for item in items if all(item.get(k, MISSING) == v for k,v in options['where'].items())] if isinstance(items,list) else []
                value = lookup(matches[0], options['field']) if len(matches) == 1 else MISSING
            else:
                value = lookup(body, path)
            if value is MISSING or value is None:
                raise Blocked('Không lấy được biến ' + name + ' từ ' + str(path))
            self.context[name] = value
        self.redactor.learn(self.context)

    def step(self, step, prerequisite):
        """Thực hiện một bước trước (before) hoặc bước sau (after).
        - Gửi request, so sánh phản hồi với expected của bước đó.
        - Nếu là bước before và thất bại → Blocked (case không thể tiếp tục).
        - Nếu là bước after và thất bại → FAIL.
        - Sau khi assertion thành công → capture biến nếu có.
        """
        status, body, payload = self.send(step['method'], step['endpoint'], step)
        errors = compare_response(status, body, substitute(step['expected'], self.context), payload)
        if errors:
            if prerequisite: raise Blocked('Tiền điều kiện không thỏa: ' + '; '.join(errors))
            raise CheckFailure('Hậu điều kiện không thỏa: ' + '; '.join(errors))
        self.capture(body, step.get('capture', {}))

    def execute(self, case):
        """Chạy toàn bộ một test case.
        Luồng xử lý:
        1. Khởi tạo kết quả mặc định NOT RUN.
        2. Nếu case có trường 'blocked' → ngay lập tức BLOCKED, không gửi request.
        3. Chạy các bước 'before' (mỗi bước thất bại → BLOCKED).
        4. Gửi request chính (Method + API Endpoint).
        5. So sánh phản hồi với expected (compare_response). Sai → FAIL.
        6. Capture biến từ phản hồi chính.
        7. Xử lý đặc biệt:
           - Nếu là /api/auth/login thành công → lưu token vào context.
           - Nếu là đổi mật khẩu thành công → cập nhật customerPassword.
           - Nếu là logout thành công → xóa customerToken, lưu revokedToken.
        8. Chạy các bước 'after' (thất bại → FAIL).
        9. Mọi exception (Blocked, CheckFailure, RequestException, lỗi chạy…) được bắt
           và gán trạng thái tương ứng.
        10. Luôn ghi Actual Output (danh sách trace) và Response Time.
        """
        self.traces, self.elapsed = [], 0.0
        result = {key: case.get(key, '') for key in HEADERS}
        result.update({'Status': 'NOT RUN', 'Actual Output': None, 'Error Detail': '', 'Response Time (ms)': 0})
        spec, expected = case['request'], case['expected']
        try:
            if spec.get('blocked') or expected.get('blocked'):
                raise Blocked('; '.join(filter(None, [spec.get('blocked'), expected.get('blocked')])))
            for step in spec.get('before', []): self.step(step, True)
            status, body, payload = self.send(case['Method'], case['API Endpoint'], spec)
            errors = compare_response(status, body, substitute(expected, self.context), payload)
            if errors:
                raise CheckFailure('; '.join(errors))
            self.capture(body, spec.get('capture', {}))
            # Chỉ lưu token khi xác thực thực tế đúng vai trò và assertion thành công.
            if case['API Endpoint'] == '/api/auth/login' and isinstance(body, dict):
                role = str(lookup(body, 'user.role')).lower()
                if role in ('customer', 'admin') and body.get('token'):
                    self.context[role + 'Token'] = body['token']
                    if role == 'customer':
                        self.context['userId'] = lookup(body, 'user.id')
                        self.context['customerId'] = lookup(body, 'customer.id')
            if case['API Endpoint'] == '/api/customers/change-password' and status == 200:
                self.context['customerPassword'] = payload['new_password']
            if case['API Endpoint'] == '/api/auth/logout' and status == 200:
                self.context['revokedToken'] = self.context.pop('customerToken', None)
            for step in spec.get('after', []): self.step(step, False)
            result['Status'] = 'PASS'
        except Blocked as exc:
            result['Status'], result['Error Detail'] = 'BLOCKED', str(exc)
        except CheckFailure as exc:
            result['Status'], result['Error Detail'] = 'FAIL', str(exc)
        except requests.RequestException as exc:
            result['Status'], result['Error Detail'] = 'ERROR', type(exc).__name__ + ': ' + str(exc)
        except (ValueError, KeyError, TypeError, AttributeError) as exc:
            result['Status'], result['Error Detail'] = 'ERROR', type(exc).__name__ + ': ' + str(exc)
        finally:
            result['Actual Output'] = self.traces or None
            result['Response Time (ms)'] = round(self.elapsed, 2)
        return result

def style_sheet(sheet):
    """Định dạng giao diện cho sheet Excel xuất ra (đóng panes, auto-filter, màu header, độ rộng cột, wrap text)."""
    sheet.freeze_panes = 'A2'
    sheet.auto_filter.ref = sheet.dimensions
    for cell in sheet[1]:
        cell.font = Font(bold=True, color='FFFFFF')
        cell.fill = PatternFill('solid', fgColor='244062')
    for row in sheet.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(vertical='top', wrap_text=True)
    for col in sheet.columns:
        sheet.column_dimensions[col[0].column_letter].width = 24
    for col in ('C', 'F', 'G', 'H', 'J'):
        sheet.column_dimensions[col].width = 55

def export_report(results, output, elapsed, redactor):
    """Xuất báo cáo ra file Excel và JSON.
    - Sheet 'Test_Results': chi tiết từng case, che bí mật bằng redactor.clean.
    - Sheet 'Summary': thống kê Total, Executed, từng trạng thái, Pass Rate, thời gian, nhóm theo chức năng.
    - File JSON bên cạnh: bản đầy đủ đã che bí mật, dùng khi ô Excel bị cắt.
    - Mọi giá trị nhạy cảm (password, token...) được thay bằng '***' trước khi ghi.
    - Ô text bị ép kiểu 's' để chặn công thức Excel từ response.
    """
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.title = 'Test_Results'
    sheet.append(HEADERS)
    for result in results:
        values = []
        for key in HEADERS:
            value = redactor.clean(result.get(key))
            if isinstance(value, (dict, list)): value = dumps(value)
            if isinstance(value, str):
                # Excel giới hạn 32767 ký tự: phản hồi đầy đủ nằm ở JSON bên cạnh.
                if len(value) > 32000: value = value[:32000] + '\n[TRUNCATED: xem test_results.json]'
                value = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', '', value)
            values.append(value)
        sheet.append(values)
        for cell in sheet[sheet.max_row]:
            if isinstance(cell.value, str): cell.data_type = 's'  # Chặn công thức từ response.
        sheet.cell(sheet.max_row, 9).fill = PatternFill('solid', fgColor=COLORS[result['Status']])
    style_sheet(sheet)
    summary = book.create_sheet('Summary')
    counts = Counter(r['Status'] for r in results)
    executed = sum(counts[s] for s in ('PASS', 'FAIL', 'ERROR'))
    summary.append(['Metric', 'Value'])
    for pair in [('Total', len(results)), ('Executed (PASS+FAIL+ERROR)', executed),
                 *[(s, counts[s]) for s in STATUSES],
                 ('Pass Rate (PASS / Executed)', counts['PASS'] / executed if executed else 0),
                 ('Execution Time (s)', round(elapsed, 3))]: summary.append(pair)
    summary.cell(9, 2).number_format = '0.00%'
    summary.append([])
    summary.append(['Chức năng', 'Total', *STATUSES])
    groups = defaultdict(Counter)
    for result in results: groups[result['Chức năng']][result['Status']] += 1
    for group, counter in groups.items(): summary.append([group, sum(counter.values()), *[counter[s] for s in STATUSES]])
    style_sheet(summary)
    output.parent.mkdir(parents=True, exist_ok=True)
    book.save(output)
    output.with_suffix('.json').write_text(dumps(redactor.clean(results)), encoding='utf-8')
    return counts, executed

def main():
    """Điểm vào chương trình.
    Tham số dòng lệnh: --cases, --output, --config, --base-url, --timeout, --validate.
    Nếu --validate: chỉ đọc Excel, kiểm tra schema, in số ca bị block, không gọi HTTP, trả về code 0.
    Nếu chạy thực tế: xây dựng context từ file config + biến môi trường ANHMEN_*,
    tạo Runner, chạy lần lượt 401 case, xuất báo cáo Excel/JSON.
    Mã thoát: 0 nếu toàn bộ PASS; 1 nếu có FAIL/ERROR/BLOCKED/NOT RUN.
    """
    if hasattr(sys.stdout, 'reconfigure'): sys.stdout.reconfigure(encoding='utf-8')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cases', type=Path, default=ROOT / 'test_cases.xlsx')
    parser.add_argument('--output', type=Path, default=ROOT / 'results/test_results.xlsx')
    parser.add_argument('--config', type=Path)
    parser.add_argument('--base-url', default=os.getenv('ANHMEN_BASE_URL', 'http://localhost:3000'))
    parser.add_argument('--timeout', type=float, default=15)
    parser.add_argument('--validate', action='store_true', help='Chỉ kiểm tra Excel; không gọi API, không sinh kết quả')
    args = parser.parse_args()
    if args.timeout <= 0: parser.error('--timeout phải > 0')
    if args.output.resolve() in (args.cases.resolve(), (ROOT.parent / 'AnhMen_BlackBox_TestCases_DangKy_DangNhap_Dau.xlsx').resolve()): parser.error('Không được ghi đè đầu vào')
    context = {'runId': uuid.uuid4().hex[:12]}
    if args.config: context.update(json.loads(args.config.read_text(encoding='utf-8-sig')))
    for role in ('customer', 'admin'):
        for suffix in ('Email', 'Password'):
            name = role + suffix
            if os.getenv('ANHMEN_' + role.upper() + '_' + suffix.upper()):
                context[name] = os.environ['ANHMEN_' + role.upper() + '_' + suffix.upper()]
    if context.get('customerEmail') and not context.get('existingEmail'): context['existingEmail'] = context['customerEmail']
    cases = read_cases(args.cases)
    print('========== ANHMEN AUTOMATION TESTING ==========')
    print(f'Loading {args.cases.name}...\nTotal test cases: {len(cases)}')
    if args.validate:
        blocked = [c for c in cases if c['request'].get('blocked') or c['expected'].get('blocked')]
        print(f'Excel hợp lệ; {len(blocked)} ca cần bổ sung fixture/oracle. Không gọi API.')
        return 0
    parts = urlsplit(args.base_url)
    if parts.scheme not in ('http', 'https') or not parts.netloc or parts.username or parts.query or parts.fragment:
        parser.error('Base URL không hợp lệ')
    runner = Runner(args.base_url, context, args.timeout)
    # Học cả mật khẩu trong test chưa chạy để che trường hợp server phản chiếu dữ liệu.
    for case in cases:
        runner.redactor.learn(case['request'])
        runner.redactor.learn(case['request'].get('json', {}))
    results = []
    started = time.perf_counter()
    try:
        for index, case in enumerate(cases, 1):
            result = runner.execute(case)
            results.append(result)
            print(runner.redactor.clean(f"[{index:03}/{len(cases)}] {case['Test Case ID']} - {case['Câu hỏi / Test Scenario']} - {result['Status']}"))
    except KeyboardInterrupt:
        print('Đã dừng; các ca còn lại là NOT RUN.')
    finally:
        for case in cases[len(results):]:
            results.append({**{k: case.get(k, '') for k in HEADERS}, 'Status': 'NOT RUN', 'Actual Output': None})
        elapsed = time.perf_counter() - started
        counts, executed = export_report(results, args.output, elapsed, runner.redactor)
        runner.session.close()
    print('========== TEST SUMMARY ==========')
    print(f'Total: {len(results)}\nExecuted: {executed}')
    for status in STATUSES: print(f'{status}: {counts[status]}')
    print(f"Pass Rate: {counts['PASS'] / executed * 100 if executed else 0:.2f}%\nExecution Time: {elapsed:.2f}s\nReport: {args.output}")
    return 1 if any(counts[s] for s in ('FAIL', 'ERROR', 'BLOCKED', 'NOT RUN')) else 0

if __name__ == '__main__':
    raise SystemExit(main())

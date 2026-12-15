"""Bộ chạy data-driven AnhMen. Không kết nối API khi import/--validate."""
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

ROOT = Path(__file__).resolve().parent
STATUSES = ('PASS', 'FAIL', 'BLOCKED', 'ERROR', 'NOT RUN')
COLORS = dict(zip(STATUSES, ('C6EFCE', 'FFC7CE', 'FCE4D6', 'FFEB9C', 'D9E1F2')))
HEADERS = ['Test Case ID', 'Chức năng', 'Câu hỏi / Test Scenario', 'Method',
           'API Endpoint', 'Input', 'Expected Output', 'Actual Output', 'Status',
           'Error Detail', 'Response Time (ms)']
VARIABLE = re.compile(r'{{([A-Za-z_][A-Za-z0-9_]*)}}')
SENSITIVE = re.compile(r'password|matkhau|token|authorization|secret|cookie', re.I)
MISSING = object()

class Blocked(Exception):
    pass

class CheckFailure(Exception):
    pass

def dumps(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))

def lookup(value, path):
    """Đường dẫn chấm, hỗ trợ chỉ số mảng; không dùng eval."""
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
    # Placeholder số không có dấu nháy trong Excel gốc được chuyển thành chuỗi mẫu.
    text = re.sub(r'(:\s*|\[\s*|,\s*)({{\w+}})(?=\s*[,}\]])', r'\1"\2"', text)
    return json.loads(text)

class Redactor:
    def __init__(self):
        self.secrets = set()

    def learn(self, value, key=''):
        if isinstance(value, dict):
            for k, v in value.items():
                self.learn(v, k)
        elif isinstance(value, list):
            for v in value:
                self.learn(v, key)
        elif SENSITIVE.search(key) and isinstance(value, str) and value:
            self.secrets.add(value)

    def clean(self, value):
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

OPS = {'exists', 'nonempty', 'equals', 'contains', 'type', 'length', 'all_equals',
       'sorted', 'range', 'max_length', 'matches_input', 'all', 'any', 'search',
       'cart_totals', 'cart_item', 'cart_delta', 'promotion_totals'}

def validate_spec(request, expected):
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
    """Mọi điều kiện được kiểm tra; thiếu oracle không thể PASS."""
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
    def __init__(self, base_url, context, timeout=15):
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
        status, body, payload = self.send(step['method'], step['endpoint'], step)
        errors = compare_response(status, body, substitute(step['expected'], self.context), payload)
        if errors:
            if prerequisite: raise Blocked('Tiền điều kiện không thỏa: ' + '; '.join(errors))
            raise CheckFailure('Hậu điều kiện không thỏa: ' + '; '.join(errors))
        self.capture(body, step.get('capture', {}))

    def execute(self, case):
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
    """Chỉ xuất quan sát thực tế, che bí mật trước khi ghi mọi ô."""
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

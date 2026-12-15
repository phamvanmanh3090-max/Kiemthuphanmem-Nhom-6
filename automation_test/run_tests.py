"""Data-driven black-box API test runner for the AnhMen Store project."""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
import time
import unicodedata
import uuid
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import requests
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.table import Table, TableStyleInfo


ROOT = Path(__file__).resolve().parent
INPUT_PATH = ROOT / "test_cases.xlsx"
RESULT_PATH = ROOT / "results" / "test_results.xlsx"
CSV_REFERENCE_PATH = ROOT.parent / "black-box-test" / "kiem_thu_hop_den_anh_men_store.csv"
DEFAULT_SOURCE_XLSX = Path.home() / "Downloads" / "AnhMen_BlackBox_TestCases_DangKy_DangNhap_Dau.xlsx"
BASE_URL = os.getenv("ANHMEN_BASE_URL", "http://localhost:3000").rstrip("/")
TIMEOUT_SECONDS = float(os.getenv("ANHMEN_REQUEST_TIMEOUT", "15"))
EXPECTED_STATUS_RE = re.compile(r"\bHTTP\s*[:=]?\s*(\d{3})\b", re.IGNORECASE)
PLACEHOLDER_RE = re.compile(r"\{\{([^{}]+)\}\}")
EMAIL_RE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.IGNORECASE)
JWT_RE = re.compile(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b")
BEARER_RE = re.compile(r"\bBearer\s+\S+", re.IGNORECASE)

INPUT_HEADERS = {
    "id": "Test Case ID",
    "feature": "Chức năng",
    "scenario": "Câu hỏi / Test scenario",
    "method": "Method",
    "endpoint": "API Endpoint",
    "input": "Input (dữ liệu kiểm thử)",
    "expected": "Expected Output",
}

RESULT_HEADERS = [
    "Test Case ID",
    "Chức năng",
    "Câu hỏi / Test Scenario",
    "Method",
    "API Endpoint",
    "Input",
    "Expected Output",
    "Actual Output",
    "Status",
    "Error Detail",
    "Response Time (ms)",
]
NORMALIZED_INPUT_HEADER = "Input JSON (automation)"

STATUS_COLORS = {
    "PASS": "C6EFCE",
    "FAIL": "FFC7CE",
    "BLOCKED": "FCE4D6",
    "ERROR": "FFEB9C",
    "NOT RUN": "D9E1F2",
}

SENSITIVE_KEYS = {
    "authorization",
    "name",
    "email",
    "emailuser",
    "fullname",
    "hoten",
    "hotennguoinhan",
    "matkhau",
    "password",
    "phone",
    "sodienthoai",
    "sdt",
    "diachi",
    "diachichitiet",
    "address",
    "shippingaddress",
    "token",
    "accesstoken",
    "refreshtoken",
    "otp",
    "secret",
}


@dataclass(frozen=True)
class RouteSpec:
    method: str
    pattern: re.Pattern[str]
    role: str | None = None
    mutating: bool = False


def _route(method: str, pattern: str, role: str | None = None, mutating: bool = False) -> RouteSpec:
    return RouteSpec(method, re.compile(pattern, re.IGNORECASE), role, mutating)


# Route manifest derived from backend/server.js and backend/server/routes/.
PROJECT_ROUTES = [
    _route("POST", r"^/api/auth/register$", mutating=True),
    _route("POST", r"^/api/auth/login$"),
    _route("POST", r"^/api/auth/forgot-password$", mutating=True),
    _route("POST", r"^/api/auth/reset-password$", mutating=True),
    _route("GET", r"^/api/products/master-data$"),
    _route("GET", r"^/api/products/categories$"),
    _route("GET", r"^/api/products/?$"),
    _route("GET", r"^/api/products/(?P<productId>\d+)$"),
    _route("POST", r"^/api/products/variants$"),
    _route("GET", r"^/api/cart/?$", "customer"),
    _route("POST", r"^/api/cart/add$", "customer", True),
    _route("POST", r"^/api/cart/merge$", "customer", True),
    _route("PUT", r"^/api/cart/update$", "customer", True),
    _route("DELETE", r"^/api/cart/(?P<cartItemId>\d+)$", "customer", True),
    _route("POST", r"^/api/orders/check-coupon$"),
    _route("POST", r"^/api/orders/?$", "customer", True),
    _route("GET", r"^/api/user/profile$", "customer"),
    _route("POST", r"^/api/user/address$", "customer", True),
    _route("PUT", r"^/api/user/address/default/(?P<addressId>\d+)$", "customer", True),
    _route("DELETE", r"^/api/user/address/(?P<addressId>\d+)$", "customer", True),
    _route("GET", r"^/api/user/orders$", "customer"),
    _route("PUT", r"^/api/user/profile$", "customer", True),
    _route("PUT", r"^/api/user/orders/(?P<orderId>\d+)/cancel$", "customer", True),
    _route("PUT", r"^/api/user/change-password$", "customer", True),
    _route("GET", r"^/api/reviews/(?P<productId>\d+)$"),
    _route("POST", r"^/api/reviews/?$", "customer", True),
    _route("GET", r"^/api/admin/products/?$", "admin"),
    _route("GET", r"^/api/admin/products/(?P<productId>\d+)$", "admin"),
    _route("POST", r"^/api/admin/products/?$", "admin", True),
    _route("PUT", r"^/api/admin/products/(?P<productId>\d+)$", "admin", True),
    _route("DELETE", r"^/api/admin/products/(?P<productId>\d+)$", "admin", True),
    _route("DELETE", r"^/api/admin/products/(?P<productId>\d+)/hard$", "admin", True),
    _route("GET", r"^/api/admin/orders/?$", "admin"),
    _route("PUT", r"^/api/admin/orders/(?P<orderId>\d+)$", "admin", True),
    _route("GET", r"^/api/admin/coupons/?$", "admin"),
    _route("POST", r"^/api/admin/coupons/?$", "admin", True),
    _route("PUT", r"^/api/admin/coupons/(?P<couponId>\d+)$", "admin", True),
    _route("DELETE", r"^/api/admin/coupons/(?P<couponId>\d+)$", "admin", True),
    _route("POST", r"^/api/upload/image$", "admin", True),
    _route("POST", r"^/api/upload/images$", "admin", True),
    _route("GET", r"^/api/admin/reports/revenue$", "admin"),
    _route("GET", r"^/api/admin/reports/order-details$", "admin"),
]

def normalize_text(value: Any) -> str:
    return unicodedata.normalize("NFKC", str(value or "")).strip()


def redact(value: Any, key: str = "") -> Any:
    """Redact secret and personal fields before writing results or Terminal output."""
    if key.casefold().replace("_", "") in SENSITIVE_KEYS:
        return "[REDACTED]"
    if isinstance(value, dict):
        return {str(k): redact(v, str(k)) for k, v in value.items()}
    if isinstance(value, list):
        return [redact(item) for item in value]
    if isinstance(value, str):
        for name, secret in os.environ.items():
            if name.startswith("ANHMEN_") and any(part in name for part in ("PASSWORD", "TOKEN", "SECRET")) and secret:
                value = value.replace(secret, "[REDACTED]")
        value = BEARER_RE.sub("Bearer [TOKEN REDACTED]", value)
        return JWT_RE.sub("[JWT REDACTED]", EMAIL_RE.sub("[EMAIL REDACTED]", value))
    return value


def safe_json(value: Any) -> str:
    return json.dumps(redact(value), ensure_ascii=False, indent=2, default=str)


def load_test_cases(path: Path) -> list[dict[str, Any]]:
    workbook = load_workbook(path, read_only=True, data_only=True)
    if "Test_Cases" not in workbook.sheetnames:
        raise ValueError("Input workbook must contain a 'Test_Cases' sheet.")
    sheet = workbook["Test_Cases"]
    rows = sheet.iter_rows(values_only=True)
    headers = next(rows, None)
    if not headers:
        raise ValueError("Test_Cases sheet is empty.")
    header_indexes = {normalize_text(header): index for index, header in enumerate(headers) if header is not None}
    missing = [label for label in INPUT_HEADERS.values() if label not in header_indexes]
    if missing:
        raise ValueError("Missing required Excel columns: " + ", ".join(missing))

    cases: list[dict[str, Any]] = []
    for row_number, row in enumerate(rows, start=2):
        values = {key: row[header_indexes[label]] for key, label in INPUT_HEADERS.items()}
        if not values["id"] and not values["scenario"]:
            continue
        normalized_index = header_indexes.get(NORMALIZED_INPUT_HEADER)
        if normalized_index is not None:
            values["input"] = row[normalized_index]
        values["row_number"] = row_number
        cases.append(values)
    workbook.close()
    return cases


def parse_input(raw_input: Any) -> Any:
    if raw_input in (None, ""):
        return {}
    if isinstance(raw_input, (dict, list, int, float, bool)):
        return raw_input
    try:
        return json.loads(str(raw_input))
    except (TypeError, json.JSONDecodeError) as error:
        raise ValueError(f"Input is not valid JSON: {error.msg}") from error


def expected_status(expected: Any) -> int | None:
    match = EXPECTED_STATUS_RE.search(normalize_text(expected))
    return int(match.group(1)) if match else None


def _status_template_path(endpoint: str) -> str:
    return PLACEHOLDER_RE.sub("1", endpoint)


def match_route(method: str, endpoint: str) -> tuple[RouteSpec | None, re.Match[str] | None]:
    path = endpoint.split("?", 1)[0].rstrip("/") or "/"
    for spec in PROJECT_ROUTES:
        if spec.method.casefold() != method.casefold():
            continue
        match = spec.pattern.fullmatch(path)
        if match:
            return spec, match
    return None, None


def expand_aliases(method: str, endpoint: str, payload: Any) -> Any:
    """Translate only the workbook's common auth field names to this project's API schema."""
    if not isinstance(payload, dict) or endpoint.split("?", 1)[0] not in {
        "/api/auth/register",
        "/api/auth/login",
    }:
        return payload
    aliases = {
        "full_name": "HoTen",
        "email": "Email",
        "phone": "SoDienThoai",
        "password": "MatKhau",
        "confirm_password": "ConfirmMatKhau",
    }
    translated = {aliases.get(key, key): value for key, value in payload.items()}
    return translated


def environment_name(name: str) -> str:
    snake_name = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", name)
    return "ANHMEN_" + re.sub(r"[^A-Za-z0-9]+", "_", snake_name).strip("_").upper()


def _lookup_context(name: str, context: dict[str, Any]) -> Any:
    if name in context and context[name] not in (None, ""):
        return context[name]
    return os.getenv(environment_name(name))


def substitute(value: Any, context: dict[str, Any]) -> Any:
    if isinstance(value, dict):
        return {key: substitute(item, context) for key, item in value.items()}
    if isinstance(value, list):
        return [substitute(item, context) for item in value]
    if not isinstance(value, str):
        return value

    def replace(match: re.Match[str]) -> str:
        name = match.group(1).strip()
        if name.casefold() in {"$guid", "guid"}:
            context.setdefault("$guid", str(uuid.uuid4()))
            return str(context["$guid"])
        replacement = _lookup_context(name, context)
        return match.group(0) if replacement is None else str(replacement)

    return PLACEHOLDER_RE.sub(replace, value)


def unresolved_placeholders(value: Any) -> list[str]:
    if isinstance(value, dict):
        found = [name for key, item in value.items() for name in unresolved_placeholders(key)]
        return found + [name for item in value.values() for name in unresolved_placeholders(item)]
    if isinstance(value, list):
        return [name for item in value for name in unresolved_placeholders(item)]
    if isinstance(value, str):
        return [match.group(1) for match in PLACEHOLDER_RE.finditer(value) if match.group(1).casefold() not in {"$guid", "guid"}]
    return []


def _iter_dicts(value: Any):
    if isinstance(value, dict):
        yield value
        for item in value.values():
            yield from _iter_dicts(item)
    elif isinstance(value, list):
        for item in value:
            yield from _iter_dicts(item)


def update_dynamic_context(body: Any, context: dict[str, Any]) -> None:
    """Lưu các ID trong phản hồi để những ca phụ thuộc có thể dùng lại."""
    aliases = {
        "masp": "productId",
        "productid": "productId",
        "mabienthe": "variantId",
        "variantid": "variantId",
        "madonhang": "orderId",
        "orderid": "orderId",
        "machitietgh": "cartItemId",
        "cartitemid": "cartItemId",
        "manguoidung": "userId",
        "userid": "userId",
        "madiachi": "addressId",
        "addressid": "addressId",
        "madanhmuc": "categoryId",
        "categoryid": "categoryId",
    }
    for item in _iter_dicts(body):
        for key, value in item.items():
            normalized = re.sub(r"[^a-z0-9]", "", str(key).casefold())
            target = aliases.get(normalized)
            if target and value not in (None, "") and target not in context:
                context[target] = value
    if isinstance(body, list) and body:
        update_dynamic_context(body[0], context)


def nested_value(payload: Any, field: str) -> tuple[bool, Any]:
    current = payload
    for part in field.split("."):
        if not isinstance(current, dict):
            return False, None
        key = next((item for item in current if str(item).casefold() == part.casefold()), None)
        if key is None:
            return False, None
        current = current[key]
    return True, current


def response_text(body: Any) -> str:
    try:
        return json.dumps(body, ensure_ascii=False, default=str).casefold()
    except (TypeError, ValueError):
        return str(body).casefold()


def compare_expected(expected: Any, status_code: int, body: Any) -> list[str]:
    mismatches: list[str] = []
    expected_text = normalize_text(expected)
    code = expected_status(expected_text)
    if code is None:
        return ["Expected Output has no parseable HTTP status code."]
    if code != status_code:
        mismatches.append(f"Expected HTTP {code}, received HTTP {status_code}.")

    remainder = EXPECTED_STATUS_RE.sub("", expected_text, count=1).strip(" ;,")
    if not remainder:
        return mismatches

    actual_text = response_text(body)
    checks: list[str] = []
    for segment in remainder.split(";"):
        segment = segment.strip()
        if not segment:
            continue
        parts = [part.strip() for part in segment.split(",") if part.strip()]
        if parts and all(re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.]*(?:\s*=\s*[^,;]+)?", part) for part in parts):
            checks.extend(parts)
        else:
            if segment.casefold() not in actual_text:
                mismatches.append("Expected response text was not found: " + segment)

    for check in checks:
        if "=" in check:
            field, expected_value = (part.strip() for part in check.split("=", 1))
            found, actual_value = nested_value(body, field)
            if not found or str(actual_value).casefold() != expected_value.casefold():
                mismatches.append(f"Expected {field}={expected_value}.")
        else:
            found, _ = nested_value(body, check)
            if not found:
                mismatches.append(f"Expected response field '{check}' was not present.")
    return mismatches


def mutation_confirmation(base_url: str) -> tuple[bool, str]:
    if os.getenv("ANHMEN_TEST_MODE") != "1":
        return False, "Set ANHMEN_TEST_MODE=1 only after confirming this is a dedicated test database."
    if os.getenv("ANHMEN_ALLOW_MUTATIONS") != "1":
        return False, "Write request blocked; set ANHMEN_ALLOW_MUTATIONS=1 to opt in."
    if os.getenv("ANHMEN_CONFIRM_TEST_DATABASE") != "YES":
        return False, "Write request blocked; set ANHMEN_CONFIRM_TEST_DATABASE=YES to confirm the database is disposable."
    hostname = (urlparse(base_url).hostname or "").casefold()
    if hostname not in {"localhost", "127.0.0.1", "::1"}:
        return False, "Write requests are limited to a loopback API host."
    return True, ""


def get_role_token(role: str, session: requests.Session, context: dict[str, Any], token_cache: dict[str, str]) -> str:
    """Lấy JWT theo vai trò từ cấu hình hoặc đăng nhập một lần rồi lưu cache."""
    if role in token_cache:
        return token_cache[role]
    token_var = "ANHMEN_ADMIN_TOKEN" if role == "admin" else "ANHMEN_CUSTOMER_TOKEN"
    if os.getenv(token_var):
        token_cache[role] = os.environ[token_var]
        return token_cache[role]

    prefix = "ANHMEN_ADMIN" if role == "admin" else "ANHMEN_CUSTOMER"
    email = os.getenv(prefix + "_EMAIL")
    password = os.getenv(prefix + "_PASSWORD")
    if not email or not password:
        raise RuntimeError(f"Missing {prefix}_EMAIL or {prefix}_PASSWORD.")

    response = session.post(
        BASE_URL + "/api/auth/login",
        json={"Email": email, "MatKhau": password},
        timeout=TIMEOUT_SECONDS,
    )
    try:
        body = response.json()
    except ValueError as error:
        raise RuntimeError(f"Login for role '{role}' returned non-JSON HTTP {response.status_code}.") from error
    token = body.get("token") if isinstance(body, dict) else None
    if response.status_code != 200 or not token:
        message = body.get("message", "Login did not return a JWT.") if isinstance(body, dict) else "Login did not return a JWT."
        raise RuntimeError(f"Login for role '{role}' failed with HTTP {response.status_code}: {message}")
    token_cache[role] = str(token)
    context["adminEmail" if role == "admin" else "customerEmail"] = email
    return token_cache[role]


def case_result(case: dict[str, Any], status: str, actual: str = "", error: str = "", elapsed: float | None = None) -> dict[str, Any]:
    input_value = case.get("input")
    try:
        input_value = parse_input(input_value)
    except ValueError:
        pass
    if isinstance(input_value, dict) and "_manual_input" in input_value:
        input_value = input_value["_manual_input"]
    display_input = safe_json(input_value) if isinstance(input_value, (dict, list)) else redact(input_value)
    return {
        "Test Case ID": normalize_text(case.get("id")),
        "Chức năng": normalize_text(case.get("feature")),
        "Câu hỏi / Test Scenario": redact(normalize_text(case.get("scenario"))),
        "Method": normalize_text(case.get("method")).upper(),
        "API Endpoint": redact(normalize_text(case.get("endpoint"))),
        "Input": display_input,
        "Expected Output": redact(normalize_text(case.get("expected"))),
        "Actual Output": actual,
        "Status": status,
        "Error Detail": redact(error) if error else "",
        "Response Time (ms)": round(elapsed, 2) if elapsed is not None else "",
    }


def execute_case(
    case: dict[str, Any],
    session: requests.Session,
    context: dict[str, Any],
    tokens: dict[str, str],
) -> dict[str, Any]:
    """Thực thi một ca sau khi kiểm tra route, dữ liệu và điều kiện an toàn."""
    method = normalize_text(case.get("method")).upper()
    endpoint = normalize_text(case.get("endpoint"))
    expected = case.get("expected")

    if method not in {"GET", "POST", "PUT", "PATCH", "DELETE"}:
        return case_result(case, "BLOCKED", error=f"Unsupported HTTP method: {method or '(empty)'}.")
    if not endpoint.startswith("/"):
        return case_result(case, "BLOCKED", error="API Endpoint must be a project-relative path beginning with '/'.")
    if expected_status(expected) is None:
        return case_result(case, "BLOCKED", error="Expected Output has no parseable HTTP status code.")
    try:
        payload = parse_input(case.get("input"))
    except ValueError as error:
        return case_result(case, "BLOCKED", error=str(error))
    if isinstance(payload, dict) and "_manual_input" in payload:
        return case_result(case, "BLOCKED", error="Source Input is descriptive free text; convert it to structured JSON before execution.")

    endpoint = substitute(endpoint, context)
    payload = substitute(payload, context)
    unresolved = unresolved_placeholders(endpoint) + unresolved_placeholders(payload)
    if unresolved:
        return case_result(case, "BLOCKED", error="Unresolved dynamic input: " + ", ".join(sorted(set(unresolved))))

    spec, _ = match_route(method, endpoint)
    if not spec:
        mapped_endpoint = _status_template_path(endpoint)
        mapped_spec, _ = match_route(method, mapped_endpoint)
        note = "Endpoint/method is not implemented by this project's Express routes."
        if mapped_spec:
            note = "Dynamic endpoint ID could not be resolved from prior response data or ANHMEN_* configuration."
        return case_result(case, "BLOCKED", error=note)

    payload = expand_aliases(method, endpoint, payload)
    if spec.mutating and not case.get("_allow_auth_probe"):
        allowed, reason = mutation_confirmation(BASE_URL)
        if not allowed:
            return case_result(case, "BLOCKED", error=reason)

    headers = {"Accept": "application/json"}
    explicit_headers_provided = False
    explicit_headers = {}
    if isinstance(payload, dict):
        explicit_headers_provided = "headers" in payload or "_headers" in payload
        explicit_headers = payload.pop("headers", payload.pop("_headers", {}))
    if isinstance(explicit_headers, dict):
        headers.update({str(key): str(value) for key, value in explicit_headers.items()})
    if spec.role and not explicit_headers_provided:
        try:
            headers["Authorization"] = "Bearer " + get_role_token(spec.role, session, context, tokens)
        except requests.RequestException as error:
            return case_result(case, "ERROR", error=f"Authentication request failed: {error}")
        except RuntimeError as error:
            return case_result(case, "BLOCKED", error=str(error))

    url = BASE_URL + endpoint
    execution_case = {**case, "endpoint": endpoint}
    started = time.perf_counter()
    try:
        if method == "GET":
            response = session.get(url, params=payload if isinstance(payload, dict) else None, headers=headers, timeout=TIMEOUT_SECONDS)
        else:
            request_json = payload if payload not in ({}, None) or case.get("_send_empty_object") else None
            response = session.request(method, url, json=request_json, headers=headers, timeout=TIMEOUT_SECONDS)
    except requests.Timeout:
        return case_result(execution_case, "ERROR", error=f"Request timed out after {TIMEOUT_SECONDS:g} seconds.", elapsed=(time.perf_counter() - started) * 1000)
    except requests.RequestException as error:
        return case_result(execution_case, "ERROR", error=f"HTTP request failed: {error}", elapsed=(time.perf_counter() - started) * 1000)

    elapsed = (time.perf_counter() - started) * 1000
    try:
        body: Any = response.json()
    except ValueError:
        body = response.text

    if response.ok:
        update_dynamic_context(body, context)
        if endpoint == "/api/auth/login" and isinstance(body, dict) and body.get("token"):
            user = body.get("user") if isinstance(body.get("user"), dict) else {}
            role = "admin" if str(user.get("role", "")).casefold() == "admin" else "customer"
            tokens[role] = str(body["token"])

    mismatches = compare_expected(expected, response.status_code, body)
    return case_result(
        execution_case,
        "PASS" if not mismatches else "FAIL",
        actual=f"HTTP {response.status_code}\n{safe_json(body)}",
        error=" ".join(mismatches),
        elapsed=elapsed,
    )


def _style_header(sheet, row: int = 1) -> None:
    for cell in sheet[row]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1F4E78")
        cell.alignment = Alignment(vertical="center", wrap_text=True)
    sheet.row_dimensions[row].height = 30


def write_results(path: Path, results: list[dict[str, Any]], total_elapsed: float) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    workbook = Workbook()
    details = workbook.active
    details.title = "Test_Results"
    details.append(RESULT_HEADERS)
    for result in results:
        details.append([result.get(header, "") for header in RESULT_HEADERS])
        row_number = details.max_row
        status = result["Status"]
        details.cell(row_number, 9).fill = PatternFill("solid", fgColor=STATUS_COLORS[status])
        details.cell(row_number, 9).font = Font(bold=True)
        for cell in details[row_number]:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
    _style_header(details)
    details.freeze_panes = "A2"
    details.auto_filter.ref = details.dimensions
    widths = [15, 20, 42, 12, 38, 42, 42, 55, 13, 42, 20]
    for index, width in enumerate(widths, start=1):
        details.column_dimensions[get_column_letter(index)].width = width
    if results:
        table = Table(displayName="TestResults", ref=f"A1:K{details.max_row}")
        table.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2", showFirstColumn=False, showLastColumn=False, showRowStripes=True, showColumnStripes=False)
        details.add_table(table)

    summary = workbook.create_sheet("Summary")
    summary.append(["Metric", "Value"])
    counts = Counter(item["Status"] for item in results)
    executed = sum(counts[status] for status in ("PASS", "FAIL", "ERROR"))
    metrics = [
        ("Total test cases", len(results)),
        ("Executed test cases", executed),
        ("PASS", counts["PASS"]),
        ("FAIL", counts["FAIL"]),
        ("BLOCKED", counts["BLOCKED"]),
        ("ERROR", counts["ERROR"]),
        ("NOT RUN", counts["NOT RUN"]),
        ("Pass Rate", counts["PASS"] / executed if executed else 0),
        ("Total execution time (seconds)", round(total_elapsed, 2)),
    ]
    for row in metrics:
        summary.append(list(row))
    summary["B9"].number_format = "0.00%"
    summary["B10"].number_format = "0.00"
    summary.append([])
    summary.append(["Results by feature", "PASS", "FAIL", "BLOCKED", "ERROR", "NOT RUN"])
    feature_row = summary.max_row
    feature_counts: dict[str, Counter] = defaultdict(Counter)
    for item in results:
        feature_counts[item["Chức năng"] or "(Blank)"][item["Status"]] += 1
    for feature, status_counts in sorted(feature_counts.items()):
        summary.append([feature] + [status_counts[status] for status in ("PASS", "FAIL", "BLOCKED", "ERROR", "NOT RUN")])
    _style_header(summary, 1)
    _style_header(summary, feature_row)
    summary.freeze_panes = "A2"
    summary.column_dimensions["A"].width = 38
    for column in range(2, 7):
        summary.column_dimensions[get_column_letter(column)].width = 19
    workbook.save(path)


def initialize_report(cases: list[dict[str, Any]], path: Path) -> None:
    results = [case_result(case, "NOT RUN") for case in cases]
    write_results(path, results, 0)


def check_only(cases: list[dict[str, Any]]) -> int:
    supported = 0
    unsupported = Counter()
    invalid_input = 0
    manual_input = 0
    missing_expected = 0
    for case in cases:
        method = normalize_text(case.get("method")).upper()
        endpoint = normalize_text(case.get("endpoint"))
        mapped = _status_template_path(endpoint)
        spec, _ = match_route(method, mapped)
        if spec:
            supported += 1
        else:
            unsupported[f"{method} {endpoint}"] += 1
        try:
            payload = parse_input(case.get("input"))
            if isinstance(payload, dict) and "_manual_input" in payload:
                manual_input += 1
        except ValueError:
            invalid_input += 1
        if expected_status(case.get("expected")) is None:
            missing_expected += 1
    print(f"Input cases: {len(cases)}")
    print(f"Route/method supported by current project: {supported}")
    print(f"Route/method not implemented: {sum(unsupported.values())}")
    print(f"Invalid Input JSON: {invalid_input}")
    print(f"Free-text inputs requiring manual structuring: {manual_input}")
    print(f"Expected Output without HTTP status: {missing_expected}")
    if unsupported:
        print("Unsupported route/method examples:")
        for label, count in unsupported.most_common(12):
            print(f"  {count:>3}  {label}")
    return 0 if not invalid_input and not missing_expected else 1


def run(cases: list[dict[str, Any]], output_path: Path, input_path: Path = INPUT_PATH) -> int:
    context: dict[str, Any] = {}
    for key in ("productId", "variantId", "userId", "orderId", "cartItemId", "addressId", "categoryId"):
        env_value = os.getenv(environment_name(key))
        if env_value:
            context[key] = env_value
    context["uniqueEmail"] = f"anhmen.auto.{uuid.uuid4().hex}@example.invalid"
    tokens: dict[str, str] = {}
    results: list[dict[str, Any]] = []
    start = time.perf_counter()
    session = requests.Session()
    print("========== ANHMEN AUTOMATION TESTING ==========\n")
    print(f"Loading {input_path.name}...")
    print(f"Total test cases: {len(cases)}\n")
    try:
        for index, case in enumerate(cases, start=1):
            try:
                result = execute_case(case, session, context, tokens)
            except Exception as error:
                result = case_result(case, "ERROR", error=f"Unexpected execution error: {type(error).__name__}: {error}")
            results.append(result)
            label = redact(normalize_text(case.get("scenario")) or normalize_text(case.get("feature")))
            print(f"[{index:03}/{len(cases)}] {normalize_text(case.get('id'))} - {label} - {result['Status']}")
    finally:
        session.close()
    elapsed = time.perf_counter() - start
    write_results(output_path, results, elapsed)
    counts = Counter(item["Status"] for item in results)
    executed = sum(counts[status] for status in ("PASS", "FAIL", "ERROR"))
    rate = counts["PASS"] / executed if executed else 0
    print("\n========== TEST SUMMARY ==========")
    print(f"Total: {len(results)}")
    for status in ("PASS", "FAIL", "BLOCKED", "ERROR", "NOT RUN"):
        print(f"{status}: {counts[status]}")
    print(f"Pass Rate: {rate:.2%}")
    print(f"Execution Time: {elapsed:.2f} seconds")
    print(f"\nReport: {output_path}")
    return 1 if counts["FAIL"] or counts["ERROR"] else 0


def _copy_reference_sheet(workbook: Workbook, csv_path: Path) -> None:
    if not csv_path.exists():
        return
    sheet = workbook.create_sheet("CSV_Reference")
    with csv_path.open("r", encoding="utf-8-sig", newline="") as source:
        reader = csv.reader(source)
        for row in reader:
            sheet.append(row)
    _style_header(sheet)
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = sheet.dimensions
    for column, width in {"A": 16, "B": 58, "C": 80, "D": 16}.items():
        sheet.column_dimensions[column].width = width
    for row in sheet.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)


def prepare_input_workbook(source_path: Path, output_path: Path, csv_path: Path) -> int:
    """Chuẩn hóa bản sao workbook, không thay đổi file Excel nguồn."""
    source = load_workbook(source_path, read_only=True, data_only=True)
    source_sheet = source.active
    source_rows = list(source_sheet.iter_rows(values_only=True))
    if not source_rows:
        raise ValueError(f"Source workbook is empty: {source_path}")
    headers = [normalize_text(value) for value in source_rows[0]]
    missing = [label for label in INPUT_HEADERS.values() if label not in headers]
    if missing:
        raise ValueError("Source workbook is missing required columns: " + ", ".join(missing))

    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Test_Cases"
    helper_headers = ["Project API Compatibility", "Automation Note", "Expected HTTP Status", NORMALIZED_INPUT_HEADER]
    sheet.append(list(source_rows[0]) + helper_headers)
    header_index = {header: index for index, header in enumerate(headers)}
    for source_row in source_rows[1:]:
        if not any(value is not None for value in source_row):
            continue
        row = list(source_row)
        if len(row) < len(headers):
            row.extend([None] * (len(headers) - len(row)))
        method = normalize_text(row[header_index[INPUT_HEADERS["method"]]]).upper()
        endpoint = normalize_text(row[header_index[INPUT_HEADERS["endpoint"]]])
        spec, _ = match_route(method, _status_template_path(endpoint))
        compatibility = "SUPPORTED" if spec else "BLOCKED"
        note = "HTTP route exists in this project." if spec else "Method/endpoint is not present in the current backend routes."
        status = expected_status(row[header_index[INPUT_HEADERS["expected"]]])
        raw_input = row[header_index[INPUT_HEADERS["input"]]]
        try:
            normalized_input = json.dumps(parse_input(raw_input), ensure_ascii=False)
        except ValueError:
            normalized_input = json.dumps({"_manual_input": normalize_text(raw_input)}, ensure_ascii=False)
            note += " Input is free text and will be marked BLOCKED until structured."
        sheet.append(row + [compatibility, note, status, normalized_input])
    source.close()
    _style_header(sheet)
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = sheet.dimensions
    if sheet.max_row > 1:
        table = Table(displayName="InputTestCases", ref=f"A1:{get_column_letter(sheet.max_column)}{sheet.max_row}")
        table.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2", showFirstColumn=False, showLastColumn=False, showRowStripes=True, showColumnStripes=False)
        sheet.add_table(table)
    for column, width in {"A": 15, "B": 20, "C": 38, "D": 12, "E": 42, "F": 48, "G": 48, "H": 24, "I": 16, "J": 24, "K": 62, "L": 22, "M": 48}.items():
        sheet.column_dimensions[column].width = width
    for row in sheet.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
    _copy_reference_sheet(workbook, csv_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    workbook.save(output_path)
    return sheet.max_row - 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Excel-driven black-box tests against the local AnhMen API.")
    parser.add_argument("--input", type=Path, default=INPUT_PATH, help="Input Excel workbook.")
    parser.add_argument("--output", type=Path, default=RESULT_PATH, help="Result Excel workbook.")
    parser.add_argument("--check-only", action="store_true", help="Validate input and route coverage without sending HTTP requests.")
    parser.add_argument("--initialize-report", action="store_true", help="Create a report with all cases marked NOT RUN; sends no requests.")
    parser.add_argument("--prepare-input", action="store_true", help="Create the normalized input workbook from the original Excel file.")
    parser.add_argument("--source-workbook", type=Path, default=DEFAULT_SOURCE_XLSX, help="Original Excel source for --prepare-input.")
    parser.add_argument("--csv-reference", type=Path, default=CSV_REFERENCE_PATH, help="Project CSV copied into the input workbook as reference.")
    args = parser.parse_args()

    try:
        if args.prepare_input:
            count = prepare_input_workbook(args.source_workbook, args.input, args.csv_reference)
            print(f"Prepared {args.input} with {count} test cases; source workbook was not modified.")
            return 0
        cases = load_test_cases(args.input)
        if args.check_only:
            return check_only(cases)
        if args.initialize_report:
            initialize_report(cases, args.output)
            print(f"Initialized report with {len(cases)} NOT RUN cases: {args.output}")
            return 0
        return run(cases, args.output, args.input)
    except (OSError, ValueError, KeyError) as error:
        print(f"Automation setup error: {redact(str(error))}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())

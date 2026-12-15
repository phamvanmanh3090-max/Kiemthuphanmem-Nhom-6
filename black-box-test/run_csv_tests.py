"""CSV-driven black-box API test runner for the AnhMen Store project."""

from __future__ import annotations

import argparse
import ast
import csv
import json
import os
import re
import sys
import time
import uuid
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.table import Table, TableStyleInfo

ROOT = Path(__file__).resolve().parent
REPOSITORY_ROOT = ROOT.parent
sys.path.insert(0, str(REPOSITORY_ROOT))

from automation_test import run_tests as engine  # noqa: E402

INPUT_PATH = ROOT / "kiem_thu_hop_den_anh_men_store-v2.csv"
COLLECTION_PATH = ROOT / "AnhMen_API_Automation.postman_collection.json"
MAPPING_PATH = ROOT / "test_case_api_map.json"
RESULT_PATH = ROOT / "test_results.xlsx"

CSV_HEADERS = ["ID", "Mô Tả", "Câu hỏi(Dạng yes/no)", "Trả lời (Y/N)"]
RESULT_HEADERS = [
    "Test Case ID",
    "Chức năng",
    "Mô tả",
    "Câu hỏi / Test Scenario",
    "Trả lời CSV (Y/N)",
    "Method",
    "API Endpoint",
    "Input",
    "Expected Output",
    "Actual Output",
    "Status",
    "Error Detail",
    "Response Time (ms)",
]
STATUS_COLORS = {
    "PASS": "C6EFCE",
    "FAIL": "FFC7CE",
    "BLOCKED": "FCE4D6",
    "ERROR": "FFEB9C",
    "NOT RUN": "D9E1F2",
}
MODULE_RE = re.compile(r"^\[([^\]]+)\]")


def load_cases(path: Path) -> list[dict[str, Any]]:
    """Đọc CSV UTF-8 và kiểm tra đủ cột, đủ dòng, không trùng ID."""
    cases: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    with path.open("r", encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source)
        if reader.fieldnames != CSV_HEADERS:
            raise ValueError(
                "CSV headers do not match the expected source format: "
                + ", ".join(str(value) for value in (reader.fieldnames or []))
            )
        for line_number, row in enumerate(reader, start=2):
            if None in row:
                raise ValueError(f"CSV row {line_number} has extra unquoted columns.")
            if any(value is None for value in row.values()):
                raise ValueError(f"CSV row {line_number} is missing one or more columns.")
            case_id = str(row["ID"]).strip()
            if not case_id:
                raise ValueError(f"CSV row {line_number} has no test case ID.")
            if case_id in seen_ids:
                raise ValueError(f"Duplicate test case ID '{case_id}' at CSV row {line_number}.")
            seen_ids.add(case_id)
            cases.append({key: str(value).strip() for key, value in row.items()})
    return cases


def load_mapping(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    with path.open("r", encoding="utf-8-sig") as source:
        mapping = json.load(source)
    if not isinstance(mapping, dict):
        raise ValueError("The case mapping JSON root must be an object keyed by test case ID.")
    return mapping


def load_postman_environment(path: Path) -> None:
    """Import non-mutating Postman test variables without printing their values."""
    with path.open("r", encoding="utf-8-sig") as source:
        environment = json.load(source)
    if not isinstance(environment, dict) or not isinstance(environment.get("values", []), list):
        raise ValueError("Postman environment must contain a values array.")
    variable_map = {
        "baseUrl": "ANHMEN_BASE_URL",
        "adminEmail": "ANHMEN_ADMIN_EMAIL",
        "adminPassword": "ANHMEN_ADMIN_PASSWORD",
        "adminToken": "ANHMEN_ADMIN_TOKEN",
        "userEmail": "ANHMEN_CUSTOMER_EMAIL",
        "userPassword": "ANHMEN_CUSTOMER_PASSWORD",
        "userToken": "ANHMEN_CUSTOMER_TOKEN",
        "secondaryUserEmail": "ANHMEN_SECONDARY_CUSTOMER_EMAIL",
        "secondaryUserPassword": "ANHMEN_SECONDARY_CUSTOMER_PASSWORD",
        "secondaryUserToken": "ANHMEN_SECONDARY_CUSTOMER_TOKEN",
        "productId": "ANHMEN_PRODUCT_ID",
        "orderId": "ANHMEN_ORDER_ID",
        "addressId": "ANHMEN_ADDRESS_ID",
    }
    imported_credentials = False
    for item in environment.get("values", []):
        if not isinstance(item, dict) or item.get("enabled") is False:
            continue
        target = variable_map.get(str(item.get("key", "")))
        value = item.get("value")
        if target and value not in (None, ""):
            os.environ.setdefault(target, str(value))
            imported_credentials = imported_credentials or target.endswith(("_EMAIL", "_PASSWORD", "_TOKEN"))

    configured_base_url = os.getenv("ANHMEN_BASE_URL", engine.BASE_URL).rstrip("/")
    if imported_credentials and (urlparse(configured_base_url).hostname or "").casefold() not in {
        "localhost",
        "127.0.0.1",
        "::1",
    }:
        raise ValueError("Refusing to send configured Postman credentials to a non-loopback API host.")
    engine.BASE_URL = configured_base_url


def load_collection_requests(path: Path) -> dict[str, dict[str, Any]]:
    """Index Postman requests by their folder/request path."""
    with path.open("r", encoding="utf-8-sig") as source:
        collection = json.load(source)
    requests_by_path: dict[str, dict[str, Any]] = {}

    def visit(items: list[dict[str, Any]], folder: str = "") -> None:
        for item in items:
            name = str(item.get("name", "")).strip()
            request_path = "/".join(part for part in (folder, name) if part)
            if isinstance(item.get("item"), list):
                visit(item["item"], request_path)
            elif isinstance(item.get("request"), dict):
                if request_path in requests_by_path:
                    raise ValueError(f"Duplicate Postman request path: {request_path}")
                requests_by_path[request_path] = item

    visit(collection.get("item", []))
    return requests_by_path


def _parse_template_json(raw: str) -> Any:
    # Quote only placeholders that appear as JSON values (for example: [{{productId}}]).
    quoted = re.sub(
        r'(?<!["\\])\{\{([^{}]+)\}\}(?!["])',
        lambda match: json.dumps("{{" + match.group(1) + "}}"),
        raw,
    )
    return json.loads(quoted)


def _js_literal(value: str) -> Any:
    value = value.strip()
    if value == "true":
        return True
    if value == "false":
        return False
    if value == "null":
        return None
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        try:
            return ast.literal_eval(value)
        except (ValueError, SyntaxError) as error:
            raise ValueError(f"Unsupported Postman assertion value: {value}") from error


def _expect_call_parts(script: str) -> list[tuple[str, str]]:
    """Extract pm.expect(expression).assertion chains while respecting nesting."""
    calls: list[tuple[str, str]] = []
    cursor = 0
    needle = "pm.expect("
    while True:
        start = script.find(needle, cursor)
        if start < 0:
            return calls
        open_paren = start + len("pm.expect")
        depth = 0
        quote = ""
        escaped = False
        closing = -1
        for index in range(open_paren, len(script)):
            char = script[index]
            if quote:
                if escaped:
                    escaped = False
                elif char == "\\":
                    escaped = True
                elif char == quote:
                    quote = ""
                continue
            if char in {"'", '"', "`"}:
                quote = char
            elif char == "(":
                depth += 1
            elif char == ")":
                depth -= 1
                if depth == 0:
                    closing = index
                    break
        if closing < 0:
            raise ValueError("Unclosed pm.expect(...) in Postman test script.")

        expression = script[open_paren + 1 : closing].strip()
        boundary = len(script)
        for delimiter in (";", "}"):
            found = script.find(delimiter, closing + 1)
            if found >= 0:
                boundary = min(boundary, found)
        chain = script[closing + 1 : boundary].strip()
        calls.append((expression, chain))
        cursor = closing + 1


def _postman_assertions(scripts: list[str]) -> tuple[int | None, list[dict[str, Any]], list[str], str | None]:
    status_codes = {
        int(match.group(1))
        for script in scripts
        for match in re.finditer(r"pm\.response\.to\.have\.status\(\s*(\d{3})\s*\)", script)
    }
    if len(status_codes) != 1:
        return None, [], [], "Postman tests must define exactly one expected HTTP status."

    assertions: list[dict[str, Any]] = []
    labels = [
        match.group(2)
        for script in scripts
        for match in re.finditer(r"pm\.test\(\s*(['\"])(.*?)\1", script)
    ]
    for script in scripts:
        for match in re.finditer(
            r"pm\.expect\(pm\.response\.responseTime\)\.to\.be\.below\(\s*(\d+(?:\.\d+)?)\s*\)",
            script,
        ):
            assertions.append({"operator": "response_time_below", "value": float(match.group(1))})
        try:
            calls = _expect_call_parts(script)
        except ValueError as error:
            return next(iter(status_codes)), [], labels, str(error)
        for expression, chain in calls:
            if expression == "pm.response.responseTime":
                if not re.fullmatch(r"\.to\.be\.below\(\s*\d+(?:\.\d+)?\s*\)", chain):
                    return next(iter(status_codes)), [], labels, "Unsupported response-time assertion."
                continue
            if expression == "pm.response.json()" or expression == "body":
                field_path = ""
            elif expression.startswith("pm.response.json()."):
                field_path = expression[len("pm.response.json().") :]
            elif expression.startswith("body."):
                field_path = expression[len("body.") :]
            else:
                return next(iter(status_codes)), [], labels, f"Unsupported Postman assertion target: {expression}"

            type_match = re.fullmatch(
                r"\.to\.be\.a[n]?\(\s*(['\"])(array|object|string|number|boolean)\1\s*\)(\.and\.not\.empty)?",
                chain,
            )
            if type_match:
                assertions.append({"path": field_path, "operator": "type", "value": type_match.group(2)})
                if type_match.group(3):
                    assertions.append({"path": field_path, "operator": "not_empty"})
                continue

            match = re.fullmatch(r"\.to\.(not\.)?equal\((.*)\)", chain)
            if match:
                if not match.group(1) and re.fullmatch(
                    r"String\(pm\.iterationData\.get\(['\"]expectedSuccess['\"]\)\)\s*===\s*['\"]true['\"]",
                    match.group(2).strip(),
                ):
                    assertions.append(
                        {"path": field_path, "operator": "iteration_data_equal", "key": "expectedSuccess"}
                    )
                    continue
                try:
                    expected_value = _js_literal(match.group(2))
                except ValueError as error:
                    return next(iter(status_codes)), [], labels, str(error)
                assertions.append(
                    {
                        "path": field_path,
                        "operator": "not_equal" if match.group(1) else "equal",
                        "value": expected_value,
                    }
                )
                continue

            match = re.fullmatch(r"\.to\.include\((.*)\)", chain)
            if match:
                try:
                    expected_value = _js_literal(match.group(1))
                except ValueError as error:
                    return next(iter(status_codes)), [], labels, str(error)
                assertions.append({"path": field_path, "operator": "include", "value": expected_value})
                continue

            match = re.fullmatch(r"\.to\.have\.property\((.*)\)", chain)
            if match:
                try:
                    property_name = _js_literal(match.group(1))
                except ValueError as error:
                    return next(iter(status_codes)), [], labels, str(error)
                if not isinstance(property_name, str):
                    return next(iter(status_codes)), [], labels, "Postman property assertion must use a string name."
                full_path = ".".join(part for part in (field_path, property_name) if part)
                assertions.append({"path": full_path, "operator": "exists"})
                continue

            return next(iter(status_codes)), [], labels, f"Unsupported Postman assertion: {expression} {chain}"

    return next(iter(status_codes)), assertions, labels, None


def collection_request_spec(
    request_path: str,
    item: dict[str, Any],
) -> dict[str, Any]:
    request = item["request"]
    url = request.get("url", "")
    raw_url = url if isinstance(url, str) else url.get("raw", "")
    endpoint = re.sub(r"^\{\{baseUrl\}\}", "", str(raw_url), flags=re.IGNORECASE)
    if not endpoint.startswith("/"):
        raise ValueError(f"Postman request '{request_path}' must use a {{baseUrl}}-relative URL.")

    request_body: Any = {}
    body = request.get("body")
    if isinstance(body, dict) and body.get("mode") == "raw" and body.get("raw"):
        request_body = _parse_template_json(str(body["raw"]))

    scripts = [
        line
        for event in item.get("event", [])
        if event.get("listen") == "test"
        for line in (event.get("script") or {}).get("exec", [])
    ]
    status, assertions, labels, assertion_error = _postman_assertions(scripts)
    if assertion_error:
        status_text = ""
    else:
        status_text = f"HTTP {status}"

    spec: dict[str, Any] = {
        "method": str(request.get("method", "")).upper(),
        "endpoint": endpoint,
        "input": request_body if request_body is not None else {},
        "expected_output": status_text,
        "_postman_request": request_path,
        "_postman_assertions": assertions,
        "_postman_labels": labels,
        "_postman_error": assertion_error,
        "_send_empty_object": isinstance(body, dict) and body.get("mode") == "raw" and body.get("raw", "").strip() == "{}",
    }

    if "Data-driven coupon cases" in request_path:
        spec["_iteration_data_file"] = str(REPOSITORY_ROOT / "postman-automation" / "data" / "coupon_cases.csv")

    auth = request.get("auth") or {}
    auth_type = auth.get("type")
    spec["_postman_auth_type"] = auth_type
    if auth_type == "noauth":
        if not isinstance(spec["input"], dict):
            raise ValueError(f"Postman request '{request_path}' needs object input to suppress auth.")
        spec["input"]["_headers"] = {}
    elif auth_type == "bearer":
        bearer = {part.get("key"): part.get("value") for part in auth.get("bearer", [])}
        token = str(bearer.get("token", ""))
        spec["_postman_bearer_token"] = token
        match = re.fullmatch(r"\{\{(adminToken|userToken|customerToken|secondaryUserToken)\}\}", token)
        if not match:
            if not isinstance(spec["input"], dict):
                raise ValueError(f"Postman request '{request_path}' needs object input to set bearer auth.")
            spec["input"]["_headers"] = {"Authorization": "Bearer " + token}
        else:
            role_name = match.group(1)
            spec["_auth_role"] = (
                "admin" if role_name == "adminToken"
                else "secondary" if role_name == "secondaryUserToken"
                else "customer"
            )
    elif auth_type not in (None, "inherit"):
        raise ValueError(f"Unsupported Postman auth type '{auth_type}' for '{request_path}'.")

    if "opt-in" in request_path.casefold():
        spec["_opt_in_variable"] = "runMutatingTests"

    return spec


def resolve_spec(
    case: dict[str, Any],
    mapping: dict[str, Any],
    collection_requests: dict[str, dict[str, Any]],
) -> dict[str, Any] | None:
    definition = mapping.get(case["ID"])
    if definition is None:
        return None
    if isinstance(definition, dict) and "collection_request" in definition:
        request_path = str(definition["collection_request"])
        item = collection_requests.get(request_path)
        if item is None:
            return {"_mapping_error": f"Postman request not found: {request_path}"}
        try:
            spec = collection_request_spec(request_path, item)
        except (TypeError, ValueError, json.JSONDecodeError) as error:
            return {"_mapping_error": str(error)}
        spec["_mapping_reference"] = definition
        return spec
    return definition


def feature_for(case: dict[str, Any]) -> str:
    match = MODULE_RE.match(case["Mô Tả"])
    if not match:
        return "(Uncategorized)"
    return re.sub(r"^Module\s+", "", match.group(1).strip(), flags=re.IGNORECASE).strip()


def to_engine_case(case: dict[str, Any], spec: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": case["ID"],
        "feature": feature_for(case),
        "scenario": case["Câu hỏi(Dạng yes/no)"],
        "method": spec.get("method", ""),
        "endpoint": spec.get("endpoint", ""),
        "input": spec.get("input", {}),
        "expected": spec.get("expected_output", ""),
        "_allow_auth_probe": bool(spec.get("_allow_auth_probe")),
        "_send_empty_object": bool(spec.get("_send_empty_object")),
    }


def validate_spec(spec: Any) -> str | None:
    if not isinstance(spec, dict):
        return "Mapping entry must be a JSON object."
    if spec.get("_mapping_error"):
        return str(spec["_mapping_error"])
    if spec.get("_postman_error"):
        return str(spec["_postman_error"])
    iteration_file = spec.get("_iteration_data_file")
    if iteration_file and not Path(iteration_file).is_file():
        return f"Postman iteration data file does not exist: {iteration_file}"
    for key in ("method", "endpoint", "expected_output"):
        if not isinstance(spec.get(key), str) or not spec[key].strip():
            return f"Mapping is missing required '{key}'."
    method = spec["method"].strip().upper()
    endpoint = spec["endpoint"].strip()
    if not endpoint.startswith("/"):
        return "API endpoint must be a project-relative path beginning with '/'."
    if engine.expected_status(spec["expected_output"]) is None:
        return "Expected API output must include an HTTP status, for example 'HTTP 200'."
    route, _ = engine.match_route(method, engine._status_template_path(endpoint))
    if not route:
        return "Method/endpoint is not present in the current backend route inventory."
    try:
        engine.parse_input(spec.get("input", {}))
    except ValueError as error:
        return f"Input JSON is invalid: {error}"
    for assertion in spec.get("_postman_assertions", []):
        if not isinstance(assertion, dict) or assertion.get("operator") not in {
            "type",
            "not_empty",
            "equal",
            "not_equal",
            "include",
            "exists",
            "response_time_below",
            "iteration_data_equal",
        }:
            return "Collection contains an unsupported response assertion."
    return None


def _collection_expectation(spec: dict[str, Any], fallback: Any) -> Any:
    request_path = spec.get("_postman_request")
    if not request_path:
        return fallback
    status = engine.expected_status(spec.get("expected_output"))
    labels = spec.get("_postman_labels", [])
    details = " | ".join(labels) if labels else "HTTP status"
    return f"HTTP {status}; Postman request: {request_path}; tests: {details}"


def apply_postman_assertions(
    result: dict[str, Any],
    spec: dict[str, Any],
    iteration_data: dict[str, Any] | None = None,
) -> dict[str, Any]:
    assertions = spec.get("_postman_assertions", [])
    if not assertions or not result.get("Actual Output"):
        return result
    _, separator, body_text = result["Actual Output"].partition("\n")
    if not separator:
        body_text = ""
    try:
        body = json.loads(body_text)
    except (TypeError, json.JSONDecodeError):
        body = body_text

    mismatches: list[str] = []
    for assertion in assertions:
        operator = assertion["operator"]
        if operator == "response_time_below":
            elapsed = result.get("Response Time (ms)")
            if not isinstance(elapsed, (int, float)) or elapsed >= assertion["value"]:
                mismatches.append(f"Response time must be below {assertion['value']:g} ms.")
            continue

        path = assertion.get("path", "")
        found, actual = engine.nested_value(body, path) if path else (True, body)
        if operator == "exists":
            if not found:
                mismatches.append(f"Expected response field '{path}' was not present.")
        elif operator == "type":
            expected_type = assertion["value"]
            type_matches = {
                "array": lambda value: isinstance(value, list),
                "object": lambda value: isinstance(value, dict),
                "string": lambda value: isinstance(value, str),
                "number": lambda value: isinstance(value, (int, float)) and not isinstance(value, bool),
                "boolean": lambda value: isinstance(value, bool),
            }[expected_type]
            if not found or not type_matches(actual):
                mismatches.append(f"Expected response field '{path or '(body)'}' to be a {expected_type}.")
        elif operator == "not_empty":
            if not found or actual in (None, "", [], {}):
                mismatches.append(f"Expected response field '{path or '(body)'}' to be non-empty.")
        elif operator == "equal":
            expected_value = assertion["value"]
            if not found or actual != expected_value or type(actual) is not type(expected_value):
                mismatches.append(f"Expected {path or '(body)'} to equal {expected_value!r}.")
        elif operator == "not_equal":
            expected_value = assertion["value"]
            if found and actual == expected_value and type(actual) is type(expected_value):
                mismatches.append(f"Expected {path or '(body)'} not to equal {expected_value!r}.")
        elif operator == "include":
            expected_value = assertion["value"]
            includes = (
                isinstance(actual, str) and isinstance(expected_value, str) and expected_value in actual
            ) or (isinstance(actual, list) and expected_value in actual)
            if not found or not includes:
                mismatches.append(f"Expected response field '{path}' to include {expected_value!r}.")
        elif operator == "iteration_data_equal":
            expected_value = str((iteration_data or {}).get(assertion["key"], "")).casefold() == "true"
            if not found or actual is not expected_value:
                mismatches.append(f"Expected response field '{path}' to equal {expected_value!r} for this data row.")

    if mismatches:
        result["Status"] = "FAIL"
        previous = result.get("Error Detail", "")
        result["Error Detail"] = " ".join(part for part in (previous, *mismatches) if part)
    return result


def output_row(
    source_case: dict[str, Any],
    result: dict[str, Any],
    spec: dict[str, Any] | None = None,
) -> dict[str, Any]:
    spec = spec or {}
    return {
        "Test Case ID": source_case["ID"],
        "Chức năng": feature_for(source_case),
        "Mô tả": engine.redact(source_case["Mô Tả"]),
        "Câu hỏi / Test Scenario": engine.redact(source_case["Câu hỏi(Dạng yes/no)"]),
        "Trả lời CSV (Y/N)": source_case["Trả lời (Y/N)"],
        "Method": str(spec.get("method", "")).upper(),
        "API Endpoint": engine.redact(spec.get("endpoint", "")),
        "Input": result.get("Input", ""),
        "Expected Output": _collection_expectation(spec, result.get("Expected Output", "")),
        "Actual Output": result.get("Actual Output", ""),
        "Status": result["Status"],
        "Error Detail": result.get("Error Detail", ""),
        "Response Time (ms)": result.get("Response Time (ms)", ""),
    }


def _style_header(sheet, row: int = 1) -> None:
    for cell in sheet[row]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1F4E78")
        cell.alignment = Alignment(vertical="center", wrap_text=True)
    sheet.row_dimensions[row].height = 30


def write_report(path: Path, results: list[dict[str, Any]], total_elapsed: float) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    workbook = Workbook()
    details = workbook.active
    details.title = "Test_Results"
    details.append(RESULT_HEADERS)
    for result in results:
        details.append([result.get(header, "") for header in RESULT_HEADERS])
        row_number = details.max_row
        status_cell = details.cell(row_number, RESULT_HEADERS.index("Status") + 1)
        status_cell.fill = PatternFill("solid", fgColor=STATUS_COLORS[result["Status"]])
        status_cell.font = Font(bold=True)
        for cell in details[row_number]:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
    _style_header(details)
    details.freeze_panes = "A2"
    details.auto_filter.ref = details.dimensions
    widths = [16, 24, 55, 62, 18, 12, 42, 42, 42, 55, 13, 48, 20]
    for index, width in enumerate(widths, start=1):
        details.column_dimensions[get_column_letter(index)].width = width
    if results:
        table = Table(displayName="CsvTestResults", ref=f"A1:M{details.max_row}")
        table.tableStyleInfo = TableStyleInfo(
            name="TableStyleMedium2",
            showFirstColumn=False,
            showLastColumn=False,
            showRowStripes=True,
            showColumnStripes=False,
        )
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
        ("Pass Rate (executed)", counts["PASS"] / executed if executed else 0),
        ("Pass Rate (all cases)", counts["PASS"] / len(results) if results else 0),
        ("Execution Coverage", executed / len(results) if results else 0),
        ("Total execution time (seconds)", round(total_elapsed, 2)),
    ]
    for metric in metrics:
        summary.append(list(metric))
    for row_number in (9, 10, 11):
        summary[f"B{row_number}"].number_format = "0.00%"
    summary["B12"].number_format = "0.00"
    summary.append([])
    summary.append(["Function", "PASS", "FAIL", "BLOCKED", "ERROR", "NOT RUN"])
    feature_row = summary.max_row
    feature_counts: dict[str, Counter] = defaultdict(Counter)
    for item in results:
        feature_counts[item["Chức năng"] or "(Blank)"][item["Status"]] += 1
    for feature, status_counts in sorted(feature_counts.items()):
        summary.append(
            [feature]
            + [status_counts[status] for status in ("PASS", "FAIL", "BLOCKED", "ERROR", "NOT RUN")]
        )
    _style_header(summary, 1)
    _style_header(summary, feature_row)
    summary.freeze_panes = "A2"
    summary.column_dimensions["A"].width = 38
    for column in range(2, 7):
        summary.column_dimensions[get_column_letter(column)].width = 19
    workbook.save(path)


def initialize_report(
    cases: list[dict[str, Any]],
    mapping: dict[str, Any],
    collection_requests: dict[str, dict[str, Any]],
    path: Path,
) -> None:
    results = []
    for case in cases:
        spec = resolve_spec(case, mapping, collection_requests) or {}
        engine_case = to_engine_case(case, spec)
        result = engine.case_result(engine_case, "NOT RUN")
        results.append(output_row(case, result, spec))
    write_report(path, results, 0)


def check_only(
    cases: list[dict[str, Any]],
    mapping: dict[str, Any],
    collection_requests: dict[str, dict[str, Any]],
) -> int:
    mapped = 0
    invalid: list[tuple[str, str]] = []
    for case in cases:
        spec = resolve_spec(case, mapping, collection_requests)
        if spec is None:
            continue
        error = validate_spec(spec)
        if error:
            invalid.append((case["ID"], error))
        else:
            mapped += 1
    case_ids = {case["ID"] for case in cases}
    unknown_ids = sorted(set(mapping) - case_ids)
    print(f"CSV test cases: {len(cases)}")
    print(f"Mapped and executable definitions: {mapped}")
    print(f"Missing API definitions: {len(cases) - mapped - len(invalid)}")
    print(f"Invalid API definitions: {len(invalid)}")
    print(f"Mapping IDs not found in CSV: {len(unknown_ids)}")
    for case_id, error in invalid[:10]:
        print(f"  {case_id}: {error}")
    if unknown_ids:
        print("  Unknown IDs: " + ", ".join(unknown_ids[:10]))
    return 1 if invalid or unknown_ids else 0


def get_secondary_customer_token(
    session: Any,
    context: dict[str, Any],
    tokens: dict[str, str],
) -> str:
    if "secondary" in tokens:
        return tokens["secondary"]
    configured_token = os.getenv("ANHMEN_SECONDARY_CUSTOMER_TOKEN")
    if configured_token:
        tokens["secondary"] = configured_token
        return configured_token
    email = os.getenv("ANHMEN_SECONDARY_CUSTOMER_EMAIL")
    password = os.getenv("ANHMEN_SECONDARY_CUSTOMER_PASSWORD")
    if not email or not password:
        raise RuntimeError(
            "Missing ANHMEN_SECONDARY_CUSTOMER_EMAIL or ANHMEN_SECONDARY_CUSTOMER_PASSWORD."
        )
    response = session.post(
        engine.BASE_URL + "/api/auth/login",
        json={"Email": email, "MatKhau": password},
        timeout=engine.TIMEOUT_SECONDS,
    )
    try:
        body = response.json()
    except ValueError as error:
        raise RuntimeError(
            f"Secondary customer login returned non-JSON HTTP {response.status_code}."
        ) from error
    token = body.get("token") if isinstance(body, dict) else None
    if response.status_code != 200 or not token:
        message = body.get("message", "Login did not return a JWT.") if isinstance(body, dict) else "Login did not return a JWT."
        raise RuntimeError(f"Secondary customer login failed with HTTP {response.status_code}: {message}")
    tokens["secondary"] = str(token)
    context["secondaryUserEmail"] = email
    context["secondaryUserToken"] = str(token)
    return tokens["secondary"]


def load_iteration_rows(spec: dict[str, Any]) -> list[dict[str, str]]:
    path = spec.get("_iteration_data_file")
    if not path:
        return []
    with Path(path).open("r", encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source)
        required = {"code", "totalOrderValue", "expectedSuccess"}
        if not required.issubset(reader.fieldnames or []):
            raise RuntimeError("Coupon iteration data must contain code, totalOrderValue, and expectedSuccess columns.")
        rows = [{str(key): str(value or "") for key, value in row.items()} for row in reader]
    if not rows:
        raise RuntimeError("Coupon iteration data file has no test rows.")
    return rows


def _apply_iteration_values(value: Any, row: dict[str, str]) -> Any:
    if isinstance(value, dict):
        return {key: _apply_iteration_values(item, row) for key, item in value.items()}
    if isinstance(value, list):
        return [_apply_iteration_values(item, row) for item in value]
    if isinstance(value, str):
        for key, item in row.items():
            value = value.replace("{{" + key + "}}", item)
    return value


def execute_iterations(
    case: dict[str, Any],
    spec: dict[str, Any],
    rows: list[dict[str, str]],
    session: Any,
    context: dict[str, Any],
    tokens: dict[str, str],
) -> dict[str, Any]:
    results: list[tuple[dict[str, Any], dict[str, str]]] = []
    for index, row in enumerate(rows, start=1):
        iteration_spec = dict(spec)
        iteration_spec["input"] = _apply_iteration_values(spec.get("input", {}), row)
        iteration_case = to_engine_case(case, iteration_spec)
        iteration_result = engine.execute_case(iteration_case, session, context, tokens)
        apply_postman_assertions(iteration_result, spec, row)
        results.append((iteration_result, row))

    aggregate = dict(results[0][0])
    statuses = [result.get("Status") for result, _ in results]
    aggregate["Status"] = (
        "FAIL" if "FAIL" in statuses
        else "ERROR" if "ERROR" in statuses
        else "BLOCKED" if "BLOCKED" in statuses
        else "PASS"
    )
    aggregate["Actual Output"] = "\n\n".join(
        f"Iteration {index} ({row.get('code', 'data row')}):\n{result.get('Actual Output', '')}"
        for index, (result, row) in enumerate(results, start=1)
    )
    errors = [
        f"Iteration {index}: {result['Error Detail']}"
        for index, (result, _) in enumerate(results, start=1)
        if result.get("Error Detail")
    ]
    aggregate["Error Detail"] = " ".join(errors)
    aggregate["Response Time (ms)"] = round(
        sum(result.get("Response Time (ms)", 0) or 0 for result, _ in results), 2
    )
    aggregate["Input"] = json.dumps(
        [_apply_iteration_values(spec.get("input", {}), row) for row in rows],
        ensure_ascii=False,
        indent=2,
    )
    return aggregate


def run_cases(
    cases: list[dict[str, Any]],
    mapping: dict[str, Any],
    collection_requests: dict[str, dict[str, Any]],
    output_path: Path,
) -> int:
    context: dict[str, Any] = {}
    for key in ("productId", "variantId", "userId", "orderId", "cartItemId", "addressId", "categoryId"):
        value = os.getenv(engine.environment_name(key))
        if value:
            context[key] = value
    for placeholder, environment_variable in {
        "userEmail": "ANHMEN_CUSTOMER_EMAIL",
        "userPassword": "ANHMEN_CUSTOMER_PASSWORD",
        "adminEmail": "ANHMEN_ADMIN_EMAIL",
        "adminPassword": "ANHMEN_ADMIN_PASSWORD",
        "secondaryUserEmail": "ANHMEN_SECONDARY_CUSTOMER_EMAIL",
        "secondaryUserPassword": "ANHMEN_SECONDARY_CUSTOMER_PASSWORD",
        "userToken": "ANHMEN_CUSTOMER_TOKEN",
        "adminToken": "ANHMEN_ADMIN_TOKEN",
        "secondaryUserToken": "ANHMEN_SECONDARY_CUSTOMER_TOKEN",
    }.items():
        value = os.getenv(environment_variable)
        if value:
            context[placeholder] = value
    context["uniqueEmail"] = f"anhmen.csv.auto.{uuid.uuid4().hex}@example.invalid"
    context["registrationEmail"] = context["uniqueEmail"]
    context["invalidToken"] = "invalid.invalid.invalid"
    tokens: dict[str, str] = {}
    results: list[dict[str, Any]] = []
    start = time.perf_counter()
    session = engine.requests.Session()
    print("========== ANHMEN CSV BLACK-BOX TESTING ==========\n")
    print(f"Loading {len(cases)} cases...")
    print(f"Total test cases: {len(cases)}\n")
    try:
        for index, case in enumerate(cases, start=1):
            spec = resolve_spec(case, mapping, collection_requests)
            if spec is None:
                result = engine.case_result(
                    to_engine_case(case, {}),
                    "BLOCKED",
                    error="No API execution mapping. CSV contains only description/question/answer; method, endpoint, input and expected HTTP response are required.",
                )
            else:
                error = validate_spec(spec)
                if error:
                    safe_spec = spec if isinstance(spec, dict) else {}
                    result = engine.case_result(to_engine_case(case, safe_spec), "BLOCKED", error=error)
                else:
                    try:
                        if spec.get("_opt_in_variable") and os.getenv("ANHMEN_RUN_MUTATING_TESTS", "").casefold() != "true":
                            raise RuntimeError("This Postman request is opt-in; set ANHMEN_RUN_MUTATING_TESTS=true to enable it.")
                        auth_role = spec.get("_auth_role")
                        route, _ = engine.match_route(spec["method"], spec["endpoint"])
                        expected_status = engine.expected_status(spec.get("expected_output"))
                        explicit_headers = (spec.get("input") or {}).get("_headers", {}) if isinstance(spec.get("input"), dict) else {}
                        is_customer_for_admin = auth_role in {"customer", "secondary"} and route and route.role == "admin"
                        is_missing_token_probe = spec.get("_postman_auth_type") == "noauth" and expected_status == 401
                        is_invalid_token_probe = (
                            spec.get("_postman_auth_type") == "bearer"
                            and "invalidtoken" in str(spec.get("_postman_bearer_token", "")).casefold()
                            and expected_status == 400
                        )
                        spec["_allow_auth_probe"] = bool(
                            route and route.mutating
                            and (is_missing_token_probe or is_invalid_token_probe or (is_customer_for_admin and expected_status == 403))
                        )
                        if auth_role and (not route or route.role != auth_role):
                            if auth_role == "secondary":
                                token = get_secondary_customer_token(session, context, tokens)
                            else:
                                token = engine.get_role_token(auth_role, session, context, tokens)
                            request_input = spec.get("input", {})
                            if not isinstance(request_input, dict):
                                raise RuntimeError("Postman bearer authorization requires an object request body.")
                            request_input = dict(request_input)
                            headers = dict(request_input.get("_headers", {}))
                            headers["Authorization"] = "Bearer " + token
                            request_input["_headers"] = headers
                            spec["input"] = request_input
                        iteration_rows = load_iteration_rows(spec)
                        if iteration_rows:
                            result = execute_iterations(case, spec, iteration_rows, session, context, tokens)
                        else:
                            result = engine.execute_case(to_engine_case(case, spec), session, context, tokens)
                            apply_postman_assertions(result, spec)
                    except RuntimeError as error:
                        result = engine.case_result(to_engine_case(case, spec), "BLOCKED", error=str(error))
                    except engine.requests.RequestException as error:
                        result = engine.case_result(
                            to_engine_case(case, spec),
                            "ERROR",
                            error=f"Authorization request failed: {error}",
                        )
                    except Exception as error:
                        result = engine.case_result(
                            to_engine_case(case, spec),
                            "ERROR",
                            error=f"Unexpected execution error: {type(error).__name__}: {error}",
                        )
            results.append(output_row(case, result, spec if isinstance(spec, dict) else None))
            print(f"[{index:03}/{len(cases)}] {case['ID']} - {result['Status']}")
    finally:
        session.close()
    elapsed = time.perf_counter() - start
    write_report(output_path, results, elapsed)
    counts = Counter(item["Status"] for item in results)
    executed = sum(counts[status] for status in ("PASS", "FAIL", "ERROR"))
    print("\n========== TEST SUMMARY ==========")
    print(f"Total: {len(results)}")
    for status in ("PASS", "FAIL", "BLOCKED", "ERROR", "NOT RUN"):
        print(f"{status}: {counts[status]}")
    print(f"Pass Rate (executed): {counts['PASS'] / executed:.2%}" if executed else "Pass Rate (executed): N/A")
    print(f"Pass Rate (all cases): {counts['PASS'] / len(results):.2%}" if results else "Pass Rate (all cases): N/A")
    print(f"Execution Coverage: {executed / len(results):.2%}" if results else "Execution Coverage: N/A")
    print(f"Execution Time: {elapsed:.2f} seconds")
    print(f"\nReport: {output_path}")
    return 1 if counts["FAIL"] or counts["ERROR"] else 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Run CSV-driven black-box tests against the AnhMen API.")
    parser.add_argument("--input", type=Path, default=INPUT_PATH, help="Source CSV test cases.")
    parser.add_argument("--collection", type=Path, default=COLLECTION_PATH, help="Postman collection with request definitions.")
    parser.add_argument("--mapping", type=Path, default=MAPPING_PATH, help="Per-case API execution definitions in JSON.")
    parser.add_argument("--environment", type=Path, help="Optional Postman environment for local test credentials and IDs.")
    parser.add_argument("--output", type=Path, default=RESULT_PATH, help="Excel result report.")
    parser.add_argument("--check-only", action="store_true", help="Validate CSV and mappings without sending HTTP requests.")
    parser.add_argument("--initialize-report", action="store_true", help="Create a NOT RUN report without sending requests.")
    args = parser.parse_args()

    try:
        if args.environment:
            load_postman_environment(args.environment)
        cases = load_cases(args.input)
        mapping = load_mapping(args.mapping)
        collection_requests = load_collection_requests(args.collection)
        if args.check_only:
            return check_only(cases, mapping, collection_requests)
        if args.initialize_report:
            initialize_report(cases, mapping, collection_requests, args.output)
            print(f"Initialized report with {len(cases)} NOT RUN cases: {args.output}")
            return 0
        return run_cases(cases, mapping, collection_requests, args.output)
    except (OSError, ValueError, json.JSONDecodeError) as error:
        print(f"Automation setup error: {engine.redact(str(error))}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())

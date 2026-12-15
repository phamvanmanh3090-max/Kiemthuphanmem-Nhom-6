const fs = require('node:fs');
const path = require('node:path');
const newman = require('newman');

const root = path.join(__dirname, '..');
const collectionPath = process.env.ANHMEN_COLLECTION_PATH || path.join(root, 'collections', 'AnhMen_API_Automation.postman_collection.json');
const environmentPath = process.env.ANHMEN_ENVIRONMENT_PATH || path.join(root, 'environments', 'AnhMen_Test_Env.postman_environment.json');
const reportPath = process.env.ANHMEN_REPORT_PATH || path.join(root, 'reports', 'AnhMen_Full_Report.html');
const collection = JSON.parse(fs.readFileSync(collectionPath, 'utf8'));
const environment = JSON.parse(fs.readFileSync(environmentPath, 'utf8'));
const secretKeys = new Set([
    'email', 'adminemail', 'useremail', 'secondaryuseremail',
    'password', 'adminpassword', 'userpassword', 'secondaryuserpassword',
    'matkhau', 'confirmmatkhau',
    'token', 'admintoken', 'usertoken', 'secondaryusertoken',
    'authorization', 'sodienthoai', 'sdt', 'hoten', 'hotennguoinhan',
    'diachi', 'diachichitiet', 'emailuser'
]);

function applyLocalCredentials() {
    const overrides = {
        adminEmail: process.env.ANHMEN_ADMIN_EMAIL,
        adminPassword: process.env.ANHMEN_ADMIN_PASSWORD,
        userEmail: process.env.ANHMEN_USER_EMAIL,
        userPassword: process.env.ANHMEN_USER_PASSWORD,
        secondaryUserEmail: process.env.ANHMEN_SECONDARY_USER_EMAIL,
        secondaryUserPassword: process.env.ANHMEN_SECONDARY_USER_PASSWORD
    };

    for (const [key, value] of Object.entries(overrides)) {
        if (value) {
            const variable = environment.values.find(entry => entry.key === key);
            if (variable) variable.value = value;
        }
    }
}

function applyRunOverrides() {
    if (process.env.ANHMEN_RUN_MUTATING_TESTS !== 'true') return;
    const variable = environment.values.find(entry => entry.key === 'runMutatingTests');
    if (variable) variable.value = 'true';
}

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function sanitize(value, key = '') {
    if (secretKeys.has(key.toLowerCase())) return '[Đã ẩn]';
    if (Array.isArray(value)) return value.map(entry => sanitize(entry));
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value).map(([childKey, childValue]) => [childKey, sanitize(childValue, childKey)])
        );
    }
    if (typeof value === 'string') {
        return value
            .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email ẩn]')
            .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[token ẩn]');
    }
    return value;
}

function responseBody(response) {
    if (!response || !response.stream) return null;
    const raw = Buffer.isBuffer(response.stream)
        ? response.stream.toString('utf8')
        : Buffer.from(response.stream).toString('utf8');
    if (!raw) return null;
    try {
        return sanitize(JSON.parse(raw));
    } catch {
        return sanitize(raw);
    }
}

function requestBody(request) {
    const raw = request && request.body && request.body.raw;
    if (!raw) return null;
    try {
        return sanitize(JSON.parse(raw));
    } catch {
        return sanitize(raw);
    }
}

function requestUrl(request) {
    return request && request.url ? request.url.toString() : '';
}

function collectCases(executions) {
    const byItemName = new Map(executions.map(execution => [execution.item.name, execution]));
    const cases = [];
    for (const folder of collection.item) {
        for (const item of folder.item) {
            const execution = byItemName.get(item.name);
            const assertions = execution && execution.assertions ? execution.assertions : [];
            const response = execution && execution.response;
            const failed = assertions.some(assertion => assertion.error && !assertion.skipped);
            const status = !execution ? 'skipped' : failed ? 'failed' : 'passed';
            const assertionNames = assertions.map(assertion => ({
                name: assertion.assertion,
                passed: !assertion.error && !assertion.skipped,
                skipped: Boolean(assertion.skipped),
                error: assertion.error && assertion.error.message
            }));
            const expected = assertionNames
                .map(assertion => assertion.name)
                .filter(name => /^HTTP status is \d+$/.test(name))
                .map(name => name.replace('HTTP status is ', 'HTTP '));
            cases.push({
                id: `TC-${String(cases.length + 1).padStart(3, '0')}`,
                folder: folder.name,
                name: item.name,
                status,
                method: execution && execution.request ? execution.request.method : item.request.method,
                url: execution ? requestUrl(execution.request) : item.request.url,
                expected: expected.length ? expected.join(', ') : 'Theo điều kiện chạy của collection',
                actual: response ? `${response.code} ${response.status}` : status === 'skipped' ? 'Chưa gửi request' : 'Không có response',
                responseTime: response ? response.responseTime : null,
                requestBody: requestBody(execution ? execution.request : item.request),
                responseBody: responseBody(response),
                assertions: assertionNames,
                skipReason: status === 'skipped' ? skippedReason(item, environment) : '',
                failure: execution && execution.error ? execution.error.message : ''
            });
        }
    }
    return cases;
}

function skippedReason(item, env) {
    const keys = env.values.reduce((result, value) => {
        result[value.key] = value.value;
        return result;
    }, {});
    if (item.name === 'Login Admin' && (!keys.adminEmail || !keys.adminPassword)) return 'Thiếu adminEmail/adminPassword trong environment.';
    if (item.name === 'Login Customer' && (!keys.userEmail || !keys.userPassword)) return 'Thiếu userEmail/userPassword trong environment.';
    if (item.name.includes('Secondary Customer') && (!keys.secondaryUserEmail || !keys.secondaryUserPassword)) return 'Không cấu hình tài khoản khách hàng phụ.';
    if (item.name.includes('data-driven coupon')) return 'Request này chỉ chạy khi cung cấp file CSV -d.';
    if (item.name.includes('unique test user') && keys.runMutatingTests !== 'true') return 'Ca ghi dữ liệu đang tắt; bật runMutatingTests=true nếu dùng DB test riêng.';
    const auth = item.request.auth && item.request.auth.bearer && item.request.auth.bearer[0];
    if (auth) {
        const tokenKey = auth.value.replace(/[{}]/g, '');
        if (!keys[tokenKey]) return `Chưa có token ${tokenKey}; cần đăng nhập thành công trước.`;
    }
    return 'Request chưa được thực thi trong lần chạy này.';
}

function summarize(cases, stats) {
    const counts = cases.reduce((result, testCase) => {
        result[testCase.status] += 1;
        return result;
    }, { passed: 0, failed: 0, skipped: 0 });
    const executed = cases.filter(testCase => testCase.status !== 'skipped');
    const average = executed.length
        ? Math.round(executed.reduce((sum, testCase) => sum + (testCase.responseTime || 0), 0) / executed.length)
        : 0;
    return {
        ...counts,
        total: cases.length,
        assertions: stats.assertions.total,
        failedAssertions: stats.assertions.failed,
        averageResponse: average,
        duration: stats.totalTime || 0,
        rate: executed.length ? Math.round(counts.passed * 100 / executed.length) : 0
    };
}

function renderReport(cases, summary) {
    const groups = [...new Set(cases.map(testCase => testCase.folder))];
    const coverageWarning = process.env.ANHMEN_CSV_COVERAGE_STATUS === 'partial'
        ? '<p><strong>Phạm vi chưa đầy đủ:</strong> Báo cáo phản ánh collection hiện tại, chưa ánh xạ đủ 102 ca trong CSV nguồn.</p>'
        : '';
    const caseCards = cases.map(testCase => {
        const assertionHtml = testCase.assertions.length
            ? testCase.assertions.map(assertion => `<li class="${assertion.passed ? 'check-pass' : assertion.skipped ? 'check-skip' : 'check-fail'}"><span>${assertion.passed ? '✓' : assertion.skipped ? '–' : '×'}</span><div><strong>${escapeHtml(assertion.name)}</strong>${assertion.error ? `<small>${escapeHtml(assertion.error)}</small>` : ''}</div></li>`).join('')
            : '<li class="muted">Không có assertion chạy.</li>';
        const requestJson = testCase.requestBody === null ? 'Không có request body.' : JSON.stringify(testCase.requestBody, null, 2);
        const responseJson = testCase.responseBody === null ? 'Không có response body.' : JSON.stringify(testCase.responseBody, null, 2);
        return `<article class="case-card" data-status="${testCase.status}" data-folder="${escapeHtml(testCase.folder)}" data-search="${escapeHtml(`${testCase.id} ${testCase.name} ${testCase.folder} ${testCase.url}`.toLowerCase())}">
  <button class="case-head" aria-expanded="false">
    <span class="case-id">${testCase.id}</span><span class="method">${escapeHtml(testCase.method)}</span>
    <span class="case-title"><strong>${escapeHtml(testCase.name)}</strong><small>${escapeHtml(testCase.folder)}</small></span>
    <span class="result ${testCase.status}">${testCase.status === 'passed' ? 'ĐẠT' : testCase.status === 'failed' ? 'LỖI' : 'BỎ QUA'}</span>
    <span class="chevron">⌄</span>
  </button>
  <div class="case-detail">
    <div class="detail-grid">
      <div><label>Endpoint</label><code>${escapeHtml(testCase.method)} ${escapeHtml(testCase.url)}</code></div>
      <div><label>Mong đợi</label><p>${escapeHtml(testCase.expected)}</p></div>
      <div><label>Kết quả</label><p>${escapeHtml(testCase.actual)}${testCase.responseTime === null ? '' : ` · ${testCase.responseTime} ms`}</p></div>
      ${testCase.skipReason ? `<div class="notice"><label>Lý do bỏ qua</label><p>${escapeHtml(testCase.skipReason)}</p></div>` : ''}
      ${testCase.failure ? `<div class="notice fail"><label>Lỗi chạy</label><p>${escapeHtml(testCase.failure)}</p></div>` : ''}
    </div>
    <div class="detail-columns">
      <section><h4>Request body</h4><pre>${escapeHtml(requestJson)}</pre></section>
      <section><h4>Response body <span class="privacy">Dữ liệu nhạy cảm đã ẩn</span></h4><pre>${escapeHtml(responseJson)}</pre></section>
    </div>
    <section class="assertion-list"><h4>Assertions (${testCase.assertions.length})</h4><ul>${assertionHtml}</ul></section>
  </div>
</article>`;
    }).join('\n');
    const groupRows = groups.map(group => {
        const members = cases.filter(testCase => testCase.folder === group);
        const passed = members.filter(testCase => testCase.status === 'passed').length;
        const failed = members.filter(testCase => testCase.status === 'failed').length;
        const skipped = members.filter(testCase => testCase.status === 'skipped').length;
        const width = members.length ? Math.round((passed + failed) * 100 / members.length) : 0;
        return `<div class="module-row"><div class="module-name"><strong>${escapeHtml(group)}</strong><span>${passed} đạt · ${failed} lỗi · ${skipped} bỏ qua</span></div><div class="module-track"><i style="width:${width}%"></i></div></div>`;
    }).join('');
    const runDate = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

    return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Báo cáo kiểm thử API Anh Men</title>
<style>
:root{color-scheme:light;--ink:#172b4d;--muted:#667085;--line:#e4e9f0;--blue:#315ee8;--green:#10875d;--red:#d92d20;--amber:#b54708;--bg:#f4f7fb}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 "Segoe UI",Arial,sans-serif}
.hero{background:linear-gradient(120deg,#142b56,#315ee8);color:#fff;padding:36px max(24px,calc((100vw - 1200px)/2)) 32px}.hero h1{font-size:30px;margin:4px 0}.hero p{margin:5px 0;color:#dbe5ff}.eyebrow{text-transform:uppercase;letter-spacing:.13em;font-size:11px;font-weight:700;color:#9fb8ff}
main{max-width:1200px;margin:24px auto;padding:0 20px}.summary{display:grid;grid-template-columns:repeat(5,1fr);gap:14px;margin-bottom:18px}.metric,.panel{background:#fff;border:1px solid var(--line);border-radius:14px;box-shadow:0 4px 16px #18315308}.metric{padding:18px}.metric span{display:block;color:var(--muted);font-size:12px}.metric strong{display:block;font-size:27px;margin-top:5px}.metric.good strong{color:var(--green)}.metric.bad strong{color:var(--red)}.metric.skip strong{color:var(--amber)}
.panels{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:22px}.panel{padding:20px}.panel h2{font-size:16px;margin:0 0 14px}.donut-wrap{display:flex;align-items:center;gap:20px}.donut{width:112px;height:112px;border-radius:50%;display:grid;place-items:center;background:conic-gradient(var(--green) calc(var(--rate)*1%),#e9edf4 0);position:relative;flex:none}.donut:before{content:"";position:absolute;inset:10px;background:#fff;border-radius:50%}.donut b{position:relative;font-size:23px}.legend{display:grid;gap:7px;color:var(--muted)}.dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:7px}.module-row{display:grid;grid-template-columns:210px 1fr;gap:12px;align-items:center;margin:10px 0}.module-name strong,.module-name span{display:block}.module-name{font-size:12px}.module-name span{color:var(--muted);font-size:11px}.module-track{height:8px;background:#edf0f5;border-radius:99px;overflow:hidden}.module-track i{height:100%;display:block;background:linear-gradient(90deg,#24a474,#55c394);border-radius:99px}
.tests-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:20px 0 12px}.tests-head h2{margin:0;font-size:20px}.search{width:min(360px,100%);padding:10px 13px;border:1px solid #d5dce7;border-radius:9px;font:inherit}.filters{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}.filter{border:1px solid #d8deea;background:#fff;color:var(--muted);padding:8px 13px;border-radius:999px;cursor:pointer;font:inherit}.filter.active{background:#e8efff;border-color:#aec1ff;color:#254bc5;font-weight:700}
.case-card{background:#fff;border:1px solid var(--line);border-radius:12px;margin:9px 0;overflow:hidden}.case-head{width:100%;display:flex;align-items:center;gap:12px;text-align:left;background:#fff;border:0;padding:13px 15px;cursor:pointer;color:inherit;font:inherit}.case-head:hover{background:#fafbfe}.case-id{font-size:11px;color:var(--muted);font-weight:700;min-width:52px}.method{font:700 10px ui-monospace,monospace;background:#edf2ff;color:#315ee8;padding:4px 7px;border-radius:5px}.case-title{flex:1;min-width:0}.case-title strong,.case-title small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.case-title small{font-size:11px;color:var(--muted);margin-top:2px}.result{font-size:10px;font-weight:800;letter-spacing:.04em;border-radius:999px;padding:5px 9px}.result.passed{background:#e6f6ef;color:var(--green)}.result.failed{background:#feeceb;color:var(--red)}.result.skipped{background:#fff3df;color:var(--amber)}.chevron{color:#8a94a6;transition:transform .2s}.case-card.open .chevron{transform:rotate(180deg)}.case-detail{display:none;border-top:1px solid var(--line);padding:17px}.case-card.open .case-detail{display:block}
.detail-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}.detail-grid label{display:block;font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);font-weight:700;margin-bottom:4px}.detail-grid p{margin:0}.detail-grid code{font-size:12px;overflow-wrap:anywhere}.notice{background:#fff7e8;border:1px solid #f4d18e;padding:10px 12px;border-radius:8px}.notice.fail{background:#fff1f0;border-color:#f5b5af}.notice p{font-size:12px}
.detail-columns{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:18px}.detail-columns h4,.assertion-list h4{font-size:12px;margin:0 0 8px;display:flex;justify-content:space-between;align-items:center}.detail-columns pre{margin:0;background:#111b2c;color:#dce7ff;border-radius:9px;padding:13px;overflow:auto;max-height:300px;font:11px/1.55 ui-monospace,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}.privacy{font-size:10px;color:var(--muted);font-weight:400}.assertion-list{margin-top:17px}.assertion-list ul{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:1fr 1fr;gap:7px}.assertion-list li{display:flex;gap:9px;background:#f7f9fc;padding:9px 11px;border-radius:8px;font-size:12px}.assertion-list li>span{font-weight:800}.check-pass>span{color:var(--green)}.check-fail>span{color:var(--red)}.check-skip>span,.muted{color:var(--muted)}.assertion-list small{display:block;color:var(--red);margin-top:3px;overflow-wrap:anywhere}
.empty{display:none;text-align:center;padding:35px;color:var(--muted)}footer{text-align:center;color:var(--muted);font-size:11px;padding:20px}.hidden{display:none!important}
@media(max-width:850px){.summary{grid-template-columns:repeat(3,1fr)}.panels{grid-template-columns:1fr}.module-row{grid-template-columns:180px 1fr}}
@media(max-width:600px){.hero{padding:25px 20px}.hero h1{font-size:23px}main{padding:0 12px}.summary{grid-template-columns:repeat(2,1fr);gap:8px}.metric{padding:13px}.metric strong{font-size:22px}.tests-head{align-items:flex-start;flex-direction:column}.search{width:100%}.case-head{gap:7px;padding:11px 9px}.case-id{min-width:42px;font-size:10px}.method{font-size:9px}.result{font-size:9px;padding:4px 6px}.case-title strong{font-size:12px}.detail-grid,.detail-columns,.assertion-list ul{grid-template-columns:1fr}.module-row{grid-template-columns:1fr}.module-track{margin-bottom:8px}}
@media print{body{background:#fff}.hero{background:#fff;color:var(--ink);padding:16px 0}.hero p{color:var(--muted)}main{max-width:none;padding:0}.panels,.summary{break-inside:avoid}.case-detail{display:block!important}.case-card{break-inside:avoid}.filters,.search{display:none}.case-head{padding:8px}.detail-columns pre{max-height:none;white-space:pre-wrap}}
</style></head>
<body><header class="hero"><div class="eyebrow">Newman · API quality report</div><h1>Báo cáo kiểm thử API — Anh Men Store</h1><p>${escapeHtml(runDate)} · Backend: ${escapeHtml(environment.values.find(value => value.key === 'baseUrl').value)} · ${summary.total} testcase</p>${coverageWarning}</header>
<main>
<section class="summary">
  <div class="metric"><span>Tổng testcase</span><strong>${summary.total}</strong></div>
  <div class="metric good"><span>Đạt</span><strong>${summary.passed}</strong></div>
  <div class="metric bad"><span>Lỗi</span><strong>${summary.failed}</strong></div>
  <div class="metric skip"><span>Bỏ qua</span><strong>${summary.skipped}</strong></div>
  <div class="metric"><span>Assertions đạt / thời gian TB</span><strong>${summary.assertions - summary.failedAssertions}<small style="font-size:12px;color:#667085"> / ${summary.averageResponse} ms</small></strong></div>
</section>
<section class="panels">
  <div class="panel"><h2>Tỷ lệ đạt trong testcase đã chạy</h2><div class="donut-wrap"><div class="donut" style="--rate:${summary.rate}"><b>${summary.rate}%</b></div><div class="legend"><span><i class="dot" style="background:#10875d"></i>${summary.passed} testcase đạt</span><span><i class="dot" style="background:#d92d20"></i>${summary.failed} testcase lỗi</span><span><i class="dot" style="background:#b54708"></i>${summary.skipped} testcase bỏ qua</span><span>Assertions: ${summary.assertions - summary.failedAssertions}/${summary.assertions} đạt</span></div></div></div>
  <div class="panel"><h2>Kết quả theo module</h2>${groupRows}</div>
</section>
<div class="tests-head"><h2>Chi tiết từng testcase</h2><input class="search" id="search" type="search" placeholder="Tìm mã TC, testcase, endpoint..."></div>
<div class="filters"><button class="filter active" data-filter="all">Tất cả (${summary.total})</button><button class="filter" data-filter="passed">Đạt (${summary.passed})</button><button class="filter" data-filter="failed">Lỗi (${summary.failed})</button><button class="filter" data-filter="skipped">Bỏ qua (${summary.skipped})</button></div>
<div id="case-list">${caseCards}</div><div class="empty" id="empty">Không tìm thấy testcase phù hợp.</div>
<footer>Phát sinh bởi Newman · Thông tin email, token, mật khẩu, tên và địa chỉ được ẩn khỏi báo cáo.</footer></main>
<script>
const cards=[...document.querySelectorAll('.case-card')];let activeFilter='all';const search=document.querySelector('#search');
document.querySelectorAll('.filter').forEach(button=>button.addEventListener('click',()=>{document.querySelector('.filter.active').classList.remove('active');button.classList.add('active');activeFilter=button.dataset.filter;applyFilter()}));
search.addEventListener('input',applyFilter);
function applyFilter(){const term=search.value.toLowerCase();let visible=0;cards.forEach(card=>{const show=(activeFilter==='all'||card.dataset.status===activeFilter)&&card.dataset.search.includes(term);card.classList.toggle('hidden',!show);if(show)visible++});document.querySelector('#empty').style.display=visible?'none':'block'}
document.querySelectorAll('.case-head').forEach(button=>button.addEventListener('click',()=>{const card=button.closest('.case-card');card.classList.toggle('open');button.setAttribute('aria-expanded',card.classList.contains('open'))}));
</script></body></html>`;
}

function writeReport(summary) {
    const cases = collectCases(summary.run.executions);
    const totals = summarize(cases, summary.run.stats);
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, renderReport(cases, totals), 'utf8');
    console.log(`\nHTML report: ${reportPath}`);
    console.log(`Testcases: ${totals.total} | Passed: ${totals.passed} | Failed: ${totals.failed} | Skipped: ${totals.skipped} | Assertions failed: ${totals.failedAssertions}`);
    if (totals.failed > 0) process.exitCode = 1;
}

applyLocalCredentials();
applyRunOverrides();
newman.run({
    collection,
    environment,
    reporters: ['cli'],
    timeoutRequest: 15000
}, (error, summary) => {
    if (error) {
        console.error(`Newman failed: ${error.message}`);
        process.exitCode = 1;
        return;
    }
    writeReport(summary);
});

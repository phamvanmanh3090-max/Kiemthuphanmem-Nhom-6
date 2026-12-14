const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const root = path.resolve(__dirname, '..');
const host = '127.0.0.1';
const port = Number(process.env.TEST_REPORT_PORT || 4173);
const reportPath = path.join(root, 'reports', 'white-box-test-report.html');
const coverageReportRoot = path.join(root, 'coverage', 'lcov-report');
const jestPath = path.join(root, 'node_modules', 'jest', 'bin', 'jest.js');
let isRunning = false;

function sendJson(res, statusCode, data) {
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
    });
    res.end(JSON.stringify(data));
}

function coveragePercent(coverageMap, type) {
    let total = 0;
    let covered = 0;

    Object.values(coverageMap).forEach((fileCoverage) => {
        const counts = fileCoverage[type];
        if (!counts) return;
        const values = type === 'b' ? Object.values(counts).flat() : Object.values(counts);
        total += values.length;
        covered += values.filter((count) => count > 0).length;
    });

    return total === 0 ? 100 : Number(((covered / total) * 100).toFixed(2));
}

function runTests() {
    return new Promise((resolve, reject) => {
        const resultPath = path.join(os.tmpdir(), `white-box-jest-${process.pid}-${Date.now()}.json`);
        const coveragePath = path.join(root, 'coverage');
        const startedAt = Date.now();
        const args = [
            jestPath,
            '--coverage',
            '--verbose',
            '--runInBand',
            '--json',
            `--outputFile=${resultPath}`,
            '--coverageReporters=text',
            '--coverageReporters=json',
            '--coverageReporters=html',
            `--coverageDirectory=${coveragePath}`
        ];
        let output = '';
        let outputTruncated = false;

        const appendOutput = (chunk) => {
            const text = chunk.toString();
            const remaining = 120000 - output.length;
            if (remaining > 0) output += text.slice(0, remaining);
            if (text.length > remaining) outputTruncated = true;
        };

        const child = spawn(process.execPath, args, {
            cwd: root,
            windowsHide: true,
            shell: false
        });

        child.stdout.on('data', appendOutput);
        child.stderr.on('data', appendOutput);
        child.on('error', (error) => {
            reject(error);
        });
        child.on('close', (exitCode) => {
            try {
                if (!fs.existsSync(resultPath)) {
                    throw new Error(`Jest did not write its result file. Exit code: ${exitCode}`);
                }

                const result = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
                const coverageFile = path.join(coveragePath, 'coverage-final.json');
                if (!fs.existsSync(coverageFile) || fs.statSync(coverageFile).mtimeMs < startedAt) {
                    throw new Error('Jest completed without writing a fresh coverage/coverage-final.json');
                }

                const coverageMap = JSON.parse(fs.readFileSync(coverageFile, 'utf8'));
                const suites = (result.testResults || []).map((suite) => {
                    const assertions = suite.assertionResults || [];
                    const countStatus = (status) => assertions.filter((test) => test.status === status).length;
                    return {
                        file: path.relative(root, suite.name).split(path.sep).join('/'),
                        status: suite.status,
                        passed: typeof suite.numPassingTests === 'number' ? suite.numPassingTests : countStatus('passed'),
                        failed: typeof suite.numFailingTests === 'number' ? suite.numFailingTests : countStatus('failed'),
                        pending: typeof suite.numPendingTests === 'number'
                            ? suite.numPendingTests
                            : assertions.filter((test) => ['pending', 'skipped', 'todo'].includes(test.status)).length,
                        failures: assertions
                            .filter((test) => test.status === 'failed')
                            .map((test) => ({
                            title: test.fullName || test.title,
                            message: (test.failureMessages || []).join('\n')
                            }))
                    };
                });

                resolve({
                    success: exitCode === 0 && result.success === true,
                    completedAt: new Date().toISOString(),
                    exitCode,
                    tests: {
                        total: result.numTotalTests || 0,
                        passed: result.numPassedTests || 0,
                        failed: result.numFailedTests || 0,
                        pending: result.numPendingTests || 0
                    },
                    suiteTotals: {
                        total: result.numTotalTestSuites || suites.length,
                        passed: result.numPassedTestSuites || 0,
                        failed: result.numFailedTestSuites || 0
                    },
                    suites,
                    coverage: {
                        statements: coveragePercent(coverageMap, 's'),
                        branches: coveragePercent(coverageMap, 'b'),
                        functions: coveragePercent(coverageMap, 'f')
                    },
                    output: outputTruncated ? `${output}\n[Output truncated]` : output
                });
            } catch (error) {
                reject(error);
            } finally {
                if (fs.existsSync(resultPath)) fs.unlinkSync(resultPath);
            }
        });
    });
}

const server = http.createServer(async (req, res) => {
    const requestUrl = new URL(req.url, `http://${host}:${port}`);

    if (req.method === 'GET' && requestUrl.pathname === '/') {
        if (!fs.existsSync(reportPath)) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('White-box test report not found.');
            return;
        }

        res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer'
        });
        fs.createReadStream(reportPath).pipe(res);
        return;
    }

    if (req.method === 'GET' && requestUrl.pathname.startsWith('/coverage/lcov-report/')) {
        let relativePath;
        try {
            relativePath = decodeURIComponent(requestUrl.pathname.slice('/coverage/lcov-report/'.length));
        } catch (error) {
            res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Invalid coverage report path.');
            return;
        }

        const filePath = path.resolve(coverageReportRoot, relativePath);
        if (!filePath.startsWith(`${coverageReportRoot}${path.sep}`) ||
            !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Coverage report file not found.');
            return;
        }

        const types = {
            '.css': 'text/css; charset=utf-8',
            '.gif': 'image/gif',
            '.html': 'text/html; charset=utf-8',
            '.js': 'text/javascript; charset=utf-8',
            '.json': 'application/json; charset=utf-8',
            '.png': 'image/png',
            '.svg': 'image/svg+xml'
        };
        res.writeHead(200, {
            'Content-Type': types[path.extname(filePath)] || 'application/octet-stream',
            'X-Content-Type-Options': 'nosniff'
        });
        fs.createReadStream(filePath).pipe(res);
        return;
    }

    if (req.method === 'POST' && requestUrl.pathname === '/api/run-tests') {
        const expectedOrigin = `http://${host}:${port}`;
        if (req.headers.origin !== expectedOrigin || req.headers.host !== `${host}:${port}`) {
            sendJson(res, 403, { error: 'Request must originate from the local test report page.' });
            return;
        }

        if (isRunning) {
            sendJson(res, 409, { error: 'A test run is already in progress.' });
            return;
        }

        isRunning = true;
        try {
            const result = await runTests();
            sendJson(res, 200, result);
        } catch (error) {
            sendJson(res, 500, { error: error.message || 'Unable to run Jest.' });
        } finally {
            isRunning = false;
        }
        return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found.');
});

server.on('error', (error) => {
    console.error(`Unable to start local test report server: ${error.message}`);
    process.exitCode = 1;
});

server.listen(port, host, () => {
    console.log(`White-box test report: http://${host}:${port}/`);
    console.log('The run-tests endpoint is restricted to this local report origin.');
    console.log('Press Ctrl+C to stop the server.');
});

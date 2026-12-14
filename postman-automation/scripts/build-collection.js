const fs = require('node:fs');
const path = require('node:path');

const collectionPath = path.join(__dirname, '..', 'collections', 'AnhMen_API_Automation.postman_collection.json');

const testScript = (status, assertions = '') => [
    `pm.test('HTTP status is ${status}', function () {`,
    `    pm.response.to.have.status(${status});`,
    '});',
    "pm.test('Response time is below 5000ms', function () {",
    '    pm.expect(pm.response.responseTime).to.be.below(5000);',
    '});',
    assertions
].filter(Boolean).join('\n');

const jsonObject = "pm.test('Response is a JSON object', function () { pm.expect(pm.response.json()).to.be.an('object'); });";
const jsonArray = "pm.test('Response is a JSON array', function () { pm.expect(pm.response.json()).to.be.an('array'); });";
const tokenAssertion = [
    "pm.test('Login returns a JWT and user role', function () {",
    '    const body = pm.response.json();',
    "    pm.expect(body.token).to.be.a('string').and.not.empty;",
    "    pm.expect(body.user).to.be.an('object');",
    "    pm.expect(body.user.role).to.be.a('string');",
    '});'
].join('\n');

function event(type, source) {
    if (!source) return [];
    return [{
        listen: type,
        script: {
            type: 'text/javascript',
            exec: source.split('\n')
        }
    }];
}

function makeRequest(name, method, route, options = {}) {
    const hasBody = options.body !== undefined || options.rawBody !== undefined;
    const request = {
        method,
        header: hasBody ? [{ key: 'Content-Type', value: 'application/json' }] : [],
        url: `{{baseUrl}}${route}`
    };

    if (options.auth) {
        request.auth = {
            type: 'bearer',
            bearer: [{ key: 'token', value: `{{${options.auth}}}`, type: 'string' }]
        };
    } else {
        request.auth = { type: 'noauth' };
    }

    if (hasBody) {
        request.body = {
            mode: 'raw',
            raw: options.rawBody || JSON.stringify(options.body, null, 2),
            options: { raw: { language: 'json' } }
        };
    }

    const preRequest = options.skipIf ? [
        `if (${options.skipIf}) {`,
        '    pm.execution.skipRequest();',
        '}'
    ].join('\n') : '';
    const preRequestScript = [preRequest, options.preRequest].filter(Boolean).join('\n');

    return {
        name,
        request,
        event: [
            ...event('prerequest', preRequestScript),
            ...event('test', options.tests || testScript(200, jsonObject))
        ]
    };
}

const skipAdminLogin = "!pm.environment.get('adminEmail') || !pm.environment.get('adminPassword')";
const skipUserLogin = "!pm.environment.get('userEmail') || !pm.environment.get('userPassword')";
const skipSecondaryLogin = "!pm.environment.get('secondaryUserEmail') || !pm.environment.get('secondaryUserPassword')";
const skipAdmin = "!pm.environment.get('adminToken')";
const skipUser = "!pm.environment.get('userToken')";
const authorizationError = "pm.test('Authorization error message is returned', function () { pm.expect(pm.response.json()).to.have.property('message'); });";
const missingTokenTests = testScript(401, "pm.test('Missing token is rejected', function () { pm.expect(pm.response.json().message).to.be.a('string'); });");
const invalidTokenTests = testScript(400, "pm.test('Invalid token is rejected before route handling', function () { pm.expect(pm.response.json().message).to.include('Token không hợp lệ'); });");

const folders = [
    {
        name: '00_Setup_Tokens',
        item: [
            makeRequest('Login Admin', 'POST', '/api/auth/login', {
                body: { Email: '{{adminEmail}}', MatKhau: '{{adminPassword}}' },
                skipIf: skipAdminLogin,
                tests: testScript(200, `${tokenAssertion}\npm.test('Admin account receives the Admin role', function () { pm.expect(pm.response.json().user.role).to.equal('Admin'); });\nif (pm.response.code === 200) { pm.environment.set('adminToken', pm.response.json().token); }`)
            }),
            makeRequest('Login Customer', 'POST', '/api/auth/login', {
                body: { Email: '{{userEmail}}', MatKhau: '{{userPassword}}' },
                skipIf: skipUserLogin,
                tests: testScript(200, `${tokenAssertion}\npm.test('Customer account is not an Admin', function () { pm.expect(pm.response.json().user.role).to.not.equal('Admin'); });\nif (pm.response.code === 200) { pm.environment.set('userToken', pm.response.json().token); }`)
            }),
            makeRequest('Login Secondary Customer (optional)', 'POST', '/api/auth/login', {
                body: { Email: '{{secondaryUserEmail}}', MatKhau: '{{secondaryUserPassword}}' },
                skipIf: skipSecondaryLogin,
                tests: testScript(200, `${tokenAssertion}\npm.test('Secondary account is not an Admin', function () { pm.expect(pm.response.json().user.role).to.not.equal('Admin'); });\nif (pm.response.code === 200) { pm.environment.set('secondaryUserToken', pm.response.json().token); }`)
            })
        ]
    },
    {
        name: '01_Auth_Register_Login',
        item: [
            makeRequest('Register rejects missing fields', 'POST', '/api/auth/register', {
                body: { HoTen: 'Automation Test' },
                tests: testScript(400, "pm.test('Validation message is returned', function () { pm.expect(pm.response.json().message).to.include('đầy đủ thông tin'); });")
            }),
            makeRequest('Register rejects invalid email', 'POST', '/api/auth/register', {
                body: { HoTen: 'Automation Test', Email: 'invalid-email', SoDienThoai: '0987654321', MatKhau: 'Test@123', ConfirmMatKhau: 'Test@123' },
                tests: testScript(400, "pm.test('Email format is validated', function () { pm.expect(pm.response.json().message).to.include('Email không đúng định dạng'); });")
            }),
            makeRequest('Register rejects weak password', 'POST', '/api/auth/register', {
                body: { HoTen: 'Automation Test', Email: 'weak@example.com', SoDienThoai: '0987654321', MatKhau: '123', ConfirmMatKhau: '123' },
                tests: testScript(400, "pm.test('Password complexity is validated', function () { pm.expect(pm.response.json().message).to.include('Mật khẩu phải ít nhất'); });")
            }),
            makeRequest('Register rejects mismatched passwords', 'POST', '/api/auth/register', {
                body: { HoTen: 'Automation Test', Email: 'mismatch@example.com', SoDienThoai: '0987654321', MatKhau: 'Test@123', ConfirmMatKhau: 'Other@123' },
                tests: testScript(400, "pm.test('Password confirmation is validated', function () { pm.expect(pm.response.json().message).to.include('không khớp'); });")
            }),
            makeRequest('Login rejects invalid email format', 'POST', '/api/auth/login', {
                body: { Email: 'invalid-email', MatKhau: 'Test@123' },
                tests: testScript(400, "pm.test('Login validates email format', function () { pm.expect(pm.response.json().message).to.include('Email không đúng định dạng'); });")
            }),
            makeRequest('Register creates a unique test user (opt-in)', 'POST', '/api/auth/register', {
                body: { HoTen: 'Automation Test User', Email: '{{registrationEmail}}', SoDienThoai: '0987654321', MatKhau: 'Test@123', ConfirmMatKhau: 'Test@123' },
                skipIf: "pm.environment.get('runMutatingTests') !== 'true'",
                preRequest: "pm.environment.set('registrationEmail', 'auto_user_' + pm.variables.replaceIn('{{$guid}}') + '@example.com');",
                tests: testScript(201, "pm.test('Registration returns a user id', function () { pm.expect(pm.response.json().userId).to.be.a('number'); });")
            })
        ]
    },
    {
        name: '02_Product_Catalog',
        item: [
            makeRequest('Get product master data', 'GET', '/api/products/master-data', {
                tests: testScript(200, "pm.test('Master data contains categories, colors, and sizes', function () { const body = pm.response.json(); pm.expect(body.categories).to.be.an('array'); pm.expect(body.colors).to.be.an('array'); pm.expect(body.sizes).to.be.an('array'); });")
            }),
            makeRequest('List product categories', 'GET', '/api/products/categories', { tests: testScript(200, jsonArray) }),
            makeRequest('List products', 'GET', '/api/products', {
                tests: testScript(200, `pm.test('Product list is an array', function () { const body = pm.response.json(); pm.expect(body).to.be.an('array'); if (body.length > 0) { pm.environment.set('productId', body[0].MaSP); } });`)
            }),
            makeRequest('Get product detail', 'GET', '/api/products/{{productId}}', {
                tests: testScript(200, `pm.test('Product detail includes variants', function () { const body = pm.response.json(); pm.expect(body).to.be.an('object'); pm.expect(body.variants).to.be.an('array'); if (body.variants.length > 0) { pm.environment.set('variantId', body.variants[0].variantId); } });`)
            }),
            makeRequest('Get variants by ids', 'POST', '/api/products/variants', {
                rawBody: '{\n  "ids": [{{variantId}}]\n}',
                tests: testScript(200, jsonArray)
            })
        ]
    },
    {
        name: '03_Product_Admin',
        item: [
            makeRequest('Admin product list requires token', 'GET', '/api/admin/products', {
                tests: testScript(401, authorizationError)
            }),
            makeRequest('Admin can list products', 'GET', '/api/admin/products', {
                auth: 'adminToken', skipIf: skipAdmin, tests: testScript(200, jsonObject)
            }),
            makeRequest('Secondary customer cannot access admin products', 'GET', '/api/admin/products', {
                auth: 'secondaryUserToken', skipIf: "!pm.environment.get('secondaryUserToken')",
                tests: testScript(403, authorizationError)
            }),
            makeRequest('Create product rejects missing required fields', 'POST', '/api/admin/products', {
                auth: 'adminToken', skipIf: skipAdmin, body: {},
                tests: testScript(400, "pm.test('Product validation is returned', function () { pm.expect(pm.response.json().message).to.include('Tên sản phẩm'); });")
            })
        ]
    },
    {
        name: '04_Shopping_Cart',
        item: [
            makeRequest('Cart requires token', 'GET', '/api/cart', { tests: testScript(401, authorizationError) }),
            makeRequest('Get customer cart', 'GET', '/api/cart', {
                auth: 'userToken', skipIf: skipUser, tests: testScript(200, jsonArray)
            })
        ]
    },
    {
        name: '05_Checkout_And_Coupon',
        item: [
            makeRequest('Coupon check rejects missing input', 'POST', '/api/orders/check-coupon', {
                body: {},
                tests: testScript(400, "pm.test('Missing coupon fields are reported', function () { pm.expect(pm.response.json().success).to.equal(false); });")
            }),
            makeRequest('Coupon check returns failure for unknown code', 'POST', '/api/orders/check-coupon', {
                body: { code: 'NEWMAN_MISSING_2026', totalOrderValue: 500000 },
                tests: testScript(200, "pm.test('Unknown coupon is not accepted', function () { const body = pm.response.json(); pm.expect(body.success).to.equal(false); pm.expect(body.message).to.include('không tồn tại'); });")
            }),
            makeRequest('Data-driven coupon cases (run with coupon_cases.csv)', 'POST', '/api/orders/check-coupon', {
                body: { code: '{{code}}', totalOrderValue: '{{totalOrderValue}}' },
                skipIf: "pm.iterationData.get('expectedSuccess') === undefined",
                tests: testScript(200, "pm.test('Coupon result matches data row', function () { const body = pm.response.json(); pm.expect(body.success).to.equal(String(pm.iterationData.get('expectedSuccess')) === 'true'); });")
            }),
            makeRequest('Create order requires token', 'POST', '/api/orders', {
                body: {},
                tests: testScript(401, authorizationError)
            }),
            makeRequest('Create order rejects empty selection', 'POST', '/api/orders', {
                auth: 'userToken', skipIf: skipUser,
                body: { hoTen: 'Automation', diaChi: 'Test address', soDienThoai: '0987654321', phuongThucTT: 'COD', listItems: [] },
                tests: testScript(500, "pm.test('Empty order selection is rejected', function () { pm.expect(pm.response.json().message).to.include('Không có sản phẩm nào được chọn'); });")
            })
        ]
    },
    {
        name: '06_User_Profile',
        item: [
            makeRequest('Profile requires token', 'GET', '/api/user/profile', { tests: testScript(401, authorizationError) }),
            makeRequest('Get customer profile', 'GET', '/api/user/profile', {
                auth: 'userToken', skipIf: skipUser,
                tests: testScript(200, "pm.test('Profile has user and address data', function () { const body = pm.response.json(); pm.expect(body.user).to.be.an('object'); pm.expect(body.addresses).to.be.an('array'); });")
            })
        ]
    },
    {
        name: '07_Address_Book',
        item: [
            makeRequest('Add address requires token', 'POST', '/api/user/address', {
                body: {},
                tests: testScript(401, authorizationError)
            }),
            makeRequest('List addresses through customer profile', 'GET', '/api/user/profile', {
                auth: 'userToken', skipIf: skipUser,
                tests: testScript(200, "pm.test('Address book is returned as an array', function () { pm.expect(pm.response.json().addresses).to.be.an('array'); });")
            })
        ]
    },
    {
        name: '08_User_Orders',
        item: [
            makeRequest('Order history requires token', 'GET', '/api/user/orders', { tests: testScript(401, authorizationError) }),
            makeRequest('Get customer order history', 'GET', '/api/user/orders', {
                auth: 'userToken', skipIf: skipUser, tests: testScript(200, jsonArray)
            })
        ]
    },
    {
        name: '09_Admin_Orders',
        item: [
            makeRequest('Admin order list requires token', 'GET', '/api/admin/orders', { tests: testScript(401, authorizationError) }),
            makeRequest('Admin can list orders', 'GET', '/api/admin/orders', {
                auth: 'adminToken', skipIf: skipAdmin, tests: testScript(200, jsonArray)
            })
        ]
    },
    {
        name: '10_Coupon_Reports_Reviews',
        item: [
            makeRequest('Admin can list coupons', 'GET', '/api/admin/coupons', {
                auth: 'adminToken', skipIf: skipAdmin,
                tests: testScript(200, "pm.test('Coupon response contains success and data', function () { const body = pm.response.json(); pm.expect(body.success).to.equal(true); pm.expect(body.data).to.be.an('array'); });")
            }),
            makeRequest('Admin can query revenue report', 'GET', '/api/admin/reports/revenue?type=month', {
                auth: 'adminToken', skipIf: skipAdmin, tests: testScript(200, jsonObject)
            }),
            makeRequest('Admin can query order details report', 'GET', '/api/admin/reports/order-details?type=month', {
                auth: 'adminToken', skipIf: skipAdmin, tests: testScript(200, jsonObject)
            }),
            makeRequest('List reviews for product', 'GET', '/api/reviews/{{productId}}', { tests: testScript(200, jsonArray) }),
            makeRequest('Creating a review requires token', 'POST', '/api/reviews', {
                body: { productId: 1, soSao: 5, binhLuan: 'Automation test' },
                tests: testScript(401, authorizationError)
            })
        ]
    }
];

const protectedEndpoints = [
    { folder: '04_Shopping_Cart', method: 'GET', path: '/api/cart', name: 'Get cart' },
    { folder: '04_Shopping_Cart', method: 'POST', path: '/api/cart/add', name: 'Add cart item', body: {} },
    { folder: '04_Shopping_Cart', method: 'POST', path: '/api/cart/merge', name: 'Merge guest cart', body: {} },
    { folder: '04_Shopping_Cart', method: 'PUT', path: '/api/cart/update', name: 'Update cart item', body: {} },
    { folder: '04_Shopping_Cart', method: 'DELETE', path: '/api/cart/999999', name: 'Remove cart item' },
    { folder: '05_Checkout_And_Coupon', method: 'POST', path: '/api/orders', name: 'Create order', body: {} },
    { folder: '06_User_Profile', method: 'GET', path: '/api/user/profile', name: 'Read profile' },
    { folder: '07_Address_Book', method: 'POST', path: '/api/user/address', name: 'Add address', body: {} },
    { folder: '07_Address_Book', method: 'PUT', path: '/api/user/address/default/999999', name: 'Set default address' },
    { folder: '07_Address_Book', method: 'DELETE', path: '/api/user/address/999999', name: 'Delete address' },
    { folder: '08_User_Orders', method: 'GET', path: '/api/user/orders', name: 'Read order history' },
    { folder: '06_User_Profile', method: 'PUT', path: '/api/user/profile', name: 'Update profile', body: {} },
    { folder: '08_User_Orders', method: 'PUT', path: '/api/user/orders/999999/cancel', name: 'Cancel order' },
    { folder: '06_User_Profile', method: 'PUT', path: '/api/user/change-password', name: 'Change password', body: {} },
    { folder: '10_Coupon_Reports_Reviews', method: 'POST', path: '/api/reviews', name: 'Create review', body: {} },
    { folder: '09_Admin_Orders', method: 'GET', path: '/api/admin/orders', name: 'Read admin orders' },
    { folder: '09_Admin_Orders', method: 'PUT', path: '/api/admin/orders/999999', name: 'Update order status', body: {} },
    { folder: '03_Product_Admin', method: 'GET', path: '/api/admin/products', name: 'Read admin products' },
    { folder: '03_Product_Admin', method: 'GET', path: '/api/admin/products/999999', name: 'Read admin product detail' },
    { folder: '03_Product_Admin', method: 'POST', path: '/api/admin/products', name: 'Create admin product', body: {} },
    { folder: '03_Product_Admin', method: 'PUT', path: '/api/admin/products/999999', name: 'Update admin product', body: {} },
    { folder: '03_Product_Admin', method: 'DELETE', path: '/api/admin/products/999999', name: 'Soft-delete admin product' },
    { folder: '03_Product_Admin', method: 'DELETE', path: '/api/admin/products/999999/hard', name: 'Hard-delete admin product' },
    { folder: '10_Coupon_Reports_Reviews', method: 'GET', path: '/api/admin/coupons', name: 'Read admin coupons' },
    { folder: '10_Coupon_Reports_Reviews', method: 'POST', path: '/api/admin/coupons', name: 'Create admin coupon', body: {} },
    { folder: '10_Coupon_Reports_Reviews', method: 'PUT', path: '/api/admin/coupons/999999', name: 'Update admin coupon', body: {} },
    { folder: '10_Coupon_Reports_Reviews', method: 'DELETE', path: '/api/admin/coupons/999999', name: 'Delete admin coupon' },
    { folder: '10_Coupon_Reports_Reviews', method: 'GET', path: '/api/admin/reports/revenue?type=month', name: 'Read revenue report' },
    { folder: '10_Coupon_Reports_Reviews', method: 'GET', path: '/api/admin/reports/order-details?type=month', name: 'Read order report' },
    { folder: '03_Product_Admin', method: 'POST', path: '/api/upload/image', name: 'Upload one image' },
    { folder: '03_Product_Admin', method: 'POST', path: '/api/upload/images', name: 'Upload multiple images' }
];

const existingMissingTokenRoutes = new Set([
    'GET /api/admin/products',
    'GET /api/cart',
    'POST /api/orders',
    'GET /api/user/profile',
    'POST /api/user/address',
    'GET /api/user/orders',
    'GET /api/admin/orders',
    'POST /api/reviews'
]);

const folderByName = new Map(folders.map(folder => [folder.name, folder]));
for (const endpoint of protectedEndpoints) {
    const folder = folderByName.get(endpoint.folder);
    if (!folder) throw new Error(`Unknown collection folder: ${endpoint.folder}`);

    if (!existingMissingTokenRoutes.has(`${endpoint.method} ${endpoint.path}`)) {
        folder.item.push(makeRequest(`${endpoint.name} rejects missing token`, endpoint.method, endpoint.path, {
            body: endpoint.body,
            tests: missingTokenTests
        }));
    }

    folder.item.push(makeRequest(`${endpoint.name} rejects invalid token`, endpoint.method, endpoint.path, {
        auth: 'invalidToken',
        body: endpoint.body,
        tests: invalidTokenTests
    }));
}

const userTokenAdminProbes = [
    { name: 'Customer token cannot list admin products', method: 'GET', path: '/api/admin/products' },
    { name: 'Customer token cannot read admin product detail', method: 'GET', path: '/api/admin/products/{{productId}}' },
    { name: 'Customer token cannot create admin products', method: 'POST', path: '/api/admin/products', body: {} },
    { name: 'Customer token cannot edit admin products', method: 'PUT', path: '/api/admin/products/999999', body: {} },
    { name: 'Customer token cannot delete admin products', method: 'DELETE', path: '/api/admin/products/999999' },
    { name: 'Customer token cannot list admin orders', method: 'GET', path: '/api/admin/orders' },
    { name: 'Customer token cannot update admin orders', method: 'PUT', path: '/api/admin/orders/999999', body: {} },
    { name: 'Customer token cannot list coupons', method: 'GET', path: '/api/admin/coupons' },
    { name: 'Customer token cannot read revenue report', method: 'GET', path: '/api/admin/reports/revenue?type=month' },
    { name: 'Customer token cannot upload an image', method: 'POST', path: '/api/upload/image' }
];

for (const probe of userTokenAdminProbes) {
    folderByName.get('03_Product_Admin').item.push(makeRequest(
        probe.name,
        probe.method,
        probe.path,
        {
            auth: 'userToken',
            skipIf: skipUser,
            body: probe.body,
            tests: testScript(403, "pm.test('Customer role is denied access', function () { pm.expect(pm.response.json().message).to.be.a('string'); });")
        }
    ));
}

const requestCount = folders.reduce((count, folder) => count + folder.item.length, 0);
if (requestCount !== 102) throw new Error(`Expected 102 API testcases but built ${requestCount}`);

const collection = {
    info: {
        name: 'AnhMen_API_Automation',
        description: 'API automation suite aligned to the routes implemented by the Anh Men Store backend.',
        schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
    },
    item: folders
};

fs.mkdirSync(path.dirname(collectionPath), { recursive: true });
fs.writeFileSync(collectionPath, `${JSON.stringify(collection, null, 2)}\n`, 'utf8');
console.log(`Built Postman collection: ${collectionPath}`);

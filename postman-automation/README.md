# Anh Men API automation (Postman + Newman)

The collection mirrors the 11 folder groups in the provided test plan and uses the routes currently mounted by `backend/server/server.js`. It contains exactly 102 API testcases. The suite covers implemented routes, input validation, missing/invalid JWTs, and customer-role denial for admin endpoints. It does not call nonexistent routes from the written plan.

## Setup

1. Start SQL Server and the backend from the repository root (`npm start`).
2. Ensure `backend/server/.env` points to a dedicated test database, has `PORT=3000`, and defines `JWT_SECRET`.
3. Configure `adminEmail` / `adminPassword` and `userEmail` / `userPassword` in the Postman environment using accounts that exist in that database. The optional secondary-user credentials are only needed if adding a second identity test. Credentials are intentionally blank in the exported environment.
4. Install Newman and the HTML reporter once:

   ```powershell
   cd postman-automation
   npm install
   ```

5. Run the tests and create a detailed, self-contained HTML report:

   ```powershell
   npm run test:full
   ```

   The report is written to `reports/AnhMen_Full_Report.html`. It includes every test case, request/response details, individual assertions, filters, and module summaries. Sensitive fields such as credentials, tokens, phone numbers, names, and addresses are redacted. Open it directly in Chrome or through Live Server at `/postman-automation/reports/AnhMen_Full_Report.html`.

   The collection can also be imported into Postman from `collections/AnhMen_API_Automation.postman_collection.json`; import `environments/AnhMen_Test_Env.postman_environment.json` and select that environment.

## Running Newman with credentials without saving them in the environment file

If you want Newman to run authenticated requests, provide test-account credentials as temporary PowerShell process variables. They are never stored in the repository or included in the HTML report:

```powershell
$env:ANHMEN_ADMIN_EMAIL = "your-test-admin-email"
$env:ANHMEN_ADMIN_PASSWORD = "your-test-admin-password"
$env:ANHMEN_USER_EMAIL = "your-test-user-email"
$env:ANHMEN_USER_PASSWORD = "your-test-user-password"
npm run test:full
```

Protected requests that require an authenticated account are skipped when the corresponding token cannot be acquired; check Newman’s skipped count as well as failures. Missing-token and invalid-token checks run without credentials. Customer-role authorization checks run when the customer login succeeds. The collection does not reset or delete database contents. The opt-in registration test is disabled by default; only enable it against a disposable test database by setting `runMutatingTests=true`. Each successful run creates a new user because the application has no user-delete endpoint.
The product list request updates `productId` from the first returned product, then the detail request updates `variantId` when available. Change the environment's initial IDs if the catalog is empty or the test database uses another fixture.

Run the coupon CSV data rows with:

```powershell
npx newman run collections/AnhMen_API_Automation.postman_collection.json `
  -e environments/AnhMen_Test_Env.postman_environment.json `
  --folder "05_Checkout_And_Coupon" `
  -d data/coupon_cases.csv `
  -r cli
```

`npm run collection:build` regenerates the JSON collection from `scripts/build-collection.js`.

const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const environmentPath = path.join(root, 'postman-automation', 'environments', 'AnhMen_Test_Env.postman_environment.json');
const environment = JSON.parse(fs.readFileSync(environmentPath, 'utf8'));
const values = new Map(environment.values.map(variable => [variable.key, variable.value]));

for (const key of ['adminEmail', 'adminPassword', 'userEmail', 'userPassword']) {
    if (!values.get(key)) {
        console.error(`Missing required Postman environment value: ${key}`);
        process.exit(1);
    }
}

process.env.ANHMEN_COLLECTION_PATH = path.join(root, 'black-box-test', 'AnhMen_API_Automation.postman_collection.json');
process.env.ANHMEN_ENVIRONMENT_PATH = environmentPath;
process.env.ANHMEN_REPORT_PATH = path.join(root, 'black-box-test', 'AnhMen_Full_Report.html');
process.env.ANHMEN_RUN_MUTATING_TESTS = 'true';
process.env.ANHMEN_CSV_COVERAGE_STATUS = 'partial';

console.log('Running the black-box Postman collection. The opt-in registration case may create a test user in the configured database.');
console.warn('Coverage warning: the current collection does not yet map all 102 cases from the source CSV.');
require('../postman-automation/scripts/run-report.js');

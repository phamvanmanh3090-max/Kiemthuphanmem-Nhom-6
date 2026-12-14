const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const skipVSCodeExtensions = process.argv.includes('--skip-vscode');

function runCommand(command, args, workingDirectory) {
    const options = {
        cwd: workingDirectory,
        stdio: 'inherit'
    };
    return process.platform === 'win32'
        ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', [command, ...args].join(' ')], options)
        : spawnSync(command, args, options);
}

function runNpmInstall(workingDirectory) {
    const result = runCommand('npm', ['ci'], workingDirectory);
    if (result.error) {
        throw result.error;
    }

    if (result.status !== 0) {
        throw new Error(`npm ci failed with exit code ${result.status}`);
    }
}

function installRecommendedVSCodeExtensions() {
    const extensionsFile = path.join(projectRoot, '.vscode', 'extensions.json');
    const { recommendations } = JSON.parse(fs.readFileSync(extensionsFile, 'utf8'));

    for (const extension of recommendations) {
        if (!/^[\w.-]+$/.test(extension)) {
            console.warn(`Skipping invalid VS Code extension identifier: ${extension}`);
            continue;
        }

        const result = runCommand('code', ['--install-extension', extension, '--force'], projectRoot);

        if (result.error || result.status !== 0) {
            console.warn(`Could not install VS Code extension ${extension}. Install it from VS Code Extensions.`);
        }
    }
}

try {
    const exampleEnv = path.join(projectRoot, '.env_example');
    const localEnv = path.join(projectRoot, '.env');

    if (!fs.existsSync(localEnv)) {
        fs.copyFileSync(exampleEnv, localEnv);
        console.log('Created .env from .env_example. Update its values before starting the application.');
    } else {
        console.log('Keeping existing .env file.');
    }

    console.log('Installing root project dependencies...');
    runNpmInstall(projectRoot);

    console.log('Installing Postman/Newman dependencies...');
    runNpmInstall(path.join(projectRoot, 'postman-automation'));

    if (skipVSCodeExtensions) {
        console.log('Skipping optional VS Code extensions.');
    } else {
        console.log('Installing recommended VS Code extensions when the code CLI is available...');
        installRecommendedVSCodeExtensions();
    }

    console.log('Setup complete. Configure .env and SQL Server before starting the application.');
} catch (error) {
    console.error(`Setup failed: ${error.message}`);
    process.exit(1);
}

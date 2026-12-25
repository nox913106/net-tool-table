const { defineConfig } = require('playwright/test');

const PORT = Number(process.env.IPMS_TEST_PORT || 8970);
const PYTHON = process.env.PYTHON || 'python3';
const LOG = require('path').join(require('os').tmpdir(), `ipms-ui-tests-${PORT}.log`);
process.env.IPMS_TEST_LOG = LOG;

module.exports = defineConfig({
  testDir: __dirname,
  outputDir: `${__dirname}/test-results`,
  globalTeardown: require.resolve('./server-log.js'),
  fullyParallel: true,
  workers: 2,
  retries: 0,                                  // a test that only passes the second time is a problem to look at
  forbidOnly: !!process.env.CI,
  timeout: 30000,
  expect: { timeout: 7000 },
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1440, height: 900 },
    locale: 'zh-TW',
    timezoneId: 'Asia/Taipei',
    serviceWorkers: 'block',                   // always the files of this checkout, never a cached copy
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `${PYTHON} ../serve.py --port ${PORT} --log "${LOG}"`,
    cwd: __dirname,
    url: `http://127.0.0.1:${PORT}/api/auth/status`,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 8000 },
  },
});

'use strict';

const { defineConfig } = require('@playwright/test');
const baseURL = 'http://127.0.0.1:3303';

module.exports = defineConfig({
  workers: 1,
  use: { baseURL, channel: 'chrome' },
  webServer: {
    command: 'go run ../../cmd/goned',
    url: baseURL + '/readyz',
    env: { RUNTIME_DIRECTORY: require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'secretsharing-')) }
  }
});

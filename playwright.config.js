// Playwright config for js-enhanced-forms browser tests.
//
// The package ships a single esbuild bundle that includes everything
// it needs — rdflib, rdf-kv, and rdfa-utils — because the consuming
// page loads exactly one artifact and rdflib is not bare-importable
// in a browser (CJS main, no exports map). The test therefore
// exercises the real shipped artifact.
//
// Test discovery is Playwright's default (every `*.test.js` under
// test/), so the smoke, RDFa, field-expansion, element, and
// end-to-end suites are all picked up.

import { defineConfig } from '@playwright/test';

const PORT = 3723;

export default defineConfig({
  testDir: './test',
  baseURL: `http://localhost:${PORT}`,

  // one modern engine faithfully reflects the deployment target
  projects: [
    { name: 'chromium', use: { browserName: 'chromium',
      baseURL: `http://localhost:${PORT}` } },
  ],

  webServer: {
    command: `pnpm exec serve -l ${PORT} .`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});

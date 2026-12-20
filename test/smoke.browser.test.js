/*
 * Smoke test: the built bundle loads in a page with no errors and
 * exports exactly the documented API.
 */

import { test, expect } from '@playwright/test';
import { EXPECTED_EXPORTS } from './expected-exports.js';

test('the built bundle loads with no page errors', async ({ page }) => {
    const errors = [];

    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/test/browser/page.html');
    await page.waitForFunction('window.__ready === true');

    expect(errors).toEqual([]);
});

test('the built bundle exports exactly the documented API', async ({ page }) => {
    await page.goto('/test/browser/page.html');
    await page.waitForFunction('window.__ready === true');

    const keys = await page.evaluate(() => Object.keys(window.forms).sort());

    expect(keys).toEqual(EXPECTED_EXPORTS);
});

test('the element base classes are wired up', async ({ page }) => {
    await page.goto('/test/browser/page.html');
    await page.waitForFunction('window.__ready === true');

    const out = await page.evaluate(function () {
        const element = document.getElementById('standby');

        return {
            isHTMLElement: element instanceof HTMLElement,
            isFormElement: element instanceof window.forms.FormElement,
            isRdfaElement: element instanceof window.forms.RDfaElement
        };
    });

    expect(out.isHTMLElement).toBe(true);
    expect(out.isFormElement).toBe(true);
    // The forms class is a specialization of the rdfa-utils base.
    expect(out.isRdfaElement).toBe(true);
});

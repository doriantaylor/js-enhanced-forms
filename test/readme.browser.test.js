/*
 * The README's example markup, pinned.
 *
 * The README is the spec, so its example is worth asserting against
 * directly rather than only through a corrected fixture. This page is
 * the example *as documented*: fragment predicates, an undeclared
 * `xsd:` prefix, `content="1.0"` on the alpha and beta controls, and
 * `lo`/`hi` outside the widget while `alpha`/`beta` sit inside it.
 *
 * The structural finding is the good one: extraction handles this
 * markup as written. Fragment predicates resolve against the document
 * base, and `datatype="xsd:integer"` resolves even though no `xsd:`
 * prefix is declared, because the RDFa 1.1 initial context supplies
 * it. That is worth a test precisely because it is the behaviour the
 * README depends on and an earlier assumption said would fail.
 */

import { test, expect } from '@playwright/test';

const XSD = 'http://www.w3.org/2001/XMLSchema#';

const go = async (page) => {
    const errors = [];

    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/test/browser/readme.html');
    await page.waitForFunction('window.__ready === true');

    return errors;
};

test("the README's markup extracts its four statements", async ({ page }) => {
    const errors = await go(page);

    expect(errors).toEqual([]);

    const out = await page.evaluate(() => window.__readme);

    expect(out.error).toBeUndefined();

    const base = await page.evaluate(() => document.baseURI);
    const origin = base.replace(/#.*$/, '');
    const subject = origin + '#dwell-time';

    // Fragment predicates resolve to the document, as the README's
    // target shape requires. No prefix declarations were needed.
    expect(out.statements).toContain(
        subject + ' ' + origin + '#sbbn-lo "10"^^' + XSD + 'integer');
    expect(out.statements).toContain(
        subject + ' ' + origin + '#sbbn-hi "20"^^' + XSD + 'integer');
});

test("alpha and beta carry the documented 1.0 lexical form", async ({ page }) => {
    await go(page);

    const out = await page.evaluate(() => window.__readme);
    const base = await page.evaluate(() => document.baseURI);
    const origin = base.replace(/#.*$/, '');
    const subject = origin + '#dwell-time';

    // The example says content="1.0" and its expected output says
    // 1.0, so the two now agree. This previously disagreed, and the
    // test pinned the disagreement; the README has since been
    // corrected, so the assertion follows the spec.
    expect(out.statements).toContain(
        subject + ' ' + origin + '#bn-alpha "1.0"^^' + XSD + 'decimal');
    expect(out.statements).toContain(
        subject + ' ' + origin + '#bn-beta "1.0"^^' + XSD + 'decimal');
});

test("the README's markup yields exactly four statements", async ({ page }) => {
    await go(page);

    const out = await page.evaluate(() => window.__readme);

    // No spurious triples from the form element itself, the paragraph,
    // or the inputs' `content` attributes.
    expect(out.statements).toHaveLength(4);
});

test('the parameters split across the widget boundary as documented', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        // The fixture uses a span standing in for <ml-sparkline>,
        // since the custom element is out of scope for this package.
        const widget = document.getElementById('r-sparkline');

        // The structural claim of the paradigm case: alpha and beta
        // are inside the widget's subtree, lo and hi are outside it.
        const inside = [...widget.querySelectorAll('[property]')]
            .map((el) => el.getAttribute('property'));
        const outside = [...document.querySelectorAll('[property]')]
            .filter((el) => !widget.contains(el))
            .map((el) => el.getAttribute('property'));

        return { inside, outside };
    });

    expect(out.inside).toEqual(['#bn-alpha', '#bn-beta']);
    expect(out.outside).toEqual(['#sbbn-lo', '#sbbn-hi']);
});

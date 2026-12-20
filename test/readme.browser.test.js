/*
 * The README-as-shown probe, pinned.
 *
 * The README's example form is the author's spec, so its behaviour is
 * worth recording as a test rather than a one-off observation. The
 * finding is better than the plan anticipated: extraction handles the
 * README's markup as written — fragment predicates resolve against
 * the document base, and `datatype="xsd:integer"` resolves even though
 * the page declares no `xsd:` prefix, because the RDFa 1.1 initial
 * context supplies it.
 *
 * The one real discrepancy is lexical, not structural: the alpha and
 * beta inputs carry `content="1"`, which extracts as `"1"^^xsd:decimal`
 * where the README's own expected output says `1.0`. That is an
 * erratum for the author, recorded in the final report, not something
 * this package should paper over.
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

test("the README's alpha/beta extract as 1, not 1.0", async ({ page }) => {
    await go(page);

    const out = await page.evaluate(() => window.__readme);
    const base = await page.evaluate(() => document.baseURI);
    const origin = base.replace(/#.*$/, '');
    const subject = origin + '#dwell-time';

    // The README's form says content="1" but its expected output says
    // 1.0. Extraction follows the markup: the lexical form is "1".
    expect(out.statements).toContain(
        subject + ' ' + origin + '#bn-alpha "1"^^' + XSD + 'decimal');
    expect(out.statements).not.toContain(
        subject + ' ' + origin + '#bn-alpha "1.0"^^' + XSD + 'decimal');
});

test("the README's markup yields exactly four statements", async ({ page }) => {
    await go(page);

    const out = await page.evaluate(() => window.__readme);

    // No spurious triples from the form element itself, the paragraph,
    // or the inputs' `content` attributes.
    expect(out.statements).toHaveLength(4);
});

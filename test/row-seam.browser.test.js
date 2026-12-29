/*
 * The row-subject seam, and the deletion-expression builder.
 *
 * Both halves matter and neither test can cover the other:
 *
 *   `expandFields` has to expand a field that sits inside a `rel=`
 *   ancestor when — and only when — the caller says it should.
 *   Without that option it skips such a field, which is the behaviour
 *   every form has relied on since the collection skip went in.
 *
 *   `deletionField` has to emit the same datatype rendering as the
 *   `=` path, because the designator is what makes a deletion match.
 *
 * These need a DOM, so they run under Playwright; the pure builder
 * tests live in fields.test.js and stay in node:test.
 */

import { test, expect } from '@playwright/test';

const RDFS = 'http://www.w3.org/2000/01/rdf-schema#';
const XSD = 'http://www.w3.org/2001/XMLSchema#';

/**
 * Install a form-shaped fragment and hand back what the expansion
 * produced.
 *
 * @param {object} page - The Playwright page.
 * @param {boolean} inCollection - Pass the option or not.
 * @returns {Promise<object>} The expanded names, and the field count.
 */
const expand = async function (page, inCollection) {
    await page.goto('/test/browser/page.html');
    await page.waitForFunction('window.__ready === true');

    return page.evaluate(({ inCollection }) => {
        const base = document.baseURI.replace(/#.*$/, '');
        const prefixes = { pg: base + '#', xsd:
            'http://www.w3.org/2001/XMLSchema#',
        rdfs: 'http://www.w3.org/2000/01/rdf-schema#' };

        const holder = document.createElement('div');

        // The row shape: a `rel=` ancestor declaring membership, with
        // the row's own fields inside it. This is what a cloned
        // prototype looks like.
        holder.innerHTML =
            '<ul about="#collection" rel="rdfs:member">' +
            '<li><input property="#sku" datatype="xsd:integer"></li>' +
            '</ul>';

        document.body.appendChild(holder);

        const row = holder.querySelector('li');
        const options = { prefixes, base };

        if (inCollection) {
            options.subject = base + '#row-1';
            options.inCollection = true;
        }

        const fields = window.forms.expandFields(row, null, options);
        const input = row.querySelector('input');
        const result = {
            count: fields.length,
            name: input.getAttribute('name')
        };

        holder.remove();

        return result;
    }, { inCollection });
};

test('a field under a rel= ancestor is skipped by default', async ({ page }) => {
    const out = await expand(page, false);

    // This is the long-standing behaviour: a member of a collection
    // is not a field of the form. If this ever changes, every form
    // that nests controls inside a `rel=` starts emitting statements
    // it did not emit before.
    expect(out.count).toBe(0);
    expect(out.name).toBe(null);
});

test('the same field expands when the row options are given', async ({ page }) => {
    const out = await expand(page, true);

    expect(out.count).toBe(1);

    // The subject is the row, not the collection its `rel=` names —
    // both halves of the seam, visible in one assertion.
    expect(out.name).toBe('= pg:row-1 pg:sku ^xsd:integer');
});

test('the deletion expression mirrors the replace expression', async ({ page }) => {
    await page.goto('/test/browser/page.html');
    await page.waitForFunction('window.__ready === true');

    const out = await page.evaluate(() => {
        const base = document.baseURI.replace(/#.*$/, '');
        const prefixes = { pg: base + '#',
            xsd: 'http://www.w3.org/2001/XMLSchema#',
            rdfs: 'http://www.w3.org/2000/01/rdf-schema#' };

        const holder = document.createElement('div');

        holder.innerHTML =
            '<ul about="#collection" rel="rdfs:member"><li>' +
            '<input property="#dwell" datatype="xsd:integer" value="3">' +
            '<input property="#sku" value="ABC">' +
            '<input property="#label" lang="en" value="Name">' +
            '</li></ul>';

        document.body.appendChild(holder);

        const row = holder.querySelector('li');
        const identity = base + '#row-1';
        const fields = [...row.querySelectorAll('input')];
        const options = { prefixes, base, subject: identity, inCollection: true };

        window.forms.expandFields(row, null, options);

        const out = fields.map((field) => ({
            replace: field.getAttribute('name'),
            deletion: window.forms.deletionField(field, options)
        }));

        holder.remove();

        return out;
    });

    // A typed field: the datatype goes on the key, as it does for `=`.
    expect(out[0].replace).toBe('= pg:row-1 pg:dwell ^xsd:integer');
    expect(out[0].deletion).toEqual({
        name: '- pg:row-1 pg:dwell ^xsd:integer',
        value: '3'
    });

    // A plain literal inherits the page's language, so it carries the
    // language designator rather than a datatype — the same rendering
    // the `=` path produces for it.
    expect(out[1].replace).toBe('= pg:row-1 pg:sku @en');
    expect(out[1].deletion).toEqual({
        name: '- pg:row-1 pg:sku @en',
        value: 'ABC'
    });

    // A language-tagged field: the language goes on the key.
    expect(out[2].replace).toBe('= pg:row-1 pg:label @en');
    expect(out[2].deletion).toEqual({
        name: '- pg:row-1 pg:label @en',
        value: 'Name'
    });
});

test('a deletion expression can name an explicit value', async ({ page }) => {
    await page.goto('/test/browser/page.html');
    await page.waitForFunction('window.__ready === true');

    const out = await page.evaluate(() => {
        const base = document.baseURI.replace(/#.*$/, '');
        const prefixes = { pg: base + '#',
            xsd: 'http://www.w3.org/2001/XMLSchema#' };

        const holder = document.createElement('div');

        holder.innerHTML = '<div><input property="#dwell" ' +
            'datatype="xsd:integer" value="9"></div>';
        document.body.appendChild(holder);

        const input = holder.querySelector('input');
        const value = window.forms.deletionField(input, {
            subject: base + '#row-1',
            prefixes,
            base,
            value: '3'
        });

        holder.remove();

        return value;
    });

    // The control shows 9; the caller is deleting the 3 that is in the
    // graph. The explicit value wins.
    expect(out).toEqual({
        name: '- pg:row-1 pg:dwell ^xsd:integer',
        value: '3'
    });
});

test('the membership expression is two-term with a colon', async ({ page }) => {
    await page.goto('/test/browser/page.html');
    await page.waitForFunction('window.__ready === true');

    const out = await page.evaluate((rdfs) => {
        const base = document.baseURI.replace(/#.*$/, '');
        const prefixes = { pg: base + '#', rdfs };

        return {
            prefixed: window.forms.membershipName(
                base + '#observations', rdfs + 'member', prefixes),
            absolute: window.forms.membershipName(
                'urn:example:collection', 'urn:example:member', {})
        };
    }, RDFS);

    // Collection in the key, a bare colon for the value: what makes
    // this an insertion with no wildcard delete.
    expect(out.prefixed).toBe('pg:observations rdfs:member :');
    expect(out.absolute).toBe('urn:example:collection urn:example:member :');
});

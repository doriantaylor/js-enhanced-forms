/*
 * End-to-end: extraction, attachment, field expansion, and the
 * FormData → Delta → Store pipeline, against the built bundle.
 */

import { test, expect } from '@playwright/test';

const XSD = 'http://www.w3.org/2001/XMLSchema#';

const go = async (page) => {
    const errors = [];

    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/test/browser/page.html');
    await page.waitForFunction('window.__ready === true');

    return errors;
};

/**
 * Extract the fixture's graph and attach it to the form.
 *
 * @returns {object} The store, plus the expanded field state.
 */
const drive = async (page) => {
    return page.evaluate(function () {
        const form = document.getElementById('the-form');
        const graph = window.forms.extract(document);

        window.forms.attach(form, graph);
        window.__graph = graph;

        return { fields: window.__fields(form), count: graph.statements.length };
    });
};

test('attach seeds every control with an RDF-KV name and value', async ({ page }) => {
    const errors = await go(page);

    expect(errors).toEqual([]);

    const out = await drive(page);

    expect(out.fields).toEqual([
        { id: 'in-lo', name: '= pg:dwell-time pg:sbbn-lo ^xsd:integer',
          value: '10', property: '#sbbn-lo' },
        { id: 'in-hi', name: '= pg:dwell-time pg:sbbn-hi ^xsd:integer',
          value: '20', property: '#sbbn-hi' },
        { id: 'in-alpha', name: '= pg:dwell-time pg:bn-alpha ^xsd:decimal',
          value: '1.0', property: '#bn-alpha' },
        { id: 'in-beta', name: '= pg:dwell-time pg:bn-beta ^xsd:decimal',
          value: '1.0', property: '#bn-beta' }
    ]);
});

test('every emitted name is grammar-legal RDF-KV', async ({ page }) => {
    await go(page);
    await drive(page);

    const names = await page.evaluate(() => window.__fields(
        document.getElementById('the-form')).map((f) => f.name));

    for (const name of names) {
        expect(name).toMatch(/^= /);

        // No bare fragment terms: rdf-kv would silently ignore them.
        expect(name).not.toMatch(/(^|\s)#/);
    }
});

test('attach is idempotent for the same graph', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const form = document.getElementById('the-form');
        const graph = window.forms.extract(document);

        window.forms.attach(form, graph);

        const before = document.getElementById('in-lo').getAttribute('value');

        // A user edit must survive a second attach with the same graph.
        document.getElementById('in-lo').setAttribute('value', '42');
        window.forms.attach(form, graph);

        return {
            before,
            after: document.getElementById('in-lo').getAttribute('value')
        };
    });

    expect(out.before).toBe('10');
    expect(out.after).toBe('42');
});

test('a changed control becomes an added quad and applies to the store', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const form = document.getElementById('the-form');
        const graph = window.forms.extract(document);

        window.forms.attach(form, graph);

        // The user turns the low offset up to 15.
        const field = document.getElementById('in-lo');

        field.value = '15';
        field.setAttribute('value', '15');

        const delta = window.forms.processForm(form);
        const before = graph.statements.length;

        delta.apply(graph);

        const XSD = 'http://www.w3.org/2001/XMLSchema#';
        const subject = graph.sym(document.baseURI + '#dwell-time');
        const predicate = graph.sym(document.baseURI + '#sbbn-lo');

        const matches = graph.statementsMatching(subject, predicate, null)
            .map((st) => st.object.value);

        return {
            additions: (delta.additions || []).length,
            deletions: (delta.deletions || []).length,
            before,
            after: graph.statements.length,
            values: matches,
            datatype: graph.statementsMatching(subject, predicate, null)[0]
                .object.datatype.uri,
            xsd: XSD
        };
    });

    expect(out.additions).toBeGreaterThan(0);
    expect(out.values).toEqual(['15']);
    expect(out.datatype).toBe(XSD + 'integer');

    // Untouched statements survive: the other three fields plus the
    // typeof triple.
    expect(out.after).toBeGreaterThanOrEqual(out.before);
});

test('untouched triples survive the delta application', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const form = document.getElementById('the-form');
        const graph = window.forms.extract(document);

        window.forms.attach(form, graph);

        const base = document.baseURI;
        const subject = graph.sym(base + '#dwell-time');
        const read = function (term) {
            const st = graph.statementsMatching(
                subject, graph.sym(base + '#' + term), null);
            return st.length ? st[0].object.value : null;
        };

        const before = {
            hi: read('sbbn-hi'),
            alpha: read('bn-alpha'),
            beta: read('bn-beta'),
            count: graph.statements.length
        };

        const field = document.getElementById('in-lo');

        field.value = '15';
        field.setAttribute('value', '15');

        window.forms.processForm(form).apply(graph);

        return {
            before,
            after: {
                hi: read('sbbn-hi'),
                alpha: read('bn-alpha'),
                beta: read('bn-beta'),
                count: graph.statements.length
            }
        };
    });

    expect(out.after.hi).toBe(out.before.hi);
    expect(out.after.alpha).toBe(out.before.alpha);
    expect(out.after.beta).toBe(out.before.beta);
    expect(out.after.count).toBeGreaterThanOrEqual(out.before.count);
});

test('the built bundle bundles its dependencies rather than importing them', async ({ page }) => {
    const requests = [];

    page.on('request', (req) => requests.push(req.url()));

    await go(page);

    // Only the fixture page and the bundle itself are fetched; a
    // bare `rdflib` or `@methodandstructure/…` request would fail in
    // a real page, which is why the build bundles everything.
    const bare = requests.filter((url) =>
        /\/(rdflib|@methodandstructure|n3)(\/|$)/.test(url));

    expect(bare).toEqual([]);
});

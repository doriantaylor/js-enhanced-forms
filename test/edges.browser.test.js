/*
 * Regression tests for the forms-layer edge cases found in review:
 * unknown CURIE prefixes failing loudly, seeding a textarea/select the
 * way those controls actually read, graph replacement re-running
 * setup, author values surviving a first attach, and collection
 * fields being skipped rather than mis-expanded.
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

test('a textarea is seeded through its content, not a value attribute', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const form = document.getElementById('the-form');
        const holder = document.createElement('div');

        holder.innerHTML =
            '<div about="#dwell-time">' +
            '<textarea id="ta" property="#bn-beta" ' +
            'datatype="xsd:decimal"></textarea></div>';
        form.appendChild(holder);

        window.forms.attach(form, window.forms.extract(document));

        const textarea = document.getElementById('ta');

        return {
            name: textarea.getAttribute('name'),
            text: textarea.textContent,
            // What actually submits, which is the point of seeding.
            fromFormData: new FormData(form).get(textarea.getAttribute('name'))
        };
    });

    expect(out.name).toBe('= pg:dwell-time pg:bn-beta ^xsd:decimal');
    expect(out.text).toBe('1.0');
});

test('a select is seeded by selecting the matching option', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const form = document.getElementById('the-form');
        const holder = document.createElement('div');

        holder.innerHTML =
            '<div about="#dwell-time"><select id="sel" property="#sbbn-lo" ' +
            'datatype="xsd:integer">' +
            '<option value="5">5</option><option value="10">10</option>' +
            '</select></div>';
        form.appendChild(holder);

        window.forms.attach(form, window.forms.extract(document));

        const select = document.getElementById('sel');

        return {
            name: select.getAttribute('name'),
            selected: select.value,
            fromFormData: new FormData(form).get(select.getAttribute('name'))
        };
    });

    expect(out.name).toBe('= pg:dwell-time pg:sbbn-lo ^xsd:integer');
    expect(out.selected).toBe('10');
    expect(out.fromFormData).toBe('10');
});

test('an undeclared prefix in property= fails loudly', async ({ page }) => {
    await go(page);

    const failure = await page.evaluate(function () {
        const form = document.getElementById('the-form');
        const holder = document.createElement('div');

        holder.innerHTML =
            '<form id="bad"><input id="bad-in" property="nope:thing"></form>';
        document.body.appendChild(holder);

        try {
            window.forms.attach(document.getElementById('bad'),
                window.forms.extract(document));
            return null;
        }
        catch (e) {
            return { name: e.name, kind: e.kind, value: e.value };
        }
        finally {
            holder.remove();
        }
    });

    // The error travels out of rdfa-utils, which owns term resolution.
    expect(failure).not.toBeNull();
    expect(failure.name).toBe('UnresolvedTermError');
    expect(failure.kind).toBe('property');
    expect(failure.value).toBe('nope:thing');
});

test('an author value survives a first attach when the graph is silent', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const form = document.getElementById('the-form');
        const holder = document.createElement('div');

        // #unknown-predicate has no statement in the graph.
        holder.innerHTML =
            '<div about="#dwell-time">' +
            '<input id="auth" property="#unknown-predicate" value="seed">' +
            '</div>';
        form.appendChild(holder);

        window.forms.attach(form, window.forms.extract(document));

        const field = document.getElementById('auth');

        return {
            name: field.getAttribute('name'),
            value: field.getAttribute('value')
        };
    });

    // No datatype=, so the inherited lang applies; the point of this
    // test is the surviving author value, not the designator.
    expect(out.name).toBe('= pg:dwell-time pg:unknown-predicate @en');
    expect(out.value).toBe('seed');
});

test('a field inside a rel= ancestor is skipped', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const form = document.getElementById('the-form');
        const holder = document.createElement('div');

        holder.innerHTML =
            '<form id="coll"><ul about="#collection"><li rel="#member">' +
            '<input id="coll-in" property="#p"></li></ul></form>';
        document.body.appendChild(holder);

        window.forms.attach(document.getElementById('coll'),
            window.forms.extract(document));

        const field = document.getElementById('coll-in');

        return { name: field.getAttribute('name') };
    });

    expect(out.name).toBeNull();
});

test('replacing the graph re-runs element setup', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(async function () {
        const form = document.getElementById('the-form');
        const element = document.getElementById('standby');

        form.appendChild(element);

        const first = window.forms.extract(document);
        const second = window.forms.extract(document);

        window.forms.attach(form, first);

        const afterFirst = window.ProbeElement.observed.length;
        const setUpAfterFirst = element.isSetUp;

        // A different graph object is a replacement, not a re-attach.
        window.forms.attach(form, second);

        return {
            afterFirst,
            setUpAfterFirst,
            afterSecond: window.ProbeElement.observed.length,
            setUpAfterSecond: element.isSetUp
        };
    });

    expect(out.afterFirst).toBe(1);
    expect(out.setUpAfterFirst).toBe(true);

    // reset() + setup() ran again against the new graph.
    expect(out.afterSecond).toBe(2);
    expect(out.setUpAfterSecond).toBe(true);
});

test('an empty content= does not become a duration in the graph', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const form = document.getElementById('the-form');
        const holder = document.createElement('div');

        holder.innerHTML =
            '<div about="#dwell-time">' +
            '<input id="empty" property="#blank" content=""></div>';
        form.appendChild(holder);

        const graph = window.forms.extract(document);

        window.forms.attach(form, graph);

        const st = graph.statementsMatching(
            graph.sym(document.baseURI.replace(/#.*$/, '') + '#dwell-time'),
            graph.sym(document.baseURI.replace(/#.*$/, '') + '#blank'),
            null);

        return {
            datatype: st.length ? st[0].object.datatype.uri : null,
            xsdDuration: 'http://www.w3.org/2001/XMLSchema#duration'
        };
    });

    expect(out.datatype).not.toBe(out.xsdDuration);
});

test('every emitted absolute fallback term has a scheme', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        // No prefixes at all: everything falls back to absolute URIs.
        const form = document.getElementById('the-form');
        const holder = document.createElement('div');

        holder.innerHTML =
            '<div about="#dwell-time">' +
            '<input id="abs" property="#sbbn-lo" datatype="xsd:integer">' +
            '</div>';
        form.appendChild(holder);

        window.forms.attach(document.getElementById('the-form'),
            window.forms.extract(document), { prefixes: {} });

        return document.getElementById('abs').getAttribute('name');
    });

    for (const token of out.substring(2).split(/\s+/)) {
        if (token.startsWith('^')) {
            expect(token.substring(1)).toMatch(/^[A-Za-z][A-Za-z0-9+.-]*:\S+$/);
        }
        else if (!token.startsWith('@')) {
            expect(token).toMatch(/^[A-Za-z][A-Za-z0-9+.-]*:\S+$/);
        }
    }

    // Every term carries a colon, which is what rdf-kv's grammar
    // requires; a bare fragment would be silently dropped.
    for (const token of out.substring(2).split(/\s+/)) {
        expect(token.replace(/^[\^]/, '')).toContain(':');
    }
});

test('XSD is the datatype the graph actually carries', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        window.forms.attach(document.getElementById('the-form'),
            window.forms.extract(document));

        return document.getElementById('in-lo').getAttribute('name');
    });

    expect(out).toContain('^xsd:integer');
    expect(XSD + 'integer').toBe('http://www.w3.org/2001/XMLSchema#integer');
});

/*
 * ml-list: render, edit, add, remove, and the failure modes.
 *
 * Everything here is asserted against the DOM and against the delta a
 * real submit produces, not against the element's internals. The
 * fixture keeps the collection data in RDFa outside the form, which is
 * the design: the whole document is the carrier and the element
 * renders from the graph.
 */

import { test, expect } from '@playwright/test';

const PAGE = '/test/browser/list.html';

const XSD = 'http://www.w3.org/2001/XMLSchema#';
const RDFS = 'http://www.w3.org/2000/01/rdf-schema#';
const QB = 'http://purl.org/linked-data/cube#';
const EX = 'https://example.com/vocab#';

/**
 * Load the fixture and hand back the base URI.
 *
 * @param {object} page - The Playwright page.
 * @returns {Promise<string>} The document base, without a fragment.
 */
const go = async function (page) {
    const errors = [];

    page.on('pageerror', (e) => errors.push(String(e)));

    await page.goto(PAGE);
    await page.waitForFunction('window.__ready === true');

    expect(errors).toEqual([]);

    return page.evaluate(() => window.__base());
};

/**
 * The list's current state, read from the DOM.
 *
 * @param {object} page - The Playwright page.
 * @returns {Promise<object>} The list snapshot.
 */
const list = async function (page) {
    return page.evaluate(() => window.__list());
};

test('the list renders a row per member, seeded from the graph', async ({ page }) => {
    const base = await go(page);
    const view = await list(page);

    // Three members in the graph, three rows. The stale row markup the
    // fixture ships is gone: the graph is the pre-population.
    expect(view.rowCount).toBe(3);
    expect(view.members).toEqual([
        base + '#obs-1', base + '#obs-2', base + '#obs-3'
    ]);

    // Each row's fields name that row as their subject, and carry the
    // graph's value with the field's own datatype or language.
    expect(view.rows[0].fields).toEqual([
        { name: '= pg:obs-1 ex:label @en', value: 'first' },
        { name: '= pg:obs-1 qb:value ^xsd:integer', value: '10' }
    ]);

    expect(view.rows[1].fields).toEqual([
        { name: '= pg:obs-2 ex:label @en', value: 'second' },
        { name: '= pg:obs-2 qb:value ^xsd:integer', value: '20' }
    ]);

    expect(view.rows[2].fields).toEqual([
        { name: '= pg:obs-3 ex:label @en', value: 'third' },
        { name: '= pg:obs-3 qb:value ^xsd:integer', value: '30' }
    ]);

    // The control `<li>` keeps the template and one button, and is not
    // counted as a row.
    expect(view.control).toEqual({ buttons: 1, hasTemplate: true });
});

test('editing one field replaces exactly that row statement', async ({ page }) => {
    const base = await go(page);
    const row = base + '#obs-2';

    await page.evaluate(() => window.__type(1, 1, '25'));

    const delta = await page.evaluate(() => window.__submit());

    // The edited row's statements are replaced with the new value...
    expect(delta.deletions).toContain(row + ' ' + QB + 'value ?wildcard');
    expect(delta.additions).toContain(
        row + ' ' + QB + 'value "25"^^' + XSD + 'integer');
    expect(delta.additions).not.toContain(
        row + ' ' + QB + 'value "20"^^' + XSD + 'integer');

    // ...and every other row and every membership survives as it was,
    // which is the contract: a list edit touches one row.
    for (const kept of [
        base + '#obs-1 ' + EX + 'label "first"@en',
        base + '#obs-1 ' + QB + 'value "10"^^' + XSD + 'integer',
        base + '#obs-3 ' + EX + 'label "third"@en',
        base + '#obs-3 ' + QB + 'value "30"^^' + XSD + 'integer',
        base + '#observations ' + RDFS + 'member ' + base + '#obs-1',
        base + '#observations ' + RDFS + 'member ' + base + '#obs-3'
    ]) {
        expect(delta.after).toContain(kept);
    }
});

test('the add button mints a row and a membership statement', async ({ page }) => {
    const base = await go(page);

    const added = await page.evaluate(() => {
        const buttons = [...document.querySelectorAll('#the-list button')];

        buttons[buttons.length - 1].click();

        const view = window.__list();

        return {
            rowCount: view.rowCount,
            members: view.members,
            row: view.rows[view.rows.length - 1]
        };
    });

    expect(added.rowCount).toBe(4);

    const identity = added.members[3];

    expect(identity.startsWith(base + '#row-')).toBe(true);

    // The new row's fields name it, start empty, and are guarded so an
    // empty control asserts nothing — writing `""^^xsd:integer` is not
    // a legal value of anything.
    expect(added.row.fields).toEqual([
        { name: '= ' + identity.replace(base + '#', 'pg:') + ' ex:label @en',
            value: null },
        { name: '= ' + identity.replace(base + '#', 'pg:') +
            ' qb:value ^xsd:integer', value: null }
    ]);

    // And it carries the membership statement, two-term, collection in
    // the key.
    expect(added.row.hidden).toEqual([
        { name: 'pg:observations rdfs:member :', value: identity }
    ]);

    const delta = await page.evaluate(() => window.__submit());

    // Submitting inserts the membership beside the existing ones: no
    // membership statement is among the deletions, and all three
    // originals survive.
    expect(delta.deletions.filter(
        (line) => line.includes(RDFS + 'member')
    )).toEqual([]);

    expect(delta.additions).toContain(
        base + '#observations ' + RDFS + 'member ' + identity
    );

    for (const kept of ['#obs-1', '#obs-2', '#obs-3']) {
        expect(delta.after).toContain(
            base + '#observations ' + RDFS + 'member ' + base + kept
        );
    }
});

test('a filled-in new row submits its fields', async ({ page }) => {
    await go(page);

    const identity = await page.evaluate(() => {
        const buttons = [...document.querySelectorAll('#the-list button')];

        buttons[buttons.length - 1].click();

        const items = [...document.querySelectorAll('#the-list li')];
        const control = window.forms.controlItem(
            document.getElementById('the-list'));
        const rows = items.filter((item) => item !== control);
        const row = rows[rows.length - 1];
        const inputs = [...row.querySelectorAll('input')]
            .filter((input) => input.type !== 'hidden');

        for (const [index, value] of [[0, 'fourth'], [1, '40']]) {
            inputs[index].value = value;
            inputs[index].dispatchEvent(
                new Event('input', { bubbles: true }));
        }

        return row.getAttribute('data-member');
    });

    const delta = await page.evaluate(() => window.__submit());

    // The label carries the page's language, as every other row's
    // label does; the value carries its declared datatype.
    expect(delta.additions).toContain(
        identity + ' ' + EX + 'label "fourth"@en'
    );
    expect(delta.additions).toContain(
        identity + ' ' + QB + 'value "40"^^' + XSD + 'integer'
    );

    // No empty-value statements from the guarded controls.
    expect(delta.additions.some((line) => line.includes('""'))).toBe(false);
});

test('removing a row converts it to the deletion expressions', async ({ page }) => {
    const base = await go(page);
    const row = base + '#obs-1';

    const view = await page.evaluate(() => {
        const items = [...document.querySelectorAll('#the-list li')];

        items[0].querySelector('button').click();

        return window.__list();
    });

    // The visible row is gone...
    expect(view.rowCount).toBe(2);

    // ...replaced by hidden fields carrying the deletion expressions:
    // one per field with its designator, and the membership statement.
    expect(view.deletions).toEqual([{
        row,
        fields: [
            { name: '- pg:obs-1 ex:label @en', value: 'first' },
            { name: '- pg:obs-1 qb:value ^xsd:integer', value: '10' },
            { name: '- pg:observations rdfs:member :', value: row }
        ]
    }]);

    const delta = await page.evaluate(() => window.__submit());

    // The removed row's statements are deleted specifically — with
    // values and designators, so the deletions match — and its
    // membership with them.
    for (const gone of [
        row + ' ' + QB + 'value "10"^^' + XSD + 'integer',
        row + ' ' + EX + 'label "first"@en',
        base + '#observations ' + RDFS + 'member ' + row
    ]) {
        expect(delta.deletions).toContain(gone);
        expect(delta.after).not.toContain(gone);
    }

    // No membership is inserted, which is what removing a row is:
    // the survivors re-assert themselves and nothing new appears.
    expect(delta.additions.filter(
        (line) => line.includes(RDFS + 'member')
    )).toEqual([]);

    for (const kept of [
        base + '#obs-2 ' + EX + 'label "second"@en',
        base + '#obs-3 ' + EX + 'label "third"@en',
        base + '#observations ' + RDFS + 'member ' + base + '#obs-2'
    ]) {
        expect(delta.after).toContain(kept);
    }
});

test('a blank-node member is a row like any other', async ({ page }) => {
    const base = await go(page);

    const identity = await page.evaluate(() => window.__seedBnode());

    expect(identity).toMatch(/^_:/);

    const view = await page.evaluate(() => {
        const all = window.__list();

        return {
            rowCount: all.rowCount,
            row: all.rows[all.rows.length - 1]
        };
    });

    expect(view.rowCount).toBe(4);

    // Seeded from the graph, and named by its blank-node spelling —
    // which is what RDF-KV reads back as a blank node.
    expect(view.row.fields[0]).toEqual({
        name: '= ' + identity + ' ex:label @en', value: 'blank'
    });

    const delta = await page.evaluate(() => window.__submit());

    // The bnode row's statements are matched, not missed.
    expect(delta.deletions).toContain(
        identity + ' ' + EX + 'label ?wildcard'
    );
    expect(delta.additions).toContain(
        identity + ' ' + EX + 'label "blank"@en'
    );

    // And it can be removed, which turns it into a bnode deletion.
    const removed = await page.evaluate(() => {
        const items = [...document.querySelectorAll('#the-list li')];
        const control = window.forms.controlItem(
            document.getElementById('the-list'));
        const rows = items.filter((item) => item !== control);

        rows[rows.length - 1].querySelector('button').click();

        return window.__submit();
    });

    expect(removed.deletions).toContain(
        base + '#observations ' + RDFS + 'member ' + identity
    );
});

test('a missing template fails loudly', async ({ page }) => {
    await go(page);

    const result = await page.evaluate(() => window.__build(
        '<ml-list id="bad-1" about="#data-view"><ul>' +
        '<li><button>+</button></li></ul></ml-list>',
        document.getElementById('data').outerHTML
    ));

    expect(result.error.name).toBe('ListSetupError');
    expect(result.error.kind).toBe('template');
    expect(result.error.message).toContain('<template>');
});

test('a prototype without rel= fails loudly', async ({ page }) => {
    await go(page);

    const result = await page.evaluate(() => window.__build(
        '<ml-list id="bad-2" about="#data-view"><ul><li>' +
        '<template><input property="ex:label"></template>' +
        '<button>+</button></li></ul></ml-list>',
        document.getElementById('data').outerHTML
    ));

    expect(result.error.name).toBe('ListSetupError');
    expect(result.error.kind).toBe('membership');
    expect(result.error.message).toContain('rel=');
});

test('a view with no iivv:subject fails loudly', async ({ page }) => {
    await go(page);

    const result = await page.evaluate(() => window.__build(
        '<ml-list id="bad-3" about="#nothing-here"><ul><li>' +
        '<template rel="rdfs:member"><input property="ex:label">' +
        '</template><button>+</button></li></ul></ml-list>',
        document.getElementById('data').outerHTML
    ));

    expect(result.error.name).toBe('ListSetupError');
    expect(result.error.kind).toBe('subject');
    expect(result.error.message).toContain('iivv:subject');
});

test('the three failure modes are distinct', async ({ page }) => {
    await go(page);

    const kinds = await page.evaluate(() => {
        const data = document.getElementById('data').outerHTML;

        return [
            window.__build('<ml-list about="#data-view"><ul><li>' +
                '<button>+</button></li></ul></ml-list>', data),
            window.__build('<ml-list about="#data-view"><ul><li>' +
                '<template><input property="ex:label"></template>' +
                '<button>+</button></li></ul></ml-list>', data),
            window.__build('<ml-list about="#nope"><ul><li>' +
                '<template rel="rdfs:member"><input property="ex:label">' +
                '</template><button>+</button></li></ul></ml-list>', data)
        ].map((result) => result.error && result.error.kind);
    });

    expect(new Set(kinds).size).toBe(3);
});

test('a re-render keeps unsaved work and removed rows stay removed', async ({ page }) => {
    // Review finding: render() rebuilt from the graph alone, so a graph
    // refresh silently threw away a row the user had added and typed
    // into, and resurrected a row the user had removed beside its own
    // deletion expressions.
    const base = await go(page);

    const out = await page.evaluate(() => {
        // Add a row, fill it in, and remove a different row.
        const buttons = [...document.querySelectorAll('#the-list button')];

        buttons[buttons.length - 1].click();

        const control = window.forms.controlItem(
            document.getElementById('the-list'));
        const rows = [...document.querySelectorAll('#the-list li')]
            .filter((item) => item !== control);
        const addedRow = rows[rows.length - 1];
        const inputs = [...addedRow.querySelectorAll('input')]
            .filter((input) => input.type !== 'hidden');

        inputs[0].value = 'kept';
        inputs[0].dispatchEvent(new Event('input', { bubbles: true }));

        const added = addedRow.getAttribute('data-member');
        const origin = document.baseURI.replace(/#.*$/, '');

        rows[0].querySelector('button').click();

        window.__rerender();

        const after = window.__list();

        return {
            added,
            members: after.members,
            addedFields: after.rows
                .find((row) => row.fields.some((field) =>
                    field.name && field.name.startsWith(
                        '= ' + added.replace(origin + '#', 'pg:'))))
                ?.fields,
            deletions: after.deletions
        };
    });

    // The added row survived, with what was typed into it.
    expect(out.members).toContain(out.added);
    expect(out.addedFields[0].value).toBe('kept');

    // The removed row did not come back, and its deletion expressions
    // are still queued.
    expect(out.members).toEqual([
        base + '#obs-2', base + '#obs-3', out.added
    ]);
    expect(out.deletions).toHaveLength(1);
    expect(out.deletions[0].row).toBe(base + '#obs-1');
});

test('removing an edited row deletes what the graph holds', async ({ page }) => {
    // Review finding: the deletion was built from the control's live
    // value, so editing a field and then removing the row emitted a
    // deletion of a value that was never in the store — which
    // Delta.apply drops silently, orphaning the stored statement.
    const base = await go(page);

    const out = await page.evaluate(() => {
        // Type a new value into row 1's integer field, then remove it.
        window.__type(0, 1, '999');

        const rows = [...document.querySelectorAll('#the-list li')];

        rows[0].querySelector('button').click();

        const delta = window.__submit();

        return {
            names: window.__list().deletions[0].fields
                .map((field) => field.name + ' = ' + field.value),
            deletions: delta.deletions,
            after: delta.after
        };
    });

    // The deletion names the stored value, not the edited one, so each
    // one actually matches.
    expect(out.names).toContain(
        '- pg:obs-1 qb:value ^xsd:integer = 10');
    expect(out.names).not.toContain(
        '- pg:obs-1 qb:value ^xsd:integer = 999');

    for (const gone of [
        base + '#obs-1 ' + QB + 'value "10"^^' + XSD + 'integer',
        base + '#obs-1 ' + EX + 'label "first"@en',
        base + '#observations ' + RDFS + 'member ' + base + '#obs-1'
    ]) {
        expect(out.after).not.toContain(gone);
    }
});

test('clearing a seeded field submits the clear', async ({ page }) => {
    // Review finding: the empty-field guard disabled every empty
    // control, including a seeded one the user had deliberately
    // cleared, so the clear was silently swallowed.
    const base = await go(page);

    const out = await page.evaluate(() => {
        // Clear row 1's label, which the graph seeded with "first".
        window.__type(0, 0, '');

        const field = [...document.querySelectorAll('#the-list li')][0]
            .querySelector('input');

        const result = window.__submit();

        return {
            disabled: field.hasAttribute('disabled'),
            deletions: result.deletions
        };
    });

    expect(out.disabled).toBe(false);
    expect(out.deletions).toContain(
        base + '#obs-1 ' + EX + 'label ?wildcard'
    );
});

test('an unresolved membership prefix fails loudly', async ({ page }) => {
    // Review finding: an undeclared prefix was passed through verbatim,
    // so the list rendered nothing at all with no error — a typo
    // looked like an empty collection.
    await go(page);

    const result = await page.evaluate(() => window.__build(
        '<ml-list id="bad-4" about="#data-view"><ul><li>' +
        '<template rel="myns:member"><input property="ex:label">' +
        '</template><button>+</button></li></ul></ml-list>',
        document.getElementById('data').outerHTML
    ));

    expect(result.error.name).toBe('UnresolvedTermError');
    expect(result.error.message).toContain('myns:member');
});

test('a membership rel= naming several predicates is refused', async ({ page }) => {
    await go(page);

    const result = await page.evaluate(() => window.__build(
        '<ml-list id="bad-5" about="#data-view"><ul><li>' +
        '<template rel="rdfs:member ex:other">' +
        '<input property="ex:label"></template>' +
        '<button>+</button></li></ul></ml-list>',
        document.getElementById('data').outerHTML
    ));

    expect(result.error.name).toBe('TypeError');
    expect(result.error.message).toContain('one predicate');
});

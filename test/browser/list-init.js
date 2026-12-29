/*
 * In-page harness for the list fixture.
 *
 * Registers the element, extracts the document's graph, attaches it to
 * the form, and exposes the helpers the tests drive. The element lives
 * here rather than in the page because defining it is part of what the
 * test exercises — the same split the other fixtures use.
 */

import * as forms from '../../dist/enhanced-forms.js';

window.forms = forms;

if (!customElements.get('ml-list')) {
    customElements.define('ml-list', forms.ListElement);
}

const doc = document;
const form = doc.getElementById('the-form');
const list = doc.getElementById('the-list');

/**
 * Extract the whole document, attach it, and leave the result on
 * window.
 *
 * The extraction is the whole document on purpose: the data sits
 * outside the form, which is the point of the design.
 */
const graph = forms.extract(doc);

window.__graph = graph;

try {
    forms.attach(form, graph);
    window.__setupError = null;
}
catch (e) {
    window.__setupError = { name: e.name, kind: e.kind, message: e.message };
}

/**
 * What the list currently shows, read from the DOM rather than from
 * the element's own state.
 *
 * @returns {object} The rows, each row's fields, and the control item.
 */
window.__list = function () {
    const items = [...list.querySelectorAll('li')];
    const control = forms.controlItem(list);
    const rows = items.filter((item) => item !== control);

    return {
        rowCount: rows.length,
        members: rows.map((row) => row.getAttribute('data-member')),
        rows: rows.map((row) => ({
            fields: [...row.querySelectorAll('input, select, textarea')]
                .filter((field) => field.type !== 'hidden')
                .map((field) => ({
                    name: field.getAttribute('name'),
                    value: field.getAttribute('value')
                })),
            hidden: [...row.querySelectorAll('input[type="hidden"]')]
                .map((input) => ({ name: input.name, value: input.value })),
            text: row.textContent.replace(/\s+/g, ' ').trim()
        })),
        // Deletion fields live in the place a removed row was.
        deletions: [...list.querySelectorAll('[data-deletions]')]
            .map((holder) => ({
                row: holder.getAttribute('data-deletions'),
                fields: [...holder.querySelectorAll('input')]
                    .map((input) => ({ name: input.name, value: input.value }))
            })),
        control: control ? {
            buttons: control.querySelectorAll('button').length,
            hasTemplate: Boolean(control.querySelector('template'))
        } : null
    };
};

/**
 * Submit the form the way the page would, through the documented
 * pipeline, and leave the delta *and* its effect on a copy of the
 * graph behind.
 *
 * @returns {object} The delta's additions and deletions, and the
 *   statements left after applying it.
 */
window.__submit = function () {
    const data = new FormData(form);
    const delta = forms.processForm(form, data);

    const target = forms.extract(doc);

    delta.apply(target);

    const render = (quad) => {
        const subject = quad.subject.termType === 'BlankNode' ?
            '_:' + quad.subject.value : quad.subject.value;
        const object = quad.object;

        if (object.termType === 'Literal') {
            let out = '"' + object.value + '"';

            if (object.language) out += '@' + object.language;
            else if (object.datatype) out += '^^' + object.datatype.value;

            return subject + ' ' + quad.predicate.value + ' ' + out;
        }

        if (object.termType === 'Variable') {
            return subject + ' ' + quad.predicate.value + ' ?wildcard';
        }

        return subject + ' ' + quad.predicate.value + ' ' +
            (object.termType === 'BlankNode' ?
                '_:' + object.value : object.value);
    };

    return {
        entries: [...data.entries()],
        additions: delta.additions.map(render).sort(),
        deletions: delta.deletions.map(render).sort(),
        after: target.statements.map(render).sort()
    };
};

/**
 * Click a button by index within the list.
 *
 * @param {number} index - Which button, in document order.
 */
window.__click = function (index) {
    const buttons = [...list.querySelectorAll('button')];
    const button = buttons[index];

    if (button) button.click();
};

/**
 * Type into a visible field of a row and announce it, the way a user
 * would.
 *
 * @param {number} row - The row index.
 * @param {number} field - The field index within the row.
 * @param {string} value - What to type.
 */
window.__type = function (row, field, value) {
    const items = [...list.querySelectorAll('li')];
    const control = forms.controlItem(list);
    const rows = items.filter((item) => item !== control);
    const inputs = [...rows[row].querySelectorAll('input')]
        .filter((input) => input.type !== 'hidden');

    inputs[field].value = String(value);
    inputs[field].dispatchEvent(new Event('input', { bubbles: true }));
    inputs[field].dispatchEvent(new Event('change', { bubbles: true }));
};

/**
 * Build a page with arbitrary list markup, extract and attach, and
 * report what happened. Used for the failure modes.
 *
 * @param {string} markup - The form's inner markup.
 * @param {string} [data] - RDFa to install outside the form.
 * @returns {object} The setup error, if any.
 */
window.__build = function (markup, data = '') {
    const holder = doc.createElement('div');
    const formId = 'build-' + Math.random().toString(36).slice(2, 8);

    holder.innerHTML = data;
    doc.body.appendChild(holder);

    const formHolder = doc.createElement('form');

    formHolder.id = formId;
    formHolder.innerHTML = markup;
    doc.body.appendChild(formHolder);

    const result = { form: formId, holder: holder.id };

    try {
        const g = forms.extract(doc);

        forms.attach(formHolder, g);
        result.error = null;
    }
    catch (e) {
        result.error = { name: e.name, kind: e.kind, message: e.message };
    }

    holder.remove();
    formHolder.remove();

    return result;
};

/**
 * Put a blank-node member into the document's graph and re-render, so
 * the bnode row case is exercised against a real blank node rather
 * than a fragment that looks like one.
 *
 * A blank node cannot be written as markup, so it cannot live in the
 * fixture; it has to be seeded.
 *
 * @returns {object} The identity the graph gave the row.
 */
window.__seedBnode = function () {
    const store = window.__graph;
    const row = store.bnode('seeded');
    const member = store.sym('http://www.w3.org/2000/01/rdf-schema#member');

    store.add(store.sym(window.__base() + '#observations'), member, row);
    store.add(row, store.sym('https://example.com/vocab#label'),
        store.literal('blank', ''));

    list.render();

    return '_:' + row.value;
};

/**
 * Re-render the list, as a graph refresh would.
 */
window.__rerender = function () {
    list.render();
};

/**
 * The document base, for building IRIs the way the page does.
 *
 * @returns {string} The base URI.
 */
window.__base = function () {
    return document.baseURI.replace(/#.*$/, '');
};

window.__ready = true;

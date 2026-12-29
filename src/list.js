/*
 * ml-list: an editable list over a collection in the graph.
 *
 * The element renders its rows from the graph, not from markup. The
 * collection comes from the view's `iivv:subject`; the membership
 * predicate comes from the prototype row's own `rel=`; and the rows
 * are whatever the graph says the collection has, in the order the
 * graph gives them. Pre-rendered row markup in the page is ignored,
 * because the graph is the pre-population — the page carries data,
 * the element draws it.
 *
 * The shape, with the prototype in a `<template>` inside the trailing
 * (control) `<li>`:
 *
 *   <ml-list about="#list-view">
 *     <ul>
 *       <li><template rel="rdfs:member">
 *         <span><input property="#sku" datatype="xsd:string"></span>
 *         <button type="button">×</button>
 *       </template></li>
 *       <li><button type="button">+</button></li>
 *     </ul>
 *   </ml-list>
 *
 * The `<template>` is what keeps the prototype out of the extracted
 * graph: template content lives in `.content`, which the extractor
 * does not walk, so a prototype naming predicates contributes no
 * phantom statements.
 *
 * Everything is containment: `collection <membership> row` per row,
 * and each row's fields as plain statements about the row. No
 * `rdf:List`, no ordering, no invented attributes. Which button adds
 * and which removes follows from position — the last `<li>` holds the
 * add button, a `<li>` that is a row holds remove buttons — so the
 * page declares nothing extra.
 *
 * Removal rides the ordinary submit path. A row's remove button swaps
 * the row for hidden inputs carrying the deletion expressions proved
 * in test/list-kv.test.js. Those hidden inputs are the "list
 * continuity" the README anticipated.
 *
 * Row identity for an added row is a minted named IRI: the document
 * base, `#`, and a fresh identifier. Rows that came from the graph
 * keep whatever identity the graph gave them, IRI or blank node —
 * test/list-kv.test.js shows both are editable — and that identity is
 * what their fields and their deletion expressions name.
 */

import { FormElement } from './element.js';
import { REL } from './vocab.js';
import { expandFields, buildNameExpression, fieldSpec, renderTerm }
    from './fields.js';
import { formPrefixes } from './attach.js';
import { subjectOf } from '@methodandstructure/rdfa-utils';

/** The element's tag name. */
export const LIST_TAG = 'ml-list';

/** How a deletion expression begins. */
export const DELETE_OPERATOR = '-';

/**
 * The shadow root.
 *
 * The page's own `<ul>` and its `<li>`s project through the slot. The
 * element ships no row markup: which `<li>` is a row and which is the
 * control is the light DOM's business.
 */
const TEMPLATE = `
<style>
    :host { display: block; }
    :host([hidden]) { display: none; }
    ::slotted(ul) { list-style: none; padding: 0; margin: 0; }
</style>
<ul part="list"><slot></slot></ul>
`;

/**
 * Thrown when the markup or graph does not say enough to work.
 *
 * One class with a `kind`, because every case is the same failure and
 * callers distinguish them by that field rather than by the class.
 */
export class ListSetupError extends TypeError {
    /**
     * @param {string} kind - `template`, `subject`, or `membership`.
     * @param {string} message - What is missing, and what to do.
     * @param {Element} [element] - The element that failed.
     */
    constructor (kind, message, element = null) {
        super(message);

        this.name = 'ListSetupError';
        this.kind = kind;
        this.element = element;
    }
}

/**
 * The trailing light-DOM `<li>`, which carries the prototype and the
 * add control.
 *
 * @param {Element} root - The list element.
 * @returns {?Element} The control item, or null.
 */
export const controlItem = function (root) {
    return [...root.querySelectorAll('li')].pop() || null;
};

/**
 * The prototype row's `<template>`.
 *
 * @param {Element} root - The list element.
 * @returns {?Element} The template, or null.
 */
export const prototypeTemplate = function (root) {
    const item = controlItem(root);

    return item ? item.querySelector('template') : null;
};

/**
 * Resolve a membership `rel=` to an absolute predicate URI.
 *
 * Uses the document's prefixes, the same resolution the extractor
 * applies to RDFa `rel=`, so `rdfs:member` on the prototype and
 * `rdfs:member` in the page's data name one predicate.
 *
 * @param {string} value - The `rel=` value as written.
 * @param {object} prefixes - Prefix → namespace map.
 * @param {?string} base - The document base URI.
 * @returns {?string} The absolute predicate URI, or null.
 */
export const resolveMembership = function (value, prefixes = {}, base = null) {
    const first = (value || '').trim().split(/\s+/)[0];

    if (!first) return null;

    if (first.charAt(0) === '#') {
        return base ? new URL(first, base).href : null;
    }

    const colon = first.indexOf(':');

    if (colon > 0) {
        const prefix = first.substring(0, colon);

        if (prefixes[prefix]) {
            return prefixes[prefix] + first.substring(colon + 1);
        }

        return first;
    }

    return base ? new URL(first, base).href : null;
};

/**
 * The membership statement's name expression: the collection in the
 * key, the row as the value.
 *
 * Two terms and a colon. The probes in test/list-kv.test.js pin this
 * as an insertion that deletes nothing — only `=` implies a wildcard
 * delete. Both terms go through `renderTerm`, so a prefix is used
 * where one exists and the grammar never sees a bare fragment.
 *
 * @param {string} collection - The collection URI.
 * @param {string} membership - The membership predicate URI.
 * @param {object} [prefixes] - Prefix → namespace map.
 * @returns {string} `"<collection> <membership> :"`.
 */
export const membershipName = function (collection, membership,
    prefixes = {}) {

    return renderTerm(collection, prefixes) + ' ' +
        renderTerm(membership, prefixes) + ' :';
};

/**
 * A field's deletion expression.
 *
 * Specific-object form: `- <row> <predicate> ^<datatype>`, or
 * `@<language>`, or no designator at all for a plain literal. That is
 * the same rendering `buildNameExpression` emits for `=`, and the
 * designator is load-bearing: without it rdf-kv infers a plain
 * literal, which cannot match a stored typed literal, and the
 * deletion is dropped without a word. See the probes.
 *
 * @param {Element} field - The control whose value is deleted.
 * @param {object} options - Resolution options.
 * @param {string} options.subject - The row the field belongs to.
 * @param {object} [options.prefixes] - Prefix → namespace map.
 * @param {?string} [options.base] - The document base URI.
 * @param {?string} [options.value] - The value to delete; the
 *   control's own value when omitted.
 * @returns {{name: string, value: string}} The hidden input's name
 *   and value.
 */
export const deletionField = function (field, options = {}) {
    if (!options.subject) {
        throw new TypeError('deletionField() needs the row subject');
    }

    const prefixes = options.prefixes || {};
    const base = options.base || field.ownerDocument?.baseURI || null;

    const spec = fieldSpec(field, {
        prefixes,
        base,
        subject: options.subject
    });

    return {
        name: buildNameExpression(
            Object.assign({}, spec, { operator: DELETE_OPERATOR }), prefixes
        ),
        value: String(options.value ?? field.value ?? '')
    };
};

/**
 * A hidden input carrying one deletion expression.
 *
 * Hidden, not omitted: the deletion has to reach the server with the
 * rest of the form. The README's list section anticipated exactly
 * this for list continuity.
 *
 * @param {string} name - The RDF-KV name expression.
 * @param {string} value - The value to delete.
 * @param {Document} [doc] - The document to create in.
 * @returns {HTMLInputElement} The input.
 */
export const hiddenField = function (name, value, doc = document) {
    const input = doc.createElement('input');

    input.type = 'hidden';
    input.setAttribute('data-deletion', '');
    input.name = name;
    input.value = value;

    return input;
};

/**
 * A fresh identifier for a row the user added.
 *
 * An NCName-safe tail, since the identity is the document base plus
 * `#` plus this and a fragment has to be name-shaped. rdf-kv's own
 * `UUIDNCName` is its default generator, but `js-uuid-ncname` is
 * rdf-kv's dependency rather than this package's, so its shape is
 * mirrored here instead of assumed present.
 *
 * @returns {string} An identifier.
 */
export const newRowId = function () {
    const uuid = globalThis.crypto?.randomUUID?.();

    if (uuid) return 'row-' + uuid;

    return 'row-' + Math.random().toString(36).slice(2, 12);
};

/**
 * An editable list over a collection in the graph.
 *
 * @example
 * <ml-list about="#list-view">
 *   <ul>
 *     <li><template rel="rdfs:member">
 *       <span><input property="#sku"></span>
 *       <button type="button" class="remove">×</button>
 *     </template></li>
 *     <li><button type="button" class="add">+</button></li>
 *   </ul>
 * </ml-list>
 */
export class ListElement extends FormElement {
    #root = null;
    #collection = null;
    #membership = null;
    #prefixes = {};
    #base = null;
    #rows = [];
    #listening = false;

    constructor () {
        super();

        this.#root = this.attachShadow?.({ mode: 'open' }) || null;

        if (this.#root) this.#root.innerHTML = TEMPLATE;
    }

    /**
     * The collection this element lists.
     *
     * @returns {?string} The collection URI, once setup has run.
     */
    get collection () {
        return this.#collection;
    }

    /**
     * The membership predicate the prototype declares.
     *
     * @returns {?string} The predicate URI, once setup has run.
     */
    get membership () {
        return this.#membership;
    }

    /**
     * The rows currently rendered, in render order.
     *
     * @returns {Element[]} The row `<li>` elements.
     */
    get rows () {
        return [...this.#rows];
    }

    /**
     * The `<li>` carrying the prototype and the add control.
     *
     * @returns {?Element} The control item.
     */
    get control () {
        return controlItem(this);
    }

    /**
     * Resolve the collection and the membership predicate, then draw
     * the rows.
     *
     * @override
     * @throws {ListSetupError} When the markup or graph is missing
     *   something the element needs.
     */
    setup () {
        super.setup();

        const template = prototypeTemplate(this);

        if (!template) {
            throw new ListSetupError('template',
                '<' + this.localName + '> needs a <template> in its last ' +
                '<li>: that is the row to clone', this);
        }

        const doc = this.ownerDocument || document;

        this.#base = doc.baseURI;

        // The form's own prefix map, which `attach()` published and
        // which its fields were expanded with. Expanding rows against a
        // different map would let one CURIE mean two things in one form.
        this.#prefixes = this.form?.prefixes ||
            formPrefixes(doc, {}, this);

        this.#collection = this.#resolveCollection();

        // The prototype's `rel=` is where the membership predicate is
        // declared. A `rel=` directly on the control `<li>` is accepted
        // as well, since that is the README's own sketch; the template
        // wins when both are there.
        const declared = template.getAttribute('rel') !== null ?
            template.getAttribute('rel') : this.control.getAttribute('rel');

        this.#membership = resolveMembership(
            declared, this.#prefixes, this.#base
        );

        if (!this.#membership) {
            throw new ListSetupError('membership',
                '<' + this.localName + '> needs a rel= on its prototype ' +
                '<template> to name the membership predicate; give the ' +
                '<template> rel="rdfs:member" or whatever this ' +
                'collection uses', this);
        }

        if (!this.#listening) {
            this.addEventListener('click', (event) => this.#onClick(event));
            this.#listening = true;
        }

        this.render();
    }

    /**
     * The collection resource: the graph's `iivv:subject` for the
     * element's own subject.
     *
     * The element is the view; the collection is what the view is of.
     * That indirection is what lets a page describe the view in one
     * place and the data in another.
     *
     * @returns {string} The collection URI.
     * @throws {ListSetupError} When the graph says nothing about it.
     */
    #resolveCollection () {
        const view = subjectOf(this, { base: this.#base });
        const statements = this.graph && this.graph.statementsMatching(
            this.graph.sym(view), this.graph.sym(REL.subject), null
        );

        const found = statements && statements[0] &&
            statements[0].object && statements[0].object.value;

        if (!found) {
            throw new ListSetupError('subject',
                '<' + this.localName + '> found no iivv:subject (' +
                REL.subject + ') for ' + view + '; the graph has to say ' +
                'what the list is a list of', this);
        }

        return found;
    }

    /**
     * Draw the rows from the graph.
     *
     * Every row is rebuilt rather than reconciled. The graph is the
     * source of truth and the rows are derived from it; a diffing
     * renderer would be a second copy of the same state to keep
     * honest, for no gain on a list this size.
     */
    render () {
        for (const row of this.#rows) row.remove();

        this.#rows = [];

        // The list is the graph's, so row markup the page shipped is
        // not a row. The prototype `<li>` stays — it holds the
        // template and the add control.
        const control = this.control;

        for (const item of this.querySelectorAll('li')) {
            if (item !== control) item.remove();
        }

        const members = this.graph.statementsMatching(
            this.graph.sym(this.#collection),
            this.graph.sym(this.#membership),
            null
        ) || [];

        for (const statement of members) {
            this.#appendRow(identityOf(statement.object));
        }
    }

    /**
     * Clone the prototype into a row, seed it from the graph, and put
     * it before the control item.
     *
     * @param {string} identity - The row's subject: an IRI, or
     *   `_:label` for a blank node.
     * @returns {?Element} The new row.
     */
    #appendRow (identity) {
        const template = prototypeTemplate(this);

        if (!template) return null;

        const row = (this.ownerDocument || document).createElement('li');

        // Recorded rather than asserted: this row is already a member,
        // so the RDFa it contributes on submit is its fields alone.
        row.setAttribute('data-member', identity);
        row.append(template.content.cloneNode(true));

        // In the document before expansion, not after: an expanded
        // field inherits `lang` from its ancestors, and a detached row
        // has none. Expanding first would silently drop the language
        // tag from every field of every row.
        const control = this.control;

        if (control && control.parentElement) {
            control.parentElement.insertBefore(row, control);
        }
        else {
            this.append(row);
        }

        // The row's fields are the row's own assertions. They sit
        // inside the prototype's `rel=`, which is what declares the
        // membership predicate, so the expansion needs both halves of
        // the row-subject seam: which subject to use, and to stop
        // skipping fields under a `rel=`.
        expandFields(row, this.graph, {
            prefixes: this.#prefixes,
            base: this.#base,
            subject: identity,
            inCollection: true
        });

        for (const field of row.querySelectorAll('[name]')) {
            this.#guardEmpty(field);
        }

        this.#rows.push(row);

        return row;
    }

    /**
     * An empty control asserts nothing.
     *
     * A field whose value is empty is a field the user has not filled
     * in, not an assertion of the empty string — and with a datatype
     * declared, submitting it would write `""^^xsd:integer`, which is
     * not a legal value of anything. The control keeps its expanded
     * name (so the expression is visible and debuggable) but is
     * disabled, which is what a `FormData` honours.
     *
     * The guard clears itself the moment the field stops being empty,
     * so this is not a one-way door: type into the field and it
     * submits.
     *
     * @param {Element} field - The control to guard.
     */
    #guardEmpty (field) {
        const update = () => {
            field.toggleAttribute('disabled', field.value === '');
        };

        if (!field.hasAttribute('data-empty-guard')) {
            field.setAttribute('data-empty-guard', '');
            field.addEventListener('input', update);
            field.addEventListener('change', update);
        }

        update();
    }

    /**
     * Add a row: mint an identity, clone the prototype, and carry the
     * membership statement on a hidden field.
     *
     * @returns {?Element} The new row.
     */
    addRow () {
        // The identity carries a fragment, so the collection is what
        // the base is stripped back to.
        const identity = this.#base.replace(/#.*$/, '') + '#' + newRowId();
        const row = this.#appendRow(identity);

        if (!row) return null;

        const input = hiddenField(
            membershipName(this.#collection, this.#membership, this.#prefixes),
            identity,
            this.ownerDocument || document
        );

        input.setAttribute('data-membership', '');

        // First in the row, so the membership statement is submitted
        // alongside the row's own fields rather than after them.
        row.prepend(input);

        this.#announce('add', identity);

        return row;
    }

    /**
     * Remove a row: swap it for hidden deletion fields.
     *
     * The row's own statements go one expression at a time, each with
     * its value and its datatype or language designator, and the
     * membership statement goes with them. All of it rides the normal
     * submit path.
     *
     * @param {Element} row - The row to remove.
     * @returns {boolean} True when a row was removed.
     */
    removeRow (row) {
        const identity = row.getAttribute('data-member');

        if (!identity) return false;

        const doc = this.ownerDocument || document;
        const holder = doc.createElement('span');

        holder.setAttribute('data-deletions', identity);
        holder.hidden = true;

        for (const field of row.querySelectorAll('[property]')) {
            const deletion = deletionField(field, {
                subject: identity,
                prefixes: this.#prefixes,
                base: this.#base
            });

            holder.append(hiddenField(deletion.name, deletion.value, doc));
        }

        holder.append(hiddenField(
            DELETE_OPERATOR + ' ' + membershipName(
                this.#collection, this.#membership, this.#prefixes
            ),
            identity,
            doc
        ));

        row.replaceWith(holder);

        this.#rows = this.#rows.filter((item) => item !== row);
        this.#announce('remove', identity);

        return true;
    }

    /**
     * Say that the list changed, once the DOM has settled.
     *
     * @param {string} action - `add` or `remove`.
     * @param {string} identity - The row's identity.
     */
    #announce (action, identity) {
        this.dispatchEvent(new CustomEvent('change', {
            bubbles: true,
            detail: { action, row: identity }
        }));
    }

    /**
     * Route a click by position: a button in the control `<li>` adds, a
     * button inside a row removes that row.
     *
     * @param {MouseEvent} event - The click.
     */
    #onClick (event) {
        const button = event.target && event.target.closest ?
            event.target.closest('button') : null;

        if (!button || !this.contains(button)) return;

        const item = button.closest('li');
        const control = this.control;

        if (!item || !control) return;

        if (item === control) {
            event.preventDefault();
            this.addRow();

            return;
        }

        if (this.#rows.includes(item)) {
            event.preventDefault();
            this.removeRow(item);
        }
    }
}

/**
 * The identity string for a row's subject term.
 *
 * A named node is its IRI; a blank node is `_:label`, which is the
 * spelling RDF-KV reads as a blank node on the way back in.
 *
 * @param {object} term - The membership statement's object.
 * @returns {string} The identity.
 */
export const identityOf = function (term) {
    if (!term) return null;

    return term.termType === 'BlankNode' ?
        '_:' + term.value : term.value;
};

export default ListElement;

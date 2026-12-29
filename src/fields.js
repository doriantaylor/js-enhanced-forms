/*
 * Form-field expansion.
 *
 * The job: a form control carrying `property=` (and optionally
 * `datatype=`) becomes an RDF-KV name expression whose key carries
 * operator, subject, predicate, and datatype, so that submitting the
 * form yields statements about the right resource.
 *
 * The emitted shape is fixed by the RDF-KV round-trip probe run
 * before this code was written: rdf-kv's grammar requires every term
 * to contain a colon, so the README's `= #dwell-time #sbbn-lo` form
 * parses to nothing at all — silently. Terms are therefore emitted as
 * CURIEs where a prefix is available and as absolute URIs otherwise,
 * both of which the grammar accepts.
 */

import { subjectOf, UnresolvedTermError }
    from '@methodandstructure/rdfa-utils';

/**
 * The elements that carry an expanded name expression.
 */
export const FIELD_SELECTOR =
    'input[property], select[property], textarea[property], button[property]';

/**
 * The operator RDF-KV uses to replace an existing value.
 */
export const REPLACE_OPERATOR = '=';

/**
 * The datatype a plain literal carries when none is given.
 */
export const XSD_STRING = 'http://www.w3.org/2001/XMLSchema#string';

/**
 * Split a term into the namespace part and the local name.
 *
 * Only a fragment or a trailing path segment is treated as local, so
 * `https://example.com/page#term` splits to `…/page#` + `term` but
 * `https://example.com/` does not split at all.
 *
 * @param {string} term - An absolute URI or CURIE.
 * @returns {?{namespace: string, local: string}} The split, or null.
 */
const splitTerm = function (term) {
    if (!term || typeof term !== 'string') return null;

    // A CURIE already has its prefix as the namespace.
    if (/^[A-Za-z_][\w.-]*:/.test(term) &&
        !/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(term)) {

        const colon = term.indexOf(':');
        const prefix = term.substring(0, colon);

        // Scheme-like values (`xsd:integer`, `urn:uuid:…`) need no
        // rewriting; anything else is already in emitted form.
        return { namespace: prefix + ':', local: term.substring(colon + 1) };
    }

    const hash = term.lastIndexOf('#');

    if (hash > 0 && hash < term.length - 1) {
        return { namespace: term.substring(0, hash + 1),
            local: term.substring(hash + 1) };
    }

    const slash = term.lastIndexOf('/');

    if (slash > 0 && slash < term.length - 1) {
        return { namespace: term.substring(0, slash + 1),
            local: term.substring(slash + 1) };
    }

    return null;
};

/**
 * Render a term for emission, as a CURIE when the prefix map knows its
 * namespace and as an absolute URI otherwise.
 *
 * @param {string} term - The absolute URI to render.
 * @param {object} prefixes - Prefix → namespace map.
 * @returns {string} A grammar-legal RDF-KV term.
 */
export const renderTerm = function (term, prefixes = {}) {
    if (!term) return null;

    const split = splitTerm(term);

    if (!split) return term;

    for (const [prefix, namespace] of Object.entries(prefixes)) {
        if (!prefix) continue;

        if (split.namespace === namespace) return prefix + ':' + split.local;
    }

    return term;
};

/**
 * A field specification, as derived from the DOM.
 *
 * @typedef {object} FieldSpec
 * @property {?string} subject - The absolute subject URI.
 * @property {?string} predicate - The absolute predicate URI.
 * @property {?string} datatype - The absolute datatype URI.
 * @property {?string} language - A language tag.
 * @property {string} operator - The RDF-KV operator.
 */

/**
 * Build an RDF-KV name expression from a field specification.
 *
 * Every term is rendered through `renderTerm`, so the result is
 * always something rdf-kv's grammar accepts — and never the README's
 * fragment form, which it silently ignores.
 *
 * @param {FieldSpec} spec - What the field asserts.
 * @param {object} [prefixes] - Prefix → namespace map for CURIE
 *   rendering.
 * @returns {string} An RDF-KV name expression.
 */
export const buildNameExpression = function (spec, prefixes = {}) {
    if (!spec || typeof spec !== 'object') {
        throw new TypeError('buildNameExpression() needs a field spec');
    }

    const predicate = spec.predicate;

    if (!predicate) {
        throw new TypeError('A field spec needs a predicate');
    }

    const parts = [spec.operator || REPLACE_OPERATOR];

    // The subject is carried in the key rather than left to the
    // processor's constructor option, so one form can address more
    // than one resource and the expression reads as self-contained.
    if (spec.subject) parts.push(renderTerm(spec.subject, prefixes));

    parts.push(renderTerm(predicate, prefixes));

    if (spec.language) {
        parts.push('@' + spec.language);
    }
    else if (spec.datatype && spec.datatype !== XSD_STRING) {
        parts.push('^' + renderTerm(spec.datatype, prefixes));
    }

    return parts.join(' ');
};

/**
 * The absolute datatype a field declares, if any.
 *
 * @param {Element} field - The form control.
 * @param {object} [prefixes] - Prefix → namespace map.
 * @param {?string} [base] - The absolute base URI.
 * @returns {?string} The datatype URI, or null for a plain literal.
 */
export const datatypeOf = function (field, prefixes = {}, base = null) {
    const declared = field.getAttribute('datatype');

    if (declared === null) return null;

    const trimmed = declared.trim();

    if (trimmed === '') return null;

    return resolveTerm(trimmed, prefixes, base, 'datatype');
};

/**
 * URL schemes that appear in RDF-position terms without being CURIEs.
 *
 * `urn:uuid:…` is a resource, not a CURIE with the prefix `urn`, and
 * an implementation reference may be a `mailto:` or a `data:` URI.
 * Anything else with a colon and no declaration is treated as a CURIE
 * and required to resolve, so a typo fails loudly instead of
 * becoming a relative URI in the store.
 */
const NON_CURIE_SCHEMES = new Set([
    'urn', 'mailto', 'tel', 'data', 'javascript', 'file', 'about'
]);

/**
 * Resolve one RDFa-ish term against a prefix map and a base URI.
 *
 * Fragment-relative values (`#sbbn-lo`) resolve against the document
 * base, which is how the README's markup addresses same-document
 * predicates. Leaving them relative would hand rdflib a term it
 * rejects as non-absolute, and rdf-kv a term its grammar drops.
 *
 * An unknown CURIE prefix is an error, not a passthrough: the emitted
 * name expression would carry `foo:bar`, rdf-kv would accept it as a
 * scheme-URI, and the store would then hold a relative datatype or
 * predicate that nothing can dereference. Failing here names the
 * actual problem.
 *
 * @param {string} term - The term as written.
 * @param {object} prefixes - Prefix → namespace map.
 * @param {?string} [base] - The absolute base URI.
 * @param {string} [kind] - What role the term plays, for the message.
 * @returns {?string} An absolute URI.
 * @throws {UnresolvedTermError} When the term cannot be made absolute.
 */
export const resolveTerm = function (term, prefixes = {}, base = null,
    kind = 'term') {

    if (!term) return null;

    const colon = term.indexOf(':');

    if (colon < 0) {
        // No colon, so not a CURIE: a fragment or path against the
        // document base.
        if (!base) throw new UnresolvedTermError(term, kind);

        return new URL(term, base).href;
    }

    const prefix = term.substring(0, colon);
    const local = term.substring(colon + 1);

    if (prefix === '') {
        // The default prefix, as in `:term`. Only a colon with
        // nothing after it is the default *prefix*; `:foo` with no
        // `''` declared is an unresolvable term, not a resource.
        if (prefixes['']) return prefixes[''] + local;

        throw new UnresolvedTermError(term, kind);
    }

    if (prefixes[prefix]) return prefixes[prefix] + local;

    // An absolute URI, either `scheme://…` or a non-CURIE scheme.
    if (local.startsWith('//')) return term;

    if (NON_CURIE_SCHEMES.has(prefix.toLowerCase())) return term;

    throw new UnresolvedTermError(term, kind);
};

/**
 * Build the field specification for one form control.
 *
 * @param {Element} field - The form control carrying `property=`.
 * @param {object} [options] - Resolution options.
 * @param {?string} [options.base] - An explicit base URI.
 * @param {object} [options.prefixes] - Prefix → namespace map.
 * @param {?string} [options.subject] - A subject the caller supplies,
 *   overriding what the field's own RDFa ancestry resolves to. A
 *   cloned list row is the case: its fields sit inside the row's
 *   `rel=`, whose subject is the collection, but the statements
 *   belong to the row.
 * @returns {FieldSpec} What this field asserts.
 */
export const fieldSpec = function (field, options = {}) {
    const prefixes = options.prefixes || {};
    const base = options.base || field.ownerDocument?.baseURI || null;
    const property = (field.getAttribute('property') || '').trim();

    if (!property) {
        throw new TypeError(
            'A field needs a property= attribute to be expanded'
        );
    }

    // The first property is the one the field asserts; a control with
    // several is not a shape the README describes.
    const predicate = resolveTerm(
        property.split(/\s+/)[0], prefixes, base, 'property'
    );

    // Language and datatype are mutually exclusive on a literal.
    // An explicit `datatype=` always wins: it says exactly what the
    // value is, while an inherited `lang` is ambient context (the
    // fixture page is `<html lang="en">`, and every numeric field
    // would otherwise silently become a language-tagged string).
    const datatype = datatypeOf(field, prefixes, base);
    const language = datatype ? null : (
        field.getAttribute('lang') ||
        field.closest('[lang]')?.getAttribute('lang') || null);

    return {
        operator: REPLACE_OPERATOR,
        subject: options.subject ?? subjectOf(field, { base }),
        predicate,
        datatype,
        language
    };
};

/**
 * Render a value from the graph for a form control.
 *
 * The lexical form is passed through unchanged, which is what a form
 * control wants: `"10"^^xsd:integer` displays as `10` and
 * `"1.0"^^xsd:decimal` as `1.0`, each already round-tripping through
 * the same expression on submit. Reformatting by datatype here would
 * be wrong as well as lossy — it would turn `1.0` into `1` and change
 * what the user submits.
 *
 * @param {object} literal - An rdflib Literal.
 * @returns {string} The lexical form.
 */
export const formatValue = function (literal) {
    if (!literal) return '';

    return String(literal.value);
};

/**
 * Is this field inside a `rel=` ancestor, and thus part of a
 * collection or list that this milestone does not handle?
 *
 * @param {Element} field - The form control.
 * @returns {boolean} True when such an ancestor exists.
 */
export const inCollection = function (field) {
    for (let node = field.parentElement; node; node = node.parentElement) {
        if (node.getAttribute('rel') !== null) return true;
    }

    return false;
};

/**
 * Expand every RDFa-annotated form control under a root.
 *
 * Each control gets a `name=` carrying its RDF-KV key and, where the
 * graph has something to say, a `value=` seeded from it. An author's
 * own `value=` is preserved when the graph is silent.
 *
 * Two options exist for the list element's row clones, and only that
 * case. A cloned row's fields sit inside the row's `rel=`, which
 * declares the membership predicate, so the ordinary path would skip
 * them as collection members and would resolve their subject to the
 * collection rather than to the row. Passing `subject` and
 * `inCollection: true` together says "these fields are the row's own
 * assertions": the subject override names the row, and the
 * collection skip is lifted for this invocation. The form-level path
 * passes neither.
 *
 * @param {Element|Document} root - Where to look for controls.
 * @param {?object} graph - The rdflib store to seed values from.
 * @param {object} [options] - Expansion options.
 * @param {object} [options.prefixes] - Prefix → namespace map.
 * @param {?string} [options.base] - An explicit base URI.
 * @param {?string} [options.subject] - A subject every expanded field
 *   asserts about, instead of its own RDFa ancestry.
 * @param {boolean} [options.inCollection] - Expand fields that sit
 *   inside a `rel=` ancestor rather than skipping them.
 * @returns {Element[]} The controls that were expanded.
 */
export const expandFields = function (root, graph, options = {}) {
    const prefixes = options.prefixes || {};
    const fields = [];
    const scope = root.querySelectorAll ?
        root.querySelectorAll(FIELD_SELECTOR) : [];

    for (const field of scope) {
        if (field.hasAttribute('rel')) continue;

        // A row a custom element rendered belongs to that element: it
        // expands its own fields with the row's subject, and a
        // form-level pass would overwrite them with the form's. The
        // check is skipped for the row-scoped invocation, which is that
        // element doing its own expansion.
        if (!options.subject && field.closest('[data-list-row]')) continue;

        if (!options.inCollection && inCollection(field)) continue;

        const spec = fieldSpec(field, {
            prefixes,
            base: options.base,
            subject: options.subject
        });

        field.setAttribute('name', buildNameExpression(spec, prefixes));

        const seeded = graph ? seedValue(graph, spec) : null;

        if (seeded !== null) setFieldValue(field, seeded);

        fields.push(field);
    }

    return fields;
};

/**
 * Put a seeded value into a control in the way that control actually
 * reads it.
 *
 * `value=` is the right attribute only for `<input>`. A `<textarea>`'s
 * content is its text, a `<select>`'s is whichever `<option>` is
 * selected, and a `<button>`'s is its label — setting `value=` on
 * those sets an attribute the browser and a `FormData` both ignore.
 *
 * @param {Element} field - The form control.
 * @param {string} value - The lexical form to seed.
 */
export const setFieldValue = function (field, value) {
    switch (field.localName) {
        case 'textarea':
            field.textContent = value;
            break;

        case 'select': {
            const options = [...field.options];

            // Match on the option's value, falling back to its label,
            // so `<option>10</option>` works as well as
            // `<option value="10">`.
            const match = options.find((option) =>
                option.value === value || option.textContent.trim() === value);

            if (match) match.selected = true;
            break;
        }

        case 'button':
            field.setAttribute('value', value);

            if (!field.textContent.trim()) field.textContent = value;
            break;

        default:
            field.setAttribute('value', value);
    }
};

/**
 * Look up the value a field should start with.
 *
 * @param {object} graph - The rdflib store.
 * @param {FieldSpec} spec - The field's specification.
 * @returns {?string} The lexical form, or null when the graph is
 *   silent about this subject and predicate.
 */
export const seedValue = function (graph, spec) {
    if (!graph || !spec.subject || !spec.predicate) return null;

    // A blank node row is spelled `_:label`, which is what RDF-KV reads
    // back, but `sym()` would make a named node of it — a node with a
    // colon in its IRI that matches nothing in the store. The store's
    // own blank-node factory is the one that finds the statements.
    const subject = spec.subject.startsWith('_:') ?
        graph.bnode(spec.subject.substring(2)) : graph.sym(spec.subject);

    const statements = graph.statementsMatching(
        subject, graph.sym(spec.predicate), null
    );

    if (!statements || !statements.length) return null;

    return formatValue(statements[0].object);
};


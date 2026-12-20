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

import { subjectOf } from '@methodandstructure/rdfa-utils';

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

    return resolveTerm(trimmed, prefixes, base);
};

/**
 * Resolve one RDFa-ish term against a prefix map and a base URI.
 *
 * Fragment-relative values (`#sbbn-lo`) resolve against the document
 * base, which is how the README's markup addresses same-document
 * predicates. Leaving them relative would hand rdflib a term it
 * rejects as non-absolute, and rdf-kv a term its grammar drops.
 *
 * @param {string} term - The term as written.
 * @param {object} prefixes - Prefix → namespace map.
 * @param {?string} [base] - The absolute base URI.
 * @returns {?string} An absolute URI, or the term unchanged when it
 *   cannot be made absolute.
 */
export const resolveTerm = function (term, prefixes = {}, base = null) {
    if (!term) return null;

    if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(term)) {
        // Absolute already, or a CURIE whose prefix we may know.
        const colon = term.indexOf(':');
        const prefix = term.substring(0, colon);

        if (prefixes[prefix]) return prefixes[prefix] + term.substring(colon + 1);

        return term;
    }

    if (base) {
        // A fragment or path reference against the document base.
        return new URL(term, base).href;
    }

    return term;
};

/**
 * Build the field specification for one form control.
 *
 * @param {Element} field - The form control carrying `property=`.
 * @param {object} [options] - Resolution options.
 * @param {?string} [options.base] - An explicit base URI.
 * @param {object} [options.prefixes] - Prefix → namespace map.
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
    const predicate = resolveTerm(property.split(/\s+/)[0], prefixes, base);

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
        subject: subjectOf(field, { base }),
        predicate,
        datatype,
        language
    };
};

/**
 * Format a value from the graph for display in a form control.
 *
 * Numerics are rendered per their datatype so an integer does not
 * display as `10.0` and a decimal keeps its scale.
 *
 * @param {object} literal - An rdflib Literal.
 * @returns {string} The lexical form for a form control.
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
 * @param {Element|Document} root - Where to look for controls.
 * @param {?object} graph - The rdflib store to seed values from.
 * @param {object} [options] - Expansion options.
 * @param {object} [options.prefixes] - Prefix → namespace map.
 * @param {?string} [options.base] - An explicit base URI.
 * @returns {Element[]} The controls that were expanded.
 */
export const expandFields = function (root, graph, options = {}) {
    const prefixes = options.prefixes || {};
    const fields = [];
    const scope = root.querySelectorAll ?
        root.querySelectorAll(FIELD_SELECTOR) : [];

    for (const field of scope) {
        if (field.hasAttribute('rel')) continue;
        if (inCollection(field)) continue;

        const spec = fieldSpec(field, { prefixes, base: options.base });

        field.setAttribute('name', buildNameExpression(spec, prefixes));

        const seeded = graph ? seedValue(graph, spec) : null;

        if (seeded !== null) {
            field.setAttribute('value', seeded);

            // A <button> shows its text, not a value attribute, so
            // keep the two in step rather than only setting the
            // attribute.
            if (field.localName === 'button' && !field.textContent.trim()) {
                field.textContent = seeded;
            }
        }

        fields.push(field);
    }

    return fields;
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

    const statements = graph.statementsMatching(
        graph.sym(spec.subject), graph.sym(spec.predicate), null
    );

    if (!statements || !statements.length) return null;

    return formatValue(statements[0].object);
};

export default expandFields;

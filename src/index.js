/*
 * js-enhanced-forms — RDF-enhanced Web forms.
 *
 * The forms layer over js-rdfa-utils: form controls annotated with
 * RDFa become RDF-KV name expressions with values seeded from a
 * graph, and custom elements get a form-graph-aware base class.
 */

export { attach, formPrefixes } from './attach.js';

export { expandFields, buildNameExpression, fieldSpec, datatypeOf,
    resolveTerm, renderTerm, formatValue, setFieldValue, seedValue,
    inCollection,
    FIELD_SELECTOR, REPLACE_OPERATOR } from './fields.js';

export { FormElement, NoFormGraphError } from './element.js';

export { processForm } from './process.js';

export { register, lookup, has, registered, clearRegistry, resolveIRI,
    ImplementationNotFoundError } from './registry.js';

// Convenience re-exports: a page loading this one artifact should not
// have to reach for rdfa-utils or rdf-kv separately.
export { extract, subjectOf, RDfaElement } from '@methodandstructure/rdfa-utils';

export { KV } from '@methodandstructure/rdf-kv';

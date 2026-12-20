/*
 * Turning a submitted form into a graph delta.
 *
 * rdf-kv's `process()` is an instance method, because the processor
 * carries a subject, prefix map, and callback into the parse. This
 * package's contract is that a form already knows all of that — the
 * fields' `name=` expressions carry subject, predicate, and datatype —
 * so this module wires the two together and leaves the processor's
 * own surface untouched.
 */

import { KV } from '@methodandstructure/rdf-kv';
import { formPrefixes } from './attach.js';

/**
 * Process a form's data into an RDF-KV delta.
 *
 * The prefix map must match the one fields were expanded with, or a
 * CURIE in a field name resolves to something different on the way
 * back in. It is derived the same way, from the form's document.
 *
 * @param {HTMLFormElement} form - The form to read.
 * @param {object} [data] - Form data to process; `new FormData(form)`
 *   when omitted.
 * @param {object} [options] - Processing options.
 * @param {object} [options.prefixes] - Extra prefixes, as passed to
 *   `attach()`.
 * @param {object} [options.subject] - A fallback subject for name
 *   expressions that carry none.
 * @param {Function} [options.callback] - Passed to the `KV`
 *   constructor, applied to each term.
 * @returns {object} The frozen delta with `additions` and `deletions`.
 */
export const processForm = function (form, data, options = {}) {
    if (!form || typeof form.querySelectorAll !== 'function') {
        throw new TypeError('processForm() needs a form element');
    }

    const doc = form.ownerDocument || document;
    const prefixes = formPrefixes(doc, options.prefixes);

    // A subject is required by the constructor even when every field
    // name carries its own; the document URI is the RDFa default.
    // Same normalization as formPrefixes(), or the prefix namespace
    // and the fallback subject would disagree about "the document".
    const documentURI = doc.baseURI.replace(/#.*$/, '');

    const fallback = options.subject ||
        form.graph?.sym(documentURI) ||
        { termType: 'NamedNode', value: documentURI };

    const kv = new KV({ subject: fallback, prefixes,
        callback: options.callback || null });

    return kv.process(data || new FormData(form));
};

export default processForm;

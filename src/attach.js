/*
 * The entry point: associate a graph with a form, wake the elements
 * that were standing by, and expand the form's fields.
 */

import { FormElement } from './element.js';
import { expandFields } from './fields.js';
import { INITIAL_PREFIXES, collectPrefixes }
    from '@methodandstructure/rdfa-utils';

/**
 * Build a prefix map for a form's field expressions.
 *
 * The document base gets a prefix of its own so same-document
 * subjects and predicates render as CURIEs, which reads far better
 * than repeating an absolute URI in every control's `name=`.
 *
 * The document's own declarations are folded in, from the form
 * element's RDFa ancestry and from the document as a whole. Without
 * them a form using `prefix="ex: …"` would fail to resolve its own
 * fields: the CURIE would reach `resolveTerm` with no `ex:`, which is
 * a loud error rather than a wrong URI, but it is an error the page
 * has already answered in its markup.
 *
 * @param {Document} doc - The document to derive prefixes from.
 * @param {object} [extra] - Caller-supplied prefixes, which win.
 * @param {Element} [scope] - Where to start collecting declarations;
 *   the form itself when the caller has one.
 * @returns {object} Prefix → namespace map.
 */
export const formPrefixes = function (doc, extra = {}, scope = null) {
    const prefixes = Object.assign({}, INITIAL_PREFIXES);

    if (scope && typeof scope.getAttribute === 'function') {
        Object.assign(prefixes, collectPrefixes(scope));
    }

    if (doc && doc.documentElement) {
        Object.assign(prefixes, collectPrefixes(doc.documentElement));
    }

    if (doc && doc.baseURI) {
        // The document's own namespace, as a fragment prefix.
        prefixes.pg = doc.baseURI.replace(/#.*$/, '') + '#';
    }

    return Object.assign(prefixes, extra);
};

/**
 * Associate an RDF graph with a form and bring its subtree to life.
 *
 * Sets `form.graph`, walks the subtree for standing-by custom
 * elements and runs their `setup()`, then expands the form's RDFa
 * form controls into RDF-KV name expressions with values seeded from
 * the graph.
 *
 * Idempotent for the same graph: calling it twice neither re-runs
 * element setup nor disturbs a control the user has edited.
 *
 * @param {HTMLFormElement} form - The form to attach to.
 * @param {object} graph - The rdflib store holding the form's data.
 * @param {object} [options] - Attachment options.
 * @param {object} [options.prefixes] - Extra prefixes for field
 *   expressions.
 * @returns {HTMLFormElement} The form, for chaining.
 */
export const attach = function (form, graph, options = {}) {
    if (!form || typeof form.querySelectorAll !== 'function') {
        throw new TypeError('attach() needs a form element');
    }

    if (!graph) {
        throw new TypeError('attach() needs a graph');
    }

    if (form.graph === graph) return form;

    // A *different* graph is a replacement, not a re-attach. Elements
    // that already ran setup() against the old graph must be reset or
    // they would be skipped below and never see the new data.
    if (form.graph) {
        for (const element of form.querySelectorAll('*')) {
            if (element instanceof FormElement) element.reset();
        }
    }

    form.graph = graph;

    const doc = form.ownerDocument || document;
    const prefixes = formPrefixes(doc, options.prefixes, form);

    // Publish the map before anything expands a field with it, since
    // custom elements expand fields of their own during setup.
    form.prefixes = prefixes;

    // The form's own fields are expanded *before* the elements wake up.
    // A list element renders rows from the graph, and those rows carry
    // fields of their own; expanding the form afterwards would walk
    // into them and re-derive their subjects from the list's `about=`
    // rather than from the row. Rows belong to the element that drew
    // them.
    expandFields(form, graph, { prefixes });

    for (const element of form.querySelectorAll('*')) {
        if (!(element instanceof FormElement)) continue;
        if (element.isSetUp) continue;

        element.setup();
    }

    return form;
};


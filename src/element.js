/*
 * The forms element base class, and the driver that wakes it up.
 *
 * rdfa-utils' RDfaElement deliberately knows nothing about where a
 * graph comes from. This is where that knowledge lives: the element
 * reads `form.graph`, set by `attach()`, and stands by until it is
 * there.
 */

import { RDfaElement } from '@methodandstructure/rdfa-utils';
import { expandFields } from './fields.js';

/**
 * Thrown when `setup()` runs on an element whose form has no graph.
 *
 * A distinct class, rather than a bare Error, because it is the
 * documented contract: an element that runs `setup()` has been
 * mis-scheduled, and callers may want to distinguish that from any
 * other failure inside their own setup work.
 */
export class NoFormGraphError extends Error {
    /**
     * @param {Element} element - The element that ran too early.
     */
    constructor (element) {
        super(
            '<' + (element && element.localName) + '> ran setup() with no ' +
            'graph on its form; call attach(form, graph) first'
        );

        this.name = 'NoFormGraphError';
        this.element = element;
    }
}

/**
 * The base class for form-associated RDFa custom elements.
 *
 * Subclasses override {@link FormElement#setup} and call `super.setup()`
 * first, which performs the graph check.
 *
 * @example
 * class MyControl extends FormElement {
 *     setup () {
 *         super.setup();
 *         // …work that needs this.graph…
 *     }
 * }
 */
export class FormElement extends RDfaElement {
    #internals;

    constructor () {
        super();

        // Form association has to be declared at construction, before
        // the element upgrades, or `this.form` never populates.
        if (typeof this.attachInternals === 'function') {
            this.#internals = this.attachInternals();
        }
    }

    /**
     * The form this element is associated with, or the nearest
     * ancestor form.
     *
     * Reading `ElementInternals.form` throws unless the element opted
     * into form association, so the read is guarded rather than
     * assumed; a subclass that does not want association still gets
     * the ancestor-form fallback.
     *
     * @returns {?HTMLFormElement} The form, or null.
     */
    get form () {
        if (this.#internals) {
            try {
                if (this.#internals.form) return this.#internals.form;
            }
            catch {
                // Not a form-associated custom element; fall through
                // to the ancestor search.
            }
        }

        return this.closest ? this.closest('form') : null;
    }

    /**
     * The graph associated with this element's form.
     *
     * @returns {?object} The rdflib store, or null when none is set.
     */
    get graph () {
        const form = this.form;

        return (form && form.graph) || null;
    }

    /**
     * Do what can be done without a graph, then stand by.
     *
     * The element may well be connected before `attach()` runs; that
     * is the normal case, not an error. Setup belongs to the driver.
     */
    connectedCallback () {
        super.connectedCallback();
    }

    /**
     * Perform setup against the form's graph.
     *
     * Called by {@link attach}. Throws {@link NoFormGraphError} when
     * the form has no graph, which means the element was scheduled
     * before the driver had associated one.
     *
     * @override
     */
    setup () {
        if (!this.graph) throw new NoFormGraphError(this);

        super.setup();
    }
}

export default FormElement;

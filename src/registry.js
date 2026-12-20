/*
 * The implementation registry.
 *
 * `tfo:implementation` names a function by IRI. In an in-process
 * context that IRI is a *key into the page's own code*, not something
 * to fetch or evaluate: the page says "this IRI means this function",
 * and the graph says which IRI it wants.
 *
 * That is deliberately the least clever option available. Evaluating
 * a `javascript:` body, or importing whatever module an `https:` IRI
 * points at, both make graph-supplied text executable — and since a
 * form's data round-trips through RDF-KV, that text can arrive from
 * form input and execute on a later page load. Here, nothing in the
 * graph is ever executed; an IRI either matches a function the page
 * registered, or it fails loudly.
 *
 * Keys may be relative, which is the convenient way to write them in
 * markup (`tfo:implementation <#shiftedBBNCDF>`): both sides are
 * resolved against the same base before comparison, so a relative key
 * and an absolute lookup meet in the middle.
 */

/**
 * Thrown when a `tfo:implementation` IRI has no registered function.
 *
 * Distinct rather than a bare Error because it is the documented
 * contract: the graph asked for an implementation the page does not
 * provide, which is a wiring mistake worth naming precisely.
 */
export class ImplementationNotFoundError extends Error {
    /**
     * @param {string} iri - The resolved IRI that had no function.
     */
    constructor (iri) {
        super(
            'No implementation registered for <' + iri + '>; call ' +
            'register() with that IRI as a key'
        );

        this.name = 'ImplementationNotFoundError';
        this.iri = iri;
    }
}

/**
 * The registry itself. A plain Map behind module scope, so callers
 * get functions rather than the mutable store.
 */
const registry = new Map();

/**
 * The base a relative key or IRI resolves against.
 *
 * @param {?string} base - An explicit base, which wins.
 * @returns {string} An absolute base URI.
 */
const baseOf = function (base) {
    if (base) return base;

    if (typeof document !== 'undefined' && document.baseURI) {
        return document.baseURI;
    }

    return 'about:blank';
};

/**
 * Resolve a possibly-relative IRI against a base.
 *
 * Absolute IRIs come back unchanged, so a key written as
 * `https://example.com/page#f` matches a lookup of `#f` in the same
 * document.
 *
 * @param {string} iri - The IRI, relative or absolute.
 * @param {?string} base - An explicit base.
 * @returns {string} An absolute IRI.
 */
export const resolveIRI = function (iri, base) {
    if (!iri) throw new TypeError('An implementation IRI is required');

    const raw = typeof iri === 'string' ? iri : (iri.value || String(iri));

    return new URL(raw, baseOf(base)).href;
};

/**
 * Register implementations, keyed by IRI.
 *
 * Called either from a module or from an inline `<script>` that holds
 * an ordinary object:
 *
 *     register({ '#shiftedBBNCDF': shiftedBBNCDF });
 *
 * Registering the same IRI twice replaces the earlier function, which
 * is what makes re-registration a usable escape hatch rather than an
 * error.
 *
 * @param {object|Map} implementations - IRI → function.
 * @param {object} [options] - Registration options.
 * @param {?string} [options.base] - The base relative keys resolve
 *   against; the document base by default.
 * @returns {number} How many entries were registered.
 * @throws {TypeError} When an entry is not callable.
 */
export const register = function (implementations, options = {}) {
    if (!implementations || typeof implementations !== 'object') {
        throw new TypeError('register() needs an object or Map of IRI → function');
    }

    const entries = implementations instanceof Map ?
        implementations.entries() : Object.entries(implementations);

    let count = 0;

    for (const [iri, fn] of entries) {
        if (typeof fn !== 'function') {
            throw new TypeError(
                'Implementation for <' + iri + '> is not callable'
            );
        }

        registry.set(resolveIRI(iri, options.base), fn);
        count += 1;
    }

    return count;
};

/**
 * Look up the function registered for an IRI.
 *
 * @param {string|object} iri - The IRI from `tfo:implementation`, as a
 *   string or an RDF term.
 * @param {object} [options] - Lookup options.
 * @param {?string} [options.base] - The base relative IRIs resolve
 *   against.
 * @returns {Function} The registered function.
 * @throws {ImplementationNotFoundError} When nothing is registered.
 */
export const lookup = function (iri, options = {}) {
    const resolved = resolveIRI(iri, options.base);
    const fn = registry.get(resolved);

    if (!fn) throw new ImplementationNotFoundError(resolved);

    return fn;
};

/**
 * Is anything registered for this IRI?
 *
 * @param {string|object} iri - The IRI to test.
 * @param {object} [options] - Lookup options.
 * @returns {boolean} True when a function is registered.
 */
export const has = function (iri, options = {}) {
    try {
        return registry.has(resolveIRI(iri, options.base));
    }
    catch {
        return false;
    }
};

/**
 * The registered IRIs, sorted.
 *
 * Useful for diagnostics and for tests that assert the registry is
 * empty between cases.
 *
 * @returns {string[]} The IRIs currently registered.
 */
export const registered = function () {
    return [...registry.keys()].sort();
};

/**
 * Forget every registration.
 *
 * Exists for tests and for pages that rebuild their function set;
 * a registry that cannot be cleared is unmanageable in a long-lived
 * page.
 */
export const clearRegistry = function () {
    registry.clear();
};

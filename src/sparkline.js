/*
 * ml-sparkline: a function drawn as a sparkline, with the parameters it
 * displays editable by pointer.
 *
 * The three-function architecture, as the README describes it:
 *
 *   ui:displays  the function the picture shows (the PMF)
 *   ui:emits     the function the form submits downstream (the CDF)
 *   ui:gesture   pointer movement into parameters
 *   ui:edits     which parameters the gesture writes
 *
 * All four are resolved from the graph through the implementation
 * registry, so the element carries markup and the graph carries
 * behaviour. The element never hard-codes a distribution.
 *
 * The inputs are the single source of truth. The pointer is one of
 * several ways to write to them: it computes parameters, writes them
 * through the inputs, and the renderer then reads them back. That is
 * the same contract a typed value has, and it is what keeps the
 * sparkline and the form controls from disagreeing.
 */

import { FormElement } from './element.js';
import { lookup, has } from './registry.js';
import { applyGesture, toMuNu, parametersChanged, GESTURE_TUNING }
    from './gesture.js';
import { renderPoints } from './render.js';
import { writeValue } from './drag.js';
import { placeParameters } from './parameters.js';
import { REL, TFO_REL } from './vocab.js';
import { RDF } from './vocab.js';
import { subjectOf } from '@methodandstructure/rdfa-utils';

/**
 * Re-exported so a page can build the same IRIs the element reads,
 * without re-spelling a namespace the element owns.
 */
export { IIVV, TFO, REL, TFO_REL } from './vocab.js';

/**
 * The element's shadow-root markup.
 *
 * A plain SVG with a single polygon whose `points=` attribute the
 * renderer rewrites wholesale. No incremental update and no diffing:
 * the arithmetic in the README says a redraw is 2(n+1) points, which
 * is nothing, and cleverness here would be optimising a non-problem.
 *
 * `vector-effect` keeps the stroke width constant if the box is scaled,
 * which it is, since the viewBox is normalised and CSS decides the
 * size.
 */
const TEMPLATE = `
<style>
    :host { display: inline-block; position: relative; }
    :host([hidden]) { display: none; }
    svg { display: block; width: 100%; height: 100%; overflow: visible;
        touch-action: none; cursor: ew-resize; }
    polygon { fill: currentColor; fill-opacity: 0.25;
        stroke: currentColor; stroke-width: 0.75;
        vector-effect: non-scaling-stroke; }
</style>
<svg part="plot" viewBox="0 0 100 20" preserveAspectRatio="none">
    <polygon part="curve" points=""></polygon>
</svg>
`;

/**
 * Read the objects a graph asserts for one subject and predicate.
 *
 * @param {object} graph - The rdflib store.
 * @param {string} subject - The subject URI.
 * @param {string} predicate - The predicate URI.
 * @returns {string[]} The object URIs.
 */
const objectsOf = function (graph, subject, predicate, base = null) {
    if (!graph || typeof graph.statementsMatching !== 'function') return [];

    // Both ends resolve: `about=` comes out absolute but `content=`
    // does not, so a subject and an object spelling the same resource
    // can otherwise disagree. The document base is the default because
    // every caller wants it and forgetting it fails silently.
    const resolved = absolute(subject, base || currentBase());

    const statements = graph.statementsMatching(
        graph.sym(resolved), graph.sym(predicate), null
    );

    return (statements || [])
        .map((statement) => statement.object && statement.object.value)
        .filter(Boolean)
        .map((value) => absolute(value, base));
};

/**
 * Resolve a possibly-relative IRI against a base.
 *
 * Subjects written as `about="#x"` come out absolute, but an object
 * written as `content="#x"` can come through relative — the two spellings
 * then fail to match, and the lookup silently finds nothing. Resolving
 * both ends fixes that without caring which idiom the author used.
 *
 * @param {string} iri - The IRI as it came out of the graph.
 * @param {?string} base - The absolute base.
 * @returns {string} An absolute IRI where one could be formed.
 */
const currentBase = function () {
    return typeof document !== 'undefined' && document.baseURI ?
        document.baseURI : null;
};

const absolute = function (iri, base) {
    if (!base) return iri;

    try {
        return new URL(iri, base).href;
    }
    catch {
        return iri;
    }
};

/**
 * Read a single object URI, or null.
 *
 * @param {object} graph - The rdflib store.
 * @param {string} subject - The subject URI.
 * @param {string} predicate - The predicate URI.
 * @returns {?string} The object URI.
 */
const objectOf = function (graph, subject, predicate, base = null) {
    return objectsOf(graph, subject, predicate, base)[0] || null;
};

/**
 * Turn a parameter URI into the fragment or CURIE a `property=` would
 * carry.
 *
 * A field's `property="#bn-alpha"` resolves to `…/page#bn-alpha`, and
 * the graph's parameter is the same URI, so matching is on the full
 * resolved value rather than on the fragment text.
 *
 * @param {string} uri - The parameter URI.
 * @returns {{fragment: string, local: string}} Both shapes.
 */
const termShapes = function (uri) {
    const hash = uri.lastIndexOf('#');
    const slash = uri.lastIndexOf('/');

    return {
        fragment: hash >= 0 ? uri.substring(hash) : uri,
        local: uri.substring(Math.max(hash, slash) + 1)
    };
};

/**
 * A sparkline over one function, drawn from a graph-defined widget.
 *
 * @example
 * <ml-sparkline about="#dwell-time-sparkline" id="spark">
 *     <input type="number" property="#bn-alpha" value="1.0">
 *     <input type="number" property="#bn-beta" value="1.0">
 * </ml-sparkline>
 */
export class SparklineElement extends FormElement {
    #root = null;
    #polygon = null;

    // The widget's three relations. `#model` is the tfo:Partial the form
    // emits -- the same resource the dynamical model consumes. `#displays`
    // is the *bound* display Partial, and `#order` is its
    // tfo:parameter-list, which is also the model's: display and the
    // substantive function take the same parameters in the same order.
    #model = null;
    #displays = null;
    #gesture = null;
    #order = [];

    #controls = new Map();
    #parameters = null;
    #lastRendered = null;

    // The pointer currently driving a drag, or null. Tracked by id
    // rather than as a boolean so a second finger cannot hijack a drag
    // in progress, and so a pointerup from another pointer cannot end
    // it.
    #pointerId = null;
    #origin = null;
    #originParameters = null;

    constructor () {
        super();

        this.#root = this.attachShadow?.({ mode: 'open' }) || null;

        if (this.#root) {
            this.#root.innerHTML = TEMPLATE;
            this.#polygon = this.#root.querySelector('polygon');
        }
    }

    /**
     * The drawing surface.
     *
     * @returns {?SVGElement} The SVG, or null when there is no shadow
     *   root (a non-browser import).
     */
    get plot () {
        return this.#root && this.#root.querySelector('svg');
    }

    /**
     * The polygon the renderer writes to.
     *
     * @returns {?SVGElement} The polygon, or null.
     */
    get polygon () {
        return this.#polygon;
    }

    /**
     * The function this element displays, as resolved from the graph.
     *
     * @returns {?Function} The display implementation, or null.
     */
    get display () {
        const partial = this.#displays;

        if (!partial || !this.graph) return null;

        // `spv:displays` names the bound *Partial*, which carries its own
        // arguments; the implementation is what its `tfo:function` points
        // at. Chasing the extra hop is deliberate: it is what lets the
        // display function share the substantive function's parameter
        // list while binding a different subset of values.
        const base = (this.ownerDocument || document).baseURI;
        const iri = objectOf(this.graph, partial, TFO_REL.function, base);

        if (!iri) return null;

        try {
            return lookup(iri);
        }
        catch {
            return null;
        }
    }

    /**
     * The parameters currently in the controls.
     *
     * Keyed by each control's local property name, which is what the
     * graph calls it — `bn-alpha`, not `alpha`.
     *
     * @returns {object} Parameter name → number.
     */
    get parameters () {
        const parameters = {};

        for (const [name, input] of this.#controls) {
            const value = Number(input.value);

            parameters[name] = Number.isFinite(value) ? value : 0;
        }

        return parameters;
    }

    /**
     * The current argument values, in the parameter list's order.
     *
     * A function implementation is entitled to call its arguments
     * whatever it likes; the graph names them by URI. Rather than
     * translate names, this hands the display function a *sequence*
     * matching `tfo:parameter-list` — the same order the gesture's tuple
     * uses, because both are the one parameter set.
     *
     * Values with no control come from the graph, since a display
     * Partial binds its own arguments: the widget window is `lo`/`hi`,
     * which the form submits but the sparkline does not necessarily let
     * you edit.
     *
     * @returns {number[]} Argument values, in order.
     */
    get arguments () {
        return this.#order.map((uri) => this.#valueOf(uri));
    }

    /**
     * The current value of one parameter, from the form where possible.
     *
     * @param {string} uri - The parameter URI.
     * @returns {number} Its value.
     */
    #valueOf (uri) {
        const name = termShapes(uri).local;
        const control = this.#controls.get(name);

        if (control) return Number(control.value) || 0;

        return this.#graphBound(uri);
    }

    /** @returns {?string} The model Partial URI. */
    get model () {
        return this.#model;
    }

    /** @returns {?string} The display Partial URI. */
    get displays () {
        return this.#displays;
    }

    /** @returns {?string} The gesture function URI. */
    get gesture () {
        return this.#gesture;
    }

    /**
     * The graph-defined widget this element describes.
     *
     * @returns {?string} The subject URI, or null.
     */
    get widget () {
        return this.subject || subjectOf(this);
    }

    /**
     * Resolve the widget's functions and controls, then draw.
     *
     * Called by `attach()`, which has already put the graph in place.
     *
     * @override
     * @throws {NoFormGraphError} When the form has no graph.
     */
    setup () {
        super.setup();

        const graph = this.graph;
        const widget = this.widget;

        if (!widget) {
            throw new TypeError(
                '<' + this.localName + '> needs an RDFa subject to ' +
                'identify its widget; give it about= or an id.'
            );
        }

        const base = (this.ownerDocument || document).baseURI;

        // `iivv:subject` is the function the view is *of* -- for a
        // FunctionView a tfo:Function or tfo:Partial, and the Partial is
        // the parametrization the form emits. `iivv:display` is the
        // function that draws it. `iivv:input` is the one that reads
        // pointer input, which this package calls the gesture.
        this.#model = objectOf(graph, widget, REL.subject, base);
        this.#displays = objectOf(graph, widget, REL.display, base);
        this.#gesture = objectOf(graph, widget, REL.input, base);

        // One ordered parameter list, read off the model Partial. It is
        // the canonical order for both the display function and the
        // gesture's tuple, because there is only one parameter set.
        this.#order = this.#parameterOrder(this.#model || this.#displays);

        this.#findControls();
        this.#listenForChanges();
        this.render();
    }

    /**
     * Map the widget's edited parameters onto the controls that carry
     * them.
     *
     * The lookup is by resolved property URI, so a control's
     * `property="#bn-alpha"` and the graph's `…/page#bn-alpha` are the
     * same parameter however either is spelled.
     */
    #findControls () {
        this.#controls = new Map();

        const wanted = new Map();

        for (const uri of this.#order) {
            const shapes = termShapes(uri);

            wanted.set(shapes.fragment, uri);
            wanted.set(shapes.local, uri);
        }

        // The dwell window is not a parameter the widget *edits*, but
        // the picture is a function of it, so its controls are looked
        // up the same way — under their plain names.
        for (const name of WINDOW_CONTROLS) {
            if (!wanted.has(name)) wanted.set(name, name);
        }

        // Controls may live inside the element or elsewhere in the
        // form: the README's example spreads them across paragraphs.
        const scopes = [this, this.form].filter(Boolean);

        for (const scope of scopes) {
            for (const field of scope.querySelectorAll('[property]')) {
                if (this.#controls.has(this.#nameOf(field))) continue;

                const property = (field.getAttribute('property') || '')
                    .trim().split(/\s+/)[0];

                if (!property) continue;

                let uri = wanted.get(property) ||
                    wanted.get(termShapes(property).fragment);

                // The window controls are matched on a name suffix
                // rather than exactly: the vocabulary calls them
                // `#sbbn-lo` and `#sbbn-hi` while the element thinks of
                // them as `lo` and `hi`. Matching exactly would need the
                // graph to name them, and the graph does not — the
                // window is a plain pair of controls.
                if (!uri) {
                    const name = this.#nameOf(field);

                    for (const windowName of WINDOW_CONTROLS) {
                        if (name === windowName ||
                            name.endsWith('-' + windowName)) {
                            uri = windowName;
                            break;
                        }
                    }
                }

                if (!uri) continue;

                this.#controls.set(
                    WINDOW_CONTROLS.includes(uri) ? uri : this.#nameOf(field),
                    field
                );
            }
        }
    }

    /**
     * The parameter name a control carries.
     *
     * @param {Element} field - The control.
     * @returns {string} The local name, used as the parameter key.
     */
    #nameOf (field) {
        const property = (field.getAttribute('property') || '')
            .trim().split(/\s+/)[0];

        return termShapes(property).local;
    }

    /**
     * The tuning scales.
     *
     * Rendered size is a widget concern — a 100-unit-wide sparkline and
     * a 40-unit-wide one need different divisors to feel the same — so
     * the tuning lives on the widget rather than on the gesture
     * function. Carried here as plain attributes, because the `ui:`
     * vocabulary has no term for them yet and minting one before a
     * second element shows the shape would be premature.
     *
     * @returns {{xScale: number, yScale: number}} The scales.
     */
    get tuning () {
        // The scales are tfo:Parameter resources on the gesture function,
        // and their *values* are statements about that same subject. No
        // attribute: an `x-scale=` would be a second, unqualified name
        // for something the graph already names.
        const xScale = this.#parameterValue('gx-scale');
        const yScale = this.#parameterValue('gy-scale');

        return {
            xScale: Number.isFinite(xScale) && xScale !== 0 ?
                xScale : GESTURE_TUNING.xScale,
            yScale: Number.isFinite(yScale) && yScale !== 0 ?
                yScale : GESTURE_TUNING.yScale
        };
    }

    /**
     * The value of one of the gesture function's own parameters.
     *
     * Looks the parameter up in `tfo:parameter` by its local name
     * (`gx-scale`), then reads the value asserted about the function
     * subject.
     *
     * @param {string} name - The local name of the parameter.
     * @returns {number} The value, or NaN when the graph is silent.
     */
    #parameterValue (name) {
        const graph = this.graph;
        const subject = this.#gesture;

        if (!graph || !subject) return NaN;

        const base = (this.ownerDocument || document).baseURI;

        for (const parameter of objectsOf(
            graph, subject, TFO_REL.parameter, base)) {

            if (termShapes(parameter).local !== name) continue;

            const statement = graph.any(
                graph.sym(absolute(subject, base) || subject),
                graph.sym(parameter), null
            );

            if (statement) return Number(statement.value);
        }

        return NaN;
    }

    /**
     * Redraw from the current parameters.
     *
     * Guarded on an actual change, so sub-precision pointer movement
     * does not force a redraw. The README is explicit that with
     * integration-based rendering that guard is the difference between
     * smooth and unusable.
     *
     * @param {object} [options] - Render options.
     * @param {boolean} [options.force=false] - Draw even if nothing
     *   changed.
     * @returns {boolean} True when the picture was redrawn.
     */
    render (options = {}) {
        const display = this.display;

        if (!display || !this.#polygon) return false;

        // What the picture is a function of: the shape parameters *and*
        // the support width. The width is part of it because a linked
        // edit to `lo`/`hi` changes `n` and must redraw — and because
        // the guard is only sound if every input to the drawing is in
        // the thing being compared.
        const args = this.arguments;
        const n = this.#supportWidth();
        const state = { args: args.join(','), n };

        if (!options.force && this.#lastRendered &&
            !parametersChanged(state, this.#lastRendered)) {
            return false;
        }

        const points = renderPoints(
            (k) => display(k, args, { n }),
            { kind: 'discrete', lo: 0, hi: n, width: 100, height: 20 }
        );

        if (this.#polygon.getAttribute('points') !== points) {
            this.#polygon.setAttribute('points', points);
        }

        this.#lastRendered = state;

        return true;
    }

    /**
     * How many integer arguments the displayed function takes.
     *
     * For a dwell time this is `hi - lo`, so the same shape describes
     * any window of that width.
     *
     * The window comes from the `lo`/`hi` *controls* when the widget
     * edits them, and from the element's own attributes otherwise. The
     * controls win because they are the single source of truth, and
     * because a linked pair pushes them around: reading a static
     * attribute would leave the picture stale after exactly the edit
     * that changes the window.
     *
     * @returns {number} A non-negative integer width.
     */
    #supportWidth () {
        // Not `this.parameters`: those are the *hazard's* parameters,
        // and the display is over the unshifted support.
        const lo = this.#windowBound('lo');
        const hi = this.#windowBound('hi');

        if (Number.isFinite(lo) && Number.isFinite(hi) && hi > lo) {
            return Math.floor(hi - lo);
        }

        // No `n=` attribute. The support width is a consequence of the
        // two bounds, so when they are not in the form they come from
        // the graph — where they are already asserted as properties of
        // the widget's subject.
        const graphLo = this.#graphBound('lo');
        const graphHi = this.#graphBound('hi');

        if (Number.isFinite(graphLo) && Number.isFinite(graphHi) &&
            graphHi > graphLo) {
            return Math.floor(graphHi - graphLo);
        }

        return 10;
    }

    /**
     * One end of the dwell window, read from the graph.
     *
     * The same suffix matching as the controls, because the graph calls
     * them `<#sbbn-lo>` and `<#sbbn-hi>` while the element thinks of them
     * as `lo` and `hi`. The *values* are the widget's own subject, since
     * the bounds are properties of the resource being described.
     *
     * @param {string} name - `lo` or `hi`.
     * @returns {number} The bound, or NaN when the graph is silent.
     */
    #graphBound (name) {
        const graph = this.graph;
        const subject = this.widget;

        if (!graph || !subject || typeof graph.each !== 'function') return NaN;

        for (const [predicate] of graph.each(graph.sym(subject))) {
            const local = termShapes(predicate.value).local;

            if (local !== name && !local.endsWith('-' + name)) continue;

            const statement = graph.any(
                graph.sym(absolute(subject, currentBase()) || subject),
                graph.sym(predicate.value), null
            );

            if (statement) return Number(statement.value);
        }

        return NaN;
    }

    /**
     * One end of the dwell window.
     *
     * @param {string} name - `lo` or `hi`.
     * @returns {number} The bound, or NaN when it is not known.
     */
    #windowBound (name) {
        const control = this.#controls.get(name);

        if (control) return Number(control.value);

        const declared = this.getAttribute(name);

        return declared === null ? NaN : Number(declared);
    }

    /**
     * Handle a pointer grab.
     *
     * The origin parameters are captured once, here, and every move
     * recomputes from those plus the total offset. Reading the current
     * values on each move would reintroduce the 2019 read-back
     * rounding defect — the one that made a horizontal drag change the
     * concentration.
     *
     * @param {PointerEvent} event - The pointer event.
     */
    #onPointerDown (event) {
        if (event.button !== 0 || this.#pointerId !== null) return;

        const plot = this.plot;

        if (!plot) return;

        // No editable parameter means nothing for a gesture to write to,
        // so it does not grab at all. Bailing out here rather than in
        // #onPointerMove matters: by then the pointer would be captured
        // and the element stuck in `dragging`.
        if (!this.#order.some((uri) =>
            this.#controls.has(termShapes(uri).local))) return;

        this.#pointerId = event.pointerId;
        this.#origin = { x: event.clientX, y: event.clientY };

        // The argument values, captured exactly once, here. Every move
        // recomputes from these plus the total offset, so the result
        // cannot depend on rounding of the values written in between.
        this.#originParameters = this.arguments;

        plot.setPointerCapture?.(event.pointerId);
        this.setAttribute('dragging', '');

        // Not preventDefault(): the element's own focusability is not
        // what this protects, but suppressing the default here also
        // stops selection dragging out of the shadow root. CSS
        // `touch-action: none` on the svg does the touch equivalent.
        this.style.userSelect = 'none';
    }

    /**
     * The widget's parameter URIs, in canonical order.
     *
     * Read from `tfo:parameter-list` on the Partial, which is the
     * ontology's own mechanism for a sequential invocation method — no
     * invented ordering, and no attribute to override it. A widget whose
     * Partial omits the list falls back to its `tfo:parameter`
     * assertions, ordered by document order, since an unordered set is
     * better than nothing.
     *
     * @param {?string} subject - The Partial to read.
     * @returns {string[]} Parameter URIs.
     */
    #parameterOrder (subject) {
        const graph = this.graph;

        if (!subject || !graph) return [];

        const base = (this.ownerDocument || document).baseURI;
        const listed = objectOf(graph, subject, TFO_REL.parameterList, base);

        if (listed) {
            const sequence = this.#readList(listed);

            if (sequence.length) return sequence;
        }

        return objectsOf(graph, subject, TFO_REL.parameter, base);
    }

    /**
     * Walk an `rdf:List` by hand.
     *
     * rdflib's own `list()` helper wants a store-internal `rdfFactory`
     * that a graph read out of RDFa does not carry, so this follows
     * `rdf:first`/`rdf:rest` directly. It is six lines and has no
     * dependency on how rdflib happens to be wired.
     *
     * @param {string} head - The list head.
     * @returns {string[]} The members, in order.
     */
    #readList (head) {
        const graph = this.graph;
        const first = graph.sym(RDF + 'first');
        const rest = graph.sym(RDF + 'rest');
        const nil = RDF + 'nil';
        const members = [];

        let node = head;
        let guard = 0;

        while (node && node !== nil && guard < 1000) {
            const member = graph.any(
                graph.sym(absolute(node, currentBase()) || node), first, null
            );

            if (member && member.value) members.push(member.value);

            const next = graph.any(
                graph.sym(absolute(node, currentBase()) || node), rest, null
            );

            node = next && next.value;
            guard += 1;
        }

        return members;
    }

    /**
     * Handle pointer movement during a grab.
     *
     * @param {PointerEvent} event - The pointer event.
     */
    #onPointerMove (event) {
        if (this.#pointerId !== event.pointerId || !this.#origin) return;

        const gesture = this.#resolveGesture();

        if (!gesture || !this.#originParameters) return;

        // The origin values captured at pointerdown, never the current
        // control values: reading those back would put the rounding
        // back into the computation. The offsets are totals from the
        // grab, so the result is path-independent.
        //
        // The gesture is handed a receptacle: it gets the coordinates
        // and the parameter set, and returns either a vector or an
        // object keyed by predicate URI. Placing the result is this
        // element's job, not the function's -- which is what lets a
        // gesture written for one widget drive another.
        const next = gesture({
            arguments: this.#originParameters || [],
            parameters: this.#parametersByURI(this.#originParameters),
            dx: event.clientX - this.#origin.x,
            dy: event.clientY - this.#origin.y
        }, this.tuning);

        const placed = placeParameters(next, this.#targets());

        // Rounded for display only, which is what the inputs are for.
        for (const [control, value] of placed) {
            writeValue(control, Math.round(value * 100) / 100);
        }

        this.render();
    }

    /**
     * End a grab.
     *
     * @param {PointerEvent} event - The pointer event.
     */
    #onPointerUp (event) {
        if (this.#pointerId !== event.pointerId) return;

        this.#pointerId = null;
        this.#origin = null;
        this.#originParameters = null;

        try {
            this.plot?.releasePointerCapture?.(event.pointerId);
        }
        catch {
            // The pointer may already be gone.
        }

        this.style.userSelect = '';
        this.removeAttribute('dragging');
    }

    /**
     * The controls a gesture may write to, in positional order.
     *
     * The order is what a gesture returning a plain vector is placed
     * against, so it comes from `ui:edits` — curated by hand, and so
     * carrying intent — rather than from document order.
     *
     * Each target carries its resolved predicate URI as well, because a
     * gesture returning an object keyed by URI is the exact form and
     * should not have to fall back to matching on a name.
     *
     * @returns {object[]} `{name, uri, element}` per control.
     */
    #targets () {
        const targets = [];
        const seen = new Set();

        for (const uri of this.#order) {
            const name = termShapes(uri).local;
            const element = this.#controls.get(name);

            if (!element || seen.has(element)) continue;

            seen.add(element);
            targets.push({ name, uri, element });
        }

        // Anything else the widget found, so a gesture can still address
        // it by URI even if `ui:edits` did not list it.
        for (const [name, element] of this.#controls) {
            if (seen.has(element) || WINDOW_CONTROLS.includes(name)) continue;

            seen.add(element);
            targets.push({ name, uri: element.getAttribute('property'), element });
        }

        return targets;
    }

    /**
     * The origin arguments, keyed by parameter URI.
     *
     * The gesture receives both shapes of the same information: a tuple
     * for positional use, and a URI-keyed object for gestures that
     * prefer to address a parameter by name. It may return either.
     *
     * @param {?number[]} values - Argument values in canonical order.
     * @returns {object} URI → value.
     */
    #parametersByURI (values) {
        const byURI = {};

        (values || []).forEach((value, index) => {
            if (this.#order[index]) byURI[this.#order[index]] = value;
        });

        return byURI;
    }

    /**
     * The gesture function for this widget.
     *
     * A registered `ui:gesture` implementation is used when there is
     * one; otherwise the built-in beta-binomial transform, which is the
     * paradigm case and what an unconfigured sparkline over shape
     * parameters should do.
     *
     * @returns {Function} A function from a parameter object to a
     *   parameter object.
     */
    #resolveGesture () {
        const registered = this.#gestureImplementation();

        if (registered) {
            return (input, tuning) => registered(input, tuning);
        }

        return (input, tuning) => {
            // The built-in is the beta-binomial transform, which reads
            // the argument tuple positionally. A widget with a different
            // parameter order needs its own registered gesture.
            const [lo, hi, alpha, beta] = input.arguments;

            const next = applyGesture(
                { alpha, beta, dx: input.dx, dy: input.dy }, tuning
            );

            return [lo, hi, next.alpha, next.beta];
        };
    }

    /**
     * The registered gesture implementation, if there is one.
     *
     * `spv:gesture` names a `tfo:Function`, and the page registers the
     * *implementation* its `tfo:implementation` points at — so this
     * chases that hop rather than looking up the function itself.
     * Falling back to the function URI as a key would be a silent
     * mismatch, since the registry holds implementations.
     *
     * @returns {?Function} The implementation, or null.
     */
    #gestureImplementation () {
        const graph = this.graph;
        const functionIRI = this.#gesture;

        if (!graph || !functionIRI) return null;

        const base = (this.ownerDocument || document).baseURI;
        const implementation = objectOf(
            graph, functionIRI, TFO_REL.implementation, base
        );

        // The function URI is a legitimate key too, for a page that
        // registers the function itself rather than naming an
        // implementation resource.
        for (const key of [implementation, functionIRI]) {
            if (key && has(key)) return lookup(key);
        }

        return null;
    }

    /**
     * Wire pointer handling and the typed path, then stand by, as the
     * base class wants.
     *
     * The pointer listeners go on the element rather than the internals
     * so the element stays styleable and testable without reaching into
     * a shadow root. The `change` listener goes on the form and is
     * delegated, because the controls may live anywhere in the form —
     * the README's example spreads them across paragraphs — and because
     * a linked control's push must redraw too.
     *
     * This is the other half of "the inputs are the single source of
     * truth": a drag writes through the controls and then renders, and
     * so does a typed value, because both arrive here.
     */
    connectedCallback () {
        super.connectedCallback();

        if (this.#listening) return;

        this.#listening = true;

        this.addEventListener('pointerdown', this.#boundDown);
        this.addEventListener('pointermove', this.#boundMove);
        this.addEventListener('pointerup', this.#boundUp);
        this.addEventListener('pointercancel', this.#boundUp);

        this.#listenForChanges();
    }

    /**
     * Listen for `change` on whichever container can see all of the
     * widget's controls.
     *
     * Called from `connectedCallback()` and again from `setup()`, and
     * this is not belt-and-braces: an element upgrades and connects
     * *before* its form association is settled, so at connect time
     * `this.form` can still be null. Listening on the element in that
     * state catches only the controls physically inside it, and misses
     * the window controls the README puts out in the surrounding
     * paragraphs. By `setup()` the form is known, so the listener moves
     * there.
     */
    #listenForChanges () {
        const target = this.form || this;

        if (this.#changeTarget === target) return;

        if (this.#changeTarget) {
            this.#changeTarget.removeEventListener('change', this.#boundChange);
        }

        this.#changeTarget = target;
        target.addEventListener('change', this.#boundChange);
    }

    // The guard in `render()` makes an unrelated `change` cheap, so
    // there is no need to check whether the event came from a control
    // this widget owns.
    #boundChange = () => this.render();

    #changeTarget = null;

    #listening = false;

    #boundDown = (event) => this.#onPointerDown(event);
    #boundMove = (event) => this.#onPointerMove(event);
    #boundUp = (event) => this.#onPointerUp(event);
}

/**
 * The controls that carry the dwell window.
 *
 * Not part of `ui:edits` — the widget edits shape parameters, not the
 * window — but the displayed function is over `0 … hi - lo`, so the
 * element has to find them to know how wide the picture is.
 */
const WINDOW_CONTROLS = ['lo', 'hi'];

/**
 * The parameter pair the built-in gesture operates on.
 *
 * Exposed because a caller may want to know which names it writes
 * without inspecting the implementation.
 */
export const SPARKLINE_PARAMETERS = ['alpha', 'beta'];

export { toMuNu };
export default SparklineElement;

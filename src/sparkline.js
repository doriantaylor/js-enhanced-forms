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
import { lookup } from './registry.js';
import { applyGesture, toMuNu, parametersChanged, GESTURE_TUNING }
    from './gesture.js';
import { renderPoints } from './render.js';
import { writeValue } from './drag.js';
import { placeParameters } from './parameters.js';
import { subjectOf } from '@methodandstructure/rdfa-utils';

/**
 * The `ui:` namespace. Provisional: not yet minted at a namespace URI,
 * and expected to move into `stochastic#` once a second element shows
 * what is shared.
 */
export const UI = 'https://vocab.methodandstructure.com/stochastic#';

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
const objectsOf = function (graph, subject, predicate) {
    if (!graph || typeof graph.statementsMatching !== 'function') return [];

    const statements = graph.statementsMatching(
        graph.sym(subject), graph.sym(predicate), null
    );

    return (statements || []).map((statement) =>
        statement.object && statement.object.value).filter(Boolean);
};

/**
 * Read a single object URI, or null.
 *
 * @param {object} graph - The rdflib store.
 * @param {string} subject - The subject URI.
 * @param {string} predicate - The predicate URI.
 * @returns {?string} The object URI.
 */
const objectOf = function (graph, subject, predicate) {
    return objectsOf(graph, subject, predicate)[0] || null;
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

    #displays = null;
    #emits = null;
    #gesture = null;
    #edits = [];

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
        const iri = this.#displays;

        if (!iri || !this.graph) return null;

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
     * The shape parameters as the displayed function expects them.
     *
     * A function implementation is entitled to call its arguments
     * whatever it likes; `alpha` and `beta` are the beta-binomial's
     * names, not the graph's. `shape-parameters` names the controls in
     * that order, so this is the one place the two vocabularies meet.
     *
     * When no controls are found at all — a widget with no editable
     * parameters — this returns the plain `parameters` object, so a
     * display function that takes no parameters still works.
     *
     * @returns {object} `alpha`/`beta` plus the raw control values.
     */
    get shape () {
        const parameters = this.parameters;

        const { alpha, beta } = this.#shapeControls({ required: false });

        if (!alpha || !beta) return { ...parameters };

        return {
            ...parameters,
            alpha: Number(alpha.value),
            beta: Number(beta.value)
        };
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

        this.#displays = objectOf(graph, widget, UI + 'displays');
        this.#emits = objectOf(graph, widget, UI + 'emits');
        this.#gesture = objectOf(graph, widget, UI + 'gesture');
        this.#edits = objectsOf(graph, widget, UI + 'edits');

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

        for (const uri of this.#edits) {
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
        const read = function (name, fallback) {
            const raw = this.getAttribute(name);
            const value = raw === null ? NaN : Number(raw);

            return Number.isFinite(value) && value !== 0 ? value : fallback;
        }.bind(this);

        return {
            xScale: read('x-scale', GESTURE_TUNING.xScale),
            yScale: read('y-scale', GESTURE_TUNING.yScale)
        };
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
        const shape = this.shape;
        const n = this.#supportWidth();
        const state = { alpha: shape.alpha, beta: shape.beta, n };

        if (!options.force && this.#lastRendered &&
            !parametersChanged(state, this.#lastRendered)) {
            return false;
        }

        const points = renderPoints(
            (k) => display(k, shape, { n }),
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

        const declared = Number(this.getAttribute('n'));

        if (Number.isFinite(declared) && declared >= 0) {
            return Math.floor(declared);
        }

        return 10;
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

        // A widget with no shape controls has nothing for a gesture to
        // write to, so it does not grab at all. Bailing out here rather
        // than in #onPointerMove matters: by then the pointer would be
        // captured and the element stuck in `dragging`.
        if (!this.#shapeControls({ required: false }).alpha) return;

        this.#pointerId = event.pointerId;
        this.#origin = { x: event.clientX, y: event.clientY };

        // The *shape* values, captured exactly once, here. Every move
        // recomputes from these plus the total offset, so the result
        // cannot depend on rounding of the values written in between.
        this.#originParameters = {
            alpha: this.shape.alpha,
            beta: this.shape.beta
        };

        plot.setPointerCapture?.(event.pointerId);
        this.setAttribute('dragging', '');

        // Not preventDefault(): the element's own focusability is not
        // what this protects, but suppressing the default here also
        // stops selection dragging out of the shadow root. CSS
        // `touch-action: none` on the svg does the touch equivalent.
        this.style.userSelect = 'none';
    }

    /**
     * The controls carrying the shape parameters, in the order the
     * gesture needs them.
     *
     * This is the *display* side only. The graph names parameters by URI
     * — `<#bn-alpha>`, say, whose local name is `bn-alpha` — while a
     * display function is entitled to call its argument whatever it
     * likes. Something has to bridge that.
     *
     * The gesture path no longer needs this: a gesture returns its
     * parameters keyed by predicate URI, and `placeParameters` finds the
     * controls directly. Only the display function still wants named
     * arguments, because it is called once per sample.
     *
     * The convention is the authoring order of `ui:edits`, which is
     * curated by hand and so carries intent. A widget may override it
     * with a `shape-parameters=` attribute naming the local names
     * explicitly.
     *
     * @param {object} [options] - Lookup options.
     * @param {boolean} [options.required=true] - Throw when the two
     *   controls are not there. Rendering wants a quiet answer rather
     *   than an exception, since a widget may legitimately have no
     *   editable parameters.
     * @returns {{alpha: Element, beta: Element, names: string[]}}
     *   The controls.
     * @throws {TypeError} When the widget does not name two usable
     *   shape parameters and `required` is set.
     */
    #shapeControls (options = {}) {
        const required = options.required ?? true;
        const declared = (this.getAttribute('shape-parameters') || '')
            .trim().split(/\s+/).filter(Boolean);

        const names = declared.length ? declared :
            this.#edits.map((uri) => termShapes(uri).local)
                .filter((name) => this.#controls.has(name));

        const alpha = this.#controls.get(names[0]);
        const beta = this.#controls.get(names[1]);

        if (!required) return { alpha, beta, names: names.slice(0, 2) };

        if (names.length < 2 || !alpha || !beta) {
            throw new TypeError(
                '<' + this.localName + '> needs two shape parameters to ' +
                'drive with a gesture; the controls present are ' +
                JSON.stringify([...this.#controls.keys()]) +
                '. Set shape-parameters="alpha-name beta-name" to say ' +
                'which is which.'
            );
        }

        return { alpha, beta, names: names.slice(0, 2) };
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
            ...this.#originParameters,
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

        for (const uri of this.#edits) {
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
        if (this.#gesture) {
            try {
                const registered = lookup(this.#gesture);

                return (parameters, tuning) =>
                    registered(parameters, tuning);
            }
            catch {
                // Fall through to the built-in below.
            }
        }

        return (parameters, tuning) =>
            applyGesture(parameters, tuning);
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

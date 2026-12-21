/*
 * Pointer-enabled numeric controls.
 *
 * This is the 2019 simulator's `bindDragOperation` pattern, modernized
 * to pointer events and `setPointerCapture`. One call per control
 * rather than a delegated handler over the form, so the linked-control
 * behaviour (which reacts to `change`) composes with it and a control
 * is pointer-enabled purely by whether the page called this.
 *
 * Two corrections to the 2019 pattern, both load-bearing:
 *
 *  - The gesture is driven by the *total* offset from the grab, not by
 *    a per-event increment. The original integrated implicitly by
 *    writing back each time, which made the result depend on the event
 *    rate: the same pixel of travel at different rates gave different
 *    answers.
 *  - The value at grab time is captured once, at `pointerdown`, and
 *    every subsequent move recomputes from *that* plus the total
 *    offset. Reading the input's current value on each move would
 *    reintroduce the 2019 read-back rounding defect.
 *
 * The write goes through `input.value` followed by a bubbling
 * `change`, so a pointer drag and a typed value traverse the same
 * path. Without the synthetic `change` none of the downstream
 * machinery fires.
 */

import { lookup, has } from './registry.js';

/**
 * How many pixels of travel amount to one step, absent any gesture
 * function.
 *
 * The default makes a plain numeric control usable with no graph
 * configuration at all — its configuration can legitimately live on
 * the input.
 */
export const DEFAULT_PIXELS_PER_STEP = 10;

/**
 * How far the pointer must travel before a press becomes a drag.
 *
 * Without this a click would nudge the value by whatever pixel of wobble
 * the user's hand produced, which is the difference between a control
 * you can click into and one you cannot.
 */
export const DRAG_THRESHOLD = 3;

/**
 * The controls this can drive.
 */
export const DRAGGABLE_SELECTOR = 'input[type="number"], input[type="range"]';

/**
 * An element that can be dragged.
 *
 * The README's note about extending `HTMLInputElement` is worth
 * honouring: the author was not sure that was the best way to proceed,
 * and it is not necessary. A plain input with handlers attached is
 * enough, and it keeps the behaviour available to markup that has
 * already been written.
 *
 * @param {Element} element - What to test.
 * @returns {boolean} True when this is a draggable control.
 */
export const isDraggable = function (element) {
    return Boolean(element && element.matches &&
        element.matches(DRAGGABLE_SELECTOR));
};

/**
 * Read a numeric attribute, or a fallback.
 *
 * @param {Element} element - The control.
 * @param {string} name - The attribute name.
 * @param {number} fallback - What to use when absent or unparseable.
 * @returns {number} The value.
 */
const numericAttribute = function (element, name, fallback) {
    const raw = element.getAttribute(name);

    if (raw === null || raw.trim() === '') return fallback;

    const value = Number(raw);

    return Number.isFinite(value) ? value : fallback;
};

/**
 * An optional numeric bound from an attribute.
 *
 * @param {Element} element - The control.
 * @param {string} name - The attribute name.
 * @returns {?number} The bound, or null when the attribute is absent.
 */
const optionalBound = function (element, name) {
    return element.getAttribute(name) === null ?
        null : numericAttribute(element, name, 0);
};

/**
 * Snap a value onto the control's step grid.
 *
 * HTML's step base is the `min` attribute when present, *not* zero:
 * `min="20" step="2"` admits 20, 22, 24, … A raw gesture result that
 * snapped to multiples of `step` from zero would be invisible during
 * the drag and then reported invalid by the browser on submit, which
 * is a silent failure until it is not.
 *
 * @param {number} value - The raw value.
 * @param {Element} input - The control, for its min/step/max.
 * @returns {number} The snapped value.
 */
export const quantise = function (value, input) {
    const step = numericAttribute(input, 'step', 1);

    // `step="0"` is invalid HTML that browsers treat as "any step". Here
    // it would make the division below produce NaN and write the string
    // "NaN" into the control, which is worse than refusing to use it.
    if (!(step > 0)) {
        throw new TypeError(
            'Cannot quantise a control with step=' +
            JSON.stringify(input.getAttribute('step')) + '; a step must ' +
            'be a positive number'
        );
    }

    const base = optionalBound(input, 'min') ?? 0;
    const low = optionalBound(input, 'min');
    const high = optionalBound(input, 'max');

    const snapped = base + Math.round((value - base) / step) * step;

    // Guard against float noise from the division: with step 0.1 the
    // product lands on 0.30000000000000004 otherwise.
    const places = Math.max(0, (String(step).split('.')[1] || '').length);
    const rounded = Number(snapped.toFixed(places));

    if (low !== null && rounded < low) return low;
    if (high !== null && rounded > high) return high;

    return rounded;
};

/**
 * Write a value through the control and announce it.
 *
 * Setting `.value` rather than the attribute, because `.value` is what
 * a `FormData` reads and what the browser validates. The events bubble,
 * so whatever is listening further up — the linked controls, the
 * sparkline's renderer, the RDF-KV read — sees a pointer drag exactly
 * as it would see a typed value.
 *
 * @param {Element} input - The control.
 * @param {number} value - The value to write.
 * @returns {boolean} True when the value actually changed.
 */
export const writeValue = function (input, value) {
    const next = String(value);

    if (input.value === next) return false;

    input.value = next;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));

    return true;
};

/**
 * Pointer-enable one numeric control.
 *
 * With no gesture function registered against the control, the gesture
 * defaults to 1:1 in steps: `value' = value0 + round(dy /
 * pixelsPerStep) * step`. Dragging up raises, dragging down lowers.
 *
 * When the control names a `tfo:implementation` that the page has
 * registered, that function is resolved and used instead. Its
 * signature is the one-dimensional kind, deliberately distinct from
 * the sparkline's two-dimensional one: `(value, dy, context) ->
 * value'`. One moves a scalar along a grid; the other moves a
 * parameter pair through a transformed space. Conflating them would be
 * the same class of error as conflating display with output.
 *
 * @param {Element} input - The numeric control to wire up.
 * @param {object} [options] - Wiring options.
 * @param {number} [options.pixelsPerStep=10] - Travel per step under
 *   the default gesture.
 * @param {?string} [options.implementation] - The gesture IRI to use,
 *   overriding the graph. The normal source is the control's
 *   `tfo:implementation` quad, resolved from the form's graph — there is
 *   no `implementation=` attribute, because the predicate already exists
 *   and inventing a second name for it would be a symbol to maintain.
 * @param {object} [options.tuning] - Passed to a resolved gesture.
 * @returns {{input: Element, detach: Function}} A handle.
 * @throws {TypeError} When the element is not a draggable control, or
 *   the options are unusable.
 */
export const attachDrag = function (input, options = {}) {
    if (!isDraggable(input)) {
        throw new TypeError(
            'attachDrag() needs a numeric input, got <' +
            (input && input.localName) + '>'
        );
    }

    const pixelsPerStep = options.pixelsPerStep ?? DEFAULT_PIXELS_PER_STEP;

    if (!Number.isFinite(pixelsPerStep) || pixelsPerStep === 0) {
        throw new TypeError('attachDrag() needs a non-zero pixelsPerStep');
    }

    // The resolved gesture, if the page registered one for this
    // control. Resolution goes through the registry by IRI, so the
    // markup carries a reference and never code.
    const implementationIRI = options.implementation || null;

    const gesture = implementationIRI && has(implementationIRI) ?
        lookup(implementationIRI) : null;

    let origin = null;
    let originValue = null;
    let moved = false;

    // The pointer currently driving a drag, or null. Tracked by id
    // rather than as a boolean so a second finger cannot hijack a drag
    // in progress, and so a pointerup from another pointer cannot end
    // it. On a touch device a stray second contact would otherwise make
    // the value jump.
    let activePointer = null;

    /**
     * Compute the value for a total offset from the grab.
     *
     * @param {number} dx - Total horizontal offset.
     * @param {number} dy - Total vertical offset.
     * @returns {number} The value to write.
     */
    const valueFor = function (dx, dy) {
        if (gesture) {
            const result = gesture(originValue, dy,
                { dx, pixelsPerStep, tuning: options.tuning || {}, input });

            return quantise(Number(result), input);
        }

        // Default: 1:1 in steps. Up is positive, and the pointer's Y
        // grows downward, so the sign flips.
        const steps = Math.round(-dy / pixelsPerStep);

        return quantise(
            originValue + steps * numericAttribute(input, 'step', 1), input
        );
    };

    const onPointerDown = function (event) {
        // Only the primary button, and only one pointer at a time.
        if (event.button !== 0 || activePointer !== null) return;

        activePointer = event.pointerId;
        origin = { x: event.clientX, y: event.clientY };

        // A click must not change the value, so the drag only begins
        // once the pointer has actually travelled. Until then the value
        // at grab time is what any movement is measured from -- which
        // is also why the origin value is captured here rather than on
        // the first move.
        originValue = Number(input.value) || 0;
        moved = false;

        input.setPointerCapture?.(event.pointerId);
        input.setAttribute('dragging', '');

        // Suppress text selection for the duration of the drag. This is
        // what preventDefault() was doing on pointerdown, but doing it
        // here rather than there keeps click-to-focus working — which
        // matters, because a control you cannot click into cannot be
        // typed into, and a drag and a typed value are supposed to be
        // the same path.
        input.style.userSelect = 'none';

        // Deliberately *not* preventDefault(): dragging must not cost
        // the control its click-to-focus, or the typed half of the
        // contract — a drag and a typed value being the same path —
        // would be unreachable by mouse. `touch-action: none` in CSS is
        // the right place to stop the page panning instead.
    };

    const onPointerMove = function (event) {
        if (activePointer !== event.pointerId || !origin) return;

        const dx = event.clientX - origin.x;
        const dy = event.clientY - origin.y;

        // Below the drag threshold, do nothing at all: a click that
        // wobbles by a pixel or two must still be a click.
        if (!moved) {
            if (Math.abs(dx) < DRAG_THRESHOLD &&
                Math.abs(dy) < DRAG_THRESHOLD) {
                return;
            }

            moved = true;
        }

        writeValue(input, valueFor(dx, dy));
    };

    const onPointerUp = function (event) {
        if (activePointer !== event.pointerId) return;

        activePointer = null;
        origin = null;

        input.style.userSelect = '';

        try {
            input.releasePointerCapture?.(event.pointerId);
        }
        catch {
            // The pointer may already be gone, and releasing twice
            // throws.
        }

        input.removeAttribute('dragging');
    };

    input.addEventListener('pointerdown', onPointerDown);
    input.addEventListener('pointermove', onPointerMove);
    input.addEventListener('pointerup', onPointerUp);
    input.addEventListener('pointercancel', onPointerUp);

    // Announce the wiring for styling. A bare attribute rather than a
    // `data-` one, because the README rules those out.
    input.setAttribute('draggable-value', '');

    // Without this a drag on a touch device scrolls the page instead of
    // moving the value. There is no attribute that expresses it, so it
    // is the one piece of inline style the wiring sets.
    input.style.touchAction = 'none';

    return {
        input,

        detach () {
            input.removeEventListener('pointerdown', onPointerDown);
            input.removeEventListener('pointermove', onPointerMove);
            input.removeEventListener('pointerup', onPointerUp);
            input.removeEventListener('pointercancel', onPointerUp);
            input.removeAttribute('draggable-value');
            input.removeAttribute('dragging');
        }
    };
};

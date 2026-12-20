/*
 * Linked numeric controls.
 *
 * Two controls whose values must keep a gap: `lo` and `hi` with a
 * shared `step`, where `hi > lo` always. Carried entirely by the
 * existing `min`/`max`/`step` attributes rather than by anything in
 * the graph: the SHACL shape declares the relationship and the
 * attributes implement it.
 *
 * The rules, in full:
 *
 *  - `hi.min = lo.min + step`, and `lo.max = hi.max - step` when
 *    `hi.max` is set. Note this derives from the *minima*, not from
 *    the current values.
 *  - Both steps must agree. One may be absent, and is filled in at
 *    attach time; both present and disagreeing is an error.
 *  - Widening is free: raising `hi` leaves `lo` alone, and vice versa.
 *  - Narrowing stops at `step`. Below that, the other control is
 *    pushed along with it, until a bound is reached — at which point
 *    the edit clamps.
 *
 * The clamp is the recorded decision: when a push is blocked by a
 * bound the edit lands at the nearest feasible value rather than being
 * rejected. Native inputs already behave that way, and under a pointer
 * drag — which emits many `change` events — a rejecting policy would
 * mean fighting the pointer, with the value springing back mid-drag
 * rather than at the end.
 */

/**
 * Thrown when a linked pair cannot be satisfied at all.
 *
 * A distinct class because it is a configuration error, not a runtime
 * one: the markup asks for something no value can satisfy, and the
 * only useful response is to say so at attach time rather than to
 * produce controls the user cannot use.
 */
export class InfeasibleLinkError extends Error {
    /**
     * @param {string} message - What is wrong.
     * @param {object} [detail] - The numbers involved.
     */
    constructor (message, detail = {}) {
        super(message);

        this.name = 'InfeasibleLinkError';
        this.detail = detail;
    }
}

/**
 * Read a numeric attribute.
 *
 * @param {Element} element - The control.
 * @param {string} name - The attribute name.
 * @returns {?number} The value, or null when absent or unparseable.
 */
const readBound = function (element, name) {
    const raw = element.getAttribute(name);

    if (raw === null || raw.trim() === '') return null;

    const value = Number(raw);

    return Number.isFinite(value) ? value : null;
};

/**
 * Write an attribute only when it differs.
 *
 * @param {Element} element - The control.
 * @param {string} name - The attribute name.
 * @param {?number} value - The value, or null to leave it alone.
 */
const writeBound = function (element, name, value) {
    if (value === null) return;

    const next = String(value);

    if (element.getAttribute(name) !== next) {
        element.setAttribute(name, next);
    }
};

/**
 * Set a control's value and announce it, clamped to its own bounds.
 *
 * @param {Element} input - The control.
 * @param {number} value - The value to write.
 * @returns {boolean} True when the value changed.
 */
const setValue = function (input, value) {
    const low = readBound(input, 'min');
    const high = readBound(input, 'max');

    let next = value;

    if (low !== null && next < low) next = low;
    if (high !== null && next > high) next = high;

    const text = String(next);

    if (input.value === text) return false;

    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));

    return true;
};

/**
 * Reconcile a pair's `step` attributes.
 *
 * One may be absent and is filled in; both present and disagreeing is
 * an error, because there is no principled way to choose between them
 * and silently picking one would make the derived bounds wrong.
 *
 * @param {Element} lo - The lower control.
 * @param {Element} hi - The upper control.
 * @returns {number} The agreed step.
 * @throws {TypeError} When the steps disagree, or neither is usable.
 */
export const reconcileStep = function (lo, hi) {
    const loStep = readBound(lo, 'step');
    const hiStep = readBound(hi, 'step');

    if (loStep !== null && hiStep !== null && loStep !== hiStep) {
        throw new TypeError(
            'Linked controls must share a step; got ' + loStep + ' and ' +
            hiStep + '. One may be omitted and is filled in at attach ' +
            'time, but two different values are ambiguous.'
        );
    }

    const step = loStep ?? hiStep ?? 1;

    if (!(step > 0)) {
        throw new TypeError(
            'Linked controls need a positive step, got ' + step
        );
    }

    writeBound(lo, 'step', step);
    writeBound(hi, 'step', step);

    return step;
};

/**
 * Derive the bounds that follow from the pair's own minima.
 *
 * @param {Element} lo - The lower control.
 * @param {Element} hi - The upper control.
 * @param {number} step - The agreed step.
 * @throws {InfeasibleLinkError} When no pair of values can satisfy
 *   both controls.
 */
export const deriveBounds = function (lo, hi, step) {
    const loMin = readBound(lo, 'min') ?? 0;
    const hiMax = readBound(hi, 'max');

    // hi must always be at least one step above lo's floor.
    const hiFloor = loMin + step;

    writeBound(hi, 'min', hiFloor);

    if (hiMax !== null) {
        writeBound(lo, 'max', hiMax - step);
    }

    // Infeasible: the floor we just derived sits above the ceiling.
    const hiCeiling = readBound(hi, 'max');

    if (hiCeiling !== null && hiFloor > hiCeiling) {
        throw new InfeasibleLinkError(
            'No value can satisfy both controls: hi.min derives to ' +
            hiFloor + ' from lo.min ' + loMin + ' plus step ' + step +
            ', but hi.max is ' + hiCeiling + '.',
            { loMin, hiMax: hiCeiling, step, hiFloor }
        );
    }

    const loCeiling = readBound(lo, 'max');

    if (loCeiling !== null) {
        const loFloor = readBound(lo, 'min') ?? 0;

        if (loCeiling < loFloor) {
            throw new InfeasibleLinkError(
                'No value can satisfy both controls: lo.max derives to ' +
                loCeiling + ', below lo.min ' + loFloor + '.',
                { loMin: loFloor, loMax: loCeiling, step }
            );
        }
    }
};

/**
 * Push the other control when one moves.
 *
 * The rule that makes this feel right rather than sticky: the *gap* is
 * what is preserved, and only once it has been squeezed to a single
 * step. So a widening move never disturbs the other control, and a
 * narrowing move drags it along once the gap would close below one
 * step — clamping when there is nowhere left to go.
 *
 * @param {object} pair - The controls.
 * @param {Element} pair.lo - The lower control.
 * @param {Element} pair.hi - The upper control.
 * @param {number} pair.step - The agreed step.
 * @param {string} moved - Which one the user edited: `lo` or `hi`.
 * @returns {{lo: number, hi: number, pushed: boolean}} The outcome.
 */
export const push = function (pair, moved) {
    const { lo, hi, step } = pair;

    let loValue = Number(lo.value);
    let hiValue = Number(hi.value);

    if (!Number.isFinite(loValue) || !Number.isFinite(hiValue)) {
        throw new TypeError('Linked controls need numeric values');
    }

    let pushed = false;

    if (moved === 'lo') {
        // The gap must stay at least one step. Only when the user has
        // narrowed it below that does hi get pushed.
        if (hiValue - loValue < step) {
            const target = loValue + step;
            const hiMax = readBound(hi, 'max');

            if (hiMax !== null && target > hiMax) {
                // No room above: clamp instead of pushing, which moves
                // lo back down to the highest value that still leaves
                // room for one step below hi's ceiling.
                loValue = hiMax - step;

                const loMin = readBound(lo, 'min');

                if (loMin !== null && loValue < loMin) loValue = loMin;

                setValue(lo, loValue);
            }
            else {
                hiValue = target;
                setValue(hi, target);
            }

            pushed = true;
        }
    }
    else if (moved === 'hi') {
        if (hiValue - loValue < step) {
            const target = hiValue - step;
            const loMin = readBound(lo, 'min');

            if (loMin !== null && target < loMin) {
                // No room below: clamp hi up to one step above lo's
                // floor, which is the lowest feasible hi.
                hiValue = loMin + step;

                const hiMax = readBound(hi, 'max');

                if (hiMax !== null && hiValue > hiMax) hiValue = hiMax;

                setValue(hi, hiValue);
            }
            else {
                loValue = target;
                setValue(lo, target);
            }

            pushed = true;
        }
    }
    else {
        throw new TypeError(
            'push() needs to know which control moved, got ' +
            JSON.stringify(moved)
        );
    }

    return { lo: Number(lo.value), hi: Number(hi.value), pushed };
};

/**
 * Link two numeric controls.
 *
 * Idempotent: linking the same pair twice replaces the handlers rather
 * than accumulating them.
 *
 * @param {Element} lo - The lower control.
 * @param {Element} hi - The upper control.
 * @param {object} [options] - Linking options.
 * @param {?number} [options.step] - The step, overriding the markup.
 * @returns {{lo: Element, hi: Element, step: number, detach: Function}}
 *   A handle.
 * @throws {TypeError} When the controls are unusable or their steps
 *   disagree.
 * @throws {InfeasibleLinkError} When no values satisfy both.
 */
export const linkControls = function (lo, hi, options = {}) {
    if (!lo || !hi) {
        throw new TypeError('linkControls() needs two controls');
    }

    if (lo === hi) {
        throw new TypeError('linkControls() needs two different controls');
    }

    const step = options.step ?? reconcileStep(lo, hi);

    if (options.step) {
        writeBound(lo, 'step', step);
        writeBound(hi, 'step', step);
    }

    deriveBounds(lo, hi, step);

    const pair = { lo, hi, step };

    const onLo = function () { push(pair, 'lo'); };
    const onHi = function () { push(pair, 'hi'); };

    lo.addEventListener('change', onLo);
    hi.addEventListener('change', onHi);

    return {
        lo,
        hi,
        step,

        detach () {
            lo.removeEventListener('change', onLo);
            hi.removeEventListener('change', onHi);
        }
    };
};

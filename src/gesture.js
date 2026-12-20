/*
 * The gesture: pointer movement into parameter values.
 *
 * The 2019 simulator solved the hard part of this, and the solution is
 * worth keeping rather than reinventing: it worked in a *transformed*
 * parameter space rather than on (alpha, beta) directly. Location on
 * X, scale on Y, which is the natural mapping for a two-parameter
 * family and what makes the gesture feel like the plot itself moving.
 *
 * Two things are deliberately *not* this function's business:
 *
 *  - dx/dy. The pointer loop stashes absolute coordinates from one
 *    event to the next and hands over a total offset. That is generic
 *    pointer behaviour and belongs to the harness.
 *  - Reading the current parameters back out of the inputs. Those are
 *    rounded for display, and the 2019 loop read the rounded values on
 *    every event, which made the concentration depend on the direction
 *    of travel. This function returns parameters; the caller decides
 *    where they go.
 *
 * The signature is a tfo:Partial: (alpha, beta, dx, dy, tuneX, tuneY)
 * -> (alpha', beta').
 */

/**
 * The presentation bounds the gesture keeps parameters inside.
 *
 * These are *not* domain constraints. A beta-binomial is defined for
 * any positive shape parameters; below 1 it is a bathtub — mass piled
 * at both ends — which reads badly as a sparkline but is perfectly
 * valid mathematics. Keeping the gesture inside these bounds is a
 * property of the widget, so a different consumer of the same function
 * stays free to want different bounds.
 */
export const GESTURE_LIMITS = Object.freeze({
    alphaFloor: 1,
    betaFloor: 1,
    muFloor: 0.01,
    muCeiling: 0.99
});

/**
 * The tuning scales the 2019 simulator hardcoded, as defaults.
 *
 * `mu` is affine in the X offset and `nu` in the Y: `mu += dx / 200`
 * and `nu -= dy / 25` in the original. These are the same numbers,
 * given names, so that a widget can override them from the graph
 * rather than having them baked into the code.
 */
export const GESTURE_TUNING = Object.freeze({
    xScale: 200,
    yScale: 25
});

/**
 * Clamp a number into a range.
 *
 * @param {number} value - The value to clamp.
 * @param {number} low - The lower bound.
 * @param {number} high - The upper bound.
 * @returns {number} The clamped value.
 */
const clamp = function (value, low, high) {
    return Math.min(Math.max(value, low), high);
};

/**
 * Convert (alpha, beta) into the transformed space.
 *
 * `nu` is the concentration (how much total mass the shape describes)
 * and `mu` the mean (where that mass sits). This factorization is
 * exactly what makes the two axes independent: X moves the mass, Y
 * tightens it.
 *
 * @param {number} alpha - The first shape parameter.
 * @param {number} beta - The second shape parameter.
 * @returns {{nu: number, mu: number}} The transformed parameters.
 */
export const toMuNu = function (alpha, beta) {
    const nu = alpha + beta;

    return { nu, mu: nu === 0 ? 0 : alpha / nu };
};

/**
 * Convert the transformed space back into (alpha, beta).
 *
 * @param {number} mu - The mean.
 * @param {number} nu - The concentration.
 * @returns {{alpha: number, beta: number}} The shape parameters.
 */
export const toAlphaBeta = function (mu, nu) {
    return { alpha: mu * nu, beta: (1 - mu) * nu };
};

/**
 * Apply pointer movement to a parameter setting.
 *
 * The transform is affine in the offsets, not merely proportional to
 * the pointer's absolute position, and the distinction is the one that
 * matters: `mu = mu0 + dx / xScale` and `nu = nu0 - dy / yScale`
 * exactly. Taking the *total* offset from the grab rather than a
 * per-event increment is what makes the result path-independent —
 * dragging there and back returns to where it started, clamps
 * permitting.
 *
 * Dragging up tightens (the Y axis is negated because SVG's grows
 * downward and a larger `nu` means a tighter, taller peak).
 *
 * @param {object} params - The current parameters.
 * @param {number} params.alpha - The current alpha.
 * @param {number} params.beta - The current beta.
 * @param {number} [params.dx=0] - Total horizontal offset from the grab.
 * @param {number} [params.dy=0] - Total vertical offset from the grab.
 * @param {object} [tuning] - The tuning scales.
 * @param {number} [tuning.xScale=200] - Horizontal divisor.
 * @param {number} [tuning.yScale=25] - Vertical divisor.
 * @param {object} [limits] - The presentation bounds.
 * @returns {{alpha: number, beta: number}} The new parameters.
 * @throws {TypeError} When the current parameters are not usable
 *   numbers.
 */
export const applyGesture = function (params, tuning = {}, limits = {}) {
    if (!params || typeof params !== 'object') {
        throw new TypeError('applyGesture() needs current parameters');
    }

    const alpha = Number(params.alpha);
    const beta = Number(params.beta);

    if (!Number.isFinite(alpha) || !Number.isFinite(beta)) {
        throw new TypeError(
            'applyGesture() needs finite alpha and beta, got ' +
            JSON.stringify({ alpha: params.alpha, beta: params.beta })
        );
    }

    if (alpha <= 0 || beta <= 0) {
        throw new TypeError(
            'applyGesture() needs positive alpha and beta, got ' +
            JSON.stringify({ alpha, beta })
        );
    }

    const xScale = Number(tuning.xScale ?? GESTURE_TUNING.xScale);
    const yScale = Number(tuning.yScale ?? GESTURE_TUNING.yScale);

    // Positive, not merely non-zero: a negative scale silently reverses
    // the axis, which reads as a bug in the gesture rather than as a
    // configuration someone meant.
    if (!Number.isFinite(xScale) || xScale <= 0) {
        throw new TypeError(
            'applyGesture() needs a positive xScale, got ' + xScale
        );
    }

    if (!Number.isFinite(yScale) || yScale <= 0) {
        throw new TypeError(
            'applyGesture() needs a positive yScale, got ' + yScale
        );
    }

    const dx = Number(params.dx ?? 0);
    const dy = Number(params.dy ?? 0);

    if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
        throw new TypeError(
            'applyGesture() needs finite dx and dy, got ' +
            JSON.stringify({ dx: params.dx, dy: params.dy })
        );
    }

    const muFloor = limits.muFloor ?? GESTURE_LIMITS.muFloor;
    const muCeiling = limits.muCeiling ?? GESTURE_LIMITS.muCeiling;
    const alphaFloor = limits.alphaFloor ?? GESTURE_LIMITS.alphaFloor;
    const betaFloor = limits.betaFloor ?? GESTURE_LIMITS.betaFloor;

    const current = toMuNu(alpha, beta);

    // Affine, not proportional: the offsets shift the *transformed*
    // coordinates, so the total travel is what counts.
    if (!(alphaFloor + betaFloor > 0)) {
        throw new TypeError(
            'applyGesture() needs shape floors summing above zero, got ' +
            JSON.stringify({ alphaFloor, betaFloor })
        );
    }

    let nu = current.nu - dy / yScale;

    // Feasibility first: mu is bounded below by alphaFloor/nu and above
    // by 1 - betaFloor/nu, so those bounds can only be satisfied
    // together when nu is at least the sum of the floors.
    nu = Math.max(nu, alphaFloor + betaFloor);

    // The shape floors are applied *here*, as bounds on mu at this nu,
    // and never as clamps on alpha and beta after the inverse. That
    // distinction is the whole of the 2019 defect: clamping beta up to
    // 1 after converting back leaves nu untouched, so the mass the
    // clamp removed is silently handed to alpha and the concentration
    // rises on a purely horizontal drag. Binding mu instead keeps nu
    // exactly where the Y axis put it.
    const low = Math.max(muFloor, alphaFloor / nu);
    const high = Math.min(muCeiling, 1 - betaFloor / nu);

    // If the mean bounds contradict each other, one of the limits is
    // impossible at this concentration -- a muFloor above 0.99, say, or
    // a floor pair the nu cannot accommodate. Saying so beats clamping
    // into whichever bound won and returning a parameter below its own
    // floor, which is a silently wrong answer to a configuration error.
    if (low > high) {
        throw new RangeError(
            'applyGesture() limits are unsatisfiable at nu=' + nu +
            ': the mean must lie in [' + low + ', ' + high + ']'
        );
    }

    const mu = clamp(current.mu + dx / xScale, low, high);

    return toAlphaBeta(mu, nu);
};

/**
 * Round a parameter setting for display.
 *
 * Rounding belongs here rather than inside the transform, because the
 * number of decimal places is a property of each parameter: `alpha`
 * and `beta` want two, `lo` and `hi` want none. Rounding inside the
 * transform would put the serialise-and-reparse penalty back into the
 * computation, which is exactly the 2019 defect.
 *
 * @param {object} params - The parameters to round.
 * @param {object} [places] - Decimal places per parameter.
 * @param {number} [places.alpha=2] - Places for alpha.
 * @param {number} [places.beta=2] - Places for beta.
 * @returns {{alpha: number, beta: number}} The rounded parameters.
 */
export const roundParameters = function (params, places = {}) {
    const alphaPlaces = places.alpha ?? 2;
    const betaPlaces = places.beta ?? 2;

    const factor = function (n) {
        return Math.pow(10, n);
    };

    return {
        alpha: Math.round(params.alpha * factor(alphaPlaces)) /
            factor(alphaPlaces),
        beta: Math.round(params.beta * factor(betaPlaces)) /
            factor(betaPlaces)
    };
};

/**
 * Did two parameter settings actually differ?
 *
 * Rendering is guarded on this, so that sub-precision pointer movement
 * does not trigger a redraw. With integration-based rendering that is
 * the difference between smooth and unusable.
 *
 * Every key is compared, not just `alpha` and `beta`. That matters
 * because the renderer's state is not only the shape parameters: the
 * support width is part of what the picture is a function of, and a
 * comparison that only looked at the shape would call a change of `n`
 * "no change" and leave the picture stale after exactly the edit that
 * should have redrawn it.
 *
 * @param {object} a - One parameter setting.
 * @param {object} b - The other.
 * @returns {boolean} True when any key differs or is missing.
 */
export const parametersChanged = function (a, b) {
    if (!a || !b) return true;

    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);

    for (const key of keys) {
        if (a[key] !== b[key]) return true;
    }

    return false;
};

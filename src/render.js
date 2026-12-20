/*
 * The rendering shim: a function, and a box, into polygon points.
 *
 * This is the thing the README calls "a view or a projection rather
 * than a function" — it has no tfo:Function identity and needs no
 * parameters of its own, because it is derived entirely from the
 * displayed function plus the widget's geometry. The PMF is never
 * asked to emit coordinates; it is a function into probabilities and
 * making it return screen positions would mean its range depended on
 * a viewBox.
 *
 * Four steps, in order:
 *
 *   1. sample over the support (every integer, or one per column);
 *   2. normalise, so the peak fills the box;
 *   3. map domain to X, probability to Y, flipped;
 *   4. emit points — step pairs for discrete support, a polyline for
 *      continuous.
 *
 * The 2019 code did (1), (3) and (4) but not really (2), and the
 * difference is the difference between a sparkline and a flat line at
 * the bottom of the box.
 */

/**
 * The floor the 2019 code used, and the reason it is a floor.
 *
 * `2 / (n + 1)` looks like a normaliser but is not one: it is the
 * height below which the scale must not collapse. The original applied
 * it as `if (max < dmax) max = dmax`, which is correct as a *guard*
 * and wrong as the whole of the scaling.
 *
 * Kept, and kept in that role. What the guard means concretely: a
 * uniform distribution over `n + 1` bins has a peak of `1 / (n + 1)`,
 * so a threshold of `2 / (n + 1)` is twice uniform — a uniform
 * distribution renders at half height rather than filling the box, and
 * a distribution needs a peak of at least twice uniform before it
 * fills the box. That is the useful reading, because a flat
 * distribution scaled to full height would show noise as structure.
 *
 * Note the consequence, which is intended rather than incidental: a
 * modestly peaked distribution can sit below the guard and be
 * compressed. Measured, `n = 10` trials has 11 bins and a guard of
 * `2/11`, and `alpha = 4`, `beta = 3` has a peak of 0.157 against that
 * guard, so it renders at about 86% of the box rather than filling it.
 * That is the guard working, not failing.
 *
 * @param {number} bins - How many bins the support has, which is the
 *   sample count — `n + 1` for a discrete support over `0 … n`, because
 *   zero is in the support.
 * @returns {number} The minimum scale to use.
 */
export const normalisationFloor = function (bins) {
    return 2 / bins;
};

/**
 * Sample a function over its support.
 *
 * Discrete support steps by one from `lo` to `hi` inclusive, which is
 * n + 1 samples where n = hi - lo: a beta-binomial counts successes in
 * n trials, so zero is in the support and the count is one more than
 * the trials. Continuous support takes one sample per pixel column of
 * the target width, so the polygon's own interpolation does the rest.
 *
 * @param {Function} fn - The function to sample, mapping support → range.
 * @param {object} options - What support to sample over.
 * @param {string} [options.kind='discrete'] - `discrete` or `continuous`.
 * @param {number} [options.lo=0] - The lowest argument.
 * @param {number} [options.hi=0] - The highest argument, discrete only.
 * @param {number} [options.width=100] - Columns, continuous only.
 * @returns {{arguments: number[], values: number[]}} The samples.
 * @throws {TypeError} When the function is not callable or the support
 *   is not usable.
 */
export const sample = function (fn, options = {}) {
    if (typeof fn !== 'function') {
        throw new TypeError('sample() needs a function to sample');
    }

    const kind = options.kind || 'discrete';
    const argumentsList = [];
    const values = [];

    if (kind === 'discrete') {
        const lo = Number(options.lo ?? 0);
        const hi = Number(options.hi ?? 0);

        if (!Number.isInteger(lo) || !Number.isInteger(hi)) {
            throw new TypeError(
                'A discrete support needs integer bounds, got ' +
                JSON.stringify({ lo: options.lo, hi: options.hi })
            );
        }

        if (hi < lo) {
            throw new TypeError(
                'A discrete support needs hi >= lo, got ' +
                JSON.stringify({ lo, hi })
            );
        }

        for (let k = lo; k <= hi; k += 1) {
            argumentsList.push(k);
            values.push(Number(fn(k)));
        }
    }
    else if (kind === 'continuous') {
        const width = Number(options.width ?? 100);

        if (!Number.isInteger(width) || width < 1) {
            throw new TypeError(
                'A continuous support needs a positive integer width'
            );
        }

        for (let i = 0; i <= width; i += 1) {
            const t = i / width;

            argumentsList.push(t);
            values.push(Number(fn(t)));
        }
    }
    else {
        throw new TypeError(
            'Unknown sampling kind "' + kind + '"; expected discrete or ' +
            'continuous'
        );
    }

    for (const value of values) {
        if (!Number.isFinite(value)) {
            throw new TypeError(
                'Sampled a non-finite value; the function is not total ' +
                'over its support'
            );
        }
    }

    return { arguments: argumentsList, values };
};

/**
 * Compute the vertical scale for a set of samples.
 *
 * The peak fills the box. The guard only takes over when the true peak
 * is *below* it, which is the flat-distribution case and nothing else.
 *
 * @param {number[]} values - The sampled values.
 * @returns {number} The value that should map to the full height.
 */
export const scaleFor = function (values) {
    let peak = 0;

    for (const value of values) {
        if (value > peak) peak = value;
    }

    return Math.max(peak, normalisationFloor(values.length));
};

/**
 * Turn samples into polygon points.
 *
 * For discrete support each value becomes a *pair* of points at the
 * same height — the horizontal top of its bar — which is what makes a
 * discrete function render as a step function. For continuous support
 * one point per sample, and the polygon interpolates.
 *
 * Y is flipped because SVG's grows downward, so a probability of 1
 * lands at the top of the box.
 *
 * @param {object} samples - The output of {@link sample}.
 * @param {object} options - Geometry and scaling.
 * @param {number} [options.width=100] - The box width.
 * @param {number} [options.height=20] - The box height.
 * @param {string} [options.kind='discrete'] - `discrete` or `continuous`.
 * @param {?number} [options.scale] - The value mapping to full height;
 *   derived from the samples when omitted.
 * @returns {number[][]} `[x, y]` pairs, in order.
 */
export const toPoints = function (samples, options = {}) {
    if (!samples || !Array.isArray(samples.values)) {
        throw new TypeError('toPoints() needs sampled values');
    }

    const width = Number(options.width ?? 100);
    const height = Number(options.height ?? 20);
    const kind = options.kind || 'discrete';
    const values = samples.values;

    if (values.length === 0) return [];

    const scale = Number(options.scale ?? scaleFor(values));

    if (!Number.isFinite(scale) || scale <= 0) {
        throw new TypeError('toPoints() needs a positive scale');
    }

    // Probability to Y, flipped: 0 maps to the baseline, `scale` to the
    // top of the box, and anything above the scale is clipped into it.
    const yOf = function (value) {
        const fraction = Math.min(value / scale, 1);

        return height - fraction * height;
    };

    const points = [];

    if (kind === 'discrete') {
        // n + 1 bars across the width: each bar occupies width/(n+1).
        const step = width / (values.length);

        values.forEach((value, index) => {
            const y = yOf(value);
            const x = index * step;

            points.push([x, y], [x + step, y]);
        });
    }
    else {
        const step = width / (values.length - 1);

        values.forEach((value, index) => {
            points.push([index * step, yOf(value)]);
        });
    }

    return points;
};

/**
 * Render points as an SVG `points=` attribute value.
 *
 * Rounded to a sensible precision, because the attribute is a string
 * and 17 digits of float noise is pure weight in the DOM. Two places
 * on a 20-unit box is well below a device pixel.
 *
 * @param {number[][]} points - The point pairs.
 * @param {number} [places=2] - Decimal places.
 * @returns {string} The attribute value.
 */
export const formatPoints = function (points, places = 2) {
    return points.map(([x, y]) =>
        x.toFixed(places) + ',' + y.toFixed(places)).join(' ');
};

/**
 * The whole shim in one call: function plus geometry into an attribute
 * value.
 *
 * @param {Function} fn - The function to display.
 * @param {object} options - Sampling and geometry.
 * @returns {string} A `points=` attribute value.
 */
export const renderPoints = function (fn, options = {}) {
    const samples = sample(fn, options);
    const points = toPoints(samples, options);

    return formatPoints(points, options.places ?? 2);
};

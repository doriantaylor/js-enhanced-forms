/*
 * In-page harness for the sparkline fixture.
 *
 * The displayed function is registered here rather than in the
 * fixture page, because the registry is the seam: the graph says
 * "display #sparklinePMF" and this module is where a page actually
 * supplies that function.
 */

import * as forms from '../../dist/enhanced-forms.js';

window.forms = forms;

if (!customElements.get('ml-sparkline')) {
    customElements.define('ml-sparkline', forms.SparklineElement);
}

/**
 * Lanczos log-gamma, so the beta-binomial can be evaluated honestly
 * rather than through a lookup table.
 */
function lgamma (x) {
    const g = 7;
    const c = [0.99999999999980993, 676.5203681218851,
        -1259.1392167224028, 771.32342877765313, -176.61502916214059,
        12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
        1.5056327351493116e-7];

    if (x < 0.5) {
        return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
    }

    x -= 1;

    let a = c[0];
    const t = x + g + 0.5;

    for (let i = 1; i < g + 2; i++) a += c[i] / (x + i);

    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t +
        Math.log(a);
}

const lchoose = (n, k) =>
    lgamma(n + 1) - lgamma(k + 1) - lgamma(n - k + 1);

/**
 * The beta-binomial PMF.
 *
 * Called as `display(k, args, context)`, where `args` is a *tuple* in
 * the canonical `tfo:parameter-list` order — `[lo, hi, alpha, beta]` —
 * not an object. That is deliberate: the display function shares its
 * parameter list with the substantive function, so a tuple is the
 * honest signature. `context.n` is the support width, derived from the
 * bound window.
 *
 * @param {number} k - The number of successes.
 * @param {number[]} args - Parameter values in canonical order.
 * @param {object} context - `{n}`: the trial count.
 * @returns {number} The probability of exactly k successes.
 */
function betaBinomialPMF (k, args = [], context = {}) {
    // lo, hi, alpha, beta
    const alpha = Number(args[2]);
    const beta = Number(args[3]);
    const n = Number(context.n ?? 10);

    if (!(alpha > 0) || !(beta > 0) || k < 0 || k > n) return 0;

    return Math.exp(
        lchoose(n, k) + lgamma(k + alpha) + lgamma(n - k + beta) -
        lgamma(n + alpha + beta) + lgamma(alpha + beta) - lgamma(alpha) -
        lgamma(beta)
    );
}

window.betaBinomialPMF = betaBinomialPMF;

/**
 * The gesture: pointer offsets into a new parameter setting.
 *
 * Returns a *URI-keyed object* rather than a tuple, to exercise the
 * exact placement path — the subject being implicit, the keys being
 * predicate URIs. It delegates the maths to the element's own
 * `applyGesture`, which is what a real widget would do when it agrees
 * with the built-in beta-binomial transform but wants to address its
 * parameters by URI.
 *
 * @param {object} input - `{arguments, parameters, dx, dy}`.
 * @param {object} tuning - The scales, as tfo:Parameter values.
 * @returns {object} Parameter URI → value.
 */
function pointerToParameters (input, tuning = {}) {
    const alpha = Number(input.parameters['https://example.com/forms#alpha']);
    const beta = Number(input.parameters['https://example.com/forms#beta']);

    const next = window.forms.applyGesture(
        { alpha, beta, dx: input.dx, dy: input.dy }, tuning
    );

    return {
        'https://example.com/forms#alpha': next.alpha,
        'https://example.com/forms#beta': next.beta
    };
}

forms.register({
    'https://example.com/forms#sparklinePMF': betaBinomialPMF,
    'https://example.com/forms#pointerToParameters': pointerToParameters
});

/**
 * Read what the sparkline actually drew.
 *
 * @param {string} id - The element's id.
 * @returns {object} Its state: points, parameters, resolved functions.
 */
window.__spark = function (id) {
    const element = document.getElementById(id);

    return {
        setUp: element.isSetUp,
        points: element.polygon && element.polygon.getAttribute('points'),
        parameters: element.parameters,
        arguments: element.arguments,
        display: Boolean(element.display),
        widget: element.widget,
        model: element.model,
        displays: element.displays,
        gesture: element.gesture,
        tuning: element.tuning,
        polygonCount: element.shadowRoot
            ? element.shadowRoot.querySelectorAll('polygon').length : 0
    };
};

/**
 * The number of point pairs in a `points=` attribute.
 *
 * @param {string} points - The attribute value.
 * @returns {number} How many pairs it holds.
 */
window.__pairs = function (points) {
    return points ? points.trim().split(/\s+/).length : 0;
};

/**
 * A count of `change` events, so tests can prove the pointer path
 * announces itself exactly as a typed value does.
 */
window.__changeCount = 0;

document.addEventListener("change", function () {
    window.__changeCount += 1;
});

window.__ready = true;

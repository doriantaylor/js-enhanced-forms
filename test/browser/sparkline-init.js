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
 * Called as `display(k, parameters, context)`, where `context.n` is
 * the width of the support.
 *
 * @param {number} k - The number of successes.
 * @param {object} parameters - alpha and beta.
 * @param {object} context - `{n}`: the trial count.
 * @returns {number} The probability of exactly k successes.
 */
function betaBinomialPMF (k, parameters, context = {}) {
    const alpha = Number(parameters.alpha);
    const beta = Number(parameters.beta);
    const n = Number(context.n ?? 10);

    if (!(alpha > 0) || !(beta > 0) || k < 0 || k > n) return 0;

    return Math.exp(
        lchoose(n, k) + lgamma(k + alpha) + lgamma(n - k + beta) -
        lgamma(n + alpha + beta) + lgamma(alpha + beta) - lgamma(alpha) -
        lgamma(beta)
    );
}

window.betaBinomialPMF = betaBinomialPMF;

forms.register({
    'https://example.com/forms#sparklinePMF': betaBinomialPMF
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
        display: Boolean(element.display),
        widget: element.widget,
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

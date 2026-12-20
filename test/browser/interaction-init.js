/*
 * In-page harness for the interaction fixture: exposes the built
 * bundle's drag and linked-control surfaces plus the helpers the tests
 * drive.
 */

import * as forms from '../../dist/enhanced-forms.js';

window.forms = forms;

/**
 * Set a control's value and announce it, the way a user would.
 *
 * @param {string} id - The control's id.
 * @param {string|number} value - The value to type.
 */
window.__type = function (id, value) {
    const input = document.getElementById(id);

    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
};

/**
 * Read a control's value as a number.
 *
 * @param {string} id - The control's id.
 * @returns {number} Its value.
 */
window.__value = function (id) {
    return Number(document.getElementById(id).value);
};

/**
 * Read the pair of values the linked tests assert on.
 *
 * @returns {{lo: number, hi: number}} Both values.
 */
window.__pair = function () {
    return { lo: window.__value('lo'), hi: window.__value('hi') };
};

/**
 * How many `change` events a control emitted, for asserting that the
 * pointer path and the typed path are the same path.
 */
window.__changes = 0;

document.addEventListener('change', function () {
    window.__changes += 1;
});

window.__ready = true;

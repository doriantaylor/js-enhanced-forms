/*
 * In-page harness for the inflection fixture.
 */

import * as forms from '../../dist/enhanced-forms.js';

window.forms = forms;

if (!customElements.get('ml-inflect')) {
    customElements.define('ml-inflect', forms.InflectElement);
}

/**
 * Read which fragments are showing in an inflection.
 *
 * @param {string} id - The element's id.
 * @returns {object} The open state of each fragment, and the visible text.
 */
window.__inflection = function (id) {
    const element = document.getElementById(id);

    const collect = function (selector) {
        return [...element.querySelectorAll(selector)]
            .map((fragment) => fragment.hasAttribute('open'));
    };

    return {
        singular: collect('ml-s'),
        plural: collect('ml-p'),
        // What a sighted user would read, since a closed fragment takes
        // no space.
        visible: collect('ml-s').length + collect('ml-p').length ?
            [...element.querySelectorAll('ml-s, ml-p')]
                .filter((fragment) => fragment.hasAttribute('open'))
                .map((fragment) => fragment.textContent).join('') : null
    };
};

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

window.__ready = true;

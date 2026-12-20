/*
 * In-page harness: loads the built bundle (the shipped artifact) and
 * exposes it on window, plus the fixture helpers the tests drive.
 */

import * as forms from '../../dist/enhanced-forms.js';

window.forms = forms;

/**
 * A probe element that stands by until attach() runs.
 *
 * Kept here rather than in the fixture page so the page stays plain
 * markup; defining it is part of what the test exercises.
 */
export class ProbeElement extends forms.FormElement {
    static observed = [];

    setup () {
        super.setup();

        this.setAttribute('data-set-up', 'true');
        ProbeElement.observed.push(this.id);
    }
}

if (!customElements.get('ml-probe')) {
    customElements.define('ml-probe', ProbeElement);
}

window.ProbeElement = ProbeElement;

/**
 * Read the state of every property-bearing control in a form.
 *
 * @param {HTMLFormElement} form - The form to read.
 * @returns {object[]} One entry per control: id, name, value.
 */
window.__fields = function (form) {
    return [...form.querySelectorAll('[property]')].map(function (field) {
        return {
            id: field.id,
            name: field.getAttribute('name'),
            value: field.getAttribute('value'),
            property: field.getAttribute('property')
        };
    });
};

window.__ready = true;

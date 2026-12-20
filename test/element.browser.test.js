/*
 * The element contract: standby before attach, a loud failure when
 * setup() runs without a graph, and a wake-up when attach() runs.
 */

import { test, expect } from '@playwright/test';

const go = async (page) => {
    const errors = [];

    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/test/browser/page.html');
    await page.waitForFunction('window.__ready === true');

    return errors;
};

test('an element upgraded before attach stands by without throwing', async ({ page }) => {
    const errors = await go(page);

    // The probe element is defined during init, and the fixture page
    // contains one, so it has upgraded — before any attach().
    const state = await page.evaluate(function () {
        const element = document.getElementById('standby');

        return {
            upgraded: element instanceof window.forms.FormElement,
            setUp: element.isSetUp,
            graph: element.graph,
            form: element.form,
            marker: element.getAttribute('data-set-up')
        };
    });

    expect(errors).toEqual([]);
    expect(state.upgraded).toBe(true);
    expect(state.setUp).toBe(false);
    expect(state.graph).toBeNull();
    expect(state.marker).toBeNull();

    // It is not inside a form, but connecting must not have thrown.
    expect(state.form).toBeNull();
});

test('setup() throws NoFormGraphError when the form has no graph', async ({ page }) => {
    await go(page);

    const failure = await page.evaluate(function () {
        const element = document.getElementById('standby');

        try {
            element.setup();
            return null;
        }
        catch (e) {
            return {
                name: e.name,
                isNoFormGraph: e instanceof window.forms.NoFormGraphError,
                mentionsAttach: /attach\(/.test(e.message),
                element: e.element === element
            };
        }
    });

    expect(failure).not.toBeNull();
    expect(failure.name).toBe('NoFormGraphError');
    expect(failure.isNoFormGraph).toBe(true);
    expect(failure.mentionsAttach).toBe(true);
    expect(failure.element).toBe(true);
});

test('attach wakes the element and runs its setup once', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const form = document.getElementById('the-form');
        const element = document.getElementById('standby');
        const graph = window.forms.extract(document);

        // Put the element inside the form so attach() reaches it.
        form.appendChild(element);

        window.forms.attach(form, graph);

        const afterFirst = {
            setUp: element.isSetUp,
            marker: element.getAttribute('data-set-up'),
            observed: window.ProbeElement.observed.length
        };

        // The element now has a graph through its form.
        const graphSeen = element.graph === graph;

        window.forms.attach(form, graph);

        return {
            afterFirst,
            setUpCount: window.ProbeElement.observed.length,
            graphSeen,
            formGraph: form.graph === graph
        };
    });

    expect(out.afterFirst.setUp).toBe(true);
    expect(out.afterFirst.marker).toBe('true');
    expect(out.graphSeen).toBe(true);
    expect(out.formGraph).toBe(true);

    // Idempotent: the second attach does not re-run setup.
    expect(out.setUpCount).toBe(1);
});

test('attach rejects a form without a graph loudly', async ({ page }) => {
    await go(page);

    const failure = await page.evaluate(function () {
        const form = document.getElementById('the-form');

        try {
            window.forms.attach(form, null);
            return null;
        }
        catch (e) {
            return { name: e.name, message: e.message };
        }
    });

    expect(failure).not.toBeNull();
    expect(failure.name).toBe('TypeError');
    expect(failure.message).toContain('graph');
});

test('the element is a form-associated custom element', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const element = document.getElementById('standby');
        const form = document.getElementById('the-form');

        // Association is a static declaration on the class, which is
        // what makes ElementInternals.form report anything at all.
        const declared = element.constructor.formAssociated === true;

        // Outside any form originally: no association.
        const outside = element.form;

        form.appendChild(element);

        // Once inside a form, the internals path reports it.
        return {
            declared,
            outside,
            inside: element.form === form,
            isFormElement: element instanceof window.forms.FormElement
        };
    });

    expect(out.declared).toBe(true);
    expect(out.isFormElement).toBe(true);
    expect(out.outside).toBeNull();
    expect(out.inside).toBe(true);
});

/*
 * ml-inflect: agreeing a word with a number.
 *
 * The interesting assertions are the ones about *zero* and about the
 * additive shape, because those are where a naive `value === 1` or a
 * "always swap" implementation goes wrong.
 */

import { test, expect } from '@playwright/test';

const go = async (page) => {
    const errors = [];

    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/test/browser/inflect.html');
    await page.waitForFunction('window.__ready === true');

    return errors;
};

test('the initial value decides the form on connection', async ({ page }) => {
    const errors = await go(page);

    const state = await page.evaluate(function () {
        return window.__inflection('ponies');
    });

    // value="1", so the singular shows.
    expect(state.singular).toEqual([true]);
    expect(state.plural).toEqual([false]);
    expect(errors).toEqual([]);
});

test('two is plural and one is singular', async ({ page }) => {
    await go(page);

    await page.evaluate(function () { window.__type('pony-count', 2); });

    expect(await page.evaluate(function () {
        return window.__inflection('ponies').visible;
    })).toBe('ies');

    await page.evaluate(function () { window.__type('pony-count', 1); });

    expect(await page.evaluate(function () {
        return window.__inflection('ponies').visible;
    })).toBe('y');
});

test('zero is plural — "zero ponies", not "zero pony"', async ({ page }) => {
    await go(page);

    await page.evaluate(function () { window.__type('pony-count', 0); });

    expect(await page.evaluate(function () {
        return window.__inflection('ponies').visible;
    })).toBe('ies');
});

test('a closed fragment is not displayed', async ({ page }) => {
    await go(page);

    const state = await page.evaluate(function () {
        const closed = document.querySelector('#ponies ml-p');
        const open = document.querySelector('#ponies ml-s');

        return {
            closed: getComputedStyle(closed).display,
            open: getComputedStyle(open).display
        };
    });

    // Both fragments must not be visible at once, or the sentence would
    // read "ponyyies".
    expect(state.closed).toBe('none');
    expect(state.open).not.toBe('none');
});

test('the additive shape alternates only the ending', async ({ page }) => {
    await go(page);

    // "box" + "" / "box" + "es": the stem is outside both fragments.
    await page.evaluate(function () { window.__type('box-count', 3); });

    const plural = await page.evaluate(function () {
        const element = document.getElementById('boxes');

        return [...element.querySelectorAll('ml-s, ml-p')]
            .filter((fragment) => fragment.hasAttribute('open'))
            .map((fragment) => fragment.textContent);
    });

    expect(plural).toEqual(['es']);

    await page.evaluate(function () { window.__type('box-count', 1); });

    const singular = await page.evaluate(function () {
        const element = document.getElementById('boxes');

        return [...element.querySelectorAll('ml-s, ml-p')]
            .filter((fragment) => fragment.hasAttribute('open'))
            .map((fragment) => fragment.textContent);
    });

    expect(singular).toEqual(['']);
});

test('one half of a fraction is not singular', async ({ page }) => {
    await go(page);

    // 1.5 is not one, however it was written.
    await page.evaluate(function () { window.__type('pony-count', 1.5); });

    expect(await page.evaluate(function () {
        return window.__inflection('ponies').plural;
    })).toEqual([true]);
});

test('a one-point-zero is singular, because it is one', async ({ page }) => {
    await go(page);

    await page.evaluate(function () { window.__type('pony-count', '1.0'); });

    expect(await page.evaluate(function () {
        return window.__inflection('ponies').singular;
    })).toEqual([true]);
});

test('an inflection with no control does not throw', async ({ page }) => {
    const errors = await go(page);

    const state = await page.evaluate(function () {
        const element = document.createElement('ml-inflect');

        element.innerHTML = 'pon<ml-s open="">y</ml-s><ml-p>ies</ml-p>';
        document.body.appendChild(element);

        return window.__inflection(element.id || (element.id = 'detached', 'detached'));
    });

    // With no governing value, there is nothing to agree with; the
    // markup's own state stands rather than the element guessing.
    expect(Array.isArray(state.singular)).toBe(true);
    expect(errors).toEqual([]);
});

test('the element works without ever being attached to a graph', async ({ page }) => {
    const errors = await go(page);

    // No attach() call in this suite at all: inflection needs no graph,
    // and an element that demanded one would be useless in a paragraph.
    await page.evaluate(function () { window.__type('pony-count', 5); });

    expect(await page.evaluate(function () {
        return window.__inflection('ponies').plural;
    })).toEqual([true]);
    expect(errors).toEqual([]);
});

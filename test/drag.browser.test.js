/*
 * Pointer-enabled numeric controls.
 *
 * These drive real pointer events through Playwright's mouse, because
 * the behaviours worth pinning are about pointer capture and about the
 * total-offset-from-grab rule, neither of which survives a synthetic
 * `dispatchEvent`.
 */

import { test, expect } from '@playwright/test';

const go = async (page) => {
    const errors = [];

    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/test/browser/interaction.html');
    await page.waitForFunction('window.__ready === true');

    return errors;
};

/**
 * Drag a control by a number of pixels, in one or more moves.
 *
 * @param {object} page - The Playwright page.
 * @param {string} id - The control's id.
 * @param {object} offsets - How far to drag.
 * @param {number} [steps=1] - How many intermediate moves.
 */
const drag = async (page, id, { dx = 0, dy = 0 }, steps = 1) => {
    const box = await page.locator('#' + id).boundingBox();
    const startX = box.x + box.width / 2;
    const startY = box.y + box.height / 2;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + dx, startY + dy, { steps });
    await page.mouse.up();
};

test('dragging up raises the value and dragging down lowers it', async ({ page }) => {
    const errors = await go(page);

    await page.evaluate(function () {
        window.forms.attachDrag(document.getElementById('drag'));
    });

    const start = await page.evaluate(function () {
        return window.__value('drag');
    });

    expect(start).toBe(10);

    // 30px up at 10px per step is three steps.
    await drag(page, 'drag', { dy: -30 });

    expect(await page.evaluate(function () {
        return window.__value('drag');
    })).toBe(13);

    await drag(page, 'drag', { dy: 20 });

    expect(await page.evaluate(function () {
        return window.__value('drag');
    })).toBe(11);

    expect(errors).toEqual([]);
});

test('the result depends on total travel, not on the event rate', async ({ page }) => {
    await go(page);

    // Two separate controls, the same total drag, one in a single move
    // and one in five. The 2019 code integrated per-event increments,
    // so these would differ.
    await page.evaluate(function () {
        for (const id of ['drag', 'drag-fine']) {
            window.forms.attachDrag(document.getElementById(id),
                { pixelsPerStep: 10 });
        }
    });

    await drag(page, 'drag', { dy: -40 }, 1);
    await drag(page, 'drag-fine', { dy: -40 }, 5);

    const coarse = await page.evaluate(function () {
        return window.__value('drag');
    });

    const fineSteps = await page.evaluate(function () {
        return window.__value('drag-fine');
    });

    // Both travelled 40px, so both moved four steps from their own
    // start: 10 -> 14, and 1.0 -> 1.4 at a step of 0.1.
    expect(coarse).toBe(14);
    expect(fineSteps).toBeCloseTo(1.4, 10);
});

test('a drag writes through the control and dispatches change', async ({ page }) => {
    await go(page);

    await page.evaluate(function () {
        window.forms.attachDrag(document.getElementById('drag'));
        window.__changes = 0;
    });

    await drag(page, 'drag', { dy: -20 });

    const state = await page.evaluate(function () {
        return {
            changes: window.__changes,
            value: document.getElementById('drag').value,
            attribute: document.getElementById('drag').getAttribute('value')
        };
    });

    // The property carries the value a FormData would read.
    expect(state.value).toBe('12');
    // And the pointer path emitted `change`, so downstream machinery
    // reacts to it exactly as it would to a typed value.
    expect(state.changes).toBeGreaterThan(0);
});

test('a value is quantised onto the step grid anchored at min', async ({ page }) => {
    await go(page);

    // min=20, step=2 admits 20, 22, 24, … — not multiples of 2 from
    // zero, which would be 20, 22, 24 as well but 30 rather than 32.
    await page.evaluate(function () {
        const input = document.getElementById('drag');

        input.setAttribute('min', '20');
        input.setAttribute('step', '2');
        input.value = '20';

        window.forms.attachDrag(input, { pixelsPerStep: 10 });
    });

    await drag(page, 'drag', { dy: -25 });

    const value = await page.evaluate(function () {
        return window.__value('drag');
    });

    expect(value).toBeCloseTo(26, 10);
    expect((value - 20) % 2).toBe(0);
});

test('a drag past a bound clamps rather than running away', async ({ page }) => {
    await go(page);

    await page.evaluate(function () {
        window.forms.attachDrag(document.getElementById('drag'));
    });

    await drag(page, 'drag', { dy: -1000 });

    expect(await page.evaluate(function () {
        return window.__value('drag');
    })).toBe(100);
});

test('a drag-enabled control can still be clicked into and typed into', async ({ page }) => {
    await go(page);

    await page.evaluate(function () {
        window.forms.attachDrag(document.getElementById('drag'));
    });

    await page.locator('#drag').click();
    await page.keyboard.type('55');

    const state = await page.evaluate(function () {
        return {
            focused: document.activeElement.id,
            value: document.getElementById('drag').value
        };
    });

    // preventDefault() on pointerdown would leave focus on the body and
    // make the typed half of the contract unreachable by mouse. The
    // digits land after the existing value, because a click puts the
    // caret at the end -- which is the browser's business, not ours.
    expect(state.focused).toBe('drag');
    expect(state.value).toBe('1055');
});

test('a second pointer does not hijack a drag in progress', async ({ page }) => {
    await go(page);

    await page.evaluate(function () {
        window.forms.attachDrag(document.getElementById('drag'));
    });

    const outcome = await page.evaluate(function () {
        const input = document.getElementById('drag');
        const box = input.getBoundingClientRect();
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;

        const send = function (type, id, dx, dy) {
            input.dispatchEvent(new PointerEvent(type, {
                pointerId: id, clientX: x + dx, clientY: y + dy,
                bubbles: true, button: 0
            }));
        };

        send('pointerdown', 1, 0, 0);
        send('pointermove', 1, 0, -20);

        const afterFirst = input.value;

        // A second finger arrives and moves: it must be ignored, not
        // applied against the first pointer's origin.
        send('pointermove', 2, 0, 400);
        const afterSecond = input.value;

        // And the second finger lifting must not end the first's drag.
        send('pointerup', 2, 0, 400);
        send('pointermove', 1, 0, -40);

        return { afterFirst, afterSecond, afterResume: input.value };
    });

    expect(outcome.afterFirst).toBe('12');
    expect(outcome.afterSecond).toBe('12');
    expect(outcome.afterResume).toBe('14');
});

test('attaching to something that is not a numeric control fails loudly', async ({ page }) => {
    await go(page);

    const outcome = await page.evaluate(function () {
        try {
            window.forms.attachDrag(document.body);

            return { threw: false };
        }
        catch (e) {
            return { threw: true, message: e.message };
        }
    });

    expect(outcome.threw).toBe(true);
    expect(outcome.message).toContain('numeric input');
});

test('detach removes the wiring', async ({ page }) => {
    await go(page);

    await page.evaluate(function () {
        const handle = window.forms.attachDrag(
            document.getElementById('drag')
        );

        window.__handle = handle;
        handle.detach();
    });

    await drag(page, 'drag', { dy: -30 });

    // Nothing should have moved: the handlers are gone.
    expect(await page.evaluate(function () {
        return window.__value('drag');
    })).toBe(10);
});

test('a registered gesture function can be named by the caller', async ({ page }) => {
    await go(page);

    await page.evaluate(function () {
        // A deliberately silly gesture, so its use is unmistakable.
        window.forms.register({ '#doubleDrag': function (value, dy) {
            return value + (-dy) * 2;
        } });

        // Named by the option, not by an attribute: `tfo:implementation`
        // is a qualified predicate and belongs in the graph, so there is
        // no `implementation=` attribute to read. A caller with a graph
        // resolves the IRI itself and passes it here.
        window.forms.attachDrag(document.getElementById('drag'),
            { pixelsPerStep: 10, implementation: '#doubleDrag' });
    });

    await drag(page, 'drag', { dy: -10 });

    // Ten pixels of travel, doubled by the gesture to twenty: 10 -> 30.
    // The gesture sees raw pixels, not steps, which is what lets it
    // define its own notion of how far is how much.
    expect(await page.evaluate(function () {
        return window.__value('drag');
    })).toBe(30);
});

test('a control inside a linked pair still pushes through a drag', async ({ page }) => {
    await go(page);
    await link(page);

    // Drag lo up far enough to close the gap, and hi should follow.
    await page.evaluate(function () {
        window.forms.attachDrag(document.getElementById('lo'),
            { pixelsPerStep: 10 });
    });

    await drag(page, 'lo', { dy: -150 });

    const pair = await page.evaluate(function () { return window.__pair(); });

    expect(pair.lo - 20).toBeGreaterThan(0);
    expect(pair.hi - pair.lo).toBeGreaterThanOrEqual(1);
});

const link = async (page) => {
    await page.evaluate(function () {
        window.forms.linkControls(
            document.getElementById('lo'), document.getElementById('hi')
        );
    });
};

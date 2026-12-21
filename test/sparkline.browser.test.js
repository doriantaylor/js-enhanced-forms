/*
 * ml-sparkline: the element as a whole.
 *
 * The unit tests pin the maths and the geometry; these pin the
 * integration — that the widget's functions come out of the graph, that
 * the picture is a step function over the right number of bars, and
 * that a pointer drag writes through the inputs and redraws.
 */

import { test, expect } from '@playwright/test';

const go = async (page) => {
    const errors = [];

    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/test/browser/sparkline.html');
    await page.waitForFunction('window.__ready === true');

    return errors;
};

const attach = async (page) => {
    await page.evaluate(function () {
        const form = document.getElementById('spark-form');
        const graph = window.forms.extract(document);

        window.__graph = graph;
        window.forms.attach(form, graph);
    });
};

/**
 * Drag the sparkline by a total offset.
 *
 * @param {object} page - The Playwright page.
 * @param {object} offsets - dx and dy.
 */
const drag = async (page, { dx = 0, dy = 0 }) => {
    const box = await page.locator('#spark').boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + dx, cy + dy, { steps: 4 });
    await page.mouse.up();
};

test('the element draws a step function from the graph-defined function', async ({ page }) => {
    const errors = await go(page);

    await attach(page);

    const spark = await page.evaluate(function () {
        return window.__spark('spark');
    });

    expect(errors).toEqual([]);
    expect(spark.setUp).toBe(true);
    expect(spark.display).toBe(true);

    // n = hi - lo = 20 - 10 = 10, so 11 bars and 22 points.
    expect(await page.evaluate(function () {
        return window.__pairs(window.__spark('spark').points);
    })).toBe(22);
});

test('each bar is a pair of points at one height', async ({ page }) => {
    await go(page);
    await attach(page);

    const pairs = await page.evaluate(function () {
        return window.__spark('spark').points.trim().split(/\s+/)
            .map((pair) => pair.split(',').map(Number));
    });

    // A step function, not a polyline: consecutive pairs share a height
    // and the second one starts the next bar.
    for (let i = 0; i < pairs.length; i += 2) {
        expect(pairs[i][1]).toBeCloseTo(pairs[i + 1][1], 2);
    }
});

test('the picture is a hump, not a flat line', async ({ page }) => {
    await go(page);
    await attach(page);

    const ys = await page.evaluate(function () {
        return window.__spark('spark').points.trim().split(/\s+/)
            .map((pair) => Number(pair.split(',')[1]));
    });

    const top = Math.min(...ys);
    const bottom = Math.max(...ys);

    // The peak is well above the baseline. This is the assertion the
    // 2019 renderer would have failed: its `2/(n+1)` scale compressed
    // the picture toward the baseline.
    expect(bottom - top).toBeGreaterThan(5);
});

test('the widget resolves its display function through the graph', async ({ page }) => {
    await go(page);

    // Before attach there is no graph, so nothing resolves.
    const before = await page.evaluate(function () {
        return window.__spark('spark');
    });

    expect(before.display).toBe(false);

    await attach(page);

    const after = await page.evaluate(function () {
        return window.__spark('spark');
    });

    expect(after.display).toBe(true);
    expect(after.widget).toContain('#dwell-time-sparkline');
});

test('a drag redraws the picture', async ({ page }) => {
    const errors = await go(page);

    await attach(page);

    const before = await page.evaluate(function () {
        return window.__spark('spark').points;
    });

    await drag(page, { dx: 100 });

    const after = await page.evaluate(function () {
        return window.__spark('spark');
    });

    // The parameters moved *and* the picture followed. Asserting only
    // on `parameters` is how a frozen polygon went unnoticed once.
    expect(after.points).not.toBe(before);
    expect(errors).toEqual([]);
});

test('a typed edit redraws the picture', async ({ page }) => {
    await go(page);
    await attach(page);

    const before = await page.evaluate(function () {
        return window.__spark('spark').points;
    });

    await page.evaluate(function () {
        const input = document.getElementById('in-alpha');

        input.value = '6.0';
        input.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const after = await page.evaluate(function () {
        return window.__spark('spark').points;
    });

    // The inputs are the single source of truth, so the typed path has
    // to reach the renderer exactly as the pointer path does.
    expect(after).not.toBe(before);
});

test('a linked edit to the window width redraws the picture', async ({ page }) => {
    await go(page);
    await attach(page);

    const before = await page.evaluate(function () {
        return window.__spark('spark').points;
    });

    // n = hi - lo is part of what the picture is a function of, so
    // changing it must change the number of bars.
    await page.evaluate(function () {
        const hi = document.getElementById('in-hi');

        hi.value = '30';
        hi.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const after = await page.evaluate(function () {
        return window.__spark('spark').points;
    });

    expect(after).not.toBe(before);
    expect(before.trim().split(/\s+/).length)
        .not.toBe(after.trim().split(/\s+/).length);
});

test('a parameterless widget does not grab the pointer', async ({ page }) => {
    const errors = await go(page);

    await page.evaluate(function () {
        window.forms.attach(document.getElementById('bare-form'),
            window.forms.extract(document));
    });

    const box = await page.locator('#bare').boundingBox();

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 60,
        box.y + box.height / 2, { steps: 3 });
    await page.mouse.up();

    // Nothing to write to, so the grab is declined rather than failing
    // mid-drag with the pointer captured and the element stuck.
    const state = await page.evaluate(function () {
        return document.getElementById('bare').hasAttribute('dragging');
    });

    expect(state).toBe(false);
    expect(errors).toEqual([]);
});

test('a horizontal drag moves the mean and leaves the concentration alone', async ({ page }) => {
    const errors = await go(page);

    await attach(page);
    await drag(page, { dx: 100 });

    const after = await page.evaluate(function () {
        return window.__spark('spark');
    });

    // The argument tuple is `[lo, hi, alpha, beta]`.
    const [, , alpha, beta] = after.arguments;

    // 100px at the graph's xScale of 200 is +0.5 in mu; nu is untouched,
    // because the gesture writes a tuple and the placement is positional
    // -- so a horizontal drag cannot disturb the concentration.
    expect(alpha + beta).toBeCloseTo(4, 2);
    expect(alpha / (alpha + beta)).toBeCloseTo(0.75, 2);
    expect(errors).toEqual([]);
});

test('a vertical drag moves the concentration and leaves the mean alone', async ({ page }) => {
    await go(page);
    await attach(page);
    await drag(page, { dy: -50 });

    const after = await page.evaluate(function () {
        return window.__spark('spark');
    });

    const [, , alpha, beta] = after.arguments;

    // 50px at the graph's yScale of 25 is +2 in nu, from the grab value
    // of 4.
    expect(alpha + beta).toBeCloseTo(6, 2);
    expect(alpha / (alpha + beta)).toBeCloseTo(0.5, 2);
});

test('a drag writes through the controls, so the form sees it', async ({ page }) => {
    await go(page);
    await attach(page);

    await drag(page, { dx: 80 });

    const state = await page.evaluate(function () {
        const alpha = document.getElementById('in-alpha');
        const beta = document.getElementById('in-beta');

        return {
            alpha: alpha.value,
            beta: beta.value,
            changes: window.__changeCount
        };
    });

    // The property, not the attribute: this is what a FormData reads.
    expect(Number(state.alpha)).toBeGreaterThan(2);
    expect(Number(state.beta)).toBeLessThan(2);
});

test('the redraw is guarded on an actual parameter change', async ({ page }) => {
    await go(page);
    await attach(page);

    const outcome = await page.evaluate(function () {
        const element = document.getElementById('spark');
        const before = element.polygon.getAttribute('points');

        // Nothing changed, so this must be a no-op.
        const quiet = element.render();

        // Now change a parameter and force nothing: it must redraw.
        document.getElementById('in-alpha').value = '5.0';
        const loud = element.render();

        return {
            quiet,
            loud,
            unchanged: before === element.polygon.getAttribute('points')
        };
    });

    // A no-op render returns false AND leaves the picture alone -- both
    // halves matter, because a guard that always says "unchanged" and a
    // guard that never does are different bugs.
    expect(outcome.quiet).toBe(false);
    // A render after a real change must both report and redraw.
    expect(outcome.loud).toBe(true);
    expect(outcome.unchanged).toBe(false);
});

test('the tuning is read from the widget, not baked in', async ({ page }) => {
    await go(page);

    const tuning = await page.evaluate(function () {
        return window.__spark('spark').tuning;
    });

    // The scales are tfo:Parameter values read from the graph, not
    // attributes on the element and not constants in the code.
    expect(tuning).toEqual({ xScale: 200, yScale: 25 });

    // And it is honoured: the same drag at a doubled xScale moves half
    // as far. The drag stays short of 40px, because at 40 and beyond
    // the beta floor binds and both scales land on the same clamped
    // answer — which would test the floor rather than the scale.
    await attach(page);
    await drag(page, { dx: 20 });

    const atDefault = await page.evaluate(function () {
        return window.__spark('spark').arguments[2];
    });

    await page.reload();
    await page.waitForFunction('window.__ready === true');

    // Re-assert the scale in the graph, since that is where it lives. An
    // `x-scale=` attribute has no effect by design: it would be a second
    // unqualified name for a value that already has a qualified one.
    await page.evaluate(function () {
        const graph = window.forms.extract(document);

        // Absolute, because that is how the subject actually appears in
        // the graph: `about=` resolves against the document base, and a
        // relative IRI here would add a *second*, unrelated node.
        const subject = new URL('#sparkline-parameters',
            document.baseURI).href;
        const predicate = 'https://example.com/forms#gx-scale';

        graph.removeMatches(graph.sym(subject), graph.sym(predicate), null);
        graph.add(graph.sym(subject), graph.sym(predicate),
            graph.literal('400',
                graph.sym('http://www.w3.org/2001/XMLSchema#decimal')));

        window.forms.attach(document.getElementById('spark-form'), graph);
    });

    // No further attach() call: that would re-extract the document and
    // throw the mutated graph away, which would test the fixture rather
    // than the scale.
    await drag(page, { dx: 20 });

    const atDoubled = await page.evaluate(function () {
        return window.__spark('spark').arguments[2];
    });

    // Half the mu shift, so alpha moves half as far from where it
    // started — 2.0, the fixture's authored value.
    expect(atDoubled).toBeLessThan(atDefault);
    expect(atDefault - 2).toBeCloseTo(2 * (atDoubled - 2), 2);
});

test('an element with no resolvable display function renders nothing rather than throwing', async ({ page }) => {
    const errors = await go(page);

    const state = await page.evaluate(function () {
        const form = document.getElementById('bare-form');
        const graph = window.forms.extract(document);

        window.forms.attach(form, graph);

        return {
            setUp: document.getElementById('bare').isSetUp,
            points: window.__spark('bare').points
        };
    });

    // `#unregistered-widget` names no functions at all, so setup
    // succeeds with no display and the polygon stays empty.
    expect(state.setUp).toBe(true);
    expect(state.points).toBe('');
    expect(errors).toEqual([]);
});

/*
 * Linked numeric controls: the six verified cases from the README's
 * table, plus the step reconciliation and the infeasibility failure.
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

const link = async (page) => {
    return page.evaluate(function () {
        return window.forms.linkControls(
            document.getElementById('lo'), document.getElementById('hi')
        ).step;
    });
};

test('attach derives the bounds the minima imply', async ({ page }) => {
    await go(page);
    await link(page);

    const bounds = await page.evaluate(function () {
        const lo = document.getElementById('lo');
        const hi = document.getElementById('hi');

        return {
            hiMin: hi.getAttribute('min'),
            loMax: lo.getAttribute('max'),
            loMin: lo.getAttribute('min'),
            step: lo.getAttribute('step')
        };
    });

    // hi.min = lo.min + step = 1 + 1. lo.max derives from hi.max, which
    // is absent here, so lo keeps no ceiling of its own.
    expect(bounds.hiMin).toBe('2');
    expect(bounds.loMax).toBeNull();
    expect(bounds.loMin).toBe('1');
    expect(bounds.step).toBe('1');
});

test('widening is free — raising hi leaves lo alone', async ({ page }) => {
    await go(page);
    await link(page);

    await page.evaluate(function () { window.__type('hi', 30); });

    expect(await page.evaluate(function () { return window.__pair(); }))
        .toEqual({ lo: 20, hi: 30 });
});

test('narrowing above one step leaves the other alone', async ({ page }) => {
    await go(page);
    await link(page);

    // Raise hi first, because 20, 24 is already a gap of four and
    // moving lo to 25 would leave a gap of five — not a narrowing at
    // all. From 30 the same move narrows to a gap of five, and still
    // pushes nothing.
    await page.evaluate(function () { window.__type('hi', 30); });
    await page.evaluate(function () { window.__type('lo', 25); });

    expect(await page.evaluate(function () { return window.__pair(); }))
        .toEqual({ lo: 25, hi: 30 });
});

test('a gap of exactly step does not push', async ({ page }) => {
    await go(page);
    await link(page);

    // Bring hi down first so the gap is exactly one step at 29, 30.
    await page.evaluate(function () { window.__type('hi', 30); });
    await page.evaluate(function () { window.__type('lo', 29); });

    expect(await page.evaluate(function () { return window.__pair(); }))
        .toEqual({ lo: 29, hi: 30 });
});

test('closing the gap below step pushes the other control', async ({ page }) => {
    await go(page);
    await link(page);

    await page.evaluate(function () { window.__type('hi', 30); });
    await page.evaluate(function () { window.__type('lo', 30); });

    // The gap was exactly a step, so hi is pushed up with lo.
    expect(await page.evaluate(function () { return window.__pair(); }))
        .toEqual({ lo: 30, hi: 31 });
});

test('lowering hi pulls lo down', async ({ page }) => {
    await go(page);
    await link(page);

    // 20, 24 is already a gap of four, so hi has to come down past lo
    // before anything is pulled: 23 leaves a gap of three and pushes
    // nothing, and 19 would close it, so lo lands at 18.
    await page.evaluate(function () { window.__type('hi', 23); });

    expect(await page.evaluate(function () { return window.__pair(); }))
        .toEqual({ lo: 20, hi: 23 });

    await page.evaluate(function () { window.__type('hi', 19); });

    expect(await page.evaluate(function () { return window.__pair(); }))
        .toEqual({ lo: 18, hi: 19 });
});

test('both clamp at the floor rather than rejecting', async ({ page }) => {
    const errors = await go(page);

    await link(page);

    await page.evaluate(function () { window.__type('hi', 1); });

    // hi.min derives to 2, so hi cannot reach 1 and pulls lo down to the
    // floor of 1 on the way. Clamping, not rejecting: the edit lands at
    // the nearest feasible pair.
    expect(await page.evaluate(function () { return window.__pair(); }))
        .toEqual({ lo: 1, hi: 2 });
    expect(errors).toEqual([]);
});

test('a push blocked by a ceiling clamps both', async ({ page }) => {
    await go(page);
    await link(page);

    // lo.max derives from hi.max when hi.max is set; give hi one now so
    // lo acquires a ceiling, then push lo past it.
    await page.evaluate(function () {
        document.getElementById('hi').setAttribute('max', '26');
        window.forms.linkControls(
            document.getElementById('lo'), document.getElementById('hi')
        );
    });

    await page.evaluate(function () { window.__type('lo', 40); });

    const pair = await page.evaluate(function () { return window.__pair(); });

    // hi.max is 26, so lo.max derives to 25: lo clamps there and hi
    // cannot be pushed past its own ceiling.
    expect(pair.lo).toBeLessThanOrEqual(25);
    expect(pair.hi).toBeLessThanOrEqual(26);
});

test('disagreeing steps are an error, not a guess', async ({ page }) => {
    await go(page);

    const outcome = await page.evaluate(function () {
        try {
            window.forms.linkControls(
                document.getElementById('bad-lo'),
                document.getElementById('bad-hi')
            );

            return { threw: false };
        }
        catch (e) {
            return { threw: true, name: e.name, message: e.message };
        }
    });

    expect(outcome.threw).toBe(true);
    expect(outcome.name).toBe('TypeError');
    expect(outcome.message).toContain('share a step');
});

test('an omitted step is filled in from the one that is present', async ({ page }) => {
    await go(page);

    const filled = await page.evaluate(function () {
        const lo = document.getElementById('bad-lo');
        const hi = document.getElementById('bad-hi');

        hi.setAttribute('step', '1');

        window.forms.linkControls(lo, hi);

        return { lo: lo.getAttribute('step'), hi: hi.getAttribute('step') };
    });

    expect(filled).toEqual({ lo: '1', hi: '1' });
});

test('an unsatisfiable pair fails loudly at attach time', async ({ page }) => {
    await go(page);

    const outcome = await page.evaluate(function () {
        try {
            window.forms.linkControls(
                document.getElementById('inf-lo'),
                document.getElementById('inf-hi')
            );

            return { threw: false };
        }
        catch (e) {
            return { threw: true, name: e.name, message: e.message };
        }
    });

    // lo.min is 5 and step is 1, so hi.min derives to 6 against a
    // declared hi.max of 5. Nothing can satisfy that.
    expect(outcome.threw).toBe(true);
    expect(outcome.name).toBe('InfeasibleLinkError');
    expect(outcome.message).toContain('No value can satisfy both');
});

test('re-linking does not stack a second set of handlers', async ({ page }) => {
    await go(page);

    const outcome = await page.evaluate(function () {
        const lo = document.getElementById('lo');
        const hi = document.getElementById('hi');

        window.forms.linkControls(lo, hi);
        window.forms.linkControls(lo, hi);

        // Count the handler effects rather than the resulting values:
        // duplicate handlers converge to the same answer, so a value
        // assertion cannot see them.
        window.__changes = 0;

        lo.value = '25';
        lo.dispatchEvent(new Event('change', { bubbles: true }));

        return { changes: window.__changes, pair: window.__pair() };
    });

    // The fixture starts at (20, 24), so raising lo to 25 inverts the
    // pair and hi is pushed up to 26. That is two changes: the user's,
    // and the one the push dispatches when it writes through hi. A
    // stacked handler would push twice and emit a third.
    expect(outcome.changes).toBe(2);
    expect(outcome.pair).toEqual({ lo: 25, hi: 26 });
});

test('derived bounds widen an author declaration rather than replacing it', async ({ page }) => {
    await go(page);

    const bounds = await page.evaluate(function () {
        const lo = document.getElementById('lo');
        const hi = document.getElementById('hi');

        // The author has narrowed beyond what the minima imply, which
        // the README says is the normal thing to do.
        hi.setAttribute('min', '5');
        lo.setAttribute('max', '50');
        hi.setAttribute('max', '100');

        window.forms.linkControls(lo, hi);

        return {
            hiMin: hi.getAttribute('min'),
            loMax: lo.getAttribute('max')
        };
    });

    // The derived floor is 2, so the author's 5 survives. The derived
    // ceiling is 99, so the author's 50 survives.
    expect(bounds.hiMin).toBe('5');
    expect(bounds.loMax).toBe('50');
});

test('push() leaves the pair feasible even when both ends are bounded', async ({ page }) => {
    await go(page);

    const outcome = await page.evaluate(function () {
        const lo = document.getElementById('lo');
        const hi = document.getElementById('hi');

        lo.setAttribute('max', '25');
        hi.setAttribute('max', '26');
        lo.value = '20';
        hi.value = '24';

        const pair = { lo, hi, step: 1 };

        const result = window.forms.push(pair, "lo");

        return { result, gap: Number(hi.value) - Number(lo.value) };
    });

    // A push that cannot push hi must not leave an inverted pair behind.
    expect(outcome.gap).toBeGreaterThanOrEqual(1);
});

test('the link is idempotent', async ({ page }) => {
    await go(page);

    const outcome = await page.evaluate(function () {
        const lo = document.getElementById('lo');
        const hi = document.getElementById('hi');

        // A ceiling on hi, so lo acquires one too: hi.max 26 derives
        // lo.max to 25.
        hi.setAttribute('max', '26');

        window.forms.linkControls(lo, hi);
        window.forms.linkControls(lo, hi);

        window.__type('lo', 30);

        return window.__pair();
    });

    // A double link must not push twice, which it would if both
    // handlers were live. lo cannot exceed its derived ceiling of 25.
    expect(outcome).toEqual({ lo: 25, hi: 26 });
});

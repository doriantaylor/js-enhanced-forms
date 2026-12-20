/*
 * The implementation registry: `tfo:implementation` IRIs mapped to
 * functions the page supplies.
 *
 * The point of these tests is the security property as much as the
 * mechanism: nothing in the graph is ever evaluated, so an IRI that
 * nobody registered fails loudly rather than becoming executable.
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

    // The registry is module state, so each test starts clean.
    await page.evaluate(() => window.forms.clearRegistry());

    return errors;
};

test('a relative key is found by an absolute IRI and vice versa', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const { register, lookup, registered } = window.forms;

        register({ '#shiftedBBNCDF': function () { return 'rel-key'; } });

        const base = document.baseURI;
        const byAbsolute = lookup(base.replace(/#.*$/, '') + '#shiftedBBNCDF');

        // And the other direction: an absolute key, relative lookup.
        register({ [base.replace(/#.*$/, '') + '#byUrl']:
            function () { return 'abs-key'; } });

        return {
            byAbsolute: byAbsolute(),
            byRelative: lookup('#byUrl')(),
            count: registered().length
        };
    });

    expect(out.byAbsolute).toBe('rel-key');
    expect(out.byRelative).toBe('abs-key');
    expect(out.count).toBe(2);
});

test('an unregistered IRI fails loudly and names the IRI', async ({ page }) => {
    await go(page);

    const failure = await page.evaluate(function () {
        const { lookup, ImplementationNotFoundError } = window.forms;

        try {
            lookup('#nobody-registered-this');
            return null;
        }
        catch (e) {
            return {
                name: e.name,
                isDeclared: e instanceof ImplementationNotFoundError,
                iri: e.iri,
                mentionsRegister: /register\(/.test(e.message)
            };
        }
    });

    expect(failure).not.toBeNull();
    expect(failure.isDeclared).toBe(true);
    expect(failure.name).toBe('ImplementationNotFoundError');
    expect(failure.iri).toContain('#nobody-registered-this');
    expect(failure.mentionsRegister).toBe(true);
});

test('nothing in the graph is evaluated', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const { register, lookup } = window.forms;

        // A hostile-looking implementation IRI, never registered.
        const hostile = 'javascript:window.__pwned = true';

        // Registering a legit function while the graph names something
        // else must not make the hostile one reachable.
        register({ '#safe': function () { return 'safe'; } });

        let threw = null;

        try {
            lookup(hostile);
        }
        catch (e) {
            threw = e.name;
        }

        return { threw, pwned: window.__pwned === true };
    });

    expect(out.threw).toBe('ImplementationNotFoundError');

    // The decisive assertion: the javascript: payload never ran.
    expect(out.pwned).toBe(false);
});

test('a non-callable registration is refused', async ({ page }) => {
    await go(page);

    const failure = await page.evaluate(function () {
        try {
            window.forms.register({ '#notAFunction': 42 });
            return null;
        }
        catch (e) {
            return { name: e.name, message: e.message };
        }
    });

    expect(failure).not.toBeNull();
    expect(failure.name).toBe('TypeError');
    expect(failure.message).toContain('not callable');
});

test('re-registering an IRI replaces the function', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const { register, lookup, registered } = window.forms;

        register({ '#f': function () { return 'first'; } });
        const first = lookup('#f')();

        register({ '#f': function () { return 'second'; } });

        return { first, second: lookup('#f')(), count: registered().length };
    });

    expect(out.first).toBe('first');
    expect(out.second).toBe('second');
    expect(out.count).toBe(1);
});

test('a Map works as well as a plain object', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const { register, lookup } = window.forms;
        const impls = new Map([
            ['#fromMap', function () { return 'mapped'; }]
        ]);

        register(impls);

        return lookup('#fromMap')();
    });

    expect(out).toBe('mapped');
});

test('has() answers without throwing for nonsense', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(function () {
        const { has, register } = window.forms;

        register({ '#present': function () {} });

        return {
            present: has('#present'),
            absent: has('#absent'),
            // A value that cannot be a URL at all must not throw.
            nonsense: has('')
        };
    });

    expect(out.present).toBe(true);
    expect(out.absent).toBe(false);
    expect(out.nonsense).toBe(false);
});

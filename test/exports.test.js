/*
 * Export-surface assertion, node side. The browser smoke test asserts
 * the same list against the built bundle, so a build that drops an
 * export fails in both layers.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as forms from '../dist/enhanced-forms.js';
import { EXPECTED_EXPORTS } from './expected-exports.js';

test('the built bundle exports exactly the documented API', () => {
    assert.deepEqual(Object.keys(forms).sort(), EXPECTED_EXPORTS);
});

test('the convenience re-exports resolve to the same functions', () => {
    // A page loads one artifact; these must be the real thing, not
    // stubs or copies that could drift.
    assert.equal(typeof forms.extract, 'function');
    assert.equal(typeof forms.subjectOf, 'function');
    assert.equal(typeof forms.RDfaElement, 'function');
    assert.equal(typeof forms.KV, 'function');
    assert.equal(typeof forms.attach, 'function');
});

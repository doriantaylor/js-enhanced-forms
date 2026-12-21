/*
 * The gesture receptacle.
 *
 * The point of this module is that a pointer-coordinate function does
 * not know what the form controls are called, so the assertions are
 * about resolution precision: an exact URI wins, and a loose suffix
 * match is only allowed when it is unambiguous.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { placeParameters } from '../src/parameters.js';

/**
 * Stand-in control objects. `placeParameters` only uses identity, so a
 * plain object is a faithful double and needs no DOM.
 *
 * @returns {object[]} Three targets.
 */
const targets = () => [
    { name: 'bn-alpha', uri: 'https://example.com/#bn-alpha', element: { id: 'a' } },
    { name: 'bn-beta', uri: 'https://example.com/#bn-beta', element: { id: 'b' } },
    { name: 'sbbn-lo', uri: 'https://example.com/#sbbn-lo', element: { id: 'l' } }
];

const idsOf = function (placed) {
    return [...placed].map(([element, value]) => element.id + '=' + value);
};

test('a vector is placed positionally', () => {
    const placed = placeParameters([3, 1], targets());

    assert.deepEqual(idsOf(placed), ['a=3', 'b=1']);
});

test('a vector longer than the targets is refused', () => {
    assert.throws(() => placeParameters([1, 2, 3, 4], targets()), TypeError);
});

test('an object keyed by predicate URI resolves exactly', () => {
    // The exact form, and the one the author named: keyed by predicate
    // URI, with the subject implicit.
    const placed = placeParameters({
        'https://example.com/#bn-beta': 5,
        'https://example.com/#bn-alpha': 2
    }, targets());

    assert.deepEqual(idsOf(placed).sort(), ['a=2', 'b=5']);
});

test('an object keyed by local name resolves', () => {
    const placed = placeParameters({ 'bn-alpha': 7 }, targets());

    assert.deepEqual(idsOf(placed), ['a=7']);
});

test('an object keyed by a unique name suffix resolves', () => {
    // `alpha` finding `bn-alpha` is the convenience that lets a gesture
    // over "shape parameters" be written without knowing the prefix.
    const placed = placeParameters({ alpha: 4, beta: 6 }, targets());

    assert.deepEqual(idsOf(placed).sort(), ['a=4', 'b=6']);
});

test('an ambiguous suffix is an error, not a coin toss', () => {
    const ambiguous = [
        { name: 'bn-alpha', uri: 'u1', element: { id: 'a' } },
        { name: 'sbbn-alpha', uri: 'u2', element: { id: 'b' } }
    ];

    assert.throws(() => placeParameters({ alpha: 1 }, ambiguous), /ambiguous/);
});

test('an unplaceable key names the controls it did have', () => {
    assert.throws(
        () => placeParameters({ gamma: 1 }, targets()),
        /bn-alpha/
    );
});

test('rubbish is refused rather than silently ignored', () => {
    assert.throws(() => placeParameters(null, targets()), TypeError);
    assert.throws(() => placeParameters('alpha', targets()), TypeError);
    assert.throws(() => placeParameters({}, 'not-an-array'), TypeError);
});

test('an empty result places nothing, without complaining', () => {
    assert.equal(placeParameters({}, targets()).size, 0);
    assert.equal(placeParameters([], targets()).size, 0);
});

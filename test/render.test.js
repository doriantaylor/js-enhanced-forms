/*
 * The rendering shim.
 *
 * Geometry is the point: the assertions are about point counts (the
 * n+1 vs width+1 distinction), the flip, and the guard that keeps a
 * flat distribution from being scaled to full height.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { sample, toPoints, scaleFor, formatPoints, renderPoints,
    normalisationFloor } from '../src/render.js';

const close = function (actual, expected, tolerance = 1e-9) {
    assert.ok(Math.abs(actual - expected) < tolerance,
        'expected ' + expected + ', got ' + actual);
};

test('a discrete support is sampled at every integer, inclusive', () => {
    const { arguments: args, values } = sample((k) => k, { kind: 'discrete',
        lo: 0, hi: 4 });

    assert.deepEqual(args, [0, 1, 2, 3, 4]);
    assert.deepEqual(values, [0, 1, 2, 3, 4]);
});

test('the discrete sample count is n + 1, because zero is in the support', () => {
    // The off-by-one that is easy to make: a beta-binomial counts
    // successes in n trials, so the support is 0..n and has n+1
    // members. Five bars for n = 4, not four.
    const { values } = sample(() => 0, { kind: 'discrete', lo: 0, hi: 4 });

    assert.equal(values.length, 5);
});

test('a continuous support takes one sample per column', () => {
    const { values } = sample((t) => t, { kind: 'continuous', width: 10 });

    assert.equal(values.length, 11);
});

test('a non-integer discrete bound fails loudly', () => {
    assert.throws(() => sample(() => 0, { kind: 'discrete', lo: 0, hi: 2.5 }),
        TypeError);
    assert.throws(() => sample(() => 0, { kind: 'discrete', lo: 5, hi: 1 }),
        TypeError);
});

test('a non-finite sample fails loudly rather than becoming NaN in the DOM', () => {
    assert.throws(() => sample((k) => (k === 2 ? NaN : 1),
        { kind: 'discrete', lo: 0, hi: 3 }), TypeError);
});

test('the peak fills the box, and Y is flipped', () => {
    const points = toPoints(sample((k) => [0, 1, 0.5][k],
        { kind: 'discrete', lo: 0, hi: 2 }), { width: 100, height: 20 });

    const ys = points.map(([, y]) => y);

    // The peak (probability 1) is at the top, which is y = 0.
    close(Math.min(...ys), 0);
    // Zero is at the baseline, which is the bottom edge.
    close(Math.max(...ys), 20);
});

test('discrete support emits a pair of points per value', () => {
    const points = toPoints(sample((k) => k + 1, { kind: 'discrete',
        lo: 0, hi: 3 }), { width: 100, height: 20 });

    assert.equal(points.length, 8, 'four values, two points each');

    // Each pair shares a height: that is the top of the bar.
    for (let i = 0; i < points.length; i += 2) {
        close(points[i][1], points[i + 1][1]);
        assert.ok(points[i + 1][0] > points[i][0], 'the pair spans a bar');
    }
});

test('continuous support emits one point per sample', () => {
    const points = toPoints(sample((t) => t, { kind: 'continuous',
        width: 10 }), { kind: 'continuous', width: 100, height: 20 });

    assert.equal(points.length, 11);
});

test('the scale is the peak when the peak is above the guard', () => {
    close(scaleFor([0.1, 0.5, 0.9]), 0.9);
});

test('the guard is twice uniform, so a flat distribution does not fill the box', () => {
    // Uniform over 11 bins has a peak of 1/11 = 0.0909. The guard is
    // 2/11 = 0.1818, so a uniform distribution renders at half height.
    // That is deliberate: scaling noise to full height would show
    // structure that is not there.
    close(normalisationFloor(11), 2 / 11);

    const uniform = new Array(11).fill(1 / 11);

    close(scaleFor(uniform), 2 / 11);
    close(1 / 11 / scaleFor(uniform), 0.5);
});

test('a modestly peaked distribution sits below the guard and is compressed', () => {
    // The measured case: 11 bins (n = 10), alpha = 4, beta = 3, peak
    // 0.157 against a guard of 2/11 = 0.182. It renders at about 86%,
    // not 100% -- the guard working, not failing.
    const bins = new Array(11).fill(0.05);

    bins[4] = 0.157;

    close(scaleFor(bins), 2 / 11);

    const fraction = 0.157 / scaleFor(bins);

    assert.ok(fraction > 0.85 && fraction < 0.87,
        'expected about 86%, got ' + fraction);
});

test('a zero function does not divide by zero', () => {
    const points = toPoints(sample(() => 0, { kind: 'discrete', lo: 0, hi: 2 }),
        { width: 100, height: 20 });

    assert.equal(points.length, 6);

    for (const point of points) {
        assert.ok(Number.isFinite(point[0]) && Number.isFinite(point[1]));
    }
});

test('the attribute value is points, rounded', () => {
    assert.equal(formatPoints([[0, 19.0934], [100, 16.0714]]),
        '0.00,19.09 100.00,16.07');
});

test('the whole shim produces a points attribute', () => {
    const attribute = renderPoints((k) => k / 2,
        { kind: 'discrete', lo: 0, hi: 2, width: 100, height: 10 });

    const pairs = attribute.split(' ');

    assert.equal(pairs.length, 6);
    assert.match(pairs[0], /^\d+\.\d{2},\d+\.\d{2}$/);
});

test('an empty support produces no points rather than throwing', () => {
    assert.deepEqual(toPoints({ values: [] }, {}), []);
});

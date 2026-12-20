/*
 * The gesture's mathematics.
 *
 * The interesting assertions here are the ones about *independence*:
 * the two documented defects in the 2019 gesture were both failures of
 * it, and one of them survived the design note's proposed fix. Pinning
 * the numbers is what stops it coming back.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { applyGesture, toMuNu, toAlphaBeta, roundParameters,
    parametersChanged, GESTURE_LIMITS, GESTURE_TUNING } from '../src/gesture.js';

const close = function (actual, expected, tolerance = 1e-9) {
    assert.ok(
        Math.abs(actual - expected) < tolerance,
        'expected ' + expected + ', got ' + actual
    );
};

test('the transform round-trips', () => {
    for (const [alpha, beta] of [[2, 2], [4, 3], [1, 10], [12.5, 0.75]]) {
        const { mu, nu } = toMuNu(alpha, beta);
        const back = toAlphaBeta(mu, nu);

        close(back.alpha, alpha);
        close(back.beta, beta);
    }
});

test('the transform factors into mean and concentration', () => {
    const { mu, nu } = toMuNu(4, 3);

    close(nu, 7);
    close(mu, 4 / 7);
});

test('a pure horizontal drag leaves the concentration exactly alone', () => {
    // This is the 2019 defect 1, and the assertion is deliberately
    // exact rather than approximate: the fix is structural (mu is
    // bound at the current nu, floors and all), so there is no
    // residue to tolerate.
    for (const dx of [0, 20, 60, 100, -100, 1e4]) {
        const { alpha, beta } = applyGesture({ alpha: 2, beta: 2, dx, dy: 0 });

        close(alpha + beta, 4);
    }
});

test('a pure vertical drag leaves the mean exactly alone', () => {
    for (const dy of [0, 10, 25, -25, 1e4]) {
        const { alpha, beta } = applyGesture({ alpha: 2, beta: 2, dx: 0, dy });

        close(alpha / (alpha + beta), 0.5);
    }
});

test('the deltas are affine, not proportional', () => {
    // mu = mu0 + dx/200 and nu = nu0 - dy/25, exactly. The author's
    // recollection was "proportional to the pointer coordinates"; the
    // difference between affine and proportional is an additive
    // constant, and it is what makes a drag start from wherever the
    // value already is rather than jumping.
    const start = toMuNu(4, 3);
    const { alpha, beta } = applyGesture({ alpha: 4, beta: 3, dx: 40, dy: 20 });

    close(alpha + beta, start.nu - 20 / 25);
    close(alpha / (alpha + beta), start.mu + 40 / 200);
});

test('dragging up tightens and dragging down loosens', () => {
    const up = applyGesture({ alpha: 4, beta: 3, dy: -25 });
    const down = applyGesture({ alpha: 4, beta: 3, dy: 25 });

    close(up.alpha + up.beta, 8);
    close(down.alpha + down.beta, 6);
});

test('the total offset makes the result path-independent within bounds', () => {
    const start = { alpha: 4, beta: 3 };
    const direct = applyGesture({ ...start, dx: 40, dy: 20 });

    const viaCorner = applyGesture({
        ...applyGesture({ ...start, dx: 40, dy: 0 }), dx: 0, dy: 20
    });

    close(viaCorner.alpha, direct.alpha);
    close(viaCorner.beta, direct.beta);
});

test('the shape floors hold under any movement', () => {
    const starts = [[1, 1], [1.5, 1.5], [10, 1.01], [1.01, 10], [2, 2]];
    const moves = [[-300, 0], [0, 400], [300, -400], [-300, 400]];

    for (const [alpha, beta] of starts) {
        for (const [dx, dy] of moves) {
            const next = applyGesture({ alpha, beta, dx, dy });

            assert.ok(next.alpha >= GESTURE_LIMITS.alphaFloor - 1e-12,
                'alpha below its floor: ' + JSON.stringify(next));
            assert.ok(next.beta >= GESTURE_LIMITS.betaFloor - 1e-12,
                'beta below its floor: ' + JSON.stringify(next));
        }
    }
});

test('the mean never reaches a degenerate endpoint', () => {
    const { alpha, beta } = applyGesture({ alpha: 2, beta: 2, dx: 1e6 });

    const mu = alpha / (alpha + beta);

    assert.ok(mu <= GESTURE_LIMITS.muCeiling + 1e-12, 'mu above ceiling');
});

test('a concentration below the floors is raised to the feasible minimum', () => {
    // nu cannot go below alphaFloor + betaFloor and still satisfy both
    // floors, so the Y axis is bounded from below by feasibility rather
    // than by an arbitrary constant.
    const { alpha, beta } = applyGesture({ alpha: 2, beta: 2, dy: 1e4 });

    close(alpha + beta, GESTURE_LIMITS.alphaFloor + GESTURE_LIMITS.betaFloor);
});

test('tuning is honoured and defaults to the 2019 constants', () => {
    assert.equal(GESTURE_TUNING.xScale, 200);
    assert.equal(GESTURE_TUNING.yScale, 25);

    const wide = applyGesture({ alpha: 2, beta: 2, dx: 40 }, { xScale: 400 });
    const defaulted = applyGesture({ alpha: 2, beta: 2, dx: 20 });

    close(wide.alpha, defaulted.alpha);
    close(wide.beta, defaulted.beta);
});

test('the gesture refuses nonsense rather than emitting NaN', () => {
    assert.throws(() => applyGesture(null), TypeError);
    assert.throws(() => applyGesture({ alpha: 'x', beta: 2 }), TypeError);
    assert.throws(() => applyGesture({ alpha: 0, beta: 2 }), TypeError);
    assert.throws(() => applyGesture({ alpha: 2, beta: -1 }), TypeError);
    assert.throws(() => applyGesture({ alpha: 2, beta: 2 }, { xScale: 0 }),
        TypeError);
    assert.throws(() => applyGesture({ alpha: 2, beta: 2, dx: NaN }),
        TypeError);
});

test('rounding is a display concern, applied after the maths', () => {
    const exact = applyGesture({ alpha: 2, beta: 2, dx: 7 });
    const rounded = roundParameters(exact);

    // Two places by default, as the note asks for shape parameters.
    assert.equal(rounded.alpha, Math.round(exact.alpha * 100) / 100);
    assert.equal(rounded.beta, Math.round(exact.beta * 100) / 100);

    // Integers need no places, and asking for none gives none.
    assert.deepEqual(roundParameters({ alpha: 4.4, beta: 3.6 },
        { alpha: 0, beta: 0 }), { alpha: 4, beta: 4 });
});

test('a change guard exists for the renderer', () => {
    const params = { alpha: 2, beta: 2 };

    assert.equal(parametersChanged(params, { alpha: 2, beta: 2 }), false);
    assert.equal(parametersChanged(params, { alpha: 2, beta: 2.001 }), true);
    assert.equal(parametersChanged(params, null), true);

    // Every key counts, not just the shape parameters. The renderer's
    // state includes the support width, and a guard that only compared
    // alpha/beta would report "unchanged" for a change of n -- leaving
    // the picture stale after exactly the edit that should redraw it.
    assert.equal(parametersChanged({ alpha: 2, beta: 2, n: 10 },
        { alpha: 2, beta: 2, n: 20 }), true);
    assert.equal(parametersChanged({ alpha: 2, beta: 2, n: 10 },
        { alpha: 2, beta: 2, n: 10 }), false);
    assert.equal(parametersChanged({ alpha: 2, beta: 2 },
        { alpha: 2, beta: 2, n: 10 }), true, 'a missing key is a change');
});

test('impossible limits are refused rather than silently violated', () => {
    // A scale of zero or less is a configuration error, not a reversal.
    assert.throws(() => applyGesture({ alpha: 2, beta: 2 }, { xScale: -200 }),
        TypeError);
    assert.throws(() => applyGesture({ alpha: 2, beta: 2 }, { yScale: -25 }),
        TypeError);

    // Floors that sum to zero leave nu unbounded below, so the inverse
    // would divide into nonsense.
    assert.throws(() => applyGesture({ alpha: 2, beta: 2, dy: 1e6 },
        {}, { alphaFloor: 0, betaFloor: 0 }), TypeError);

    // Floors the current nu cannot accommodate: the mean bounds cross.
    assert.throws(() => applyGesture({ alpha: 2, beta: 2 },
        {}, { alphaFloor: 10, betaFloor: 0.01 }), RangeError);
});

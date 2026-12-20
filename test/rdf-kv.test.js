/*
 * RDF-KV round-trip probe, pinned as a contract test.
 *
 * This is the probe that decided the emitted name shape, kept as a
 * test so the decision cannot quietly rot if rdf-kv's grammar
 * changes. It feeds `KV.process` a FormData whose keys are exactly
 * what `buildNameExpression` emits, and asserts the resulting Delta.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { KV } from '@methodandstructure/rdf-kv';
import { sym } from 'rdflib';

import { buildNameExpression } from '../dist/enhanced-forms.js';

const BASE = 'https://example.com/page';
const XSD = 'http://www.w3.org/2001/XMLSchema#';
const PREFIXES = { xsd: XSD, pg: BASE + '#' };
const SUBJECT = sym(BASE + '#dwell-time');

/**
 * Process one field through KV and return the additions as
 * comparable strings.
 *
 * @param {string} name - The name expression.
 * @param {string} value - The field's value.
 * @returns {string[]} Rendered additions.
 */
const roundTrip = function (name, value) {
    const data = new FormData();

    data.append(name, value);

    const delta = new KV({ subject: SUBJECT, prefixes: PREFIXES })
        .process(data);

    return (delta.additions || []).map(function (quad) {
        const object = quad.object;
        let rendered = '"' + object.value + '"';

        if (object.language) rendered += '@' + object.language;
        else if (object.datatype) rendered += '^^' + object.datatype.value;

        return quad.subject.value + ' ' + quad.predicate.value +
            ' ' + rendered;
    });
};

test('the emitted shape yields the documented integer statement', () => {
    const name = buildNameExpression({
        subject: BASE + '#dwell-time',
        predicate: BASE + '#sbbn-lo',
        datatype: XSD + 'integer'
    }, PREFIXES);

    assert.deepEqual(roundTrip(name, '10'), [
        BASE + '#dwell-time ' + BASE + '#sbbn-lo "10"^^' + XSD + 'integer'
    ]);
});

test('the decimal fields round-trip with their datatype intact', () => {
    for (const [term, value] of [['bn-alpha', '1.0'], ['bn-beta', '1.0']]) {
        const name = buildNameExpression({
            subject: BASE + '#dwell-time',
            predicate: BASE + '#' + term,
            datatype: XSD + 'decimal'
        }, PREFIXES);

        assert.deepEqual(roundTrip(name, value), [
            BASE + '#dwell-time ' + BASE + '#' + term +
            ' "' + value + '"^^' + XSD + 'decimal'
        ], term);
    }
});

test('a language-tagged field round-trips', () => {
    const name = buildNameExpression({
        subject: BASE + '#dwell-time',
        predicate: BASE + '#label',
        language: 'en'
    }, PREFIXES);

    assert.deepEqual(roundTrip(name, 'Dwell time'), [
        BASE + '#dwell-time ' + BASE + '#label "Dwell time"@en'
    ]);
});

test('absolute-URI emission round-trips without any prefixes', () => {
    const name = buildNameExpression({
        subject: BASE + '#dwell-time',
        predicate: BASE + '#sbbn-hi',
        datatype: XSD + 'integer'
    });

    assert.deepEqual(roundTrip(name, '20'), [
        BASE + '#dwell-time ' + BASE + '#sbbn-hi "20"^^' + XSD + 'integer'
    ]);
});

test("the README's fragment form still produces nothing", () => {
    // Guards the assumption the builder exists to work around: if
    // rdf-kv ever starts accepting this, this test fails and the
    // simpler shape becomes available.
    assert.deepEqual(roundTrip('= #dwell-time #sbbn-lo ^xsd:integer', '10'), []);

    // And silently, which is why emitting it would be a trap.
    assert.notEqual(
        roundTrip('= #dwell-time #sbbn-lo ^xsd:integer', '10').length, 1
    );
});

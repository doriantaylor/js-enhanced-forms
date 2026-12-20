/*
 * Unit tests for the pure name-expression builder.
 *
 * The emitted shapes are fixed by the RDF-KV round-trip probe: rdf-kv
 * requires every term to contain a colon, so terms are CURIEs where a
 * prefix is known and absolute URIs otherwise. The README's
 * `= #dwell-time #sbbn-lo` form is asserted here to be *unreachable*
 * from the builder, since emitting it would produce nothing in
 * rdf-kv while appearing to succeed.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    buildNameExpression,
    renderTerm,
    resolveTerm,
    formatValue,
    formPrefixes
} from '../dist/enhanced-forms.js';

const BASE = 'https://example.com/page';
const PREFIXES = {
    xsd: 'http://www.w3.org/2001/XMLSchema#',
    pg: BASE + '#'
};

test('the replace operator, subject, predicate and datatype', () => {
    const name = buildNameExpression({
        operator: '=',
        subject: BASE + '#dwell-time',
        predicate: BASE + '#sbbn-lo',
        datatype: 'http://www.w3.org/2001/XMLSchema#integer'
    }, PREFIXES);

    assert.equal(name, '= pg:dwell-time pg:sbbn-lo ^xsd:integer');
});

test('a plain literal carries no designator', () => {
    const name = buildNameExpression({
        subject: BASE + '#dwell-time',
        predicate: BASE + '#label',
        datatype: null,
        language: null
    }, PREFIXES);

    assert.equal(name, '= pg:dwell-time pg:label');
});

test('a language variant uses the @ designator', () => {
    const name = buildNameExpression({
        subject: BASE + '#dwell-time',
        predicate: BASE + '#label',
        language: 'en'
    }, PREFIXES);

    assert.equal(name, '= pg:dwell-time pg:label @en');
});

test('terms fall back to absolute URIs when no prefix matches', () => {
    const name = buildNameExpression({
        subject: 'https://other.example/thing',
        predicate: 'https://other.example/vocab#term',
        datatype: 'http://www.w3.org/2001/XMLSchema#decimal'
    });

    assert.equal(
        name,
        '= https://other.example/thing https://other.example/vocab#term ' +
        '^http://www.w3.org/2001/XMLSchema#decimal'
    );
});

test('the README fragment form is never emitted', () => {
    const name = buildNameExpression({
        subject: BASE + '#dwell-time',
        predicate: BASE + '#sbbn-lo',
        datatype: 'http://www.w3.org/2001/XMLSchema#integer'
    }, PREFIXES);

    // rdf-kv's grammar needs a colon in every term; a bare fragment
    // silently produces no statement at all.
    assert.notEqual(name, '= #dwell-time #sbbn-lo ^xsd:integer');
    assert.doesNotMatch(name, /(^|\s)#/);
});

test('every emitted term is grammar-legal', () => {
    const names = [
        buildNameExpression({
            subject: BASE + '#a', predicate: BASE + '#b',
            datatype: 'http://www.w3.org/2001/XMLSchema#integer'
        }, PREFIXES),
        buildNameExpression({
            subject: 'https://other.example/x',
            predicate: 'https://other.example/y',
            datatype: null
        }),
        buildNameExpression({ predicate: BASE + '#only' }, PREFIXES)
    ];

    for (const name of names) {
        assert.match(name, /^= /, name);

        // Each token after the operator is either a CURIE or an
        // absolute IRI, and a datatype token is marked with '^'.
        for (const token of name.substring(2).split(/\s+/)) {
            if (token.startsWith('^')) {
                assert.match(token.substring(1), /^[^:\s]+:[^\s]+$/, token);
            }
            else if (token.startsWith('@')) {
                assert.match(token, /^@[A-Za-z]+(-[A-Za-z0-9]+)*$/, token);
            }
            else {
                assert.match(token, /^[^:\s]+:[^\s]+$/, token);
            }
        }
    }
});

test('a spec without a predicate is rejected loudly', () => {
    assert.throws(() => buildNameExpression({ subject: BASE }), TypeError);
    assert.throws(() => buildNameExpression(null), TypeError);
});

test('renderTerm renders a CURIE for a known namespace', () => {
    assert.equal(renderTerm(BASE + '#term', PREFIXES), 'pg:term');
    assert.equal(renderTerm('http://www.w3.org/2001/XMLSchema#decimal',
        PREFIXES), 'xsd:decimal');

    // Unknown namespace stays absolute; a trailing slash is not a
    // local name.
    assert.equal(renderTerm('https://other.example/x'), 'https://other.example/x');
    assert.equal(renderTerm('https://other.example/', PREFIXES),
        'https://other.example/');
});

test('resolveTerm expands a CURIE and passes absolute URIs through', () => {
    assert.equal(resolveTerm('xsd:decimal', PREFIXES),
        'http://www.w3.org/2001/XMLSchema#decimal');
    assert.equal(resolveTerm('http://example.com/x', PREFIXES),
        'http://example.com/x');

    // An opaque scheme is a resource, not a CURIE.
    assert.equal(resolveTerm('urn:uuid:1234', PREFIXES), 'urn:uuid:1234');

    // A fragment resolves against the base.
    assert.equal(resolveTerm('#term', PREFIXES, BASE), BASE + '#term');
});

test('an undeclared prefix is an error, not a silent passthrough', () => {
    // Left as a passthrough, `foo:bar` would reach rdf-kv as a
    // scheme-URI and land in the store as a non-dereferenceable URI.
    assert.throws(() => resolveTerm('nope:thing', PREFIXES),
        /Unable to resolve/);
    assert.throws(() => resolveTerm('#term', PREFIXES), /Unable to resolve/);
});

test('the default prefix resolves when it is declared', () => {
    assert.equal(resolveTerm(':term', { '': BASE + '#', ...PREFIXES }),
        BASE + '#term');
});

test('formatValue stringifies a literal', () => {
    assert.equal(formatValue({ value: '10' }), '10');
    assert.equal(formatValue({ value: 10 }), '10');
    assert.equal(formatValue(null), '');
});

test('formPrefixes derives a document prefix that wins nothing by force', () => {
    const prefixes = formPrefixes({ baseURI: BASE + '#frag' });

    assert.equal(prefixes.pg, BASE + '#');
    assert.equal(prefixes.xsd, 'http://www.w3.org/2001/XMLSchema#');

    // Caller-supplied prefixes override the derived defaults.
    const overridden = formPrefixes({ baseURI: BASE },
        { xsd: 'http://elsewhere/xsd#' });

    assert.equal(overridden.xsd, 'http://elsewhere/xsd#');
});

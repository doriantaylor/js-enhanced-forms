/*
 * RDF-KV probes for the list element's delta shapes, pinned.
 *
 * These were run before `src/list.js` existed, so the element emits
 * only expressions this file proves. Each pin asserts the exact delta
 * *and* its effect on a store seeded with representative statements —
 * a shape pin alone cannot catch a wrong mechanism, because a delta
 * that matches nothing still looks fine.
 *
 * The findings, in brief:
 *
 *   Membership is two-term: `<collection> <membership> :` carries the
 *   collection in the key and the row IRI as the value. That is an INS
 *   and nothing else; only `=` implies a wildcard delete.
 *
 *   Remove is the same expression with `-`.
 *
 *   A per-field delete needs the datatype/language designator on the
 *   key. Without it rdf-kv defaults to a plain literal, which cannot
 *   match a stored `"3"^^xsd:integer`, and `Delta.apply` drops a
 *   non-matching ground deletion silently.
 *
 *   The reverse `-!` form is a trap: it makes the *value* the subject
 *   and defaults the object to the KV constructor subject, so it
 *   deletes a statement that does not exist and reports success.
 *
 *   Blank node row subjects work in every form the element needs, so
 *   a graph-supplied bnode row is editable, not read-only.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { KV } from '@methodandstructure/rdf-kv';
import { graph, sym, Literal, blankNode } from 'rdflib';

const BASE = 'https://example.com/page';
const PG = BASE + '#';
const XSD = 'http://www.w3.org/2001/XMLSchema#';

const PREFIXES = { xsd: XSD, pg: PG };

const COLLECTION = PG + 'collection';
const MEMBER = PG + 'member';
const ROW = PG + 'row1';
const OTHER = PG + 'row2';

/**
 * Render a term the way the pins read it.
 *
 * @param {object} term - An rdflib term.
 * @returns {string} A comparable rendering.
 */
const render = function (term) {
    if (term.termType === 'Literal') {
        let out = '"' + term.value + '"';

        if (term.language) out += '@' + term.language;
        else if (term.datatype) out += '^^' + term.datatype.value;

        return out;
    }

    if (term.termType === 'Variable') return '?wildcard';

    return (term.termType === 'BlankNode' ? '_:' : '') + term.value;
};

/**
 * Render a quad the way the pins read it.
 *
 * @param {object} quad - The quad.
 * @returns {string} `subject predicate object`.
 */
const renderQuad = function (quad) {
    return render(quad.subject) + ' ' + quad.predicate.value + ' ' +
        render(quad.object);
};

/**
 * Run a set of key/value pairs through rdf-kv.
 *
 * @param {Array<[string, string]>} pairs - The form entries.
 * @param {string} [subject] - The KV subject; the collection here.
 * @returns {object} The delta.
 */
const process = function (pairs, subject = COLLECTION) {
    const data = new FormData();

    for (const [key, value] of pairs) data.append(key, value);

    return new KV({ subject: sym(subject), prefixes: PREFIXES }).process(data);
};

/**
 * A typed literal built the way the house style requires: rdflib's
 * `store.literal(value, null, datatype)` ignores the datatype and
 * yields `xsd:string`, so the constructor is the honest route.
 *
 * @param {string} value - The lexical form.
 * @param {string} datatype - The datatype URI.
 * @returns {Literal} The literal.
 */
const typed = function (value, datatype) {
    return new Literal(value, '', sym(datatype));
};

/**
 * A store with two rows: `row1` fully populated, `row2` present and
 * untouched by anything the element emits about `row1`.
 *
 * @returns {object} The seeded store.
 */
const seed = function () {
    const store = graph();

    store.add(sym(ROW), sym(PG + 'sku'), new Literal('ABC', ''));
    store.add(sym(ROW), sym(PG + 'dwell'), typed('3', XSD + 'integer'));
    store.add(sym(COLLECTION), sym(MEMBER), sym(ROW));
    store.add(sym(COLLECTION), sym(MEMBER), sym(OTHER));
    store.add(sym(OTHER), sym(PG + 'sku'), new Literal('XYZ', ''));

    return store;
};

/**
 * Every statement in a store, rendered and sorted.
 *
 * @param {object} store - A store.
 * @returns {string[]} Its statements.
 */
const dump = function (store) {
    return store.statements.map(renderQuad).sort();
};

test('a two-term membership add is one INS and deletes nothing', () => {
    const delta = process([['pg:collection pg:member :', ROW]]);

    assert.deepEqual(delta.additions.map(renderQuad), [
        COLLECTION + ' ' + MEMBER + ' ' + ROW
    ]);

    // Only `=` implies a wildcard delete. A bare membership add must
    // leave the collection's existing members alone.
    assert.deepEqual(delta.deletions, []);
});

test('a membership add lands beside the existing members', () => {
    const store = seed();
    const added = PG + 'row3';

    process([['pg:collection pg:member :', added]]).apply(store);

    assert.deepEqual(
        dump(store).filter((line) => line.indexOf(MEMBER) > 0),
        [
            COLLECTION + ' ' + MEMBER + ' ' + ROW,
            COLLECTION + ' ' + MEMBER + ' ' + OTHER,
            COLLECTION + ' ' + MEMBER + ' ' + added
        ].sort(),
        'the new member joins the two that were there'
    );

    // Nothing else moved.
    assert.equal(store.statements.length, 6);
});

test('a two-term membership remove deletes exactly that statement', () => {
    const store = seed();

    process([['- pg:collection pg:member :', ROW]]).apply(store);

    assert.deepEqual(
        dump(store).filter((line) => line.indexOf(MEMBER) > 0),
        [COLLECTION + ' ' + MEMBER + ' ' + OTHER],
        'the other member survives'
    );

    // The row's own statements are untouched: removing membership is
    // not removing the row.
    assert.equal(store.statements.length, 4);
});

test('a membership remove with an empty value is a wildcard', () => {
    // Not a shape the element emits — it always knows which row it is
    // removing — but pinned so the difference is on the record: an
    // empty value turns the same expression into "delete every member".
    const delta = process([['- pg:collection pg:member :', '']]);

    assert.equal(delta.deletions.length, 1);
    assert.equal(render(delta.deletions[0].object), '?wildcard');
});

test('a typed field delete carries the datatype on the key', () => {
    const delta = process([['- pg:row1 pg:dwell ^xsd:integer', '3']]);

    assert.deepEqual(delta.deletions.map(renderQuad), [
        ROW + ' ' + PG + 'dwell "3"^^' + XSD + 'integer'
    ]);

    assert.deepEqual(delta.additions, []);
});

test('a typed field delete without the designator deletes nothing', () => {
    // The trap the plan names: no designator means a plain literal,
    // which cannot match a stored xsd:integer, and Delta.apply drops
    // a non-matching ground deletion without complaint.
    const store = seed();

    process([['- pg:row1 pg:dwell', '3']]).apply(store);

    assert.equal(
        store.statements.some((st) => st.predicate.value === PG + 'dwell'),
        true,
        'the typed statement survived'
    );
    assert.equal(store.statements.length, 5);
});

test('the designator makes the same delete land', () => {
    const store = seed();

    process([['- pg:row1 pg:dwell ^xsd:integer', '3']]).apply(store);

    assert.equal(
        store.statements.some((st) => st.predicate.value === PG + 'dwell'),
        false,
        'the typed statement is gone'
    );
    assert.equal(store.statements.length, 4);
});

test('a plain literal field needs no designator, and deletes', () => {
    const store = seed();

    process([['- pg:row1 pg:sku', 'ABC']]).apply(store);

    assert.equal(
        store.statements.some((st) => st.predicate.value === PG + 'sku' &&
            st.subject.value === ROW),
        false
    );
});

test('an explicit xsd:string designator deletes a plain literal too', () => {
    // `buildNameExpression` omits the designator for xsd:string, but
    // rdf-kv treats the two identically. Pinned because the element
    // must not depend on that being true by accident.
    const store = seed();

    process([['- pg:row1 pg:sku ^xsd:string', 'ABC']]).apply(store);

    assert.equal(
        store.statements.some((st) => st.predicate.value === PG + 'sku' &&
            st.subject.value === ROW),
        false
    );
});

test('a language-tagged field delete carries the language on the key', () => {
    const store = graph();

    store.add(sym(ROW), sym(PG + 'label'), new Literal('Name', 'en'));

    const delta = process([['- pg:row1 pg:label @en', 'Name']]);

    assert.deepEqual(delta.deletions.map(renderQuad), [
        ROW + ' ' + PG + 'label "Name"@en'
    ]);

    delta.apply(store);

    assert.equal(store.statements.length, 0);
});

test('an empty value with a designator is still a wildcard', () => {
    // The second half of the designator story: the designator selects
    // *what kind of object* the value is, and an empty value is not a
    // value but an instruction. So the wildcard wins and the datatype
    // is not consulted. This is why the element emits a specific value
    // rather than an empty one for a multi-valued predicate.
    const delta = process([['- pg:row1 pg:dwell ^xsd:integer', '']]);

    assert.equal(delta.deletions.length, 1);
    assert.equal(render(delta.deletions[0].object), '?wildcard');
});

test('the reverse form deletes a statement that does not exist', () => {
    // The trap the first review caught, kept as the record of the
    // mechanism. `-! pg:sku :` makes the *value* the subject and
    // defaults the object to the KV constructor subject, so it emits
    // a deletion of `row1 sku <collection>` — which matches none of
    // the row's actual field statements, and silently deletes nothing.
    const store = seed();

    const delta = process([['-! pg:sku :', ROW]]);

    assert.deepEqual(delta.deletions.map(renderQuad), [
        ROW + ' ' + PG + 'sku ' + COLLECTION
    ]);

    delta.apply(store);

    assert.equal(store.statements.length, 5, 'nothing was deleted');
});

test('a full row removal deletes the row and its membership only', () => {
    const store = seed();

    process([
        ['- pg:collection pg:member :', ROW],
        ['- pg:row1 pg:sku', 'ABC'],
        ['- pg:row1 pg:dwell ^xsd:integer', '3']
    ]).apply(store);

    assert.deepEqual(dump(store), [
        COLLECTION + ' ' + MEMBER + ' ' + OTHER,
        OTHER + ' ' + PG + 'sku "XYZ"^^' + XSD + 'string'
    ].sort());
});

test('an edit replaces exactly one row statement', () => {
    // The `=` operator: a wildcard delete of the predicate on that
    // row, plus the new value. No other row and no membership touched.
    const store = seed();

    process([['= pg:row1 pg:dwell ^xsd:integer', '9']]).apply(store);

    assert.deepEqual(dump(store).filter(
        (line) => line.indexOf(PG + 'dwell') > 0
    ), [
        ROW + ' ' + PG + 'dwell "9"^^' + XSD + 'integer'
    ]);
    assert.equal(store.statements.length, 5);
});

test('a blank node row is editable in every form the element needs', () => {
    // The verdict: bnode row subjects parse and apply correctly, so a
    // graph-supplied bnode row is a first-class row, not read-only.
    const store = graph();
    const row = blankNode('r0');

    store.add(row, sym(PG + 'sku'), new Literal('ABC', ''));
    store.add(row, sym(PG + 'dwell'), typed('3', XSD + 'integer'));
    store.add(sym(COLLECTION), sym(MEMBER), row);

    const edit = process([['= _:r0 pg:sku', 'XYZ']]);

    assert.deepEqual(edit.additions.map(renderQuad), [
        '_:r0 ' + PG + 'sku "XYZ"^^' + XSD + 'string'
    ]);

    edit.apply(store);

    assert.deepEqual(dump(store).filter(
        (line) => line.indexOf(PG + 'sku') > 0
    ), ['_:r0 ' + PG + 'sku "XYZ"^^' + XSD + 'string']);

    process([
        ['- _:r0 pg:dwell ^xsd:integer', '3'],
        ['- pg:collection pg:member :', '_:r0']
    ]).apply(store);

    assert.deepEqual(dump(store), [
        '_:r0 ' + PG + 'sku "XYZ"^^' + XSD + 'string'
    ]);
});

test('a blank node is a legal membership value too', () => {
    const store = graph();

    process([['pg:collection pg:member :', '_:r0']]).apply(store);

    assert.deepEqual(dump(store), [COLLECTION + ' ' + MEMBER + ' _:r0']);

    // The store holds it as a blank node, not as a named node with a
    // colon in its IRI.
    assert.equal(store.statements[0].object.termType, 'BlankNode');
    assert.equal(store.statements[0].object.value, 'r0');

    // And the same expression removes it again.
    process([['- pg:collection pg:member :', '_:r0']]).apply(store);

    assert.equal(store.statements.length, 0);
});

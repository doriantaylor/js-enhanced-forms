/*
 * The vocabularies this package reads.
 *
 * Every IRI the code depends on is named here, once, and nowhere else.
 * The point is not abstraction for its own sake: it is that a term which
 * is provisional or not yet minted is visible as a hole rather than
 * compiled invisibly into a string somewhere.
 *
 * Two vocabularies do the work:
 *
 *   iivv: — the Interactive Information Visualization Vocabulary, which
 *           relates a *view* to its subject and to the functions that
 *           draw it and read input for it.
 *   tfo:  — the Transformation Functions Ontology, which describes the
 *           functions themselves, their parameters, and their
 *           implementations.
 *
 * The split is clean and worth keeping in mind: iivv says *what a view
 * relates*, tfo says *what the things it relates are*.
 */

/**
 * The RDF namespace, used for list structure.
 */
export const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';

/**
 * The Interactive Information Visualization Vocabulary.
 *
 * Prefix `iivv`, namespace `…/visualization#`. The `View` hierarchy is
 * the part this package uses: a `View` relates a subject resource to a
 * display function and an input function.
 */
export const IIVV = 'https://vocab.methodandstructure.com/visualization#';

/**
 * The transformation functions ontology.
 */
export const TFO = 'https://vocab.methodandstructure.com/transformation#';

/**
 * The view relations, in one object so no caller re-spells them.
 *
 * There are three, and there is no fourth:
 *
 *   subject — what the view is *of*. For a `FunctionView` this is a
 *             `tfo:Function` or `tfo:Partial`; for a `DataView` a
 *             `qb:DataSet` or `qb:ObservationGroup`.
 *   display — the function that draws it. May be a `tfo:Function` or a
 *             `tfo:Partial`, the latter carrying its own bound arguments.
 *   input   — the function that turns user input into parameters. The
 *             vocabulary calls it the "input transformation function";
 *             in this package that is the gesture.
 *
 * Note what is absent, and why. No property for the parameters a view
 * owns: they are the subject Partial's own `tfo:parameter`. No property
 * for the function sent downstream: that *is* the subject. No property
 * for presentation narrowing: a SHACL restriction already says it. Each
 * of those would be a second route to a fact that already has one.
 */
export const REL = Object.freeze({
    view: IIVV + 'View',
    functionView: IIVV + 'FunctionView',
    dataView: IIVV + 'DataView',
    subject: IIVV + 'subject',
    display: IIVV + 'display',
    input: IIVV + 'input'
});

/**
 * The TFO terms the code reads by name.
 */
export const TFO_REL = Object.freeze({
    partial: TFO + 'Partial',
    function: TFO + 'function',
    parameter: TFO + 'parameter',
    parameterList: TFO + 'parameter-list',
    implementation: TFO + 'implementation'
});

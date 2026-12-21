/*
 * The vocabulary this package reads.
 *
 * Every term the code depends on is named here, once, and nowhere else.
 * The point is not abstraction for its own sake: it is that a term which
 * is provisional today can be redirected by editing one line, and a term
 * which does not exist yet is visible as a hole rather than compiled
 * invisibly into a string somewhere.
 *
 * Anything already sanctioned belongs to an existing vocabulary and is
 * used by its own name:
 *
 *   tfo:Function, tfo:Partial, tfo:parameter, tfo:parameter-list,
 *   tfo:function, tfo:implementation, tfo:Range (with tfo:low/high)
 *
 * Only the widget relations are this package's own, and they are
 * provisional: the namespace is not minted and the terms are not
 * published. `tfo-expansions.org` in the portal records what is needed
 * and why.
 */

/**
 * The RDF namespace, used for list structure.
 */
export const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';

/**
 * The transformation functions ontology.
 */
export const TFO = 'https://vocab.methodandstructure.com/transformation#';

/**
 * The provisional widget namespace.
 *
 * Used until the stochastic vocabulary grows these terms; the author is
 * amending the ontologies out of band, so this constant is the single
 * place a namespace change has to land.
 */
export const WIDGET = 'https://vocab.methodandstructure.com/stochastic#';

/**
 * The widget relations, in one object so no caller re-spells them.
 *
 * `model` names the `tfo:Partial` the form emits — the same resource the
 * dynamical model consumes, which is why it is not a separate function
 * reference. `displays` names the *bound* display `tfo:Partial`, not a
 * bare function, because it carries its own arguments.
 *
 * Note there is no term for `edits` (the widget's parameter set comes
 * from the Partial's own `tfo:parameter`), no term for `narrows` (the
 * widget's constraints are `sh:NodeShape` restrictions), and no term for
 * tuning (the tuning scales are ordinary `tfo:Parameter`s on the gesture
 * function). Three relations, not six.
 */
export const REL = Object.freeze({
    type: WIDGET + 'Widget',
    model: WIDGET + 'model',
    displays: WIDGET + 'displays',
    gesture: WIDGET + 'gesture'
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

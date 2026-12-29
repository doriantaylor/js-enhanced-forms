/*
 * js-enhanced-forms — RDF-enhanced Web forms.
 *
 * The forms layer over js-rdfa-utils: form controls annotated with
 * RDFa become RDF-KV name expressions with values seeded from a
 * graph, and custom elements get a form-graph-aware base class.
 */

export { attach, formPrefixes } from './attach.js';

export { expandFields, buildNameExpression, fieldSpec, datatypeOf,
    resolveTerm, renderTerm, formatValue, setFieldValue, seedValue,
    inCollection,
    FIELD_SELECTOR, REPLACE_OPERATOR } from './fields.js';

export { FormElement, NoFormGraphError } from './element.js';

export { SparklineElement, SPARKLINE_PARAMETERS } from './sparkline.js';

export { ListElement, LIST_TAG, ListSetupError, DELETE_OPERATOR,
    membershipName, deletionField, resolveMembership, identityOf,
    newRowId, controlItem, prototypeTemplate } from './list.js';

export { RDF, RDFS, IIVV, TFO, REL, TFO_REL } from './vocab.js';

export { InflectElement, INFLECT_SELECTOR, isSingular } from './inflect.js';

export { placeParameters } from './parameters.js';

export { processForm } from './process.js';

export { applyGesture, toMuNu, toAlphaBeta, roundParameters,
    parametersChanged, GESTURE_LIMITS, GESTURE_TUNING } from './gesture.js';

export { sample, toPoints, scaleFor, formatPoints, renderPoints,
    normalisationFloor } from './render.js';

export { attachDrag, quantise, writeValue, isDraggable,
    DEFAULT_PIXELS_PER_STEP, DRAGGABLE_SELECTOR, DRAG_THRESHOLD }
    from './drag.js';

export { linkControls, push, reconcileStep, deriveBounds,
    InfeasibleLinkError } from './linked.js';

export { register, lookup, has, registered, clearRegistry, resolveIRI,
    ImplementationNotFoundError } from './registry.js';

// Convenience re-exports: a page loading this one artifact should not
// have to reach for rdfa-utils or rdf-kv separately.
export { extract, subjectOf, RDfaElement } from '@methodandstructure/rdfa-utils';

export { KV } from '@methodandstructure/rdf-kv';

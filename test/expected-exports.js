/*
 * The expected public export key list, sorted. Shared by the node
 * export test and the browser smoke test, so the two layers cannot
 * drift apart.
 */

export const EXPECTED_EXPORTS = [
    'FIELD_SELECTOR',
    'FormElement',
    'ImplementationNotFoundError',
    'KV',
    'NoFormGraphError',
    'RDfaElement',
    'REPLACE_OPERATOR',
    'attach',
    'buildNameExpression',
    'clearRegistry',
    'datatypeOf',
    'expandFields',
    'extract',
    'fieldSpec',
    'formPrefixes',
    'formatValue',
    'has',
    'inCollection',
    'lookup',
    'processForm',
    'register',
    'registered',
    'renderTerm',
    'resolveIRI',
    'resolveTerm',
    'seedValue',
    'setFieldValue',
    'subjectOf',
];

export default EXPECTED_EXPORTS;

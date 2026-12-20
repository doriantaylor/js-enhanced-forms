/*
 * The expected public export key list, sorted. Shared by the node
 * export test and the browser smoke test, so the two layers cannot
 * drift apart.
 */

export const EXPECTED_EXPORTS = [
    'FIELD_SELECTOR',
    'FormElement',
    'KV',
    'NoFormGraphError',
    'RDfaElement',
    'REPLACE_OPERATOR',
    'attach',
    'buildNameExpression',
    'datatypeOf',
    'expandFields',
    'extract',
    'fieldSpec',
    'formPrefixes',
    'formatValue',
    'inCollection',
    'processForm',
    'renderTerm',
    'resolveTerm',
    'seedValue',
    'setFieldValue',
    'subjectOf'
];

export default EXPECTED_EXPORTS;

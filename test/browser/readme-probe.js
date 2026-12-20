/*
 * In-page probe over the README's example form exactly as written.
 * Records what extraction yields, so the errata reported to the
 * author describes observed behaviour rather than a guess.
 */

import { extract } from '../../dist/enhanced-forms.js';

const results = { statements: [] };

try {
    const graph = extract(document);

    results.statements = graph.statements.map(function (st) {
        const o = st.object;
        let object = '"' + o.value + '"';

        if (o.language) object += '@' + o.language;
        else if (o.datatype) object += '^^' + o.datatype.uri;

        return st.subject.value + ' ' + st.predicate.value + ' ' + object;
    }).sort();
}
catch (e) {
    results.error = String(e && e.stack || e);
}

window.__readme = results;
window.__ready = true;

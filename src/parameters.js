/*
 * The gesture receptacle: wherever a gesture's parameters come back to.
 *
 * A pointer-coordinate function does not know, and should not have to
 * know, what the form controls are called. So it returns parameters in
 * one of two shapes and something else does the placing:
 *
 *   - a *vector* of values, positioned by the order of the thing it
 *     writes to;
 *   - an *object* keyed by predicate URI, with the subject implicit.
 *
 * The URI-keyed form is the better one, and it is what removes the guess
 * the element used to make about which control was `alpha` and which was
 * `beta`. A vector still has to be matched positionally, so it is the
 * less precise shape — but it is what a gesture written against a
 * specific widget will naturally produce, and refusing it would be
 * pedantry.
 *
 * Nothing here is specific to the beta-binomial, or to sparklines. A
 * gesture over any parameter set returns the same two shapes.
 */

/**
 * What an element can tell us about a control it might write to.
 *
 * @typedef {object} ControlTarget
 * @property {string} name - The local name, e.g. `bn-alpha`.
 * @property {string} uri - The resolved predicate URI.
 * @property {Element} element - The control itself.
 */

/**
 * Normalise a gesture's result into name → value.
 *
 * The rules, in order of precision:
 *
 * 1. An object keyed by predicate URI matches a control whose resolved
 *    predicate is that URI. This is the exact form.
 * 2. An object keyed by local name (`bn-alpha`) matches a control of
 *    that name. Convenient, and unambiguous as long as the names are.
 * 3. An object keyed by a name *suffix* (`alpha`) matches a control
 *    named `bn-alpha`, but only if exactly one does. Two candidates is
 *    an error, not a coin toss.
 * 4. A vector matches positionally, in the order the targets were given.
 *
 * @param {object|number[]} result - What the gesture returned.
 * @param {ControlTarget[]} targets - The controls it may write to, in
 *   their positional order.
 * @returns {Map<Element, number>} Control → value to write.
 * @throws {TypeError} When the result cannot be placed, or a key is
 *   ambiguous.
 */
export const placeParameters = function (result, targets = []) {
    if (result === null || result === undefined) {
        throw new TypeError('A gesture must return parameters');
    }

    if (!Array.isArray(targets)) {
        throw new TypeError('placeParameters() needs an array of targets');
    }

    const placed = new Map();

    if (Array.isArray(result)) {
        if (result.length > targets.length) {
            throw new TypeError(
                'A gesture returned ' + result.length + ' values but there ' +
                'are only ' + targets.length + ' controls to write to'
            );
        }

        result.forEach((value, index) => {
            if (targets[index]) placed.set(targets[index].element, Number(value));
        });

        return placed;
    }

    if (typeof result !== 'object') {
        throw new TypeError(
            'A gesture must return an array or an object, got ' +
            typeof result
        );
    }

    for (const [key, value] of Object.entries(result)) {
        const target = matchTarget(key, targets);

        if (!target) {
            throw new TypeError(
                'No control corresponds to the parameter ' +
                JSON.stringify(key) + '; the controls are ' +
                JSON.stringify(targets.map((t) => t.name))
            );
        }

        placed.set(target.element, Number(value));
    }

    return placed;
};

/**
 * Find the control a parameter key refers to.
 *
 * @param {string} key - A predicate URI, a local name, or a name suffix.
 * @param {ControlTarget[]} targets - The candidate controls.
 * @returns {?ControlTarget} The match, or null.
 * @throws {TypeError} When a suffix matches more than one control.
 */
const matchTarget = function (key, targets) {
    // 1. An exact predicate URI.
    const byURI = targets.filter((target) => target.uri === key);

    if (byURI.length === 1) return byURI[0];

    // 2. An exact local name.
    const byName = targets.filter((target) => target.name === key);

    if (byName.length === 1) return byName[0];

    // 3. A unique suffix: `alpha` finding `bn-alpha`. Only accepted when
    //    exactly one control answers to it, because two is a genuine
    //    ambiguity about which parameter the gesture meant.
    const bySuffix = targets.filter((target) =>
        target.name === key || target.name.endsWith('-' + key));

    if (bySuffix.length === 1) return bySuffix[0];

    if (bySuffix.length > 1) {
        throw new TypeError(
            'The parameter ' + JSON.stringify(key) + ' is ambiguous; it ' +
            'matches ' + JSON.stringify(bySuffix.map((t) => t.name)) +
            '. Key the gesture by predicate URI or by full local name.'
        );
    }

    return null;
};

/*
 * ml-inflect: agree a word with a neighbouring number.
 *
 * "zero ponies", "one pony", "two ponies". The element wraps a single
 * input the way a <label> does, and contains the word as fragments:
 *
 *   <ml-inflect>
 *     I would like
 *     <input type="number" name="pony-count" value="1">
 *     pon<ml-s>y</ml-s><ml-p>ies</ml-p>
 *   </ml-inflect>
 *
 * `ml-s` is the singular form and `ml-p` the plural. Which one shows is
 * carried by the `open` attribute on the fragment — the same idiom the
 * `<details>`/`<dialog>` family uses, so it needs no invented machinery
 * and styles with a plain attribute selector.
 *
 * The two fragments may either *alternate* (one open, one closed, the
 * default) or be purely *additive* (both open, with the singular
 * contributing an invariant stem and the plural an ending). Which it is
 * follows from whether the plural fragment replaces the singular or
 * extends it, and that is the author's choice in the markup rather than
 * something the element infers.
 */

/**
 * The fragment elements.
 */
export const INFLECT_SELECTOR = 'ml-s, ml-p';

/**
 * The base class the element extends.
 *
 * In a browser this is an `HTMLElement` subclass; in Node there is no
 * such global, and `customElements` is what actually gets called. The
 * element degrades to an inert class outside the browser, exactly as
 * rdfa-utils' base class does, so the module imports (and its unit tests
 * for `isSingular` run) everywhere.
 */
const ElementBase = typeof HTMLElement === 'undefined'
    ? class {} : HTMLElement;

/**
 * Nothing is hidden by CSS.
 *
 * A closed fragment is given the stock `hidden` attribute, which removes
 * it from display without any stylesheet at all. That matters for two
 * reasons:
 *
 *  - A closed fragment must take no space, or the sentence reads
 *    "ponyyies" with both forms visible. `hidden` does that for free.
 *  - This element wraps author content, so it must not shadow it. A
 *    shadow root cannot style slotted light-DOM fragments at all —
 *    `::slotted()` reaches only direct children and nothing inside them
 *    — so a CSS-based rule would silently do nothing for the general
 *    case. `hidden` works wherever the fragments are.
 *
 * The author styles the fragments; the element only says which is real.
 */

/**
 * Is a count singular?
 *
 * The English rule, and the one most languages with a two-form system
 * share: exactly one is singular, everything else — including zero and
 * including negatives, whose `-1` is read "minus one year" — is plural.
 * `1.0` is singular because it *is* one, not because it was written
 * without a decimal point.
 *
 * @param {number|string} value - The value to test.
 * @returns {boolean} True when the value is singular.
 */
export const isSingular = function (value) {
    const count = Number(value);

    if (!Number.isFinite(count)) return false;

    return Math.abs(count) === 1;
};

/**
 * The element.
 *
 * Deliberately *not* a `FormElement`: inflection is a property of
 * the string, not of the model, and an inflected word needs no graph.
 * Subclassing the forms base class would mean either inheriting a
 * `setup()` that throws without a graph, or overriding it to do
 * nothing — and the second is a strong hint that the inheritance was
 * wrong to begin with.
 */
export class InflectElement extends ElementBase {
    #listening = false;

    #setUp = false;

    /**
     * Has `setup()` completed?
     *
     * A member rather than a `set-up` attribute: the getter is already
     * the interface a driver reads, and mirroring it into markup would
     * be a second name for one fact — exactly the redundancy the symbol
     * discipline exists to prevent.
     *
     * @returns {boolean} True once setup has run.
     */
    get isSetUp () {
        return this.#setUp;
    }

    /** No graph to reset; here for API parity. */
    reset () {
        this.#setUp = false;
    }

    /**
     * The control whose value governs the inflection.
     *
     * Exactly one, like a `<label>`: the sketch wraps a single input, and
     * a word cannot agree with two numbers at once.
     *
     * @returns {?Element} The control, or null.
     */
    get control () {
        return this.querySelector('input, select, textarea');
    }

    /**
     * The singular fragments.
     *
     * @returns {Element[]} The `ml-s` descendants.
     */
    get singular () {
        return [...this.querySelectorAll('ml-s')];
    }

    /**
     * The plural fragments.
     *
     * @returns {Element[]} The `ml-p` descendants.
     */
    get plural () {
        return [...this.querySelectorAll('ml-p')];
    }

    /**
     * Apply the current value to the fragments.
     *
     * Called on connection, and again whenever the control changes.
     *
     * @returns {boolean} True when the value was singular.
     */
    inflect () {
        const control = this.control;
        const singular = isSingular(
            control ? control.value : this.getAttribute('value')
        );

        // `open` is the semantic state, `hidden` the display consequence.
        // Setting both means the element works with no stylesheet and
        // still exposes a clean hook for one.
        for (const fragment of this.singular) {
            fragment.toggleAttribute('open', singular);
            fragment.toggleAttribute('hidden', !singular);
        }

        for (const fragment of this.plural) {
            fragment.toggleAttribute('open', !singular);
            fragment.toggleAttribute('hidden', singular);
        }

        return singular;
    }

    /**
     * Wire the change listener and apply the initial form.
     *
     * The listener goes on the element and the event is caught as it
     * bubbles from the enclosed control — which is the mechanism the
     * notes asked for, and which also catches a change made by code that
     * dispatches `change` on the control rather than dispatching
     * something on the element.
     */
    connectedCallback () {
        if (!this.#listening) {
            this.#listening = true;
            this.addEventListener('change', this.#boundChange);
            this.addEventListener('input', this.#boundChange);
        }

        // Standby, as the base class wants: there is nothing here that
        // needs the graph, so what can be done now is done now.
        this.inflect();
    }

    /**
     * Re-inflect whenever the enclosed control changes.
     *
     * `input` as well as `change`, because a number input's spinner and a
     * pointer drag both emit `input` long before `change` — and a word
     * that only corrected itself on blur would be visibly wrong while the
     * user is still typing.
     */
    #boundChange = () => this.inflect();

    /**
     * Do the work, and record that it happened.
     *
     * `attach()` calls this on every element it finds; an inflection
     * simply has nothing graph-dependent to do, so it re-inflects and
     * marks itself set up.
     */
    setup () {
        this.inflect();
        this.#setUp = true;
    }
}

export default InflectElement;

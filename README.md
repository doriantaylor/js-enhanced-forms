# RDF-Enhanced Web Forms

The goal of this project is an ES module to support rich Web form
interfaces that can emit structured data using the
[RDF-KV](https://github.com/doriantaylor/js-rdf-kv) protocol.

# Example

<!-- bad -->

Consider somewhere in the document we have a definition of [a function
and its
parameters](https://vocab.methodandstructure.com/transformation#), as
well as a constraint and partial application:

<!-- desired -->

Consider somewhere in the document we have a definition of [a function
and its parameters](https://vocab.methodandstructure.com/transformation#),
as well as a constraint and partial application:


```turtle
# The primitive: a hazard function into the unit interval, curried first by
# its declared parameters and then by run-time state (dwell count, the
# queued-state flag, and a uniform variate). Nothing here assumes the
# hazard is monotonic -- see the note on hazards below.
<#beta-binomial-hazard> a tfo:Function ;
  tfo:parameter <#bn-alpha>, <#bn-beta>, <#sbbn-lo>, <#sbbn-hi> ;
  tfo:parameter-list ( <#bn-alpha> <#bn-beta> <#sbbn-lo> <#sbbn-hi> ) ;
  tfo:implementation <#BBNHazard> .

# Emitted downstream: the CDF over lo..hi, which is what the dynamical
# model consumes. A prefix product of the hazard, so it cannot disagree
# with the PMF -- both are views of the one function above, not separately
# written functions that happen to be related.
<#beta-binomial-shifted-cdf> a tfo:Function ;
  tfo:parameter <#bn-alpha>, <#bn-beta>, <#sbbn-lo>, <#sbbn-hi> ;
  tfo:parameter-list ( <#bn-alpha> <#bn-beta> <#sbbn-lo> <#sbbn-hi> ) ;
  tfo:implementation <#shiftedBBNCDF> .

# Displayed in the widget: the PMF over 0..n where n = hi - lo. Also a
# prefix product of the hazard, over the unshifted support. It takes lo
# not at all and hi only as a width, so the same shape describes any
# dwell-time window of that width.
<#beta-binomial-pmf> a tfo:Function ;
  tfo:parameter <#bn-alpha>, <#bn-beta>, <#sbbn-hi>, <#sbbn-lo> ;
  tfo:parameter-list ( <#bn-alpha> <#bn-beta> <#sbbn-hi> <#sbbn-lo> ) ;
  tfo:implementation <#BBNPMF> .

# Pointer deltas -> a parameter setting. Its result is either a tuple
# matching the display function's tfo:parameter-list, or an object keyed
# by parameter URI; it only ever runs in the one context. Its tuning
# parameters are ordinary tfo:Parameters here, not constants in the code.
<#sparkline-parameters> a tfo:Function ;
  tfo:parameter <#bn-alpha>, <#bn-beta>, <#gx-scale>, <#gy-scale> ;
  tfo:parameter-list ( <#bn-alpha> <#bn-beta> ) ;
  tfo:implementation <#pointerToParameters> .

# The model Partial: the ONE parameter set. What the form emits and what
# the dynamical model consumes are the same resource, which is why the
# widget does not need a separate list of the parameters it owns.
<#dwell-time> a tfo:Partial ;
  tfo:function <#beta-binomial-hazard> ;
  tfo:parameter <#sbbn-lo>, <#sbbn-hi>, <#bn-alpha>, <#bn-beta> ;
  tfo:parameter-list ( <#sbbn-lo> <#sbbn-hi> <#bn-alpha> <#bn-beta> ) .

# The display Partial: the SAME parameters, in the same order, with the
# window bound here because the sparkline draws it. Display and substance
# cannot disagree about the parameter set, only about which values they
# have bound.
<#display> a tfo:Partial ;
  tfo:function <#beta-binomial-pmf> ;
  tfo:parameter <#sbbn-lo>, <#sbbn-hi>, <#bn-alpha>, <#bn-beta> ;
  tfo:parameter-list ( <#sbbn-lo> <#sbbn-hi> <#bn-alpha> <#bn-beta> ) ;
  <#sbbn-lo> 20 ;
  <#sbbn-hi> 24 .

# The view: three relations, not six. `subject` names the Partial the
# form emits (which is also what the model consumes); `display` names the
# bound display Partial; `gesture` names the coordinate transform. The
# iivv: vocabulary is the Interactive Information Visualization
# Vocabulary -- see the note below.
<#dwell-time-sparkline> a iivv:FunctionView ;
  iivv:subject <#dwell-time> ;
  iivv:display <#display> ;
  iivv:gesture <#sparkline-parameters> .

# The widget keeps both shape parameters at or above 1. This is the
# bathtub narrowing above, bound to the parameters it applies to; the
# canonical ranges on those parameters are untouched, so the same
# parameters remain valid for any other consumer. Note this is the
# whole of the narrowing: there is no `narrows` property, because a
# SHACL restriction already says it.
<#bathtub-avoidance> a sh:NodeShape ;
  sh:targetNode <#dwell-time> ;
  sh:property [
    sh:path <#bn-alpha> ;
    sh:datatype <#gte-1> ;
    sh:message "alpha is held at or above 1 to avoid a bathtub shape."@en
  ], [
    sh:path <#bn-beta> ;
    sh:datatype <#gte-1> ;
    sh:message "beta is held at or above 1 to avoid a bathtub shape."@en
  ] .

# The canonical beta-binomial takes any positive shape parameters.
<#positive> a rdfs:Datatype ;
  owl:equivalentClass [
    a owl:DatatypeRestriction ;
    owl:onDatatype xsd:decimal ;
    owl:withRestrictions ([ xsd:minExclusive "0.0"^^xsd:decimal ])
  ] .

<#bn-alpha> a tfo:Parameter ;
  rdfs:range <#positive> .

<#bn-beta> a tfo:Parameter ;
  rdfs:range <#positive> .

# Presentation narrowing: below 1 the distribution is a bathtub, mass
# piled at both ends with little between, which reads badly as a
# sparkline. That is a property of the widget, not of the function, so
# it is carried by the widget and not by the parameter range.
#
# N.B. "bathtub" means two different things in this document and only
# this one is narrowed against. Here it is a SHAPE of the beta-binomial
# when alpha or beta is below 1 — a symmetric U, presentational, and the
# widget is entitled to suppress it. The other is a bathtub HAZARD in the
# semi-Markov sense (transitions likely early, unlikely in the middle,
# likely at the horizon), which is a modelling choice belonging to the
# transition function and must not be narrowed against anywhere. See the
# hazard discussion below.

<#gte-1> a rdfs:Datatype ;
  owl:equivalentClass [
    a owl:DatatypeRestriction ;
    owl:onDatatype xsd:decimal ;
    owl:withRestrictions ([ xsd:minInclusive "1.0"^^xsd:decimal ])
  ] .

<#sbbn-lo> a tfo:Parameter ;
  rdfs:range xsd:nonNegativeInteger .

<#sbbn-hi> a tfo:Parameter ;
  rdfs:range xsd:positiveInteger .

<#sbbn-shape> a sh:NodeShape ;
  sh:targetNode <#dwell-time> ;
  sh:property [
    sh:path <#bn-alpha> ;
    sh:minCount 1 ;
    sh:maxCount 1 ;
    sh:message "Must have exactly one alpha parameter."@en
  ], [
    sh:path <#bn-beta> ;
    sh:minCount 1 ;
    sh:maxCount 1 ;
    sh:message "Must have exactly one beta parameter."@en
  ], [
    sh:path <#sbbn-lo> ;
    sh:lessThan <#sbbn-hi> ;
    sh:minCount 1 ;
    sh:maxCount 1 ;
    sh:message "The low offset must be lower than the high offset."@en
  ], [
    sh:path <#sbbn-hi> ;
    sh:minCount 1 ;
    sh:maxCount 1 ;
    sh:message "Must have exactly one high offset."@en
  ] .

<#dwell-time> a tfo:Partial ;
  tfo:function <#beta-binomial-shifted-cdf> .
```

> To reduce clutter, this example is given as Turtle, but is intended
> to be embedded in the document as RDFa, or at least dereferenceable
> from it. URIs have likewise been truncated against an imaginary base
> address.
>
> **Resolution of `tfo:implementation`.** The URI is an identifier, not
> something to fetch or evaluate: the page supplies the code and keys
> it by IRI (`register({ '#shiftedBBNCDF': shiftedBBNCDF })`), so
> nothing that arrives through a form can become executable. A
> `javascript:` URI that gets `eval`'d would be stored XSS waiting to
> happen, since form data round-trips through RDF-KV.
>
> **The `ui:` namespace is provisional.** It exists because one class
> has to relate three things that are genuinely different functions:
> the one displayed in the widget (the PMF), the one sent downstream to
> the dynamical model (the CDF), and the one that turns pointer input
> into parameters. TFO describes computation, so it has no room for
> "which of these does the UI show?" The relations will be defined
> properly once a second element shows which parts are shared; for now
> they are a class and five properties.
>
> `ui:narrows` deserves a word, because it is the one that is not about
> functions at all. It records that a widget restricts a parameter
> *further* than the canonical range — here, holding `alpha` and `beta`
> at or above 1 so the distribution does not take a bathtub shape. The
> parameter itself stays positive-valued, which is what the
> beta-binomial is actually defined on, so another consumer of the same
> parameter is unaffected. Keeping the narrowing on the widget is what
> makes that possible.
>
> **This bathtub is not the hazard bathtub.** The word appears twice in
> this document for two unrelated things, and only this one is ever
> narrowed against. Above, it is the symmetric U *shape* a beta-binomial
> takes when `alpha` or `beta` falls below 1 — cosmetic, and fair game
> for the widget to suppress. The other is a bathtub *hazard* in the
> semi-Markov sense: transitions likely early, unlikely through the
> middle, likely again near the horizon. That one is a modelling
> decision, it belongs to the transition function, and it must not be
> constrained by anything on the UI side. A shape that enforced
> monotonicity on a hazard would reject it — see the note on
> monotonicity below.
>
> **No `tfo:accepts`/`tfo:returns`.** Those describe content types
> crossing a `QUERY` request, which is not what an in-process function
> does. Argument types live on the parameters' `rdfs:range`, above.

Elsewhere in the document we have a form with custom elements,
decorated with RDFa:

```html
<form>
  <p>The state will remain on between <span about="#dwell-time"><input type="number" property="#sbbn-lo" datatype="xsd:integer" content="10"/> and <input type="number" property="#sbbn-hi" datatype="xsd:integer" content="20"/> weeks</span>
  <ml-sparkline about="#dwell-time">
    <input type="number" property="#bn-alpha" content="1.0" datatype="xsd:decimal"/>
    <input type="number" property="#bn-beta" content="1.0" datatype="xsd:decimal"/>
  </ml-sparkline>.</p>
</form>
```

> The prefix `ml-` is arbitrary (originally for [Mad
> Libs](https://en.wikipedia.org/wiki/Mad_Libs), referring to the
> style of form) and should be configurable.

There is enough information in the RDFa that the form field identities
can be automatically expanded to [RDF-KV](https://doriantaylor.com/rdf-kv):

```html
<form>
  <p>The state will remain on between <span about="#dwell-time"><input type="number" property="#sbbn-lo" datatype="xsd:integer" content="10" name="= pg:dwell-time pg:sbbn-lo ^xsd:integer" value="10"/> and <input type="number" property="#sbbn-hi" datatype="xsd:integer" content="20" name="= pg:dwell-time pg:sbbn-hi ^xsd:integer" value="20"/> weeks</span>
  <ml-sparkline about="#dwell-time">
    <input type="number" property="#bn-alpha" content="1.0" datatype="xsd:decimal" name="= pg:dwell-time pg:bn-alpha ^xsd:decimal" value="1.0"/>
    <input type="number" property="#bn-beta" content="1.0" datatype="xsd:decimal" name="= pg:dwell-time pg:bn-beta ^xsd:decimal" value="1.0"/>
  </ml-sparkline>.</p>
</form>
```

> The `name=` expressions use the document prefix `pg` (`pg:` is the
> page itself). Bare fragment terms such as `= #dwell-time #sbbn-lo`
> read more naturally but do not parse: RDF-KV's grammar requires a
> colon in every term, so a fragment term is silently dropped and the
> delta comes back empty. CURIEs and absolute URIs both parse.

The result from applying an [RDF-KV
processor](https://github.com/doriantaylor/js-rdf-kv) to the form is a
graph delta that will yield the following statements:

```turtle
<#dwell-time>
  <#sbbn-lo> 10 ;
  <#sbbn-hi> 20 ;
  <#bn-alpha> 1.0 ;
  <#bn-beta> 1.0 .
```

This structure can then be used downstream to construct a partial
function application.

# The paradigm case: a dwell time with a beta-binomial hazard

The dwell-time example is the design's test case, because its
parameters are *not* all alike and the widget boundary falls between
them:

| Parameter | Lives | Kind |
|---|---|---|
| `alpha`, `beta` | *inside* `<ml-sparkline>` | continuous, shape parameters, overlaid on the plot |
| `lo`, `hi` | *outside*, as ordinary inputs in the sentence | integers, structural parameters |

That split is not arbitrary. `alpha` and `beta` are what a pointer
gesture manipulates, so they belong to the widget. `lo` and `hi` read
as prose ("between 10 and 20 weeks") and must stay ordinary controls in
the paragraph flow, individually addressable and operable without the
sparkline — clickable, and reachable by a screen reader. The pointer
gesture is an *addition* to those controls, never a replacement for
them.

`lo` and `hi` are also structural rather than shape parameters: for an
ordinary beta binomial `n = hi - lo`, so `hi > lo` with both integers,
and the shift is the addition of `lo` afterwards. Hence the
`sh:lessThan` in the shape above and the linked-constraint requirement
under [Dependencies & Conflicts](#dependencies--conflicts).

## The hazard is the primitive

The functions above are named after distributions, but what the graph
actually asserts is **one hazard function** with the others derived from
it. This matters because it is the difference between two functions that
are *supposed* to agree and one function viewed twice.

A dwell process is naturally expressed by its hazard — the probability of
transiting at step `k`, given survival to `k` — which is what the
semi-Markov machinery consumes everywhere else. From it:

```
hazard    h(k)      → [0, 1]        the primitive
PMF       f(k) = h(k) · ∏_{i<k}(1 − h(i))
CDF       S(k) =     ∏_{i≤k}(1 − h(i))
```

Both derived quantities are prefix products of the same `h`, so the
displayed PMF and the emitted CDF cannot drift apart. Writing them as two
independent functions would leave exactly that possibility open.

**The hazard's signature is curried twice:**

```
(...params) → (d, q, U) → [0, 1]
```

first by its own declared parameters — the ones the form supplies — and
then by run-time state. `d` is the dwell count; `U` is a uniform variate
against which the hazard is compared to decide whether the transition
fires; `q` is a boolean flag that most transitions ignore, existing for
the case where an entity was queued because capacity was full and is now
permitted to transit. Because capacity availability is not a function of
dwell time it cannot be derived from `d`, so it is passed in.

`q` is **state, not configuration**. It never appears in the form and must
not be curried in at configuration time.

**Hazards are not monotonic, and that is not an oversight.** There is no
reason to assume a hazard climbs or falls, and several legitimate dwell
shapes do neither — a bathtub hazard, likely early and again near the
horizon, is an ordinary thing for a dwell time to be. So no monotonicity
constraint belongs in the vocabulary, the SHACL shape, or the UI.

The one real constraint is **termination**: over a finite support the last
hazard must be 1, or mass leaks past the horizon. That is a statement
about one element, not about the sequence.

Note this is a different sense of "bathtub" from the presentation
narrowing above, where it means the symmetric U a beta-binomial takes when
`alpha` or `beta` falls below 1. That one is cosmetic and the widget may
suppress it; this one is a modelling choice and must not be constrained
from the UI side.

## Two displayed quantities, over two different supports

The hazard is one function, but it is viewed twice, and the views are over
different domains — easy to write down as one thing and get both halves
wrong:

**What is displayed** is the PMF over `0 … n`, where `n = hi - lo`. The
SVG shows a PMF rather than a CDF because a PMF is more intuitive: its
shape shows where the mass actually is, where a CDF curve says the same
thing less legibly. Being over the unshifted support, `lo` does not
appear in it at all — only the width `n` matters. So changing `lo` and
changing `hi` by the same amount leaves the picture identical, which is
exactly right: the dwell time shifts, the shape does not.

**What is emitted**, downstream to the dynamical model, is the CDF — a
`tfo:Partial` application over the support `lo … hi`. The model wants a
CDF, and it wants it on the absolute dwell times, so this is where the
shift by `lo` lives.

| | Displayed | Emitted |
|---|---|---|
| Kind | PMF | CDF |
| Support | `0 … n` | `lo … hi` |
| Shift | none | `+ lo` |
| Why | legibility | what the model consumes |
| Derived from | `h` by prefix product | `h` by prefix product |

The last row is the point: they are not independent functions. They are
two views of the one hazard, over two supports.

### The shift moves labels, not geometry

Worth stating because the table above makes the two views look further
apart than they are. Rendered at a fixed width, the PMF over `0 … n` and
the same distribution over `lo … hi` produce **identical x positions and
identical y values** — the same number of points, the same segment widths.
Only the axis annotation differs.

So the shift is a labelling concern for the display, and a genuine
difference only for the emitted CDF.

## Steppedness follows from the support, and it is now unambiguous

The displayed PMF's support is `0 … n`, which is integer-valued, so it
renders as a step function: each bar is a pair of points at the same
height. Continuous relatives sample one point per pixel column and let
the polygon interpolate. The rendering mode therefore follows from the
support, and a new distribution needs no per-widget configuration.

This is the corrected form of "an integer range means stepped". The
earlier shorthand was wrong in a way worth recording: a PMF's *range*
is the probabilities, which are decimals. It is stepped because its
*argument* is discrete. Stating it as "the support is integer" makes
the rule both correct and directly checkable.

With the hazard as the primitive this stops being a rule at all. A hazard
indexed by integer steps *produces* an integer-supported prefix product,
so steppedness is a consequence of how the function is indexed rather
than a property anything has to declare. Nothing needs to say "this one
steps".

The cost difference is real as well: `n + 1` bars versus one sample per
pixel column, so the discrete case is substantially cheaper. Note `n + 1`,
not `n`: a beta-binomial counts successes in `n` trials, so zero is in the
support and there are `n + 1` outcomes. For the dwell case (`n = 4`) that
is five bars, not four.

The 2019 simulator computed a family-specific scale (`2` for beta,
`2 / (n + 1)` for beta-binomial) rather than using a fixed one, so the
height drawn to is a function of the parameters. That instinct is
right, though its beta-binomial value is a floor rather than a
normaliser — see the shim discussion below, which checks it
numerically. Either way the widget needs a scale from the displayed
function, not just its samples.

## The display function and its shim to the polygon

The intent is that the display function emits polygon points *naïvely*:
`render()` reads the current parameter values and emits the whole point
list again, with no incremental update and no diffing. Any change to a
semantic parameter — `alpha`, `beta`, `n` — redraws from scratch.

That is affordable, and the arithmetic says so rather than the intuition:

| Case | Points per redraw | With the template's 100-unit width |
|---|---|---|
| Discrete (PMF over `0 … n`) | `2(n + 1)` | 22 for `n = 10` |
| Continuous | `width + 1` | 101 |

`n` is a dwell-time window of weeks, so it is small — tens, not
thousands. A 22-point `points=` attribute rewrite on every `change`
event is nothing. Even the continuous case at 101 points is a string
concatenation of a few kilobytes. Naïve redraw is the right default
here, and any cleverness would be optimising a non-problem.

**So is there another function? Yes — but not between the PMF and the
polygon.** The missing function sits between the *parameters* and the
*samples*, and it is a presentation concern:

```
        tfo:Function (PMF)          ← domain: integers, range: probabilities
                │
        sample over the support      ← support, normalisation, sample count
                │
        [[x, y], …]                  ← display coordinates
                │
        points= attribute            ← the polygon
```

The PMF should *not* be asked to emit polygon points. It is a
`tfo:Function` with a declared range in probabilities; making it return
screen coordinates would mean a function whose range depends on the
widget's viewBox, which is nonsense as RDF and useless to any other
consumer. The PMF stays what it is, and the shim does the presentation
work:

- **Choose the sampling**: every integer in the support, versus one
  sample per column.
- **Normalise**: so the tallest bar fills the height. Note that the
  2019 code's `2 / (n + 1)` is *not* a normaliser — it is a floor
  (`var dmax = 2 / (p.n + 1)`, then `if (max < dmax) max = dmax`).
  What it means as a floor is worth stating exactly: a uniform
  distribution over `n + 1` bins peaks at `1 / (n + 1)`, so a
  threshold of twice that means a distribution needs a peak of at
  least twice uniform before it fills the box, and a uniform one
  renders at half height. That is a useful guard — scaling noise to
  full height would show structure that is not there.
  The scale is an actual normaliser, peak-to-height, with the floor
  retained only in that guard role. Checked numerically: with
  `n = 10` (so 11 bins) and `alpha = 4`, `beta = 3`, the peak PMF is
  0.157 against a floor of 0.182, so the bars render at about 0.86 of
  the box. That is the guard biting, not a failure — a modestly peaked
  distribution sits below the guard and is compressed by design. An
  earlier draft of this paragraph called the result "roughly 4% of the
  height", which was an arithmetic error: the 2019 code's bug was that
  it never applied the peak, not that the guard compressed things to
  nothing.
- **Map to coordinates**: domain to X, probability to Y, flipped because
  SVG's Y grows downward.
- **Emit the step pairs**: two points per value at the same height for
  discrete, one point per column for continuous.

This is a fourth function, but it is *not* a fourth semantic one. It has
no `tfo:Function` identity and needs no parameters of its own: it is
derived entirely from the displayed function plus the widget's geometry.
Calling it a view or a projection rather than a function may be more
honest — it is the thing that turns a function into a picture.

**What this does not change**: the gesture still writes to the inputs,
and `render()` still re-reads them, so the inputs remain the single
source of truth and the pointer is just one of several ways to change
them.

## The gesture function, parametrized

The 2019 simulator's gesture handling is worth mining rather than
reinventing, because it solved the hard part: it operated in a
*transformed* parameter space rather than on `alpha` and `beta`
directly.

```
nu = alpha + beta          // concentration
mu = alpha / nu            // mean
mu += dx / 200             // drag right moves the mass
nu -= dy / 25              // drag up tightens it
mu  = clamp(mu, alphaFloor/nu, 1 - betaFloor/nu)
alpha = mu * nu, beta = (1 - mu) * nu
```

Note the order of the last two steps, which is not the 2019 order. The
2019 code clamped `mu` into `[0.01, 0.99]`, inverted, and then clamped
`alpha` and `beta` up to 1 *afterwards* — and that is a defect, not just
a redundant guard. Clamping `beta` up to 1 while leaving `nu` alone hands
the mass the clamp removed to `alpha`, so the concentration rises without
the pointer having moved vertically. Measured, from `alpha = beta = 2`
with `dy = 0`: `dx = 20` leaves `nu` at 4.00 as it should, but `dx = 60`
gives 3.2 + 1.0 and `nu = 4.20`. Ten percent of concentration from a
purely horizontal drag.

Returning parameters instead of mutating the widget removes the *other*
2019 amplifier of this — the read-back of 2-decimal-rounded values on
every event — but it does not remove the clamp leak, because the leak
happens inside one invocation. The fix is to bind `mu` instead: the
shape floors become bounds on `mu` at the current `nu`, computed *before*
the inverse, so `nu` is exactly what the Y axis asked for and both
parameters come out at or above 1 by construction. `nu` also has a floor
of `alphaFloor + betaFloor`, below which the two bounds cannot both be
satisfied.

The tuning constants `/200` and `/25` are the 2019 values, used as
defaults and overridden from the widget.

Three things follow, and they shape the function's contract:

- **The gesture is a function of the parameter vector, not a constant.**
  It reads current values, transforms, applies the delta, and inverts
  the transform back. Location on X and scale on Y is the natural
  mapping for a two-parameter family, and it is what makes the gesture
  feel like the plot itself is moving.
- **The offsets are affine, not proportional.** `mu = mu0 + dx/xScale`
  and `nu = nu0 - dy/yScale` exactly. The author's recollection that the
  parametrization is "proportional to the pointer coordinates" is right
  up to an additive constant, and that constant is the whole difference:
  proportional would mean the drag jumped to wherever the pointer was,
  whereas affine means it starts from wherever the value already is.
- **The clamps are presentation constraints, not domain constraints.**
  This is a correction worth stating plainly, because it is easy to get
  backwards. The beta-binomial is perfectly well defined for any
  positive `alpha` and `beta`; below 1 it is not invalid, it is a
  bathtub — mass piled at both ends with little between — which reads
  badly as a sparkline. So `alpha >= 1` belongs to the *widget*, and
  the canonical parameter range stays "positive". The `mu` bounds are
  the same kind of thing: presentation, keeping the gesture away from
  degenerate endpoints. Carrying these on the parameter instead would
  wrongly forbid a perfectly good distribution to every other
  consumer.
- **Rendering is guarded on an actual parameter change**, so
  sub-precision movement does not trigger re-renders. With
  integration-based rendering that is the difference between smooth and
  unusable.

The gesture writes to the inputs and then re-reads them to render, so
the inputs remain the single source of truth — the same contract the
paragraph inputs already have.

## The gesture's tuning parameters

That leaves the hardcoded numbers, which the original flagged itself:

```js
// these scale the effect of the pointer
// XXX we may want to make this configurable
mu += delta.x / 200;
nu -= delta.y / 25;
```

These are what the author remembers as "hardcoded tuning parameters",
and they are the natural next thing to put in the graph. But they are
not interchangeable with the clamps, and conflating the two would be a
mistake:

| | Clamps | Tuning |
|---|---|---|
| Example | `alpha >= 1`, `0.01 <= mu <= 0.99` | `x / 200`, `y / 25` |
| Status | presentation constraint | ergonomic preference |
| Belongs to | the widget | the widget (probably) |
| In the graph? | yes, so it cannot drift | yes, so it can vary |

**Why tuning belongs in the graph.** The scale factors depend on the
family and on the widget's rendered size: a 100-unit-wide sparkline and
a 40-unit-wide one need different divisors to feel the same, and a beta
and a Pareto need different mappings for their different parameter
geometry. Hardcoding them makes the element work at one size and one
distribution.

**What that needs.** The gesture function is an ordinary
`tfo:Function`, so its tuning parameters are ordinary
`tfo:Parameter` resources with declared ranges and defaults — the same
mechanism `alpha` and `beta` already use. That is the satisfying
consequence: no new vocabulary is required for tuning, only the
discipline to declare `x-scale` and `y-scale` as parameters rather than
constants.

**Decided: on the widget.** Tuning hangs off the `ui:Widget`, not off
the gesture function, because the scale factors exist to make the
gesture feel right at a given rendered size, and rendered geometry is
already a widget concern. The gesture function stays a pure function of
the parameter vector plus an offset plus a tuning input; the widget
supplies the tuning. Concretely, `<#gx-scale>` and `<#gy-scale>` are
asserted on `<#dwell-time-sparkline>` alongside `ui:displays` and
`ui:emits`, and the element reads them from its own attributes
(`x-scale`, `y-scale`) until `ui:` grows a term for them — which it
should, once a second element shows whether the tuning is really a
pair of parameters or a single geometry-derived object.

## Why this needs three functions and a widget class

Summarising, because the reason `ui:` exists at all is that these are
three genuinely distinct functions, not three views of one:

| Role | Function | Inputs | Output |
|---|---|---|---|
| Displayed | PMF over `0 … n` | integer `0 … n` | probability |
| Emitted | CDF over `lo … hi` | integer `lo … hi` | probability |
| Gesture | pointer → parameters | coordinates, current `(alpha, beta)`, tuning | a `(alpha, beta)` pair |

Two of the three *are* views of one function — the PMF and the CDF are
both prefix products of the hazard — but they are still three distinct
**roles**, and it is the roles the widget class relates. The distinction
between "one function viewed twice" and "one role" is worth holding onto:
the PMF and CDF cannot disagree about the underlying process, but nothing
derives the gesture from them, and nothing about displaying the PMF tells
you what to emit.

The gesture is unlike the other two in kind: its inputs are not the
model's domain and its output is not a probability but a parameter
setting. The displayed and emitted views share a domain type but differ
in support, shift, and shape.

Confusing any two produces a plausible design that is subtly wrong:

- **Sending the PMF downstream** gives the model a density where it
  needs a cumulative distribution.
- **Displaying the CDF** makes the widget less readable — a rising
  curve instead of the mass's actual shape.
- **Shifting the displayed view** would make `lo` change the picture
  when it should only move the dwell time.
- **Treating the gesture as one of the family** would make it look like
  it emitted probabilities, when its output is parameters.

Keeping them as separate graph resources is what makes each of these
differences explicit, checkable, and configurable.

# Elements

## Sparklines

[Sparklines](https://en.wikipedia.org/wiki/Sparkline) are inline data
visualizations which are the same height as a line of text, and thus
run flush in the paragraph flow. The purpose of a sparkline is to
intersperse quantitative information into the text. Thus, a sparkline
can represent either quantitative data, or a representation of a
function. We are particularly interested in the latter, although will
undoubtedly eventually address the former as well.

Sparklines that represent functions, especially those that take
parameters, are useful as inputs to interactive forms. We must take
care that the parameters are individually addressable, so that they
work with screen readers and can be edited to exact values by the
user. Otherwise an interactive sparkline should process pointer
events, mapping X and Y `pointermove` events to changes in
parameters. (There may need to be a second function that performs this
mapping). That is:

    pointer events → parameters → sparkline shape

In other words, the pointer events update the relevant parameters, and
then a second function reads those parameters to construct the
shape. That way the same architecture can be used downstream of direct
manipulation of the parameters. So suppose the custom element has a
`render()` method which is invoked after the `pointermove` event
handler as well as `onchange` for the individual inputs, _and_ initial
bootstrapping. The `render()` method will in turn call whatever
function replaces the points in the `<polygon>`.

> There may indeed be more than two dimensions represented by pointer
> movements. We can add modifier keys (shift, ctrl, alt) and
> combinations thereof for subsequent dimensions. Here we will have to
> watch out for OS variants as the apple key on a Mac (which maps to
> Meta/Windows) takes precedence over the control and option (alt)
> keys. Modifier preference should therefore be shift, meta (command),
> option, control on a Mac and shift, control, alt, meta elsewhere.
> For touch interfaces we can explore contact with more than one
> finger and pinch, rotate, and swipe gestures, but this is not a
> priority at the moment as the need is still speculative.

The template itself will look something like this:

```html
<template id="ml-sparkline">
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 100 20">
    <polygon points="0,0 100,0 100,20 0,20"/>
  </svg>
  <slot/>
</template>
```

The constituent `<input>` elements will end up in the `<slot>`.
Styling is TBD.

Invocation of the element has already been covered, with the relevant
constituent inputs showing up as descendants. The function that
replaces the points in the `<polygon>` is expected


The function itself is just
evaluated to produce the Y-axis of the point coordinates, and thus may
need to be scaled. Again, the function should concomitate with the
text direction. There may need to be an animation frame (stash
the request ID as a member of the element).


## Collections & Lists

Another thing we need to be able do do are lists you can add items to
that cover both cases of an arbitrary multi-cardinality property and
an ordered `rdf:List`. Note that hidden fields will have to be used
for list continuity and any `inlist` attributes in the RDFa will have
to be expanded out.

```html
<ul about="#some-collection">
  <li rel="rdfs:member"><!-- content goes here --><button>×</button></li>
  <li><button>+</button></li>
</ul>
```

## Inflections

In many languages, certain words in a text need to be inflected to
agree with computer-supplied values when those values change, either
qualitatively (such as languages like French that have gender) or
quantitatively (such as how English has "zero ponies" "one pony" "two ponies").

```html
<form>
  <p>I would like <ml-inflect><input type="number" name="pony-count" value="1"/> pon<ml-s open="">y</ml-s><ml-p>ies</ml-p></ml-inflect>.</p>
</form>
```

## Ordinary Form Controls

Number and date form controls in particular benefit from pointer
events, such that dragging up and down or left to right to increment
or decrement them. Dragging up and down should always raise and lower
the value. Left and right semantics should follow text direction. The
breadth of the angles should be configurable. I have previously
configured a semicircle just shy of the 180° from northwest to
southeast for up, and its complement for down. That was meant to
account for drift off-axis by the user. So the angle of the delta
translated to the sign, and the length of the vector translates to how
many notches the input ought to move. (In practice the sample rate of
pointer events will limit how many.)

> This was previously implemented by extending `HTMLInputElement`. I
> am not sure if that is the best way to proceed.

## Dependencies & Conflicts

Often there will be two or more controls that are linked such that one
has to change when another does. For example, the `#sbbn-lo` and
`#sbbn-hi` properties on the dwell-time hazard, `#sbbn-hi` must be
a higher than `#sbbn-lo`. this involves not just changing the input's
`min=` attribute on `#sbbn-hi`, but also pushing it _up_ when
`#sbbn-lo` is increased. Likewise `#sbbn-lo` should get pushed down
when `#sbbn-hi` is decreased past the prescribed limit.

For now this is carried entirely by the existing `min`/`max`/`step`
attributes rather than by anything in the graph: the SHACL shape declares
the relationship, and the attributes implement it. Concretely, with `lo`
and `hi` and a shared `step`:

- `hi.min = lo.min + step`, and `lo.max = hi.max - step` when `hi.max` is
  set. Note this is derived from the *minima*, not from the current values.
- Both inputs' `step` must agree. One may be absent and is filled in at
  attach time; if both are present and disagree, that is an error.
- Widening is free: raising `hi` leaves `lo` alone, and vice versa.
- Narrowing stops at `step`. Below that, the other input is pushed along
  with it, until a bound is reached — at which point the edit clamps.

**Decided: clamp, not reject.** When a push is blocked by a bound, the
edit lands at the nearest feasible value and the bound wins silently. The
argument is not that silence is a virtue but that the alternative fights
the input: `change` has already fired, so rejecting means a second write
that every listener sees as another value change, and under a pointer drag
— which emits many `change` events — the value would spring back mid-drag
rather than at the end. Native `<input>` already clamps against `min` and
`max`, so the behaviour is the one the platform has trained users to
expect.

Worked against the dwell case (`lo=20`, `hi=24`, `step=1`, `lo.min=1`):

| action | result | gap | behaviour |
|---|---|---|---|
| `hi → 30` | 20, 30 | 10 | widening — `lo` stays put |
| `lo → 29` | 29, 30 | 1 | at exactly `step`, no push |
| `lo → 30` | 30, 31 | 1 | gap was `step`, so `hi` is pushed |
| `hi → 23` | 20, 23 | 3 | narrowing above `step`, `lo` stays put |
| `hi → 19` | 18, 19 | 1 | `hi` decreases, pulls `lo` down |
| `hi → 1` | 1, 2 | 1 | both clamp at the floor |

Note the derived floor is weaker than what a page will usually want: the
declared ranges are `xsd:nonNegativeInteger` and `xsd:positiveInteger`, so
`lo.min` derives to 0, whereas the sketch's inputs want `min="20"`. That is
the intended split — the graph supplies what is derivable, and the author
narrows it by hand — not an inconsistency.

## Inputs as Functions of Controls

Sometimes the thing we want to actually submit to the form is not a
direct user input, but something proportional to it. I do not have an
example of this currently.

# How I imagine this working

* The custom element base class has a `setup()` method which is hooked
  off of `connectedCallback()`.
  * the latter probes for `this.form.graph` (or more likely
    `this.#internals.form.graph`) and then all the work is done in
    `setup()`.
  * if `connectedCallback()` is called and `this.form.graph` is not
    present then it does what it can and goes into a standby state.
  * Later on in the page loading process, a static `attach(form,
    graph)` method from the module makes the association and then
    scans the subtree for custom elements and runs their `setup()`
    methods.
  * (`setup()` should throw if `this.form.graph` is not present.)
* the `setup()` method needs to do the following:
  * check that the subject is the appropriate type (for sparklines
    this means `tfo:Partial` for now; it may not actually matter for
    other elements)
  * search the graph for the `tfo:function` associated with the subject
    * ~~will we need more than one function?~~ **Yes** — see the
      paradigm case: the displayed (PMF), emitted (CDF), and gesture
      functions are three separate resources, related by the
      `ui:Widget` class.
    * ~~will we need another ontology for relating the functions
      together?~~ **Provisionally yes** — a `ui:` namespace carrying
      four properties, to be formalised once a second element shows
      what is shared. It is presentation, so it does not belong in
      TFO.
    * (also we might want functions — and partial function
      applications — for shifting and/or scaling the display that
      aren't the raw function)
    * ~~we will definitely need a function for transforming the pointer
      event deltas into parameters~~ **Confirmed**; it is
      `ui:gesture`, and it is `tfo:Function`-shaped.
    * ~~we might end up with an RDF class for the actual widget~~ **We
      do**: `ui:Widget`, relating `ui:displays` / `ui:emits` /
      `ui:gesture` / `ui:edits`.
* whether integrated into `setup()` or not, some method should prepare the 
  * find descendant `<input>`/`<select>`/`<button>`/`<textarea>` etc
    with `property=` attributes
    * set `name=` attribute to an appropriate RDF-KV expression
    * set `value=` attribute from the graph

# Principles

* As a rule I want to avoid CSS classes and marshal styles mainly by
  element names and topology, stock attributes, ARIA roles (including
  namespaced ones we come up with), and RDFa.
  * We specifically do _not_ want to use `data-*` attributes.
  * In general we will be issuing _guidance_ for CSS styling rather
    than explicit assertions.
    * Any CSS we _do_ ship should be mastered in SCSS and then
      expanded/projected to the target, though using newer constructs
      like variables
* Custom element prefixes should be configurable, so they aren't
  hard-coded and collide with other pseudo-namespaces. But the default
  (for now) should be `ml-`.
* We are deliberately punning HTML and RDF(a), associating document
  subtrees with resources while using the markup for structure.
  * Expect, however, subjects to be mentioned several times. Which is
    "the one" will usually come down to:
    * the outermost block element that is earliest in document order
    * `typeof=` will usually be associated with the roots of
      "canonical" subtrees but may be repeated elsewhere as it is
      convenient for styling
    * `id=` matches URI/fragment identifier, if applicable
  * …ergo, assertions about resources maybe distributed about the
    document, such as with `<input>` elements.
  * Also, tag minimization may be in play, so an element that has a
    `rel=` and a `resource=` with no `about=` will still be considered
    a subject.
* All data definition should be declarative, in RDF(a).
  * this includes function implementation references.

# References

* [The original dynamical model, pre-Web
  Components](https://doriantaylor.com/f90111f8-f684-4b13-987f-2663d0d98ed8),
  along with its subsidiary resources
* [The Transformation Functions
  Ontology](https://vocab.methodandstructure.com/transformation#)
* [The Stochastic Processes
  Ontology](https://vocab.methodandstructure.com/stochastic#) (this
  may actually be out of scope)
* [The RDF JavaScript library index](https://rdf.js.org/) and [`rdflib.js`](https://linkeddata.github.io/rdflib.js/doc/)
* RDF-KV [specification](https://doriantaylor.com/rdf-kv) and [JS implementation](https://github.com/doriantaylor/js-rdf-kv)
* [`markup-mixup`](https://github.com/doriantaylor/js-markup-mixup)
  declarative terse markup generating library
* [Math greebles](https://github.com/doriantaylor/js-math-greebles)
  for the actual functions (this may need to be augmented).

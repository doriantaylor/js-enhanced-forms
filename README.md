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
<#beta-binomial-shifted-cdf> a tfo:Function ;
  tfo:parameter <#bn-alpha>, <#bn-beta>, <#sbbn-lo>, <#sbbn-hi> ;
  tfo:parameter-list ( <#bn-alpha> <#bn-beta> <#sbbn-lo> <#sbbn-hi> ) ;
  tfo:accepts xsd:decimal ;
  tfo:returns xsd:decimal ;
  tfo:implementation <javascript:window.mathFunctions.shiftedBBNCDF> .

<#gte-1> a rdfs:Datatype ;
  owl:equivalentClass [
    a owl:DatatypeRestriction ;
    owl:onDatatype xsd:decimal ;
    owl:withRestrictions ([ xsd:minInclusive "1.0"^^xsd:decimal ])
  ] .

<#bn-alpha> a tfo:Parameter ;
  rdfs:range <#gte-1> .

<#bn-beta> a tfo:Parameter ;
  rdfs:range <#gte-1> .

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
> address. Also, the exact mechanism for resolving the JavaScript
> function has yet to be determined.

Elsewhere in the document we have a form with custom elements,
decorated with RDFa:

```html
<form>
  <p>The state will remain on between <span about="#dwell-time"><input type="number" property="#sbbn-lo" datatype="xsd:integer" content="10"/> and <input type="number" property="#sbbn-hi" datatype="xsd:integer" content="20"/> weeks</span>
  <ml-sparkline about="#dwell-time">
    <input type="number" property="#bn-alpha" content="1" datatype="xsd:decimal"/>
    <input type="number" property="#bn-beta" content="1" datatype="xsd:decimal"/>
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
  <p>The state will remain on between <span about="#dwell-time"><input type="number" property="#bbn-lo" datatype="xsd:integer" content="10" name="= #dwell-time #sbbn-lo ^xsd:integer" value="10"/> and <input type="number" property="#sbbn-hi" datatype="xsd:integer" content="20" name="= #dwell-time #bbn-hi ^xsd:integer" value="20"/> weeks</span>
  <ml-sparkline about="#dwell-time">
    <input type="number" property="#bn-alpha" content="1" datatype="xsd:decimal" name="= #dwell-time #bn-alpha ^xsd:decimal" value="1.0"/>
    <input type="number" property="#bn-beta" content="1" datatype="xsd:decimal" name="= #dwell-time #bn-beta ^xsd:decimal" value="1.0"/>
  </ml-sparkline>.</p>
</form>
```

> This can be an artifact of the templating system and out of scope.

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
`#sbbn-hi` properties on the shifted beta binomial, `#sbbn-hi` must be
a higher than `#sbbn-lo`. this involves not just changing the input's
`min=` attribute on `#sbbn-hi`, but also pushing it _up_ when
`#sbbn-lo` is increased. Likewise `#sbbn-lo` should get pushed down
when `#sbbn-hi` is decreased past the prescribed limit.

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
    * (will we need more than one function?)
    * (will we need another ontology for relating the functions
      together? for example the model may _use_ the CDF of a
      probability distribution but we might want to _display_ its PDF
      in the sparkline because it's more intuitive)
    * (also we might want functions — and partial function
      applications — for shifting and/or scaling the display that
      aren't the raw function)
    * (we will definitely need a function for transforming the pointer
      event deltas into parameters)
    * (we might end up with an RDF class for the actual widget which
      relates the function that the widget is supposed to represent,
      to the function that is actually displayed on the widget, to the
      parameter manipulation function.)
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

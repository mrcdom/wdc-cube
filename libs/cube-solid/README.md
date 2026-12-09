# wdc-cube-solid

SolidJS bindings for the [Cube architecture](https://github.com/mrcdom/wdc-cube-typescript/blob/master/docs/architecture.md).

The architecture document states the view boundary as two obligations. This
package is those two, and one thing none of the other bindings needed:

| Obligation | Here |
| --- | --- |
| Answer `scope.forceUpdate()` | mostly nothing — see below |
| Resolve a scope to a view | `ViewFactory` + `ViewSlot` |
| Decide what a change wakes | `useSolidScopes()` |

Everything above that line — places, intents, presenters, scopes, actions,
services — comes from [`wdc-cube`](https://github.com/mrcdom/wdc-cube-typescript/tree/master/libs/cube#readme) and is shared with any
other view technology.

## Which SolidJS

SolidJS 2: `solid-js` 2.x is the peer dependency, and the package imports
nothing else — no renderer, so `@solidjs/web` is the application's choice and
not this package's. Solid 1.9 is served by `wdc-cube-solid` 1.5.x; one package
for both was weighed and dropped, because the two disagree on more than names:
when a write becomes visible, where JSX types live, how an effect is written,
and which writes are allowed at all. Covering both would have meant two test
suites and a type surface written for neither.

What Solid 2 changed, as seen from a scope:

- **A field reads back what was written, at once.** Solid 2 holds a signal's new
  value until its next flush — `setX(1); x()` still answers the old one. A
  presenter assigns a field and reads it on the next line, so the value stays
  where the framework keeps it and the signal behind the field carries no value
  at all, only the news that the field moved.
- **The DOM follows on Solid's flush**, at the end of the microtask, rather than
  inside the write. Nothing in an application notices; a test that writes and
  then asserts on the DOM calls `flush()` from `solid-js` in between.
- **A presenter may write from anywhere.** Solid 2 refuses a signal write made
  while a component body or a computation runs, unless the signal allows it.
  Scope fields allow it: a presenter does not know where Solid stands when it
  fills a scope, and should not have to.

## What your tsconfig needs

Two settings, and they carry different weight.

```jsonc
{
  "compilerOptions": {
    // Required. `@observe()` and `@Observable` are legacy decorators; without
    // this they are read as the current proposal and fail to compile.
    "experimentalDecorators": true,

    // Recommended. `@observe()` installs an accessor on the prototype, and a
    // native class field defines an own property on every instance that shadows
    // it. The framework handles that — it reads the value back, deletes the
    // property and writes it through the accessor — but `delete` is what drops
    // an object into V8's dictionary mode. Measured in this repository: 298ns
    // per scope built against 98ns, and fast properties kept.
    "useDefineForClassFields": false
  }
}
```

Only the first is a requirement: with native class fields everything still
works, and every scope your application builds costs more than it needs to.

A renderer usually needs neither. In a Cube application the scopes live in the
presentation layer, compiled by `tsc`, and the views that draw them hold no
decorator at all — which is why the SolidJS example configures no Babel
decorator plugin, and why it would break if it had to.
## Why there is a third row

`forceUpdate` is a scope-wide signal: something in here changed, draw it again.
Every other binding is built on it, and for React, Angular and custom elements
that is exactly the right granularity — each of them redraws a component or a
view and works out the rest.

Solid's whole point is that it does not want to be told "something changed". A
component body runs **once**, and what it leaves behind is one effect per
expression, each waiting on the values that expression reads. Handed a scope-wide
notification, the best it can do is re-run every expression in the view — which
is React without the diff, and wastes what the library is for.

So this binding does not answer `forceUpdate` for fields at all. It takes over
how scopes are instrumented:

```ts
import { useSolidScopes } from 'wdc-cube-solid'

useSolidScopes() // before anything constructs a scope
```

`@Observable` builds a class's accessors the first time one of its instances
exists, and asks whoever is installed for them. The default installs one that
compares, stores, and calls `scope.update`. Solid's asks the framework for that
same accessor and wraps it, adding a signal per field, created per instance on
first use.

Which is why the ordering is not advice: the accessors go on a class the moment
the first instance is built, so this has to run before then. Calling it later
throws rather than leaving half an application reactive.

## A view is a function of a scope, and nothing else

```tsx
export function ItemView(props: ViewProps<ItemScope>): JSX.Element {
    return (
        <li class={{ [Css.completed]: props.scope.completed }}>
            <label onDblClick={() => props.scope.actions.onEdit()}>{props.scope.title}</label>
        </li>
    )
}

ViewFactory.register(ItemScope, ItemView)
```

`props.scope.title` is a plain field read. Because of the instrumentation it is
also a signal read, so changing the title updates one text node and the
`class` above it is not re-examined. No view mentions a signal, imports
anything from this package, or knows that the scope it was handed is reactive at
all — which is the property that makes these views comparable with the React and
Angular ones written from the same scopes.

## Rendering a slot

```tsx
<ViewSlot scope={props.scope.body} />
```

`ViewFactory.register(SomeScope, SomeView)` pairs a scope class with a component;
the slot renders whichever one matches the scope currently in it. That is how a
presenter places a child without naming the component that draws it.

The slot also calls `bindScope` on the way in, which is why views never do.

## What `bindScope` is still for

Two things the instrumentation cannot reach.

**Lists.** An `ObservableArray` is not an `@observe()` field: it is a plain
readonly one, mutated in place, that reports by calling `scope.update` itself.
There is no assignment to intercept and the array keeps its identity, so the only
honest signal for it is "something in here moved" — refreshed when the framework
says the scope changed.

That refresh compares before it reports, element by element, because
`forceUpdate` fires for anything in the scope and most of it has nothing to do
with the list. Without the comparison, a clock ticking beside a thousand rows
rebuilt all thousand every second.

Reading such a field in a view needs a spread, because `<For>` wants an array:

```tsx
<For each={[...props.scope.items]}>{(item) => <ViewSlot scope={item} />}</For>
```

`<For>` keys on each item's own reference, so a row that survives the change
keeps its DOM and whatever state it held.

**The root.** Every other scope is bound by the slot that draws it; the one at
the top has no slot above it:

```tsx
function App() {
    const presenter = new RootPresenter(new PageHistoryManager(true))
    onSettled(() => presenter.initialize())

    // In the body, once: written in the prop, it would run again on every read.
    const scope = bindScope(presenter.scope)
    return <MainView scope={scope} />
}

render(() => <App />, root) // `render` from `@solidjs/web`
```

## The instrumentation is global

`Observable` has one, for the whole process. The view registries are per binding
— each built through `createViewRegistry` under a symbol of its own, so one scope
class can carry a React view and an Angular view at once — but the accessors on
that class cannot be two things at the same time.

In practice this means a page renders with one binding. That is what a page does
anyway; it is written down here because the registries suggest otherwise.

## What it buys

Toggling one item in a list of a thousand, in the tutorial's stress mode, script
time per toggle:

| renderer | |
| --- | ---: |
| React | 1.67 ms |
| Angular | 0.96 ms |
| Solid | 0.22 ms |
| custom elements | 0.10 ms |

One machine and a tutorial, so read the ordering rather than the digits. React
re-runs the component and diffs a thousand rows to discover which one moved;
Solid was told by the signal that moved. The full numbers, and why total task
time is far closer than this, are in
[renderer-solid](https://github.com/mrcdom/wdc-cube-typescript/tree/master/apps/cube-tutorial/renderer-solid#readme).

## Building it

```bash
pnpm compile        # from the workspace root
pnpm test
```

## The code, and something to look at

This binds a Cube presentation layer to SolidJS, and the presenters it draws know nothing about SolidJS. The argument it belongs to is easier to see than to read about.

**[Open the showcase](https://mrcdom.github.io/wdc-cube-typescript/)** — an issue tracker where every filter, page,
sorted column and open dialog is a place. Change one and watch the address bar:
Back undoes it, a reload lands on it, and the link you copy opens the same thing
for someone else. Nothing in it writes that URL — each presenter says what it is
showing, and the address is assembled from all of them.

**[Read the source](https://github.com/mrcdom/wdc-cube-typescript)** — one presentation layer, drawn by four view
technologies: React, Angular, SolidJS and custom elements. Adding the second, the
third and the fourth needed no change to the presenters, which is the claim the
repository exists to demonstrate, kept honest by having to hold four times over.

| | |
| --- | --- |
| This package's source | [`libs/cube-solid`](https://github.com/mrcdom/wdc-cube-typescript/tree/master/libs/cube-solid) |
| How the pieces fit | [The Cube architecture](https://github.com/mrcdom/wdc-cube-typescript/blob/master/docs/architecture.md) |
| The showcase | [live](https://mrcdom.github.io/wdc-cube-typescript/) · [source](https://github.com/mrcdom/wdc-cube-typescript/tree/master/apps/cube-showcase#readme) |
| The tutorial, drawn four ways | [source](https://github.com/mrcdom/wdc-cube-typescript/tree/master/apps/cube-tutorial) |
| Issues and discussion | [github.com/mrcdom/wdc-cube-typescript/issues](https://github.com/mrcdom/wdc-cube-typescript/issues) |

MIT © WeDoCode Consultoria e Soluções Avançadas LTDA.

# cube-tutorial/presentation

The half of the tutorial that does not draw anything: places, keys, presenters,
scopes and services. Four renderers sit beside it and share it unchanged.

The concepts it is built from — places, presenters, scopes, intents, slots and
the update pipeline — are described in
[The Cube architecture](../../../docs/architecture.md). This package is that
document made concrete; reading them side by side is the fastest way in.

It depends on `wdc-cube` and nothing else — no React, no view library, no `.tsx`.
That is the point: it is what a renderer in another view technology would
reuse unchanged, and it keeps the architecture's central claim honest, since a
presenter that could not be separated from its view would not be one.

## Layout

```
src/index.ts                cross-cutting exports: registerServices, TutorialService
src/modules/
    index.ts                the root's public surface (subpath /root)
    root.key.ts             RootKeys: Place.ROOT, the composition slots, the base of every keys class
    root.presenter.ts       RootPresenter: the application, setPlaces([...]), kickStart
    root.scope.ts           RootScope, BodyScope, AlertScope
    <module>/
        index.ts              the module's public surface
        <module>.key.ts       its place (Parent.place.child), typed accessors over a FlipIntent
        <module>.presenter.ts logic
        <module>.scope.ts     observable state
        <child>/              a place nested in this one, laid out the same way
src/services/               TutorialService, registered as a singleton
```

Folders mirror the place tree: the subscription detail, the place
`/subscriptions/detail`, lives in `modules/subscriptions/detail/`. A folder keeps
its module's name rather than the place's segment (`todo-mvc/` holds `/todos`).

There is no table of places and no route file. Each keys class declares its place
from the place of the keys it extends, and names the presenter that owns it:

```ts
export class TodoMvcKeys extends RootKeys {
    static readonly place = RootKeys.place.child('todos', async (app: RootPresenter) => {
        const { TodoMvcPresenter } = await import('./todo-mvc.presenter')
        return new TodoMvcPresenter(app)
    })
}
```

The import is dynamic because a presenter imports the keys of its children, which
extend its own keys: a static import here would be a cycle. `RootPresenter` lists
the places an address can name with `setPlaces([...])` in its constructor.

## Consuming it

The package is consumed as source: `exports` point at `.ts` files and whoever
imports it compiles them. There is no build step and no `lib/` to keep in sync.

Each module has its own subpath, so a module's names only have to be unique
within it, and a flat barrel never has to reconcile them. The root sits behind
`/root` (its scope is `RootScope`); `MainScope` is the to-do list's main area,
behind `/todo-mvc`:

```ts
import { registerServices } from 'wdc-cube-tutorial-presentation'
import { RootPresenter, RootScope } from 'wdc-cube-tutorial-presentation/root'
import { TodoMvcScope, ShowingOptions } from 'wdc-cube-tutorial-presentation/todo-mvc'
```

`RootPresenter` takes a `HistoryManager`, which is an abstraction from `wdc-cube`.
The React app passes `PageHistoryManager`; another view layer passes its own.
That injection is the only place this layer touches the outside world.

Because the source is compiled by the consumer, its `tsconfig` decides which
global types are in scope. Code here should therefore avoid spellings that only
exist under one setup — `ReturnType<typeof setInterval>` rather than `number` or
`NodeJS.Timeout`, for instance.

## The patterns worth copying

Each of these has a section in
[The Cube architecture](../../../docs/architecture.md); what follows is how they
look in this code.


**Keys wrap intent parameters.** Rather than reading raw strings from a
`FlipIntent`, each module has a `*.key.ts` class exposing typed properties:

```ts
const keys = new TodoMvcKeys(this.app, intent)
keys.showing = ShowingOptions.ACTIVE   // writes `tm-showing`
await keys.flip()                      // navigates
```

Parameter and attribute names live in the keys class that owns them, in a local
table, each starting with that file's two-letter prefix (`tm-showing`, `sd-site`).
Names must be unique across the application because one intent passes through every
`applyParameters` on the path; a prefix per file makes that a decision taken once per
file. See "Keys" in `docs/architecture.md`.

**Scopes are observable state, not components.** A scope declares `@observe()`
fields; assigning to one schedules a view update. A scope holds no view type and
no framework object — which is why this package compiles without one, and why the
same scope can drive views written in different technologies.

**Actions are guarded at binding time.** Handlers exposed on a scope are wrapped
with `this.action(...)`, which reports failures, updates the scope and refreshes
the URL:

```ts
this.scope.onOpenTodos = this.action(this.onOpenTodos)
```

Methods deliberately left unguarded — the ones that only mirror what the user is
typing — keep a plain `bind` and say so in a comment.

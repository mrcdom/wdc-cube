# wdc-cube-webc

Custom-element bindings for the [Cube architecture](https://github.com/mrcdom/wdc-cube-typescript/blob/master/docs/architecture.md),
with no framework underneath.

The architecture document states the view boundary as two obligations. This
package is those two, and nothing else:

| Obligation | Here |
| --- | --- |
| Answer `scope.forceUpdate()` | `CubeElement` |
| Resolve a scope to a view | `ViewFactory` + `CubeViewSlot` |

Everything above that line — places, intents, presenters, scopes, actions,
services — comes from [`wdc-cube`](https://github.com/mrcdom/wdc-cube-typescript/tree/master/libs/cube#readme) and is shared with any
other view technology. There is no dependency below it either: the platform is
the whole runtime, so what a view costs is what the DOM costs.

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
## A view is a custom element

```ts
export class ItemView extends CubeElement<ItemScope> {
    private label!: HTMLLabelElement
    private checkbox!: HTMLInputElement

    protected declare(dom: Dom): void {
        dom.li((row) => {
            this.checkbox = dom.input((input) => {
                input.type = 'checkbox'
                input.addEventListener('change', () =>
                    this.safeAction('onToggle', () => this.scope.actions.onToggle())
                )
            })
            this.label = dom.label()
        })
    }

    protected override onUpdate(): void {
        this.setText(this.label, this.scope.title)
        this.setChecked(this.checkbox, this.scope.completed)
    }
}
```

The split is the whole idea: **`declare` runs once and says what exists;
`onUpdate` runs on every redraw and says what changed.** A view builds its tree a
single time and afterwards only writes over it, so there is no diff, no
reconciliation and no second representation of the DOM in memory.

React and Angular do not make that split — they re-run and then work out the
difference. [`wdc-cube-solid`](https://github.com/mrcdom/wdc-cube-typescript/tree/master/libs/cube-solid#readme) does, and gets a compiler
to write it: the same targeted updates, from declarative source.

Assigning `element.scope` is what binds the two — it points the scope's
`forceUpdate` at the element and redraws it. `CubeViewSlot` does that for you.

### Writing, and not writing

`onUpdate` runs on every redraw of every view above it, so most of what it does
is write a value that is already there. The `setX` helpers compare first:

| | |
| --- | --- |
| `setText`, `setValue`, `setChecked` | compare, then write |
| `setClass`, `setVisible` | compare, then toggle |
| `setAttr(el, name, value)` | compares `getAttribute` |
| `setAttrByToken(el, name, token, value)` | compares a token you supply |

The last one is for an attribute whose value is long and whose reason for
changing is short — a path, an inline style built from a theme token. Comparing
the value means serialising it; comparing the token that decided it does not.
Over 200 000 unchanged writes of a 1 320-character value, by token is 1.6 ms
against 103.5 ms.

### Actions are declared, and guarded

A view declares its actions as fields and references them where they are wired:

```ts
private readonly onToggle = this.action('onToggle', () => this.scope.actions.onToggle())
// ...
input.addEventListener('change', this.onToggle)
```

`action(context, run)` hands back a listener that runs `run` through the guard.
The guard is not a convenience: a DOM listener is not called by the framework, so
a throw inside one — or a rejected promise from an async action — lands on
`window`, where nothing reports it and the user sees a control that silently did
nothing. Because `action` is the only ergonomic way to build a listener, the
guard stops being something to remember, and a view's actions become a list you
can read at the top of the class, each with the name it reports under.

For an action that needs something only the declaration knows — the row it was
put on — the field becomes a factory that takes it:

```ts
private readonly onItemClicked = (row: SideNavItem) =>
    this.action('onItemClicked', () => this.scope.onItemClicked(this.siteOf(row)))
// ...
row.addEventListener('click', this.onItemClicked(row))
```

`safeAction` is the same guard as a free function, for a widget that owns a
listener of its own; `onActionError(handler)` decides what a failure does.

## Declaring a tree

`Dom` gives the source the shape of the tree. Every container takes a function,
and whatever is declared inside that function becomes its children — so nesting
is nesting, and no intermediate variable exists just to say what belongs to
what. Each declaration returns its element, so a view captures what it will later
change as it declares it.

```ts
Dom.render(root, (dom) => { ... })
```

`root` is an element **or a shadow root**, which is what lets a widget that owns
its own box build its inside the same way a view builds its own.

A subclass can add factory methods of its own — `dom.actionButton(...)` reading
beside `dom.div(...)` — by overriding `create` and, in a view, `createDom`. The
tutorial's `AppDom` does this for every widget the application has.

## Rendering a slot

```ts
ViewFactory.define('v-item', ItemScope, ItemView)

this.slot = new CubeViewSlot(dom.div())
this.slot.setScope(this.scope.body)   // in onUpdate
```

Two registries are involved and only one of them is ours: `customElements`
already maps a tag to a class, so `define` adds the half the browser cannot know
— which scope that tag is for. The slot then looks up the tag, creates the
element, hands it the scope and puts it in.

A view element is a real element in the tree, named after what it draws, which
makes the running page legible in a way a component tree is not. Give the
non-shell ones `display: contents` and they cost nothing in layout.

## Lists keep their rows

```ts
private readonly rows = new SyncedRows<SiteItemType, HTMLLIElement>({
    key: (site) => site.id,
    create: () => this.newRow(),
    assign: (row, site) => this.setText(row, site.site)
})
```

Rebuilding a list on every update is the obvious thing, and reusing rows by
position is the subtly wrong one: take an item out of the middle and every row
below is handed a different item than it had. Nothing looks broken — the list
reads correctly a frame later — but whatever a row was holding moves with the
position rather than with the item.

So `SyncedRows` matches by key. `key` is required and has no default, because
getting it wrong is invisible. A scope usually is its own identity, so
`(scope) => scope`; data fetched from a service usually is not, so key on the id.

## Registries do not collide

Each binding package builds its own registry through `createViewRegistry` in
`wdc-cube`. The mechanism is shared; the symbol under which the view is stored is
not. The same scope class can therefore carry a React view, an Angular view and a
custom element at the same time, which is what lets one core drive all three.

## Building it

```bash
pnpm compile        # from the workspace root
pnpm test
```

## The code, and something to look at

This binds a Cube presentation layer to the platform itself, with no framework underneath. The argument it belongs to is easier to see than to read about.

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
| This package's source | [`libs/cube-webc`](https://github.com/mrcdom/wdc-cube-typescript/tree/master/libs/cube-webc) |
| How the pieces fit | [The Cube architecture](https://github.com/mrcdom/wdc-cube-typescript/blob/master/docs/architecture.md) |
| The showcase | [live](https://mrcdom.github.io/wdc-cube-typescript/) · [source](https://github.com/mrcdom/wdc-cube-typescript/tree/master/apps/cube-showcase#readme) |
| The tutorial, drawn four ways | [source](https://github.com/mrcdom/wdc-cube-typescript/tree/master/apps/cube-tutorial) |
| Issues and discussion | [github.com/mrcdom/wdc-cube-typescript/issues](https://github.com/mrcdom/wdc-cube-typescript/issues) |

MIT © WeDoCode Consultoria e Soluções Avançadas LTDA.

# wdc-cube-angular

Angular bindings for the [Cube architecture](https://github.com/mrcdom/wdc-cube-typescript/blob/master/docs/architecture.md).

The architecture document states the view boundary as two obligations. This
package is those two, and nothing else:

| Obligation | Here |
| --- | --- |
| Answer `scope.forceUpdate()` | `bindScope()` |
| Resolve a scope to a view | `ViewFactory` + `*cubeViewSlot` |

Everything above that line — places, intents, presenters, scopes, actions,
services — comes from `wdc-cube` and is shared with any other view technology.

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
## Binding a view to its scope

```ts
@Component({
    selector: 'v-item',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<li>{{ scope().title }}</li>`
})
export class ItemView {
    readonly scope = input.required<ItemScope>()

    constructor() {
        bindScope(this.scope)
    }
}
```

`bindScope` points the scope's `forceUpdate` at `ChangeDetectorRef.markForCheck()`
and releases it when the input changes or the component is destroyed.

This is a plain component: no base class, no inheritance slot consumed, nothing a
developer who knows Angular would not recognise. `bindScope` is a function using
`inject()`, in the same shape as `takeUntilDestroyed()`.

**Zoneless is the natural fit.** Since v21 Angular no longer discovers changes on
its own and expects explicit notification — which is exactly what `forceUpdate`
is. A Cube application therefore has no change detection to spare: it redraws the
scopes the presenter marked, and nothing else.

**`OnPush` is not optional.** Without it a component would also be checked for
reasons Cube knows nothing about, which defeats the point of the presenter
deciding what changed.

## Rendering a slot

```html
<ng-container *cubeViewSlot="scope().page"></ng-container>
```

`ViewFactory.register(SomeScope, SomeView)` pairs a scope class with a component;
the slot renders whichever one matches the scope currently in it. That is how a
presenter places a child without naming the component that draws it.

It is a **structural directive** rather than a wrapper component, so the slot
itself adds nothing to the DOM.

The component it renders still gets a host element — Angular always gives one,
and React has no equivalent. Left alone that element sits between the slot's
parent and the view's own markup and quietly breaks any layout the two were
meant to share: a flex child stops being a flex child, and a scroll container
stops being constrained by its parent. The slot therefore sets the host to
`display: contents`, which keeps it out of the box tree and puts the view's
markup where React would have put it. A view that wants a real box of its own
takes it back with `:host { display: block !important }`.

## Sizing what a slot renders

React's `ViewSlot` takes a `className` and hands it to the view, which merges it
onto its own root — so the slot element and the view are one element, and a view
placed in a container that fills its parent fills it too. Angular's slot cannot
reach into a component's template, so it cannot do that.

What it does instead follows from the host being `display: contents`: because
that host generates no box, the view's own root is **promoted** to be the flex or
grid item of whatever the slot sits in. The container therefore still governs the
view, and one rule where the slot lives is enough — no per-view opt-in:

```scss
// A single-cell grid: whatever the slot renders stretches to fill it on both
// axes, since that is a grid item's default alignment.
.body {
    display: grid;
}
```

A view that wants to sit at its natural size in such a container overrides its
own `align-self` / `justify-self`, exactly as it would anywhere else.

## Styles that cross the component split

Cube gives each scope its own component, so a screen that was one stylesheet
becomes several components — and any rule written across that split stops
working. Angular's emulated encapsulation stamps the component's attribute on
**every** compound in a selector, so `.todo-list li`, with the list in one
component and the item in another, is rewritten to something no element matches.
Nothing errors; the rules simply never apply.

The fix is not to spread the stylesheet across the components that happen to own
each element. Give it to the component at the top of the module, turn
encapsulation off there, and nest everything under that component's own root
class:

```ts
@Component({
    styleUrl: './todo-mvc.scss',
    encapsulation: ViewEncapsulation.None,
    template: `<div class="todo-mvc-view">…</div>`
})
```

```scss
.todo-mvc-view {
    .todo-list li { … }
}
```

The rules are then global, which is what lets them reach across the split, and
the single prefix is what keeps names as ordinary as `.body`, `.main` and
`.footer` from leaking into the rest of the app.

## Registries do not collide

Each binding package builds its own registry through `createViewRegistry` in
`wdc-cube`. The mechanism is shared; the symbol under which the view is stored is
not. The same scope class can therefore carry a React view and an Angular view at
the same time, which is what lets one core drive both.

## Tests

`bindScope` takes any `Signal`, not only a component input, so its logic is
exercised in a plain injection context. Compiling a real component would require
the Angular compiler, which an application's build provides and this package's
does not — signal inputs are an AOT feature. The slot directive is therefore
covered by the example application rather than here.

## The code, and something to look at

This binds a Cube presentation layer to Angular, and the presenters it draws know nothing about Angular. The argument it belongs to is easier to see than to read about.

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
| This package's source | [`libs/cube-angular`](https://github.com/mrcdom/wdc-cube-typescript/tree/master/libs/cube-angular) |
| How the pieces fit | [The Cube architecture](https://github.com/mrcdom/wdc-cube-typescript/blob/master/docs/architecture.md) |
| The showcase | [live](https://mrcdom.github.io/wdc-cube-typescript/) · [source](https://github.com/mrcdom/wdc-cube-typescript/tree/master/apps/cube-showcase#readme) |
| The tutorial, drawn four ways | [source](https://github.com/mrcdom/wdc-cube-typescript/tree/master/apps/cube-tutorial) |
| Issues and discussion | [github.com/mrcdom/wdc-cube-typescript/issues](https://github.com/mrcdom/wdc-cube-typescript/issues) |

MIT © WeDoCode Consultoria e Soluções Avançadas LTDA.

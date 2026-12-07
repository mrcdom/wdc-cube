# Templates and patterns

Templates taken from `wdc-cube/apps/cube-tutorial` and from a production application. Adapt the names
to the project: first check what it calls the root keys (the keys base) and the root presenter.

## Contents

1. Wiring: places declared by the keys, listed by the root
2. The keys base: `RootKeys`
3. A screen module, complete
4. The view (Solid and React) and the registration
5. Dialog as a place
6. CONCEPT place (sibling list and detail)
7. GUARD presenter
8. GENERIC presenter (mounted at more than one place)
9. Child presenters: segments of the view
10. Testing without a DOM
11. A list that updates in place (and the path that does not reload)

---

## 1. Wiring

There is no table of places and no route file. Each keys class declares its place, as
`static readonly place`, from the place of the keys class it extends, and names the
presenter that owns it. The tree of keys classes IS the tree of places, and the tree IS
the URL: `#/orders/detail?ord-id=7`.

```ts
// orders/orders.key.ts
export class OrdersKeys extends RootKeys {
    static readonly place = RootKeys.place.child('orders', async (app: RootPresenter) => {
        const { OrdersPresenter } = await import('./orders.presenter')
        return new OrdersPresenter(app)
    })
}

// orders/detail/order-detail.key.ts
export class OrderDetailKeys extends OrdersKeys {
    static readonly place = OrdersKeys.place.child('detail', async (app: RootPresenter) => {
        const { OrderDetailPresenter } = await import('./order-detail.presenter')
        return new OrderDetailPresenter(app)
    })
}
```

`Parent.place.child(segment, factory)` gives the place `/segment` under the root and
`parent/segment` further down. The factory is async with a DYNAMIC import on purpose: the
presenter imports the keys of its children, and those extend its own keys, so a static
import of the presenter in the keys module is an import cycle. Only `import type` of the
root presenter is static.

```ts
// root.presenter.ts - the places an address can name, listed in the CONSTRUCTOR
export class RootPresenter extends ApplicationPresenter<RootScope> {
    public constructor(historyManager: HistoryManager) {
        super(historyManager, new RootScope())
        this.setPlaces([OrdersKeys.place, OrderDetailKeys.place])   // warns on a repeated name
    }

    initialize() {
        this.kickStart(RootKeys.place).catch(LOG.caught)
    }
}
```

The list is read in the constructor, not at module load: by then every keys module has
loaded. A place left out of `setPlaces` can still be flipped to from code, but an address
naming it does not open.

The parameter and attribute names live in each `xxx.key.ts`, in a local table with the
file's prefix (sections 2 and 3). A global table (`ParamIds`, `AttrIds`) looks organized,
but nobody checks it when naming, and two owners end up with the same name.

`CubeBuilder.lazyBuild`, `Place.creator` and `Place.UNKNOWN` - the route table and the
`Places` table it filled - are deprecated. In a project that still has them, a new place
can be declared the new way next to the old ones:
`this.setPlaces([...Object.values(Places), NewKeys.place])`.

## 2. The keys base

`CubeKeys` (from `wdc-cube`) holds the app and the intent, starts the intent from the
STATE when none is given (`app.newFlipIntent(this.place)`, asking each live presenter),
reads `place` from the concrete class's OWN `static readonly place` (and throws if a
subclass forgot to declare one), and offers `flip()`, `targetPlace` (where a redirect
sent the intent), `intent` and `toString()`. The application's root keys extend it, hold
the root place and carry the composition slots:

```ts
// modules/root.key.ts
/** Prefix for the names in this file - unique in the application. */
const PREFIX = 'rt'

const A = {
    parentSlot: `${PREFIX}a`,
    dialogSlot: `${PREFIX}b`
} as const

export class RootKeys extends CubeKeys<RootPresenter> {
    static readonly place = Place.ROOT

    // The slots: the only deliberate reuse of a name. Each level rewrites the SAME
    // entry so the next level fits in wherever it decides.
    public get parentSlot() { return this._intent.getScopeSlot(A.parentSlot) ?? NOOP_VOID }
    public set parentSlot(value: ScopeSlot) { this._intent.setScopeSlot(A.parentSlot, value) }

    public get dialogSlot() { return this._intent.getScopeSlot(A.dialogSlot) ?? NOOP_VOID }
    public set dialogSlot(value: ScopeSlot) { this._intent.setScopeSlot(A.dialogSlot, value) }
}
```

Keys inherit down the tree: `RootKeys` → branch keys → screen keys, exactly as the places
nest. A parameter is declared once, in the owner's keys; whoever is deeper inherits it to
READ it.

Going somewhere is `await new OrdersKeys(this.app).flip()`: with no intent, the trip
starts from the current state.

## 3. A screen module

```
modules/
  root.key.ts, root.presenter.ts, root.scope.ts, index.ts   // the root, directly in modules/
  orders/
    orders.key.ts
    orders.scope.ts
    orders.presenter.ts
    index.ts            // exports scope and presenter to the renderer
    detail/             // the place /orders/detail: folders mirror the place tree
      order-detail.key.ts
      ...
```

The folder keeps the module's name even when the place's segment differs (`todo-mvc/` for
`/todos`). The renderers nest their view folders the same way.

```ts
// orders.key.ts
/** Prefix for the names in this file - unique in the application. Pick one that does not exist yet. */
const PREFIX = 'or'

/** Parameters: they go into the address. Local code unique IN THIS file. */
const P = {
    Status: `${PREFIX}a`,
    Page: `${PREFIX}b`
} as const

const STATUSES = ['open', 'paid', 'shipped'] as const
export type OrderStatus = (typeof STATUSES)[number]

export class OrdersKeys extends RootKeys {
    static readonly place = RootKeys.place.child('orders', async (app: RootPresenter) => {
        const { OrdersPresenter } = await import('./orders.presenter')
        return new OrdersPresenter(app)
    })

    // Guard on READ: the address is outside input.
    public get status(): OrderStatus | undefined {
        const raw = this._intent.getParameterAsString(P.Status)
        return STATUSES.includes(raw as OrderStatus) ? (raw as OrderStatus) : undefined
    }
    public set status(value: OrderStatus | undefined) {
        this._intent.setParameter(P.Status, value)
    }

    public get page(): number {
        const n = Math.trunc(this._intent.getParameterAsNumber(P.Page) ?? 1)
        return Number.isFinite(n) ? Math.min(Math.max(n, 1), 10_000) : 1
    }
    public set page(value: number) {
        // The default stays OUT of the address.
        this._intent.setParameter(P.Page, value > 1 ? value : undefined)
    }
}
```

```ts
// orders.scope.ts
@Observable
export class OrderRowScope extends Scope {
    @observe() id = 0
    @observe() customer = ''
    @observe() total = ''          // ALREADY formatted: formatting moves up into the presentation
    onOpen = Scope.ASYNC_ACTION
}

@Observable
export class OrdersScope extends Scope {
    @observe() loading = false
    @observe() error?: string
    @observe() status?: OrderStatus
    @observe() rows: OrderRowScope[] = []
    @observe() page = 1
    @observe() pageCount = 1

    onStatusChanged = Scope.ASYNC_ACTION_ONE<OrderStatus | undefined>()
    onNextPage = Scope.ASYNC_ACTION
}
```

```ts
// orders.presenter.ts
export class OrdersPresenter extends CubePresenter<RootPresenter, OrdersScope> {
    private parentSlot: ScopeSlot = NOOP_VOID
    // The one piece of state outside the scope: it only ever counts up, and a failed
    // flip must not bring it back, or a late response would pass for a new one (rule 18).
    private pending = 0

    public constructor(app: RootPresenter) {
        super(app, new OrdersScope())
    }

    public override async applyParameters(intent: FlipIntent, initialization: boolean): Promise<boolean> {
        const keys = new OrdersKeys(this.app, intent)

        if (initialization) {
            this.scope.onStatusChanged = this.action(this.onStatusChanged)
            this.scope.onNextPage = this.action(this.onNextPage)
        }

        this.parentSlot = keys.parentSlot      // every trip: the slot is decided above
        this.parentSlot(this.scope)            // the screen shows up right away

        // What the address asks for goes into the SCOPE: it is what the view shows, what
        // publishParameters writes back, and what a failed flip puts back (rule 18).
        this.scope.status = keys.status
        this.scope.page = keys.page

        // The load waits for the commit and then runs in PARALLEL: the flip ends here, and
        // a flip that fails never starts it. Nothing below this screen depends on it;
        // waiting would keep the trip open (rule 15 of the skill).
        this.afterCommit(() => this.load())
        return true
    }

    public override publishParameters(intent: FlipIntent): void {
        const keys = new OrdersKeys(this.app, intent)
        keys.status = this.scope.status
        keys.page = this.scope.page
    }

    protected async onStatusChanged(status: OrderStatus | undefined) {
        this.scope.status = status
        this.scope.page = 1
        await this.load()
        this.updateHistory()                  // same place: state + updateHistory, no flip
    }

    protected async onNextPage() {
        this.scope.page = this.scope.page + 1
        await this.load()
        this.updateHistory()
    }

    private async load() {
        const token = ++this.pending          // the late response of an earlier load stays silent
        const { status, page } = this.scope
        this.scope.loading = true
        try {
            const result = await api.fetchOrders(status, page)
            if (token !== this.pending) return     // lost the race: stays silent
            this.scope.rows = result.items.map((item) => this.buildRow(item))
            this.scope.pageCount = result.pageCount
        } finally {
            if (token === this.pending) this.scope.loading = false
        }
    }

    private buildRow(item: Order): OrderRowScope {
        const row = new OrderRowScope()
        row.id = item.id
        row.customer = item.customer
        row.total = formatMoney(item.total)
        row.onOpen = this.action(async () => {
            const keys = new OrderDetailKeys(this.app)  // starts from the state: the list comes back filtered
            keys.orderId = item.id
            keys.row = item                             // attribute: does not go into the URL
            await keys.flip()
        })
        row.update = this.update                         // child scope joins the parent's cycle
        return row
    }
}
```

A child scope created by the presenter gets `row.update = this.update`; otherwise changing one
of its fields does not schedule a redraw.

## 4. The view and the registration

**Solid** (`wdc-cube-solid`): the view is a function of the scope and nothing else. Reading a
field is already reading a signal.

```tsx
export function OrdersView(props: ViewProps<OrdersScope>): JSX.Element {
    return (
        <section aria-busy={props.scope.loading}>
            <For each={props.scope.rows}>
                {(row) => <button onClick={() => void row.onOpen()}>{row.customer} · {row.total}</button>}
            </For>
            <button onClick={() => void props.scope.onNextPage()}>Next</button>
        </section>
    )
}
```

`useSolidScopes()` must run **before any scope exists** (import an
`instrumentation.ts` as the first line of `main.tsx`); calling it later throws. The root is
wired by hand: `const scope = bindScope(presenter.scope)` in the root component's body, then
`<RootView scope={scope} />`. `ObservableArray` needs a spread in
`<For each={[...props.scope.items]}>`. `wdc-cube-solid` 1.6+ is for SolidJS 2 (1.5.x for
Solid 1.9): a field reads back at once, the DOM follows on Solid's flush, so a view test calls
`flush()` from `solid-js` before asserting.

**React** (`wdc-cube-react`): the view is a class over `FCClass`, exported with
`classToFComponent`. Handlers stay stable without `useCallback`.

```tsx
class OrdersViewClass extends FCClass<{ scope: OrdersScope } & IViewProps> {
    private readonly onNext = () => void this.scope.onNextPage()
    render() {
        return <button onClick={this.onNext}>Next</button>
    }
}
export const OrdersView = classToFComponent(OrdersViewClass)
```

A controlled input in React loses keystrokes (the scope updates asynchronously): use `defaultValue` +
`onAfterRender` that only writes to the DOM when the two disagree.

**Registration** (any binding): per module, aggregated into a catalog called at startup.

```ts
// renderer/modules/orders/index.ts
export function registerViews(rv: typeof ViewFactory.register) {
    rv(OrdersScope, OrdersView)
}
```

The slot draws whatever is in it: `<ViewSlot scope={props.scope.body} />`.

## 5. Dialog as a place

The parent offers `dialogSlot`; the child publishes into it and **clears it on the way out**.

```ts
export class OrderDetailPresenter extends CubePresenter<RootPresenter, OrderDetailScope> {
    private dialogSlot: ScopeSlot = NOOP_VOID

    public override release() {
        this.dialogSlot(undefined)    // otherwise the dialog stays drawn after leaving the path
        super.release()
    }

    public override async applyParameters(intent: FlipIntent, initialization: boolean) {
        const keys = new OrderDetailKeys(this.app, intent)
        if (initialization) {
            this.scope.onClose = this.action(this.onClose)
        }
        this.dialogSlot = keys.dialogSlot      // every trip, like any slot
        this.dialogSlot(this.scope)
        // uses keys.row if it came from a click; fetches by keys.orderId if it came from a pasted link
        return true
    }

    protected async onClose() {
        await new OrdersKeys(this.app).flip()  // back to the list as it was
    }
}
```

On a cold start (a link pasted straight into the dialog) there is no "where it came back from":
closing lands on the logical parent, not on `lastPlace`. The tutorial uses `this.app.hasNavigated`
to tell the two apart.

## 6. CONCEPT place

For when two sibling screens share state (list and detail need the same filter, so that
Back lands on the filtered list). The concept is the common parent, it **does not draw**, and
it is the OWNER of the parameters. List and detail stay siblings, and opening the detail does
not keep alive a list that is not showing.

```ts
export class OrdersConceptPresenter extends CubePresenter<RootPresenter, ConceptScope> {
    private at: OrdersWhere = { page: 1 }

    public override async applyParameters(intent: FlipIntent, initialization: boolean, last?: boolean) {
        const keys = new OrdersKeys(this.app, intent)
        keys.concept = this                      // attribute: the children find the owner through here
        this.at = { status: keys.status, page: keys.page }

        if (last) {
            // Stopping at the concept is not a state: go to the default composition.
            // `redirect`, not new keys from the state: this presenter has not been committed yet.
            await this.app.flipToIntent(intent.redirect(OrderListKeys.place))
            return false
        }
        return true
    }

    public override publishParameters(intent: FlipIntent) {
        const keys = new OrdersKeys(this.app, intent)
        keys.status = this.at.status
        keys.page = this.at.page
    }

    public moveTo(where: OrdersWhere) { this.at = where }
}
```

The list does NOT have `publishParameters` (it would be a second owner): it changes the state,
hands it back to the concept with `concept.moveTo(...)`, and only then calls `updateHistory()`.

**When to use a concept or to nest**: does the subject have a landing point? If the screens
replace each other and none of them is "the place", it is a concept and they stay siblings. If one
screen never leaves the stage (the list under the edit and confirm dialogs), it IS the landing,
it has a view, and whatever comes on top is its child.

## 7. GUARD presenter

```ts
public override async applyParameters(intent: FlipIntent, initialization: boolean, last?: boolean) {
    const keys = new HubKeys(this.app, intent)
    keys.owner = this                    // the screens inside find the guard through here

    if (!this.app.session) {
        // Keys from the state in the middle of the flip, and that is correct: what matters from the
        // intent in transit goes EXPLICITLY into `next`, and sign-in returns the person there later.
        await new SignInKeys(this.app).withNext(intent).flip()
        return false                     // stops the walk
    }
    if (last) {
        // The branch on its own is not a screen. Redirect WITH the intent in transit, otherwise
        // what the link brought (the company, a filter) is lost.
        await this.app.flipToIntent(intent.redirect(this.landingPlace()))
        return false
    }
    // not the leaf: take on visual parenthood and offer the slot to whoever comes inside
    keys.parentSlot = this.bodySlot
    return true
}

/** Called at the start of each screen's `applyParameters`, BEFORE any network request. */
public async allowEntry(section: Section, intent: FlipIntent): Promise<boolean> {
    if (this.allows(section)) return true
    // Refuses on behalf of the screen, mid-flip: redirects with the intent the screen passed in.
    await this.app.flipToIntent(intent.redirect(this.landingPlace()))
    return false
}

// in the screen:
if (!(await keys.owner?.allowEntry('orders', intent))) return false
```

Whatever is OUTSIDE the guarded branch is public by construction: there is no written exception.

## 8. GENERIC presenter

The same screen at two points of the tree (a detail reached from two different lists,
each one seen by a different kind of user). The framework already allows it: two places whose factories build
the same presenter class are two instances.
What it does not give you: the presenter does not receive its own place, and `applyParameters` receives the
DESTINATION intent. That is why:

1. **The generic module declares the contract and imports no mount at all.**

```ts
export interface DetailKeys { recordId: Id | undefined; parentSlot: ScopeSlot }

export type DetailMount = {
    readonly section: string
    keys(app: RootPresenter, intent: FlipIntent): DetailKeys
    back(app: RootPresenter): Promise<void>
}

export abstract class DetailPresenter extends CubePresenter<RootPresenter, DetailScope> {
    protected abstract get mount(): DetailMount     // GETTER: exists before the base constructor
}
```

2. **Each mount lives in the folder of whoever hosts it** (`<list>/detail/`), extends the base
   and returns the descriptor from the getter.
3. **Each mount's keys extend the list's keys, declare the mount's place
   (`static readonly place = ListKeys.place.child('detail', factory)`, the factory building
   that mount's subclass) and prove the contract with `implements`.** Removing a parameter
   from a mount breaks the build.

`mount` is an abstract getter, never a field or a factory: a subclass field only exists after the
base constructor (`undefined` inside it), and a factory that reads a subclass field freezes
`undefined` forever.

The rule that keeps this valid: **no mount may be an ancestor of the other**. Being exclusive,
only one is alive, and both can publish the same names without creating two owners - the name
belongs to the CLASS that publishes it.

## 9. Child presenters: segments of the view

The cube composes the skeleton (the places). Inside the view of a presenter that is on a face,
each visual segment can have its own presenter: a tab, a panel stacked on
demand, a filter bar, a selector. The child always has at least one scope - looking after a
segment is why it exists - and the one who governs it is the OWNER:

- the owner creates the child, and decides when it is discarded;
- the owner delegates to the child its share of `applyParameters` and `publishParameters`;
- which child is active, and in what order, is a PARAMETER of the owner. It never becomes a path:
  switching tabs or opening a panel does not switch faces.

### The base class: `ChildPresenter<Owner, Scope>`

A child extends `ChildPresenter` and passes its owner and its scope to `super`. What a child
written by hand had to repeat - and broke silently when it forgot - the base does:

| The child...                                                  | Written by hand, it was...                         | Forgotten, it...                         |
| ------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------- |
| redraws its scope in the owner's cycle                        | `scope.update = owner.update`                      | does not redraw                          |
| guards an action with `this.action(this.onX)`                 | `owner.action(this.onX.bind(this))`               | loses the turn and the error reporting   |
| hands over answers with `this.deliver(...)`                   | `owner.deliver(...)`, plus a check of `isReleased` | writes on a screen that is gone          |
| has `afterCommit`, `alert`, `unexpected`, `updateHistory`     | the owner's, called through a field                | -                                        |
| is released along with its owner                              | a loop in the owner's `release()`                  | keeps its timer or request running       |
| is released by the undo of a failed flip that created it      | not done                                           | survives a composition that never was    |

`isReleased` is true once the child - or its owner - is released, and its actions and answers are
dropped from then on. A child can own children of its own: it is an owner too. `owner` gives the
owner, typed, for what is the owner's (`this.owner.app`, `this.owner.flip(...)`).

```ts
export class FilterPresenter extends ChildPresenter<ReportPresenter, FilterScope> {
    public constructor(owner: ReportPresenter, private readonly host: FilterHost) {
        super(owner, owner.scope.filter)                  // the scope the owner's scope built
        this.scope.onToggle = this.action(this.onToggle)  // bound to the child, in the owner's turns
        this.scope.onClear = this.action(this.onClear)
    }

    public show(selection: Selection) { ... }             // the owner draws the state it owns

    protected async onToggle(option: Option) {
        if (this.limitReached(option)) {
            this.alert('warning', 'Filters', 'Too many options')
            return
        }
        await this.host.change(toggle(this.host.selection(), option))
    }
}
```

#### Where the child's scope comes from

Both forms work with the same base; what decides is how long the segment lives.

- **Built by the owner's scope, as a `readonly` field - for a segment that lives as long as the
  screen** (a filter bar, a search box, an export button). Recommended whenever it fits:
  the scope exists from the screen's first drawing, the view binds to it once, and the field is
  never replaced - so nothing about it goes through the journal, and there is no assignment of
  an `@observe()` for a redraw to trip over (see the precautions in 9.4).

  ```ts
  @Observable
  export class ReportScope extends Scope {
      readonly filter = new FilterScope()     // created with the screen, never replaced
      readonly search = new SearchScope()
      @observe() rows: RowScope[] = []
  }

  // in the owner
  private readonly filter = new FilterPresenter(this, this.filterHost)
  ```

- **Built by the child - for children that come and go** (tabs, panels stacked on demand). The
  child creates it (`super(owner, new ItemsTabScope())`) and the owner publishes it in an
  `@observe()` field of its own scope (`this.scope.tabBody = tab.scope`). That field changes with
  the flip, so a flip that fails puts back what was on screen.

A scope that has to exist before its child, so that the view can bind early, is the first form;
one whose existence depends on a parameter is the second.

### 9.1 The child's contract, when it has an identity of its own

```ts
/** What a segment's presenter offers its owner. */
export interface SegmentPresenter<S extends Scope, K> {
    readonly scope: S
    /** Establishes or re-establishes the segment's state from the intent. */
    applyParameters(keys: K, initialization: boolean): Promise<void>
    /** Writes the segment's minimal identity. */
    publishParameters(keys: K): void
    /** Releases whatever needs special handling (timer, subscription, request). */
    release(): void
}

export class ItemsTabPresenter
    extends ChildPresenter<OrderPresenter, ItemsTabScope>
    implements SegmentPresenter<ItemsTabScope, OrderKeys>
{
    public constructor(owner: OrderPresenter) {
        super(owner, new ItemsTabScope())
    }
    ...
}
```

- The child receives the **owner's keys**, not a raw intent. The segment's parameters are
  declared in that keys' local table, with its prefix. For the "one name, one owner" rule,
  the one who publishes is the owner: the child only fills in its own part.
- If the same kind of segment can appear twice at the same time, its parameters
  need a discriminator (the instance id in the name, or a composite parameter), otherwise
  both instances write to the same name.
- Which children are alive, and which is active, is state a flip changes, so it follows
  rule 18 of the skill: the owner keeps it where a failed flip puts it back
  (`Scope.property(this.scope, ...)`, replaced and never changed in place), and a child
  that leaves is released only once the flip commits (`this.afterCommit(() =>
  child.release())`). A failed flip then finds every child it had, alive; and a child it
  created, `ChildPresenter` releases through the journal.

### 9.2 Tabs: one child per tab

```ts
type Tab = 'summary' | 'items' | 'history'

export class OrderPresenter extends CubePresenter<RootPresenter, OrderScope> {
    // Journaled, so a failed flip puts back which tabs were alive (rule 18 of the skill).
    private readonly tabs = Scope.property(this.scope, new Map<Tab, SegmentPresenter<Scope, OrderKeys>>())

    public override async applyParameters(intent: FlipIntent, initialization: boolean) {
        const keys = new OrderKeys(this.app, intent)
        if (initialization) {
            this.scope.onSelectTab = this.action(this.onSelectTab)
        }
        this.parentSlot = keys.parentSlot
        this.parentSlot(this.scope)

        await this.activate(keys.tab, keys)          // `tab` is a parameter of the owner, guarded
        return true
    }

    public override publishParameters(intent: FlipIntent) {
        const keys = new OrderKeys(this.app, intent)
        keys.tab = this.scope.activeTab
        this.tabs().get(this.scope.activeTab)?.publishParameters(keys)
    }

    // No release() override for the tabs: a ChildPresenter is released with its owner.

    protected async onSelectTab(tab: Tab) {
        await this.activate(tab, new OrderKeys(this.app))  // same place: no flip
        this.updateHistory()                               // the identity changed
    }

    private async activate(tab: Tab, keys: OrderKeys) {
        const tabs = new Map(this.tabs())                 // replaced, never changed in place
        let presenter = tabs.get(tab)
        const created = !presenter
        if (!presenter) {
            presenter = this.createTab(tab)                 // new ItemsTabPresenter(this)
            tabs.set(tab, presenter)
        }

        // "One alive at a time" policy. For "all alive", simply do not release.
        // The ones that leave are released once the flip commits: a flip that fails puts
        // the map back and still finds them alive. Outside a flip, at once.
        for (const [id, other] of tabs) {
            if (id !== tab) {
                tabs.delete(id)
                this.afterCommit(() => other.release())
            }
        }

        this.tabs(tabs)
        this.scope.activeTab = tab
        await presenter.applyParameters(keys, created)
        this.scope.tabBody = presenter.scope               // the view draws it with <ViewSlot>
    }
}
```

The choice between keeping one tab alive at a time or all of them belongs to the owner, and it changes two things:

- **memory and network** - all alive preserves each tab's state when you come back to it, at the cost
  of keeping everything loaded;
- **identity** - with all alive, decide whether only the active one publishes (an F5 rebuilds the
  open tab, and the others go back to the default) or whether all of them publish (the F5 rebuilds each tab as
  it was). It is the same quality criterion that decides any transient state.

### 9.3 Segments stacked on demand

Panels opened one on top of the other, in order, as the reader asks for them. The owner keeps the LIST
of instantiated children, and the identity is which ones are open and in what order.

```ts
// ?panels=sales,stock,returns
// Journaled, so a failed flip puts the stack back (rule 18 of the skill).
private readonly stack = Scope.property(
    this.scope,
    [] as { id: PanelId; presenter: SegmentPresenter<PanelScope, DashKeys> }[]
)

private async arrange(wanted: PanelId[], keys: DashKeys) {
    // The ones that left are released once the flip commits: a flip that fails still
    // finds them alive.
    for (const item of this.stack()) {
        if (!wanted.includes(item.id)) this.afterCommit(() => item.presenter.release())
    }

    // Reuse the ones that stayed, create the ones that came in, in the requested order.
    const next = wanted.map((id) => {
        const kept = this.stack().find((item) => item.id === id)
        return { id, presenter: kept?.presenter ?? this.createPanel(id), created: !kept }
    })
    this.stack(next.map(({ id, presenter }) => ({ id, presenter })))

    for (const item of next) await item.presenter.applyParameters(keys, item.created)
    this.scope.panels = this.stack().map((item) => item.presenter.scope)
}

public override publishParameters(intent: FlipIntent) {
    const keys = new DashKeys(this.app, intent)
    keys.panels = this.stack().map((item) => item.id)     // which ones and in what order
    for (const item of this.stack()) item.presenter.publishParameters(keys)
}
```

The list that arrives through the URL goes through a guard in the keys like any parameter: only known
ids, no repeats (or with a discriminator, if repeating is allowed), with a cap.

### 9.4 The minimal form: a component with no identity of its own

When all of the segment's state derives from the owner, the child does not even need the contract
from 9.1: it exposes the scope, shows what the owner hands it, and tells the owner what the user
did. This is the case for selectors hosted by several screens (`components/`), and for the
segments of one screen whose state is the screen's (the filter bar of the example above).

```ts
/** What the host does with a period the user picked. */
export interface PeriodHost {
    change(period: Period): Promise<void>
}

export class PeriodSelectorPresenter extends ChildPresenter<IChildOwner, PeriodScope> {
    public constructor(owner: IChildOwner, scope: PeriodScope, private readonly host: PeriodHost) {
        super(owner, scope)                          // redraws in the cycle of whoever hosts it
        this.scope.onPick = this.action(this.onPick)
    }

    public show(period: Period) {
        this.scope.label = describe(period)          // the same value twice: no redraw
    }

    protected async onPick(period: Period) {
        await this.host.change(period)
    }
}

// in the owner's scope
readonly period = new PeriodScope()

// in the owner
private readonly period = new PeriodSelectorPresenter(this, this.scope.period, {
    change: async (p) => {
        this.period.show(p)
        await this.apply(p)
    }
})
```

The period is the OWNER's state: it reads it in `applyParameters`, publishes it in
`publishParameters` and calls `show()` for the selector to draw. If the selector ever gains
state of its own that must survive an F5, it moves on to implementing the contract from 9.1.

A hosted component types its owner as `IChildOwner` - any presenter that can own children -
and states what it needs from the screen in an interface of its own (`PeriodHost`), instead of
importing the screens that host it.

Two precautions that apply to any child:

- Hand the child's scope to the owner once per instance. Reassigning it on every redraw is
  writing to an `@observe()` inside the update cycle that very write triggered - in Solid
  this has already brought the screen down with `Maximum call stack size exceeded`. For the same reason, `show()`
  with what is already on screen must be a no-op. The scope built by the owner's scope as a
  `readonly` field rules the first half out.
- Do not call it "panel": the panel is the visualization; the class is `XxxPresenter` and the view `v-xxx`.

**Where it lives:** a general-purpose child, hosted by several screens, goes in `components/`;
a child dedicated to one module (the tabs in 9.2, the panels in 9.3) goes in the module's folder.

## 10. Testing without a DOM

```ts
const history = new TestHistoryManager('/orders?status=paid&page=2')   // cold start
const app = new RootPresenter(history)
await app.kickStart(RootKeys.place)
await settle()

const scope = app.scope.body as OrdersScope
expect(scope.rows).toHaveLength(3)

await scope.rows[0].onOpen()
await settle()
expect(history.token).toContain('/orders/detail')
expect(history.token).toContain('status=paid')     // the list traveled along
```

- `presenterOf(app, place)` gives the mounted presenter, typed, failing loudly if there is none.
- Actions swallow exceptions: wrap the app's `unexpected` in the setup so the test fails loudly.
- Browser storage is not the DOM: a `localStorage` test double on `globalThis` makes
  what the presentation remembers testable.
- With a codec, `history.token` stays readable; `encodedToken` is what traveled.

## 11. A list that updates in place (and the path that does not reload)

The view binds to the scope OBJECT (see "The identity of what is on screen" in SKILL.md).
A list that builds new rows on every load makes the view redo all of them, and the screen
flickers. The fix has two halves: reuse the row with the same identity, and do not
reload when nothing changed.

### 11.1 The utility

```ts
/** Reuses, for each item, the row with the SAME identity that is already on screen. */
export function reuseRows<Row extends { identity?: unknown }, Item>(
    current: readonly Row[] | undefined,
    items: readonly Item[],
    keyOf: (item: Item) => unknown,
    build: (item: Item, reuse: Row | undefined) => Row
): Row[] {
    const before = new Map<string, Row>()
    for (const row of current ?? []) {
        before.set(String(row.identity), row)
    }
    return items.map((item) => build(item, before.get(String(keyOf(item)))))
}
```

It lives in a shared place in the presentation (it belongs to no screen), and it imports nothing from the
framework: it only needs each row's `identity`.

### 11.2 The builder receives the old row

```ts
// in the presenter
this.scope.rows = reuseRows(this.scope.rows, orders, (order) => order.id, (order, reuse) =>
    this.rowOf(order, reuse)
)

private rowOf(order: Order, reuse?: OrderRowScope): OrderRowScope {
    const scope = reuse ?? new OrderRowScope()
    scope.identity = order.id
    scope.customer = order.customer           // ALL fields, always
    scope.total = formatMoney(order.total)
    scope.onOpen = this.action(this.onOpen.bind(this, order.id))
    scope.update = this.update
    return scope
}
```

Three precautions, and all three break silently:

- **Every field is rewritten.** A field that the builder only fills in "when there is one" keeps the
  value from the previous load. Reset to empty before filling in:

  ```ts
  function cellOf(item: Item, columnId: number, reuse?: CellScope): CellScope {
      const scope = reuse ?? new CellScope()
      scope.identity = columnId
      scope.value = '-'                 // empty FIRST
      scope.statusColor = undefined
      const found = item.values.find((value) => value.columnId === columnId)
      if (found) {
          scope.value = format(found)
          scope.statusColor = toneOf(found)
      }
      return scope
  }
  ```

- **Nested scopes are reused too.** The cells of a reused row are
  looked up in the old row by their own identity (`reuse?.cells.find(...)`). Recreating only
  the cells keeps the row and still redraws its whole content.
- **Two rows of different kinds can have the same identity** (a month and the first
  day of that month, both with the same date). The field that one kind has and the other does not - an
  open action - is explicitly cleared in the builder that does not use it.

A scope that contains the list (a whole table per tab) follows the same rule: reuse
the table's scope when it is the same tab, instead of creating another one on every load.

### 11.3 The path that does not reload

```ts
private loadedFor?: string   // which context the list in hand belongs to

public override async applyParameters(intent: FlipIntent, initialization: boolean) {
    const keys = new OrdersKeys(this.app, intent)
    // ... slots, actions, parentSlot(this.scope)

    const target: Where = { tab: keys.tab, customerId: keys.customerId }

    // The SAME context as the list in hand: just follow what changed in the address. Opening and
    // closing a child dialog goes through here, and reloading would make the list flicker.
    if (this.loadedFor === String(target.customerId ?? '')) {
        this.at = target
        this.showTab(target)
        return true
    }

    void this.moveTo(target)   // load in parallel, with a token (rule 15)
    return true
}

private async moveTo(target: Where) {
    this.at = target
    this.loadedFor = undefined               // until the response arrives, there is no valid list
    const token = ++this.pending
    const orders = await api.fetchOrders(target.customerId)
    if (token !== this.pending) return
    this.loadedFor = String(target.customerId ?? '')
    this.scope.rows = reuseRows(this.scope.rows, orders, (o) => o.id, (o, reuse) => this.rowOf(o, reuse))
}

/** Whoever CHANGED the data gives notice. The edit dialog calls it after saving. */
public async refresh() {
    await this.moveTo(this.at)
}
```

In the child dialog, **cancel does not notify** - it only closes. Save notifies and then closes.

### 11.4 In the view: "loading" does not cover a quick reload

Even with the rows in place, a "loading" veil drawn on every load flickers over
them. It shows up only if the load goes past a threshold (a few hundred milliseconds),
and in the theme's surface color, not in a fixed color. This belongs to the view, not to the presentation:
the scope says `loading`, and the view decides how and when to show it.

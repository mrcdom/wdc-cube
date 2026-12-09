# wdc-cube

The core of the [Cube architecture](https://github.com/mrcdom/wdc-cube-typescript/blob/master/docs/architecture.md): places,
intents, presenters, scopes, actions and the update pipeline.

It has no view technology in it, and no dependency on one. A binding package
supplies that — [`wdc-cube-react`](https://github.com/mrcdom/wdc-cube-typescript/tree/master/libs/cube-react#readme),
[`wdc-cube-angular`](https://github.com/mrcdom/wdc-cube-typescript/tree/master/libs/cube-angular#readme),
[`wdc-cube-webc`](https://github.com/mrcdom/wdc-cube-typescript/tree/master/libs/cube-webc#readme),
[`wdc-cube-solid`](https://github.com/mrcdom/wdc-cube-typescript/tree/master/libs/cube-solid#readme), or none at all when a test
drives the presenters directly with [`wdc-cube-test`](https://github.com/mrcdom/wdc-cube-typescript/tree/master/libs/cube-test#readme).

The architecture document explains how the pieces fit and is the place to start.
This one is about the package: what it exports, and the few things worth knowing
before reaching for them.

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
## The shape of an application

```ts
class TodoKeys extends RootKeys {
    static readonly place = RootKeys.place.child('todos', async (app: RootPresenter) => {
        const { TodoPresenter } = await import('./todo.presenter')
        return new TodoPresenter(app)
    })
}

class TodoPresenter extends CubePresenter<RootPresenter, TodoScope> {
    public override async applyParameters(intent: FlipIntent, initialization: boolean) {
        const keys = new TodoKeys(this.app, intent)

        if (initialization) {
            this.scope.actions.onClear = this.action(this.onClear)
        }

        keys.parentSlot(this.scope)
        return true
    }
}
```

A presenter owns a scope and publishes it into the slot its parent offered.
Navigation is a `FlipIntent` aimed at a `Place`; the address bar is derived from
whatever state the presenters publish back, which is what makes deep links,
reload and back/forward work without anyone handling them.

Places are declared by the keys classes — subclasses of `CubeKeys` — each from the
place of the keys it extends (`RootKeys` holds `Place.ROOT`), with `Place.child`
and a factory for the presenter that owns it. The factory imports the presenter
dynamically, because a presenter imports the keys of its children and those extend
its own keys. The application presenter lists the places an address may name with
`setPlaces([...])` and starts with `kickStart(RootKeys.place)`; going somewhere is
`await new TodoKeys(app).flip()`.

## What is worth knowing

**Updates are batched, not immediate.** `update()` marks a scope; `CallbackManager`
flushes about sixteen milliseconds later, and only then does a view hear about
it. Code that reads a scope straight after changing it reads it mid-flight. In a
test, `settle()` from `wdc-cube-test` drains that queue instead of guessing at
the timer.

**A base update and a nested one are different things.** `update()` with no
argument marks the presenter's own scope; `update(childScope)` marks one below
it. Both are recorded, even together — a view that only refreshes what it was
told about needs the nested ones, and a view that redraws whole subtrees ignores
the extra notification harmlessly. `ScopeUpdateManager#hint()` is how a presenter
tells the manager that a large list is better redrawn at its parent than item by
item.

**Actions are guarded, and swallow what they throw.** `this.action(fn)` wraps a
method so it catches, reports through `unexpected()`, updates the scope and
publishes history when it finishes. That means an action never rejects into its
caller — convenient in a view, and a trap in a test, which should watch
`unexpected` if it wants failures to be loud. The report names the method; a
lambda, which has no name, takes one as the second argument
(`this.action(() => ..., 'onReset')`). `@action()` is the older decorator
form of the same thing and still works.

**Observed fields mark the scope for you.** `@Observable` on a scope class turns
every `@observe()` field into an accessor that calls `update()` when the value
actually changes — assigning the same value again does nothing. `ObservableArray`
reports its own mutations the same way. So a presenter usually does not call
`update()` by hand; it does so for state the decorators cannot see, such as a
field it deliberately left plain. `@Observable` returns a subclass, which is why
an instance introspects as `ObservableTodoScope` rather than `TodoScope` —
`instanceof` still holds. A chain of scope classes can carry `@Observable` at
every level, an abstract base included: each level instruments the fields it
declares.

**A failed flip comes back exactly.** When a flip fails, the promise rejects with
the failure and the composition is what it was before: nothing the attempt did
can be seen, and whoever asked decides where else to go. The way back runs no
presenter code — no `applyParameters`, so no guard, request or redirect at the
moment something has just gone wrong. Instead, every observed value the flip
changed (`@observe()` fields, `Scope.property`, `ObservableArray`) is recorded as
it changes and put back, and the presenters the attempt created are released.
A redirect runs inside the same flip, so a failure after one goes back to before
the first.

That puts three things on the presenter. What `applyParameters` changes in a
presenter that stays on the path belongs in its scope, not in a private field —
`Scope.property(this.scope, initial)` keeps control state the view never reads,
journaled. What a failure could not take back — starting a timer, subscribing, a
request whose answer would land on a composition that never came to be — goes
through `this.afterCommit(effect)`, which runs once the flip commits, never if it
fails, and at once when no flip is running. And what the user types, mirrored
into a scope by a view handler, is written inside `untracked(() => …)`: a write
made while a flip runs cannot be told from the flip's own, so it would be taken
back with it. A notice for the user is `@observe({ kept: true })`, which a failed
flip leaves as set. `UndoProbe`, in `wdc-cube-test`, checks all of this in any
test that navigates.

**What comes from outside runs one turn at a time.** A guarded action, a move in
the history and an answer handed over with `this.deliver(answer, apply, fail?)`
each take a turn, in the order they arrived; with nothing running, a turn starts
at once and synchronously, as an action always has. A flip runs inside the turn
that asked for it, and what arrives meanwhile waits for it to land. An action or
an answer whose presenter the flip released is dropped when its turn comes. So
nothing from outside writes in the middle of a flip. The one thing this asks of a
presenter is that an action never await another action or a `deliver`: the other
waits for the turn to end, and the turn waits for it. JavaScript cannot tell
which code a call came from, so this is a rule rather than a check, and a turn
that runs long with others waiting is reported.

**A segment of a screen can have a presenter of its own.** A tab, a filter bar or
a selector extends `ChildPresenter<Owner, Scope>`, with no place: the presenter on
the face creates it and hands it its part of the work. The base binds the child's
scope to the owner's redraw cycle; gives it `action`, `deliver` and `afterCommit`
that take turns like the owner's and are dropped once either is released; sends
`alert` and `unexpected` to the owner; and releases the child along with the
owner — or when the failed flip that created it is undone. The child's scope can
be a `readonly` field of the owner's scope, built with the screen, or built by
the child and published by the owner.

**`ScopeUtils.bind(scope, source)`** wires every action-shaped name on a scope
(`onSomething`) to the method of that name on the source, binding it, and warns
for any it cannot find. It is the bulk alternative to assigning each action in
`applyParameters`.

**What travels in the address can be changed, once.** `HistoryManager.codec`
takes a `HistoryCodec` — three members: a parameter name, `encode`, `decode` —
and the whole query leaves as that one parameter. The path is never touched: a
place has to be resolved before any key exists, because a guard needs to know
where the reader was going in order to send them to the door and back.

Nothing above the history manager knows it exists. `FlipIntent`, `Application`,
every presenter and every keys class are untouched, and `location` always reads
back plain text — which is a rule rather than a convenience, because the
framework decides *"did the address change?"* by comparing strings, and a codec
is allowed to produce a different envelope for the same state every time.

A query without the envelope parameter is handed back as it came, so adoption is
an address at a time rather than a migration and an old bookmark still opens. A
payload that cannot be read is reported through `Logger` and discarded, and the
place opens in its default state — the least surprising thing for a link that has
aged past its key.

**Registries do not collide.** `createViewRegistry(name)` builds a store keyed by
a private symbol, so `wdc-cube-react`, `wdc-cube-angular`, `wdc-cube-webc` and
`wdc-cube-solid` can each register a
view for the same scope class without seeing each other. That is what lets one
set of presenters drive two applications at once.

## Sealing the address

`wdc-cube/codec` is a working implementation: AES-SIV over the query, deflate
when deflate helps, base64url on the wire, in an envelope carrying a version
byte and a flags byte.

```bash
pnpm add @noble/ciphers fflate
```

They are **optional peer dependencies**, which is the whole reason this is a
subpath rather than part of the main entry point. An application that never
seals an address never downloads a cipher — and one that does declares the two
itself, so it controls the versions.

```ts
import { createHistoryCodec } from 'wdc-cube/codec'

historyManager.codec = createHistoryCodec(keyFromServer)
```

The key is 32 bytes, as a `Uint8Array` or as the 43 base64url characters that
carry them — the second form because that is how a key arrives, and every
application otherwise writes the same decoder and reaches for `atob`, which
spells two of base64url's characters differently.

**This package does not produce, derive, transport or store a key.** Where it
comes from is the application's question. A constant in the bundle is
obfuscation rather than secrecy — whoever downloads the application has it — and
a real deployment derives one per user on the server, handing it over at
sign-in.

### Deterministic, and why that is the point

The same state gives the same address, every time, so copying a link twice gives
the same string. That is what AES-SIV buys and a random nonce would not.

It is not the same requirement as *durability* — an address produced today still
opening in six months — which needs only a stable key. The two get confused, and
fixing the nonce of plain AES-GCM to get determinism would be catastrophic
rather than economical: two messages under one nonce give away their XOR, and
also solve for the subkey that forges tags.

Stability holds **within a key version**. Rotating changes every address the
codec produces, which is inherent: a new key is a new cipher.

### Rotating a key without breaking every saved link

The version byte selects the key to open with, so old addresses keep working for
as long as their key is still offered:

```ts
historyManager.codec = createHistoryCodec({
    current: { version: 2, key: newKey },
    previous: [{ version: 1, key: oldKey }]
})
```

An address sealed under v1 opens, and the next time the application publishes it
the address is resealed under v2 — so links in a reader's own history migrate as
they are used. A link somebody copied elsewhere migrates never, which is what
decides how long a version stays on `previous`. Drop it, and addresses under it
fail cleanly rather than decrypting to nonsense.

`createHistoryCodec(key)` is the same thing with version 1 implied.

### Two regimes, and changing between them

An application with a public area and a signed-in one has two: a key fixed in
the bundle, and a key per user. Swapping is an assignment, and the address has
to be republished under the new one:

```ts
historyManager.codec = createHistoryCodec(keyForThisUser)
app.updateHistory()
```

`updateHistory` is what rebuilds the address from every live presenter, so the
current one is resealed rather than left behind. The framework notices the
change even though the state did not move — it asks whether there *is* an
envelope, which is stable for a codec that never repeats one.

Pressing Back onto an address sealed under the codec that was just replaced
gives `undefined` from `decode`, and the place opens in its default state,
reported once through `Logger`. That is the intended behaviour: the reader
signed out, and the address was theirs.

Removing the codec entirely is the quieter case, and worth knowing. The envelope
name belongs to the codec, so with none installed the framework cannot tell an
envelope from any other parameter — it hands `_e=…` through as-is, the place
opens with its parameters absent, and nothing is logged because nothing failed.
Whatever guards a place already has are what report it, which is an argument for
having them.

**Install the codec before the application reads the address.** `kickStart`
reads `historyManager.location` on its first line, so a codec installed after it
is installed too late — the sealed query arrives as one meaningless parameter.
If the key has to survive a refresh, `sessionStorage` is where it goes;
`localStorage` outlives the browser and, on a shared machine, hands the next
person the key.

### What sealing an address does not do

It is **not authorisation, and not a substitute for validating on arrival**. A
legitimate link from three months ago can still carry `page=999999` for a list
that has since shrunk, or an id for a record the reader may no longer see.
Sealing proves an address came from the application; it does not make its
contents true, and every parameter still needs checking where it is read.

What determinism does leak is **equality**: someone reading the browser history
can tell the reader returned to the same state, without knowing which. The path
and the timestamp are already in the clear, so the increment is small.

## Exports

| Group | What |
| --- | --- |
| Navigation | `Place`, `CubeKeys`, `FlipIntent`, `HistoryManager`, `PageHistoryManager`, `HistoryCodec` |
| Presenters | `Presenter`, `CubePresenter`, `ChildPresenter`, `ApplicationPresenter`, `Application` |
| Scopes | `Scope`, `ObservableArray`, `ScopeUtils`, `@Observable`, `@observe` |
| Updates | `CallbackManager`, `ScopeUpdateManager` |
| Views | `createViewRegistry`, `ScopeSlot` |
| Utilities | `Logger`, `SingletonServices`, `ReflectionUtils`, the `NOOP_*` constants |
| Types | `IPresenter`, `ICubePresenter`, `IChildOwner`, `IUpdateManager`, `AlertSeverity`, `IScope` |

**Deprecated, kept for existing applications:** `CubeBuilder` (`build`,
`lazyBuild`), `Place.creator` and `Place.UNKNOWN` — the route table and the
`Places` table it filled. A keys class declaring `static readonly place =
Parent.place.child(segment, factory)` replaces all three, and `setPlaces` takes
the list of those places.

`wdc-cube/codec` is a separate entry point: `createHistoryCodec`, and the
`HistoryKey`, `HistoryKeyVersion` and `HistoryCodecOptions` types. It is the only
part of this package with dependencies beyond `history` and `reflect-metadata`,
and they are optional peers.

`PageHistoryManager` lives here rather than in a binding because it only needs
`window.history` — no view technology is involved, and putting it in the React
package would have made an Angular application depend on React through its peers.

The `events` namespace re-exports DOM-event shapes (`TextChangeEvent`,
`KeyPressEvent`, and so on) so a scope can accept an event without its module
importing React's types. They are structural: a React `KeyboardEvent` and a
native one both satisfy them.

## Tests

`Cube.test.ts` builds a small application — root, login, restricted, cart,
product — and drives it through real navigations. It doubles as the most complete
worked example in the repository, and reads as one.

## Building it

```bash
pnpm compile        # from the workspace root; builds this and everything downstream
pnpm test
```

## The code, and something to look at

This is the core of the Cube architecture, and everything above is about using it. The argument it belongs to is easier to see than to read about.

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
| This package's source | [`libs/cube`](https://github.com/mrcdom/wdc-cube-typescript/tree/master/libs/cube) |
| How the pieces fit | [The Cube architecture](https://github.com/mrcdom/wdc-cube-typescript/blob/master/docs/architecture.md) |
| The showcase | [live](https://mrcdom.github.io/wdc-cube-typescript/) · [source](https://github.com/mrcdom/wdc-cube-typescript/tree/master/apps/cube-showcase#readme) |
| The tutorial, drawn four ways | [source](https://github.com/mrcdom/wdc-cube-typescript/tree/master/apps/cube-tutorial) |
| Issues and discussion | [github.com/mrcdom/wdc-cube-typescript/issues](https://github.com/mrcdom/wdc-cube-typescript/issues) |

MIT © WeDoCode Consultoria e Soluções Avançadas LTDA.

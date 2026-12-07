import { createEffect, createRoot, flush } from 'solid-js'
import {
    Application,
    CubePresenter,
    FlipIntent,
    HistoryManager,
    Observable,
    ObservableArray,
    observe,
    Place,
    Scope
} from 'wdc-cube'
import { beforeAll, describe, expect, it } from 'vitest'

import { bindScope } from './bindScope.js'
import { useSolidScopes } from './instrumentation.js'

// Before any scope exists, which is the contract the core enforces.
beforeAll(() => useSolidScopes())

@Observable
class PersonScope extends Scope {
    @observe() name = 'ana'
    @observe() age = 30
}

@Observable
class HandlerScope extends Scope {
    @observe() onPick?: () => string
}

@Observable
class ListScope extends Scope {
    @observe() title = 'todos'
    readonly items = new ObservableArray<PersonScope>(this)
}

/**
 * Runs `body` in a reactive owner, as a view's lifetime would, and lets the
 * effects it created take their first run.
 */
function inRoot(body: () => void): void {
    createRoot(() => body())
    flush()
}

/**
 * Watches an expression the way a view does: `read` is what subscribes, and
 * `seen` hears every value it produces, the first one included. What `seen`
 * returns is dropped: Solid 2 reads an effect's return as its cleanup.
 */
function watch<T>(read: () => T, seen: (value: T) => unknown): void {
    createEffect(read, (value) => {
        seen(value)
    })
}

/**
 * Applies a change and lets Solid deliver it. Solid 2 holds writes until the
 * microtask ends; a view never notices, a synchronous assertion would.
 */
function settle(change: () => void): void {
    change()
    flush()
}

describe('the instrumentation', () => {
    it('re-runs only the expressions that read the field that moved', () => {
        const scope = new PersonScope()
        const runs = { name: 0, age: 0 }
        const seen = { name: '', age: 0 }

        inRoot(() => {
            watch(
                () => scope.name,
                (name) => {
                    seen.name = name
                    runs.name++
                }
            )
            watch(
                () => scope.age,
                (age) => {
                    seen.age = age
                    runs.age++
                }
            )
        })

        expect(runs).toEqual({ name: 1, age: 1 })

        settle(() => (scope.name = 'bruno'))
        // The whole claim: one field moved, one expression re-ran. A signal per
        // scope would have made both of these 2.
        expect(runs).toEqual({ name: 2, age: 1 })

        settle(() => (scope.age = 31))
        expect(runs).toEqual({ name: 2, age: 2 })
        expect(seen).toEqual({ name: 'bruno', age: 31 })
    })

    it('needs no binding call: the field is a signal from the moment it exists', () => {
        const scope = new PersonScope()
        let seen = ''

        // No bindScope here. Instrumentation happened when the class was built.
        inRoot(() =>
            watch(
                () => scope.name,
                (name) => (seen = name)
            )
        )

        settle(() => (scope.name = 'bruno'))
        expect(seen).toBe('bruno')
    })

    it('reads back a write at once, before Solid has flushed it', () => {
        const scope = new PersonScope()
        let seen = ''
        inRoot(() =>
            watch(
                () => scope.name,
                (name) => (seen = name)
            )
        )

        // A presenter assigns and reads back on the next line. Solid 2 holds a
        // signal's new value until the flush; the field does not wait for it.
        scope.name = 'bruno'
        expect(scope.name).toBe('bruno')
        expect(seen).toBe('ana')

        flush()
        expect(seen).toBe('bruno')
    })

    it('keeps a function stored in a field a value, not a computation', () => {
        const scope = new HandlerScope()
        const handler = () => 'handled'
        let seen: unknown

        inRoot(() =>
            watch(
                () => scope.onPick,
                (value) => (seen = value)
            )
        )

        settle(() => (scope.onPick = handler))
        expect(scope.onPick).toBe(handler)
        expect(seen).toBe(handler)
    })

    it('takes a write made while a component body runs', () => {
        const scope = new PersonScope()
        let seen = ''

        // Solid 2 refuses writes under an owner unless the signal says it may:
        // a presenter filling a scope from wherever it was called must not throw.
        inRoot(() => {
            watch(
                () => scope.name,
                (name) => (seen = name)
            )
            scope.name = 'carla'
        })

        expect(seen).toBe('carla')
    })

    it('does not re-run when a field is assigned the value it already had', () => {
        const scope = new PersonScope()
        let runs = 0

        let seen = ''
        inRoot(() =>
            watch(
                () => scope.name,
                (name) => {
                    seen = name
                    runs++
                }
            )
        )

        settle(() => (scope.name = 'ana'))
        expect(runs).toBe(1)
        expect(seen).toBe('ana')
    })

    it('leaves the framework its own notification, unchanged', () => {
        const scope = new PersonScope()
        let updates = 0
        scope.update = () => updates++

        scope.name = 'bruno'
        expect(updates).toBe(1)
        expect(scope.name).toBe('bruno')

        // The comparison that decides whether a write counts is still the core's.
        scope.name = 'bruno'
        expect(updates).toBe(1)
    })

    it('gives each scope its own signals', () => {
        const one = new PersonScope()
        const other = new PersonScope()
        const runs = { one: 0, other: 0 }
        const seen = { one: '', other: '' }

        inRoot(() => {
            watch(
                () => one.name,
                (name) => {
                    seen.one = name
                    runs.one++
                }
            )
            watch(
                () => other.name,
                (name) => {
                    seen.other = name
                    runs.other++
                }
            )
        })

        settle(() => (one.name = 'bruno'))
        expect(runs).toEqual({ one: 2, other: 1 })
        expect(seen).toEqual({ one: 'bruno', other: 'ana' })
    })

    it('refuses to be replaced once a scope has been built', () => {
        expect(() => useSolidScopes()).toThrowError(/before the first scope is constructed/)
    })
})

describe('bindScope', () => {
    it('reacts to a list mutated in place, which has no assignment to intercept', () => {
        const scope = new ListScope()
        const runs = { items: 0, title: 0 }
        const seen = { items: 0, title: '' }

        inRoot(() => {
            bindScope(scope)
            watch(
                () => scope.items.length,
                (length) => {
                    seen.items = length
                    runs.items++
                }
            )
            watch(
                () => scope.title,
                (title) => {
                    seen.title = title
                    runs.title++
                }
            )
        })

        expect(runs).toEqual({ items: 1, title: 1 })

        // ObservableArray reports by calling `scope.update`, which reaches
        // `forceUpdate` through the presenter. There is no presenter here, so
        // the test stands in for one.
        settle(() => {
            scope.items.push(new PersonScope())
            scope.forceUpdate()
        })

        expect(scope.items.length).toBe(1)
        expect(seen.items).toBe(1)
        expect(runs.items).toBe(2)
        // The title did not move, and was left alone.
        expect(runs.title).toBe(1)
    })

    it('leaves the list alone when the scope moved and the list did not', () => {
        const scope = new ListScope()
        let runs = 0

        inRoot(() => {
            bindScope(scope)
            watch(
                () => scope.items,
                () => runs++
            )
        })

        settle(() => {
            scope.title = 'still todos'
            scope.forceUpdate()
        })
        expect(runs).toBe(1)
    })

    it('hands the scope back its own forceUpdate when the view goes away', () => {
        const scope = new ListScope()
        let dispose!: () => void

        createRoot((d) => {
            dispose = d
            bindScope(scope)
        })

        const lent = scope.forceUpdate
        dispose()
        expect(scope.forceUpdate).not.toBe(lent)
    })
})

// :: A failed flip, seen from a signal

class MemoryHistory extends HistoryManager {
    public override get location() {
        return ''
    }

    public override update(): void {}
}

const FlipPlaces = { ROOT: Place.UNKNOWN, PAGE: Place.UNKNOWN, BROKEN: Place.UNKNOWN }

class FlipApp extends Application {
    constructor() {
        super(FlipPlaces.ROOT, new MemoryHistory())
    }
}

class RootPresenter extends CubePresenter<FlipApp, Scope> {
    constructor(app: FlipApp) {
        super(app, new Scope())
    }
}

class PagePresenter extends CubePresenter<FlipApp, PersonScope> {
    constructor(app: FlipApp) {
        super(app, new PersonScope())
    }

    public override async applyParameters(intent: FlipIntent): Promise<boolean> {
        this.scope.name = intent.getParameterAsString('name') ?? ''
        return true
    }
}

class BrokenPresenter extends CubePresenter<FlipApp, Scope> {
    constructor(app: FlipApp) {
        super(app, new Scope())
    }

    public override async applyParameters(): Promise<boolean> {
        throw new Error('broken')
    }
}

describe('a failed flip', () => {
    it('puts a field back through its signal, so what read it reads the old value again', async () => {
        FlipPlaces.ROOT = Place.create('root', RootPresenter)
        FlipPlaces.PAGE = Place.create('page', PagePresenter, FlipPlaces.ROOT)
        FlipPlaces.BROKEN = Place.create('broken', BrokenPresenter, FlipPlaces.PAGE)

        const app = new FlipApp()
        await app.flip(FlipPlaces.PAGE, { params: { name: 'carla' } })
        const scope = (app.getPresenter(FlipPlaces.PAGE) as PagePresenter).scope

        const seen: string[] = []
        inRoot(() =>
            watch(
                () => scope.name,
                (name) => seen.push(name)
            )
        )

        await expect(app.flip(FlipPlaces.BROKEN, { params: { name: 'davi' } })).rejects.toThrow('broken')

        expect(scope.name).toBe('carla')
        expect(seen).toEqual(['carla', 'davi', 'carla'])
    })
})

@Observable
abstract class TitledScope extends Scope {
    @observe() title = 'base'
}

@Observable
class TitledListScope extends TitledScope {
    @observe() count = 1
}

describe('a chain of @Observable classes', () => {
    it("wakes the expressions that read a subclass's field and a base's field", () => {
        const scope = new TitledListScope()
        const seen: string[] = []

        inRoot(() => {
            watch(
                () => `${scope.title}:${scope.count}`,
                (value) => seen.push(value)
            )
        })

        settle(() => (scope.count = 2))
        settle(() => (scope.title = 'sub'))

        expect(seen).toEqual(['base:1', 'base:2', 'sub:2'])
    })
})

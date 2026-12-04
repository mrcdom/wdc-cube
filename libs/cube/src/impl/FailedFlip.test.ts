import { describe, expect, it } from 'vitest'

import { Place } from './Place.js'
import { FlipIntent } from './FlipIntent.js'
import { HistoryManager } from './HistoryManager.js'
import { Application } from './Application.js'
import { CubePresenter } from './CubePresenter.js'
import { CallbackManager } from './CallbackManager.js'
import { ObservableArray } from './ObservableArray.js'
import { Scope } from './Scope.js'
import { Observable, observe } from './decorators/index.js'
import { untracked } from './ScopeJournal.js'

/**
 * A failed flip comes back to the composition it left, exactly: the error reaches
 * whoever asked, and nothing the attempt did can be seen. These pin the journal
 * that makes it so, and the effects that wait for the commit.
 */

class MemoryHistory extends HistoryManager {
    public current = ''
    public fails = false

    public override get location() {
        return this.current
    }

    public override update(app: Application, place: Place): void {
        if (this.fails) {
            throw new Error('history unavailable')
        }
        this.current = app.newFlipIntent(place).toString()
    }
}

// :: The cube
//
// root ── page ─┬─ broken     (fails on the way in)
//               ├─ redirect   (flips on to page/broken)
//               ├─ toLeaf     (keeps an effect, then flips on to page/leaf)
//               ├─ child ── childBroken
//               │            (child is built, writes to the page, then the flip fails)
//               └─ leaf       (waits for the gate)

const Places = {
    ROOT: Place.UNKNOWN,
    PAGE: Place.UNKNOWN,
    BROKEN: Place.UNKNOWN,
    REDIRECT: Place.UNKNOWN,
    TO_LEAF: Place.UNKNOWN,
    CHILD: Place.UNKNOWN,
    CHILD_BROKEN: Place.UNKNOWN,
    LEAF: Place.UNKNOWN
}

class TestApp extends Application {
    /** What the effects kept for the commit did, in order. */
    public readonly effects: string[] = []

    /** Set by a test to hold the broken place, or the leaf, open. */
    public gate?: Promise<void>

    /** Makes the child's release try to flip, and keeps what that flip said. */
    public flipOnRelease = false
    public refusedOnRelease?: unknown

    constructor() {
        super(Places.ROOT, new MemoryHistory())
        this.setPlaces(Places)
    }

    get history() {
        return this.historyManager as MemoryHistory
    }

    get page() {
        return this.getPresenter(Places.PAGE) as PagePresenter
    }
}

@Observable
class PageScope extends Scope {
    @observe() title = ''
    @observe({ kept: true }) notice = ''
    @observe() childName = ''
    public readonly visits = Scope.property<number>(this, 0)
}

class RootPresenter extends CubePresenter<TestApp, Scope> {
    constructor(app: TestApp) {
        super(app, new Scope())
    }
}

class PagePresenter extends CubePresenter<TestApp, PageScope> {
    public readonly rows: ObservableArray<string>

    constructor(app: TestApp) {
        super(app, new PageScope())
        this.rows = new ObservableArray<string>(this.scope)
    }

    public override async applyParameters(intent: FlipIntent): Promise<boolean> {
        const id = intent.getParameterAsString('id') ?? ''
        this.scope.title = id
        this.scope.notice = `arrived at ${id}`
        this.scope.visits(this.scope.visits() + 1)
        this.rows.assign([id])
        this.afterCommit(() => this.app.effects.push(`load ${id}`))
        return true
    }

    public override publishParameters(intent: FlipIntent): void {
        intent.setParameter('id', this.scope.title)
    }
}

class BrokenPresenter extends CubePresenter<TestApp, Scope> {
    constructor(app: TestApp) {
        super(app, new Scope())
    }

    public override async applyParameters(): Promise<boolean> {
        await this.app.gate
        throw new Error('broken on the way in')
    }
}

class RedirectPresenter extends CubePresenter<TestApp, Scope> {
    constructor(app: TestApp) {
        super(app, new Scope())
    }

    public override async applyParameters(intent: FlipIntent): Promise<boolean> {
        await this.app.flip(Places.BROKEN, { params: { id: `${intent.getParameterAsString('id')}-redirected` } })
        return false
    }
}

class ToLeafPresenter extends CubePresenter<TestApp, Scope> {
    constructor(app: TestApp) {
        super(app, new Scope())
    }

    public override async applyParameters(intent: FlipIntent): Promise<boolean> {
        this.afterCommit(() => this.app.effects.push('kept before the redirect'))
        await this.app.flip(Places.LEAF, { params: { id: intent.getParameterAsString('id') } })
        return false
    }
}

class ChildPresenter extends CubePresenter<TestApp, Scope> {
    public static released = 0

    constructor(app: TestApp) {
        super(app, new Scope())
    }

    public override async applyParameters(): Promise<boolean> {
        this.app.page.scope.childName = 'child'
        return true
    }

    public override release(): void {
        ChildPresenter.released++
        this.app.page.scope.childName = 'released'
        if (this.app.flipOnRelease) {
            this.flip(Places.LEAF).catch((caught: unknown) => (this.app.refusedOnRelease = caught))
        }
        super.release()
    }
}

class LeafPresenter extends CubePresenter<TestApp, Scope> {
    constructor(app: TestApp) {
        super(app, new Scope())
    }

    public override async applyParameters(): Promise<boolean> {
        await this.app.gate
        return true
    }
}

{
    const place = Place.create
    Places.ROOT = place('root', RootPresenter)
    Places.PAGE = place('page', PagePresenter, Places.ROOT)
    Places.BROKEN = place('broken', BrokenPresenter, Places.PAGE)
    Places.REDIRECT = place('redirect', RedirectPresenter, Places.PAGE)
    Places.TO_LEAF = place('toLeaf', ToLeafPresenter, Places.PAGE)
    Places.CHILD = place('child', ChildPresenter, Places.PAGE)
    Places.CHILD_BROKEN = place('childBroken', BrokenPresenter, Places.CHILD)
    Places.LEAF = place('leaf', LeafPresenter, Places.PAGE)
}

async function openPage(id: string) {
    const app = new TestApp()
    await app.flip(Places.PAGE, { params: { id } })
    app.effects.length = 0
    return app
}

function deferred() {
    let resolve!: () => void
    const promise = new Promise<void>((r) => (resolve = r))
    return { promise, resolve }
}

describe('a failed flip', () => {
    it('reaches whoever asked, with the composition exactly as it was', async () => {
        const app = await openPage('a')
        const page = app.page

        await expect(app.flip(Places.BROKEN, { params: { id: 'b' } })).rejects.toThrow('broken on the way in')

        expect(app.lastPlace).toBe(Places.PAGE)
        expect(app.page).toBe(page)
        expect(page.scope.title).toBe('a')
        expect(page.scope.visits()).toBe(1)
        expect([...page.rows]).toEqual(['a'])
        expect(app.history.current).toBe('page?id=a')
    })

    it('redraws what it put back', async () => {
        const app = await openPage('a')
        const callbacks = CallbackManager.singleton()
        callbacks.flush()
        let redraws = 0
        app.page.scope.forceUpdate = () => redraws++

        await expect(app.flip(Places.BROKEN, { params: { id: 'b' } })).rejects.toThrow()
        callbacks.flush()

        expect(redraws).toBeGreaterThan(0)
        expect(app.page.scope.title).toBe('a')
    })

    it('keeps what the user typed meanwhile, written outside the journal', async () => {
        const app = await openPage('a')
        const gate = deferred()
        app.gate = gate.promise

        const failing = app.flip(Places.BROKEN, { params: { id: 'b' } })
        await new Promise((r) => setTimeout(r, 0))
        expect(app.page.scope.title).toBe('b')

        // Typed while the flip waits, mirrored outside the journal: not the flip's
        untracked(() => (app.page.scope.title = 'typed'))
        gate.resolve()
        await expect(failing).rejects.toThrow()

        expect(app.page.scope.title).toBe('typed')
        expect(app.page.scope.visits()).toBe(1)
    })

    it('takes back a plain write made while it ran, which it cannot tell from its own', async () => {
        const app = await openPage('a')
        const gate = deferred()
        app.gate = gate.promise

        const failing = app.flip(Places.BROKEN, { params: { id: 'b' } })
        await new Promise((r) => setTimeout(r, 0))
        app.page.scope.title = 'written meanwhile'
        gate.resolve()
        await expect(failing).rejects.toThrow()

        expect(app.page.scope.title).toBe('a')
    })

    it('goes back to before the first flip when a redirect it took fails', async () => {
        const app = await openPage('a')

        await expect(app.flip(Places.REDIRECT, { params: { id: 'b' } })).rejects.toThrow('broken on the way in')

        expect(app.lastPlace).toBe(Places.PAGE)
        expect(app.page.scope.title).toBe('a')
        expect(app.page.scope.visits()).toBe(1)
        expect(app.getPresenter(Places.REDIRECT)).toBeUndefined()
    })

    it('releases what it created, and undoes what that release wrote', async () => {
        const app = await openPage('a')
        const released = ChildPresenter.released

        await expect(app.flip(Places.CHILD_BROKEN, { params: { id: 'a' } })).rejects.toThrow()

        expect(ChildPresenter.released).toBe(released + 1)
        expect(app.getPresenter(Places.CHILD)).toBeUndefined()
        expect(app.page.scope.childName).toBe('')
    })

    it('leaves a kept value as the flip set it', async () => {
        const app = await openPage('a')

        await expect(app.flip(Places.BROKEN, { params: { id: 'b' } })).rejects.toThrow()

        expect(app.page.scope.notice).toBe('arrived at b')
    })

    it('drops the effects it kept for the commit', async () => {
        const app = await openPage('a')

        await expect(app.flip(Places.BROKEN, { params: { id: 'b' } })).rejects.toThrow()
        await new Promise((r) => setTimeout(r, 0))

        expect(app.effects).toEqual([])
    })

    it('refuses a flip asked for from a release on the way back', async () => {
        const app = await openPage('a')
        app.flipOnRelease = true

        await expect(app.flip(Places.CHILD_BROKEN, { params: { id: 'a' } })).rejects.toThrow('broken')
        await new Promise((r) => setTimeout(r, 0))

        expect(String(app.refusedOnRelease)).toContain('while a failed flip is being undone')
        expect(app.lastPlace).toBe(Places.PAGE)
        expect(app.getPresenter(Places.LEAF)).toBeUndefined()
    })
})

describe('a flip that fails after its commit', () => {
    it('undoes nothing, and still runs the effects of the commit', async () => {
        const app = await openPage('a')
        app.history.fails = true

        await expect(app.flip(Places.PAGE, { params: { id: 'b' } })).rejects.toThrow('history unavailable')

        expect(app.lastPlace).toBe(Places.PAGE)
        expect(app.page.scope.title).toBe('b')
        expect(app.effects).toEqual(['load b'])
    })
})

describe('afterCommit', () => {
    it('runs an effect once the flip is committed, not before', async () => {
        const app = await openPage('a')
        const gate = deferred()

        app.gate = gate.promise
        const flipping = app.flip(Places.LEAF, { params: { id: 'b' } })
        await new Promise((r) => setTimeout(r, 0))
        const seenDuringFlip = [...app.effects]
        gate.resolve()
        await flipping

        expect(seenDuringFlip).toEqual([])
        expect(app.effects).toEqual(['load b'])
    })

    it('is inherited by a redirect, and runs once that lands', async () => {
        const app = await openPage('a')

        await app.flip(Places.TO_LEAF, { params: { id: 'b' } })

        // The page is applied once per level, and what the first level kept survives
        expect(app.effects).toEqual(['load b', 'kept before the redirect', 'load b'])
        expect(app.lastPlace).toBe(Places.LEAF)
    })

    it('runs at once when no flip is in progress', async () => {
        const app = await openPage('a')

        app.afterCommit(() => app.effects.push('now'))

        expect(app.effects).toEqual(['now'])
    })

    it('reports a failing effect without undoing the flip', async () => {
        const app = await openPage('a')
        const reported: string[] = []
        app.unexpected = (message: string) => reported.push(message)

        app.afterCommit(() => {
            throw new Error('effect failed')
        })
        app.afterCommit(async () => {
            throw new Error('async effect failed')
        })
        await new Promise((r) => setTimeout(r, 0))

        expect(reported).toEqual(['Running an effect of a flip', 'Running an effect of a flip'])
        expect(app.page.scope.title).toBe('a')
    })
})

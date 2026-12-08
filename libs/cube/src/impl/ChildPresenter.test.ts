import { describe, expect, it } from 'vitest'

import { Place } from './Place.js'
import { HistoryManager } from './HistoryManager.js'
import { Application } from './Application.js'
import { CubePresenter } from './CubePresenter.js'
import { ChildPresenter } from './ChildPresenter.js'
import { Scope } from './Scope.js'
import { Observable, observe } from './decorators/index.js'
import type { AlertSeverity } from './IPresenter.js'

/**
 * A child presenter looks after a segment of its owner's screen. It redraws in the
 * owner's cycle, takes turns like the owner's actions, reports through the owner,
 * and is released along with it.
 */

class MemoryHistory extends HistoryManager {
    public current = ''

    public override get location() {
        return this.current
    }

    public override update(app: Application, place: Place): void {
        this.current = app.newFlipIntent(place).toString()
    }
}

// root ─┬─ screen   (hosts the segments)
//       └─ slow     (waits for the gate on the way in)

// root ─ screen ─┬─ broken   (throws on the way in)
//                └─ fine

const Places = {
    ROOT: Place.UNKNOWN,
    SCREEN: Place.UNKNOWN,
    SLOW: Place.UNKNOWN,
    BROKEN: Place.UNKNOWN,
    FINE: Place.UNKNOWN
}

class ChildApp extends Application {
    public gate?: Promise<void>
    public readonly log: string[] = []

    constructor() {
        super(Places.ROOT, new MemoryHistory())
        this.setPlaces(Places)
        this.unexpected = (message: string) => this.log.push(`unexpected: ${message}`)
    }

    public override alert(severity: AlertSeverity, title: string, message: string) {
        this.log.push(`${severity}: ${title}: ${message}`)
    }

    presenterAt<P>(place: Place) {
        return this.getPresenter(place) as P
    }
}

@Observable
class FilterScope extends Scope {
    @observe() text = ''
    @observe() onType: (text: string) => Promise<void> = Scope.ASYNC_ACTION_STRING
}

@Observable
class TabScope extends Scope {
    @observe() rows = 0
}

@Observable
class ScreenScope extends Scope {
    // Built with the screen: the view binds to it once
    readonly filter = new FilterScope()
    // Published by the owner when a tab comes in
    @observe() tab?: TabScope
}

class FilterPresenter extends ChildPresenter<ScreenPresenter, FilterScope> {
    public released = 0

    constructor(owner: ScreenPresenter) {
        super(owner, owner.scope.filter)
        this.scope.onType = this.action(this.onType)
    }

    public override release() {
        this.released++
        super.release()
    }

    protected async onType(text: string) {
        if (text === 'boom') {
            throw new Error('boom')
        }
        this.owner.app.log.push(`typed ${text}`)
        this.scope.text = text
    }

    public readonly goSlow = this.action(async () => {
        await this.owner.flip(Places.SLOW)
    })

    public readonly warn = this.action(() => {
        this.alert('warning', 'Filter', 'too many')
    })

    public readonly failsUnnamed = this.action(() => {
        throw new Error('unnamed')
    })

    public readonly failsNamed = this.action(() => {
        throw new Error('named')
    }, 'onReset')
}

class TabPresenter extends ChildPresenter<ScreenPresenter, TabScope> {
    public readonly grandchild: CounterPresenter

    constructor(owner: ScreenPresenter) {
        super(owner, new TabScope())
        this.grandchild = new CounterPresenter(this)
    }
}

class CounterPresenter extends ChildPresenter<TabPresenter, TabScope> {
    constructor(owner: TabPresenter) {
        super(owner, new TabScope())
    }
}

class RootPresenter extends CubePresenter<ChildApp, Scope> {
    constructor(app: ChildApp) {
        super(app, new Scope())
    }
}

class ScreenPresenter extends CubePresenter<ChildApp, ScreenScope> {
    public readonly filter: FilterPresenter
    public tab?: TabPresenter

    constructor(app: ChildApp) {
        super(app, new ScreenScope())
        this.filter = new FilterPresenter(this)
    }

    public override async applyParameters(_intent: unknown, initialization: boolean): Promise<boolean> {
        // A screen that stays on the path opens a tab on the way further in
        if (!initialization) {
            this.openTab()
        }
        return true
    }

    public openTab() {
        this.tab = new TabPresenter(this)
        this.scope.tab = this.tab.scope
        return this.tab
    }
}

class SlowPresenter extends CubePresenter<ChildApp, Scope> {
    constructor(app: ChildApp) {
        super(app, new Scope())
    }

    public override async applyParameters(): Promise<boolean> {
        this.app.log.push('slow: in')
        await this.app.gate
        this.app.log.push('slow: done')
        return true
    }
}

class BrokenPresenter extends CubePresenter<ChildApp, Scope> {
    constructor(app: ChildApp) {
        super(app, new Scope())
    }

    public override async applyParameters(): Promise<boolean> {
        throw new Error('broken')
    }
}

class FinePresenter extends CubePresenter<ChildApp, Scope> {
    constructor(app: ChildApp) {
        super(app, new Scope())
    }
}

{
    Places.ROOT = Place.create('root', RootPresenter)
    Places.SCREEN = Place.create('screen', ScreenPresenter, Places.ROOT)
    Places.SLOW = Place.create('slow', SlowPresenter, Places.ROOT)
    Places.BROKEN = Place.create('broken', BrokenPresenter, Places.SCREEN)
    Places.FINE = Place.create('fine', FinePresenter, Places.SCREEN)
}

function deferred() {
    let resolve!: () => void
    const promise = new Promise<void>((r) => (resolve = r))
    return { promise, resolve }
}

const tick = () => new Promise((r) => setTimeout(r, 0))

async function atScreen() {
    const app = new ChildApp()
    await app.flip(Places.SCREEN)
    const screen = app.presenterAt<ScreenPresenter>(Places.SCREEN)
    return { app, screen, filter: screen.filter }
}

function redraws(scope: Scope) {
    const seen = { count: 0 }
    scope.forceUpdate = () => seen.count++
    return seen
}

describe('a child presenter', () => {
    it("redraws its scope in the owner's cycle, whichever side built the scope", async () => {
        const { screen, filter } = await atScreen()
        const tab = screen.openTab()
        const filterDraws = redraws(filter.scope)
        const tabDraws = redraws(tab.scope)

        filter.scope.text = 'a'
        tab.scope.rows = 3
        screen.updateManager.emitBeforeScopeUpdate()

        expect(filter.scope).toBe(screen.scope.filter)
        expect(filterDraws.count).toBe(1)
        expect(tabDraws.count).toBe(1)
    })

    it('runs its actions at once when nothing is running, bound to the child', async () => {
        const { app, filter } = await atScreen()

        await Promise.resolve(filter.scope.onType('ana'))

        expect(app.log).toEqual(['typed ana'])
        expect(filter.scope.text).toBe('ana')
    })

    it('reports an error in an action through the owner', async () => {
        const { app, filter } = await atScreen()

        await Promise.resolve(filter.scope.onType('boom'))

        expect(app.log).toEqual(['unexpected: During execution of FilterPresenter.onType action'])
    })

    it('names a lambda in the report by the name it was given, or as an action', async () => {
        const { app, filter } = await atScreen()

        await Promise.resolve(filter.failsNamed())
        await Promise.resolve(filter.failsUnnamed())

        expect(app.log).toEqual([
            'unexpected: During execution of FilterPresenter.onReset action',
            'unexpected: During execution of FilterPresenter.action action'
        ])
    })

    it("gives the alert to the owner's application", async () => {
        const { app, filter } = await atScreen()

        await Promise.resolve(filter.warn())

        expect(app.log).toEqual(['warning: Filter: too many'])
    })

    it('makes an action that arrives during a flip wait, and drops it once the flip released the owner', async () => {
        const { app, filter } = await atScreen()
        const gate = deferred()
        app.gate = gate.promise

        const going = filter.goSlow()
        await tick()
        const late = filter.scope.onType('for a screen that is gone')
        await tick()
        expect(app.log).toEqual(['slow: in'])

        gate.resolve()
        await going
        await Promise.resolve(late)

        expect(filter.isReleased).toBe(true)
        expect(app.log).toEqual(['slow: in', 'slow: done'])
    })

    it('drops an answer that arrives after the owner was released', async () => {
        const { app, filter } = await atScreen()
        const answer = deferred()

        const delivered = filter.deliver(answer.promise, () => app.log.push('answer applied'))
        await app.flip(Places.SLOW)
        answer.resolve()
        await delivered

        expect(app.log).not.toContain('answer applied')
    })

    it('runs an effect after the commit of the flip in progress, through the owner', async () => {
        const { app, filter } = await atScreen()
        const ran: string[] = []

        filter.afterCommit(() => ran.push('now'))

        expect(ran).toEqual(['now'])
        expect(app.log).toEqual([])
    })
})

describe('releasing a child presenter', () => {
    it('happens along with the owner, grandchildren included', async () => {
        const { app, screen, filter } = await atScreen()
        const tab = screen.openTab()

        await app.flip(Places.SLOW)

        expect(screen.isReleased).toBe(true)
        expect(filter.released).toBe(1)
        expect(tab.isReleased).toBe(true)
        expect(tab.grandchild.isReleased).toBe(true)
    })

    it('happens once when the owner releases the child itself first', async () => {
        const { app, filter } = await atScreen()

        filter.release()
        filter.release()
        await app.flip(Places.SLOW)

        expect(filter.released).toBe(2)
        expect(filter.isReleased).toBe(true)
    })

    it('happens when the flip that created it fails, while the owner stays', async () => {
        const { app, screen, filter } = await atScreen()

        await expect(app.flip(Places.BROKEN)).rejects.toThrow('broken')

        expect(screen.isReleased).toBe(false)
        expect(screen.tab?.isReleased).toBe(true)
        expect(screen.tab?.grandchild.isReleased).toBe(true)
        expect(screen.scope.tab).toBeUndefined()
        expect(filter.isReleased).toBe(false)
    })

    it('does not happen when the flip that created it goes through', async () => {
        const { app, screen } = await atScreen()

        await app.flip(Places.FINE)

        expect(screen.tab?.isReleased).toBe(false)
        expect(screen.scope.tab).toBe(screen.tab?.scope)
    })

    it("leaves the owner's other children alive", async () => {
        const { screen, filter } = await atScreen()
        const tab = screen.openTab()

        tab.release()

        expect(tab.isReleased).toBe(true)
        expect(tab.grandchild.isReleased).toBe(true)
        expect(filter.isReleased).toBe(false)
    })

    it('stops its scope from redrawing, and drops its later actions', async () => {
        const { app, screen, filter } = await atScreen()
        screen.updateManager.emitBeforeScopeUpdate()
        const draws = redraws(filter.scope)

        filter.release()
        filter.scope.text = 'after'
        screen.updateManager.emitBeforeScopeUpdate()
        await Promise.resolve(filter.scope.onType('after'))

        expect(draws.count).toBe(0)
        expect(app.log).toEqual([])
    })
})

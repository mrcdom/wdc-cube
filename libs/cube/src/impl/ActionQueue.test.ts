import { describe, expect, it } from 'vitest'

import { Place } from './Place.js'
import { HistoryManager } from './HistoryManager.js'
import { Application } from './Application.js'
import { CubePresenter } from './CubePresenter.js'
import { Scope } from './Scope.js'

/**
 * What reaches the presentation from outside runs one turn at a time: a view's
 * action, a move in the history, an answer handed over with `deliver`. A flip runs
 * inside the turn that asked for it, and what arrives meanwhile waits for it.
 */

class MemoryHistory extends HistoryManager {
    public current = ''

    public override get location() {
        return this.current
    }

    public override update(app: Application, place: Place): void {
        this.current = app.newFlipIntent(place).toString()
    }

    public navigate(location: string) {
        this.current = location
        this.notifyChanges()
    }
}

// root ─┬─ home
//       └─ slow   (waits for the gate on the way in)

const Places = { ROOT: Place.UNKNOWN, HOME: Place.UNKNOWN, SLOW: Place.UNKNOWN }

class QueueApp extends Application {
    public gate?: Promise<void>
    public readonly log: string[] = []

    constructor() {
        super(Places.ROOT, new MemoryHistory())
        this.setPlaces(Places)
    }

    get history() {
        return this.historyManager as MemoryHistory
    }

    presenterAt<P>(place: Place) {
        return this.getPresenter(place) as P
    }
}

class RootPresenter extends CubePresenter<QueueApp, Scope> {
    public readonly note = this.action((what: string) => {
        this.app.log.push(what)
    })

    constructor(app: QueueApp) {
        super(app, new Scope())
    }
}

class HomePresenter extends CubePresenter<QueueApp, Scope> {
    public readonly note = this.action((what: string) => {
        this.app.log.push(what)
        return what
    })

    public readonly noteTwice = this.action((what: string) => {
        // Before this turn awaits anything: the call runs within it.
        this.note(`${what} (inner)`)
        this.app.log.push(what)
    })

    public readonly goSlow = this.action(async () => {
        await this.flip(Places.SLOW)
        this.app.log.push('arrived at slow')
    })

    constructor(app: QueueApp) {
        super(app, new Scope())
    }
}

class SlowPresenter extends CubePresenter<QueueApp, Scope> {
    constructor(app: QueueApp) {
        super(app, new Scope())
    }

    public override async applyParameters(): Promise<boolean> {
        this.app.log.push('slow: in')
        await this.app.gate
        this.app.log.push('slow: done')
        return true
    }
}

{
    Places.ROOT = Place.create('root', RootPresenter)
    Places.HOME = Place.create('home', HomePresenter, Places.ROOT)
    Places.SLOW = Place.create('slow', SlowPresenter, Places.ROOT)
}

function deferred() {
    let resolve!: () => void
    const promise = new Promise<void>((r) => (resolve = r))
    return { promise, resolve }
}

const tick = () => new Promise((r) => setTimeout(r, 0))

async function atHome() {
    const app = new QueueApp()
    await app.flip(Places.HOME)
    return { app, home: app.presenterAt<HomePresenter>(Places.HOME) }
}

describe('the action queue', () => {
    it('runs an action at once, and synchronously, when nothing is running', async () => {
        const { app, home } = await atHome()

        const result = home.note('now')

        expect(result).toBe('now')
        expect(app.log).toEqual(['now'])
    })

    it('runs an action called from inside a turn, before it awaits, within that turn', async () => {
        const { app, home } = await atHome()

        // Typed as the synchronous function it wraps; it returns a promise when it waits
        await Promise.resolve(home.noteTwice('outer'))

        expect(app.log).toEqual(['outer (inner)', 'outer'])
    })

    it('makes an action that arrives during a flip wait for it to land', async () => {
        const { app, home } = await atHome()
        const gate = deferred()
        app.gate = gate.promise

        // The root stays on every path, so its action survives the flip
        const root = app.presenterAt<RootPresenter>(Places.ROOT)
        const going = home.goSlow()
        await tick()
        const clicked = root.note('clicked meanwhile')
        await tick()
        expect(app.log).toEqual(['slow: in'])

        gate.resolve()
        await going
        await Promise.resolve(clicked)

        expect(app.log).toEqual(['slow: in', 'slow: done', 'arrived at slow', 'clicked meanwhile'])
    })

    it('drops an action whose presenter the flip released before its turn', async () => {
        const { app, home } = await atHome()
        const gate = deferred()
        app.gate = gate.promise

        // home is not on the path to slow, so the flip releases it
        const going = home.goSlow()
        await tick()
        const late = home.note('for a screen that is gone')
        gate.resolve()
        await going

        expect(await Promise.resolve(late)).toBeUndefined()
        expect(home.isReleased).toBe(true)
        expect(app.log).not.toContain('for a screen that is gone')
    })

    it('makes a flip asked for from outside any action a turn too', async () => {
        const { app, home } = await atHome()
        const gate = deferred()
        app.gate = gate.promise

        const flipping = app.flip(Places.SLOW)
        await tick()
        const clicked = home.note('clicked meanwhile')
        await tick()
        expect(app.log).toEqual(['slow: in'])

        gate.resolve()
        await flipping
        await Promise.resolve(clicked)

        // Released by the flip it waited for
        expect(app.log).toEqual(['slow: in', 'slow: done'])
    })

    it('follows a move in the history after the action that is running', async () => {
        const { app, home } = await atHome()
        const gate = deferred()
        app.gate = gate.promise

        const going = home.goSlow()
        await tick()
        app.history.navigate('home')
        gate.resolve()
        await going
        await tick()
        await tick()

        expect(app.lastPlace).toBe(Places.HOME)
    })
})

describe('deliver', () => {
    it('applies an answer that arrives during a flip once the flip has landed', async () => {
        const { app } = await atHome()
        const root = app.presenterAt<RootPresenter>(Places.ROOT)
        const gate = deferred()
        app.gate = gate.promise
        const answer = deferred()

        const delivered = root.deliver(answer.promise, () => app.log.push('answer applied'))
        const flipping = app.flip(Places.SLOW)
        await tick()
        answer.resolve()
        await tick()
        expect(app.log).toEqual(['slow: in'])

        gate.resolve()
        await flipping
        await delivered

        expect(app.log).toEqual(['slow: in', 'slow: done', 'answer applied'])
    })

    it('drops an answer for a presenter released before it arrived', async () => {
        const { app, home } = await atHome()
        const answer = deferred()

        const delivered = home.deliver(answer.promise, () => app.log.push('answer applied'))
        await app.flip(Places.SLOW)
        answer.resolve()
        await delivered

        expect(app.log).not.toContain('answer applied')
    })

    it('hands a rejection to fail, or to unexpected when there is none', async () => {
        const { app, home } = await atHome()
        const reported: string[] = []
        app.unexpected = (message: string) => reported.push(message)

        await home.deliver(
            Promise.reject(new Error('down')),
            () => undefined,
            (caught) => app.log.push(String(caught))
        )
        await home.deliver(Promise.reject(new Error('down again')), () => undefined)

        expect(app.log).toEqual(['Error: down'])
        expect(reported).toEqual(['During execution of HomePresenter.deliver action'])
    })
})

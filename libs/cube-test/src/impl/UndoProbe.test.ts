import { describe, expect, it } from 'vitest'
import { Application, CubePresenter, FlipIntent, ObservableArray, Place, Scope } from 'wdc-cube'

import { TestHistoryManager } from './TestHistoryManager.js'
import { UndoProbe, UndoProbeError } from './UndoProbe.js'

// :: A small cube: root ── list ── detail
//
// The list is reused from one list to the next, which is where a failed flip can
// leave something behind. What it does wrong is switched on per test, and each
// wrong is one that no way back undoes: neither reapplying the source nor a
// journal of the scopes brings it back.

const Places = {
    ROOT: Place.UNKNOWN,
    LIST: Place.UNKNOWN,
    DETAIL: Place.UNKNOWN
}

class Counter {
    public calls = 0
}

class ProbeApp extends Application {
    /** The list remembers, in a private field, the id it showed before this arrival. */
    public trackPrevious = false
    /** The list counts arrivals inside a row it holds, changing the row in place. */
    public mutateRow = false
    /** The list counts its arrivals on a service object it holds. */
    public countCalls = false

    public readonly counter = new Counter()

    constructor() {
        super(Places.ROOT, new TestHistoryManager())
        this.setPlaces(Places)
    }

    get history() {
        return this.historyManager as TestHistoryManager
    }
}

class ListScope extends Scope {
    /** Journaled, so a failed flip puts it back. */
    public readonly id = Scope.property<string>(this, '')
}

class RootPresenter extends CubePresenter<ProbeApp, Scope> {
    constructor(app: ProbeApp) {
        super(app, new Scope())
    }
}

class ListPresenter extends CubePresenter<ProbeApp, ListScope> {
    private previousId?: string
    private readonly rows: ObservableArray<{ visits: number }>
    private readonly counter: Counter

    constructor(app: ProbeApp) {
        super(app, new ListScope())
        this.rows = new ObservableArray<{ visits: number }>(this.scope, [{ visits: 0 }])
        this.counter = app.counter
    }

    public override async applyParameters(intent: FlipIntent): Promise<boolean> {
        const id = intent.getParameterAsString('id') ?? ''

        if (this.app.trackPrevious) {
            this.previousId = this.scope.id()
        }

        // Conforming: what the list is showing is kept in the scope.
        this.scope.id(id)

        if (this.app.mutateRow) {
            this.rows.get(0).visits++
        }
        if (this.app.countCalls) {
            this.counter.calls++
        }
        return true
    }

    public override publishParameters(intent: FlipIntent): void {
        intent.setParameter('id', this.scope.id())
    }
}

class DetailPresenter extends CubePresenter<ProbeApp, Scope> {
    constructor(app: ProbeApp) {
        super(app, new Scope())
    }

    public override async applyParameters(intent: FlipIntent): Promise<boolean> {
        if (intent.getParameterAsString('fail')) {
            throw new Error('detail failed')
        }
        return true
    }
}

{
    Places.ROOT = Place.create('root', RootPresenter)
    Places.LIST = Place.create('list', ListPresenter, Places.ROOT)
    Places.DETAIL = Place.create('detail', DetailPresenter, Places.LIST)
}

async function openList(app: ProbeApp, id: string) {
    await app.flip(Places.LIST, { params: { id } })
}

describe('UndoProbe', () => {
    it('passes a presenter that keeps what a flip changes in its scope', async () => {
        const app = new ProbeApp()
        await openList(app, 'a')
        const probe = UndoProbe.install(app)

        await openList(app, 'b')
        await app.flip(Places.DETAIL, { params: { id: 'b' } })

        expect(probe.reports).toEqual([])
        expect(app.lastPlace).toBe(Places.DETAIL)
    })

    it('reports a private field that a reused presenter changed', async () => {
        const app = new ProbeApp()
        app.trackPrevious = true
        await openList(app, 'a')
        const probe = UndoProbe.install(app)

        await openList(app, 'b')

        expect(probe.reports).toHaveLength(1)
        expect(paths(probe)).toContain('ListPresenter.previousId')
        // The flip itself still ran
        expect(app.lastPlace).toBe(Places.LIST)
        expect(app.history.location).toBe('list?id=b')
    })

    it('looks inside an observable array, down to a value changed in place', async () => {
        const app = new ProbeApp()
        app.mutateRow = true
        await openList(app, 'a')
        const probe = UndoProbe.install(app)

        await openList(app, 'b')

        expect(paths(probe)).toContain('ListPresenter.rows[0].visits')
    })

    it('looks into a held object, unless told to stop at it', async () => {
        const app = new ProbeApp()
        app.countCalls = true
        await openList(app, 'a')

        const looking = UndoProbe.install(app)
        await openList(app, 'b')
        // Reported where it is first reached: the application holds it too
        expect(paths(looking)).toContain('ProbeApp.counter.calls')
        looking.uninstall()

        const stopping = UndoProbe.install(app, { stopAt: [app.counter] })
        await openList(app, 'c')
        expect(stopping.reports).toEqual([])
    })

    it('in throw mode fails the flip before it runs', async () => {
        const app = new ProbeApp()
        app.trackPrevious = true
        await openList(app, 'a')
        UndoProbe.install(app, { mode: 'throw' })

        await expect(openList(app, 'b')).rejects.toBeInstanceOf(UndoProbeError)

        expect(app.history.location).toBe('list?id=a')
    })

    it('rehearses a flip that will fail, and reports what its way back left', async () => {
        const app = new ProbeApp()
        app.trackPrevious = true
        await openList(app, 'a')
        const probe = UndoProbe.install(app)

        await expect(app.flip(Places.DETAIL, { params: { id: 'b', fail: 'yes' } })).rejects.toThrow('detail failed')

        // One report: the rehearsal is checked, the real flip is not
        expect(probe.reports).toHaveLength(1)
        expect(paths(probe)).toContain('ListPresenter.previousId')
    })

    it('leaves out the paths it is told to ignore', async () => {
        const app = new ProbeApp()
        app.trackPrevious = true
        await openList(app, 'a')
        const probe = UndoProbe.install(app, { ignore: ['ListPresenter.previousId'] })

        await openList(app, 'b')

        expect(probe.reports).toEqual([])
    })

    it('stops rehearsing once uninstalled', async () => {
        const app = new ProbeApp()
        app.trackPrevious = true
        await openList(app, 'a')
        const probe = UndoProbe.install(app)
        probe.uninstall()

        await openList(app, 'b')

        expect(probe.reports).toEqual([])
    })

    it('formats a report as one line per difference', () => {
        const text = UndoProbe.format({
            from: 'list',
            intent: 'list?id=b',
            differences: [{ path: 'ListPresenter.previousId', before: 'undefined', after: '"b"' }]
        })

        expect(text).toBe(
            'A failed flip to "list?id=b" from "list" did not leave everything as it was:\n' +
                '  ListPresenter.previousId: undefined -> "b"'
        )
    })
})

function paths(probe: UndoProbe): string[] {
    return probe.reports.flatMap((report) => report.differences.map((difference) => difference.path))
}

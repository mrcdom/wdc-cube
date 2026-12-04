// First, and deliberately: it decides how every scope in the application reports
// its changes, and it has to run before one exists.
import './instrumentation'

import { render } from '@solidjs/web'
import { onSettled } from 'solid-js'
import { PageHistoryManager } from 'wdc-cube'
import { bindScope } from 'wdc-cube-solid'
import { startFakeApi } from 'wdc-cube-showcase-api'
import { registerServices, ShowcaseService } from 'wdc-cube-showcase-presentation'
import { RootPresenter } from 'wdc-cube-showcase-presentation/root'

import { RootView } from './modules'
import { registerAllViews } from './modules/ViewCatalog'

import './styles/index.scss'

/**
 * In development, every flip is first rehearsed: run to its commit, failed there and
 * rolled back. Whatever the way back did not restore is reported in the console, so
 * a presenter that keeps navigation state where a failed flip cannot put it back is
 * caught while it is being written. The showcase has no test suite to do this, by
 * decision; a production build leaves the probe out.
 */
type Probe = typeof import('wdc-cube-test').UndoProbe
let undoProbe: Probe | undefined

function App() {
    const presenter = new RootPresenter(new PageHistoryManager(true))
    const probe = undoProbe
    if (probe) {
        probe.install(presenter, {
            onReport: (report) => console.warn(probe.format(report)),
            // A request token only counts up: a failed flip leaves it as it is, by rule.
            ignore: ['IssuesPresenter.pending']
        })
    }
    // Started once the first pass has settled, and released with the app: the
    // cleanup `initialize` hands back is what `onSettled` runs on disposal.
    onSettled(() => presenter.initialize())

    // Every other scope is bound by the slot that draws it; the root has no slot
    // above it, so it is bound here — once, in the body, rather than in the
    // prop, where it would run again on every read.
    const scope = bindScope(presenter.scope)
    return <RootView scope={scope} />
}

async function boot() {
    // Where this application was deployed. At the root in development, under
    // the repository's name on GitHub Pages — and both sides of the boundary
    // need to know: the service so its calls land inside the deployment, the
    // worker so it answers them there.
    const base = import.meta.env.BASE_URL

    ShowcaseService.INSTANCE.baseUrl = `${base}api`

    // Before the application: the first thing it does is ask who is signed in.
    await startFakeApi(base)

    registerServices()
    registerAllViews()

    if (import.meta.env.DEV) {
        undoProbe = (await import('wdc-cube-test')).UndoProbe
    }

    const root = document.getElementById('root')
    if (root) {
        render(() => <App />, root)
    }
}

boot().catch((caught) => {
    document.body.textContent = `The showcase could not start: ${String(caught)}`
})

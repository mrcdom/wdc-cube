// First, and deliberately: it decides how every scope in the application
// reports its changes, and it has to run before one exists.
import './instrumentation'

import { render } from '@solidjs/web'
import { onSettled } from 'solid-js'
import { PageHistoryManager } from 'wdc-cube'
import { bindScope } from 'wdc-cube-solid'
import { registerServices } from 'wdc-cube-tutorial-presentation'
import { RootPresenter } from 'wdc-cube-tutorial-presentation/root'

import { RootView } from './modules'
import { registerAllViews } from './modules/ViewCatalog'

import './styles/index.scss'

registerServices()
registerAllViews()

function App() {
    const presenter = new RootPresenter(new PageHistoryManager(true))
    // Started once the first pass has settled, and released with the app: the
    // cleanup `initialize` hands back is what `onSettled` runs on disposal.
    onSettled(() => presenter.initialize())

    // Every other scope is bound by the slot that draws it; the root has no
    // slot above it, so it is bound here — once, in the body, rather than in
    // the prop, where it would run again on every read.
    const scope = bindScope(presenter.scope)
    return <RootView scope={scope} />
}

const root = document.getElementById('root')
if (root) {
    render(() => <App />, root)
}

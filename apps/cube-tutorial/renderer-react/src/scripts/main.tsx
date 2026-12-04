import React from 'react'
import { createRoot } from 'react-dom/client'
import { PageHistoryManager } from 'wdc-cube'

import './styles/index.scss'

import { initializeRoutes, registerServices } from 'wdc-cube-tutorial-presentation'
import { RootPresenter } from 'wdc-cube-tutorial-presentation/root'
import { registerAllViews } from './modules/ViewCatalog'
import { RootView } from './modules'

registerServices()
registerAllViews()
initializeRoutes()

const RootPresenterFactory = () => new RootPresenter(new PageHistoryManager(true))

function App() {
    const presenter = React.useMemo(() => RootPresenterFactory(), [])

    React.useEffect(() => {
        const handleOnComponentWillUnmount = presenter.initialize()
        return () => {
            handleOnComponentWillUnmount()
        }
    }, [presenter])

    return <RootView scope={presenter.scope} />
}

const rootElm = document.getElementById('root')
if (rootElm) {
    const root = createRoot(rootElm)
    root.render(<App />)
}

import { ViewFactory } from 'wdc-cube-solid'

import { registerViews as registerAuthViews } from './auth'
import { registerViews as registerCyclesViews } from './cycles'
import { registerViews as registerDashboardViews } from './dashboard'
import { registerViews as registerIssuesViews } from './issues'
import { registerViews as registerRootViews } from './index'
import { registerViews as registerProjectsViews } from './projects'

export function registerAllViews() {
    const rv = ViewFactory.register

    registerRootViews(rv)
    registerAuthViews(rv)
    registerProjectsViews(rv)
    registerIssuesViews(rv)
    registerCyclesViews(rv)
    registerDashboardViews(rv)
}

import { ViewFactory } from 'wdc-cube-solid'

import { registerViews as registerAuthViews } from './auth'
import { registerViews as registerCyclesViews } from './project/cycles'
import { registerViews as registerDashboardViews } from './project/dashboard'
import { registerViews as registerIssuesViews } from './project/issues'
import { registerViews as registerRootViews } from './index'
import { registerViews as registerProjectsViews } from './project/projects'

export function registerAllViews() {
    const rv = ViewFactory.register

    registerRootViews(rv)
    registerAuthViews(rv)
    registerProjectsViews(rv)
    registerIssuesViews(rv)
    registerCyclesViews(rv)
    registerDashboardViews(rv)
}

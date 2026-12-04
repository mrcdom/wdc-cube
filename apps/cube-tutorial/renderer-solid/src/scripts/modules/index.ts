import { ViewFactory } from 'wdc-cube-solid'
import { AlertScope, BodyScope, RootScope } from 'wdc-cube-tutorial-presentation/root'

import { AlertView } from './v-alert'
import { BodyView } from './v-body'
import { RootView } from './v-root'

export { RootView } from './v-root'

export function registerViews(rv = ViewFactory.register) {
    rv(RootScope, RootView)
    rv(BodyScope, BodyView)
    rv(AlertScope, AlertView)
}

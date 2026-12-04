import type { ViewFactory } from 'wdc-cube-angular'
import { AlertScope, BodyScope, RootScope } from 'wdc-cube-tutorial-presentation/root'

import { AlertView } from './v-alert'
import { BodyView } from './v-body'
import { RootView } from './v-root'

export { RootView }

export function registerViews(rv: (typeof ViewFactory)['register']) {
    rv(RootScope, RootView)
    rv(BodyScope, BodyView)
    rv(AlertScope, AlertView)
}

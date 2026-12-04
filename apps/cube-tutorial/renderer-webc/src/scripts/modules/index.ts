import type { ViewFactory } from 'wdc-cube-webc'
import { AlertScope, BodyScope, RootScope } from 'wdc-cube-tutorial-presentation/root'

import { AlertView } from './v-alert'
import { BodyView } from './v-body'
import { RootView } from './v-root'

export function registerViews(define: (typeof ViewFactory)['define']) {
    define('v-root', RootScope, RootView)
    define('v-body', BodyScope, BodyView)
    define('v-alert', AlertScope, AlertView)
}

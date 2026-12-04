import { ViewFactory } from 'wdc-cube-react'
import { RootView } from './v-root'
import { BodyView } from './v-body'
import { RootScope, BodyScope } from 'wdc-cube-tutorial-presentation/root'

export { RootView } from './v-root'

export function registerViews(rv = ViewFactory.register) {
    rv(RootScope, RootView)
    rv(BodyScope, BodyView)
}

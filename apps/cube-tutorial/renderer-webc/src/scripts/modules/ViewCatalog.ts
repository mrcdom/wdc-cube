import { ViewFactory } from 'wdc-cube-webc'

import { registerViews as registerRoot } from './index'
import { registerViews as registerRestricted } from './restricted'
import { registerViews as registerSubscriptions } from './subscriptions'
import { registerViews as registerTodoMvc } from './todo-mvc'

/** Every scope→tag pair, in one place. */
export function registerAllViews() {
    const define = ViewFactory.define
    registerRoot(define)
    registerTodoMvc(define)
    registerSubscriptions(define)
    registerRestricted(define)
}

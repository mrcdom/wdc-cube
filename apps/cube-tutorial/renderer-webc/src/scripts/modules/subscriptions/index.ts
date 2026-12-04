import type { ViewFactory } from 'wdc-cube-webc'
import { SubscriptionsDetailScope, SubscriptionsScope } from 'wdc-cube-tutorial-presentation/subscriptions'

import { SubscriptionsDetailView } from './detail/v-subscriptions-detail'
import { SubscriptionsView } from './v-subscriptions'

export function registerViews(define: (typeof ViewFactory)['define']) {
    define('v-subscriptions', SubscriptionsScope, SubscriptionsView)
    define('v-subscriptions-detail', SubscriptionsDetailScope, SubscriptionsDetailView)
}

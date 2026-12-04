import type { RootPresenter } from '../root.presenter'
import { RootKeys } from '../root.key'

export class SubscriptionsKeys extends RootKeys {
    static readonly place = RootKeys.place.child('subscriptions', async (app: RootPresenter) => {
        const { SubscriptionsPresenter } = await import('./subscriptions.presenter')
        return new SubscriptionsPresenter(app)
    })
}

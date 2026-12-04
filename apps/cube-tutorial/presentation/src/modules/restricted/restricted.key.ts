import type { RootPresenter } from '../root.presenter'
import { RootKeys } from '../root.key'

export class RestrictedKeys extends RootKeys {
    static readonly place = RootKeys.place.child('restricted', async (app: RootPresenter) => {
        const { RestrictedPresenter } = await import('./restricted.presenter')
        return new RestrictedPresenter(app)
    })
}

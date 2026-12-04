import { Places } from '../RouteConsts'
import { RootKeys } from '../root.key'

export class SubstriptionsKeys extends RootKeys {
    public get place() {
        return Places.subscriptions
    }
}

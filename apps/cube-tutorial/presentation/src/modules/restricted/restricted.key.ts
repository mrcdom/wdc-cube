import { Places } from '../RouteConsts'
import { RootKeys } from '../root.key'

export class RestrictedKeys extends RootKeys {
    public get place() {
        return Places.restricted
    }
}

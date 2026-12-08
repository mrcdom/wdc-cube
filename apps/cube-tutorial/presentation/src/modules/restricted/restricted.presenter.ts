import { Logger, CubePresenter, ScopeSlot, FlipIntent } from 'wdc-cube'
import { RootPresenter } from '../root.presenter'
import { RestrictedKeys } from './restricted.key'
import { RestrictedScope } from './restricted.scope'

const LOG = Logger.get('RestrictedPresenter')

export class RestrictedPresenter extends CubePresenter<RootPresenter, RestrictedScope> {
    private readonly detailSlot: ScopeSlot = (scope) => {
        this.scope.detail = scope
    }

    public constructor(app: RootPresenter) {
        super(app, new RestrictedScope())
    }

    public override release() {
        super.release()
        LOG.info('Finalized')
    }

    public override async applyParameters(
        intent: FlipIntent,
        initialization: boolean,
        last: boolean
    ): Promise<boolean> {
        const keys = new RestrictedKeys(this.app, intent)

        // Read on every call, since the level above may change its mind between flips,
        // and before the keys hand the same name to the level below.
        const parentSlot = keys.parentSlot

        if (initialization) {
            LOG.info('Initialized')
        }

        if (last) {
            this.detailSlot(undefined)
        } else {
            keys.parentSlot = this.detailSlot
        }

        parentSlot(this.scope)

        return true
    }
}

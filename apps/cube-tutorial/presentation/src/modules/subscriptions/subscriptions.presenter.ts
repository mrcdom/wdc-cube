import { Logger, CubePresenter, ScopeSlot, FlipIntent, NOOP_VOID } from 'wdc-cube'
import { RootPresenter } from '../root.presenter'
import { TutorialService, type SiteItemType } from '../../services/TutorialService'
import { SubscriptionsKeys } from './subscriptions.key'
import { SubscriptionsDetailKeys } from './detail/subscriptions-detail.key'
import { SubscriptionsScope } from './subscriptions.scope'

const LOG = Logger.get('SubscriptionsPresenter')

// @Inject
const tutorialService = TutorialService.INSTANCE

export class SubscriptionsPresenter extends CubePresenter<RootPresenter, SubscriptionsScope> {
    private parentSlot: ScopeSlot = NOOP_VOID
    private dialogSlot: ScopeSlot = NOOP_VOID

    public constructor(app: RootPresenter) {
        super(app, new SubscriptionsScope())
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
        const keys = new SubscriptionsKeys(this.app, intent)

        // Attributes come from the level above, which may change its mind between
        // flips: read them on every call, not only on initialization.
        this.parentSlot = keys.parentSlot
        this.dialogSlot = keys.dialogSlot

        // The screen goes up before anything is fetched.
        this.parentSlot(this.scope)

        if (initialization) {
            this.scope.onItemClicked = this.action(this.onItemClicked)

            // Loaded in parallel. The dialog below this place does not need the list, and
            // waiting here would leave a cold start into it with an empty body meanwhile.
            this.afterCommit(() =>
                this.deliver(
                    tutorialService.fetchSubscribleSites(),
                    (sites) => {
                        this.scope.sites = sites
                    },
                    (caught) => this.app.unexpected('Loading the sites', caught)
                )
            )

            LOG.info('Initialized')
        }

        if (last) {
            this.dialogSlot(undefined)
        }

        return true
    }

    protected async onItemClicked(item: SiteItemType) {
        const targetKeys = new SubscriptionsDetailKeys(this.app)
        targetKeys.siteId = item.id
        targetKeys.item = item
        await targetKeys.flip()
    }
}

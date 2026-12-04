import {
    Logger,
    ApplicationPresenter,
    HistoryManager,
    FlipIntent,
    Scope,
    type AlertSeverity,
    SingletonServices,
    NOOP_PROMISE_VOID
} from 'wdc-cube'
import { RootKeys } from './root.key'
import { TodoMvcKeys } from './todo-mvc/todo-mvc.key'
import { SubscriptionsKeys } from './subscriptions/subscriptions.key'
import { SubscriptionsDetailKeys } from './subscriptions/detail/subscriptions-detail.key'
import { RestrictedKeys } from './restricted/restricted.key'
import { RootScope, BodyScope, AlertScope, IDialogScope } from './root.scope'

const LOG = Logger.get('RootPresenter')

export class RootPresenter extends ApplicationPresenter<RootScope> {
    // :: Instance

    private readonly bodyScope = new BodyScope()
    private readonly bodySlot = this.setBodySlot.bind(this)
    private readonly dialogSlot = this.setDialogSlot.bind(this)

    private stopServices = NOOP_PROMISE_VOID

    public constructor(historyManager: HistoryManager) {
        super(historyManager, new RootScope())

        // The places an address can name. Read here, in the constructor, rather than at
        // load: the keys modules import their presenters, and by now every one has loaded.
        this.setPlaces([
            TodoMvcKeys.place,
            SubscriptionsKeys.place,
            SubscriptionsDetailKeys.place,
            RestrictedKeys.place
        ])
    }

    initialize() {
        let initialized = false

        const bootstrap = async () => {
            try {
                await this.kickStart(RootKeys.place)
                initialized = true
            } catch (error) {
                LOG.error('Initializing', error)
                this.release()
            }
        }

        bootstrap().catch(LOG.caught)

        return () => {
            if (initialized) {
                this.release()
            }
        }
    }

    public override release() {
        this.stopServices().catch(() => void 0)
        super.release()
    }

    public override async applyParameters(
        intent: FlipIntent,
        initialization: boolean,
        last?: boolean
    ): Promise<boolean> {
        const keys = new RootKeys(this, intent)

        if (initialization) {
            await this.intializeState(keys)

            // No flip to the address here. On a cold start `kickStart` calls this with
            // `last = true` even when the address points deeper, and travels there itself
            // right after. Flipping from here too made TWO flips to the same address, and
            // the second one re-applied the opening parameters over whatever the reader
            // did while the first was still loading. The `last` branch below is harmless
            // on that path: it only puts the default body back until the real flip lands.
        }

        if (last) {
            this.bodySlot(undefined)
        } else {
            keys.parentSlot = this.bodySlot
            keys.dialogSlot = this.dialogSlot
        }

        return true
    }

    private async intializeState(keys: RootKeys) {
        this.stopServices = await SingletonServices.start()

        this.scope.onHome = this.action(this.onHome)
        this.scope.onOpenTodos = this.action(this.onOpenTodos)
        this.scope.onOpenSuscriptions = this.action(this.onOpenSuscriptions)
        this.scope.onLogin = this.action(this.onOpenLogin)

        this.bodyScope.onOpenAlert = this.action(this.onOpenAlert)
        this.bodyScope.update = this.update

        this.scope.body = this.bodyScope

        LOG.info(`Initialized(${keys.toString()})`)
    }

    // :: Helper API

    public override unexpected(message: string, error: unknown) {
        super.unexpected(message, error)
        this.alert('error', 'Unexpected error', message)
    }

    public override alert(severity: AlertSeverity, title: string, message: string, onClose?: () => Promise<void>) {
        const alertScope = new AlertScope()
        alertScope.severity = severity
        alertScope.title = title
        alertScope.message = message
        alertScope.onClose = this.action(this.onCloseAlert.bind(this, onClose))
        alertScope.update = this.update
        this.scope.alert = alertScope
    }

    // :: View Actions

    protected setBodySlot(scope: Scope | undefined | null) {
        this.scope.body = scope ?? this.bodyScope
    }

    protected setDialogSlot(scope: Scope | undefined | null) {
        if (this.scope.dialog !== scope) {
            this.scope.dialog = scope as IDialogScope

            if (this.scope.dialog && !this.scope.dialog.onClose) {
                LOG.error(`Missing onClose action on scope ${this.scope.dialog.constructor.name}`)
            }
        }
    }

    protected async onCloseAlert(onClose?: () => Promise<void>) {
        this.scope.alert = undefined
        if (onClose) {
            await onClose()
        }
    }

    protected async onHome() {
        await this.flip(this.rootPlace)
    }

    protected async onOpenTodos() {
        await new TodoMvcKeys(this).flip()
    }

    protected async onOpenSuscriptions() {
        await new SubscriptionsKeys(this).flip()
    }

    protected async onOpenLogin() {
        this.alert('info', 'Working in progress...', 'No implementation to this action, yet.')
    }

    protected async onOpenAlert(severity: AlertSeverity) {
        LOG.info('onAlert clicked')
        this.alert(severity, 'Some title', 'Some message', async () => {
            LOG.info(`Alert with severity ${severity} was closed`)
        })
    }
}

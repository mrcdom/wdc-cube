import {
    ApplicationPresenter,
    FlipIntent,
    HistoryManager,
    Logger,
    NOOP_PROMISE_VOID,
    Scope,
    SingletonServices,
    type AlertSeverity
} from 'wdc-cube'

import type { Member } from '../domain'
import { createHistoryCodec } from 'wdc-cube/codec'
import { ShowcaseService } from '../services'
import { ProjectsKeys } from './project/projects/projects.key'
import { SignInKeys } from './auth/auth.key'
import { RootKeys } from './root.key'
import { ProjectKeys } from './project/project.key'
import { DashboardKeys } from './project/dashboard/dashboard.key'
import { IssuesKeys } from './project/issues/issues.key'
import { IssueDetailKeys } from './project/issues/detail/issue-detail.key'
import { CyclesKeys } from './project/cycles/cycles.key'
import { AlertScope, type IDialogScope, RootScope, NavItemScope } from './root.scope'

const LOG = Logger.get('Showcase.RootPresenter')

// @Inject
const service = ShowcaseService.INSTANCE

/**
 * The key the demonstration seals with.
 *
 * A constant in the bundle, and therefore obfuscation rather than secrecy: it
 * keeps an address from being read over a shoulder or out of a synced history,
 * and it keeps links shareable. It is not a secret and the page says so.
 */
const DEMO_KEY = new Uint8Array(32).fill(7)

/**
 * Where the switch remembers itself.
 *
 * `sessionStorage`, and the choice is the plan's rather than a convenience: a
 * key lives in memory and is mirrored here so that a reload does not lose it,
 * and never in `localStorage`, which outlives the browser and on a shared
 * machine would hand the next person the key.
 *
 * It has to be read *before* the application reads the address. `kickStart`
 * reads `historyManager.location` on its first line, so a sealed address with
 * no codec installed arrives as one meaningless parameter: the place opens with
 * nothing, which is what a link whose key has rotated looks like.
 */
const SEALED_KEY = 'cube-showcase:address-sealed'

function readSealed(): boolean {
    try {
        return sessionStorage.getItem(SEALED_KEY) === 'yes'
    } catch {
        return false
    }
}

function rememberSealed(sealed: boolean): void {
    try {
        sessionStorage.setItem(SEALED_KEY, sealed ? 'yes' : 'no')
    } catch {
        // A private window with storage blocked. The switch still works; it
        // just will not survive a reload.
    }
}

/**
 * The shell, and the only presenter that knows there is a session.
 *
 * Everything else assumes there is one, because this is what refuses to show
 * anything until there is — a place that decides whether other places may be
 * reached is the shape of the whole authorised half of an application, and it
 * is one method here.
 */
export class RootPresenter extends ApplicationPresenter<RootScope> {
    private readonly bodySlot = this.setBodySlot.bind(this)
    private readonly dialogSlot = this.setDialogSlot.bind(this)

    private stopServices = NOOP_PROMISE_VOID

    private member?: Member

    public constructor(historyManager: HistoryManager) {
        super(historyManager, new RootScope())
        // The places an address can name, read in the constructor rather than at load.
        this.setPlaces([
            SignInKeys.place,
            ProjectKeys.place,
            ProjectsKeys.place,
            DashboardKeys.place,
            IssuesKeys.place,
            IssueDetailKeys.place,
            CyclesKeys.place
        ])

        // Before anything reads the address, which `kickStart` does on its
        // first line.
        if (readSealed()) {
            historyManager.codec = createHistoryCodec(DEMO_KEY)
            this.scope.addressSealed = true
        }
    }

    public initialize() {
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
        this.stopServices().catch(() => undefined)
        super.release()
    }

    public override async applyParameters(
        intent: FlipIntent,
        initialization: boolean,
        last?: boolean
    ): Promise<boolean> {
        const keys = new RootKeys(this, intent)

        if (initialization) {
            await this.initializeState()

            // Somewhere deeper is asked for: kickStart travels there once this returns,
            // reading the address again. Flipping from here as well made two flips, the
            // second to the address as it was before the session arrived.
            const target = this.newIntentFromString(this.historyManager.location)
            if (target.place !== this.rootPlace) {
                return false
            }
        }

        if (last) {
            // Nowhere deeper was reached, so the shell decides where to send the
            // reader: the projects list, or the door.
            this.bodySlot(undefined)
            await (this.member ? new ProjectsKeys(this) : new SignInKeys(this)).flip()
            return false
        }

        keys.parentSlot = this.bodySlot
        keys.dialogSlot = this.dialogSlot

        return true
    }

    private async initializeState() {
        this.stopServices = await SingletonServices.start()

        this.scope.onSignOut = this.action(this.onSignOut)
        this.scope.onOpenProjects = this.action(this.onOpenProjects)
        this.scope.onToggleAddressSealed = this.action(this.onToggleAddressSealed)

        const session = await service.fetchSession()
        this.applySession(session?.member)

        LOG.info('Initialized')
    }

    // ========== SESSION ==========

    /** Whether a place behind the door may be entered at all. */
    public get authenticated(): boolean {
        return this.member !== undefined
    }

    public get currentMember(): Member | undefined {
        return this.member
    }

    /**
     * Sends the reader to the door, carrying where they were going.
     *
     * The showcase's claim is that a link to an issue opens that issue. A link
     * to an issue in a signed-out browser has to open the door first, and the
     * claim then depends on the door knowing what the link asked for — so the
     * intent that was refused travels with it, and the door goes back to it.
     *
     * Called without one — signing out — there is nothing to go back to.
     */
    public async demandSignIn(refused?: FlipIntent): Promise<void> {
        const keys = new SignInKeys(this)
        if (refused && refused.place !== SignInKeys.place) {
            keys.next = refused.toString()
        }
        await keys.flip()
    }

    public applySession(member?: Member) {
        this.member = member
        this.scope.member = member
        this.scope.signedIn = member !== undefined
        if (!member) {
            this.scope.navigation = []
            this.scope.projectName = undefined
        }
    }

    /**
     * What the sidebar shows, which depends on where the reader is.
     *
     * A deeper presenter says what its module offers; the shell only draws it.
     * The alternative is a shell that knows every module, which is the thing
     * this architecture exists to avoid.
     */
    public setNavigation(projectName: string | undefined, items: NavItemScope[]) {
        this.scope.projectName = projectName
        this.scope.navigation = items
    }

    public buildNavItem(label: string, icon: string, current: boolean, onSelect: () => Promise<void>): NavItemScope {
        const scope = new NavItemScope()
        scope.label = label
        scope.icon = icon
        scope.current = current
        scope.onSelect = this.action(onSelect)
        scope.update = this.update
        return scope
    }

    // ========== ALERTS ==========

    public override unexpected(message: string, error: unknown) {
        super.unexpected(message, error)
        this.alert('error', 'Something went wrong', message)
    }

    public override alert(severity: AlertSeverity, title: string, message: string, onClose?: () => Promise<void>) {
        const scope = new AlertScope()
        scope.severity = severity
        scope.title = title
        scope.message = message
        scope.onClose = this.action(this.onCloseAlert.bind(this, onClose))
        scope.update = this.update
        this.scope.alert = scope
    }

    // ========== SLOTS ==========

    protected setBodySlot(scope: Scope | undefined | null) {
        this.scope.body = scope ?? undefined
    }

    protected setDialogSlot(scope: Scope | undefined | null) {
        if (this.scope.dialog !== scope) {
            this.scope.dialog = scope as IDialogScope

            if (this.scope.dialog && !this.scope.dialog.onClose) {
                LOG.error(`Missing onClose action on scope ${this.scope.dialog.constructor.name}`)
            }
        }
    }

    // ========== ACTIONS ==========

    protected async onCloseAlert(onClose?: () => Promise<void>) {
        this.scope.alert = undefined
        if (onClose) {
            await onClose()
        }
    }

    /**
     * Seals the address, or stops.
     *
     * The key is a constant here, which is obfuscation rather than secrecy:
     * whoever opens this page has it. A real deployment derives one per user on
     * a server and hands it over at sign-in — the interface does not change,
     * only where the bytes come from.
     *
     * `updateHistory` is what republishes the address in the new form. Without
     * it the seam would only take effect on the next navigation, and the reader
     * would not see what they just asked for.
     */
    protected async onToggleAddressSealed() {
        const sealed = !this.scope.addressSealed
        this.historyManager.codec = sealed ? createHistoryCodec(DEMO_KEY) : undefined
        this.scope.addressSealed = sealed
        rememberSealed(sealed)
        this.updateHistory()
    }

    protected async onOpenProjects() {
        await new ProjectsKeys(this).flip()
    }

    protected async onSignOut() {
        await service.signOut()
        this.applySession(undefined)
        await this.demandSignIn()
    }
}

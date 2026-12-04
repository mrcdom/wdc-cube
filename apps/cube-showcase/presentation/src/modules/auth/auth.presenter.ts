import { CubePresenter, FlipIntent, Logger, NOOP_VOID, Scope, ScopeSlot, untracked } from 'wdc-cube'

import { ShowcaseService } from '../../services'
import type { RootPresenter } from '../root.presenter'
import { ProjectsKeys } from '../project/projects/projects.key'
import { SignInKeys } from './auth.key'
import { SignInScope } from './auth.scope'

const LOG = Logger.get('Showcase.SignInPresenter')

// @Inject
const service = ShowcaseService.INSTANCE

export class SignInPresenter extends CubePresenter<RootPresenter, SignInScope> {
    private parentSlot: ScopeSlot = NOOP_VOID

    /** Where to go once the reader is through, when they were sent here. */
    private readonly next = Scope.property<string | undefined>(this.scope, undefined)

    public constructor(app: RootPresenter) {
        super(app, new SignInScope())
    }

    public override async applyParameters(intent: FlipIntent, initialization: boolean): Promise<boolean> {
        const keys = new SignInKeys(this.app, intent)

        // Read on every arrival, not only the first: a reader who is bounced
        // here twice was going somewhere different the second time.
        this.next(keys.next)

        if (initialization) {
            this.parentSlot = keys.parentSlot

            // The door has no sidebar to offer.
            this.app.setNavigation(undefined, [])

            this.scope.onNameChanged = this.handleNameChanged.bind(this)
            this.scope.onSignIn = this.action(this.onSignIn)

            const members = await service.fetchMembers()
            this.scope.suggestions = members.map((member) => member.name)
            this.scope.name = this.scope.suggestions[0] ?? ''

            LOG.info('Initialized')
        }

        this.parentSlot(this.scope)
        return true
    }

    /**
     * What the address bar says while the door is open.
     *
     * The destination is written back out because the address is derived rather
     * than kept: a presenter that does not publish a parameter watches it
     * disappear from the URL on the next write, and a reload at the door would
     * then forget where the reader was sent.
     */
    public override publishParameters(intent: FlipIntent): void {
        const keys = new SignInKeys(this.app, intent)
        keys.next = this.next()
    }

    protected handleNameChanged(name: string) {
        // Not an action: it only mirrors what was typed, and redrawing the field
        // on every keystroke is how a field loses its caret.
        untracked(() => (this.scope.name = name))
    }

    protected async onSignIn() {
        const name = (this.scope.name ?? '').trim()
        if (!name) {
            this.scope.error = 'Pick a name to continue.'
            return
        }

        this.scope.busy = true
        this.scope.error = undefined

        try {
            const session = await service.signIn(name)
            this.app.applySession(session.member)

            const next = this.next()
            if (next) {
                await this.app.flipToIntentString(next)
                return
            }

            await new ProjectsKeys(this.app).flip()
        } catch (caught) {
            this.scope.error = caught instanceof Error ? caught.message : 'Could not sign in.'
        } finally {
            this.scope.busy = false
        }
    }
}

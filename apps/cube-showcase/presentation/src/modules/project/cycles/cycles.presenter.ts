import { CubePresenter, FlipIntent, Logger, NOOP_VOID, Scope, ScopeSlot } from 'wdc-cube'

import type { Cycle, Id } from '../../../domain'
import { ShowcaseService } from '../../../services'
import { IssuesKeys } from '../issues/issues.key'
import type { RootPresenter } from '../../root.presenter'
import type { ProjectPresenter } from '../project.presenter'
import { CyclesKeys } from './cycles.key'
import { CycleCardScope, CyclesScope } from './cycles.scope'

const LOG = Logger.get('Showcase.CyclesPresenter')

// @Inject
const service = ShowcaseService.INSTANCE

export class CyclesPresenter extends CubePresenter<RootPresenter, CyclesScope> {
    private parentSlot: ScopeSlot = NOOP_VOID
    private owner?: ProjectPresenter
    // Journaled: a flip changes it, and a flip that fails puts it back (rule 18 of the skill).
    private readonly projectId = Scope.property<Id | undefined>(this.scope, undefined)

    public constructor(app: RootPresenter) {
        super(app, new CyclesScope())
    }

    public override async applyParameters(intent: FlipIntent, initialization: boolean): Promise<boolean> {
        const keys = new CyclesKeys(this.app, intent)

        if (initialization) {
            this.parentSlot = keys.parentSlot
            this.owner = keys.owner
            LOG.info('Initialized')
        }

        const moved = this.projectId() !== keys.projectId
        if (moved) {
            this.projectId(keys.projectId)
            // Both, and before the slot: what is handed over has to be a
            // skeleton rather than the previous project's figures, and the
            // previous project's failure is not news about this one. Clearing
            // the error only on success left it printed above the new skeleton
            // for as long as the load took.
            this.scope.loading = true
            this.scope.error = undefined
        }

        // The slot first, so the skeleton is on screen while the request runs.
        this.parentSlot(this.scope)

        if (moved) {
            await this.load()
        }

        return true
    }

    private async load() {
        try {
            // Alongside the project's load, so it ends inside this flip too: what it
            // writes - the sidebar above all - is then this flip's own.
            const request = Promise.all([
                service.fetchCycles(this.projectId()!),
                service.fetchIssues(this.projectId()!, { perPage: 500 })
            ])
            const [cycles, page] = await (this.owner ? this.owner.alongside(request) : request)

            const now = Date.now()

            this.scope.cycles = cycles.map((cycle) => {
                const inCycle = page.items.filter((issue) => issue.cycleId === cycle.id)
                return this.buildCard(
                    cycle,
                    inCycle.length,
                    inCycle.filter((issue) => issue.state === 'done').length,
                    now
                )
            })
        } catch (caught) {
            this.scope.error = caught instanceof Error ? caught.message : 'Could not load the cycles.'
        } finally {
            this.scope.loading = false
        }
    }

    private buildCard(cycle: Cycle, total: number, done: number, now: number): CycleCardScope {
        const projectId = this.projectId()
        const scope = new CycleCardScope()
        scope.identity = cycle.id
        scope.name = cycle.name
        scope.startsAt = cycle.startsAt
        scope.endsAt = cycle.endsAt
        scope.total = total
        scope.done = done
        scope.active = Date.parse(cycle.startsAt) <= now && now <= Date.parse(cycle.endsAt)
        scope.onOpen = this.action(async () => {
            const keys = new IssuesKeys(this.app)
            keys.projectId = projectId
            keys.cycleId = cycle.id
            await keys.flip()
        })
        scope.update = this.update
        return scope
    }
}

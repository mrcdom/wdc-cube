import { CubePresenter, FlipIntent, Logger, Place, Scope } from 'wdc-cube'

import type { Id, Member, Project } from '../../domain'
import { ShowcaseService } from '../../services'
import { CyclesKeys } from './cycles/cycles.key'
import { DashboardKeys } from './dashboard/dashboard.key'
import { IssuesKeys } from './issues/issues.key'
import { IssueDetailKeys } from './issues/detail/issue-detail.key'
import type { RootPresenter } from '../root.presenter'
import { ProjectsKeys } from './projects/projects.key'
import { ProjectKeys } from './project.key'
import { ProjectScope } from './project.scope'

const LOG = Logger.get('Showcase.ProjectPresenter')

// @Inject
const service = ShowcaseService.INSTANCE

/** Which of the three the reader is standing on. */
type Section = 'dashboard' | 'issues' | 'cycles'

type ProjectKeysConstructor = new (app: RootPresenter) => ProjectKeys

/**
 * The selected project — the place everything about one project stands inside.
 *
 * The tree used to read `projects/{dashboard,issues,cycles}`, which mirrored how
 * a reader gets here rather than what these places are: issues belong to *a
 * project*, not to the list of projects. Saying so moves four things that were
 * copied into every screen up to the one place they were always about:
 *
 *   - the door, so a place inside a project never has to check the session;
 *   - the selected project, declared once in `ProjectKeys`;
 *   - the record and the people, fetched once instead of once per screen;
 *   - the sidebar, which is the same three entries whichever one is open.
 *
 * The fetch is deliberately *not* awaited here. The framework walks the path
 * from the root and awaits each step, so anything this place waits for is time
 * its children have not yet started spending — the request goes out here and is
 * joined below, which leaves the project and the screen's own data in flight
 * together rather than one after the other.
 */
export class ProjectPresenter extends CubePresenter<RootPresenter, ProjectScope> {
    // Journaled rather than private: a flip changes them, and a flip that fails puts
    // them back (rule 18 of the cube skill). A load still in flight for a project the
    // failed flip asked for then finds the id changed back, and stays silent.
    private readonly projectId = Scope.property<Id | undefined>(this.scope, undefined)
    private readonly section = Scope.property<Section | undefined>(this.scope, undefined)

    private readonly loading = Scope.property<Promise<void>>(this.scope, Promise.resolve())
    private readonly record = Scope.property<Project | undefined>(this.scope, undefined)
    // The workspace's people, fetched once: not the project's, so no flip changes them.
    private peopleRequest?: Promise<Member[]>
    private people: Member[] = []

    public constructor(app: RootPresenter) {
        super(app, new ProjectScope())
    }

    public override async applyParameters(
        intent: FlipIntent,
        initialization: boolean,
        last?: boolean
    ): Promise<boolean> {
        // The door, once, for everything inside a project. A place below this
        // one does not get to run and then discover it should not have.
        if (!this.app.authenticated) {
            await this.app.demandSignIn(intent)
            return false
        }

        const keys = new ProjectKeys(this.app, intent)
        keys.owner = this

        if (initialization) {
            LOG.info('Initialized')
        }

        if (initialization || this.projectId() !== keys.projectId) {
            this.projectId(keys.projectId)
            this.record(undefined)
            // The setter hands back the load it replaces, which is not this flip's to await.
            void this.loading(this.load(keys.projectId))
        }

        if (last) {
            // Nothing deeper was named, and a project on its own is not a
            // screen: it opens on its dashboard, or on the picker when there is
            // no project to open.
            const target: ProjectKeys = this.projectId() ? new DashboardKeys(this.app) : new ProjectsKeys(this.app)
            target.projectId = this.projectId()
            await target.flip()
            return false
        }

        this.section(sectionOf(intent.place))
        this.showNavigation()

        return true
    }

    public override publishParameters(intent: FlipIntent): void {
        const keys = new ProjectKeys(this.app, intent)
        keys.projectId = this.projectId()
    }

    // ========== WHAT THE PLACES INSIDE ASK FOR ==========

    /** The project's record, once {@link whenLoaded} has settled. */
    public get project(): Project | undefined {
        return this.record()
    }

    /** Everyone who can be assigned an issue, once {@link whenLoaded} has settled. */
    public get members(): Member[] {
        return this.people
    }

    /**
     * Resolves when the record and the people are in hand. Never rejects: a failed
     * load is reported, and the screens go on with what they have.
     */
    public whenLoaded(): Promise<void> {
        return this.loading()
    }

    /**
     * Waits for a screen's own `request` and for the project's load together, and
     * settles only once BOTH have: with the request's answer, or with its failure.
     *
     * The screens inside the project call this from the flip that brought them, so the
     * project's load always ends inside that flip, and what it writes - the record, the
     * sidebar - is the flip's own: put back if the flip fails, kept if it commits. A
     * `Promise.all` gave up on the first failure and let the load land later, outside
     * any turn, where a flip failing meanwhile would take its writes back with it.
     */
    public async alongside<T>(request: PromiseLike<T>): Promise<T> {
        const [, answer] = await Promise.allSettled([this.loading(), request])
        if (answer.status === 'rejected') {
            throw answer.reason
        }
        return answer.value
    }

    private async load(projectId?: Id) {
        try {
            const [project, members] = await Promise.all([
                projectId ? service.fetchProject(projectId) : undefined,
                this.loadPeople()
            ])

            if (this.projectId() !== projectId) {
                // The reader moved to another project while this was in the air.
                return
            }

            this.record(project)
            this.people = members

            // Said again, because the project's name only exists now and it is
            // what labels the group in the sidebar.
            this.showNavigation()
        } catch (caught) {
            this.app.unexpected('Loading the project', caught)
        }
    }

    /**
     * Everyone in the workspace, fetched once.
     *
     * The people are the workspace's rather than the project's — the same list
     * answers for whoever leads a project on the picker and whoever an issue is
     * assigned to on a board — so moving from one project to another does not
     * ask for them again.
     */
    private loadPeople(): Promise<Member[]> {
        this.peopleRequest ??= service.fetchMembers()
        return this.peopleRequest
    }

    /**
     * What the shell offers while the reader is inside a project.
     *
     * One implementation rather than the three near-identical copies the three
     * screens each carried, and it is the parent's to write: these are its own
     * children, so knowing their places is knowing its own shape.
     */
    private showNavigation() {
        const projectId = this.projectId()
        if (!projectId) {
            this.app.setNavigation(undefined, [])
            return
        }

        const go = (Keys: ProjectKeysConstructor) => async () => {
            const keys = new Keys(this.app)
            keys.projectId = projectId
            await keys.flip()
        }

        this.app.setNavigation(this.record()?.name, [
            this.app.buildNavItem('Dashboard', 'dashboard', this.section() === 'dashboard', go(DashboardKeys)),
            this.app.buildNavItem('Issues', 'issues', this.section() === 'issues', go(IssuesKeys)),
            this.app.buildNavItem('Cycles', 'cycles', this.section() === 'cycles', go(CyclesKeys))
        ])
    }
}

/**
 * Which entry to mark, read from where the reader is going.
 *
 * The destination is on the intent, so no screen has to announce itself — and
 * an issue's dialog marks Issues without the list having run, which is what
 * happens when a link opens straight into one.
 */
function sectionOf(place: Place): Section | undefined {
    switch (place) {
        case DashboardKeys.place:
            return 'dashboard'
        case IssuesKeys.place:
        case IssueDetailKeys.place:
            return 'issues'
        case CyclesKeys.place:
            return 'cycles'
        default:
            return undefined
    }
}

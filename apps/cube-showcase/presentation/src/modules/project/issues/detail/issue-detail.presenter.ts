import { CubePresenter, FlipIntent, Logger, NOOP_VOID, Scope, ScopeSlot } from 'wdc-cube'

import {
    PRIORITY_LABELS,
    STATE_LABELS,
    type Id,
    type Issue,
    type IssuePriority,
    type IssueState
} from '../../../../domain'
import { ShowcaseService } from '../../../../services'
import type { RootPresenter } from '../../../root.presenter'
import type { ProjectPresenter } from '../../project.presenter'
import { IssueDetailKeys } from './issue-detail.key'
import { IssueDetailScope } from './issue-detail.scope'
import { IssuesKeys } from '../issues.key'

const LOG = Logger.get('Showcase.IssueDetailPresenter')

// @Inject
const service = ShowcaseService.INSTANCE

/**
 * One issue, shown over the list it came from.
 *
 * A dialog with a place of its own, which is the point: the URL names the open
 * issue, so a link opens straight into it, a reload leaves it open, and Back
 * closes it. The list underneath is still the place it was — nothing about it
 * was unmade to put this on top.
 */
export class IssueDetailPresenter extends CubePresenter<RootPresenter, IssueDetailScope> {
    private dialogSlot: ScopeSlot = NOOP_VOID
    private previousIntent?: FlipIntent
    /** The project this issue stands in, which knows the people an issue is assigned to. */
    private owner?: ProjectPresenter
    // Journaled: a flip changes it, and a flip that fails puts it back (rule 18 of the skill).
    private readonly issue = Scope.property<Issue | undefined>(this.scope, undefined)
    /** The issue the address names, which is the one on show or on its way. */
    private readonly issueId = Scope.property<Id | undefined>(this.scope, undefined)
    private readonly projectId = Scope.property<string | undefined>(this.scope, undefined)

    public constructor(app: RootPresenter) {
        super(app, new IssueDetailScope())
    }

    public override async applyParameters(intent: FlipIntent, initialization: boolean): Promise<boolean> {
        const keys = new IssueDetailKeys(this.app, intent)

        if (initialization) {
            // Only somewhere the reader has actually been. On a cold start
            // straight into this dialog, there is nowhere to return to and
            // `close` falls back to the list.
            if (this.app.hasNavigated) {
                this.previousIntent = this.app.newFlipIntent(this.app.lastPlace)
            }

            this.dialogSlot = keys.dialogSlot
            this.owner = keys.owner

            this.scope.onClose = this.action(this.onClose)
            this.scope.onChangeState = this.action(this.onChangeState) as unknown as (value: string) => void
            this.scope.onChangePriority = this.action(this.onChangePriority) as unknown as (value: string) => void

            LOG.info('Initialized')
        }

        // Every arrival, not only the first. This dialog is a place, so a flip
        // from one issue to another — an address edited with the dialog open, or
        // a link pasted into the same tab — keeps this presenter and only calls
        // this again. Reading the issue on initialization alone left the first
        // one on screen and republished its id over the address just asked for.
        this.projectId(keys.projectId)

        const issueId = keys.issueId ?? keys.issue?.id
        if (initialization || issueId !== this.issueId()) {
            this.issueId(issueId)
            this.issue(undefined)
            this.scope.loading = true
            this.scope.error = undefined

            // Handed over by the list, or fetched when the reader arrived by URL.
            await this.load(keys)
        }

        this.dialogSlot(this.scope)
        return true
    }

    /**
     * What the address bar says while this dialog is open.
     *
     * Only the issue: the list beneath publishes its own filters and page at the
     * same moment, and the project comes from the place both stand inside. The
     * URL carries all three without any of them being written twice.
     */
    public override publishParameters(intent: FlipIntent): void {
        const keys = new IssueDetailKeys(this.app, intent)
        // The id asked for rather than the record: a load that failed still
        // leaves the address naming the issue, so a reload tries it again.
        keys.issueId = this.issueId()
    }

    private async load(keys: IssueDetailKeys) {
        const given = keys.issue
        if (given) {
            this.apply(given)
            return
        }

        if (!keys.issueId) {
            this.scope.error = 'No issue was named.'
            this.scope.loading = false
            return
        }

        try {
            const issue = await service.fetchIssue(keys.issueId)
            if (issue) {
                this.apply(issue)
            } else {
                this.scope.error = 'That issue no longer exists.'
                this.scope.loading = false
            }
        } catch (caught) {
            this.scope.error = caught instanceof Error ? caught.message : 'Could not load the issue.'
            this.scope.loading = false
        }
    }

    private apply(issue: Issue) {
        this.issue(issue)
        this.scope.reference = issue.reference
        this.scope.title = issue.title
        this.scope.description = issue.description
        this.scope.state = issue.state
        this.scope.priority = issue.priority
        this.scope.labels = issue.labels
        // The list names the assignee from the project's people, and so does this: the
        // issue only carries the id. Left out, the dialog said nobody was assigned to an
        // issue the row behind it showed as someone's.
        this.scope.assigneeName = this.owner?.members.find((member) => member.id === issue.assigneeId)?.name
        this.scope.updatedAt = issue.updatedAt
        this.scope.loading = false
        this.scope.error = undefined
    }

    protected async onChangeState(value: string) {
        await this.save({ state: value as IssueState })
    }

    protected async onChangePriority(value: string) {
        await this.save({ priority: value as IssuePriority })
    }

    private async save(changes: Partial<Issue>) {
        const issue = this.issue()
        if (!issue) {
            return
        }

        this.scope.saving = true

        try {
            this.apply(await service.updateIssue(issue.id, changes))
            const what = changes.state ? STATE_LABELS[changes.state] : PRIORITY_LABELS[changes.priority!]
            this.app.alert('success', 'Saved', `${this.scope.reference} is now ${what}.`)
        } catch (caught) {
            this.app.unexpected('Saving the issue', caught)
        } finally {
            this.scope.saving = false
        }
    }

    protected async onClose() {
        if (this.previousIntent) {
            await this.app.flipToIntent(this.previousIntent)
            return
        }

        const target = new IssuesKeys(this.app)
        target.projectId = this.projectId()
        await target.flip()
    }
}

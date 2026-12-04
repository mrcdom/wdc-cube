import type { RootPresenter } from '../root.presenter'
import type { Id, IssuePriority, IssueState } from '../../domain'
import { ProjectKeys } from '../project/project.key'

/** Which drawing of the same list of issues. */
export type IssueView = 'list' | 'board' | 'table'

/** Prefix for the names in this file - unique in the application. */
const PREFIX = 'is'

/** Parameters: they go into the address. */
const P = {
    View: `${PREFIX}-view`,
    Sort: `${PREFIX}-sort`,
    State: `${PREFIX}-state`,
    Priority: `${PREFIX}-priority`,
    AssigneeId: `${PREFIX}-assignee`,
    CycleId: `${PREFIX}-cycle`,
    Search: `${PREFIX}-q`,
    Page: `${PREFIX}-page`
} as const

/**
 * Everything the issue list can be looking at.
 *
 * This class is the showcase's argument in one file. A filter, a page and the
 * chosen view are parameters of a place, so the address bar carries them: a
 * colleague can be sent the exact list you are looking at, a reload lands back
 * on it, and Back steps through the filters you tried. No view stores any of
 * this, and no code was written to keep the URL in step — the URL *is* the
 * state, read through here.
 */
export class IssuesKeys extends ProjectKeys {
    static readonly place = ProjectKeys.place.child('issues', async (app: RootPresenter) => {
        const { IssuesPresenter } = await import('./issues.presenter')
        return new IssuesPresenter(app)
    })

    // :: view

    public get view(): IssueView {
        const value = this._intent.getParameterAsString(P.View)
        return value === 'board' || value === 'table' ? value : 'list'
    }

    public set view(value: IssueView) {
        // The default is absent rather than spelled out: a plain list should have
        // a plain URL, and `?view=list` is noise a reader would have to ignore.
        this._intent.setParameter(P.View, value === 'list' ? undefined : value)
    }

    // :: sort

    /**
     * The ordering, as one string: `priority` ascending, `-priority` descending.
     *
     * One parameter rather than two because it is one decision, and because a
     * link should read as a sentence rather than as a form submission.
     */
    public get sort(): string | undefined {
        return this._intent.getParameterAsString(P.Sort)
    }

    public set sort(value: string | undefined) {
        this._intent.setParameter(P.Sort, value ? value : undefined)
    }

    // :: filters

    public get state(): IssueState | undefined {
        return this._intent.getParameterAsString(P.State) as IssueState | undefined
    }

    public set state(value: IssueState | undefined) {
        this._intent.setParameter(P.State, value)
    }

    public get priority(): IssuePriority | undefined {
        return this._intent.getParameterAsString(P.Priority) as IssuePriority | undefined
    }

    public set priority(value: IssuePriority | undefined) {
        this._intent.setParameter(P.Priority, value)
    }

    public get assigneeId(): Id | undefined {
        return this._intent.getParameterAsString(P.AssigneeId)
    }

    public set assigneeId(value: Id | undefined) {
        this._intent.setParameter(P.AssigneeId, value)
    }

    public get cycleId(): Id | undefined {
        return this._intent.getParameterAsString(P.CycleId)
    }

    public set cycleId(value: Id | undefined) {
        this._intent.setParameter(P.CycleId, value)
    }

    public get search(): string | undefined {
        return this._intent.getParameterAsString(P.Search)
    }

    public set search(value: string | undefined) {
        this._intent.setParameter(P.Search, value ? value : undefined)
    }

    // :: page

    public get page(): number {
        return this._intent.getParameterAsNumber(P.Page) ?? 1
    }

    public set page(value: number) {
        this._intent.setParameter(P.Page, value > 1 ? value : undefined)
    }
}

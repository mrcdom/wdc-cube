import type { RootPresenter } from '../../../root.presenter'
import type { Id, Issue } from '../../../../domain'
import { IssuesKeys } from '../issues.key'

/** Prefix for the names in this file - unique in the application. */
const PREFIX = 'dt'

/** Parameters: they go into the address. */
const P = {
    IssueId: `${PREFIX}-issue`
} as const

/** Attributes: they travel with the intent and never reach the address. */
const A = {
    record: `${PREFIX}-record`
} as const

export class IssueDetailKeys extends IssuesKeys {
    static readonly place = IssuesKeys.place.child('detail', async (app: RootPresenter) => {
        const { IssueDetailPresenter } = await import('./issue-detail.presenter')
        return new IssueDetailPresenter(app)
    })

    public get issueId(): Id | undefined {
        return this._intent.getParameterAsString(P.IssueId)
    }

    public set issueId(value: Id | undefined) {
        this._intent.setParameter(P.IssueId, value)
    }

    /**
     * The record, when the caller already has it.
     *
     * An attribute rather than a parameter: it never reaches the URL, so opening
     * the issue from the list costs no request, and arriving by link still
     * works because the presenter fetches when this is absent.
     */
    public get issue(): Issue | undefined {
        return this._intent.attributes.get(A.record) as Issue | undefined
    }

    public set issue(value: Issue | undefined) {
        this._intent.attributes.set(A.record, value)
    }
}

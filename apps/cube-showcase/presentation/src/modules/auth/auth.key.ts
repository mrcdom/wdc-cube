import type { RootPresenter } from '../root.presenter'
import { RootKeys } from '../root.key'

/** Prefix for the names in this file - unique in the application. */
const PREFIX = 'si'

/** Parameters: they go into the address. */
const P = {
    Next: `${PREFIX}-next`
} as const

export class SignInKeys extends RootKeys {
    static readonly place = RootKeys.place.child('sign-in', async (app: RootPresenter) => {
        const { SignInPresenter } = await import('./auth.presenter')
        return new SignInPresenter(app)
    })

    /**
     * Where the reader was going when the door stopped them.
     *
     * A whole intent as one parameter — `project/issues?project=p1&view=board`
     * — so it is encoded on the way in and decoded on the way out. Without that
     * it does not survive: the framework writes query values with `encodeURI`,
     * which leaves `?` and `&` alone, so the address came back parsed as
     * separate parameters and everything after the first `?` was lost. Measured:
     * `project/issues?project=p1&view=board&state=todo` read back as
     * `project/issues`.
     *
     * A parameter rather than something the shell holds, because it has to
     * survive a reload: someone who opens a link, is asked to sign in, and
     * refreshes the page should still land where they were sent.
     */
    public get next(): string | undefined {
        const value = this._intent.getParameterAsString(P.Next)
        return value ? decodeURIComponent(value) : undefined
    }

    public set next(value: string | undefined) {
        this._intent.setParameter(P.Next, value ? encodeURIComponent(value) : undefined)
    }
}

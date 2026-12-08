import { ChildPresenter, type IChildOwner } from 'wdc-cube'
import { FooterScope, ShowingOptions } from './todo-mvc.scope'

/** What the footer asks of the screen that hosts it. */
export interface FooterHost {
    /** The reader picked which items to see. */
    showing(option: ShowingOptions): Promise<void>
    /** The reader asked to drop the completed items. */
    clearCompleted(): Promise<void>
}

/** What the footer draws: the screen's state, handed over on every redraw. */
export type FooterSummary = {
    pending: number
    completed: number
    showing: ShowingOptions
}

/**
 * The footer of the to-do list: the count, the filter and the "clear completed" button.
 *
 * A child presenter in its minimal form (pattern 9.4 of the cube skill). It has no
 * state of its own: which items are showing is the screen's - read from the address
 * and published to it by the screen - and so is the list. The footer draws what the
 * screen hands it in `show()` and tells the screen, through `FooterHost`, what the
 * reader clicked.
 *
 * What the base class does here: the scope redraws in the screen's cycle, the four
 * actions take turns with the screen's, and the footer is released with the screen.
 */
export class FooterPresenter extends ChildPresenter<IChildOwner, FooterScope> {
    public constructor(
        owner: IChildOwner,
        private readonly host: FooterHost
    ) {
        // Built here rather than by the screen's scope: the screen shows the footer
        // only while the list has items, so it publishes this scope when there are.
        super(owner, new FooterScope())

        this.scope.actions.onShowAll = this.action(() => this.host.showing(ShowingOptions.ALL))
        this.scope.actions.onShowActives = this.action(() => this.host.showing(ShowingOptions.ACTIVE))
        this.scope.actions.onShowCompleteds = this.action(() => this.host.showing(ShowingOptions.COMPLETED))
        this.scope.actions.onClearCompleted = this.action(() => this.host.clearCompleted())
    }

    /**
     * Draws the summary. Called on every redraw of the screen, so a value already on
     * screen is written again unchanged - which `@observe()` takes as no change.
     */
    public show(summary: FooterSummary) {
        this.scope.count = summary.pending
        this.scope.activeTodoWord = summary.pending > 1 ? 'items' : 'item'
        this.scope.clearButtonVisible = summary.completed > 0
        this.scope.showing = summary.showing
    }
}

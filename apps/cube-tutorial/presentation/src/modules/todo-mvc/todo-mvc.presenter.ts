/*
 * Based on https://todomvc.com/examples/react
 */

import { Logger, CubePresenter, ScopeSlot, FlipIntent, ObservableArray, NOOP_VOID, Scope, untracked } from 'wdc-cube'
import { TutorialService, type TodoType } from '../../services/TutorialService'
import { RootPresenter } from '../root.presenter'
import { TodoMvcKeys } from './todo-mvc.key'
import {
    TodoMvcScope,
    HeaderScope,
    MainScope,
    ClockScope,
    FooterScope,
    ItemScope,
    ShowingOptions,
    type KeyDownEvent
} from './todo-mvc.scope'

const LOG = Logger.get('TodoMvcPresenter')

// @Inject
const tutorialService = TutorialService.INSTANCE

// :: Scopes

// :: Presentation

export class TodoMvcPresenter extends CubePresenter<RootPresenter, TodoMvcScope> {
    private parentSlot: ScopeSlot = NOOP_VOID

    private readonly headerScope = new HeaderScope()

    private readonly mainScope = new MainScope()

    private readonly clockScope = new ClockScope()

    private readonly footerScope = new FooterScope()

    private readonly itemScopes: ObservableArray<ItemScope>

    /**
     * Which list is on screen. Journaled rather than a private field: a flip changes
     * it, and a flip that fails has to put it back (rule 18 of the cube skill).
     */
    private readonly userId = Scope.property<number>(this.scope, 0)

    /**
     * Bumped on every load: a response that is no longer the latest stays silent. Private
     * and never put back by a failed flip, which would hand the same token out twice.
     */
    private pending = 0

    // ReturnType<typeof setInterval> rather than number or NodeJS.Timeout: this
    // package is consumed as source, so whoever compiles it decides which global
    // types are in scope — and those two spellings disagree between DOM and Node.
    private clockUpdateHandler?: ReturnType<typeof setInterval>

    // Not attached to any scope, but it still needs the guard because it is
    // triggered from within onHeaderSyncInputKeyDown
    private readonly addItem = this.action(this.onAddItem)

    public constructor(app: RootPresenter) {
        super(app, new TodoMvcScope())

        this.itemScopes = new ObservableArray<ItemScope>(this.mainScope)

        // Bind Events
        // onSyncInputChange/onSyncInputKeyDown are not actions: they only mirror
        // the field's state, without triggering an update or a history entry
        this.headerScope.actions.onSyncInputChange = this.onHeaderSyncInputChange.bind(this)
        this.headerScope.actions.onSyncInputKeyDown = this.onHeaderSyncInputKeyDown.bind(this)
        this.headerScope.actions.onToggleAll = this.action(this.onToggleAll)

        this.footerScope.actions.onClearCompleted = this.action(this.onClearCompleted)
        this.footerScope.actions.onShowAll = this.action(this.onShowAll)
        this.footerScope.actions.onShowActives = this.action(this.onShowActives)
        this.footerScope.actions.onShowCompleteds = this.action(this.onShowCompleteds)

        this.scope.actions.onToggleStress = this.action(this.onToggleStress)

        this.headerScope.update = this.update
        this.mainScope.update = this.update
        this.footerScope.update = this.update
        this.clockScope.update = this.update

        this.scope.header = this.headerScope

        // Hints given to presenter update debounce controller
        this.updateManager.hint(ItemScope, this.mainScope, 10)
    }

    public override release() {
        if (this.clockUpdateHandler) {
            clearInterval(this.clockUpdateHandler)
        }

        super.release()
        LOG.debug('Finalized')
    }

    public override async applyParameters(intent: FlipIntent, initialization: boolean): Promise<boolean> {
        const keys = new TodoMvcKeys(this.app, intent)

        // Every call, not only the first: the level above decides where this screen goes,
        // and a presenter that survives a flip cannot know whether it decided differently.
        this.parentSlot = keys.parentSlot

        // The screen goes up before anything is fetched, so the previous one does not
        // stay frozen in front while the list loads.
        this.parentSlot(this.scope)

        this.footerScope.showing = keys.showing

        // Loaded in parallel: nothing below this place needs the list, and waiting here
        // would hold the flip open, so a click meanwhile would publish the old address.
        if (initialization || keys.userId !== this.userId()) {
            // The list asked for goes into the scope now, so a failed flip puts it back.
            // The clock and the load wait for the commit, which a failed flip never reaches.
            this.showUser(keys.userId)
            this.afterCommit(() => this.startUser())
        }

        if (initialization) {
            LOG.debug('Initialized')
        }

        return true
    }

    public override publishParameters(intent: FlipIntent): void {
        const keys = new TodoMvcKeys(this.app, intent)
        keys.showing = this.footerScope.showing
        keys.userId = this.userId()
    }

    /** Says which list is on screen. State only: what it sets, a failed flip puts back. */
    private showUser(userId: number) {
        this.userId(userId)
        this.scope.stressMode = userId < 0
        this.mainScope.clock = userId < 0 ? this.clockScope : undefined
    }

    /** What follows the list on screen, and a failed flip could not take back. */
    private startUser() {
        this.syncClock()

        // Nothing in the flip waits for this load, so its answer is delivered: applied
        // in a turn of its own, after any flip in progress, and dropped if this
        // presenter was released meanwhile.
        const token = ++this.pending
        void this.deliver(
            tutorialService.fetchTodos(this.userId()),
            (todos) => this.showTodos(token, todos),
            (caught) => this.app.unexpected('Loading the to-do list', caught)
        )
    }

    /** The clock ticks only for the stress list. */
    private syncClock() {
        if (this.scope.stressMode && !this.clockUpdateHandler) {
            this.clockUpdateHandler = setInterval(this.handleClockUpdate.bind(this), 1000)
        } else if (!this.scope.stressMode && this.clockUpdateHandler) {
            clearInterval(this.clockUpdateHandler)
            this.clockUpdateHandler = undefined
        }
    }

    /** Within an action, which holds the turn while it waits: the answer is written directly. */
    private async loadData() {
        const token = ++this.pending
        this.showTodos(token, await tutorialService.fetchTodos(this.userId()))
    }

    private showTodos(token: number, todos: TodoType[]) {
        if (token !== this.pending) {
            return
        }

        // Reconciled by identity, not rebuilt: a row for a todo already on screen is
        // the same object afterwards, so the view keeps it, and with it the focus and
        // an edit in progress. Only the new todos get a new row; the ones that left
        // drop out with the assignment.
        const before = new Map<unknown, ItemScope>()
        for (const row of this.itemScopes) {
            before.set(row.identity, row)
        }

        this.itemScopes.assign(todos.map((todo) => this.rowOf(todo, before.get(todo.id))))
    }

    private rowOf(todo: TodoType, reuse?: ItemScope): ItemScope {
        const row = reuse ?? new ItemScope()
        // What the row stands for, so a view reconciling the list matches on the
        // todo rather than on this particular object.
        row.identity = todo.id
        // Every field of the todo, always: a reused row keeps whatever it is not
        // told. `editing` is not the todo's - it is the reader's, and keeping it is
        // the reason the row is reused.
        row.id = todo.id
        row.title = todo.title
        row.completed = todo.completed
        if (!reuse) {
            this.bindItemScopeActions(row)
        }
        return row
    }

    private bindItemScopeActions(item: ItemScope) {
        item.update = this.update
        item.actions.onToggle = this.action(this.onItemToggle.bind(this, item))
        item.actions.onEdit = this.action(this.onItemEdit.bind(this, item))
        item.actions.onKeyDown = this.action(this.onItemKeyDown.bind(this, item))
        item.actions.onBlur = this.action(this.onItemBlur.bind(this, item))
        item.actions.onDestroy = this.action(this.onItemDestroy.bind(this, item))
    }

    // A tick is not a flip's to take back, so it is written outside the journal.
    protected async handleClockUpdate() {
        untracked(() => (this.clockScope.date = new Date()))
    }

    // What the user types is written outside the journal: a flip that fails meanwhile
    // must not take it back.
    protected onHeaderSyncInputChange(value: string) {
        untracked(() => (this.headerScope.inputValue = value))
    }

    protected onHeaderSyncInputKeyDown(event: KeyDownEvent) {
        if (event.code === 'Escape') {
            untracked(() => (this.headerScope.inputValue = ''))
            return
        }

        if (event.code !== 'Enter') {
            return
        }

        event.preventDefault()

        const trimVal = this.headerScope.inputValue.trim()

        untracked(() => (this.headerScope.inputValue = ''))

        if (trimVal) {
            this.addItem(trimVal)
        }
    }

    protected onAddItem(value: string) {
        const lastUid = this.itemScopes.reduce((accum, todo) => Math.max(todo.id, accum), 0)

        const todoScope = new ItemScope()
        todoScope.identity = lastUid + 1
        todoScope.id = lastUid + 1
        todoScope.title = value
        todoScope.completed = false
        this.bindItemScopeActions(todoScope)
        this.itemScopes.push(todoScope)
    }

    /**
     * Switches between the sample list and the 1000-item generator. This is the place
     * already on screen, so it changes its own state and republishes the address rather
     * than flipping to itself: the mode still lands in the URL, and a reload keeps it.
     */
    protected async onToggleStress() {
        this.showUser(this.userId() < 0 ? 0 : -1)
        this.syncClock()
        await this.loadData()
        this.updateHistory()
    }

    protected async onToggleAll() {
        let numOfCompletedTasks = 0
        for (const itemScope of this.itemScopes) {
            if (itemScope.completed) {
                numOfCompletedTasks++
            }
        }

        const checked = numOfCompletedTasks !== this.mainScope.items.length

        for (const itemScope of this.itemScopes) {
            itemScope.completed = checked
        }
    }

    protected async onClearCompleted() {
        // removeByCriteria drops the items the predicate matches, so this has to
        // match the completed ones. The negation here removed the active items
        // instead, and had done so since the tutorial was first written.
        this.itemScopes.removeByCriteria((item) => item.completed)
    }

    protected async onShowAll() {
        this.footerScope.showing = ShowingOptions.ALL
    }

    protected async onShowActives() {
        this.footerScope.showing = ShowingOptions.ACTIVE
    }

    protected async onShowCompleteds() {
        this.footerScope.showing = ShowingOptions.COMPLETED
    }

    protected async onItemToggle(item: ItemScope) {
        item.completed = !item.completed
    }

    protected async onItemEdit(item: ItemScope) {
        for (const otherItem of this.itemScopes) {
            if (otherItem !== item) {
                otherItem.editing = false
            }
        }

        item.editing = true
    }

    protected async onItemBlur(item: ItemScope, getValue: () => string) {
        this.saveItem(item, getValue())
    }

    protected async onItemKeyDown(item: ItemScope, getValue: () => string, event: KeyDownEvent) {
        if (event.code === 'Escape') {
            this.cancelItem(item)
        } else if (event.code === 'Enter') {
            this.saveItem(item, getValue())
        }
    }

    protected async onItemDestroy(item: ItemScope) {
        this.destroy(item)
    }

    protected destroy(item: ItemScope) {
        const itemIdx = this.itemScopes.findIndex((i) => i.id === item.id)
        if (itemIdx !== -1) {
            this.itemScopes.removeByIndex(itemIdx)
        }
    }

    protected cancelItem(item: ItemScope) {
        item.editing = false
    }

    protected saveItem(item: ItemScope, val: string) {
        // Not editing means the edit already ended - by Escape, typically. A view may
        // still deliver the blur of the field it is taking away (Blazor does), and
        // that blur must not save the text the user chose to discard.
        if (!item.editing) {
            return
        }

        const trimVal = val ? val.trim() : ''
        if (trimVal) {
            item.title = trimVal
            item.editing = false
        } else {
            this.destroy(item)
        }
    }

    /**
     * This action is called just before scope changes be notified
     * to the view. This action has a debounce controller related
     * to the Presenter.update() and with scope.actions. Whenever one
     * of this methods/actions (with autoUpdate) is called, it is
     * garanteed that this event will be emited
     */
    public override onBeforeScopeUpdate() {
        let numCompletedTasks = 0
        let numPendingTasks = 0

        if (this.itemScopes.length > 0) {
            let numItems = 0

            for (const itemScope of this.itemScopes) {
                if (itemScope.completed) {
                    numCompletedTasks++
                } else {
                    numPendingTasks++
                }

                switch (this.footerScope.showing) {
                    case ShowingOptions.ACTIVE:
                        if (!itemScope.completed) {
                            this.mainScope.items.set(numItems++, itemScope)
                        }
                        break
                    case ShowingOptions.COMPLETED:
                        if (itemScope.completed) {
                            this.mainScope.items.set(numItems++, itemScope)
                        }
                        break
                    default:
                        this.mainScope.items.set(numItems++, itemScope)
                }
            }

            this.mainScope.items.length = numItems
        }

        if (numCompletedTasks > 0 || numPendingTasks > 0) {
            this.headerScope.allItemsCompleted = numPendingTasks === 0
            this.headerScope.toggleButtonVisible = true

            this.footerScope.count = numPendingTasks
            this.footerScope.activeTodoWord = numPendingTasks > 1 ? 'items' : 'item'
            this.footerScope.clearButtonVisible = numCompletedTasks > 0

            if (this.mainScope.clock || this.mainScope.items.length > 0) {
                this.scope.main = this.mainScope
            } else {
                this.scope.main = undefined
            }

            this.scope.footer = this.footerScope
        } else {
            this.headerScope.allItemsCompleted = false
            this.headerScope.toggleButtonVisible = false
            this.footerScope.count = 0
            this.footerScope.clearButtonVisible = false
            this.mainScope.items.length = 0
            this.scope.main = this.mainScope.clock ? this.mainScope : undefined
            this.scope.footer = undefined
        }
    }
}

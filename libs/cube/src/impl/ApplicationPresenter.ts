/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import { Logger } from './utils/Logger.js'
import { NOOP_VOID } from './utils/EmptyFunctions.js'
import { Place } from './Place.js'
import { FlipIntent } from './FlipIntent.js'
import { HistoryManager } from './HistoryManager.js'
import { Application } from './Application.js'
import { FlipContext } from './FlipContext.js'
import { Scope } from './Scope.js'
import { ScopeUpdateManager } from './Presenter.js'
import { ChildPresenters } from './ChildPresenter.js'

import { type IDisposable, type IUpdateManager, type ICubePresenter, mkAction, deliverAnswer } from './IPresenter.js'
import { ActionQueue } from './ActionQueue.js'

const LOG = Logger.get('ApplicationPresenter')

export class ApplicationPresenter<S extends Scope> extends Application implements ICubePresenter {
    private __scope: S

    private readonly __scopeUpdateManager: IUpdateManager

    private readonly __beforeScopeUpdateListener: () => void

    private readonly __children = new ChildPresenters()

    private __updateCount = 0

    public constructor(historyManager: HistoryManager, scope: S) {
        super(Place.ROOT, historyManager)

        this.__scope = scope

        this.__beforeScopeUpdateListener = () => {
            try {
                this.onBeforeScopeUpdate()
            } finally {
                this.__updateCount = 0
            }
        }

        this.__scopeUpdateManager = new ScopeUpdateManager(scope)
        this.__scopeUpdateManager.addOnBeforeScopeUpdateListener(this.__beforeScopeUpdateListener)

        this.__scopeUpdateManager.update(scope)

        this.__scope.update = this.update
    }

    public override release() {
        this.__children.release()
        this.__scope.update = NOOP_VOID
        this.__scope.forceUpdate = NOOP_VOID
        this.__scopeUpdateManager.removeOnBeforeScopeUpdateListener(this.__beforeScopeUpdateListener)
        this.__scopeUpdateManager.release()
        super.release()
    }

    // :: Properties

    public get scope(): S {
        return this.__scope
    }

    public get updateManager(): IUpdateManager {
        return this.__scopeUpdateManager
    }

    // :: Application Extensions

    protected override publishAllParameters(intent: FlipIntent) {
        this.publishParameters(intent)
        super.publishAllParameters(intent)
    }

    protected override async applyPathParameters(context: FlipContext, atLevel: number) {
        const intent = context.targetIntent
        const last = intent.place.id === -1
        const ok = (await this.applyParameters(intent, false, last)) && !last
        if (!ok) {
            // Accepted, and the composition stops here: the application is where it is.
            context.accept(this.rootPlace, atLevel)
            return
        }

        await super.applyPathParameters(context, atLevel)
    }

    // :: IPresenter Api

    public readonly update = this.doUpdate.bind(this)

    /**
     * Guards `fn` as an action of this presenter, bound to it: one turn at a time with
     * the rest of the application, its errors reported through `unexpected`, the scope
     * redrawn and the address refreshed after it, and dropped once this presenter is
     * released. `name` labels it in error reports - for a lambda, which has none.
     */
    // oxlint-disable-next-line typescript/no-explicit-any
    public action<T extends (...args: any[]) => any>(fn: T, name?: string): T {
        return mkAction(this, fn.bind(this) as T, name)
    }

    /**
     * Applies a service's answer as an action: once it arrives, in its own turn, after
     * any flip in progress, and not at all if this presenter was released meanwhile.
     * For a request nothing in the flip waits for; one the flip awaits writes directly.
     */
    public deliver<T>(
        answer: PromiseLike<T>,
        apply: (value: T) => unknown,
        fail?: (caught: unknown) => unknown
    ): Promise<void> {
        return deliverAnswer(this, answer, apply, fail)
    }

    protected doUpdate(optionalScope?: Scope) {
        this.__scopeUpdateManager.update(optionalScope ?? this.scope)
        this.__updateCount++
    }

    public updateIfNotDirty(scope: Scope): void {
        if (this.__updateCount === 0) {
            this.doUpdate(scope)
        }
    }

    public onBeforeScopeUpdate(): void {
        // NOOP
    }

    /**
     * Releases `child` - a `ChildPresenter`, which adopts itself - along with this
     * presenter. Hands back what unties them, for a child released first.
     */
    public adopt(child: IDisposable): () => void {
        return this.__children.adopt(child)
    }

    // :: ICubePresenter Api

    /**
     * Opens the application at the address in the history, or at `safePlace` when
     * that fails. A turn of its own: an action that arrives while it opens waits.
     */
    public async kickStart(safePlace: Place) {
        await ActionQueue.singleton().run(this, 'kickStart', () => this.doKickStart(safePlace))
    }

    private async doKickStart(safePlace: Place) {
        let intent = this.newIntentFromString(this.historyManager.location)
        try {
            await this.applyParameters(intent.redirect(this.rootPlace), true, true)

            // Read again, now: the root's initialization may have taken a while - a
            // session to fetch - and the reader may have moved meanwhile, or the root
            // itself may already have gone there. Travelling to the address read before
            // it made a second flip, to a place nobody was asking for any more.
            const location = this.historyManager.location
            if (this.hasNavigated && location === this.currentLocation()) {
                return
            }
            intent = this.newIntentFromString(location)

            if (intent.place !== this.rootPlace) {
                intent.attributes.clear()
                await this.flipToIntent(intent)
            }
        } catch (caught) {
            LOG.error(`Opening ${intent}; going to ${safePlace} instead`, caught)

            // Built from the current state, not redirected from the address: the
            // parameters that just broke the opening would break the safe place too,
            // and this time outside the try.
            intent = this.newFlipIntent(safePlace)
            intent.attributes.clear()
            await this.flipToIntent(intent)
        }
    }

    public async applyParameters(intent: FlipIntent, initialization: boolean, last: boolean): Promise<boolean> {
        LOG.debug(`applyParameters(intent=${intent}, initialization=${initialization}, last=${last}`)
        return true
    }

    // oxlint-disable-next-line typescript/no-unused-vars
    public publishParameters(intent: FlipIntent): void {
        // NOOP
    }
}

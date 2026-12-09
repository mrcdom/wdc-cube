/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import { Logger } from './utils/Logger.js'
import { NOOP_VOID } from './utils/EmptyFunctions.js'
import { Application } from './Application.js'
import { Place } from './Place.js'
import { FlipIntent, ValidParamTypes } from './FlipIntent.js'
import { Scope } from './Scope.js'
import { ScopeUpdateManager } from './Presenter.js'
import { ChildPresenters } from './ChildPresenter.js'

import {
    type ICubePresenter,
    type IDisposable,
    type IUpdateManager,
    type AlertSeverity,
    mkAction,
    deliverAnswer
} from './IPresenter.js'

const LOG = Logger.get('CubePresenter')

export type PresenterContructor<A extends Application> = { new (app: A): ICubePresenter }

export const CubePresenterInternals = {
    uninitialized: true,
    release: NOOP_VOID as (this: ICubePresenter) => void
}

export class CubePresenter<A extends Application, S extends Scope> implements ICubePresenter {
    // :: Private Fields

    private readonly __app: A

    private readonly __scope: S

    private readonly __updateManager: IUpdateManager

    private readonly __beforeScopeUpdateListener: () => void

    private readonly __children = new ChildPresenters()

    private __updateCount = 0

    private __releasePhase = 0

    public constructor(app: A, scope: S) {
        if (CubePresenterInternals.uninitialized) {
            CubePresenterInternals.release = this.internalRelease
            CubePresenterInternals.uninitialized = false
        }

        this.__app = app
        this.__scope = scope

        this.__beforeScopeUpdateListener = () => {
            try {
                this.onBeforeScopeUpdate()
            } finally {
                this.__updateCount = 0
            }
        }

        this.__updateManager = new ScopeUpdateManager(scope)

        this.__updateManager.addOnBeforeScopeUpdateListener(this.__beforeScopeUpdateListener)
        this.__updateManager.update(scope)

        this.__scope.update = this.update
    }

    // :: IDisposable API

    private internalRelease(): void {
        try {
            this.release()
        } finally {
            this.__releasePhase = 2
        }
    }

    public release(): void {
        this.__releasePhase = 1
        this.__children.release()
        this.__scope.update = NOOP_VOID
        this.__scope.forceUpdate = NOOP_VOID
        this.__updateManager.release()
        this.__releasePhase = 2
    }

    // :: IPresenter API

    public get isReleasing(): boolean {
        return this.__releasePhase === 1
    }

    public get isReleased(): boolean {
        return this.__releasePhase > 0
    }

    public get scope(): S {
        return this.__scope
    }

    public get app(): A {
        return this.__app
    }

    public get updateManager(): IUpdateManager {
        return this.__updateManager
    }

    public unexpected(message: string, error: unknown): void {
        this.__app.unexpected(message, error)
    }

    public alert(severity: AlertSeverity, title: string, message: string, onClose?: () => Promise<void>) {
        this.__app.alert(severity, title, message, onClose)
    }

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

    private doUpdate(optionalScope?: Scope) {
        this.__updateManager.update(optionalScope ?? this.scope)
        this.__updateCount++
    }

    public updateIfNotDirty(scope: Scope) {
        if (this.__updateCount === 0) {
            this.doUpdate(scope)
        }
    }

    public onBeforeScopeUpdate(): void {
        // NOOP
    }

    // :: ICubePresenter Api

    public async applyParameters(intent: FlipIntent, initialization: boolean, last: boolean): Promise<boolean> {
        LOG.debug(`applyParameters(intent=${intent}, initialization=${initialization}, last=${last}`)
        return true
    }

    // oxlint-disable-next-line typescript/no-unused-vars
    public publishParameters(intent: FlipIntent): void {
        // NOOP
    }

    public updateHistory(): void {
        this.__app.updateHistory()
    }

    /**
     * Releases `child` - a `ChildPresenter`, which adopts itself - along with this
     * presenter. Hands back what unties them, for a child released first.
     */
    public adopt(child: IDisposable): () => void {
        return this.__children.adopt(child)
    }

    /**
     * Runs `effect` once the flip in progress is committed, or at once when none is
     * running: see `Application.afterCommit`. What `applyParameters` starts and a
     * failed flip could not take back — a timer, a subscription, a request it does
     * not wait for — goes through here.
     */
    public afterCommit(effect: () => unknown): void {
        this.__app.afterCommit(effect)
    }

    public async flip(
        place: Place,
        args?: { params?: Record<string, ValidParamTypes>; attrs?: Record<string, unknown> }
    ): Promise<void> {
        // Returned, not just called: without it the caller's `await` resolved before
        // the navigation did, and a failure became an unhandled rejection instead of
        // reaching the caller's try/catch.
        return this.__app.flip(place, args)
    }

    public async flipToIntent(intent: FlipIntent): Promise<void> {
        return this.__app.flipToIntent(intent)
    }

    public async flipToIntentString(sIntent: string): Promise<void> {
        return this.__app.flipToIntentString(sIntent)
    }
}

/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import { Logger } from './utils/Logger.js'
import { NOOP_VOID } from './utils/EmptyFunctions.js'
import type { Scope } from './Scope.js'
import { ScopeJournal } from './ScopeJournal.js'
import {
    type AlertSeverity,
    type IDisposable,
    type IPresenter,
    type IUpdateManager,
    mkAction,
    deliverAnswer
} from './IPresenter.js'

const LOG = Logger.get('ChildPresenter')

/**
 * What a child presenter needs from its owner: the presenter on a face that hosts the
 * segment - a `CubePresenter`, the `ApplicationPresenter`, or another child.
 */
export interface IChildOwner extends IPresenter {
    /** Runs `effect` once the flip in progress is committed, or at once when none is. */
    afterCommit(effect: () => unknown): void

    /**
     * Releases `child` along with this presenter. Hands back what unties them, for a
     * child released first.
     */
    adopt(child: IDisposable): () => void
}

/**
 * The children an owner releases along with itself. Each one leaves the set when it is
 * released first.
 */
export class ChildPresenters {
    private readonly children = new Set<IDisposable>()

    public adopt(child: IDisposable): () => void {
        this.children.add(child)
        return () => {
            this.children.delete(child)
        }
    }

    /** Releases every child still attached, the most recent first. */
    public release(): void {
        const children = [...this.children].reverse()
        this.children.clear()
        for (const child of children) {
            try {
                child.release()
            } catch (caught) {
                LOG.error('Releasing a child presenter', caught)
            }
        }
    }
}

/**
 * The presenter of a SEGMENT of a screen: a tab, a panel, a filter bar, a selector.
 * It has no place; its owner, the presenter on the face, creates it, hands its part
 * of the work to it, and releases it.
 *
 * What a child written by hand had to remember is done here, where forgetting it
 * compiled and broke silently:
 *
 * - its scope redraws in the owner's cycle (`scope.update` is bound);
 * - `action` and `deliver` take turns like the owner's, report errors through it,
 *   and are dropped once the child - or the owner - is released;
 * - `afterCommit`, `alert`, `unexpected` and `updateHistory` go to the owner;
 * - it is released along with the owner, unless the owner releases it first, and
 *   by the undo of a failed flip that created it.
 *
 * The scope can come from either side. Built by the owner's scope as a `readonly`
 * field, it exists from the screen's first drawing and the view binds to it once -
 * the form for a segment that lives as long as the screen. Built by the child, the
 * owner publishes it in a field of its own scope - the form for children that come
 * and go (tabs, panels stacked on demand).
 */
export abstract class ChildPresenter<O extends IChildOwner, S extends Scope> implements IChildOwner {
    private readonly __owner: O

    private readonly __scope: S

    private readonly __children = new ChildPresenters()

    private readonly __detach: () => void

    private readonly __beforeScopeUpdateListener = () => this.onBeforeScopeUpdate()

    private __releasePhase = 0

    public constructor(owner: O, scope: S) {
        this.__owner = owner
        this.__scope = scope

        scope.update = this.update
        owner.updateManager.addOnBeforeScopeUpdateListener(this.__beforeScopeUpdateListener)
        this.__detach = owner.adopt(this)

        // Created by a flip that then fails, it goes with the composition that never
        // came to be: the flip's undo releases it, as it releases the presenters it made.
        ScopeJournal.active?.record(
            this,
            'alive',
            false,
            true,
            () => this.__releasePhase === 0,
            (alive) => {
                if (!alive) {
                    this.release()
                }
            }
        )
    }

    // :: IDisposable API

    /**
     * Releases what the child holds. An override releases its timers and requests,
     * then calls `super.release()`. Released once; later calls do nothing.
     */
    public release(): void {
        if (this.__releasePhase > 0) {
            return
        }

        this.__releasePhase = 1
        try {
            this.__children.release()
            this.__detach()
            this.__owner.updateManager.removeOnBeforeScopeUpdateListener(this.__beforeScopeUpdateListener)
            this.__scope.update = NOOP_VOID
        } finally {
            this.__releasePhase = 2
        }
    }

    public get isReleasing(): boolean {
        return this.__releasePhase === 1
    }

    /** Released itself, or by way of its owner: an action or answer for it is dropped. */
    public get isReleased(): boolean {
        return this.__releasePhase > 0 || this.__owner.isReleased
    }

    // :: Properties

    public get owner(): O {
        return this.__owner
    }

    public get scope(): S {
        return this.__scope
    }

    public get updateManager(): IUpdateManager {
        return this.__owner.updateManager
    }

    // :: IPresenter API

    /** Marks a scope for redrawing in the owner's cycle: this child's, by default. */
    public readonly update = (optionalScope?: Scope): void => {
        this.__owner.update(optionalScope ?? this.__scope)
    }

    public updateIfNotDirty(scope: Scope): void {
        this.__owner.updateIfNotDirty(scope)
    }

    public updateHistory(): void {
        this.__owner.updateHistory()
    }

    public unexpected(message: string, error: unknown): void {
        this.__owner.unexpected(message, error)
    }

    public alert(severity: AlertSeverity, title: string, message: string, onClose?: () => Promise<void>): void {
        this.__owner.alert(severity, title, message, onClose)
    }

    public onBeforeScopeUpdate(): void {
        // NOOP
    }

    /**
     * Guards `fn` as an action of this child, bound to it: one turn at a time with the
     * rest of the application, its errors reported, the owner's scope redrawn and its
     * identity refreshed after it, and dropped once the child or its owner is released.
     * `name` labels it in error reports - for a lambda, which has none.
     */
    // oxlint-disable-next-line typescript/no-explicit-any
    public action<T extends (...args: any[]) => any>(fn: T, name?: string): T {
        return mkAction(this, fn.bind(this) as T, name)
    }

    /** Applies a service's answer as an action of this child: see `CubePresenter.deliver`. */
    public deliver<T>(
        answer: PromiseLike<T>,
        apply: (value: T) => unknown,
        fail?: (caught: unknown) => unknown
    ): Promise<void> {
        return deliverAnswer(this, answer, apply, fail)
    }

    /** Runs `effect` once the flip in progress is committed: see `CubePresenter.afterCommit`. */
    public afterCommit(effect: () => unknown): void {
        this.__owner.afterCommit(effect)
    }

    // :: IChildOwner API

    /** A child of this child: released along with it. */
    public adopt(child: IDisposable): () => void {
        return this.__children.adopt(child)
    }
}

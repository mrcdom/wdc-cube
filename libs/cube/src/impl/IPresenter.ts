/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import { Place } from './Place.js'
import { FlipIntent, ValidParamTypes } from './FlipIntent.js'
import { Scope, ScopeConstructor } from './Scope.js'
import { ActionQueue } from './ActionQueue.js'

export type AlertSeverity = 'error' | 'success' | 'info' | 'warning'

export interface IDisposable {
    get isReleasing(): boolean

    get isReleased(): boolean

    release(): void
}

export interface IUpdateManager extends IDisposable {
    get scope(): Scope

    isAutoUpdateEnabled(): boolean
    disableAutoUpdate(): void
    emitBeforeScopeUpdate(): void

    hint(scopeCtor: ScopeConstructor, scope: Scope, maxUpdate: number): void
    update(optionalScope?: Scope): void

    addOnBeforeScopeUpdateListener(listener: () => void): void
    removeOnBeforeScopeUpdateListener(listener: () => void): void
}

export interface IPresenterOwner {
    updateHistory(): void
    unexpected(message: string, error: unknown): void

    alert(severity: AlertSeverity, title: string, message: string, onClose?: () => Promise<void>): void
}

export interface IPresenter extends IPresenterOwner, IDisposable {
    get scope(): Scope

    get updateManager(): IUpdateManager

    updateHistory(): void

    update(optionalScope?: Scope): void

    updateIfNotDirty(scope: Scope): void

    onBeforeScopeUpdate(): void
}

export interface ICubePresenter extends IPresenter {
    applyParameters(intent: FlipIntent, initialization: boolean, last?: boolean): Promise<boolean>

    publishParameters?(intent: FlipIntent): void

    updateHistory(): void

    flip(
        place: Place,
        args?: { params?: Record<string, ValidParamTypes>; attrs?: Record<string, unknown> }
    ): Promise<void>

    flipToIntent(intent: FlipIntent): Promise<void>

    flipToIntentString(sIntent: string): Promise<void>
}

/* oxlint-disable typescript/no-explicit-any */

/**
 * Guards `fn` as an action of `me`: `me` is whose turn, release and error reporting the
 * action goes by. `name` labels it in error reports; without it, the function's own
 * name, and `action` for a lambda, which has none.
 */
export function mkAction<T extends (...args: any[]) => any>(me: IPresenter, fn: T, name?: string): T {
    const fnName = `${me.constructor.name}.${name ?? (stripBound(fn.name) || 'action')}`

    // A turn of its own: it waits for whatever is running - a flip included - and is
    // dropped if its presenter was released meanwhile. See ActionQueue.
    const actionFn = function (...args: any[]) {
        return ActionQueue.singleton().run(me, fnName, () => runGuarded(me, fnName, fn, args))
    }

    return actionFn as unknown as T
}

/**
 * Waits for `answer` outside the turns, then applies it as an action: in its own turn,
 * after any flip in progress, and not at all if the presenter was released meanwhile.
 * A rejection goes to `fail` the same way, or is reported through `unexpected`.
 */
export function deliverAnswer<T>(
    me: IPresenter,
    answer: PromiseLike<T>,
    apply: (value: T) => unknown,
    fail?: (caught: unknown) => unknown
): Promise<void> {
    const name = `${me.constructor.name}.deliver`
    const queue = ActionQueue.singleton()
    return Promise.resolve(answer).then(
        async (value) => {
            await queue.run(me, name, () => runGuarded(me, name, apply, [value]))
        },
        async (caught: unknown) => {
            const handle = fail ?? ((error: unknown) => actionOnCatch(me, name, error))
            await queue.run(me, name, () => runGuarded(me, name, handle, [caught]))
        }
    )
}

/** `fn.bind` names the result `bound fn`: the report says what the code says. */
function stripBound(name: string): string {
    return name.replace(/^(bound )+/, '')
}

function runGuarded(me: IPresenter, fnName: string, fn: (...args: any[]) => any, args: any[]) {
    try {
        const result = fn.call(me, ...args) as unknown

        // Asynchronous action: chained so the rejection is handled here and
        // the caller is not left holding a rejected promise with no handler
        if (isPromiseLike(result)) {
            return (result as Promise<unknown>)
                .catch((caught) => actionOnCatch(me, fnName, caught))
                .finally(() => actionOnFinally(me))
        }

        // Synchronous action
        actionOnFinally(me)
        return result
    } catch (caught) {
        actionOnCatch(me, fnName, caught)
        actionOnFinally(me)
        return undefined
    }
}

export function isPromiseLike(value: unknown): value is Promise<unknown> {
    const candidate = value as Promise<unknown> | undefined
    return !!candidate && typeof candidate.then === 'function' && typeof candidate.finally === 'function'
}

export function actionOnCatch(me: IPresenter, name: string, caught: unknown) {
    me.unexpected(`During execution of ${name} action`, caught)
}

export function actionOnFinally(me: IPresenter) {
    const updateManager = me.updateManager
    if (updateManager.isAutoUpdateEnabled()) {
        me.updateIfNotDirty(me.scope)
        updateManager.emitBeforeScopeUpdate()
    }
    me.updateHistory()
}

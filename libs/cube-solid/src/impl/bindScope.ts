/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import { onCleanup } from 'solid-js'
import { NOOP_VOID, ObservableArray, type Scope } from 'wdc-cube'

import { createTrigger } from './instrumentation.js'

/** Marks a scope whose lists have already been backed by signals. */
const BOUND = Symbol('wdc-cube-solid:bound')

type Bound = { readonly refresh: () => void }

type ScopeInternals = Scope & {
    [BOUND]?: Bound
    [key: string | symbol]: unknown
}

/**
 * Lends a scope the `forceUpdate` a view answers, and makes its lists reactive.
 *
 * The observed fields are not this function's business: `solidObservedProperty`
 * instrumented them when their class was built, so `scope.title` is already a
 * signal read and changing it already wakes only what reads it.
 *
 * What is left is the one thing that instrumentation cannot reach. An
 * `ObservableArray` is not an `@observe()` field — it is a plain readonly one,
 * mutated in place, that reports by calling `scope.update` itself. There is no
 * assignment to intercept and the array's identity never changes, so the only
 * honest signal for it is one that says "something in here moved", refreshed
 * when the framework says the scope did. `<For>` keyed on identity is what
 * brings the granularity back at the row.
 */
export function bindScope<S extends Scope>(scope: S): S {
    const internals = scope as unknown as ScopeInternals
    const bound = internals[BOUND] ?? install(internals)

    // The scope outlives the view, so the view only lends it a `forceUpdate`.
    scope.forceUpdate = bound.refresh
    onCleanup(() => {
        if (scope.forceUpdate === bound.refresh) {
            scope.forceUpdate = NOOP_VOID
        }
    })

    return scope
}

function install(scope: ScopeInternals): Bound {
    const lists: Array<() => void> = []

    for (const key of Object.keys(scope)) {
        const list = scope[key]
        if (!(list instanceof ObservableArray)) {
            continue
        }

        // The list stays where it is and the signal only says it moved, for the
        // same reason a field does: Solid 2 shows a write to a read only after
        // the next flush, and whoever replaced the list expects to read back the
        // one just put there.
        let current: unknown = list
        const trigger = createTrigger()
        Object.defineProperty(scope, key, {
            configurable: true,
            enumerable: true,
            get: () => {
                trigger.track()
                return current
            },
            set: (next: unknown) => {
                current = next
                trigger.wake()
            }
        })

        // `forceUpdate` fires for anything that moves in the scope, and most of
        // it has nothing to do with this list — a clock ticking beside a
        // thousand rows would otherwise rebuild all thousand every second. So
        // the refresh compares before it reports. The comparison is by
        // reference, one element at a time, which is what the reader downstream
        // would have done anyway, only without building the rows first.
        let snapshot = [...list]
        lists.push(() => {
            if (!same(snapshot, list)) {
                snapshot = [...list]
                trigger.wake()
            }
        })
    }

    // One Cube update, one Solid flush, however many lists moved inside it:
    // Solid 2 holds every write until the microtask ends, with no `batch` asked.
    const bound: Bound = { refresh: () => lists.forEach((run) => run()) }

    Object.defineProperty(scope, BOUND, { value: bound, enumerable: false })
    return bound
}

function same(snapshot: readonly unknown[], list: Iterable<unknown>): boolean {
    let index = 0
    for (const item of list) {
        if (index >= snapshot.length || snapshot[index] !== item) {
            return false
        }
        index++
    }
    return index === snapshot.length
}

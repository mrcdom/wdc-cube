/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import { createSignal } from 'solid-js'
import {
    Observable,
    observedProperty,
    type FieldMetadata,
    type GenericObject,
    type ScopeInstrumentation
} from 'wdc-cube'

/** Where a scope keeps the signal standing behind each of its observed fields. */
const SIGNALS = Symbol('wdc-cube-solid:signals')

type Instrumented = { [SIGNALS]?: Map<string, Trigger> }

/** A subscription point with no value of its own: read to listen, pulled to wake. */
export type Trigger = { readonly track: () => void; readonly wake: () => void }

/**
 * How a scope reports its changes when SolidJS is drawing.
 *
 * The framework's own accessor is what still compares, stores, and calls
 * `scope.update` — this asks for it by name and wraps it, so a change means
 * exactly what it meant before. What is added is a signal per field, created on
 * the instance the first time that field is read.
 *
 * That is the whole difference between the two renderers of the same
 * presentation layer. Under the default, a field changing marks the scope and a
 * view redraws. Under this one, a field changing wakes the expressions that read
 * that field, and nothing else in the page moves.
 */
export const solidInstrumentation: ScopeInstrumentation = (prototype: GenericObject, fields: FieldMetadata[]) => {
    for (const field of fields) {
        Reflect.defineProperty(prototype, field.key, signalBacked(field, observedProperty(field.key, field)))
    }
}

/**
 * Installs the instrumentation. Call it before anything constructs a scope —
 * the framework says so with an exception if it is late.
 */
export function useSolidScopes(): void {
    Observable.setInstrumentation(solidInstrumentation)
}

/**
 * A signal that carries no value, only the news that something moved.
 *
 * Solid 2 does not show a write to a read until the next flush: `setX(1); x()`
 * still answers the old value. A presenter cannot live with that — it assigns a
 * field and reads it back on the next line — so the value stays where the
 * framework stores it, and the signal is only what an expression subscribes to.
 * Reading a field always answers the value just written, and whatever read it
 * inside a computation runs again when Solid flushes.
 *
 * Carrying no value is also what keeps a function stored in a field a value:
 * handed to `createSignal`, a function is a computation to derive from.
 *
 * `ownedWrite` because the writes are the presenter's, and a presenter does not
 * know where Solid stands when it makes them — a scope may well be filled while
 * a component body runs, which Solid 2 otherwise refuses.
 */
export function createTrigger(): Trigger {
    const [read, write] = createSignal(0, { ownedWrite: true })
    return { track: read, wake: () => write((version) => version + 1) }
}

function signalBacked(field: FieldMetadata, base: PropertyDescriptor): PropertyDescriptor {
    const read = base.get
    const write = base.set

    if (!read || !write) {
        return base
    }

    return {
        configurable: base.configurable,
        enumerable: base.enumerable,

        get(this: Instrumented) {
            triggerOf(this, field.key).track()
            return read.call(this)
        },

        set(this: Instrumented, value: unknown) {
            const before = read.call(this)
            write.call(this, value)
            // Compared after the fact rather than against `value`: the
            // framework's setter is what decides whether the write was taken.
            // A field nobody has read has no signal yet, and nobody to wake.
            if (read.call(this) !== before) {
                this[SIGNALS]?.get(field.key)?.wake()
            }
        }
    }
}

function triggerOf(target: Instrumented, key: string): Trigger {
    let triggers = target[SIGNALS]
    if (!triggers) {
        triggers = new Map()
        Object.defineProperty(target, SIGNALS, { value: triggers, enumerable: false })
    }

    let trigger = triggers.get(key)
    if (!trigger) {
        trigger = createTrigger()
        triggers.set(key, trigger)
    }

    return trigger
}

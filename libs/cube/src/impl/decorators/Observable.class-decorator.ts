/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

/* oxlint-disable typescript/no-explicit-any */

import { Scope } from '../Scope.js'
import { ScopeJournal } from '../ScopeJournal.js'

export type GenericObject = Record<string | symbol, unknown>

export type FieldMetadata = {
    key: string
    type: unknown
    /** A value a failed flip leaves as the flip set it: see `observe({ kept: true })`. */
    kept?: boolean
}

export type ObservedPropertyOptions = {
    /**
     * Left out of the journal a flip keeps: a failed flip leaves it as it was set.
     * For what is said to the user rather than part of the composition.
     */
    kept?: boolean
}

const COPY_INITIAL_VALUES_ACTION: symbol = Symbol('wdc-cube:initializeValues')

/** Marks the prototype of a class `@Observable` made: where a subclass stops looking. */
const OBSERVABLE_CLASS: symbol = Symbol('wdc-cube:observable')

/**
 * The fields a class instruments: its own, and those of the classes it extends up to
 * the nearest `@Observable` one, which instruments the rest. Base first; a field
 * declared again lower in the chain takes the place, and the options, of the base's.
 */
function ownFields(prototype: GenericObject): FieldMetadata[] {
    const levels: FieldMetadata[][] = []
    for (
        let level: GenericObject | null = prototype;
        level && level !== Object.prototype && !Object.hasOwn(level, OBSERVABLE_CLASS);
        level = Reflect.getPrototypeOf(level) as GenericObject | null
    ) {
        if (Object.hasOwn(level, Observable.PROPERTY_OBSERVERS_METADATA)) {
            levels.unshift(level[Observable.PROPERTY_OBSERVERS_METADATA] as FieldMetadata[])
        }
    }

    const byKey = new Map<string, FieldMetadata>()
    for (const field of levels.flat()) {
        byKey.delete(field.key)
        byKey.set(field.key, field)
    }
    return [...byKey.values()]
}

/**
 * Makes a scope class report its changes: given the fields `@observe()`
 * catalogued, install whatever accessors that reporting needs.
 *
 * This is the whole of what `@Observable` does to a class, and a view
 * technology can take it over. What comes back through those accessors is then
 * that technology's business — a scope-wide notification, as the default does,
 * or a signal per field, as SolidJS wants.
 */
export type ScopeInstrumentation = (prototype: GenericObject, fields: FieldMetadata[]) => void

/**
 * The accessor the framework installs for one field: it compares, stores, and
 * tells the scope it changed.
 *
 * Exported so an instrumentation can wrap it instead of restating it. What a
 * change *means* is worth keeping in one place even when what it *notifies* is
 * not.
 */
export function observedProperty(key: string, options?: ObservedPropertyOptions): PropertyDescriptor {
    return buildObservedProperty(key, options?.kept === true)
}

/** What the framework does when nothing takes over. */
export const defaultInstrumentation: ScopeInstrumentation = (prototype, fields) => {
    for (const field of fields) {
        Reflect.defineProperty(prototype, field.key, observedProperty(field.key, field))
    }
}

let instrumentation: ScopeInstrumentation = defaultInstrumentation
let instrumented = false

/**
 * Makes a scope class report its changes: every `@observe()` field it declares, and
 * those of the classes it extends up to the nearest one that is `@Observable` itself.
 *
 * A chain can carry the decorator at every level - an abstract base included. Each
 * level instruments its own fields, and puts back the initial values its own
 * constructor wrote; a field is never instrumented twice along the chain.
 */
export function Observable<T extends abstract new (...args: any[]) => object>(ctor: T): T {
    // Extended as a concrete class: the subclass made here is only ever built through
    // a concrete class below it when `ctor` is abstract, and the decorated class keeps
    // its own type - abstract stays abstract.
    const base = ctor as unknown as new (...args: any[]) => object

    // Known now: field decorators run when the class is defined, before this one.
    const fields = ownFields(ctor.prototype as GenericObject)

    let init = (prototype: GenericObject) => {
        instrumentation(prototype, fields)
        instrumented = true

        // Independent of who instrumented: a field initialised in the
        // constructor may have landed as an own property, shadowing the accessor
        // just installed, so it is read back, removed, and written again through
        // that accessor.
        //
        // Whether it landed there at all depends on how the class was compiled.
        // Native class fields define an own property on every instance, so every
        // instance needs this. Assignment semantics only reach the accessor once
        // it exists, which is true from the second instance onwards — and then
        // there is nothing to copy. The guard is what tells the two apart, and
        // it is worth having: `delete` is what drops an object into V8's
        // dictionary mode, so not running it is not only faster, it keeps the
        // scope a fast object.
        const actions: string[] = []
        for (let index = 0; index < fields.length; index++) {
            const field = fields[index]
            actions.push(`if (Object.hasOwn(this, '${field.key}')) {`)
            actions.push(`  const v${index} = this.${field.key};`)
            actions.push(`  Reflect.deleteProperty(this, '${field.key}');`)
            actions.push(`  this.${field.key} = v${index};`)
            actions.push(`}`)
        }
        // Generated once per class, from field names the class itself declared: one
        // straight-line function the engine can inline, instead of a loop over the
        // fields on every scope built.
        // oxlint-disable-next-line typescript/no-implied-eval
        const copyInitialValuesAction = new Function(actions.join('\n'))
        prototype[COPY_INITIAL_VALUES_ACTION] = copyInitialValuesAction
        init = () => copyInitialValuesAction
        return copyInitialValuesAction
    }

    const observableScopeClass = class extends base {
        constructor(...args: any[]) {
            super(...args)
            if (fields.length > 0) {
                const copyInitialValues = init(observableScopeClass.prototype as unknown as GenericObject)
                copyInitialValues.call(this)
            }
        }
    }

    Reflect.defineProperty(observableScopeClass.prototype, OBSERVABLE_CLASS, { value: true, enumerable: false })

    Reflect.defineProperty(observableScopeClass, 'name', {
        configurable: false,
        enumerable: false,
        writable: false,
        value: `Observable${ctor.name}`
    })

    return observableScopeClass as unknown as T
}

Observable.PROPERTY_OBSERVERS_METADATA = Symbol('wdc-cube:scope_observers')

/**
 * Hands the instrumentation of every scope in the application to someone else.
 *
 * The default reports at the scope: a field changes, `scope.update` is called,
 * and a binding redraws from `forceUpdate`. That is what React, Angular and the
 * custom elements all want. A view technology with a finer idea of a change —
 * SolidJS, whose whole point is that one field moving should wake one
 * expression — installs its own accessors here rather than layering a second
 * set on top of these.
 *
 * It has to be set before the first scope is constructed, because the accessors
 * are installed on a class the first time one of its instances exists. Setting
 * it after that throws rather than leaving half an application reactive and the
 * other half not.
 */
Observable.setInstrumentation = (next: ScopeInstrumentation = defaultInstrumentation): void => {
    if (instrumented) {
        throw new Error(
            'Observable.setInstrumentation must be called before the first scope is constructed: ' +
                'by now some scope classes already carry the previous accessors.'
        )
    }
    instrumentation = next
}

function buildObservedProperty(key: string, kept: boolean): PropertyDescriptor {
    const privateKey = Symbol(key)
    return {
        configurable: false,
        enumerable: true,
        get: function (this: Record<string | symbol, unknown>) {
            return this[privateKey]
        },
        set: function (this: Record<string | symbol, unknown>, newValue: unknown) {
            const oldValue = this[privateKey]
            if (oldValue !== newValue) {
                const journal = kept ? undefined : ScopeJournal.active
                if (journal) {
                    // Put back through the public accessor, so whoever instrumented
                    // it (a Solid signal) hears of the value coming back.
                    journal.record(
                        this,
                        privateKey,
                        oldValue,
                        newValue,
                        () => this[privateKey],
                        (value) => {
                            this[key] = value
                        }
                    )
                }

                this[privateKey] = newValue
                const scope = this as unknown as Scope
                scope.update(scope)
            }
        }
    }
}

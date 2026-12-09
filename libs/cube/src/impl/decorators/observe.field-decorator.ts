/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import 'reflect-metadata'
import { FieldMetadata, Observable, type ObservedPropertyOptions } from './Observable.class-decorator.js'

/**
 * Makes a scope field observed: assigning it marks the scope for redrawing, and a
 * flip that changes it and then fails puts it back.
 *
 * `kept: true` leaves the field out of that: a failed flip leaves it as it was set.
 * It is for what is said to the user — a notice, an alert — which is not part of the
 * composition, and which would otherwise vanish with the very failure it explains.
 */
export function observe(options?: ObservedPropertyOptions): PropertyDecorator {
    return (target: object, key: string | symbol) => {
        if (typeof key !== 'string') {
            return
        }

        const proto = target.constructor ? target.constructor.prototype : undefined
        if (!proto) {
            return
        }

        const type = Reflect.getMetadata('design:type', target, key)
        const field: FieldMetadata = { key, type, kept: options?.kept === true }

        // The class's own list. Read through the prototype chain, a subclass found its
        // base's list and added its fields to it: the base then instrumented fields that
        // were not its own, and every class of the chain kept them in a different place.
        const metadata = Observable.PROPERTY_OBSERVERS_METADATA
        if (Object.hasOwn(proto, metadata)) {
            ;(proto[metadata] as FieldMetadata[]).push(field)
        } else {
            Reflect.defineProperty(proto, metadata, { value: [field], enumerable: false, configurable: true })
        }
    }
}

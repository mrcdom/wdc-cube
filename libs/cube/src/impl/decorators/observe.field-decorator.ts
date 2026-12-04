/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube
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
        const properties = proto[Observable.PROPERTY_OBSERVERS_METADATA] as FieldMetadata[]

        const field: FieldMetadata = { key, type, kept: options?.kept === true }
        if (properties) {
            properties.push(field)
        } else {
            proto[Observable.PROPERTY_OBSERVERS_METADATA] = [field]
        }
    }
}

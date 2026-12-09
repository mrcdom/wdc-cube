/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import { isFunction, isObject } from './utils/TypeGuards.js'
import { Place, PlaceCreator } from './Place.js'
import { NOOP_VOID } from './utils/EmptyFunctions.js'

export type CubeTree = {
    [key: string]: CubeTree | PlaceCreator
}

/**
 * @deprecated Declare places in the keys classes, with `Parent.place.child(segment,
 * factory)`, and hand the application the list of them with `setPlaces`.
 */
export class CubeBuilder {
    public static build(routers: CubeTree) {
        for (const [key, value] of Object.entries(routers)) {
            doBuild(Place.ROOT, '/' + key, value as Record<string, unknown>)
        }
    }

    public static lazyBuild(routers: CubeTree) {
        let prepare = () => {
            CubeBuilder.build(routers)
        }
        return () => {
            prepare()
            prepare = NOOP_VOID
        }
    }
}

function doBuild(parent: Place, path: string, routers: Record<string, unknown>) {
    const placeCreator = routers.presenter as PlaceCreator | undefined
    if (placeCreator && isFunction(placeCreator)) {
        const place = placeCreator(path, parent)

        for (const [key, value] of Object.entries(routers)) {
            if (key !== 'presenter' && isObject(value)) {
                doBuild(place, path + '/' + key, value as Record<string, unknown>)
            }
        }
    }
}

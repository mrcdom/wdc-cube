/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import type { Application } from './Application.js'
import type { FlipIntent } from './FlipIntent.js'
import type { Place } from './Place.js'

/**
 * The base of an application's keys classes: what a place reads from an intent and
 * writes to it, and how to go there.
 *
 * Each keys class declares its own place, from the place of the keys it extends:
 *
 * ```ts
 * export class RootKeys extends CubeKeys<RootPresenter> {
 *     static readonly place = Place.ROOT
 * }
 *
 * export class TodoMvcKeys extends RootKeys {
 *     static readonly place = RootKeys.place.child('todos', async (app: RootPresenter) => {
 *         const { TodoMvcPresenter } = await import('./todo-mvc.presenter')
 *         return new TodoMvcPresenter(app)
 *     })
 * }
 * ```
 *
 * So the tree of keys classes is the tree of places, by construction, and no table
 * of places can drift from it. Going somewhere is `new TodoMvcKeys(app).flip()`.
 */
export abstract class CubeKeys<A extends Application = Application> {
    protected readonly _app: A
    protected readonly _intent: FlipIntent

    /**
     * Reads `intent`, or, when none is given, a new intent for this place filled in by
     * the live presenters: where the application is now, moved here.
     */
    public constructor(app: A, intent?: FlipIntent) {
        this._app = app
        this._intent = intent ?? app.newFlipIntent(this.place)
    }

    /**
     * The place this keys class declared, as `static readonly place`.
     *
     * Its own, not one inherited from the class it extends: a keys class that forgot
     * to declare one would otherwise stand for its parent's place without a word.
     */
    public get place(): Place {
        const keysClass = this.constructor as { readonly place?: Place; readonly name: string }
        if (!Object.hasOwn(keysClass, 'place') || !keysClass.place) {
            throw new Error(
                `${keysClass.name} declares no place of its own: add ` +
                    '`static readonly place = Parent.place.child(segment, factory)`'
            )
        }
        return keysClass.place
    }

    /** The place the intent goes to, which a redirect may have changed. */
    public get targetPlace(): Place {
        return this._intent.place
    }

    /** The intent these keys read and write. */
    public get intent(): FlipIntent {
        return this._intent
    }

    public flip(): Promise<void> {
        return this._app.flipToIntent(this._intent)
    }

    /** The intent, so a log line names the address rather than `[object Object]`. */
    public toString(): string {
        return this._intent.toString()
    }
}

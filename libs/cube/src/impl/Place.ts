/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import { Application } from './Application.js'

import type { PresenterContructor } from './CubePresenter.js'
import type { ICubePresenter } from './IPresenter.js'

/**
 * Builds the presenter of a place, on the flip that first reaches it.
 *
 * A function rather than a constructor, and usually an async one that imports the
 * presenter's module: a keys class names its presenter, the presenter imports the
 * keys of the places it navigates to, and those extend the keys class. A static
 * import there is a cycle, and a class read while its module is still loading is
 * `undefined`. A dynamic import resolves on the flip, when every module has loaded,
 * and loads each place's code only when it is first reached.
 *
 * ```ts
 * static readonly place = SubscriptionsKeys.place.child('detail', async (app: RootPresenter) => {
 *     const { SubscriptionsDetailPresenter } = await import('./subscriptions-detail.presenter')
 *     return new SubscriptionsDetailPresenter(app)
 * })
 * ```
 *
 * Typed with the application a presenter expects; nothing checks at run time that
 * the application passed is that one.
 */
// oxlint-disable-next-line typescript/no-explicit-any
export type PresenterFactory<A extends Application = any> = (app: A) => ICubePresenter | Promise<ICubePresenter>

/** What a place's segment cannot contain: it becomes part of the address. */
const INVALID_SEGMENT = /[/?#&]/

/**
 * One counter for every place, in creation order.
 *
 * The only thing an id has to say is "created after its parent": presenters are
 * released in descending id order, deepest first, and a child place can only be
 * built once its parent exists. There used to be a per-level generator here, but
 * the level was read before the path was built and was therefore always zero, so
 * this is what it did all along.
 */
let idGen = 0

export type PlaceCreator = (path: string, parent: Place) => Place

export class Place {
    /** @deprecated Declare places in the keys classes, with `Parent.place.child(segment, factory)`. */
    public static creator<A extends Application, NAME extends string>(
        ctor: PresenterContructor<A>,
        places: Record<NAME, Place>,
        name: NAME
    ): PlaceCreator {
        return (path, parent) => {
            return (places[name] = Place.create(path, ctor, parent))
        }
    }

    public static createDetached(name: string) {
        return new Place(name, undefined, undefined, -1)
    }

    public static create<A extends Application>(name: string, ctor: PresenterContructor<A>, parent?: Place) {
        return new Place(name, parent ?? Place.ROOT, ctor as PresenterContructor<Application>)
    }

    /** @deprecated A placeholder for the tables `Place.creator` filled; keys classes declare their places. */
    public static UNKNOWN = Place.createDetached('unknown')

    public static ROOT = Place.createDetached('/')

    public readonly id: number

    public readonly pathName: string
    public readonly path: Place[] = []

    /** What builds this place's presenter, if it has one. */
    public readonly presenterFactory?: PresenterFactory<Application>

    public constructor(
        public readonly name: string,
        public readonly parent?: Place,
        public readonly presenterCtor?: PresenterContructor<Application>,
        id?: number,
        factory?: PresenterFactory<Application>
    ) {
        this.presenterFactory = factory ?? (presenterCtor ? (app) => new presenterCtor(app) : undefined)
        this.id = typeof id === 'number' ? id : this.nextId()
        if (parent) {
            const pathNameBuilder = [] as string[]
            this.buildPath(pathNameBuilder, this)
            this.pathName = pathNameBuilder.join('/')
        } else {
            this.pathName = name
            this.path.push(this)
        }
    }

    /**
     * A place below this one, reached at `segment`, whose presenter `factory` builds.
     *
     * Its name, which is what the address carries, is `/segment` below the root and
     * `parent/segment` further down: the address of a place is the path of
     * segments to it. A keys class declares its place this way, from the place of
     * the keys it extends, so the classes and the places form the same tree.
     *
     * ```ts
     * export class TodoMvcKeys extends RootKeys {
     *     static readonly place = RootKeys.place.child('todos', async (app: RootPresenter) => {
     *         const { TodoMvcPresenter } = await import('./todo-mvc.presenter')
     *         return new TodoMvcPresenter(app)
     *     })
     * }
     * ```
     */
    public child<A extends Application>(segment: string, factory?: PresenterFactory<A>): Place {
        if (!segment || INVALID_SEGMENT.test(segment)) {
            throw new Error(`"${segment}" cannot be a place segment: it must be non-empty, without / ? # or &`)
        }

        const name = this.id === -1 ? `/${segment}` : `${this.name}/${segment}`
        return new Place(name, this, undefined, undefined, factory as PresenterFactory<Application> | undefined)
    }

    public toString(): string {
        return this.pathName
    }

    public contains(other: Place) {
        for (let i = 0; i < other.path.length; i++) {
            const a = this.path[i]
            const b = other.path[i]
            if (a !== b) {
                return false
            }
        }
        return true
    }

    private buildPath(pathNameBuilder: string[], step: Place) {
        if (step.parent) {
            this.buildPath(pathNameBuilder, step.parent)
        }

        if (step && step.id != -1) {
            pathNameBuilder.push(step.name)
            this.path.push(step)
        }
    }

    private nextId() {
        return idGen++
    }
}

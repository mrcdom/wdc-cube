/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import { Scope } from './Scope.js'
import { ScopeJournal } from './ScopeJournal.js'

/** The key under which a flip's journal keeps an observable array's items. */
const ITEMS = Symbol('items')

/**
 * The items an observable array holds, read without going through it. For test
 * tooling (the undo probe of `wdc-cube-test`), which has to see inside the array
 * and cannot reach a `#` field; not application API.
 */
export let observableArrayItems: <T>(array: ObservableArray<T>) => readonly T[]

export class ObservableArray<T> implements Iterable<T> {
    static {
        observableArrayItems = (array) => array.#items
    }

    #scope: Scope
    #items: Array<T>

    /** Bumped by every change, so a failed flip can tell whether it still holds the items. */
    #version = 0

    constructor(scope: Scope, items?: T[]) {
        this.#scope = scope
        this.#items = items ?? []
    }

    #update() {
        this.#scope.update(this.#scope)
    }

    /**
     * Called before a change: during a flip, the journal keeps a copy of the items
     * as they were, the first time.
     */
    #capture() {
        ScopeJournal.active?.capture(
            this,
            ITEMS,
            () => [...this.#items],
            () => this.#version,
            (items) => this.#restore(items as T[])
        )
    }

    /** Called after a change. */
    #changed() {
        this.#version++
        ScopeJournal.active?.wrote(this, ITEMS, this.#version)
        this.#update()
    }

    #restore(items: T[]) {
        this.#items = items
        this.#version++
        this.#update()
    }

    [Symbol.iterator]() {
        return this.#items[Symbol.iterator]()
    }

    keys() {
        return this.#items.keys()
    }

    values() {
        return this.#items.values()
    }

    get length() {
        return this.#items.length
    }

    set length(value: number) {
        if (this.#items.length !== value) {
            this.#capture()
            this.#items.length = value
            this.#changed()
        }
    }

    at(index: number) {
        return this.#items.at(index)
    }

    get(idx: number) {
        return this.#items[idx]
    }

    set(idx: number, value: T) {
        const old = this.#items[idx]
        if (old !== value) {
            this.#capture()
            this.#items[idx] = value
            this.#changed()
        }
    }

    push(value: T) {
        this.#capture()
        this.#items.push(value)
        this.#changed()
    }

    assign(array: T[]) {
        this.#capture()
        let changed = false

        if (this.#items.length !== array.length) {
            this.#items.length = array.length
            changed = true
        }

        for (let i = 0; i < array.length; i++) {
            const old = this.#items[i]
            const value = array[i]
            if (old !== value) {
                this.#items[i] = value
                changed = true
            }
        }

        if (changed) {
            this.#changed()
        }
    }

    filter(predicate: (value: T, index: number, array: T[]) => unknown, thisArg?: unknown): T[] {
        return this.#items.filter(predicate, thisArg)
    }

    map<U>(callbackfn: (value: T, index: number, array: T[]) => U, thisArg?: unknown): U[] {
        return this.#items.map(callbackfn, thisArg)
    }

    reduce<U>(
        callbackfn: (previousValue: U, currentValue: T, currentIndex: number, array: T[]) => U,
        initialValue: U
    ): U {
        return this.#items.reduce(callbackfn, initialValue)
    }

    findIndex(predicate: (value: T, index: number, obj: T[]) => unknown, thisArg?: unknown): number {
        return this.#items.findIndex(predicate, thisArg)
    }

    removeByIndex(index: number) {
        const oldLength = this.#items.length
        this.#capture()
        this.#items.splice(index, 1)
        if (oldLength !== this.#items.length) {
            this.#changed()
            return true
        }
        return false
    }

    removeByCriteria(predicate: (value: T, index: number) => boolean, thisArg?: unknown) {
        // No default for thisArg. It used to fall back to `window`, which threw
        // outside a browser and made this the one method here that could not run
        // headless — filter, map and findIndex all pass thisArg straight to the
        // native call, where omitting it simply means the callback has no this.
        const items = [] as T[]
        let changed = false
        for (let i = 0; i < this.#items.length; i++) {
            const value = this.#items[i]
            if (predicate.call(thisArg, value, i)) {
                changed = true
            } else {
                items.push(value)
            }
        }
        if (changed) {
            this.#capture()
            this.#items = items
            this.#changed()
        }

        return changed
    }

    join(separator?: string): string {
        return this.#items.join(separator)
    }

    sort(compareFn?: (a: T, b: T) => number) {
        this.#capture()
        this.#items.sort(compareFn)
        this.#changed()
        return this
    }
}

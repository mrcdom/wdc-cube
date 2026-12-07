import { describe, expect, it } from 'vitest'

import { Scope } from './Scope.js'
import { Observable, observe } from './decorators/index.js'

/**
 * `@Observable` on a class that extends another `@Observable` class: every
 * `@observe()` field of the chain reports its changes, read back what was written,
 * and a base class - abstract or not - can carry the decorator.
 */

function watch(scope: Scope) {
    const updates: Scope[] = []
    scope.update = (target?: Scope) => updates.push(target ?? scope)
    return updates
}

@Observable
abstract class BaseScope extends Scope {
    @observe() title = 'base'
}

@Observable
class ListScope extends BaseScope {
    @observe() rows: string[] = []
}

@Observable
class FormScope extends BaseScope {
    @observe() name = ''
}

@Observable
class PagedListScope extends ListScope {
    @observe() page = 1
}

// The workaround in use before: the base without the decorator, the concrete class with it
abstract class PlainBaseScope extends Scope {
    @observe() title = 'plain'
}

@Observable
class FromPlainScope extends PlainBaseScope {
    @observe() count = 0
}

@Observable
class ConcreteBaseScope extends Scope {
    @observe() title = 'concrete'
}

@Observable
class FromConcreteScope extends ConcreteBaseScope {
    @observe() extra = 0
}

@Observable
class FirstBuiltScope extends BaseScope {
    @observe() label = 'first'
}

describe('@Observable across a chain of classes', () => {
    it("keeps a subclass field's initial value on the class's first instance", () => {
        const scope = new FirstBuiltScope()
        const updates = watch(scope)

        expect(scope.label).toBe('first')
        scope.label = 'second'

        expect(updates).toHaveLength(1)
        expect(scope.label).toBe('second')
    })

    it("observes a subclass's own fields as well as the base's", () => {
        const scope = new ListScope()
        const updates = watch(scope)

        scope.rows = ['a']
        expect(updates).toHaveLength(1)
        scope.title = 'changed'
        expect(updates).toHaveLength(2)

        expect(scope.rows).toEqual(['a'])
        expect(scope.title).toBe('changed')
    })

    it('keeps the initial values of every class in the chain', () => {
        const scope = new PagedListScope()

        expect(scope.title).toBe('base')
        expect(scope.rows).toEqual([])
        expect(scope.page).toBe(1)
    })

    it('observes every level of a three-class chain', () => {
        const scope = new PagedListScope()
        const updates = watch(scope)

        scope.page = 2
        scope.rows = ['x']
        scope.title = 'deep'

        expect(updates).toHaveLength(3)
        expect([scope.page, scope.rows, scope.title]).toEqual([2, ['x'], 'deep'])
    })

    it('does not mix the fields of two sibling subclasses', () => {
        const list = new ListScope()
        const form = new FormScope()
        const listUpdates = watch(list)
        const formUpdates = watch(form)

        form.name = 'Ana'
        list.rows = ['r']

        expect(formUpdates).toHaveLength(1)
        expect(listUpdates).toHaveLength(1)
        expect(Object.keys(form)).not.toContain('rows')
        expect(Object.keys(list)).not.toContain('name')
    })

    it('leaves a base that is also built on its own with only its fields', () => {
        new FromConcreteScope()
        const base = new ConcreteBaseScope()
        const updates = watch(base)

        base.title = 'mine'
        ;(base as unknown as Record<string, unknown>).extra = 5

        expect(updates).toHaveLength(1)
        expect(base.title).toBe('mine')
    })

    it('observes a base that is built on its own and as part of a subclass', () => {
        const sub = new FromConcreteScope()
        const subUpdates = watch(sub)
        sub.title = 'sub'
        sub.extra = 1

        const base = new ConcreteBaseScope()
        const baseUpdates = watch(base)
        base.title = 'base'

        expect(subUpdates).toHaveLength(2)
        expect(baseUpdates).toHaveLength(1)
        expect([sub.title, sub.extra, base.title]).toEqual(['sub', 1, 'base'])
    })

    it("still observes an undecorated base's fields through the decorated class", () => {
        const scope = new FromPlainScope()
        const updates = watch(scope)

        scope.title = 'changed'
        scope.count = 3

        expect(updates).toHaveLength(2)
        expect([scope.title, scope.count]).toEqual(['changed', 3])
    })
})

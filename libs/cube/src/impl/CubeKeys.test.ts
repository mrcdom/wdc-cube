import { describe, expect, it, vi } from 'vitest'

import { Place } from './Place.js'
import { FlipIntent } from './FlipIntent.js'
import { HistoryManager } from './HistoryManager.js'
import { Application } from './Application.js'
import { CubePresenter } from './CubePresenter.js'
import { CubeKeys } from './CubeKeys.js'
import { Scope } from './Scope.js'
import { Logger } from './utils/Logger.js'

class MemoryHistory extends HistoryManager {
    public current = ''

    public override get location() {
        return this.current
    }

    public override update(app: Application, place: Place): void {
        this.current = app.newFlipIntent(place).toString()
    }
}

// :: Keys that declare their places
//
// root ── shop ── cart

class ShopApp extends Application {
    constructor() {
        super(RootKeys.place, new MemoryHistory())
        this.setPlaces([ShopKeys.place, CartKeys.place])
    }

    get history() {
        return this.historyManager as MemoryHistory
    }
}

class RootKeys extends CubeKeys<ShopApp> {
    static readonly place = Place.ROOT
}

class ShopKeys extends RootKeys {
    static readonly place = RootKeys.place.child('shop', (app: ShopApp) => new ShopPresenter(app))
}

class CartKeys extends ShopKeys {
    // Async, as an application writes it: the factory may load the presenter's module.
    static readonly place = ShopKeys.place.child('cart', async (app: ShopApp) => new CartPresenter(app))

    public get items(): number {
        return this._intent.getParameterAsNumber('ct-items') ?? 0
    }

    public set items(value: number) {
        this.intent.setParameter('ct-items', value || undefined)
    }
}

/** Forgot its place: it must not pass for the cart's. */
class ForgetfulKeys extends CartKeys {}

class ShopPresenter extends CubePresenter<ShopApp, Scope> {
    constructor(app: ShopApp) {
        super(app, new Scope())
    }
}

class CartPresenter extends CubePresenter<ShopApp, Scope> {
    public items = 0

    constructor(app: ShopApp) {
        super(app, new Scope())
    }

    public override async applyParameters(intent: FlipIntent): Promise<boolean> {
        this.items = new CartKeys(this.app, intent).items
        return true
    }

    public override publishParameters(intent: FlipIntent): void {
        new CartKeys(this.app, intent).items = this.items
    }
}

describe('Place.child', () => {
    it('names a place by its path of segments, as the address carries it', () => {
        expect(ShopKeys.place.name).toBe('/shop')
        expect(CartKeys.place.name).toBe('/shop/cart')
        expect(CartKeys.place.path).toEqual([ShopKeys.place, CartKeys.place])
        expect(CartKeys.place.id).toBeGreaterThan(ShopKeys.place.id)
    })

    it('refuses a segment the address could not carry', () => {
        for (const segment of ['', 'a/b', 'a?b', 'a#b', 'a&b']) {
            expect(() => Place.ROOT.child(segment)).toThrow('cannot be a place segment')
        }
    })
})

describe('CubeKeys', () => {
    it('reads its place from the class, and goes there through the factory', async () => {
        const app = new ShopApp()

        const keys = new CartKeys(app)
        keys.items = 3
        await keys.flip()

        expect(keys.place).toBe(CartKeys.place)
        expect(app.lastPlace).toBe(CartKeys.place)
        expect((app.getPresenter(CartKeys.place) as CartPresenter).items).toBe(3)
        expect(app.history.current).toBe('/shop/cart?ct-items=3')
    })

    it('starts from where the application is when no intent is given', async () => {
        const app = new ShopApp()
        await new ShopKeys(app).flip()

        const keys = new CartKeys(app)

        expect(keys.targetPlace).toBe(CartKeys.place)
        expect(keys.toString()).toBe('/shop/cart')
    })

    it('fails at once for a keys class with no place of its own', () => {
        const app = new ShopApp()

        expect(() => new ForgetfulKeys(app)).toThrow('ForgetfulKeys declares no place of its own')
    })

    it('reaches a place by address once the application lists it', async () => {
        const app = new ShopApp()

        await app.flipToIntentString('/shop/cart?ct-items=2')

        expect(app.lastPlace).toBe(CartKeys.place)
    })
})

describe('setPlaces', () => {
    it('warns when two places share a name', () => {
        const warn = vi.spyOn(Logger.get('Application'), 'warn').mockImplementation(() => undefined)
        const twin = Place.ROOT.child('shop')

        class TwinApp extends Application {
            constructor() {
                super(RootKeys.place, new MemoryHistory())
                this.setPlaces([ShopKeys.place, twin])
            }
        }
        new TwinApp()

        expect(warn).toHaveBeenCalledWith(expect.stringContaining('Two places are named "/shop"'))
        warn.mockRestore()
    })
})

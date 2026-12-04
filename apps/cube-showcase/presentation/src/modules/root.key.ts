import { CubeKeys, NOOP_VOID, Place, ScopeSlot } from 'wdc-cube'

import type { RootPresenter } from './root.presenter'

/** Prefix for the names in this file - unique in the application. */
const PREFIX = 'rt'

/** Attributes: they travel with the intent and never reach the address. */
const A = {
    parentSlot: `${PREFIX}-parent-slot`,
    dialogSlot: `${PREFIX}-dialog-slot`
} as const

/**
 * The base every other module's keys extend.
 *
 * A "keys" class is the typed face of an intent: it says which parameters a
 * place understands, and it is the only place that knows their names. A
 * presenter reads and writes them through it and never touches the URL.
 *
 * Each keys class declares its place from the place of the keys it extends, so
 * the classes are the tree of places; the root presenter lists the places an
 * address can name. Every name a keys file reads or writes starts with that
 * file's own prefix.
 */
export class RootKeys extends CubeKeys<RootPresenter> {
    static readonly place = Place.ROOT

    // :: Slots

    public get parentSlot() {
        return this._intent.getScopeSlot(A.parentSlot) ?? NOOP_VOID
    }

    public set parentSlot(value: ScopeSlot) {
        this._intent.setScopeSlot(A.parentSlot, value)
    }

    public get dialogSlot() {
        return this._intent.getScopeSlot(A.dialogSlot) ?? NOOP_VOID
    }

    public set dialogSlot(value: ScopeSlot) {
        this._intent.setScopeSlot(A.dialogSlot, value)
    }
}

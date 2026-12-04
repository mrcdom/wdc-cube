import { CubeKeys, Place, ScopeSlot, NOOP_VOID } from 'wdc-cube'
import type { RootPresenter } from './root.presenter'

/**
 * The keys of the root, and the base of every keys class in the tutorial.
 *
 * Each keys class declares its place from the place of the keys it extends
 * (`static readonly place = Parent.place.child('segment', factory)`), so the classes
 * are the tree of places. The root presenter lists the places an address can name.
 *
 * Parameter and attribute NAMES live in each keys file: a local table, and every name
 * starts with that file's two-letter PREFIX (`tm-showing`, `sd-site`). The prefix is
 * unique in the application; the rest of the name only has to be unique within its
 * file. The reason is the flip itself: an attempt to turn the cube to a face passes
 * the SAME intent through every `applyParameters` on the path, and it may redirect
 * midway. Two owners using one name overwrite each other along the way, silently. A
 * global table looked like it prevented that, but nobody consults it when naming -
 * with a prefix per keys file, adding a name only means looking at that one file.
 */

/** This file's name prefix - unique in the application. */
const PREFIX = 'rt'

/**
 * The composition slots: the one deliberate reuse of a name. Each level of the path
 * takes over visual parenthood and rewrites the SAME entry for the next level to fit
 * where it decides - which is why a presenter reads its slot on every call.
 */
const A = {
    parentSlot: `${PREFIX}-parent-slot`,
    dialogSlot: `${PREFIX}-dialog-slot`
} as const

export class RootKeys extends CubeKeys<RootPresenter> {
    static readonly place = Place.ROOT

    public allow = true

    // :: Parameters

    // :: parentSlot

    public get parentSlot() {
        return this._intent.getScopeSlot(A.parentSlot) ?? NOOP_VOID
    }

    public set parentSlot(value: ScopeSlot) {
        this._intent.setScopeSlot(A.parentSlot, value)
    }

    // :: parentSlot

    public get dialogSlot() {
        return this._intent.getScopeSlot(A.dialogSlot) ?? NOOP_VOID
    }

    public set dialogSlot(value: ScopeSlot) {
        this._intent.setScopeSlot(A.dialogSlot, value)
    }
}

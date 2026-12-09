/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import { Logger } from './utils/Logger.js'
import { Comparators } from './utils/Comparators.js'
import { Place } from './Place.js'
import { FlipIntent, ValidParamTypes } from './FlipIntent.js'
import { HistoryManager } from './HistoryManager.js'
import { FlipContext } from './FlipContext.js'
import { ScopeJournal } from './ScopeJournal.js'
import { ActionQueue } from './ActionQueue.js'

import type { AlertSeverity, ICubePresenter, IPresenterOwner } from './IPresenter.js'

const LOG = Logger.get('Application')

/**
 * What test tooling sees of a top-level flip, before it runs. Not application API:
 * it exists for the undo probe of `wdc-cube-test`, which rehearses each flip and
 * checks that the way back leaves everything as it was.
 *
 * `rehearse` runs the flip as it would run, fails it just before the commit, and
 * rolls it back. The real flip runs once the probe resolves.
 */
export type FlipProbe = (intent: FlipIntent, rehearse: () => Promise<void>) => Promise<void>

/** Where a {@link FlipProbe} is installed on an application. */
export const FLIP_PROBE: unique symbol = Symbol('wdc-cube:flip-probe')

/** Thrown at the end of a rehearsal, so it rolls back instead of committing. */
const REHEARSAL_ENDS = Symbol('wdc-cube:rehearsal-ends')

export class Application implements IPresenterOwner {
    private __placeMap: Map<string, Place>

    private __presenterMap: Map<number, ICubePresenter>

    private __rootPlace: Place

    private __lastPlace?: Place

    private __fragment?: string

    private __historyManager: HistoryManager

    private __flipContext?: FlipContext

    /**
     * An address the history moved to while a flip was running, read at the
     * moment it moved. Only the latest is kept: it is where the user wants to
     * be, and the ones before it were already left behind.
     */
    private __pendingLocation?: string

    private __historyChangeUnregister: () => void

    /** Test tooling only: see {@link FlipProbe}. */
    public [FLIP_PROBE]?: FlipProbe

    private __rehearsing = false

    private __releasePhase = 0

    public constructor(rootPlace: Place, historyManager: HistoryManager) {
        this.__rootPlace = rootPlace
        this.__historyManager = historyManager
        this.__presenterMap = new Map()
        this.__placeMap = new Map()
        this.__historyChangeUnregister = historyManager.addChangeListener(this.onHistoryChanged.bind(this))
    }

    public release(): void {
        this.__releasePhase = 1
        try {
            this.__historyChangeUnregister()

            const presenterIds = [] as number[]

            // Collect current presenters IDs
            for (const id of this.__presenterMap.keys()) {
                presenterIds.push(id)
            }

            // Release must be made in reverse order
            presenterIds.sort(Comparators.reverseOrderForNumber)

            // Release all presenters
            for (const presenterId of presenterIds) {
                const presenter = this.__presenterMap.get(presenterId)
                if (presenter) {
                    this.__presenterMap.delete(presenterId)
                    try {
                        presenter.release()
                    } catch (caught) {
                        LOG.error(`Releasing presenter ${presenter.constructor.name}`, caught)
                    }
                }
            }

            this.__presenterMap.clear()
        } finally {
            this.__releasePhase = 2
        }
    }

    public get isReleasing(): boolean {
        return this.__releasePhase === 1
    }

    public get isReleased(): boolean {
        return this.__releasePhase > 0
    }

    public get historyManager() {
        return this.__historyManager
    }

    public get rootPlace(): Place {
        return this.__rootPlace
    }

    /**
     * The place last flipped to, or the root place before anything has been.
     *
     * The fallback is what every caller inside the framework wants — somewhere
     * to resolve an intent against — but it makes this useless for asking where
     * the user came from, since it cannot tell "at the root" from "nowhere yet".
     * Ask {@link hasNavigated} first when that distinction matters.
     */
    public get lastPlace(): Place {
        return this.__lastPlace ?? this.__rootPlace
    }

    /**
     * Whether a flip has completed, which is to say whether {@link lastPlace}
     * names somewhere the user has actually been.
     *
     * False while the application is starting, including for everything a deep
     * link builds on the way in: a presenter initialised by that first flip is
     * running before any place has been committed.
     */
    public get hasNavigated(): boolean {
        return this.__lastPlace !== undefined
    }

    public get fragment(): string | undefined {
        return this.__fragment
    }

    public get fallbackPlace(): Place {
        return this.__rootPlace
    }

    protected putPresenter(place: Place, presenter: ICubePresenter) {
        this.__presenterMap.set(place.id, presenter)
    }

    public getPresenter(place: Place) {
        return this.__presenterMap.get(place.id)
    }

    public removePresenter(place: Place) {
        const presenter = this.__presenterMap.get(place.id)
        if (presenter) {
            if (this.__flipContext) {
                this.__flipContext.removePresenter(place, presenter)
            }
            this.__presenterMap.delete(place.id)
        }
        return presenter
    }

    protected publishAllParameters(intent: FlipIntent) {
        for (const presenter of this.__presenterMap.values()) {
            if (presenter.publishParameters) {
                presenter.publishParameters(intent)
            }
        }
    }

    public forEachPresenter(callbackfn: (value: ICubePresenter) => void, thisArg?: unknown) {
        const me = thisArg ?? this
        this.__presenterMap.forEach((presenter) => {
            callbackfn.call(me, presenter)
        })
    }

    public newFlipIntent(place: Place): FlipIntent {
        const intent = new FlipIntent(place)
        intent.populateAttributes(this.__flipContext?.targetIntent.attributes)
        this.publishAllParameters(intent)
        return intent
    }

    public newIntentFromString(sIntent: string): FlipIntent {
        let intent: FlipIntent
        if (sIntent) {
            // An unknown name stays where the user is: a stale or mistyped link
            // should not throw them out of what they were doing.
            const defaultPlace = this.__lastPlace ?? this.rootPlace
            intent = FlipIntent.parse(sIntent, (name) => this.__placeMap.get(name) || defaultPlace)
        } else {
            // An empty address is not an unknown one: it is the root's. Resolving
            // it to the last place made Back to the root a no-op that left the
            // user stuck in the module they were trying to leave.
            intent = new FlipIntent(this.rootPlace)
        }

        intent.populateAttributes(this.__flipContext?.targetIntent.attributes)

        return intent
    }

    public updateHistory(): void {
        this.historyManager.update(this, this.lastPlace)
    }

    /**
     * The places an address can name: the application's own list of them, or the
     * older table of `Places`. A place left out cannot be reached by address.
     */
    protected setPlaces(places: Iterable<Place> | Record<string, Place>) {
        this.__placeMap.clear()
        const list = Symbol.iterator in places ? places : Object.values(places)
        for (const place of list) {
            const other = this.__placeMap.get(place.name)
            if (other && other !== place) {
                LOG.warn(`Two places are named "${place.name}"; an address naming it reaches only the later one`)
            }
            this.__placeMap.set(place.name, place)
        }
    }

    /**
     * Goes to `place`, resolving once the navigation has landed.
     *
     * If it fails, it rejects with the failure, and the composition is exactly what
     * it was before: nothing the attempt did can be seen. Whoever asked can then
     * decide where else to go. Asked for while another flip is running, it takes
     * that flip over, as a redirect.
     */
    public async flip(
        place: Place,
        args?: { params?: Record<string, ValidParamTypes>; attrs?: Record<string, unknown> }
    ) {
        const intent = this.newFlipIntent(place)

        if (args?.params) {
            for (const [name, value] of Object.entries(args.params)) {
                intent.setParameter(name, value)
            }
        }

        if (args?.attrs) {
            for (const [name, value] of Object.entries(args.attrs)) {
                intent.attributes.set(name, value)
            }
        }

        await this.doFlipToNewPlace(intent)
    }

    public async flipToIntentString(sIntent: string) {
        const intent = this.newIntentFromString(sIntent)
        await this.doFlipToNewPlace(intent)
    }

    public async flipToIntent(intent: FlipIntent) {
        if (intent) {
            await this.doFlipToNewPlace(intent)
        } else {
            const defaultPlace = this.__lastPlace ?? this.rootPlace
            await this.doFlipToNewPlace(this.newFlipIntent(defaultPlace))
        }
    }

    protected async doFlipToNewPlace(intent: FlipIntent) {
        const context = this.__flipContext
        if (context?.rollingBack) {
            // Only a presenter's release runs while a failed flip is undone, and a
            // flip from there would build into a composition being thrown away.
            throw new Error(`Cannot flip to ${intent} while a failed flip is being undone`)
        }

        if (context) {
            context.targetIntent = intent
            const level = context.incrementAndGetLevel()
            await this.applyPathParameters(context, level)
        } else {
            // A turn of its own when none is running - a flip asked for from outside any
            // action, as a test or a bootstrap does - so actions that arrive meanwhile
            // wait for it. Asked for inside a turn, it is part of that turn.
            const close = ActionQueue.singleton().hold(`flip to ${intent}`)
            try {
                await this.doTopLevelFlip(intent)
            } finally {
                close?.()
            }
        }
    }

    private async doTopLevelFlip(intent: FlipIntent) {
        const probe = this[FLIP_PROBE]
        if (probe && !this.__rehearsing) {
            await probe(intent, () => this.rehearse(intent))

            // A flip that started while the probe ran is the one in progress
            // now, and this one joins it as any flip asked for meanwhile does.
            if (this.__flipContext) {
                await this.doFlipToNewPlace(intent)
                return
            }
        }

        const context = new FlipContext(this, intent)
        let committed = false
        let effects: Array<() => unknown> = []
        try {
            this.__flipContext = context
            ScopeJournal.active = context.journal

            await this.applyPathParameters(context, 0)

            context.commit(this.__presenterMap)
            this.__lastPlace = context.committedPlace
            committed = true
            effects = context.takeEffects()
        } catch (caught) {
            context.rollback()
            throw caught
        } finally {
            this.__flipContext = undefined
            ScopeJournal.active = undefined

            try {
                const pending = this.__pendingLocation
                this.__pendingLocation = undefined

                if (committed && pending !== undefined && pending !== this.currentLocation()) {
                    // The user moved while this flip ran. Publishing this flip's
                    // address would write over theirs and lose it, so go where they
                    // went instead; that flip publishes when it lands.
                    this.queueHistory(pending)
                } else {
                    // A failed attempt drops the pending move: it was asked of a
                    // state that never came to be.
                    this.updateHistory()
                }
            } finally {
                // Last, once the flip is over and its address published, and even
                // if publishing failed: the flip was committed. They run outside any
                // flip, so nothing they change is journaled.
                this.runEffects(effects)
            }
        }
    }

    /**
     * Runs a flip to `intent` up to the moment it would commit, then rolls it back.
     *
     * A copy of the intent goes in, so the presenters' writes to it (slots handed
     * down, parameters read back) do not reach the real flip. Nothing is published
     * and no effect kept for the commit runs: a rehearsal is not a navigation. A
     * failure is swallowed, since the real flip meets it again.
     */
    private async rehearse(intent: FlipIntent): Promise<void> {
        const trial = new FlipIntent(intent.place)
        trial.copyParametersFromIntent(intent)
        trial.copyAttributesFromIntent(intent)

        const context = new FlipContext(this, trial)
        this.__rehearsing = true
        this.__flipContext = context
        ScopeJournal.active = context.journal
        try {
            await this.applyPathParameters(context, 0)
            throw REHEARSAL_ENDS
        } catch (caught) {
            context.rollback()
            if (caught !== REHEARSAL_ENDS) {
                LOG.debug(`Rehearsal of ${intent} failed, as the flip itself will`, caught)
            }
        } finally {
            this.__flipContext = undefined
            ScopeJournal.active = undefined
            this.__rehearsing = false
        }
    }

    protected async applyPathParameters(context: FlipContext, atLevel: number) {
        const intent = context.targetIntent

        for (const place of intent.place.path) {
            if (place.id != -1 && !(await context.step(place, atLevel))) {
                break
            }
        }
    }

    protected onHistoryChanged(sender: HistoryManager) {
        // Read now, not later: once the running flip lands it publishes its own
        // address, and reading then would find that one instead of the user's.
        const location = sender.location

        if (this.__flipContext) {
            this.__pendingLocation = location
        } else if (location !== this.currentLocation()) {
            this.queueHistory(location)
        }
    }

    /** Where the application is, as an address. */
    protected currentLocation(): string {
        return this.newFlipIntent(this.lastPlace).toString()
    }

    /**
     * Follows a move in the history as a turn of its own: after whatever is running,
     * an action or a flip, and holding the turn until its flip lands.
     */
    private queueHistory(location: string) {
        void ActionQueue.singleton().run(this, 'history', () => this.followHistory(location))
    }

    private async followHistory(location: string): Promise<void> {
        // Read when the turn comes: an earlier turn may have taken the application there.
        if (location === this.currentLocation()) {
            return
        }

        const previousIntent = this.newFlipIntent(this.lastPlace)

        try {
            await this.flipToIntentString(location)
        } catch (caught) {
            LOG.error(`Invalid history location intent=${location}`, caught)

            await this.flipToIntent(previousIntent).catch((caught) => {
                LOG.error('Problems returning to source', caught)
            })
        }
    }

    /**
     * Runs `effect` once the flip in progress is committed, or at once when no flip
     * is running.
     *
     * For what a failed flip could not take back: starting or stopping a timer or a
     * subscription, a request whose answer would land on a composition that never
     * came to be. A failed flip drops the effects it kept, a redirect inherits them,
     * and they run outside the flip, so what they change in the scopes is not
     * journaled. A failure in one is reported through {@link unexpected}; the flip
     * has already gone through and stays.
     */
    public afterCommit(effect: () => unknown): void {
        const context = this.__flipContext
        if (context && !context.rollingBack) {
            context.defer(effect)
        } else {
            this.runEffects([effect])
        }
    }

    private runEffects(effects: Array<() => unknown>) {
        for (const effect of effects) {
            try {
                const result = effect()
                if (result instanceof Promise) {
                    result.catch((caught: unknown) => this.unexpected('Running an effect of a flip', caught))
                }
            } catch (caught) {
                this.unexpected('Running an effect of a flip', caught)
            }
        }
    }

    // :: Application helpers

    public unexpected(message: string, error: unknown) {
        LOG.error(message, error)
    }

    public alert(severity: AlertSeverity, title: string, message: string, onClose?: () => Promise<void>) {
        switch (severity) {
            case 'error':
                LOG.error(`${title}: ${message}`)
                break
            case 'warning':
                LOG.warn(`${title}: ${message}`)
                break
            case 'success':
                LOG.info(`${title}: ${message}`)
                break
            default:
                LOG.debug(`${title}: ${message}`)
        }

        if (onClose) {
            onClose().catch((caught) => {
                LOG.error('Closing alert', caught)
            })
        }
    }
}

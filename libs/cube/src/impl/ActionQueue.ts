/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import { Logger } from './utils/Logger.js'

const LOG = Logger.get('ActionQueue')

/** What a turn can belong to: a presenter, which may be released while it waits. */
export type TurnOwner = { readonly isReleased: boolean }

/** How long a turn may run, with others waiting behind it, before it is reported. */
const SLOW_TURN_MS = 10_000

/**
 * The application's turns: what reaches the presentation from outside runs one at a
 * time, in the order it arrived.
 *
 * A view's action, a move in the history, an answer from a service handed over with
 * `deliver`: each is a turn. A flip runs inside the turn that asked for it, and an
 * action that arrives meanwhile waits for it to end. When its turn comes, an action
 * or an answer whose presenter was released by then is dropped — the screen it was
 * for is gone. Nothing from outside writes in the middle of a flip, so a failed flip
 * takes back only what it did.
 *
 * With nothing running, a turn starts at once and synchronously, as an action always
 * has. A guarded action called from inside a turn, before that turn first awaits,
 * runs within it. One awaited from a turn after an `await` waits for that turn to end,
 * which is never: an action does not await another action. JavaScript cannot tell
 * which code a call came from, so this is a rule rather than a check; a turn that
 * runs long with others waiting is reported.
 */
export class ActionQueue {
    private static readonly INSTANCE = new ActionQueue()

    public static singleton(): ActionQueue {
        return ActionQueue.INSTANCE
    }

    private running?: { name: string; since: number }
    private syncDepth = 0
    private readonly waiting: Array<() => void> = []
    private watchdog?: ReturnType<typeof setTimeout>

    /** Whether a turn is in progress. */
    public get busy(): boolean {
        return this.running !== undefined
    }

    /**
     * Runs `work` as a turn of its own, at once when nothing is running, or once the
     * turns before it have ended. Dropped, resolving to `undefined`, if `owner` has
     * been released by then.
     */
    public run<R>(owner: TurnOwner | undefined, name: string, work: () => R): R | Promise<Awaited<R> | undefined> {
        if (this.running && this.syncDepth === 0) {
            return new Promise<Awaited<R> | undefined>((resolve, reject) => {
                this.waiting.push(() => {
                    try {
                        resolve(this.start(owner, name, work) as Awaited<R> | undefined)
                    } catch (caught) {
                        reject(caught)
                    }
                })
                this.watch()
            })
        }

        if (this.running) {
            // Called from inside the running turn, before it awaited: part of it.
            return this.inline(owner, work) as R
        }

        return this.start(owner, name, work)
    }

    /**
     * Opens a turn for work that is not an action — a flip asked for from outside any
     * turn — when nothing is running. Hands back the function that closes it, or
     * `undefined` when a turn was already running and this one has to run within it.
     */
    public hold(name: string): (() => void) | undefined {
        if (this.running) {
            return undefined
        }
        this.running = { name, since: Date.now() }
        return () => this.end()
    }

    private start<R>(owner: TurnOwner | undefined, name: string, work: () => R): R | Promise<Awaited<R> | undefined> {
        if (owner?.isReleased) {
            LOG.debug(`${name} dropped: its presenter was released before its turn`)
            this.next()
            return Promise.resolve(undefined)
        }

        this.running = { name, since: Date.now() }
        let result: R
        try {
            result = this.inline(owner, work)
        } catch (caught) {
            this.end()
            throw caught
        }

        if (isThenable(result)) {
            return (result as Promise<Awaited<R>>).finally(() => this.end())
        }

        this.end()
        return result
    }

    private inline<R>(owner: TurnOwner | undefined, work: () => R): R {
        this.syncDepth++
        try {
            return work()
        } finally {
            this.syncDepth--
        }
    }

    private end() {
        this.running = undefined
        this.next()
    }

    private next() {
        if (this.running) {
            return
        }
        const turn = this.waiting.shift()
        if (turn) {
            turn()
        } else if (this.watchdog) {
            clearTimeout(this.watchdog)
            this.watchdog = undefined
        }
    }

    private watch() {
        if (this.watchdog) {
            return
        }
        this.watchdog = setTimeout(() => {
            this.watchdog = undefined
            const running = this.running
            if (running && this.waiting.length > 0) {
                LOG.warn(
                    `${running.name} has held the turn for ${Date.now() - running.since}ms with ` +
                        `${this.waiting.length} waiting. An action that awaits another action never ends.`
                )
                this.watch()
            }
        }, SLOW_TURN_MS)
    }
}

function isThenable(value: unknown): boolean {
    return !!value && typeof (value as { then?: unknown }).then === 'function'
}

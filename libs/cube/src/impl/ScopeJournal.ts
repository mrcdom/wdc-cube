/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import { Logger } from './utils/Logger.js'

const LOG = Logger.get('ScopeJournal')

type Entry = {
    /** The value before the flip first changed it. */
    readonly before: unknown
    /** The last value the flip left there. */
    written: unknown
    readonly read: () => unknown
    readonly restore: (value: unknown) => void
}

/**
 * What a flip changed in the scopes, so that a flip that fails can be undone.
 *
 * A failed flip comes back to the composition it left, exactly: it does not walk
 * the way back by applying the source's parameters again, which would run the
 * source's rules — its guards, its requests, its redirects — at the moment
 * something has just gone wrong. Every observed value a flip changes is recorded
 * here as it changes, with the value it had before; a failure puts those back,
 * from the last change to the first.
 *
 * Only what the flip still holds is put back. A value written after the flip's
 * last write to it — what the user typed meanwhile — is left as it is.
 *
 * The journal of the flip in progress is {@link ScopeJournal.active}. A redirect
 * runs in the same flip, so it writes to the same journal, and a failure after a
 * redirect goes back to before the first flip.
 */
export class ScopeJournal {
    /** The journal of the flip in progress, or `undefined` when none is running. */
    public static active?: ScopeJournal

    private readonly entries = new Map<object, Map<PropertyKey, Entry>>()
    private readonly order: Entry[] = []

    /**
     * Notes that `key` of `target` is about to change, keeping the value it has now
     * the first time. `read` gives its current value and `restore` puts one back.
     */
    public capture(
        target: object,
        key: PropertyKey,
        before: () => unknown,
        read: () => unknown,
        restore: (value: unknown) => void
    ) {
        let byKey = this.entries.get(target)
        if (!byKey) {
            byKey = new Map()
            this.entries.set(target, byKey)
        }

        if (!byKey.has(key)) {
            const entry: Entry = { before: before(), written: read(), read, restore }
            byKey.set(key, entry)
            this.order.push(entry)
        }
    }

    /** Notes the value the flip has just left in `key` of `target`. */
    public wrote(target: object, key: PropertyKey, value: unknown) {
        const entry = this.entries.get(target)?.get(key)
        if (entry) {
            entry.written = value
        }
    }

    /** {@link capture} and {@link wrote} at once, for a value replaced whole. */
    public record(
        target: object,
        key: PropertyKey,
        before: unknown,
        after: unknown,
        read: () => unknown,
        restore: (value: unknown) => void
    ) {
        this.capture(target, key, () => before, read, restore)
        this.wrote(target, key, after)
    }

    /**
     * Puts back what the flip changed and still holds, last change first. Runs with
     * no journal active, so what it writes is not recorded. A value that cannot be
     * put back is reported and the rest still are.
     */
    public undo(): void {
        const previous = ScopeJournal.active
        ScopeJournal.active = undefined
        try {
            for (let i = this.order.length - 1; i >= 0; i--) {
                const entry = this.order[i]
                if (Object.is(entry.read(), entry.written)) {
                    try {
                        entry.restore(entry.before)
                    } catch (caught) {
                        LOG.error('Restoring a value changed by a failed flip', caught)
                    }
                }
            }
        } finally {
            ScopeJournal.active = previous
            this.discard()
        }
    }

    /** Forgets everything: the flip went through. */
    public discard(): void {
        this.entries.clear()
        this.order.length = 0
    }
}

/**
 * Runs `write` outside the journal of the flip in progress, and returns what it
 * returns.
 *
 * A write made while a flip runs is taken for the flip's, and a failure takes it
 * back: there is no telling, in JavaScript, which code a write came from. What the
 * user types is not the flip's, and a view handler that mirrors it into a scope
 * goes through here. A failed flip then leaves it as typed, since it only puts back
 * values the flip still holds.
 *
 * ```ts
 * protected onSearchChanged(value: string) {
 *     untracked(() => (this.scope.search = value))
 * }
 * ```
 */
export function untracked<T>(write: () => T): T {
    const journal = ScopeJournal.active
    ScopeJournal.active = undefined
    try {
        return write()
    } finally {
        ScopeJournal.active = journal
    }
}

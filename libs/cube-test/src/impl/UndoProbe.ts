/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

import {
    Application,
    FLIP_PROBE,
    HistoryManager,
    ObservableArray,
    Presenter,
    ScopeUpdateManager,
    observableArrayItems,
    type FlipIntent
} from 'wdc-cube'

/** One value that did not come back after a flip was rehearsed and rolled back. */
export type UndoDifference = {
    /** Where it lives, from a presenter down: `TodoMvcPresenter.userId`. */
    readonly path: string
    readonly before: string
    readonly after: string
}

/** What one rehearsal left behind. */
export type UndoReport = {
    /** The place the application was at. */
    readonly from: string
    /** The flip that was rehearsed. */
    readonly intent: string
    readonly differences: readonly UndoDifference[]
}

export type UndoProbeOptions = {
    /**
     * Objects compared by identity and never looked into: services, clients, caches
     * shared by the whole application. What they hold is not the composition.
     */
    stopAt?: readonly unknown[]
    /**
     * `collect` (the default) keeps the reports in {@link UndoProbe.reports}.
     * `throw` fails the flip with an {@link UndoProbeError} instead of running it,
     * so a test that navigates fails where the rule was broken.
     */
    mode?: 'collect' | 'throw'
    /** Called with every report, in either mode. */
    onReport?: (report: UndoReport) => void
    /**
     * Paths a failed flip is allowed to leave changed, as reported
     * (`IssuesPresenter.pending`), and everything below them. For what by rule never
     * comes back: a request token only counts up, and a token brought back would be
     * handed out twice. Say which, here, rather than loosening the probe for all.
     */
    ignore?: readonly string[]
    /** How deep to look below a presenter. Defaults to 12. */
    maxDepth?: number
    /** How many differences one report lists before summarising the rest. Defaults to 40. */
    maxDifferences?: number
}

export class UndoProbeError extends Error {
    public readonly report: UndoReport

    constructor(report: UndoReport) {
        super(UndoProbe.format(report))
        this.name = 'UndoProbeError'
        this.report = report
    }
}

/**
 * What one picture holds. Each value is filed under its owner and field, the owner
 * being a root's name or an object's identity, so the same object reached by
 * another path is the same entry: the picture does not depend on the order in
 * which it was walked.
 */
type Entry = { readonly owner: string; readonly field: string; readonly value: string }

type Picture = {
    readonly entries: Map<string, Entry>
    /** The first path each object was reached by, to name it in a report. */
    readonly paths: Map<string, string>
}

/**
 * Checks that a failed flip leaves the application exactly as it was.
 *
 * Installed on an application, it rehearses every top-level flip before it runs:
 * the flip goes as far as its commit, fails there, and is rolled back. What the
 * live presenters hold is pictured before and after, field by field, and whatever
 * did not come back is reported. Any test that navigates then exercises the way
 * back, with no failure injected.
 *
 * What it looks into, below each live presenter and the application: their own
 * fields (not the framework's `__` ones), scopes and the values they hold, arrays,
 * observable arrays, maps, sets and plain objects. What it compares by identity
 * only: other presenters, the application, promises, timer handles, the
 * framework's update and history managers, and whatever {@link UndoProbeOptions.stopAt}
 * names. A function counts as the same when it has the same name, since one bound
 * again on every arrival is still the same handler.
 *
 * It cannot see a `#` field of the application's own classes; state that a
 * navigation changes has no business there.
 */
export class UndoProbe {
    /** Installs a probe on `app`. Only one probe can be installed at a time. */
    public static install(app: Application, options?: UndoProbeOptions): UndoProbe {
        if (app[FLIP_PROBE]) {
            throw new Error('An undo probe is already installed on this application.')
        }
        const probe = new UndoProbe(app, options ?? {})
        app[FLIP_PROBE] = (intent, rehearse) => probe.check(intent, rehearse)
        return probe
    }

    /** One report, as text: the flip, then a line per difference. */
    public static format(report: UndoReport): string {
        const lines = [`A failed flip to "${report.intent}" from "${report.from}" did not leave everything as it was:`]
        for (const difference of report.differences) {
            lines.push(`  ${difference.path}: ${difference.before} -> ${difference.after}`)
        }
        return lines.join('\n')
    }

    /** Every report so far, oldest first. */
    public readonly reports: UndoReport[] = []

    private readonly app: Application
    private readonly options: UndoProbeOptions
    private readonly stopAt: Set<unknown>
    private readonly ids = new WeakMap<object, number>()
    private nextId = 1

    private constructor(app: Application, options: UndoProbeOptions) {
        this.app = app
        this.options = options
        this.stopAt = new Set(options.stopAt ?? [])
    }

    /** Stops rehearsing. Flips run as they did before the probe was installed. */
    public uninstall(): void {
        delete this.app[FLIP_PROBE]
    }

    private async check(intent: FlipIntent, rehearse: () => Promise<void>): Promise<void> {
        const from = this.app.lastPlace.name

        const before = this.picture()
        await rehearse()
        const after = this.picture()

        const differences = this.compare(before, after)
        if (differences.length === 0) {
            return
        }

        const report: UndoReport = { from, intent: intent.toString(), differences }
        this.reports.push(report)
        this.options.onReport?.(report)

        if (this.options.mode === 'throw') {
            throw new UndoProbeError(report)
        }
    }

    // :: Picturing

    private picture(): Picture {
        const picture: Picture = { entries: new Map(), paths: new Map() }
        const visited = new Set<object>()

        this.put(picture, 'application', '.lastPlace', this.app.lastPlace.name)

        const roots: { name: string; root: object }[] = [{ name: this.app.constructor.name, root: this.app }]
        const named = new Map<string, number>()
        this.app.forEachPresenter((presenter) => {
            if ((presenter as unknown) === this.app) {
                return
            }
            const base = presenter.constructor.name
            const count = (named.get(base) ?? 0) + 1
            named.set(base, count)
            roots.push({ name: count > 1 ? `${base}(${count})` : base, root: presenter })
        })

        for (const { name, root } of roots) {
            visited.add(root)
            picture.paths.set(name, name)
            const scope = (root as { scope?: unknown }).scope
            if (scope !== undefined) {
                this.walk(picture, visited, scope, name, '.scope', `${name}.scope`, 1)
            }
            this.walkFields(picture, visited, root, name, name, 1)
        }

        return picture
    }

    private put(picture: Picture, owner: string, field: string, value: string): void {
        picture.entries.set(owner + field, { owner, field, value })
    }

    private walk(
        picture: Picture,
        visited: Set<object>,
        value: unknown,
        owner: string,
        field: string,
        path: string,
        depth: number
    ): void {
        if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
            this.put(picture, owner, field, describePrimitive(value))
            return
        }

        if (typeof value === 'function') {
            this.put(picture, owner, field, `fn ${value.name || '(anonymous)'}`)
            return
        }

        if (value instanceof Date) {
            this.put(picture, owner, field, `Date(${value.getTime()})`)
            return
        }

        const label = this.labelOf(value)
        this.put(picture, owner, field, label)

        if (this.isOpaque(value) || visited.has(value) || depth >= (this.options.maxDepth ?? 12)) {
            return
        }
        visited.add(value)
        picture.paths.set(label, path)

        if (value instanceof ObservableArray || Array.isArray(value)) {
            const items = value instanceof ObservableArray ? observableArrayItems(value) : (value as unknown[])
            this.put(picture, label, '.length', String(items.length))
            items.forEach((item, index) =>
                this.walk(picture, visited, item, label, `[${index}]`, `${path}[${index}]`, depth + 1)
            )
            return
        }

        if (value instanceof Map) {
            for (const [key, item] of value) {
                const field = `{${this.keyOf(key)}}`
                this.walk(picture, visited, item, label, field, path + field, depth + 1)
            }
            return
        }

        if (value instanceof Set) {
            for (const item of value) {
                this.put(picture, label, `{${this.keyOf(item)}}`, 'member')
            }
            return
        }

        this.walkFields(picture, visited, value, label, path, depth)
    }

    private walkFields(
        picture: Picture,
        visited: Set<object>,
        target: object,
        owner: string,
        path: string,
        depth: number
    ): void {
        for (const key of Reflect.ownKeys(target)) {
            if (!Object.prototype.propertyIsEnumerable.call(target, key)) {
                continue
            }

            // The framework's own bookkeeping (update counters, managers, the
            // presenter's owner) is not state a navigation sets.
            if (typeof key === 'string' && key.startsWith('__')) {
                continue
            }

            // An observed field keeps its value under a symbol named after it.
            const name = typeof key === 'symbol' ? (key.description ?? '(symbol)') : key
            const value = (target as Record<string | symbol, unknown>)[key]
            this.walk(picture, visited, value, owner, `.${name}`, `${path}.${name}`, depth + 1)
        }
    }

    private isOpaque(value: object): boolean {
        if (this.stopAt.has(value)) {
            return true
        }

        if (
            value instanceof Presenter ||
            value instanceof Application ||
            value instanceof ScopeUpdateManager ||
            value instanceof HistoryManager ||
            value instanceof Promise
        ) {
            return true
        }

        // Node's timer handles; a browser's are plain numbers.
        const name = value.constructor?.name
        return name === 'Timeout' || name === 'Immediate'
    }

    private labelOf(value: object): string {
        let id = this.ids.get(value)
        if (id === undefined) {
            id = this.nextId++
            this.ids.set(value, id)
        }
        return `${value.constructor?.name ?? 'Object'}#${id}`
    }

    private keyOf(key: unknown): string {
        return key !== null && typeof key === 'object' ? this.labelOf(key) : describePrimitive(key)
    }

    // :: Comparing

    private compare(before: Picture, after: Picture): UndoDifference[] {
        const ownersBefore = new Set([...before.entries.values()].map((entry) => entry.owner))
        const ownersAfter = new Set([...after.entries.values()].map((entry) => entry.owner))

        const findings: UndoDifference[] = []
        for (const key of new Set([...before.entries.keys(), ...after.entries.keys()])) {
            const was = before.entries.get(key)
            const is = after.entries.get(key)
            // A field never set and one set to undefined read the same, and a
            // view cannot tell them apart.
            if ((was?.value ?? 'undefined') === (is?.value ?? 'undefined')) {
                continue
            }

            // The insides of an object that is only in one picture: it was swapped
            // in or out, and the field that swapped it is the finding.
            const entry = (was ?? is)!
            if (!ownersBefore.has(entry.owner) || !ownersAfter.has(entry.owner)) {
                continue
            }

            const where = before.paths.get(entry.owner) ?? after.paths.get(entry.owner) ?? entry.owner
            findings.push({
                path: where + entry.field,
                before: was?.value ?? 'undefined',
                after: is?.value ?? 'undefined'
            })
        }

        const ignore = this.options.ignore ?? []
        const kept = findings.filter(
            (finding) =>
                !ignore.some(
                    (path) =>
                        finding.path === path ||
                        (finding.path.startsWith(path) && '.[{'.includes(finding.path[path.length]))
                )
        )
        findings.length = 0
        findings.push(...kept)

        findings.sort((a, b) => a.path.localeCompare(b.path))

        const limit = this.options.maxDifferences ?? 40
        if (findings.length > limit) {
            const rest = findings.length - limit
            return [...findings.slice(0, limit), { path: '…', before: '', after: `and ${rest} more` }]
        }
        return findings
    }
}

function describePrimitive(value: unknown): string {
    if (typeof value === 'string') {
        return JSON.stringify(value)
    }
    if (typeof value === 'symbol') {
        return value.toString()
    }
    return String(value)
}

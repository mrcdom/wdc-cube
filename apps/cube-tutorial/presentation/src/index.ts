/**
 * Cross-cutting entry points. Everything tied to one module lives behind its own
 * subpath — `wdc-cube-tutorial-presentation/root`, `/todo-mvc`, and so on — so a
 * renderer imports a module's scopes from where the module is, and a module's names
 * never have to be unique across the whole application.
 */

export { registerServices, TutorialService } from './services'
export type { SiteItemType, TodoType } from './services/TutorialService'

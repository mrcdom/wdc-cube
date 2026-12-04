/**
 * Cross-cutting entry points. Everything tied to one module lives behind its own
 * subpath — `wdc-cube-tutorial-presentation/todo-mvc`, and so on — because scope names
 * repeat across modules (`RootScope` exists in both main and todo-mvc) and a
 * single flat barrel could not carry them.
 */

export { registerServices, TutorialService } from './services'
export type { SiteItemType, TodoType } from './services/TutorialService'

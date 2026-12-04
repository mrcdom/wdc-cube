import type { RootPresenter } from '../root.presenter'
import { ProjectKeys } from '../project/project.key'

/** Choosing a project, which is the one place inside `project` that has none. */
export class ProjectsKeys extends ProjectKeys {
    static readonly place = ProjectKeys.place.child('switch', async (app: RootPresenter) => {
        const { ProjectsPresenter } = await import('./projects.presenter')
        return new ProjectsPresenter(app)
    })
}

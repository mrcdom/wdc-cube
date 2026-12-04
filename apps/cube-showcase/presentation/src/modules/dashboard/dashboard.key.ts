import type { RootPresenter } from '../root.presenter'
import { ProjectKeys } from '../project/project.key'

export class DashboardKeys extends ProjectKeys {
    static readonly place = ProjectKeys.place.child('dashboard', async (app: RootPresenter) => {
        const { DashboardPresenter } = await import('./dashboard.presenter')
        return new DashboardPresenter(app)
    })
}

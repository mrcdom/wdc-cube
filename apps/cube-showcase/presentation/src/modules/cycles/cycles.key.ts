import type { RootPresenter } from '../root.presenter'
import { ProjectKeys } from '../project/project.key'

export class CyclesKeys extends ProjectKeys {
    static readonly place = ProjectKeys.place.child('cycles', async (app: RootPresenter) => {
        const { CyclesPresenter } = await import('./cycles.presenter')
        return new CyclesPresenter(app)
    })
}

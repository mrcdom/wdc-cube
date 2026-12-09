/**
 * Copyright © 2017-2026 WeDoCode Consultoria e Soluções Avançadas LTDA.
 * Licensed under the MIT License. See LICENSE in the project root.
 *
 * Author: Marcelo Domingos
 * Source: https://github.com/mrcdom/wdc-cube-typescript
 */

export { TestHistoryManager } from './impl/TestHistoryManager.js'
export { settle, type SettleOptions } from './impl/settle.js'
export { presenterOf, hasPresenterAt } from './impl/presenters.js'
export { ScopeUpdateRecorder } from './impl/ScopeUpdateRecorder.js'
export {
    UndoProbe,
    UndoProbeError,
    type UndoDifference,
    type UndoProbeOptions,
    type UndoReport
} from './impl/UndoProbe.js'

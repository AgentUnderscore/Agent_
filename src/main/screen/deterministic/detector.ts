/**
 * ScreenService adapter around the deterministic check library.
 */

import type { DetectorOutcome, ScreenDetector, ScreenRequest } from '../contracts'
import { createDeterministicLibrary } from './library'
import type { DeterministicCheckLibrary, DeterministicLibraryConfig } from './types'

/** When to use: adapting a deterministic check library to the ScreenService detector contract. */
export class DeterministicScreenDetector implements ScreenDetector {
  readonly name = 'deterministic' as const
  readonly library: DeterministicCheckLibrary

  constructor(config: DeterministicLibraryConfig = {}) {
    this.library = createDeterministicLibrary(config)
  }

  async screen(request: ScreenRequest): Promise<DetectorOutcome> {
    return this.library.run(request.text)
  }
}

import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'
import { A2A_CONTRACT_CASES } from './a2a'
import type { StorageContractCase, StorageContractContext } from './context'
import { MEMORY_CORE_CONTRACT_CASES } from './memory-core'
import { MEMORY_EMBEDDING_CONTRACT_CASES } from './memory-embeddings'
import { MEMORY_REVIEW_CONTRACT_CASES } from './memory-review'
import { REGISTRY_CONTRACT_CASES } from './registries'

const ALL_CONTRACT_CASES: StorageContractCase[] = [
  ...REGISTRY_CONTRACT_CASES,
  ...A2A_CONTRACT_CASES,
  ...MEMORY_CORE_CONTRACT_CASES,
  ...MEMORY_REVIEW_CONTRACT_CASES,
  ...MEMORY_EMBEDDING_CONTRACT_CASES
]

/**
 * When to use: a SQLite or Postgres adapter test file needs the shared
 * repository contract suite wired to its own fresh or resettable storage.
 */
export function registerStorageContractTests(
  name: string,
  create: () => Promise<StorageContractContext>
): void {
  describe(name, () => {
    let context: StorageContractContext | null = null
    beforeAll(async () => {
      context = await create()
    })
    afterAll(async () => {
      await context?.close()
    })
    beforeEach(async () => {
      await context?.reset()
    })
    const getContext = (): StorageContractContext => {
      if (!context) throw new Error('Storage contract context is not ready')
      return context
    }
    for (const testCase of ALL_CONTRACT_CASES) {
      it(testCase.name, async () => {
        await testCase.run(getContext())
      })
    }
  })
}

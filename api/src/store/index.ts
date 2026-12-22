export * from './types';
export { MemoryStore, nicknameIndexKey } from './memory';

import type { Config } from '../config';
import { MemoryStore } from './memory';
import { createTables, TableStore } from './tables';
import type { Store } from './types';

export function createStore(config: Config): Store {
  if (config.storage.kind === 'memory') return new MemoryStore();
  return new TableStore(createTables(config.storage, config.tablePrefix));
}

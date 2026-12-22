import type { Config } from './config';
import type { UserTokenVerifier } from './auth/index';
import type { LabCatalog } from './labs';
import type { Store } from './store/types';

export interface Ctx {
  config: Config;
  store: Store;
  catalog: LabCatalog;
  /** null when accounts are disabled (AUTH_MODE unset). */
  userVerifier: UserTokenVerifier | null;
  now: () => number;
  log: (message: string, detail?: unknown) => void;
}

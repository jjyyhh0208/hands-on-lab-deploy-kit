import type { KeyObject } from 'node:crypto';
import { unauthorized } from '../http';
import { JwksKeyStore, type JwksStoreOptions } from './jwks';
import { verifyJwt, type JwtPolicy } from './jwt';
import type { DevSettings, EntraSettings } from './settings';
import type { UserTokenVerifier } from './types';

const KID_MAX = 256;

const policyOf = ({ issuer, audiences, tenantId, skewSec, requiredScope }: EntraSettings | DevSettings): JwtPolicy => ({ issuer, audiences, tenantId, skewSec, requiredScope });

export type EntraVerifierDeps = Pick<JwksStoreOptions, 'fetch' | 'timeoutMs' | 'maxBytes' | 'log'>;

/** AUTH_MODE=entra: RS256 access tokens signed with a key from the tenant's JWKS. */
export function createEntraVerifier(settings: EntraSettings, deps: EntraVerifierDeps = {}): UserTokenVerifier {
  const store = new JwksKeyStore({ jwksUri: settings.jwksUri, issuer: settings.issuer, log: (message) => console.error(message), ...deps });
  const policy = policyOf(settings);
  return {
    verify: (token, nowMs) =>
      verifyJwt(token, nowMs, policy, async (header, now) => {
        const kid = header.kid;
        if (typeof kid !== 'string' || kid.length === 0 || kid.length > KID_MAX) throw unauthorized();
        return store.getKey(kid, now);
      }),
  };
}

/** AUTH_MODE=dev: same claim rules, one fixed public key instead of a JWKS (never reachable from a production configuration). */
export function createDevVerifier(settings: DevSettings): UserTokenVerifier {
  const policy = policyOf(settings);
  const publicKey: KeyObject = settings.publicKey;
  return { verify: (token, nowMs) => verifyJwt(token, nowMs, policy, async () => publicKey) };
}

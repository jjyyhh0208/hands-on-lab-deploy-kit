export interface UserClaims {
  /** Entra `oid`, lower-case GUID. */
  userId: string;
  /** Only from verified token claims (email, else preferred_username); null when absent. */
  email: string | null;
}

export interface UserTokenVerifier {
  /** Throws HttpError on failure: 401 unauthorized | 401 token_expired | 503 auth_unavailable. */
  verify(token: string, nowMs: number): Promise<UserClaims>;
}

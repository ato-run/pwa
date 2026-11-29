export interface AccountUser {
  id: string;
  email?: string | null;
  name?: string | null;
  image?: string | null;
  /** The host's own answer: this account is an active administrator there. */
  is_admin?: boolean;
  /** A short label the host's administrator gave this account. */
  title?: string | null;
}

export interface AccountSession {
  user: AccountUser;
  expiresAt?: string | null;
}

export type AccountAuthState =
  | { status: "loading" }
  | { status: "signed_out" }
  | { status: "signed_in"; session: AccountSession }
  | { status: "error"; message: string };


/** The signed-in account as the app chrome shows it. Never holds a token. */
export interface Viewer {
  /** GitHub display name, or the login when no name is set. */
  name: string;
  login: string;
  avatarUrl: string | null;
}

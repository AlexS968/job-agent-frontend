export interface SessionMetadata {
  state: 'ACTIVE' | 'REFRESH_REQUIRED'; issuer: string; subject: string; expires: number; csrf: string;
  refreshed?: boolean;
}
export type Request = (url: string, options?: RequestInit) => Promise<Response>;
export interface BrowserSession {
  ensure(): Promise<SessionMetadata | null>;
  owner(): string | undefined;
  read(url: string, options: RequestInit, read: Request): Promise<Response>;
  write(url: string, payload: string): Promise<Response>;
  login(): Promise<string>;
  logout(): Promise<void>;
  invalidate(): void;
}
export function createBrowserSession(options?: {
  request?: Request; ended?: (reason?: string) => void;
  restored?: (metadata: SessionMetadata, change: {replaced: boolean}) => void;
  delay?: (ms: number) => Promise<void>;
}): BrowserSession;

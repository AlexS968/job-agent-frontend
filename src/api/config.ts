export interface PublicConfig { feedbackEnabled: boolean; [key: string]: unknown }
export function decodeConfig(body: unknown): PublicConfig {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error('Site configuration is invalid.');
  const value = body as Record<string, unknown>;
  if (typeof value.feedbackEnabled !== 'boolean') throw Error('Site configuration is invalid.');
  return {...value, feedbackEnabled: value.feedbackEnabled};
}

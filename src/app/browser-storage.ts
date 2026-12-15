function unavailable(): never {
  throw new DOMException('Session storage is unavailable.', 'SecurityError');
}

// This adapter never acknowledges persistence or conceals unavailable storage.
const unavailableStorage: Storage = Object.freeze({
  get length(): number { return unavailable(); },
  clear: unavailable,
  getItem: unavailable,
  key: unavailable,
  removeItem: unavailable,
  setItem: unavailable,
});

export function acquireSessionStorage(host: Pick<Window, 'sessionStorage'>): Storage {
  try { return host.sessionStorage; }
  catch { return unavailableStorage; }
}

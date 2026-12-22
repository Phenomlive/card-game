/**
 * localStorage / sessionStorage that never throw. Browsers can block storage (site data off, some
 * private modes) or have it full; then values are kept in memory for this page instead.
 */
function safe(get: () => Storage) {
  const memory = new Map<string, string>();
  return {
    get(key: string): string | null {
      try {
        return get().getItem(key);
      } catch {
        return memory.get(key) ?? null;
      }
    },
    set(key: string, value: string) {
      try {
        get().setItem(key, value);
      } catch {
        memory.set(key, value);
      }
    },
    remove(key: string) {
      memory.delete(key);
      try {
        get().removeItem(key);
      } catch {}
    },
  };
}

export const storage = { local: safe(() => localStorage), session: safe(() => sessionStorage) };

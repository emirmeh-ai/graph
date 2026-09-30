/**
 * Memoises an async loader (a dynamic `import()`), but forgets a rejected attempt so a transient chunk-load
 * failure (network blip, stale deploy) is retried on the next call instead of being cached for the session.
 */
export function lazyOnce<T>(load: () => Promise<T>): () => Promise<T> {
  let cached: Promise<T> | undefined;
  return () => {
    if (!cached) {
      const attempt = load();
      cached = attempt;
      attempt.catch(() => {
        if (cached === attempt) cached = undefined;
      });
    }
    return cached;
  };
}

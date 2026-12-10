import { useEffect, useState } from 'react';
import { sanitizeElevationCollageIfNeeded } from '../utils/documentProcessor';

/**
 * Guards elevation & cover images at render time against multi-panel brochure
 * spreads (e.g. a complete villa on one side + white divider + partial
 * secondary villa/margin on the other). Non-collage images return immediately
 * untouched via an in-memory cache.
 */
export function useCleanElevationImage(
  sourceUrl: string | undefined,
  options?: { targetAspect?: number }
): string {
  const [resolvedUrl, setResolvedUrl] = useState<string>(sourceUrl || '');
  const targetAspect = options?.targetAspect;

  useEffect(() => {
    let cancelled = false;
    const isProcessable =
      Boolean(sourceUrl) &&
      (sourceUrl!.startsWith('data:image/') ||
        sourceUrl!.startsWith('http://') ||
        sourceUrl!.startsWith('https://') ||
        sourceUrl!.startsWith('/'));

    if (!isProcessable || !sourceUrl) {
      setResolvedUrl(sourceUrl || '');
      return;
    }

    setResolvedUrl(sourceUrl);
    void sanitizeElevationCollageIfNeeded(sourceUrl, { targetAspect }).then(
      (cleaned) => {
        if (!cancelled && cleaned) {
          setResolvedUrl(cleaned);
        }
      }
    );

    return () => {
      cancelled = true;
    };
  }, [sourceUrl, targetAspect]);

  return resolvedUrl;
}

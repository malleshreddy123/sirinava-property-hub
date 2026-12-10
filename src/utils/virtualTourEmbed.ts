export interface Resolved3DWalkthrough {
  embedUrl: string;
  sourceUrl: string;
  providerLabel: string;
}

export interface ResolvedVideoAsset {
  kind: 'iframe' | 'native_video';
  src: string;
  sourceUrl: string;
  providerLabel: string;
}

export function normalizeSafeTourUrl(raw?: string | null): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function resolve3DWalkthroughEmbed(
  raw?: string | null
): Resolved3DWalkthrough | null {
  const safeUrl = normalizeSafeTourUrl(raw);
  if (!safeUrl) return null;

  if (safeUrl.startsWith('/')) {
    return {
      embedUrl: safeUrl,
      sourceUrl: safeUrl,
      providerLabel: 'Interactive 3D Walkthrough',
    };
  }

  try {
    const u = new URL(safeUrl);
    const host = u.hostname.toLowerCase();

    if (host.includes('matterport.com')) {
      u.searchParams.set('play', '1');
      return {
        embedUrl: u.toString(),
        sourceUrl: safeUrl,
        providerLabel: 'Matterport 3D Twin',
      };
    }

    if (host.includes('kuula.co')) {
      return {
        embedUrl: safeUrl,
        sourceUrl: safeUrl,
        providerLabel: 'Kuula 3D Space',
      };
    }

    if (host.includes('sketchfab.com')) {
      const modelMatch = u.pathname.match(/\/models\/([a-zA-Z0-9_-]+)/i);
      const embedUrl =
        modelMatch?.[1] && !u.pathname.endsWith('/embed')
          ? `https://sketchfab.com/models/${modelMatch[1]}/embed`
          : safeUrl;
      return {
        embedUrl,
        sourceUrl: safeUrl,
        providerLabel: 'Sketchfab 3D Model',
      };
    }

    if (host.includes('cloudpano.com') || host.includes('istaging.com') || host.includes('3dvista')) {
      return {
        embedUrl: safeUrl,
        sourceUrl: safeUrl,
        providerLabel: '3D Virtual Walkthrough',
      };
    }

    return {
      embedUrl: safeUrl,
      sourceUrl: safeUrl,
      providerLabel: '3D Walkthrough Embed',
    };
  } catch {
    return null;
  }
}

export function resolveVideoEmbed(
  raw?: string | null
): ResolvedVideoAsset | null {
  const safeUrl = normalizeSafeTourUrl(raw);
  if (!safeUrl) return null;

  // Direct video files (including local /assets/.../*.mp4 or signed HTTPS URLs)
  if (/\.(mp4|webm|ogg|mov|m4v)(\?.*)?$/i.test(safeUrl)) {
    return {
      kind: 'native_video',
      src: safeUrl,
      sourceUrl: safeUrl,
      providerLabel: 'HD Video Walkthrough',
    };
  }

  try {
    const u = new URL(safeUrl);
    const host = u.hostname.toLowerCase();

    // YouTube watch / shorts / youtu.be / embed
    let youtubeId: string | null = null;
    if (host === 'youtu.be') {
      youtubeId = u.pathname.replace(/^\//, '').split('/')[0] || null;
    } else if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      if (u.pathname.startsWith('/embed/')) {
        youtubeId = u.pathname.split('/')[2] || null;
      } else if (u.pathname.startsWith('/shorts/')) {
        youtubeId = u.pathname.split('/')[2] || null;
      } else {
        youtubeId = u.searchParams.get('v');
      }
    }

    if (youtubeId && /^[a-zA-Z0-9_-]{6,20}$/.test(youtubeId)) {
      return {
        kind: 'iframe',
        src: `https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0`,
        sourceUrl: safeUrl,
        providerLabel: 'YouTube Video Walkthrough',
      };
    }

    // Vimeo
    if (host.includes('vimeo.com')) {
      const vimeoMatch = u.pathname.match(/\/(?:video\/)?(\d{5,15})/);
      if (vimeoMatch?.[1]) {
        return {
          kind: 'iframe',
          src: `https://player.vimeo.com/video/${vimeoMatch[1]}`,
          sourceUrl: safeUrl,
          providerLabel: 'Vimeo Walkthrough',
        };
      }
    }

    // Google Drive file preview
    if (host.includes('drive.google.com')) {
      const driveMatch = u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
      if (driveMatch?.[1]) {
        return {
          kind: 'iframe',
          src: `https://drive.google.com/file/d/${driveMatch[1]}/preview`,
          sourceUrl: safeUrl,
          providerLabel: 'Drive Video Walkthrough',
        };
      }
    }

    return {
      kind: 'iframe',
      src: safeUrl,
      sourceUrl: safeUrl,
      providerLabel: 'Embedded Video Tour',
    };
  } catch {
    return null;
  }
}

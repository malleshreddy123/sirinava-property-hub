export async function parseApiJsonResponse<T>(
  response: Response,
  fallbackError: string
): Promise<T> {
  const rawText = await response.text();
  const trimmed = rawText.trim();
  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (trimmed) {
    let parsed: (T & { error?: string }) | undefined;
    let parsedOk = false;
    try {
      parsed = JSON.parse(trimmed) as T & { error?: string };
      parsedOk = true;
    } catch {
      parsedOk = false;
    }

    if (parsedOk && parsed !== undefined) {
      if (!response.ok) {
        throw new Error(parsed.error || `${fallbackError} (HTTP ${response.status}).`);
      }
      return parsed;
    }
  }

  if (response.status === 413) {
    throw new Error(
      'Uploaded document exceeded the server request size limit (HTTP 413). Re-select the PDF so large-file page compression applies.'
    );
  }
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    throw new Error(
      `Document parser service returned HTTP ${response.status}. Please retry in a moment.`
    );
  }

  const looksLikeHtml =
    trimmed.startsWith('<') || contentType.includes('text/html');
  if (looksLikeHtml) {
    throw new Error(
      `${fallbackError} Received an unexpected HTML page instead of API JSON (HTTP ${response.status}${response.redirected ? ', redirected' : ''}). Refresh the page and retry.`
    );
  }

  if (!trimmed) {
    throw new Error(
      `${fallbackError} Server returned an empty response (HTTP ${response.status || 'network error'}).`
    );
  }

  throw new Error(
    `${fallbackError} Malformed server response (HTTP ${response.status || 'network error'}).`
  );
}

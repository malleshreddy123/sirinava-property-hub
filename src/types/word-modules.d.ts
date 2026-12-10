declare module 'mammoth' {
  interface MammothMessage {
    type: string;
    message: string;
  }

  interface MammothResult {
    value: string;
    messages: MammothMessage[];
  }

  interface MammothImage {
    contentType: string;
    read(encoding?: 'base64'): Promise<string>;
  }

  interface MammothOptions {
    convertImage?: unknown;
  }

  const mammoth: {
    convertToHtml(
      input: { buffer: Buffer } | { arrayBuffer: ArrayBuffer },
      options?: MammothOptions
    ): Promise<MammothResult>;
    extractRawText(
      input: { buffer: Buffer } | { arrayBuffer: ArrayBuffer }
    ): Promise<MammothResult>;
    images: {
      imgElement(
        callback: (image: MammothImage) => Promise<Record<string, string>>
      ): unknown;
    };
  };

  export default mammoth;
}

declare module 'word-extractor' {
  export interface ExtractedWordDocument {
    getBody(): string;
    getHeaders(options?: { includeFooters?: boolean }): string;
    getFooters(): string;
    getFootnotes(): string;
    getEndnotes(): string;
    getAnnotations(): string;
    getTextboxes(options?: { includeHeadersAndFooters?: boolean }): string;
  }

  export default class WordExtractor {
    extract(input: string | Buffer): Promise<ExtractedWordDocument>;
  }
}

import type { CleanOptions, ScanOptions, ScanResult } from './types.js';
/**
 * Computes the human view and the agent view of `content` and lists the text only the agent gets.
 * Performs no network access unless `options.fetcher` is given. Rejects with UndertextError code `input`
 * when the content is empty; content that does not look like text is scanned and flagged in `notes`.
 */
export declare function scan(content: string, options?: ScanOptions): Promise<ScanResult>;
/** `clean`, plus the notes the pipeline recorded (skipped stylesheets and the like) for the CLI to print on stderr. */
export declare function cleanWithNotes(content: string, options?: CleanOptions): Promise<{
    text: string;
    notes: string[];
}>;
/**
 * The text a person sees, with invisible Unicode and control characters removed. Performs no network access
 * unless given a fetcher. Rejects with UndertextError code `input` when the content is empty.
 */
export declare function clean(content: string, options?: CleanOptions): Promise<string>;

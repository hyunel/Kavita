/**
 * How much of a book has audio in one voice
 */
export interface SpeechBook {
  /**
   * Of the audio
   */
  id: string;
  /**
   * Passages with audio
   */
  ready: number;
  total: number;
  /**
   * Text the speech service still has to read, which is what most of them bill
   */
  missingCharacters: number;
  /**
   * Size of the audio
   */
  bytes: number;
  isGenerating: boolean;
}

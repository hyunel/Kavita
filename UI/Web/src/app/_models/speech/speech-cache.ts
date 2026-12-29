/**
 * The audio kept for a book in one voice
 */
export interface SpeechCache {
  id: string;
  /**
   * Null once the book is no longer in a library
   */
  book: {
    seriesId: number;
    libraryId: number;
    seriesName: string;
    fileName: string;
  } | null;
  model: string;
  /**
   * Its name, or its id once the settings no longer have it
   */
  voice: string;
  passages: number;
  bytes: number;
  lastAddedUtc: string;
  /**
   * False for what no one can listen to, as the book or the settings it was made with are gone
   */
  isUsed: boolean;
  isGenerating: boolean;
}

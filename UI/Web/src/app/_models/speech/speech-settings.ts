/**
 * A speech service. Listeners get to choose any of its voices with any of its models
 */
export interface SpeechProvider {
  /**
   * 0 until it is saved
   */
  id: number;
  name: string;
  baseUrl: string;
  apiKey: string;
  models: string[];
  /**
   * "Name=id", or just the id
   */
  voices: string[];
  instructions: string;
  concurrency: number;
  /**
   * In seconds
   */
  timeout: number;
}

export interface SpeechSettings {
  providers: SpeechProvider[];
  passageLength: number;
  maxPassageLength: number;
  prefetch: number;
}

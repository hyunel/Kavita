export interface SpeechVoice {
  /**
   * Also stands for the provider and model
   */
  id: string;
  name: string;
}

/**
 * The voices of one model
 */
export interface SpeechVoiceGroup {
  provider: string;
  model: string;
  voices: SpeechVoice[];
}

export interface SpeechOptions {
  /**
   * The first voice is the default. Empty when listening is not set up
   */
  groups: SpeechVoiceGroup[];
  /**
   * How many passages to load ahead
   */
  prefetch: number;
}

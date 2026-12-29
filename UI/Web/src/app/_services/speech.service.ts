import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {filter, map} from 'rxjs';
import {environment} from '../../environments/environment';
import {AccountService} from './account.service';
import {EVENTS, MessageHubService} from './message-hub.service';
import {NotificationProgressEvent} from '../_models/events/notification-progress-event';
import {Passage} from '../_models/speech/passage';
import {SpeechBook} from '../_models/speech/speech-book';
import {SpeechCache} from '../_models/speech/speech-cache';
import {SpeechOptions} from '../_models/speech/speech-options';
import {SpeechProvider, SpeechSettings} from '../_models/speech/speech-settings';

/**
 * How far the audio of a whole book is
 */
export interface SpeechProgress {
  id: string;
  ready: number;
  isGenerating: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class SpeechService {
  private readonly httpClient = inject(HttpClient);
  private readonly accountService = inject(AccountService);
  private readonly messageHub = inject(MessageHubService);

  private readonly baseUrl = environment.apiUrl + 'speech/';

  readonly progress$ = this.messageHub.messages$.pipe(
    filter(message => message.event === EVENTS.NotificationProgress),
    map(message => message.payload as NotificationProgressEvent),
    filter(event => event.name === 'SpeechProgress'),
    map((event): SpeechProgress => ({...event.body, isGenerating: event.eventType !== 'ended'})),
  );

  getOptions() {
    return this.httpClient.get<SpeechOptions>(this.baseUrl + 'options');
  }

  getPassages(chapterId: number, page: number) {
    return this.httpClient.get<Passage[]>(this.baseUrl + `passages?chapterId=${chapterId}&page=${page}`);
  }

  getAudioUrl(chapterId: number, page: number, index: number, voice: string) {
    return this.withApiKey(`audio?chapterId=${chapterId}&page=${page}&index=${index}&voice=${encodeURIComponent(voice)}`);
  }

  getBook(chapterId: number, voice: string) {
    return this.httpClient.get<SpeechBook>(this.baseUrl + `book?chapterId=${chapterId}&voice=${encodeURIComponent(voice)}`);
  }

  startBook(chapterId: number, voice: string) {
    return this.httpClient.post(this.baseUrl + `book?chapterId=${chapterId}&voice=${encodeURIComponent(voice)}`, {});
  }

  stopBook(id: string) {
    return this.httpClient.post(this.baseUrl + `stop-book?id=${encodeURIComponent(id)}`, {});
  }

  deleteAudio(ids: string[]) {
    return this.httpClient.post(this.baseUrl + 'delete-audio', ids);
  }

  getSettings() {
    return this.httpClient.get<SpeechSettings>(this.baseUrl + 'settings');
  }

  updateSettings(settings: SpeechSettings) {
    return this.httpClient.post<SpeechSettings>(this.baseUrl + 'settings', settings);
  }

  getModels(provider: SpeechProvider) {
    return this.httpClient.post<string[]>(this.baseUrl + 'models', provider);
  }

  getCache() {
    return this.httpClient.get<SpeechCache[]>(this.baseUrl + 'cache');
  }

  preview(text: string, voice: string) {
    return this.fetchAudio(this.withApiKey('preview?'), {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({text, voice}),
    });
  }

  /**
   * Resolves as soon as the audio starts to arrive. Not through HttpClient, whose interceptors hide what the speech
   * service answered, and report a failure of audio that nobody waits for yet
   */
  async fetchAudio(url: string, init?: RequestInit) {
    const response = await fetch(url, init);
    if (!response.ok) throw new Error(await response.text());

    return response;
  }

  private withApiKey(path: string) {
    return `${this.baseUrl}${path}&apiKey=${encodeURIComponent(this.accountService.currentUserGenericApiKey()!)}`;
  }
}

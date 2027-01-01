import {computed, effect, inject, Injectable, OnDestroy, signal} from '@angular/core';
import {translate} from '@jsverse/transloco';
import {ToastrService} from '@openng/ngx-toastr';
import {debounceTime, filter, firstValueFrom, map, Subject, timeout} from 'rxjs';
import {AudioPreloader} from '../../_helpers/audio-preloader';
import {ForkPreferences} from '../../_models/preferences/preferences';
import {Passage} from '../../_models/speech/passage';
import {SpeechOptions} from '../../_models/speech/speech-options';
import {AccountService} from '../../_services/account.service';
import {ImageService} from '../../_services/image.service';
import {SpeechService} from '../../_services/speech.service';

export interface SpeechPlayerBook<T extends Passage = Passage> {
  chapterId: number;
  pages: number;
  title: string;
  author?: string;
  /**
   * Called with every passage, whatever is on screen
   */
  saveProgress(track: Track<T>): void;
}

export type Track<T extends Passage = Passage> = T & {
  page: number;
  index: number;
};

export interface SpeechPlayerView {
  isVisible(track: Track): boolean;
  /**
   * The one to start with
   */
  findVisible(tracks: Track[]): Track | undefined;
}

export type SpeechPlayerState = 'stopped' | 'loading' | 'playing' | 'paused';

/**
 * Minutes until listening pauses, or at the end of the page
 */
export type SleepTimer = number | 'page' | null;

const SAVE_DELAY = 500;

const RETRY_DELAY = 1000;
const RETRY_LIMIT = 4;

/**
 * Milliseconds without any data until it connects again. A slow speech service is not asked twice, the server goes on
 * with what it was making
 */
const STALL_LIMIT = 15_000;

const RESTART_AFTER = 3;
const MAX_BLANK_PAGES = 30;

/**
 * Plays a book passage by passage. Knows nothing of what is on screen, so it keeps going when the screen is off.
 *
 * Provide on the reader component, never in root: it stops with it
 */
@Injectable()
export class SpeechPlayerService implements OnDestroy {

  private readonly accountService = inject(AccountService);
  private readonly speechService = inject(SpeechService);
  private readonly imageService = inject(ImageService);
  private readonly toastr = inject(ToastrService);

  /**
   * One element for everything. Safari only lets an element play on its own after the user has started it once
   */
  private readonly audio = new Audio();
  private readonly tracks = new Map<number, Promise<Track[]>>();
  private readonly preloader = new AudioPreloader((url, init) => this.speechService.fetchAudio(url, init));

  private position = 0;
  private sleepAt = Infinity;

  private retries = 0;
  /**
   * Runs until it tries again, there is only ever one thing to wait for
   */
  private timer = 0;

  private readonly options = signal<SpeechOptions>({groups: [], prefetch: 0});
  /**
   * Taken over once, so that another device does not change what is playing here
   */
  private readonly preferences = signal<ForkPreferences>(
    this.accountService.userPreferences()?.forkPreferences ?? {speechVoice: null, speechRate: 1});
  private readonly preferencesChanged$ = new Subject<void>();

  private readonly book = signal<SpeechPlayerBook | null>(null);
  /**
   * What the user wants, whether there is sound or not
   */
  private readonly isPaused = signal(false);
  private readonly isLoading = signal(false);
  private readonly _track = signal<Track | null>(null);
  private readonly _progress = signal(0);
  private readonly _sleepTimer = signal<SleepTimer>(null);

  readonly voiceGroups = computed(() => this.options().groups);
  readonly voices = computed(() => this.voiceGroups().flatMap(group => group.voices));
  readonly voice = computed(() => {
    const preferred = this.preferences().speechVoice;

    return (this.voices().find(voice => voice.id === preferred) ?? this.voices()[0])?.id;
  });
  readonly isOpen = computed(() => this.book() !== null);
  /**
   * Reading progress is what is heard then, not what is on screen
   */
  readonly isPlaying = computed(() => this.isOpen() && !this.isPaused());
  readonly state = computed((): SpeechPlayerState => {
    if (!this.isOpen()) return 'stopped';
    if (this.isPaused()) return 'paused';

    return this.isLoading() ? 'loading' : 'playing';
  });
  readonly track = computed(() => this.isOpen() ? this._track() : null);
  /**
   * How much of the track has been played, from 0 to 1. Stays 0 while its length is unknown
   */
  readonly progress = this._progress.asReadonly();
  /**
   * The user went to another passage, rather than the last one being over
   */
  readonly moved$ = new Subject<void>();
  readonly rate = computed(() => this.preferences().speechRate);
  readonly sleepTimer = this._sleepTimer.asReadonly();

  constructor() {
    this.speechService.getOptions().subscribe(options => this.options.set(options));

    this.preferencesChanged$.pipe(
      debounceTime(SAVE_DELAY),
      filter(() => !this.accountService.hasReadOnlyRole()),
    ).subscribe(() => this.savePreferences());

    effect(() => {
      // The element goes back to its default with every passage
      this.audio.defaultPlaybackRate = this.rate();
      this.audio.playbackRate = this.rate();
    });

    // The system also plays and pauses by itself, like for a call
    this.audio.addEventListener('playing', () => {
      if (this.audio.paused) return;

      clearTimeout(this.timer);
      this.retries = 0;
      this.isPaused.set(false);
      this.isLoading.set(false);
      void this.prefetch();
    });
    this.audio.addEventListener('pause', () => {
      if (this.audio.paused && !this.audio.ended && this.hasSource()) this.pause();
    });
    this.audio.addEventListener('waiting', () => {
      this.isLoading.set(true);
      this.watch();
    });
    this.audio.addEventListener('progress', () => {
      if (this.isLoading() && this.hasSource()) this.watch();
    });
    this.audio.addEventListener('timeupdate', () => this.onTimeUpdate());
    this.audio.addEventListener('ended', () => this.proceed());
    this.audio.addEventListener('error', () => this.retry());
  }

  ngOnDestroy() {
    this.reset();
    // Saves what is still waiting
    this.preferencesChanged$.complete();
  }

  /**
   * Goes on where it was closed if that is still on screen, and starts with what is there otherwise.
   * Call this from a click, browsers do not allow sound otherwise
   */
  async open<T extends Passage>(book: SpeechPlayerBook<T>, page: number, view: SpeechPlayerView) {
    const last = this._track();
    this.book.set(book);
    this.setMediaSession(book);
    if (last && view.isVisible(last)) {
      this.play();
      return;
    }

    // Safari counts this as the user starting the element, the first passage is only known after the click
    this.unload();
    this._track.set(null);
    this.isPaused.set(false);
    this.isLoading.set(true);

    try {
      const track = view.findVisible(await this.getTracks(page)) ?? await this.find(page, 0, 1);
      // The user can have picked another one by now
      if (this.book() !== book || this._track()) return;

      if (track) {
        this.moveTo(track);
        this.proceed();
        return;
      }

      this.toastr.info(translate('speech-controls.nothing-to-read'));
      this.close();
    } catch {
      if (this.book() === book) this.close();
    }
  }

  async jump(pages: number[], choose: (tracks: Track[]) => Track | undefined) {
    const book = this.book();
    const tracks = await Promise.all(pages.map(page => this.getTracks(page)));
    const track = choose(tracks.flat());
    if (!track || track === this.track() || this.book() !== book) return;

    this.start(track);
    this.moved$.next();
  }

  /**
   * Keeps its place, to go on from there
   */
  close() {
    this.book.set(null);
    clearTimeout(this.timer);
    this.unload();
    this.setSleepTimer(null);
    this.setMediaSession(null);
  }

  /**
   * Closes for another book
   */
  reset() {
    this.close();
    this.preloader.keep([]);
    this.tracks.clear();
    this._track.set(null);
  }

  play() {
    // It ran out while paused, which already is what it was for
    if (Date.now() >= this.sleepAt) this.setSleepTimer(null);

    this.retries = 0;
    this.isPaused.set(false);
    this.proceed();
  }

  pause() {
    clearTimeout(this.timer);
    this.isPaused.set(true);
    this.audio.pause();
  }

  toggle() {
    if (this.isPlaying()) {
      this.pause();
    } else {
      this.play();
    }
  }

  async skip(step: 1 | -1) {
    const track = this.track();
    if (!track) return;

    const isRestart = step === -1 && this.position > RESTART_AFTER;
    const target = isRestart ? track : await this.find(track.page, track.index + step, step);
    if (!target || this.track() !== track) return;

    this.start(target);
    this.moved$.next();
  }

  setVoice(voice: string) {
    this.updatePreferences({speechVoice: voice});
    this.unload();
    this.preloader.keep([]);

    const track = this.track();
    if (!track) return;

    this.moveTo(track);
    this.proceed();
  }

  setRate(rate: number) {
    this.updatePreferences({speechRate: rate});
  }

  setSleepTimer(timer: SleepTimer) {
    this._sleepTimer.set(timer);
    this.sleepAt = typeof timer === 'number' ? Date.now() + timer * 60_000 : Infinity;
  }

  private updatePreferences(changes: Partial<ForkPreferences>) {
    this.preferences.update(preferences => ({...preferences, ...changes}));
    this.preferencesChanged$.next();
  }

  private savePreferences() {
    const preferences = this.accountService.userPreferences();
    if (!preferences) return;

    this.accountService.updatePreferences({...preferences, forkPreferences: this.preferences()}).subscribe();
  }

  private start(track: Track) {
    this.isPaused.set(false);
    this.moveTo(track);
    this.load();
  }

  private moveTo(track: Track) {
    this.position = 0;

    this._track.set(track);
    this._progress.set(0);

    this.book()!.saveProgress(track);
  }

  /**
   * Goes on from wherever it is, unless it is meant to be paused
   */
  private proceed() {
    const track = this.track();
    if (!track || !this.isPlaying()) return;

    if (this.audio.ended) {
      void this.advance(track);
    } else if (this.hasSource()) {
      this.playAudio();
    } else {
      this.load();
    }
  }

  private async advance(track: Track) {
    this.isLoading.set(true);

    let next: Track | null;
    try {
      next = await this.find(track.page, track.index + 1, 1);
    } catch {
      if (this.track() === track) this.retry();
      return;
    }

    if (this.track() !== track || !this.isPlaying()) return;

    if (next && (next.page === track.page || this.sleepTimer() !== 'page')) {
      this.start(next);
      return;
    }

    // Stays open at the end of the book, so that the page on screen can still catch up
    this.setSleepTimer(null);
    this.pause();
    this.unload();
    this.moveTo(next ?? track);
  }

  private load() {
    const track = this.track();
    if (!track) return;

    this.isLoading.set(true);
    // Another source should be enough to stop it, but Safari was heard playing both
    this.audio.pause();
    this.audio.src = this.preloader.take(this.getUrl(track));
    this.audio.currentTime = this.position;
    this.playAudio();
    this.watch();
  }

  private unload() {
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
  }

  private hasSource() {
    return this.audio.hasAttribute('src') && !this.audio.error;
  }

  private playAudio() {
    // Whatever else goes wrong has an event of its own
    this.audio.play().catch(error => {
      if (error.name === 'NotAllowedError') this.pause();
    });
  }

  private watch() {
    clearTimeout(this.timer);
    if (this.isPlaying()) this.timer = window.setTimeout(() => this.load(), STALL_LIMIT);
  }

  private retry() {
    // Playing it again is enough then
    if (!this.isPlaying()) return;

    clearTimeout(this.timer);
    this.isLoading.set(true);

    if (this.retries < RETRY_LIMIT) {
      this.timer = window.setTimeout(() => this.proceed(), RETRY_DELAY * 2 ** this.retries++);
      return;
    }

    this.pause();
    this.toastr.error(translate('speech-controls.failed'));
  }

  private onTimeUpdate() {
    // Without a source it is back at 0
    if (!this.hasSource()) return;

    const {currentTime, duration} = this.audio;
    this.position = currentTime;
    // Its length is not known while it loads, also when it loads again in the middle
    if (Number.isFinite(duration) && duration > 0) this._progress.set(currentTime / duration);

    if (Date.now() >= this.sleepAt) {
      this.setSleepTimer(null);
      this.pause();
    }
  }

  /**
   * Only once the current passage plays, so nothing competes with it
   */
  private async prefetch() {
    const track = this.track();
    if (!track) return;

    const {prefetch} = this.options();
    const urls = [this.getUrl(track)];
    let last = track;

    try {
      // Always knows the next one, as a phone with its screen off only waits so long for more sound
      for (let count = 0; count < Math.max(prefetch, 1); count++) {
        const next = await this.find(last.page, last.index + 1, 1);
        if (this.track() !== track) return;
        if (!next || prefetch === 0) break;

        const url = this.getUrl(next);
        urls.push(url);
        void this.preloader.load(url);
        last = next;
      }
    } catch {
      // What was found so far still counts
    }

    this.preloader.keep(urls);
  }

  /**
   * The first passage from here on, or back from here. Pages without text are skipped
   */
  private async find(page: number, index: number, step: 1 | -1): Promise<Track | null> {
    for (let blank = 0; page >= 0 && page < (this.book()?.pages ?? 0) && blank < MAX_BLANK_PAGES; blank++) {
      const tracks = await this.getTracks(page);
      // Further pages are entered at their near end
      const track = blank === 0 ? tracks[index] : tracks.at(step === 1 ? 0 : -1);
      if (track) return track;

      page += step;
    }

    return null;
  }

  private getTracks(page: number) {
    let tracks = this.tracks.get(page);
    if (!tracks) {
      tracks = firstValueFrom(this.speechService.getPassages(this.book()!.chapterId, page).pipe(
        timeout(STALL_LIMIT),
        map(passages => passages.map((passage, index) => ({...passage, page, index}))),
      ));
      tracks.catch(() => this.tracks.delete(page));
      this.tracks.set(page, tracks);
    }

    return tracks;
  }

  private getUrl(track: Track) {
    return this.speechService.getAudioUrl(this.book()!.chapterId, track.page, track.index, this.voice());
  }

  /**
   * Puts the book on the lock screen, and headphone buttons to use
   */
  private setMediaSession(book: SpeechPlayerBook | null) {
    if (!('mediaSession' in navigator)) return;

    const session = navigator.mediaSession;
    session.metadata = book && new MediaMetadata({
      title: book.title,
      artist: book.author,
      artwork: [{src: this.imageService.getChapterCoverImage(book.chapterId)}],
    });

    session.setActionHandler('play', book && (() => this.play()));
    session.setActionHandler('pause', book && (() => this.pause()));
    session.setActionHandler('previoustrack', book && (() => void this.skip(-1)));
    session.setActionHandler('nexttrack', book && (() => void this.skip(1)));
  }
}

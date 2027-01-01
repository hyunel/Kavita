import {computed, DestroyRef, Directive, inject, Signal, signal, untracked} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {fromEvent} from 'rxjs';
import {Passage} from '../../_models/speech/passage';
import {SpeechPlayerService, SpeechPlayerView, Track} from '../_services/speech-player.service';

/**
 * How far beside a passage a click still counts, in px. Lines have space between them
 */
const CLICK_MARGIN = 16;
/**
 * What on a page has a click of its own
 */
const CLICKABLE = 'a[href], button, input, app-epub-highlight';

/**
 * Goes along with what the {@link SpeechPlayerService} reads, until the user looks at another part of the book
 */
@Directive()
export abstract class ReadAlong<T extends Passage, THead> implements SpeechPlayerView {

  private readonly player = inject(SpeechPlayerService);

  /**
   * The passages of a reader are all of its own kind
   */
  protected readonly track = computed(() => this.player.track() as Track<T> | null);
  protected readonly progress = this.player.progress;
  /**
   * The words that are being read
   */
  protected abstract readonly head: Signal<THead | null>;
  private lastHead: THead | null = null;

  private readonly _isFollowing = signal(true);
  readonly isFollowing = this._isFollowing.asReadonly();

  /**
   * Nothing renders in the background, it catches up when it is back
   */
  private readonly isOnScreen = signal(!document.hidden);
  /**
   * On its way to what is read
   */
  isRevealing = false;

  constructor() {
    const destroyRef = inject(DestroyRef);

    // Which element scrolls depends on the layout
    fromEvent(document, 'scroll', {capture: true, passive: true})
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => this.onViewChange());
    fromEvent(window, 'resize')
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => this.keep());
    this.player.moved$
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => this.follow());
    fromEvent(document, 'visibilitychange')
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => {
        this.isOnScreen.set(!document.hidden);
        // Listening goes on without the screen, which has to catch up later
        if (document.hidden && this.player.isPlaying()) this.follow();
      });
  }

  /**
   * Back to what is being read
   */
  follow() {
    this.isRevealing = true;
    this.goAlong();
  }

  /**
   * Stays with what is read when the page is laid out anew, unless the user looks at another part
   */
  keep() {
    const isKept = this.head() !== null && this.isFollowing();
    if (isKept) this.follow();

    return isKept;
  }

  /**
   * Reads on from the passage that was clicked
   */
  jumpTo(event: MouseEvent) {
    const target = event.target as Element;
    if (!this.player.isOpen() || target.closest(CLICKABLE)) return;

    void this.player.jump(this.getPages(target), tracks => this.findNearest(tracks, event));
  }

  isVisible(track: Track) {
    const view = this.getView();

    return this.getRects(track).some(rect =>
      rect.left < view.right && rect.right > view.left && rect.top < view.bottom && rect.bottom > view.top);
  }

  findVisible(tracks: Track[]) {
    // Or one that is long enough to start above it
    return tracks.find(track => this.isStartInView(track)) ?? tracks.find(track => this.isVisible(track));
  }

  private findNearest(tracks: Track[], point: MouseEvent) {
    const distances = tracks.map(track => Math.min(...this.getRects(track).map(rect => getDistance(rect, point))));
    const nearest = Math.min(...distances);

    return nearest <= CLICK_MARGIN ? tracks[distances.indexOf(nearest)] : undefined;
  }

  /**
   * The pages whose passages can be at an element, none when it is not on a page
   */
  protected abstract getPages(element: Element): number[];

  /**
   * Where a passage is on screen, empty when its page is not there
   */
  protected abstract getRects(track: Track): DOMRect[];

  protected abstract isStartInView(track: Track): boolean;

  /**
   * The part of the screen that shows the book
   */
  protected abstract getView(): Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

  protected abstract isInView(head: THead): boolean;

  protected abstract reveal(head: THead): void;

  /**
   * Turns the page only when what is read leaves it, so one the user turned stays
   */
  protected goAlong() {
    const head = this.head();
    if (!this.isOnScreen()) return;

    const wasInView = this.lastHead === null || this.isInView(this.lastHead);
    this.isRevealing = head !== null && (this.isRevealing || (wasInView && !this.isInView(head)));
    this.lastHead = head;

    if (head !== null && this.isRevealing) untracked(() => this.reveal(head));
    this.onViewChange();
  }

  private onViewChange() {
    const head = this.head();
    const isInView = head !== null && this.isInView(head);
    if (isInView) this.isRevealing = false;

    this._isFollowing.set(head === null || isInView || this.isRevealing);
  }
}

function getDistance(rect: DOMRect, {clientX, clientY}: MouseEvent) {
  return Math.hypot(
    Math.max(rect.left - clientX, 0, clientX - rect.right),
    Math.max(rect.top - clientY, 0, clientY - rect.bottom),
  );
}

import {computed, DestroyRef, Directive, inject, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {filter, fromEvent, merge} from 'rxjs';
import {Passage} from '../../_models/speech/passage';
import {SpeechPlayerService, SpeechPlayerView, Track} from '../_services/speech-player.service';

/**
 * How long a flick keeps the page scrolling, in ms
 */
const FLICK_DURATION = 3000;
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
export abstract class ReadAlong<T extends Passage> implements SpeechPlayerView {

  private readonly player = inject(SpeechPlayerService);

  /**
   * The passages of a reader are all of its own kind
   */
  protected readonly track = computed(() => this.player.track() as Track<T> | null);
  protected readonly progress = this.player.progress;

  protected readonly _isFollowing = signal(true);
  readonly isFollowing = this._isFollowing.asReadonly();

  /**
   * Nothing renders in the background, it catches up when it is back
   */
  protected readonly isOnScreen = signal(!document.hidden);
  /**
   * Set while it scrolls by itself
   */
  protected isRevealing = false;
  private lastInput = -Infinity;

  constructor() {
    const destroyRef = inject(DestroyRef);

    merge(...['wheel', 'touchmove', 'pointerdown', 'keydown'].map(name => fromEvent(document, name, {passive: true})))
      .pipe(
        filter(event => (event.target as Element).closest('app-speech-controls, .offcanvas') === null),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe(() => {
        this.lastInput = performance.now();
        this.isRevealing = false;
      });
    // Which element scrolls depends on the layout
    fromEvent(document, 'scroll', {capture: true, passive: true})
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => this.onViewChange());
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
    this._isFollowing.set(true);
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

  /**
   * Whether the words that are being read are in view, null when that does not tell what the user looks at
   */
  protected abstract isHeadInView(): boolean | null;

  protected onViewChange() {
    const isInView = this.isHeadInView();
    if (isInView) {
      this.isRevealing = false;
      this._isFollowing.set(true);
    } else if (isInView === false && this.isOnScreen() && !this.isRevealing && performance.now() - this.lastInput < FLICK_DURATION) {
      this._isFollowing.set(false);
    }
  }
}

function getDistance(rect: DOMRect, {clientX, clientY}: MouseEvent) {
  return Math.hypot(
    Math.max(rect.left - clientX, 0, clientX - rect.right),
    Math.max(rect.top - clientY, 0, clientY - rect.bottom),
  );
}

import {DestroyRef, Directive, effect, ElementRef, inject, input, output, signal, untracked} from '@angular/core';
import {EpubPassage} from '../../_models/speech/passage';
import {BookPageLayoutMode} from '../../_models/readers/book-page-layout-mode';
import {WritingStyle} from '../../_models/preferences/writing-style';
import {EpubReaderSettingsService} from '../../_services/epub-reader-settings.service';
import {Track} from '../_services/speech-player.service';
import {ReadAlong} from './read-along';

/**
 * A place in the book, in the form reading progress is saved
 */
export type EpubPlace = Pick<Track<EpubPassage>, 'page' | 'xPath'>;

interface TextRun {
  node: Text;
  /**
   * Position of its first character, counted like {@link EpubPassage.start}
   */
  start: number;
}

const HIGHLIGHT = 'read-along';
/**
 * What the server skips as whitespace, which for a byte order mark and a next line is not what \s says
 */
const WHITESPACE = /[^\S\uFEFF]|\x85/;
const ALL_WHITESPACE = new RegExp(WHITESPACE, 'g');
/**
 * Height of the action bars, in px
 */
const ACTION_BAR = 38;

/**
 * Highlights what is read on the page of an epub and keeps it in view. Leaves the page itself alone
 */
@Directive({
  selector: '[appReadAlong]',
  exportAs: 'appReadAlong',
})
export class ReadAlongDirective extends ReadAlong<EpubPassage> {

  private readonly readerSettings = inject(EpubReaderSettingsService);
  private readonly content = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /**
   * The page that is on screen, null while one loads
   */
  readonly page = input.required<number | null>({alias: 'appReadAlong'});
  /**
   * Where the user had left the book. Saved progress soon is what the reader finds at the top of the screen
   */
  readonly openedAt = input<EpubPlace | null>(null);
  /**
   * Asks for the page that is being read
   */
  readonly turnPage = output<Track<EpubPassage>>();

  private readonly contentVersion = signal(0);
  private text: TextRun[] | null = null;
  private shownPage: number | null = null;
  private requestedPage: number | null = null;

  constructor() {
    super();

    // Not only a new page, annotations also replace text nodes
    const observer = new MutationObserver(() => {
      this.text = null;
      this.contentVersion.update(version => version + 1);
    });
    observer.observe(this.content, {childList: true, subtree: true});

    effect(() => {
      this.contentVersion();
      const page = this.page();
      const track = this.track();

      this.highlight(track && track.page === page ? track : null);
    });

    effect(() => {
      this.contentVersion();
      const page = this.page();
      const track = this.track();
      const progress = this.progress();
      if (page === null || !this.isOnScreen()) return;

      if (!track) {
        this._isFollowing.set(true);
      } else if (page !== track.page && page !== this.shownPage && page !== this.requestedPage) {
        // Neither the page it was on, nor the one it asked for, so the user turned it
        this._isFollowing.set(false);
      }
      this.shownPage = page;
      if (!track || !this.isFollowing()) return;

      untracked(() => {
        if (page === track.page) {
          this.reveal(getHead(track, progress));
        } else {
          this.requestedPage = track.page;
          this.turnPage.emit(track);
        }
      });
    });

    inject(DestroyRef).onDestroy(() => {
      observer.disconnect();
      this.highlight(null);
    });
  }

  override findVisible(tracks: Track<EpubPassage>[]) {
    const place = this.openedAt();
    const last = tracks.find(track => track.page === place?.page && track.xPath === place.xPath);

    return last && this.isVisible(last) ? last : super.findVisible(tracks);
  }

  protected getPages() {
    const page = this.page();

    return page === null ? [] : [page];
  }

  protected getRects(track: Track<EpubPassage>) {
    const range = this.page() === track.page && this.getRange(track);

    return range ? Array.from(range.getClientRects()) : [];
  }

  protected isStartInView(track: Track<EpubPassage>) {
    return this.isInView(track.start);
  }

  protected isHeadInView() {
    const track = this.track();

    // Which page is on screen tells enough when it is another one
    return track && this.page() === track.page ? this.isInView(getHead(track, this.progress())) : null;
  }

  private highlight(passage: EpubPassage | null) {
    if (!('highlights' in CSS)) return;

    const range = passage && this.getRange(passage);
    if (range) CSS.highlights.set(HIGHLIGHT, new Highlight(range));
    else CSS.highlights.delete(HIGHLIGHT);
  }

  private reveal(position: number) {
    const target = this.getRect(position);
    if (!target) return;

    if (this.readerSettings.layoutMode() !== BookPageLayoutMode.Default) {
      this.turnTo(target);
    } else if (!this.isInView(position)) {
      this.scrollTo(target);
    }
  }

  private scrollTo(target: DOMRect) {
    const scroller = this.content.closest('.reader-container')!;
    const view = this.getView();

    this.isRevealing = true;
    if (this.isVertical()) {
      scroller.scrollBy({left: target.right - view.right, behavior: 'smooth'});
    } else {
      // Leaves some of what was read above it
      scroller.scrollBy({top: target.top - view.top - (view.bottom - view.top) / 6, behavior: 'smooth'});
    }
  }

  /**
   * Columns sit side by side and scroll by a whole screen at a time. The middle of the target tells which one it is on,
   * its edge can be rounded to the one before
   */
  private turnTo(target: DOMRect) {
    const middle = getMiddle(target);
    const box = this.content.getBoundingClientRect();
    const style = getComputedStyle(this.content);
    const gap = parseFloat(style.columnGap);

    if (this.isVertical()) {
      const padding = parseFloat(style.paddingTop);
      const size = box.height - padding - parseFloat(style.paddingBottom) + gap;
      this.content.scrollTop = Math.floor((this.content.scrollTop + middle.y - box.top - padding) / size) * size;
    } else {
      const padding = parseFloat(style.paddingLeft);
      const size = box.width - padding - parseFloat(style.paddingRight) + gap;
      this.content.scrollLeft = Math.floor((this.content.scrollLeft + middle.x - box.left - padding) / size) * size;
    }
  }

  private isVertical() {
    return this.readerSettings.writingStyle() === WritingStyle.Vertical;
  }

  private isInView(position: number) {
    const target = this.getRect(position);
    if (!target) return false;

    const view = this.getView();
    const {x, y} = getMiddle(target);

    return x >= view.left && x <= view.right && y >= view.top && y <= view.bottom;
  }

  /**
   * Without what is behind an action bar
   */
  protected getView() {
    const box = this.content.getBoundingClientRect();

    return {
      left: Math.max(box.left, 0),
      right: Math.min(box.right, window.innerWidth),
      top: Math.max(box.top, ACTION_BAR),
      bottom: Math.min(box.bottom, window.innerHeight - ACTION_BAR),
    };
  }

  private getRect(position: number) {
    const rect = this.getRange({start: position, end: position + 1})?.getBoundingClientRect();

    return rect && (rect.width > 0 || rect.height > 0) ? rect : null;
  }

  private getRange(text: Pick<EpubPassage, 'start' | 'end'>) {
    const start = this.locate(text.start);
    const end = this.locate(text.end - 1);
    if (!start || !end) return null;

    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset + 1);

    return range;
  }

  private locate(position: number) {
    this.text ??= readText(this.content);
    const next = this.text.findIndex(({start}) => start > position);
    const run = this.text[(next === -1 ? this.text.length : next) - 1];
    if (!run) return null;

    let skip = position - run.start;
    for (let offset = 0; offset < run.node.data.length; offset++) {
      if (WHITESPACE.test(run.node.data[offset])) continue;
      if (skip-- === 0) return {node: run.node, offset};
    }

    return null;
  }
}

function getMiddle(rect: DOMRect) {
  return {x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2};
}

function getHead(track: EpubPassage, progress: number) {
  return track.start + Math.floor(progress * (track.end - 1 - track.start));
}

function readText(root: HTMLElement) {
  const runs: TextRun[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let position = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.parentElement!.matches('script, style')) continue;

    const length = node.data.replace(ALL_WHITESPACE, '').length;
    if (length === 0) continue;

    runs.push({node, start: position});
    position += length;
  }

  return runs;
}

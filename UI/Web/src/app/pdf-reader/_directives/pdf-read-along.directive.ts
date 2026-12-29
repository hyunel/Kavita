import {computed, DestroyRef, Directive, effect, ElementRef, inject, output, signal, untracked} from '@angular/core';
import {PdfLine, PdfPassage} from '../../_models/speech/passage';
import {ReadAlong} from '../../book-reader/_directives/read-along';
import {Track} from '../../book-reader/_services/speech-player.service';

/**
 * Screens it still scrolls through smoothly. Pdf.js would render every page on a longer way
 */
const SMOOTH_SCREENS = 2;

/**
 * Marks what is read on the pages of a pdf and keeps it in view
 */
@Directive({
  selector: '[appPdfReadAlong]',
  exportAs: 'appPdfReadAlong',
})
export class PdfReadAlongDirective extends ReadAlong<PdfPassage> {

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /**
   * Asks for a page that is not laid out, counted from 0
   */
  readonly turnPage = output<number>();

  private readonly layoutVersion = signal(0);
  private readonly head = computed(() => {
    const lines = this.track()?.lines;

    return lines?.[Math.min(Math.floor(this.progress() * lines.length), lines.length - 1)] ?? null;
  });
  private marks: {line: PdfLine, element: HTMLElement}[] = [];

  constructor() {
    super();

    // Pdf.js drops what it does not know from a page whenever it renders it again
    const observer = new MutationObserver(() => {
      this.placeMarks();
      this.layoutVersion.update(version => version + 1);
      this.onViewChange();
    });
    observer.observe(this.host, {childList: true, subtree: true});

    effect(() => this.mark(this.track()?.lines ?? []));

    effect(() => {
      this.layoutVersion();
      const head = this.head();
      if (!head) {
        this._isFollowing.set(true);
      } else if (this.isOnScreen() && this.isFollowing()) {
        untracked(() => this.reveal(head));
      }
    });

    inject(DestroyRef).onDestroy(() => {
      observer.disconnect();
      this.mark([]);
    });
  }

  protected getPages(element: Element) {
    const page = Number(element.closest<HTMLElement>('.page')?.dataset['pageNumber'] ?? 0) - 1;

    // The last passage of a page can go on over it
    return [page - 1, page].filter(number => number >= 0);
  }

  protected getRects(track: Track<PdfPassage>) {
    return track.lines.map(line => this.getRect(line)).filter(rect => rect !== null);
  }

  protected isStartInView(track: Track<PdfPassage>) {
    return this.isInView(track.lines[0]);
  }

  protected getView() {
    return this.getScroller().getBoundingClientRect();
  }

  protected isHeadInView() {
    const head = this.head();

    return head && this.isInView(head);
  }

  private mark(lines: PdfLine[]) {
    this.marks.forEach(({element}) => element.remove());
    this.marks = lines.map(line => {
      const element = document.createElement('div');
      element.className = 'read-along';
      element.style.left = `${line.left * 100}%`;
      element.style.top = `${line.top * 100}%`;
      element.style.width = `${line.width * 100}%`;
      element.style.height = `${line.height * 100}%`;

      return {line, element};
    });
    this.placeMarks();
  }

  private placeMarks() {
    for (const {line, element} of this.marks) {
      const page = this.getPage(line);
      if (page && element.parentElement !== page) page.append(element);
    }
  }

  private reveal(line: PdfLine) {
    if (this.isInView(line)) return;

    this.isRevealing = true;
    const target = this.getRect(line);
    if (!target) {
      this.turnPage.emit(line.page);
      return;
    }

    const view = this.getView();
    // Leaves some of what was read above it
    const top = target.top - view.top - view.height / 6;
    const left = target.left >= view.left && target.left < view.right ? 0 : target.left - view.left - view.width / 6;
    const isFar = Math.abs(top) > view.height * SMOOTH_SCREENS || Math.abs(left) > view.width * SMOOTH_SCREENS;
    this.getScroller().scrollBy({top, left, behavior: isFar ? 'instant' : 'smooth'});
  }

  private isInView(line: PdfLine) {
    const target = this.getRect(line);
    if (!target) return false;

    const view = this.getView();

    return target.top >= view.top && target.bottom <= view.bottom && target.left >= view.left && target.left < view.right;
  }

  private getRect(line: PdfLine) {
    const page = this.getPage(line);
    if (!page) return null;

    const box = page.getBoundingClientRect();

    return new DOMRect(box.left + page.clientLeft + line.left * page.clientWidth, box.top + page.clientTop + line.top * page.clientHeight,
      line.width * page.clientWidth, line.height * page.clientHeight);
  }

  private getPage(line: PdfLine) {
    return this.host.querySelector<HTMLElement>(`.page[data-page-number="${line.page + 1}"]`);
  }

  private getScroller() {
    return this.host.querySelector('#viewerContainer')!;
  }
}

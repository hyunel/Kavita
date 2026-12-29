import {ChangeDetectionStrategy, Component, computed, DestroyRef, inject, linkedSignal, OnInit, signal} from '@angular/core';
import {NgTemplateOutlet} from '@angular/common';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {translate, TranslocoDirective} from '@jsverse/transloco';
import {NgxDatatableModule} from '@siemens/ngx-datatable';
import {filter} from 'rxjs';
import {filteredBy} from '../../../_helpers/filtered';
import {SpeechCache} from '../../../_models/speech/speech-cache';
import {BytesPipe} from '../../../_pipes/bytes.pipe';
import {DefaultDatePipe} from '../../../_pipes/default-date.pipe';
import {UtcToLocalTimePipe} from '../../../_pipes/utc-to-local-time.pipe';
import {SpeechService} from '../../../_services/speech.service';
import {EmptyStateComponent} from '../../../shared/_components/empty-state/empty-state.component';
import {FilterFieldComponent} from '../../../shared/_components/filter-field/filter-field.component';
import {ResponsiveTableComponent} from '../../../shared/_components/responsive-table/responsive-table.component';
import {ConfirmService} from '../../../shared/confirm.service';

const PAGE_SIZE = 15;

/**
 * The audio that was made so far, by book and voice
 */
@Component({
  selector: 'app-speech-cache',
  imports: [BytesPipe, DefaultDatePipe, EmptyStateComponent, FilterFieldComponent, NgTemplateOutlet, NgxDatatableModule,
    ResponsiveTableComponent, RouterLink, TranslocoDirective, UtcToLocalTimePipe],
  templateUrl: './speech-cache.component.html',
  styleUrl: './speech-cache.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SpeechCacheComponent implements OnInit {
  private readonly speechService = inject(SpeechService);
  private readonly confirmService = inject(ConfirmService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly pageSize = PAGE_SIZE;

  protected readonly data = signal<SpeechCache[] | null>(null);
  protected readonly unused = computed(() => (this.data() ?? []).filter(item => !item.isUsed));

  protected readonly query = signal('');
  protected readonly unusedOnly = signal(false);
  /**
   * Shows everything again once the last unused audio is gone
   */
  private readonly scope = computed(() => this.unusedOnly() && this.unused().length > 0 ? this.unused() : this.data());
  protected readonly rows = filteredBy(this.scope, this.query, 'voice', 'model', item => item.book?.fileName,
    item => item.book?.seriesName ?? translate('speech-cache.removed-book'));

  /**
   * Another filter starts over at the first
   */
  protected readonly pickedPage = linkedSignal({source: () => [this.query(), this.unusedOnly()], computation: () => 0});
  protected readonly page = computed(() => Math.min(this.pickedPage(), Math.max(0, Math.ceil(this.rows().length / PAGE_SIZE) - 1)));
  protected readonly cards = computed(() => this.rows().slice(this.page() * PAGE_SIZE, (this.page() + 1) * PAGE_SIZE));

  protected readonly trackBy = (_: number, item: SpeechCache) => item.id;

  ngOnInit() {
    this.loadData();
    this.speechService.progress$.pipe(
      // Not for every passage, rows would move while someone reads them
      filter(({id, isGenerating}) => isGenerating !== this.isGenerating(id)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(() => this.loadData());
  }

  loadData() {
    this.speechService.getCache().subscribe(data => this.data.set(data));
  }

  protected showPage(page: number, list: HTMLElement) {
    this.pickedPage.set(page);
    list.scrollIntoView();
  }

  protected getBytes(items: SpeechCache[]) {
    return items.reduce((sum, item) => sum + item.bytes, 0);
  }

  protected stop(item: SpeechCache) {
    this.speechService.stopBook(item.id).subscribe(() => this.loadData());
  }

  protected async delete(items: SpeechCache[]) {
    const size = new BytesPipe().transform(this.getBytes(items));
    if (!await this.confirmService.confirm(translate('speech-cache.confirm-delete', {count: items.length, size}))) return;

    this.speechService.deleteAudio(items.map(item => item.id)).subscribe(() => this.loadData());
  }

  private isGenerating(id: string) {
    return this.data()?.find(item => item.id === id)?.isGenerating ?? false;
  }
}

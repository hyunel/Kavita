import {ChangeDetectionStrategy, Component, computed, inject, input} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {rxResource, takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {translate, TranslocoDirective} from '@jsverse/transloco';
import {NgbActiveOffcanvas, NgbProgressbar} from '@ng-bootstrap/ng-bootstrap';
import {filter} from 'rxjs';
import {SpeechBook} from '../../../../_models/speech/speech-book';
import {SpeechVoiceGroup} from '../../../../_models/speech/speech-options';
import {BytesPipe} from '../../../../_pipes/bytes.pipe';
import {AccountService} from '../../../../_services/account.service';
import {SpeechService} from '../../../../_services/speech.service';
import {ConfirmService} from '../../../../shared/confirm.service';
import {LoadingComponent} from '../../../../shared/loading/loading.component';
import {SleepTimer, SpeechPlayerService} from '../../../_services/speech-player.service';

const SLEEP_TIMERS: SleepTimer[] = [null, 15, 30, 45, 60, 'page'];

@Component({
  selector: 'app-speech-drawer',
  imports: [BytesPipe, DecimalPipe, LoadingComponent, NgbProgressbar, TranslocoDirective],
  templateUrl: './speech-drawer.component.html',
  styleUrl: './speech-drawer.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SpeechDrawerComponent {
  private readonly activeOffcanvas = inject(NgbActiveOffcanvas);
  private readonly speechService = inject(SpeechService);
  private readonly confirmService = inject(ConfirmService);
  protected readonly accountService = inject(AccountService);

  readonly player = input.required<SpeechPlayerService>();
  readonly chapterId = input.required<number>();

  /**
   * The model in use
   */
  protected readonly group = computed(() => {
    const {voiceGroups, voice} = this.player();

    return voiceGroups().find(({voices}) => voices.some(({id}) => id === voice()));
  });
  private readonly bookResource = rxResource({
    params: () => this.accountService.hasAdminRole() ? {chapterId: this.chapterId(), voice: this.player().voice()} : undefined,
    stream: ({params}) => this.speechService.getBook(params.chapterId, params.voice),
  });
  /**
   * How much of the book is there already, for those who can make the rest
   */
  protected readonly book = computed(() => this.bookResource.hasValue() ? this.bookResource.value() : null);
  protected readonly sleepTimers = SLEEP_TIMERS;

  constructor() {
    this.speechService.progress$.pipe(
      filter(progress => progress.id === this.book()?.id),
      takeUntilDestroyed(),
    ).subscribe(({ready, isGenerating}) => {
      if (isGenerating) {
        this.bookResource.update(book => book && {...book, ready, isGenerating});
      } else {
        this.bookResource.reload();
      }
    });
  }

  /**
   * Keeps the voice if the other model has it as well
   */
  protected setGroup({voices}: SpeechVoiceGroup) {
    const current = this.player().voices().find(({id}) => id === this.player().voice());
    this.player().setVoice((voices.find(({name}) => name === current?.name) ?? voices[0]).id);
  }

  protected async startBook({missingCharacters}: SpeechBook) {
    const count = missingCharacters.toLocaleString();
    if (!await this.confirm(translate('speech-drawer.confirm-generate', {count}))) return;

    this.speechService.startBook(this.chapterId(), this.player().voice())
      .subscribe(() => this.bookResource.update(book => book && {...book, isGenerating: true}));
  }

  protected stopBook({id}: SpeechBook) {
    this.speechService.stopBook(id).subscribe(() => this.bookResource.reload());
  }

  protected async deleteBook({id}: SpeechBook) {
    if (!await this.confirm(translate('speech-drawer.confirm-delete'))) return;

    this.speechService.deleteAudio([id]).subscribe(() => this.bookResource.reload());
  }

  protected close() {
    this.activeOffcanvas.close();
  }

  private confirm(content: string) {
    return this.confirmService.confirm(content, {...this.confirmService.defaultConfirm, bookReader: true});
  }
}

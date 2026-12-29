import {ChangeDetectionStrategy, Component, DestroyRef, inject, OnInit, signal, viewChild} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {toObservable} from '@angular/core/rxjs-interop';
import {form, FormField, max, min, required} from '@angular/forms/signals';
import {translate, TranslocoDirective} from '@jsverse/transloco';
import {debounceTime, filter, switchMap} from 'rxjs';
import {EnterBlurDirective} from '../../_directives/enter-blur.directive';
import {FormFieldDirective} from '../../_directives/form-field.directive';
import {ModalResult} from '../../_models/modal/modal-result';
import {SpeechProvider, SpeechSettings} from '../../_models/speech/speech-settings';
import {SpeechVoiceGroup} from '../../_models/speech/speech-options';
import {ModalService} from '../../_services/modal.service';
import {SpeechService} from '../../_services/speech.service';
import {SettingButtonComponent} from '../../settings/_components/setting-button/setting-button.component';
import {SettingItemComponent} from '../../settings/_components/setting-item/setting-item.component';
import {EmptyStateComponent} from '../../shared/_components/empty-state/empty-state.component';
import {ConfirmService} from '../../shared/confirm.service';
import {EditSpeechProviderModalComponent} from '../_modals/edit-speech-provider-modal/edit-speech-provider-modal.component';
import {SpeechCacheComponent} from './speech-cache/speech-cache.component';

/**
 * The limits are those of SpeechSettingsDto
 */
const READING_FIELDS = [
  {name: 'passageLength', key: 'passage-length', min: 0, max: 4000},
  {name: 'maxPassageLength', key: 'max-passage-length', min: 100, max: 4000},
  {name: 'prefetch', key: 'prefetch', min: 0, max: 10},
] as const;

@Component({
  selector: 'app-manage-speech-settings',
  imports: [DecimalPipe, EmptyStateComponent, EnterBlurDirective, FormField, FormFieldDirective, SettingButtonComponent,
    SettingItemComponent, SpeechCacheComponent, TranslocoDirective],
  templateUrl: './manage-speech-settings.component.html',
  styleUrl: './manage-speech-settings.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ManageSpeechSettingsComponent implements OnInit {
  private readonly speechService = inject(SpeechService);
  private readonly modalService = inject(ModalService);
  private readonly confirmService = inject(ConfirmService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * As the server saved them
   */
  protected readonly settings = signal<SpeechSettings | null>(null);

  private readonly formModel = signal<SpeechSettings>({
    providers: [],
    passageLength: 0,
    maxPassageLength: 0,
    prefetch: 0,
  });
  protected readonly formGroup = form(this.formModel, path => {
    for (const field of READING_FIELDS) {
      required(path[field.name]);
      min(path[field.name], field.min);
      max(path[field.name], field.max);
    }
  });
  protected readonly readingFields = READING_FIELDS;

  protected readonly groups = signal<SpeechVoiceGroup[]>([]);
  protected readonly isPreviewing = signal(false);
  protected readonly previewError = signal('');
  /**
   * Seconds until the service started to answer
   */
  protected readonly previewDelay = signal<number | null>(null);

  private readonly cache = viewChild(SpeechCacheComponent);
  private readonly audio = new Audio();

  constructor() {
    toObservable(this.formModel).pipe(
      debounceTime(300),
      filter(() => this.formGroup().dirty() && this.formGroup().valid()),
      switchMap(reading => this.speechService.updateSettings({...reading, providers: this.settings()!.providers})),
    ).subscribe(settings => this.apply(settings));

    this.destroyRef.onDestroy(() => this.audio.pause());
  }

  ngOnInit() {
    this.loadVoices();
    this.speechService.getSettings().subscribe(settings => {
      this.formModel.set(settings);
      this.settings.set(settings);
    });
  }

  /**
   * @param provider Null to add one
   */
  protected editProvider(provider: SpeechProvider | null) {
    const ref = this.modalService.open(EditSpeechProviderModalComponent);
    ref.setInput('settings', this.settings()!);
    ref.setInput('provider', provider);

    ref.closed.subscribe(({data}: ModalResult<SpeechSettings>) => this.apply(data!));
  }

  protected async deleteProvider(provider: SpeechProvider) {
    if (!await this.confirmService.confirm(translate('manage-speech-settings.confirm-delete', {name: provider.name}))) return;

    const settings = this.settings()!;
    this.speechService.updateSettings({...settings, providers: settings.providers.filter(p => p !== provider)})
      .subscribe(saved => this.apply(saved));
  }

  protected async preview(text: string, voice: string) {
    // Safari only plays what the user started, the audio is only there after the click
    this.audio.load();
    this.isPreviewing.set(true);
    this.previewError.set('');
    this.previewDelay.set(null);

    const startedAt = performance.now();
    try {
      const response = await this.speechService.preview(text, voice);
      this.previewDelay.set((performance.now() - startedAt) / 1000);

      const audio = await response.blob();
      if (this.destroyRef.destroyed) return;

      URL.revokeObjectURL(this.audio.src);
      this.audio.src = URL.createObjectURL(audio);
      await this.audio.play();
    } catch (error) {
      this.previewError.set((error as Error).message);
    } finally {
      this.isPreviewing.set(false);
    }
  }

  private apply(settings: SpeechSettings) {
    this.settings.set(settings);
    this.loadVoices();
    // Other settings use other audio
    this.cache()?.loadData();
  }

  private loadVoices() {
    this.speechService.getOptions().subscribe(({groups}) => this.groups.set(groups));
  }
}

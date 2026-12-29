import {ChangeDetectionStrategy, Component, inject, input, OnInit, signal} from '@angular/core';
import {form, FormField, max, min, minLength, required} from '@angular/forms/signals';
import {TranslocoDirective} from '@jsverse/transloco';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';
import {map, of} from 'rxjs';
import {FormFieldDirective} from '../../../_directives/form-field.directive';
import {modalSaved} from '../../../_models/modal/modal-result';
import {SpeechProvider, SpeechSettings} from '../../../_models/speech/speech-settings';
import {SpeechService} from '../../../_services/speech.service';
import {url} from '../../../_validators/url.validator';
import {ValidationErrorsComponent} from '../../../shared/_components/validation-errors/validation-errors.component';
import {TypeaheadComponent} from '../../../typeahead/_components/typeahead.component';
import {TypeaheadConfig} from '../../../typeahead/_models/typeahead-config';

interface FormModel extends Omit<SpeechProvider, 'voices'> {
  /**
   * One per line
   */
  voices: string;
}

@Component({
  selector: 'app-edit-speech-provider-modal',
  imports: [FormField, FormFieldDirective, TranslocoDirective, TypeaheadComponent, ValidationErrorsComponent],
  templateUrl: './edit-speech-provider-modal.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EditSpeechProviderModalComponent implements OnInit {
  private readonly modal = inject(NgbActiveModal);
  private readonly speechService = inject(SpeechService);

  readonly settings = input.required<SpeechSettings>();
  /**
   * Null to add one
   */
  readonly provider = input<SpeechProvider | null>(null);

  protected readonly isSaving = signal(false);
  protected readonly modelTypeahead = signal<TypeaheadConfig<string> | null>(null);

  private readonly formModel = signal<FormModel>({
    id: 0,
    name: '',
    baseUrl: '',
    apiKey: '',
    models: [],
    voices: '',
    instructions: '',
    concurrency: 3,
    timeout: 300,
  });
  /**
   * The limits are those of SpeechProviderDto
   */
  protected readonly formGroup = form(this.formModel, path => {
    required(path.name);
    required(path.baseUrl);
    url(path.baseUrl, {requireTls: false});
    minLength(path.models, 1);
    required(path.voices);
    required(path.concurrency);
    min(path.concurrency, 1);
    max(path.concurrency, 32);
    required(path.timeout);
    min(path.timeout, 10);
    max(path.timeout, 3600);
  });

  ngOnInit() {
    const provider = this.provider();
    if (provider) {
      this.formModel.set({...provider, voices: provider.voices.join('\n')});
    }

    this.modelTypeahead.set(this.buildModelTypeahead(provider?.models ?? []));
  }

  protected close() {
    this.modal.dismiss();
  }

  protected save() {
    const settings = this.settings();
    const provider = this.getProvider();
    const providers = this.provider()
      ? settings.providers.map(p => p.id === provider.id ? provider : p)
      : [...settings.providers, provider];

    this.isSaving.set(true);
    this.speechService.updateSettings({...settings, providers}).subscribe({
      next: saved => this.modal.close(modalSaved(saved)),
      error: () => this.isSaving.set(false),
    });
  }

  private getProvider(): SpeechProvider {
    const {voices, ...provider} = this.formModel();

    return {...provider, voices: voices.split('\n')};
  }

  /**
   * Suggests what the service says it has, any other name can be added
   */
  private buildModelTypeahead(savedData: string[]) {
    const findSame = (models: string[], text: string) => models.filter(model => model === text);

    return Object.assign(new TypeaheadConfig<string>(), {
      id: 'speech-provider-models',
      multiple: true,
      minCharacters: 0,
      savedData,
      fetchFn: (text: string) => this.formGroup.baseUrl().invalid() ? of([]) : this.speechService.getModels(this.getProvider()).pipe(
        map(models => models.filter(model => model.includes(text))),
      ),
      addIfNonExisting: true,
      addTransformFn: (text: string) => text.trim(),
      compareFn: findSame,
      compareFnForAdd: findSame,
      trackByIdentityFn: (_: number, model: string) => model,
      titleFn: (model: string) => model,
    });
  }
}

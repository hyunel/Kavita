import {ChangeDetectionStrategy, Component, inject, output} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {toObservable, toSignal} from '@angular/core/rxjs-interop';
import {TranslocoDirective} from '@jsverse/transloco';
import {map, of, switchMap, timer} from 'rxjs';
import {SpeechPlayerService} from '../../_services/speech-player.service';

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
/**
 * Milliseconds until loading shows. Every passage loads for a moment, even one that is already there
 */
const LOADING_DELAY = 300;

/**
 * What the bottom action bar shows while listening
 */
@Component({
  selector: 'app-speech-controls',
  imports: [DecimalPipe, TranslocoDirective],
  templateUrl: './speech-controls.component.html',
  styleUrl: './speech-controls.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SpeechControlsComponent {
  protected readonly player = inject(SpeechPlayerService);

  readonly openSettings = output<void>();

  protected readonly isLoading = toSignal(toObservable(this.player.state).pipe(
    switchMap(state => state === 'loading' ? timer(LOADING_DELAY).pipe(map(() => true)) : of(false)),
  ), {initialValue: false});

  protected changeRate() {
    this.player.setRate(RATES.find(rate => rate > this.player.rate()) ?? RATES[0]);
  }
}

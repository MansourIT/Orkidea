import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Logo officiel Orkidea (src/assets/logo.svg, repris de orkidea.fr, variante pour fond clair). */
@Component({
  selector: 'app-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<img src="assets/logo.svg" alt="Orkidea" [style.height.px]="height()" class="w-auto" />`,
})
export class Logo {
  readonly height = input(32);
}

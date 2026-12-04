import {
  Component, ElementRef, EventEmitter, HostBinding, Input, OnDestroy, Output, inject,
} from '@angular/core';
import { ControlValueAccessor, FormsModule, NgControl } from '@angular/forms';
import { MatFormFieldControl } from '@angular/material/form-field';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatInputModule } from '@angular/material/input';
import { coerceBooleanProperty } from '@angular/cdk/coercion';
import { Subject } from 'rxjs';

/**
 * Control de teléfono/celular para `mat-form-field` (patrón "custom control" de
 * Material v19, sin Signal Forms).
 *
 * Muestra el número en tres segmentos `###–###–##` (8 dígitos, formato local)
 * con auto-avance entre campos, pero expone el valor como un **string de dígitos**
 * para no cambiar el contrato con el backend. Participa de las validaciones
 * reactivas: el `mat-error` responde al estado del control (`errorState`).
 * El prefijo se elige con componentes Material, inicia en Bolivia (+591) y
 * no altera el valor local de ocho dígitos que consume actualmente el backend.
 */
interface Country { iso: string; code: string; name: string; }

@Component({
  selector: 'app-tel-input',
  standalone: true,
  imports: [FormsModule, MatButtonModule, MatIconModule, MatInputModule, MatMenuModule],
  template: `
    <div class="tel-wrap" (focusin)="onFocusIn()" (focusout)="onFocusOut($event)">
      <button type="button" class="country-trigger" [matMenuTriggerFor]="countryMenu"
              [disabled]="disabled" aria-label="Cambiar código de país">
        <img class="country-flag" [src]="flagUrl(country.iso)" [alt]="''" aria-hidden="true">
        <span>+{{ country.code }}</span>
        <mat-icon>keyboard_arrow_down</mat-icon>
      </button>
      <mat-menu #countryMenu="matMenu" class="country-menu">
        <div class="country-search" (click)="$event.stopPropagation()" (keydown)="$event.stopPropagation()">
          <mat-icon>search</mat-icon>
          <input matInput [(ngModel)]="countrySearch" placeholder="Buscar país o código" aria-label="Buscar país o código">
        </div>
        @for (option of filteredCountries; track option.iso) {
          <button mat-menu-item type="button" (click)="selectCountry(option)">
            <img class="country-option-flag" [src]="flagUrl(option.iso)" [alt]="''" aria-hidden="true">
            <span>{{ option.name }}</span>
            <span class="country-option-code">+{{ option.code }}</span>
          </button>
        }
      </mat-menu>
      <input #num class="tel-num" inputmode="numeric" maxlength="15" [value]="national"
             [disabled]="disabled" [attr.placeholder]="focused ? placeholderNum() : ''"
             (focus)="selectAll($event)" (input)="onNum($event)">
    </div>
  `,
  styles: [`
    :host { display: block; width: 100%; }
    .tel-wrap { display: flex; align-items: center; gap: 2px; width: 100%; min-width: 0; }
    .country-trigger {
      display: inline-flex; align-items: center; gap: 2px; flex: 0 0 auto;
      min-width: 72px; height: 30px; padding: 0 4px; border: 0; border-right: 1px solid #d5d9e0;
      border-radius: 0; background: transparent; color: var(--mat-sys-on-surface, #373435);
      font: inherit; cursor: pointer;
    }
    .country-trigger:hover:not(:disabled), .country-trigger:focus-visible {
      background: var(--mat-sys-primary-container, #fde8d0); outline: none;
    }
    .country-trigger:disabled { opacity: .55; cursor: default; }
    .country-trigger mat-icon { width: 17px; height: 17px; font-size: 17px; color: var(--mat-sys-on-surface-variant, #697386); }
    .country-flag, .country-option-flag {
      display: inline-block; width: 19px; height: 13px; flex: 0 0 19px;
      border: 1px solid rgba(0, 0, 0, .14); border-radius: 2px; box-sizing: border-box;
      box-shadow: 0 1px 1px rgba(0, 0, 0, .08);
    }
    .country-option-code { margin-left: auto; color: #667085; font-variant-numeric: tabular-nums; }
    ::ng-deep .country-menu .mat-mdc-menu-content { max-height: 340px; overflow: auto; padding: 0; }
    ::ng-deep .country-menu .country-search { display: flex; align-items: center; gap: 8px; position: sticky; top: 0; z-index: 1; padding: 8px 12px; background: #fff; border-bottom: 1px solid #e4e7ec; }
    ::ng-deep .country-menu .country-search mat-icon { color: #667085; font-size: 19px; width: 19px; height: 19px; }
    ::ng-deep .country-menu .country-search .mat-mdc-form-field-subscript-wrapper { display: none; }
    ::ng-deep .country-menu .country-search .mat-mdc-text-field-wrapper { background: transparent; padding: 0; }
    ::ng-deep .country-menu .country-search input { font-size: 14px; }
    .tel-num {
      flex: 1 1 auto; min-width: 0; border: none; background: transparent; outline: none;
      font: inherit; color: var(--mat-sys-on-surface, #373435); padding: 4px 6px;
      letter-spacing: 2px; border-radius: 4px; cursor: text;
    }
    .tel-num:focus { background: var(--mat-sys-primary-container, #fde8d0); }
    .tel-num::placeholder { color: var(--mat-sys-on-surface-variant, #cfcfcf); letter-spacing: 2px; }
  `],
  providers: [{ provide: MatFormFieldControl, useExisting: TelInputComponent }],
})
export class TelInputComponent implements MatFormFieldControl<string>, ControlValueAccessor, OnDestroy {
  private static seq = 0;

  readonly stateChanges = new Subject<void>();
  readonly controlType = 'app-tel-input';
  @HostBinding() id = `app-tel-input-${TelInputComponent.seq++}`;

  focused = false;
  touched = false;

  /** Número nacional (sin código de país). El valor expuesto al backend es
      `código + nacional` (ej. país 591 + 79752455 = "59179752455"). */
  national = '';

  readonly countries: Country[] = TelInputComponent.countryData.split('|').map(entry => {
    const [iso, code] = entry.split(',');
    return { iso, code, name: this.countryName(iso) };
  }).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  country: Country = this.countries.find(country => country.iso === 'bo')!;
  countrySearch = '';

  private _placeholder = '';
  private _required = false;
  private _disabled = false;
  private onChange: (v: string) => void = () => {};
  private onTouched: () => void = () => {};

  private elRef = inject<ElementRef<HTMLElement>>(ElementRef);
  ngControl = inject(NgControl, { optional: true, self: true });

  constructor() {
    if (this.ngControl) { this.ngControl.valueAccessor = this; }
  }

  @Input()
  get value(): string { return this.composeValue(); }
  set value(val: string | null) {
    this.parseValue(val);
    this.stateChanges.next();
  }

  @Input()
  get countryIso(): string { return this.country.iso; }
  set countryIso(iso: string | null) {
    const selected = this.countries.find(country => country.iso === (iso || '').toLowerCase());
    // Sólo es una sugerencia por defecto del padre: se aplica mientras el campo
    // está vacío. Si ya hay un número cargado (que pudo fijar su propia bandera
    // vía el código de país), ese país manda y no se pisa con 'bo'.
    if (selected && this.empty) { this.country = selected; this.stateChanges.next(); }
  }
  @Output() readonly countryIsoChange = new EventEmitter<string>();

  @Input()
  get placeholder(): string { return this._placeholder; }
  set placeholder(v: string) { this._placeholder = v; this.stateChanges.next(); }

  @Input()
  get required(): boolean { return this._required; }
  set required(v: boolean | string) { this._required = coerceBooleanProperty(v); this.stateChanges.next(); }

  @Input()
  get disabled(): boolean { return this._disabled; }
  set disabled(v: boolean | string) { this._disabled = coerceBooleanProperty(v); this.stateChanges.next(); }

  get empty(): boolean { return !this.national; }
  // La etiqueta flota siempre: así no se superpone con el placeholder de
  // formato (000–000–00) cuando el campo está vacío y sin foco.
  get shouldLabelFloat(): boolean { return true; }
  get errorState(): boolean {
    return !!(this.ngControl?.invalid && (this.ngControl?.touched || this.touched));
  }

  placeholderNum(): string { return '00000000'; }

  get filteredCountries(): Country[] {
    const term = this.countrySearch.trim().toLocaleLowerCase();
    if (!term) return this.countries;
    return this.countries.filter(country => `${country.name} ${country.iso} +${country.code}`.toLocaleLowerCase().includes(term));
  }

  selectCountry(country: Country): void {
    this.country = country;
    this.countrySearch = '';
    this.countryIsoChange.emit(country.iso);
    // El código de país forma parte del valor guardado; al cambiarlo hay que
    // re-emitir para que el nuevo prefijo quede reflejado (ej. +54 en vez de +591).
    this.emit();
    this.stateChanges.next();
  }

  flagUrl(iso: string): string { return `https://flagcdn.com/w40/${iso}.png`; }

  onNum(e: Event): void {
    const el = e.target as HTMLInputElement;
    const v = this.soloDigitos(el.value).slice(0, 15);
    el.value = v;
    this.national = v;
    this.emit();
  }

  /** Al enfocar un segmento se selecciona su contenido para poder sobrescribir
      de un tiro (facilita la edición de un segmento ya lleno). */
  selectAll(e: FocusEvent): void {
    const el = e.target as HTMLInputElement;
    setTimeout(() => el.select());
  }

  onFocusIn(): void {
    if (!this.focused) { this.focused = true; this.stateChanges.next(); }
  }
  onFocusOut(e: FocusEvent): void {
    if (!this.elRef.nativeElement.contains(e.relatedTarget as Node)) {
      this.focused = false; this.touched = true; this.onTouched(); this.stateChanges.next();
    }
  }

  setDescribedByIds(ids: string[]): void {
    this.elRef.nativeElement.setAttribute('aria-describedby', ids.join(' '));
  }
  onContainerClick(): void {
    const inputs = Array.from(this.elRef.nativeElement.querySelectorAll('input')) as HTMLInputElement[];
    if (!inputs.length) return;
    // Enfoca el primer segmento vacío; si están todos llenos, el último.
    const target = inputs.find(i => !i.value) ?? inputs[inputs.length - 1];
    target.focus();
  }

  writeValue(v: string | null): void {
    this.parseValue(v);
    this.stateChanges.next();
  }
  registerOnChange(fn: (v: string) => void): void { this.onChange = fn; }
  registerOnTouched(fn: () => void): void { this.onTouched = fn; }
  setDisabledState(d: boolean): void { this._disabled = d; this.stateChanges.next(); }

  private emit(): void { this.onChange(this.composeValue()); this.stateChanges.next(); }
  private soloDigitos(v: string): string { return (v || '').replace(/\D/g, ''); }

  /** Valor expuesto al backend: código de país + número nacional. Vacío si no
      hay número, para que el control siga considerándose vacío. */
  private composeValue(): string {
    return this.national ? this.country.code + this.national : '';
  }

  /**
   * Separa un valor guardado en (país, número nacional) para poblar la bandera
   * y el campo. La data histórica son 8 dígitos bolivianos SIN código (el
   * componente anterior sólo admitía 8), así que:
   *  - ≤ 8 dígitos  → histórico boliviano, se muestra tal cual (bandera actual).
   *  - > 8 dígitos  → trae código; se busca el prefijo de país más largo que
   *                   calce, se fija su bandera y se muestra el número nacional.
   */
  private parseValue(v: string | null): void {
    const d = this.soloDigitos(v ?? '');
    if (!d) { this.national = ''; return; }
    if (d.length <= 8) { this.national = d; return; }
    const match = this.matchCountryCode(d);
    if (match) { this.country = match.country; this.national = match.national; }
    else { this.national = d; }
  }

  /** Busca el código de país (prefijo) más largo que calce con los dígitos,
      dejando al menos un dígito de número nacional. Para códigos compartidos
      (p. ej. +1) elige el primer país con ese código: acierta el código aunque
      la bandera específica sea aproximada (mejor esfuerzo). */
  private matchCountryCode(d: string): { country: Country; national: string } | null {
    const byLen = [...this.countries].sort((a, b) => b.code.length - a.code.length);
    for (const c of byLen) {
      if (d.length > c.code.length && d.startsWith(c.code)) {
        return { country: c, national: d.slice(c.code.length) };
      }
    }
    return null;
  }
  private countryName(iso: string): string {
    try { return new Intl.DisplayNames(['es'], { type: 'region' }).of(iso.toUpperCase()) || iso.toUpperCase(); }
    catch { return iso.toUpperCase(); }
  }

  // ISO alpha-2 y prefijos E.164. Incluye países y territorios que comparten
  // prefijo (por ejemplo, los distintos destinos bajo +1).
  private static get countryData(): string { return 'af,93|al,355|dz,213|as,1684|ad,376|ao,244|ai,1264|aq,672|ag,1268|ar,54|am,374|aw,297|au,61|at,43|az,994|bs,1242|bh,973|bd,880|bb,1246|by,375|be,32|bz,501|bj,229|bm,1441|bt,975|bo,591|bq,599|ba,387|bw,267|br,55|io,246|bn,673|bg,359|bf,226|bi,257|cv,238|kh,855|cm,237|ca,1|ky,1345|cf,236|td,235|cl,56|cn,86|cx,61|cc,61|co,57|km,269|cg,242|cd,243|ck,682|cr,506|ci,225|hr,385|cu,53|cw,599|cy,357|cz,420|dk,45|dj,253|dm,1767|do,1809|ec,593|eg,20|sv,503|gq,240|er,291|ee,372|sz,268|et,251|fk,500|fo,298|fj,679|fi,358|fr,33|gf,594|pf,689|ga,241|gm,220|ge,995|de,49|gh,233|gi,350|gr,30|gl,299|gd,1473|gp,590|gu,1671|gt,502|gg,44|gn,224|gw,245|gy,592|ht,509|hn,504|hk,852|hu,36|is,354|in,91|id,62|ir,98|iq,964|ie,353|im,44|il,972|it,39|jm,1876|jp,81|je,44|jo,962|kz,7|ke,254|ki,686|xk,383|kw,965|kg,996|la,856|lv,371|lb,961|ls,266|lr,231|ly,218|li,423|lt,370|lu,352|mo,853|mg,261|mw,265|my,60|mv,960|ml,223|mt,356|mh,692|mq,596|mr,222|mu,230|yt,262|mx,52|fm,691|md,373|mc,377|mn,976|me,382|ms,1664|ma,212|mz,258|mm,95|na,264|nr,674|np,977|nl,31|nc,687|nz,64|ni,505|ne,227|ng,234|nu,683|nf,672|kp,850|mk,389|mp,1670|no,47|om,968|pk,92|pw,680|ps,970|pa,507|pg,675|py,595|pe,51|ph,63|pn,64|pl,48|pt,351|pr,1787|qa,974|re,262|ro,40|ru,7|rw,250|bl,590|sh,290|kn,1869|lc,1758|mf,590|pm,508|vc,1784|ws,685|sm,378|st,239|sa,966|sn,221|rs,381|sc,248|sl,232|sg,65|sx,1721|sk,421|si,386|sb,677|so,252|za,27|kr,82|ss,211|es,34|lk,94|sd,249|sr,597|sj,47|se,46|ch,41|sy,963|tw,886|tj,992|tz,255|th,66|tl,670|tg,228|tk,690|to,676|tt,1868|tn,216|tr,90|tm,993|tc,1649|tv,688|ug,256|ua,380|ae,971|gb,44|us,1|uy,598|uz,998|vu,678|va,379|ve,58|vn,84|vg,1284|vi,1340|wf,681|eh,212|ye,967|zm,260|zw,263'; }

  ngOnDestroy(): void { this.stateChanges.complete(); }
}

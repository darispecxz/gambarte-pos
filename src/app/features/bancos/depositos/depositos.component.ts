import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import Swal from 'sweetalert2';
import { SnackSwal } from '../shared/notify';
import { BankingService, CuentaBanco, DepositoBanco, DepositoCuentaTransito, AgenciaOpcion } from '../../../core/banking.service';
import { CajaInfo } from '../../../core/models';
import { BancosStore } from '../bancos.store';

/** Depósito (caja → banco) o retiro (banco → caja): mueve efectivo y saldo a la vez. */
@Component({
  selector: 'app-bancos-depositos',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, MatIconModule, MatSidenavModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  styleUrls: ['../bancos-ui.scss', './depositos.component.scss'],
  templateUrl: './depositos.component.html',
})
export class DepositosComponent implements OnInit, OnDestroy {
  store = inject(BancosStore);
  private banking = inject(BankingService);
  private snack = inject(SnackSwal);

  guardando = false;
  subiendo = 0;
  errorDeposito = '';
  depositos: DepositoBanco[] = [];
  filtroTexto = '';
  filtroTipo: 'T' | 'D' | 'R' = 'T';
  filtroDesde = '';
  filtroHasta = '';
  ultimo: DepositoBanco | null = null;
  depositoSeleccionado: DepositoBanco | null = null;
  drawerMode: 'new' | 'detail' | null = null;

  /** Comprobante elegido en el formulario; se adjunta al registrar. */
  comprobante: File | null = null;
  /** Cuenta elegida en el buscador (id numérico estable). */
  cuentaSelId = 0;
  private cuentaIds = new Map<string, number>();

  /** Agencia destino del depósito (por defecto la propia; permite depositar a otra agencia). */
  agenciaDestinoId = 0;
  /** Cuentas de TODAS las agencias (para elegir la cuenta destino de otra agencia). */
  todasCuentas: CuentaBanco[] = [];
  /** Depósitos a cuentas Gambarte en tránsito. */
  transitoEnviados: DepositoCuentaTransito[] = [];
  transitoPorRecibir: DepositoCuentaTransito[] = [];
  procesandoTransito: string | null = null;

  deposito = { tipo: 'D' as 'D' | 'R', idCaja: 0, monto: 0, referencia: '', glosa: '' };

  ngOnInit(): void {
    this.inicializarRangoMes();
    this.store.cargarCatalogos();
    this.store.refrescarCuentas();
    this.cargarTodasCuentas();
    this.loadDepositos();
    this.loadTransito();
  }

  get agencias(): AgenciaOpcion[] { return this.store.agencias(); }
  get miAgencia(): number { return this.store.miAgencia(); }

  private cargarTodasCuentas(): void {
    this.banking.cuentas(true).subscribe({ next: r => this.todasCuentas = r.cuentas, error: () => { /* catálogo opcional */ } });
  }

  loadTransito(): void {
    this.banking.depositosCuentaTransito().subscribe({
      next: r => { this.transitoEnviados = r.enviados; this.transitoPorRecibir = r.por_recibir; },
      error: () => { /* el usuario puede no tener depósitos en tránsito */ },
    });
  }

  private inicializarRangoMes(): void {
    const hoy = new Date();
    const iso = (fecha: Date) => `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`;
    this.filtroDesde = iso(new Date(hoy.getFullYear(), hoy.getMonth(), 1));
    this.filtroHasta = iso(hoy);
  }

  ngOnDestroy(): void { document.body.classList.remove('bank-drawer-open'); }
  onDrawerOpenedChange(opened: boolean): void { document.body.classList.toggle('bank-drawer-open', opened); }

  key(c: CuentaBanco): string { return BancosStore.keyCuenta(c); }

  /** Id numérico estable por cuenta, para el buscador (que compara por número). */
  private cuentaId(c: CuentaBanco): number {
    const k = this.key(c);
    if (!this.cuentaIds.has(k)) this.cuentaIds.set(k, this.cuentaIds.size + 1);
    return this.cuentaIds.get(k)!;
  }

  get cajaSeleccionada(): CajaInfo | undefined { return this.store.cajasAbiertas().find(c => c.id_caja === this.deposito.idCaja); }

  /** Agencia destino efectiva: en retiro siempre la propia; en depósito la seleccionada. */
  get agenciaDestinoEfectiva(): number {
    const caja = this.cajaSeleccionada;
    if (this.deposito.tipo === 'R') return caja?.id_agencia ?? 0;
    return this.agenciaDestinoId || (caja?.id_agencia ?? 0);
  }

  /** ¿Es un depósito a la cuenta de OTRA agencia? (flujo en tránsito). */
  get esDepositoOtraAgencia(): boolean {
    const caja = this.cajaSeleccionada;
    return this.deposito.tipo === 'D' && !!caja && this.agenciaDestinoEfectiva !== caja.id_agencia;
  }

  get cuentasDeposito(): CuentaBanco[] {
    const caja = this.cajaSeleccionada;
    if (!caja) return [];
    const ag = this.agenciaDestinoEfectiva;
    return this.todasCuentas.filter(c => c.id_agencia === ag && c.id_moneda === caja.id_moneda);
  }

  // Las opciones se memoizan: el buscador hace `ngOnChanges` cuando cambia la
  // referencia del array, y si devolviéramos uno nuevo en cada ciclo sobre-
  // escribiría el texto que el cajero está escribiendo.
  private _monOpc: { id: number; label: string }[] = [];
  private _monSig = '';
  private _ctaOpc: { id: number; label: string }[] = [];
  private _ctaSig = '';

  /** Opciones del buscador de moneda (una por caja-moneda abierta). */
  get monedaOpciones(): { id: number; label: string }[] {
    const cajas = this.store.cajasAbiertas();
    const sig = cajas.map(c => `${c.id_caja}:${c.saldo_actual}`).join('|');
    if (sig !== this._monSig) {
      this._monSig = sig;
      this._monOpc = cajas.map(c => ({
        id: c.id_caja,
        label: `${c.moneda} · Caja ${c.num_caja} (${c.saldo_actual.toFixed(2)})`,
      }));
    }
    return this._monOpc;
  }

  /** Opciones del buscador de cuenta bancaria (según la moneda elegida). */
  get cuentaOpciones(): { id: number; label: string }[] {
    const cuentas = this.cuentasDeposito;
    const sig = cuentas.map(c => this.key(c)).join('|');
    if (sig !== this._ctaSig) {
      this._ctaSig = sig;
      this._ctaOpc = cuentas.map(c => ({
        id: this.cuentaId(c),
        label: `${c.entidad} · ${c.num_cuenta} · ${c.moneda} (${c.saldo.toFixed(2)})`,
      }));
    }
    return this._ctaOpc;
  }

  get cuentaDeposito(): CuentaBanco | undefined { return this.cuentasDeposito.find(c => this.cuentaId(c) === this.cuentaSelId); }
  get depositosFiltrados(): DepositoBanco[] {
    const query = this.filtroTexto.trim().toLocaleLowerCase();
    return this.depositos.filter(d => {
      const fecha = d.created_at?.slice(0, 10) || '';
      return (this.filtroTipo === 'T' || d.tipo === this.filtroTipo)
        && (!query || [d.entidad, d.num_cuenta, d.num_caja, d.referencia, d.glosa, d.usuario, d.moneda, d.tipo === 'D' ? 'deposito' : 'retiro']
          .some(value => String(value ?? '').toLocaleLowerCase().includes(query)))
        && (!this.filtroDesde || fecha >= this.filtroDesde)
        && (!this.filtroHasta || fecha <= this.filtroHasta);
    });
  }
  get puedeRegistrar(): boolean { return !!this.cajaSeleccionada && !!this.cuentaDeposito && this.deposito.monto > 0; }

  abrirNuevo(): void {
    this.errorDeposito = '';
    this.comprobante = null;
    if (!this.deposito.idCaja && this.store.cajasAbiertas().length === 1) this.deposito.idCaja = this.store.cajasAbiertas()[0].id_caja;
    // Por defecto, la agencia destino es la propia del cajero (o la de la caja elegida).
    this.agenciaDestinoId = this.miAgencia || (this.cajaSeleccionada?.id_agencia ?? 0);
    this.onMonedaChange();
    this.depositoSeleccionado = null;
    this.drawerMode = 'new';
  }
  verDetalle(d: DepositoBanco): void { this.depositoSeleccionado = d; this.drawerMode = 'detail'; }
  cerrarDrawer(): void { this.drawerMode = null; this.depositoSeleccionado = null; this.errorDeposito = ''; }

  onTipoChange(): void {
    this.cuentaSelId = 0;
    this.errorDeposito = '';
    // El retiro siempre es contra la propia agencia.
    if (this.deposito.tipo === 'R') this.agenciaDestinoId = this.cajaSeleccionada?.id_agencia ?? this.miAgencia;
  }
  onMonedaChange(): void { this.cuentaSelId = 0; this.errorDeposito = ''; }
  onAgenciaDestinoChange(): void { this.cuentaSelId = 0; this.errorDeposito = ''; }
  onComprobante(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    this.comprobante = input.files && input.files[0] ? input.files[0] : null;
  }
  urlComprobante(path: string): string { return this.banking.urlComprobante(path); }

  loadDepositos(): void {
    this.banking.depositos().subscribe({
      next: r => {
        this.depositos = r.depositos;
        if (this.drawerMode === 'detail' && this.depositoSeleccionado) {
          this.depositoSeleccionado = this.depositos.find(d => d.id === this.depositoSeleccionado!.id) || this.depositoSeleccionado;
        }
      },
      error: e => this.snack.open(e.message || 'Error al cargar movimientos', 'OK', { duration: 5000 }),
    });
  }

  registrar(): void {
    const caja = this.cajaSeleccionada, cuenta = this.cuentaDeposito;
    if (!caja || !cuenta) return;
    this.errorDeposito = '';
    this.guardando = true;

    // Depósito a la cuenta de OTRA agencia → flujo en tránsito (el destino confirma).
    if (this.esDepositoOtraAgencia) {
      this.banking.enviarDepositoCuenta({
        uuid: BankingService.uuid(), id_caja: caja.id_caja, id_agencia_destino: this.agenciaDestinoEfectiva,
        id_entidad: cuenta.id_entidad, num_cuenta: cuenta.num_cuenta, monto: this.deposito.monto,
        referencia: this.deposito.referencia.trim() || undefined, glosa: this.deposito.glosa.trim() || undefined,
      }).subscribe({
        next: r => {
          this.guardando = false;
          this.snack.open(r?.message || 'Depósito enviado a la agencia destino (en tránsito).', 'OK', { duration: 6000 });
          this.comprobante = null; this.cuentaSelId = 0;
          this.deposito.monto = 0; this.deposito.referencia = ''; this.deposito.glosa = '';
          this.drawerMode = null;
          this.loadTransito();
          this.store.refrescarCajas();
          this.store.refrescarCuentas();
        },
        error: e => { this.guardando = false; this.errorDeposito = e.message || 'No se pudo enviar el depósito'; },
      });
      return;
    }

    this.banking.registrarDeposito({
      uuid: BankingService.uuid(), tipo: this.deposito.tipo, id_caja: caja.id_caja, monto: this.deposito.monto,
      id_entidad: cuenta.id_entidad, id_tipo_cuenta: cuenta.id_tipo_cuenta, num_cuenta: cuenta.num_cuenta, id_moneda: cuenta.id_moneda,
      referencia: this.deposito.referencia.trim() || undefined, glosa: this.deposito.glosa.trim() || undefined,
    }).subscribe({
      next: r => {
        this.guardando = false;
        this.snack.open(r?.message || 'Operación registrada', 'OK', { duration: 5000 });
        if (r?.id) {
          this.ultimo = {
            id: r.id, uuid: r.uuid, tipo: this.deposito.tipo, id_agencia: 0, id_caja: caja.id_caja,
            id_entidad: cuenta.id_entidad, id_tipo_cuenta: cuenta.id_tipo_cuenta, num_cuenta: cuenta.num_cuenta,
            id_moneda: cuenta.id_moneda, monto: this.deposito.monto, monto_bob: r.monto_bob ?? null, tipo_cambio: r.tipo_cambio ?? null,
            referencia: this.deposito.referencia || null, glosa: this.deposito.glosa || null, estado: 'A',
            created_at: new Date().toISOString(), moneda: cuenta.moneda, entidad: cuenta.entidad, num_caja: caja.num_caja,
          } as DepositoBanco;

          // Si se adjuntó comprobante en el formulario, se sube al movimiento recién creado.
          if (this.comprobante) {
            this.banking.subirComprobante('depositos', Number(r.id), this.comprobante).subscribe({
              next: () => this.snack.open('Comprobante adjuntado', 'OK', { duration: 4000 }),
              error: e => this.snack.open('La operación se registró, pero el comprobante no: ' + (e.message || ''), 'OK', { duration: 7000 }),
            });
          }
        }
        this.comprobante = null;
        this.cuentaSelId = 0;
        this.deposito.monto = 0; this.deposito.referencia = ''; this.deposito.glosa = '';
        this.depositoSeleccionado = this.ultimo;
        this.drawerMode = this.ultimo ? 'detail' : null;
        this.loadDepositos();
        this.store.refrescarCuentas();
        this.store.refrescarCajas();
      },
      error: e => { this.guardando = false; this.errorDeposito = e.message || 'No se pudo registrar la operación'; },
    });
  }

  subirComprobante(d: DepositoBanco, ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files && input.files[0];
    if (!file) return;
    this.subiendo = d.id;
    this.banking.subirComprobante('depositos', d.id, file).subscribe({
      next: () => { this.subiendo = 0; this.snack.open('Comprobante adjuntado', 'OK', { duration: 4000 }); this.loadDepositos(); },
      error: e => { this.subiendo = 0; this.snack.open(e.message || 'No se pudo adjuntar', 'OK', { duration: 5000 }); },
    });
    input.value = '';
  }

  // ── Depósitos a cuentas Gambarte en tránsito ──────────────────────────
  /** Clave compuesta de una fila en tránsito (la tabla legacy no tiene id propio). */
  transitoKey(d: DepositoCuentaTransito): string {
    return `${d.id_caja}|${d.id_agencia_destino}|${d.id_entidad_financiera}|${d.num_cuenta_bancaria}|${d.fec_crea_deposito_cuenta_caja}`;
  }

  /** La agencia destino confirma la recepción: acredita su cuenta bancaria y asienta en contabilidad. */
  async confirmarTransito(d: DepositoCuentaTransito): Promise<void> {
    const { value, isConfirmed } = await Swal.fire({
      icon: 'question',
      title: 'Confirmar recepción del depósito',
      html: `<div style="text-align:left;font-size:13px">Agencia origen: <strong>${d.agencia_origen || '—'}</strong><br>`
        + `Cuenta: <strong>${d.entidad || ''} ${d.num_cuenta_bancaria}</strong><br>`
        + `Monto: <strong>${this.formatoImporte(d.monto)} ${d.moneda || ''}</strong></div>`,
      input: 'text',
      inputLabel: 'N° de comprobante / boleta (opcional)',
      inputPlaceholder: 'Ej. 123456',
      showCancelButton: true,
      confirmButtonText: 'Confirmar y acreditar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#168A83',
    });
    if (!isConfirmed) return;

    this.procesandoTransito = this.transitoKey(d);
    this.banking.confirmarDepositoCuenta({
      id_caja: d.id_caja, id_agencia_destino: d.id_agencia_destino, id_entidad: d.id_entidad_financiera,
      num_cuenta: d.num_cuenta_bancaria, fec_crea: d.fec_crea_deposito_cuenta_caja,
      comprobante: (value as string)?.trim() || undefined,
    }).subscribe({
      next: r => {
        this.procesandoTransito = null;
        this.snack.open(r?.message || 'Depósito recibido y acreditado.', 'OK', { duration: 5000 });
        this.loadTransito(); this.loadDepositos(); this.store.refrescarCuentas();
      },
      error: e => { this.procesandoTransito = null; this.snack.open(e.message || 'No se pudo confirmar el depósito', 'OK', { duration: 6000 }); },
    });
  }

  /** El origen revierte un depósito en tránsito: el efectivo vuelve a la caja. */
  async revertirTransito(d: DepositoCuentaTransito): Promise<void> {
    const { isConfirmed } = await Swal.fire({
      icon: 'warning',
      title: '¿Revertir el depósito?',
      html: `<div style="text-align:left;font-size:13px">El efectivo (<strong>${this.formatoImporte(d.monto)} ${d.moneda || ''}</strong>) `
        + `volverá a la caja ${d.num_caja ? 'N° ' + d.num_caja : ''}.</div>`,
      showCancelButton: true,
      confirmButtonText: 'Sí, revertir',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#D97732',
    });
    if (!isConfirmed) return;

    this.procesandoTransito = this.transitoKey(d);
    this.banking.revertirDepositoCuenta({
      id_caja: d.id_caja, id_agencia_destino: d.id_agencia_destino, id_entidad: d.id_entidad_financiera,
      num_cuenta: d.num_cuenta_bancaria, fec_crea: d.fec_crea_deposito_cuenta_caja,
    }).subscribe({
      next: r => {
        this.procesandoTransito = null;
        this.snack.open(r?.message || 'Depósito revertido.', 'OK', { duration: 5000 });
        this.loadTransito(); this.store.refrescarCajas();
      },
      error: e => { this.procesandoTransito = null; this.snack.open(e.message || 'No se pudo revertir el depósito', 'OK', { duration: 6000 }); },
    });
  }

  private formatoImporte(value: number): string {
    return new Intl.NumberFormat('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value) || 0);
  }
}

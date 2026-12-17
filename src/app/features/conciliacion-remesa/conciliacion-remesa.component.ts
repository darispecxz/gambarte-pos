import { Component, ElementRef, inject, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { RemesaService, ConciliacionRemesaRecord, ConciliacionRemesaResult } from '../../core/remesa.service';

@Component({
  selector: 'app-conciliacion-remesa',
  standalone: true,
  imports: [CommonModule, FormsModule, MatSnackBarModule, MatFormFieldModule, MatInputModule, MatIconModule, MatButtonModule],
  template: `
    <div class="page">
      <input #boletaInput type="file" accept=".pdf,.jpg,.jpeg,application/pdf,image/jpeg" hidden (change)="onBoletaSelected($event)">

      <header class="report-heading">
        <span class="report-heading-icon"><mat-icon>fact_check</mat-icon></span>
        <div><h1>Conciliación de Remesas al Exterior</h1><p>Remesas pagadas por fecha de pago, comisión a cobrar al corresponsal y estado del comprobante.</p></div>
      </header>

      <div class="filter-bar">
        <div class="filter-left">
          <mat-form-field appearance="outline" class="report-filter date-filter">
            <mat-label>Desde</mat-label>
            <input matInput type="date" [(ngModel)]="desde" required>
          </mat-form-field>
          <mat-form-field appearance="outline" class="report-filter date-filter">
            <mat-label>Hasta</mat-label>
            <input matInput type="date" [(ngModel)]="hasta">
            @if (rangoInvalido) { <mat-error>Debe ser igual o posterior a Desde.</mat-error> }
          </mat-form-field>
          <button mat-flat-button color="primary" class="btn-search" (click)="buscar()" [disabled]="loading || rangoInvalido || !desde">
            <mat-icon>search</mat-icon> Buscar
          </button>
          @if (result && result.rows.length > 0) {
            <button mat-stroked-button class="btn-export" (click)="exportarCsv()">
              <mat-icon>download</mat-icon> CSV
            </button>
            <button mat-stroked-button class="btn-export" (click)="imprimir()">
              <mat-icon>print</mat-icon> Imprimir
            </button>
          }
        </div>
      </div>

      @if (result) {
        <div class="totals-bar">
          <div class="total-chip"><span class="t-label">Registros</span><span class="t-value">{{ result.totales.registros }}</span></div>
          <div class="total-chip ok"><span class="t-label">Con boleta</span><span class="t-value">{{ result.totales.conBoleta }}</span></div>
          <div class="total-chip warn"><span class="t-label">Sin boleta</span><span class="t-value">{{ result.totales.sinBoleta }}</span></div>
          <div class="total-chip"><span class="t-label">Monto BOB</span><span class="t-value">{{ result.totales.montoBob | number:'1.2-2' }}</span></div>
          <div class="total-chip"><span class="t-label">Monto USD</span><span class="t-value">{{ result.totales.montoUsd | number:'1.2-2' }}</span></div>
          <div class="total-chip money"><span class="t-label">Comisión a cobrar</span><span class="t-value">{{ result.totales.comisionCobrar | number:'1.2-2' }}</span></div>
        </div>
      }

      @if (loading) {
        <div class="loading-box"><div class="spinner"></div><span>Cargando conciliación...</span></div>
      }

      @if (!loading && result && result.rows.length > 0) {
        <div class="table-wrapper">
          <div class="table-search">
            <mat-form-field appearance="outline" class="table-search-field">
              <mat-label>Buscar en resultados</mat-label>
              <mat-icon matPrefix>search</mat-icon>
              <input matInput type="text" [(ngModel)]="searchTerm" placeholder="Nombre, código o documento">
            </mat-form-field>
          </div>
          <table class="data-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>AI País</th>
                <th>Fecha Envío</th>
                <th>Origen</th>
                <th>Destino</th>
                <th>Fecha Pago</th>
                <th>Forma</th>
                <th>Operador</th>
                <th>Mon.</th>
                <th class="th-num">Monto</th>
                <th class="th-num">Comisión</th>
                <th class="th-num">% Com</th>
                <th class="th-num">A Cobrar</th>
                <th>Remitente</th>
                <th>Destinatario</th>
                <th class="th-center">Boleta</th>
              </tr>
            </thead>
            <tbody>
              @for (r of filtered; track r.codigo) {
                <tr>
                  <td class="td-code">{{ r.codigo }}</td>
                  <td>{{ r.correlativoPais }}</td>
                  <td class="td-fecha">{{ formatFecha(r.fechaEnvio) }}</td>
                  <td>{{ r.origen }}</td>
                  <td>{{ r.destino }}</td>
                  <td class="td-fecha">{{ formatFecha(r.fechaPago) }}</td>
                  <td><span class="pago-badge" [class.deposito]="r.formaPago === 2" [class.efectivo]="r.formaPago !== 2">{{ r.formaPagoDesc }}</span></td>
                  <td>{{ r.operador }}</td>
                  <td><span class="mon-badge">{{ r.moneda }}</span></td>
                  <td class="td-num">{{ r.montoEnviado | number:'1.2-2' }}</td>
                  <td class="td-num">{{ r.comision | number:'1.2-2' }}</td>
                  <td class="td-num">{{ r.comPagPorc | number:'1.0-2' }}%</td>
                  <td class="td-num td-total">{{ r.comisionCobrar | number:'1.2-2' }}</td>
                  <td class="td-cliente">{{ r.remitente }}</td>
                  <td class="td-cliente">{{ r.destinatario }}</td>
                  <td class="th-center">
                    @if (r.tieneBoleta) {
                      <button class="btn-boleta ok" (click)="verBoleta(r)" title="Ver comprobante adjunto" [disabled]="boletaAccionCodigo === r.codigo">
                        @if (boletaAccionCodigo === r.codigo) {
                          <span class="btn-spinner"></span>
                        } @else {
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                        }
                      </button>
                    } @else {
                      <button class="btn-boleta" (click)="pedirBoleta(r)" title="Adjuntar comprobante" [disabled]="subiendoBoleta || boletaAccionCodigo === r.codigo">
                        @if (boletaAccionCodigo === r.codigo) {
                          <span class="btn-spinner"></span>
                        } @else {
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
                        }
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      @if (!loading && result && result.rows.length === 0) {
        <div class="empty-state">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="1.5"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          <p>No hay remesas pagadas en el rango seleccionado.</p>
        </div>
      }

      <!-- ===== BOLETA POPUP ===== -->
      @if (showBoletaPopup) {
        <div class="pdf-overlay" (click)="cerrarBoletaPopup()">
          <div class="pdf-modal" (click)="$event.stopPropagation()">
            <div class="pdf-modal-header">
              <h3>Comprobante de la remesa {{ boletaCodigo }}</h3>
              <div class="pdf-modal-actions">
                @if (boletaRawUrl) {
                  <button class="btn-secondary btn-sm" (click)="abrirBoletaEnPestana()" title="Abrir en una pestaña nueva">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                    Abrir
                  </button>
                }
                <button class="btn-icon-close" (click)="cerrarBoletaPopup()">&#x2715;</button>
              </div>
            </div>
            <div class="pdf-body">
              @if (boletaEsPdf && boletaSafeUrl) {
                <iframe [src]="boletaSafeUrl" class="pdf-iframe"></iframe>
              } @else if (!boletaEsPdf && boletaRawUrl) {
                <img [src]="boletaRawUrl" class="boleta-img" alt="Comprobante de la remesa {{ boletaCodigo }}">
              }
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .page { margin: 0; }
    .report-heading { display: flex; align-items: center; gap: 12px; margin: 0 0 16px; }
    .report-heading-icon { width: 44px; height: 44px; display: grid; place-items: center; border-radius: 12px; color: #b45309; background: #fff1e6; }
    .report-heading h1 { margin: 0; color: var(--text-primary, #14213d); font-size: 20px; font-weight: 700; }
    .report-heading p { margin: 4px 0 0; color: var(--text-muted, #8292aa); font-size: 13px; }

    .filter-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; background: var(--card-bg, #fff); border: 1px solid var(--border, #e5e7eb); border-radius: 12px; padding: 16px; margin-bottom: 16px; flex-wrap: wrap; }
    .filter-left { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; flex: 1; }
    .report-filter { width: 170px; margin-bottom: -1.25em; }
    .report-filter.date-filter { width: 165px; }
    .btn-search { display: inline-flex; align-items: center; gap: 6px; min-height: 48px; padding: 0 20px; background: #f58634 !important; color: #fff !important; border: none; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; }
    .btn-search:hover:not(:disabled) { background: #df7020 !important; }
    .btn-search:disabled { opacity: .5; cursor: not-allowed; }
    .btn-export { min-height: 44px; }

    .totals-bar { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 16px; }
    .total-chip { display: flex; flex-direction: column; gap: 2px; padding: 10px 16px; border-radius: 10px; background: var(--card-bg, #fff); border: 1px solid var(--border, #e5e7eb); min-width: 110px; }
    .total-chip .t-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--text-muted, #94a3b8); }
    .total-chip .t-value { font-size: 18px; font-weight: 800; color: var(--text-primary, #14213d); font-variant-numeric: tabular-nums; }
    .total-chip.ok { border-color: #bbf7d0; background: #f0fdf4; }
    .total-chip.ok .t-value { color: #15803d; }
    .total-chip.warn { border-color: #fed7aa; background: #fff7ed; }
    .total-chip.warn .t-value { color: #c2410c; }
    .total-chip.money { border-color: #fdba74; background: #fff8f1; }
    .total-chip.money .t-value { color: #c75d0b; }

    .loading-box { display: flex; align-items: center; justify-content: center; gap: 12px; padding: 60px 0; color: var(--text-secondary, #64748b); font-size: 14px; }
    .spinner { width: 28px; height: 28px; border: 3px solid var(--border, #e5e7eb); border-top-color: #F58634; border-radius: 50%; animation: spin .7s linear infinite; }
    .btn-spinner { display: inline-block; width: 15px; height: 15px; border: 2px solid rgba(0,0,0,.18); border-top-color: currentColor; border-radius: 50%; animation: spin .7s linear infinite; vertical-align: middle; }
    @keyframes spin { to { transform: rotate(360deg); } }

    .table-wrapper { background: var(--card-bg, #fff); border: 1px solid var(--border, #e5e7eb); border-radius: 12px; overflow: auto; }
    .table-search { display: flex; align-items: center; gap: 8px; padding: 8px 16px 0; border-bottom: 1px solid var(--border-light, #f1f5f9); }
    .table-search-field { width: 100%; margin-bottom: -1.25em; }
    .data-table { width: 100%; border-collapse: collapse; font-size: 13px; white-space: nowrap; }
    .data-table thead { background: var(--hover-bg, #f8fafc); }
    .data-table th { padding: 10px 12px; text-align: left; font-size: 11px; font-weight: 700; color: var(--text-secondary, #64748b); text-transform: uppercase; letter-spacing: .04em; border-bottom: 1px solid var(--border, #e5e7eb); }
    .data-table td { padding: 10px 12px; border-bottom: 1px solid var(--border-light, #f1f5f9); color: var(--text-primary, #334155); }
    .data-table tbody tr:hover { background: var(--hover-bg, #f8fafc); }
    .th-num, .td-num { text-align: right; font-variant-numeric: tabular-nums; }
    .th-center { text-align: center; }
    .td-code { font-weight: 700; color: #F58634; }
    .td-total { font-weight: 700; color: #c75d0b; }
    .td-fecha { font-size: 12px; color: var(--text-secondary, #64748b); }
    .td-cliente { max-width: 160px; overflow: hidden; text-overflow: ellipsis; }
    .mon-badge { display: inline-block; padding: 2px 7px; border-radius: 4px; background: var(--info-bg, #e0f2fe); color: var(--info-text, #0369a1); font-size: 11px; font-weight: 700; }
    .pago-badge { display: inline-block; padding: 3px 8px; border-radius: 5px; font-size: 10px; font-weight: 800; }
    .pago-badge.efectivo { background: var(--success-bg, #dcfce7); color: var(--success-text, #15803d); }
    .pago-badge.deposito { background: var(--info-bg, #e0f2fe); color: var(--info-text, #0369a1); }

    .btn-boleta { width: 30px; height: 30px; border: 1px solid var(--border, #e5e7eb); border-radius: 7px; background: var(--card-bg, #fff); color: #b45309; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
    .btn-boleta:hover:not(:disabled) { background: #fff7ed; border-color: #f58634; color: #c2410c; }
    .btn-boleta:disabled { opacity: .5; cursor: not-allowed; }
    .btn-boleta.ok { color: #15803d; }
    .btn-boleta.ok:hover { background: #dcfce7; border-color: #15803d; }

    .empty-state { text-align: center; padding: 60px 20px; color: var(--text-muted, #94a3b8); }
    .empty-state p { margin-top: 12px; font-size: 14px; }

    /* ===== BOLETA POPUP ===== */
    .pdf-overlay { position: fixed; inset: 0; background: rgba(0,0,0,.45); z-index: 200; display: flex; align-items: center; justify-content: center; }
    .pdf-modal { background: var(--card-bg, #fff); border-radius: 14px; width: 560px; max-width: 95vw; height: 85vh; display: flex; flex-direction: column; box-shadow: 0 20px 60px rgba(0,0,0,.25); overflow: hidden; }
    .pdf-modal-header { display: flex; align-items: center; justify-content: space-between; padding: 14px 18px; border-bottom: 1px solid var(--border, #e5e7eb); flex-shrink: 0; }
    .pdf-modal-header h3 { margin: 0; font-size: 15px; font-weight: 700; color: var(--text-primary, #14213d); }
    .pdf-modal-actions { display: flex; align-items: center; gap: 8px; }
    .btn-secondary { padding: 9px 18px; border: 1px solid var(--border, #d1d5db); border-radius: 8px; background: var(--card-bg, #fff); color: var(--text-primary, #334155); font-size: 13px; font-weight: 600; cursor: pointer; font-family: inherit; display: inline-flex; align-items: center; gap: 4px; }
    .btn-secondary:hover { background: var(--hover-bg, #f8fafc); border-color: var(--text-muted, #94a3b8); }
    .btn-icon-close { width: 32px; height: 32px; border-radius: 8px; border: 1px solid var(--border, #d1d5db); background: var(--card-bg, #fff); cursor: pointer; font-size: 16px; color: var(--text-secondary, #64748b); display: flex; align-items: center; justify-content: center; }
    .btn-icon-close:hover { background: #fee2e2; color: #dc2626; border-color: #fca5a5; }
    .pdf-body { flex: 1; overflow: auto; display: flex; align-items: center; justify-content: center; background: #f1f5f9; }
    .pdf-iframe { flex: 1; border: none; width: 100%; height: 100%; }
    .boleta-img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }

    @media (max-width: 700px) {
      .filter-left { flex-direction: column; align-items: stretch; }
      .report-filter, .report-filter.date-filter { width: 100%; }
    }
  `],
})
export class ConciliacionRemesaComponent implements OnInit {
  private remesaSvc = inject(RemesaService);
  private snack = inject(MatSnackBar);
  private sanitizer = inject(DomSanitizer);

  loading = false;
  desde = '';
  hasta = '';
  searchTerm = '';
  result: ConciliacionRemesaResult | null = null;

  @ViewChild('boletaInput') boletaInput!: ElementRef<HTMLInputElement>;
  subiendoBoleta = false;
  // Código de la remesa cuya boleta se está viendo o subiendo (para el spinner por fila).
  boletaAccionCodigo: number | null = null;
  private boletaTarget: ConciliacionRemesaRecord | null = null;

  showBoletaPopup = false;
  boletaEsPdf = false;
  boletaRawUrl: string | null = null;
  boletaSafeUrl: SafeResourceUrl | null = null;
  boletaCodigo: number | null = null;
  cargandoBoleta = false;
  private boletaObjUrl: string | null = null;

  get rangoInvalido(): boolean {
    return !!this.desde && !!this.hasta && this.hasta < this.desde;
  }

  get filtered(): ConciliacionRemesaRecord[] {
    const rows = this.result?.rows ?? [];
    if (!this.searchTerm.trim()) return rows;
    const term = this.searchTerm.toLowerCase();
    return rows.filter(r =>
      (r.remitente || '').toLowerCase().includes(term) ||
      (r.destinatario || '').toLowerCase().includes(term) ||
      (r.docDestinatario || '').toLowerCase().includes(term) ||
      r.codigo.toString().includes(term)
    );
  }

  ngOnInit(): void {
    const today = new Date().toISOString().slice(0, 10);
    this.desde = today;
    this.hasta = today;
    this.buscar();
  }

  buscar(): void {
    if (!this.desde || this.rangoInvalido) return;
    this.loading = true;
    this.remesaSvc.conciliacionRemesas(this.desde, this.hasta || undefined).subscribe({
      next: res => {
        this.result = res;
        this.loading = false;
      },
      error: err => {
        this.loading = false;
        this.snack.open(err.message || 'Error al cargar la conciliación', 'OK', { duration: 5000 });
      },
    });
  }

  pedirBoleta(r: ConciliacionRemesaRecord): void {
    this.boletaTarget = r;
    const input = this.boletaInput?.nativeElement;
    if (input) {
      input.value = '';
      input.click();
    }
  }

  onBoletaSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    const r = this.boletaTarget;
    if (!file || !r) return;

    this.subiendoBoleta = true;
    this.boletaAccionCodigo = r.codigo;
    this.remesaSvc.subirBoletaPagoRemesa(r.codigo, file).subscribe({
      next: (data: any) => {
        this.subiendoBoleta = false;
        this.boletaAccionCodigo = null;
        r.tieneBoleta = true;
        if (data?.url) r.boletaUrl = data.url;
        if (this.result) {
          this.result.totales.conBoleta++;
          this.result.totales.sinBoleta = Math.max(0, this.result.totales.sinBoleta - 1);
        }
        this.boletaTarget = null;
        this.snack.open('Comprobante adjuntado correctamente', 'OK', { duration: 4000 });
      },
      error: (e) => {
        this.subiendoBoleta = false;
        this.boletaAccionCodigo = null;
        this.boletaTarget = null;
        this.snack.open(e.message || 'Error al adjuntar comprobante', 'OK', { duration: 5000 });
      },
    });
  }

  verBoleta(r: ConciliacionRemesaRecord): void {
    if (!r.tieneBoleta || this.cargandoBoleta) return;
    this.cargandoBoleta = true;
    this.boletaAccionCodigo = r.codigo;
    this.remesaSvc.verBoletaPagoRemesa(r.codigo).subscribe({
      next: (blob) => {
        this.cargandoBoleta = false;
        this.boletaAccionCodigo = null;
        this.revocarBoletaObjUrl();
        const objUrl = URL.createObjectURL(blob);
        this.boletaObjUrl = objUrl;
        this.boletaEsPdf = blob.type === 'application/pdf';
        this.boletaRawUrl = objUrl;
        this.boletaSafeUrl = this.boletaEsPdf ? this.sanitizer.bypassSecurityTrustResourceUrl(objUrl) : null;
        this.boletaCodigo = r.codigo;
        this.showBoletaPopup = true;
      },
      error: () => {
        this.cargandoBoleta = false;
        this.boletaAccionCodigo = null;
        this.snack.open('No se pudo cargar la boleta.', 'Cerrar', { duration: 3000 });
      },
    });
  }

  cerrarBoletaPopup(): void {
    this.showBoletaPopup = false;
    this.boletaRawUrl = null;
    this.boletaSafeUrl = null;
    this.boletaCodigo = null;
    this.boletaEsPdf = false;
    this.revocarBoletaObjUrl();
  }

  private revocarBoletaObjUrl(): void {
    if (this.boletaObjUrl) {
      URL.revokeObjectURL(this.boletaObjUrl);
      this.boletaObjUrl = null;
    }
  }

  abrirBoletaEnPestana(): void {
    if (this.boletaRawUrl) window.open(this.boletaRawUrl, '_blank');
  }

  exportarCsv(): void {
    const rows = this.filtered;
    if (!rows.length) return;
    const headers = ['Codigo', 'AI Pais', 'Fecha Envio', 'Origen', 'Destino', 'Fecha Pago', 'Forma Pago', 'Operador', 'Moneda', 'Monto', 'Comision', '% Com', 'A Cobrar', 'Remitente', 'Destinatario', 'Boleta'];
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = rows.map(r => [
      r.codigo, r.correlativoPais, r.fechaEnvio, r.origen, r.destino, r.fechaPago, r.formaPagoDesc,
      r.operador, r.moneda, r.montoEnviado.toFixed(2), r.comision.toFixed(2), r.comPagPorc,
      r.comisionCobrar.toFixed(2), r.remitente, r.destinatario, r.tieneBoleta ? 'SI' : 'NO',
    ].map(esc).join(','));
    const csv = [headers.map(esc).join(','), ...lines].join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `conciliacion_remesas_${this.desde}_${this.hasta || this.desde}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  imprimir(): void {
    window.print();
  }

  formatFecha(fecha: string): string {
    if (!fecha) return '';
    const d = fecha.split(' ')[0];
    const h = fecha.split(' ')[1];
    return h ? `${d} ${h.substring(0, 5)}` : d;
  }
}

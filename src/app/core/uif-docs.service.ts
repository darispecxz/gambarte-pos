import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

/**
 * Descarga de los formularios regulatorios UIF generados por una operación
 * recién registrada, para imprimirlos en caja. El backend produce PDFs
 * idénticos al sistema legacy.
 *
 * `operacion`: 1/2 = Cambio (compra/venta), 3 = Giro Nacional, 4 = Remesa.
 */
@Injectable({ providedIn: 'root' })
export class UifDocsService {
  private http = inject(HttpClient);
  private base = `${environment.apiBase}/cajero`;

  /** PCC-06 — operaciones de Cambio (recibe el id_cambio). */
  descargarPcc06Pdf(idCambio: number): Observable<Blob> {
    return this.http.get(`${this.base}/pcc06-pdf/${idCambio}`, { responseType: 'blob' });
  }

  /** PCC-08 — Remesa (operacion 4) y Giro Nacional (operacion 3). */
  descargarPcc08Pdf(operacion: number, id: number): Observable<Blob> {
    return this.http.get(`${this.base}/pcc08-pdf/${operacion}/${id}`, { responseType: 'blob' });
  }

  /** Formulario Complemento (Registro/Actualización de datos del cliente). */
  descargarComplementoPdf(operacion: number, id: number): Observable<Blob> {
    return this.http.get(`${this.base}/formulario-complemento-pdf/${operacion}/${id}`, { responseType: 'blob' });
  }

  /** Resultado de la consulta a listas de control. */
  descargarControlPdf(operacion: number, id: number): Observable<Blob> {
    return this.http.get(`${this.base}/formulario-control-pdf/${operacion}/${id}`, { responseType: 'blob' });
  }
}

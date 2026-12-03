import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../environments/environment';
import { Envelope } from './models';

export type HermesDocumentType = 'CHANGE_INVOICE' | 'REMITTANCE_RECEIPT' | 'REMITTANCE_INVOICE' | 'REMITTANCE_PAYMENT_RECEIPT' | 'NATIONAL_TRANSFER_RECEIPT' | 'NATIONAL_TRANSFER_PAYMENT_RECEIPT';
export interface DocumentDeliveryRequest { recipient: string; documentType: HermesDocumentType; documentId: string; filename: string; idempotencyKey: string; accountCode?: string; templateVariables?: Record<string, string>; }
export interface DocumentDeliveryStatus { id: string; status: 'PENDING' | 'PROCESSING' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED'; attempts: number; providerMessageId?: string; }

@Injectable({ providedIn: 'root' })
export class HermesDocumentDeliveryService {
  private readonly http = inject(HttpClient);
  // The browser never calls HermesHub directly and never holds Hermes secrets.
  // CGR validates cashier ownership, then calls Hermes with its service credential.
  private readonly base = `${environment.apiBase}/cajero/documentos`;
  request(input: DocumentDeliveryRequest): Observable<{ id: string; status: string }> {
    return this.http.post<Envelope<{ id: string; status: string }>>(`${this.base}/enviar`, {
      recipient: input.recipient,
      document_type: input.documentType,
      document_id: input.documentId,
      filename: input.filename,
      idempotency_key: input.idempotencyKey,
      template_variables: input.templateVariables,
    }).pipe(map(response => response.data));
  }
}

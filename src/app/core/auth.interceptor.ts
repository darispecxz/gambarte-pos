import { HttpInterceptorFn, HttpErrorResponse, HttpRequest, HttpHandlerFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, catchError, switchMap, throwError, of } from 'rxjs';
import { AuthService } from './auth.service';
import { environment } from '../../environments/environment';

// Endpoints que ejecutan una operación monetaria. Antes de enviarlos se
// garantiza un token fresco (si faltan <10 min, se renueva primero). El reintento
// tras un 401 reutiliza el mismo cuerpo (incl. el `uuid` de idempotencia), así que
// un reenvío nunca duplica la operación: la API devuelve el comprobante previo.
const MONETARY_POST = [
  '/apertura', '/cierre', '/cierre-con-apertura', '/apertura-lote', '/cierre-lote',
  '/registrar-cambio',
  '/registrar-giro', '/pagar-giro', '/devolver-giro',
  '/registrar-remesa', '/pagar-remesa', '/preprocesar-remesas', '/confirmar-preproceso',
  '/egreso', '/ingreso',
  '/traspaso-boveda', '/traspaso-cajero',
  '/transferencia-boveda', '/transferencia-caja-agencia',
  '/transaccion-bancaria', '/solicitar-fondos',
  '/completar-egreso-autorizado', '/completar-ingreso-autorizado',
  '/aprobar-egreso', '/rechazar-egreso',
];

const NO_BEARER = ['/auth/login', '/auth/refresh', '/auth/logout', '/auth/agencies'];

function isMonetary(req: HttpRequest<unknown>): boolean {
  return isCgrApi(req.url) && req.method === 'POST' && MONETARY_POST.some(p => req.url.includes(p));
}

/** A POS bearer token is valid only for CGR API, never for Hermes or any other host. */
function isCgrApi(url: string): boolean {
  try {
    const target = new URL(url, window.location.origin);
    const api = new URL(environment.apiBase, window.location.origin);
    return target.origin === api.origin && (target.pathname === api.pathname || target.pathname.startsWith(`${api.pathname}/`));
  } catch {
    return false;
  }
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);

  // Operación monetaria: asegura token vigente antes de enviar.
  const ready$: Observable<unknown> = isMonetary(req)
    ? auth.ensureFreshForOperation()
    : of(void 0);

  return ready$.pipe(
    switchMap(() => sendWithAuth(req, next, auth)),
  );
};

function sendWithAuth(req: HttpRequest<unknown>, next: HttpHandlerFn, auth: AuthService) {
  const token = auth.token;
  const authed = token && isCgrApi(req.url) && !NO_BEARER.some(p => req.url.includes(p))
    ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
    : req;

  return next(authed).pipe(
    catchError((err: HttpErrorResponse) => {
      // Mientras la sesión está bloqueada por inactividad no se renueva ni se
      // cierra: solo se desbloquea con re-autenticación explícita del cajero.
      const refreshable = err.status === 401
        && !auth.isLocked
        && isCgrApi(req.url)
        && !NO_BEARER.some(p => req.url.includes(p));
      if (refreshable) {
        try {
          return auth.refreshSession().pipe(
            switchMap(session => next(req.clone({ setHeaders: { Authorization: `Bearer ${session.token}` } }))),
            catchError(refreshError => {
              auth.logout('expirado');
              return throwError(() => refreshError);
            }),
          );
        } catch {
          auth.logout('expirado');
        }
      }
      return throwError(() => err);
    }),
  );
}

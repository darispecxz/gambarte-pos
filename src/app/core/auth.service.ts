import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { BehaviorSubject, Observable, map, shareReplay, tap, finalize, of, firstValueFrom, catchError, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { Envelope } from './models';
import { AgenciaInfo, AuthResponse, AuthSession, LoginRequest, UserInfo, RolInfo, SessionEndReason } from './auth.models';

/**
 * Sesión deslizante para cajeros.
 *
 *  - Access token en memoria (nunca en localStorage); vigencia 30 min.
 *  - Refresh token en cookie HttpOnly gestionada por la API (withCredentials).
 *  - Se renueva SOLO con actividad real del cajero, no por tener la pestaña abierta.
 *  - Renovación silenciosa si faltan ≤5 min y el cajero está trabajando.
 *  - Antes de una operación monetaria, si faltan <10 min se renueva primero.
 *  - Bloqueo por inactividad a los 30 min (con alerta previa).
 *  - Tope absoluto de 8 h aunque haya actividad continua.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private base = environment.apiBase;

  // --- Parámetros de la política de sesión (ms) ---
  private readonly SILENT_SKEW_MS    = 5 * 60 * 1000;   // renovar si faltan ≤5 min
  private readonly OPERATION_SKEW_MS = 10 * 60 * 1000;  // pre-operación: renovar si faltan <10 min
  private readonly WORKING_WINDOW_MS = 5 * 60 * 1000;   // "está trabajando" = actividad reciente
  private readonly IDLE_LIMIT_MS     = 30 * 60 * 1000;  // inactividad máxima
  private readonly IDLE_WARNING_MS   = 2 * 60 * 1000;   // avisar 2 min antes del bloqueo
  private readonly ABSOLUTE_MAX_MS   = 8 * 60 * 60 * 1000; // tope absoluto
  private readonly TICK_MS           = 15 * 1000;       // cadencia del vigilante
  private readonly ACTIVITY_EVENTS: (keyof DocumentEventMap)[] = ['click', 'keydown', 'mousedown', 'touchstart'];

  // --- Estado en memoria ---
  private accessToken: string | null = null;
  private absoluteExpiresAt = 0;   // ms epoch (tope de 8 h)
  private loginAt = 0;             // ms epoch (inicio de sesión, respaldo del tope)
  private lastActivity = 0;        // ms epoch (última actividad real del cajero)
  private lastUsuario = '';        // para re-autenticar desde la pantalla de bloqueo
  private lastAgenciaId = -1;

  private sessionSubject = new BehaviorSubject<AuthSession | null>(null);
  private lockedSubject = new BehaviorSubject<boolean>(false);
  private warningSubject = new BehaviorSubject<number | null>(null); // seg. restantes o null

  private refreshInFlight: Observable<AuthResponse> | null = null;
  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private activityBound = false;

  session$ = this.sessionSubject.asObservable();
  locked$ = this.lockedSubject.asObservable();
  /** Segundos restantes antes del bloqueo por inactividad, o null si no hay aviso. */
  inactivityWarning$ = this.warningSubject.asObservable();

  constructor() {
    this.bindActivity();
  }

  // ===== Getters públicos =====
  get session(): AuthSession | null { return this.sessionSubject.value; }
  get token(): string | null { return this.accessToken; }
  get isLocked(): boolean { return this.lockedSubject.value; }
  get isLoggedIn(): boolean { return !!this.session; }
  get user(): UserInfo | null { return this.session?.user ?? null; }
  get agencia(): AgenciaInfo | null { return this.session?.agencia ?? null; }
  get rol(): RolInfo | null { return this.session?.rol ?? null; }
  get lockedUsuario(): string { return this.lastUsuario; }

  getAgencies(usuario: string): Observable<AgenciaInfo[]> {
    return this.http
      .get<Envelope<AgenciaInfo[]>>(`${this.base}/auth/agencies`, { params: { usuario } })
      .pipe(map(r => r.success ? r.data : []));
  }

  // ===== Arranque (APP_INITIALIZER): intenta restaurar la sesión vía cookie =====
  bootstrap(): Promise<void> {
    return firstValueFrom(
      this.http
        .post<Envelope<AuthResponse>>(`${this.base}/auth/refresh`, {}, { withCredentials: true })
        .pipe(
          tap(r => { if (r.success && r.data) this.applySession(r.data, true); }),
          map(() => void 0),
          catchError(() => of(void 0)), // sin cookie válida -> login
        ),
    );
  }

  // ===== Login =====
  login(req: LoginRequest): Observable<AuthSession> {
    return this.http
      .post<Envelope<AuthResponse>>(`${this.base}/auth/login`, req, { withCredentials: true })
      .pipe(
        map(r => {
          if (!r.success || !r.data) throw new Error(r.message ?? 'Error de autenticación');
          return r.data;
        }),
        tap(data => {
          this.lastUsuario = req.usuario;
          this.lastAgenciaId = req.id_agencia;
          this.applySession(data, false);
        }),
        map(() => this.session!),
      );
  }

  /** Re-autenticación desde la pantalla de bloqueo por inactividad. */
  unlock(password: string): Observable<AuthSession> {
    if (!this.lastUsuario || this.lastAgenciaId < 0) {
      this.logout('manual');
      return of(this.session!);
    }
    return this.login({ usuario: this.lastUsuario, password, id_agencia: this.lastAgenciaId });
  }

  // ===== Renovación de token (usada por el interceptor en 401 y por el vigilante) =====
  refreshSession(): Observable<AuthResponse> {
    // Bloqueada: no se renueva en segundo plano; requiere re-autenticación.
    if (this.isLocked) return throwError(() => new Error('Sesión bloqueada'));
    if (this.refreshInFlight) return this.refreshInFlight;

    this.refreshInFlight = this.http
      .post<Envelope<AuthResponse>>(`${this.base}/auth/refresh`, {}, { withCredentials: true })
      .pipe(
        map(r => {
          if (!r.success || !r.data) throw new Error(r.message ?? 'No se pudo renovar la sesión');
          return r.data;
        }),
        tap(data => this.applySession(data, true)),
        finalize(() => this.refreshInFlight = null),
        shareReplay({ bufferSize: 1, refCount: false }),
      );
    return this.refreshInFlight;
  }

  /**
   * Garantiza un token válido antes de una operación monetaria. Si faltan menos
   * de 10 min para el vencimiento, renueva primero. Marca actividad.
   */
  ensureFreshForOperation(): Observable<unknown> {
    this.markActivity();
    const expiresAt = this.tokenExpiresAt();
    if (this.accessToken && expiresAt && (expiresAt - Date.now()) > this.OPERATION_SKEW_MS) {
      return of(void 0);
    }
    return this.refreshSession();
  }

  // ===== Cierre de sesión =====
  logout(reason: SessionEndReason = 'manual'): void {
    // Revoca la sesión en el servidor y limpia la cookie (best-effort).
    this.http.post(`${this.base}/auth/logout`, {}, { withCredentials: true })
      .pipe(catchError(() => of(null)))
      .subscribe();
    this.clearSession();
    if (reason !== 'manual') {
      sessionStorage.setItem('pos_login_error', this.reasonMessage(reason));
    }
    this.router.navigate(['/login']);
  }

  markActivity(): void {
    if (!this.accessToken || this.isLocked) return;
    this.lastActivity = Date.now();
    if (this.warningSubject.value !== null) this.warningSubject.next(null);
  }

  // ===== Internos =====
  private applySession(data: AuthResponse, keepStart: boolean): void {
    this.accessToken = data.token;
    this.absoluteExpiresAt = (data.absolute_expires_at ?? 0) * 1000;
    const now = Date.now();
    if (!keepStart || this.loginAt === 0) {
      // Login nuevo o primer arranque: fija el inicio (respaldo del tope absoluto).
      this.loginAt = this.absoluteExpiresAt ? this.absoluteExpiresAt - this.ABSOLUTE_MAX_MS : now;
    }
    this.lastActivity = now;
    // Identidad para la re-autenticación desde el bloqueo (también tras recargar).
    this.lastUsuario = data.user.login;
    this.lastAgenciaId = data.agencia.id_agencia;
    this.lockedSubject.next(false);
    this.warningSubject.next(null);
    this.sessionSubject.next({ user: data.user, agencia: data.agencia, rol: data.rol });
    this.startTick();
  }

  private clearSession(): void {
    this.accessToken = null;
    this.absoluteExpiresAt = 0;
    this.loginAt = 0;
    this.stopTick();
    this.lockedSubject.next(false);
    this.warningSubject.next(null);
    this.sessionSubject.next(null);
  }

  private lock(): void {
    this.accessToken = null;
    this.refreshInFlight = null;
    this.warningSubject.next(null);
    this.lockedSubject.next(true);
  }

  private tokenExpiresAt(): number | null {
    if (!this.accessToken) return null;
    try {
      const payload = JSON.parse(atob(this.accessToken.split('.')[1]));
      return payload.exp * 1000;
    } catch {
      return null;
    }
  }

  private startTick(): void {
    if (this.tickHandle) return;
    this.tickHandle = setInterval(() => this.tick(), this.TICK_MS);
  }

  private stopTick(): void {
    if (this.tickHandle) { clearInterval(this.tickHandle); this.tickHandle = null; }
  }

  private tick(): void {
    if (!this.session) { this.stopTick(); return; }
    const now = Date.now();

    // Tope absoluto (8 h), aunque haya actividad continua.
    const absolute = this.absoluteExpiresAt || (this.loginAt + this.ABSOLUTE_MAX_MS);
    if (now >= absolute) { this.logout('absoluto'); return; }

    if (this.isLocked) return; // ya bloqueada: solo seguimos vigilando el tope absoluto.

    const idle = now - this.lastActivity;

    // Bloqueo por inactividad.
    if (idle >= this.IDLE_LIMIT_MS) { this.lock(); return; }

    // Aviso previo al bloqueo.
    if (idle >= this.IDLE_LIMIT_MS - this.IDLE_WARNING_MS) {
      this.warningSubject.next(Math.max(0, Math.ceil((this.IDLE_LIMIT_MS - idle) / 1000)));
    } else if (this.warningSubject.value !== null) {
      this.warningSubject.next(null);
    }

    // Renovación silenciosa: faltan ≤5 min y el cajero está trabajando.
    const expiresAt = this.tokenExpiresAt();
    const working = idle <= this.WORKING_WINDOW_MS;
    if (expiresAt && working && (expiresAt - now) <= this.SILENT_SKEW_MS && !this.refreshInFlight) {
      this.refreshSession().subscribe({ error: () => this.logout('expirado') });
    }
  }

  private bindActivity(): void {
    if (this.activityBound || typeof document === 'undefined') return;
    const handler = () => this.markActivity();
    for (const ev of this.ACTIVITY_EVENTS) {
      document.addEventListener(ev, handler, { passive: true, capture: true });
    }
    this.activityBound = true;
  }

  private reasonMessage(reason: SessionEndReason): string {
    switch (reason) {
      case 'idle':     return 'Su sesión se cerró por inactividad. Vuelva a iniciar sesión.';
      case 'absoluto': return 'Su sesión alcanzó la duración máxima (8 h). Vuelva a iniciar sesión.';
      case 'expirado': return 'Su sesión expiró. Vuelva a iniciar sesión.';
      case 'revocado': return 'Su sesión fue cerrada. Vuelva a iniciar sesión.';
      default:         return 'Su sesión finalizó. Vuelva a iniciar sesión.';
    }
  }
}

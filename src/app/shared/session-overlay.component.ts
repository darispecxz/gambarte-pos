import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../core/auth.service';

/**
 * Capa global de sesión:
 *  - Aviso previo al bloqueo por inactividad (con cuenta regresiva).
 *  - Pantalla de bloqueo que exige re-autenticación del mismo cajero.
 */
@Component({
  selector: 'app-session-overlay',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <!-- Aviso de inactividad -->
    @if (!(locked$ | async) && (warning$ | async) !== null) {
      <div class="idle-toast" role="alert">
        <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        <div class="txt">
          <strong>¿Sigue ahí?</strong>
          <span>Su sesión se bloqueará por inactividad en {{ warning$ | async }} s.</span>
        </div>
        <button class="keep" (click)="stayConnected()">Seguir conectado</button>
      </div>
    }

    <!-- Pantalla de bloqueo -->
    @if (locked$ | async) {
      <div class="lock-backdrop">
        <div class="lock-card">
          <svg class="lock-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          <h2>Sesión bloqueada</h2>
          <p>Por inactividad. Ingrese su contraseña para continuar como <strong>{{ auth.lockedUsuario }}</strong>.</p>

          <form (ngSubmit)="submit()">
            <input #pwd type="password" autocomplete="current-password" placeholder="Contraseña"
                   [(ngModel)]="password" name="password" [disabled]="submitting" autofocus />
            @if (error) { <div class="err">{{ error }}</div> }
            <button type="submit" class="btn-unlock" [disabled]="submitting || !password">
              @if (submitting) { <span class="spin"></span>Verificando… } @else { Desbloquear }
            </button>
          </form>

          <button class="btn-exit" type="button" (click)="exit()">Cerrar sesión</button>
        </div>
      </div>
    }
  `,
  styles: [`
    :host { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; }

    .idle-toast {
      position: fixed; right: 20px; bottom: 20px; pointer-events: auto;
      display: flex; align-items: center; gap: 12px;
      max-width: 380px; padding: 14px 16px;
      background: #fff; border: 1px solid #F0D7BD; border-left: 4px solid #F58634;
      border-radius: 11px; box-shadow: 0 14px 40px rgba(28,39,54,.18);
    }
    .idle-toast .ic { width: 26px; height: 26px; flex: 0 0 26px; color: #F58634; }
    .idle-toast .txt { display: flex; flex-direction: column; gap: 2px; }
    .idle-toast .txt strong { font-size: 13.5px; color: #373435; }
    .idle-toast .txt span { font-size: 12.5px; color: #6b7280; }
    .idle-toast .keep {
      margin-left: auto; border: none; cursor: pointer; white-space: nowrap;
      background: #F58634; color: #fff; font-weight: 700; font-size: 12.5px;
      padding: 9px 13px; border-radius: 8px;
    }
    .idle-toast .keep:hover { background: #d9700f; }

    .lock-backdrop {
      position: fixed; inset: 0; pointer-events: auto;
      display: grid; place-items: center; padding: 24px;
      background: rgba(31,34,41,.62); backdrop-filter: blur(6px);
    }
    .lock-card {
      width: min(100%, 390px); box-sizing: border-box;
      background: #fff; border-radius: 16px; padding: 34px 32px 26px; text-align: center;
      box-shadow: 0 30px 70px rgba(0,0,0,.35);
    }
    .lock-ic {
      width: 46px; height: 46px; color: #F58634;
      padding: 11px; border-radius: 50%; background: rgba(245,134,52,.12);
    }
    .lock-card h2 { margin: 16px 0 6px; font-size: 21px; font-weight: 800; color: #373435; }
    .lock-card p { margin: 0 0 20px; font-size: 13px; color: #6b7280; line-height: 1.5; }
    .lock-card form { display: flex; flex-direction: column; gap: 12px; }
    .lock-card input {
      height: 46px; padding: 0 14px; font-size: 14px; font-family: inherit;
      border: 1.5px solid #E2E5EB; border-radius: 9px; outline: none; color: #203148;
    }
    .lock-card input:focus { border-color: #F58634; box-shadow: 0 0 0 3px rgba(245,134,52,.13); }
    .err { font-size: 12.5px; color: #DC2626; font-weight: 500; }
    .btn-unlock {
      height: 47px; border: none; border-radius: 9px; cursor: pointer;
      background: #F58634; color: #fff; font-weight: 700; font-size: 14.5px;
      display: flex; align-items: center; justify-content: center; gap: 8px;
    }
    .btn-unlock:hover:not(:disabled) { background: #d9700f; }
    .btn-unlock:disabled { opacity: .6; cursor: not-allowed; }
    .btn-exit {
      margin-top: 16px; border: none; background: none; cursor: pointer;
      color: #9099A6; font-size: 12.5px; font-weight: 600; text-decoration: underline;
    }
    .btn-exit:hover { color: #6b7280; }
    .spin {
      width: 16px; height: 16px; border: 2.4px solid rgba(255,255,255,.35);
      border-top-color: #fff; border-radius: 50%; animation: s .6s linear infinite; display: inline-block;
    }
    @keyframes s { to { transform: rotate(360deg); } }
  `],
})
export class SessionOverlayComponent {
  auth = inject(AuthService);
  locked$ = this.auth.locked$;
  warning$ = this.auth.inactivityWarning$;

  password = '';
  error = '';
  submitting = false;

  stayConnected(): void {
    this.auth.markActivity();
  }

  submit(): void {
    if (!this.password || this.submitting) return;
    this.submitting = true;
    this.error = '';
    this.auth.unlock(this.password).subscribe({
      next: () => { this.submitting = false; this.password = ''; },
      error: err => {
        this.submitting = false;
        this.password = '';
        this.error = err?.error?.message ?? err?.message ?? 'Contraseña incorrecta.';
      },
    });
  }

  exit(): void {
    this.auth.logout('manual');
  }
}

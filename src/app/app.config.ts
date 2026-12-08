import { ApplicationConfig, provideZoneChangeDetection, provideAppInitializer, inject } from '@angular/core';
import { provideRouter, withNavigationErrorHandler } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';

import { routes } from './app.routes';
import { authInterceptor } from './core/auth.interceptor';
import { AuthService } from './core/auth.service';

// Las rutas se cargan de forma diferida (loadComponent). Cuando el servidor de
// desarrollo reconstruye —o tras un despliegue en producción— cambian los hashes
// de los chunks, pero la pestaña ya abierta sigue referenciando los nombres viejos.
// Al elegir una opción del menú cuyo chunk cambió, el import() dinámico pide un
// archivo inexistente (404), la navegación se cancela y el menú "no reacciona".
// Detectamos ese fallo de carga de chunk y recargamos la página una sola vez para
// obtener un index con los hashes actuales (con guardia para evitar bucles).
const RECARGA_CHUNK_KEY = 'pos_chunk_reload';

function esErrorDeChunk(error: unknown): boolean {
  const e = error as { name?: string; message?: string } | null;
  if (!e) return false;
  const msg = e.message ?? '';
  return e.name === 'ChunkLoadError'
    || /loading chunk [^\s]+ failed/i.test(msg)
    || /failed to fetch dynamically imported module/i.test(msg)
    || /error loading dynamically imported module/i.test(msg)
    || /importing a module script failed/i.test(msg);
}

function manejarErrorNavegacion(error: unknown): void {
  if (!esErrorDeChunk(error)) {
    console.error('Error de navegación:', error);
    return;
  }
  let yaRecargo = false;
  try { yaRecargo = sessionStorage.getItem(RECARGA_CHUNK_KEY) === '1'; } catch {}
  if (yaRecargo) {
    // Ya recargamos una vez y el chunk sigue sin resolver: no insistir (evita bucle).
    console.error('Chunk no disponible tras recargar:', error);
    return;
  }
  try { sessionStorage.setItem(RECARGA_CHUNK_KEY, '1'); } catch {}
  window.location.reload();
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes, withNavigationErrorHandler(e => manejarErrorNavegacion(e.error))),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
    provideAnimationsAsync(),
    // Restaura la sesión (si hay cookie de refresh válida) antes de resolver rutas.
    provideAppInitializer(() => inject(AuthService).bootstrap()),
  ],
};

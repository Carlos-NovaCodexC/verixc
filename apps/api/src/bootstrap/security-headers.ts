import { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";

/**
 * Cabeceras de seguridad de la API (la API solo devuelve JSON e imágenes en /uploads;
 * la CSP de la interfaz web la define Nginx). Se aplica igual en main.ts y en los tests.
 */
export function applySecurityHeaders(app: NestExpressApplication): void {
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          "default-src": ["'none'"],
          "frame-ancestors": ["'none'"],
          "base-uri": ["'none'"],
          "form-action": ["'none'"],
        },
      },
      // La web en desarrollo (puerto 5173) carga las imágenes de /uploads (puerto 3000).
      crossOriginResourcePolicy: { policy: "cross-origin" },
      hsts: { maxAge: 31_536_000, includeSubDomains: true },
      referrerPolicy: { policy: "no-referrer" },
    }),
  );
}

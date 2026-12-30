import "reflect-metadata";
import * as fs from "fs";
import * as path from "path";
import { JwtAuthGuard } from "./modules/auth/presentation/jwt-auth.guard";
import { RolesGuard } from "./modules/auth/presentation/roles.guard";
import { IS_PUBLIC_KEY } from "./modules/auth/presentation/public.decorator";
import { ROLES_KEY } from "./modules/auth/presentation/roles.decorator";

/**
 * "Denegar por defecto" verificable: cada ruta HTTP de cada controller debe ser
 * @Public() de forma explícita, o exigir sesión (JwtAuthGuard); y si usa RolesGuard,
 * debe declarar @Roles(...) no vacío. Una ruta nueva sin guard hace fallar este test.
 */
function listControllerFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return listControllerFiles(p);
    return p.endsWith(".controller.ts") ? [p] : [];
  });
}

function guardsOf(target: object): unknown[] {
  return (Reflect.getMetadata("__guards__", target) as unknown[] | undefined) ?? [];
}

describe("Protección de rutas (denegar por defecto)", () => {
  const files = listControllerFiles(__dirname);

  it("encuentra los controllers", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  const violations: string[] = [];
  let routeCount = 0;

  beforeAll(() => {
    for (const file of files) {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const mod = require(file) as Record<string, unknown>;
      for (const exported of Object.values(mod)) {
        if (typeof exported !== "function") continue;
        if (Reflect.getMetadata("path", exported) === undefined) continue;
        const proto = (exported as { prototype: Record<string, unknown> }).prototype;
        for (const name of Object.getOwnPropertyNames(proto)) {
          const handler = proto[name];
          if (name === "constructor" || typeof handler !== "function") continue;
          if (Reflect.getMetadata("method", handler) === undefined) continue; // no es una ruta
          routeCount++;
          const label = `${path.relative(__dirname, file)}::${name}`;
          const isPublic = Reflect.getMetadata(IS_PUBLIC_KEY, handler) || Reflect.getMetadata(IS_PUBLIC_KEY, exported);
          if (isPublic) continue;
          const guards = [...guardsOf(exported), ...guardsOf(handler)];
          if (!guards.includes(JwtAuthGuard)) {
            violations.push(`${label}: ni @Public() ni JwtAuthGuard`);
            continue;
          }
          if (guards.includes(RolesGuard)) {
            const roles = Reflect.getMetadata(ROLES_KEY, handler) ?? Reflect.getMetadata(ROLES_KEY, exported);
            if (!roles || roles.length === 0) violations.push(`${label}: RolesGuard sin @Roles()`);
          }
        }
      }
    }
  });

  it("toda ruta es explícitamente pública o exige sesión (y roles si usa RolesGuard)", () => {
    expect(routeCount).toBeGreaterThan(40);
    expect(violations).toEqual([]);
  });
});

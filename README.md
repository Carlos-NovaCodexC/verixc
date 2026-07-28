# VERIXC

Plataforma de campañas promocionales verificables mediante blockchain y loterías oficiales.

Ver `CLAUDE.md` para las reglas de desarrollo del proyecto y `docs/superpowers/` para specs y planes.

## Desarrollo local

```bash
pnpm install
pnpm --filter shared build   # requerido: compila packages/shared antes de usar la API
docker compose -f docker/docker-compose.dev.yml up -d
pnpm dev
```

> Nota: `pnpm install` ya NO compila `packages/shared` automáticamente (no hay hook
> `prepare`). Esto es intencional: un `prepare` con `|| true` enmascaraba errores reales
> de compilación de TypeScript. Corre `pnpm --filter shared build` explícitamente después
> de un checkout limpio o de instalar dependencias. El `apps/api/Dockerfile` de producción
> ya incluye este paso de forma explícita y sin tolerancia a errores.

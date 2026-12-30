/**
 * Aísla TODOS los tests (unit/integración/e2e) en una base de datos propia
 * `<nombre>_test`, para que nunca contaminen la base de desarrollo
 * (docs/deuda-tecnica.md). Crea la base si no existe y aplica las migraciones.
 * Seguridad: se niega a correr si el nombre resultante no termina en `_test`.
 */
const { execSync } = require("child_process");
const path = require("path");
const { PrismaClient } = require("@prisma/client");

module.exports = async () => {
  const base = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL no está definida (usa dotenv -e ../../.env)");
  const url = new URL(base);
  let dbName = decodeURIComponent(url.pathname.slice(1));
  if (!process.env.TEST_DATABASE_URL) {
    dbName = dbName.endsWith("_test") ? dbName : `${dbName}_test`;
    url.pathname = `/${dbName}`;
  }
  if (!dbName.endsWith("_test")) throw new Error(`Base de pruebas inválida (${dbName}): debe terminar en _test`);

  const admin = new URL(url.toString());
  admin.pathname = "/postgres";
  admin.search = "";
  const client = new PrismaClient({ datasources: { db: { url: admin.toString() } } });
  const exists = await client.$queryRawUnsafe("SELECT 1 AS ok FROM pg_database WHERE datname = $1", dbName);
  if (exists.length === 0) await client.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
  await client.$disconnect();

  process.env.DATABASE_URL = url.toString();
  execSync("npx prisma migrate deploy", {
    cwd: path.resolve(__dirname, ".."),
    env: process.env,
    stdio: "ignore",
  });

  // La base _test es desechable: se vacía al empezar para que cada corrida parta limpia
  // (un test que olvide limpiar ya no puede afectar a otro ni a la corrida siguiente).
  const testDb = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  const tables = await testDb.$queryRawUnsafe(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'",
  );
  if (tables.length > 0) {
    await testDb.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
  }
  await testDb.$disconnect();
};

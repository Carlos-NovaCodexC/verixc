module.exports = {
  moduleFileExtensions: ["js", "json", "ts"],
  testEnvironment: "node",
  transform: {
    "^.+\\.(t|j)s$": "ts-jest",
  },
  globalSetup: "<rootDir>/test/global-setup.js",
  // Los tests comparten una sola base _test y algunos consultan "lo más reciente de toda la
  // plataforma": en paralelo se pisan entre archivos. En serie son deterministas.
  maxWorkers: 1,
  moduleNameMapper: {
    "^@verixc/shared$": "<rootDir>/../../packages/shared/src",
  },
  // Buscar tests en src/ y prisma/
  testMatch: [
    "<rootDir>/src/**/*.spec.ts",
    "<rootDir>/src/**/*.integration-spec.ts",
    "<rootDir>/prisma/**/*.integration-spec.ts",
  ],
};

module.exports = {
  moduleFileExtensions: ["js", "json", "ts"],
  testEnvironment: "node",
  transform: {
    "^.+\\.(t|j)s$": "ts-jest",
  },
  globalSetup: "<rootDir>/test/global-setup.js",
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

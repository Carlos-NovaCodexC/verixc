module.exports = {
  extends: ["../../packages/config/eslint.base.cjs"],
  parserOptions: { project: "./tsconfig.eslint.json", tsconfigRootDir: __dirname },
  env: { node: true, jest: true },
};

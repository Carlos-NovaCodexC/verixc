module.exports = {
  extends: ["../../packages/config/eslint.base.cjs", "plugin:react/recommended", "plugin:react-hooks/recommended"],
  parserOptions: { project: "./tsconfig.json", tsconfigRootDir: __dirname, ecmaFeatures: { jsx: true } },
  env: { browser: true },
  settings: { react: { version: "detect" } },
  rules: {
    // tsconfig.json usa "jsx": "react-jsx" (el nuevo runtime automático de React 17+),
    // así que ningún archivo necesita `import React` para usar JSX — estas dos reglas de
    // plugin:react/recommended asumen el runtime clásico y son falsos positivos aquí.
    "react/react-in-jsx-scope": "off",
    "react/jsx-uses-react": "off",
  },
};

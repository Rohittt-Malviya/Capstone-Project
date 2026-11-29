import tsParser from "@typescript-eslint/parser";

export default [
  {
    files: ["**/*.ts"],
    languageOptions: {
      parser: tsParser,
      parserOptions: { sourceType: "module", ecmaVersion: "latest" }
    },
    rules: {
      "no-constant-condition": "error",
      "no-duplicate-imports": "error",
      "no-unused-vars": "off"
    }
  }
];

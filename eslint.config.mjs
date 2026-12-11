import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // The practice run never writes kit data (docs/v-practice-run-design.md section 7.3): its handlers come from the
    // script, and its only request is POST /api/v/practice.
    files: ["src/app/(app)/v/practice/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/expo-client", "**/corporate-client", "**/inventory-client", "**/push-client"],
              message: "A practice run calls no kit API and no push: its handlers come from the script.",
            },
            {
              group: ["**/kit/ScanInput"],
              importNames: ["postKit"],
              message: "postKit writes kit data: a practice run never calls it.",
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;

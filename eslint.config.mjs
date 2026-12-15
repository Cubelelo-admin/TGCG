import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // The practice run never writes kit data (docs/v-practice-run-design.md section 7.3): its handlers come from the
    // script, and its only requests are POST /api/v/practice and (the picker alarm) POST /api/v/practice/ring.
    files: ["src/app/(app)/v/practice/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/expo-client", "**/corporate-client", "**/inventory-client", "**/push-client", "**/handover/handover-api"],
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
  {
    // The station views (docs/v-practice-run-part2-design.md 7.1, 7.4): props in, callbacks out. Every request a view
    // causes goes through a callback from its loader or from the practice run, so drawing a view never writes kit data.
    files: [
      "src/app/(app)/admin/(protected)/kit/handover/HandoverViews.tsx",
      "src/app/(app)/admin/(protected)/kit/handover/ReceiverCheck.tsx",
      "src/app/(app)/admin/(protected)/kit/restock/RestockView.tsx",
      "src/app/(app)/admin/(protected)/kit/inbound/InboundViews.tsx",
      "src/app/(app)/admin/(protected)/kit/inbound/FillView.tsx",
      "src/app/(app)/admin/(protected)/kit/inbound/OpenBuild.tsx",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/expo-client", "**/corporate-client", "**/inventory-client", "**/push-client", "**/handover-api"],
              message: "A station view makes no request: its loader (or the practice run) passes the calls in.",
            },
            {
              group: ["**/ScanInput"],
              importNames: ["postKit"],
              message: "postKit writes kit data: a station view never calls it.",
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

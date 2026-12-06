---
"@spoar/sdk": minor
---

Fill `release` from build variables when the app does not set it. `<Analytics />` from `@spoar/sdk/next` reads `NEXT_PUBLIC_SPOAR_RELEASE` or `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA`, and `createServerAnalytics` reads the full list of decision 48, ending with `GITHUB_SHA`. A 40-character commit SHA is shortened to 7 characters. An explicit `release` and the config variable still win.

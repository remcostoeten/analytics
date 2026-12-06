---
"@spoar/cli": minor
---

Add `readDeclaredEvents`, which reads the app's events type with the app's own TypeScript compiler and tsconfig and describes each event's props: the value types they allow, whether they are optional, and the strings of a closed literal union. `typescript` is loaded only when the events are read, so `spoar --help` works without it.

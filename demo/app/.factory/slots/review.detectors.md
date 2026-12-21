| Family | Detector | Guarantee |
|---|---|---|
| A type error, including an unchecked index access or an optional property set to `undefined` | `tsc` strict with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` | hard |
| Syntax Node cannot run: enums, namespaces, parameter properties | `tsc` with `erasableSyntaxOnly` | hard |
| A behaviour a test covers | `node --test` in `pnpm check` | only for the cases the tests exercise |

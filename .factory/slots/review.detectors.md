| Family | Detector | Guarantee |
|---|---|---|
| A type error, including an unchecked index access | `tsc` strict with `noUncheckedIndexedAccess` | hard |
| A non-null assertion (`!`) or an unsafe type assertion (`as`) | Biome `noNonNullAssertion`, `noUnsafeTypeAssertion` | hard |
| A barrel file or an `export *` | Biome `noBarrelFile`, `noReExportAll` | hard |
| Formatting and import order | Biome formatter and `organizeImports` | hard |
| A file that no production source consumes | `knip --production` | hard |
| An export or a type that no production source consumes | `knip --production` | baseline: the files listed under `ignoreIssues` in `knip.json` |
| A generated file that no longer matches `core/` | `pnpm check:sync` | hard |
| A `docs/pipeline.md` that no longer matches the state machines | `pnpm check:docs` | hard |
| A dead link, or a markdown file neither a page of the documentation site nor declared as none | `pnpm check:docs` | hard |

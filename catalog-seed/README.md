# Catalog seed

Open-licensed external scales shown in the catalog. The owner writes the files. No agent writes `catalog-seed/*.json`.

## Steps

1. Copy every item **verbatim** from the original source. Do not reword, reorder or drop an item.
2. Check the license at the source. It must allow reuse. Write the basis and the date you checked in `verification_note`.
3. Save one file per scale as `catalog-seed/<name>.json` (the file format is below).
4. Dry run (writes nothing, prints the host and the plan): `npm run catalog:seed`
5. Write to the database named by `NEXT_PUBLIC_SUPABASE_URL`: `npm run catalog:seed -- --confirm-write`
6. Run step 5 against the local stack first, look at the landing page, then run it against the cloud database as part of the deploy runbook.

Only `catalog-seed/*.json` is loaded. Subfolders (for example `catalog-seed/examples/`) are not. The repo does not ignore these files: commit them, so the seed stays reproducible.

A file containing the text `TEST ONLY` is refused unless the host is `127.0.0.1` or `localhost`. A second run updates the same scale by DOI and keeps one row per DOI.

## File format

The example below is `TEST ONLY` and uses fake text.

```json
{
  "name": "TEST ONLY scale",
  "construct_name": "TEST ONLY construct",
  "citation": "TEST ONLY citation",
  "doi": "10.0000/test-only-1",
  "license": "open",
  "verification_note": "TEST ONLY note: license basis and date checked",
  "dimensions": [{ "name": "TEST ONLY dim", "definition": "TEST ONLY definition" }],
  "response_format": {
    "min_option": 1,
    "max_option": 3,
    "options": [
      { "value": 1, "label": "TEST ONLY low" },
      { "value": 2, "label": "TEST ONLY mid" },
      { "value": 3, "label": "TEST ONLY high" }
    ]
  },
  "items": [{ "id": "i1", "text": "TEST ONLY item", "dimension": "TEST ONLY dim" }]
}
```

`license` must be `open`. `reverse_keyed` is optional per item (default `false`).

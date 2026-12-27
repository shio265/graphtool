# Model and target storage

```text
public/data/
├── models/
│   ├── index.json
│   ├── 7HZ/
│   │   ├── Zero 2 L.txt
│   │   └── Zero 2 R.txt
│   ├── Moondrop/
│   │   ├── Aria L.txt
│   │   └── Aria R.txt
│   ├── Tanchjim/
│   ├── TruthEars/
│   └── _unassigned/
└── targets/
    ├── index.json
    └── Shiorin.txt
```

## Adding a model

Declare the brand and model in `public/data/models/index.json`:

```json
[
  { "name": "Brand A", "models": ["Example"] },
  { "name": "Brand B", "models": [{ "name": "Example", "file": "Example" }] }
]
```

Place the measurement files at `models/Brand A/Example L.txt`, `models/Brand A/Example R.txt`,
and similarly in `models/Brand B/`. Brand and directory names are case-sensitive.
Models with only one channel are also supported. `file` defaults to `name`; do not include
the `.txt` extension, channel suffix, or directory path.

Variants use a `file` array and optional `suffix` or `prefix` labels, as before:

```json
{ "name": "Example", "file": ["Example Red", "Example Blue"], "suffix": ["Red", "Blue"] }
```

The `+` button for viewing/selecting variants only appears when the `file` array has
at least two items. A single-item array preserves the exact filename/label but does
not have a button to open the list.

Do not declare duplicate model names or reuse measurement files for two models within
the same brand. The same model/file names may be used across different brands; paths,
cache, selection state, colors, and share identifiers all distinguish the brand and
the model/target.

## Adding a target

In `public/data/targets/index.json`, add the name to the `targets` array of the
corresponding group:

```json
{ "type": "Preference", "targets": ["Shiorin", "Example"] }
```

Place `Example.txt` in `public/data/targets/`. The filename must match the name in
`index.json` plus `.txt`. A target listed in multiple groups shares one file and
one selection state.

For several variants, use `menuPrefixes` to group matching names under one button
within that category. Each name still refers to its own file and share link.

```json
{ "type": "Reviewer", "menuPrefixes": ["Rohsa"], "targets": ["Rohsa A", "Rohsa B", "Rohsa C", "Rohsa D"] }
```

## Share URLs

Share URLs use `<brand>_<file>` for models and the encoded filename without
`.txt` for targets. For example:

```text
?share=Shiorin,Moondrop_Moca,TruthEars_Zero
```

Legacy links with `models/<brand>/<file>`, `targets/<file>`, or the old ` Target`
suffix still work, including `?share=targets/Shiorin%2520Target` and
`?share=Aria,Shiorin_Target`. Brand-qualified model IDs take precedence over
filename-only matches. Ambiguous filenames are ignored. The app normalizes legacy
links to the current format and removes duplicate selections.

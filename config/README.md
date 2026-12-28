# App configuration

## holidays.json: public holidays in the Calendar

One file decides everything. After a change, run `node scripts/stamp-build.js` and release as usual; the script stops with a message if the file has a mistake.

| To do this | Change |
|---|---|
| Turn the module off | `"enabled": false`: no shading, no key, no text |
| Switch country | `"country": "SG"`, with a matching entry under `countries` |
| Choose states or regions | `"regions": ["SGR", "KUL"]`, or `[]` for national holidays only |
| Add a year | Add its dates to the country's `holidays`. Days without an entry are simply not shaded |

Each holiday has a `date` (YYYY-MM-DD), a `name`, and `where`: `"*"` for national, or region codes with a space between them. Optional: `"lieu": true` for a replacement day, `"moon": true` when the date depends on the moon and may move.

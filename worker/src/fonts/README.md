# The fonts of the API's PDF reports

Inter in two weights, the files of `frontend/src/assets/fonts/` cut to the letters a report can need:
every European Latin alphabet, Greek, Cyrillic, punctuation and the currency signs. 69 kB each instead
of 334. [Inter-OFL.txt](Inter-OFL.txt) is their licence.

To cut them again, with [fonttools](https://github.com/fonttools/fonttools), once for each weight:

```bash
pyftsubset ../../../frontend/src/assets/fonts/Inter-Regular.ttf --output-file=Inter-Regular.ttf \
  --unicodes='U+0020-007E,U+00A0-024F,U+0370-03FF,U+0400-045F,U+0490-0491,U+1E00-1EFF,U+2010-2027,U+202F,U+2030-203A,U+2044,U+20A0-20C0,U+2116,U+2122,U+2190-2193,U+2212,U+FFFD' \
  --layout-features='' --no-hinting --name-IDs='0,1,2,3,4,5,6,13,14' \
  --drop-tables+=GSUB,GPOS,GDEF,STAT,MVAR,gasp
```

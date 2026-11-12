# Maple CSV — fictional quickstart

This is synthetic fixture content, not a real package or live documentation.

Maple CSV accepts local UTF-8 CSV with quoted commas and quoted newlines. It returns rows as strings. It does not read Excel workbooks and provides no hosted upload API.

The fixture recipe submits a local input to `fixture.parse_csv` and checks the exact structured output. Input: `name,note\nAda,"hello, world"\n`. Expected rows: `[["name","note"],["Ada","hello, world"]]`.

A real implementation must supply actual package installation, API, platform and example evidence before claiming real product completion.

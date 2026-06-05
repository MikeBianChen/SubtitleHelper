# English Subtitle Learner

IINA sidebar plugin for English subtitle learning.

## Features

- Read IINA's current enabled external `.srt` subtitle in the sidebar.
- Scroll and click subtitle lines to seek the player.
- Highlight the subtitle line matching the current playback position.
- Click English words to translate them with Google Translate's no-key endpoint.
- Open the plugin vocabulary directory from the sidebar.
- Save vocabulary to `@data/vocabulary.md` as English, Chinese, and example sentences.
- Save favorite subtitle lines to `@data/favorite-lines.md`.
- Highlight saved vocabulary words inside subtitles.
- Optional sentence-end pause modes:
  - pause after each subtitle line until manually resumed
  - pause and automatically resume after a configurable delay multiplier

## Development

Use IINA's bundled plugin tool:

```sh
/Applications/IINA.app/Contents/MacOS/iina-plugin link /Users/mikebian/Desktop/INNACODE/english-subtitle-learner.iinaplugin
```

Then restart IINA or reload plugins from IINA settings.

To package:

```sh
/Applications/IINA.app/Contents/MacOS/iina-plugin pack /Users/mikebian/Desktop/INNACODE/english-subtitle-learner.iinaplugin
```

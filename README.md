# English Subtitle Learner for IINA

IINA sidebar plugin for English subtitle learning.

## Features

- Read the current enabled external English SRT subtitle in IINA.
- Show subtitles in the sidebar with current-line highlighting.
- Click subtitle lines to jump to the matching playback time.
- Hover words to show Chinese translation.
- Click words to pause playback, pronounce the word, translate it, and save it to vocabulary.
- Save or unsave subtitle lines to a separate Markdown file.
- Store vocabulary locally as Markdown in the plugin data folder.
- Highlight saved vocabulary words in subtitles.
- Optional sentence-end pause modes: manual resume or delayed auto-resume.

## Install

Install directly from GitHub in IINA with:

```text
MikeBianChen/SubtitleHelper
```

You can also download `english-subtitle-learner.iinaplugin-0.1.0.iinaplgz` from this repository and open it with IINA.

After installation:

1. Restart IINA if the plugin does not appear immediately.
2. Open a video and enable an external SRT subtitle.
3. Open the sidebar tab named `SubtitleHelper`.

## Files

- `english-subtitle-learner.iinaplugin/`: plugin source.
- `Info.json`, `main.js`, `sidebar/`: root-level copy for direct GitHub install in IINA.
- `english-subtitle-learner.iinaplugin-0.1.0.iinaplgz`: packaged plugin installer.
- Vocabulary is stored in `@data/vocabulary.md`.
- Favorite subtitle lines are stored in `@data/favorite-lines.md`.

## Development

Package with IINA's bundled plugin tool:

```sh
/Applications/IINA.app/Contents/MacOS/iina-plugin pack /Users/mikebian/Desktop/INNACODE/english-subtitle-learner.iinaplugin
```

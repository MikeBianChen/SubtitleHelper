# English Subtitle Learner for IINA

IINA sidebar plugin for English subtitle learning.

## Features

- Read the current enabled external English SRT subtitle in IINA.
- Show subtitles in the sidebar with current-line highlighting.
- Click subtitle lines to jump to the matching playback time.
- Hover words to show Chinese translation.
- Click words to pause playback, pronounce the word, translate it, and save it to vocabulary.
- Store vocabulary locally as Markdown in the plugin data folder.
- Highlight saved vocabulary words in subtitles.
- Optional sentence-end pause modes: manual resume or delayed auto-resume.

## Install

1. Download `english-subtitle-learner.iinaplugin-0.1.0.iinaplgz` from this repository.
2. Double-click the `.iinaplgz` file, or open it with IINA.
3. Restart IINA if the plugin does not appear immediately.
4. In IINA, open a video and enable an external SRT subtitle.
5. Open the sidebar tab named `当前播放：`.

## Files

- `english-subtitle-learner.iinaplugin/`: plugin source.
- `english-subtitle-learner.iinaplugin-0.1.0.iinaplgz`: packaged plugin installer.

## Development

Package with IINA's bundled plugin tool:

```sh
/Applications/IINA.app/Contents/MacOS/iina-plugin pack /Users/mikebian/Desktop/INNACODE/english-subtitle-learner.iinaplugin
```


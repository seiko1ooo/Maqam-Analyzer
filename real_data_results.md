# Real-file evaluation: the 812 "modulation" recordings (v1.10)

**Data.** 812 mp3 files (29 maqamat × 28 targets, every ordered pair), 36 s each: 0:00–0:18 maqam A, 0:18–0:36 maqam B. Labels come from the user's CSV files (maqam and tonic for both halves). All 812 audio files matched a label row, none missing.

**What the audio is.** The pitch is almost perfectly steady (for example 200.1, 350.3, 500.2 cents), so these files are synthetic or sequenced with the same scale table as the app. This measures whether the engine and the table are consistent on clean, long, labelled material. It does **not** show how the app will do on a real singer, an oud with ornaments, or a full band.

## Results (v1.10)
| test | result |
|---|---|
| each 18 s half analysed alone: maqam + tonic top-1 (Hussaini = Muhayyar and Huzam = Rahat al-Arwah counted as one note-set) | 1624 / 1624 (100%) |
| whole 36 s file: first section correct | 98.8% (802 / 812) |
| whole 36 s file: second section correct | 100% |
| whole file: both correct, transition found | 98.5% (800 / 812) |
| transition time: median error | 0.23 s early (detected 17.77 s, truth 18.0 s); all within 7 s, nearly all within 0.3 s |
| per-phrase, context reading | 99.0% right |
| per-phrase, own reading, confident ones | 86.5% right (76% of phrases were confident) |
| extra (false) sections | none: every file gave 1 or 2 sections |

## How v1.10 got there (v1.9 on the same files)
| step | both sections right |
|---|---|
| v1.9 as it was | 71.4% |
| + tonic chosen from the cadences of the whole stretch of phrases with the same note-set | 90.0% |
| + Rahat al-Arwah tonic accepted (it shares Huzam's template but sits on another tonic): a real bug | 95.2% |
| + cut the stretch where cadences move to another tonic, pieces >= 12 s | 98.8% |

## Honest limits
- **Not independent.** I looked at all 812 files while designing the fixes, so the numbers above are development numbers, not a held-out test. `RUN_MIN = 12` (shortest piece for the tonic cut) was picked on these files, where each section is exactly 18 s. With `RUN_MIN = 6` the cut over-fired and accuracy fell to 80%.
- **Remaining 10 errors**: Kurd↔Ajam (same notes, tonic differs), Iraq vs Rast/Hussaini (same notes on another tonic), Rast→Jaharkah (first 11 s read as Iraq). Pitch classes alone cannot separate these, only the cadence can.
- Hussaini/Muhayyar and Huzam/Rahat al-Arwah have identical notes and are shown as a pair; the files cannot tell them apart either.
- The whole-file tonic grid can sit 5 cents off (bin offset). Matching used a 30-cent tolerance.
- Sections shorter than 12 s that change tonic inside the same note-set will not be cut.
- The synthetic suite (`test_validation.js --quick`) was re-run: single-maqam 100%, no new false transitions.

## Reproduce
`real_eval/`: `cache_tracks.js` (mp3→wav 16 kHz mono via ffmpeg, then caches the pitch track), `eval_halves.js` (each half alone), `eval2.js` (whole file; env `RUN_TONIC`, `RUN_SPLIT`, `RUN_MIN`, `RUN_LAST` set the engine parameters). The audio itself is not stored in the project or in the app.

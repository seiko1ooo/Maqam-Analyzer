# Maqam Studio · استوديو المقامات

Load a song, see its **waveform**, and see the **maqam of every musical phrase** on a timeline that follows playback. Click a phrase to jump to it, replay it, loop it, and read its analysis. Arabic and English interface.

**ابدأ بسرعة:** افتح `maqam_app.html` في Chrome أو Edge أو Safari بالضغط المزدوج (لا يحتاج خادمًا ولا إنترنت)، ثم اضغط «اختر ملفًا صوتيًا» أو جرّب أحد العرضين التجريبيين. التحليل كله على جهازك ولا يُرفع شيء. زر «English / العربية» أعلى الصفحة يبدّل اللغة.

## Run it

1. Open **`maqam_app.html`** in a modern browser (single file, works offline, no server).
2. Drop in an mp3 / m4a / wav / flac / ogg / mp4 (anything the browser can decode), or press one of the two **demo** buttons.
3. Press ▶ (or Space) to play/pause. If the browser's normal audio player cannot play your file, the app switches by itself to a Web Audio player and says so; if both fail it shows the error instead of staying silent. Click any phrase (or the waveform / pitch contour) to jump there.

**Recording from the microphone / phone:** press “Record with microphone”, allow access, press “Stop & analyze”. Echo cancellation, noise suppression and auto-gain are switched off so pitch is not distorted. The recording is analysed after you stop (it is not live analysis); nothing is uploaded.

**Important for phones:** browsers expose the microphone only to pages opened from an `https://` address (or `localhost`). A file saved on the phone, or a page opened inside a sandboxed preview (including claude.ai artifact pages, which block the microphone), will not record; the app then says so instead of failing silently. Host `maqam_app.html` (a single static file, no server code) on any https static host such as GitHub Pages, Netlify Drop or Cloudflare Pages and open that link on the phone. Playing and analysing uploaded files works from anywhere.

Optional: add an isolated vocal stem under "Have the isolated vocal stem?" to get separate readings for the voice, the music without singing, and the full mix. The app does **not** separate stems itself (that needs an AI source-separation model, e.g. Demucs, run beforehand).

### Rebuild and test (Node 18+; Chrome only for the UI test)

```
node build_app.js maqam_app.html     # inlines maqam_data.js + maqam_engine.js + maqam_synth.js + app_template.html
node test_validation.js --quick      # synthetic-audio validation (full run ≈ 10 min); writes tables
node ui_test.js maqam_app.html       # headless Chrome: playback, sync, click-to-jump, loop, zoom, language, real MP3 upload
node ui_test_player.js maqam_app.html # real mouse click on ▶ in three cases: normal, play() rejected, play() silently stalled
node ui_test_mic.js maqam_app.html    # microphone button with a fake mic (record, stop, cancel, too short, denied, no MediaRecorder)
```

No package installs are needed: there are no dependencies.

## What you see

| Lane | Meaning |
|---|---|
| Waveform | Whole-song waveform; click to seek. |
| Phrase bar (top) | One continuous bar: each phrase is a coloured block with a white edge at its start and end; rests between phrases are dark grey blocks with their length; a trailing “?” means the phrase is uncertain (the colour is then the best guess, lightly hatched). Time labels sit under the bar. |
| Sections | Context-smoothed reading. **Main** maqam = the one occupying the most time; **↪ modulation** = a different maqam held for several phrases; **passing** (faded, dashed) = short excursion. Dashed vertical lines mark each change. |
| Pitch contour | Detected pitch (cents above the main tonic, folded to one octave) with the main maqam's scale degrees as grid lines. Quarter-tone degrees (…150, 350, 550…) are visible as their own rows. |

The phrase panel shows the independent reading and its alternatives, the context reading, the cadence note (qarar), a pitch-class histogram against the scale degrees (quarter-tone degrees highlighted, off-scale notes flagged), the note table with deviations in cents, and the jins structure.

## How detection works

1. **Pitch.** Audio is decoded to 16 kHz mono. If at least ~35 % of frames have a clear periodic pitch, **YIN** (autocorrelation with cumulative normalisation, parabolic refinement, FFT-based) tracks the voice/instrument every 20 ms. Otherwise a **harmonic-salience** tracker (log-spaced F0 candidates scored by weighted harmonic peaks) follows the dominant melody inside a mix. The framed design (`trackYIN`, `trackHarmonic` work one frame at a time) is what makes a later live mode possible.
2. **Melodic features.** F0 → cents (A4 = 440 Hz). Frames are median-filtered; each gets a *stability weight* (a held note counts fully, a glide between notes almost nothing, so passing slides don't create fake degrees). Per phrase a **pitch-class histogram** (5-cent bins, octave-folded) is built from those weights.
3. **Microtones.** There is no snapping to 12-tone pitches. Templates are Gaussian combs (σ = 18 cents) placed at the maqam's own degrees from the table (150, 350, 550 … cents). The recording's tuning offset (e.g. +14 cents off A440) is estimated from the whole-track fit and all tonic candidates are laid on that grid, 24 per octave. The detected-degree table reports the deviation of each used pitch from the nearest scale degree.
4. **Phrases.** Boundaries are placed at pauses (≥ 0.45 s without pitch) and at energy valleys (≥ 0.2 s, < 40 % of local mean energy). Fragments under 2.5 s are merged into the nearest neighbour; phrases over 14 s are cut at the lowest-energy point near the middle. These are breath/pause phrases, **not** a musicological analysis; in continuous, compressed mixes the segmentation falls back toward the 14 s rule.
5. **Classification.** 27 distinct note-sets (the table's 29 entries, deduplicated by identical degrees; e.g. Muhayyar ≡ Hussaini, Jaharkah ≡ Ajam) × 24 tonics. Each phrase gets a log-likelihood per state.
   - *Independent reading:* best pitch-set group, with a softmax over groups as the heuristic **confidence** (temperature scaled by the amount of stable pitch, so more evidence → more confident). Below 0.5 → **Uncertain**.
   - *Names of identical scales* (Nahawand on C ≡ Ajam on E♭, Kurd on D ≡ Ajam on B♭) cannot be told apart from notes alone; the name is chosen by the cadence note, canonical tonic and context, and a phrase's `nameConf` records how ambiguous that choice was.
   - *Context reading:* Viterbi over phrases with a switch penalty (the "modulation sensitivity" control) and a mild prior toward the whole-track fit; this produces the sections and the main/modulation/passing roles.
6. **Not Western key detection.** Keys come from 12 fixed pitch classes; here every template is built from the maqam table's own cent values, quarter-tones included, and Western key estimation is not used anywhere.

The maqam table (`maqam_data.js`) holds the 24-step scale, 8 base maqamat, 18 branches and the jins patterns produced by `build_data.py` from your Excel file, plus 3 entries marked "added from references" (Nikriz, Nawa Athar, Athar Kurd). `maqam_data.js` was transcribed from that script's output, so if you edit the Excel file, regenerate the data and re-check the file.

## Implemented vs. planned

| Implemented and exercised | Planned (not built) |
|---|---|
| Upload mp3/wav/m4a/flac/ogg/mp4; audio player (play/pause, speed, volume, prev/next phrase, keyboard) | **Live (as-you-play) microphone analysis** (design below). Record-then-analyze is already implemented |
| Waveform, zoomable timeline, playhead synchronised with playback, auto-follow | Validation on real recordings (none were tested) |
| Phrase segmentation, independent per-phrase reading, confidence, explicit *Uncertain* | A learned classifier trained on labelled real recordings |
| Sections with main / modulation / passing roles and change markers | Built-in source separation (voice vs. instruments) |
| Click a section/phrase to jump; replay and loop a phrase; per-phrase analysis panel | Real maqam training data covering regional intonation variants |
| Arabic/English UI (RTL page, LTR timeline) | Musicological phrase boundaries (cadence-driven, not just pauses) |
| Synthetic demos with a *known-truth* lane; seeded generator for tests | Jins-level (tetrachord) modulation reporting inside a phrase |
| Validation harness and headless-browser UI test (`ui_test.js`: 21 checks pass) | Export (JSON / subtitles / MIDI) |

### Live analysis while recording: how it would plug in

The engine is already frame-oriented: a tracker consumes a sliding window and returns `(f0, confidence, rms)` per 20 ms hop. A live mode needs only (a) an `AudioWorklet` that feeds 16 kHz blocks into a ring buffer and runs the same tracker, (b) incremental phrase closing when a pause or valley is detected, running `summarize` logic on that phrase's histogram, and (c) a rolling histogram of the last ~20 s for the context reading, with Viterbi limited to a short lookback. The tracker choice (YIN vs. harmonic) must then be re-decided from a running estimate of the clear-pitch fraction, and a phrase's first reading should be shown as provisional until the pause. Expect more "Uncertain" labels early in each phrase.

## Validation — what was actually measured

Full tables: **`validation_results.md`**. All audio there is **synthetic** (a modelled singer built from the same maqam tables the classifier uses), so it checks the pipeline and its degradation, not real-world accuracy.

| Synthetic condition (108 recordings each) | Whole-track note-set top-1 | Phrases labelled confident | Accuracy of confident phrases | Context-reading phrase accuracy |
|---|---|---|---|---|
| clean voice | 100 % | 42 % | 95 % | 100 % |
| sloppy intonation (±25 c) | 100 % | 36 % | 82 % | 98 % |
| out-of-scale grace notes | 100 % | 45 % | 96 % | 100 % |
| drone / noise | 100 % | 43 % | 94 % | 100 % |
| band + reverb | 100 % | 41 % | 98 % | 100 % |
| 12-TET keyboard doubling the voice | 100 % | 43 % | 94 % | 100 % |
| instrument louder than voice | 99 % | 38 % | 94 % | 99 % |

- Pitch tracking: median error 4–6 cents against the known contour (the synthetic singer itself wanders ~10 cents).
- Confidence is informative but heuristic: pooled over all conditions, phrases reported at 90–100 % were right 99 % of the time, at 50–70 % about 82 %, at 0–30 % about 27 %. About 60 % of phrases come out *Uncertain*, which is the intended behaviour for short phrases that use few degrees.
- Modulating pieces (3–4 sections): clean voice found 100 % of the true transitions (median boundary error 0.5 s, 1 false transition in 16 pieces). With instruments it degraded: 92–95 % found, 3–8 false transitions in 16 pieces, and with the tempered keyboard only 75 % of pieces got the main maqam right.

### Known limitations

- **No real recordings were tested.** Real voices, ornamentation (ʿurab), room sound and regional intonation will cost accuracy by an unknown amount. Do not quote the table above as "accuracy".
- The **dense-mix tracker** (harmonic salience) was never triggered in validation; treat it as untested. With heavy accompaniment, expect the "Clear pitch in X of Y" line and the weak-ranking warning to appear.
- **Tempered or fixed-pitch instruments** and reverb blur quarter-tones; choirs and several simultaneous singers break the single-melody assumption.
- **Near-identical maqamat** are separated by one degree (Saba vs. Saba Zamzam: 150 vs. 100 cents; Hijaz vs. Hijaz Kar; Nawa Athar vs. Athar Kurd; Rast vs. Mahur). A phrase that never uses that degree cannot be classified correctly, and the likelihood model treats an *absent* degree as mild evidence for the template without it, so a few confident mistakes occur at 60–85 % reported confidence.
- **Same notes, different names** (Nahawand/Ajam, Kurd/Ajam) rely on the cadence note; on a phrase that does not end clearly the name is a guess.
- The whole-track ranking pools every note, so it can disagree with the main maqam when the piece modulates; the UI says so and leads with the time-weighted main maqam.
- Phrase boundaries follow pauses and energy, not musical cadence.

## Demo audio and legality

The two demos are **generated in the browser** (a seeded synthetic voice, optionally with drone/instrument/percussion/reverb) and contain no recorded or copyrighted music. Their phrase boundaries and maqamat are known, so the timeline shows a "Known truth" lane and each phrase panel says whether the reading matched. Add your own recordings only if you have the right to use them; analysis never leaves your device.

## Files

| File | Role |
|---|---|
| `maqam_app.html` | The finished single-file app (built). |
| `app_template.html`, `build_app.js` | UI source and the build script. |
| `maqam_engine.js` | Pitch trackers, phrases, classifier, sections (browser + Node). |
| `maqam_data.js` | Scale, maqamat, branches, jins patterns, English names. |
| `maqam_synth.js` | Seeded synthetic-audio generator with known truth. |
| `test_validation.js`, `validation_results.md` | Synthetic validation harness and its results. |
| `ui_test.js`, `ui_test_player.js`, `ui_test_mic.js` | Headless-Chrome end-to-end UI tests (▶ button + playback fallback; microphone recording with a fake mic, plus the non-https message tested on a real plain-http origin). |
| `build_data.py` | Builds the data tables from the Excel file. |
| `maqam_analyzer.py` | Earlier Python command-line analyzer (kept; uses 11 hand-written templates, not the Excel table). |


## Melody change inside a phrase (no pause)

If a phrase has no pause but its notes move to another maqam, the engine looks for one cut (at most two per phrase, each part at least 2 s) where two separate readings fit the notes clearly better than one reading, and the two readings name different note sets. The bar then draws the phrase as two blocks, each with its own colour and white start/end edge; the panel says where the change happens. The Sections row is unchanged. Defaults were made stricter (each part ≥ 3 s, fit gain ≥ 28) after a report of one phrase being read as two maqamat; a switch “Split a phrase when the maqam changes inside it” turns it off. Synthetic check (`maqam_synth.js` option `joined`): in 24 pairs of maqamat joined without a pause, 6 were split (median cut error 0.49 s, worst 1.4 s); 0 false splits in 120 single-maqam phrases. Real recordings may behave differently. Pairs that share most notes are not split, and a part's name can be uncertain (shown with “?”). Not validated on real recordings. UI test: `ui_test_split.js`.

## Reading aid: names row, main-maqam title, unsure phrases

A “Maqam name” row sits above the phrase bar: each block's maqam name is written in full (overlapping names drop to a second line), so you do not need to scroll down to the phrase table. A title under the timeline states the main maqam of the piece. The option “Unsure phrases take the main maqam” (on by default) draws a phrase whose own reading is below 50 % in the context maqam (or the main maqam for a part of a split phrase), hatched and marked “?”; its own best guess stays in the tooltip and the phrase panel. Turn the option off to colour such phrases by their own best guess. This is an assumption for display, not evidence: a real modulation inside an unsure phrase will be hidden by it.

## Navigation, bar and panel (latest)

- The phrase bar is colours only; the maqam name of the block that is playing is shown next to the play button (“Now”), and every block's name is in its tooltip and in the phrase table. (A per-block “Maqam name” row above the bar was tried and removed: too cluttered.)
- The old “phrase read on its own” column/block was removed from the table and the panel (the engine still computes it; it decides which phrases are drawn hatched with “?”, and the split-phrase note). The panel shows the phrase's maqam (context reading).
- Previous / Next / click / loop work on bar blocks (a phrase, or each part of a phrase that changes maqam). Playback starts ~0.08 s before the first note and runs until the cadence note has died away (up to 0.35 s, never into the next block). Previous goes to the previous block if you are within 0.8 s of the current block's start, otherwise it restarts the current block; Next from inside a rest goes to the following block. Tested in `ui_test_split.js`.

## Show / hide sections

Under the file tabs, “Show / hide sections” lists 12 parts of the results page (summary, phrase bar, time ruler, sections row, waveform, pitch contour, colour legend, main-maqam title, phrase analysis, section cards, phrase table; plus the known-truth row in the demo). Unticked parts are hidden with CSS only (analysis is not re-run), “Show all” restores them, and the choice is remembered in the browser (`localStorage`). The player controls stay visible. Tested in `ui_test_split.js`.

## Confidence column (phrase table)

“All phrases” has a **Confidence** column: a percentage, a small bar and a word (High ≥ 75 %, Medium 50–75 %, Low < 50 %) per phrase. It is the share of evidence the notes of that phrase give to the listed maqam (the context reading) versus all other note sets, from the same heuristic score as the phrase's “uncertain” flag (`ctx.conf` in the engine). It is **not a calibrated probability**: in the synthetic validation, only phrases above ~50 % were reliably right (~94–98 %). A phrase with too few stable notes shows “Not enough notes”.

## Credit and optional visit counter

A “by Ahmed El-Sayed Ali” line sits at the bottom of the page. Counting visitors is **off** by default (`GOATCOUNTER_CODE = ""` in `app_template.html`). To count visits and installs, create a free GoatCounter site, put its code in that constant and rebuild; the page then shows a note that counting is anonymous. GoatCounter shows counts, pages, countries and browsers, not names or personal details. The app deliberately does not collect names or personal information about visitors.

## Version history (shown at the bottom of the page: tap the version line)

| Version | What changed |
|---|---|
| 1.0 | First version: audio upload, waveform + timeline, per-phrase maqam analysis, main maqam and modulations, demo |
| 1.1 | Play-button fix (fallback player) |
| 1.2 | New bar look: continuous blocks, visible rests, white phrase edges |
| 1.3 | In-page microphone recording |
| 1.4 | Split a phrase when the maqam changes inside it |
| 1.5 | Main-maqam title; unsure phrases take the main maqam |
| 1.6 | GitHub Pages build, installable as an app |
| 1.7 | Block/cadence navigation, colour-only bar, removed per-phrase solo reading |
| 1.8 | Show/hide sections and Confidence column |
| 1.9 | Version number, light/dark display, credit line |

Update `VERSION`, `VDATE` and `VLOG` in `app_template.html` for each new release.

## Light / dark display

The button next to the language button switches between dark (default) and light. The choice is remembered in the browser; `?theme=light|dark` in the URL forces one for that visit. The timeline canvases, SVG note charts and bar colours are redrawn on switch. Tested in `ui_test_split.js` (the player test was also made robust: it now waits for the fallback instead of a fixed delay).

## Tuned on real labelled files (v1.10)
The 812 modulation files (36 s each, two maqamat per file) were used to measure and tune the engine. Result and limits in `real_data_results.md`. New engine parameters: `RUN_TONIC` (tonic chosen from the cadences of consecutive phrases sharing a note-set), `RUN_LAST` (extra weight of the last cadence), `RUN_SPLIT` and `RUN_MIN` (cut where cadences move to another tonic, pieces of at least 12 s). Rahat al-Arwah now accepts its own tonic. The files are not embedded in the app.

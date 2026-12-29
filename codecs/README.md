# H.264 and AAC in the Flatpak

Potoo may not hand out an H.264 decoder. Flatpak already has one on the computer: `org.freedesktop.Platform.codecs-extra`, a part of the runtime that is installed along with it. Potoo uses that one.

Chromium needs its own, newer version of FFmpeg, so the FFmpeg of the runtime can't simply take its place. Two small pieces connect them:

- `libavcodec_potoo.c` is built into Chromium's `libffmpeg.so` (with `tools/cef-patches/ffmpeg-runtime-decoder.patch`). To Chromium it looks like two more decoders, `h264` and `aac`. It hands the data on.
- `bridge.c` becomes `libpotoo-codecs.so`, built in the Flatpak against the FFmpeg of the runtime. It does the decoding with that and hands back the pictures and the sound.
- `potoo_codecs.h` is the border between the two. It has only plain types, because both sides know different versions of FFmpeg.

Without `codecs-extra` Potoo still works, but without H.264 and AAC.

Page processes may not open files, so they load the bridge at their start, before the sandbox is up. That costs about 0.7 MB for each of them.

A new runtime version (`runtime-version` in `flatpak/io.github.lamahrr.Potoo.yml`) can bring a new major version of FFmpeg. The bridge is built in the Flatpak, so building it again is enough.

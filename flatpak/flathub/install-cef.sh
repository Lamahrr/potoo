#!/bin/bash -ex
# Puts the built CEF into /app/lib/cef-sdk, laid out like the CEF the cef crate downloads by itself
# (Release and Resources flattened, archive.json), so Potoo builds against it without the internet.
# make_distrib.py looks for the build where automate-git.py puts it
ln -sfn Release out/Release_GN_x64
rm -rf distrib
python3 cef/tools/make_distrib.py --output-dir="$PWD/distrib" --ninja-build --x64-build --minimal \
    --no-archive --no-docs --no-symbols --no-format --distrib-subdir=potoo
sdk=${CEF_SDK:-/app/lib/cef-sdk}
from=$(ls -d distrib/potoo*)
mkdir -p $sdk
cp -r "$from"/{include,cmake,libcef_dll,CMakeLists.txt} $sdk/
cp -r "$from"/Release/. "$from"/Resources/. $sdk/
version=$(python3 -c 'import sys; sys.path.insert(0, "cef/tools"); import cef_version; print(cef_version.VersionFormatter(".").get_version_string())')
printf '{"type": "minimal", "name": "cef_binary_%s_linux64_minimal.tar.bz2", "sha1": ""}\n' "$version" > $sdk/archive.json
# Without H.264, for the program; the one with H.264 for the extension io.github.lamahrr.Potoo.Codecs
install -m755 out/ReleaseFree/libffmpeg.so $sdk/libffmpeg-frei.so
install -m755 out/Release/libffmpeg.so $sdk/libffmpeg.so

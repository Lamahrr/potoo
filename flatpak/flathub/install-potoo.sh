#!/bin/bash -ex
# Puts Potoo together in /app/potoo, like tools/build.sh does in dist/. Runs in the project folder.
cef=/app/lib/cef-sdk app=/app/potoo
mkdir -p $app/locales $app/ui
strip --strip-debug -o $app/libcef.so $cef/libcef.so
cp $cef/{libvk_swiftshader.so,libvulkan.so.1,icudtl.dat,v8_context_snapshot.bin,vk_swiftshader_icd.json,*.pak} $app/
cp $cef/locales/*.pak $app/locales/
install -m755 $cef/libffmpeg-frei.so $app/libffmpeg.so
# Becomes the extension io.github.lamahrr.Potoo.Codecs (bundle: true in the manifest)
install -Dm755 $cef/libffmpeg.so $app/codecs/lib/libffmpeg.so
python3 tools/eigenes-logo.py $app
cp ui/* $app/ui/
install -m755 target/release/potoo-browser $app/potoo-browser

install -Dm755 flatpak/potoo.sh /app/bin/potoo
install -Dm644 tools/potoo.svg /app/share/icons/hicolor/scalable/apps/io.github.lamahrr.Potoo.svg
install -Dm644 flatpak/potoo.desktop /app/share/applications/io.github.lamahrr.Potoo.desktop
install -Dm644 flatpak/potoo.metainfo.xml /app/share/metainfo/io.github.lamahrr.Potoo.metainfo.xml

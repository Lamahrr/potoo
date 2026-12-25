#!/bin/bash -ex
# Prepares the Chromium archive with CEF in it for the build, like Flathub's Chromium (build-aux/bootstrap.sh),
# without the internet. Runs in the Chromium source folder.
unset CFLAGS CXXFLAGS LDFLAGS

# CEF's own changes to Chromium; the version comes from the manifest (cef-ohne-git.py)
python3 cef-ohne-git.py cef
(cd cef && python3 tools/version_manager.py -u --fast-check && python3 tools/patcher.py)
# What Flathub's Chromium needs of its changes (patches/)
for patch in potoo-patches/*.patch; do patch -p1 < "$patch"; done
# Potoo's own changes (tools/cef-patches): its tabs are real Chrome tabs
(cd cef && patch -p1 < ../potoo-cef-patches/cef-views-tabbed.patch)
patch -p1 < potoo-cef-patches/chromium-views-tabbed.patch

mkdir -p third_party/node/linux
ln -sfn /usr/lib/sdk/node24 third_party/node/linux/node-linux-x64
rm -rf third_party/jdk/current && ln -s /usr/lib/sdk/openjdk21 third_party/jdk/current
ln -sf /usr/bin/ninja third_party/ninja
mkdir -p third_party/gperf/cipd/bin && ln -sf /usr/bin/gperf third_party/gperf/cipd/bin/
install -D third_party/rust-toolchain/lib/libclang.so -t third_party/llvm-libclang/lib/

# GN would download Chromium's LLVM, it is already in place
llvm=$PWD/third_party/llvm-build/Release+Asserts/bin
export CC=$llvm/clang CXX=$llvm/clang++ AR=$llvm/llvm-ar

# CEF's settings (tools/gn_args.py, as in our own build) and Flathub's
args='
    use_sysroot=false
    use_lld=true
    symbol_level=0
    blink_symbol_level=0
    use_pulseaudio=true
    clang_use_chrome_plugins=false
    is_official_build=true
    is_debug=false
    is_component_build=false
    treat_warnings_as_errors=false
    proprietary_codecs=true
    ffmpeg_branding="Chrome"
    is_component_ffmpeg=true
    use_vaapi=true
    use_kerberos=false
    enable_widevine=true
    rtc_use_pipewire=true
    rtc_link_pipewire=true
    disable_fieldtrial_testing_config=true
    use_system_libwayland=false
    use_system_libffi=true
    use_qt5=false
    use_qt6=false
    enable_remoting=false
    chrome_pgo_phase=0
    use_clang_modules=false
    blink_heap_inside_shared_library=true
    enable_background_mode=false
    enable_backup_ref_ptr_support=false
    enable_downgrade_processing=false
    enable_linux_installer=false
    enable_precompiled_headers=false
    enable_resource_allowlist_generation=false
    forbid_non_component_debug_builds=false
    optimize_webui=true
    use_partition_alloc_as_malloc=false
'
tools/gn/bootstrap/bootstrap.py -v --no-clean --gn-gen-args="$args"
mkdir -p out/ReleaseFree
cp out/Release{,Free}/args.gn
echo -e 'proprietary_codecs = false\nffmpeg_branding = "Chromium"' >> out/ReleaseFree/args.gn
out/Release/gn gen out/ReleaseFree

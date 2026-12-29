#!/bin/bash
# Tests the installed Flatpak on an invisible screen with a throwaway profile: does it play H.264 and AAC
# with the decoders of the runtime (codecs/), and is the sandbox up? A Potoo in use is not touched.
cd "$(dirname "$0")/.." || exit 1
vid=$PWD/target/codecs/vid data=$PWD/target/flatpak-test port=9432 display=152 http=9442
mkdir -p "$vid"; rm -rf "$data"; mkdir -p "$data/potoo-browser-neu"
echo '{"version":1,"on":true,"block":["spam.example.net"]}' > "$data/potoo-browser-neu/search-filter.json"
make_video() {   # name size rate profile b-frames audio-rate channels movflags
    [ -s "$vid/$1" ] || ffmpeg -nostdin -v error -y -f lavfi -i "testsrc2=s=$2:r=$3:d=12" -f lavfi -i "sine=440:d=12:r=$6" -ac "$7" \
        -c:v libx264 -preset veryfast -profile:v "$4" -bf "$5" -pix_fmt yuv420p -c:a aac -movflags "$8" "$vid/$1"
}
make_video hd60.mp4 1920x1080 60 high 2 48000 2 faststart
make_video odd.mp4 638x358 30 main 2 44100 1 faststart
make_video base.mp4 1280x720 30 baseline 0 48000 2 faststart
make_video frag.mp4 1280x720 30 high 2 48000 6 frag_keyframe+empty_moov+default_base_moof
[ -s "$vid/he.m4a" ] || ffmpeg -nostdin -v error -y -f lavfi -i "sine=440:d=12:r=44100" -ac 2 -c:a libfdk_aac -profile:a aac_he -b:a 48k "$vid/he.m4a"
echo '<title>V</title><video id=v></video>' > "$vid/index.html"
distrobox enter browserdev -- Xvfb :$display -screen 0 1280x900x24 >/dev/null 2>&1 </dev/null &
python3 -I tools/teilabruf.py $http "$vid" & server=$!
sleep 2
# Flatpak passes on the screen of whoever calls it. With --env=DISPLAY the window came up on the user's own one.
env -u WAYLAND_DISPLAY DISPLAY=:$display flatpak run --user --branch="${BRANCH:-master}" --no-documents-portal --nosocket=wayland --nosocket=pulseaudio --socket=x11 \
    --filesystem="$data" --command=sh io.github.lamahrr.Potoo \
    -c "XDG_DATA_HOME='$data' exec /app/bin/potoo --ozone-platform=x11 --remote-debugging-port=$port about:blank" > target/flatpak-test.log 2>&1 </dev/null &
for _ in $(seq 40); do window=$(distrobox enter browserdev -- env DISPLAY=:$display xdotool search --name . </dev/null 2>/dev/null); [ -n "$window" ] && break; sleep .5; done
[ -n "$window" ] && echo "ok     the window is on the invisible screen" || { echo "FAILED the window is not on the invisible screen"; missing=1; }
distrobox enter browserdev -- timeout 100 node tools/flatpak-test.mjs $port $http "$data" </dev/null; result=$?
pkill -f -- "--remote-debugging-port=$port "; kill $server; pkill -f "Xvfb :$display "
exit $((result + ${missing:-0}))

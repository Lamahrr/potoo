//! How long the blocker takes for one request, on one thread, with the real lists.
//! cargo run --release -p potoo-shields --example speed -- target/smoke
use potoo_shields::{Shields, Verdict};
use std::time::Instant;

const REQUESTS: [(&str, &str, &str); 16] = [
    ("https://securepubads.g.doubleclick.net/tag/js/gpt.js", "https://news.example/", "script"),
    ("https://www.google-analytics.com/analytics.js", "https://news.example/", "script"),
    ("https://static.criteo.net/js/ld/ld.js", "https://shop.example/", "script"),
    ("https://cdn.taboola.com/libtrc/x/loader.js", "https://news.example/", "script"),
    ("https://connect.facebook.net/en_US/fbevents.js", "https://shop.example/", "script"),
    ("https://code.jquery.com/jquery-3.7.1.min.js", "https://news.example/", "script"),
    ("https://upload.wikimedia.org/wikipedia/commons/a/a1/bird.jpg", "https://en.wikipedia.org/", "image"),
    ("https://github.githubassets.com/assets/app.js", "https://github.com/", "script"),
    ("https://www.youtube.com/s/player/x/base.js", "https://www.youtube.com/", "script"),
    ("https://fonts.gstatic.com/s/nunito/v26/a.woff2", "https://blog.example/", "font"),
    ("https://cdn.jsdelivr.net/npm/vue@3/dist/vue.global.js", "https://blog.example/", "script"),
    ("https://news.example/static/css/main.css", "https://news.example/", "stylesheet"),
    ("https://news.example/api/v2/articles", "https://news.example/", "xmlhttprequest"),
    ("https://images.shop.example/products/4711/large.webp", "https://shop.example/", "image"),
    ("https://i.ytimg.com/vi/abc/hqdefault.jpg", "https://www.youtube.com/", "image"),
    ("https://player.example/video/seg-0001.m4s", "https://video.example/", "media"),
];

fn main() {
    let dir = std::env::args().nth(1).expect("data folder with engine.dat");
    let data = std::fs::read(format!("{dir}/engine.dat")).expect("engine.dat");
    let mut loads: Vec<f64> = (0..15)
        .map(|_| {
            let start = Instant::now();
            std::hint::black_box(Shields::from_compiled(&data).expect("engine"));
            start.elapsed().as_secs_f64() * 1e3
        })
        .collect();
    loads.sort_by(f64::total_cmp);
    let shields = Shields::from_compiled(&data).expect("engine");
    let (mut times, mut blocked) = (Vec::new(), 0);
    // A new address every time, so nothing can be remembered.
    for round in 0..12_000 {
        for (url, source, kind) in REQUESTS {
            let url = format!("{url}?v={round}");
            let start = Instant::now();
            let verdict = shields.check(&url, source, kind, "get");
            times.push(start.elapsed().as_secs_f64() * 1e6);
            blocked += usize::from(!matches!(verdict, Verdict::Allow));
        }
    }
    let count = times.len();
    let mean = times.iter().sum::<f64>() / count as f64;
    times.sort_by(f64::total_cmp);
    println!("engine loaded in {:.1} ms (median of {})", loads[loads.len() / 2], loads.len());
    println!("{count} requests, {blocked} not simply allowed");
    println!("per request: mean {mean:.1} µs, median {:.1} µs, 99% under {:.1} µs", times[count / 2], times[count * 99 / 100]);
}

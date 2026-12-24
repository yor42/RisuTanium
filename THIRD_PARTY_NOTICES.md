# Third-party notices

## @panpka/rapidcbs 0.3.2

- The default CBS engine. The wasm ships with the app and loads at startup; the Use legacy CBS parser setting turns rendering with it off.
- License: GPL-3.0-or-later.
- Copyright holder: not stated by the project. The author named in the source repository (`authors` in its Cargo.toml) and the npm publisher is panpka; neither the repository nor the package carries a copyright notice line, and its LICENSE.txt is the unmodified GPL text.
- `rcbs.wasm` and the JavaScript glue ship unmodified from the npm package.
- License text: `RAPIDCBS-LICENSE.txt`, next to this file in every build. This application's own LICENSE is GPL-3.0 as well.
- Source: `rapidcbs-0.3.2-source.zip`, in the folder `third_party/rapidcbs` of the RisuTanium repository (https://github.com/yor42/RisuTanium) at the commit this build was made from. Each published release that ships this package also has the file attached (https://github.com/yor42/RisuTanium/releases). It holds the complete upstream source of version 0.3.2 and the Rust crates used to compile the wasm.
- Rust crates compiled into the wasm, besides the Rust standard library: memchr 2.8.4 (Unlicense OR MIT), rustc-hash 2.1.5 (Apache-2.0 OR MIT), ryu-js 1.0.4 (Apache-2.0 OR BSL-1.0), thiserror 2.0.21 (MIT OR Apache-2.0). Their license files are in the `.crate` files inside that archive.
- Upstream: https://github.com/panpka/rapidcbs (package directory `pkgs/risu-sdk`). Version 0.3.2 is tag `v0.3.2`, commit c366d2839b00ada0d413c44c108cab45a274e377 ("chore: release v0.3.2"), the same commit as the `gitHead` in the npm metadata.

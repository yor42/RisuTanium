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

## Adobe character maps (from pdfjs-dist 4.10.38)

- The `.bcmap` files that map the character codes of Chinese, Japanese and Korean PDFs. They ship unmodified from the npm package and are loaded only when a PDF needs one.
- License:

```text
Copyright 1990-2009 Adobe Systems Incorporated.
All rights reserved.

Redistribution and use in source and binary forms, with or
without modification, are permitted provided that the
following conditions are met:

Redistributions of source code must retain the above
copyright notice, this list of conditions and the following
disclaimer.

Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following
disclaimer in the documentation and/or other materials
provided with the distribution.

Neither the name of Adobe Systems Incorporated nor the names
of its contributors may be used to endorse or promote
products derived from this software without specific prior
written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND
CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT
NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION)
HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR
OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

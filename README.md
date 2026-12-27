# RisuTanium (a fork of RisuAI)

Originally a few small data-hardening fixes. I admit that things have escalated.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/logo_wordmark_bright.svg">
  <img alt="RisuTanium" src="public/logo_wordmark_dark.svg" width="400">
</picture>

[![Svelte](https://img.shields.io/badge/svelte-5-red?logo=svelte)](https://svelte.dev/) [![Typescript](https://img.shields.io/badge/typescript-5.9-blue?logo=typescript)](https://www.typescriptlang.org/) [![Tauri](https://img.shields.io/badge/tauri-2-%2324C8D8?logo=tauri)](https://tauri.app/) [![Vite](https://img.shields.io/badge/vite-8-%23646CFF?logo=vite)](https://vite.dev/) [![Tailwind CSS](https://img.shields.io/badge/tailwindcss-4-%2306B6D4?logo=tailwindcss)](https://tailwindcss.com/)

RisuTanium (also written Risutanium, Risu-Tan or RT) is a fork of [RisuAI](https://github.com/kwaroran/RisuAI), an AI character-chat app for desktop, web and self-hosting. We call it **upstream** below, mostly because "the application from which this increasingly ambitious situation originated" is too long.

The original mission was modest: stop losing data, make storage less fragile, and improve a few things along the way. Keeping upstream characters, modules, presets, `.bin` backups and plugins compatible remains a priority. The mission, meanwhile, has developed a worrying number of sub-missions.

> **Status: experimental, but there is now something to download.** Expect unfinished edges, and keep a `.bin` or `.rtb` backup of anything you care about. Especially anything you *really* care about. This is not a promise of safety just because the project is about safety. See [Get it](#get-it).

## How did we get here?

The maintainer had roughly **350 MB of application data** and **40 GB of assets**. The existing storage model was not especially thrilled about those numbers, and a browser-based workaround was an awkward home for tens of gigabytes of data on Android. It turns out Chrome and Firefox are not very happy when single page hosts 40gb of data.

The plan was to harden storage and get a native Android build working. Then it turned out that fixing storage properly involved rather more than changing a few settings. And since much of the engine might be reusable for other things, the project is also growing beyond roleplay. I am fully aware that this is how scope creep works, but hey, more cool stuffs. for free.

RisuAI itself is the result of years of work by a small number of contributors and a heavily burdened maintainer. This fork is not an invitation to dunk on them. Shipping and maintaining an app *and* the services around it is a lot of work, especially when done largely for free. Our different priorities, intrusive architectural changes and AI-assisted workflow made a separate fork a better fit than handing upstream an enormous PR to review.

### Where this is heading (not a feature-completion checklist)

The longer-term vision has three modes:

- **RP:** Character-driven roleplay and storytelling, in the neighborhood of what RisuAI already does.
- **Hybrid:** An assistant with a persona; useful when you want both a task done and a personality attached to it. or have your waifu crunching with you. Live2D or Holographic display not included.
- **Utility:** A task-oriented assistant with specialized modules, because apparently an AI chat frontend wasn't a large enough project.

**All three can be used today in the desktop and Android apps, but Hybrid and Utility are young.** On a self-hosted Node server only their scheduled runs need a paired [schedule runner](server/node/readme.md#schedule-runner-supervisor); in Docker, use [the runner compose file](server/node/readme.md#docker-runner) for those, not the default image. Assistants with their own memory and scheduled messages came with 0.1.4. The feature list below describes the Risu-derived part; see the [wiki](docs/wiki/Home.md) for [Utility mode](docs/wiki/Utility-Mode.md) and the rest before assuming that something works.

## Features

The existing engine already does quite a lot. This list is about the Risu-derived feature set only.

- Many AI providers: OpenAI, Anthropic (Claude), Google (Gemini) and Vertex AI, Mistral, Cohere, NovelAI, NovelList, DeepSeek, DeepInfra, NanoGPT, AWS (Bedrock), AI Horde, Ollama, WebLLM (runs the model in your browser), OpenRouter and Ooba (Text Generation WebUI). Plugins can add more.
- Emotion Images: The app shows the character image that matches the current expression.
- Additional Assets: You can embed images, audio and video in a character. The app shows them in the chat or as the background.
- Group Chats: You can put many characters in one chat.
- Plugins: Plugins add features and providers. You can share them.
- Scripting: Regex scripts, trigger scripts, Lua scripting and modules.
- Translators: The app can translate your input and the replies automatically.
- Lorebook: Also called world info or memory book. It gives a character more to remember.
- UI modes: Standard Risu, Waifulike, Mobile Chat, CardBoard and Custom HTML. Each mode has color schemes.
- Prompting: You can change the prompt order, and you can use conditions and variables.
- TTS (text to speech): The app reads the output text aloud.
- Long-term memory: HypaMemory V2 and V3, SupaMemory and Hanurai Memory.

## What's different from upstream

The list of differences grew long, so it now lives on its own wiki page: [What changed from upstream RisuAI](docs/wiki/Changes-from-upstream.md). To move your data, start with [Migrating from upstream](docs/wiki/Migrating-from-upstream.md).

## Get it

The [releases page](https://github.com/yor42/RisuTanium/releases) has every build. The version is part of each file name. These are the files you want:

| File | What it is |
|---|---|
| `RisuTanium_<version>_android-universal.apk` | Android, one APK for every phone CPU. |
| `RisuTanium_<version>_x64-setup.exe`, `RisuTanium_<version>_arm64-setup.exe` | Windows installer for Intel/AMD and for Arm. |
| `RisuTanium_<version>_x64.dmg`, `RisuTanium_<version>_aarch64.dmg` | macOS for Intel and for Apple silicon. |
| `.AppImage` (`amd64`, `aarch64`), `.deb` (`amd64`, `arm64`), `.rpm` (`x86_64`, `aarch64`) | Linux. Pick the file for your architecture. |

The other files are not for you to open. The `.sig` files, `latest.json`, `latest-android.json` and the macOS `.app.tar.gz` files are what the in-app updater reads (the `.app.tar.gz` role is inferred from the updater setup, not checked), and the `Cargo.lock-*` files are the dependency lock files each build used.

**Back up first.** Make a backup with Settings, Backup & Files before you install a build. See [Backups in the .rtb format](docs/wiki/Encrypted-Backups-rtb.md) for the new format, and [Migrating from upstream](docs/wiki/Migrating-from-upstream.md) if your data is in RisuAI.

- **Android.** Install the APK; Android may ask you to allow installs from your browser or file manager. From 0.1.1 on, every build is signed with the same key, so a newer build installs over an older one and keeps your data. The build of the earlier, unreleased phone MVP used another key and cannot be updated in place. If you have it, make a backup, uninstall it, install 0.1.1 or newer and restore the backup.
- **Windows.** The installer is not signed, so SmartScreen warns about an unknown publisher. Choose "More info", then "Run anyway".
- **macOS.** The app is not signed or notarised. Right-click the app, choose Open, and confirm.
- **Linux, macOS and Arm.** The Linux packages and the macOS and Arm builds were built, but the 0.1.1 release notes say they were not run on real hardware. Expect surprises and tell us about them.
- **Updates.** The desktop app checks for a newer signed release once at start and offers it. The Android app has an update check too. Both were run once against the real published 0.1.2 release, updating from 0.1.1: on an Android phone (Note 9) and on Windows 11 x64, with the app's data unchanged afterwards. That was one run per platform with synthetic data. The desktop check had no screen census of the app before the update, only a count of the profile files. The Fold 7 update, macOS, Arm, Linux and a metered connection were not tested.
- **Docker.** The image is `ghcr.io/yor42/risutanium`, for `linux/amd64` and `linux/arm64`. The tags are `latest` and one per release (`v<version>`). To start it by hand (this command is derived from the `Dockerfile` and `docker-compose.yml`; nobody ran it for this README):

  ```
  docker run -d --name risutanium -p 6001:6001 -v risutanium-save:/app/save ghcr.io/yor42/risutanium:latest
  ```

  Then open `http://localhost:6001`. For other devices, see [Opening the Node server from another device](#opening-the-node-server-from-another-device).

## Development process

This project is developed with extensive AI assistance and two poor Galaxy Note 9s with cracked screens, because apparently ADB doesn't care about broken glass.

The AI writes code. Other AI models review the code. Sometimes they disagree. Occasionally, all of them are wrong. Sometimes the human is wrong, too.

The maintainer, who is not particularly fond of TypeScript or Rust, then tries their best to figure out which answer is least likely to delete 350 MB of irreplaceable yet deeply cringe roleplay/fanfic history that they honestly wouldn't wish upon anyone else.

This process is repeated until morale improves or Gate 2 Claude Opus says **APPROVE**.

Approval is not a guarantee that a feature has been tested. That's why this README keeps calling out the difference.

## Privacy, security, and other regrettable decisions

**Backups contain things that matter.** Your `.bin` archives may include chats, assets, and sensitive credentials such as API keys. The current upstream-compatible `.bin` format should **not** be treated as a secure encrypted vault. Protect copies of it accordingly.

**Encrypted backups (`.rtb`, shipped in 0.1.1):** The RisuTanium-specific backup format can be sealed with a password. The password choice is in the new Settings screen ("New Settings screen (preview)", off by default); the classic Backup & Files page makes a `.rtb` without a password. The writer uses AES-256-GCM, and the key comes from your password through Argon2id. Only RisuTanium can restore a `.rtb`. See [Backups in the .rtb format](docs/wiki/Encrypted-Backups-rtb.md). Because the government uses strong cryptography to protect classified material, and apparently your fanfiction deserves a fighting chance too. The actual security guarantees depend on the implementation and testing, not on the number 256.

**Lost your encrypted-backup password?** Congratulations. The encryption is working exactly as intended. Your data is now safe from unauthorized access, including yours.

The format has no password recovery, master key or maintainer backdoor. Use a password manager. Preferably a good one. The actual security guarantees still depend on the implementation and testing, which is why the wiki page says what was and was not checked.

**Third-party AI providers are a different privacy boundary.** Backup encryption does not encrypt prompts sent to your chosen provider. Providers may process or retain submissions under their own policies, including for safety investigations. RisuTanium cannot promise what another service does with what you send it. Read the provider's terms and privacy policy before submitting anything you would rather not explain to another human being.

The project aims to avoid application telemetry; this is not a promise about your AI provider, hosting environment, or other services. The maintainer has enough problems with their own fanfiction.

**Your dignity:** Best effort. No warranty expressed or implied.

**Actually serious warning:** Exposed API keys can cost real money. and by money, I mean a LOT of money. Keep backups private, rotate any credentials you think were exposed, and remember that a `.bin` backup is not encrypted at all.

## Documentation

- [Wiki](docs/wiki/Home.md): the pages in this repository, rewritten for this fork.
- [Plugin development guide](plugins.md)

## Building from source

If you would rather not wait for a download, or the download does not fit, you're joining the construction crew. (There is a [Get it](#get-it) section for people with better things to do.) Hard hats are metaphorical; backups are not. last sentence is not part of the joke.

You need these tools:

- Node.js 22.13 or newer.
- pnpm 11.28.10. The file `package.json` pins this version, so `corepack enable` is enough.
- For the desktop build only: Rust and Cargo, and the platform prerequisites in the [Tauri guide](https://tauri.app/start/prerequisites/).

Run these commands from the root of the repository:

```
pnpm install
pnpm dev          # web development server, http://localhost:5174
pnpm build        # web build into dist/
pnpm tauri dev    # desktop development
pnpm tauri build  # desktop build
pnpm check        # type checking
pnpm test         # unit tests
```

To run the self-hosted Node server, build the web app. Then start the server from the root of the repository:

```
pnpm build
pnpm runserver
```

The server serves `dist/` and keeps its data in `save/`. Both folders are relative to the folder where you start the server. The server listens on port 6001, or on `PORT` if you set that variable.

To develop the web front end against the Node server without building it, run:

```
pnpm dev:server
```

This starts the Node server and the Vite dev server together, and stopping one stops the other. Open the Vite address, http://localhost:5174 by default. Vite forwards the server's own routes (`/api`, `/proxy`, `/proxy2`, `/hub-proxy` and `/proxy-stream-jobs`) to the Node server, and the page runs as a Node-hosted page. These variables change the defaults:

- `RISU_DEV_SERVER_DIR`: the folder the Node server starts in. Its data goes to `save/` inside it. The default is the root of the repository. Use an empty scratch folder for test data.
- `RISU_DEV_NODE_PORT`: the Node server's port. The default is 6001.
- `RISU_DEV_NODE_HOST`: the address the Node server binds. The default is `127.0.0.1`, so other devices cannot reach the Node server directly. Vite listens on every address, though, and forwards the Node routes. Other devices on your network can therefore reach the server through Vite, and only its password protects it. Set the password before you share the address, or use a scratch `RISU_DEV_SERVER_DIR`.

Arguments after the script name go to Vite, for example `pnpm dev:server --port 5300`. `pnpm dev` stays a plain Vite server; `pnpm tauri dev` uses it.

### The legal-documents notice

If `VITE_RISU_LEGAL_CONFIGURED` is empty or unset at build time, the frontend shows a "legal documents not configured" notice instead of the app. In this repository, the variable is on by default, because this fork has its own Terms of Service and Privacy Policy. Settings links to both.

These files set the variable to `TRUE`:

- `.env.production`. The commands `pnpm build` and `pnpm tauribuild` read it.
- `.env.development`. The command `pnpm dev` reads it.
- The Docker build. See [Docker](#docker).

The unit tests do not load these files.

To opt out and get the notice, set the variable to an empty value in the environment of the build command. Vite lets an existing environment variable override the `.env.*` files, even if the variable is empty. In bash:

```
VITE_RISU_LEGAL_CONFIGURED= pnpm build
```

Windows `cmd` cannot hold an empty variable. In that shell, and in any other shell, you can put the line `VITE_RISU_LEGAL_CONFIGURED=` in an untracked `.env.production.local` file. For `pnpm dev`, use `.env.development.local`. Vite loads these files after the committed file, so they win. The `.gitignore` file lists `*.local`.

### Opening the Node server from another device

A plain-HTTP address on your network, for example `http://192.168.0.10:6001`, works. The browser offers less on such a page than on `localhost` or HTTPS: encrypting a large backup takes longer, some features are missing, and the key that signs the page in is stored where any script on that address can read it.

**Plain HTTP encrypts nothing on the way.** Anyone who can watch the network can read your password, your chats and your API keys, and a password does not change that. Use plain HTTP only on a network you trust, and HTTPS everywhere else. The server uses HTTPS when it finds `server.key` and `server.crt` in `server/node/ssl/certificate`; behind a reverse proxy, see `TRUST_PROXY` in the [server's readme](server/node/readme.md).

Set the password before other devices can reach the server: whoever opens a new server first chooses it. To keep the server on its own machine, set `HOST=127.0.0.1` when you start it; with Docker, write the port as `127.0.0.1:6001:6001` instead of `6001:6001`.

## Docker

Containers are convenient. They do not exempt you from the backup warnings above.

You can also build this fork from source with Docker; the prebuilt image is in [Get it](#get-it). The build uses its own project, container and volume names: `risutanium` and `risutanium-save`. It does not touch a Docker install of upstream. To bring your data over, make a `.bin` backup on upstream and load it here. See [Migrating from upstream](docs/wiki/Migrating-from-upstream.md).

1. Clone this repository.
2. From the root of the repository, build and start the container:
   ```
   docker compose up -d --build
   ```
3. Open `http://localhost:6001`.

The image comes from the `Dockerfile` in this repository. The base image is `node:24-slim`. The build needs Docker with BuildKit, because the `Dockerfile` uses `RUN --mount=type=cache`.

The save lives in the `risutanium-save` volume. Docker names this volume `risutanium_risutanium-save`, which is the project name plus the volume name.

To open the container from another device, see [Opening the Node server from another device](#opening-the-node-server-from-another-device).

The compose file of upstream also maps host port 6001. For that reason, this container and a container of upstream cannot run at the same time. To run both, change the left-hand number of `6001:6001` under `ports:` in one of the two compose files.

### The legal-documents notice in a Docker build

The Docker build has the variable on by default, so the image shows the app and not the [legal-documents notice](#the-legal-documents-notice). The default is `ARG VITE_RISU_LEGAL_CONFIGURED=TRUE` in the `Dockerfile`. The `.dockerignore` file keeps the `.env` files of the repository out of the build context, so the `Dockerfile` must set the default. The file `docker-compose.yml` passes `${VITE_RISU_LEGAL_CONFIGURED-TRUE}`, so an unset variable becomes `TRUE`.

The build bakes the value into the frontend. You must opt out at build time. If you set the variable on a running container, nothing changes. To opt out, set the variable to an empty value in the shell that runs `docker compose up -d --build` or `docker compose build`:

```
# bash
VITE_RISU_LEGAL_CONFIGURED= docker compose up -d --build

# plain docker
docker build --build-arg VITE_RISU_LEGAL_CONFIGURED= .
```

You can also put `VITE_RISU_LEGAL_CONFIGURED=` in your own `.env` file next to `docker-compose.yml`. This works from any shell. Compose reads that file, and `.gitignore` lists `.env`, so the file stays yours. With an empty value, the notice replaces the app.

## Frequently asked questions

**Why the name RisuTanium?** The original plan involved carbon: lightweight, strong, and black, which is an excellent color. The naming attempts did not stick, so titanium won. In retrospect, choosing a metal associated with surviving structural stress was oddly prophetic.

**Why not just submit a PR upstream?** The changes grew large, intrusive, and heavily AI-assisted. Upstream already has a significant review and maintenance burden, and it has restrictions on large AI-written contributions. Maintaining a separate fork seemed the less inconsiderate option.

**Is this production-ready?** No. There are releases now, but the shortest answer in this README is still no.

**Why does the roadmap have so many review gates?** Data-loss bugs have an unfortunate habit of surviving confidence. The gates are there to catch mistakes; they cannot prove there are none.

**Is the roleplay history really that important?** To their respective owners, yes. They would also prefer that nobody else read it. Both statements can be true.

## Credits

RisuTanium exists because [RisuAI](https://github.com/kwaroran/RisuAI) exists. Credit belongs to its maintainers and contributors for building and sustaining the upstream project. The fork's new problems belong to the fork. We are keeping the original GPLv3 licensing obligations; see [LICENSE](LICENSE) for the actual legal text, which is intentionally less entertaining than this README.

## License & Copyright
This project is licensed under the GNU General Public License v3.0 (GPLv3).
- Original work: Copyright (C) 2024 Kwaroran
- Modified work: Copyright (C) 2026 yor42 (Modified on 2026-11-11)

The home-screen logo uses NanumSquare Neo by NAVER (designed by Sandoll). It has the SIL Open Font License 1.1. The font file and its full license are in [`src/etc/fonts/NanumSquareNeo/`](src/etc/fonts/NanumSquareNeo/).

이 프로그램에는 네이버에서 제공한 나눔글꼴이 적용되어 있습니다.

# Shiorin Graph Tool (CrinGraph)

My graph tool based on [CrinGraph](https://github.com/mlochbaum/CrinGraph).

This version uses Next.js, React, TypeScript and Material UI, with visx for
graph curves, axes, grids, scales and interactions, and animejs for motion.

## The In-Ear Graphing Library

If you're not weirdly obsessed with headphones you can leave at any time.

Crinacle is a reviewer famous around the world (at least, I'm on the
opposite side of it as he is) for his extensive reviews and measurements
of in-ear monitors (IEMs). CrinGraph is the tool which allows readers to
compare measurements against each other, and save easily readable images
to share around the internet. Although it was designed for
[Crin's site](https://crinacle.com/graphs/graphtool/),
the code here can be used freely by anyone under the terms of the
[original license](LICENSE).
There are now many instances, including
[Banbeucmas](https://banbeu.com/graph/tool/),
[HypetheSonics](https://www.hypethesonics.com/iemdbc/),
[Rohsa](https://rohsa.gitlab.io/graphtool/), and
[Super\* Review](https://squig.link/), which has links to even more of
them. If you're interested in using it for your own graphs, see
[Self-host](#self-host) and [Configuration and data](#configuration-and-data).

### What are the squiggles?

If you want the whole story, there's no choice but to get it from
[the man himself](https://crinacle.com/2020/04/08/graphs-101-how-to-read-headphone-measurements/).
5,000 words and you'll still be disappointed when it's over.

The most informative headphone measurement, and the only one handled by
this tool, is the frequency response (FR) graph. An FR graph shows how
loud the headphone will render sounds at different pitches. The higher
the left portion of the graph, the more your brain will rattle; the
higher the right portion of the graph, the more your ears will bleed.
The current industry standard is a "V-shaped" response which applies
both conditions at once. Using an FR graph you may easily see which
headphones conform to this standard and which are insufficiently "fun".

### Sample graphs

[View the original CrinGraph sample graphs.](https://mlochbaum.github.io/CrinGraph/graph.html)

The upstream demo uses synthesized response curves, not real headphones.
Those sample curves are separate from the headphone measurements and target
files included in this fork. To view this fork's data, run the application
locally and select a model or target.

## Self-host

Use Bun to install dependencies and start the development server:

The Moondrop and Tanchjim HID SDKs are hosted on GitHub Packages. For a fresh
install, configure the `@shio265` registry and a local token with
`read:packages` as described in the [Moondrop SDK setup
guide](https://github.com/shio265/MoondropHID/blob/main/README.md#setup) and
[Tanchjim SDK setup guide](https://github.com/shio265/TanchjimHID/blob/main/README.md#setup).

```bash
bun install
bun run dev
```

Open [localhost:3000](http://localhost:3000).

### USB/DAC EQ on Android

Open the site over HTTPS in [Chrome 158+ on Android 17+](https://chromestatus.com/feature/5172464636133376).
Android WebView and plain HTTP connections to a computer's LAN address do not
provide WebHID. Connect a supported USB DAC, then tap **Equalizer → Connect USB/DAC**.
If Chrome asks for HID access, allow it under **Settings → Apps → Special app access**,
return to Chrome and tap **Connect USB/DAC** again to select the DAC.

### Anime.js editor (development only)

Run the editor workspace in a second terminal, alongside `bun run dev`:

```bash
bun run editor
```

Open **[localhost:7348](http://localhost:7348)** for the editor workspace.
**[localhost:3000](http://localhost:3000)** remains the standalone app without
the editor. If an older `bun run editor` process is still running, stop it
before starting the new workspace command.

The workspace opens **docked**, with the app in a resizable iframe and editor
panels outside it. The iframe preview is scaled to **80%**, while filling its
available space; editor panels and the standalone app stay at 100%.
The dock button switches between docked and floating modes;
the browser tab remembers your choice. The workspace reverse-proxies Next.js
at port 3000, including Fast Refresh WebSockets, so the editor and iframe share
an origin and can access the same DOM. It does not run another Next.js server.
`/__tweaks__/` is forwarded to the unmodified official save server, which the
command starts on the internal port **7349**. Do not open 7349 as a website.
Stopping the workspace also stops its save server.

Use `bun run editor 7350` to open a workspace on 7350 with the internal save
server on 7351. No Next.js configuration change is needed. Optional environment
variables: `ANIMEJS_APP_ORIGIN` (default `http://localhost:3000`),
`ANIMEJS_EDITOR_PORT` (default 7348), and `ANIMEJS_EDITOR_SAVE_PORT` (default
workspace port + 1). Restart `bun run editor` after changing `editor.config.json`.
The workspace listens only on localhost; never expose this source-writing
development tool publicly or deploy it with the app.

The workspace injects a marker and parser-blocking docked boot at the start
of HTML `<head>`, before Next.js scripts, without buffering the streamed page.
`src/instrumentation-client.ts` loads the editor synchronously before React
hydration **only when that marker is present**, using the app's own bundled
Anime.js instance. Direct visits to port 3000 do not initialize the editor.
Production excludes the editor and does not need either editor server.
React Grab is disabled throughout the editor workspace, including its iframe
and floating mode. It still loads with `lazyOnload` on the standalone development
app at port 3000. Both tools are absent from production.

Open **Setters, animations, timelines & layouts** in the editor menu to select:

| Animation | Trigger |
| --- | --- |
| Graph zoom | Bass/Mids/Treble |
| Graph baseline and gain | Change normalization, pan/gain, or a model's baseline |
| Brands and models slide | Brands/Models tabs |
| Equalizer panel slide | Equalizer tab |
| Mobile drawer | Focus the graph or controls at mobile widths |
| Frequency guide expand | Select a frequency range |
| Frequency guide text | Switch between open frequency ranges |

The animation list starts empty. Tracks appear only after an interaction
actually changes an animated value; mounting, resizing and layout synchronization
do not register animations. The automatic page entrance still runs but stays
outside the list. The singleton DOM effects use native
Anime.js calls so their properties and timing can be saved. Repeated curve/row
reveals retain their WAAPI path, and per-instance icon morphs remain unregistered
to avoid duplicate IDs; native `waapi.animate()` effects are not editor tracks.
The scramble function's own parameters are not visually editable.
Keep tunable values directly in each call; see the
[editor agent rules](node_modules/@animatorkit/editor/docs/agents.md).
SAVE writes changes back to source under `src`, not to generated bundles.
Next.js recompiles those changes with Fast Refresh; wait for compilation to
finish, then reload if the edited animation has not been recreated.

### Production

For a production build:

```bash
bun run build
bun run start:standalone
```

Set `NEXT_PUBLIC_SITE_URL` to the public website URL before building for deployment
(for example, `https://graphs.example.com`). `/sitemap.xml` lists the homepage,
not `?share=` graph selections. The local default is `http://localhost:3000`;
rebuild when changing the public URL because the sitemap is generated at build time.

The build prepares a self-contained `.next/standalone` folder, including `public`
(measurements, icons and fonts) and `.next/static` (CSS, browser JS and workers).
Next.js does not copy these asset folders into standalone output by default.
If you already ran `next build` directly, run `bun run prepare:standalone` once.

Deploy the **entire** `.next/standalone` folder, including its hidden `.next`
subfolder. From inside the deployed folder, run `bun server.js` or `node server.js`
(Node.js 22+); no dependency install is needed. Set `PORT` and `HOSTNAME` environment
variables to change the listening address. Do not use `next start` for this bundle.

Browser tab icons use Next.js file-based metadata in `src/app/favicon.ico` and
`src/app/icon.png`; `src/app/apple-icon.png` provides the Apple touch icon. They are
included as routes in the standalone build. The PNG icon URLs include content
hashes to avoid reusing previously cached icons.

Unlike the original static tool, this version requires a Next.js build/server;
opening an HTML file or publishing the source directly to GitHub Pages is not sufficient.

## Configuration and data

General graph and EQ settings are in `src/lib/graphtool/config.ts`.
Frequency guide presets and their per-range descriptions are JSON data in
`public/data/ranges/index.json`; see the [frequency range guide](docs/frequency-ranges.md).
Model measurements and targets are stored separately:

```text
public/data/models/index.json       # Model catalog, grouped by brand
public/data/models/<brand>/         # <name> L.txt and <name> R.txt
public/data/targets/index.json      # Target groups
public/data/targets/                # <name>.txt
```

Brand folder names must match the catalog. Models in different brands can have
the same name without sharing measurements or selection state. See the
[data storage guide](docs/data-storage.md) for aliases, variants and target configuration.

## Testing

All tests live directly in `tests/`: unit tests use `*.test.ts`, while Playwright
end-to-end tests use `*.spec.ts`. Each runner only collects its own test files.

```bash
bun run typecheck
bun run lint
bun run test
```

End-to-end tests use Playwright and require **Node.js 22+** in PATH:

```bash
bunx playwright install chromium
bun run test:e2e
```

Playwright reuses a server at port 3000 if one is running, or starts a development server.
Development E2E tests also start/reuse the editor workspace at port 7348. They cover the
default docked workspace, iframe resizing, mode switching, and floating mode.
Set `PLAYWRIGHT_EDITOR_URL` to use another workspace URL.
For tests against a production server, set `PLAYWRIGHT_EXPECT_EDITOR=false` to
verify that the editor is absent instead of expecting its development UI.

## Credits

Based on CrinGraph by Marshall Lochbaum. The original license is preserved in
[LICENSE](LICENSE).

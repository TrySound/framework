# Website

Unstyled static Vite site in the private `hayloft-website` workspace. Vite is a dependency of this workspace. The counter uses the local Hayloft source through the alias in `website/vite.config.ts`.

Run from the repository root:

```sh
upm install
upm run -w website dev
```

Build and preview:

```sh
upm run -w website build
upm run -w website preview
```

From `website/`, use `upm run dev`, `upm run build`, or `upm run preview` directly.

Deploy `website/dist/` to a static host.
